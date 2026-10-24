/* ──────────────────────────────────────────────────────────────────────────
   bracketFeeders — lines the playoff column up with the Round of 16.

   A UEFA playoff winner meets a seeded club in the R16, so playoff tie i
   doesn't feed R16 tie i: the draw decides. Each playoff tie is moved to
   the row of the R16 tie its winner (or, before it's played, either club)
   is in, and only those rows get a connector. Ties with no R16 match keep
   the free rows in their own order, unlinked. Before the R16 draw there's
   nothing to follow, so the order stays and every row links to its ghost.
   ────────────────────────────────────────────────────────────────────── */

export interface FeederTie {
  home_team: string | null;
  away_team: string | null;
  winner_team: string | null;
}

const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function alignFeeders<T extends FeederTie>(
  playoff: T[],
  r16: Array<FeederTie | undefined>,
  rows: number,
): { slots: Array<T | null>; linked: boolean[] } {
  const slots: Array<T | null> = Array.from({ length: rows }, () => null);
  const linked = Array.from({ length: rows }, () => false);
  if (!r16.some(Boolean)) {
    playoff.slice(0, rows).forEach((t, i) => { slots[i] = t; linked[i] = true; });
    return { slots, linked };
  }
  const left: T[] = [];
  for (const p of playoff) {
    const teams = (p.winner_team ? [p.winner_team] : [p.home_team, p.away_team]).map(key).filter(Boolean);
    const j = r16.findIndex((r, i) => i < rows && r && slots[i] == null
      && (teams.includes(key(r.home_team)) || teams.includes(key(r.away_team))));
    if (j >= 0) { slots[j] = p; linked[j] = true; } else left.push(p);
  }
  for (const p of left) {
    const free = slots.findIndex((s) => s == null);
    if (free < 0) break;
    slots[free] = p;
  }
  return { slots, linked };
}
