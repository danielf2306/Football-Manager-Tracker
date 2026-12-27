/* ──────────────────────────────────────────────────────────────────────────
   pluginEnrich — complete a match that's already in the app (usually from a
   screenshot upload) with what the in-game plugin knows: FM ids, minutes
   and sub timings, players the screenshot missed, empty stats, goals.

   Fill-only: a value the app already has is never overwritten — the user
   may have corrected it by hand. Where both sides have a value and they
   disagree, it's reported as a conflict and left alone.
   ────────────────────────────────────────────────────────────────────── */

export interface ExistingMatchRow {
  id: number;
  fm_match_id: string | null;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  /** Canonical opponent key (same canonicalisation the upload dedupe uses). */
  oppKey: string;
}

export interface MatchCandidate {
  fmMatchId: string | null;
  date: string | null;
  goalsFor: number;
  goalsAgainst: number;
  oppKey: string;
}

/** How a plugin match found the app's copy; 'app_match_id' = FM Match Data's sync named it (AppSync). */
export type FoundBy = 'fm_match_id' | 'date_score_opponent' | 'score_opponent_undated' | 'app_match_id';

/**
 * The app's copy of an incoming match, if any:
 *   1. same FM match id;
 *   2. same date + score + opponent (the upload pipeline's dedupe key);
 *   3. an undated app match with the same score + opponent — only when
 *      exactly one fits, so two 1-0s against the same club never merge.
 */
export function findExistingMatch(c: MatchCandidate, rows: ExistingMatchRow[]): { id: number; by: FoundBy } | null {
  if (c.fmMatchId) {
    const hit = rows.find((r) => r.fm_match_id === c.fmMatchId);
    if (hit) return { id: hit.id, by: 'fm_match_id' };
  }
  const sameResult = rows.filter((r) =>
    // Linked to a different FM match → not this one. A candidate without an
    // FM id (a report screen) can still be the match the plugin recorded.
    (!r.fm_match_id || !c.fmMatchId)
    && Number(r.goals_for) === c.goalsFor && Number(r.goals_against) === c.goalsAgainst && r.oppKey === c.oppKey);
  if (c.date) {
    const dated = sameResult.find((r) => r.match_date === c.date);
    if (dated) return { id: dated.id, by: 'date_score_opponent' };
  }
  const undated = sameResult.filter((r) => !r.match_date);
  if (undated.length === 1) return { id: undated[0].id, by: 'score_opponent_undated' };
  // A candidate FM gave no date (a report read without its fixture date) is
  // the ONE match of the save against that club with that score — two such
  // matches are no answer. It used to be stored as a new match on the real
  // world's date (Ironi Tiberias 4-2 on 3 Dec beside the 12 Dec one).
  if (!c.date) {
    const any = rows.filter((r) => (!r.fm_match_id || !c.fmMatchId)
      && Number(r.goals_for) === c.goalsFor && Number(r.goals_against) === c.goalsAgainst && (r.oppKey === c.oppKey || sameClubLoosely(r.oppKey, c.oppKey)));
    if (any.length === 1) return { id: any[0].id, by: 'score_opponent_undated' };
  }
  // One club, two spellings: the whistle names FM's full name ("Sport Club Ikhud
  // Qalansawe"), the report the short one ("Ikhud Qalansawe"). Same day, same
  // score and one name inside the other is the same match — a club plays once a day.
  if (c.date) {
    const loose = rows.filter((r) => (!r.fm_match_id || !c.fmMatchId) && r.match_date === c.date
      && Number(r.goals_for) === c.goalsFor && Number(r.goals_against) === c.goalsAgainst
      && sameClubLoosely(r.oppKey, c.oppKey, { sameDayAndScore: true }));
    if (loose.length === 1) return { id: loose[0].id, by: 'date_score_opponent' };
  }
  return null;
}

/**
 * Where a match FM Match Data read from the SAVE FILE goes when
 * findExistingMatch found nothing: a club plays once a day, so another match
 * of this save on that day is this one (another spelling of the opponent) —
 * completed when its score agrees, left alone when it doesn't. Only a day
 * the save has no match on is a new match; an undated one is never added.
 */
export type SaveMatchPlace = { kind: 'existing'; id: number } | { kind: 'skip'; reason: string } | { kind: 'new' };

