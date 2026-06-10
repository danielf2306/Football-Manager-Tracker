import * as React from 'react';
import { DEFAULT_PRIMARY, applyTeamThemeToElement, getTeamTheme, type TeamTheme } from './theme';

/* ──────────────────────────────────────────────────────────────────────────
   ThemeProvider — injects the active club's color into CSS variables
   (--team, --team-soft, --team-border) on the document root.

   Any descendant component can then style with Tailwind arbitrary values:
     <div style={{ background: 'var(--team-soft)' }}>...</div>
   …or with the helper Tailwind classes we'll add in components/ui (e.g.
   `.team-text`, `.team-bg-soft`).

   The provider also exposes the current theme via context, so components
   that need the raw hex (e.g. inline-styled charts) can read it.
   ────────────────────────────────────────────────────────────────────── */

type ThemeContextValue = {
  theme: TeamTheme;
  setPrimaryColor: (color: string | null | undefined) => void;
};

const ThemeContext = React.createContext<ThemeContextValue | undefined>(undefined);

export type ThemeProviderProps = {
  /**
   * The active club's primary color (hex). Pass `null` / `undefined` to use
   * the default neutral blue. Typically sourced from the active
   * `seasons.team_color` or `tenures.team_color`.
   */
  primaryColor?: string | null;
  children: React.ReactNode;
};

export function ThemeProvider({ primaryColor, children }: ThemeProviderProps) {
  const [override, setOverride] = React.useState<string | null | undefined>(undefined);
  const effective = override !== undefined ? override : primaryColor;
  const theme = React.useMemo(() => getTeamTheme(effective), [effective]);

  React.useEffect(() => {
    applyTeamThemeToElement(document.documentElement, theme);
  }, [theme]);

  const value = React.useMemo<ThemeContextValue>(
    () => ({ theme, setPrimaryColor: setOverride }),
    [theme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Read the active team theme. Safe to call outside a ThemeProvider —
 * returns the default theme so components can render without crashing
 * if someone forgets to wrap them.
 */
export function useTeamTheme(): TeamTheme {
  const ctx = React.useContext(ThemeContext);
  return ctx?.theme ?? getTeamTheme(DEFAULT_PRIMARY);
}

/**
 * Setter for the primary color — useful for previewing alternative themes
 * (e.g. in the Settings screen).
 */
export function useSetPrimaryColor(): (color: string | null | undefined) => void {
  const ctx = React.useContext(ThemeContext);
  return ctx?.setPrimaryColor ?? (() => undefined);
}
