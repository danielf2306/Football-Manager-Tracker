import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   useHomeMode — Home tab has two bodies: the Season Dashboard and the new
   Career Summary. The toggle that switches them sits in the HomeHero. We
   persist the choice per-save in localStorage so reopening V10 on a save
   lands the user back on the body they were last looking at.
   ────────────────────────────────────────────────────────────────────── */

export type HomeMode = 'season' | 'all-stats';

const STORAGE_KEY = (saveId: number) => `fm-v10-home-mode-${saveId}`;

function read(saveId: number): HomeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY(saveId));
    if (raw === 'season' || raw === 'all-stats') return raw;
  } catch {
    /* ignore */
  }
  return 'season';
}

export function useHomeMode(saveId: number): [HomeMode, (next: HomeMode) => void] {
  const [mode, setMode] = React.useState<HomeMode>(() => read(saveId));

  // A fresh save (e.g. after switching) should reset to the persisted value
  // for that save instead of carrying the previous save's mode over.
  React.useEffect(() => {
    setMode(read(saveId));
  }, [saveId]);

  const update = React.useCallback(
    (next: HomeMode) => {
      setMode(next);
      try {
        localStorage.setItem(STORAGE_KEY(saveId), next);
      } catch {
        /* private mode */
      }
    },
    [saveId],
  );

  return [mode, update];
}
