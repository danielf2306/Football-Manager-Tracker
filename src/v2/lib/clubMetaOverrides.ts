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

/** Whitespace-stripped fallback key so "Bnei Sakhnin" and "BneiSakhnin"
 *  resolve to the same override. Used only when a strict lookup misses. */
function tightKey(s: string): string {
  return normalize(s).replace(/\s+/g, '');
}

const shorts = new Map<string, string>();
const shortsTight = new Map<string, string>();
const logos = new Map<string, string>();
const logosTight = new Map<string, string>();
const displays = new Map<string, string>();
const displaysTight = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version++;
  for (const l of listeners) l();
}

/* ── localStorage-backed hydration ────────────────────────────────────────
 * The API responses are cached in localStorage so a fresh page load can
 * paint the correct crest / short-name / display-name on the FIRST render
 * (before /api/team-logos etc. have come back). Without this the app
 * briefly showed the auto-initials fallback tile ("MH" for Maccabi Haifa)
 * for the ~300 ms it takes the fetch to land.
 *
 * The rows are written whenever setAllX() is called and read once at
 * module init below. Each cache is small (a few KB) — safe to keep. */
const LOGOS_KEY = 'fm-v10-team-logos-cache';
const SHORTS_KEY = 'fm-v10-team-shorts-cache';
const DISPLAYS_KEY = 'fm-v10-team-displays-cache';

type LogoRow = { team_name: string; updated_at?: string | null; logo_data_url?: string };
type ShortRow = { team_name: string; short_name: string };
type DisplayRow = { team_name: string; display_name: string };

function readCache<T>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}
function writeCache<T>(key: string, rows: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch { /* quota / private mode — no persistence, just no-op */ }
}

/* Populate the Maps synchronously from the previous session's cache so the
 * first render of ClubCrest / clubShortLabel etc. already has the right
 * data. The subsequent /api/team-* fetches overwrite these with the fresh
 * server rows via setAll*(). Runs once at module load. */
(function hydrateFromCache() {
  const cachedLogos = readCache<LogoRow>(LOGOS_KEY);
  if (cachedLogos) {
    for (const r of cachedLogos) {
      const src = r.logo_data_url ?? clubLogoUrl(r.team_name, r.updated_at);
      logos.set(normalize(r.team_name), src);
      logosTight.set(tightKey(r.team_name), src);
    }
  }
  const cachedShorts = readCache<ShortRow>(SHORTS_KEY);
  if (cachedShorts) {
    for (const r of cachedShorts) {
      shorts.set(normalize(r.team_name), r.short_name);
      shortsTight.set(tightKey(r.team_name), r.short_name);
    }
  }
  const cachedDisplays = readCache<DisplayRow>(DISPLAYS_KEY);
  if (cachedDisplays) {
    for (const r of cachedDisplays) {
      displays.set(normalize(r.team_name), r.display_name);
      displaysTight.set(tightKey(r.team_name), r.display_name);
    }
  }
})();

export function getClubShortNameOverride(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = normalize(name);
  const strict = shorts.get(key);
  if (strict != null) return strict;
  return shortsTight.get(tightKey(name)) ?? null;
}
export function getClubLogoOverride(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = normalize(name);
  const strict = logos.get(key);
  if (strict != null) return strict;
  return logosTight.get(tightKey(name)) ?? null;
}
export function getClubDisplayNameOverride(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = normalize(name);
  const strict = displays.get(key);
  if (strict != null) return strict;
  return displaysTight.get(tightKey(name)) ?? null;
}

export function setAllShortNames(rows: Array<{ team_name: string; short_name: string }>): void {
  shorts.clear();
  shortsTight.clear();
  for (const r of rows) {
    shorts.set(normalize(r.team_name), r.short_name);
    shortsTight.set(tightKey(r.team_name), r.short_name);
  }
  writeCache(SHORTS_KEY, rows);
  notify();
}
/** The cacheable URL for one club's crest. The `v` is the row's updated_at,
 *  so a replaced crest is a new URL and the old one caches indefinitely. */
export function clubLogoUrl(teamName: string, version?: string | null): string {
  const v = version ? `?v=${encodeURIComponent(version)}` : '';
  return `/api/teams/${encodeURIComponent(teamName)}/logo${v}`;
}

/** What this stores is a URL, not the image. /api/team-logos used to return
 *  every crest as base-64 in one body — several MB the browser could not
 *  cache and re-fetched on every app open. It now returns only which teams
 *  have a crest and when each changed; the crest itself is fetched per team,
 *  on demand, and cached by the browser. */
export function setAllLogos(
  rows: Array<{ team_name: string; updated_at?: string | null; logo_data_url?: string }>,
): void {
  logos.clear();
  logosTight.clear();
  for (const r of rows) {
    // logo_data_url is still accepted so an older cached response, or a
    // caller that already has the bytes, keeps working.
    const src = r.logo_data_url ?? clubLogoUrl(r.team_name, r.updated_at);
    logos.set(normalize(r.team_name), src);
    logosTight.set(tightKey(r.team_name), src);
  }
  writeCache(LOGOS_KEY, rows);
  notify();
}
export function setAllDisplayNames(rows: Array<{ team_name: string; display_name: string }>): void {
  displays.clear();
  displaysTight.clear();
  for (const r of rows) {
    displays.set(normalize(r.team_name), r.display_name);
    displaysTight.set(tightKey(r.team_name), r.display_name);
  }
  writeCache(DISPLAYS_KEY, rows);
  notify();
}

export function upsertShortName(name: string, short: string): void {
  shorts.set(normalize(name), short);
  shortsTight.set(tightKey(name), short);
  notify();
}
export function removeShortName(name: string): void {
  shorts.delete(normalize(name));
  shortsTight.delete(tightKey(name));
  notify();
}
export function upsertLogo(name: string, dataUrl: string): void {
  logos.set(normalize(name), dataUrl);
  logosTight.set(tightKey(name), dataUrl);
  notify();
}
export function removeLogo(name: string): void {
  logos.delete(normalize(name));
  logosTight.delete(tightKey(name));
  notify();
}
export function upsertDisplayName(name: string, display: string): void {
  displays.set(normalize(name), display);
  displaysTight.set(tightKey(name), display);
  notify();
}
export function removeDisplayName(name: string): void {
  displays.delete(normalize(name));
  displaysTight.delete(tightKey(name));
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
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map((w) => w[0] ?? '').join('').slice(0, 4).toUpperCase();
}

/** Resolve the 3-5-char label shown on a crest tile — the user's
 *  short-name override if set, otherwise auto-derived initials. Both
 *  paths uppercase so tiles read consistently ("BNS", "MAC", "BS"). */
export function clubShortLabel(name: string | null | undefined): string {
  const override = getClubShortNameOverride(name);
  if (override && override.trim().length > 0) return override.trim().toUpperCase();
  return autoInitials(name);
}

/** Resolve the mid-length display name shown BESIDE the crest tile in
 *  match cards, hero cards, etc. Prefers the user's display-name
 *  override (verbatim — mixed case + punctuation like "B. Sakhnin"),
 *  otherwise falls back to the first word of the full name so long
 *  names like "Maccabi Haifa" compress to "Maccabi". */
export function clubDisplayName(name: string | null | undefined): string {
  if (!name) return '';
  const override = getClubDisplayNameOverride(name);
  if (override && override.trim().length > 0) return override.trim();
  const first = name.trim().split(/\s+/)[0];
  return first ?? name;
}
