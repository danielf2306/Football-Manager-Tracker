/* ──────────────────────────────────────────────────────────────────────────
   knockoutBracket — a whole knockout tree sent by the in-game plugin (every
   tie of the competition, not just ours) — a UEFA one, or a domestic cup
   from its 32-team round (State Cup) — normalised to the same
   shape the screenshot path stores in knockout_ties, plus what changed
   since the last copy so the app can push draws / results.

   Leg convention (same as the OCR prompt): leg 1 is hosted by home_team,
   leg 2 by away_team; leg2_home_score is the away_team's goals in leg 2.
   So agg_home = leg1_home + leg2_away, agg_away = leg1_away + leg2_home.
   ────────────────────────────────────────────────────────────────────── */

import { isCupCompetition } from './leagues.js';

/** r32 is a domestic cup's first bracket round (32 teams); playoff is UEFA's. */
export const BRACKET_ROUNDS = ['r32', 'playoff', 'r16', 'qf', 'sf', 'final'] as const;
export type BracketRound = typeof BRACKET_ROUNDS[number];

const ROUND_LABEL: Record<BracketRound, string> = {
  r32: 'the Round of 32', playoff: 'the knockout play-off', r16: 'the Round of 16', qf: 'the quarter-finals', sf: 'the semi-finals', final: 'the final',
};
export const roundLabel = (r: BracketRound) => ROUND_LABEL[r];

/** Our round keys, plus FM's SI.Match.StageType names where the mapping is
 *  certain. FM's names for the play-off / R16 rounds aren't confirmed yet
 *  (StageType has FirstRound…FourthRound and Cup16thRound) — send our keys
 *  for those until a real European match settles it. */
const ROUND_ALIASES: Record<string, BracketRound> = {
  r32: 'r32', playoff: 'playoff', r16: 'r16', qf: 'qf', sf: 'sf', final: 'final',
  quarterfinal: 'qf', semifinal: 'sf', roundof32: 'r32',
};

const COMPETITIONS: Record<string, string> = {
  'champions league': 'Champions League',
  uefachampionsleague: 'Champions League',
  'europa league': 'Europa League',
  uefaeuropaleague: 'Europa League',
  'conference league': 'Conference League',
  uefaconferenceleague: 'Conference League',
};

export interface BracketTie {
  round_key: BracketRound;
  slot: number;
  home_team: string;
  away_team: string | null;
  leg1_home_score: number | null;
  leg1_away_score: number | null;
  leg2_home_score: number | null;
  leg2_away_score: number | null;
  agg_home: number | null;
  agg_away: number | null;
  pens_home: number | null;
  pens_away: number | null;
  winner_team: string | null;
}

const score = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100 ? n : null;
};
const team = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export type NormalizeBracketResult =
  | { ok: true; competition: string; ties: BracketTie[] }
  | { ok: false; error: string };

