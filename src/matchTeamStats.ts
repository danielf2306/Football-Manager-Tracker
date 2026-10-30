/* ──────────────────────────────────────────────────────────────────────────
   matchTeamStats — both teams' match stats as FM shows them, kept on the
   match as JSON (matches.fm_team_stats = { us: {...}, them: {...} }).

   The scalar columns (xg, possession, total_shots, …) stay ours-only and
   keep feeding every existing screen; this holds the rest — the
   opponent's side, and what FM has that no column does (passes attempted,
   progressive passes, tackles, headers, distance, …).

   Filled by the plugin's match reports (src/pluginScreens.ts): the
   Full-Time Report carries the basics, its Advanced Stats tab the rest, so
   the two merge fill-only — a key already stored is never overwritten.
   Pure; used by server.ts and the match sheet.
   ────────────────────────────────────────────────────────────────────── */

export const TEAM_STAT_KEYS = [
  'possession', 'xg', 'npxg', 'shots', 'shotsOnTarget', 'shotsOffTarget', 'shotsSaved', 'clearCutChances', 'longShots', 'shotsBlocked', 'woodwork',
  'passesCompleted', 'passesAttempted', 'passAccuracy', 'progressivePasses', 'finalThirdPasses', 'ballShare',
  'crossesCompleted', 'crossesAttempted', 'crossAccuracy', 'headersWon', 'headersAttempted', 'tacklesWon', 'tacklesAttempted',
  'corners', 'offsides', 'fouls', 'yellowCards', 'redCards', 'oppda', 'distance', 'averageRating',
] as const;

export type TeamStatKey = typeof TEAM_STAT_KEYS[number];
export type TeamStatLine = Partial<Record<TeamStatKey, number>>;
export interface MatchTeamStats { us: TeamStatLine; them: TeamStatLine }

const DECIMALS: Partial<Record<TeamStatKey, number>> = { xg: 2, npxg: 2, oppda: 2, averageRating: 2 };

function cleanLine(raw: unknown): TeamStatLine {
  const out: TeamStatLine = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of TEAM_STAT_KEYS) {
    const v = Number((raw as Record<string, unknown>)[k]);
    if ((raw as Record<string, unknown>)[k] == null || !Number.isFinite(v) || v < 0 || v > 100_000) continue;
    const d = DECIMALS[k];
    out[k] = d != null ? Math.round(v * 10 ** d) / 10 ** d : Math.round(v * 10) / 10;
  }
  return out;
}

/** Known keys and sane numbers only; null when neither side has anything. */
export function sanitizeTeamStats(raw: unknown): MatchTeamStats | null {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out = { us: cleanLine(r.us), them: cleanLine(r.them) };
  return Object.keys(out.us).length + Object.keys(out.them).length > 0 ? out : null;
}

/** Fill-only merge: what's stored stays; incoming adds the keys it lacks. */
export function mergeTeamStats(existing: unknown, incoming: unknown): { merged: MatchTeamStats | null; added: number } {
  const a = sanitizeTeamStats(existing);
  const b = sanitizeTeamStats(incoming);
  if (!b) return { merged: a, added: 0 };
  const merged: MatchTeamStats = { us: { ...(a?.us ?? {}) }, them: { ...(a?.them ?? {}) } };
  let added = 0;
  for (const side of ['us', 'them'] as const) {
    for (const [k, v] of Object.entries(b[side]) as Array<[TeamStatKey, number]>) {
      if (merged[side][k] == null) { merged[side][k] = v; added++; }
    }
  }
  return { merged, added };
}

// ── for the match sheet ────────────────────────────────────────────────

export interface ComparisonRow {
  key: string;
  label: string;
  us: string;
  them: string;
  /** Our share of the bar, 0–1; null when a bar would mislead. */
  usShare: number | null;
  /** In the always-visible set. */
  headline: boolean;
}

type RowDef = {
  key: string;
  label: string;
  value: (s: TeamStatLine) => number | undefined;
  text: (s: TeamStatLine) => string;
  headline?: boolean;
  noBar?: boolean;
};

const n = (v: number | undefined) => (v == null ? '–' : String(v));
const ofAttempts = (made: TeamStatKey, tried: TeamStatKey, pct?: TeamStatKey) => (s: TeamStatLine) => {
  const m = s[made];
  const t = s[tried];
  if (m == null) return '–';
  if (t == null || t === 0) return pct != null && s[pct] != null ? `${m} · ${s[pct]}%` : n(m);
  // FM's own accuracy when it gave one (it rounds its own way).
  return `${m}/${t} · ${pct != null && s[pct] != null ? s[pct] : Math.round((m / t) * 100)}%`;
};

