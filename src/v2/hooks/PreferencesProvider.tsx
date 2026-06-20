import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   PreferencesProvider — app-wide appearance/data preferences for V10.

   Holds three user preferences beyond theme:
   - density:  'compact' | 'regular' | 'comfy'  — content padding & rhythm
   - pitch:    'off' | 'subtle' | 'bold'        — decorative pitch backdrop
   - advanced: boolean                          — show expected-stats figures

   Why a React context (vs the data-theme localStorage pattern):
   `advanced` drives real conditional *rendering* (hiding xG/OPPDA cards and
   the Press tag), which a CSS-only data-attribute can't do reactively. So the
   prefs live in state here and every consumer re-renders on change. The two
   purely-visual prefs (density, pitch) ALSO mirror onto data-* attributes on
   <html> so the CSS in index.css can react to them the same way data-theme
   does.
   ────────────────────────────────────────────────────────────────────── */

export type Density = 'compact' | 'regular' | 'comfy';
export type Pitch = 'off' | 'subtle' | 'bold';

export type Preferences = {
  density: Density;
  pitch: Pitch;
  advanced: boolean;
};

const DENSITY_KEY = 'fm-v10-density';
const PITCH_KEY = 'fm-v10-pitch';
const ADVANCED_KEY = 'fm-v10-advanced';

export const PREFERENCE_DEFAULTS: Preferences = {
  density: 'regular',
  pitch: 'bold',
  advanced: true,
};

function readDensity(): Density {
  try {
    const v = localStorage.getItem(DENSITY_KEY);
    if (v === 'compact' || v === 'regular' || v === 'comfy') return v;
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.density;
}

function readPitch(): Pitch {
  try {
    const v = localStorage.getItem(PITCH_KEY);
    if (v === 'off' || v === 'subtle' || v === 'bold') return v;
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.pitch;
}

function readAdvanced(): boolean {
  try {
    const v = localStorage.getItem(ADVANCED_KEY);
    if (v === 'true') return true;
    if (v === 'false') return false;
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.advanced;
}

function writeAttributes(prefs: Preferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-density', prefs.density);
  root.setAttribute('data-pitch', prefs.pitch);
  root.setAttribute('data-adv', prefs.advanced ? 'on' : 'off');
}

/** Applied once at boot (next to applyStoredTheme) so the first paint already
 *  reflects the saved density/pitch/advanced instead of flashing defaults. */
export function applyStoredPreferences(): void {
  writeAttributes({
    density: readDensity(),
    pitch: readPitch(),
    advanced: readAdvanced(),
  });
}

type Ctx = Preferences & {
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
};

const PreferencesContext = React.createContext<Ctx | undefined>(undefined);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = React.useState<Preferences>(() => ({
    density: readDensity(),
    pitch: readPitch(),
    advanced: readAdvanced(),
  }));

  // Keep <html> data-* attributes in sync with state on every change.
  React.useEffect(() => {
    writeAttributes(prefs);
  }, [prefs]);

  const setPref = React.useCallback(
    <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
      setPrefs((prev) => {
        if (prev[key] === value) return prev;
        const next = { ...prev, [key]: value };
        try {
          const storageKey =
            key === 'density' ? DENSITY_KEY : key === 'pitch' ? PITCH_KEY : ADVANCED_KEY;
          localStorage.setItem(storageKey, String(value));
        } catch {
          /* private mode */
        }
        return next;
      });
    },
    [],
  );

  const value = React.useMemo<Ctx>(
    () => ({ ...prefs, setPref }),
    [prefs, setPref],
  );

  return (
    <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
  );
}

export function usePreferences(): Ctx {
  const ctx = React.useContext(PreferencesContext);
  if (!ctx) {
    // Safe fallback so a consumer outside the provider (e.g. an isolated
    // story/test) still gets sensible defaults instead of throwing.
    return { ...PREFERENCE_DEFAULTS, setPref: () => {} };
  }
  return ctx;
}
