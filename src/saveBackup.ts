// Save backups: the full-backup export, and the import of a single save or a
// whole backup. Kept apart from server.ts so both can run against a test DB.
//
// A full backup is restored ALL OR NOTHING: the payload is validated before
// the first write, then every save and the backup-level records (known
// clubs, stadiums, preferences, the names and aliases the user settled) go in
// under ONE transaction. A failure leaves the target as it was, so a retry
// can't leave a second copy of anything.
//
// Left out on purpose: pictures (player_photos, team_logos, competition_logos,
// competition_trophies, stadium_images — data URLs that would take a backup
// past the import size cap; FM's own are uploaded again by the plugin) and
// the server's own bookkeeping (app_config, plugin_inbox, push_*, tracker_fixes).
import express from 'express';
import type { Db, DbClient } from './db-wrapper';
import { normalizeGameVersion } from './gameVersion';

type Id = number | bigint;
type Row = Record<string, any>;

/** The backup format this server writes, and the newest it reads. A file with
 *  no `version` (older exports) is read as version 1. */
export const BACKUP_VERSION = 1;

/** Tables keyed by a name, holding no ids: what the user settled about a club,
 *  ground, competition or player name. Restored one row per key — a key the
 *  target already has stays as it is there. */
const NAMED_TABLES = [
  { table: 'team_aliases', cols: ['alias', 'canonical'], stamp: 'created_at' },
  { table: 'stadium_aliases', cols: ['alias', 'canonical'], stamp: 'created_at' },
  { table: 'stadium_merge_decisions', cols: ['pair_key', 'name_a', 'name_b'], stamp: 'decided_at' },
  { table: 'team_display_names', cols: ['team_name', 'display_name'], stamp: 'updated_at' },
  { table: 'team_short_names', cols: ['team_name', 'short_name'], stamp: 'updated_at' },
  { table: 'team_home_stadiums', cols: ['team_name', 'stadium_name'], stamp: 'updated_at' },
  { table: 'team_color_overrides', cols: ['team_name', 'primary_hex', 'secondary_hex'], stamp: 'updated_at', optional: ['secondary_hex'] },
  { table: 'opposition_players', cols: ['team_name', 'player_name', 'position', 'note'], stamp: 'created_at', optional: ['position', 'note'] },
  { table: 'competition_meta', cols: ['competition', 'fm_id'], stamp: 'updated_at', optional: ['fm_id'] },
  { table: 'player_name_resolutions', cols: ['ocr_name', 'resolved_name'], stamp: 'updated_at' },
] as const;

/** Every array a full backup may carry. Only `saves` is required — older
 *  backups lack the sections added later, and a missing one restores nothing. */
const FULL_BACKUP_SECTIONS = [
  'saves', 'tenures', 'seasons', 'players', 'matches', 'match_player_stats',
  'match_goals', 'match_opposition_goals', 'season_competitions', 'season_trophies',
  'season_league_qualifications', 'team_season_qualifications',
  'team_historical_placements', 'hall_of_fame', 'player_transfers',
  'league_table_snapshots', 'league_table_entries', 'knockout_brackets',
  'knockout_ties', 'stadiums', 'known_clubs', 'preferences', 'ai_texts',
  'upcoming_fixtures', 'save_rivals', 'player_save_full_names', 'player_injuries',
  'player_fm_aliases', ...NAMED_TABLES.map((t) => t.table), 'team_alternate_stadiums', 'real_h2h',
] as const;

export class BackupValidationError extends Error {}

