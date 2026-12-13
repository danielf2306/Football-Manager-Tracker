import { canonicalClubName, normalizeClubKey } from './clubNames';

/** Table <-> match club key: the same canonicaliser the ingest uses, so OCR
 *  variants ("F.C. Ashdod" / "FC Ashdod", "Man City" / "Manchester City")
 *  still find each other. */
const clubKey = (name: string) => normalizeClubKey(canonicalClubName(name));

/* ──────────────────────────────────────────────────────────────────────────
   seasonReview — the end-of-season analysis behind the Season Review page.

   Pure: the server loads one season's rows and hands them in; everything
   here is arithmetic over those rows, so every rule is unit-tested and the
   thresholds below are the single place the criteria live.

   Data limits worth knowing (they shape the rules):
   · Our goals carry a minute (match_goals). The opponent's goals carry a
     minute ONLY for matches against a marked rival (match_opposition_goals).
     So a full in-match timeline — "we were 0-1 down and won" — exists only
     where both sides' minutes are complete; everywhere else we use rules
     that need our minutes alone (e.g. the game-winning goal).
   · There is no opponent xG. "Against the run of play" is judged on our xG
     against our own goals, and on possession.
   · "Upsets" need a league table uploaded for the season; opponents are
     matched to it by name.
   ────────────────────────────────────────────────────────────────────── */

// ── Thresholds (the criteria) ─────────────────────────────────────────────
/** A goal from this minute on counts as "late". */
export const LATE_MINUTE = 80;
/** Beat a team that finished at least this many places above us. */
export const SCALP_MIN_GAP = 1;
/** Lost to a team that finished at least this many places below us. */
export const SHOCK_MIN_GAP = 5;
/** Fallback scalp when nobody finished above us: a win over a top-N side. */
export const SCALP_TOP_N = 4;
/** Smash & grab / robbed: goals vs xG gap. */
export const XG_GAP = 1.5;
/** Smash & grab: won with at most this much possession. */
export const LOW_POSSESSION = 40;
/** Robbed: lost with at least this much possession. */
export const HIGH_POSSESSION = 60;
/** Form windows on the season arc. */
export const FORM_WINDOW = 5;
/** Most improved: rated apps needed in BOTH seasons, and the minimum rise. */
export const IMPROVED_MIN_APPS = 5;
export const IMPROVED_MIN_DELTA = 0.2;
/** How many cards each list shows. */
export const TOP_N = 3;
/** First half vs second half: a points-per-game swing this big is a trend. */
export const HALF_PPG_SWING = 0.3;
/** Home / away and month verdicts need at least this many matches. */
export const SPLIT_MIN_MATCHES = 5;
export const MONTH_MIN_MATCHES = 3;
/** Fortress = home win rate at least this (with SPLIT_MIN_MATCHES home games). */
export const FORTRESS_WIN_RATE = 0.7;
/** Breakthrough (youth players only): minimum appearances this season. */
export const BREAKTHROUGH_MIN_APPS = 5;
/** Signing of the season: minimum appearances in the debut season. */
export const SIGNING_MIN_APPS = 10;
/** Milestones crossed during the season (save totals). */
export const APP_MILESTONES = [50, 100, 150, 200, 250, 300, 400, 500];
export const GOAL_MILESTONES = [25, 50, 75, 100, 150, 200, 250, 300];
export const ASSIST_MILESTONES = [25, 50, 75, 100, 150, 200];
/** Goal-timing buckets (start minute of each 15-minute slice). */
export const TIMING_BUCKETS = [1, 16, 31, 46, 61, 76];

// ── Inputs ────────────────────────────────────────────────────────────────
export type RvMatch = {
  id: number;
  opponent: string;
  competition: string | null;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: string | null;
  xg: number | null;
  possession: number | null;
  penalties_won?: number | null;
  penalties_scored?: number | null;
  pass_accuracy?: number | null;
  total_shots?: number | null;
  shots_on_target?: number | null;
  corners?: number | null;
  clear_cut_chances?: number | null;
};
export type RvGoal = {
  match_id: number;
  player_id: number | null;
  player_name: string | null;
  minute: number | null;
  is_penalty: number;
  is_own_goal: number;
  assist_name: string | null;
};
export type RvOppGoal = { match_id: number; minute: number | null };
export type RvApp = {
  match_id: number;
  player_id: number;
  player_name: string;
  goals: number;
  assists: number;
  rating: number | null;
  /** Recorded position for the match — "S1"…"S9" marks a bench slot when
   *  the upload kept it. */
  position?: string | null;
};
/** Save totals for one player from the seasons BEFORE this one. */
export type RvPrior = { player_id: number; apps: number; goals: number; assists: number };
/** Every season of the save with its results — feeds "vs the save's best". */
export type RvSaveSeason = { id: number; name: string; results: Array<{ gf: number; ga: number }> };
export type RvTableRow = { team_name: string; position: number };

export type RvInput = {
  /** Chronological (oldest first). */
  matches: RvMatch[];
  goals: RvGoal[];
  oppGoals: RvOppGoal[];
  apps: RvApp[];
  /** Previous season's appearances — feeds "most improved". */
  prevApps: RvApp[];
  /** Final (latest) league table of the season, if one was uploaded. */
  table: RvTableRow[] | null;
  teamName: string | null;
  leagueName: string | null;
  /** Every competition name the app treats as a league (src/leagues.ts
   *  LEAGUE_COMPETITIONS). A match counts as a league match when its
   *  competition is the season's league OR one of these. */
  leagueCompetitions?: string[];
  /** Optional extras (older callers can omit them). */
  prevMatches?: RvMatch[];
  prior?: RvPrior[];
  /** How many seasons of the save came before this one (with matches).
   *  0 = the save's first season, where everyone is "new" — so the
   *  signing award is skipped. */
  earlierSeasons?: number;
  youthIds?: number[];
  saveSeasons?: RvSaveSeason[];
  seasonId?: number;
};

