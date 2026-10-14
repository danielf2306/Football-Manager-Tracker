/* ──────────────────────────────────────────────────────────────────────────
   Per-league colour palettes and qualification colour registry.

   Used by `src/components/SeasonStandings.tsx` (and any future component
   that wants league-specific theming). Keys in `LEAGUE_PALETTES` MUST match
   `src/leagues.ts > LEAGUE_FORMATS` keys exactly — that's how the standings
   component resolves the right palette for the active league.
   ────────────────────────────────────────────────────────────────────── */

export type Indicators = {
  form_win: string;
  form_draw: string;
  form_loss: string;
  gd_positive: string;
  gd_negative: string;
  trend_up: string;
  trend_down: string;
  trend_flat: string;
};

export type LeaguePalette = {
  primary: string;
  secondary: string;
  accent: string;
  header_bg_dark: string;
  header_bg_light: string;
  row_alt_dark: string;
  row_alt_light: string;
  text_main_dark: string;
  text_main_light: string;
  text_muted_dark: string;
  text_muted_light: string;
  border: string;
};

export type LeaguePaletteEntry = {
  country: string;
  tier: 1 | 2 | 3;
  palette: LeaguePalette;
  indicators: Indicators;
};

export function ind(): Indicators {
  return {
    form_win: '#34D399',
    form_draw: '#FBBF24',
    form_loss: '#F87171',
    gd_positive: '#34D399',
    gd_negative: '#F87171',
    trend_up: '#34D399',
    trend_down: '#F87171',
    trend_flat: '#94A3B8',
  };
}

