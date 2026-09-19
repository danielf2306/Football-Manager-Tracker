/* ──────────────────────────────────────────────────────────────────────────
   seasonLabel — shortening a season's name for places that list several of
   them in a row.
   ────────────────────────────────────────────────────────────────────── */

/**
 * "2029/30 Season" → "2029/30".
 *
 * Under a heading like Trophy cabinet the word carries nothing, and six of
 * them in one line is what pushed the season list wide enough to crush the
 * competition name beside it. Only a trailing "Season"/"Seasons" is removed —
 * a name that is nothing else keeps it, so a row can never end up blank.
 */
export function shortSeason(name: string | null | undefined): string {
  const raw = String(name ?? '').trim();
  const trimmed = raw.replace(/\s+seasons?$/i, '').trim();
  return trimmed.length > 0 ? trimmed : raw;
}
