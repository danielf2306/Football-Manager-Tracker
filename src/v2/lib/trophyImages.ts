/* ──────────────────────────────────────────────────────────────────────────
   trophyImages — module-level cache of user-uploaded competition
   trophy image URLs. Mirrors playerPhotos / clubMetaOverrides: the
   boot fetch is a small list of {competition, updated_at}, and each
   entry becomes a versioned URL pointing at that trophy's own
   endpoint. That way the browser caches every image independently
   and only invalidates the one that was actually re-uploaded.

   Fallback chain the UI walks:
     1. DB override at /api/competitions/<slug>/trophy?v=<updated_at>
     2. Bundled default at /trophies/<slug>.webp (shipped in /public/)
     3. 🏆 emoji

   The trophyOverrideUrl() helper below returns the DB URL when the
   competition has a stored override; the caller then builds the
   fallback chain via the TrophyImage component in
   `src/v2/components/TrophyImage.tsx`.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

const overrides = new Map<string, string>(); // competition → versioned /api URL
/** competition → where an auto-imported picture came from (no entry for
 *  the user's own uploads). Shown as a small credit line. */
const credits = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

/** Slugs the app currently ships a bundled trophy image for in
 *  `/public/trophies/<slug>.webp`. Add a slug here the moment a matching
 *  .webp file is committed under public/trophies/, and TrophyImage will
 *  use it as the tier-2 fallback for that competition. Anything not in
 *  this set skips straight to the emoji, so we never fire a request that
 *  is guaranteed to 404 (which would waste Render bandwidth on every
 *  first paint of an in-save trophy list). */
const BUNDLED_TROPHY_SLUGS: ReadonlySet<string> = new Set<string>([
  // Fill in as bundled .webp files land in public/trophies/.
]);

function notify() {
  version++;
  for (const l of listeners) l();
}

/** Normalise a competition name to the slug we use for the bundled
 *  default asset ("Ligat Ha'Al" → "ligat-haal", "Champions League" →
 *  "champions-league"). Kept ASCII so the file name is portable. */
export function competitionSlug(competition: string | null | undefined): string | null {
  if (!competition) return null;
  const slug = competition
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || null;
}

/** Server URL for a competition's override, versioned by updated_at so
 *  a swap invalidates the browser cache for that one URL. Null when the
 *  user hasn't uploaded an override for this competition. */
export function trophyOverrideUrl(competition: string | null | undefined): string | null {
  if (!competition) return null;
  return overrides.get(competition) ?? null;
}

/** URL to the bundled default asset, or null if the app doesn't ship a
 *  file for this competition yet (so callers skip straight to the emoji
 *  without firing a 404 request). Extend BUNDLED_TROPHY_SLUGS the moment
 *  a matching .webp lands in public/trophies/. */
export function trophyDefaultUrl(competition: string | null | undefined): string | null {
  const slug = competitionSlug(competition);
  if (!slug) return null;
  return BUNDLED_TROPHY_SLUGS.has(slug) ? `/trophies/${slug}.webp` : null;
}

export function setAllTrophyOverrides(rows: Array<{ competition: string; updated_at?: string | null; credit?: string | null }>): void {
  overrides.clear();
  credits.clear();
  for (const r of rows) {
    if (!r.competition) continue;
    if (r.credit) credits.set(r.competition, r.credit);
    const v = r.updated_at ? `?v=${encodeURIComponent(r.updated_at)}` : '';
    overrides.set(r.competition, `/api/competitions/${encodeURIComponent(r.competition)}/trophy${v}`);
  }
  notify();
}

/** Credit for an auto-imported trophy picture, or null (user upload / none). */
export function trophyCredit(competition: string | null | undefined): string | null {
  if (!competition) return null;
  return credits.get(competition) ?? null;
}

/** Re-read the override list from the server (after a bulk import). */
export async function reloadTrophyOverrides(): Promise<void> {
  try {
    const r = await fetch('/api/competition-trophies');
    const j = r.ok ? await r.json() : null;
    if (Array.isArray(j?.overrides)) setAllTrophyOverrides(j.overrides);
  } catch { /* keep the current cache */ }
}

export function upsertTrophyOverride(competition: string, updatedAt: string): void {
  if (!competition) return;
  // A user upload replaces any imported picture — and its credit.
  credits.delete(competition);
  overrides.set(competition, `/api/competitions/${encodeURIComponent(competition)}/trophy?v=${encodeURIComponent(updatedAt)}`);
  notify();
}

export function removeTrophyOverride(competition: string): void {
  overrides.delete(competition);
  credits.delete(competition);
  notify();
}

export function useTrophyOverrideVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}
