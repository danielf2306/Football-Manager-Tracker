/* ──────────────────────────────────────────────────────────────────────────
   formationFill — a match that names the opposing manager but no formation
   takes the formation that manager used most in the other matches.

   A manager mostly keeps one shape, so the upload path always filled the
   formation from his earlier matches. A manager who arrived later — a
   plugin report back-filling a match recorded at the whistle, the save, the
   in-game Tracker, the season's other meetings (managerFill) — got none.
   This is the one set-based pass for every path: the most used formation
   among his matches (accents / case ignored — managerKey), the latest on a
   tie; only names FM or the user gave feed it (never manager_inferred).
   Fill-only: a stored formation is never changed.
   Pure; tested in formationFill.test.ts.
   ────────────────────────────────────────────────────────────────────── */

import { managerKey } from './managerNames';

export interface FormationFillRow {
  id: number;
  match_date: string | null;
  opponent_manager: string | null;
  opponent_formation: string | null;
  manager_inferred?: number | null;
}

const text = (s: string | null | undefined) => (s ?? '').trim();

/** Each manager's usual formation: most matches, then the latest. */
export function usualFormations(rows: FormationFillRow[]): Map<string, string> {
  const tally = new Map<string, Map<string, { n: number; last: string }>>();
  for (const r of rows) {
    const k = managerKey(text(r.opponent_manager));
    const f = text(r.opponent_formation);
    if (!k || !f || Number(r.manager_inferred) === 1) continue;
    const m = tally.get(k) ?? new Map();
    const t = m.get(f) ?? { n: 0, last: '' };
    t.n++;
    const d = text(r.match_date);
    if (d > t.last) t.last = d;
    m.set(f, t);
    tally.set(k, m);
  }
  const out = new Map<string, string>();
  for (const [k, m] of tally) {
    const best = [...m.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last) || a[0].localeCompare(b[0]))[0];
    out.set(k, best[0]);
  }
  return out;
}

/** Every match with a manager and no formation that the manager's other matches can fill. */
export function formationFillPlan(rows: FormationFillRow[]): Array<{ id: number; formation: string }> {
  const usual = usualFormations(rows);
  const out: Array<{ id: number; formation: string }> = [];
  for (const r of rows) {
    if (text(r.opponent_formation)) continue;
    const k = managerKey(text(r.opponent_manager));
    const f = k ? usual.get(k) : undefined;
    if (f) out.push({ id: r.id, formation: f });
  }
  return out;
}
