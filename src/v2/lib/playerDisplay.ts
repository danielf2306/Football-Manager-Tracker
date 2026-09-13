/* ──────────────────────────────────────────────────────────────────────────
   playerDisplay — module-level cache of `players.name → full_name` so
   every UI site that renders a scorer / squad name can lift the short
   OCR value to the enriched full name.

   Bulk-loaded once at boot from /api/player-full-names; kept in sync
   via upsertPlayerFullName / removePlayerFullName after single-player
   edits. Mirrors the clubMetaOverrides pattern.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

const store = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

function key(s: string): string {
  return s.trim().toLowerCase();
}

export function setAllPlayerFullNames(rows: Array<{ name: string; full_name: string }>): void {
  store.clear();
  for (const r of rows) {
    const trimmed = (r.full_name ?? '').trim();
    if (r.name && trimmed) store.set(key(r.name), trimmed);
  }
  notify();
}

export function upsertPlayerFullName(name: string, fullName: string): void {
  const trimmed = (fullName ?? '').trim();
  if (!name) return;
  if (trimmed) store.set(key(name), trimmed);
  else store.delete(key(name));
  notify();
}

export function removePlayerFullName(name: string): void {
  if (!name) return;
  store.delete(key(name));
  notify();
}

/** Return the enriched full name for a player identified by their
 *  players.name value (usually the last name OCR captured), falling
 *  back to the input if no override is set. */
export function playerDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  return store.get(key(name)) ?? name;
}

export function usePlayerFullNameVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}
