import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { SavesHome } from './views/SavesHome';
import { SaveLanding } from './views/SaveLanding';
import { SaveScope } from './views/SaveScope';

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — entry point for the redesigned UI.

   Three navigation levels, mirroring V9's flow:
   1. **SavesHome**  — grid of every save (entry when no save chosen).
   2. **SaveLanding** — cinematic splash for one save (badge, hero stats,
      CTAs). This is the screen the user lands on when returning to V10.
   3. **SaveScope**   — the in-save tabs (Home / Matches / Squad / …).

   The active save id and current navigation level are both persisted in
   localStorage so refreshes don't reset the user.
   ────────────────────────────────────────────────────────────────────── */

const ACTIVE_SAVE_KEY = 'fm-v10-active-save';
const ENTERED_KEY = 'fm-v10-entered-save';

type Level = 'saves' | 'landing' | 'scope';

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
  const { data: saves, loading, error } = useFetch<Save[]>('/api/saves');
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(readStoredSaveId);
  const [entered, setEntered] = React.useState<boolean>(() => readEntered(readStoredSaveId()));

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

  const openSaveLanding = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(false);
      persistActiveSave(id);
      persistEntered(null);
    },
    [persistActiveSave, persistEntered]
  );

  const enterDashboard = React.useCallback(() => {
    if (activeSaveId === null) return;
    setEntered(true);
    persistEntered(activeSaveId);
  }, [activeSaveId, persistEntered]);

  const goToSavesHome = React.useCallback(() => {
    setActiveSaveId(null);
    setEntered(false);
    persistActiveSave(null);
    persistEntered(null);
  }, [persistActiveSave, persistEntered]);

  const goToLanding = React.useCallback(() => {
    setEntered(false);
    persistEntered(null);
  }, [persistEntered]);

  const switchSave = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(true);
      persistActiveSave(id);
      persistEntered(id);
    },
    [persistActiveSave, persistEntered]
  );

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
  // A stored id that no longer exists falls back to home safely.
  const activeSave = allSaves.find((s) => s.id === activeSaveId) ?? null;

  const level: Level = !activeSave ? 'saves' : entered ? 'scope' : 'landing';

  return (
    <ThemeProvider primaryColor={activeSave?.team_color ?? null}>
      <div className="min-h-screen bg-[#07070d] text-gray-100">
        {level === 'saves' && (
          <SavesHome saves={allSaves} onOpenSave={openSaveLanding} />
        )}
        {level === 'landing' && activeSave && (
          <SaveLanding
            save={activeSave}
            onEnter={enterDashboard}
            onBackToSaves={goToSavesHome}
          />
        )}
        {level === 'scope' && activeSave && (
          <SaveScope
            saves={allSaves}
            activeSave={activeSave}
            onActiveSaveChange={switchSave}
            onBackToHome={goToLanding}
          />
        )}
      </div>
    </ThemeProvider>
  );
}
