/* ──────────────────────────────────────────────────────────────────────────
   Competition reclassification rules shared between the ingest paths.

   Keeping these in their own file (small, pure, no DB) means they can be
   unit-tested and the server import stays a one-liner.
   ────────────────────────────────────────────────────────────────────── */

/** European main-stage → qualifier mapping used by the summer-window rule.
 *  CL / EL / ECL main-stage fixtures don't start until mid-September, so a
 *  match the OCR reads as the main stage between 15 Jun and 1 Sep is almost
 *  certainly a qualifying round the user hasn't labelled yet. */
export const EURO_SUMMER_QUALIFIER_MAP: Record<string, string> = {
  'Champions League': 'CL Qualifiers',
  'Europa League': 'EL Qualifiers',
  'Conference League': 'ECL Qualifiers',
};

/** OCR ingest rule: reclassify a European main-stage match played between
 *  15 Jun and 1 Sep (inclusive) as its qualifier variant. Dates outside
 *  the window, non-European competitions, and already-qualifier labels
 *  pass through unchanged. Expects `matchDate` as an ISO date string
 *  (YYYY-MM-DD or any form `Date` can parse) — a missing or unparseable
 *  date leaves the competition alone, because without a date we can't tell
 *  which side of the window the match falls on. */
export function applySummerQualifierRule(
  competition: string,
  matchDate: string | null | undefined,
): string {
  const mapped = EURO_SUMMER_QUALIFIER_MAP[competition];
  if (!mapped) return competition;
  if (!matchDate) return competition;
  // Parse in UTC so a browser timezone can't shift Jun 15 / Sep 1 either
  // side of the window at midnight. We only need month+day — the year is
  // implicit (same year as the match).
  const d = new Date(matchDate);
  if (Number.isNaN(d.getTime())) return competition;
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const inWindow =
    (month === 6 && day >= 15) ||
    month === 7 ||
    month === 8 ||
    (month === 9 && day <= 1);
  return inWindow ? mapped : competition;
}
