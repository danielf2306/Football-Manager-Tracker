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