// ── Outputs ───────────────────────────────────────────────────────────────
export type Result = 'W' | 'D' | 'L';
export type RvCard = {
  matchId: number;
  opponent: string;
  competition: string | null;
  date: string | null;
  venue: string | null;
  gf: number;
  ga: number;
  result: Result;
  /** One line saying why this match is on the list. */
  note: string;
};
export type RvStreak = {
  length: number;
  from: { matchId: number; opponent: string; date: string | null } | null;
  to: { matchId: number; opponent: string; date: string | null } | null;
};
export type RvArcPoint = {
  matchId: number;
  n: number;
  opponent: string;
  result: Result;
  gf: number;
  ga: number;
  points: number;
  cumPoints: number;
};
export type RvAward = {
  key: string;
  title: string;
  player: string;
  value: string;
  note: string;
};
export type RvFact = { key: string; text: string };
export type RvSplit = {
  played: number; w: number; d: number; l: number; gf: number; ga: number;
  ppg: number; winRate: number;
};
export type RvMetric = {
  key: string; label: string; unit: string; current: number | null; previous: number | null;
  currentN: number; previousN: number; higherIsBetter: boolean;
};
export type RvRank = { key: string; label: string; rank: number; of: number; value: string; best: string };

export type SeasonReview = {
  matchesPlayed: number;
  table: { ourPosition: number | null; teams: number } | null;
  upsets: { scalps: RvCard[]; shocks: RvCard[]; scalpMode: 'above' | 'top' };
  runOfPlay: { smashAndGrab: RvCard[]; robbed: RvCard[]; statsMatches: number };
  drama: {
    comebacks: RvCard[];
    blownLeads: RvCard[];
    lateWinners: RvCard[];
    lateEqualisers: RvCard[];
    timelineMatches: number;
  };
  matchOfTheSeason: (RvCard & { score: number; reasons: string[] }) | null;
  arc: {
    /** 'none' = fewer than FORM_WINDOW league matches found — cumulative
     *  points across cups and Europe would be meaningless, so no arc. */
    scope: 'league' | 'none';
    points: RvArcPoint[];
    best: { start: number; end: number; points: number } | null;
    worst: { start: number; end: number; points: number } | null;
  };
  streaks: {
    wins: RvStreak;
    unbeaten: RvStreak;
    cleanSheets: RvStreak;
    scoring: RvStreak;
    winless: RvStreak;
    losses: RvStreak;
  };
  awards: RvAward[];
  facts: RvFact[];
  extremes: { biggestWin: RvCard | null; heaviestDefeat: RvCard | null; highestScoring: RvCard | null };
  halves: { first: RvSplit; second: RvSplit; verdict: 'improved' | 'faded' | 'steady'; scope: 'league' | 'all' } | null;
  homeAway: { home: RvSplit; away: RvSplit; neutral: RvSplit | null; tags: string[] };
  months: Array<RvSplit & { month: string }>;
  bestMonth: string | null;
  worstMonth: string | null;
  breakthrough: Array<{ player: string; playerId: number; kind: 'youth'; apps: number; goals: number; assists: number; rating: number | null }>;
  milestones: Array<{ player: string; playerId: number; kind: 'apps' | 'goals' | 'assists'; milestone: number; total: number }>;
  goalTiming: { buckets: Array<{ from: number; to: number; goals: number }>; timed: number; total: number };
  saveRank: { seasons: number; ranks: RvRank[] } | null;
  metrics: RvMetric[];
};

