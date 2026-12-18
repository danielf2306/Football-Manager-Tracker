import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import express from 'express';
import pg from 'pg';
import { initDb, type Db, type DbClient } from './db';
import { fullBackupProblem, saveBackupRouter } from './saveBackup';
import legacyBackup from './__fixtures__/backups/legacy-full-backup.json';

// The same cases run on SQLite and on PostgreSQL, through the app's own
// adapter and the real schema (initDb) and through the HTTP routes.
//
//   BACKUP_TEST_DB=sqlite     (the default) throwaway SQLite files
//   BACKUP_TEST_DB=postgres   throwaway databases created on the server named
//                             by BACKUP_TEST_DATABASE_URL (never DATABASE_URL:
//                             the app's own database is not a test database)
//
// The engine is whatever BACKUP_TEST_DB says or the run fails — a PostgreSQL
// run can't quietly end up on SQLite.
const BACKEND = process.env.BACKUP_TEST_DB || 'sqlite';
if (BACKEND !== 'sqlite' && BACKEND !== 'postgres') throw new Error(`BACKUP_TEST_DB must be "sqlite" or "postgres", not "${BACKEND}"`);
const PG_URL = process.env.BACKUP_TEST_DATABASE_URL;
if (BACKEND === 'postgres' && !PG_URL) throw new Error('BACKUP_TEST_DB=postgres needs BACKUP_TEST_DATABASE_URL (a server these tests may create databases on)');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-backup-test-'));
const run = `${process.pid}_${Date.now().toString(36)}`;
const opened: Db[] = [];
const pgDatabases: string[] = [];
let n = 0;

async function pgAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const u = new URL(PG_URL!);
  const c = new pg.Client({ connectionString: PG_URL, ssl: u.searchParams.get('sslmode') === 'disable' ? false : { rejectUnauthorized: false } });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

/** A new, empty database of the chosen engine with the app's schema. */
async function freshDb(): Promise<Db> {
  delete process.env.DATABASE_URL;
  if (BACKEND === 'postgres') {
    const name = `fm_backup_test_${run}_${++n}`;
    await pgAdmin((c) => c.query(`CREATE DATABASE ${name}`));
    pgDatabases.push(name);
    const u = new URL(PG_URL!);
    u.pathname = `/${name}`;
    process.env.DATABASE_URL = u.toString();
  } else {
    process.env.DB_PATH = path.join(dir, `db-${++n}.sqlite`);
  }
  try {
    const db = await initDb();
    opened.push(db);
    if (db.isPg !== (BACKEND === 'postgres')) throw new Error(`asked for ${BACKEND}, got ${db.isPg ? 'postgres' : 'sqlite'}`);
    return db;
  } finally {
    delete process.env.DATABASE_URL;
  }
}

