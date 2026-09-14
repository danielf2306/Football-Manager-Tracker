/* ──────────────────────────────────────────────────────────────────────────
   playerPhotos — module-level cache of user-uploaded player headshots.

   Same pattern as clubMetaOverrides: bulk-loaded once at boot from
   /api/player-photos, then updated in-place after each PUT/DELETE so
   the UI re-renders without a round-trip. Keyed on players.id
   (numeric) because player rows are renameable but their id is
   stable.

   What the cache holds is a URL, not the image. /api/player-photos used to
   hand back every headshot as base-64 in one JSON body, which the browser
   could not cache and re-downloaded on every app open. Now it returns only
   who has a photo and when it changed, and each entry becomes a src pointing
   at that player's own endpoint — so the browser caches each headshot, and
   only fetches the ones actually about to be drawn.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

const photos = new Map<number, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

export function getPlayerPhoto(playerId: number | null | undefined): string | null {
  if (!playerId) return null;
  return photos.get(playerId) ?? null;
}

/** The cacheable URL for one player's headshot. The `v` is the row's
 *  updated_at, so replacing a photo produces a new URL and the old one can
 *  be cached indefinitely. */
export function playerPhotoUrl(playerId: number, version?: string | null): string {
  const v = version ? `?v=${encodeURIComponent(version)}` : '';
  return `/api/players/${playerId}/photo${v}`;
}

export function setAllPlayerPhotos(
  rows: Array<{ player_id: number; updated_at?: string | null; photo_data_url?: string }>,
): void {
  photos.clear();
  for (const r of rows) {
    // photo_data_url is still accepted so an older cached response, or a
    // caller that already has the bytes, keeps working.
    photos.set(r.player_id, r.photo_data_url ?? playerPhotoUrl(r.player_id, r.updated_at));
  }
  notify();
}

export function upsertPlayerPhoto(playerId: number, dataUrl: string): void {
  photos.set(playerId, dataUrl);
  notify();
}

export function removePlayerPhoto(playerId: number): void {
  photos.delete(playerId);
  notify();
}

export function usePlayerPhotoVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}

/** The headshot to draw for a player, plus the onError to hand the <img>.
 *
 *  Subscribes to the cache, so a photo saved elsewhere appears immediately.
 *  A broken image is remembered by its src rather than by a boolean: a
 *  boolean would null the photo, which would change the value a reset effect
 *  watches, which would clear the boolean and retry the same broken image
 *  forever. Keyed on the src, a replaced photo retries by itself and a
 *  genuinely broken one stays down. */
export function usePlayerPhotoSrc(playerId: number | null | undefined): {
  photo: string | null;
  onError: () => void;
} {
  usePlayerPhotoVersion();
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const stored = playerId ? getPlayerPhoto(playerId) : null;
  const photo = stored && stored !== failedSrc ? stored : null;
  const onError = React.useCallback(() => setFailedSrc(stored), [stored]);
  return { photo, onError };
}
