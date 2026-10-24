/* ──────────────────────────────────────────────────────────────────────────
   dataMigrationPlan — which of the boot-time data fixes (runDataMigrations
   in db.ts) have anything to do. They used to run as ~2,500 one-row
   statements on every boot; against a remote Postgres each one is a round
   trip, which held a deploy for minutes. The server now reads the current
   state in a few queries and runs only the statements that would change a
   row. Same result, a handful of queries on a normal boot.
   ────────────────────────────────────────────────────────────────────── */

export interface StadiumSeedRow {
  name: string;
  city: string;
  country: string;
  capacity: number;
  team_name: string | null;
}

export interface StadiumDbRow {
  name: string;
  city: string | null;
  country: string | null;
  capacity: number | string | null;
  team_name: string | null;
  is_user_edited: number | string | null;
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const edited = (r: StadiumDbRow) => Number(r.is_user_edited ?? 0) !== 0;

/**
 * The seed entries whose resync would touch a row: `deletes` — a row with
 * the seed's name but another (or no) city; `updates` — the seed's own row
 * with stale country / capacity / club. Hand-edited rows never count.
 */
export function planStadiumResync(rows: StadiumDbRow[], seed: StadiumSeedRow[]): { deletes: StadiumSeedRow[]; updates: StadiumSeedRow[] } {
  const byName = new Map<string, StadiumDbRow[]>();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  const deletes: StadiumSeedRow[] = [];
  const updates: StadiumSeedRow[] = [];
  for (const s of seed) {
    const named = (byName.get(s.name) ?? []).filter((r) => !edited(r));
    if (named.some((r) => r.city == null || r.city !== s.city)) deletes.push(s);
    if (named.some((r) => r.city === s.city && (
      !same(r.country, s.country)
      || (r.capacity == null ? s.capacity != null : Number(r.capacity) !== s.capacity)
      || !same(r.team_name, s.team_name)
    ))) updates.push(s);
  }
  return { deletes, updates };
}

/** The rename pairs whose old name still appears somewhere (`present`);
 *  `present` null means the lookup failed, so every pair runs. */
export function pairsToRun<T extends readonly [string, string]>(pairs: readonly T[], present: Set<string> | null): T[] {
  return pairs.filter(([from, to]) => from !== to && (present == null || present.has(from)));
}
