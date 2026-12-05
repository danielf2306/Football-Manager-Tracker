/**
 * The goal check — why a season's top-scorer counts may be short.
 *
 * The Home "Top scorers" card (and every season total) adds up
 * `match_player_stats.goals`, each player's own row in each match. A match
 * also keeps its goal list (`match_goals`: scorer, minute, assister), and the
 * two can disagree — a FM27 report row can count a scorer short while the
 * goal list has him. This compares them, match by match and per player, and
 * lists players who may be one man stored twice (his goals split between the
 * rows). Read-only: it reports, nothing is changed.
 *
 * Pure — served by GET /api/matches/goal-check (src/goalCheckPage.ts).
 */

export interface GcMatch {
  id: number;
  date: string | null;
  opponent: string;
  competition: string;
  venue: string;
  goalsFor: number;
  goalsAgainst: number;
}
export interface GcRow { matchId: number; playerId: number; name: string; goals: number; assists: number }
export interface GcGoal { matchId: number; playerId: number | null; assistPlayerId: number | null; isOwnGoal: boolean }
export interface GcPlayer { id: number; name: string; fullName?: string | null; fmId?: number | null }

export type GcMatchIssue =
  /** The players' rows add up to fewer goals than we scored. */
  | 'rows-short'
  /** The players' rows add up to more goals than we scored. */
  | 'rows-over'
  /** We scored, but the match keeps no goal list. */
  | 'no-goal-list'
  /** The goal list names fewer goals than we scored. */
  | 'list-short';

export interface GcPlayerDiff { playerId: number; name: string; rowGoals: number; listGoals: number; rowAssists: number; listAssists: number }

export interface GcMatchReport extends GcMatch {
  rowGoals: number;
  listGoals: number;
  ownGoals: number;
  /** The goal list adds up to the score — its per-player counts can be trusted. */
  listComplete: boolean;
  issues: GcMatchIssue[];
  /** Players whose row and the goal list disagree (only where the list is complete). */
  players: GcPlayerDiff[];
}

export interface GcPlayerTotal {
  playerId: number;
  name: string;
  /** What the app shows today: the sum of his rows. */
  rowGoals: number;
  /** His goals in the goal lists (every match). */
  listGoals: number;
  /** The goal list where it adds up to the score, else his row — the likely true count. */
  likelyGoals: number;
  rowAssists: number;
  likelyAssists: number;
  /** Matches where his row and a complete goal list disagree. */
  matches: number;
}

export interface GcMaybeSame { a: GcPlayerTotal; b: GcPlayerTotal; why: string }