/** One save as a save file (`type: 'save'`), or null when there is no such save. */
export async function buildSaveBackup(db: DbClient, saveId: number): Promise<Row | null> {
  const save = await db.get('SELECT * FROM saves WHERE id = ?', saveId) as any;
  if (!save) return null;
  const tenures = await db.all('SELECT * FROM tenures WHERE save_id = ?', saveId) as any[];
  const tenureIds = tenures.map((t: any) => t.id);
  const seasons: any[] = tenureIds.length
    ? await db.all(`SELECT * FROM seasons WHERE tenure_id IN (${tenureIds.map(() => '?').join(',')})`, ...tenureIds)
    : [];
  // A season with no spell shows under the save whose current club it names
  // (the app's own rule), so it goes with that save.
  const currentTeam = tenures.find((t: any) => t.id === save.current_tenure_id)?.team_name;
  if (currentTeam) seasons.push(...await db.all('SELECT * FROM seasons WHERE tenure_id IS NULL AND team_name = ?', currentTeam));
  const seasonIds = (seasons as any[]).map((s: any) => s.id);
  let matches: any[] = [], matchPlayerStats: any[] = [], matchGoals: any[] = [],
      matchOppositionGoals: any[] = [],
      seasonComps: any[] = [], seasonTrophies: any[] = [], players: any[] = [],
      seasonLeagueQuals: any[] = [], teamSeasonQuals: any[] = [], upcomingFixtures: any[] = [];
  // A move belongs to its season's save; one naming no season, to the save it names.
  let playerTransfers = await db.all('SELECT * FROM player_transfers WHERE season_id IS NULL AND save_id = ?', saveId) as any[];
  if (seasonIds.length) {
    const ph = seasonIds.map(() => '?').join(',');
    matches = await db.all(`SELECT * FROM matches WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    const matchIds = matches.map((m: any) => m.id);
    if (matchIds.length) {
      const mph = matchIds.map(() => '?').join(',');
      matchPlayerStats = await db.all(`SELECT * FROM match_player_stats WHERE match_id IN (${mph})`, ...matchIds) as any[];
      matchGoals = await db.all(`SELECT * FROM match_goals WHERE match_id IN (${mph})`, ...matchIds) as any[];
      matchOppositionGoals = await db.all(`SELECT * FROM match_opposition_goals WHERE match_id IN (${mph})`, ...matchIds) as any[];
    }
    seasonComps = await db.all(`SELECT * FROM season_competitions WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    seasonTrophies = await db.all(`SELECT * FROM season_trophies WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    seasonLeagueQuals = await db.all(`SELECT * FROM season_league_qualifications WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    teamSeasonQuals = await db.all(`SELECT * FROM team_season_qualifications WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    upcomingFixtures = await db.all(`SELECT * FROM upcoming_fixtures WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    playerTransfers = playerTransfers.concat(await db.all(`SELECT * FROM player_transfers WHERE season_id IN (${ph})`, ...seasonIds) as any[]);
  }
  const saveRivals = await db.all('SELECT * FROM save_rivals WHERE save_id = ?', saveId) as any[];
  const saveFullNames = await db.all('SELECT * FROM player_save_full_names WHERE save_id = ?', saveId) as any[];
  const playerInjuries = await db.all('SELECT * FROM player_injuries WHERE save_id = ?', saveId) as any[];
  // Everyone the save's rows point at — also a scorer / assister with no row
  // of his own, and a squad player who moved or was injured without playing.
  const playerIds = [...new Set([
    ...matchPlayerStats.map((r: any) => r.player_id),
    ...matchGoals.flatMap((r: any) => [r.player_id, r.assist_player_id]),
    ...playerTransfers.map((r: any) => r.player_id),
    ...playerInjuries.map((r: any) => r.player_id),
  ].filter((v) => v != null))];
  for (let i = 0; i < playerIds.length; i += 500) {
    const part = playerIds.slice(i, i + 500);
    players.push(...await db.all(`SELECT * FROM players WHERE id IN (${part.map(() => '?').join(',')})`, ...part));
  }
  let leagueTableSnapshots: any[] = [], leagueTableEntries: any[] = [];
  if (seasonIds.length) {
    const ph = seasonIds.map(() => '?').join(',');
    leagueTableSnapshots = await db.all(`SELECT * FROM league_table_snapshots WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    if (leagueTableSnapshots.length) {
      const snapIds = leagueTableSnapshots.map((s: any) => s.id);
      leagueTableEntries = await db.all(`SELECT * FROM league_table_entries WHERE snapshot_id IN (${snapIds.map(() => '?').join(',')})`, ...snapIds) as any[];
    }
  }
  let teamPlacements: any[] = [];
  let knockoutBrackets: any[] = [], knockoutTies: any[] = [];
  if (seasonIds.length) {
    const ph = seasonIds.map(() => '?').join(',');
    teamPlacements = await db.all(`SELECT * FROM team_historical_placements WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    knockoutBrackets = await db.all(`SELECT * FROM knockout_brackets WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    if (knockoutBrackets.length) {
      const bracketIds = knockoutBrackets.map((b: any) => b.id);
      knockoutTies = await db.all(`SELECT * FROM knockout_ties WHERE bracket_id IN (${bracketIds.map(() => '?').join(',')})`, ...bracketIds) as any[];
    }
  }
  const hofEntries = tenures.length > 0
    ? await db.all(
        `SELECT * FROM hall_of_fame WHERE team_name IN (${tenures.map(() => '?').join(',')})`,
        ...tenures.map((t: any) => t.team_name)
      ) as any[]
    : [];
  let aiTexts: any[] = [];
  if (seasonIds.length) {
    const all = await db.all('SELECT * FROM ai_texts') as any[];
    const idSet = new Set(seasonIds.map(String));
    aiTexts = all.filter((r: any) => {
      const k = String(r.ref_key);
      const sid = k.includes(':') ? k.split(':')[0] : k;
      return idSet.has(sid);
    });
  }
  const data = {
    version: 1, type: 'save', exported_at: new Date().toISOString(),
    save: { name: save.name, game_version: save.game_version, current_tenure_id: save.current_tenure_id },
    tenures, seasons, players, matches, match_player_stats: matchPlayerStats,
    match_goals: matchGoals, match_opposition_goals: matchOppositionGoals,
    season_competitions: seasonComps,
    season_trophies: seasonTrophies, hall_of_fame: hofEntries,
    season_league_qualifications: seasonLeagueQuals, team_season_qualifications: teamSeasonQuals,
    upcoming_fixtures: upcomingFixtures, save_rivals: saveRivals,
    player_save_full_names: saveFullNames, player_injuries: playerInjuries,
    league_table_snapshots: leagueTableSnapshots, league_table_entries: leagueTableEntries,
    team_historical_placements: teamPlacements,
    knockout_brackets: knockoutBrackets, knockout_ties: knockoutTies,
    player_transfers: playerTransfers,
    ai_texts: aiTexts,
  };
  return data;
}

export async function buildFullBackup(db: DbClient): Promise<Row> {
  const [saves, tenures, seasons, players, matches, matchPlayerStats, matchGoals,
         matchOppositionGoals,
         seasonComps, seasonTrophies, seasonLeagueQuals, teamSeasonQuals,
         teamPlacements, hof, playerTransfers, leagueSnapshots, leagueEntries,
         knockoutBrackets, knockoutTies,
         stadiums, knownClubs, preferences, aiTexts,
         upcomingFixtures, saveRivals, saveFullNames, playerInjuries, playerFmAliases,
         teamAlternateStadiums, realH2h, ...named] = await Promise.all([
    db.all('SELECT * FROM saves'),
    db.all('SELECT * FROM tenures'),
    db.all('SELECT * FROM seasons'),
    db.all('SELECT * FROM players'),
    db.all('SELECT * FROM matches'),
    db.all('SELECT * FROM match_player_stats'),
    db.all('SELECT * FROM match_goals'),
    db.all('SELECT * FROM match_opposition_goals'),
    db.all('SELECT * FROM season_competitions'),
    db.all('SELECT * FROM season_trophies'),
    db.all('SELECT * FROM season_league_qualifications'),
    db.all('SELECT * FROM team_season_qualifications'),
    db.all('SELECT * FROM team_historical_placements'),
    db.all('SELECT * FROM hall_of_fame'),
    db.all('SELECT * FROM player_transfers'),
    db.all('SELECT * FROM league_table_snapshots'),
    db.all('SELECT * FROM league_table_entries'),
    db.all('SELECT * FROM knockout_brackets'),
    db.all('SELECT * FROM knockout_ties'),
    db.all('SELECT * FROM stadiums'),
    db.all('SELECT * FROM known_clubs'),
    db.all('SELECT * FROM preferences'),
    db.all('SELECT * FROM ai_texts'),
    db.all('SELECT * FROM upcoming_fixtures'),
    db.all('SELECT * FROM save_rivals'),
    db.all('SELECT * FROM player_save_full_names'),
    db.all('SELECT * FROM player_injuries'),
    db.all('SELECT * FROM player_fm_aliases'),
    db.all('SELECT * FROM team_alternate_stadiums'),
    db.all('SELECT * FROM real_h2h'),
    ...NAMED_TABLES.map((t) => db.all(`SELECT * FROM ${t.table}`)),
  ]);
  return {
    version: BACKUP_VERSION,
    type: 'full-backup',
    exported_at: new Date().toISOString(),
    saves,
    tenures,
    seasons,
    players,
    matches,
    match_player_stats: matchPlayerStats,
    match_goals: matchGoals,
    match_opposition_goals: matchOppositionGoals,
    season_competitions: seasonComps,
    season_trophies: seasonTrophies,
    season_league_qualifications: seasonLeagueQuals,
    team_season_qualifications: teamSeasonQuals,
    team_historical_placements: teamPlacements,
    hall_of_fame: hof,
    player_transfers: playerTransfers,
    league_table_snapshots: leagueSnapshots,
    league_table_entries: leagueEntries,
    knockout_brackets: knockoutBrackets,
    knockout_ties: knockoutTies,
    stadiums,
    known_clubs: knownClubs,
    preferences,
    ai_texts: aiTexts,
    upcoming_fixtures: upcomingFixtures,
    save_rivals: saveRivals,
    player_save_full_names: saveFullNames,
    player_injuries: playerInjuries,
    player_fm_aliases: playerFmAliases,
    team_alternate_stadiums: teamAlternateStadiums,
    real_h2h: realH2h,
    ...Object.fromEntries(NAMED_TABLES.map((t, i) => [t.table, named[i]])),
  };
}

const isId = (v: unknown) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v !== '');
const isText = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/** What a row of each section must carry for its INSERT to be possible (the
 *  NOT NULL columns the importer has no default for, and the ids rows are
 *  linked by). A row pointing at a parent the file doesn't hold is not an
 *  error — it is skipped, as it always was. */
const ROW_RULES: Partial<Record<string, (r: Row) => string | null>> = {
  ...Object.fromEntries(NAMED_TABLES.map((t) => [t.table, (r: Row) => {
    const optional: readonly string[] = 'optional' in t ? t.optional : [];
    const missing = t.cols.find((c) => !optional.includes(c) && !isText(r[c]));
    return missing ? `has no ${missing}` : null;
  }])),
  upcoming_fixtures: (r) => (!isText(r.match_date) ? 'has no match_date' : !isText(r.opponent) ? 'has no opponent' : null),
  save_rivals: (r) => (!isText(r.club_name) && !isText(r.manager_name) ? 'names no club or manager' : null),
  player_save_full_names: (r) => (!isText(r.player_name) ? 'has no player_name' : !isText(r.full_name) ? 'has no full_name' : null),
  player_injuries: (r) => (!isId(r.fm_id) ? 'has no fm_id' : !isText(r.name) ? 'has no name' : !isText(r.description) ? 'has no description' : null),
  player_fm_aliases: (r) => (!isId(r.fm_id) ? 'has no fm_id' : null),
  team_alternate_stadiums: (r) => (!isText(r.team_name) ? 'has no team_name' : !isText(r.stadium_name) ? 'has no stadium_name' : null),
  real_h2h: (r) => (!isText(r.team_name) ? 'has no team_name' : !isText(r.opponent) ? 'has no opponent' : null),
  saves: (r) => (!isId(r.id) ? 'has no id' : !isText(r.name) ? 'has no name' : null),
  tenures: (r) => (!isId(r.id) ? 'has no id' : !isText(r.team_name) ? 'has no team_name' : null),
  seasons: (r) => (!isId(r.id) ? 'has no id' : !isText(r.name) ? 'has no name' : null),
  players: (r) => (!isId(r.id) ? 'has no id' : !isText(r.name) ? 'has no name' : null),
  matches: (r) => (!isId(r.id) ? 'has no id' : !isText(r.opponent) ? 'has no opponent' : !isText(r.competition) ? 'has no competition' : null),
  season_competitions: (r) => (!isText(r.competition) ? 'has no competition' : null),
  season_trophies: (r) => (!isText(r.competition) ? 'has no competition' : !isText(r.result) ? 'has no result' : null),
  season_league_qualifications: (r) =>
    (!Number.isInteger(Number(r.position)) || r.position == null ? 'has no position' : !isText(r.competition) ? 'has no competition' : null),
  team_season_qualifications: (r) => (!isText(r.team_name) ? 'has no team_name' : !isText(r.competition) ? 'has no competition' : null),
  hall_of_fame: (r) => (!isText(r.team_name) ? 'has no team_name' : !isText(r.category) ? 'has no category' : null),
  stadiums: (r) => (!isText(r.name) ? 'has no name' : null),
  known_clubs: (r) => (!isText(r.name) ? 'has no name' : null),
  preferences: (r) => (!isText(r.key) ? 'has no key' : typeof r.value !== 'string' ? 'has no text value' : null),
  ai_texts: (r) => (!isText(r.kind) ? 'has no kind' : r.ref_key == null ? 'has no ref_key' : typeof r.body !== 'string' ? 'has no body' : null),
};

/** Why this payload can't be restored as a full backup, or null when it can.
 *  Reads only — call it before the first write. */
export function fullBackupProblem(data: any): string | null {
  if (!data || typeof data !== 'object' || data.type !== 'full-backup') return 'Not a full backup file';
  if (data.version != null && !(Number.isInteger(data.version) && data.version >= 1 && data.version <= BACKUP_VERSION)) {
    return `Unsupported backup version ${JSON.stringify(data.version)} (this server reads version ${BACKUP_VERSION})`;
  }
  if (!Array.isArray(data.saves)) return 'Invalid backup file: "saves" is missing';
  for (const section of FULL_BACKUP_SECTIONS) {
    const rows = data[section];
    if (rows == null) continue;
    if (!Array.isArray(rows)) return `Invalid backup file: "${section}" is not a list`;
    const rule = ROW_RULES[section];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || typeof r !== 'object' || Array.isArray(r)) return `Invalid backup file: ${section}[${i}] is not a record`;
      const problem = rule ? rule(r) : null;
      if (problem) return `Invalid backup file: ${section}[${i}] ${problem}`;
    }
  }
  const saveIds = new Set<string>();
  for (const s of data.saves) {
    if (saveIds.has(String(s.id))) return `Invalid backup file: save id ${s.id} appears twice`;
    saveIds.add(String(s.id));
  }
  return null;
}

/** Columns of a player's card restored for a player the target doesn't have
 *  yet (a player it already has, by name, is kept as he is). */
const PLAYER_CARD_COLUMNS = [
  'signed_from', 'transfer_type', 'transfer_fee', 'left_to', 'departure_type', 'departure_fee',
  'alerts_muted', 'birth_date', 'secondary_positions', 'shirt_number', 'is_youth', 'fm_id',
  'full_name', 'is_regen', 'birth_country', 'national_team_country', 'nation', 'second_nation',
] as const;

interface SaveImportResult {
  /** null for the rows of a backup that belong to no save. */
  saveId: Id | null;
  seasons: number;
  matches: number;
  seasonIdMap: Record<string, Id>;
  /** New players whose signing season wasn't one of this save's. */
  signedElsewhere: { playerId: Id; seasonId: any }[];
}

/** Writes one save through `tx`. It never commits: the caller owns the
 *  transaction, so a whole backup can share one. With no `data.save` it writes
 *  the rows of a backup that hang off no save (seasons with no spell and what
 *  they hold) — no save or spell is made for them. */
async function importSaveRows(tx: DbClient, isPg: boolean, data: any): Promise<SaveImportResult> {
  const tenureIdMap: Record<string, Id> = {};
  const seasonIdMap: Record<string, Id> = {};
  const playerIdMap: Record<string, Id> = {};
  const matchIdMap: Record<string, Id> = {};

  let newSaveId: Id | null = null;
  if (data.save) {
    const existing = await tx.get('SELECT id FROM saves WHERE name = ?', data.save.name) as any;
    const saveName = existing ? `${data.save.name} (imported)` : data.save.name;
    const saveRes = await tx.run('INSERT INTO saves (name, game_version, is_archived) VALUES (?, ?, ?)',
      saveName, normalizeGameVersion(data.save.game_version), data.save.is_archived ? 1 : 0);
    newSaveId = saveRes.lastInsertRowid;

    for (const t of (data.tenures || [])) {
      const tRes = await tx.run('INSERT INTO tenures (save_id, team_name, team_color, team_color_2, started_at) VALUES (?, ?, ?, ?, ?)',
        newSaveId, t.team_name, t.team_color || null, t.team_color_2 || null, t.started_at || new Date().toISOString());
      tenureIdMap[t.id] = tRes.lastInsertRowid;
    }
    // The spell the save was on when exported; a file that doesn't say (an
    // older single-save export) gets its last spell, as before.
    const currentTenureId = (data.save.current_tenure_id != null ? tenureIdMap[data.save.current_tenure_id] : undefined)
      ?? Object.values(tenureIdMap).at(-1);
    if (currentTenureId) await tx.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', currentTenureId, newSaveId);
  }

  const allExistingPlayers = await tx.all('SELECT id, name FROM players') as any[];
  const existingPlayerMap = new Map<string, Id>(allExistingPlayers.map((p: any) => [p.name, p.id]));
  const signedAt: { playerId: Id; seasonId: any }[] = [];
  for (const p of (data.players || [])) {
    if (existingPlayerMap.has(p.name)) {
      playerIdMap[p.id] = existingPlayerMap.get(p.name)!;
      continue;
    }
    const [sql, values] = playerInsert(p);
    const pRes = await tx.run(sql, ...values);
    playerIdMap[p.id] = pRes.lastInsertRowid;
    existingPlayerMap.set(p.name, pRes.lastInsertRowid);
    if (p.signed_season_id != null) signedAt.push({ playerId: pRes.lastInsertRowid, seasonId: p.signed_season_id });
  }

  for (const s of (data.seasons || [])) {
    const newTenureId = s.tenure_id != null ? tenureIdMap[s.tenure_id] ?? null : null;
    const sRes = await tx.run(
      'INSERT INTO seasons (name, team_name, team_color, team_color_2, tenure_id, created_at, is_ended, league_position, league_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      s.name, s.team_name || null, s.team_color || null, s.team_color_2 || null, newTenureId ?? null, s.created_at || new Date().toISOString(), s.is_ended ?? 0, s.league_position ?? null, s.league_name || null);
    seasonIdMap[s.id] = sRes.lastInsertRowid;
  }

  const signedElsewhere: { playerId: Id; seasonId: any }[] = [];
  for (const s of signedAt) {
    const newSeasonId = seasonIdMap[s.seasonId];
    if (newSeasonId) await tx.run('UPDATE players SET signed_season_id = ? WHERE id = ?', newSeasonId, s.playerId);
    else signedElsewhere.push(s);
  }

  for (const m of (data.matches || [])) {
    const newSeasonId = seasonIdMap[m.season_id];
    if (!newSeasonId) continue;
    const mRes = await tx.run(`INSERT INTO matches (season_id, created_at, opponent, competition,
      goals_for, goals_against, possession, xg, oppda, shot_conversion, match_date,
      shots_on_target, total_shots, penalties_won, penalties_scored, corners, fouls,
      crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork,
      final_third_passes, offsides, own_goals, venue, opponent_manager, opponent_formation,
      has_advanced_stats, stadium, fm_match_id, fm_team_stats,
      weather, attendance, fm_potm, fm_potm_rating, fm_opposition_players, tactical_analysis,
      extra_time, pens_for, pens_against, manager_inferred)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      newSeasonId, m.created_at, m.opponent, m.competition,
      m.goals_for??0, m.goals_against??0, m.possession??0, m.xg??0, m.oppda??0, m.shot_conversion??0, m.match_date??null,
      m.shots_on_target??0, m.total_shots??0, m.penalties_won??0, m.penalties_scored??0, m.corners??0, m.fouls??0,
      m.crosses_completed??0, m.crosses_total??0, m.clear_cut_chances??0, m.pass_accuracy??0, m.woodwork??0,
      m.final_third_passes??0, m.offsides??0, m.own_goals??0, m.venue??'home', m.opponent_manager??null, m.opponent_formation??null,
      m.has_advanced_stats ?? 1, m.stadium??null, m.fm_match_id ?? null, m.fm_team_stats ?? null,
      m.weather ?? null, m.attendance ?? null, m.fm_potm ?? null, m.fm_potm_rating ?? null, m.fm_opposition_players ?? null, m.tactical_analysis ?? null,
      m.extra_time ?? null, m.pens_for ?? null, m.pens_against ?? null, m.manager_inferred ?? null);
    matchIdMap[m.id] = mRes.lastInsertRowid;
  }

  const BATCH = 50;
  const batchInsert = async (rows: any[][], sql: string, colCount: number, suffix?: string) => {
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const ph = batch.map(() => `(${Array.from({ length: colCount }, () => '?').join(',')})`).join(',');
      await tx.run(`${sql} VALUES ${ph}${suffix ? ' ' + suffix : ''}`, ...batch.flat());
    }
  };
  // "Skip a row that is already there", spelt for either database.
  const insertIgnore = (rows: any[][], table: string, cols: string) => batchInsert(rows,
    isPg ? `INSERT INTO ${table} (${cols})` : `INSERT OR IGNORE INTO ${table} (${cols})`,
    cols.split(',').length, isPg ? 'ON CONFLICT DO NOTHING' : undefined);

  const mpsRows = (data.match_player_stats || [])
    .map((mps: any) => {
      const nMatchId = matchIdMap[mps.match_id]; const nPlayerId = playerIdMap[mps.player_id];
      if (!nMatchId || !nPlayerId) return null;
      return [nMatchId, nPlayerId, mps.goals||0, mps.assists||0, mps.rating||0, mps.yellow_cards||0, mps.red_cards||0, mps.position||null,
        mps.minutes_played ?? null, mps.started ?? null, mps.sub_on_minute ?? null, mps.sub_off_minute ?? null, mps.fm_stats ?? null,
        mps.yellow_card_minute ?? null, mps.red_card_minute ?? null, mps.event_stats ?? null];
    }).filter(Boolean) as any[][];
  await batchInsert(mpsRows, 'INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards, position, minutes_played, started, sub_on_minute, sub_off_minute, fm_stats, yellow_card_minute, red_card_minute, event_stats)', 16);

  const mgRows = (data.match_goals || [])
    .map((g: any) => {
      const nMatchId = matchIdMap[g.match_id];
      if (!nMatchId) return null;
      return [nMatchId, g.player_id ? (playerIdMap[g.player_id] ?? null) : null,
        g.minute ?? null, g.is_own_goal||0, g.is_penalty||0, g.og_player_name||null,
        g.assist_player_id ? (playerIdMap[g.assist_player_id] ?? null) : null,
        g.goal_type ?? null, g.assist_type ?? null];
    }).filter(Boolean) as any[][];
  await batchInsert(mgRows, 'INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id, goal_type, assist_type)', 9);

  const scRows = (data.season_competitions || [])
    .map((c: any) => { const nId = seasonIdMap[c.season_id]; return nId ? [nId, c.competition] : null; })
    .filter(Boolean) as any[][];
  await insertIgnore(scRows, 'season_competitions', 'season_id, competition');

  const stRows = (data.season_trophies || [])
    .map((t: any) => { const nId = seasonIdMap[t.season_id]; return nId ? [nId, t.competition, t.result, t.details||null, t.season_label||null] : null; })
    .filter(Boolean) as any[][];
  await batchInsert(stRows, 'INSERT INTO season_trophies (season_id, competition, result, details, season_label)', 5);

  // League qualification rules: which place earns which competition, and the
  // clubs that qualified. Both hang off a season, so they follow it to its
  // new id (the same insert rule as the season's own routes).
  const slqRows = (data.season_league_qualifications || [])
    .map((q: any) => { const nId = seasonIdMap[q.season_id]; return nId ? [nId, q.position, q.competition] : null; })
    .filter(Boolean) as any[][];
  await insertIgnore(slqRows, 'season_league_qualifications', 'season_id, position, competition');

  const tsqRows = (data.team_season_qualifications || [])
    .map((q: any) => { const nId = seasonIdMap[q.season_id]; return nId ? [nId, q.team_name, q.competition] : null; })
    .filter(Boolean) as any[][];
  await insertIgnore(tsqRows, 'team_season_qualifications', 'season_id, team_name, competition');

  for (const h of (data.hall_of_fame || [])) {
    const exists = await tx.get('SELECT id FROM hall_of_fame WHERE team_name = ? AND category = ? AND COALESCE(player_name,\'\') = COALESCE(?,\'\')',
      h.team_name, h.category, h.player_name || null) as any;
    if (!exists) {
      await tx.run('INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?,?,?,?,?,?,?,?,?)',
        h.team_name, h.category, h.player_name||null, h.value, h.numeric_value||0, h.detail||null, h.shirt_number??null, h.is_from_fm||0, h.sort_order||0);
    }
  }

  const snapshotIdMap: Record<string, Id> = {};
  for (const snap of (data.league_table_snapshots || [])) {
    const nSeasonId = seasonIdMap[snap.season_id];
    if (!nSeasonId) continue;
    const sRes = await tx.run('INSERT INTO league_table_snapshots (season_id, matches_played_at_upload, label, uploaded_at, competition) VALUES (?,?,?,?,?)',
      nSeasonId, snap.matches_played_at_upload || 0, snap.label || null, snap.uploaded_at || new Date().toISOString(), snap.competition ?? null);
    snapshotIdMap[snap.id] = sRes.lastInsertRowid;
  }

  const lteRows = (data.league_table_entries || [])
    .map((entry: any) => {
      const nSnapId = snapshotIdMap[entry.snapshot_id];
      if (!nSnapId) return null;
      return [nSnapId, entry.position, entry.team_name, entry.matches_played||0, entry.wins||0, entry.draws||0, entry.losses||0,
        entry.goals_for||0, entry.goals_against||0, entry.goal_difference||0, entry.points||0, entry.info_marker||null, entry.points_deduction||0, entry.deduction_reason||null];
    }).filter(Boolean) as any[][];
  await batchInsert(lteRows, 'INSERT INTO league_table_entries (snapshot_id, position, team_name, matches_played, wins, draws, losses, goals_for, goals_against, goal_difference, points, info_marker, points_deduction, deduction_reason)', 14);

  const thpRows = (data.team_historical_placements || [])
    .map((p: any) => { const nId = seasonIdMap[p.season_id]; return nId ? [nId, p.team_name, p.division||null, p.position||null, p.notes||null] : null; })
    .filter(Boolean) as any[][];
  await batchInsert(thpRows, 'INSERT INTO team_historical_placements (season_id, team_name, division, position, notes)', 5);

  // Opposition scorers per match
  const mogRows = (data.match_opposition_goals || [])
    .map((g: any) => {
      const nMatchId = matchIdMap[g.match_id];
      if (!nMatchId) return null;
      return [nMatchId, g.scorer_name || '', g.minute ?? null, g.is_penalty || 0];
    }).filter(Boolean) as any[][];
  await batchInsert(mogRows, 'INSERT INTO match_opposition_goals (match_id, scorer_name, minute, is_penalty)', 4);

  // Knockout brackets and ties
  const bracketIdMap: Record<string, Id> = {};
  for (const b of (data.knockout_brackets || [])) {
    const nSeasonId = seasonIdMap[b.season_id];
    if (!nSeasonId) continue;
    const bRes = await tx.run(
      'INSERT INTO knockout_brackets (season_id, competition, label, uploaded_at) VALUES (?,?,?,?)',
      nSeasonId, b.competition || null, b.label || null, b.uploaded_at || new Date().toISOString());
    bracketIdMap[b.id] = bRes.lastInsertRowid;
  }
  const ktRows = (data.knockout_ties || [])
    .map((t: any) => {
      const nBracketId = bracketIdMap[t.bracket_id];
      if (!nBracketId) return null;
      return [nBracketId, t.round_key || null, t.slot ?? 0, t.home_team || null, t.away_team || null,
        t.leg1_home_score ?? null, t.leg1_away_score ?? null,
        t.leg2_home_score ?? null, t.leg2_away_score ?? null,
        t.agg_home ?? null, t.agg_away ?? null,
        t.pens_home ?? null, t.pens_away ?? null,
        t.winner_team || null];
    }).filter(Boolean) as any[][];
  await batchInsert(ktRows, 'INSERT INTO knockout_ties (bracket_id, round_key, slot, home_team, away_team, leg1_home_score, leg1_away_score, leg2_home_score, leg2_away_score, agg_home, agg_away, pens_home, pens_away, winner_team)', 14);

  // Player transfers (per-save)
  const ptRows = (data.player_transfers || [])
    .map((t: any) => {
      const nPlayerId = t.player_id ? (playerIdMap[t.player_id] ?? null) : null;
      const nSeasonId = t.season_id ? (seasonIdMap[t.season_id] ?? null) : null;
      if (!nPlayerId) return null;
      return [nPlayerId, nSeasonId, t.season_label || null, t.transfer_type || null, t.club || null, t.fee || null, newSaveId];
    }).filter(Boolean) as any[][];
  await batchInsert(ptRows, 'INSERT INTO player_transfers (player_id, season_id, season_label, transfer_type, club, fee, save_id)', 7);

  // Next matches, per season
  const ufRows = (data.upcoming_fixtures || [])
    .map((f: any) => { const nId = seasonIdMap[f.season_id]; return nId ? [nId, f.match_date, f.opponent, f.venue || 'home', f.competition ?? null, f.kickoff ?? null] : null; })
    .filter(Boolean) as any[][];
  await batchInsert(ufRows, 'INSERT INTO upcoming_fixtures (season_id, match_date, opponent, venue, competition, kickoff)', 6);

  // What hangs off the save itself: rivals, the names it shows its players
  // by, and its injuries.
  if (newSaveId != null) {
    const now = new Date().toISOString();
    const rivalRows = (data.save_rivals || []).map((r: any) => [newSaveId, r.club_name ?? null, r.manager_name ?? null, r.team_name ?? null, r.created_at ?? now]);
    await batchInsert(rivalRows, 'INSERT INTO save_rivals (save_id, club_name, manager_name, team_name, created_at)', 5);
    const nameRows = (data.player_save_full_names || []).map((r: any) => [newSaveId, r.player_name, r.full_name]);
    await insertIgnore(nameRows, 'player_save_full_names', 'save_id, player_name, full_name');
    const injuryRows = (data.player_injuries || []).map((r: any) => [newSaveId, r.fm_id, r.player_id != null ? (playerIdMap[r.player_id] ?? null) : null,
      r.name, r.description, r.since ?? null, r.expected ?? null, r.expected_return ?? null, r.duration ?? null, r.severity ?? null,
      r.last_seen ?? null, r.recovered ?? null, r.created_at ?? now]);
    await batchInsert(injuryRows, 'INSERT INTO player_injuries (save_id, fm_id, player_id, name, description, since, expected, expected_return, duration, severity, last_seen, recovered, created_at)', 13);
  }

  // AI-written texts (season columns) — remap season IDs in ref_key
  for (const row of (data.ai_texts || [])) {
    const k = String(row.ref_key);
    const colonIdx = k.indexOf(':');
    const oldSid = colonIdx >= 0 ? k.slice(0, colonIdx) : k;
    const suffix = colonIdx >= 0 ? k.slice(colonIdx) : '';
    const newSid = seasonIdMap[Number(oldSid)];
    if (!newSid) continue;
    const newKey = `${newSid}${suffix}`;
    await tx.run(
      'INSERT INTO ai_texts (kind, ref_key, body, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (kind, ref_key) DO UPDATE SET body = excluded.body, created_at = excluded.created_at',
      row.kind, newKey, row.body, row.created_at ?? new Date().toISOString(),
    );
  }

  return {
    saveId: newSaveId, seasons: Object.keys(seasonIdMap).length, matches: Object.keys(matchIdMap).length,
    seasonIdMap, signedElsewhere,
  };
}

/** The player columns a backup restores for a player the target lacks. */
function playerInsert(p: Row): [string, any[]] {
  return [
    `INSERT INTO players (name, position, retired, ${PLAYER_CARD_COLUMNS.join(', ')}) VALUES (?, ?, ?, ${PLAYER_CARD_COLUMNS.map(() => '?').join(', ')})`,
    [p.name, p.position || null, p.retired || 0, ...PLAYER_CARD_COLUMNS.map((c) => p[c] ?? null)],
  ];
}

/** Import one save file (`type: 'save'`) in its own transaction. */
export async function importSingleSave(db: Db, data: any): Promise<{ saveId: Id; seasons: number; matches: number }> {
  const r = await db.transaction((tx) => importSaveRows(tx, db.isPg, data));
  return { saveId: r.saveId!, seasons: r.seasons, matches: r.matches };
}

/** A full backup cut into save files: one per save, then — when there is
 *  anything left — one with no `save` for the rows that hang off none: seasons
 *  with no spell (the app shows those under the save whose club they name),
 *  moves naming neither a season nor a save of the backup, and Hall of Fame
 *  rows of a club no save of the backup managed. */
function backupSlices(data: any): Row[] {
  const section = (name: string): Row[] => data[name] || [];
  const saveIds = new Set(data.saves.map((s: Row) => s.id));
  const slice = (save: Row | null, tenures: Row[], seasons: Row[], transfers: Row[], hallOfFame: Row[]): Row => {
    const seasonIds = new Set(seasons.map((s) => s.id));
    const inSeason = (name: string) => section(name).filter((r) => seasonIds.has(r.season_id));
    const ofSave = (name: string) => (save ? section(name).filter((r) => r.save_id === save.id) : []);
    const matches = inSeason('matches');
    const matchIds = new Set(matches.map((m) => m.id));
    const inMatch = (name: string) => section(name).filter((r) => matchIds.has(r.match_id));
    const mps = inMatch('match_player_stats');
    const mg = inMatch('match_goals');
    const snapshots = inSeason('league_table_snapshots');
    const snapshotIds = new Set(snapshots.map((s) => s.id));
    const brackets = inSeason('knockout_brackets');
    const bracketIds = new Set(brackets.map((b) => b.id));
    const injuries = ofSave('player_injuries');
    // Everyone these rows point at — also a scorer / assister with no row of
    // his own, and a squad player who moved or was injured without playing.
    const playerIds = new Set<any>([
      ...mps.map((r) => r.player_id),
      ...mg.flatMap((r) => [r.player_id, r.assist_player_id]),
      ...transfers.map((r) => r.player_id),
      ...injuries.map((r) => r.player_id),
    ]);
    const sidSet = new Set([...seasonIds].map(String));
    return {
      type: 'save',
      save: save && { name: save.name, game_version: save.game_version, is_archived: save.is_archived, current_tenure_id: save.current_tenure_id },
      tenures, seasons,
      players: section('players').filter((p) => playerIds.has(p.id)),
      matches,
      match_player_stats: mps, match_goals: mg,
      match_opposition_goals: inMatch('match_opposition_goals'),
      season_competitions: inSeason('season_competitions'), season_trophies: inSeason('season_trophies'),
      season_league_qualifications: inSeason('season_league_qualifications'),
      team_season_qualifications: inSeason('team_season_qualifications'),
      hall_of_fame: hallOfFame,
      league_table_snapshots: snapshots,
      league_table_entries: section('league_table_entries').filter((r) => snapshotIds.has(r.snapshot_id)),
      team_historical_placements: inSeason('team_historical_placements'),
      knockout_brackets: brackets,
      knockout_ties: section('knockout_ties').filter((r) => bracketIds.has(r.bracket_id)),
      player_transfers: transfers,
      upcoming_fixtures: inSeason('upcoming_fixtures'),
      save_rivals: ofSave('save_rivals'),
      player_save_full_names: ofSave('player_save_full_names'),
      player_injuries: injuries,
      ai_texts: section('ai_texts').filter((r) => {
        const k = String(r.ref_key);
        return sidSet.has(k.includes(':') ? k.split(':')[0] : k);
      }),
    };
  };

  const out: Row[] = [];
  const claimedSeasons = new Set<any>();
  const claimedTeams = new Set<any>();
  for (const save of data.saves as Row[]) {
    const tenures = section('tenures').filter((t) => t.save_id === save.id);
    const tenureIds = new Set(tenures.map((t) => t.id));
    const seasons = section('seasons').filter((s) => tenureIds.has(s.tenure_id));
    const seasonIds = new Set(seasons.map((s) => s.id));
    seasons.forEach((s) => claimedSeasons.add(s.id));
    tenures.forEach((t) => claimedTeams.add(t.team_name));
    const teamNames = new Set(tenures.map((t) => t.team_name));
    // A move belongs to its season's save; one naming no season, to the save
    // it names.
    out.push(slice(save, tenures, seasons,
      section('player_transfers').filter((r) => seasonIds.has(r.season_id) || (r.season_id == null && r.save_id === save.id)),
      section('hall_of_fame').filter((r) => teamNames.has(r.team_name))));
  }
  const looseSeasons = section('seasons').filter((s) => !claimedSeasons.has(s.id));
  const looseSeasonIds = new Set(looseSeasons.map((s) => s.id));
  const loose = slice(null, [], looseSeasons,
    section('player_transfers').filter((r) => looseSeasonIds.has(r.season_id) || (r.season_id == null && !saveIds.has(r.save_id))),
    section('hall_of_fame').filter((r) => !claimedTeams.has(r.team_name)));
  if (looseSeasons.length || loose.player_transfers.length || loose.hall_of_fame.length) out.push(loose);
  return out;
}

/** The records a backup holds once, not per save. Each follows the rule its
 *  own table already has; nothing the target holds is removed. */
async function importBackupLevelRows(tx: DbClient, isPg: boolean, data: any): Promise<void> {
  // Names and aliases the user settled: one row per key, the target's kept.
  for (const t of NAMED_TABLES) {
    const cols = [...t.cols, t.stamp].join(', ');
    const marks = `${t.cols.map(() => '?').join(', ')}, COALESCE(?, CURRENT_TIMESTAMP)`;
    for (const r of (data[t.table] || [])) {
      await tx.run(
        isPg ? `INSERT INTO ${t.table} (${cols}) VALUES (${marks}) ON CONFLICT DO NOTHING`
             : `INSERT OR IGNORE INTO ${t.table} (${cols}) VALUES (${marks})`,
        ...t.cols.map((c) => r[c] ?? null), r[t.stamp] ?? null);
    }
  }

  // A club's other grounds: no key of its own, so one row per club + ground.
  const groundKey = (r: Row) => `${r.team_name}\u0000${r.stadium_name}`;
  const grounds = new Set((await tx.all('SELECT team_name, stadium_name FROM team_alternate_stadiums') as Row[]).map(groundKey));
  for (const r of (data.team_alternate_stadiums || [])) {
    if (grounds.has(groundKey(r))) continue;
    grounds.add(groundKey(r));
    await tx.run('INSERT INTO team_alternate_stadiums (team_name, stadium_name, note, created_at) VALUES (?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))',
      r.team_name, r.stadium_name, r.note ?? null, r.created_at ?? null);
  }

  // Real-world records: one per club + opponent. As everywhere else, the
  // user's own figures win over the researched ones — so a record the user
  // edited replaces a target row that isn't an edit; otherwise the target's stays.
  const h2hCols = ['played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against', 'scope', 'as_of', 'source_url', 'source_note', 'confidence'];
  for (const r of (data.real_h2h || [])) {
    const have = await tx.get('SELECT id, is_user_edited FROM real_h2h WHERE team_name = ? AND opponent = ?', r.team_name, r.opponent) as any;
    if (!have) {
      await tx.run(
        `INSERT INTO real_h2h (team_name, opponent, ${h2hCols.join(', ')}, is_user_edited, updated_at) VALUES (?, ?, ${h2hCols.map(() => '?').join(', ')}, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
        r.team_name, r.opponent, ...h2hCols.map((c) => r[c] ?? null), r.is_user_edited ? 1 : 0, r.updated_at ?? null);
    } else if (r.is_user_edited && !have.is_user_edited) {
      await tx.run(
        `UPDATE real_h2h SET ${h2hCols.map((c) => `${c} = ?`).join(', ')}, is_user_edited = 1, updated_at = COALESCE(?, CURRENT_TIMESTAMP) WHERE id = ?`,
        ...h2hCols.map((c) => r[c] ?? null), r.updated_at ?? null, have.id);
    }
  }

  // Known clubs: one row per name — a club the target knows stays as it is.
  for (const c of (data.known_clubs || [])) {
    await tx.run(
      isPg ? 'INSERT INTO known_clubs (name, league, country) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING'
           : 'INSERT OR IGNORE INTO known_clubs (name, league, country) VALUES (?, ?, ?)',
      c.name, c.league ?? null, c.country ?? null);
  }

  // Stadiums: one row per name + city. A ground the target has (seeded, or
  // edited there) stays as it is; a missing one arrives whole.
  const stadiumKey = (s: Row) => `${s.name}\u0000${s.city ?? ''}`;
  const have = new Set((await tx.all('SELECT name, city FROM stadiums') as Row[]).map(stadiumKey));
  for (const s of (data.stadiums || [])) {
    if (have.has(stadiumKey(s))) continue;
    have.add(stadiumKey(s));
    await tx.run(
      `INSERT INTO stadiums (name, city, country, capacity, team_name, is_active, rw_wins, rw_draws, rw_losses,
         rw_goals_for, rw_goals_against, rw_notes, is_user_edited) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      s.name, s.city ?? null, s.country ?? null, s.capacity ?? null, s.team_name ?? null, s.is_active ?? 1,
      s.rw_wins ?? 0, s.rw_draws ?? 0, s.rw_losses ?? 0, s.rw_goals_for ?? 0, s.rw_goals_against ?? 0,
      s.rw_notes ?? null, s.is_user_edited ?? 0);
  }

  // Preferences are app-wide, keyed by name, and hold no ids. As when the app
  // saves one: the backup's value replaces that key; other keys are untouched.
  for (const p of (data.preferences || [])) {
    await tx.run('DELETE FROM preferences WHERE key = ?', p.key);
    if (p.updated_at) await tx.run('INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, ?)', p.key, p.value, p.updated_at);
    else await tx.run('INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', p.key, p.value);
  }
}

/** Restore a full backup: validated first, then everything in ONE
 *  transaction. Throws BackupValidationError (nothing written) for a payload
 *  it can't read; any other failure rolls the whole restore back. */
export async function importFullBackup(db: Db, data: any): Promise<{ saveId: Id; saves: number; seasons: number; matches: number }> {
  const problem = fullBackupProblem(data);
  if (problem) throw new BackupValidationError(problem);

  return db.transaction(async (tx) => {
    let seasons = 0, matches = 0, lastSaveId: Id = 0;
    const seasonIdMap: Record<string, Id> = {};
    const signedElsewhere: { playerId: Id; seasonId: any }[] = [];
    for (const slice of backupSlices(data)) {
      const r = await importSaveRows(tx, db.isPg, slice);
      seasons += r.seasons; matches += r.matches;
      if (r.saveId != null) lastSaveId = r.saveId;
      Object.assign(seasonIdMap, r.seasonIdMap);
      signedElsewhere.push(...r.signedElsewhere);
    }
    // Players are shared by every save, and some belong to none yet (a squad
    // player who hasn't played or moved): those arrive here, by name.
    const byName = new Map<string, Id>((await tx.all('SELECT id, name FROM players') as Row[]).map((p) => [p.name, p.id]));
    for (const p of (data.players || [])) {
      if (byName.has(p.name)) continue;
      const [sql, values] = playerInsert(p);
      const id = (await tx.run(sql, ...values)).lastInsertRowid;
      byName.set(p.name, id);
      if (p.signed_season_id != null) signedElsewhere.push({ playerId: id, seasonId: p.signed_season_id });
    }
    // An FM id a player is also known by: follows him to his new row. An id
    // the target already gave someone stays with that player.
    const backupPlayerName = new Map<any, string>((data.players || []).map((p: Row) => [p.id, p.name]));
    for (const a of (data.player_fm_aliases || [])) {
      const playerId = byName.get(backupPlayerName.get(a.player_id) ?? '');
      if (playerId == null) continue;
      await tx.run(
        db.isPg ? 'INSERT INTO player_fm_aliases (fm_id, player_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
                : 'INSERT OR IGNORE INTO player_fm_aliases (fm_id, player_id) VALUES (?, ?)',
        a.fm_id, playerId);
    }
    // A player signed in another save's season is linked once all the
    // seasons have their new ids.
    for (const s of signedElsewhere) {
      const newSeasonId = seasonIdMap[s.seasonId];
      if (newSeasonId) await tx.run('UPDATE players SET signed_season_id = ? WHERE id = ?', newSeasonId, s.playerId);
    }
    await importBackupLevelRows(tx, db.isPg, data);
    return { saveId: lastSaveId, saves: data.saves.length, seasons, matches };
  });
}

export interface SaveBackupRouterDeps {
  /** The database to use — read on each request (the server opens it after
   *  its routes are declared). */
  db: () => Db;
  /** Runs after an import has been committed; must not throw. */
  afterImport?: () => Promise<unknown>;
}

/** The backup routes: GET /api/saves/:saveId/export, GET /api/saves/export-all
 *  and POST /api/saves/import. Mounted by server.ts behind its auth gate. */
export function saveBackupRouter(deps: SaveBackupRouterDeps): express.Router {
  const router = express.Router();

  router.get('/api/saves/:saveId/export', async (req, res) => {
    const saveId = Number(req.params.saveId);
    try {
      const data = await buildSaveBackup(deps.db(), saveId);
      if (!data) return res.status(404).json({ error: 'Save not found' });
      const safeName = data.save.name.replace(/[^a-zA-Z0-9_\-. ]/g, '').replace(/\s+/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="fm_save_${safeName}_${new Date().toISOString().slice(0, 10)}.json"`);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/api/saves/export-all', async (_req, res) => {
    try {
      const data = await buildFullBackup(deps.db());
      res.setHeader('Content-Disposition', `attachment; filename=fm_full_backup_${new Date().toISOString().slice(0, 10)}.json`);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/api/saves/import', async (req, res) => {
    const data = req.body;
    if (data && data.type === 'full-backup' && Array.isArray(data.saves)) {
      try {
        const result = await importFullBackup(deps.db(), data);
        await deps.afterImport?.();
        return res.json({ success: true, ...result });
      } catch (err: any) {
        console.error('[saves] full-backup import error:', err.message);
        return res.status(err instanceof BackupValidationError ? 400 : 500).json({ error: err.message });
      }
    }
    if (!data || data.type !== 'save' || !data.save || !Array.isArray(data.tenures)) {
      return res.status(400).json({ error: 'Invalid save backup file' });
    }
    try {
      const result = await importSingleSave(deps.db(), data);
      await deps.afterImport?.();
      res.json({ success: true, saveId: result.saveId, seasons: result.seasons, matches: result.matches });
    } catch (err: any) {
      console.error('[saves] import error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
