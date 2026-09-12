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