export const LEAGUE_PALETTES: Record<string, LeaguePaletteEntry> = {
  'Premier League': { country: 'England', tier: 1, palette: { primary: '#38003C', secondary: '#00FF87', accent: '#04F5FF', header_bg_dark: '#1F0022', header_bg_light: '#38003C', row_alt_dark: 'rgba(56,0,60,0.18)', row_alt_light: 'rgba(56,0,60,0.05)', text_main_dark: '#F4ECF6', text_main_light: '#1C0020', text_muted_dark: '#C9A8D2', text_muted_light: '#5E3A66', border: 'rgba(56,0,60,0.28)' }, indicators: ind() },
  'EFL Championship': { country: 'England', tier: 2, palette: { primary: '#5B2C6F', secondary: '#7FB89E', accent: '#3DBFD0', header_bg_dark: '#241430', header_bg_light: '#3F2150', row_alt_dark: 'rgba(91,44,111,0.14)', row_alt_light: 'rgba(91,44,111,0.05)', text_main_dark: '#EFE8F3', text_main_light: '#221230', text_muted_dark: '#B49EC0', text_muted_light: '#5E4A6A', border: 'rgba(91,44,111,0.24)' }, indicators: ind() },
  'La Liga': { country: 'Spain', tier: 1, palette: { primary: '#E03A3E', secondary: '#F58220', accent: '#FFC72C', header_bg_dark: '#3A0E0F', header_bg_light: '#C42E32', row_alt_dark: 'rgba(224,58,62,0.16)', row_alt_light: 'rgba(224,58,62,0.05)', text_main_dark: '#FBEAEA', text_main_light: '#2A0A0B', text_muted_dark: '#E0AFA8', text_muted_light: '#6E2A22', border: 'rgba(224,58,62,0.26)' }, indicators: ind() },
  'La Liga 2': { country: 'Spain', tier: 2, palette: { primary: '#B65A4A', secondary: '#C98A5E', accent: '#E0A93B', header_bg_dark: '#321713', header_bg_light: '#964436', row_alt_dark: 'rgba(182,90,74,0.13)', row_alt_light: 'rgba(182,90,74,0.05)', text_main_dark: '#F4E7E3', text_main_light: '#2C140F', text_muted_dark: '#CFA89E', text_muted_light: '#683A2E', border: 'rgba(182,90,74,0.22)' }, indicators: ind() },
  'Bundesliga': { country: 'Germany', tier: 1, palette: { primary: '#D20515', secondary: '#E5E5E5', accent: '#F5A623', header_bg_dark: '#360306', header_bg_light: '#B30411', row_alt_dark: 'rgba(210,5,21,0.15)', row_alt_light: 'rgba(210,5,21,0.05)', text_main_dark: '#FBE7E8', text_main_light: '#2A0305', text_muted_dark: '#DCA6A9', text_muted_light: '#6E1015', border: 'rgba(210,5,21,0.26)' }, indicators: ind() },
  '2. Bundesliga': { country: 'Germany', tier: 2, palette: { primary: '#A33B40', secondary: '#CFCFCF', accent: '#E0962E', header_bg_dark: '#2E1416', header_bg_light: '#822E32', row_alt_dark: 'rgba(163,59,64,0.13)', row_alt_light: 'rgba(163,59,64,0.05)', text_main_dark: '#F3E5E6', text_main_light: '#2A1011', text_muted_dark: '#CDA3A5', text_muted_light: '#67292C', border: 'rgba(163,59,64,0.22)' }, indicators: ind() },
  'Serie A': { country: 'Italy', tier: 1, palette: { primary: '#0067B1', secondary: '#00A859', accent: '#E84C4C', header_bg_dark: '#041F33', header_bg_light: '#005496', row_alt_dark: 'rgba(0,103,177,0.16)', row_alt_light: 'rgba(0,103,177,0.05)', text_main_dark: '#E5F0F8', text_main_light: '#04263B', text_muted_dark: '#9FC2DA', text_muted_light: '#0E4A6E', border: 'rgba(0,103,177,0.26)' }, indicators: ind() },
  'Serie B': { country: 'Italy', tier: 2, palette: { primary: '#3A6E96', secondary: '#5E9B7A', accent: '#D17A4A', header_bg_dark: '#0F202C', header_bg_light: '#2F587A', row_alt_dark: 'rgba(58,110,150,0.13)', row_alt_light: 'rgba(58,110,150,0.05)', text_main_dark: '#E5EEF4', text_main_light: '#10202C', text_muted_dark: '#A6BECE', text_muted_light: '#284557', border: 'rgba(58,110,150,0.22)' }, indicators: ind() },
  'Ligue 1': { country: 'France', tier: 1, palette: { primary: '#091C3E', secondary: '#DAB24A', accent: '#4FA3E0', header_bg_dark: '#06122A', header_bg_light: '#0E2A5C', row_alt_dark: 'rgba(9,28,62,0.22)', row_alt_light: 'rgba(9,28,62,0.06)', text_main_dark: '#E6ECF6', text_main_light: '#091C3E', text_muted_dark: '#A2B2CE', text_muted_light: '#2A406A', border: 'rgba(9,28,62,0.3)' }, indicators: ind() },
  'Ligue 2': { country: 'France', tier: 2, palette: { primary: '#2A3C5C', secondary: '#C2A65A', accent: '#6FA0C8', header_bg_dark: '#141E30', header_bg_light: '#33486C', row_alt_dark: 'rgba(42,60,92,0.16)', row_alt_light: 'rgba(42,60,92,0.05)', text_main_dark: '#E5EAF2', text_main_light: '#172238', text_muted_dark: '#A4B0C6', text_muted_light: '#384964', border: 'rgba(42,60,92,0.24)' }, indicators: ind() },
  "Ligat Ha'Al": { country: 'Israel', tier: 1, palette: { primary: '#00A651', secondary: '#0E5FBF', accent: '#F5B41E', header_bg_dark: '#04331E', header_bg_light: '#008243', row_alt_dark: 'rgba(0,166,81,0.15)', row_alt_light: 'rgba(0,166,81,0.05)', text_main_dark: '#E5F5EC', text_main_light: '#053620', text_muted_dark: '#9CD0B4', text_muted_light: '#0E5C39', border: 'rgba(0,166,81,0.26)' }, indicators: ind() },
  'Liga Leumit': { country: 'Israel', tier: 2, palette: { primary: '#3E8E68', secondary: '#4E7BA8', accent: '#D99B2E', header_bg_dark: '#10271D', header_bg_light: '#327053', row_alt_dark: 'rgba(62,142,104,0.13)', row_alt_light: 'rgba(62,142,104,0.05)', text_main_dark: '#E6F1EB', text_main_light: '#11261C', text_muted_dark: '#A6C8B6', text_muted_light: '#2C5341', border: 'rgba(62,142,104,0.22)' }, indicators: ind() },
  'Eredivisie': { country: 'Netherlands', tier: 1, palette: { primary: '#EE7203', secondary: '#1A2A4A', accent: '#3DA6E0', header_bg_dark: '#3A1B02', header_bg_light: '#C45F02', row_alt_dark: 'rgba(238,114,3,0.15)', row_alt_light: 'rgba(238,114,3,0.05)', text_main_dark: '#FBEBDB', text_main_light: '#3A1B02', text_muted_dark: '#E0B488', text_muted_light: '#7A3C02', border: 'rgba(238,114,3,0.26)' }, indicators: ind() },
  'Liga Portugal': { country: 'Portugal', tier: 1, palette: { primary: '#C8102E', secondary: '#0B6E4F', accent: '#F5C842', header_bg_dark: '#37060D', header_bg_light: '#A30D26', row_alt_dark: 'rgba(200,16,46,0.15)', row_alt_light: 'rgba(200,16,46,0.05)', text_main_dark: '#FBE6E9', text_main_light: '#2E060C', text_muted_dark: '#DDA3AB', text_muted_light: '#6E0D1B', border: 'rgba(200,16,46,0.26)' }, indicators: ind() },
  'Scottish Premiership': { country: 'Scotland', tier: 1, palette: { primary: '#0D3B7A', secondary: '#6FA8DC', accent: '#E0B33A', header_bg_dark: '#06192E', header_bg_light: '#0B3066', row_alt_dark: 'rgba(13,59,122,0.18)', row_alt_light: 'rgba(13,59,122,0.05)', text_main_dark: '#E6EEF8', text_main_light: '#0A2548', text_muted_dark: '#A2BCDE', text_muted_light: '#1E3F6E', border: 'rgba(13,59,122,0.28)' }, indicators: ind() },
  'Süper Lig': { country: 'Turkey', tier: 1, palette: { primary: '#E30A17', secondary: '#F5F5F5', accent: '#3DA6E0', header_bg_dark: '#380408', header_bg_light: '#BE0812', row_alt_dark: 'rgba(227,10,23,0.15)', row_alt_light: 'rgba(227,10,23,0.05)', text_main_dark: '#FBE6E7', text_main_light: '#2E0407', text_muted_dark: '#DDA3A6', text_muted_light: '#6E0810', border: 'rgba(227,10,23,0.26)' }, indicators: ind() },
  'Belgian Pro League': { country: 'Belgium', tier: 1, palette: { primary: '#C8102E', secondary: '#FDDA24', accent: '#3DA6E0', header_bg_dark: '#1A1207', header_bg_light: '#A30D26', row_alt_dark: 'rgba(200,16,46,0.15)', row_alt_light: 'rgba(200,16,46,0.05)', text_main_dark: '#FBE9DD', text_main_light: '#2A0A0B', text_muted_dark: '#DBB0A6', text_muted_light: '#6E1A12', border: 'rgba(200,16,46,0.26)' }, indicators: ind() },
  'Major League Soccer': { country: 'USA/Canada', tier: 1, palette: { primary: '#1B2B5E', secondary: '#C8102E', accent: '#4FA3E0', header_bg_dark: '#0C1530', header_bg_light: '#16224A', row_alt_dark: 'rgba(27,43,94,0.2)', row_alt_light: 'rgba(27,43,94,0.05)', text_main_dark: '#E6EAF5', text_main_light: '#121C3E', text_muted_dark: '#A2AECE', text_muted_light: '#2A3866', border: 'rgba(27,43,94,0.28)' }, indicators: ind() },
  'Saudi Pro League': { country: 'Saudi Arabia', tier: 1, palette: { primary: '#0A7B3E', secondary: '#1A1A1A', accent: '#E0B33A', header_bg_dark: '#042A16', header_bg_light: '#066231', row_alt_dark: 'rgba(10,123,62,0.16)', row_alt_light: 'rgba(10,123,62,0.05)', text_main_dark: '#E5F3EA', text_main_light: '#042A16', text_muted_dark: '#9CCBAF', text_muted_light: '#0A5530', border: 'rgba(10,123,62,0.26)' }, indicators: ind() },
  'J1 League': { country: 'Japan', tier: 1, palette: { primary: '#13294B', secondary: '#C8102E', accent: '#E0B33A', header_bg_dark: '#0A1528', header_bg_light: '#101F3A', row_alt_dark: 'rgba(19,41,75,0.2)', row_alt_light: 'rgba(19,41,75,0.05)', text_main_dark: '#E6EAF4', text_main_light: '#0E1E38', text_muted_dark: '#A2AECA', text_muted_light: '#243E64', border: 'rgba(19,41,75,0.28)' }, indicators: ind() },
  'Brasileirão': { country: 'Brazil', tier: 1, palette: { primary: '#009C3B', secondary: '#FFDF00', accent: '#2A5BD7', header_bg_dark: '#033A18', header_bg_light: '#007A2E', row_alt_dark: 'rgba(0,156,59,0.16)', row_alt_light: 'rgba(0,156,59,0.05)', text_main_dark: '#E5F4EA', text_main_light: '#033A18', text_muted_dark: '#9CD0AF', text_muted_light: '#06672C', border: 'rgba(0,156,59,0.26)' }, indicators: ind() },
  'Liga Profesional': { country: 'Argentina', tier: 1, palette: { primary: '#5BA8D8', secondary: '#FBBE21', accent: '#1F4E8C', header_bg_dark: '#0E2A40', header_bg_light: '#2E7AAE', row_alt_dark: 'rgba(91,168,216,0.16)', row_alt_light: 'rgba(91,168,216,0.06)', text_main_dark: '#E6F1F8', text_main_light: '#102A40', text_muted_dark: '#A6C8DE', text_muted_light: '#1E486A', border: 'rgba(91,168,216,0.28)' }, indicators: ind() },
};

