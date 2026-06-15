import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   useHomeMode — Home tab has two bodies: the Season Dashboard and the
   Career Summary. The toggle that switches them sits in the HomeHero. The
   Home tab always opens on the Season body; the choice is kept in memory
   only (not persisted), so entering a save lands on Season every time.
   ────────────────────────────────────────────────────────────────────── */

export type HomeMode = 'season' | 'all-stats';

export function useHomeMode(saveId: number): [HomeMode, (next: HomeMode) => void] {
  const [mode, setMode] = React.useState<HomeMode>('season');

  // Switching save (or re-entering) resets to the Season body.
  React.useEffect(() => {
    setMode('season');
  }, [saveId]);

  return [mode, setMode];
}
