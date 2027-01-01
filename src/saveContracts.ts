/**
 * Players' contracts as FM Match Data reads them from the save (0.40.0, `Core/Save/SaveContracts`):
 * start, end and the weekly wage in pounds (FM holds money in £; the shown wage is a year of it in the
 * save's currency, cut to three figures — `€727K p/a`, `€1.45M p/a`). Kept per save in app_config
 * `save_contracts:<saveId>`; shown on the player's profile; a renewal / a contract entering its last
 * six months is pushed (category `contract`).
 */

export interface SaveContractRow {
  fmId: number;
  /** "2026-06-08". */
  start: string | null;
  /** "2029-05-31". */
  end: string;
  /** Weekly wage in £, as the save holds it. */
  weeklyPounds: number | null;
  /** The wage as FM shows it ("€1.45M p/a"). */
  wage: string | null;
}

export interface SaveContracts {
  /** The game date of the read. */
  date: string | null;
  rows: SaveContractRow[];
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeSaveContracts(raw: unknown): SaveContracts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = typeof r.date === 'string' && YMD.test(r.date) ? r.date : null;
  const rows: SaveContractRow[] = [];
  const seen = new Set<number>();
  for (const x of Array.isArray(r.rows) ? r.rows.slice(0, 200) : []) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const fmId = Number(o.fmId);
    const end = typeof o.end === 'string' && YMD.test(o.end) ? o.end : null;
    if (!Number.isInteger(fmId) || fmId <= 0 || !end || seen.has(fmId)) continue;
    seen.add(fmId);
    const start = typeof o.start === 'string' && YMD.test(o.start) ? o.start : null;
    const w = Number(o.weeklyPounds);
    const weeklyPounds = Number.isFinite(w) && w > 0 && w < 10_000_000 ? Math.round(w) : null;
    const wage = typeof o.wage === 'string' && o.wage.trim() ? o.wage.trim().slice(0, 40) : null;
    rows.push({ fmId, start, end, weeklyPounds, wage });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => a.fmId - b.fmId);
  return { date, rows };
}

function days(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/** A contract in its last six months on `today`. */
export function contractExpiringSoon(end: string | null | undefined, today: string | null | undefined): boolean {
  if (!end || !today || !YMD.test(end) || !YMD.test(today)) return false;
  const d = days(today, end);
  return d >= 0 && d <= 183;
}

/** What a new read changed against the stored one: renewals (a later end) and contracts newly in their last six months. */
export function contractChanges(prev: SaveContracts | null, next: SaveContracts): { renewed: SaveContractRow[]; expiring: SaveContractRow[] } {
  const before = new Map((prev?.rows ?? []).map((r) => [r.fmId, r]));
  const renewed: SaveContractRow[] = [];
  const expiring: SaveContractRow[] = [];
  for (const r of next.rows) {
    const old = before.get(r.fmId);
    if (old && r.end > old.end) { renewed.push(r); continue; }
    const soonNow = contractExpiringSoon(r.end, next.date);
    const soonBefore = old ? contractExpiringSoon(old.end, prev?.date ?? null) : false;
    // A first read pushes nothing: every player's contract would be "new".
    if (prev && soonNow && !soonBefore) expiring.push(r);
  }
  return { renewed, expiring };
}

/** "31 May 2029". */
export function contractDate(d: string | null | undefined): string | null {
  if (!d || !YMD.test(d)) return null;
  const [y, m, day] = d.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${day} ${mon} ${y}`;
}

export function contractMessages(saveId: number, changes: { renewed: SaveContractRow[]; expiring: SaveContractRow[] },
  nameOf: (fmId: number) => string | null, teamColor: string | null) {
  const msg = (eventKey: string, title: string, body: string, playerName: string | null) =>
    ({ eventKey, category: 'contract' as const, title, body, data: { saveId: String(saveId), ...(playerName ? { playerName } : {}) }, teamColor: teamColor ?? undefined });
  const out: ReturnType<typeof msg>[] = [];
  const named = (rows: SaveContractRow[]) => rows.map((r) => ({ r, name: nameOf(r.fmId) })).filter((x) => x.name);
  const renewed = named(changes.renewed);
  if (renewed.length > 0 && renewed.length <= 3) {
    for (const { r, name } of renewed) out.push(msg(`contract-renewed:${saveId}:${r.fmId}:${r.end}`, `✍️ ${name} signs a new contract`,
      `Until ${contractDate(r.end)}${r.wage ? ` · ${r.wage}` : ''}.`, name));
  } else if (renewed.length > 3) {
    out.push(msg(`contracts-renewed:${saveId}:${renewed.map((x) => `${x.r.fmId}-${x.r.end}`).join('|')}`, `✍️ ${renewed.length} new contracts`,
      `${renewed.slice(0, 3).map((x) => x.name).join(', ')} +${renewed.length - 3}.`, null));
  }
  const expiring = named(changes.expiring);
  if (expiring.length > 0) {
    const names = expiring.map((x) => x.name!);
    out.push(msg(`contracts-expiring:${saveId}:${expiring.map((x) => `${x.r.fmId}-${x.r.end}`).join('|')}`,
      expiring.length === 1 ? `⏳ ${names[0]}'s contract ends soon` : `⏳ ${expiring.length} contracts end within six months`,
      expiring.length === 1 ? `Ends ${contractDate(expiring[0].r.end)}.` : `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}.`,
      expiring.length === 1 ? names[0] : null));
  }
  return out;
}
