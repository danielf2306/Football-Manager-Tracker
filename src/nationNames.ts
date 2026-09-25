import { countryToIso } from './v2/lib/countryFlags';

/* ──────────────────────────────────────────────────────────────────────────
   nationNames — collapse the spellings a free-text `players.nation` drifts
   into ("Israel", "israel ", "ISRAEL", "ישראל", "Israeli") onto ONE country.

   The Career Atlas used to group on the raw trimmed string, so every
   spelling became its own card and the same country showed up twice.
   Grouping on the ISO code fixes that for every country the flag registry
   knows; anything it doesn't know falls back to a case/space-insensitive
   key, so two spellings of an unknown nation still merge.
   ────────────────────────────────────────────────────────────────────── */

/** Stable grouping key for a free-text nation, or null for a blank one.
 *  Home nations keep their own key (GB-ENG ≠ GB-SCT) — they are separate
 *  football nations even though the world map draws one UK polygon. */
export function nationGroupKey(raw: string | null | undefined): string | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  const iso = countryToIso(s);
  if (iso) return 'iso:' + iso;
  return 'txt:' + s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
}

/** Pick the one spelling to show for a group, given each spelling's player
 *  count. A Latin spelling the flag registry recognises wins (so "Israel"
 *  beats "ישראל" — the rest of the app speaks English country names), then
 *  the most used, then the one written with capitals ("Israel" over
 *  "israel"). */
export function pickNationDisplay(spellings: Map<string, number>): string {
  let best: string | null = null;
  let bestScore: [number, number, number] = [-1, -1, -1];
  for (const [name, count] of spellings) {
    const score: [number, number, number] = [
      countryToIso(name) && /[A-Za-z]/.test(name) ? 1 : 0,
      count,
      /[A-Z]/.test(name) ? 1 : 0,
    ];
    const better =
      score[0] !== bestScore[0] ? score[0] > bestScore[0]
        : score[1] !== bestScore[1] ? score[1] > bestScore[1]
          : score[2] !== bestScore[2] ? score[2] > bestScore[2]
            : best !== null && name.localeCompare(best) < 0;
    if (best === null || better) {
      best = name;
      bestScore = score;
    }
  }
  return best ?? '';
}
