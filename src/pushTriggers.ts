/* ──────────────────────────────────────────────────────────────────────────
   pushTriggers — the "rule engine" side of push notifications.

   Every function in this file is idempotent through the eventKey it hands
   to sendPush() — calling `checkHattrickAndPush(db, matchId)` twice for
   the same match at most fires each hattrick once, because the eventKey
   encodes match_id + player_id and push_events UNIQUE(event_key) is the
   canonical source of truth for "has this fired".

   All triggers here are `void` — never throw, never block the caller's
   flow. A match INSERT should complete even if FCM is down; the push is
   a best-effort side effect.
   ────────────────────────────────────────────────────────────────────── */

import type { Db } from './db-wrapper.js';
import { sendPush } from './push.js';

interface MatchContext {
  match_id: number;
  opponent: string | null;
  competition: string | null;
  goals_for: number | null;
  team_name: string | null;
  team_color: string | null;
}

interface PlayerGoalCount {
  player_id: number;
  player_name: string;
  goals: number;
}

interface TrophyContext {
  season_name: string | null;
  team_name: string | null;
  team_color: string | null;
}

/** After a match is created (or edited) with N players' goals, fire a push
 *  per player who scored 3+ goals in that match. Own-goals don't count.
 *  Safe to call on every match write — the eventKey `hattrick:match:X:player:Y`
 *  guarantees at-most-once delivery per (match, player) pair. */