export function normalizePluginBracket(raw: unknown): NormalizeBracketResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'bracket must be an object' };
  const r = raw as Record<string, unknown>;
  const compKey = String(r.competition ?? '').replace(/[\s_-]+/g, ' ').trim().toLowerCase();
  const rawComp = String(r.competition ?? '').trim();
  const competition = COMPETITIONS[compKey] ?? COMPETITIONS[compKey.replace(/ /g, '')]
    ?? (isCupCompetition(rawComp) ? rawComp : undefined);
  if (!competition) return { ok: false, error: 'competition must be a UEFA competition or a domestic cup' };
  if (!Array.isArray(r.ties) || r.ties.length === 0) return { ok: false, error: 'ties must be a non-empty array' };

  const ties: BracketTie[] = [];
  const seen = new Set<string>();
  for (const t of r.ties.slice(0, 64)) {
    if (!t || typeof t !== 'object') continue;
    const x = t as Record<string, unknown>;
    const round = ROUND_ALIASES[String(x.round_key ?? x.round ?? '').replace(/[\s_-]+/g, '').toLowerCase()];
    const home = team(x.home_team);
    if (!round) return { ok: false, error: `unknown round "${String(x.round_key ?? x.round ?? '')}"` };
    if (!home) continue;
    const away = team(x.away_team);
    const key = `${round}|${home.toLowerCase()}|${(away ?? '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const tie: BracketTie = {
      round_key: round,
      slot: 0,
      home_team: home,
      away_team: away,
      leg1_home_score: score(x.leg1_home_score),
      leg1_away_score: score(x.leg1_away_score),
      leg2_home_score: round === 'final' ? null : score(x.leg2_home_score),
      leg2_away_score: round === 'final' ? null : score(x.leg2_away_score),
      agg_home: score(x.agg_home),
      agg_away: score(x.agg_away),
      pens_home: score(x.pens_home),
      pens_away: score(x.pens_away),
      winner_team: team(x.winner_team),
    };
    completeTie(tie);
    ties.push(tie);
  }
  if (ties.length === 0) return { ok: false, error: 'no usable ties' };
  assignSlots(ties);
  return { ok: true, competition, ties };
}

/** Fills the aggregate from both legs (or the one-off final) and the winner
 *  from aggregate / penalties; a winner that isn't one of the two teams is
 *  dropped. Leaves undecided ties undecided. */
export function completeTie(t: BracketTie): void {
  if (t.agg_home == null && t.agg_away == null) {
    if (t.round_key === 'final' && t.leg1_home_score != null && t.leg1_away_score != null) {
      t.agg_home = t.leg1_home_score;
      t.agg_away = t.leg1_away_score;
    } else if (t.leg1_home_score != null && t.leg1_away_score != null && t.leg2_home_score != null && t.leg2_away_score != null) {
      t.agg_home = t.leg1_home_score + t.leg2_away_score;
      t.agg_away = t.leg1_away_score + t.leg2_home_score;
    }
  }
  if (t.winner_team && !same(t.winner_team, t.home_team) && !same(t.winner_team, t.away_team)) t.winner_team = null;
  if (t.winner_team || !t.away_team || t.agg_home == null || t.agg_away == null) return;
  // Two-legged ties are only decided once leg 2 has been played.
  const decided = t.round_key === 'final' || t.leg2_home_score != null || t.leg1_home_score == null;
  if (!decided) return;
  if (t.agg_home > t.agg_away) t.winner_team = t.home_team;
  else if (t.agg_away > t.agg_home) t.winner_team = t.away_team;
  else if (t.pens_home != null && t.pens_away != null && t.pens_home !== t.pens_away) {
    t.winner_team = t.pens_home > t.pens_away ? t.home_team : t.away_team;
  }
}

/** Stable top-to-bottom order per round, same as the screenshot path. */
function assignSlots(ties: BracketTie[]): void {
  const order = (r: BracketRound) => BRACKET_ROUNDS.indexOf(r);
  ties.sort((a, b) => order(a.round_key) - order(b.round_key));
  const next = new Map<BracketRound, number>();
  for (const t of ties) {
    const s = next.get(t.round_key) ?? 0;
    t.slot = s;
    next.set(t.round_key, s + 1);
  }
}

export type BracketChange =
  | { type: 'draw'; round: BracketRound; opponent: string }
  | { type: 'advanced'; round: BracketRound; opponent: string }
  | { type: 'eliminated'; round: BracketRound; opponent: string }
  | { type: 'champion'; winner: string; runnerUp: string; isUs: boolean };

type TieLike = Pick<BracketTie, 'round_key' | 'home_team' | 'away_team' | 'winner_team'>;

const hasUs = (t: TieLike, us: string) => same(t.home_team, us) || same(t.away_team, us);
const otherSide = (t: TieLike, us: string) => (same(t.home_team, us) ? t.away_team : t.home_team) ?? '';

/**
 * What a new copy of the tree tells us that the previous one didn't:
 * our new opponent once a round is drawn, our progress or exit when a tie
 * is decided, and the competition's winner when the final is.
 */
export function bracketChanges(before: TieLike[], after: TieLike[], ourTeam: string | null): BracketChange[] {
  const out: BracketChange[] = [];
  if (ourTeam) {
    for (const t of after) {
      if (!hasUs(t, ourTeam) || !t.away_team) continue;
      const prev = before.find((p) => p.round_key === t.round_key && hasUs(p, ourTeam));
      const opponent = otherSide(t, ourTeam);
      if (!prev || !prev.away_team) out.push({ type: 'draw', round: t.round_key, opponent });
      if (t.winner_team && !prev?.winner_team) {
        out.push(same(t.winner_team, ourTeam)
          ? { type: 'advanced', round: t.round_key, opponent }
          : { type: 'eliminated', round: t.round_key, opponent });
      }
    }
  }
  const final = after.find((t) => t.round_key === 'final' && t.winner_team && t.away_team);
  const prevFinal = before.find((t) => t.round_key === 'final');
  // Our own final win is already the 'advanced' change above — one push is enough.
  const weWonFinal = out.some((c) => c.type === 'advanced' && c.round === 'final');
  if (final && !prevFinal?.winner_team && !weWonFinal) {
    const winner = final.winner_team!;
    out.push({
      type: 'champion',
      winner,
      runnerUp: same(winner, final.home_team) ? final.away_team! : final.home_team,
      isUs: !!ourTeam && same(winner, ourTeam),
    });
  }
  return out;
}
