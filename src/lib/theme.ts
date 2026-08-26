/* ──────────────────────────────────────────────────────────────────────────
   Theme helpers — derive a full token set from a single primary color.

   The UI redesign uses a "club color" theme that auto-applies to:
   - --team        (solid color, used for headlines, badges, primary CTAs)
   - --team-soft   (15% alpha bg, used for soft pill/chip backgrounds)
   - --team-border (40% alpha, used for outlined tiles)

   The active color comes from the currently-selected season's `team_color`
   (or its tenure). When no color is set, we fall back to a neutral blue.
   ────────────────────────────────────────────────────────────────────── */

export const DEFAULT_PRIMARY = '#2563eb';

export type TeamTheme = {
  /** Solid color, e.g. "#2563eb" */
  primary: string;
  /** rgba 15% alpha — used for chip / pill backgrounds */
  soft: string;
  /** rgba 40% alpha — used for borders on themed tiles */
  border: string;
};

/**
 * Parse a hex color (`#RGB` or `#RRGGBB`) into rgb integers.
 * Returns null when the input is not a valid hex color.
 */
function parseHex(hex: string): [number, number, number] | null {
  if (!hex) return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if ([r, g, b].some(Number.isNaN)) return null;
    return [r, g, b];
  }
  return null;
}

/**
 * Convert a hex color to `rgba(r, g, b, alpha)`. Falls back to the default
 * primary color when the hex is invalid, so consumers never have to null-check.
 */
export function withAlpha(hex: string | null | undefined, alpha: number): string {
  const rgb = parseHex(hex ?? DEFAULT_PRIMARY) ?? parseHex(DEFAULT_PRIMARY)!;
  const [r, g, b] = rgb;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Derive the full set of team theme tokens from a single primary color.
 * Used both by the ThemeProvider (to set CSS vars) and by ad-hoc inline
 * styles (e.g. when rendering multiple opponents in one list).
 */
export function getTeamTheme(primary: string | null | undefined): TeamTheme {
  const safePrimary = primary && parseHex(primary) ? primary : DEFAULT_PRIMARY;
  return {
    primary: safePrimary,
    soft: withAlpha(safePrimary, 0.15),
    border: withAlpha(safePrimary, 0.4),
  };
}

/**
 * CSS variable names — exported as constants so consumers can reference them
 * without hard-coding strings ("var(--team)" stays consistent across files).
 */
export const CSS_VARS = {
  primary: '--team',
  soft: '--team-soft',
  border: '--team-border',
  onPrimary: '--on-team',
} as const;

/**
 * Apply a team theme to a DOM element by setting the CSS variables.
 * Usually called against `document.documentElement` from ThemeProvider,
 * but exposed for any callers that need scoped theming (e.g. per-row).
 */
export function applyTeamThemeToElement(el: HTMLElement, theme: TeamTheme): void {
  el.style.setProperty(CSS_VARS.primary, theme.primary);
  el.style.setProperty(CSS_VARS.soft, theme.soft);
  el.style.setProperty(CSS_VARS.border, theme.border);
  // Readable foreground on top of --team (black or white). Prevents "grey
  // on grey" for teams whose primary is dark and low-saturation (Juventus,
  // Newcastle, Udinese …).
  el.style.setProperty(CSS_VARS.onPrimary, readableForeground(theme.primary));
}

/**
 * Compute relative luminance per WCAG, used to decide if white or black
 * text reads better on top of the team color.
 */
function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Pick the foreground color (white or near-black) that contrasts best
 * against the given primary. Used when a label sits directly on the
 * `--team` background (e.g. shirt-number avatars for very pale clubs).
 */
export function readableForeground(primary: string | null | undefined): string {
  const rgb = parseHex(primary ?? DEFAULT_PRIMARY) ?? parseHex(DEFAULT_PRIMARY)!;
  return relativeLuminance(rgb) > 0.5 ? '#0a0a15' : '#ffffff';
}

/** Design default secondary colour (gold) when a club has none set. */
export const DEFAULT_SECONDARY = '#f5c451';

/**
 * Inline CSS variables for a club's primary + secondary colour, used by the
 * Saves Home / Save Landing surfaces. Sets `--c`/`--c2` (the tints) and their
 * readable foregrounds `--on-c`/`--on-c2`. The medallion's `--scorer` flip
 * (dark bg → secondary, light bg → primary) lives in saves.css.
 */
export function clubColorVars(
  primary: string | null | undefined,
  secondary: string | null | undefined,
): Record<string, string> {
  const p = primary && parseHex(primary) ? primary : DEFAULT_PRIMARY;
  const s = secondary && parseHex(secondary) ? secondary : DEFAULT_SECONDARY;
  return {
    '--c': p,
    '--c2': s,
    '--on-c': readableForeground(p),
    '--on-c2': readableForeground(s),
  };
}
