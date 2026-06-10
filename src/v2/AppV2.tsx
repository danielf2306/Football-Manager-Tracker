import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { Dashboard } from './views/Dashboard';

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — the entry point for the redesigned UI.

   Mounted alongside the legacy `App.tsx` via `?v2=1` (see main.tsx).
   Owns the top-level state for the active save (and through it, the
   active club color that feeds ThemeProvider).

   Eventually this will replace `App.tsx` entirely. For now it lives
   beside it so we can iterate screen-by-screen without breaking the
   working app.
   ────────────────────────────────────────────────────────────────────── */

export default function AppV2() {
  const { data: saves, loading, error } = useFetch<Save[]>('/api/saves');
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(null);

  // Default to the most recently played save (server returns by created_at).
  React.useEffect(() => {
    if (activeSaveId !== null) return;
    if (saves && saves.length > 0) setActiveSaveId(saves[0].id);
  }, [saves, activeSaveId]);

  const activeSave = saves?.find((s) => s.id === activeSaveId) ?? null;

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
  if (!saves || saves.length === 0) {
    return (
      <div className="min-h-screen bg-[#07070d] text-gray-400 flex items-center justify-center p-4">
        No saves yet. Switch to the legacy UI to create one (remove ?v2=1).
      </div>
    );
  }

  return (
    <ThemeProvider primaryColor={activeSave?.team_color ?? null}>
      <div className="min-h-screen bg-[#07070d] text-gray-100">
        <Dashboard
          saves={saves}
          activeSave={activeSave}
          onActiveSaveChange={setActiveSaveId}
        />
      </div>
    </ThemeProvider>
  );
}
