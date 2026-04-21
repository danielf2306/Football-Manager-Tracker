import { type Db, createSqliteDb, createPgDb } from './db-wrapper.ts';
import fs from 'fs';

export type { Db, DbClient, DbRunResult } from './db-wrapper.ts';

// Startup logger: writes to ELECTRON_STARTUP_LOG if set
function dbStartupLog(msg: string) {
  const logPath = process.env.ELECTRON_STARTUP_LOG;
  if (logPath) {
    try { fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
  }
  console.log(msg);
}

// ─── PostgreSQL Schema (all columns included from the start) ────────────────

const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS seasons (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    team_name TEXT,
    team_color TEXT
  );

  CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    position TEXT,
    retired INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS matches (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    opponent TEXT NOT NULL,
    competition TEXT NOT NULL,
    goals_for INTEGER DEFAULT 0,
    goals_against INTEGER DEFAULT 0,
    possession REAL DEFAULT 0,
    xg REAL DEFAULT 0,
    oppda REAL DEFAULT 0,
    shot_conversion REAL DEFAULT 0,
    match_date TEXT,
    shots_on_target INTEGER DEFAULT 0,
    total_shots INTEGER DEFAULT 0,
    penalties_won INTEGER DEFAULT 0,
    penalties_scored INTEGER DEFAULT 0,
    corners INTEGER DEFAULT 0,
    fouls INTEGER DEFAULT 0,
    crosses_completed INTEGER DEFAULT 0,
    crosses_total INTEGER DEFAULT 0,
    clear_cut_chances INTEGER DEFAULT 0,
    pass_accuracy REAL DEFAULT 0,
    woodwork INTEGER DEFAULT 0,
    final_third_passes INTEGER DEFAULT 0,
    offsides INTEGER DEFAULT 0,
    own_goals INTEGER DEFAULT 0,
    venue TEXT DEFAULT 'home',
    opponent_manager TEXT,
    opponent_formation TEXT,
    has_advanced_stats INTEGER DEFAULT 1,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS match_player_stats (
    id SERIAL PRIMARY KEY,
    match_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    goals INTEGER DEFAULT 0,
    assists INTEGER DEFAULT 0,
    rating REAL DEFAULT 0,
    yellow_cards INTEGER DEFAULT 0,
    red_cards INTEGER DEFAULT 0,
    FOREIGN KEY (match_id) REFERENCES matches (id),
    FOREIGN KEY (player_id) REFERENCES players (id)
  );

  CREATE TABLE IF NOT EXISTS match_goals (
    id SERIAL PRIMARY KEY,
    match_id INTEGER NOT NULL,
    player_id INTEGER,
    minute INTEGER,
    is_own_goal INTEGER DEFAULT 0,
    is_penalty INTEGER DEFAULT 0,
    og_player_name TEXT,
    assist_player_id INTEGER,
    FOREIGN KEY (match_id) REFERENCES matches (id),
    FOREIGN KEY (player_id) REFERENCES players (id)
  );

  CREATE TABLE IF NOT EXISTS season_competitions (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, competition)
  );

  CREATE TABLE IF NOT EXISTS season_trophies (
    id SERIAL PRIMARY KEY,
    season_id INTEGER,
    competition TEXT NOT NULL,
    result TEXT NOT NULL,
    details TEXT,
    season_label TEXT,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS league_table_snapshots (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    matches_played_at_upload INTEGER NOT NULL,
    label TEXT,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS league_table_entries (
    id SERIAL PRIMARY KEY,
    snapshot_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    matches_played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    goals_for INTEGER NOT NULL DEFAULT 0,
    goals_against INTEGER NOT NULL DEFAULT 0,
    goal_difference INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    info_marker TEXT,
    FOREIGN KEY (snapshot_id) REFERENCES league_table_snapshots (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS season_league_qualifications (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, position)
  );

  CREATE TABLE IF NOT EXISTS team_season_qualifications (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, team_name, competition)
  );

  CREATE TABLE IF NOT EXISTS team_historical_placements (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    division TEXT NOT NULL,
    position INTEGER,
    notes TEXT,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, team_name)
  );
`;

// ─── SQLite Schema (base tables, migrations add columns) ────────────────────

const SQLITE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS seasons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    opponent TEXT NOT NULL,
    competition TEXT NOT NULL,
    goals_for INTEGER DEFAULT 0,
    goals_against INTEGER DEFAULT 0,
    possession REAL DEFAULT 0,
    xg REAL DEFAULT 0,
    oppda REAL DEFAULT 0,
    shot_conversion REAL DEFAULT 0,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS match_player_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    goals INTEGER DEFAULT 0,
    assists INTEGER DEFAULT 0,
    FOREIGN KEY (match_id) REFERENCES matches (id),
    FOREIGN KEY (player_id) REFERENCES players (id)
  );

  CREATE TABLE IF NOT EXISTS match_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    player_id INTEGER,
    minute INTEGER,
    is_own_goal INTEGER DEFAULT 0,
    FOREIGN KEY (match_id) REFERENCES matches (id),
    FOREIGN KEY (player_id) REFERENCES players (id)
  );

  CREATE TABLE IF NOT EXISTS season_competitions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, competition)
  );

  CREATE TABLE IF NOT EXISTS season_trophies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    competition TEXT NOT NULL,
    result TEXT NOT NULL,
    details TEXT,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, competition)
  );

  CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`;

// ─── SQLite Migrations ──────────────────────────────────────────────────────

const SQLITE_MIGRATIONS = [
  { sql: 'ALTER TABLE matches ADD COLUMN match_date TEXT', label: 'match_date' },
  { sql: 'ALTER TABLE players ADD COLUMN position TEXT', label: 'position' },
  { sql: 'ALTER TABLE players ADD COLUMN retired INTEGER DEFAULT 0', label: 'retired' },
  { sql: 'ALTER TABLE seasons ADD COLUMN team_name TEXT', label: 'team_name' },
  { sql: 'ALTER TABLE seasons ADD COLUMN team_color TEXT', label: 'team_color' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN rating REAL DEFAULT 0', label: 'rating' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN yellow_cards INTEGER DEFAULT 0', label: 'yellow_cards' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN red_cards INTEGER DEFAULT 0', label: 'red_cards' },
  { sql: 'ALTER TABLE match_goals ADD COLUMN is_penalty INTEGER DEFAULT 0', label: 'is_penalty' },
  { sql: 'ALTER TABLE matches ADD COLUMN shots_on_target INTEGER DEFAULT 0', label: 'shots_on_target' },
  { sql: 'ALTER TABLE matches ADD COLUMN total_shots INTEGER DEFAULT 0', label: 'total_shots' },
  { sql: 'ALTER TABLE matches ADD COLUMN penalties_won INTEGER DEFAULT 0', label: 'penalties_won' },
  { sql: 'ALTER TABLE matches ADD COLUMN penalties_scored INTEGER DEFAULT 0', label: 'penalties_scored' },
  { sql: 'ALTER TABLE matches ADD COLUMN corners INTEGER DEFAULT 0', label: 'corners' },
  { sql: 'ALTER TABLE matches ADD COLUMN fouls INTEGER DEFAULT 0', label: 'fouls' },
  { sql: 'ALTER TABLE matches ADD COLUMN crosses_completed INTEGER DEFAULT 0', label: 'crosses_completed' },
  { sql: 'ALTER TABLE matches ADD COLUMN crosses_total INTEGER DEFAULT 0', label: 'crosses_total' },
  { sql: 'ALTER TABLE matches ADD COLUMN clear_cut_chances INTEGER DEFAULT 0', label: 'clear_cut_chances' },
  { sql: 'ALTER TABLE matches ADD COLUMN pass_accuracy REAL DEFAULT 0', label: 'pass_accuracy' },
  { sql: 'ALTER TABLE matches ADD COLUMN woodwork INTEGER DEFAULT 0', label: 'woodwork' },
  { sql: 'ALTER TABLE matches ADD COLUMN final_third_passes INTEGER DEFAULT 0', label: 'final_third_passes' },
  { sql: 'ALTER TABLE matches ADD COLUMN offsides INTEGER DEFAULT 0', label: 'offsides' },
  { sql: 'ALTER TABLE matches ADD COLUMN own_goals INTEGER DEFAULT 0', label: 'own_goals' },
  { sql: 'ALTER TABLE match_goals ADD COLUMN og_player_name TEXT', label: 'og_player_name' },
  { sql: "ALTER TABLE matches ADD COLUMN venue TEXT DEFAULT 'home'", label: 'venue' },
  { sql: 'ALTER TABLE matches ADD COLUMN opponent_manager TEXT', label: 'opponent_manager' },
  { sql: 'ALTER TABLE matches ADD COLUMN opponent_formation TEXT', label: 'opponent_formation' },
  { sql: 'ALTER TABLE matches ADD COLUMN has_advanced_stats INTEGER DEFAULT 1', label: 'has_advanced_stats' },
  { sql: 'ALTER TABLE match_goals ADD COLUMN assist_player_id INTEGER', label: 'assist_player_id' },
  { sql: 'ALTER TABLE league_table_entries ADD COLUMN info_marker TEXT', label: 'info_marker' },
];

// Hall of Fame table creation (separate because it's a full CREATE TABLE, not ALTER)
const HALL_OF_FAME_SCHEMA = `
  CREATE TABLE IF NOT EXISTS hall_of_fame (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_name TEXT NOT NULL,
    category TEXT NOT NULL,
    player_name TEXT,
    value TEXT,
    numeric_value INTEGER DEFAULT 0,
    detail TEXT,
    shirt_number INTEGER,
    is_from_fm INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`;

// League-table snapshot tables (new feature: OCR league table uploads)
const LEAGUE_TABLE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS league_table_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    matches_played_at_upload INTEGER NOT NULL,
    label TEXT,
    uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS league_table_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    matches_played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    draws INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    goals_for INTEGER NOT NULL DEFAULT 0,
    goals_against INTEGER NOT NULL DEFAULT 0,
    goal_difference INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    info_marker TEXT,
    FOREIGN KEY (snapshot_id) REFERENCES league_table_snapshots (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS season_league_qualifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, position)
  );

  CREATE TABLE IF NOT EXISTS team_season_qualifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    competition TEXT NOT NULL,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, team_name, competition)
  );

  CREATE TABLE IF NOT EXISTS team_historical_placements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    division TEXT NOT NULL,
    position INTEGER,
    notes TEXT,
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, team_name)
  );
