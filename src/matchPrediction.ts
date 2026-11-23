/* ──────────────────────────────────────────────────────────────────────────
   matchPrediction — a forecast for the next match, from what the app knows:
   our season so far (goals for / against per game, the last few weighing
   double), the opponent's league-table row (their goals per game), the
   league's average, home advantage and — lightly — the head-to-head.

   A plain Poisson model: each side's expected goals = league average ×
   its attack strength × the other side's defence weakness × venue. Each
   strength is shrunk toward the league average while a sample is small,
   so five games never read like a dynasty. Pure — the server reads rows.
   ────────────────────────────────────────────────────────────────────── */

export interface ScoreLine { goals_for: number; goals_against: number; venue?: string | null }

export interface TableRow { played: number; goalsFor: number; goalsAgainst: number }

export interface PredictionInput {
  /** Our matches this season, oldest first. */
  ours: ScoreLine[];
  /** The opponent's league-table row, when they are in our league. */
  theirRow: TableRow | null;
  /** Every row of that table — gives the league's goals per game. */
  leagueRows: TableRow[];
  /** Past meetings with this club (this club spell). */
  meetings: ScoreLine[];
  venue: 'home' | 'away' | 'neutral' | null;
}

export interface MatchPrediction {
  /** Expected goals, ours and theirs (one decimal). */
  ourGoals: number;
  theirGoals: number;
  /** Percent, adding up to 100. */
  win: number;
  draw: number;
  loss: number;
  /** The single most likely score. */
  score: { for: number; against: number };
  confidence: 'low' | 'medium' | 'high';
  /** What it was built from, in words, for the UI. */
  basis: string[];
}

const DEFAULT_GOALS_PER_GAME = 1.35;
/** Games' worth of "league average" each estimate starts with. */
const PRIOR_GAMES = 5;
const HOME_BOOST = 1.12;
const AWAY_DAMP = 0.89;
const RECENT = 6;
const H2H_WEIGHT = 0.2;
const MAX_GOALS = 10;

const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Shrinks a per-game rate toward `avg` while `games` is small. */
function shrunk(total: number, games: number, avg: number): number {
  return (total + PRIOR_GAMES * avg) / (games + PRIOR_GAMES);
}

/** Our goals for / against per game, the last RECENT games counted twice. */
function ourRates(ours: ScoreLine[]): { gf: number; ga: number; games: number } {
  let gf = 0, ga = 0, games = 0;
  ours.forEach((m, i) => {
    const w = i >= ours.length - RECENT ? 2 : 1;
    gf += w * (Number(m.goals_for) || 0);
    ga += w * (Number(m.goals_against) || 0);
    games += w;
  });
  return { gf, ga, games };
}

function poisson(lambda: number): number[] {
  const p: number[] = [];
  let term = Math.exp(-lambda);
  for (let k = 0; k <= MAX_GOALS; k++) {
    p.push(term);
    term = (term * lambda) / (k + 1);
  }
  return p;
}