const servers: import('http').Server[] = [];
/** The backup routes over HTTP, on whatever database `db()` hands out. */
async function serve(db: () => Db): Promise<string> {
  const app = express();
  app.use(express.json({ limit: '40mb' }));
  let imports = 0;
  app.use(saveBackupRouter({ db, afterImport: async () => { imports++; } }));
  app.get('/imports', (_req, res) => res.json({ imports }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const post = async (base: string, body: unknown) => {
  const res = await fetch(`${base}/api/saves/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() as any };
};
const imports = async (base: string) => ((await (await fetch(`${base}/imports`)).json()) as any).imports;

afterAll(async () => {
  for (const s of servers) s.close();
  for (const db of opened) db.close();
  if (pgDatabases.length) {
    await pgAdmin(async (c) => {
      // close() doesn't wait for the pool; give its connections a moment to go.
      for (let i = 0; i < 50; i++) {
        const { rows } = await c.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ANY($1)', [pgDatabases]);
        if (rows[0].n === 0) break;
        await new Promise((ok) => setTimeout(ok, 100));
      }
      for (const name of pgDatabases) await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    });
  }
  fs.rmSync(dir, { recursive: true, force: true });
}, 120_000);

it(`runs on ${BACKEND}`, async () => {
  const db = await freshDb();
  expect(db.isPg).toBe(BACKEND === 'postgres');
  const engine = db.isPg ? await db.get('SELECT version() AS v') : await db.get('SELECT sqlite_version() AS v');
  expect(String(engine.v)).toMatch(db.isPg ? /^PostgreSQL/ : /^\d+\.\d+/);
}, 120_000);

const id = async (db: DbClient, sql: string, ...p: unknown[]) => Number((await db.run(sql, ...p)).lastInsertRowid);

/** Two saves that share a player, with every section a full backup carries. */
async function seedSource(db: Db) {
  // Push the source's ids away from 1, so a restore into a clean database
  // can't pass by leaving ids as they were.
  for (let i = 0; i < 3; i++) {
    const s = await id(db, 'INSERT INTO saves (name) VALUES (?)', `gap ${i}`);
    const t = await id(db, 'INSERT INTO tenures (save_id, team_name) VALUES (?, ?)', s, 'Gap');
    const se = await id(db, 'INSERT INTO seasons (name, tenure_id) VALUES (?, ?)', 'gap', t);
    const m = await id(db, 'INSERT INTO matches (season_id, opponent, competition) VALUES (?, ?, ?)', se, 'Gap', 'Gap');
    const p = await id(db, 'INSERT INTO players (name) VALUES (?)', `gap ${i}`);
    await db.run('DELETE FROM players WHERE id = ?', p);
    await db.run('DELETE FROM matches WHERE id = ?', m);
    await db.run('DELETE FROM seasons WHERE id = ?', se);
    await db.run('DELETE FROM tenures WHERE id = ?', t);
    await db.run('DELETE FROM saves WHERE id = ?', s);
  }

  const shared = await id(db, "INSERT INTO players (name, position, birth_date, shirt_number, fm_id, full_name, nation) VALUES ('Dia Saba', 'AM', '1992-11-18', 10, 5512, 'Dia Mohammed Saba', 'Israel')");
  const keeper = await id(db, "INSERT INTO players (name, position, fm_id) VALUES ('Omri Glazer', 'GK', 7001)");
  const winger = await id(db, "INSERT INTO players (name, position) VALUES ('Kenny Saief', 'LW')");
  const reserve = await id(db, "INSERT INTO players (name, position) VALUES ('Reserve Keeper', 'GK')");

  const out: Record<string, number> = {};
  out.injured = await id(db, "INSERT INTO players (name, position, fm_id) VALUES ('Injured Sub', 'CB', 9100)");
  // In no save at all: a squad player who hasn't played, moved or been hurt.
  const unused = await id(db, "INSERT INTO players (name, position, fm_id, birth_date) VALUES ('Unused Sub', 'CM', 9200, '2005-02-03')");
  await db.run('INSERT INTO player_fm_aliases (fm_id, player_id) VALUES (9201, ?), (5513, ?)', unused, shared);
  const save = async (name: string, version: string, team: string, archived: number, league: string) => {
    const saveId = await id(db, 'INSERT INTO saves (name, game_version, is_archived) VALUES (?, ?, ?)', name, version, archived);
    const first = await id(db, 'INSERT INTO tenures (save_id, team_name, team_color) VALUES (?, ?, ?)', saveId, team, '#0a7a3b');
    await id(db, 'INSERT INTO tenures (save_id, team_name) VALUES (?, ?)', saveId, `${team} B`);
    // Not the last spell: the restore has to keep which one is current.
    await db.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', first, saveId);
    const season = await id(db, 'INSERT INTO seasons (name, team_name, tenure_id, is_ended, league_position, league_name) VALUES (?, ?, ?, 1, 2, ?)', '2026/27', team, first, league);
    out[`${name}:season`] = season;
    const match = async (opponent: string, gf: number, ga: number, date: string) => {
      const m = await id(db,
        `INSERT INTO matches (season_id, opponent, competition, goals_for, goals_against, match_date, venue, stadium,
           opponent_manager, manager_inferred, xg, possession, fm_team_stats, extra_time, pens_for, pens_against)
         VALUES (?, ?, ?, ?, ?, ?, 'home', 'Backup Park', 'R. Kozuch', 1, 1.75, 58, ?, 1, 4, 3)`,
        season, opponent, league, gf, ga, date, JSON.stringify({ us: { Shots: 14 }, them: { Shots: 6 } }));
      await db.run(
        `INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, position, minutes_played, started, fm_stats)
         VALUES (?, ?, ?, 0, 8.2, 1, 'AM', 90, 1, ?)`, m, shared, gf, JSON.stringify({ XG: 0.8 }));
      await db.run("INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, position, minutes_played, started) VALUES (?, ?, 0, 1, 7.1, 'GK', 90, 1)", m, keeper);
      for (let g = 0; g < gf; g++) {
        await db.run("INSERT INTO match_goals (match_id, player_id, minute, is_penalty, assist_player_id, goal_type) VALUES (?, ?, ?, ?, ?, 'header')", m, shared, 10 + g * 20, g === 1 ? 1 : 0, winger);
      }
      for (let g = 0; g < ga; g++) await db.run('INSERT INTO match_opposition_goals (match_id, scorer_name, minute, is_penalty) VALUES (?, ?, ?, 0)', m, 'E. Zahavi', 80 + g);
      return m;
    };
    await match('Hapoel Tel Aviv', 2, 1, '2026-08-22');
    await match("Hapoel Be'er Sheva", 1, 0, '2026-08-29');

    await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', season, league);
    await db.run("INSERT INTO season_trophies (season_id, competition, result, details) VALUES (?, ?, 'winner', 'On the last day')", season, league);
    await db.run("INSERT INTO season_league_qualifications (season_id, position, competition) VALUES (?, 1, 'Champions League'), (?, 2, 'Europa League')", season, season);
    await db.run("INSERT INTO team_season_qualifications (season_id, team_name, competition) VALUES (?, ?, 'Champions League'), (?, 'Hapoel Tel Aviv', 'Conference League')", season, team, season);
    await db.run("INSERT INTO team_historical_placements (season_id, team_name, division, position) VALUES (?, 'Hapoel Tel Aviv', ?, 4)", season, league);
    const snap = await id(db, "INSERT INTO league_table_snapshots (season_id, matches_played_at_upload, label, competition) VALUES (?, 2, 'Group A', 'Toto Cup')", season);
    await db.run(
      'INSERT INTO league_table_entries (snapshot_id, position, team_name, matches_played, wins, draws, losses, goals_for, goals_against, goal_difference, points) VALUES (?, 1, ?, 2, 2, 0, 0, 3, 1, 2, 6)',
      snap, team);
    const bracket = await id(db, "INSERT INTO knockout_brackets (season_id, competition, label) VALUES (?, 'State Cup', 'R16')", season);
    await db.run("INSERT INTO knockout_ties (bracket_id, round_key, slot, home_team, away_team, agg_home, agg_away, winner_team) VALUES (?, 'r16', 0, ?, 'Hapoel Tel Aviv', 3, 1, ?)", bracket, team, team);
    await db.run("INSERT INTO player_transfers (player_id, season_id, season_label, transfer_type, club, fee, save_id) VALUES (?, ?, '2026/27', 'Bought', 'Sivasspor', '€500K', ?)", shared, season, saveId);
    // A move that names the save but no season, by a player who never played.
    await db.run("INSERT INTO player_transfers (player_id, season_id, transfer_type, club, save_id) VALUES (?, NULL, 'Loan Out', 'Hapoel Hadera', ?)", reserve, saveId);
    await db.run("INSERT INTO ai_texts (kind, ref_key, body) VALUES ('season_article', ?, ?)", `${season}:he`, `Column for ${name}`);
    await db.run("INSERT INTO upcoming_fixtures (season_id, match_date, opponent, venue, competition, kickoff) VALUES (?, '2026-09-05', 'Beitar Jerusalem', 'away', ?, '20:30')", season, league);
    await db.run("INSERT INTO save_rivals (save_id, club_name, team_name) VALUES (?, 'Hapoel Tel Aviv', ?)", saveId, team);
    await db.run("INSERT INTO player_save_full_names (save_id, player_name, full_name) VALUES (?, 'Dia Saba', ?)", saveId, `Dia Saba of ${name}`);
    // Injured without ever playing: he is in the backup only through this row.
    await db.run("INSERT INTO player_injuries (save_id, fm_id, player_id, name, description, since, expected_return) VALUES (?, 9100, ?, 'Injured Sub', 'Pulled hamstring', '2026-08-20', '2026-09-20')", saveId, out.injured);
    return saveId;
  };
  await save('Haifa Career', 'FM27', 'Maccabi Haifa', 0, 'Ligat Ha\'Al');
  await save('Second Career', 'FM26', 'Backup United', 1, 'Premier League');
  // The shared player was signed in a season of the FIRST save.
  await db.run('UPDATE players SET signed_season_id = ? WHERE id = ?', out['Haifa Career:season'], shared);

  await db.run("INSERT INTO preferences (key, value, updated_at) VALUES ('section-order', ?, '2026-11-01 08:00:00')", JSON.stringify(['form', 'scorers', 'table']));
  await db.run("INSERT INTO preferences (key, value) VALUES ('backup-only-pref', 'from the backup')");
  await db.run("INSERT INTO stadiums (name, city, country, capacity, team_name, rw_wins, rw_notes, is_user_edited) VALUES ('Backup Park', 'Backup City', 'Israel', 12345, 'Backup United', 7, 'Our own ground', 1)");
  await db.run("INSERT INTO known_clubs (name, league, country) VALUES ('Backup United', 'Premier League', 'England')");
  await db.run("INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value) VALUES ('Backup United', 'top_scorer', 'Dia Saba', '31 goals', 31)");
  // A club no save of the backup managed.
  await db.run("INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value) VALUES ('Nobody FC', 'top_scorer', 'Old Hero', '99 goals', 99)");

  // A season with no spell: the app shows it under the save whose current
  // club it names. It has a match, a scorer, a table rule and a next match.
  const loose = await id(db, "INSERT INTO seasons (name, team_name, tenure_id, league_name) VALUES ('2019/20', 'Maccabi Haifa', NULL, 'Ligat Ha''Al')");
  const lm = await id(db, "INSERT INTO matches (season_id, opponent, competition, goals_for, goals_against, match_date) VALUES (?, 'Bnei Yehuda', 'Ligat Ha''Al', 1, 0, '2019-09-01')", loose);
  await db.run('INSERT INTO match_player_stats (match_id, player_id, goals, rating) VALUES (?, ?, 1, 7.7)', lm, winger);
  await db.run("INSERT INTO season_league_qualifications (season_id, position, competition) VALUES (?, 1, 'Champions League')", loose);
  await db.run("INSERT INTO player_transfers (player_id, season_id, transfer_type, club) VALUES (?, ?, 'Bought', 'Anderlecht')", winger, loose);
  // A move that names neither a season nor a save.
  await db.run("INSERT INTO player_transfers (player_id, transfer_type, club) VALUES (?, 'Free', 'Old Club')", keeper);

  await db.run("INSERT INTO team_aliases (alias, canonical) VALUES ('Backup Utd', 'Backup United')");
  await db.run("INSERT INTO stadium_aliases (alias, canonical) VALUES ('Backup Pk', 'Backup Park')");
  await db.run("INSERT INTO stadium_merge_decisions (pair_key, name_a, name_b) VALUES ('backup park|other park', 'Backup Park', 'Other Park')");
  await db.run("INSERT INTO team_display_names (team_name, display_name) VALUES ('Backup United', 'The Backups')");
  await db.run("INSERT INTO team_short_names (team_name, short_name) VALUES ('Backup United', 'BKU')");
  await db.run("INSERT INTO team_home_stadiums (team_name, stadium_name) VALUES ('Backup United', 'Backup Park')");
  await db.run("INSERT INTO team_color_overrides (team_name, primary_hex, secondary_hex) VALUES ('Backup United', '#112233', NULL)");
  await db.run("INSERT INTO team_alternate_stadiums (team_name, stadium_name, note) VALUES ('Backup United', 'Second Park', 'cup ties')");
  await db.run("INSERT INTO opposition_players (team_name, player_name, position, note) VALUES ('Hapoel Tel Aviv', 'E. Zahavi', 'ST', 'always scores')");
  await db.run("INSERT INTO competition_meta (competition, fm_id) VALUES ('Backup Cup', '424242')");
  await db.run("INSERT INTO player_name_resolutions (ocr_name, resolved_name) VALUES ('D. Sabba', 'Dia Saba')");
  await db.run("INSERT INTO real_h2h (team_name, opponent, played, wins, draws, losses, source_note, is_user_edited) VALUES ('Backup United', 'Rival FC', 10, 6, 2, 2, 'my own count', 1)");
}

/** Everything a backup restores, read through its links and with no ids — so
 *  two databases holding the same data give the same answer. */
async function contents(db: Db) {
  const q = (sql: string) => db.all(sql);
  const season = 'JOIN seasons se ON se.id = x.season_id JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id';
  return {
    saves: await q(`SELECT s.name, s.game_version, s.is_archived, ct.team_name AS current_team
                    FROM saves s LEFT JOIN tenures ct ON ct.id = s.current_tenure_id ORDER BY s.name`),
    tenures: await q('SELECT s.name AS save, t.team_name, t.team_color FROM tenures t JOIN saves s ON s.id = t.save_id ORDER BY 1, 2'),
    seasons: await q(`SELECT s.name AS save, t.team_name AS spell, se.name, se.team_name, se.is_ended, se.league_position, se.league_name
                      FROM seasons se JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id ORDER BY 1, 3`),
    matches: await q(`SELECT s.name AS save, se.name AS season, x.opponent, x.competition, x.goals_for, x.goals_against, x.match_date,
                        x.venue, x.stadium, x.opponent_manager, x.manager_inferred, x.xg, x.possession, x.fm_team_stats,
                        x.extra_time, x.pens_for, x.pens_against
                      FROM matches x ${season} ORDER BY 1, x.match_date`),
    playerStats: await q(`SELECT s.name AS save, m.opponent, p.name AS player, x.goals, x.assists, x.rating, x.yellow_cards, x.position,
                            x.minutes_played, x.started, x.fm_stats
                          FROM match_player_stats x JOIN players p ON p.id = x.player_id JOIN matches m ON m.id = x.match_id
                          JOIN seasons se ON se.id = m.season_id JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id
                          ORDER BY 1, 2, 3`),
    goals: await q(`SELECT s.name AS save, m.opponent, p.name AS scorer, a.name AS assister, x.minute, x.is_penalty, x.goal_type
                    FROM match_goals x JOIN matches m ON m.id = x.match_id LEFT JOIN players p ON p.id = x.player_id
                    LEFT JOIN players a ON a.id = x.assist_player_id
                    JOIN seasons se ON se.id = m.season_id JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id
                    ORDER BY 1, 2, x.minute`),
    theirGoals: await q(`SELECT s.name AS save, m.opponent, x.scorer_name, x.minute FROM match_opposition_goals x JOIN matches m ON m.id = x.match_id
                         JOIN seasons se ON se.id = m.season_id JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id ORDER BY 1, 2, 4`),
    players: await q(`SELECT p.name, p.position, p.birth_date, p.shirt_number, p.fm_id, p.full_name, p.nation,
                        s.name AS signed_in_save, se.name AS signed_in_season
                      FROM players p LEFT JOIN seasons se ON se.id = p.signed_season_id LEFT JOIN tenures t ON t.id = se.tenure_id
                      LEFT JOIN saves s ON s.id = t.save_id ORDER BY p.name`),
    competitions: await q(`SELECT s.name AS save, se.name AS season, x.competition FROM season_competitions x ${season} ORDER BY 1, 3`),
    trophies: await q(`SELECT s.name AS save, se.name AS season, x.competition, x.result, x.details FROM season_trophies x ${season} ORDER BY 1, 3`),
    leagueQualifications: await q(`SELECT s.name AS save, se.name AS season, x.position, x.competition FROM season_league_qualifications x ${season} ORDER BY 1, 3`),
    teamQualifications: await q(`SELECT s.name AS save, se.name AS season, x.team_name, x.competition FROM team_season_qualifications x ${season} ORDER BY 1, 3`),
    placements: await q(`SELECT s.name AS save, x.team_name, x.division, x.position FROM team_historical_placements x ${season} ORDER BY 1, 2`),
    tables: await q(`SELECT s.name AS save, x.label, x.competition, x.matches_played_at_upload, e.position, e.team_name, e.points
                     FROM league_table_snapshots x ${season} JOIN league_table_entries e ON e.snapshot_id = x.id ORDER BY 1, 2, 5`),
    knockouts: await q(`SELECT s.name AS save, x.competition, x.label, k.round_key, k.home_team, k.away_team, k.agg_home, k.agg_away, k.winner_team
                        FROM knockout_brackets x ${season} JOIN knockout_ties k ON k.bracket_id = x.id ORDER BY 1, 2`),
    transfers: await q(`SELECT s.name AS save, p.name AS player, se.name AS season, x.season_label, x.transfer_type, x.club, x.fee
                        FROM player_transfers x JOIN players p ON p.id = x.player_id JOIN saves s ON s.id = x.save_id
                        LEFT JOIN seasons se ON se.id = x.season_id ORDER BY 1, 2, 5`),
    aiTexts: await q(`SELECT s.name AS save, se.name AS season, x.kind, x.body FROM ai_texts x
                      JOIN seasons se ON x.ref_key = se.id || ':he' JOIN tenures t ON t.id = se.tenure_id JOIN saves s ON s.id = t.save_id ORDER BY 1`),
    preferences: await q('SELECT key, value, updated_at FROM preferences ORDER BY key'),
    stadiums: await q('SELECT name, city, country, capacity, team_name, is_active, rw_wins, rw_notes, is_user_edited FROM stadiums ORDER BY name, city'),
    knownClubs: await q('SELECT name, league, country FROM known_clubs ORDER BY name'),
    hallOfFame: await q('SELECT team_name, category, player_name, value, numeric_value FROM hall_of_fame ORDER BY 1, 2, 3'),
    fixtures: await q(`SELECT s.name AS save, se.name AS season, x.match_date, x.opponent, x.venue, x.competition, x.kickoff FROM upcoming_fixtures x ${season} ORDER BY 1, 3`),
    rivals: await q('SELECT s.name AS save, x.club_name, x.manager_name, x.team_name FROM save_rivals x JOIN saves s ON s.id = x.save_id ORDER BY 1, 2'),
    shownNames: await q('SELECT s.name AS save, x.player_name, x.full_name FROM player_save_full_names x JOIN saves s ON s.id = x.save_id ORDER BY 1, 2'),
    injuries: await q(`SELECT s.name AS save, p.name AS player, x.name, x.description, x.since, x.expected_return, x.recovered
                       FROM player_injuries x JOIN saves s ON s.id = x.save_id LEFT JOIN players p ON p.id = x.player_id ORDER BY 1, 3`),
    fmAliases: await q('SELECT x.fm_id, p.name AS player FROM player_fm_aliases x JOIN players p ON p.id = x.player_id ORDER BY 1'),
    // Rows hanging off no save: seasons with no spell and what they hold.
    looseSeasons: await q('SELECT name, team_name, league_name FROM seasons WHERE tenure_id IS NULL ORDER BY 1'),
    looseMatches: await q(`SELECT se.name AS season, m.opponent, m.goals_for, m.goals_against, p.name AS player, x.goals, x.rating
                           FROM matches m JOIN seasons se ON se.id = m.season_id AND se.tenure_id IS NULL
                           LEFT JOIN match_player_stats x ON x.match_id = m.id LEFT JOIN players p ON p.id = x.player_id ORDER BY 1, 2, 5`),
    looseQualifications: await q(`SELECT se.name AS season, x.position, x.competition FROM season_league_qualifications x
                                  JOIN seasons se ON se.id = x.season_id AND se.tenure_id IS NULL ORDER BY 1, 2`),
    looseTransfers: await q(`SELECT p.name AS player, se.name AS season, x.transfer_type, x.club FROM player_transfers x
                             JOIN players p ON p.id = x.player_id LEFT JOIN seasons se ON se.id = x.season_id WHERE x.save_id IS NULL ORDER BY 1, 4`),
    teamAliases: await q('SELECT alias, canonical FROM team_aliases ORDER BY 1'),
    stadiumAliases: await q('SELECT alias, canonical FROM stadium_aliases ORDER BY 1'),
    mergeDecisions: await q('SELECT pair_key, name_a, name_b FROM stadium_merge_decisions ORDER BY 1'),
    displayNames: await q('SELECT team_name, display_name FROM team_display_names ORDER BY 1'),
    shortNames: await q('SELECT team_name, short_name FROM team_short_names ORDER BY 1'),
    homeStadiums: await q('SELECT team_name, stadium_name FROM team_home_stadiums ORDER BY 1'),
    colours: await q('SELECT team_name, primary_hex, secondary_hex FROM team_color_overrides ORDER BY 1'),
    otherGrounds: await q('SELECT team_name, stadium_name, note FROM team_alternate_stadiums ORDER BY 1, 2'),
    theirPlayers: await q('SELECT team_name, player_name, position, note FROM opposition_players ORDER BY 1, 2'),
    competitionMeta: await q('SELECT competition, fm_id FROM competition_meta ORDER BY 1'),
    nameResolutions: await q('SELECT ocr_name, resolved_name FROM player_name_resolutions ORDER BY 1'),
    realH2h: await q('SELECT team_name, opponent, played, wins, draws, losses, source_note, is_user_edited FROM real_h2h ORDER BY 1, 2'),
  };
}

const TABLES = ['saves', 'tenures', 'seasons', 'players', 'matches', 'match_player_stats', 'match_goals', 'match_opposition_goals',
  'season_competitions', 'season_trophies', 'season_league_qualifications', 'team_season_qualifications',
  'team_historical_placements', 'hall_of_fame', 'player_transfers', 'league_table_snapshots', 'league_table_entries',
  'knockout_brackets', 'knockout_ties', 'stadiums', 'known_clubs', 'preferences', 'ai_texts',
  'upcoming_fixtures', 'save_rivals', 'player_save_full_names', 'player_injuries', 'player_fm_aliases',
  'team_aliases', 'stadium_aliases', 'stadium_merge_decisions', 'team_display_names', 'team_short_names',
  'team_home_stadiums', 'team_color_overrides', 'team_alternate_stadiums', 'opposition_players',
  'competition_meta', 'player_name_resolutions', 'real_h2h'];
/** Every row of every table a restore writes to, ids included. */
async function everyRow(db: Db) {
  const out: Record<string, unknown[]> = {};
  // Sorted: without an ORDER BY the engine may hand rows out in any order.
  for (const t of TABLES) out[t] = (await db.all(`SELECT * FROM ${t}`)).map((r) => JSON.stringify(r)).sort();
  return out;
}

/** A database with data of its own, as a restore target. */
async function targetWithData(): Promise<Db> {
  const db = await freshDb();
  const save = await id(db, "INSERT INTO saves (name, game_version) VALUES ('Already Here', 'FM26')");
  const tenure = await id(db, "INSERT INTO tenures (save_id, team_name) VALUES (?, 'Local FC')", save);
  await db.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', tenure, save);
  const season = await id(db, "INSERT INTO seasons (name, tenure_id, league_name) VALUES ('2024/25', ?, 'Premier League')", tenure);
  const match = await id(db, "INSERT INTO matches (season_id, opponent, competition, goals_for, goals_against) VALUES (?, 'Rival FC', 'Premier League', 3, 0)", season);
  // A player the backup also has, with details of his own here.
  const saba = await id(db, "INSERT INTO players (name, position, shirt_number) VALUES ('Dia Saba', 'ST', 99)");
  await db.run('INSERT INTO match_player_stats (match_id, player_id, goals, rating) VALUES (?, ?, 3, 9.5)', match, saba);
  await db.run("INSERT INTO season_league_qualifications (season_id, position, competition) VALUES (?, 1, 'Champions League')", season);
  await db.run("INSERT INTO preferences (key, value, updated_at) VALUES ('section-order', ?, '2026-01-01 00:00:00')", JSON.stringify(['table', 'form']));
  await db.run("INSERT INTO preferences (key, value) VALUES ('local-only-pref', 'stays')");
  // Keys the backup also has: the target's stay — except a real-world record
  // that is research here and the user's own figures in the backup.
  await db.run("INSERT INTO team_short_names (team_name, short_name) VALUES ('Backup United', 'LOCAL')");
  await db.run("INSERT INTO real_h2h (team_name, opponent, played, wins, draws, losses, source_note, is_user_edited) VALUES ('Backup United', 'Rival FC', 3, 1, 1, 1, 'research', 0)");
  return db;
}

let source: Db;
let payload: any;
beforeAll(async () => {
  source = await freshDb();
  await seedSource(source);
  // The file as the app downloads it.
  const res = await fetch(`${await serve(() => source)}/api/saves/export-all`);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename=fm_full_backup_\d{4}-\d\d-\d\d\.json$/);
  payload = await res.json();
}, 120_000);

describe('full backup: export → import into a clean database', () => {
  it('restores every section with its links', async () => {
    expect(fullBackupProblem(payload)).toBeNull();
    expect(payload.version).toBe(1);
    expect(payload.type).toBe('full-backup');
    const target = await freshDb();
    const base = await serve(() => target);
    const result = await post(base, payload);
    expect(result).toEqual({ status: 200, body: { success: true, saveId: expect.anything(), saves: 2, seasons: 3, matches: 5 } });
    expect(await imports(base)).toBe(1);

    const [was, is] = [await contents(source), await contents(target)];
    expect(is).toEqual(was);

    // The comparison above is only worth something if these are in it.
    expect(is.preferences.map((p: any) => [p.key, p.value])).toEqual([
      ['backup-only-pref', 'from the backup'],
      ['section-order', JSON.stringify(['form', 'scorers', 'table'])],
    ]);
    expect(new Date(is.preferences[1].updated_at).getFullYear()).toBe(2026);
    expect(new Date(is.preferences[1].updated_at).getMonth()).toBe(10);
    expect(is.leagueQualifications).toEqual([
      { save: 'Haifa Career', season: '2026/27', position: 1, competition: 'Champions League' },
      { save: 'Haifa Career', season: '2026/27', position: 2, competition: 'Europa League' },
      { save: 'Second Career', season: '2026/27', position: 1, competition: 'Champions League' },
      { save: 'Second Career', season: '2026/27', position: 2, competition: 'Europa League' },
    ]);
    expect(is.teamQualifications).toHaveLength(4);
    expect(is.teamQualifications).toContainEqual({ save: 'Second Career', season: '2026/27', team_name: 'Backup United', competition: 'Champions League' });
    expect(is.matches).toHaveLength(4);
    expect(is.matches[0]).toMatchObject({ save: 'Haifa Career', opponent: 'Hapoel Tel Aviv', goals_for: 2, goals_against: 1, manager_inferred: 1, pens_for: 4 });
    expect(is.playerStats).toHaveLength(8);
    expect(is.playerStats).toContainEqual(expect.objectContaining({ save: 'Second Career', opponent: 'Hapoel Tel Aviv', player: 'Dia Saba', goals: 2, rating: 8.2, minutes_played: 90 }));
    expect(is.players.find((p: any) => p.name === 'Dia Saba')).toMatchObject({ full_name: 'Dia Mohammed Saba', birth_date: '1992-11-18', shirt_number: 10, signed_in_save: 'Haifa Career' });
    expect(Number(is.players.find((p: any) => p.name === 'Dia Saba').fm_id)).toBe(5512);
    expect(is.saves).toEqual([
      { name: 'Haifa Career', game_version: 'FM27', is_archived: 0, current_team: 'Maccabi Haifa' },
      { name: 'Second Career', game_version: 'FM26', is_archived: 1, current_team: 'Backup United' },
    ]);
    expect(is.transfers).toContainEqual(expect.objectContaining({ save: 'Second Career', player: 'Reserve Keeper', season: null, transfer_type: 'Loan Out' }));

    // What a backup used to leave behind.
    expect(is.looseSeasons).toEqual([{ name: '2019/20', team_name: 'Maccabi Haifa', league_name: "Ligat Ha'Al" }]);
    expect(is.looseMatches).toEqual([{ season: '2019/20', opponent: 'Bnei Yehuda', goals_for: 1, goals_against: 0, player: 'Kenny Saief', goals: 1, rating: 7.7 }]);
    expect(is.looseQualifications).toEqual([{ season: '2019/20', position: 1, competition: 'Champions League' }]);
    expect(is.looseTransfers).toEqual([
      { player: 'Kenny Saief', season: '2019/20', transfer_type: 'Bought', club: 'Anderlecht' },
      { player: 'Omri Glazer', season: null, transfer_type: 'Free', club: 'Old Club' },
    ]);
    expect(is.players.find((p: any) => p.name === 'Unused Sub')).toMatchObject({ position: 'CM', birth_date: '2005-02-03' });
    expect(is.fmAliases.map((a: any) => [Number(a.fm_id), a.player])).toEqual([[5513, 'Dia Saba'], [9201, 'Unused Sub']]);
    expect(is.injuries).toHaveLength(2);
    expect(is.injuries[0]).toMatchObject({ save: 'Haifa Career', player: 'Injured Sub', description: 'Pulled hamstring', expected_return: '2026-09-20' });
    expect(is.fixtures).toHaveLength(2);
    expect(is.fixtures[1]).toEqual({ save: 'Second Career', season: '2026/27', match_date: '2026-09-05', opponent: 'Beitar Jerusalem', venue: 'away', competition: 'Premier League', kickoff: '20:30' });
    expect(is.rivals).toEqual([
      { save: 'Haifa Career', club_name: 'Hapoel Tel Aviv', manager_name: null, team_name: 'Maccabi Haifa' },
      { save: 'Second Career', club_name: 'Hapoel Tel Aviv', manager_name: null, team_name: 'Backup United' },
    ]);
    expect(is.shownNames).toContainEqual({ save: 'Second Career', player_name: 'Dia Saba', full_name: 'Dia Saba of Second Career' });
    expect(is.hallOfFame).toContainEqual(expect.objectContaining({ team_name: 'Nobody FC', player_name: 'Old Hero' }));
    expect(is.shortNames).toContainEqual({ team_name: 'Backup United', short_name: 'BKU' });
    expect(is.teamAliases).toContainEqual({ alias: 'Backup Utd', canonical: 'Backup United' });
    expect(is.otherGrounds).toContainEqual({ team_name: 'Backup United', stadium_name: 'Second Park', note: 'cup ties' });
    expect(is.realH2h).toContainEqual(expect.objectContaining({ team_name: 'Backup United', opponent: 'Rival FC', played: 10, is_user_edited: 1 }));
    for (const k of ['stadiumAliases', 'mergeDecisions', 'displayNames', 'homeStadiums', 'colours', 'theirPlayers', 'competitionMeta', 'nameResolutions'] as const) {
      expect(is[k].length).toBeGreaterThan(0);
    }

    // The links really were remapped: the target's ids aren't the source's.
    const sourceSeasonIds = (await source.all('SELECT DISTINCT season_id FROM season_league_qualifications')).map((r) => r.season_id);
    const targetSeasonIds = (await target.all('SELECT DISTINCT season_id FROM season_league_qualifications')).map((r) => r.season_id);
    expect(targetSeasonIds).toHaveLength(3);
    expect(sourceSeasonIds).toHaveLength(3);
    expect(sourceSeasonIds.some((s) => targetSeasonIds.includes(s))).toBe(false);
  }, 120_000);
});

describe('full backup: all or nothing', () => {
  it('rolls everything back when the second save fails, and a retry leaves one copy of each', async () => {
    const target = await targetWithData();
    const before = await everyRow(target);

    // The same database, failing on the second save's first match.
    let savesStarted = 0;
    const failing: Db = {
      ...target,
      transaction: (fn) => target.transaction((tx) => fn({
        ...tx,
        run: async (sql: string, ...params: any[]) => {
          if (/INSERT INTO saves/.test(sql)) savesStarted++;
          if (savesStarted === 2 && /INSERT INTO matches/.test(sql)) throw new Error('disk on fire');
          return tx.run(sql, ...params);
        },
      })),
    };
    let db = failing;
    const base = await serve(() => db);
    expect(await post(base, payload)).toEqual({ status: 500, body: { error: 'disk on fire' } });
    expect(savesStarted).toBe(2); // the first save had been written in full
    expect(await everyRow(target)).toEqual(before);
    expect(await imports(base)).toBe(0);

    db = target;
    expect(await post(base, payload)).toMatchObject({ status: 200, body: { success: true, saves: 2, seasons: 3, matches: 5 } });
    const after = await contents(target);
    expect(after.saves.map((s: any) => s.name)).toEqual(['Already Here', 'Haifa Career', 'Second Career']);
    expect(after.seasons).toHaveLength(3);
    expect(after.matches).toHaveLength(5);
    expect(after.playerStats).toHaveLength(9);
    expect(after.goals).toHaveLength(6);
    expect(after.looseSeasons).toHaveLength(1);
    expect(after.looseMatches).toHaveLength(1);
    expect(after.injuries).toHaveLength(2);
    expect(after.rivals).toHaveLength(2);
    expect(after.fmAliases).toHaveLength(2);
    expect(after.otherGrounds).toHaveLength(1);
    // The target's own short name stays; the user's own record beats research.
    expect(after.shortNames).toEqual([{ team_name: 'Backup United', short_name: 'LOCAL' }]);
    expect(after.realH2h.filter((r: any) => r.opponent === 'Rival FC')).toEqual([expect.objectContaining({ played: 10, wins: 6, source_note: 'my own count', is_user_edited: 1 })]);
    expect(after.leagueQualifications).toHaveLength(5);
    expect(after.teamQualifications).toHaveLength(4);
    expect(after.transfers).toHaveLength(4);
    expect(after.aiTexts).toHaveLength(2);
    expect(after.stadiums.filter((s: any) => s.name === 'Backup Park')).toHaveLength(1);
    expect(after.knownClubs.filter((c: any) => c.name === 'Backup United')).toHaveLength(1);
    expect(after.hallOfFame.filter((h: any) => h.team_name === 'Backup United')).toHaveLength(1);

    // What was here is still here: its own rows, its own player details, and
    // the preference the backup doesn't carry. The shared key takes the backup's value.
    expect(after.matches).toContainEqual(expect.objectContaining({ save: 'Already Here', opponent: 'Rival FC', goals_for: 3 }));
    expect(after.leagueQualifications).toContainEqual({ save: 'Already Here', season: '2024/25', position: 1, competition: 'Champions League' });
    expect(after.players.filter((p: any) => p.name === 'Dia Saba')).toEqual([expect.objectContaining({ position: 'ST', shirt_number: 99 })]);
    expect(after.preferences.map((p: any) => [p.key, p.value])).toEqual([
      ['backup-only-pref', 'from the backup'],
      ['local-only-pref', 'stays'],
      ['section-order', JSON.stringify(['form', 'scorers', 'table'])],
    ]);
  }, 120_000);

  it('refuses a payload it cannot read before writing anything', async () => {
    const target = await targetWithData();
    const before = await everyRow(target);
    const bad = (change: (p: any) => void) => { const p = structuredClone(payload); change(p); return p; };
    const cases: [string, any][] = [
      ['Unsupported backup version', bad((p) => { p.version = 2; })],
      ['"preferences" is not a list', bad((p) => { p.preferences = { 'section-order': '[]' }; })],
      ['has no opponent', bad((p) => { p.matches.at(-1).opponent = null; })],  // in the SECOND save
      ['has no name', bad((p) => { p.saves[1].name = ''; })],
      ['has no position', bad((p) => { p.season_league_qualifications[0].position = null; })],
      ['appears twice', bad((p) => { p.saves[1].id = p.saves[0].id; })],
      ['team_aliases[0] has no canonical', bad((p) => { p.team_aliases[0].canonical = ''; })],
      ['names no club or manager', bad((p) => { p.save_rivals[0].club_name = null; })],
      ['"player_injuries" is not a list', bad((p) => { p.player_injuries = 'none'; })],
    ];
    const base = await serve(() => target);
    for (const [message, p] of cases) {
      const res = await post(base, p);
      expect(res.status).toBe(400);
      expect(res.body.error).toContain(message);
    }
    expect((await post(base, { type: 'full-backup' })).body).toEqual({ error: 'Invalid save backup file' });
    expect(await everyRow(target)).toEqual(before);
    expect(await imports(base)).toBe(0);
  }, 120_000);
});

describe('older files', () => {
  it('imports a full backup with no version and none of the later sections', async () => {
    for (const k of ['version', 'preferences', 'season_league_qualifications', 'team_season_qualifications', 'stadiums', 'known_clubs',
      'match_opposition_goals', 'player_transfers', 'knockout_brackets', 'ai_texts', 'upcoming_fixtures', 'save_rivals',
      'player_injuries', 'player_fm_aliases', 'team_aliases', 'real_h2h']) expect(legacyBackup).not.toHaveProperty(k);
    const target = await targetWithData();
    const before = await contents(target);
    expect(await post(await serve(() => target), legacyBackup)).toMatchObject({ status: 200, body: { saves: 1, seasons: 1, matches: 1 } });
    const after = await contents(target);
    expect(after.saves).toContainEqual({ name: 'Legacy Career', game_version: null, is_archived: 0, current_team: 'Legacy Town' });
    expect(after.matches).toContainEqual(expect.objectContaining({ save: 'Legacy Career', opponent: 'Old Rovers', goals_for: 2, goals_against: 1 }));
    expect(after.playerStats.filter((r: any) => r.save === 'Legacy Career').map((r: any) => [r.player, r.goals, r.rating]))
      .toEqual([['Legacy Keeper', 0, 6.9], ['Legacy Striker', 2, 8.4]]);
    expect(after.goals.filter((g: any) => g.save === 'Legacy Career').map((g: any) => [g.scorer, g.minute, g.is_penalty])).toEqual([['Legacy Striker', 12, 0], ['Legacy Striker', 77, 1]]);
    // Sections the file doesn't have leave the target's own as they were.
    for (const k of ['preferences', 'leagueQualifications', 'teamQualifications', 'stadiums', 'knownClubs', 'rivals', 'injuries',
      'fmAliases', 'shortNames', 'realH2h', 'looseSeasons'] as const) expect(after[k]).toEqual(before[k]);
  }, 120_000);

  it('still imports a single-save file, renaming a save whose name is taken', async () => {
    const target = await freshDb();
    const base = await serve(() => target);
    const s = legacyBackup;
    const file = { type: 'save', save: { name: 'Legacy Career' }, tenures: s.tenures, seasons: s.seasons, players: s.players,
      matches: s.matches, match_player_stats: s.match_player_stats, match_goals: s.match_goals, season_competitions: s.season_competitions };
    for (let i = 0; i < 2; i++) {
      const res = await post(base, file);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(['matches', 'saveId', 'seasons', 'success']);
      expect(res.body).toMatchObject({ success: true, seasons: 1, matches: 1 });
    }
    expect((await post(base, { type: 'save', save: { name: 'x' } })).status).toBe(400);
    const after = await contents(target);
    expect(after.saves.map((x: any) => [x.name, x.current_team])).toEqual([['Legacy Career', 'Legacy Town'], ['Legacy Career (imported)', 'Legacy Town']]);
    expect(after.matches).toHaveLength(2);
    expect(after.players.filter((p: any) => p.name.startsWith('Legacy'))).toHaveLength(2);
  }, 120_000);
});

describe('one save: export → import', () => {
  it('hands out only that save, and it imports elsewhere', async () => {
    const base = await serve(() => source);
    const saveId = (await source.get("SELECT id FROM saves WHERE name = 'Second Career'")).id;
    const res = await fetch(`${base}/api/saves/${saveId}/export`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="fm_save_Second_Career_\d{4}-\d\d-\d\d\.json"$/);
    const file = await res.json() as any;
    expect(file).toMatchObject({ version: 1, type: 'save', save: { name: 'Second Career', game_version: 'FM26' } });
    expect(file.seasons).toHaveLength(1);
    expect(file.matches).toHaveLength(2);
    expect(file.match_player_stats).toHaveLength(4);
    expect((await fetch(`${base}/api/saves/999999/export`)).status).toBe(404);

    const target = await freshDb();
    expect(await post(await serve(() => target), file)).toMatchObject({ status: 200, body: { success: true, seasons: 1, matches: 2 } });
    const [was, is] = [await contents(source), await contents(target)];
    const mine = (rows: any[]) => rows.filter((r) => r.save === 'Second Career');
    // The spell it was on comes with it (not simply its last one).
    expect(is.saves.map((x: any) => [x.name, x.current_team])).toEqual([['Second Career', 'Backup United']]);
    for (const k of ['matches', 'playerStats', 'goals', 'theirGoals', 'competitions', 'trophies', 'tables', 'knockouts',
      'leagueQualifications', 'teamQualifications', 'transfers', 'fixtures', 'rivals', 'shownNames', 'injuries'] as const) {
      expect(is[k]).toEqual(mine(was[k]));
      expect(is[k].length).toBeGreaterThan(0);
    }
    // An assister with no row of his own, and men who moved or were hurt without playing.
    expect(is.goals[0]).toMatchObject({ scorer: 'Dia Saba', assister: 'Kenny Saief' });
    expect(file.players.map((p: any) => p.name).sort()).toEqual(['Dia Saba', 'Injured Sub', 'Kenny Saief', 'Omri Glazer', 'Reserve Keeper']);
    // App-wide records are not a save's to carry.
    for (const k of ['preferences', 'stadiums', 'known_clubs', 'team_aliases', 'real_h2h']) expect(file).not.toHaveProperty(k);
  }, 120_000);

  it('takes a season with no spell along with the save whose club it names', async () => {
    const base = await serve(() => source);
    const saveId = (await source.get("SELECT id FROM saves WHERE name = 'Haifa Career'")).id;
    const file = await (await fetch(`${base}/api/saves/${saveId}/export`)).json() as any;
    expect(file.seasons.map((x: any) => x.name).sort()).toEqual(['2019/20', '2026/27']);
    const other = await (await fetch(`${base}/api/saves/${(await source.get("SELECT id FROM saves WHERE name = 'Second Career'")).id}/export`)).json() as any;
    expect(other.seasons.map((x: any) => x.name)).toEqual(['2026/27']);

    const target = await freshDb();
    expect(await post(await serve(() => target), file)).toMatchObject({ status: 200, body: { success: true, seasons: 2, matches: 3 } });
    const [was, is] = [await contents(source), await contents(target)];
    for (const k of ['looseSeasons', 'looseMatches', 'looseQualifications'] as const) expect(is[k]).toEqual(was[k]);
  }, 120_000);
});
