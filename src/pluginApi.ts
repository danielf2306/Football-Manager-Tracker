import { sanitizeTeamStats, type MatchTeamStats } from './matchTeamStats';
import { sanitizePlayerStats, type PlayerStatLine } from './playerMatchStats';
import crypto from 'crypto';
import { gameVersionOf } from './gameVersion';
import { decodeMatchEvents, type MatchEvent } from './matchEventStats';
import { decidedFromPayload } from './matchDecided';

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

export const PLUGIN_KINDS = ['matches', 'knockout_bracket', 'league_table', 'squad', 'transfers', 'player_stats', 'player_profile', 'images', 'injuries', 'tracker_fixes', 'discovery', 'raw'] as const;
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
        // Every player the plugin sends was on the pitch (see the
        // pipeline's unused-sub filter).
        played: true,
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

export interface SaveRow { id: number; name: string; is_archived?: number | boolean | null; game_version?: string | null }

/** Resolves the plugin's `save` config (an id or a name) to a save. With no
 *  value, an install with exactly one live save uses that one — or, when the
 *  plugin says which FM it runs in (`game`, "FM27"), the one live save of
 *  that version, so an FM26 and an FM27 install can each find their own. */
export function resolvePluginSave<T extends SaveRow>(saves: T[], wanted: unknown, game?: string | null): T | null {
  const live = saves.filter((s) => !s.is_archived);
  if (wanted === undefined || wanted === null || wanted === '') {
    if (live.length === 1) return live[0];
    const sameGame = game ? live.filter((s) => gameVersionOf(s) === game) : [];
    return sameGame.length === 1 ? sameGame[0] : null;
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

// ── FM identity & minutes ──────────────────────────────────────────────
// The plugin knows things a screenshot never could: FM's own id for the
// match and for every player, and when each player came on / went off.
// These ride alongside the match (kept OUT of the object handed to the
// upload pipeline) and are written after it has saved the match.

export interface PluginPlayerExtra {
  name: string;
  fmId: number | null;
  minutesPlayed: number | null;
  subOnMinute: number | null;
  subOffMinute: number | null;
  started: boolean | null;
  /** FM's other per-player numbers from a match report (match_player_stats.fm_stats). */
  fmStats: PlayerStatLine | null;
  /** Card minutes from the report's Player Stats screen. */
  yellowCardMinute: number | null;
  redCardMinute: number | null;
  /** The full name FM's link carries ("Nevot Ratner" behind "N. Ratner"). */
  fullName?: string | null;
}

export interface PluginMatchExtras {
  fmMatchId: string | null;
  players: PluginPlayerExtra[];
  /** FM commentary events worth a push (injuries, first goal for the club,
   *  scoring against a former club) — our players only, keyed by FM id. */
  events: Array<{ kind: string; minute: number | null; fmId: number }>;
  /** Both teams' stats from an FM match report (matches.fm_team_stats). */
  teamStats: MatchTeamStats | null;
  /** The match-level facts no column had: FM's player of the match, the
   *  weather (report) and the attendance (recorded at the whistle). */
  info: MatchInfo;
  /** Their players as the report rates them (matches.fm_opposition_players). */
  oppositionPlayers: OppositionPlayer[];
  /** Every commentary event recorded at the whistle (src/matchEventStats.ts). */
  matchEvents: MatchEvent[];
}

export interface MatchInfo {
  weather: string | null;
  attendance: number | null;
  potm: string | null;
  potmRating: number | null;
  /** Settled beyond 90' (src/matchDecided.ts): extra time played, the shootout ours first. */
  extraTime?: boolean | null;
  pensFor?: number | null;
  pensAgainst?: number | null;
}

export interface OppositionPlayer {
  name: string;
  full_name: string | null;
  shirt: number | null;
  rating: number | null;
  goals: number;
  assists: number;
  red: boolean;
  sub: boolean;
}

/** Their players from a match payload's fm_opposition_players — sane values only. */
export function sanitizeOppositionPlayers(raw: unknown): OppositionPlayer[] {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  return v
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && !!toStr((p as any).name, 80))
    .slice(0, 40)
    .map((p) => {
      const rating = toNum(p.rating);
      const shirt = toInt(p.shirt);
      return {
        name: toStr(p.name, 80)!,
        full_name: toStr(p.full_name, 120) ?? null,
        shirt: shirt != null && shirt >= 0 && shirt < 1000 ? shirt : null,
        rating: rating != null && rating > 0 && rating <= 10 ? Math.round(rating * 100) / 100 : null,
        goals: Math.max(0, Math.min(20, toInt(p.goals) ?? 0)),
        assists: Math.max(0, Math.min(20, toInt(p.assists) ?? 0)),
        red: p.red === true,
        sub: p.sub === true,
      };
    });
}

export function pluginMatchExtras(raw: unknown): PluginMatchExtras {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const idRaw = r.fm_match_id;
  const fmMatchId = (typeof idRaw === 'number' && Number.isFinite(idRaw) && idRaw > 0) || (typeof idRaw === 'string' && /^\d+$/.test(idRaw.trim()))
    ? String(idRaw).trim()
    : null;
  const players = (Array.isArray(r.players) ? r.players : [])
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && !!toStr((p as any).name))
    .slice(0, 40)
    .map((p) => {
      const fmId = toInt(p.fm_id);
      return {
        name: toStr(p.name)!,
        fmId: fmId && fmId > 0 ? fmId : null,
        minutesPlayed: toInt(p.minutes_played) ?? null,
        subOnMinute: toInt(p.sub_on_minute) ?? null,
        subOffMinute: toInt(p.sub_off_minute) ?? null,
        started: typeof p.started === 'boolean' ? p.started : null,
        fmStats: sanitizePlayerStats(p.fm_stats),
        yellowCardMinute: toInt(p.yellow_card_minute) ?? null,
        redCardMinute: toInt(p.red_card_minute) ?? null,
        ...(toStr(p.full_name, 120) ? { fullName: toStr(p.full_name, 120) } : {}),
      };
    });
  const events = (Array.isArray(r.fm_events) ? r.fm_events : [])
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    .slice(0, 50)
    .map((e) => ({ kind: toStr(e.kind, 80) ?? '', minute: toInt(e.minute) ?? null, fmId: toInt(e.fm_id) ?? 0 }))
    .filter((e) => /^Event\w+$/.test(e.kind) && e.fmId > 0);
  const info = (r.fm_info && typeof r.fm_info === 'object' ? r.fm_info : {}) as Record<string, unknown>;
  const attendance = toInt(r.attendance ?? info.attendance);
  const potmRating = toNum(info.potm_rating);
  return {
    fmMatchId, players, events, teamStats: sanitizeTeamStats(r.fm_team_stats),
    info: {
      weather: toStr(info.weather, 60) ?? null,
      attendance: attendance != null && attendance > 0 && attendance < 500_000 ? attendance : null,
      potm: toStr(info.potm, 80) ?? null,
      potmRating: potmRating != null && potmRating > 0 && potmRating <= 10 ? Math.round(potmRating * 100) / 100 : null,
      ...decidedFromPayload(r),
    },
    oppositionPlayers: sanitizeOppositionPlayers(r.fm_opposition_players),
    matchEvents: decodeMatchEvents(r.match_events),
  };
}

