import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { Dashboard } from './views/Dashboard';
import { SavesHome } from './views/SavesHome';

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — the entry point for the redesigned UI.

   Flow: SavesHome (opening screen, pick a save) → Dashboard (that save).
   The active save id is persisted in localStorage so returning users land
   back in their save; the home screen stays one tap away via the back
   arrow in the Dashboard header.
   ────────────────────────────────────────────────────────────────────── */

const ACTIVE_SAVE_KEY = 'fm-v10-active-save';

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
  const { data: saves, loading, error } = useFetch<Save[]>('/api/saves');
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(readStoredSaveId);

  const openSave = React.useCallback((id: number | null) => {
    setActiveSaveId(id);
    try {
      if (id === null) localStorage.removeItem(ACTIVE_SAVE_KEY);
      else localStorage.setItem(ACTIVE_SAVE_KEY, String(id));
    } catch {
      /* private mode */
    }
  }, []);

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
  // A stored id that no longer exists (deleted save) falls back to home.
  const activeSave = allSaves.find((s) => s.id === activeSaveId) ?? null;

  if (!activeSave) {
    return (
      <ThemeProvider primaryColor={null}>
        <div className="min-h-screen bg-[#07070d] text-gray-100">
          <SavesHome saves={allSaves} onOpenSave={openSave} />
        </div>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider primaryColor={activeSave.team_color ?? null}>
      <div className="min-h-screen bg-[#07070d] text-gray-100">
        <Dashboard
          saves={allSaves}
          activeSave={activeSave}
          onActiveSaveChange={openSave}
          onBackToHome={() => openSave(null)}
        />
      </div>
    </ThemeProvider>
  );
}
