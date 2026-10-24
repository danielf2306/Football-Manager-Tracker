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

/**
 * A domestic cup round lined up with the next one. Every round is drawn
 * anew, so the screen's order says nothing about who meets whom next: the
 * two ties feeding next-round tie j go to rows 2j (its home club's) and
 * 2j+1 (its away club's), and only those rows get a connector. Ties with
 * no next-round match keep the free rows, unlinked. Before the next draw
 * the order stays and every row links to its ghost.
 */
export function alignCupRound<T extends FeederTie>(
  ties: T[],
  next: Array<FeederTie | null | undefined>,
  rows: number,
): { slots: Array<T | null>; linked: boolean[] } {
  const slots: Array<T | null> = Array.from({ length: rows }, () => null);
  const linked = Array.from({ length: rows }, () => false);
  if (!next.some(Boolean)) {
    ties.slice(0, rows).forEach((t, i) => { slots[i] = t; linked[i] = true; });
    return { slots, linked };
  }
  const reached = (t: T) => (t.winner_team ? [t.winner_team] : [t.home_team, t.away_team]).map(key).filter(Boolean);
  const left: T[] = [];
  for (const t of ties) {
    const teams = reached(t);
    let placed = false;
    next.forEach((n, j) => {
      if (placed || !n) return;
      for (const [side, club] of [[0, n.home_team], [1, n.away_team]] as const) {
        const row = 2 * j + side;
        if (!placed && row < rows && slots[row] == null && teams.includes(key(club))) {
          slots[row] = t;
          linked[row] = true;
          placed = true;
        }
      }
    });
    if (!placed) left.push(t);
  }
  for (const t of left) {
    const free = slots.findIndex((s) => s == null);
    if (free < 0) break;
    slots[free] = t;
  }
  return { slots, linked };
}
