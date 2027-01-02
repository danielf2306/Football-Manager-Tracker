/**
 * Fixes made in FM Match Data's in-game Tracker, carried to the app by the
 * two-way sync (FM Match Data 0.32.0, Core/Sync/TrackerFixes.cs): a player
 * merge, a match edited or deleted, a Hall of Fame entry added / changed /
 * removed, a player's details. FMTrackerBridge sends them inside a
 * /api/plugin/matches batch ({ source: "tracker", fixes: [...] }); each is
 * applied once (table tracker_fixes) and handed back in /api/plugin/export
 * (`fixes`), so the Tracker knows which ones the app took.
 *
 * Pure: the shapes, their validation and how a fix finds its match.
 */
import { sameClubLoosely } from './pluginEnrich';
import { normalizeClubKey } from './clubNames';

export type FixKind = 'merge' | 'match.edit' | 'match.delete' | 'hof.save' | 'hof.delete' | 'player.save';
export const FIX_KINDS: readonly FixKind[] = ['merge', 'match.edit', 'match.delete', 'hof.save', 'hof.delete', 'player.save'];

/** How the match looked when the Tracker changed it — to find the app's copy without its id. */
export interface FixMatchRef {
  appId?: number;
  fmMatchId?: string;
  date?: string;
  opponent?: string;
  goalsFor?: number;
  goalsAgainst?: number;
}

export interface TrackerFix {
  id: string;
  kind: FixKind;
  // merge
  keep?: string;
  merge?: string;
  // match.edit / match.delete
  match?: FixMatchRef;
  /** match.edit: only the fields the Tracker's form sent. */
  set?: { opponent?: string; competition?: string | null; date?: string | null; venue?: string; stadium?: string | null; goalsFor?: number; goalsAgainst?: number };
  // hof.save / hof.delete
  hofAppId?: number;
  trackerRef?: string;
  club?: string;
  category?: string;
  player?: string | null;
  value?: string | null;
  detail?: string | null;
  shirt?: number | null;
  // player.save
  name?: string;
  fmId?: number;
  birthDate?: string | null;
  position?: string | null;
  nation?: string | null;
}

const str = (v: unknown, max = 200): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
};
const strOrNull = (v: unknown, max = 200): string | null | undefined => (v === null ? null : v === undefined ? undefined : str(v, max) ?? null);
const int = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= lo && n <= hi ? n : undefined;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: unknown): string | undefined => {
  const s = str(v, 30);
  return s && DAY.test(s.slice(0, 10)) ? s.slice(0, 10) : undefined;
};

function matchRef(v: any): FixMatchRef | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const ref: FixMatchRef = {
    appId: int(v.appId, 1, 2 ** 31),
    fmMatchId: str(v.fmMatchId, 40),
    date: day(v.date),
    opponent: str(v.opponent),
    goalsFor: int(v.goalsFor, 0, 99),
    goalsAgainst: int(v.goalsAgainst, 0, 99),
  };
  const byScore = ref.date && ref.opponent && ref.goalsFor != null && ref.goalsAgainst != null;
  return ref.appId || ref.fmMatchId || byScore ? ref : undefined;
}