/* ── Qualification registry ───────────────────────────────────────────── */

export type QualKey =
  | 'champion'
  | 'cl_group'
  | 'cl_qualifier'
  | 'el_group'
  | 'el_qualifier'
  | 'ecl_group'
  | 'ecl_qualifier'
  | 'promotion'
  | 'promotion_playoff'
  | 'relegation_playoff'
  | 'relegation'
  // UEFA Swiss-model standings-row bands — used to colour the league-phase
  // table (CL / EL / ECL) by the knockout fate each position maps to.
  | 'uefa_r16'
  | 'uefa_playoff'
  | 'uefa_out';

export type QualState = {
  label: string;
  color: string;
  icon?: 'trophy';
};

export const QUAL: Record<QualKey, QualState> = {
  champion:           { label: 'Champion', color: '#F5B301', icon: 'trophy' },
  cl_group:           { label: 'Champions League Group Stage', color: '#1E3A8A' },
  cl_qualifier:       { label: 'Champions League Qualifiers', color: '#3B82C4' },
  el_group:           { label: 'Europa League Group Stage', color: '#C2410C' },
  el_qualifier:       { label: 'Europa League Qualifiers', color: '#EA8C4B' },
  ecl_group:          { label: 'Conference League Group Stage', color: '#0F766E' },
  ecl_qualifier:      { label: 'Conference League Qualifiers', color: '#3F9D94' },
  promotion:          { label: 'Promotion', color: '#16A34A' },
  promotion_playoff:  { label: 'Promotion Playoff', color: '#65A30D' },
  relegation_playoff: { label: 'Relegation Playoff', color: '#B45309' },
  relegation:         { label: 'Relegation', color: '#DC2626' },
  // UEFA Swiss-model bands: positions 1-8 → direct to R16 (gold),
  // 9-24 → knockout playoff (amber), 25-36 → eliminated (muted red).
  uefa_r16:           { label: 'Round of 16', color: '#F5B301', icon: 'trophy' },
  uefa_playoff:       { label: 'Knockout Playoff', color: '#D97706' },
  uefa_out:           { label: 'Eliminated', color: '#DC2626' },
};

