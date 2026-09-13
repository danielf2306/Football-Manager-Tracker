/* ──────────────────────────────────────────────────────────────────────────
   clubColorOverrides — module-level cache of user-set team colour overrides.

   The static registries in clubColors.*.ts hold the "shipped" defaults;
   this store lets a user override any club's primary/secondary at runtime
   (persisted server-side, loaded once at app boot). `clubBrandHex()` and
   `clubBrandColors()` check here first before falling back to the static
   registry, so overrides propagate to every rendering site — rails,
   medallions, --team CSS var, everywhere.

   The store is a plain module-level Map + a listener set. Components that
   need to re-render on override changes call `useOverrideVersion()`,
   which is a thin useSyncExternalStore wrapper.
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

export type ColorOverride = { primary: string; secondary: string | null };

/** Mirror of the normalize() rules in clubColor.ts — must stay in sync. */
function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[._/'’\-]/g, ' ')
    .replace(/\b(fc|afc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whitespace-stripped fallback key so "Bnei Sakhnin" and "BneiSakhnin"
 *  resolve to the same override. Only consulted when the strict lookup misses. */
function tightKey(s: string): string {
  return normalize(s).replace(/\s+/g, '');
}

const store = new Map<string, ColorOverride>();
const storeTight = new Map<string, ColorOverride>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

/** Lookup: returns the override for a club name, or null if none. */
export function getOverrideFor(name: string | null | undefined): ColorOverride | null {
  if (!name) return null;
  const strict = store.get(normalize(name));
  if (strict != null) return strict;
  return storeTight.get(tightKey(name)) ?? null;
}

/** Bulk-set (called once at app boot from GET /api/team-colors). */
export function setAllOverrides(
  rows: Array<{ team_name: string; primary_hex: string; secondary_hex: string | null }>,
): void {
  store.clear();
  storeTight.clear();
  for (const r of rows) {
    const value = {
      primary: r.primary_hex,
      secondary: r.secondary_hex ?? null,
    };
    store.set(normalize(r.team_name), value);
    storeTight.set(tightKey(r.team_name), value);
  }
  notify();
}

/** Upsert a single override (after a successful PUT /api/team-colors/:name). */
export function upsertOverride(name: string, primary: string, secondary: string | null): void {
  const value = { primary, secondary };
  store.set(normalize(name), value);
  storeTight.set(tightKey(name), value);
  notify();
}

/** Remove a single override (after a successful DELETE). */
export function removeOverride(name: string): void {
  store.delete(normalize(name));
  storeTight.delete(tightKey(name));
  notify();
}

/** Reactive hook: components re-render whenever any override changes. */
export function useOverrideVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}
