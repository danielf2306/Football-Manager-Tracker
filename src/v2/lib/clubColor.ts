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
import { getOverrideFor } from './clubColorOverrides';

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

/** The registries as data — plugin/FMMatchData/Data/clubcolors.json is
 *  generated from this (src/clubColorsPluginData.test.ts), so the in-game
 *  Tracker paints every club the colour the app does. */
export function clubColorTable(): { colors: Record<string, string>; aliases: Record<string, string>; secondaries: Record<string, string> } {
  return { colors: CLUB_COLORS, aliases: ALIASES, secondaries: CLUB_SECONDARIES };
}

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
 *  team-color pickers instead of forcing a manual pick.
 *
 *  A user-set override wins over the static registry so re-tinting a club
 *  from its profile propagates everywhere. */
export function clubBrandHex(name: string | null | undefined): string | null {
  if (!name) return null;
  const ov = getOverrideFor(name);
  if (ov) return ov.primary;
  return lookupClubHex(name);
}

/** Explicit secondary hex per club — for teams whose recognisable identity
 *  needs more than one colour (Juventus black-and-white, Bayern red-and-white,
 *  Real Madrid white-and-gold …). Falls back to readable-foreground of the
 *  primary when no explicit entry exists, so unmapped clubs still get a
 *  legible medallion instead of a fake gold. */
const CLUB_SECONDARIES: Record<string, string> = {
  // Italy — bianconero clubs; primary is black so the "second" is white
  'juventus': '#FFFFFF',
  'udinese': '#FFFFFF',
  // Spain — the giants (primary is white for Madrid, so its "second"
  //   is the crest gold)
  'real madrid': '#FEBE10',
  'barcelona': '#EDBB00',
  'atletico madrid': '#FFFFFF',
  'valencia': '#000000',
  // England — clubs whose second colour is more recognisable than a hash
  'liverpool': '#F6EB61',
  'chelsea': '#DBA111',
  'arsenal': '#EF0107',
  // Tottenham — primary is now white, so its "second" is the crest navy
  'tottenham': '#132257',
  'tottenham hotspur': '#132257',
  'manchester united': '#FBE122',
  'manchester city': '#F9D34E',
  'newcastle united': '#FFFFFF',
  // Germany
  'bayern munich': '#FFFFFF',
  'borussia dortmund': '#000000',
  // France
  'psg': '#EE1D25',
  'paris saint germain': '#EE1D25',
  // Israel — Ligat Ha'Al 2026/27 (all 14 mapped)
  'maccabi haifa': '#FFFFFF',           // green + white
  'maccabi tel aviv': '#005BAC',        // yellow + blue
  'hapoel tel aviv': '#FFFFFF',         // red + white
  'hapoel beer sheva': '#FFFFFF',       // red + white
  'beitar jerusalem': '#000000',        // yellow + black
  'maccabi petah tikva': '#FFFFFF',     // blue + white
  'maccabi netanya': '#000000',         // yellow + black
  'ironi kiryat shmona': '#FFFFFF',     // blue + white
  'hapoel petah tikva': '#FFFFFF',      // blue + white
  'hapoel haifa': '#000000',            // red + black
  'bnei sakhnin': '#FFFFFF',            // red + white
  'hapoel ramat gan': '#FFFFFF',        // red + white
  'hapoel jerusalem': '#000000',        // red + black
  'ironi tiberias': '#FFFFFF',          // dark blue + white
  // Israel — Liga Leumit 2026/27 (all 16 mapped)
  'bnei yehuda': '#000000',             // orange + black
  'hapoel rishon lezion': '#FFFFFF',    // orange + white
  'hapoel afula': '#FFFFFF',            // blue + white
  'hapoel ra anana': '#FFFFFF',         // red + white
  'hapoel kfar shalem': '#000000',      // orange + black
  'fc ashdod': '#FFD200',               // red + yellow
  'ashdod': '#FFD200',                  // red + yellow
  'ironi modi in': '#FFFFFF',           // blue + white ("Modi'in" normalises to "modi in")
  'maccabi kiryat gat': '#005BAC',      // yellow + blue
  'maccabi ironi kiryat gat': '#005BAC',// yellow + blue
  'ms kiryat yam': '#FFFFFF',           // blue + white
  'ms kafr qasim': '#000000',           // red + black
  'maccabi herzliya': '#005BAC',        // yellow + blue
  'maccabi ahi nazareth': '#FFFFFF',    // green + white
  'maccabi bnei reineh': '#FFD700',     // blue + gold
  'hapoel kfar saba': '#FFFFFF',        // green + white
  'maccabi jaffa': '#FFFFFF',           // blue + white
  'hapoel acre': '#000000',             // blue + black
};

/**
 * Resolve the primary + a sensible secondary hex for a club. Falls back to
 * readable-foreground (black or white) of the primary when no explicit
 * secondary is registered, so every recognised club gets two matching
 * hexes instead of a hardcoded gold default.
 */
export function clubBrandColors(
  name: string | null | undefined,
): { primary: string; secondary: string } | null {
  // A user override supplies both halves at once — honour it first so a
  // manual pick isn't silently reunited with the registry's secondary.
  const ov = getOverrideFor(name);
  if (ov) {
    const secondary = ov.secondary ?? readableSecondary(ov.primary);
    return { primary: ov.primary, secondary };
  }
  const primary = clubBrandHex(name);
  if (!primary) return null;
  const norm = name ? normalize(name) : '';
  const explicit = CLUB_SECONDARIES[norm];
  if (explicit) return { primary, secondary: explicit };
  const fallback = readableSecondary(primary);
  return { primary, secondary: fallback };
}

function readableSecondary(hex: string): string {
  // Pick white on dark primaries, black on light — matches how readable
  // foreground text is chosen, so the medallion always contrasts the crest.
  let v = hex.replace('#', '');
  if (v.length === 3) v = v.split('').map((c) => c + c).join('');
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma < 0.55 ? '#FFFFFF' : '#0a0a0a';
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
  const ov = name ? getOverrideFor(name) : null;
  const hex = ov?.primary ?? (name ? lookupClubHex(name) : null);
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