export function predictMatch(input: PredictionInput): MatchPrediction {
  const basis: string[] = [];
  const played = input.leagueRows.reduce((s, r) => s + (Number(r.played) || 0), 0);
  const scored = input.leagueRows.reduce((s, r) => s + (Number(r.goalsFor) || 0), 0);
  const avg = played >= 10 && scored > 0 ? scored / played : DEFAULT_GOALS_PER_GAME;
  if (played >= 10) basis.push(`League average ${round1(avg)} goals per team per game`);

  const o = ourRates(input.ours);
  const ourAttack = shrunk(o.gf, o.games, avg) / avg;
  const ourDefence = shrunk(o.ga, o.games, avg) / avg;
  if (input.ours.length > 0) basis.push(`Our ${input.ours.length} ${input.ours.length === 1 ? 'match' : 'matches'} this season (the last ${Math.min(RECENT, input.ours.length)} count double)`);

  const t = input.theirRow;
  const theirGames = t ? Number(t.played) || 0 : 0;
  const theirAttack = t ? shrunk(Number(t.goalsFor) || 0, theirGames, avg) / avg : 1;
  const theirDefence = t ? shrunk(Number(t.goalsAgainst) || 0, theirGames, avg) / avg : 1;
  if (t && theirGames > 0) basis.push(`Their league record: ${t.goalsFor} scored, ${t.goalsAgainst} conceded in ${theirGames}`);

  const venueUs = input.venue === 'home' ? HOME_BOOST : input.venue === 'away' ? AWAY_DAMP : 1;
  const venueThem = input.venue === 'home' ? AWAY_DAMP : input.venue === 'away' ? HOME_BOOST : 1;
  if (input.venue === 'home' || input.venue === 'away') basis.push(input.venue === 'home' ? 'Home advantage' : 'Playing away');

  let lUs = avg * ourAttack * theirDefence * venueUs;
  let lThem = avg * theirAttack * ourDefence * venueThem;

  if (input.meetings.length >= 2) {
    const n = input.meetings.length;
    const h2hFor = input.meetings.reduce((s, m) => s + (Number(m.goals_for) || 0), 0) / n;
    const h2hAgainst = input.meetings.reduce((s, m) => s + (Number(m.goals_against) || 0), 0) / n;
    lUs = (1 - H2H_WEIGHT) * lUs + H2H_WEIGHT * h2hFor;
    lThem = (1 - H2H_WEIGHT) * lThem + H2H_WEIGHT * h2hAgainst;
    basis.push(`${n} past meetings`);
  }
  lUs = clamp(lUs, 0.2, 4.5);
  lThem = clamp(lThem, 0.2, 4.5);

  const pUs = poisson(lUs);
  const pThem = poisson(lThem);
  let win = 0, draw = 0, loss = 0, best = -1;
  let score = { for: 0, against: 0 };
  for (let a = 0; a <= MAX_GOALS; a++) {
    for (let b = 0; b <= MAX_GOALS; b++) {
      const p = pUs[a] * pThem[b];
      if (a > b) win += p; else if (a === b) draw += p; else loss += p;
      if (p > best) { best = p; score = { for: a, against: b }; }
    }
  }
  const total = win + draw + loss;
  const pct = [win, draw, loss].map((x) => (x / total) * 100);
  // Round so the three add up to exactly 100 (largest remainder).
  const floors = pct.map(Math.floor);
  let left = 100 - floors.reduce((s, x) => s + x, 0);
  const order = pct.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r);
  for (const { i } of order) { if (left <= 0) break; floors[i]++; left--; }

  const confidence: MatchPrediction['confidence'] =
    input.ours.length >= 8 && theirGames >= 5 ? 'high'
      : input.ours.length >= 3 && (theirGames >= 3 || input.meetings.length >= 2) ? 'medium'
        : 'low';

  return {
    ourGoals: round1(lUs),
    theirGoals: round1(lThem),
    win: floors[0],
    draw: floors[1],
    loss: floors[2],
    score,
    confidence,
    basis,
  };
}

/* ── Milestones within reach ─────────────────────────────────────────── */

export const GOAL_MILESTONES = [10, 15, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500];
export const ASSIST_MILESTONES = [10, 15, 20, 25, 50, 75, 100, 150, 200];
export const APP_MILESTONES = [25, 50, 100, 150, 200, 250, 300, 400, 500];

export interface PlayerTotals { name: string; goals: number; assists: number; apps: number }

export interface NearMilestone {
  name: string;
  type: 'goals' | 'assists' | 'apps';
  /** The milestone (e.g. 100). */
  target: number;
  current: number;
  /** How many more it takes. */
  needed: number;
}

/**
 * Players of this save one step from a career milestone with the club:
 * 1–2 goals or assists short, or the next match being a round number of
 * appearances. Closest first, then the bigger milestone.
 */
export function nearMilestones(players: PlayerTotals[], limit = 6): NearMilestone[] {
  const out: NearMilestone[] = [];
  const check = (p: PlayerTotals, type: NearMilestone['type'], current: number, list: number[], reach: number) => {
    const target = list.find((t) => t > current);
    if (target == null) return;
    const needed = target - current;
    if (needed <= reach) out.push({ name: p.name, type, target, current, needed });
  };
  for (const p of players) {
    check(p, 'goals', Number(p.goals) || 0, GOAL_MILESTONES, 2);
    check(p, 'assists', Number(p.assists) || 0, ASSIST_MILESTONES, 2);
    check(p, 'apps', Number(p.apps) || 0, APP_MILESTONES, 1);
  }
  return out
    .sort((a, b) => a.needed - b.needed || b.target - a.target || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** "2 goals from 100" / "next game is his 50th appearance". */
export function describeMilestone(m: NearMilestone): string {
  if (m.type === 'apps') return `next game is his ${m.target}th appearance`;
  const word = m.type === 'goals' ? (m.needed === 1 ? 'goal' : 'goals') : (m.needed === 1 ? 'assist' : 'assists');
  return `${m.needed} ${word} from ${m.target}`;
}
