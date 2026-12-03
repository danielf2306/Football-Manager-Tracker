/* ──────────────────────────────────────────────────────────────────────────
   managerFill — a match with no opposing manager takes him from the other
   meetings with that club in the same season.

   A match read from the save file (or recorded at the whistle and never
   given its report) knows no manager, while the other meetings with that
   club do. The manager of the meeting just BEFORE and the one just AFTER
   are looked at: one of them alone, or both the same man, is the answer;
   two different men (the club changed managers in between, when isn't
   known) leave it empty. An undated match takes him only when every
   meeting of the season names the same man. A name given this way is
   marked (matches.manager_inferred): it never feeds another match, it is
   brought up to date when the meetings around it change, and a report or
   an edit naming the man replaces it. A stored name is never changed.
   FM Match Data's Core/ManagerFill does the same.
   Pure; tested in managerFill.test.ts.
   ────────────────────────────────────────────────────────────────────── */

import { managerKey } from './managerNames';

export interface ManagerFillRow {
  id: number;
  season_id: number;
  opponent: string | null;
  match_date: string | null;
  opponent_manager: string | null;
  /** 1 = the name came from the other meetings (this module), not FM / the user. */
  manager_inferred?: number | null;
}

const named = (r: ManagerFillRow) => !!(r.opponent_manager ?? '').trim();
const inferred = (r: ManagerFillRow) => Number(r.manager_inferred) === 1;
/** A name FM or the user gave — the only kind another match learns from. */
const given = (r: ManagerFillRow) => named(r) && !inferred(r);
const day = (r: ManagerFillRow) => (r.match_date ?? '').slice(0, 10);

/** The manager for one match from the meetings around it, or null. */
export function managerFromMeetings(target: ManagerFillRow, meetings: ManagerFillRow[]): string | null {
  const known = meetings.filter((m) => m.id !== target.id && given(m));
  if (known.length === 0) return null;
  const one = (rows: ManagerFillRow[]) => {
    const keys = new Set(rows.map((r) => managerKey(r.opponent_manager)));
    return keys.size === 1 ? rows[0].opponent_manager!.trim() : null;
  };
  const d = day(target);
  const dated = known.filter((m) => day(m));
  if (!d || dated.length === 0) return one(known);
  const sorted = [...dated].sort((a, b) => day(a).localeCompare(day(b)) || a.id - b.id);
  const before = sorted.filter((m) => day(m) <= d).pop();
  const after = sorted.find((m) => day(m) > d);
  return one([before, after].filter((m): m is ManagerFillRow => !!m));
}

/** Every match of `rows` with no manager (or an inferred one now out of date) that its season's other meetings with the club name. */
export function managerFillPlan(rows: ManagerFillRow[], clubKey: (name: string | null) => string): Array<{ id: number; manager: string }> {
  const groups = new Map<string, ManagerFillRow[]>();
  for (const r of rows) {
    const k = clubKey(r.opponent);
    if (!k) continue;
    const g = `${r.season_id}|${k}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(r);
  }
  const out: Array<{ id: number; manager: string }> = [];
  for (const g of groups.values()) {
    if (!g.some(given)) continue;
    for (const r of g) {
      if (given(r)) continue;
      const manager = managerFromMeetings(r, g);
      if (manager && manager !== (r.opponent_manager ?? '').trim()) out.push({ id: r.id, manager });
    }
  }
  return out;
}
