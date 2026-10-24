/* ──────────────────────────────────────────────────────────────────────────
   seasonForDate — which season of a save a dated match belongs to, so a
   report the plugin sends from an OLD match lands in its own season
   instead of the active one.

   In order:
     1. the season whose matches span the date (first → last match);
     2. the season whose name covers it — "2025/26" = 1 Jul 2025 → 30 Jun
        2026, "2026" = the calendar year;
     3. a date after every match the save has → the active season (a new
        season not created in the app yet still lands where it used to).
   Anything else — before the save's first match, or in a gap the names
   don't settle — is no season: the caller skips rather than guess.
   Pure; tested in seasonForDate.test.ts.
   ────────────────────────────────────────────────────────────────────── */

export interface SeasonSpan {
  id: number;
  name: string;
  /** Earliest / latest match_date of the season's matches (YYYY-MM-DD). */
  firstDate: string | null;
  lastDate: string | null;
}

export type SeasonPick =
  | { seasonId: number; by: 'no_date' | 'matches' | 'name' | 'latest' }
  | { seasonId: null; reason: string };

/** "2025/26" / "25/26" / "2025-2026" → 1 Jul 2025 – 30 Jun 2026; "2026" → the year. */
export function seasonNameSpan(name: string): { from: string; to: string } | null {
  const full = (y: string) => {
    const n = Number(y);
    return y.length >= 4 ? n : n < 50 ? 2000 + n : 1900 + n;
  };
  const split = String(name ?? '').match(/(\d{2,4})\s*[/\-–]\s*(\d{2,4})/);
  if (split) {
    const a = full(split[1]);
    const b = full(split[2]);
    if (b !== a + 1 && b % 100 !== (a + 1) % 100) return null;
    return { from: `${a}-07-01`, to: `${a + 1}-06-30` };
  }
  const single = String(name ?? '').match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
  if (single) return { from: `${single[1]}-01-01`, to: `${single[1]}-12-31` };
  return null;
}

const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

export function seasonForDate(date: string | null | undefined, seasons: SeasonSpan[], activeId: number): SeasonPick {
  if (!isDate(date)) return { seasonId: activeId, by: 'no_date' };

  const byMatches = seasons.filter((s) => isDate(s.firstDate) && isDate(s.lastDate) && s.firstDate! <= date && date <= s.lastDate!);
  if (byMatches.length === 1) return { seasonId: byMatches[0].id, by: 'matches' };

  // Overlapping spans (or none): the name decides, among those if any.
  const pool = byMatches.length > 1 ? byMatches : seasons;
  const byName = pool.filter((s) => {
    const span = seasonNameSpan(s.name);
    return span != null && span.from <= date && date <= span.to;
  });
  if (byName.length === 1) return { seasonId: byName[0].id, by: 'name' };
  if (byMatches.length > 1) return { seasonId: null, reason: `${date} falls in more than one season's matches` };

  const last = seasons.map((s) => s.lastDate).filter(isDate).sort().pop();
  if (!last || date > last) return { seasonId: activeId, by: 'latest' };
  return { seasonId: null, reason: `no season in the app covers ${date}` };
}
