import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { SavesHome } from './views/SavesHome';
import { SaveLanding } from './views/SaveLanding';
import { SaveScope } from './views/SaveScope';
import { SettingsSheet, applyStoredTheme } from './views/SettingsSheet';
import { ToastProvider } from './hooks/ToastProvider';
import { PreferencesProvider, BallController, applyStoredPreferences } from './hooks/PreferencesProvider';
import { AmbientBackground } from './components/motion';
import { setAllOverrides } from './lib/clubColorOverrides';
import { registerForPush } from './lib/pushClient';
import { PushCenterProvider } from './hooks/PushCenter';
import { PushPopStack } from './components/PushPopStack';

// Apply the saved theme as early as possible so the first paint matches the
// user's preference instead of flashing dark → light.
applyStoredTheme();
// Same for density / pitch / advanced — set the <html> data-* attributes
// before the first paint.
applyStoredPreferences();

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — entry point for the redesigned UI.

   Navigation flow, mirroring V9:
   1. **SaveLanding** — splash for the active save (or the most recent
      save if the user hasn't picked one yet). This is the very first
      screen on entry — V10 always opens on a club page.
   2. **SavesHome**   — grid of every save, reached via "My Saves".
   3. **SaveScope**   — the in-save tabs, reached via "Open dashboard".

   Each level is reachable from the back action of the next:
   SaveScope → SaveLanding → SavesHome.

   State is persisted in localStorage so refreshes stay put.
   ────────────────────────────────────────────────────────────────────── */

const ACTIVE_SAVE_KEY = 'fm-v10-active-save';

type Level = 'savesHome' | 'landing' | 'scope';

function readStoredSaveId(): number | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SAVE_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

export default function AppV2() {
  const { data: saves, loading, error, refetch: refetchSaves } = useFetch<Save[]>('/api/saves');
  // Load user-set team colour overrides once at boot. clubBrandHex() /
  // clubBrandColors() check this cache first before falling back to the
  // static registry, so overrides flow through every rendering site.
  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/team-colors')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled || !j?.overrides) return;
        setAllOverrides(j.overrides);
      })
      .catch(() => { /* offline / first-boot before schema — no overrides yet */ });
    return () => { cancelled = true; };
  }, []);

  // Mobile-only: register with FCM for push notifications. No-ops on web.
  React.useEffect(() => {
    void registerForPush();
  }, []);

  // Deep-link intent from a tapped push notification. Consumed by
  // SaveScope's initialMatchId prop the moment the correct save mounts.
  const [pendingMatchNav, setPendingMatchNav] = React.useState<{
    saveId: number;
    matchId: number;
    seasonId?: number;
  } | null>(null);
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(readStoredSaveId);
  // "Entered" is intentionally NOT persisted — a hard refresh on any
  // in-save tab returns the user to the SaveLanding splash for the active
  // save. This matches V9's behaviour and gives every reload a calm,
  // hero-card entry point instead of dropping straight into stats.
  const [entered, setEntered] = React.useState<boolean>(false);
  // True only after the user explicitly taps "My Saves". Reset by picking
  // a save or by entering the dashboard — landing is the default state.
  const [showingSavesGrid, setShowingSavesGrid] = React.useState(false);

  const persistActiveSave = React.useCallback((id: number | null) => {
    try {
      if (id === null) localStorage.removeItem(ACTIVE_SAVE_KEY);
      else localStorage.setItem(ACTIVE_SAVE_KEY, String(id));
    } catch {
      /* private mode */
    }
  }, []);

  // Kept for source compatibility — the persisted "entered" flag was
  // removed in favour of the Refresh → Landing behaviour above, so this
  // is a no-op. Removing all the callers below would inflate the diff.
  const persistEntered = React.useCallback((_id: number | null) => {
    /* no-op: entered is now session-only */
  }, []);

  const pickSave = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(false);
      setShowingSavesGrid(false);
      persistActiveSave(id);
      persistEntered(null);
    },
    [persistActiveSave, persistEntered]
  );

  const enterDashboard = React.useCallback(() => {
    if (activeSaveId === null) return;
    setEntered(true);
    setShowingSavesGrid(false);
    persistEntered(activeSaveId);
  }, [activeSaveId, persistEntered]);

  const showSavesGrid = React.useCallback(() => {
    setShowingSavesGrid(true);
  }, []);

  const goToLanding = React.useCallback(() => {
    setEntered(false);
    setShowingSavesGrid(false);
    persistEntered(null);
  }, [persistEntered]);

  const switchSaveInScope = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(true);
      setShowingSavesGrid(false);
      persistActiveSave(id);
      persistEntered(id);
    },
    [persistActiveSave, persistEntered]
  );

  // Settings sheet is owned at the root so every screen shares the same
  // instance. Must stay above any early returns — moving it below the
  // loading / error guards (where it lived briefly) makes React call a
  // different number of hooks on the first vs second render, which is
  // exactly the #310 "rendered more hooks" error.
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const openSettings = React.useCallback(() => setSettingsOpen(true), []);

  // Listen for push notification taps — pushClient dispatches an
  // `fm-push-tap` window event with the FCM data payload; if it carries a
  // matchId + saveId we switch to that save, drop the user into the scope,
  // and cache the matchId so SaveScope opens its edit sheet on mount.
  React.useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent).detail as {
        data?: Record<string, string>;
      } | undefined;
      const data = detail?.data ?? {};
      const matchId = Number(data.matchId);
      const saveId = Number(data.saveId);
      if (!Number.isFinite(matchId) || matchId <= 0) return;
      if (!Number.isFinite(saveId) || saveId <= 0) return;

      // Activate the save + drop into the scope so SaveScope mounts.
      setActiveSaveId(saveId);
      setEntered(true);
      setShowingSavesGrid(false);
      persistActiveSave(saveId);
      persistEntered(saveId);
      setPendingMatchNav({
        saveId,
        matchId,
        seasonId: Number(data.seasonId) || undefined,
      });
    };
    window.addEventListener('fm-push-tap', handler);
    return () => window.removeEventListener('fm-push-tap', handler);
  }, [persistActiveSave, persistEntered]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07070d] text-[color:var(--ink-2)] flex items-center justify-center">
        Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="min-h-screen bg-[#07070d] text-[color:var(--neg)] flex items-center justify-center p-4">
        Failed to load saves: {error}
      </div>
    );
  }

  const allSaves = saves ?? [];
  // Landing always has something to show: the explicit choice if there is
  // one, otherwise the most recent save (which is allSaves[0] — the
  // /api/saves endpoint returns DESC by created_at). A stored id that no
  // longer exists silently falls through to the same default.
  const explicit = allSaves.find((s) => s.id === activeSaveId) ?? null;
  const landingSave = explicit ?? allSaves[0] ?? null;

  const level: Level =
    allSaves.length === 0
      ? 'savesHome'
      : showingSavesGrid
        ? 'savesHome'
        : entered && explicit
          ? 'scope'
          : 'landing';

  return (
    <ThemeProvider primaryColor={landingSave?.team_color ?? null}>
      <PreferencesProvider>
      <ToastProvider>
      <PushCenterProvider>
        <BallController leagueName={landingSave?.league_name ?? null} />
        <div className="fmx-app min-h-screen bg-[#07070d] text-gray-100">
        <AmbientBackground />
        <PushPopStack />
        {level === 'savesHome' && (
          <SavesHome
            saves={allSaves}
            onOpenSave={(id) => {
              refetchSaves();
              pickSave(id);
            }}
            onBack={landingSave ? () => setShowingSavesGrid(false) : undefined}
            onOpenSettings={openSettings}
            onSavesChanged={refetchSaves}
          />
        )}
        {level === 'landing' && landingSave && (
          <SaveLanding
            save={landingSave}
            onOpenSettings={openSettings}
            onEnter={() => {
              if (!explicit) {
                // Promote the default-shown save to the active id when the
                // user actually commits by entering its dashboard.
                setActiveSaveId(landingSave.id);
                persistActiveSave(landingSave.id);
              }
              setEntered(true);
              persistEntered(landingSave.id);
            }}
            onBackToSaves={showSavesGrid}
            onClubSwitched={refetchSaves}
            onSaveDeleted={() => {
              // Clear the active selection so AppV2 re-derives `landingSave`
              // from the remaining saves after the refetch.
              setActiveSaveId(null);
              setEntered(false);
              persistActiveSave(null);
              persistEntered(null);
              setShowingSavesGrid(true);
              refetchSaves();
            }}
          />
        )}
        {level === 'scope' && explicit && (
          <SaveScope
            saves={allSaves}
            activeSave={explicit}
            onActiveSaveChange={switchSaveInScope}
            onBackToHome={goToLanding}
            onOpenSettings={openSettings}
            initialMatchNav={
              pendingMatchNav && pendingMatchNav.saveId === explicit.id
                ? pendingMatchNav
                : null
            }
            onMatchNavConsumed={() => setPendingMatchNav(null)}
          />
        )}

          <SettingsSheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            activeSaveId={landingSave?.id ?? null}
            activeSaveName={landingSave?.team_name ?? landingSave?.name ?? null}
          />
        </div>
      </PushCenterProvider>
      </ToastProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}
