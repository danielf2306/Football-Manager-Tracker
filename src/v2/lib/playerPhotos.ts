/* ──────────────────────────────────────────────────────────────────────────
   playerPhotos — module-level cache of user-uploaded player headshots.

   Same pattern as clubMetaOverrides: bulk-loaded once at boot from
   /api/player-photos, then updated in-place after each PUT/DELETE so
   the UI re-renders without a round-trip. Keyed on players.id
   (numeric) because player rows are renameable but their id is
   stable.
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

export function setAllPlayerPhotos(rows: Array<{ player_id: number; photo_data_url: string }>): void {
  photos.clear();
  for (const r of rows) photos.set(r.player_id, r.photo_data_url);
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