/**
 * Renames players we already know by FM id to the name the app stores for
 * them, in the players list and the goal events, and returns a resolution
 * for each so the pipeline's similar-name prompt skips them. A known FM id
 * is a certain match — no reason to ask the user "is this Khalaili?".
 */
export function applyFmIdentity(
  match: Record<string, unknown>,
  extras: PluginMatchExtras,
  knownNameByFmId: Map<number, string>,
): Record<string, string> {
  const rename = new Map<string, string>();
  for (const p of extras.players) {
    if (p.fmId == null) continue;
    const known = knownNameByFmId.get(p.fmId);
    if (known) rename.set(p.name, known);
  }
  return renamePlayers(match, extras, rename);
}

/**
 * Names the user already tied to a player — a remembered "don't ask
 * again" answer, or a name the unify tool folded away ("Brazão" →
 * "Pedro Brazão") — applied like a known FM id: the match lands on him,
 * and no similar-name prompt asks again. Needed where a report carries no
 * FM ids at all (FM27's), and before a back-fill pairs players by name.
 */
export function applyNameAliases(
  match: Record<string, unknown>,
  extras: PluginMatchExtras,
  aliases: Map<string, string>,
): Record<string, string> {
  const rename = new Map<string, string>();
  for (const p of [...((match.players as any[]) ?? []), ...extras.players]) {
    const to = aliases.get(p?.name);
    if (to && to !== p.name && !to.startsWith('Create new')) rename.set(p.name, to);
  }
  return renamePlayers(match, extras, rename);
}

const foldName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().replace(/\s+/g, ' ');
const lastWord = (s: string) => foldName(s).split(' ').pop() ?? '';