function split(ms: RvMatch[]): RvSplit {
  const w = ms.filter((m) => resultOf(m) === 'W').length;
  const d = ms.filter((m) => resultOf(m) === 'D').length;
  const l = ms.length - w - d;
  const gf = ms.reduce((a, m) => a + m.goals_for, 0);
  const ga = ms.reduce((a, m) => a + m.goals_against, 0);
  return {
    played: ms.length, w, d, l, gf, ga,
    ppg: ms.length ? (w * 3 + d) / ms.length : 0,
    winRate: ms.length ? w / ms.length : 0,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────
export function resultOf(m: { goals_for: number; goals_against: number }): Result {
  return m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
}
const pts = (r: Result) => (r === 'W' ? 3 : r === 'D' ? 1 : 0);
const known = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const ord = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function card(m: RvMatch, note: string): RvCard {
  return {
    matchId: m.id,
    opponent: m.opponent,
    competition: m.competition,
    date: m.match_date,
    venue: m.venue,
    gf: m.goals_for,
    ga: m.goals_against,
    result: resultOf(m),
    note,
  };
}

type Timeline = {
  /** Our goals in minute order — only when every one has a minute. */
  ours: RvGoal[] | null;
  /** Both sides in minute order — only when every goal has a minute. */
  full: Array<{ side: 'us' | 'them'; minute: number; goal?: RvGoal }> | null;
};

function buildTimeline(m: RvMatch, goals: RvGoal[], opp: RvOppGoal[]): Timeline {
  const mine = goals.filter((g) => known(g.minute));
  const ours = mine.length === m.goals_for && goals.length === m.goals_for
    ? [...mine].sort((a, b) => (a.minute as number) - (b.minute as number))
    : null;
  const theirs = opp.filter((g) => known(g.minute));
  const oppComplete = m.goals_against === 0 || (theirs.length === m.goals_against && opp.length === m.goals_against);
  if (!ours || !oppComplete) return { ours, full: null };
  const full = [
    ...ours.map((g) => ({ side: 'us' as const, minute: g.minute as number, goal: g })),
    ...theirs.map((g) => ({ side: 'them' as const, minute: g.minute as number })),
  ].sort((a, b) => a.minute - b.minute);
  return { ours, full };
}

/** The game-winning goal: in a win, our goal that put us one ahead of the
 *  opponent's FINAL total — i.e. our (goals_against + 1)-th goal. Needs
 *  only our own minutes. */
function gameWinner(m: RvMatch, tl: Timeline): RvGoal | null {
  if (resultOf(m) !== 'W' || !tl.ours) return null;
  return tl.ours[m.goals_against] ?? null;
}

function scorerName(g: RvGoal | null | undefined): string {
  if (!g) return 'Unknown';
  if (g.is_own_goal) return 'an own goal';
  return g.player_name ?? 'Unknown';
}

function streak(matches: RvMatch[], pred: (m: RvMatch) => boolean): RvStreak {
  let best: RvStreak = { length: 0, from: null, to: null };
  let start = -1;
  for (let i = 0; i <= matches.length; i++) {
    const ok = i < matches.length && pred(matches[i]);
    if (ok && start < 0) start = i;
    if (!ok && start >= 0) {
      const len = i - start;
      if (len > best.length) {
        const a = matches[start];
        const b = matches[i - 1];
        best = {
          length: len,
          from: { matchId: a.id, opponent: a.opponent, date: a.match_date },
          to: { matchId: b.id, opponent: b.opponent, date: b.match_date },
        };
      }
      start = -1;
    }
  }
  return best;
}

// ── The review ────────────────────────────────────────────────────────────
export function buildSeasonReview(input: RvInput): SeasonReview {
  const matches = input.matches;
  const goalsByMatch = new Map<number, RvGoal[]>();
  for (const g of input.goals) {
    const l = goalsByMatch.get(g.match_id) ?? [];
    l.push(g);
    goalsByMatch.set(g.match_id, l);
  }
  const oppByMatch = new Map<number, RvOppGoal[]>();
  for (const g of input.oppGoals) {
    const l = oppByMatch.get(g.match_id) ?? [];
    l.push(g);
    oppByMatch.set(g.match_id, l);
  }
  const timelines = new Map<number, Timeline>();
  for (const m of matches) {
    timelines.set(m.id, buildTimeline(m, goalsByMatch.get(m.id) ?? [], oppByMatch.get(m.id) ?? []));
  }

  // ── League table positions ──
  let ourPos: number | null = null;
  const posByKey = new Map<string, number>();
  if (input.table && input.table.length) {
    for (const r of input.table) posByKey.set(clubKey(r.team_name), r.position);
    if (input.teamName) ourPos = posByKey.get(clubKey(input.teamName)) ?? null;
  }
  const oppPos = (m: RvMatch): number | null => posByKey.get(clubKey(m.opponent)) ?? null;
  const teams = input.table?.length ?? 0;

  // ── 1. Upsets ──
  let scalps: RvCard[] = [];
  let shocks: RvCard[] = [];
  let scalpMode: 'above' | 'top' = 'above';
  if (ourPos != null) {
    const us = ourPos;
    const above = matches
      .filter((m) => resultOf(m) === 'W')
      .map((m) => ({ m, p: oppPos(m) }))
      .filter((x): x is { m: RvMatch; p: number } => x.p != null && us - x.p >= SCALP_MIN_GAP)
      .sort((a, b) => (us - b.p) - (us - a.p) || (b.m.goals_for - b.m.goals_against) - (a.m.goals_for - a.m.goals_against));
    if (above.length) {
      scalps = above.slice(0, TOP_N).map(({ m, p }) =>
        card(m, `They finished ${ord(p)} — ${us - p} place${us - p === 1 ? '' : 's'} above you (${ord(us)})`));
    } else if (us === 1) {
      // Nobody finished above us (champions) — the best sides we beat.
      scalpMode = 'top';
      scalps = matches
        .filter((m) => resultOf(m) === 'W')
        .map((m) => ({ m, p: oppPos(m) }))
        .filter((x): x is { m: RvMatch; p: number } => x.p != null && x.p <= SCALP_TOP_N && x.p !== us)
        .sort((a, b) => a.p - b.p || (b.m.goals_for - b.m.goals_against) - (a.m.goals_for - a.m.goals_against))
        .slice(0, TOP_N)
        .map(({ m, p }) => card(m, `Beat the side that finished ${ord(p)}`));
    }
    shocks = matches
      .filter((m) => resultOf(m) === 'L')
      .map((m) => ({ m, p: oppPos(m) }))
      .filter((x): x is { m: RvMatch; p: number } => x.p != null && x.p - us >= SHOCK_MIN_GAP)
      .sort((a, b) => (b.p - us) - (a.p - us) || (b.m.goals_against - b.m.goals_for) - (a.m.goals_against - a.m.goals_for))
      .slice(0, TOP_N)
      .map(({ m, p }) => card(m, `They finished ${ord(p)} — ${p - us} places below you (${ord(us)})`));
  }

  // ── 2. Against the run of play ──
  const hasXg = (m: RvMatch) => known(m.xg) && (m.xg as number) > 0;
  const hasPoss = (m: RvMatch) => known(m.possession) && (m.possession as number) > 0;
  const statsMatches = matches.filter((m) => hasXg(m) || hasPoss(m)).length;
  const smashAndGrab = matches
    .filter((m) => resultOf(m) === 'W')
    .filter((m) =>
      (hasXg(m) && m.goals_for - (m.xg as number) >= XG_GAP) ||
      (hasPoss(m) && (m.possession as number) <= LOW_POSSESSION))
    .map((m) => ({
      m,
      k: (hasXg(m) ? m.goals_for - (m.xg as number) : 0) + (hasPoss(m) ? (50 - (m.possession as number)) / 10 : 0),
    }))
    .sort((a, b) => b.k - a.k)
    .slice(0, TOP_N)
    .map(({ m }) => {
      const bits: string[] = [];
      if (hasXg(m)) bits.push(`${plural(m.goals_for, 'goal')} from ${(m.xg as number).toFixed(2)} xG`);
      if (hasPoss(m)) bits.push(`${Math.round(m.possession as number)}% possession`);
      return card(m, bits.join(' · '));
    });
  const robbed = matches
    .filter((m) => resultOf(m) !== 'W')
    .filter((m) =>
      (hasXg(m) && (m.xg as number) - m.goals_for >= XG_GAP) ||
      (resultOf(m) === 'L' && hasPoss(m) && (m.possession as number) >= HIGH_POSSESSION))
    .map((m) => ({
      m,
      k: (hasXg(m) ? (m.xg as number) - m.goals_for : 0) + (hasPoss(m) ? ((m.possession as number) - 50) / 10 : 0),
    }))
    .sort((a, b) => b.k - a.k)
    .slice(0, TOP_N)
    .map(({ m }) => {
      const bits: string[] = [];
      if (hasXg(m)) bits.push(`${(m.xg as number).toFixed(2)} xG but only ${plural(m.goals_for, 'goal')}`);
      if (hasPoss(m)) bits.push(`${Math.round(m.possession as number)}% possession`);
      return card(m, bits.join(' · '));
    });

  // ── 3. Comebacks & late drama ──
  const comebacks: Array<{ c: RvCard; deficit: number }> = [];
  const blownLeads: Array<{ c: RvCard; lead: number }> = [];
  const lateWinners: RvCard[] = [];
  const lateEqualisers: RvCard[] = [];
  const comebackIds = new Set<number>();
  const lateIds = new Set<number>();
  let timelineMatches = 0;
  for (const m of matches) {
    const tl = timelines.get(m.id)!;
    const r = resultOf(m);
    if (tl.full) {
      timelineMatches += 1;
      let diff = 0;
      let low = 0;
      let high = 0;
      let lastUs: { minute: number; goal?: RvGoal } | null = null;
      let lastEvent: 'us' | 'them' | null = null;
      for (const e of tl.full) {
        diff += e.side === 'us' ? 1 : -1;
        low = Math.min(low, diff);
        high = Math.max(high, diff);
        if (e.side === 'us') lastUs = e;
        lastEvent = e.side;
      }
      if (low <= -1 && r !== 'L') {
        comebacks.push({
          c: card(m, `Came back from ${-low} down to ${r === 'W' ? 'win' : 'draw'}`),
          deficit: -low + (r === 'W' ? 0.5 : 0),
        });
        comebackIds.add(m.id);
      }
      if ((high >= 1 && r === 'L') || (high >= 2 && r === 'D')) {
        blownLeads.push({ c: card(m, `Led by ${high} and ${r === 'L' ? 'lost' : 'drew'}`), lead: high + (r === 'L' ? 0.5 : 0) });
      }
      // Late equaliser: a draw whose final goal was ours, from LATE_MINUTE on.
      if (r === 'D' && m.goals_for > 0 && lastEvent === 'us' && lastUs && lastUs.minute >= LATE_MINUTE) {
        lateEqualisers.push(card(m, `${scorerName(lastUs.goal)} equalised in the ${lastUs.minute}'`));
        lateIds.add(m.id);
      }
    }
    const gwg = gameWinner(m, tl);
    if (gwg && known(gwg.minute) && gwg.minute >= LATE_MINUTE) {
      lateWinners.push(card(m, `${scorerName(gwg)} won it in the ${gwg.minute}'`));
      lateIds.add(m.id);
    }
  }

  // ── 5. Match of the season ──
  let motm: SeasonReview['matchOfTheSeason'] = null;
  for (const m of matches) {
    const total = m.goals_for + m.goals_against;
    const margin = Math.abs(m.goals_for - m.goals_against);
    const reasons: string[] = [`${total} goals (+${total})`];
    let score = total;
    if (margin <= 1 && total > 0) { score += 2; reasons.push('decided by one goal or level (+2)'); }
    if (lateIds.has(m.id)) { score += 3; reasons.push(`decided from the ${LATE_MINUTE}' (+3)`); }
    if (comebackIds.has(m.id)) { score += 4; reasons.push('a comeback (+4)'); }
    const p = oppPos(m);
    if (p != null && p <= SCALP_TOP_N && p !== ourPos) { score += 2; reasons.push(`opponent finished ${ord(p)} (+2)`); }
    if (resultOf(m) === 'W') { score += 1; reasons.push('a win (+1)'); }
    if (!motm || score > motm.score || (score === motm.score && total > motm.gf + motm.ga)) {
      motm = { ...card(m, reasons.join(' · ')), score, reasons };
    }
  }

  // ── 6. Season arc ──
  // League points only mean something in the league — cups and Europe
  // are excluded. A match is a league match when its competition is the
  // season's league or any competition the app knows as a league.
  const leagueKey = (input.leagueName ?? '').trim().toLowerCase();
  const leagueSet = new Set((input.leagueCompetitions ?? []).map((c) => c.trim().toLowerCase()));
  const isLeague = (m: RvMatch) => {
    const c = (m.competition ?? '').trim().toLowerCase();
    return !!c && (c === leagueKey || leagueSet.has(c));
  };
  const leagueMatches = matches.filter(isLeague);
  const arcScope: 'league' | 'none' = leagueMatches.length >= FORM_WINDOW ? 'league' : 'none';
  const arcMatches = arcScope === 'league' ? leagueMatches : [];
  let cum = 0;
  const arcPoints: RvArcPoint[] = arcMatches.map((m, i) => {
    const r = resultOf(m);
    cum += pts(r);
    return { matchId: m.id, n: i + 1, opponent: m.opponent, result: r, gf: m.goals_for, ga: m.goals_against, points: pts(r), cumPoints: cum };
  });
  let bestWin: SeasonReview['arc']['best'] = null;
  let worstWin: SeasonReview['arc']['worst'] = null;
  if (arcPoints.length >= FORM_WINDOW + 3) {
    for (let i = 0; i + FORM_WINDOW <= arcPoints.length; i++) {
      const sum = arcPoints.slice(i, i + FORM_WINDOW).reduce((s, p) => s + p.points, 0);
      if (!bestWin || sum > bestWin.points) bestWin = { start: i, end: i + FORM_WINDOW - 1, points: sum };
      if (!worstWin || sum < worstWin.points) worstWin = { start: i, end: i + FORM_WINDOW - 1, points: sum };
    }
    if (bestWin && worstWin && bestWin.points === worstWin.points) worstWin = null;
  }

  // ── 7. Streaks (every competition, in order) ──
  const streaks = {
    wins: streak(matches, (m) => resultOf(m) === 'W'),
    unbeaten: streak(matches, (m) => resultOf(m) !== 'L'),
    cleanSheets: streak(matches, (m) => m.goals_against === 0),
    scoring: streak(matches, (m) => m.goals_for > 0),
    winless: streak(matches, (m) => resultOf(m) !== 'W'),
    losses: streak(matches, (m) => resultOf(m) === 'L'),
  };

  // ── 11. Awards ──
  const awards: RvAward[] = [];
  const count = <K>(items: K[], key: (k: K) => string | null) => {
    const out = new Map<string, number>();
    for (const it of items) {
      const k = key(it);
      if (k) out.set(k, (out.get(k) ?? 0) + 1);
    }
    return [...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  // Game-winner king
  const gwgs: RvGoal[] = [];
  for (const m of matches) {
    const g = gameWinner(m, timelines.get(m.id)!);
    if (g && !g.is_own_goal && g.player_name) gwgs.push(g);
  }
  const gwgTop = count(gwgs, (g) => g.player_name)[0];
  if (gwgTop && gwgTop[1] >= 2) {
    awards.push({
      key: 'gwg', title: 'Match winner', player: gwgTop[0], value: plural(gwgTop[1], 'winner'),
      note: 'Most game-winning goals — the goal that put us one ahead of the opponent’s final tally',
    });
  }
  // Late show
  const lateGoals = input.goals.filter((g) => !g.is_own_goal && known(g.minute) && (g.minute as number) >= LATE_MINUTE);
  const lateTop = count(lateGoals, (g) => g.player_name)[0];
  if (lateTop && lateTop[1] >= 2) {
    awards.push({
      key: 'late', title: 'Late show', player: lateTop[0], value: plural(lateTop[1], 'goal'),
      note: `Most goals from the ${LATE_MINUTE}' on`,
    });
  }
  // Penalty king
  const penTop = count(input.goals.filter((g) => g.is_penalty && !g.is_own_goal), (g) => g.player_name)[0];
  if (penTop && penTop[1] >= 2) {
    awards.push({ key: 'pens', title: 'Penalty king', player: penTop[0], value: plural(penTop[1], 'penalty'), note: 'Most penalties scored' });
  }
  // Ever-present
  const appsBy = new Map<string, { apps: number; rSum: number; rN: number }>();
  for (const a of input.apps) {
    const e = appsBy.get(a.player_name) ?? { apps: 0, rSum: 0, rN: 0 };
    e.apps += 1;
    if (known(a.rating) && (a.rating as number) > 0) { e.rSum += a.rating as number; e.rN += 1; }
    appsBy.set(a.player_name, e);
  }
  const reliable = [...appsBy.entries()].sort((a, b) =>
    b[1].apps - a[1].apps || (b[1].rN ? b[1].rSum / b[1].rN : 0) - (a[1].rN ? a[1].rSum / a[1].rN : 0))[0];
  if (reliable) {
    awards.push({
      key: 'reliable', title: 'Ever-present', player: reliable[0],
      value: `${reliable[1].apps}/${matches.length} apps`, note: 'Most appearances (ties go to the higher average rating)',
    });
  }
  // Most improved
  const prevBy = new Map<string, { rSum: number; rN: number }>();
  for (const a of input.prevApps) {
    if (!known(a.rating) || (a.rating as number) <= 0) continue;
    const e = prevBy.get(a.player_name) ?? { rSum: 0, rN: 0 };
    e.rSum += a.rating as number;
    e.rN += 1;
    prevBy.set(a.player_name, e);
  }
  let improved: { name: string; from: number; to: number } | null = null;
  for (const [name, cur] of appsBy) {
    const prev = prevBy.get(name);
    if (!prev || prev.rN < IMPROVED_MIN_APPS || cur.rN < IMPROVED_MIN_APPS) continue;
    const from = prev.rSum / prev.rN;
    const to = cur.rSum / cur.rN;
    if (to - from >= IMPROVED_MIN_DELTA && (!improved || to - from > improved.to - improved.from)) {
      improved = { name, from, to };
    }
  }
  if (improved) {
    awards.push({
      key: 'improved', title: 'Most improved', player: improved.name,
      value: `${improved.from.toFixed(2)} → ${improved.to.toFixed(2)}`,
      note: `Biggest rise in average rating vs last season (min ${IMPROVED_MIN_APPS} rated apps in each)`,
    });
  }
  // Partnership
  const pairTop = count(
    input.goals.filter((g) => !g.is_own_goal && g.player_name && g.assist_name && g.assist_name !== g.player_name),
    (g) => `${g.assist_name} → ${g.player_name}`,
  )[0];
  if (pairTop && pairTop[1] >= 3) {
    awards.push({ key: 'duo', title: 'Duo of the season', player: pairTop[0], value: plural(pairTop[1], 'goal'), note: 'Most goals from one assister to one scorer' });
  }

  // ── 16. Did you know ──
  const facts: RvFact[] = [];
  const rec = (ms: RvMatch[]) => {
    const w = ms.filter((m) => resultOf(m) === 'W').length;
    const d = ms.filter((m) => resultOf(m) === 'D').length;
    return { w, d, l: ms.length - w - d };
  };
  // Scored first
  const scoredFirst: RvMatch[] = [];
  for (const m of matches) {
    if (m.goals_for === 0) continue;
    if (m.goals_against === 0) { scoredFirst.push(m); continue; }
    const tl = timelines.get(m.id)!;
    if (tl.full && tl.full[0]?.side === 'us') scoredFirst.push(m);
  }
  if (scoredFirst.length >= 5) {
    const r = rec(scoredFirst);
    facts.push({ key: 'first', text: `Scored first in at least ${scoredFirst.length} matches — ${r.w}W ${r.d}D ${r.l}L from there.` });
  }
  // Clean sheets
  const cs = matches.filter((m) => m.goals_against === 0);
  if (cs.length >= 3) {
    facts.push({ key: 'cs', text: `${plural(cs.length, 'clean sheet')} — ${rec(cs).w} of them were wins.` });
  }
  // When X scored, we never lost
  const scoringMatches = new Map<string, Set<number>>();
  for (const a of input.apps) {
    if (a.goals > 0) {
      const s = scoringMatches.get(a.player_name) ?? new Set<number>();
      s.add(a.match_id);
      scoringMatches.set(a.player_name, s);
    }
  }
  const byId = new Map(matches.map((m) => [m.id, m]));
  const unbeatenScorers = [...scoringMatches.entries()]
    .map(([name, ids]) => ({ name, ms: [...ids].map((id) => byId.get(id)).filter((m): m is RvMatch => !!m) }))
    .filter((x) => x.ms.length >= 3 && x.ms.every((m) => resultOf(m) !== 'L'))
    .sort((a, b) => b.ms.length - a.ms.length)
    .slice(0, 2);
  for (const x of unbeatenScorers) {
    const r = rec(x.ms);
    facts.push({ key: `unbeaten-${x.name}`, text: `When ${x.name} scored, we never lost — ${r.w}W ${r.d}D in ${x.ms.length} matches.` });
  }
  // Penalties
  const penWon = matches.reduce((s, m) => s + (Number(m.penalties_won) || 0), 0);
  const penScored = matches.reduce((s, m) => s + (Number(m.penalties_scored) || 0), 0);
  if (penWon >= 3) facts.push({ key: 'pens', text: `Scored ${penScored} of ${penWon} penalties won (${Math.round((penScored / penWon) * 100)}%).` });
  // Late goals share
  const timed = input.goals.filter((g) => known(g.minute));
  const late75 = timed.filter((g) => (g.minute as number) >= 75).length;
  if (timed.length >= 5 && late75 / timed.length >= 0.3) {
    facts.push({ key: 'late-share', text: `${Math.round((late75 / timed.length) * 100)}% of our goals came from the 75th minute on.` });
  }
  // Unbeaten home / away
  for (const venue of ['home', 'away'] as const) {
    const vm = matches.filter((m) => (m.venue ?? 'home').toLowerCase() === venue);
    if (vm.length >= 5 && vm.every((m) => resultOf(m) !== 'L')) {
      const r = rec(vm);
      facts.push({ key: `unbeaten-${venue}`, text: `Unbeaten ${venue === 'home' ? 'at home' : 'away'} all season — ${r.w}W ${r.d}D.` });
    }
  }
  // Most common scoreline
  const lines = count(matches, (m) => `${m.goals_for}-${m.goals_against}`)[0];
  if (lines && lines[1] >= 3) facts.push({ key: 'scoreline', text: `The most common scoreline was ${lines[0]} — ${lines[1]} times.` });
  // Favourite victim
  const victim = count(matches.filter((m) => resultOf(m) === 'W'), (m) => m.opponent)[0];
  if (victim && victim[1] >= 2) facts.push({ key: 'victim', text: `Favourite opponent: beat ${victim[0]} ${victim[1]} times.` });
  // Hat-tricks
  const hattricks = input.apps.filter((a) => a.goals >= 3);
  if (hattricks.length) {
    const names = [...new Set(hattricks.map((a) => a.player_name))];
    facts.push({ key: 'hattricks', text: `${plural(hattricks.length, 'hat-trick')}: ${names.join(', ')}.` });
  }
  // Comebacks
  if (comebacks.length >= 2) {
    facts.push({ key: 'comebacks', text: `Came from behind to take points ${comebacks.length} times.` });
  }

  // ── 4. Extremes ──
  const pickMax = (ms: RvMatch[], key: (m: RvMatch) => number, tie: (m: RvMatch) => number) =>
    ms.reduce<RvMatch | null>((best, m) =>
      !best || key(m) > key(best) || (key(m) === key(best) && tie(m) > tie(best)) ? m : best, null);
  const bw = pickMax(matches.filter((m) => resultOf(m) === 'W'), (m) => m.goals_for - m.goals_against, (m) => m.goals_for);
  const hd = pickMax(matches.filter((m) => resultOf(m) === 'L'), (m) => m.goals_against - m.goals_for, (m) => m.goals_against);
  const hs = pickMax(matches, (m) => m.goals_for + m.goals_against, (m) => m.goals_for - m.goals_against);
  const extremes = {
    biggestWin: bw ? card(bw, `Won by ${bw.goals_for - bw.goals_against}`) : null,
    heaviestDefeat: hd ? card(hd, `Lost by ${hd.goals_against - hd.goals_for}`) : null,
    highestScoring: hs && hs.goals_for + hs.goals_against > 0 ? card(hs, `${hs.goals_for + hs.goals_against} goals in the match`) : null,
  };

  // ── 8. First half vs second half (same scope as the arc) ──
  let halves: SeasonReview['halves'] = null;
  const halfScope: 'league' | 'all' = leagueMatches.length >= 6 ? 'league' : 'all';
  const halfMatches = halfScope === 'league' ? leagueMatches : matches;
  if (halfMatches.length >= 6) {
    const mid = Math.ceil(halfMatches.length / 2);
    const first = split(halfMatches.slice(0, mid));
    const second = split(halfMatches.slice(mid));
    const swing = second.ppg - first.ppg;
    halves = {
      first, second, scope: halfScope,
      verdict: swing >= HALF_PPG_SWING ? 'improved' : swing <= -HALF_PPG_SWING ? 'faded' : 'steady',
    };
  }

  // ── 9. Home vs away ──
  const venueOf = (m: RvMatch) => {
    const v = (m.venue ?? 'home').toLowerCase();
    return v === 'away' ? 'away' : v === 'neutral' ? 'neutral' : 'home';
  };
  const home = split(matches.filter((m) => venueOf(m) === 'home'));
  const away = split(matches.filter((m) => venueOf(m) === 'away'));
  const neutralMs = matches.filter((m) => venueOf(m) === 'neutral');
  const haTags: string[] = [];
  if (home.played >= SPLIT_MIN_MATCHES && home.winRate >= FORTRESS_WIN_RATE) haTags.push('Fortress');
  if (home.played >= SPLIT_MIN_MATCHES && away.played >= SPLIT_MIN_MATCHES) {
    if (away.ppg > home.ppg) haTags.push('Road warriors');
    else if (home.ppg - away.ppg >= 1) haTags.push('Travel sickness');
  }

  // ── 10. Month by month (dated matches only) ──
  const byMonth = new Map<string, RvMatch[]>();
  for (const m of matches) {
    const mm = m.match_date ? String(m.match_date).match(/^(\d{4})-(\d{2})/) : null;
    if (!mm) continue;
    const k = `${mm[1]}-${mm[2]}`;
    const l = byMonth.get(k) ?? [];
    l.push(m);
    byMonth.set(k, l);
  }
  const months = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, ms]) => ({ month, ...split(ms) }));
  const eligible = months.filter((x) => x.played >= MONTH_MIN_MATCHES);
  let bestMonth: string | null = null;
  let worstMonth: string | null = null;
  if (eligible.length >= 2) {
    const gd = (x: RvSplit) => x.gf - x.ga;
    const sorted = [...eligible].sort((a, b) => b.ppg - a.ppg || gd(b) - gd(a));
    bestMonth = sorted[0].month;
    const last = sorted[sorted.length - 1];
    if (last.month !== bestMonth && (last.ppg !== sorted[0].ppg || gd(last) !== gd(sorted[0]))) worstMonth = last.month;
  }

  // ── 11b. Super-sub (only where the bench label S1–S9 survived the upload) ──
  const subGoals = new Map<string, number>();
  for (const a of input.apps) {
    if (a.goals > 0 && /^S\d{1,2}$/i.test((a.position ?? '').trim())) {
      subGoals.set(a.player_name, (subGoals.get(a.player_name) ?? 0) + a.goals);
    }
  }
  const superSub = [...subGoals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (superSub && superSub[1] >= 2) {
    awards.push({
      key: 'supersub', title: 'Super-sub', player: superSub[0], value: plural(superSub[1], 'goal'),
      note: 'Most goals off the bench — only matches where the bench label (S1–S9) was kept',
    });
  }

  // ── 14. Breakthrough — youth players only ──
  const priorBy = new Map<number, RvPrior>();
  for (const p of input.prior ?? []) priorBy.set(p.player_id, p);
  const youth = new Set(input.youthIds ?? []);
  const perPlayer = new Map<number, { name: string; apps: number; goals: number; assists: number; rSum: number; rN: number }>();
  for (const a of input.apps) {
    const e = perPlayer.get(a.player_id) ?? { name: a.player_name, apps: 0, goals: 0, assists: 0, rSum: 0, rN: 0 };
    e.apps += 1;
    e.goals += a.goals;
    e.assists += a.assists;
    if (known(a.rating) && (a.rating as number) > 0) { e.rSum += a.rating as number; e.rN += 1; }
    perPlayer.set(a.player_id, e);
  }
  const breakthrough = [...perPlayer.entries()]
    .filter(([id, e]) => e.apps >= BREAKTHROUGH_MIN_APPS && youth.has(id))
    .map(([id, e]) => ({
      player: e.name, playerId: id, kind: 'youth' as const,
      apps: e.apps, goals: e.goals, assists: e.assists, rating: e.rN ? Number((e.rSum / e.rN).toFixed(2)) : null,
    }))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.goals + b.assists) - (a.goals + a.assists))
    .slice(0, TOP_N);

  // ── 14b. Signing of the season — best first season at the save ──
  // Only when the save HAS an earlier season: in its first season every
  // player is "new", which would just crown the best player again.
  if ((input.earlierSeasons ?? 0) > 0) {
    const newcomer = [...perPlayer.entries()]
      .filter(([id, e]) => e.apps >= SIGNING_MIN_APPS && !youth.has(id) && !(priorBy.get(id)?.apps) && e.rN > 0)
      .map(([, e]) => ({ e, r: e.rSum / e.rN }))
      .sort((a, b) => b.r - a.r || (b.e.goals + b.e.assists) - (a.e.goals + a.e.assists))[0];
    if (newcomer) {
      awards.push({
        key: 'signing', title: 'Signing of the season', player: newcomer.e.name,
        value: `${newcomer.r.toFixed(2)} avg · ${newcomer.e.apps} apps`,
        note: `Best average rating among players in their first season at the save (not youth, ${SIGNING_MIN_APPS}+ apps)`,
      });
    }
  }

  // ── 15. Milestones crossed this season (save totals) ──
  const milestones: SeasonReview['milestones'] = [];
  const crossed = (before: number, after: number, list: number[]) =>
    list.filter((t) => before < t && after >= t).pop() ?? null;
  for (const [id, e] of perPlayer) {
    const pr = priorBy.get(id) ?? { player_id: id, apps: 0, goals: 0, assists: 0 };
    const checks: Array<['apps' | 'goals' | 'assists', number, number, number[]]> = [
      ['apps', pr.apps, pr.apps + e.apps, APP_MILESTONES],
      ['goals', pr.goals, pr.goals + e.goals, GOAL_MILESTONES],
      ['assists', pr.assists, pr.assists + e.assists, ASSIST_MILESTONES],
    ];
    for (const [kind, before, after, list] of checks) {
      const t = crossed(before, after, list);
      if (t != null) milestones.push({ player: e.name, playerId: id, kind, milestone: t, total: after });
    }
  }
  milestones.sort((a, b) => b.milestone - a.milestone || a.player.localeCompare(b.player));

  // ── 17. Goal timing ──
  const buckets = TIMING_BUCKETS.map((from, i) => ({
    from, to: i === TIMING_BUCKETS.length - 1 ? 90 : TIMING_BUCKETS[i + 1] - 1, goals: 0,
  }));
  let timedGoals = 0;
  for (const g of input.goals) {
    if (!known(g.minute)) continue;
    timedGoals += 1;
    const mnt = g.minute as number;
    let idx = buckets.findIndex((b) => mnt >= b.from && mnt <= b.to);
    if (idx < 0) idx = mnt > 90 ? buckets.length - 1 : 0;
    buckets[idx].goals += 1;
  }
  const goalTiming = { buckets, timed: timedGoals, total: matches.reduce((a, m) => a + m.goals_for, 0) };

  // ── 18. This season vs every season of the save ──
  let saveRank: SeasonReview['saveRank'] = null;
  const played = (input.saveSeasons ?? []).filter((x) => x.results.length > 0);
  if (played.length >= 2 && input.seasonId != null && played.some((x) => x.id === input.seasonId)) {
    type Row = { id: number; name: string; s: RvSplit; cs: number };
    const rows: Row[] = played.map((x) => {
      const ms = x.results.map((r, i) => ({ id: i, opponent: '', competition: null, goals_for: r.gf, goals_against: r.ga, match_date: null, venue: null, xg: null, possession: null }));
      return { id: x.id, name: x.name, s: split(ms), cs: x.results.filter((r) => r.ga === 0).length / x.results.length };
    });
    const defs: Array<{ key: string; label: string; v: (r: Row) => number; fmt: (n: number) => string; higher: boolean }> = [
      { key: 'ppg', label: 'Points per game', v: (r) => r.s.ppg, fmt: (n) => n.toFixed(2), higher: true },
      { key: 'win', label: 'Win rate', v: (r) => r.s.winRate, fmt: (n) => `${Math.round(n * 100)}%`, higher: true },
      { key: 'gf', label: 'Goals per game', v: (r) => r.s.gf / r.s.played, fmt: (n) => n.toFixed(2), higher: true },
      { key: 'ga', label: 'Conceded per game', v: (r) => r.s.ga / r.s.played, fmt: (n) => n.toFixed(2), higher: false },
      { key: 'cs', label: 'Clean-sheet rate', v: (r) => r.cs, fmt: (n) => `${Math.round(n * 100)}%`, higher: true },
    ];
    const ranks: RvRank[] = defs.map((d) => {
      const sorted = [...rows].sort((a, b) => (d.higher ? d.v(b) - d.v(a) : d.v(a) - d.v(b)));
      const me = rows.find((x) => x.id === input.seasonId)!;
      // Equal values share a rank.
      const rank = 1 + sorted.filter((x) => (d.higher ? d.v(x) > d.v(me) : d.v(x) < d.v(me))).length;
      return { key: d.key, label: d.label, rank, of: rows.length, value: d.fmt(d.v(me)), best: `${sorted[0].name} (${d.fmt(d.v(sorted[0]))})` };
    });
    saveRank = { seasons: rows.length, ranks };
  }

  // ── 19. Match metrics vs last season (per-match averages, recorded values only) ──
  const avg = (ms: RvMatch[], f: (m: RvMatch) => number | null | undefined) => {
    const vals = ms.map(f).filter((v): v is number => known(v) && (v as number) > 0);
    return { v: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, n: vals.length };
  };
  const prevMs = input.prevMatches ?? [];
  const metricDefs: Array<{ key: string; label: string; unit: string; f: (m: RvMatch) => number | null | undefined; higher: boolean }> = [
    { key: 'possession', label: 'Possession', unit: '%', f: (m) => m.possession, higher: true },
    { key: 'pass', label: 'Pass accuracy', unit: '%', f: (m) => m.pass_accuracy, higher: true },
    { key: 'xg', label: 'xG', unit: '', f: (m) => m.xg, higher: true },
    { key: 'shots', label: 'Shots', unit: '', f: (m) => m.total_shots, higher: true },
    { key: 'sot', label: 'Shots on target', unit: '', f: (m) => m.shots_on_target, higher: true },
    { key: 'ccc', label: 'Clear-cut chances', unit: '', f: (m) => m.clear_cut_chances, higher: true },
    { key: 'corners', label: 'Corners', unit: '', f: (m) => m.corners, higher: true },
  ];
  const metrics: RvMetric[] = metricDefs
    .map((d) => {
      const c = avg(matches, d.f);
      const p = avg(prevMs, d.f);
      return { key: d.key, label: d.label, unit: d.unit, current: c.v, previous: p.v, currentN: c.n, previousN: p.n, higherIsBetter: d.higher };
    })
    .filter((x) => x.current != null);

  return {
    extremes,
    halves,
    homeAway: { home, away, neutral: neutralMs.length ? split(neutralMs) : null, tags: haTags },
    months,
    bestMonth,
    worstMonth,
    breakthrough,
    milestones,
    goalTiming,
    saveRank,
    metrics,
    matchesPlayed: matches.length,
    table: ourPos != null ? { ourPosition: ourPos, teams } : null,
    upsets: { scalps, shocks, scalpMode },
    runOfPlay: { smashAndGrab, robbed, statsMatches },
    drama: {
      comebacks: comebacks.sort((a, b) => b.deficit - a.deficit).slice(0, TOP_N).map((x) => x.c),
      blownLeads: blownLeads.sort((a, b) => b.lead - a.lead).slice(0, TOP_N).map((x) => x.c),
      lateWinners: lateWinners.slice(-TOP_N * 2),
      lateEqualisers: lateEqualisers.slice(-TOP_N * 2),
      timelineMatches,
    },
    matchOfTheSeason: motm,
    arc: { scope: arcScope, points: arcPoints, best: bestWin, worst: worstWin },
    streaks,
    awards,
    facts,
  };
}