/** One fix as sent, checked — null when it can't be applied (unknown kind, missing fields). */
export function normalizeTrackerFix(raw: any): TrackerFix | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = str(raw.id, 80);
  const kind = raw.kind as FixKind;
  if (!id || !FIX_KINDS.includes(kind)) return null;
  switch (kind) {
    case 'merge': {
      const keep = str(raw.keep); const merge = str(raw.merge);
      return keep && merge && keep !== merge ? { id, kind, keep, merge } : null;
    }
    case 'match.delete':
    case 'match.edit': {
      const match = matchRef(raw.match);
      if (!match) return null;
      if (kind === 'match.delete') return { id, kind, match };
      const s = raw.set && typeof raw.set === 'object' ? raw.set : {};
      const set: TrackerFix['set'] = {};
      if ('opponent' in s && str(s.opponent)) set.opponent = str(s.opponent);
      if ('competition' in s) set.competition = strOrNull(s.competition) ?? null;
      if ('date' in s) { const d = s.date == null || s.date === '' ? null : day(s.date); if (d !== undefined) set.date = d; }
      if ('venue' in s && ['home', 'away', 'neutral'].includes(String(s.venue))) set.venue = String(s.venue);
      if ('stadium' in s) set.stadium = strOrNull(s.stadium) ?? null;
      if (int(s.goalsFor, 0, 40) != null) set.goalsFor = int(s.goalsFor, 0, 40);
      if (int(s.goalsAgainst, 0, 40) != null) set.goalsAgainst = int(s.goalsAgainst, 0, 40);
      return Object.keys(set).length > 0 ? { id, kind, match, set } : null;
    }
    case 'hof.save': {
      const club = str(raw.club); const category = str(raw.category, 80);
      const player = strOrNull(raw.player) ?? null; const value = strOrNull(raw.value) ?? null;
      if (!club || !category || (!player && !value)) return null;
      return {
        id, kind, club, category, player, value,
        detail: strOrNull(raw.detail, 500) ?? null,
        shirt: raw.shirt == null ? null : int(raw.shirt, 0, 99) ?? null,
        hofAppId: int(raw.hofAppId, 1, 2 ** 31),
        trackerRef: str(raw.trackerRef, 80),
      };
    }
    case 'hof.delete': {
      const hofAppId = int(raw.hofAppId, 1, 2 ** 31); const trackerRef = str(raw.trackerRef, 80);
      return hofAppId || trackerRef ? { id, kind, hofAppId, trackerRef } : null;
    }
    case 'player.save': {
      const name = str(raw.name);
      if (!name) return null;
      return {
        id, kind, name,
        fmId: int(raw.fmId, 1, 2 ** 31),
        birthDate: raw.birthDate == null ? null : day(raw.birthDate) ?? null,
        position: strOrNull(raw.position, 10) ?? null,
        shirt: raw.shirt == null ? null : int(raw.shirt, 1, 99) ?? null,
        nation: strOrNull(raw.nation, 80) ?? null,
      };
    }
  }
  return null;
}

export interface FixMatchRow {
  id: number;
  fm_match_id?: string | number | null;
  match_date?: string | null;
  opponent?: string | null;
  goals_for?: number | null;
  goals_against?: number | null;
}

const sameOpponent = (a: string | null | undefined, b: string | null | undefined) =>
  normalizeClubKey(a ?? '') === normalizeClubKey(b ?? '') || sameClubLoosely(a, b);

/**
 * The app's copy of the match a fix names, among the save's matches: its app id,
 * else FM's match id, else the one match of that day with that score and club.
 * Two candidates (or none) → null — a fix never guesses.
 */
export function findFixMatch(rows: FixMatchRow[], ref: FixMatchRef): FixMatchRow | null {
  if (ref.appId) {
    const hit = rows.find((r) => Number(r.id) === ref.appId);
    if (hit) return hit;
  }
  if (ref.fmMatchId) {
    const hit = rows.filter((r) => r.fm_match_id != null && String(r.fm_match_id) === ref.fmMatchId);
    if (hit.length === 1) return hit[0];
  }
  if (!ref.date || !ref.opponent || ref.goalsFor == null || ref.goalsAgainst == null) return null;
  const hits = rows.filter((r) => String(r.match_date ?? '').slice(0, 10) === ref.date
    && Number(r.goals_for) === ref.goalsFor && Number(r.goals_against) === ref.goalsAgainst
    && sameOpponent(r.opponent, ref.opponent));
  return hits.length === 1 ? hits[0] : null;
}

