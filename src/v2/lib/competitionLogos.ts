/* ──────────────────────────────────────────────────────────────────────────
   competitionLogos — module-level cache of user-uploaded competition
   badge/logo image URLs. Mirrors trophyImages.ts: the boot fetch is a
   small list of {competition, updated_at}, and each entry becomes a
   versioned URL pointing at that competition's own endpoint. That way
   the browser caches every logo independently and only invalidates the
   one that was actually re-uploaded.

   The competition badge is a separate concept from the trophy image
   (see TrophyImage): the trophy is the cup on a hero card, the badge
   is the compact emblem that reads well beside a competition label
   inside a chip or a row.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

const overrides = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

/** Server URL for a competition's logo override, versioned by updated_at
 *  so a swap invalidates the browser cache for that one URL. Null when
 *  the user hasn't uploaded a badge for this competition. */
export function competitionLogoUrl(competition: string | null | undefined): string | null {
  if (!competition) return null;
  return overrides.get(competition) ?? null;
}

export function setAllCompetitionLogos(rows: Array<{ competition: string; updated_at?: string | null }>): void {
  overrides.clear();
  for (const r of rows) {
    if (!r.competition) continue;
    const v = r.updated_at ? `?v=${encodeURIComponent(r.updated_at)}` : '';
    overrides.set(r.competition, `/api/competitions/${encodeURIComponent(r.competition)}/logo${v}`);
  }
  notify();
}

export function upsertCompetitionLogo(competition: string, updatedAt: string): void {
  if (!competition) return;
  overrides.set(competition, `/api/competitions/${encodeURIComponent(competition)}/logo?v=${encodeURIComponent(updatedAt)}`);
  notify();
}

export function removeCompetitionLogo(competition: string): void {
  overrides.delete(competition);
  notify();
}

export function useCompetitionLogoVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}