`;

// Maccabi Haifa historical seed data
const MACCABI_HAIFA_SEED = [
  // Top Scorers All Time (league goals)
  { team: 'מכבי חיפה', category: 'top_scorer', player: 'Zahi Armeli', value: '90 league goals', num: 90, shirt: 9, detail: '1980-1992' },
  { team: 'מכבי חיפה', category: 'top_scorer', player: 'Yaniv Katan', value: '73 league goals', num: 73, shirt: 7, detail: '1998-2008, 2010-2013' },
  { team: 'מכבי חיפה', category: 'top_scorer', player: 'Reuven Atar', value: '68 league goals', num: 68, shirt: 11, detail: '1990-1998' },

  // Most Appearances
  { team: 'מכבי חיפה', category: 'most_appearances', player: 'Alon Harazi', value: '495 league apps', num: 495, shirt: 3, detail: '1988-2006' },
  { team: 'מכבי חיפה', category: 'most_appearances', player: 'Nir Davidovich', value: '378 league apps', num: 378, shirt: 1, detail: '1996-2014' },
  { team: 'מכבי חיפה', category: 'most_appearances', player: 'Yaniv Katan', value: '350 league apps', num: 350, shirt: 7, detail: '1998-2008, 2010-2013' },

  // Club Legends
  { team: 'מכבי חיפה', category: 'legend', player: 'Alon Harazi', value: 'Club Legend', num: 0, shirt: 3, detail: 'Most appearances in club history - 495 apps, 29 goals' },
  { team: 'מכבי חיפה', category: 'legend', player: 'Zahi Armeli', value: 'Club Legend', num: 0, shirt: 9, detail: 'All-time top scorer - 90 league goals' },
  { team: 'מכבי חיפה', category: 'legend', player: 'Yaniv Katan', value: 'Club Legend', num: 0, shirt: 7, detail: 'Champions League hero, 350 apps, 73 goals' },
  { team: 'מכבי חיפה', category: 'legend', player: 'Nir Davidovich', value: 'Club Legend', num: 0, shirt: 1, detail: 'Legendary goalkeeper - 378 league appearances' },
  { team: 'מכבי חיפה', category: 'legend', player: 'Reuven Atar', value: 'Club Legend', num: 0, shirt: 11, detail: '68 league goals, part of the golden era' },

  // Trophies
  { team: 'מכבי חיפה', category: 'trophy_league', player: null, value: "Ligat Ha'Al", num: 15, shirt: null, detail: '1984, 1985, 1989, 1991, 1994, 2001, 2002, 2004, 2005, 2006, 2009, 2011, 2021, 2022, 2023' },
  { team: 'מכבי חיפה', category: 'trophy_cup', player: null, value: 'State Cup', num: 6, shirt: null, detail: '1962, 1991, 1993, 1995, 1998, 2016' },
  { team: 'מכבי חיפה', category: 'trophy_toto', player: null, value: 'Toto Cup', num: 5, shirt: null, detail: '1994, 2002, 2006, 2008, 2021' },
  { team: 'מכבי חיפה', category: 'trophy_super', player: null, value: 'Super Cup', num: 5, shirt: null, detail: '1964, 1986, 1990, 2022, 2024' },

  // Club Records
  { team: 'מכבי חיפה', category: 'record', player: null, value: 'Most wins in a season', num: 28, shirt: null, detail: '1993/94 season' },
  { team: 'מכבי חיפה', category: 'record', player: null, value: 'Longest unbeaten run (league)', num: 46, shirt: null, detail: '46 matches, 1993-1995' },
  { team: 'מכבי חיפה', category: 'record', player: null, value: 'Best league win rate', num: 81, shirt: null, detail: '81% win rate, 1993/94' },
  { team: 'מכבי חיפה', category: 'record', player: 'Zahi Armeli', value: 'Most goals in a season', num: 25, shirt: 9, detail: '25 goals, 1987/88' },
];

// ─── Data Migrations (venue/competition name translations) ──────────────────

const VENUE_MIGRATIONS: [string, string][] = [
  ['בית', 'home'],
  ['משחק בית', 'home'],
  ['חוץ', 'away'],
  ['משחק חוץ', 'away'],
  ['ניטרלי', 'neutral'],
];

const COMPETITION_MIGRATIONS: [string, string][] = [
  ['ליגת העל', "Ligat Ha'Al"],
  ['Premier League', "Ligat Ha'Al"],
  ['גביע המדינה', 'State Cup'],
  ['גביע הטוטו', 'Toto Cup'],
  ['ליגת האלופות', 'Champions League'],
  ['מוקדמות ליגת האלופות', 'CL Qualifiers'],
  ['אלוף האלופים', 'Super Cup'],
];

// ─── Initialization Functions ───────────────────────────────────────────────

async function initSqliteDb(): Promise<Db> {
  dbStartupLog('[db] Loading better-sqlite3...');
  const Database = (await import('better-sqlite3')).default;
  dbStartupLog('[db] better-sqlite3 loaded');
  const path = await import('path');

  const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'fm_stats.db');
  dbStartupLog('[db] DB path: ' + dbPath);

  if (process.env.DB_PATH) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const sqliteDb = new Database(dbPath);
  const db = createSqliteDb(sqliteDb);

  // Create base tables
  await db.exec(SQLITE_SCHEMA);

  // Create Hall of Fame table
  await db.exec(HALL_OF_FAME_SCHEMA);

  // Create league table snapshot tables
  await db.exec(LEAGUE_TABLE_SCHEMA);

  // Seed Hall of Fame data if empty
  try {
    const hofCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM hall_of_fame').get() as any;
    if (hofCount.count === 0 && MACCABI_HAIFA_SEED.length > 0) {
      const insertStmt = sqliteDb.prepare('INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)');
      const insertMany = sqliteDb.transaction(() => {
        MACCABI_HAIFA_SEED.forEach((s, i) => {
          insertStmt.run(s.team, s.category, s.player, s.value, s.num, s.detail, s.shirt, i);
        });
      });
      insertMany();
      console.log(`[db] Seeded ${MACCABI_HAIFA_SEED.length} Hall of Fame records`);
    }
  } catch (e: any) {
    console.warn('[db] Hall of Fame seed error:', e.message);
  }

  // Run column migrations
  for (const migration of SQLITE_MIGRATIONS) {
    try {
      sqliteDb.prepare(migration.sql).run();
    } catch (e: any) {
      if (!e.message.includes('duplicate column name')) {
        console.error(`Error running migration (${migration.label}):`, e);
      }
    }
  }

  // Verify migration columns exist
  const expectedColumns: Record<string, string[]> = {
    matches: ['match_date', 'shots_on_target', 'total_shots', 'penalties_won', 'penalties_scored', 'corners', 'fouls', 'crosses_completed', 'crosses_total', 'clear_cut_chances', 'pass_accuracy', 'woodwork', 'final_third_passes', 'offsides', 'own_goals', 'venue', 'opponent_manager', 'opponent_formation', 'has_advanced_stats'],
    players: ['position', 'retired'],
    seasons: ['team_name', 'team_color'],
    match_player_stats: ['rating', 'yellow_cards', 'red_cards'],
    match_goals: ['is_penalty', 'og_player_name', 'assist_player_id'],
  };

  for (const [table, columns] of Object.entries(expectedColumns)) {
    const existingCols = sqliteDb.prepare(`PRAGMA table_info(${table})`).all() as any[];
    const existingNames = new Set(existingCols.map((c: any) => c.name));
    for (const col of columns) {
      if (!existingNames.has(col)) {
        console.warn(`[db] Missing column "${col}" in table "${table}" — attempting re-migration`);
        const migration = SQLITE_MIGRATIONS.find(m => m.label === col);
        if (migration) {
          try {
            sqliteDb.prepare(migration.sql).run();
            console.log(`[db] Successfully added column "${col}" to "${table}"`);
          } catch (e: any) {
            console.error(`[db] CRITICAL: Failed to add column "${col}" to "${table}":`, e.message);
          }
        }
      }
    }
  }

  // Migrate season_trophies to allow nullable season_id and add season_label
  try {
    const cols = sqliteDb.prepare('PRAGMA table_info(season_trophies)').all() as any[];
    const hasSeasonLabel = cols.some((c: any) => c.name === 'season_label');
    const seasonIdCol = cols.find((c: any) => c.name === 'season_id');
    const seasonIdNotNull = seasonIdCol && seasonIdCol.notnull === 1;

    if (!hasSeasonLabel || seasonIdNotNull) {
      sqliteDb.transaction(() => {
        sqliteDb.exec(`
          CREATE TABLE IF NOT EXISTS season_trophies_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            season_id INTEGER,
            competition TEXT NOT NULL,
            result TEXT NOT NULL,
            details TEXT,
            season_label TEXT,
            FOREIGN KEY (season_id) REFERENCES seasons (id)
          );
          INSERT OR IGNORE INTO season_trophies_new (id, season_id, competition, result, details)
            SELECT id, season_id, competition, result, details FROM season_trophies;
          DROP TABLE season_trophies;
          ALTER TABLE season_trophies_new RENAME TO season_trophies;
        `);
      })();
      console.log('[db] Migrated season_trophies: season_id now nullable, added season_label');
    }
  } catch (e: any) {
    if (!e.message.includes('no such table')) {
      console.error('[db] Error migrating season_trophies:', e.message);
    }
  }

  // Run data migrations
  await runDataMigrations(db);

  return db;
}

export async function initPgDb(): Promise<Db> {
  const { Pool } = await import('pg');

  // Remove channel_binding from connection string (not supported by node-pg)
  let connectionString = process.env.DATABASE_URL!;
  connectionString = connectionString.replace(/[&?]channel_binding=[^&]*/, '');

  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
  });

  const db = createPgDb(pool);

  // Create tables (all columns included from the start)
  await db.exec(PG_SCHEMA);

  console.log('[db] PostgreSQL schema initialized');

  // Add assist_player_id to match_goals if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE match_goals ADD COLUMN IF NOT EXISTS assist_player_id INTEGER`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add info_marker to league_table_entries if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE league_table_entries ADD COLUMN IF NOT EXISTS info_marker TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Run data migrations (safe to run on empty DB)
  await runDataMigrations(db);

  return db;
}

