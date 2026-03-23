import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'fm_stats.db');

if (process.env.DB_PATH) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const db = new Database(dbPath);

db.exec(`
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
`);

// Migration guards - each column added safely if it doesn't already exist
const migrations = [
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
  { sql: 'ALTER TABLE match_goals ADD COLUMN assist_player_id INTEGER', label: 'assist_player_id' },
];

for (const migration of migrations) {
  try {
    db.prepare(migration.sql).run();
  } catch (e: any) {
    if (!e.message.includes('duplicate column name')) {
      console.error(`Error running migration (${migration.label}):`, e);
    }
  }
}

// Verify all migration columns exist using PRAGMA table_info
const expectedColumns: Record<string, string[]> = {
  matches: ['match_date', 'shots_on_target', 'total_shots', 'penalties_won', 'penalties_scored', 'corners', 'fouls', 'crosses_completed', 'crosses_total', 'clear_cut_chances', 'pass_accuracy', 'woodwork', 'final_third_passes', 'offsides', 'own_goals', 'venue', 'opponent_manager', 'opponent_formation', 'has_advanced_stats'],
  players: ['position'],
  seasons: ['team_name', 'team_color'],
  match_player_stats: ['rating', 'yellow_cards', 'red_cards'],
  match_goals: ['is_penalty', 'og_player_name', 'assist_player_id'],
};

for (const [table, columns] of Object.entries(expectedColumns)) {
  const existingCols = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
  const existingNames = new Set(existingCols.map((c: any) => c.name));
  for (const col of columns) {
    if (!existingNames.has(col)) {
      console.warn(`[db] Missing column "${col}" in table "${table}" — attempting re-migration`);
      const migration = migrations.find(m => m.label === col);
      if (migration) {
        try {
          db.prepare(migration.sql).run();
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
  const cols = db.prepare('PRAGMA table_info(season_trophies)').all() as any[];
  const hasSeasonLabel = cols.some((c: any) => c.name === 'season_label');
  const seasonIdCol = cols.find((c: any) => c.name === 'season_id');
  const seasonIdNotNull = seasonIdCol && seasonIdCol.notnull === 1;

  if (!hasSeasonLabel || seasonIdNotNull) {
    db.transaction(() => {
      db.exec(`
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

// Migrate venue values from Hebrew to English
const venueMigrations: [string, string][] = [
  ['בית', 'home'],
  ['משחק בית', 'home'],
  ['חוץ', 'away'],
  ['משחק חוץ', 'away'],
  ['ניטרלי', 'neutral'],
];

for (const [from, to] of venueMigrations) {
  try {
    db.prepare('UPDATE matches SET venue = ? WHERE venue = ?').run(to, from);
  } catch (e: any) { /* table may not exist yet */ }
}

// Migrate competition names to English
// Maps both Hebrew originals and any previously-migrated English names to final values
const competitionMigrations: [string, string][] = [
  ['ליגת העל', "Ligat Ha'Al"],
  ['Premier League', "Ligat Ha'Al"],
  ['גביע המדינה', 'State Cup'],
  ['גביע הטוטו', 'Toto Cup'],
  ['ליגת האלופות', 'Champions League'],
  ['מוקדמות ליגת האלופות', 'CL Qualifiers'],
  ['אלוף האלופים', 'Super Cup'],
];

for (const [from, to] of competitionMigrations) {
  if (from === to) continue;
  try {
    db.prepare('UPDATE matches SET competition = ? WHERE competition = ?').run(to, from);
  } catch (e: any) { /* table may not exist yet */ }
  try {
    // Use OR IGNORE to skip rows that would violate UNIQUE(season_id, competition)
    db.prepare('UPDATE OR IGNORE season_competitions SET competition = ? WHERE competition = ?').run(to, from);
    // Delete leftover rows that couldn't be renamed due to duplicate
    db.prepare('DELETE FROM season_competitions WHERE competition = ?').run(from);
  } catch (e: any) { /* table may not exist yet */ }
  try {
    db.prepare('UPDATE OR IGNORE season_trophies SET competition = ? WHERE competition = ?').run(to, from);
    db.prepare('DELETE FROM season_trophies WHERE competition = ?').run(from);
  } catch (e: any) { /* table may not exist yet */ }
}

export default db;
