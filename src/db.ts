import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Use DB_PATH environment variable if available (useful for Render persistent disks),
// otherwise default to fm_stats.db in the current directory.
const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'fm_stats.db');

// Ensure the directory exists if using a custom path
if (process.env.DB_PATH) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const db = new Database(dbPath);

// Initialize database schema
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
`);

// Add match_date column if it doesn't exist
try {
  db.prepare('ALTER TABLE matches ADD COLUMN match_date TEXT').run();
} catch (e: any) {
  // Ignore error if column already exists
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding match_date column:', e);
  }
}

// Add position column to players if it doesn't exist
try {
  db.prepare('ALTER TABLE players ADD COLUMN position TEXT').run();
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding position column:', e);
  }
}

export default db;