/** "Brazão" / "brazao" — the key two spellings of one name share. */
export function fixNameKey(name: string | null | undefined): string {
  return (name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A player row by name: the exact name first, else the ONE row whose name keys the same. */
export function findPlayerByName<T extends { id: number; name: string }>(rows: T[], name: string): T | null {
  const exact = rows.find((r) => r.name === name);
  if (exact) return exact;
  const key = fixNameKey(name);
  const hits = rows.filter((r) => fixNameKey(r.name) === key);
  return hits.length === 1 ? hits[0] : null;
}

/** What one applied fix reports: done, or settled with nothing to do (the target isn't in the app). */
export interface FixOutcome {
  id: string;
  kind: FixKind;
  status: 'done' | 'gone' | 'rejected';
  note: string;
  /** hof.save: the app's entry ("app-hof-12"), so the Tracker can take its id. */
  appRef?: string;
}

/** The plugin screen's line for a batch of fixes. */
export function trackerFixesSummary(outcomes: FixOutcome[]): string {
  const done = outcomes.filter((o) => o.status === 'done');
  const label: Record<FixKind, [string, string]> = {
    merge: ['player merge', 'player merges'],
    'match.edit': ['match edit', 'match edits'],
    'match.delete': ['match deleted', 'matches deleted'],
    'hof.save': ['Hall of Fame entry', 'Hall of Fame entries'],
    'hof.delete': ['Hall of Fame removal', 'Hall of Fame removals'],
    'player.save': ["player's details", "players' details"],
  };
  const parts: string[] = [];
  for (const k of FIX_KINDS) {
    const n = done.filter((o) => o.kind === k).length;
    if (n > 0) parts.push(`${n} ${label[k][n === 1 ? 0 : 1]}`);
  }
  const gone = outcomes.length - done.length;
  if (parts.length === 0) return gone > 0 ? `Nothing to change (${gone} already settled)` : 'Nothing to change';
  return parts.join(' · ') + (gone > 0 ? ` · ${gone} already settled` : '');
}

/**
 * The Tracker's squad of a save (FM Match Data 0.32.0, `history.squads`, its reads merged — FM
 * binds only the rows on screen), in the shape of a squad screen read (`Squad`,
 * src/pluginScreens.ts), so the app takes it through `importSquadScreen`. Rows with no FM id or
 * name are dropped; null when none is left.
 */
export function normalizeTrackerSquad(raw: any): { kind: 'squad'; team?: string; players: Array<{ fmId: number; name: string; fullName: string | null; shirtNumber: number | null; positions: string[]; fmPositions: string | null }> } | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.players)) return null;
  const seen = new Set<number>();
  const players = [];
  for (const p of raw.players.slice(0, 120)) {
    const fmId = int(p?.fmId, 1, 2 ** 31);
    const name = str(p?.name);
    if (!fmId || !name || seen.has(fmId)) continue;
    seen.add(fmId);
    players.push({
      fmId, name,
      fullName: str(p.fullName) ?? null,
      shirtNumber: int(p.shirtNumber ?? p.shirt, 1, 99) ?? null,
      positions: Array.isArray(p.positions) ? p.positions.map((x: unknown) => str(x, 8)).filter((x: string | undefined): x is string => !!x).slice(0, 8) : [],
      fmPositions: str(p.fmPositions, 80) ?? null,
    });
  }
  if (players.length === 0) return null;
  const team = str(raw.team);
  return { kind: 'squad', ...(team ? { team } : {}), players };
}

/**
 * Our league's table worked out from the save by FM Match Data (0.35.0, `SaveLeague`), in the
 * shape of a table screen read (`LeagueTable`, src/pluginScreens.ts), so the app takes it through
 * `importTableScreen`. Rows missing a club or a number are dropped; null under 4 rows.
 */
export function normalizeSaveTable(raw: any, minRows = 4): { table: { kind: 'league_table'; competition: string | null; stage: null; rows: Array<{ position: number; team: string; played: number; won: number | null; drawn: number | null; lost: number | null; goalsFor: number; goalsAgainst: number; goalDifference: number; points: number }> }; date: string | null } | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rows)) return null;
  const rows = [];
  const seen = new Set<string>();
  for (const r of raw.rows.slice(0, 40)) {
    const team = str(r?.team);
    const position = int(r?.position, 1, 40);
    const played = int(r?.played, 0, 100);
    const goalsFor = int(r?.goalsFor, 0, 500);
    const goalsAgainst = int(r?.goalsAgainst, 0, 500);
    const points = int(r?.points, -100, 400);
    if (!team || position == null || played == null || goalsFor == null || goalsAgainst == null || points == null) continue;
    if (/^club #\d+$/i.test(team) || seen.has(team.toLowerCase())) continue;
    seen.add(team.toLowerCase());
    rows.push({
      position, team, played,
      won: int(r.won, 0, 100) ?? null, drawn: int(r.drawn, 0, 100) ?? null, lost: int(r.lost, 0, 100) ?? null,
      goalsFor, goalsAgainst, goalDifference: goalsFor - goalsAgainst, points,
    });
  }
  if (rows.length < minRows) return null;
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  return { table: { kind: 'league_table', competition: str(raw.competition) ?? null, stage: null, rows }, date };
}