async function runDataMigrations(db: Db): Promise<void> {
  // Migrate venue values from Hebrew to English
  for (const [from, to] of VENUE_MIGRATIONS) {
    try {
      await db.run('UPDATE matches SET venue = ? WHERE venue = ?', to, from);
    } catch (e: any) { /* table may not exist yet */ }
  }

  // Migrate competition names to English
  for (const [from, to] of COMPETITION_MIGRATIONS) {
    if (from === to) continue;
    try {
      await db.run('UPDATE matches SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      // For SQLite: UPDATE OR IGNORE; for PG: wrapper handles conversion
      await db.run('UPDATE OR IGNORE season_competitions SET competition = ? WHERE competition = ?', to, from);
      await db.run('DELETE FROM season_competitions WHERE competition = ?', from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('UPDATE OR IGNORE season_trophies SET competition = ? WHERE competition = ?', to, from);
      await db.run('DELETE FROM season_trophies WHERE competition = ?', from);
    } catch (e: any) { /* ignore */ }
  }
}

// ─── Main Export ────────────────────────────────────────────────────────────

export async function initDb(): Promise<Db> {
  // Always use SQLite as the primary DB for instant local performance.
  // If DATABASE_URL is set, Neon PG is used only for background sync (see server.ts).
  dbStartupLog('[db] Using SQLite (local primary)');
  const sqliteDb = await initSqliteDb();
  dbStartupLog('[db] SQLite initialized successfully');

  // If DATABASE_URL is set and SQLite is empty, pull data from PG (with timeout)
  if (process.env.DATABASE_URL) {
    try {
      const seasonCount = await sqliteDb.get('SELECT COUNT(*) as count FROM seasons') as { count: number };
      dbStartupLog('[db] SQLite season count: ' + seasonCount.count);
      if (seasonCount.count === 0) {
        dbStartupLog('[db] SQLite is empty, attempting to pull data from PostgreSQL...');
        // Race PG pull against a 15-second timeout to prevent hanging on slow/unreachable PG
        const pgPullResult = await Promise.race([
          (async () => {
            const pgDb = await initPgDb();
            await pullFromPg(pgDb, sqliteDb);
            pgDb.close();
            return 'success' as const;
          })(),
          new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 15000)),
        ]);
        if (pgPullResult === 'timeout') {
          dbStartupLog('[db] PG pull timed out after 15s — continuing with empty SQLite');
        } else {
          dbStartupLog('[db] Successfully pulled data from PostgreSQL to SQLite');
        }
      } else {
        dbStartupLog('[db] SQLite has data, skipping PG pull');
      }
    } catch (err: any) {
      dbStartupLog('[db] PG pull failed (continuing with empty SQLite): ' + err.message);
    }
  }

  dbStartupLog('[db] initDb complete');
  return sqliteDb;
}