export interface GcSeasonReport {
  matchesChecked: number;
  /** Matches with an issue or a player difference. */
  matches: GcMatchReport[];
  /** Every scorer, the ones whose count would change first. */
  players: GcPlayerTotal[];
  maybeSame: GcMaybeSame[];
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The first-name part and surname of a name ("O. Glazer" → ["o", "glazer"], "Glazer" → ["", "glazer"]). */
function nameParts(name: string): [string, string] {
  const words = fold(name).split(' ').filter(Boolean);
  if (words.length === 0) return ['', ''];
  return [words.slice(0, -1).join(' '), words[words.length - 1]];
}

/** Two names that can be one man: same surname, and first names that agree (one missing, or an initial of the other). */
export function namesCouldMatch(a: string, b: string): boolean {
  const [fa, sa] = nameParts(a);
  const [fb, sb] = nameParts(b);
  if (!sa || sa !== sb) return false;
  if (fa === fb) return fold(a) !== fold(b) || a !== b;
  if (!fa || !fb) return true;
  return fa[0] === fb[0] && (fa.length === 1 || fb.length === 1 || fa === fb);
}

export function goalCheckSeason(matches: GcMatch[], rows: GcRow[], goals: GcGoal[], players: GcPlayer[] = []): GcSeasonReport {
  const rowsBy = new Map<number, GcRow[]>();
  for (const r of rows) (rowsBy.get(r.matchId) ?? rowsBy.set(r.matchId, []).get(r.matchId)!).push(r);
  const goalsBy = new Map<number, GcGoal[]>();
  for (const g of goals) (goalsBy.get(g.matchId) ?? goalsBy.set(g.matchId, []).get(g.matchId)!).push(g);

  const totals = new Map<number, GcPlayerTotal>();
  const total = (id: number, name: string) => {
    let t = totals.get(id);
    if (!t) totals.set(id, t = { playerId: id, name, rowGoals: 0, listGoals: 0, likelyGoals: 0, rowAssists: 0, likelyAssists: 0, matches: 0 });
    return t;
  };

  const reports: GcMatchReport[] = [];
  for (const m of matches) {
    const mr = rowsBy.get(m.id) ?? [];
    const mg = goalsBy.get(m.id) ?? [];
    const own = mg.filter((g) => g.isOwnGoal).length;
    const ours = mg.filter((g) => !g.isOwnGoal);
    const rowGoals = mr.reduce((n, r) => n + (r.goals || 0), 0);
    const listGoals = ours.length;
    const listComplete = mg.length > 0 && listGoals + own === m.goalsFor && ours.every((g) => g.playerId != null);
    const issues: GcMatchIssue[] = [];
    if (rowGoals + own < m.goalsFor) issues.push('rows-short');
    if (rowGoals + own > m.goalsFor) issues.push('rows-over');
    if (m.goalsFor > 0 && mg.length === 0) issues.push('no-goal-list');
    else if (m.goalsFor > 0 && listGoals + own < m.goalsFor) issues.push('list-short');

    const listCount = new Map<number, number>();
    const listAst = new Map<number, number>();
    for (const g of ours) {
      if (g.playerId != null) listCount.set(g.playerId, (listCount.get(g.playerId) ?? 0) + 1);
      if (g.assistPlayerId != null) listAst.set(g.assistPlayerId, (listAst.get(g.assistPlayerId) ?? 0) + 1);
    }
    const names = new Map<number, string>(mr.map((r) => [r.playerId, r.name]));
    const ids = new Set<number>([...mr.map((r) => r.playerId), ...listCount.keys(), ...listAst.keys()]);
    const diffs: GcPlayerDiff[] = [];
    for (const id of ids) {
      const row = mr.find((r) => r.playerId === id);
      const name = names.get(id) ?? players.find((p) => p.id === id)?.name ?? `#${id}`;
      const rg = row?.goals || 0, ra = row?.assists || 0;
      const lg = listCount.get(id) ?? 0, la = listAst.get(id) ?? 0;
      const t = total(id, name);
      t.rowGoals += rg; t.rowAssists += ra; t.listGoals += lg;
      // Assists are counted from the list only when it names every assister it could — a list
      // with no assisters at all says nothing about them.
      const astKnown = listComplete && ours.some((g) => g.assistPlayerId != null);
      t.likelyGoals += listComplete ? lg : rg;
      t.likelyAssists += astKnown ? la : ra;
      if (listComplete && (rg !== lg || (astKnown && ra !== la))) {
        t.matches++;
        diffs.push({ playerId: id, name, rowGoals: rg, listGoals: lg, rowAssists: ra, listAssists: astKnown ? la : ra });
      }
    }
    if (issues.length > 0 || diffs.length > 0) {
      reports.push({ ...m, rowGoals, listGoals, ownGoals: own, listComplete, issues, players: diffs.sort((a, b) => a.name.localeCompare(b.name)) });
    }
  }

  const playerList = [...totals.values()]
    .filter((t) => t.rowGoals > 0 || t.listGoals > 0 || t.likelyGoals > 0)
    .sort((a, b) => Math.abs(b.likelyGoals - b.rowGoals) - Math.abs(a.likelyGoals - a.rowGoals) || b.likelyGoals - a.likelyGoals || a.name.localeCompare(b.name));

  // One man, two rows: same FM id, or names that can be one man (with the full names too).
  const meta = new Map(players.map((p) => [p.id, p]));
  const everyone = [...totals.values()];
  const maybeSame: GcMaybeSame[] = [];
  for (let i = 0; i < everyone.length; i++) {
    for (let j = i + 1; j < everyone.length; j++) {
      const a = everyone[i], b = everyone[j];
      const pa = meta.get(a.playerId), pb = meta.get(b.playerId);
      let why = '';
      if (pa?.fmId && pb?.fmId && pa.fmId === pb.fmId) why = 'same FM id';
      else if (pa?.fmId && pb?.fmId && pa.fmId !== pb.fmId) continue; // two FM ids: two men
      else {
        const namesA = [a.name, pa?.fullName].filter(Boolean) as string[];
        const namesB = [b.name, pb?.fullName].filter(Boolean) as string[];
        if (namesA.some((x) => namesB.some((y) => namesCouldMatch(x, y)))) why = 'similar name';
      }
      if (!why) continue;
      // Two men who played in the same match aren't one man.
      const together = matches.some((m) => {
        const r = rowsBy.get(m.id) ?? [];
        return r.some((x) => x.playerId === a.playerId) && r.some((x) => x.playerId === b.playerId);
      });
      if (together) continue;
      maybeSame.push(a.rowGoals >= b.rowGoals ? { a, b, why } : { a: b, b: a, why });
    }
  }

  return { matchesChecked: matches.length, matches: reports, players: playerList, maybeSame };
}

export const ISSUE_LABEL: Record<GcMatchIssue, string> = {
  'rows-short': "players' rows short of the score",
  'rows-over': "players' rows over the score",
  'no-goal-list': 'no goal list',
  'list-short': 'goal list short of the score',
};
