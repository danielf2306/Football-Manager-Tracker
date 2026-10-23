/* ──────────────────────────────────────────────────────────────────────────
   squadPositions — the position-line data model shared by the Squad screen.

   A player has a primary `position` (e.g. 'RW') plus optional secondary
   positions (stored on the players row as a comma-separated `secondary_positions`
   string, surfaced per-player on the season-stats payload). Both map to one of
   four lines via POS_GROUP, and secondary positions may cross lines (a RW with
   secondary RM/RB, a CDM with secondary CB) — this is intentional and drives the
   Best XI auto-pick and the swap picker.
   ────────────────────────────────────────────────────────────────────── */

export type Line = 'GK' | 'DEF' | 'MID' | 'ATT';

/* position → line. Covers the FM role abbreviations the app stores; unknown
   roles fall through to `undefined` (handled by callers via `lineOf`). */
export const POS_GROUP: Record<string, Line> = {
  GK: 'GK',
  CB: 'DEF', LB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF', DEF: 'DEF',
  CDM: 'MID', CM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID', DM: 'MID', AM: 'MID', MID: 'MID',
  LW: 'ATT', RW: 'ATT', ST: 'ATT', CF: 'ATT', SS: 'ATT', ATT: 'ATT',
};

/** Resolve a player's line from a position string (case/space tolerant). */
export function lineOf(pos: string | null | undefined): Line | undefined {
  if (!pos) return undefined;
  return POS_GROUP[pos.trim().toUpperCase()];
}

/** Parse the stored `secondary_positions` string ("RB,LB,CDM") into roles. */
export function parseSecondary(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,/|]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

/** Every line a player can credibly fill — primary plus secondary positions. */
export function linesOf(pos: string | null | undefined, pos2: string[]): Set<Line> {
  const set = new Set<Line>();
  const primary = lineOf(pos);
  if (primary) set.add(primary);
  for (const q of pos2) {
    const l = POS_GROUP[q];
    if (l) set.add(l);
  }
  return set;
}

/* position-line identity colours — soft, muted palette.
   GK yellow · DEF blue · MID green · ATT pink. Used for token fill, shirt
   badge, the card strip, position labels and the filter swatch. */
export const LINE: Record<Line, { c: string; soft: string; ink: string; full: string }> = {
  // Tokens (src/index.css): the classic muted palette by default; the
  // Broadcast design swaps in the "club tone" set — the club colour in three
  // depths (DEF deep, MID full, ATT light) with GK gold.
  GK: { c: 'var(--line-gk)', soft: 'var(--line-gk-soft)', ink: 'var(--line-gk-ink)', full: 'Goalkeepers' },
  DEF: { c: 'var(--line-def)', soft: 'var(--line-def-soft)', ink: 'var(--line-def-ink)', full: 'Defence' },
  MID: { c: 'var(--line-mid)', soft: 'var(--line-mid-soft)', ink: 'var(--line-mid-ink)', full: 'Midfield' },
  ATT: { c: 'var(--line-att)', soft: 'var(--line-att-soft)', ink: 'var(--line-att-ink)', full: 'Attack' },
};

export const LINE_ORDER: Line[] = ['GK', 'DEF', 'MID', 'ATT'];