export async function checkHattrickAndPush(db: Db, matchId: number): Promise<void> {
  try {
    const match = (await db.get(
      `SELECT m.id AS match_id, m.opponent, m.competition, m.goals_for,
              s.team_name, t.team_color
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id = ?`,
      matchId,
    )) as MatchContext | undefined;
    if (!match) return;

    const rows = (await db.all(
      `SELECT p.id AS player_id, p.name AS player_name, COUNT(*) AS goals
       FROM match_goals mg
       JOIN players p ON p.id = mg.player_id
       WHERE mg.match_id = ?
         AND (mg.is_own_goal = 0 OR mg.is_own_goal IS NULL)
       GROUP BY p.id, p.name
       HAVING COUNT(*) >= 3
       ORDER BY COUNT(*) DESC`,
      matchId,
    )) as PlayerGoalCount[];

    if (rows.length === 0) return;

    const opponent = match.opponent ?? 'the opposition';
    const teamColor = match.team_color ?? undefined;

    for (const row of rows) {
      const isFour = row.goals === 4;
      const isFivePlus = row.goals >= 5;
      const label = isFivePlus
        ? `${row.goals} goals`
        : isFour
          ? 'four goals'
          : 'a hat-trick';
      const emoji = isFivePlus ? '🌟' : isFour ? '🎯' : '🎩';

      await sendPush(db, {
        eventKey: `hattrick:match:${matchId}:player:${row.player_id}`,
        category: 'hattrick',
        title: `${emoji} ${row.player_name} — ${label}!`,
        body: `${row.goals} goals against ${opponent}${match.competition ? ` (${match.competition})` : ''}.`,
        data: {
          matchId: String(matchId),
          playerId: String(row.player_id),
          goals: String(row.goals),
        },
        teamColor,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkHattrickAndPush failed:', err);
  }
}

/** A trophy row landed on a season. Fires the celebratory push. Called
 *  from POST /api/seasons/:id/trophies, POST /api/trophies, and the
 *  auto-trophy that season-end awards to a first-place league finish.
 *
 *  `result` is the raw string the endpoints store — 'winner',
 *  'runner-up', 'position-1', 'position-2', 'semi-final', etc. We only
 *  push for "you actually won it" results (winner, position-1). Runner-
 *  up / semi-final rows are worth logging but not an app-wakes-you push.
 */
export async function checkTrophyWonAndPush(
  db: Db,
  seasonId: number | null,
  competition: string,
  result: string,
): Promise<void> {
  try {
    if (!isWinningResult(result)) return;
    if (!competition) return;

    let ctx: TrophyContext | undefined;
    if (seasonId != null) {
      ctx = (await db.get(
        `SELECT s.name AS season_name, s.team_name, t.team_color
         FROM seasons s
         LEFT JOIN tenures t ON t.id = s.tenure_id
         WHERE s.id = ?`,
        seasonId,
      )) as TrophyContext | undefined;
    }
    // Season-less trophies (career achievements from the standalone
    // /api/trophies endpoint) still deserve a push — fall back to the
    // most recent tenure so team_color still lights up the pop-up.
    if (!ctx) {
      ctx = (await db.get(
        `SELECT NULL AS season_name, t.team_name, t.team_color
         FROM saves
         JOIN tenures t ON t.id = saves.current_tenure_id
         WHERE saves.is_archived = 0
         ORDER BY saves.id DESC
         LIMIT 1`,
      )) as TrophyContext | undefined;
    }

    const clubName = ctx?.team_name ?? 'Your club';
    const seasonBit = ctx?.season_name ? ` (${ctx.season_name})` : '';

    await sendPush(db, {
      // seasonId is the primary dedupe key; a NULL seasonId collapses to
      // the empty string so a standalone trophy re-insert still dedupes
      // on the competition/result combo.
      eventKey: `trophy:${seasonId ?? 'none'}:${competition}:${result}`,
      category: 'trophy_won',
      title: `🏆 ${competition} — winners!`,
      body: `${clubName} lifted the ${competition}${seasonBit}. Silverware in the cabinet.`,
      data: {
        seasonId: String(seasonId ?? ''),
        competition,
        result,
      },
      teamColor: ctx?.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkTrophyWonAndPush failed:', err);
  }
}

function isWinningResult(result: string): boolean {
  const r = result.trim().toLowerCase();
  return r === 'winner' || r === 'winners' || r === 'position-1' || r === '1st';
}

interface PlayerMilestoneCandidate {
  playerName: string;
  type: string;
  value: number;
}

interface PlayerMilestoneContext {
  team_name: string | null;
  team_color: string | null;
}

/** Fire a push per newly-crossed player milestone. The upload-stats
 *  endpoint already computes `milestones` — an array of
 *  `{ playerName, type, value }` where `type` is 'first_goal' /
 *  'goals' / 'first_assist' / 'assists' / 'debut' / 'appearances' /
 *  'first_clean_sheet' / 'clean_sheets'. We just render + dedupe. */
export async function checkPlayerMilestonesAndPush(
  db: Db,
  seasonId: number,
  milestones: PlayerMilestoneCandidate[],
): Promise<void> {
  try {
    if (!milestones || milestones.length === 0) return;

    const ctx = (await db.get(
      `SELECT s.team_name, t.team_color
       FROM seasons s
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?`,
      seasonId,
    )) as PlayerMilestoneContext | undefined;
    const teamColor = ctx?.team_color ?? undefined;

    for (const m of milestones) {
      const rendered = renderMilestone(m);
      if (!rendered) continue;
      await sendPush(db, {
        // seasonId + player + type + value guarantees a re-upload of the
        // same match can't fire the same milestone twice; a different
        // milestone (e.g. crosses 50 goals later) still fires.
        eventKey: `milestone:${seasonId}:${m.playerName}:${m.type}:${m.value}`,
        category: 'player_milestone',
        title: rendered.title,
        body: rendered.body,
        data: {
          seasonId: String(seasonId),
          playerName: m.playerName,
          type: m.type,
          value: String(m.value),
        },
        teamColor,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkPlayerMilestonesAndPush failed:', err);
  }
}

function renderMilestone(m: PlayerMilestoneCandidate): { title: string; body: string } | null {
  const { playerName: p, type, value } = m;
  switch (type) {
    case 'first_goal':
      return { title: `⚽ ${p} — first goal!`, body: 'Off the mark for the club.' };
    case 'goals':
      return { title: `🎯 ${p} — ${value} goals!`, body: `Career mark hit at ${value} goals for the club.` };
    case 'first_assist':
      return { title: `🅰 ${p} — first assist!`, body: 'Set one up for the first time.' };
    case 'assists':
      return { title: `🅰 ${p} — ${value} assists!`, body: `Racks up ${value} assists for the club.` };
    case 'debut':
      return { title: `🎬 ${p} — debut!`, body: 'First appearance for the club.' };
    case 'appearances':
      return { title: `📆 ${p} — ${value} apps!`, body: `Reaches ${value} appearances for the club.` };
    case 'first_clean_sheet':
      return { title: `🧤 ${p} — first clean sheet!`, body: 'Kept a clean sheet for the first time.' };
    case 'clean_sheets':
      return { title: `🧤 ${p} — ${value} clean sheets!`, body: `${value} clean sheets logged.` };
    default:
      return null;
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* match_analysis_ready                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

interface MatchAnalysisCtx {
  match_id: number;
  opponent: string | null;
  goals_for: number | null;
  goals_against: number | null;
  team_name: string | null;
  team_color: string | null;
}

/** Fires the moment the tactical breakdown finishes generating. The user
 *  usually kicks off analysis, closes the app, comes back later. Push
 *  is what tells them it's done. Dedupe key = match id, so re-runs of
 *  the analysis on the same match don't spam. */
export async function checkMatchAnalysisReadyAndPush(db: Db, matchId: number): Promise<void> {
  try {
    const ctx = (await db.get(
      `SELECT m.id AS match_id, m.opponent, m.goals_for, m.goals_against,
              s.team_name, t.team_color
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id = ?`,
      matchId,
    )) as MatchAnalysisCtx | undefined;
    if (!ctx) return;
    const scoreline = `${ctx.goals_for ?? 0}-${ctx.goals_against ?? 0}`;
    await sendPush(db, {
      eventKey: `analysis:match:${matchId}`,
      category: 'match_analysis_ready',
      title: `📝 Match analysis ready`,
      body: `Tactical breakdown for ${scoreline} v ${ctx.opponent ?? 'the opposition'} is ready to read.`,
      data: { matchId: String(matchId) },
      teamColor: ctx.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkMatchAnalysisReadyAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* win_streak / losing_streak                                                 */
/* ────────────────────────────────────────────────────────────────────────── */

interface StreakMatchRow {
  id: number;
  goals_for: number | null;
  goals_against: number | null;
  match_date: string | null;
}

interface StreakCtx {
  team_name: string | null;
  team_color: string | null;
}

/** After a new match lands, compute the current W/L streak across the save
 *  and fire a push whenever it lands on a "milestone" length. Fires at
 *  every 5th win (5, 10, 15…) and every 3rd loss (3, 6, 9…). Dedupe key
 *  uses the LAST match id + length so a re-upload of the same fixture can
 *  never re-fire but a genuinely longer streak still can. */
export async function checkStreaksAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    // Traverse matches for the whole save (all seasons under the same tenure),
    // newest first, and walk backwards from the freshest match.
    const rows = (await db.all(
      `SELECT m.id, m.goals_for, m.goals_against, m.match_date
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       WHERE s.tenure_id = (SELECT tenure_id FROM seasons WHERE id = ?)
       ORDER BY COALESCE(m.match_date, '') DESC, m.id DESC
       LIMIT 50`,
      seasonId,
    )) as StreakMatchRow[];
    if (rows.length === 0) return;

    // Classify the freshest match; if it's a draw, no streak lands here.
    const result = classify(rows[0]);
    if (result === 'D') return;

    let len = 0;
    for (const r of rows) {
      if (classify(r) !== result) break;
      len++;
    }

    const WIN_MILESTONES = [5, 10, 15, 20, 25];
    const LOSS_MILESTONES = [3, 5, 7];
    const milestones = result === 'W' ? WIN_MILESTONES : LOSS_MILESTONES;
    if (!milestones.includes(len)) return;

    const ctx = (await db.get(
      `SELECT s.team_name, t.team_color
       FROM seasons s
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?`,
      seasonId,
    )) as StreakCtx | undefined;

    const lastMatchId = rows[0].id;
    if (result === 'W') {
      await sendPush(db, {
        eventKey: `win_streak:match:${lastMatchId}:len:${len}`,
        category: 'win_streak',
        title: `🔥 ${len} wins in a row!`,
        body: `${ctx?.team_name ?? 'The club'} keeps rolling — the season is peaking.`,
        data: { seasonId: String(seasonId), lastMatchId: String(lastMatchId), length: String(len) },
        teamColor: ctx?.team_color ?? undefined,
      });
    } else {
      await sendPush(db, {
        eventKey: `losing_streak:match:${lastMatchId}:len:${len}`,
        category: 'losing_streak',
        title: `⚠️ ${len} losses in a row`,
        body: `${ctx?.team_name ?? 'The club'} needs to turn this around.`,
        data: { seasonId: String(seasonId), lastMatchId: String(lastMatchId), length: String(len) },
        teamColor: ctx?.team_color ?? undefined,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkStreaksAndPush failed:', err);
  }
}

function classify(r: StreakMatchRow): 'W' | 'L' | 'D' {
  const gf = Number(r.goals_for ?? 0);
  const ga = Number(r.goals_against ?? 0);
  if (gf > ga) return 'W';
  if (gf < ga) return 'L';
  return 'D';
}

/* ────────────────────────────────────────────────────────────────────────── */
/* club_record — biggest win                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

interface RecordMatchRow {
  id: number;
  opponent: string | null;
  goals_for: number | null;
  goals_against: number | null;
  competition: string | null;
}

/** After a match is added, check if it's the club's biggest win (max
 *  goal difference in a win). Fires only when a new record is actually
 *  set — same eventKey per (tenure, diff) so we can't push twice for
 *  a re-uploaded match. */
export async function checkClubRecordsAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    // What's the biggest diff-in-a-win across the whole save?
    const top = (await db.get(
      `SELECT m.id, m.opponent, m.goals_for, m.goals_against, m.competition,
              s.team_name, s.tenure_id, t.team_color
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.tenure_id = (SELECT tenure_id FROM seasons WHERE id = ?)
         AND m.goals_for > m.goals_against
       ORDER BY (m.goals_for - m.goals_against) DESC, m.id DESC
       LIMIT 1`,
      seasonId,
    )) as (RecordMatchRow & { team_name: string | null; tenure_id: number; team_color: string | null }) | undefined;
    if (!top) return;

    const diff = Number(top.goals_for ?? 0) - Number(top.goals_against ?? 0);
    // Only worth a push if the win is decisive (2+ goal margin).
    if (diff < 3) return;

    // Was any earlier match (id less than this one) equal or better? If so,
    // this isn't a new record, just a tied one.
    const better = (await db.get(
      `SELECT 1
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       WHERE s.tenure_id = ?
         AND m.id != ?
         AND (m.goals_for - m.goals_against) >= ?
       LIMIT 1`,
      top.tenure_id, top.id, diff,
    )) as unknown | undefined;
    if (better) return;

    await sendPush(db, {
      eventKey: `club_record:biggest_win:match:${top.id}:diff:${diff}`,
      category: 'club_record',
      title: `🏛️ New club record — biggest win`,
      body: `${top.goals_for}-${top.goals_against} v ${top.opponent ?? 'them'}${top.competition ? ` (${top.competition})` : ''}. A statement.`,
      data: {
        matchId: String(top.id),
        recordType: 'biggest_win',
        diff: String(diff),
      },
      teamColor: top.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkClubRecordsAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* european_qualification + relegation_threat                                 */
/* ────────────────────────────────────────────────────────────────────────── */

interface SeasonEndCtx {
  name: string | null;
  team_name: string | null;
  team_color: string | null;
  league_name: string | null;
  league_position: number | null;
}

/** When the season is marked ended, look at the final league position
 *  and decide whether it locks a European slot or drops them into (or
 *  near) the relegation zone. Fires at most one of each per season. */
export async function checkSeasonEndPushes(db: Db, seasonId: number): Promise<void> {
  try {
    const ctx = (await db.get(
      `SELECT s.name, s.team_name, t.team_color, s.league_name, s.league_position
       FROM seasons s
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?`,
      seasonId,
    )) as SeasonEndCtx | undefined;
    if (!ctx || ctx.league_position == null) return;

    const pos = Number(ctx.league_position);
    const club = ctx.team_name ?? 'The club';
    const teamColor = ctx.team_color ?? undefined;

    // European qualification — heuristic on top-4 / top-6 buckets that
    // works for every top-5 league without needing the format registry:
    //   1 → league champion (trophy_won handles the celebration too)
    //   2–4 → Champions League
    //   5   → Europa League
    //   6   → Conference League
    if (pos >= 2 && pos <= 4) {
      await sendPush(db, {
        eventKey: `european:${seasonId}:cl`,
        category: 'european_qualification',
        title: `🇪🇺 Champions League — locked in`,
        body: `${club} finished ${ordinal(pos)}${ctx.league_name ? ` in ${ctx.league_name}` : ''}. See you in the CL.`,
        data: { seasonId: String(seasonId), position: String(pos), competition: 'Champions League' },
        teamColor,
      });
    } else if (pos === 5) {
      await sendPush(db, {
        eventKey: `european:${seasonId}:el`,
        category: 'european_qualification',
        title: `🇪🇺 Europa League — locked in`,
        body: `${club} finished 5th${ctx.league_name ? ` in ${ctx.league_name}` : ''}. Europa League spot secured.`,
        data: { seasonId: String(seasonId), position: String(pos), competition: 'Europa League' },
        teamColor,
      });
    } else if (pos === 6) {
      await sendPush(db, {
        eventKey: `european:${seasonId}:ecl`,
        category: 'european_qualification',
        title: `🇪🇺 Conference League — locked in`,
        body: `${club} finished 6th${ctx.league_name ? ` in ${ctx.league_name}` : ''}. Conference League next year.`,
        data: { seasonId: String(seasonId), position: String(pos), competition: 'Conference League' },
        teamColor,
      });
    }

    // Relegation — bottom-3 buckets. We don't know the total teams from
    // seasons alone; use "position >= 18" as a broad safety net (top-5
    // leagues sit at 18 or 20 teams total, and 18+ is comfortably in
    // the drop zone everywhere).
    if (pos >= 18) {
      await sendPush(db, {
        eventKey: `relegation:${seasonId}:in`,
        category: 'relegation_threat',
        title: `⚠️ Relegation`,
        body: `${club} finished ${ordinal(pos)}${ctx.league_name ? ` in ${ctx.league_name}` : ''}. The season ends in the drop zone.`,
        data: { seasonId: String(seasonId), position: String(pos) },
        teamColor,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkSeasonEndPushes failed:', err);
  }
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/* ────────────────────────────────────────────────────────────────────────── */
/* historical_comparison — active player overtakes a legend                   */
/* ────────────────────────────────────────────────────────────────────────── */

interface HofEntry {
  player_name: string;
  numeric_value: number;
  category: string;
}

interface OvertakenPlayer {
  player_id: number;
  player_name: string;
  goals: number;
  apps: number;
  clean_sheets: number;
  position: string | null;
}

/** After an upload, check if any active player just overtook a
 *  hall_of_fame legend in goals / apps / clean sheets for the current
 *  tenure. Fires the "History caught" push per (player, legend, stat).
 *  Bounded: only compares active (non-retired) players against the top
 *  hall_of_fame entries of the current tenure's team. */
export async function checkHistoricalComparisonAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    const tenure = (await db.get(
      `SELECT t.id AS tenure_id, t.team_name, t.team_color
       FROM tenures t
       JOIN seasons s ON s.tenure_id = t.id
       WHERE s.id = ?`,
      seasonId,
    )) as { tenure_id: number; team_name: string | null; team_color: string | null } | undefined;
    if (!tenure) return;

    // Pull the top-goals / top-apps / top-clean-sheets Hall of Fame entries
    // for this tenure's club. Only care about the raw numeric_value.
    const hof = (await db.all(
      `SELECT player_name, numeric_value, category
       FROM hall_of_fame
       WHERE team_name = ?
         AND numeric_value > 0
         AND category IN ('most_goals','most_apps','most_clean_sheets')`,
      tenure.team_name,
    )) as HofEntry[];
    if (hof.length === 0) return;

    // For every active player, compute current tenure totals + their
    // position (to know whether clean sheets applies).
    const totals = (await db.all(
      `SELECT p.id AS player_id, p.name AS player_name, p.position,
              COALESCE(SUM(mps.goals), 0) AS goals,
              COUNT(DISTINCT mps.match_id) AS apps,
              COALESCE(SUM(CASE WHEN m.goals_against = 0 THEN 1 ELSE 0 END), 0) AS clean_sheets
       FROM players p
       JOIN match_player_stats mps ON mps.player_id = p.id
       JOIN matches m ON m.id = mps.match_id
       JOIN seasons s ON s.id = m.season_id
       WHERE s.tenure_id = ?
         AND (p.retired IS NULL OR p.retired = 0)
       GROUP BY p.id, p.name, p.position`,
      tenure.tenure_id,
    )) as OvertakenPlayer[];

    for (const player of totals) {
      for (const legend of hof) {
        if (legend.player_name === player.player_name) continue;
        const stat =
          legend.category === 'most_goals' ? Number(player.goals) :
          legend.category === 'most_apps' ? Number(player.apps) :
          legend.category === 'most_clean_sheets' && (player.position === 'GK') ? Number(player.clean_sheets) :
          null;
        if (stat == null || stat <= Number(legend.numeric_value)) continue;

        const nice =
          legend.category === 'most_goals' ? 'goals' :
          legend.category === 'most_apps' ? 'appearances' :
          'clean sheets';

        await sendPush(db, {
          eventKey: `history_caught:tenure:${tenure.tenure_id}:player:${player.player_id}:legend:${legend.player_name}:${legend.category}`,
          category: 'historical_comparison',
          title: `📚 ${player.player_name} passes ${legend.player_name}`,
          body: `${stat} ${nice} — one for the record books.`,
          data: {
            playerId: String(player.player_id),
            legendName: legend.player_name,
            stat: nice,
            value: String(stat),
          },
          teamColor: tenure.team_color ?? undefined,
        });
      }
    }
  } catch (err) {
    console.error('[pushTriggers] checkHistoricalComparisonAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* stale_data_reminder                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

interface StaleSaveRow {
  save_id: number;
  save_name: string | null;
  team_name: string | null;
  team_color: string | null;
  last_match: string | null;
}

const STALE_THRESHOLD_DAYS = 14;

/** Nudge saves that haven't logged a match in a while. Meant to be run
 *  by a scheduled job — see the push-stale-tick workflow. Fires at most
 *  one push per (save, last-match-date) pair, so daily cron re-runs
 *  don't re-fire, but a fresh silence period after a new upload will.
 */
export async function checkStaleDataAndPush(db: Db): Promise<{ checked: number; fired: number }> {
  let checked = 0;
  let fired = 0;
  try {
    const rows = (await db.all(
      `SELECT s.id AS save_id, s.name AS save_name,
              t.team_name, t.team_color,
              MAX(COALESCE(m.match_date, m.created_at)) AS last_match
       FROM saves s
       LEFT JOIN tenures t ON t.id = s.current_tenure_id
       LEFT JOIN tenures t2 ON t2.save_id = s.id
       LEFT JOIN seasons se ON se.tenure_id = t2.id
       LEFT JOIN matches m ON m.season_id = se.id
       WHERE s.is_archived = 0
       GROUP BY s.id, s.name, t.team_name, t.team_color`,
    )) as StaleSaveRow[];

    const now = Date.now();
    for (const row of rows) {
      checked++;
      if (!row.last_match) continue; // brand-new save with zero matches — no nudge yet
      const ts = Date.parse(String(row.last_match).replace(' ', 'T'));
      if (!Number.isFinite(ts)) continue;
      const days = Math.floor((now - ts) / 86_400_000);
      if (days < STALE_THRESHOLD_DAYS) continue;

      const club = row.team_name ?? row.save_name ?? 'Your save';
      const out = await sendPush(db, {
        eventKey: `stale_data:save:${row.save_id}:since:${String(row.last_match).slice(0, 10)}`,
        category: 'stale_data_reminder',
        title: `⏰ Missing you`,
        body: `No new matches for ${club} in ${days} days. Log the latest game to keep the season sharp.`,
        data: {
          saveId: String(row.save_id),
          days: String(days),
        },
        teamColor: row.team_color ?? undefined,
      });
      if (out.delivered || out.reason === 'no devices registered') fired++;
    }
  } catch (err) {
    console.error('[pushTriggers] checkStaleDataAndPush failed:', err);
  }
  return { checked, fired };
}
