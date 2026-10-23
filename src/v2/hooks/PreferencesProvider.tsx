import * as React from 'react';
import { persistLocal } from '../lib/persist';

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
/** The user's match-ball choice. 'auto' derives it from the active save's
 *  league; the rest force a specific league ball. */
export type Ball =
  | 'auto'
  | 'champions-league'
  | 'premier-league'
  | 'championship'
  | 'la-liga'
  | 'bundesliga'
  | 'serie-a'
  | 'ligue-1'
  | 'ligat-haal';
/** Concrete ball ids (everything except 'auto') — also the data-ball values. */
export type BallId = Exclude<Ball, 'auto'>;

export type Preferences = {
  density: Density;
  pitch: Pitch;
  advanced: boolean;
  ball: Ball;
  /** Card opacity 0..100 (drives the --card-op glass token). 65 ≈ solid. */
  cardOp: number;
  /** Custom app background colour (hex). null = derive from the active theme
   *  (the default dark/light page surface). When set it overrides the flat
   *  base behind every screen via the --app-bg token + data-bg attribute. */
  bgTint: string | null;
  /** Legacy design: true shows the classic V10 layouts; false (default) the
   *  Broadcast refresh. Mirrored onto <html data-design> for the CSS. */
  legacy: boolean;
};

const DENSITY_KEY = 'fm-v10-density';
const PITCH_KEY = 'fm-v10-pitch';
const ADVANCED_KEY = 'fm-v10-advanced';
const BALL_KEY = 'fm-v10-ball';
const CARDOP_KEY = 'fm-v10-cardop';
const BGTINT_KEY = 'fm-v10-bgtint';
const LEGACY_KEY = 'fm-v10-legacy';

export const PREFERENCE_DEFAULTS: Preferences = {
  density: 'regular',
  pitch: 'bold',
  advanced: true,
  ball: 'auto',
  cardOp: 65,
  bgTint: null,
  legacy: false,
};

const BALL_VALUES: readonly Ball[] = [
  'auto',
  'champions-league',
  'premier-league',
  'championship',
  'la-liga',
  'bundesliga',
  'serie-a',
  'ligue-1',
  'ligat-haal',
];

/** Exact FM league_name → ball id. Names match src/leagues.ts. */
const LEAGUE_TO_BALL: Record<string, BallId> = {
  'Premier League': 'premier-league',
  'EFL Championship': 'championship',
  'La Liga': 'la-liga',
  'Bundesliga': 'bundesliga',
  'Serie A': 'serie-a',
  'Ligue 1': 'ligue-1',
  "Ligat Ha'Al": 'ligat-haal',
};

// Case-insensitive lookup key → BallId, so a save with league_name
// stored as "serie a" / "SERIE A" / "Serie A TIM" still resolves.
const LEAGUE_TO_BALL_LC: Array<[string, BallId]> = Object.entries(
  LEAGUE_TO_BALL,
).map(([k, v]) => [k.toLowerCase(), v]);

/** Map a save's league to its ball, or null when we have no dedicated ball. */
export function leagueToBall(leagueName: string | null | undefined): BallId | null {
  if (!leagueName) return null;
  const exact = LEAGUE_TO_BALL[leagueName];
  if (exact) return exact;
  const lc = leagueName.toLowerCase();
  for (const [key, ball] of LEAGUE_TO_BALL_LC) {
    if (lc === key || lc.includes(key)) return ball;
  }
  return null;
}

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

