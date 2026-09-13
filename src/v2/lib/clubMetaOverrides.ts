/* ──────────────────────────────────────────────────────────────────────────
   clubMetaOverrides — module-level cache for user-set short-name and
   logo (crest image) overrides per team, mirroring the colour overrides
   pattern in clubColorOverrides.ts. Loaded once at boot; components read
   via getClubShortNameOverride() / getClubLogoOverride() and re-render
   on change via useMetaVersion().
   ────────────────────────────────────────────────────────────────────── */

import * as React from 'react';

/** Mirror of the normalize() rules in clubColor.ts / clubColorOverrides.ts. */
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

const shorts = new Map<string, string>();
const logos = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

export function getClubShortNameOverride(name: string | null | undefined): string | null {
  if (!name) return null;
  return shorts.get(normalize(name)) ?? null;
}
export function getClubLogoOverride(name: string | null | undefined): string | null {
  if (!name) return null;
  return logos.get(normalize(name)) ?? null;
}

export function setAllShortNames(rows: Array<{ team_name: string; short_name: string }>): void {
  shorts.clear();
  for (const r of rows) shorts.set(normalize(r.team_name), r.short_name);
  notify();
}
export function setAllLogos(rows: Array<{ team_name: string; logo_data_url: string }>): void {
  logos.clear();
  for (const r of rows) logos.set(normalize(r.team_name), r.logo_data_url);
  notify();
}

export function upsertShortName(name: string, short: string): void {
  shorts.set(normalize(name), short);
  notify();
}
export function removeShortName(name: string): void {
  shorts.delete(normalize(name));
  notify();
}
export function upsertLogo(name: string, dataUrl: string): void {
  logos.set(normalize(name), dataUrl);
  notify();
}
export function removeLogo(name: string): void {
  logos.delete(normalize(name));
  notify();
}

export function useMetaVersion(): number {
  return React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => version,
  );
}

/** Auto-derived initials (up to 4 chars) from a club name. The central
 *  fallback for every "crest tile" that renders when there's no logo
 *  override and no short-name override. Kept here so every site agrees
 *  on the rules. */
export function autoInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((w) => w[0] ?? '').join('').slice(0, 4).toUpperCase();
}

/** Resolve the label shown on a crest tile: the user's short-name
 *  override if set, otherwise the auto-derived initials. */
export function clubShortLabel(name: string | null | undefined): string {
  const override = getClubShortNameOverride(name);
  if (override && override.trim().length > 0) return override.trim().toUpperCase();
  return autoInitials(name);
}