/* ── Colour helpers ───────────────────────────────────────────────────── */

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function shade(hex: string, percent: number): string {
  // percent: -100..100 (negative = darker, positive = lighter)
  const { r, g, b } = hexToRgb(hex);
  const adjust = (c: number) => {
    const v = percent < 0 ? c * (100 + percent) / 100 : c + (255 - c) * (percent / 100);
    return Math.max(0, Math.min(255, Math.round(v)));
  };
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(adjust(r))}${toHex(adjust(g))}${toHex(adjust(b))}`;
}

export function relLum(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const conv = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b);
}

export function readableOn(bgHex: string): string {
  return relLum(bgHex) > 0.5 ? '#0B0B0F' : '#FFFFFF';
}

/* ── Resolve palette for a season ─────────────────────────────────────── */

export type ResolvedPalette = {
  source: 'league' | 'club';
  country: string;
  tier: 1 | 2 | 3;
  palette: LeaguePalette;
  indicators: Indicators;
};

const DEFAULT_CLUB_FALLBACK_HEX = '#1B2B5E';

export function resolvePalette(
  leagueName: string | null | undefined,
  clubColor?: string | null,
): ResolvedPalette {
  if (leagueName && LEAGUE_PALETTES[leagueName]) {
    const entry = LEAGUE_PALETTES[leagueName];
    return { source: 'league', country: entry.country, tier: entry.tier, palette: entry.palette, indicators: entry.indicators };
  }
  // Derive a palette from the club colour (or a sensible default).
  const baseHex = (clubColor && /^#?[0-9a-f]{3,8}$/i.test(clubColor.trim()))
    ? (clubColor.trim().startsWith('#') ? clubColor.trim() : `#${clubColor.trim()}`)
    : DEFAULT_CLUB_FALLBACK_HEX;
  const primary = baseHex;
  const secondary = shade(baseHex, 25);
  const accent = shade(baseHex, 45);
  const palette: LeaguePalette = {
    primary,
    secondary,
    accent,
    header_bg_dark: shade(baseHex, -55),
    header_bg_light: baseHex,
    row_alt_dark: rgba(baseHex, 0.18),
    row_alt_light: rgba(baseHex, 0.05),
    text_main_dark: '#ECECF1',
    text_main_light: shade(baseHex, -60),
    text_muted_dark: '#A2AECE',
    text_muted_light: shade(baseHex, -30),
    border: rgba(baseHex, 0.28),
  };
  return { source: 'club', country: 'Unknown', tier: 1, palette, indicators: ind() };
}

