/* ──────────────────────────────────────────────────────────────────────────
   knockoutScreen — an FM knockout-round screen (parseKnockoutRound) as the
   ties of one bracket round: which competition the app files it under (a
   UEFA one, or a domestic cup from its 32-team round), the round key, and
   each tie in knockout_ties' shape. Used by server.ts importKnockoutScreen
   and pinned for the in-game plugin's C# port (src/pluginScreensGolden.ts).
   ────────────────────────────────────────────────────────────────────── */

import { isCupCompetition } from './leagues.js';
import { cupRoundKey, knockoutRoundKey, uefaCompetition, type KnockoutRound } from './pluginScreens.js';

export interface ScreenRoundTie {
  round_key: string;
  home_team: string;
  away_team: string;
  leg1_home_score?: number | null;
  leg1_away_score?: number | null;
  agg_home: number | null;
  agg_away: number | null;
  winner_team: string | null;
}

export type ScreenRound = { competition: string; key: string; ties: ScreenRoundTie[] } | { skip: string };

/** `normalize` maps FM's competition name to the app's ("Gvia HaMedina" → "State Cup"). */
export function knockoutScreenRound(round: KnockoutRound, normalize: (name: string) => string): ScreenRound {
  // A UEFA round, or a domestic cup's (FM's "Gvia HaMedina" → State Cup)
  // from its 32-team round on — the bracket the app draws for cups.
  const uefa = uefaCompetition(round.competition);
  const cupName = uefa ? null : normalize(String(round.competition ?? '').trim());
  const competition = uefa ?? (isCupCompetition(cupName) ? cupName : null);
  const key = uefa ? knockoutRoundKey(round.stage) : cupRoundKey(round.stage, round.ties.length);
  if (!competition) return { skip: `not a knockout competition the app tracks (${round.competition ?? '?'} / ${round.stage ?? '?'})` };
  if (!key) {
    return { skip: uefa
      ? `not a UEFA knockout round the app knows (${round.competition ?? '?'} / ${round.stage ?? '?'})`
      : `${competition}: ${round.stage ?? 'this round'} (${round.ties.length} ties) is before the 32-team bracket` };
  }
  // Home side = leg-1 host (the app's leg convention). The screen shows one
  // leg's score, not which leg, so only the aggregate and winner are kept.
  return {
    competition,
    key,
    ties: round.ties.map((t) => ({
      round_key: key, home_team: t.home, away_team: t.away,
      // A cup tie is one match: its score is the tie's (FM shows an
      // aggregate only for two-legged ties).
      ...(uefa || t.aggregateHome != null ? {} : { leg1_home_score: t.homeScore, leg1_away_score: t.awayScore }),
      agg_home: t.aggregateHome ?? (uefa ? null : t.homeScore), agg_away: t.aggregateAway ?? (uefa ? null : t.awayScore),
      winner_team: t.winner === 'home' ? t.home : t.winner === 'away' ? t.away : null,
    })),
  };
}
