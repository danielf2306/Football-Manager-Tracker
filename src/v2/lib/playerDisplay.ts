/* ──────────────────────────────────────────────────────────────────────────
   playerDisplay — module-level cache of `players.name → full_name` so
   every UI site that renders a scorer / squad name can lift the short
   OCR value to the enriched full name.

   Two layers:
     • globalStore — one entry per players.name across the whole app,
       boot-loaded from /api/player-full-names.
     • saveStore — per-save overrides for the currently-active save,
       loaded from /api/saves/:id/player-full-names when the save opens.
       Wins over globalStore so the same OCR last name can point to
       different real players in different saves.

   Kept in sync via upsertPlayerFullName / upsertPlayerFullNameForSave
   after single-player edits. Mirrors the clubMetaOverrides pattern.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

const globalStore = new Map<string, string>();
const saveStore = new Map<string, string>();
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
  globalStore.clear();
  for (const r of rows) {
    const trimmed = (r.full_name ?? '').trim();
    if (r.name && trimmed) globalStore.set(key(r.name), trimmed);
  }
  notify();
}

export function upsertPlayerFullName(name: string, fullName: string): void {
  const trimmed = (fullName ?? '').trim();
  if (!name) return;
  if (trimmed) globalStore.set(key(name), trimmed);
  else globalStore.delete(key(name));
  notify();
}

export function removePlayerFullName(name: string): void {
  if (!name) return;
  globalStore.delete(key(name));
  notify();
}

/** Replace the per-save override map for the currently-active save.
 *  Called on save open. Pass an empty array to clear (e.g. when the
 *  user backs out to Saves Home). */
export function setAllPlayerFullNamesForSave(rows: Array<{ name: string; full_name: string }>): void {
  saveStore.clear();
  for (const r of rows) {
    const trimmed = (r.full_name ?? '').trim();
    if (r.name && trimmed) saveStore.set(key(r.name), trimmed);
  }
  notify();
}

export function upsertPlayerFullNameForSave(name: string, fullName: string): void {
  const trimmed = (fullName ?? '').trim();
  if (!name) return;
  if (trimmed) saveStore.set(key(name), trimmed);
  else saveStore.delete(key(name));
  notify();
}

export function removePlayerFullNameForSave(name: string): void {
  if (!name) return;
  saveStore.delete(key(name));
  notify();
}

/** Return the enriched full name for a player identified by their
 *  players.name value (usually the last name OCR captured). Prefers
 *  the per-save override, then the global full_name, then the input. */
export function playerDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  const k = key(name);
  return saveStore.get(k) ?? globalStore.get(k) ?? name;
}

/** Return whichever full_name currently applies (per-save first),
 *  or null if neither layer has an entry — useful for the profile
 *  header that wants to show `null` distinctly from a no-op wrap. */
export function playerFullNameOrNull(name: string | null | undefined): string | null {
  if (!name) return null;
  const k = key(name);
  return saveStore.get(k) ?? globalStore.get(k) ?? null;
}

/** Return the current per-save override for this player, or null when
 *  the active save has no override. Global full_name is ignored. */
export function playerSaveFullNameOrNull(name: string | null | undefined): string | null {
  if (!name) return null;
  return saveStore.get(key(name)) ?? null;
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