/**
 * FM Match Data 0.38.0: a cup worked out from the save — `{ round }` (a knockout round,
 * as a knockout screen read) or `{ group }` (one cup group's table) plus the game date.
 * Unnamed clubs ("club #N") make the whole round / group unusable.
 */
export function normalizeSaveCup(raw: any): {
  round?: { kind: 'knockout'; competition: string | null; stage: string | null; ties: Array<{ home: string; away: string; homeScore: number | null; awayScore: number | null; aggregateHome: number | null; aggregateAway: number | null; decidedOnPenalties: boolean; winner: 'home' | 'away' | null }> };
  group?: { kind: 'league_table'; competition: string | null; stage: null; group: string; rows: NonNullable<ReturnType<typeof normalizeSaveTable>>['table']['rows'] };
  date: string | null;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const date = typeof raw.date === 'string' && DAY.test(raw.date) ? raw.date : null;
  const score = (v: unknown) => int(v, 0, 99) ?? null;
  const unnamed = (t: string) => /^club #\d+$/i.test(t);
  if (raw.round && typeof raw.round === 'object' && Array.isArray(raw.round.ties)) {
    const ties = [];
    for (const t of raw.round.ties.slice(0, 64)) {
      const home = str(t?.home, 120), away = str(t?.away, 120);
      if (!home || !away || unnamed(home) || unnamed(away)) return null;
      ties.push({
        home, away, homeScore: score(t.homeScore), awayScore: score(t.awayScore),
        aggregateHome: score(t.aggregateHome), aggregateAway: score(t.aggregateAway),
        decidedOnPenalties: t.decidedOnPenalties === true,
        winner: t.winner === 'home' || t.winner === 'away' ? t.winner : null,
      });
    }
    if (ties.length === 0) return null;
    return { round: { kind: 'knockout', competition: str(raw.round.competition) ?? null, stage: str(raw.round.stage) ?? null, ties }, date };
  }
  if (raw.group && typeof raw.group === 'object' && Array.isArray(raw.group.rows)) {
    if (raw.group.rows.some((r: any) => typeof r?.team === 'string' && unnamed(r.team.trim()))) return null;
    const t = normalizeSaveTable({ ...raw.group, rows: raw.group.rows }, 3);
    const label = str(raw.group.group, 40);
    if (!t || !label) return null;
    return { group: { ...t.table, group: label }, date };
  }
  return null;
}

/** FM Match Data 0.38.0: the league's top scorers worked out from the save. */
export interface SaveScorers { competition: string | null; date: string | null; games: number; rows: Array<{ name: string; fmId: number; club: string; goals: number; penalties: number; assists: number }> }

export function normalizeSaveScorers(raw: any): SaveScorers | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rows)) return null;
  const rows = [];
  for (const r of raw.rows.slice(0, 60)) {
    const name = str(r?.name, 120), club = str(r?.club, 120);
    const goals = int(r?.goals, 0, 200);
    if (!name || !club || goals == null || /^club #\d+$/i.test(club)) continue;
    rows.push({ name, fmId: int(r.fmId, 0, 2_000_000_000) ?? 0, club, goals, penalties: int(r.penalties, 0, 200) ?? 0, assists: int(r.assists, 0, 200) ?? 0 });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name));
  return {
    competition: str(raw.competition) ?? null,
    date: typeof raw.date === 'string' && DAY.test(raw.date) ? raw.date : null,
    games: int(raw.games, 0, 2000) ?? 0,
    rows,
  };
}