// Convert PG values (Date objects, booleans) to SQLite-compatible types
function toSqlite(val: any): string | number | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val;
}

async function pullFromPg(pgDb: Db, sqliteDb: Db): Promise<void> {
  // Pull all tables from PG into SQLite
  const seasons = await pgDb.all('SELECT * FROM seasons') as any[];
  const players = await pgDb.all('SELECT * FROM players') as any[];
  const matches = await pgDb.all('SELECT * FROM matches') as any[];
  const matchPlayerStats = await pgDb.all('SELECT * FROM match_player_stats') as any[];
  const matchGoals = await pgDb.all('SELECT * FROM match_goals') as any[];

  let seasonCompetitions: any[] = [];
  let seasonTrophies: any[] = [];
  let preferences: any[] = [];
  try { seasonCompetitions = await pgDb.all('SELECT * FROM season_competitions') as any[]; } catch (_) {}
  try { seasonTrophies = await pgDb.all('SELECT * FROM season_trophies') as any[]; } catch (_) {}
  try { preferences = await pgDb.all('SELECT * FROM preferences') as any[]; } catch (_) {}

  console.log(`[db] Pulling from PG: ${seasons.length} seasons, ${players.length} players, ${matches.length} matches`);

  await sqliteDb.transaction(async (tx) => {
    for (const s of seasons) {
      await tx.run('INSERT OR IGNORE INTO seasons (id, name, created_at, team_name, team_color) VALUES (?, ?, ?, ?, ?)',
        s.id, s.name, toSqlite(s.created_at), s.team_name || null, s.team_color || null);
    }
    for (const p of players) {
      await tx.run('INSERT OR IGNORE INTO players (id, name, position) VALUES (?, ?, ?)',
        p.id, p.name, p.position || null);
    }
    for (const m of matches) {
      await tx.run(`INSERT OR IGNORE INTO matches (id, season_id, opponent, competition, goals_for, goals_against,
        possession, xg, oppda, shot_conversion, match_date, created_at, shots_on_target, total_shots,
        penalties_won, penalties_scored, corners, fouls, crosses_completed, crosses_total,
        clear_cut_chances, pass_accuracy, woodwork, final_third_passes, offsides, own_goals,
        venue, opponent_manager, opponent_formation, has_advanced_stats)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.id, m.season_id, m.opponent, m.competition,
        m.goals_for || 0, m.goals_against || 0, m.possession || 0, m.xg || 0, m.oppda || 0, m.shot_conversion || 0,
        toSqlite(m.match_date), toSqlite(m.created_at),
        m.shots_on_target || 0, m.total_shots || 0, m.penalties_won || 0, m.penalties_scored || 0,
        m.corners || 0, m.fouls || 0, m.crosses_completed || 0, m.crosses_total || 0,
        m.clear_cut_chances || 0, m.pass_accuracy || 0, m.woodwork || 0, m.final_third_passes || 0,
        m.offsides || 0, m.own_goals || 0,
        m.venue || 'home', m.opponent_manager || null, m.opponent_formation || null, m.has_advanced_stats ?? 1);
    }
    for (const mps of matchPlayerStats) {
      await tx.run('INSERT OR IGNORE INTO match_player_stats (id, match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        mps.id, mps.match_id, mps.player_id, mps.goals || 0, mps.assists || 0, mps.rating || 0, mps.yellow_cards || 0, mps.red_cards || 0);
    }
    for (const g of matchGoals) {
      await tx.run('INSERT OR IGNORE INTO match_goals (id, match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        g.id, g.match_id, g.player_id || null, g.minute || null, g.is_own_goal || 0, g.is_penalty || 0, g.og_player_name || null, g.assist_player_id || null);
    }
    for (const c of seasonCompetitions) {
      await tx.run('INSERT OR IGNORE INTO season_competitions (id, season_id, competition) VALUES (?, ?, ?)',
        c.id, c.season_id, c.competition);
    }
    for (const t of seasonTrophies) {
      await tx.run('INSERT OR IGNORE INTO season_trophies (id, season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?, ?)',
        t.id, t.season_id, t.competition, t.result, t.details || null, t.season_label || null);
    }
    for (const pref of preferences) {
      await tx.run('INSERT OR IGNORE INTO preferences (key, value, updated_at) VALUES (?, ?, ?)',
        pref.key, pref.value, toSqlite(pref.updated_at));
    }
  });
}