/**
 * A player FM names without an FM id — FM27's report rows give initial +
 * surname ("N. Ratner" → "Ratner") — who isn't in the save under that
 * name: he's the save's player with the full name FM's link carries
 * ("Nevot Ratner"), or else the one save player with that surname. Two
 * such players is no answer — the similar-name prompt still asks.
 */
export function applySaveNames(
  match: Record<string, unknown>,
  extras: PluginMatchExtras,
  savePlayers: Array<{ name: string; full_name?: string | null }>,
  /** Any save's players sharing a surname with a name to resolve — the
   *  full name FM's link carries is enough to find him across saves
   *  (players are global), the bare surname is not. */
  otherPlayers: Array<{ name: string; full_name?: string | null }> = [],
): Record<string, string> {
  const exact = new Set(savePlayers.map((p) => foldName(p.name)));
  const rename = new Map<string, string>();
  const same = new Set<string>();
  const firstLast = (s: string) => { const w = foldName(s).split(' '); return w.length > 1 ? `${w[0]} ${w[w.length - 1]}` : null; };
  for (const p of extras.players) {
    if (p.fmId != null) continue;
    // Already a player of the save by that very name (his squad row, say)
    // — but the pipeline only knows the ones who've played, so confirm it.
    const own = savePlayers.find((s) => foldName(s.name) === foldName(p.name));
    if (own) {
      if (own.name === p.name) same.add(p.name);
      else rename.set(p.name, own.name); // same name, other case / accents
      continue;
    }
    let to: string | undefined;
    if (p.fullName) {
      const f = foldName(p.fullName);
      const fl = firstLast(p.fullName);
      const same = (s: { name: string; full_name?: string | null }) =>
        [s.name, s.full_name ?? ''].some((n) => n && (foldName(n) === f || (fl != null && firstLast(n) === fl)));
      const byFull = [...new Map([...savePlayers, ...otherPlayers].filter(same).map((s) => [s.name, s])).values()];
      if (byFull.length === 1) to = byFull[0].name;
    }
    if (!to && !foldName(p.name).includes(' ')) {
      const bySurname = savePlayers.filter((s) => lastWord(s.name) === foldName(p.name));
      if (bySurname.length === 1) to = bySurname[0].name;
    }
    if (to && to !== p.name) rename.set(p.name, to);
    // Already his stored name ("Ratner", full name Nevot Ratner) — but not
    // yet played in this save, so the pipeline would still ask: tell it.
    else if (to) same.add(to);
  }
  const resolutions = renamePlayers(match, extras, rename);
  for (const n of same) resolutions[n] = n;
  return resolutions;
}

function renamePlayers(match: Record<string, unknown>, extras: PluginMatchExtras, rename: Map<string, string>): Record<string, string> {
  const resolutions: Record<string, string> = {};
  if (rename.size === 0) return resolutions;

  for (const p of (match.players as any[]) ?? []) {
    const to = rename.get(p.name);
    if (to) p.name = to;
  }
  for (const e of (match.goal_events as any[]) ?? []) {
    if (rename.has(e.player_name)) e.player_name = rename.get(e.player_name);
    if (e.assist_player_name && rename.has(e.assist_player_name)) e.assist_player_name = rename.get(e.assist_player_name);
  }
  for (const p of extras.players) {
    const to = rename.get(p.name);
    if (to) { resolutions[to] = to; p.name = to; }
  }
  mergeSameNamePlayers(match, extras);
  return resolutions;
}

/**
 * A rename can land two rows on one name — the in-game Tracker sent Saba
 * twice ("Saba" with his FM id and 48 numbers, "Sabia" with his full name
 * and nothing else), and "Sabia" became "Saba". Everything downstream keys
 * a player by name, so the empty copy replaced the real one and his numbers
 * never reached the app. One row per name: the first keeps its values and
 * takes what it lacks from the later copies (fill-only).
 */