/* ── Qualification label → QualKey ────────────────────────────────────── */

const LABEL_TO_KEY: Record<string, QualKey> = {
  'champion': 'champion',
  'champions league group stage': 'cl_group',
  'champions league qualifiers': 'cl_qualifier',
  'europa league group stage': 'el_group',
  'europa league qualifiers': 'el_qualifier',
  'conference league group stage': 'ecl_group',
  'conference league qualifiers': 'ecl_qualifier',
  'promotion': 'promotion',
  'promotion playoff': 'promotion_playoff',
  'relegation playoff': 'relegation_playoff',
  'relegation': 'relegation',
  'round of 16': 'uefa_r16',
  'knockout playoff': 'uefa_playoff',
  'eliminated': 'uefa_out',
};

export function qualKeyFromLabel(label: string | null | undefined): QualKey | null {
  if (!label) return null;
  const key = label.trim().toLowerCase();
  if (!key || key === 'none') return null;
  return LABEL_TO_KEY[key] ?? null;
}

/**
 * Resolve an `info_marker` (the per-row qualification flag) to a `QualKey`.
 * Accepts three input shapes:
 *  1. A QualKey itself (`"champion"`, `"cl_group"`, …) — used when the user
 *     sets the marker manually via the Edit row sheet.
 *  2. A full label (`"Champions League Group Stage"`, …) — fed through
 *     `qualKeyFromLabel` for compatibility with hand-typed values.
 *  3. The single-letter OCR codes Football Manager prints in its "Inf"
 *     column (`C`, `R`, `Q`, `P`).
 *
 *  Returns null when the marker is empty, the literal "none", or anything
 *  the registry doesn't recognise.
 */
const OCR_LETTER_TO_KEY: Record<string, QualKey> = {
  C: 'champion',
  R: 'relegation',
  Q: 'cl_qualifier',
  P: 'promotion',
  '✓': 'uefa_r16',
  KO: 'uefa_playoff',
  '✗': 'uefa_out',
};
const QUAL_KEYS: QualKey[] = [
  'champion',
  'cl_group',
  'cl_qualifier',
  'el_group',
  'el_qualifier',
  'ecl_group',
  'ecl_qualifier',
  'promotion',
  'promotion_playoff',
  'relegation_playoff',
  'relegation',
  'uefa_r16',
  'uefa_playoff',
  'uefa_out',
];
export function qualKeyFromMarker(marker: string | null | undefined): QualKey | null {
  if (!marker) return null;
  const trimmed = String(marker).trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return null;
  // Direct QualKey hit
  if ((QUAL_KEYS as readonly string[]).includes(trimmed)) return trimmed as QualKey;
  // Long label (e.g. "Champions League Group Stage")
  const fromLabel = qualKeyFromLabel(trimmed);
  if (fromLabel) return fromLabel;
  // OCR letter code
  const upper = trimmed.toUpperCase();
  return OCR_LETTER_TO_KEY[upper] ?? null;
}
