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

// ── the full catalogue (FM27's Player Stats screen) ────────────────────

export interface StatItem { key: string; label: string; value: string }
export interface StatGroup { group: string; items: StatItem[] }

type Def = { label: string; made?: string; tried?: string; key?: string; pct?: string; fmt?: (v: number) => string };

const pctOf = (m: number, t: number) => (t > 0 ? ` · ${Math.round((m / t) * 100)}%` : '');

/** Every number the screen shows, grouped the way FM groups its tabs. A
 *  made / attempted pair is one item ("24/31 · 77%"). */
const GROUPS: Array<{ group: string; defs: Def[] }> = [
  { group: 'Attacking', defs: [
    { label: 'xG', key: 'ExpectedGoals', fmt: (v) => v.toFixed(2) },
    { label: 'xA', key: 'ExpectedAssists', fmt: (v) => v.toFixed(2) },
    { label: 'Shots on target', made: 'ShotsOnTarget', tried: 'TotalShots' },
    { label: 'Clear-cut chances', key: 'ClearCutChances' },
    { label: 'Key passes', key: 'KeyPasses' },
    { label: 'Woodwork', key: 'ShotHitWoodwork' },
    { label: 'Free-kick goals', key: 'DirectFreeKickGoals' },
  ] },
  { group: 'Passing', defs: [
    { label: 'Passes', made: 'PassCompleted', tried: 'PassAttempts' },
    { label: 'Short', made: 'ShortPassesCompleted', tried: 'ShortPassesAttempted' },
    { label: 'Medium', made: 'MediumPassesCompleted', tried: 'MediumPassesAttempted' },
    { label: 'Long', made: 'LongPassesCompleted', tried: 'LongPassesAttempted' },
    { label: 'Progressive', key: 'ProgressivePasses' },
    { label: 'Final third (open play)', key: 'OpenPlayFinalThirdPasses' },
    { label: 'Crosses', made: 'CrossesCompleted', tried: 'CrossAttempts' },
    { label: 'Open-play crosses', made: 'OpenPlayCrossesCompleted', tried: 'OpenPlayCrossesAttempted' },
  ] },
  { group: 'Defending', defs: [
    { label: 'Tackles', made: 'TackleCompleted', tried: 'TackleAttempts' },
    { label: 'Key tackles', key: 'KeyTackles' },
    { label: 'Possession won', key: 'PossessionWon' },
    { label: 'Clearances', key: 'Clearances' },
    { label: 'Blocks', key: 'ShotsBlockedDefending' },
    { label: 'Aerial duels', made: 'AerialDuelsCompleted', tried: 'AerialDuelsAttempted' },
    { label: 'Key headers', key: 'KeyHeaders' },
    { label: 'Fouls', key: 'FoulsMade' },
    { label: 'Fouled', key: 'FoulsAgainst' },
    { label: 'Mistakes → goal', key: 'GoalMistakes' },
  ] },
  { group: 'Goalkeeping', defs: [
    { label: 'Saves', key: 'TotalSaves' },
    { label: 'Held', key: 'SavesHeld' },
    { label: 'Parried', key: 'SavesParried' },
    { label: 'Tipped', key: 'SavesTipped' },
    { label: 'Save attempts', key: 'SaveAttempts' },
    { label: 'Save %', key: 'SavesPercentage', fmt: (v) => `${Math.round(v)}%` },
    { label: 'Shots faced', key: 'ShotsFaced' },
    { label: 'Conceded', key: 'Conceded' },
  ] },
  { group: 'Physical', defs: [
    { label: 'Distance', key: 'DistanceRan', fmt: (v) => `${v.toFixed(1)} km` },
    { label: 'Sprints', key: 'Sprints' },
  ] },
  { group: 'Set pieces', defs: [
    { label: 'Corners', key: 'Corners' },
    { label: 'Throw-ins', key: 'ThrowIns' },
    { label: 'Attacking free kicks', key: 'AttackingFreeKicks' },
    { label: 'Defending free kicks', key: 'DefendingFreeKicks' },
  ] },
];

/** The line's numbers in groups. A group appears only when one of its
 *  numbers is above zero (a striker gets no Goalkeeping block); keys the
 *  catalogue doesn't know go to "Other". */
export function playerStatGroups(line: PlayerStatLine): StatGroup[] {
  const used = new Set<string>(['PassCompletionPercentage']);
  const out: StatGroup[] = [];
  for (const { group, defs } of GROUPS) {
    const items: StatItem[] = [];
    let any = false;
    for (const d of defs) {
      if (d.made && d.tried) {
        used.add(d.made); used.add(d.tried);
        const m = line[d.made];
        const t = line[d.tried];
        if (m == null && t == null) continue;
        if ((m ?? 0) > 0 || (t ?? 0) > 0) any = true;
        items.push({ key: d.made, label: d.label, value: t != null ? `${m ?? 0}/${t}${pctOf(m ?? 0, t)}` : String(m) });
      } else if (d.key) {
        used.add(d.key);
        const v = line[d.key];
        if (v == null) continue;
        if (v > 0) any = true;
        items.push({ key: d.key, label: d.label, value: d.fmt ? d.fmt(v) : String(v) });
      }
    }
    if (any) out.push({ group, items });
  }
  const other = Object.keys(line).filter((k) => !used.has(k) && line[k] !== 0);
  if (other.length) out.push({ group: 'Other', items: other.map((k) => ({ key: k, label: playerStatLabel(k), value: String(line[k]) })) });
  return out;
}

/** The handful a player's row shows before it's opened. */
const SUMMARY = ['ExpectedGoals', 'ExpectedAssists', 'TotalShots', 'KeyPasses', 'PassCompletionPercentage', 'TackleCompleted', 'TotalSaves', 'DistanceRan'];

export function playerStatSummary(line: PlayerStatLine): string {
  const parts: string[] = [];
  for (const k of SUMMARY) {
    const v = line[k];
    if (v == null) continue;
    if (k === 'TotalShots') { if (v > 0) parts.push(`${v} shot${v === 1 ? '' : 's'}${line.ShotsOnTarget ? ` (${line.ShotsOnTarget} on target)` : ''}`); continue; }
    if (k === 'KeyPasses') { if (v > 0) parts.push(`${v} key pass${v === 1 ? '' : 'es'}`); continue; }
    if (k === 'TackleCompleted') { if (v > 0) parts.push(`${v} tackle${v === 1 ? '' : 's'}`); continue; }
    if (k === 'TotalSaves') { if (v > 0) parts.push(`${v} save${v === 1 ? '' : 's'}`); continue; }
    parts.push(formatPlayerStat(k, v));
  }
  return parts.join(' · ');
}
