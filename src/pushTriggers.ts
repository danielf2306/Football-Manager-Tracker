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
import { sendPush, type PushMessage } from './push.js';
import { managerKey } from './managerNames.js';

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
      // Postgres returns COUNT(*) as a bigint the pg driver serialises to
      // a string — `row.goals === 4` was silently failing and every
      // four-goal haul was falling back to the "hat-trick" label.
      const goals = Number(row.goals);
      const isFour = goals === 4;
      const isFivePlus = goals >= 5;
      const label = isFivePlus
        ? `${goals} goals`
        : isFour
          ? 'four goals'
          : 'a hat-trick';
      const emoji = isFivePlus ? '🌟' : isFour ? '🎯' : '🎩';

      await sendPush(db, {
        // Encode the goal count too — a match that first uploads with 3
        // goals and later edits up to 4 gets a fresh "four goals!" push
        // instead of leaving the tray stuck on the outdated "hat-trick"
        // label. Slight spam risk on edit-thrash, dedupe still stops
        // re-uploads at the same count from double-firing.
        eventKey: `hattrick:match:${matchId}:player:${row.player_id}:goals:${goals}`,
        category: 'hattrick',
        title: `${emoji} ${row.player_name} — ${label}!`,
        body: `${goals} goals against ${opponent}${match.competition ? ` (${match.competition})` : ''}.`,
        data: {
          matchId: String(matchId),
          playerId: String(row.player_id),
          playerName: row.player_name,
          goals: String(goals),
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
            playerName: player.player_name,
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

/** Nudge saves that haven't logged a match in a while — real days since
 *  a match was last added (created_at), not the in-game date, which runs
 *  years ahead. It used COALESCE(match_date, created_at): text against a
 *  timestamp, which Postgres refuses, so the daily run failed every time.
 *  The cast keeps last_match a string on both databases. Meant to be run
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
              MAX(CAST(m.created_at AS TEXT)) AS last_match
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

/* ────────────────────────────────────────────────────────────────────────── */
/* team_clean_sheet_streak / unbeaten_run / goal_fest_match                   */
/* club_goals_milestone / player_scoring_streak                               */
/* ────────────────────────────────────────────────────────────────────────── */

interface TenureContext {
  tenure_id: number;
  team_name: string | null;
  team_color: string | null;
}

async function tenureFor(db: Db, seasonId: number): Promise<TenureContext | undefined> {
  return (await db.get(
    `SELECT t.id AS tenure_id, t.team_name, t.team_color
     FROM tenures t
     JOIN seasons s ON s.tenure_id = t.id
     WHERE s.id = ?`,
    seasonId,
  )) as TenureContext | undefined;
}

const CLEAN_SHEET_STREAK_MILESTONES = [3, 5, 7, 10];

/** Fires when the club puts together 3+ clean sheets in a row across the
 *  tenure. Dedupe on the last match id + streak length so a re-uploaded
 *  fixture can't re-fire but a genuinely longer streak still does. */
export async function checkCleanSheetStreakAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    const ctx = await tenureFor(db, seasonId);
    if (!ctx) return;
    const rows = (await db.all(
      `SELECT m.id, m.goals_against
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       WHERE s.tenure_id = ?
       ORDER BY COALESCE(m.match_date, '') DESC, m.id DESC
       LIMIT 50`,
      ctx.tenure_id,
    )) as Array<{ id: number; goals_against: number | null }>;
    if (rows.length === 0) return;
    if (Number(rows[0].goals_against ?? 0) !== 0) return;

    let len = 0;
    for (const r of rows) {
      if (Number(r.goals_against ?? 0) !== 0) break;
      len++;
    }
    if (!CLEAN_SHEET_STREAK_MILESTONES.includes(len)) return;

    const lastMatchId = rows[0].id;
    await sendPush(db, {
      eventKey: `clean_sheet_streak:match:${lastMatchId}:len:${len}`,
      category: 'team_clean_sheet_streak',
      title: `🧤 ${len} clean sheets in a row`,
      body: `${ctx.team_name ?? 'The defence'} is locked in — no one is getting past.`,
      data: { seasonId: String(seasonId), lastMatchId: String(lastMatchId), length: String(len) },
      teamColor: ctx.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkCleanSheetStreakAndPush failed:', err);
  }
}

const UNBEATEN_MILESTONES = [5, 10, 15, 20, 25, 30];

/** Fires when the club goes 5+ matches unbeaten (W or D) across the
 *  tenure. Dedupe on last match id + length. */
export async function checkUnbeatenRunAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    const ctx = await tenureFor(db, seasonId);
    if (!ctx) return;
    const rows = (await db.all(
      `SELECT m.id, m.goals_for, m.goals_against
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       WHERE s.tenure_id = ?
       ORDER BY COALESCE(m.match_date, '') DESC, m.id DESC
       LIMIT 60`,
      ctx.tenure_id,
    )) as Array<{ id: number; goals_for: number | null; goals_against: number | null }>;
    if (rows.length === 0) return;
    // Freshest match must be W or D (not a loss).
    const c0 = classify({ id: rows[0].id, goals_for: rows[0].goals_for, goals_against: rows[0].goals_against, match_date: null });
    if (c0 === 'L') return;

    let len = 0;
    for (const r of rows) {
      const c = classify({ id: r.id, goals_for: r.goals_for, goals_against: r.goals_against, match_date: null });
      if (c === 'L') break;
      len++;
    }
    if (!UNBEATEN_MILESTONES.includes(len)) return;

    const lastMatchId = rows[0].id;
    await sendPush(db, {
      eventKey: `unbeaten_run:match:${lastMatchId}:len:${len}`,
      category: 'unbeaten_run',
      title: `🛡️ ${len} matches unbeaten`,
      body: `${ctx.team_name ?? 'The club'} hasn't lost in ${len} — every point counts.`,
      data: { seasonId: String(seasonId), lastMatchId: String(lastMatchId), length: String(len) },
      teamColor: ctx.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkUnbeatenRunAndPush failed:', err);
  }
}

const GOAL_FEST_THRESHOLD = 5;

/** Fires when a single match sees 5+ goals for the club. Dedupe per match. */
export async function checkGoalFestMatchAndPush(db: Db, matchId: number): Promise<void> {
  try {
    const m = (await db.get(
      `SELECT m.id, m.opponent, m.competition, m.goals_for, m.goals_against,
              s.team_name, t.team_color
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id = ?`,
      matchId,
    )) as MatchContext | undefined;
    if (!m) return;
    const gf = Number(m.goals_for ?? 0);
    if (gf < GOAL_FEST_THRESHOLD) return;
    await sendPush(db, {
      eventKey: `goal_fest:match:${matchId}:gf:${gf}`,
      category: 'goal_fest_match',
      title: `📈 Goal fest — ${gf} for the club`,
      body: `${gf} goals against ${m.opponent ?? 'them'}${m.competition ? ` (${m.competition})` : ''}. A statement.`,
      data: { matchId: String(matchId), goalsFor: String(gf) },
      teamColor: m.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkGoalFestMatchAndPush failed:', err);
  }
}

const CLUB_GOALS_MILESTONES = [50, 100, 150, 200, 300, 500];

/** Fires when the current season's total club goals crosses a threshold.
 *  Dedupe encodes season + threshold so re-uploads can't re-fire. */
export async function checkClubGoalsMilestoneAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    const row = (await db.get(
      `SELECT COALESCE(SUM(m.goals_for), 0) AS goals, s.name, s.team_name, t.team_color
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?
       GROUP BY s.name, s.team_name, t.team_color`,
      seasonId,
    )) as { goals: number; name: string | null; team_name: string | null; team_color: string | null } | undefined;
    if (!row) return;
    const goals = Number(row.goals);
    // Fire only for the highest threshold we've just crossed — the eventKey
    // dedupes per threshold, so lower ones won't re-fire even if we ran
    // twice, and higher ones only fire once they're really reached.
    const crossed = CLUB_GOALS_MILESTONES.filter((m) => goals >= m).sort((a, b) => b - a)[0];
    if (!crossed) return;
    // Title names the milestone that was crossed; body reports the actual
    // current tally. Pre-fix the title read e.g. "50 goals this season"
    // while the body said "rack up 80 goals" — the mismatch read as a
    // bug ("why 50 when I have 80?") when it was really milestone-event
    // vs current-state. The "+" in the title closes that gap: the user
    // sees "50+ goals this season — up to 80".
    const bodyLead = goals === crossed
      ? `${row.team_name ?? 'The club'} just hit ${goals} goals`
      : `${row.team_name ?? 'The club'} are up to ${goals} goals`;
    await sendPush(db, {
      eventKey: `club_goals:season:${seasonId}:threshold:${crossed}`,
      category: 'club_goals_milestone',
      title: `⚽ ${crossed}+ goals this season`,
      body: `${bodyLead}${row.name ? ` in ${row.name}` : ''}.`,
      data: { seasonId: String(seasonId), goals: String(goals), threshold: String(crossed) },
      teamColor: row.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkClubGoalsMilestoneAndPush failed:', err);
  }
}

const PLAYER_SCORING_STREAK_MILESTONES = [5, 7, 10];

/** For every player who appeared in one of the freshly-inserted matches,
 *  check if they've scored in N+ consecutive matches. Dedupe encodes
 *  (player, last-match) + length. */
export async function checkPlayerScoringStreakAndPush(
  db: Db,
  seasonId: number,
  freshMatchIds: number[],
): Promise<void> {
  try {
    if (freshMatchIds.length === 0) return;
    const ctx = await tenureFor(db, seasonId);
    if (!ctx) return;

    const mph = freshMatchIds.map(() => '?').join(',');
    // Players who appeared in the fresh matches — only they can affect a
    // streak's length by crossing a milestone.
    const players = (await db.all(
      `SELECT DISTINCT mps.player_id, p.name AS player_name
       FROM match_player_stats mps
       JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id IN (${mph})`,
      ...freshMatchIds,
    )) as Array<{ player_id: number; player_name: string }>;

    for (const p of players) {
      const rows = (await db.all(
        `SELECT mps.match_id AS id, mps.goals
         FROM match_player_stats mps
         JOIN matches m ON m.id = mps.match_id
         JOIN seasons s ON s.id = m.season_id
         WHERE mps.player_id = ?
           AND s.tenure_id = ?
         ORDER BY COALESCE(m.match_date, '') DESC, m.id DESC
         LIMIT 30`,
        p.player_id, ctx.tenure_id,
      )) as Array<{ id: number; goals: number | null }>;
      if (rows.length === 0 || Number(rows[0].goals ?? 0) <= 0) continue;

      let len = 0;
      for (const r of rows) {
        if (Number(r.goals ?? 0) <= 0) break;
        len++;
      }
      const target = PLAYER_SCORING_STREAK_MILESTONES.find((m) => m === len);
      if (!target) continue;

      const lastMatchId = rows[0].id;
      await sendPush(db, {
        eventKey: `scoring_streak:player:${p.player_id}:match:${lastMatchId}:len:${len}`,
        category: 'player_scoring_streak',
        title: `🎯 ${p.player_name} — scored in ${len} in a row`,
        body: `Red hot right now — a goal in every match for the last ${len}.`,
        data: {
          playerId: String(p.player_id),
          playerName: p.player_name,
          lastMatchId: String(lastMatchId),
          length: String(len),
        },
        teamColor: ctx.team_color ?? undefined,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkPlayerScoringStreakAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* trophy_double_treble                                                       */
/* ────────────────────────────────────────────────────────────────────────── */

/** Fires when a single season's winning-trophy count reaches 2 (double)
 *  or 3 (treble). Called from the trophy write endpoints AFTER
 *  checkTrophyWonAndPush so the individual trophy push lands first. */
export async function checkTrophyDoubleTrebleAndPush(db: Db, seasonId: number): Promise<void> {
  try {
    const won = (await db.get(
      `SELECT COUNT(*) AS cnt
       FROM season_trophies
       WHERE season_id = ?
         AND (LOWER(result) IN ('winner','winners','position-1','1st'))`,
      seasonId,
    )) as { cnt: number } | undefined;
    const count = Number(won?.cnt ?? 0);
    if (count !== 2 && count !== 3) return;

    const ctx = (await db.get(
      `SELECT s.name, s.team_name, t.team_color
       FROM seasons s
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?`,
      seasonId,
    )) as { name: string | null; team_name: string | null; team_color: string | null } | undefined;

    const label = count === 2 ? 'double' : 'treble';
    const emoji = count === 2 ? '🥈🥇' : '🏆🏆🏆';

    await sendPush(db, {
      eventKey: `trophy_${label}:season:${seasonId}`,
      category: 'trophy_double_treble',
      title: `${emoji} ${ctx?.team_name ?? 'The club'} — a ${label}!`,
      body: `${count} trophies in a single season${ctx?.name ? ` (${ctx.name})` : ''}. Historic stuff.`,
      data: { seasonId: String(seasonId), count: String(count) },
      teamColor: ctx?.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkTrophyDoubleTrebleAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* transfer                                                                   */
/* ────────────────────────────────────────────────────────────────────────── */

interface TransferRow {
  id: number;
  player_id: number;
  transfer_type: string | null;
  club: string | null;
  fee: number | null;
  season_label: string | null;
}

const TRANSFER_OUT_TYPES = ['Sold', 'Sale', 'Loan Out', 'Loaned Out', 'Released', 'Free Transfer Out'];
const TRANSFER_IN_TYPES = ['Buy', 'Bought', 'Signed', 'Loan', 'Loan In', 'Loaned In', 'Free Transfer', 'Free', 'Youth'];

/** Fires when a new transfer row is inserted. Dedupe on the transfer id
 *  itself so the same event can't re-fire. */
export async function checkTransferAndPush(db: Db, transferId: number): Promise<void> {
  try {
    const t = (await db.get(
      `SELECT pt.id, pt.player_id, pt.transfer_type, pt.club, pt.fee, pt.season_label,
              p.name AS player_name,
              te.team_name, te.team_color
       FROM player_transfers pt
       JOIN players p ON p.id = pt.player_id
       LEFT JOIN saves s ON s.id = pt.save_id
       LEFT JOIN tenures te ON te.id = s.current_tenure_id
       WHERE pt.id = ?`,
      transferId,
    )) as (TransferRow & { player_name: string; team_name: string | null; team_color: string | null }) | undefined;
    if (!t) return;

    const type = (t.transfer_type ?? '').trim();
    const isOut = TRANSFER_OUT_TYPES.some((x) => x.toLowerCase() === type.toLowerCase());
    const isIn = TRANSFER_IN_TYPES.some((x) => x.toLowerCase() === type.toLowerCase());
    if (!isOut && !isIn) return;

    const arrow = isOut ? '➡️' : '⬅️';
    const verb = isOut ? 'leaves' : 'joins';
    const preposition = isOut ? 'for' : 'from';
    const clubBit = t.club ? `${preposition} ${t.club}` : '';
    const feeBit = t.fee && Number(t.fee) > 0 ? ` — €${Number(t.fee).toLocaleString()}` : '';

    await sendPush(db, {
      eventKey: `transfer:id:${transferId}`,
      category: 'transfer',
      title: `${arrow} ${t.player_name} ${verb}${clubBit ? ` ${clubBit}` : ''}`,
      body: `${type}${feeBit}${t.season_label ? ` (${t.season_label})` : ''}.`,
      data: {
        transferId: String(transferId),
        playerId: String(t.player_id),
        playerName: t.player_name,
        type,
        direction: isOut ? 'out' : 'in',
      },
      teamColor: t.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkTransferAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* youth_promotion / player_retirement                                        */
/* ────────────────────────────────────────────────────────────────────────── */

/** For every player who appeared in a freshly-inserted match, check if
 *  it's their SENIOR debut given they're marked is_youth. Dedupe encodes
 *  player id — a player can only make their senior debut once. */
export async function checkYouthPromotionAndPush(
  db: Db,
  seasonId: number,
  freshMatchIds: number[],
): Promise<void> {
  try {
    if (freshMatchIds.length === 0) return;
    const ctx = await tenureFor(db, seasonId);
    if (!ctx) return;

    const mph = freshMatchIds.map(() => '?').join(',');
    const rows = (await db.all(
      `SELECT DISTINCT mps.player_id, p.name AS player_name
       FROM match_player_stats mps
       JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id IN (${mph})
         AND (p.is_youth = 1 OR EXISTS (
           SELECT 1 FROM player_transfers pt
           WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth'
         ))`,
      ...freshMatchIds,
    )) as Array<{ player_id: number; player_name: string }>;

    for (const p of rows) {
      // Was this their very first appearance across the tenure? Count all
      // matches they appeared in that aren't the ones we just inserted.
      const priorApps = (await db.get(
        `SELECT COUNT(DISTINCT mps.match_id) AS cnt
         FROM match_player_stats mps
         JOIN matches m ON m.id = mps.match_id
         JOIN seasons s ON s.id = m.season_id
         WHERE mps.player_id = ?
           AND s.tenure_id = ?
           AND mps.match_id NOT IN (${mph})`,
        p.player_id, ctx.tenure_id, ...freshMatchIds,
      )) as { cnt: number } | undefined;
      if (Number(priorApps?.cnt ?? 0) > 0) continue;

      await sendPush(db, {
        eventKey: `youth_promotion:player:${p.player_id}:tenure:${ctx.tenure_id}`,
        category: 'youth_promotion',
        title: `🎓 ${p.player_name} — senior debut`,
        body: 'A youth-team graduate takes the pitch for the first time.',
        data: { playerId: String(p.player_id), playerName: p.player_name },
        teamColor: ctx.team_color ?? undefined,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkYouthPromotionAndPush failed:', err);
  }
}

/** Fires when a player's retired flag flips to 1. The player-rename
 *  endpoint drives this — it takes an optional `retired` boolean and
 *  writes it in a transaction. Dedupe encodes player id so a re-toggle
 *  can't re-fire. */
export async function checkPlayerRetirementAndPush(db: Db, playerId: number): Promise<void> {
  try {
    const p = (await db.get(
      `SELECT p.id, p.name, p.retired,
              te.team_name, te.team_color
       FROM players p
       LEFT JOIN match_player_stats mps ON mps.player_id = p.id
       LEFT JOIN matches m ON m.id = mps.match_id
       LEFT JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures te ON te.id = s.tenure_id
       WHERE p.id = ?
       ORDER BY m.id DESC
       LIMIT 1`,
      playerId,
    )) as { id: number; name: string; retired: number; team_name: string | null; team_color: string | null } | undefined;
    if (!p) return;
    if (!Number(p.retired)) return;

    await sendPush(db, {
      eventKey: `retirement:player:${p.id}`,
      category: 'player_retirement',
      title: `🏁 ${p.name} — hangs up the boots`,
      body: 'End of an era for a servant of the club.',
      data: { playerId: String(p.id), playerName: p.name },
      teamColor: p.team_color ?? undefined,
    });
  } catch (err) {
    console.error('[pushTriggers] checkPlayerRetirementAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* save_anniversary                                                           */
/* ────────────────────────────────────────────────────────────────────────── */

const ANNIVERSARY_DAYS = [365, 730, 1095, 1825, 3650]; // 1y, 2y, 3y, 5y, 10y

/** Runs alongside the daily stale-tick cron. For every save, if its
 *  created_at lands on an anniversary day-count (± 0), fire a push.
 *  Dedupe encodes save id + year count so a re-run inside the same day
 *  can't re-fire. */
export async function checkSaveAnniversariesAndPush(db: Db): Promise<{ checked: number; fired: number }> {
  let checked = 0;
  let fired = 0;
  try {
    const rows = (await db.all(
      `SELECT s.id AS save_id, s.name, s.created_at,
              t.team_name, t.team_color
       FROM saves s
       LEFT JOIN tenures t ON t.id = s.current_tenure_id
       WHERE s.is_archived = 0`,
    )) as Array<{ save_id: number; name: string | null; created_at: string | null; team_name: string | null; team_color: string | null }>;

    const now = Date.now();
    for (const row of rows) {
      checked++;
      if (!row.created_at) continue;
      const ts = Date.parse(String(row.created_at).replace(' ', 'T'));
      if (!Number.isFinite(ts)) continue;
      const days = Math.floor((now - ts) / 86_400_000);
      if (!ANNIVERSARY_DAYS.includes(days)) continue;
      const years = Math.round(days / 365);
      const emoji = years >= 5 ? '🎊' : '🎂';
      const label = years === 1 ? '1 year' : `${years} years`;
      const out = await sendPush(db, {
        eventKey: `save_anniversary:save:${row.save_id}:years:${years}`,
        category: 'save_anniversary',
        title: `${emoji} ${label} of ${row.team_name ?? row.name ?? 'your save'}`,
        body: `Started managing this club ${label} ago today. Some journey.`,
        data: { saveId: String(row.save_id), years: String(years) },
        teamColor: row.team_color ?? undefined,
      });
      if (out.delivered || out.reason === 'no devices registered') fired++;
    }
  } catch (err) {
    console.error('[pushTriggers] checkSaveAnniversariesAndPush failed:', err);
  }
  return { checked, fired };
}

/* ────────────────────────────────────────────────────────────────────────── */
/* missing_opponent_formation — sticky until fixed                            */
/* ────────────────────────────────────────────────────────────────────────── */

interface MissingFormationRow {
  id: number;
  opponent: string | null;
  competition: string | null;
  match_date: string | null;
  goals_for: number | null;
  goals_against: number | null;
  team_name: string | null;
  team_color: string | null;
  save_id: number | null;
  season_id: number | null;
}

/** For every match in a list, fire ONE critical push per match whose
 *  opponent_formation is empty or NULL. Dedupe by match id so a re-upload
 *  won't re-fire, and the eventKey is what checkMatchFormationResolved
 *  clears when the user finally fills the formation in. */
export async function checkMissingOpponentFormationAndPush(
  db: Db,
  matchIds: number[],
): Promise<void> {
  try {
    if (matchIds.length === 0) return;
    const ph = matchIds.map(() => '?').join(',');
    const rows = (await db.all(
      `SELECT m.id, m.opponent, m.competition, m.match_date,
              m.goals_for, m.goals_against, m.season_id,
              s.team_name, t.team_color, t.save_id
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id IN (${ph})
         AND (m.opponent_formation IS NULL OR TRIM(m.opponent_formation) = '')`,
      ...matchIds,
    )) as MissingFormationRow[];
    await fireMissingFormationPushes(db, rows);
  } catch (err) {
    console.error('[pushTriggers] checkMissingOpponentFormationAndPush failed:', err);
  }
}

async function fireMissingFormationPushes(db: Db, rows: MissingFormationRow[]): Promise<void> {
  for (const m of rows) {
    const scoreline = `${m.goals_for ?? 0}-${m.goals_against ?? 0}`;
    const dateBit = m.match_date ? ` (${m.match_date})` : '';
    await sendPush(db, {
      eventKey: `missing_opponent_formation:match:${m.id}`,
      category: 'missing_opponent_formation',
      title: `⚠️ Missing opponent formation`,
      body: `${scoreline} v ${m.opponent ?? 'the opposition'}${m.competition ? ` (${m.competition})` : ''}${dateBit} — add the formation to clear this.`,
      // The `matchId` + `saveId` + `seasonId` fields drive the tap-to-open
      // flow on the client: FMMessagingService copies them into the tap
      // PendingIntent's extras, pushClient turns that into an fm-push-tap
      // window event, and AppV2 navigates to the match's edit sheet.
      data: {
        matchId: String(m.id),
        saveId: m.save_id != null ? String(m.save_id) : '',
        seasonId: m.season_id != null ? String(m.season_id) : '',
        opponent: m.opponent ?? '',
        competition: m.competition ?? '',
      },
      teamColor: m.team_color ?? undefined,
    });
  }
}

/** One-shot / periodic sweep — fires the sticky push for every existing
 *  match across every non-archived save that's still missing an
 *  opponent_formation. Each sendPush call dedupes on the per-match
 *  eventKey, so running this daily is safe and cheap (an existing row
 *  short-circuits before we hit FCM). */
export async function sweepMissingOpponentFormationAndPush(db: Db): Promise<{ found: number }> {
  try {
    const rows = (await db.all(
      `SELECT m.id, m.opponent, m.competition, m.match_date,
              m.goals_for, m.goals_against, m.season_id,
              s.team_name, t.team_color, t.save_id
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       LEFT JOIN saves sv ON sv.id = t.save_id
       WHERE (m.opponent_formation IS NULL OR TRIM(m.opponent_formation) = '')
         AND (sv.is_archived IS NULL OR sv.is_archived = 0)`,
    )) as MissingFormationRow[];
    await fireMissingFormationPushes(db, rows);
    return { found: rows.length };
  } catch (err) {
    console.error('[pushTriggers] sweepMissingOpponentFormationAndPush failed:', err);
    return { found: 0 };
  }
}

/** Called from the match-edit / auto-propagate path once a match ends up
 *  with a non-empty opponent_formation. Marks the corresponding sticky
 *  push_events row resolved so the bell's unread pill drops it. Safe to
 *  call on every match write — a no-op when there's no matching row. */
export async function resolveOpponentFormationPush(db: Db, matchId: number): Promise<void> {
  try {
    await db.run(
      `UPDATE push_events
       SET resolved_at = CURRENT_TIMESTAMP
       WHERE event_key = ? AND resolved_at IS NULL`,
      `missing_opponent_formation:match:${matchId}`,
    );
  } catch (err) {
    console.error('[pushTriggers] resolveOpponentFormationPush failed:', err);
  }
}

/** Cheap sweep for the daily cron — resolves every sticky
 *  missing_opponent_formation push whose underlying match now HAS a
 *  formation (probably filled by the auto-propagate path). Cheap because
 *  we only touch rows where resolved_at IS NULL. */
export async function sweepResolvedFormationPushes(db: Db): Promise<{ resolved: number }> {
  try {
    // A sticky missing_opponent_formation push resolves on EITHER of
    // two conditions:
    //   1. The underlying match now carries a formation (user — or the
    //      auto-propagate path — filled it in).
    //   2. The underlying match no longer exists (user deleted it).
    //      Without this second branch the sticky notification stayed
    //      pinned to a match that was already gone, with no action the
    //      user could take to clear it.
    // Both branches target rows whose event_key is
    // 'missing_opponent_formation:match:<id>'. Postgres and SQLite share
    // the same shape, differing only in '||' being usable in both as
    // concat (SQLite supports it under the standard dialect).
    const sql = `
      UPDATE push_events
         SET resolved_at = CURRENT_TIMESTAMP
       WHERE category = 'missing_opponent_formation'
         AND resolved_at IS NULL
         AND (
           EXISTS (
             SELECT 1 FROM matches m
              WHERE m.opponent_formation IS NOT NULL
                AND TRIM(m.opponent_formation) != ''
                AND ('missing_opponent_formation:match:' || m.id) = push_events.event_key
           )
           OR NOT EXISTS (
             SELECT 1 FROM matches m
              WHERE ('missing_opponent_formation:match:' || m.id) = push_events.event_key
           )
         )`;
    const res = await db.run(sql);
    return { resolved: Number((res as { changes?: number }).changes ?? 0) };
  } catch (err) {
    console.error('[pushTriggers] sweepResolvedFormationPushes failed:', err);
    return { resolved: 0 };
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* rival_milestone — derbies vs rivals the user configured for this save     */
/* ────────────────────────────────────────────────────────────────────────── */

interface RivalRow {
  id: number;
  save_id: number;
  club_name: string | null;
  manager_name: string | null;
}

interface RivalMatchContext {
  match_id: number;
  opponent: string | null;
  opponent_manager: string | null;
  competition: string | null;
  goals_for: number | null;
  goals_against: number | null;
  season_id: number | null;
  team_name: string | null;
  team_color: string | null;
  save_id: number | null;
}

/** For each freshly-inserted match, fire a push if the opponent (or the
 *  opponent's manager) is on the save's rivals list. Dedupe key is the
 *  match id so a re-save can't spam the feed. Runs after a match upload
 *  and after a match edit — the match id gate keeps both callers safe. */
export async function checkRivalDerbyAndPush(db: Db, matchIds: number[]): Promise<void> {
  try {
    if (matchIds.length === 0) return;
    const ph = matchIds.map(() => '?').join(',');
    const matches = (await db.all(
      `SELECT m.id AS match_id, m.opponent, m.opponent_manager, m.competition,
              m.goals_for, m.goals_against, m.season_id,
              s.team_name, t.team_color, t.save_id
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id IN (${ph})`,
      ...matchIds,
    )) as RivalMatchContext[];
    if (matches.length === 0) return;

    const saveIds = Array.from(new Set(matches.map((m) => m.save_id).filter((v): v is number => v != null)));
    if (saveIds.length === 0) return;
    const saveIdsPh = saveIds.map(() => '?').join(',');
    const rivals = (await db.all(
      `SELECT id, save_id, club_name, manager_name
       FROM save_rivals
       WHERE save_id IN (${saveIdsPh})`,
      ...saveIds,
    )) as RivalRow[];
    if (rivals.length === 0) return;

    const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

    for (const m of matches) {
      if (m.save_id == null) continue;
      const matched = rivals.find((r) => r.save_id === m.save_id
        && (
          (!!r.club_name && norm(r.club_name) === norm(m.opponent))
          || (!!r.manager_name && !!m.opponent_manager && managerKey(r.manager_name) === managerKey(m.opponent_manager))
        ));
      if (!matched) continue;

      const gf = Number(m.goals_for ?? 0);
      const ga = Number(m.goals_against ?? 0);
      const rivalLabel = matched.club_name && norm(matched.club_name) === norm(m.opponent)
        ? m.opponent ?? matched.club_name
        : matched.manager_name ?? m.opponent_manager ?? 'your rival';
      const outcome = gf > ga
        ? { emoji: '🔥', verb: `Beat ${rivalLabel} ${gf}–${ga}` }
        : gf < ga
          ? { emoji: '💢', verb: `Lost to ${rivalLabel} ${gf}–${ga}` }
          : { emoji: '⚖️', verb: `Drew ${gf}–${ga} vs ${rivalLabel}` };

      await sendPush(db, {
        eventKey: `rival_derby:match:${m.match_id}`,
        category: 'rival_milestone',
        title: `${outcome.emoji} Derby result`,
        body: `${outcome.verb}${m.competition ? ` (${m.competition})` : ''}.`,
        data: {
          matchId: String(m.match_id),
          saveId: String(m.save_id),
          seasonId: m.season_id != null ? String(m.season_id) : '',
          rivalId: String(matched.id),
          rivalClub: matched.club_name ?? '',
          rivalManager: matched.manager_name ?? '',
        },
        teamColor: m.team_color ?? undefined,
      });
    }
  } catch (err) {
    console.error('[pushTriggers] checkRivalDerbyAndPush failed:', err);
  }
}

interface LeagueTableEntry {
  position: number;
  team_name: string;
  info_marker: string | null;
}

interface SeasonContext {
  team_name: string | null;
  team_color: string | null;
  save_id: number | null;
}

/** Fires rival_milestone pushes when the newly-uploaded league table
 *  shows a rival's position crossing ours, or when the rival wins the
 *  league / gets relegated. Compares the fresh snapshot against the
 *  most recent PRIOR snapshot in the same season, so the "we've just
 *  overtaken them" moment is detected the moment it lands.
 *
 *  Event keys are per-(snapshot, rival, kind) so re-uploading the same
 *  snapshot can't spam, but a genuinely new snapshot with the same
 *  crossing (rare — the position would have to yo-yo) is treated as a
 *  fresh event. */
export async function checkRivalTableCrossingAndPush(
  db: Db,
  seasonId: number,
  snapshotId: number,
): Promise<void> {
  try {
    const season = (await db.get(
      `SELECT s.team_name, t.team_color, t.save_id
       FROM seasons s
       LEFT JOIN tenures t ON t.id = s.tenure_id
       WHERE s.id = ?`,
      seasonId,
    )) as SeasonContext | undefined;
    if (!season || season.save_id == null || !season.team_name) return;

    const rivals = (await db.all(
      `SELECT id, save_id, club_name, manager_name FROM save_rivals
       WHERE save_id = ? AND club_name IS NOT NULL`,
      season.save_id,
    )) as RivalRow[];
    if (rivals.length === 0) return;

    const currentEntries = (await db.all(
      `SELECT position, team_name, info_marker
       FROM league_table_entries
       WHERE snapshot_id = ?`,
      snapshotId,
    )) as LeagueTableEntry[];
    if (currentEntries.length === 0) return;

    const priorSnapshot = (await db.get(
      `SELECT id FROM league_table_snapshots
       WHERE season_id = ? AND id != ?
         AND uploaded_at <= (SELECT uploaded_at FROM league_table_snapshots WHERE id = ?)
       ORDER BY uploaded_at DESC, id DESC
       LIMIT 1`,
      seasonId, snapshotId, snapshotId,
    )) as { id: number } | undefined;
    const priorEntries = priorSnapshot
      ? (await db.all(
        `SELECT position, team_name, info_marker
         FROM league_table_entries
         WHERE snapshot_id = ?`,
        priorSnapshot.id,
      )) as LeagueTableEntry[]
      : [];

    const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
    const findEntry = (entries: LeagueTableEntry[], name: string) =>
      entries.find((e) => norm(e.team_name) === norm(name));

    const usNow = findEntry(currentEntries, season.team_name);
    const usPrior = findEntry(priorEntries, season.team_name);
    const totalTeams = currentEntries.length;
    const teamColor = season.team_color ?? undefined;

    for (const rival of rivals) {
      if (!rival.club_name) continue;
      const rivalNow = findEntry(currentEntries, rival.club_name);
      if (!rivalNow) continue;
      const rivalPrior = findEntry(priorEntries, rival.club_name);

      // Champion / relegation events — one-shot per snapshot per rival.
      const nowMarker = String(rivalNow.info_marker ?? '').toUpperCase();
      const priorMarker = String(rivalPrior?.info_marker ?? '').toUpperCase();
      if (nowMarker === 'C' && priorMarker !== 'C') {
        await sendPush(db, {
          eventKey: `rival_league_won:snapshot:${snapshotId}:rival:${rival.id}`,
          category: 'rival_milestone',
          title: `🏆 ${rival.club_name} — champions`,
          body: `Your rival lifted the league. Sting.`,
          data: {
            saveId: String(season.save_id),
            seasonId: String(seasonId),
            snapshotId: String(snapshotId),
            rivalId: String(rival.id),
            rivalClub: rival.club_name,
          },
          teamColor,
        });
      }
      if (nowMarker === 'R' && priorMarker !== 'R') {
        await sendPush(db, {
          eventKey: `rival_relegated:snapshot:${snapshotId}:rival:${rival.id}`,
          category: 'rival_milestone',
          title: `📉 ${rival.club_name} — going down`,
          body: `Your rival's dropping out of the league. Enjoy this one.`,
          data: {
            saveId: String(season.save_id),
            seasonId: String(seasonId),
            snapshotId: String(snapshotId),
            rivalId: String(rival.id),
            rivalClub: rival.club_name,
          },
          teamColor,
        });
      }

      // Position crossings — needs both us and the rival in both
      // snapshots. Position numbers are 1-based, lower = better.
      if (!usNow || !usPrior || !rivalPrior) continue;
      const usNowP = Number(usNow.position);
      const usPriorP = Number(usPrior.position);
      const rivalNowP = Number(rivalNow.position);
      const rivalPriorP = Number(rivalPrior.position);
      if (![usNowP, usPriorP, rivalNowP, rivalPriorP].every((n) => Number.isFinite(n) && n > 0)) continue;

      const weWereBelow = usPriorP > rivalPriorP;
      const weAreAbove = usNowP < rivalNowP;
      const weWereAbove = usPriorP < rivalPriorP;
      const weAreBelow = usNowP > rivalNowP;

      if (weWereBelow && weAreAbove) {
        await sendPush(db, {
          eventKey: `rival_overtaken:snapshot:${snapshotId}:rival:${rival.id}`,
          category: 'rival_milestone',
          title: `📈 Overtook ${rival.club_name}`,
          body: `You've climbed above your rival — now ${ordinal(usNowP)}, they're ${ordinal(rivalNowP)}${totalTeams ? ` of ${totalTeams}` : ''}.`,
          data: {
            saveId: String(season.save_id),
            seasonId: String(seasonId),
            snapshotId: String(snapshotId),
            rivalId: String(rival.id),
            rivalClub: rival.club_name,
          },
          teamColor,
        });
      } else if (weWereAbove && weAreBelow) {
        await sendPush(db, {
          eventKey: `rival_overtook_us:snapshot:${snapshotId}:rival:${rival.id}`,
          category: 'rival_milestone',
          title: `📉 ${rival.club_name} above you`,
          body: `${rival.club_name} climbed past you — now ${ordinal(rivalNowP)}, you're ${ordinal(usNowP)}${totalTeams ? ` of ${totalTeams}` : ''}.`,
          data: {
            saveId: String(season.save_id),
            seasonId: String(seasonId),
            snapshotId: String(snapshotId),
            rivalId: String(rival.id),
            rivalClub: rival.club_name,
          },
          teamColor,
        });
      }
    }
  } catch (err) {
    console.error('[pushTriggers] checkRivalTableCrossingAndPush failed:', err);
  }
}

/* ────────────────────────────────────────────────────────────────────────── */
/* missing_birth_date — one sticky alert per save, until every player has one */
/* ────────────────────────────────────────────────────────────────────────── */

/** One alert for every squad player without a birth date. Tapping it
 *  opens the first of them; the ids ride in data.playerIds so the sweep
 *  knows when they're all filled in. */
export function missingBirthDateMessage(m: { saveId: number; players: Array<{ id: number; name: string }>; teamColor?: string | null }): PushMessage {
  const ids = m.players.map((p) => p.id).sort((a, b) => a - b);
  const names = m.players.map((p) => p.name);
  const n = names.length;
  const listed = n <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${n - 3} more`;
  return {
    eventKey: `missing_birth_date:save:${m.saveId}:${ids.join(',')}`,
    category: 'missing_birth_date',
    title: n === 1 ? `⚠️ Missing birth date: ${names[0]}` : `⚠️ ${n} players missing a birth date`,
    body: `${listed} — add ${n === 1 ? 'it' : 'them'} to clear this.`,
    data: { saveId: String(m.saveId), playerName: names[0] ?? '', playerIds: ids.join(',') },
    teamColor: m.teamColor ?? undefined,
  };
}

/** The alert's key, or the first `key#2`, `key#3`… no row holds yet. An
 *  alert is keyed by its player ids, so a list that grows or shrinks back to
 *  an earlier one names an old, resolved alert's key: event_key is unique,
 *  so a rewrite onto it failed (logged in Postgres, Dec 27) and a new alert
 *  under it counted as "already sent" and was never raised. */
async function freeEventKey(db: Db, key: string, ownId?: number): Promise<string> {
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? key : `${key}#${n}`;
    const row = await db.get('SELECT id FROM push_events WHERE event_key = ?', candidate) as { id: number } | undefined;
    if (!row || (ownId != null && Number(row.id) === ownId)) return candidate;
  }
  return `${key}#${Date.now()}`;
}

const alertPlayerIds = (dataJson: string | null): number[] => {
  try {
    const d = JSON.parse(dataJson ?? '{}') as Record<string, string>;
    return String(d.playerIds ?? d.playerId ?? '').split(',').map(Number).filter((x) => x > 0);
  } catch { return []; }
};

/** A transfer that takes a player away from the club (as the ledger names them). */
export function isDepartureType(type: string | null | undefined): boolean {
  return ['loan out', 'loaned out', 'sold', 'released'].includes(String(type ?? '').trim().toLowerCase());
}

/**
 * The players among `ids` who are away without ever having played here: FM's
 * squad list still shows a loaned-out player, but one whose latest move in
 * this save is a departure (loan out / sold / released) and who has no
 * appearance in it isn't someone to chase a birth date for — or to list as
 * "not played yet". He counts again once he comes back and plays.
 */
export async function awayWithoutPlaying(db: Db, saveId: number, ids: number[]): Promise<Set<number>> {
  const away = new Set<number>();
  if (ids.length === 0) return away;
  const ph = ids.map(() => '?').join(',');
  const moves = (await db.all(
    `SELECT player_id, transfer_type FROM player_transfers WHERE save_id = ? AND player_id IN (${ph}) ORDER BY id`,
    saveId, ...ids,
  )) as Array<{ player_id: number; transfer_type: string }>;
  const latest = new Map<number, string>();
  for (const m of moves) latest.set(Number(m.player_id), m.transfer_type);
  const gone = [...latest].filter(([, type]) => isDepartureType(type)).map(([id]) => id);
  if (gone.length === 0) return away;
  const played = (await db.all(
    `SELECT DISTINCT mps.player_id FROM match_player_stats mps
       JOIN matches m ON m.id = mps.match_id
       JOIN seasons s ON s.id = m.season_id
       JOIN tenures t ON t.id = s.tenure_id
     WHERE t.save_id = ? AND mps.player_id IN (${gone.map(() => '?').join(',')})`,
    saveId, ...gone,
  )) as Array<{ player_id: number }>;
  const hasPlayed = new Set(played.map((r) => Number(r.player_id)));
  for (const id of gone) if (!hasPlayed.has(id)) away.add(id);
  return away;
}

/** For the squad the plugin just read. Players already in an open alert
 *  don't raise a new one; anyone new replaces the open alert with one
 *  covering everybody still missing. */
export async function checkMissingBirthDateAndPush(db: Db, saveId: number, playerIds: number[], teamColor?: string | null): Promise<number> {
  try {
    // Loaned out / sold without an appearance: nobody to ask a birth date for.
    const away = await awayWithoutPlaying(db, saveId, playerIds);
    playerIds = playerIds.filter((id) => !away.has(id));
    if (playerIds.length === 0) return 0;
    const missing = (await db.all(
      `SELECT id, name FROM players
       WHERE id IN (${playerIds.map(() => '?').join(',')})
         AND (birth_date IS NULL OR TRIM(birth_date) = '')
         AND (retired IS NULL OR retired = 0)
         AND (is_regen IS NULL OR is_regen = 0)
       ORDER BY name`,
      ...playerIds,
    )) as Array<{ id: number; name: string }>;
    if (missing.length === 0) return 0;
    const open = (await db.all(
      `SELECT id, data_json FROM push_events
       WHERE category = 'missing_birth_date' AND resolved_at IS NULL AND event_key LIKE ?`,
      `missing_birth_date:save:${saveId}:%`,
    )) as Array<{ id: number; data_json: string | null }>;
    const covered = new Set(open.flatMap((o) => alertPlayerIds(o.data_json)));
    if (missing.every((p) => covered.has(Number(p.id)))) return missing.length;
    // The new alert replaces the open ones, so it carries their players too.
    const union = [...new Set([...covered, ...missing.map((p) => Number(p.id))])];
    const awayToo = await awayWithoutPlaying(db, saveId, union);
    const all = union.filter((id) => !awayToo.has(id));
    if (all.length === 0) {
      for (const o of open) await db.run('UPDATE push_events SET resolved_at = CURRENT_TIMESTAMP WHERE id = ?', o.id);
      return 0;
    }
    const stillMissing = (await db.all(
      `SELECT id, name FROM players WHERE id IN (${all.map(() => '?').join(',')})
         AND (birth_date IS NULL OR TRIM(birth_date) = '') AND (is_regen IS NULL OR is_regen = 0) ORDER BY name`,
      ...all,
    )) as Array<{ id: number; name: string }>;
    for (const o of open) await db.run('UPDATE push_events SET resolved_at = CURRENT_TIMESTAMP WHERE id = ?', o.id);
    if (stillMissing.length === 0) return 0;
    const msg = missingBirthDateMessage({ saveId, players: stillMissing.map((p) => ({ id: Number(p.id), name: p.name })), teamColor });
    await sendPush(db, { ...msg, eventKey: await freeEventKey(db, msg.eventKey) });
    return stillMissing.length;
  } catch (err) {
    console.error('[pushTriggers] checkMissingBirthDateAndPush failed:', err);
    return 0;
  }
}

/** Resolves every open missing_birth_date alert whose players all have a
 *  birth date now, are marked as regens, or no longer exist (merged /
 *  deleted). */
export async function sweepResolvedBirthDatePushes(db: Db): Promise<{ resolved: number }> {
  try {
    const open = (await db.all(
      "SELECT id, event_key, data_json, team_color FROM push_events WHERE category = 'missing_birth_date' AND resolved_at IS NULL",
    )) as Array<{ id: number; event_key: string; data_json: string | null; team_color: string | null }>;
    let resolved = 0;
    for (const o of open) {
      const ids = alertPlayerIds(o.data_json);
      let left = ids.length === 0 ? [] : (await db.all(
        `SELECT id, name FROM players WHERE id IN (${ids.map(() => '?').join(',')})
           AND (birth_date IS NULL OR TRIM(birth_date) = '') AND (is_regen IS NULL OR is_regen = 0) ORDER BY name`,
        ...ids,
      )) as Array<{ id: number; name: string }>;
      // …and whoever went out on loan / was sold without ever playing here.
      const saveId = Number(o.event_key.match(/^missing_birth_date:save:(\d+):/)?.[1] ?? NaN);
      if (Number.isFinite(saveId) && left.length > 0) {
        const away = await awayWithoutPlaying(db, saveId, left.map((p) => Number(p.id)));
        left = left.filter((p) => !away.has(Number(p.id)));
      }
      if (left.length === 0) {
        await db.run('UPDATE push_events SET resolved_at = CURRENT_TIMESTAMP WHERE id = ?', o.id);
        resolved += 1;
        continue;
      }
      if (left.length < ids.length && Number.isFinite(saveId)) {
        // Fewer names than the alert carries: it is rewritten in place — the same
        // alert, no new notification.
        const msg = missingBirthDateMessage({ saveId, players: left.map((p) => ({ id: Number(p.id), name: p.name })), teamColor: o.team_color });
        const data = JSON.stringify(msg.data ?? {});
        // The shorter key can belong to an older (resolved) alert: take the next free one.
        const key = await freeEventKey(db, msg.eventKey, o.id);
        await db.run('UPDATE push_events SET event_key = ?, title = ?, body = ?, data_json = ? WHERE id = ?', key, msg.title, msg.body, data, o.id)
          .catch(() => db.run('UPDATE push_events SET title = ?, body = ?, data_json = ? WHERE id = ?', msg.title, msg.body, data, o.id));
      }
    }
    return { resolved };
  } catch (err) {
    console.error('[pushTriggers] sweepResolvedBirthDatePushes failed:', err);
    return { resolved: 0 };
  }
}
