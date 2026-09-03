/* ──────────────────────────────────────────────────────────────────────────
   colorNames — accept a colour written in words (English or Hebrew) or a
   raw hex, and return a normalised `#RRGGBB` string, or null when the
   input doesn't map to a known colour.

   Supported modifiers:
     "dark blue" / "light green" / "כחול כהה" / "ירוק בהיר"

   The palette is intentionally small — matches what football clubs
   actually use. `parseColorInput` is idempotent for already-valid hex
   strings so it can back a single input that accepts either form.
   ────────────────────────────────────────────────────────────────────── */

/** Base colours: canonical hex per name; keys are English + Hebrew. */
const NAMED: Record<string, string> = {
  // English
  red: '#E2001A',
  crimson: '#DC143C',
  maroon: '#7A263A',
  burgundy: '#6C1D45',
  orange: '#F58220',
  amber: '#FFBF00',
  yellow: '#FFD200',
  gold: '#FFD700',
  green: '#009A44',
  lime: '#65B32E',
  teal: '#0FB2B2',
  cyan: '#0FB2B2',
  blue: '#005BAC',
  navy: '#0F1D50',
  turquoise: '#40E0D0',
  purple: '#5A1F8C',
  violet: '#6B2C91',
  magenta: '#C71585',
  pink: '#E91E63',
  brown: '#6D4C1B',
  tan: '#D2B48C',
  beige: '#F5F5DC',
  black: '#000000',
  white: '#FFFFFF',
  grey: '#808080',
  gray: '#808080',
  silver: '#C0C0C0',
  // Hebrew
  'אדום': '#E2001A',
  'כתום': '#F58220',
  'צהוב': '#FFD200',
  'זהב': '#FFD700',
  'זהוב': '#FFD700',
  'ירוק': '#009A44',
  'תכלת': '#8AC3EE',
  'ציאן': '#0FB2B2',
  'טורקיז': '#40E0D0',
  'כחול': '#005BAC',
  'נייבי': '#0F1D50',
  'סגול': '#5A1F8C',
  'ורוד': '#E91E63',
  'חום': '#6D4C1B',
  'בז': '#F5F5DC',
  'שחור': '#000000',
  'לבן': '#FFFFFF',
  'אפור': '#808080',
  'כסף': '#C0C0C0',
  'בורדו': '#6C1D45',
};

/** Modifier detection — return {shift, kept} where shift is -1 (darker),
 *  0 (base), +1 (lighter). */
function stripModifier(words: string[]): { shift: number; kept: string[] } {
  const dark = new Set(['dark', 'deep', 'כהה', 'עמוק']);
  const light = new Set(['light', 'pale', 'בהיר', 'עדין']);
  const out: string[] = [];
  let shift = 0;
  for (const w of words) {
    if (dark.has(w)) { shift = -1; continue; }
    if (light.has(w)) { shift = 1; continue; }
    out.push(w);
  }
  return { shift, kept: out };
}

function hexToRgb(hex: string): [number, number, number] {
  let v = hex.replace('#', '');
  if (v.length === 3) v = v.split('').map((c) => c + c).join('');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const to = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Shift a hex toward black (shift<0) or white (shift>0) by ~25% steps. */
function shiftLightness(hex: string, shift: number): string {
  const [r, g, b] = hexToRgb(hex);
  const t = shift < 0 ? 0 : 255;
  const w = 0.35 * Math.abs(shift);
  return rgbToHex(r + (t - r) * w, g + (t - g) * w, b + (t - b) * w);
}

/** Turn a user-supplied colour word or hex into a canonical `#RRGGBB`.
 *  Returns null when the input can't be resolved. */
export function parseColorInput(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;

  // Direct hex (with or without leading '#'; 3 or 6 chars)
  const hexMatch = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let v = hexMatch[1];
    if (v.length === 3) v = v.split('').map((c) => c + c).join('');
    return '#' + v.toUpperCase();
  }

  // Named colour — with optional "dark"/"light" modifier
  const words = s.split(/\s+/).filter(Boolean);
  const { shift, kept } = stripModifier(words);
  if (kept.length === 0) return null;
  const key = kept.join(' ');
  const base = NAMED[key] ?? (kept.length === 1 ? NAMED[kept[0]] : null);
  if (!base) return null;
  return shift === 0 ? base : shiftLightness(base, shift);
}

/** Choose a readable contrast colour (black or white) for a hex background. */
export function readableForeground(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma < 0.55 ? '#FFFFFF' : '#0A0A0A';
}
