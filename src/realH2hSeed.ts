/* ──────────────────────────────────────────────────────────────────────────
   realH2hSeed — real-world all-time head-to-head records found on the web
   (src/realH2h.ts). Each row names its source and when the figure was
   valid; published totals drift and sources disagree (league only vs all
   competitions), so `scope` and `source_note` say which this is. Boot
   inserts the new pairs and refreshes changed ones; a row the user edited
   in the app is never overwritten.
   ────────────────────────────────────────────────────────────────────── */

import type { RealH2h } from './realH2h.ts';

export const REAL_H2H_SEED: RealH2h[] = [];
