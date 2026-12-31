/**
 * Our players' own details from the save file (FM Match Data 0.38.0,
 * Core/Save/SaveDetails.cs): birth date and nation(s), read with no profile
 * screen opened. They ride a /api/plugin/matches batch of their own —
 * `{ source: "save", matches: [], players: [{ fm_id, name, birth_date, nation,
 * second_nation }] }`.
 *
 * FILL-ONLY, unlike a profile screen: a card's empty birth date / nation is
 * filled; one that says something else stays and is reported as a difference
 * (keep alike with SaveDetails.Apply). Pure.
 */

export interface SavePlayer {
  fmId: number;
  name: string | null;
  birthDate: string | null;
  nation: string | null;
  secondNation: string | null;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : null);

/** The batch's players, checked; null when none is usable. */
export function normalizeSavePlayers(raw: any): SavePlayer[] | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<number, SavePlayer>();
  for (const p of raw.slice(0, 200)) {
    const fmId = Number(p?.fm_id);
    if (!Number.isSafeInteger(fmId) || fmId <= 0 || out.has(fmId)) continue;
    const birthDate = typeof p.birth_date === 'string' && YMD.test(p.birth_date) ? p.birth_date : null;
    const nation = text(p.nation);
    if (!birthDate && !nation) continue;
    // A second nation is only said beside the first.
    const secondNation = nation ? text(p.second_nation) : null;
    out.set(fmId, { fmId, name: text(p.name), birthDate, nation, secondNation: secondNation === nation ? null : secondNation });
  }
  return out.size > 0 ? [...out.values()] : null;
}

export interface SavePlayerRow { birthDate: string | null; nation: string | null; secondNation: string | null }

export interface SavePlayerPlan {
  /** players columns → values, only ones that were empty. */
  set: Record<string, string>;
  changes: string[];
  /** What the card says otherwise ("born 2005-08-01 here, 2005-08-15 in the save"). */
  differences: string[];
}

export function planSavePlayer(p: SavePlayer, row: SavePlayerRow): SavePlayerPlan {
  const plan: SavePlayerPlan = { set: {}, changes: [], differences: [] };
  const stored = { birth: row.birthDate?.trim().slice(0, 10) || null, nation: row.nation?.trim() || null, second: row.secondNation?.trim() || null };
  if (p.birthDate) {
    if (!stored.birth) { plan.set.birth_date = p.birthDate; plan.changes.push(`born ${p.birthDate}`); }
    else if (stored.birth !== p.birthDate) plan.differences.push(`born ${stored.birth} here, ${p.birthDate} in the save`);
  }
  if (p.nation) {
    const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
    if (!stored.nation) {
      plan.set.nation = p.nation; plan.changes.push(p.nation);
      if (p.secondNation && !stored.second) { plan.set.second_nation = p.secondNation; plan.changes.push(p.secondNation); }
    } else if (same(stored.nation, p.nation) || same(stored.nation, p.secondNation)) {
      // The same man with his two nations the other way round is no difference; the missing one is filled.
      const other = same(stored.nation, p.nation) ? p.secondNation : p.nation;
      if (other && !stored.second) { plan.set.second_nation = other; plan.changes.push(other); }
    } else plan.differences.push(`${stored.nation} here, ${p.nation} in the save`);
  }
  return plan;
}