export function placeSaveMatch(c: MatchCandidate, rows: ExistingMatchRow[]): SaveMatchPlace {
  if (!c.date) return { kind: 'skip', reason: 'no date' };
  const sameDay = rows.filter((r) => r.match_date === c.date);
  if (sameDay.length === 0) return { kind: 'new' };
  const agree = sameDay.filter((r) => Number(r.goals_for) === c.goalsFor && Number(r.goals_against) === c.goalsAgainst
    && !(r.fm_match_id && c.fmMatchId && r.fm_match_id !== c.fmMatchId));
  if (sameDay.length === 1 && agree.length === 1) return { kind: 'existing', id: agree[0].id };
  const s = sameDay[0];
  return { kind: 'skip', reason: sameDay.length > 1
    ? `the app has ${sameDay.length} matches on ${c.date}`
    : `the app has ${s.goals_for}-${s.goals_against} on ${c.date}, the save ${c.goalsFor}-${c.goalsAgainst}` };
}

/**
 * Copies a save-file read made (FM Match Data 0.29.0, before placeSaveMatch):
 * a match with no FM id and no rating, created on or after `since`, on a day
 * this save has exactly one other match with the same score — folded into
 * that one. A copy whose day holds another score, or two others, is left.
 */
export interface SaveCopyRow extends TwinMatchRow { created_at: string | null; rated: number }

export function saveCopyPlan(rows: SaveCopyRow[], since: string): Array<{ keep: number; drop: number }> {
  const out: Array<{ keep: number; drop: number }> = [];
  const dropped = new Set<number>();
  for (const copy of [...rows].sort((a, b) => b.id - a.id)) {
    if (copy.fm_match_id || !copy.match_date || Number(copy.rated) > 0) continue;
    if (!copy.created_at || String(copy.created_at).slice(0, 10) < since) continue;
    const sameDay = rows.filter((r) => r.id !== copy.id && !dropped.has(r.id) && r.save_id === copy.save_id && r.match_date === copy.match_date);
    if (sameDay.length !== 1) continue;
    const keep = sameDay[0];
    if (Number(keep.goals_for) !== Number(copy.goals_for) || Number(keep.goals_against) !== Number(copy.goals_against)) continue;
    out.push({ keep: keep.id, drop: copy.id });
    dropped.add(copy.id);
  }
  return out;
}

/**
 * "Ikhud Qalansawe" / "Sport Club Ikhud Qalansawe": every word of the shorter
 * name is in the longer (two words at least, or one of 6+ letters). FM Match
 * Data's MatchMerge.LooselySameClub.
 */