/** A fixture already stored for the season (upcoming_fixtures). */
export interface StoredUpcoming { match_date: string; opponent: string; competition: string | null; kickoff: string | null }

/**
 * FM Match Data 0.37.3: the club's next matches worked out from the save (fix_man) —
 * `{ gameDate, fixtures: [{ date, opponent, venue, competition? }] }` — as a schedule
 * read (importScheduleScreen). The save names no kick-off and not always the competition:
 * a fixture already stored for that day against that club keeps its own.
 */
export function normalizeSaveSchedule(raw: any, stored: StoredUpcoming[] = []): { kind: 'schedule'; gameDate: string | null; fixtures: Array<{ date: string; opponent: string; venue: 'home' | 'away' | 'neutral'; competition: string | null; kickoff: string | null; played: false; result: null }> } | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.fixtures)) return null;
  const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const gameDate = day(raw.gameDate);
  const fixtures = [];
  for (const f of raw.fixtures.slice(0, 20)) {
    const date = day(f?.date);
    const opponent = str(f?.opponent);
    if (!date || !opponent || /^club #\d+$/i.test(opponent)) continue;
    if (gameDate && date < gameDate) continue;
    const venue = f?.venue === 'away' ? 'away' : f?.venue === 'neutral' ? 'neutral' : 'home';
    const had = stored.find((s) => s.match_date === date && normalizeClubKey(s.opponent) === normalizeClubKey(opponent));
    fixtures.push({ date, opponent, venue, competition: str(f?.competition) ?? had?.competition ?? null, kickoff: had?.kickoff ?? null, played: false as const, result: null });
  }
  fixtures.sort((a, b) => a.date.localeCompare(b.date));
  return fixtures.length ? { kind: 'schedule', gameDate, fixtures } : null;
}

/** One player's details as FM Match Data read them from the save (0.37.4). */
export interface SavePlayerDetails { fmId: number; birthDate: string | null; fullName: string | null; nation: string | null; retiredSince?: string | null }

/** `{ players: [{ fmId, birthDate, fullName, nation }] }` from the save → clean rows (bad ones dropped). */
export function normalizeSavePlayers(raw: any): SavePlayerDetails[] {
  if (!Array.isArray(raw)) return [];
  const out: SavePlayerDetails[] = [];
  const seen = new Set<number>();
  for (const r of raw.slice(0, 400)) {
    const fmId = int(r?.fmId, 1, 2_147_483_647);
    if (fmId == null || seen.has(fmId)) continue;
    const bd = typeof r?.birthDate === 'string' && /^(19[4-9]\d|20[0-2]\d)-\d{2}-\d{2}$/.test(r.birthDate) ? r.birthDate : null;
    // FM Match Data 0.43.0: a former player who took a non-playing contract (retired) since this day.
    const retiredSince = typeof r?.retiredSince === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(r.retiredSince) ? r.retiredSince : null;
    const row: SavePlayerDetails = { fmId, birthDate: bd, fullName: str(r?.fullName, 120) ?? null, nation: str(r?.nation, 60) ?? null, ...(retiredSince ? { retiredSince } : {}) };
    if (!row.birthDate && !row.fullName && !row.nation && !retiredSince) continue;
    seen.add(fmId);
    out.push(row);
  }
  return out;
}

/** What a stored players row lacks that the save gives — fill-only (null = nothing to set).
 *  A retirement the save names marks the row retired (0.43.0) — never takes the mark off. */
export function savePlayerFill(stored: { birth_date: string | null; full_name: string | null; nation: string | null; retired?: number | null }, got: SavePlayerDetails): Record<string, string | number> | null {
  const set: Record<string, string | number> = {};
  if (got.retiredSince && Number(stored.retired ?? 0) !== 1) set.retired = 1;
  if (!stored.birth_date?.trim() && got.birthDate) set.birth_date = got.birthDate;
  if (!stored.full_name?.trim() && got.fullName) set.full_name = got.fullName;
  if (!stored.nation?.trim() && got.nation) set.nation = got.nation;
  return Object.keys(set).length ? set : null;
}