const ROWS: RowDef[] = [
  { key: 'possession', label: 'Possession', value: (s) => s.possession, text: (s) => (s.possession == null ? '–' : `${s.possession}%`), headline: true },
  { key: 'xg', label: 'xG', value: (s) => s.xg, text: (s) => (s.xg == null ? '–' : s.xg.toFixed(2)), headline: true },
  { key: 'shots', label: 'Shots', value: (s) => s.shots, text: (s) => n(s.shots), headline: true },
  { key: 'shotsOnTarget', label: 'On target', value: (s) => s.shotsOnTarget, text: (s) => n(s.shotsOnTarget), headline: true },
  // FM27's shot map: each side's shots by outcome.
  { key: 'shotsOffTarget', label: 'Off target', value: (s) => s.shotsOffTarget, text: (s) => n(s.shotsOffTarget) },
  { key: 'shotsSaved', label: 'Saved by the keeper', value: (s) => s.shotsSaved, text: (s) => n(s.shotsSaved) },
  { key: 'clearCutChances', label: 'Clear-cut chances', value: (s) => s.clearCutChances, text: (s) => n(s.clearCutChances), headline: true },
  { key: 'passes', label: 'Passes', value: (s) => s.passesCompleted, text: ofAttempts('passesCompleted', 'passesAttempted', 'passAccuracy'), headline: true },
  { key: 'progressivePasses', label: 'Progressive passes', value: (s) => s.progressivePasses, text: (s) => n(s.progressivePasses) },
  { key: 'finalThirdPasses', label: 'Final-third passes', value: (s) => s.finalThirdPasses, text: (s) => n(s.finalThirdPasses) },
  { key: 'crosses', label: 'Crosses', value: (s) => s.crossesCompleted, text: ofAttempts('crossesCompleted', 'crossesAttempted', 'crossAccuracy') },
  { key: 'tackles', label: 'Tackles won', value: (s) => s.tacklesWon, text: ofAttempts('tacklesWon', 'tacklesAttempted') },
  { key: 'headers', label: 'Headers won', value: (s) => s.headersWon, text: ofAttempts('headersWon', 'headersAttempted') },
  { key: 'longShots', label: 'Long shots', value: (s) => s.longShots, text: (s) => n(s.longShots) },
  { key: 'shotsBlocked', label: 'Shots blocked', value: (s) => s.shotsBlocked, text: (s) => n(s.shotsBlocked) },
  { key: 'woodwork', label: 'Woodwork', value: (s) => s.woodwork, text: (s) => n(s.woodwork) },
  { key: 'corners', label: 'Corners', value: (s) => s.corners, text: (s) => n(s.corners), headline: true },
  { key: 'offsides', label: 'Offsides', value: (s) => s.offsides, text: (s) => n(s.offsides) },
  { key: 'fouls', label: 'Fouls', value: (s) => s.fouls, text: (s) => n(s.fouls) },
  { key: 'yellowCards', label: 'Yellow cards', value: (s) => s.yellowCards, text: (s) => n(s.yellowCards) },
  { key: 'redCards', label: 'Red cards', value: (s) => s.redCards, text: (s) => n(s.redCards) },
  // Opposition passes per defensive action: lower = pressing harder, so a
  // share bar would read backwards.
  { key: 'oppda', label: 'OPPDA', value: (s) => s.oppda, text: (s) => (s.oppda == null ? '–' : s.oppda.toFixed(1)), noBar: true },
  { key: 'distance', label: 'Distance (km)', value: (s) => s.distance, text: (s) => n(s.distance) },
  { key: 'averageRating', label: 'Average rating', value: (s) => s.averageRating, text: (s) => (s.averageRating == null ? '–' : s.averageRating.toFixed(2)), noBar: true },
];

/** The rows the match sheet draws: only stats at least one side has. */
export function comparisonRows(stats: MatchTeamStats): ComparisonRow[] {
  const out: ComparisonRow[] = [];
  for (const r of ROWS) {
    const a = r.value(stats.us);
    const b = r.value(stats.them);
    if (a == null && b == null) continue;
    const total = (a ?? 0) + (b ?? 0);
    out.push({
      key: r.key,
      label: r.label,
      us: r.text(stats.us),
      them: r.text(stats.them),
      usShare: r.noBar || total <= 0 || a == null || b == null ? null : (a ?? 0) / total,
      headline: !!r.headline,
    });
  }
  return out;
}

// ── for the season ─────────────────────────────────────────────────────

export interface SeasonTeamStats extends MatchTeamStats {
  /** Matches that carried FM stats — the sample every average is over. */
  matches: number;
}

/** Ratios recomputed from the season's totals, not averaged per match. */
const RATIOS: Array<[TeamStatKey, TeamStatKey, TeamStatKey]> = [
  ['passAccuracy', 'passesCompleted', 'passesAttempted'],
  ['crossAccuracy', 'crossesCompleted', 'crossesAttempted'],
];

function roundAvg(k: TeamStatKey, v: number): number {
  const d = DECIMALS[k] ?? (v >= 100 ? 0 : 1);
  return Math.round(v * 10 ** d) / 10 ** d;
}

/**
 * Per-game averages for both teams over the matches that carry FM stats
 * (each key over the matches that have it). Pass / cross accuracy come
 * from the season's totals. Null when no match has any.
 */
export function seasonTeamStats(matches: Array<{ fm_team_stats?: unknown }>): SeasonTeamStats | null {
  const all = matches.map((m) => sanitizeTeamStats(m.fm_team_stats ?? null)).filter((s): s is MatchTeamStats => s != null);
  if (all.length === 0) return null;
  const out: SeasonTeamStats = { matches: all.length, us: {}, them: {} };
  for (const side of ['us', 'them'] as const) {
    const sum: TeamStatLine = {};
    const count: Partial<Record<TeamStatKey, number>> = {};
    for (const s of all) {
      for (const [k, v] of Object.entries(s[side]) as Array<[TeamStatKey, number]>) {
        sum[k] = (sum[k] ?? 0) + v;
        count[k] = (count[k] ?? 0) + 1;
      }
    }
    for (const k of Object.keys(sum) as TeamStatKey[]) out[side][k] = roundAvg(k, sum[k]! / count[k]!);
    for (const [pct, made, tried] of RATIOS) {
      // "made/tried" must come from the same matches: over the ones that
      // have both halves, with the accuracy from those totals.
      let m = 0;
      let t = 0;
      let games = 0;
      for (const s of all) {
        if (s[side][made] != null && s[side][tried] != null) { m += s[side][made]!; t += s[side][tried]!; games++; }
      }
      if (t > 0) {
        out[side][made] = roundAvg(made, m / games);
        out[side][tried] = roundAvg(tried, t / games);
        out[side][pct] = Math.round((m / t) * 100);
      }
    }
  }
  return out;
}
