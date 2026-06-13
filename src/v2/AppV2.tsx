import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { SavesHome } from './views/SavesHome';
import { SaveLanding } from './views/SaveLanding';
import { SaveScope } from './views/SaveScope';
import { SettingsSheet, applyStoredTheme } from './views/SettingsSheet';
import { DriveSyncSheet } from './views/DriveSyncSheet';
import { ToastProvider } from './hooks/ToastProvider';

// Apply the saved theme as early as possible so the first paint matches the
// user's preference instead of flashing dark → light.
applyStoredTheme();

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
const ENTERED_KEY = 'fm-v10-entered-save';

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

function readEntered(saveId: number | null): boolean {
  if (saveId === null) return false;
  try {
    return localStorage.getItem(ENTERED_KEY) === String(saveId);
  } catch {
    return false;
  }
}

export default function AppV2() {
  const { data: saves, loading, error, refetch: refetchSaves } = useFetch<Save[]>('/api/saves');
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(readStoredSaveId);
  const [entered, setEntered] = React.useState<boolean>(() => readEntered(readStoredSaveId()));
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

  const persistEntered = React.useCallback((id: number | null) => {
    try {
      if (id === null) localStorage.removeItem(ENTERED_KEY);
      else localStorage.setItem(ENTERED_KEY, String(id));
    } catch {
      /* ignore */
    }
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
  const [driveSyncOpen, setDriveSyncOpen] = React.useState(false);
  const openDriveSync = React.useCallback(() => setDriveSyncOpen(true), []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07070d] text-gray-400 flex items-center justify-center">
        Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="min-h-screen bg-[#07070d] text-rose-400 flex items-center justify-center p-4">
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
      <ToastProvider>
        <div className="min-h-screen bg-[#07070d] text-gray-100">
        {level === 'savesHome' && (
          <SavesHome
            saves={allSaves}
            onOpenSave={(id) => {
              refetchSaves();
              pickSave(id);
            }}
            onBack={landingSave ? () => setShowingSavesGrid(false) : undefined}
            onOpenSettings={openSettings}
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
          />
        )}

          <SettingsSheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onOpenDriveSync={openDriveSync}
          />
          <DriveSyncSheet
            open={driveSyncOpen}
            saves={allSaves}
            onClose={() => setDriveSyncOpen(false)}
            onImported={(id) => {
              refetchSaves();
              pickSave(id);
            }}
          />
        </div>
      </ToastProvider>
    </ThemeProvider>
  );
}
