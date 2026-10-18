/* ──────────────────────────────────────────────────────────────────────────
   playerMatchStats — every per-player number FM shows on a match report,
   kept on the player's match row as JSON (match_player_stats.fm_stats,
   keyed by FM's own property names: { "PassesCompleted": 54, … }).

   The infrastructure doesn't need to know FM's stat names in advance: the
   report parser (src/pluginScreens.ts) collects every numeric `row/<Key>`
   a player row binds beyond the ones the app already has columns for
   (rating, goals, assists, cards). Whatever tab is on screen when the
   report is sent — the plugin sends after the match, or the dump key on a
   player-stats tab — adds its numbers, fill-only. Labels come from the key
   (PassesCompleted → "Passes completed") until a key earns a nicer one.
   Pure; used by server.ts and the match sheet.
   ────────────────────────────────────────────────────────────────────── */

export type PlayerStatLine = Record<string, number>;

const KEY_RE = /^[A-Z][A-Za-z0-9]{1,48}$/;
const MAX_KEYS = 80;

/** FM property names with numeric values only; null when nothing is left. */
export function sanitizePlayerStats(raw: unknown): PlayerStatLine | null {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: PlayerStatLine = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_KEYS) break;
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!KEY_RE.test(k) || !Number.isFinite(n) || Math.abs(n) > 1_000_000) continue;
    out[k] = Math.round(n * 100) / 100;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Fill-only: what's stored stays, incoming adds the keys it lacks. */
export function mergePlayerStats(existing: unknown, incoming: unknown): { merged: PlayerStatLine | null; added: number } {
  const a = sanitizePlayerStats(existing);
  const b = sanitizePlayerStats(incoming);
  if (!b) return { merged: a, added: 0 };
  const merged: PlayerStatLine = { ...(a ?? {}) };
  let added = 0;
  for (const [k, v] of Object.entries(b)) {
    if (merged[k] == null) { merged[k] = v; added++; }
  }
  return { merged, added };
}

/** Nicer names for keys we've seen; anything else is split from CamelCase. */
const LABELS: Record<string, string> = {
  DistanceRan: 'Distance (km)',
  PassCompletionPercentage: 'Pass %',
  ExpectedGoals: 'xG',
  ExpectedAssists: 'xA',
};

export function playerStatLabel(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The keys we know, in the order a player's line shows them. */
const ORDER = ['ExpectedGoals', 'ExpectedAssists', 'PassCompletionPercentage', 'DistanceRan'];

/** A match's stat keys: the known ones in ORDER, then the keys most players have. */
export function playerStatColumns(lines: Array<PlayerStatLine | null>): string[] {
  const freq = new Map<string, number>();
  for (const l of lines) for (const k of Object.keys(l ?? {})) freq.set(k, (freq.get(k) ?? 0) + 1);
  const rank = (k: string) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
  return [...freq.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k);
}

/** One stat as the player's row in the match sheet shows it ("xG 0.12", "Pass 81%", "12.2 km"). */
export function formatPlayerStat(key: string, v: number): string {
  switch (key) {
    case 'ExpectedGoals': return `xG ${v.toFixed(2)}`;
    case 'ExpectedAssists': return `xA ${v.toFixed(2)}`;
    case 'PassCompletionPercentage': return `Pass ${Math.round(v)}%`;
    case 'DistanceRan': return `${v.toFixed(1)} km`;
    default: return `${playerStatLabel(key)} ${v}`;
  }
}
