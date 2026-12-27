/* ──────────────────────────────────────────────────────────────────────────
   statsSections — the pure data layer for the redesigned Statistics screen.

   Mirrors the design handoff's `window.STATS` (stats-data.js): it turns the
   season-stats payload (matches + players + team aggregates) into the small
   view-models the Summary screen and StatsKit cards render. Everything here is
   pure and deterministic so it can be unit-tested without React.

   The prototype synthesised per-match ratings/cards because its mock had detail
   for only one match. In production every match already ships `player_stats`
   with real `rating` / `yellow_cards` / `red_cards` (see the season-stats
   endpoint in server.ts), so these functions read the real fields directly.
   ────────────────────────────────────────────────────────────────────── */

import { playerDisplayName } from './playerDisplay';

export type Result = 'W' | 'D' | 'L';

export type SPlayerStat = {
  name: string;
  goals?: number;
  assists?: number;
  rating?: number;
  yellow_cards?: number;
  red_cards?: number;
};

export type SMatch = {
  opponent?: string;
  competition?: string;
  goals_for: number;
  goals_against: number;
  venue?: 'home' | 'away' | 'neutral';
  match_date?: string | null;
  possession?: number;
  xg?: number;
  player_stats?: SPlayerStat[];
};

/** A match with the cheap derived fields the sections lean on. */
export type NormMatch = SMatch & { res: Result; gd: number; pts: number };

export type SPlayer = {
  name: string;
  goals: number;
  assists?: number;
  matches_played?: number;
  avg_rating?: number | null;
};

export type TeamAgg = {
  average_possession?: string | number | null;
  xg?: string | number | null;
  shot_conversion?: string | number | null;
  oppda?: string | number | null;
};

/* ── helpers ──────────────────────────────────────────────────────────── */

export function resultOf(m: { goals_for: number; goals_against: number }): Result {
  return m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
}

/** Add res / gd / pts to each match. Order is preserved. */
export function normalizeMatches(matches: SMatch[]): NormMatch[] {
  return matches.map((m) => {
    const res = resultOf(m);
    return { ...m, res, gd: m.goals_for - m.goals_against, pts: res === 'W' ? 3 : res === 'D' ? 1 : 0 };
  });
}

export type Record = {
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
  ppg: number;
  winPct: number;
};

/** Win/draw/loss record + points + per-game rates for any set of matches. */
export function recordOf(rows: SMatch[]): Record {
  let w = 0, d = 0, l = 0, gf = 0, ga = 0;
  for (const m of rows) {
    const r = resultOf(m);
    if (r === 'W') w++; else if (r === 'D') d++; else l++;
    gf += m.goals_for;
    ga += m.goals_against;
  }
  const p = rows.length;
  const pts = w * 3 + d;
  return {
    p, w, d, l, gf, ga,
    gd: gf - ga,
    pts,
    ppg: p ? +(pts / p).toFixed(2) : 0,
    winPct: p ? Math.round((w / p) * 100) : 0,
  };
}

/** Sort matches chronologically (oldest → newest). Undated rows keep their
 *  relative order at the end, matching how the season list is presented. */
export function chronological<T extends { match_date?: string | null }>(matches: T[]): T[] {
  return [...matches].sort((a, b) => {
    const rawA = a.match_date ? Date.parse(a.match_date) : NaN;
    const ta = Number.isFinite(rawA) ? rawA : Infinity;
    const rawB = b.match_date ? Date.parse(b.match_date) : NaN;
    const tb = Number.isFinite(rawB) ? rawB : Infinity;
    if (ta !== tb) return ta - tb;
    return 0;
  });
}

/** The last `n` results, oldest → newest, for the form strip. */
export function formOf(matches: SMatch[], n = 5): Result[] {
  return chronological(matches).slice(-n).map(resultOf);
}

/* ── verdict (hero ring + record) ─────────────────────────────────────── */

export type Verdict = Record & { form: Result[]; pos?: number | null };

/** The Summary hero: overall record, win%, points, GD and recent form.
 *  League position isn't derivable from match rows, so the caller may pass it
 *  in from the league snapshots / team aggregate. */
export function seasonVerdict(matches: SMatch[], pos?: number | null): Verdict {
  return { ...recordOf(matches), form: formOf(matches, 5), pos: pos ?? null };
}

/** A UEFA competition proper — Champions / Europa / Conference League, its
 *  league phase and knockouts — never its qualifiers (English or Hebrew). */
export function isUefaProper(name: string | null | undefined): boolean {
  const k = String(name ?? '').toLowerCase();
  if (!k || k.includes('qualif') || k.includes('מוקדמות')) return false;
  return k.includes('champions league') || k.includes('europa league') || k.includes('conference league')
    || k.includes('ליגת האלופות') || k.includes('הליגה האירופית') || k.includes('קונפרנס');
}

/** Short label of a UEFA competition proper ("UEL"), null for anything else. */
export function uefaShort(name: string | null | undefined): string | null {
  if (!isUefaProper(name)) return null;
  const k = String(name).toLowerCase();
  if (k.includes('champions') || k.includes('האלופות')) return 'UCL';
  if (k.includes('europa') || k.includes('האירופית')) return 'UEL';
  return 'UECL';
}

/** A UEFA competition proper's LEAGUE PHASE match: the phase runs September
 *  to January, the knockouts (play-offs on) from February. Undated → counted. */
export function isUefaLeaguePhase(m: SMatch): boolean {
  if (!isUefaProper(m.competition)) return false;
  const t = m.match_date ? Date.parse(m.match_date) : NaN;
  if (Number.isNaN(t)) return true;
  const month = new Date(t).getUTCMonth() + 1;
  return month >= 7 || month === 1;
}

