/* ──────────────────────────────────────────────────────────────────────────
   injuries — who is out injured (GET /api/saves/:id/injuries, read from FM's
   Medical Centre by the in-game plugins — src/pluginInjuries.ts). The Squad
   tab lists them ("Out injured", as FM Match Data's Tracker) and marks each
   one beside his name.
   ────────────────────────────────────────────────────────────────────── */

export interface Injury {
  id: number;
  fmId: number;
  playerId: number | null;
  name: string;
  playerName: string | null;
  description: string;
  since: string | null;
  expected: string | null;
  expectedReturn: string | null;
  duration: string | null;
  severity: number | null;
  recovered: string | null;
}

export interface InjuriesPayload { today: string | null; current: Injury[]; recent: Injury[] }

/** "2027-04-09" → "9 Apr". */
export function dayLabel(ymd: string | null | undefined): string | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return null;
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** The right-hand line of a row: "back ~9 Apr", else FM's estimate ("2 - 3 weeks"), else "out". */
export function returnLabel(i: Pick<Injury, 'expectedReturn' | 'expected'>): string {
  const d = dayLabel(i.expectedReturn);
  return d ? `back ~${d}` : i.expected ?? 'out';
}

/** The sub line: "A bruised ankle · since 4 Apr". */
export function injurySubline(i: Pick<Injury, 'description' | 'since'>): string {
  const d = dayLabel(i.since);
  return d ? `${i.description} · since ${d}` : i.description;
}

/** A player's open injury, by the app's player id, else his FM id. */
export function injuryLookup(current: Injury[]): (p: { id?: number | null; fm_id?: number | null }) => Injury | null {
  const byId = new Map<number, Injury>();
  const byFm = new Map<number, Injury>();
  for (const i of current) {
    if (i.playerId != null && !byId.has(i.playerId)) byId.set(i.playerId, i);
    if (!byFm.has(i.fmId)) byFm.set(i.fmId, i);
  }
  return (p) => (p.id != null ? byId.get(p.id) : undefined) ?? (p.fm_id != null ? byFm.get(p.fm_id) : undefined) ?? null;
}
