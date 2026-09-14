/* ──────────────────────────────────────────────────────────────────────────
   stadiumNameMatch — match a picked image file to a ground we know about.

   The facepack uploader for players has it easy: those files are named
   "<fm_id>.png", so the key is exact. We store no UID for stadiums, so a
   stadium photo has to be matched on its *name* — which means coping with
   however the file arrived: different case, underscores instead of spaces,
   an accent dropped, a "(1)" a browser appended on a second download.

   Reuses normalizeClubKey (the club matcher's normaliser) so a ground and a
   club name fold the same way — accents stripped, punctuation dropped,
   separators collapsed.
   ────────────────────────────────────────────────────────────────────── */

import { normalizeClubKey } from './clubNames';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)$/i;

/**
 * Strip a file name back to the ground name it is trying to spell:
 * drops the extension, a duplicate marker a download added, and any
 * leading batch numbering.
 */
export function stadiumNameFromFile(fileName: string): string {
  let base = String(fileName ?? '').trim();
  base = base.replace(/^.*[\\/]/, '');          // any path the picker included
  base = base.replace(IMAGE_EXT, '');           // extension
  base = base.replace(/\s*[-_]?\s*copy(\s*\d+)?$/i, '');  // "… copy", "… copy 2"
  base = base.replace(/\s*\(\d+\)$/, '');       // "… (1)"
  base = base.replace(/^\d{1,3}\s*[-._)]\s+/, ''); // "01 - Old Trafford"
  return base.trim();
}

export type StadiumIndex = {
  /** normalised key → the canonical stadium name */
  byKey: Map<string, string>;
  /** keys that more than one known ground folds to — refused rather than guessed */
  ambiguous: Set<string>;
};

/** Build the lookup once per request rather than per file. */
export function buildStadiumIndex(knownNames: Iterable<string>): StadiumIndex {
  const byKey = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const name of knownNames) {
    const canonical = String(name ?? '').trim();
    if (!canonical) continue;
    const key = normalizeClubKey(canonical);
    if (!key) continue;
    const seen = byKey.get(key);
    if (seen === undefined) {
      byKey.set(key, canonical);
    } else if (seen !== canonical) {
      // Two different grounds spell the same once folded — picking either
      // would put a photo on the wrong one.
      ambiguous.add(key);
    }
  }
  return { byKey, ambiguous };
}

export type MatchResult =
  | { status: 'matched'; stadium: string }
  | { status: 'unmatched' }
  | { status: 'ambiguous' };

/** Resolve one picked file to a known ground, or say why it can't be. */
export function matchStadiumFile(fileName: string, index: StadiumIndex): MatchResult {
  const key = normalizeClubKey(stadiumNameFromFile(fileName));
  if (!key) return { status: 'unmatched' };
  if (index.ambiguous.has(key)) return { status: 'ambiguous' };
  const stadium = index.byKey.get(key);
  return stadium ? { status: 'matched', stadium } : { status: 'unmatched' };
}
