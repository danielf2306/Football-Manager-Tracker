/* ──────────────────────────────────────────────────────────────────────────
   clubNames — canonicalise opponent club names so OCR variants of the same club
   ("Man City" / "Manchester City", "F.C. Ashdod" / "FC Ashdod") collapse to a
   single canonical name. This stops the same club from being split across rows
   in rivals / head-to-head / team profiles.

   Pure module (no DB import). The server seeds the canonical name set once at
   startup via setCanonicalClubs(KNOWN_CLUBS_SEED names); tests seed a fixture.

   Matching is deliberately conservative — it only rewrites a name when it maps
   to a KNOWN canonical club (exact normalised match) or an explicit alias whose
   target is canonical. Anything else is returned unchanged: we never guess and
   never risk merging two genuinely different clubs.
   ────────────────────────────────────────────────────────────────────── */

import { CLUB_ALIASES } from './clubAliases';

/** Lower-case, strip accents, fold punctuation/`&` to spaces, collapse runs. */
export function normalizeClubKey(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics (Atlético → Atletico)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.'’`]/g, '') // drop dots/apostrophes: F.C.→FC, Nott'm→Nottm, Be'er→Beer
    .replace(/[\-/_]/g, ' ') // hyphens/slashes/underscores → space
    .replace(/\s+/g, ' ')
    .trim();
}

// Pre-normalise the alias keys (from clubAliases.ts) so lookups are case- /
// punctuation- / accent-insensitive without callers having to care.
const ALIASES = new Map<string, string>();
for (const [k, v] of Object.entries(CLUB_ALIASES)) ALIASES.set(normalizeClubKey(k), v);

let CANON_BY_KEY = new Map<string, string>(); // normalised canonical key → canonical name
let CANON_SET = new Set<string>(); // the canonical names themselves

/** Seed the canonical club set (server: KNOWN_CLUBS_SEED names; tests: fixture). */
export function setCanonicalClubs(names: string[]): void {
  CANON_BY_KEY = new Map();
  CANON_SET = new Set();
  for (const n of names) {
    if (!n) continue;
    CANON_SET.add(n);
    const key = normalizeClubKey(n);
    if (!CANON_BY_KEY.has(key)) CANON_BY_KEY.set(key, n);
  }
}

/** Map a raw/OCR opponent name to its canonical form, or return it unchanged. */
export function canonicalClubName(raw: string | null | undefined): string {
  const original = (raw ?? '').trim();
  if (!original) return original;
  const key = normalizeClubKey(original);
  const loaded = CANON_SET.size > 0;
  const aliasTarget = ALIASES.get(key);
  // 1) explicit alias — only when its target is a real canonical club (or when
  //    no canonical set is loaded yet, e.g. a pure unit test).
  if (aliasTarget && (!loaded || CANON_SET.has(aliasTarget))) return aliasTarget;
  // 2) normalised exact match against a known canonical club.
  if (loaded) {
    const hit = CANON_BY_KEY.get(key);
    if (hit) return hit;
  }
  // 3) unknown — never guess.
  return original;
}