function readBall(): Ball {
  try {
    const v = localStorage.getItem(BALL_KEY);
    if (v && (BALL_VALUES as readonly string[]).includes(v)) return v as Ball;
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.ball;
}

/** Card opacity, clamped to a sensible floor so cards never vanish entirely. */
function readCardOp(): number {
  try {
    const n = Number(localStorage.getItem(CARDOP_KEY));
    if (Number.isFinite(n)) return Math.min(100, Math.max(15, Math.round(n)));
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.cardOp;
}

/** Custom background colour, or null when unset. Only accepts a #rgb/#rrggbb
 *  hex so a stray "null"/empty string falls back to the theme default. */
function readBgTint(): string | null {
  try {
    const v = localStorage.getItem(BGTINT_KEY);
    if (v && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)) return v;
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.bgTint;
}

function readLegacy(): boolean {
  try {
    return localStorage.getItem(LEGACY_KEY) === 'true';
  } catch {
    /* ignore */
  }
  return PREFERENCE_DEFAULTS.legacy;
}

// data-ball is intentionally NOT written here — it's resolved separately by
// BallController (auto needs the active save's league, unknown at boot).
function writeAttributes(prefs: Pick<Preferences, 'density' | 'pitch' | 'advanced' | 'cardOp' | 'bgTint' | 'legacy'>): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-density', prefs.density);
  root.setAttribute('data-pitch', prefs.pitch);
  root.setAttribute('data-adv', prefs.advanced ? 'on' : 'off');
  root.setAttribute('data-design', prefs.legacy ? 'legacy' : 'broadcast');
  // The glass card token: scales every .fmx-glass / var(--card-bg) surface live.
  root.style.setProperty('--card-op', String(prefs.cardOp));
  // Custom background tint: the --app-bg token + data-bg='custom' switch the
  // flat page base. Cleared back to the theme default when unset.
  if (prefs.bgTint) {
    root.style.setProperty('--app-bg', prefs.bgTint);
    root.setAttribute('data-bg', 'custom');
  } else {
    root.style.removeProperty('--app-bg');
    root.removeAttribute('data-bg');
  }
}

/** Applied once at boot (next to applyStoredTheme) so the first paint already
 *  reflects the saved density/pitch/advanced/cardOp/bgTint instead of flashing defaults. */
export function applyStoredPreferences(): void {
  writeAttributes({
    density: readDensity(),
    pitch: readPitch(),
    advanced: readAdvanced(),
    cardOp: readCardOp(),
    bgTint: readBgTint(),
    legacy: readLegacy(),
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
    ball: readBall(),
    cardOp: readCardOp(),
    bgTint: readBgTint(),
    legacy: readLegacy(),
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
            key === 'density'
              ? DENSITY_KEY
              : key === 'pitch'
                ? PITCH_KEY
                : key === 'ball'
                  ? BALL_KEY
                  : key === 'cardOp'
                    ? CARDOP_KEY
                    : key === 'bgTint'
                      ? BGTINT_KEY
                      : key === 'legacy'
                        ? LEGACY_KEY
                        : ADVANCED_KEY;
          // bgTint is nullable: clear the key on reset instead of storing "null".
          if (key === 'bgTint' && !value) {
            try { localStorage.removeItem(BGTINT_KEY); } catch { /* private mode */ }
          } else {
            persistLocal(storageKey, String(value));
          }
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

/* ──────────────────────────────────────────────────────────────────────────
   BallController — resolves the effective match ball and writes it to the
   `data-ball` attribute on <html>, which the CSS keys off to paint the right
   ball. With ball='auto' it derives from the active save's league; otherwise
   it forces the chosen league ball. Rendered (returns null) inside the
   provider, fed the active save's league_name from AppV2.

   Not folded into applyStoredPreferences() at boot because 'auto' needs the
   save's league, which only loads after the initial paint.
   ────────────────────────────────────────────────────────────────────── */
export function BallController({ leagueName }: { leagueName: string | null }) {
  const { ball } = usePreferences();
  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    // 'auto' resolves to the save's league ball; if none matches we fall
    // back to the Champions League ball rather than the plain-white default,
    // so a save on a league we don't ship art for still gets a real ball.
    const effective: BallId | 'default' =
      ball === 'auto' ? (leagueToBall(leagueName) ?? 'champions-league') : ball;
    document.documentElement.setAttribute('data-ball', effective);
  }, [ball, leagueName]);
  return null;
}
