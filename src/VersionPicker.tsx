import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   VersionPicker — landing screen shown to first-time visitors so they can
   choose between the stable Version 9 and the Version 10 beta (the
   redesigned UI being built in src/v2/).

   The picked value is stored in localStorage under "fm-version". A direct
   link override is also supported via `?v=9` or `?v=10` — useful for
   bookmarks and bug reports.

   Both apps (v9 and v10) get a small "Switch version" affordance via
   VersionSwitcher so users can move between them without clearing storage.
   ────────────────────────────────────────────────────────────────────── */

export type Version = '9' | '10';

const STORAGE_KEY = 'fm-version';

/**
 * Resolve the version to render. Order of precedence:
 * 1. `?v=9` or `?v=10` query param (and updates localStorage).
 * 2. localStorage value from a previous visit.
 * 3. null — show the picker.
 *
 * Falls back to null on environments without window (SSR / tests).
 */
export function resolveVersion(): Version | null {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('v');
  if (fromQuery === '9' || fromQuery === '10') {
    try {
      localStorage.setItem(STORAGE_KEY, fromQuery);
    } catch {
      /* ignore — private mode */
    }
    return fromQuery;
  }

  // Legacy: ?v2=1 still pins v10 so existing dev bookmarks keep working.
  if (params.has('v2')) {
    try {
      localStorage.setItem(STORAGE_KEY, '10');
    } catch {
      /* ignore */
    }
    return '10';
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === '9' || stored === '10') return stored;
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Persist a version choice and reload so the right entry point mounts.
 * Reloading (instead of swapping at runtime) keeps the legacy App.tsx
 * mounting/unmounting cleanly without touching its internal state.
 */
export function pickVersion(v: Version): void {
  try {
    localStorage.setItem(STORAGE_KEY, v);
  } catch {
    /* ignore */
  }
  window.location.assign(window.location.pathname);
}

export function VersionPicker() {
  return (
    <div className="min-h-screen bg-[#07070d] text-gray-100 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl">
        <div className="text-center mb-8">
          <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-2">FM Tracker</p>
          <h1 className="text-2xl md:text-3xl font-bold text-white mb-2">
            Choose your version
          </h1>
          <p className="text-sm text-gray-400">
            You can switch any time from the top of the app.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <VersionCard
            label="Stable"
            heading="Version 9"
            description="The current production app. All features, fully tested."
            ctaLabel="Continue with Version 9"
            onPick={() => pickVersion('9')}
            tone="muted"
          />
          <VersionCard
            label="Beta"
            heading="Version 10"
            description="The redesigned UI. New look, team-colored theme, faster navigation. Still rolling out — some screens may be incomplete."
            ctaLabel="Try Version 10"
            onPick={() => pickVersion('10')}
            tone="team"
          />
        </div>
      </div>
    </div>
  );
}

function VersionCard({
  label,
  heading,
  description,
  ctaLabel,
  onPick,
  tone,
}: {
  label: string;
  heading: string;
  description: string;
  ctaLabel: string;
  onPick: () => void;
  tone: 'muted' | 'team';
}) {
  const isTeam = tone === 'team';
  return (
    <button
      type="button"
      onClick={onPick}
      className={
        'text-left p-5 rounded-2xl border transition-colors ' +
        (isTeam
          ? 'team-bg-soft team-border hover:brightness-110'
          : 'bg-[#12121c] border-[#1f2030] hover:border-[#2a2a3a]')
      }
    >
      <p
        className={
          'text-[10px] uppercase tracking-widest font-semibold mb-2 ' +
          (isTeam ? 'team-text' : 'text-gray-500')
        }
      >
        {label}
      </p>
      <h2 className="text-xl font-bold text-white mb-2">{heading}</h2>
      <p className="text-sm text-gray-400 mb-5">{description}</p>
      <span
        className={
          'inline-flex items-center gap-1 text-xs font-semibold ' +
          (isTeam ? 'team-text' : 'text-gray-300')
        }
      >
        {ctaLabel} →
      </span>
    </button>
  );
}

/**
 * Small persistent pill rendered inside both apps so users can switch
 * without re-entering the picker.
 */
/**
 * A tiny version-toggle pill. Lives at the top-right of the viewport so
 * it's always reachable, but stays small enough that it doesn't visually
 * collide with the NavShell title row beneath it. The full label only
 * appears as a tooltip / on hover at md+.
 */
export function VersionSwitcher({ current }: { current: Version }) {
  const other: Version = current === '9' ? '10' : '9';
  const fullLabel = current === '9' ? 'Try V10 Beta' : 'Back to V9';
  const shortLabel = current === '9' ? 'V10β' : 'V9';
  // Mobile: bottom-left, above the tab bar — the top-right corner is the
  // Settings cog (at the viewport edge on mobile), which this used to cover.
  // Desktop (md+): top-right, where the cog is inset in the centred header.
  return (
    <button
      type="button"
      onClick={() => pickVersion(other)}
      title={fullLabel}
      aria-label={fullLabel}
      className="fixed z-40 left-2 bottom-[84px] md:left-auto md:bottom-auto md:right-1.5 md:top-1.5 text-[9px] uppercase tracking-widest font-semibold px-2 py-0.5 rounded-full bg-[#0c0c14]/80 backdrop-blur border border-[#1f2030] text-gray-500 hover:text-white hover:border-[#2a2a3a]"
    >
      {shortLabel}
    </button>
  );
}