export type SeasonHero = Record & {
  /** The league's points (its table row when there is one), 3 / 1 / 0. */
  leaguePts: number;
  /** The UEFA league phase's points, 3 / 1 / 0 — knockouts and qualifiers
   *  don't count; null when we played no league-phase match. */
  euroPts: number | null;
  euroLabel: string | null;
};

/** The Summary hero: the record (W-D-L, goals, win %) over EVERY competitive
 *  match of the season — friendlies out — with the points kept apart: the
 *  league's (3 / 1 / 0, from its table row when given) and the UEFA league
 *  phase's (3 / 1 / 0). PPG stays the league's. */
export function seasonHero(league: Record, matches: SMatch[]): SeasonHero {
  const all = recordOf(matches.filter((m) => !/friendl/i.test(String(m.competition ?? ''))));
  const eu = matches.filter(isUefaLeaguePhase);
  const euRec = recordOf(eu);
  const labels = [...new Set(eu.map((m) => uefaShort(m.competition)).filter((x): x is string => !!x))];
  return {
    ...all,
    pts: league.pts,
    ppg: league.ppg,
    leaguePts: league.pts,
    euroPts: eu.length ? euRec.w * 3 + euRec.d : null,
    euroLabel: eu.length ? labels.join('/') : null,
  };
}

/* ── headline metrics (4-up) ──────────────────────────────────────────── */

export type HeadlineMetric = { key: string; label: string; value: string; accent: boolean };

function num(v: string | number | null | undefined): number {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/** The four headline tiles. Possession / xG are accent-tinted (our identity),
 *  conversion / PPDA stay neutral — mirroring the design's `hl4`. */
export function headlineMetrics(team: TeamAgg | null | undefined): HeadlineMetric[] {
  const t = team ?? {};
  return [
    { key: 'poss', label: 'Poss', value: `${num(t.average_possession)}%`, accent: true },
    { key: 'xgm', label: 'xG/m', value: num(t.xg).toFixed(2), accent: true },
    { key: 'conv', label: 'Conv', value: `${num(t.shot_conversion)}%`, accent: false },
    { key: 'ppda', label: 'PPDA', value: `${num(t.oppda)}`, accent: false },
  ];
}

/* ── notable highlights (standouts strip) ─────────────────────────────── */

export function topScorer(players: SPlayer[]): SPlayer | null {
  let best: SPlayer | null = null;
  for (const p of players) {
    if ((p.goals ?? 0) <= 0) continue;
    if (!best || p.goals > best.goals) best = p;
  }
  return best;
}

export type Margin = { gf: number; ga: number; gd: number; opponent?: string };

/** Biggest win by goal difference (ties broken by goals scored). */
export function biggestWin(matches: SMatch[]): Margin | null {
  let best: Margin | null = null;
  for (const m of matches) {
    if (m.goals_for <= m.goals_against) continue;
    const gd = m.goals_for - m.goals_against;
    if (!best || gd > best.gd || (gd === best.gd && m.goals_for > best.gf)) {
      best = { gf: m.goals_for, ga: m.goals_against, gd, opponent: m.opponent };
    }
  }
  return best;
}

/** Longest run of consecutive wins, walking matches in chronological order. */
export function longestWinStreak(matches: SMatch[]): number {
  let best = 0, cur = 0;
  for (const m of chronological(matches)) {
    if (resultOf(m) === 'W') { cur++; best = Math.max(best, cur); } else cur = 0;
  }
  return best;
}

/** Longest unbeaten run (wins + draws), chronological. */
export function longestUnbeaten(matches: SMatch[]): number {
  let best = 0, cur = 0;
  for (const m of chronological(matches)) {
    if (resultOf(m) !== 'L') { cur++; best = Math.max(best, cur); } else cur = 0;
  }
  return best;
}

export function cleanSheets(matches: SMatch[]): number {
  return matches.reduce((n, m) => n + (m.goals_against === 0 ? 1 : 0), 0);
}

export type Standout = { cat: string; to: string; tint: string; big: string; sub: string };

/** The Summary "standouts this season" tiles — one notable number pulled from a
 *  few categories, each linking to its category. Only tiles whose underlying
 *  stat exists are returned, so a thin season never shows an empty card. */
export function summaryStandouts(matches: SMatch[], players: SPlayer[]): Standout[] {
  const out: Standout[] = [];
  const scorer = topScorer(players);
  if (scorer) {
    out.push({ cat: 'Players · Goals', to: 'playersCat', tint: 'var(--gold)', big: String(scorer.goals), sub: `${playerDisplayName(scorer.name)} goals — top scorer` });
  }
  const home = recordOf(matches.filter((m) => m.venue === 'home'));
  if (home.p > 0) {
    out.push({ cat: 'Match Analysis', to: 'analysisCat', tint: 'var(--sky)', big: `${home.winPct}%`, sub: 'Home win rate' });
  }
  const bw = biggestWin(matches);
  if (bw) {
    out.push({ cat: 'Streaks & Records', to: 'streaksCat', tint: 'var(--pos)', big: `${bw.gf}–${bw.ga}`, sub: `Biggest win${bw.opponent ? ' · ' + bw.opponent : ''}` });
  }
  const cs = cleanSheets(matches);
  if (matches.length > 0) {
    out.push({ cat: 'Playing Style', to: 'playingStyleCat', tint: 'var(--accent-strong, var(--accent))', big: String(cs), sub: `Clean sheets in ${matches.length}` });
  }
  return out;
}