export function mergeSameNamePlayers(match: Record<string, unknown>, extras: PluginMatchExtras): void {
  const empty = (v: unknown) => v == null || v === '' || v === 0;
  const fold = <T extends Record<string, any>>(list: T[]): T[] => {
    const byName = new Map<string, T>();
    const out: T[] = [];
    for (const p of list) {
      const first = byName.get(p.name);
      if (!first) { byName.set(p.name, p); out.push(p); continue; }
      for (const [k, v] of Object.entries(p)) {
        if (empty(first[k]) && !empty(v)) (first as any)[k] = v;
      }
    }
    return out;
  };
  // The richer copy first, so its values win where both carry one.
  const richness = (p: Record<string, any>) => (p.fm_id ?? p.fmId ? 2 : 0) + (p.fm_stats ?? p.fmStats ? 1 : 0);
  const sameNames = (list: Array<{ name: string }>) => new Set(list.map((p) => p.name)).size !== list.length;
  if (Array.isArray(match.players) && sameNames(match.players as any[])) {
    const list = match.players as any[];
    const firstAt = new Map<string, number>();
    list.forEach((p, i) => { if (!firstAt.has(p.name)) firstAt.set(p.name, i); });
    match.players = fold(list.map((p, i) => ({ p, i, at: firstAt.get(p.name)! }))
      .sort((a, b) => a.at - b.at || richness(b.p) - richness(a.p) || a.i - b.i).map((x) => x.p));
  }
  if (sameNames(extras.players)) {
    const firstAt = new Map<string, number>();
    extras.players.forEach((p, i) => { if (!firstAt.has(p.name)) firstAt.set(p.name, i); });
    extras.players = fold(extras.players.map((p, i) => ({ p, i, at: firstAt.get(p.name)! }))
      .sort((a, b) => a.at - b.at || richness(b.p) - richness(a.p) || a.i - b.i).map((x) => x.p));
  }
}


/** The name a plugin player ended up under after the pipeline applied the
 *  user's name resolutions ("Create new …" keeps the original). */
export function resolvedPlayerName(name: string, resolutions: Record<string, string> | undefined): string {
  const r = resolutions?.[name];
  return r && !r.startsWith('Create new') ? r : name;
}

// ── naming a match's competition from FM's id ─────────────────────────

/** FM27 doesn't name the competition at the whistle — the plugin (0.9.6+)
 *  sends FM's competition id, and the report, when it's opened, the name.
 *  Ids seen with a name, as FM names them (the pipeline maps FM's names
 *  onto the app's): 7864595 is the Toto Cup ("Gvia HaToto Al") — its id on
 *  the Maccabi Haifa 2-2 Ironi Tiberias recording, named by that match's
 *  report. The rest is learnt as matches arrive (app_config). */
export const KNOWN_FM_COMPETITIONS: Record<string, string> = {
  '7864595': 'Gvia HaToto Al',
};

const compId = (v: unknown): string | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
};

/** The id → name pairs a batch teaches: matches carrying both. */
export function learnCompetitionNames(rawMatches: unknown[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of rawMatches) {
    if (!m || typeof m !== 'object') continue;
    const r = m as Record<string, unknown>;
    const id = compId(r.competition_id);
    const name = typeof r.competition === 'string' ? r.competition.trim() : '';
    if (id && name) out[id] = name.slice(0, 120);
  }
  return out;
}

/** Fills an empty competition from its id (in place); returns how many. */
export function nameCompetitionsFromIds(rawMatches: unknown[], names: Record<string, string>): number {
  let filled = 0;
  for (const m of rawMatches) {
    if (!m || typeof m !== 'object') continue;
    const r = m as Record<string, unknown>;
    if (typeof r.competition === 'string' && r.competition.trim()) continue;
    const id = compId(r.competition_id);
    const name = id ? names[id] ?? KNOWN_FM_COMPETITIONS[id] : undefined;
    if (name) { r.competition = name; filled++; }
  }
  return filled;
}

// ── is this match ours? ────────────────────────────────────────────────

/**
 * FM27 can run other clubs' matches through the full match engine, and the
 * recorder hears their whistle too ("we were home vs Bnei Sakhnin" for a
 * match we never played). A match of ours fields players this save already
 * knows by FM id; another club's fields none. Judged only when there's
 * enough to judge by — the save knows 11+ players and the match names 7+
 * by FM id — so a new save, or a match from an old plugin without ids,
 * passes.
 */
export function foreignMatchCheck(raw: unknown, knownFmIds: Set<number>): { foreign: boolean; known: number; checked: number } {
  const players = raw && typeof raw === 'object' && Array.isArray((raw as any).players) ? (raw as any).players as unknown[] : [];
  const ids = [...new Set(players
    .map((p) => (p && typeof p === 'object' ? Number((p as any).fm_id) : NaN))
    .filter((n) => Number.isSafeInteger(n) && n > 0))];
  const known = ids.filter((id) => knownFmIds.has(id)).length;
  const judged = knownFmIds.size >= 11 && ids.length >= 7;
  return { foreign: judged && known / ids.length < 0.3, known, checked: ids.length };
}
