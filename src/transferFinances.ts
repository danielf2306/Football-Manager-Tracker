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

/* ── which transfer rows belong to a save ───────────────────────────────
   A player's row is shared by every save, and so is his transfer ledger:
   each row names its save, except older ones written before saves were
   tracked (save_id NULL). Those used to show in EVERY save's player card —
   a sale from one career beside the same player in another. */

export interface SaveScope {
  saveId: number;
  /** The seasons of this save. */
  seasonIds: ReadonlySet<number>;
  /** True when the player also played, or has a transfer, in another save. */
  elsewhere: boolean;
}

/** Is this ledger row part of the save's story?
 *   • it names the save → yes; another save → no;
 *   • it names no save but a season → that season decides;
 *   • it names neither → only when the player exists in this save alone. */
export function transferBelongsToSave(row: { save_id?: number | null; season_id?: number | null }, scope: SaveScope): boolean {
  if (row.save_id != null) return Number(row.save_id) === scope.saveId;
  if (row.season_id != null) return scope.seasonIds.has(Number(row.season_id));
  return !scope.elsewhere;
}

/* ── one move, one ledger row ───────────────────────────────────────────
   Merging two player rows moves both rows' transfers onto the kept one, so
   a signing read for each of them ("Lonwijk", "Nigel Lonwijk") ended up
   listed two or three times — and its fee counted as many times. */

export interface LedgerRow {
  id: number; player_id: number; save_id?: number | null; season_id?: number | null;
  season_label?: string | null; transfer_type?: string | null; club?: string | null; fee?: string | null;
}

/** The ids of rows repeating another row's move — same player, save, season,
 *  type and club. The row with a fee stays, then the oldest. A row naming no
 *  season is never taken for a repeat. */
export function duplicateTransferIds(rows: LedgerRow[]): number[] {
  const text = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const kept = new Map<string, LedgerRow>();
  const drop: number[] = [];
  for (const r of [...rows].sort((a, b) => Number(a.id) - Number(b.id))) {
    if (r.season_id == null && !text(r.season_label)) continue;
    const key = [r.player_id, r.save_id ?? '', r.season_id ?? '', r.season_id == null ? text(r.season_label) : '', text(r.transfer_type), text(r.club)].join('|');
    const first = kept.get(key);
    if (!first) { kept.set(key, r); continue; }
    if (!text(first.fee) && text(r.fee)) { drop.push(Number(first.id)); kept.set(key, r); } else drop.push(Number(r.id));
  }
  return drop.sort((a, b) => a - b);
}