export function sameClubLoosely(
  a: string | null | undefined,
  b: string | null | undefined,
  opts: { sameDayAndScore?: boolean } = {},
): boolean {
  const words = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’`]/g, '').split(/[^a-z0-9]+/).filter((w) => w && w !== 'fc' && w !== 'sc');
  const x = words(a);
  const y = words(b);
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  // A lone short word ("Haifa") is too weak on its own: it is in several
  // clubs' names. On the same day with the same score, in one save, it is
  // enough ("Riga" / "Riga FC"): a club plays once a day.
  const minLone = opts.sameDayAndScore ? 3 : 6;
  if (short.length === 0 || (short.length === 1 && short[0].length < minLone)) return false;
  return short.every((w) => long.includes(w));
}

/**
 * FM27's final whistle names a club by its FULL name ("Hapoel Hadera Givat
 * Olga Shulem Schwarz"), every other screen by the short one ("Hapoel
 * Hadera"). A recorded match's opponent becomes the ONE name the save
 * already uses for that club (its matches, next fixtures, tables) that is
 * shorter and loosely the same; with none, or two, it stays as sent.
 */
export function shortOpponentName(name: string, known: string[], ourClub?: string | null): string {
  const n = (name ?? '').trim();
  if (!n) return name;
  const words = (s: string) => s.trim().split(/\s+/).length;
  const cands = [...new Set(known.map((k) => (k ?? '').trim()).filter(Boolean))]
    .filter((k) => k !== n && words(k) < words(n) && sameClubLoosely(k, n) && !(ourClub && sameClubLoosely(k, ourClub)));
  return cands.length === 1 ? cands[0] : name;
}

export interface TwinMatchRow {
  id: number;
  save_id: number;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  opponent: string;
  fm_match_id: string | null;
}

/**
 * Copies of one match made before the loose lookup above: the plugin's match
 * (with an FM id) and a second one a later report screen created under the
 * opponent's shorter name (no FM id) — same save, day and score. Each copy is
 * paired with the one recorded match it can be; anything ambiguous is left.
 */
export function reportTwinPlan(rows: TwinMatchRow[]): Array<{ keep: number; drop: number }> {
  const out: Array<{ keep: number; drop: number }> = [];
  for (const twin of rows) {
    if (twin.fm_match_id || !twin.match_date) continue;
    const keep = rows.filter((r) => r.id !== twin.id && r.fm_match_id && r.save_id === twin.save_id
      && r.match_date === twin.match_date && Number(r.goals_for) === Number(twin.goals_for)
      && Number(r.goals_against) === Number(twin.goals_against)
      && sameClubLoosely(r.opponent, twin.opponent, { sameDayAndScore: true }));
    if (keep.length === 1) out.push({ keep: keep[0].id, drop: twin.id });
  }
  return out;
}

/** "O. Glazer" / "Glazer" / "GLÁZER" → "glazer". */
export function normPlayerName(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/^\s*\p{L}\.\s+/u, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const lastToken = (s: string) => {
  const parts = normPlayerName(s).split(' ');
  return parts[parts.length - 1] ?? '';
};

export interface IncomingPlayer { name: string; fmId: number | null; fullName?: string | null }
export interface ExistingPlayerRow { playerId: number; name: string; fmId: number | null; fullName?: string | null }

/**
 * Whether two names of one surname can be one man by their first names:
 * either names no first name ("Mohamed"), or one of the first names agrees
 * — in full, or as an initial ("D. Mohamed" / "Dixon Mohamed"). "Dixon
 * Mohamed" and "Ali Mohamed" are two people: a Transfer History move of
 * Dixon's was put on Ali by the unique-surname step.
 */
export function firstNamesAgree(a: string, b: string): boolean {
  const firsts = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, -1);
  const x = firsts(a), y = firsts(b);
  if (x.length === 0 || y.length === 0) return true;
  return x.some((u) => y.some((v) => u === v || ((u.length === 1 || v.length === 1) && u[0] === v[0])));
}

/**
 * Pairs each incoming player (by index) with a player row already on the
 * match: FM id first, then the normalised name, then a surname that only
 * one remaining row shares. Each row is used at most once.
 */
export function pairPlayers(incoming: IncomingPlayer[], rows: ExistingPlayerRow[]): Map<number, number> {
  const out = new Map<number, number>();
  const used = new Set<number>();
  const take = (i: number, playerId: number) => { out.set(i, playerId); used.add(playerId); };

  incoming.forEach((p, i) => {
    if (p.fmId == null) return;
    const r = rows.find((x) => x.fmId === p.fmId && !used.has(x.playerId));
    if (r) take(i, r.playerId);
  });
  incoming.forEach((p, i) => {
    if (out.has(i)) return;
    const n = normPlayerName(p.name);
    const r = rows.find((x) => !used.has(x.playerId) && normPlayerName(x.name) === n && (x.fmId == null || p.fmId == null || x.fmId === p.fmId));
    if (r) take(i, r.playerId);
  });
  incoming.forEach((p, i) => {
    if (out.has(i)) return;
    const t = lastToken(p.name);
    if (t.length < 3) return;
    const cands = rows.filter((x) => !used.has(x.playerId) && lastToken(x.name) === t && (x.fmId == null || p.fmId == null || x.fmId === p.fmId));
    // One namesake left — but another first name is another man.
    if (cands.length === 1 && firstNamesAgree(p.fullName || p.name, cands[0].fullName || cands[0].name)) take(i, cands[0].playerId);
  });
  return out;
}

/**
 * What pairPlayers leaves unpaired only because the FM ids differ: on ONE
 * match, a name that appears once among the incoming players and once among
 * the unpaired rows is the same person — the app's player just carries
 * another FM id (players are global by name, so a namesake from another
 * save can own it). Without this the back-fill adds him a second time.
 */
export function pairSameNameLeftovers(incoming: IncomingPlayer[], rows: ExistingPlayerRow[], pairs: Map<number, number>): Map<number, number> {
  const out = new Map<number, number>();
  const used = new Set(pairs.values());
  const names = incoming.map((p) => normPlayerName(p.name));
  incoming.forEach((p, i) => {
    if (pairs.has(i) || names.filter((n) => n === names[i]).length !== 1) return;
    const cands = rows.filter((r) => !used.has(r.playerId) && normPlayerName(r.name) === names[i]);
    if (cands.length !== 1) return;
    out.set(i, cands[0].playerId);
    used.add(cands[0].playerId);
  });
  return out;
}

export interface FieldConflict { field: string; existing: unknown; incoming: unknown }

const isEmpty = (v: unknown) => v == null || v === '' || v === 0 || v === '0';

const asNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
};

function sameValue(a: unknown, b: unknown): boolean {
  const na = asNumber(a), nb = asNumber(b);
  if (na != null && nb != null) return Math.abs(na - nb) < 0.011;
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

/**
 * Which of `fields` to write: incoming values land where the app has
 * nothing (null / empty / 0); differing non-empty values are conflicts.
 */
export function fillPlan(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  fields: readonly string[],
): { updates: Record<string, unknown>; conflicts: FieldConflict[] } {
  const updates: Record<string, unknown> = {};
  const conflicts: FieldConflict[] = [];
  for (const f of fields) {
    const inc = incoming[f];
    if (isEmpty(inc)) continue;
    const ex = existing[f];
    if (isEmpty(ex)) updates[f] = inc;
    else if (!sameValue(ex, inc)) conflicts.push({ field: f, existing: ex, incoming: inc });
  }
  return { updates, conflicts };
}

/** Match columns the plugin may fill on an existing match. */
export const ENRICHABLE_MATCH_FIELDS = [
  'match_date', 'venue', 'stadium', 'opponent_manager', 'opponent_formation',
  'possession', 'xg', 'oppda', 'shot_conversion', 'shots_on_target', 'total_shots',
  'penalties_won', 'penalties_scored', 'corners', 'fouls', 'crosses_completed', 'crosses_total',
  'clear_cut_chances', 'pass_accuracy', 'woodwork', 'final_third_passes', 'offsides',
] as const;

/** Per-player columns filled the same way (minutes are written outright —
 *  only the plugin ever has them). */
export const ENRICHABLE_PLAYER_FIELDS = ['goals', 'assists', 'rating', 'yellow_cards', 'red_cards'] as const;

export interface EnrichSummary {
  matchId: number;
  foundBy: FoundBy;
  matchFieldsFilled: string[];
  playersUpdated: number;
  playersAdded: string[];
  fmIdsLinked: number;
  minutesAdded: number;
  goalsAdded: number;
  /** Their scorers added (match_opposition_goals) — the match had none. */
  oppositionGoalsAdded?: number;
  /** Assisters filled on goals the app already had without one. */
  assistsAdded?: number;
  /** Substitutions made in a break moved back to the save's 45' / 90' (src/breakChanges.ts). */
  breakChangesFixed?: number;
  conflicts: Array<FieldConflict & { player?: string }>;
}

/** The plugin extras that get their own words (saveMatchExtras in server.ts). */
const NAMED_FIELDS = new Set(['fm_team_stats', 'event_stats', 'goal_types', 'fm_opposition_players', 'fm_potm', 'extra_time', 'pens_for']);
const fields = (s: EnrichSummary) => s.matchFieldsFilled.filter((f) => !NAMED_FIELDS.has(f));

/** One-line summary for the push / inbox ("minutes for 16 · 2 players added"). */
export function describeEnrichment(s: EnrichSummary): string {
  const parts = [
    s.minutesAdded > 0 && `minutes for ${s.minutesAdded}`,
    s.playersAdded.length > 0 && `${s.playersAdded.length} player${s.playersAdded.length === 1 ? '' : 's'} added`,
    // fm_team_stats is both teams' whole FM stats block — say so, it's what
    // tells the user a report (or its Advanced Stats tab) landed.
    s.matchFieldsFilled.includes('fm_team_stats') && 'match stats added',
    s.matchFieldsFilled.includes('fm_potm') && 'player of the match',
    s.matchFieldsFilled.includes('fm_opposition_players') && 'their ratings',
    s.matchFieldsFilled.includes('event_stats') && 'player match stats',
    s.matchFieldsFilled.includes('goal_types') && 'goal types',
    s.matchFieldsFilled.includes('extra_time') && 'after extra time',
    s.matchFieldsFilled.includes('pens_for') && 'penalty shootout',
    fields(s).length > 0 && `${fields(s).length} stat${fields(s).length === 1 ? '' : 's'} filled`,
    s.goalsAdded > 0 && `${s.goalsAdded} goal event${s.goalsAdded === 1 ? '' : 's'}`,
    (s.oppositionGoalsAdded ?? 0) > 0 && `${s.oppositionGoalsAdded} opposition goal${s.oppositionGoalsAdded === 1 ? '' : 's'}`,
    (s.assistsAdded ?? 0) > 0 && `${s.assistsAdded} assist${s.assistsAdded === 1 ? '' : 's'} filled`,
    (s.breakChangesFixed ?? 0) > 0 && `${s.breakChangesFixed} change${s.breakChangesFixed === 1 ? '' : 's'} at the break put right`,
    s.conflicts.length > 0 && `${s.conflicts.length} difference${s.conflicts.length === 1 ? '' : 's'} left as they were`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Already complete — nothing to add.';
}
