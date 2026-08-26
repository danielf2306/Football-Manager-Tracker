/* ──────────────────────────────────────────────────────────────────────────
   clubColor — per-opponent accent colour.

   Real clubs get their real brand colour (Charlton → red, Chelsea → blue,
   Dortmund → yellow …) from curated per-region registries. Anything not in a
   registry falls back to a stable hue hashed from the name, so every opponent
   still gets a consistent colour.

   The matches list uses this to paint a club-tinted rail AND colour the
   opponent's name. To stay readable on both themes we expose the brand colour
   as hue + saturation only; the consumer picks lightness per theme in CSS
   (dark → lighter, light → darker), so e.g. Dortmund yellow brightens on dark
   and darkens on light instead of vanishing.
   ────────────────────────────────────────────────────────────────────── */

import { ENGLAND_ISRAEL } from './clubColors.englandIsrael';
import { SPAIN_ITALY } from './clubColors.spainItaly';
import { GERMANY_FRANCE } from './clubColors.germanyFrance';
import { EUROPE } from './clubColors.europe';

/* Well-known clubs outside the requested top-two-division scope that a user may
   still face (English League One/Two regulars, historic names). Charlton — the
   headline example — lives here since it's a third-tier side. */
const EXTRAS: Record<string, string> = {
  charlton: '#D4021D',
  'charlton athletic': '#D4021D',
  wrexham: '#D40000',
  bolton: '#1A2A6C',
  'bolton wanderers': '#1A2A6C',
  wigan: '#1D59A8',
  'wigan athletic': '#1D59A8',
  reading: '#004494',
  barnsley: '#D80000',
  'peterborough united': '#0033A0',
  'bradford city': '#7A0026',
  'notts county': '#1D1D1B',
  'stockport county': '#003DA5',
};

/* Merge order: domestic registries first, then European regulars, then the
   lower-league extras (none overlap meaningfully; later keys win on collision). */
const CLUB_COLORS: Record<string, string> = {
  ...ENGLAND_ISRAEL,
  ...SPAIN_ITALY,
  ...GERMANY_FRANCE,
  ...EUROPE,
  ...EXTRAS,
};

/* Aliases for abbreviations that don't word-match a registry key. */
const ALIASES: Record<string, string> = {
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  'inter milan': 'inter',
  'sporting lisbon': 'sporting cp',
};

const KEYS = Object.keys(CLUB_COLORS);

/** Lowercase, strip accents/punctuation, drop only the generic fc/afc tokens.
    MUST mirror the normalisation the registry keys were generated with. */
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

/** True when every word of `needle` appears, in order, within `haystack`. */
function isWordSubsequence(needle: string, haystack: string): boolean {
  const n = needle.split(' ');
  const h = haystack.split(' ');
  let i = 0;
  for (const w of h) {
    if (w === n[i]) i++;
    if (i === n.length) return true;
  }
  return false;
}

/** Resolve a brand hex for a club name, or null if not in the registry.
 *  Exposed so callers (new-save form, switch-club) can auto-fill the
 *  team-color pickers instead of forcing a manual pick. */
export function clubBrandHex(name: string | null | undefined): string | null {
  return name ? lookupClubHex(name) : null;
}

function lookupClubHex(name: string): string | null {
  const norm = normalize(name);
  if (!norm) return null;
  if (CLUB_COLORS[norm]) return CLUB_COLORS[norm];
  const aliased = ALIASES[norm];
  if (aliased && CLUB_COLORS[aliased]) return CLUB_COLORS[aliased];
  // Unique word-subsequence match: "charlton athletic" → key "charlton".
  // Only accept when exactly one key matches, so a generic word never picks
  // arbitrarily between several clubs.
  let hit: string | null = null;
  for (const key of KEYS) {
    if (isWordSubsequence(key, norm)) {
      if (hit) return null; // ambiguous → fall through to hash
      hit = key;
    }
  }
  return hit ? CLUB_COLORS[hit] : null;
}

/* ── Hash fallback for clubs not in any registry ──────────────────────────
   FNV-1a → unsigned 32-bit → hue. Stable across renders. */
function hash32(input: string): number {
  let h = 0x811c9dc5;
  const s = input.trim().toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/* ── hex → HSL ────────────────────────────────────────────────────────────
   Returns hue (0–360) and saturation/lightness as 0–1. */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  let v = hex.replace('#', '');
  if (v.length === 3) v = v.split('').map((c) => c + c).join('');
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case r: h = ((g - b) / d) % 6; break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4; break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
}

export type ClubAccent = {
  /** Brand hue in degrees (0–360). */
  h: number;
  /** Saturation as a CSS percentage string (e.g. "62%"). */
  s: string;
};

/**
 * Resolve a stable hue + saturation for a club name. Known clubs use their real
 * brand colour; unknown clubs use a hashed hue. Near-monochrome brand colours
 * (black/white clubs) come back desaturated so they render grey rather than
 * inventing a hue. The same name always maps to the same values.
 */
export function clubAccent(name: string | null | undefined): ClubAccent {
  const hex = name ? lookupClubHex(name) : null;
  if (hex) {
    const { h, s } = hexToHsl(hex);
    if (s < 0.12) {
      // Achromatic brand (black/white/grey) — keep it neutral, don't fake a hue.
      return { h: 220, s: '10%' };
    }
    // Boost muddy colours so the rail/name read with conviction.
    const pct = Math.round(Math.min(0.9, Math.max(0.5, s)) * 100);
    return { h: Math.round(h), s: `${pct}%` };
  }
  return { h: hash32(name || 'Unknown') % 360, s: '58%' };
}
