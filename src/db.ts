import { type Db, createSqliteDb, createPgDb } from './db-wrapper.ts';

export type { Db, DbClient, DbRunResult } from './db-wrapper.ts';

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
    position TEXT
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
`;

// ─── SQLite Migrations ──────────────────────────────────────────────────────

const SQLITE_MIGRATIONS = [
  { sql: 'ALTER TABLE matches ADD COLUMN match_date TEXT', label: 'match_date' },
  { sql: 'ALTER TABLE players ADD COLUMN position TEXT', label: 'position' },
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
  const Database = (await import('better-sqlite3')).default;
  const path = await import('path');
  const fs = await import('fs');

  const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'fm_stats.db');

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
    players: ['position'],
    seasons: ['team_name', 'team_color'],
    match_player_stats: ['rating', 'yellow_cards', 'red_cards'],
    match_goals: ['is_penalty', 'og_player_name'],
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

async function initPgDb(): Promise<Db> {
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
  if (process.env.DATABASE_URL) {
    console.log('[db] Using PostgreSQL (DATABASE_URL detected)');
    try {
      const pgDb = await initPgDb();
      console.log('[db] PostgreSQL connected successfully');
      return pgDb;
    } catch (err: any) {
      console.error('[db] PostgreSQL connection failed:', err.message);
      console.log('[db] Falling back to SQLite');
      return initSqliteDb();
    }
  } else {
    console.log('[db] Using SQLite');
    return initSqliteDb();
  }
}
