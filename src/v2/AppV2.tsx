import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { SavesHome } from './views/SavesHome';
import { SaveScope } from './views/SaveScope';

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — the entry point for the redesigned UI.

   Flow: SavesHome (opening screen, pick a save) → SaveScope (the in-save
   shell with NavShell + 5 tabs). The active save id is persisted in
   localStorage so returning users land back in their save.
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
  // A stored id that no longer exists falls back to the home screen safely.
  const activeSave = allSaves.find((s) => s.id === activeSaveId) ?? null;

  if (!activeSave) {
    return (
      <ThemeProvider primaryColor={null}>
        <div className="min-h-screen bg-[#07070d] text-gray-100">
          <SavesHome saves={allSaves} onOpenSave={(id) => openSave(id)} />
        </div>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider primaryColor={activeSave.team_color ?? null}>
      <div className="min-h-screen bg-[#07070d] text-gray-100">
        <SaveScope
          saves={allSaves}
          activeSave={activeSave}
          onActiveSaveChange={(id) => openSave(id)}
          onBackToHome={() => openSave(null)}
        />
      </div>
    </ThemeProvider>
  );
}
