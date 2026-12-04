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
// FM27's Player Stats screen has six tabs of numbers — a keeper or a full
// match can carry well over 80. Keep in step with AppSync.AppStatKeysMax (C#).
const MAX_KEYS = 300;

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
export const GROUPS: Array<{ group: string; defs: Def[] }> = [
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

// ── over a season (player profile, Stats leaders) ──────────────────────

/** Below this many minutes a per-90 figure is noise (as minutesStats). */
const MIN_MINUTES = 90;
const rate = (n: number, minutes: number) => (minutes >= MIN_MINUTES ? (n / minutes) * 90 : null);

/** One key's season total, and the minutes of the matches that carried it
 *  — per 90 divides by those, never by minutes of matches without it. */
export interface KeyTotal { total: number; minutes: number; matches: number }
export type StatTotals = Record<string, KeyTotal>;

export interface StatsRow { minutes_played?: number | null; fm_stats?: unknown }

/** Adds up each key over the rows that have it. */
export function statTotals(rows: StatsRow[]): { totals: StatTotals; matches: number; minutes: number } {
  const totals: StatTotals = {};
  let matches = 0;
  let minutes = 0;
  for (const r of rows) {
    const line = sanitizePlayerStats(r.fm_stats);
    if (!line) continue;
    matches++;
    const m = r.minutes_played != null && Number.isFinite(Number(r.minutes_played)) ? Math.max(0, Number(r.minutes_played)) : 0;
    minutes += m;
    for (const [k, v] of Object.entries(line)) {
      const t = totals[k] ?? { total: 0, minutes: 0, matches: 0 };
      t.total += v;
      t.minutes += m;
      t.matches++;
      totals[k] = t;
    }
  }
  return { totals, matches, minutes };
}

/** Percentages and FM's own per-match rates don't add up. */
const NOT_SUMMED = new Set(['PassCompletionPercentage', 'SavesPercentage']);

export interface SeasonStatItem { key: string; label: string; total: string; per90: string | null }
export interface SeasonStatGroup { group: string; items: SeasonStatItem[] }
export interface SeasonPlayerStats { matches: number; minutes: number; groups: SeasonStatGroup[] }

/**
 * A player's season (or career) from his matches' FM numbers: each stat's
 * total and its rate per 90 — over the minutes of the matches that carry
 * it — in the same groups as the match sheet. A made / attempted pair
 * shows "made/attempted · %" from the totals, not an average of match
 * percentages. Null when no match has FM numbers.
 */
export function seasonPlayerStats(rows: StatsRow[]): SeasonPlayerStats | null {
  const { totals, matches, minutes } = statTotals(rows);
  if (matches === 0) return null;
  const fmt1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const groups: SeasonStatGroup[] = [];
  for (const { group, defs } of GROUPS) {
    const items: SeasonStatItem[] = [];
    let any = false;
    for (const d of defs) {
      if (d.made && d.tried) {
        const m = totals[d.made];
        const t = totals[d.tried];
        if (!m && !t) continue;
        const made = m?.total ?? 0;
        const tried = t?.total ?? 0;
        if (made > 0 || tried > 0) any = true;
        const r = m ? rate(made, m.minutes) : null;
        items.push({ key: d.made, label: d.label, total: tried > 0 ? `${fmt1(made)}/${fmt1(tried)}${pctOf(made, tried)}` : fmt1(made), per90: r != null ? r.toFixed(2) : null });
      } else if (d.key) {
        if (NOT_SUMMED.has(d.key)) continue;
        const k = totals[d.key];
        if (!k) continue;
        if (k.total > 0) any = true;
        const r = rate(k.total, k.minutes);
        const isXg = d.key === 'ExpectedGoals' || d.key === 'ExpectedAssists';
        const isKm = d.key === 'DistanceRan';
        items.push({
          key: d.key,
          label: d.label,
          total: isXg ? k.total.toFixed(2) : isKm ? `${k.total.toFixed(1)} km` : fmt1(k.total),
          per90: r == null ? null : isKm ? `${r.toFixed(1)} km` : r.toFixed(2),
        });
      }
    }
    if (any) groups.push({ group, items });
  }
  return groups.length ? { matches, minutes, groups } : null;
}

// ── Stats tab leaders ──────────────────────────────────────────────────

export interface LeaderMetric { id: string; label: string; key: string; decimals: number; unit?: string }

/** The leader boards the Stats tab offers, by FM key. */
export const LEADER_METRICS: LeaderMetric[] = [
  { id: 'xg', label: 'xG', key: 'ExpectedGoals', decimals: 2 },
  { id: 'sot', label: 'Shots on target', key: 'ShotsOnTarget', decimals: 0 },
  { id: 'ccc', label: 'Clear-cut chances', key: 'ClearCutChances', decimals: 0 },
  { id: 'kp', label: 'Key passes', key: 'KeyPasses', decimals: 0 },
  { id: 'prog', label: 'Progressive passes', key: 'ProgressivePasses', decimals: 0 },
  { id: 'pass', label: 'Passes completed', key: 'PassCompleted', decimals: 0 },
  { id: 'tackles', label: 'Tackles won', key: 'TackleCompleted', decimals: 0 },
  { id: 'won', label: 'Possession won', key: 'PossessionWon', decimals: 0 },
  { id: 'clear', label: 'Clearances', key: 'Clearances', decimals: 0 },
  { id: 'aerial', label: 'Aerial duels won', key: 'AerialDuelsCompleted', decimals: 0 },
  { id: 'dist', label: 'Distance', key: 'DistanceRan', decimals: 1, unit: 'km' },
  { id: 'sprints', label: 'Sprints', key: 'Sprints', decimals: 0 },
  { id: 'saves', label: 'Saves', key: 'TotalSaves', decimals: 0 },
];

export interface PlayerTotals { name: string; totals: StatTotals }
export interface LeaderRow { name: string; total: number; per90: number | null; minutes: number; matches: number }

/**
 * One board: players by their total, or by their rate per 90 (only those
 * with `minMinutes` of matches carrying the stat, so a cameo can't top it).
 * Zeroes are left out.
 */
export function statLeaders(players: PlayerTotals[], key: string, by: 'total' | 'per90', minMinutes = 270, limit = 10): LeaderRow[] {
  const rows = players
    .map((p) => {
      const t = p.totals[key];
      if (!t || t.total <= 0) return null;
      return { name: p.name, total: t.total, per90: rate(t.total, t.minutes), minutes: t.minutes, matches: t.matches };
    })
    .filter((r): r is LeaderRow => r != null);
  const ranked = by === 'per90'
    ? rows.filter((r) => r.per90 != null && r.minutes >= minMinutes).sort((a, b) => (b.per90 as number) - (a.per90 as number) || b.total - a.total)
    : rows.sort((a, b) => b.total - a.total || (b.per90 ?? 0) - (a.per90 ?? 0));
  return ranked.slice(0, limit);
}

// ── two players side by side (Stats tab radar) ─────────────────────────

/** The radar's axes: one number per part of the game. */
export const RADAR_METRICS: LeaderMetric[] = [
  { id: 'xg', label: 'xG', key: 'ExpectedGoals', decimals: 2 },
  { id: 'xa', label: 'xA', key: 'ExpectedAssists', decimals: 2 },
  { id: 'sot', label: 'Shots on target', key: 'ShotsOnTarget', decimals: 1 },
  { id: 'kp', label: 'Key passes', key: 'KeyPasses', decimals: 1 },
  { id: 'prog', label: 'Progressive passes', key: 'ProgressivePasses', decimals: 1 },
  { id: 'tackles', label: 'Tackles won', key: 'TackleCompleted', decimals: 1 },
  { id: 'won', label: 'Possession won', key: 'PossessionWon', decimals: 1 },
  { id: 'aerial', label: 'Aerial duels won', key: 'AerialDuelsCompleted', decimals: 1 },
];

export interface RadarAxis {
  id: string;
  label: string;
  decimals: number;
  /** Per 90; null when the player has too few minutes with this number. */
  a: number | null;
  b: number | null;
  /** 0–100 of the squad's best per 90 (players with `minMinutes`). */
  aPct: number;
  bPct: number;
  /** The squad's best per 90 — the axis's outer ring. */
  best: number;
}

/**
 * Two players' per-90 numbers on the radar's axes, each scaled to the
 * squad's best on that axis — among players with `minMinutes` of matches
 * carrying it (a cameo would set an unreachable ring), and the two players
 * themselves, so nobody pokes past 100. Axes nobody in the squad has a
 * number on are left out.
 */
export function compareRadar(players: PlayerTotals[], a: string, b: string, metrics: LeaderMetric[] = RADAR_METRICS, minMinutes = 270): RadarAxis[] {
  const pa = players.find((p) => p.name === a);
  const pb = players.find((p) => p.name === b);
  const per90 = (p: PlayerTotals | undefined, key: string) => {
    const t = p?.totals[key];
    return t ? rate(t.total, t.minutes) : null;
  };
  const out: RadarAxis[] = [];
  for (const m of metrics) {
    const va = per90(pa, m.key);
    const vb = per90(pb, m.key);
    let best = Math.max(va ?? 0, vb ?? 0);
    for (const p of players) {
      const t = p.totals[m.key];
      if (!t || t.minutes < minMinutes) continue;
      best = Math.max(best, rate(t.total, t.minutes) ?? 0);
    }
    if (best <= 0) continue;
    const pct = (v: number | null) => (v == null ? 0 : Math.round((v / best) * 100));
    out.push({ id: m.id, label: m.label, decimals: m.decimals, a: va, b: vb, aPct: pct(va), bPct: pct(vb), best });
  }
  return out;
}

// ── the whole team over a season ───────────────────────────────────────

export interface TeamStatsRow { match_id: number | string; fm_stats?: unknown }
export interface TeamStatItem { key: string; label: string; total: string; perGame: string }
export interface TeamStatGroup { group: string; items: TeamStatItem[] }
export interface TeamSeasonFmStats { matches: number; groups: TeamStatGroup[] }

/**
 * The squad's FM numbers added up over a season: each stat's total and its
 * average per game — over the matches where some player carries it (FM's
 * Player Stats screen lists our team only, so this is us). A made /
 * attempted pair shows "made/attempted · %" from the totals. Null when no
 * match has FM numbers.
 */
export function teamSeasonFmStats(rows: TeamStatsRow[]): TeamSeasonFmStats | null {
  const total = new Map<string, number>();
  const games = new Map<string, Set<string>>();
  const all = new Set<string>();
  for (const r of rows) {
    const line = sanitizePlayerStats(r.fm_stats);
    if (!line) continue;
    const id = String(r.match_id);
    all.add(id);
    for (const [k, v] of Object.entries(line)) {
      total.set(k, (total.get(k) ?? 0) + v);
      const s = games.get(k) ?? new Set<string>();
      s.add(id);
      games.set(k, s);
    }
  }
  if (all.size === 0) return null;
  const fmt1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const avg = (k: string) => (total.get(k) ?? 0) / (games.get(k)?.size || 1);
  const groups: TeamStatGroup[] = [];
  for (const { group, defs } of GROUPS) {
    const items: TeamStatItem[] = [];
    let any = false;
    for (const d of defs) {
      if (d.made && d.tried) {
        if (!total.has(d.made) && !total.has(d.tried)) continue;
        const made = total.get(d.made) ?? 0;
        const tried = total.get(d.tried) ?? 0;
        if (made > 0 || tried > 0) any = true;
        items.push({
          key: d.made,
          label: d.label,
          total: tried > 0 ? `${fmt1(made)}/${fmt1(tried)}${pctOf(made, tried)}` : fmt1(made),
          perGame: tried > 0 ? `${avg(d.made).toFixed(1)}/${avg(d.tried).toFixed(1)}` : avg(d.made).toFixed(1),
        });
      } else if (d.key) {
        if (NOT_SUMMED.has(d.key) || !total.has(d.key)) continue;
        const t = total.get(d.key) as number;
        if (t > 0) any = true;
        const isXg = d.key === 'ExpectedGoals' || d.key === 'ExpectedAssists';
        const isKm = d.key === 'DistanceRan';
        items.push({
          key: d.key,
          label: d.label,
          total: isXg ? t.toFixed(2) : isKm ? `${t.toFixed(1)} km` : fmt1(t),
          perGame: isXg ? avg(d.key).toFixed(2) : isKm ? `${avg(d.key).toFixed(1)} km` : avg(d.key).toFixed(1),
        });
      }
    }
    if (any) groups.push({ group, items });
  }
  return groups.length ? { matches: all.size, groups } : null;
}
