/* What a season's transfers cost and brought in, per player — for the badge
   beside each row of the season's transfer list. Only the rows handed in
   count: a player's row in the app is shared by every save, so anything
   wider than "this season's moves" mixes careers. */

export interface SeasonMove { playerId: number; type: string; fee: number }
export interface PlayerFinance { spent: number; received: number; net: number }

const PAID_IN = new Set(['Bought', 'Loan']);
const PAID_OUT = new Set(['Sold', 'Loan Out']);

/** playerId → the money of his moves; a player with no fee at all is left out. */
export function seasonPlayerFinances(moves: SeasonMove[]): Record<number, PlayerFinance> {
  const out: Record<number, PlayerFinance> = {};
  for (const m of moves) {
    if (!(m.fee > 0)) continue;
    const spent = PAID_IN.has(m.type) ? m.fee : 0;
    const received = PAID_OUT.has(m.type) ? m.fee : 0;
    if (spent === 0 && received === 0) continue;
    const f = out[m.playerId] ?? { spent: 0, received: 0, net: 0 };
    f.spent += spent;
    f.received += received;
    f.net = f.received - f.spent;
    out[m.playerId] = f;
  }
  return out;
}
