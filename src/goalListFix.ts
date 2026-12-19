/**
 * Player goal counts follow the match goal list.
 *
 * Every season total adds up `match_player_stats.goals` (each player's own
 * row per match), while the match also keeps its goal list (`match_goals`).
 * A FM27 report row can count a scorer short while the goal list has him, so
 * where the list is COMPLETE — its goals plus their own goals add up to our
 * score and every goal of ours names a scorer — each player's row takes his
 * count in the list:
 *  - goals: set to the list's count (raised or lowered);
 *  - assists: only when the list names assisters, and only RAISED to the
 *    list's count (an assist the list doesn't carry may still be right);
 *  - a list scorer / assister with no row in that match gets one.
 * Matches whose list doesn't add up are left alone.
 *
 * Pure — run by `syncGoalsFromGoalLists()` in server.ts (boot, after uploads,
 * plugin batches and match edits). The goal check report
 * (src/goalCheck.ts) uses the same completeness rule.
 */

export interface GlMatch { id: number; goalsFor: number }
export interface GlRow { matchId: number; playerId: number; goals: number; assists: number }
export interface GlGoal { matchId: number; playerId: number | null; assistPlayerId: number | null; isOwnGoal: boolean }

export interface GlChange {
  matchId: number;
  playerId: number;
  goals: number;
  assists: number;
  /** No row yet — insert one. */
  insert: boolean;
}

/** The goal list adds up to the score and names every scorer of ours. */
export function goalListComplete(goalsFor: number, goals: GlGoal[]): boolean {
  if (goals.length === 0) return false;
  const own = goals.filter((g) => g.isOwnGoal).length;
  const ours = goals.filter((g) => !g.isOwnGoal);
  return ours.length + own === goalsFor && ours.every((g) => g.playerId != null);
}

/** Whether a goal list sent for a match already in the app can be taken:
 *  its goals (ours plus their own goals, missed penalties left out) must not
 *  outnumber our score. FM's match events can list an own goal by one of our
 *  players as an ordinary goal of his (Cagliari 0-1, Feyenoord 0-1); taking
 *  such a list gave a 0-goal match a scorer, and since the app only fills a
 *  list when it has none, a goal deleted by hand came back on the next sync. */
export function incomingGoalsFitScore(
  goalsFor: number | null | undefined,
  events: Array<{ is_penalty_missed?: unknown }>,
): boolean {
  const score = Number(goalsFor);
  if (!Number.isFinite(score) || score < 0) return false;
  return events.filter((e) => !e?.is_penalty_missed).length <= score;
}

/** A goal list can name a player id whose row is gone (a player deleted
 *  before deletes cleared his goals). Such an id is no player: a scorer
 *  that's gone leaves the list incomplete (the match is skipped), an
 *  assister that's gone counts as no assister. Without this the sync wrote
 *  a match_player_stats row for the gone id, the foreign key refused it and
 *  every boot's sync stopped there. `knownPlayers` = ids in players. */
export function withoutGonePlayers(goals: GlGoal[], knownPlayers: Set<number>): GlGoal[] {
  return goals.map((g) => ({
    ...g,
    playerId: g.playerId != null && knownPlayers.has(g.playerId) ? g.playerId : null,
    assistPlayerId: g.assistPlayerId != null && knownPlayers.has(g.assistPlayerId) ? g.assistPlayerId : null,
  }));
}

/** app_config key: a JSON array of match ids whose stored goal counts the
 *  owner chose to keep as they are, whatever their goal list says (decided
 *  2026-12-12: Shimshon 6-1, Maccabi Jaffa 2-0). The sync never touches
 *  them. */
export const GOAL_SYNC_KEEP_KEY = 'goal_sync_keep_matches';

/** The kept match ids from that app_config value; anything unreadable is none. */
export function parseKeptMatches(value: string | null | undefined): Set<number> {
  if (!value) return new Set();
  try {
    const arr = JSON.parse(value);
    return new Set(Array.isArray(arr) ? arr.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
  } catch {
    return new Set();
  }
}

export function goalListPlan(matches: GlMatch[], rows: GlRow[], goals: GlGoal[]): GlChange[] {
  const rowsBy = new Map<number, GlRow[]>();
  for (const r of rows) (rowsBy.get(r.matchId) ?? rowsBy.set(r.matchId, []).get(r.matchId)!).push(r);
  const goalsBy = new Map<number, GlGoal[]>();
  for (const g of goals) (goalsBy.get(g.matchId) ?? goalsBy.set(g.matchId, []).get(g.matchId)!).push(g);

  const out: GlChange[] = [];
  for (const m of matches) {
    const mg = goalsBy.get(m.id) ?? [];
    if (!goalListComplete(m.goalsFor, mg)) continue;
    const ours = mg.filter((g) => !g.isOwnGoal);
    const scored = new Map<number, number>();
    const assisted = new Map<number, number>();
    for (const g of ours) {
      scored.set(g.playerId!, (scored.get(g.playerId!) ?? 0) + 1);
      if (g.assistPlayerId != null) assisted.set(g.assistPlayerId, (assisted.get(g.assistPlayerId) ?? 0) + 1);
    }
    const assistsKnown = assisted.size > 0;
    const mr = rowsBy.get(m.id) ?? [];
    const byPlayer = new Map(mr.map((r) => [r.playerId, r]));
    const ids = new Set<number>([...byPlayer.keys(), ...scored.keys(), ...assisted.keys()]);
    for (const id of [...ids].sort((a, b) => a - b)) {
      const row = byPlayer.get(id);
      const rg = row?.goals || 0, ra = row?.assists || 0;
      const goalsTo = scored.get(id) ?? 0;
      const assistsTo = assistsKnown ? Math.max(ra, assisted.get(id) ?? 0) : ra;
      if (!row) {
        if (goalsTo > 0 || assistsTo > 0) out.push({ matchId: m.id, playerId: id, goals: goalsTo, assists: assistsTo, insert: true });
      } else if (goalsTo !== rg || assistsTo !== ra) {
        out.push({ matchId: m.id, playerId: id, goals: goalsTo, assists: assistsTo, insert: false });
      }
    }
  }
  return out;
}
