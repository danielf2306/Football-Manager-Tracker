import crypto from 'crypto';

/**
 * Pure helpers for the in-game data-collection plugin (FMTrackerBridge, a
 * BepInEx mod for FM26 — see plugin/README.md). The plugin POSTs structured
 * match data straight to /api/plugin/*, authenticated by a bearer token
 * (PLUGIN_TOKEN) instead of the browser's session cookie.
 *
 * The match shape is deliberately the SAME shape `extract_match_stats`
 * returns from Claude, so the server can feed it through the existing
 * /api/upload-stats pipeline (as `cachedMatchesData`) and get the same
 * dedup / name-resolution / stadium / milestone behaviour as a screenshot.
 */

export const PLUGIN_KINDS = ['matches', 'league_table', 'squad', 'transfers', 'discovery', 'raw'] as const;
export type PluginKind = typeof PLUGIN_KINDS[number];

/** Pulls the token from `Authorization: Bearer …` or `X-Plugin-Token`. */
export function pluginTokenFromHeaders(headers: Record<string, unknown>): string | null {
  const auth = headers['authorization'];
  if (typeof auth === 'string') {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) return m[1].trim();
  }
  const alt = headers['x-plugin-token'];
  if (typeof alt === 'string' && alt.trim()) return alt.trim();
  return null;
}

/** Constant-time compare. Hashing first keeps the buffers equal-length, so
 *  timingSafeEqual never throws on a length mismatch (see auth.ts). */
export function isValidPluginToken(provided: string | null, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const INT_FIELDS = [
  'goals_for', 'goals_against', 'shots_on_target', 'total_shots', 'penalties_won', 'penalties_scored',
  'corners', 'fouls', 'crosses_completed', 'crosses_total', 'clear_cut_chances', 'woodwork',
  'final_third_passes', 'offsides',
] as const;
const NUM_FIELDS = ['possession', 'xg', 'oppda', 'shot_conversion', 'pass_accuracy'] as const;
const STR_FIELDS = ['opponent', 'competition', 'opponent_manager', 'opponent_formation', 'stadium'] as const;

function toInt(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
  return Math.max(0, Math.round(n));
}

function toNum(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
  return n;
}

function toStr(v: unknown, max = 200): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

/** Accepts YYYY-MM-DD or a full ISO timestamp; returns YYYY-MM-DD. */
function toDate(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

export type NormalizeResult =
  | { ok: true; match: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Validates one plugin match and maps it onto the `extract_match_stats`
 * shape. Unknown keys are dropped, so the plugin can only set the fields
 * the screenshot path can set.
 */
export function normalizePluginMatch(raw: unknown): NormalizeResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'match must be an object' };
  const r = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const k of STR_FIELDS) { const v = toStr(r[k]); if (v !== undefined) out[k] = v; }
  for (const k of INT_FIELDS) { const v = toInt(r[k]); if (v !== undefined) out[k] = v; }
  for (const k of NUM_FIELDS) { const v = toNum(r[k]); if (v !== undefined) out[k] = v; }

  if (!out.opponent) return { ok: false, error: 'opponent is required' };
  if (!out.competition) return { ok: false, error: 'competition is required' };
  if (out.goals_for === undefined || out.goals_against === undefined) {
    return { ok: false, error: 'goals_for and goals_against are required' };
  }

  const date = toDate(r.match_date);
  if (date) out.match_date = date;
  const venue = r.venue;
  out.venue = venue === 'home' || venue === 'away' || venue === 'neutral' ? venue : 'home';

  const players = Array.isArray(r.players) ? r.players : [];
  out.players = players
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && !!toStr((p as any).name))
    .slice(0, 40)
    .map((p) => {
      const row: Record<string, unknown> = {
        name: toStr(p.name),
        goals: toInt(p.goals) ?? 0,
        assists: toInt(p.assists) ?? 0,
        yellow_cards: Math.min(1, toInt(p.yellow_cards) ?? 0),
        red_cards: Math.min(1, toInt(p.red_cards) ?? 0),
        rating: toNum(p.rating) ?? 0,
      };
      const pos = toStr(p.position, 20);
      if (pos) row.position = pos;
      return row;
    });

  const events = Array.isArray(r.goal_events) ? r.goal_events : [];
  out.goal_events = events
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !!toStr((e as any).player_name))
    .slice(0, 30)
    .map((e) => ({
      player_name: toStr(e.player_name),
      assist_player_name: toStr(e.assist_player_name) ?? null,
      minute: toInt(e.minute) ?? 0,
      is_own_goal: e.is_own_goal === true,
      is_penalty: e.is_penalty === true,
      is_penalty_missed: e.is_penalty_missed === true,
    }));

  const oppEvents = Array.isArray(r.opposition_goal_events) ? r.opposition_goal_events : [];
  out.opposition_goal_events = oppEvents
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !!toStr((e as any).scorer_name))
    .slice(0, 30)
    .map((e) => ({
      scorer_name: toStr(e.scorer_name),
      minute: toInt(e.minute) ?? 0,
      is_penalty: e.is_penalty === true,
    }));

  // The game reports full data, so default to "advanced" when there is a
  // rated squad — the same rule the OCR prompt applies.
  out.has_advanced_stats = typeof r.has_advanced_stats === 'boolean'
    ? r.has_advanced_stats
    : (out.players as any[]).some((p) => (p.rating as number) > 0);

  return { ok: true, match: out };
}

export interface SeasonRow { id: number; is_ended?: number | boolean | null }

/** The season a plugin upload lands in: the newest season of the save's
 *  current club spell that isn't ended, else the newest one. Expects rows
 *  ordered newest first. */
export function pickActiveSeason<T extends SeasonRow>(seasonsNewestFirst: T[]): T | null {
  if (seasonsNewestFirst.length === 0) return null;
  return seasonsNewestFirst.find((s) => !s.is_ended) ?? seasonsNewestFirst[0];
}

export interface SaveRow { id: number; name: string; is_archived?: number | boolean | null }

/** Resolves the plugin's `save` config (an id or a name) to a save. With no
 *  value, an install with exactly one live save uses that one. */
export function resolvePluginSave<T extends SaveRow>(saves: T[], wanted: unknown): T | null {
  const live = saves.filter((s) => !s.is_archived);
  if (wanted === undefined || wanted === null || wanted === '') {
    return live.length === 1 ? live[0] : null;
  }
  const asNum = typeof wanted === 'number' ? wanted : (/^\d+$/.test(String(wanted).trim()) ? Number(wanted) : NaN);
  if (Number.isFinite(asNum)) {
    const byId = saves.find((s) => s.id === asNum);
    if (byId) return byId;
  }
  const name = String(wanted).trim().toLowerCase();
  return live.find((s) => s.name.trim().toLowerCase() === name)
    ?? saves.find((s) => s.name.trim().toLowerCase() === name)
    ?? null;
}
