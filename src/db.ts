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
  CREATE TABLE IF NOT EXISTS saves (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    current_tenure_id INTEGER,
    is_archived INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS tenures (
    id SERIAL PRIMARY KEY,
    save_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    team_color TEXT,
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (save_id) REFERENCES saves (id)
  );

  CREATE TABLE IF NOT EXISTS seasons (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    team_name TEXT,
    team_color TEXT,
    tenure_id INTEGER,
    FOREIGN KEY (tenure_id) REFERENCES tenures (id)
  );

  CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    position TEXT,
    retired INTEGER DEFAULT 0,
    birth_date TEXT,
    secondary_positions TEXT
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
    stadium TEXT,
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
    position TEXT,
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

  CREATE TABLE IF NOT EXISTS hall_of_fame (
    id SERIAL PRIMARY KEY,
    team_name TEXT NOT NULL,
    category TEXT NOT NULL,
    player_name TEXT,
    value TEXT,
    numeric_value INTEGER DEFAULT 0,
    detail TEXT,
    shirt_number INTEGER,
    is_from_fm INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS player_transfers (
    id SERIAL PRIMARY KEY,
    player_id INTEGER NOT NULL,
    season_id INTEGER,
    transfer_type TEXT NOT NULL,
    club TEXT,
    fee TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (player_id) REFERENCES players (id),
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS known_clubs (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    league TEXT,
    country TEXT
  );

  CREATE TABLE IF NOT EXISTS stadiums (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT,
    country TEXT,
    capacity INTEGER,
    team_name TEXT,
    is_active INTEGER DEFAULT 1,
    UNIQUE(name, city)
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

  CREATE TABLE IF NOT EXISTS saves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    current_tenure_id INTEGER,
    is_archived INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS tenures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    save_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    team_color TEXT,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (save_id) REFERENCES saves (id)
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
  { sql: 'ALTER TABLE seasons ADD COLUMN tenure_id INTEGER', label: 'tenure_id' },
  { sql: 'ALTER TABLE saves ADD COLUMN current_tenure_id INTEGER', label: 'current_tenure_id' },
  { sql: 'ALTER TABLE saves ADD COLUMN is_archived INTEGER DEFAULT 0', label: 'is_archived' },
  { sql: 'ALTER TABLE players ADD COLUMN signed_from TEXT', label: 'signed_from' },
  { sql: 'ALTER TABLE players ADD COLUMN transfer_type TEXT', label: 'transfer_type' },
  { sql: 'ALTER TABLE players ADD COLUMN transfer_fee TEXT', label: 'transfer_fee' },
  { sql: 'ALTER TABLE players ADD COLUMN signed_season_id INTEGER', label: 'signed_season_id' },
  { sql: 'ALTER TABLE players ADD COLUMN left_to TEXT', label: 'left_to' },
  { sql: 'ALTER TABLE players ADD COLUMN departure_type TEXT', label: 'departure_type' },
  { sql: 'ALTER TABLE players ADD COLUMN departure_fee TEXT', label: 'departure_fee' },
  { sql: 'ALTER TABLE seasons ADD COLUMN is_ended INTEGER DEFAULT 0', label: 'is_ended' },
  { sql: 'ALTER TABLE seasons ADD COLUMN league_position INTEGER', label: 'league_position' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN position TEXT', label: 'mps_position' },
  { sql: 'ALTER TABLE players ADD COLUMN birth_date TEXT', label: 'birth_date' },
  { sql: 'ALTER TABLE players ADD COLUMN secondary_positions TEXT', label: 'secondary_positions' },
  { sql: 'ALTER TABLE matches ADD COLUMN stadium TEXT', label: 'stadium' },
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

  CREATE TABLE IF NOT EXISTS player_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    season_id INTEGER,
    transfer_type TEXT NOT NULL,
    club TEXT,
    fee TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (player_id) REFERENCES players (id),
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS known_clubs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    league TEXT,
    country TEXT
  );

  CREATE TABLE IF NOT EXISTS stadiums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    city TEXT,
    country TEXT,
    capacity INTEGER,
    team_name TEXT,
    is_active INTEGER DEFAULT 1,
    UNIQUE(name, city)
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

// Top 10 leagues clubs seed data
const KNOWN_CLUBS_SEED: { name: string; league: string; country: string }[] = [
  // Premier League (England)
  ...['Arsenal', 'Aston Villa', 'Bournemouth', 'Brentford', 'Brighton', 'Chelsea', 'Crystal Palace', 'Everton', 'Fulham', 'Ipswich Town', 'Leicester City', 'Liverpool', 'Manchester City', 'Manchester United', 'Newcastle United', 'Nottingham Forest', 'Southampton', 'Tottenham', 'West Ham', 'Wolverhampton'].map(n => ({ name: n, league: 'Premier League', country: 'England' })),
  // La Liga (Spain)
  ...['Atletico Madrid', 'Athletic Bilbao', 'Barcelona', 'Real Betis', 'Celta Vigo', 'Espanyol', 'Getafe', 'Girona', 'Las Palmas', 'Leganes', 'Mallorca', 'Osasuna', 'Rayo Vallecano', 'Real Madrid', 'Real Sociedad', 'Sevilla', 'Valencia', 'Real Valladolid', 'Villarreal', 'Deportivo Alaves'].map(n => ({ name: n, league: 'La Liga', country: 'Spain' })),
  // Bundesliga (Germany)
  ...['Augsburg', 'Bayer Leverkusen', 'Bayern Munich', 'Borussia Dortmund', 'Borussia Monchengladbach', 'Eintracht Frankfurt', 'Freiburg', 'Heidenheim', 'Hoffenheim', 'Holstein Kiel', 'Mainz', 'RB Leipzig', 'St. Pauli', 'Stuttgart', 'Union Berlin', 'Werder Bremen', 'Wolfsburg', 'Bochum'].map(n => ({ name: n, league: 'Bundesliga', country: 'Germany' })),
  // Serie A (Italy)
  ...['AC Milan', 'Atalanta', 'Bologna', 'Cagliari', 'Como', 'Empoli', 'Fiorentina', 'Genoa', 'Hellas Verona', 'Inter Milan', 'Juventus', 'Lazio', 'Lecce', 'Monza', 'Napoli', 'Parma', 'Roma', 'Torino', 'Udinese', 'Venezia'].map(n => ({ name: n, league: 'Serie A', country: 'Italy' })),
  // Ligue 1 (France)
  ...['Angers', 'Auxerre', 'Brest', 'Le Havre', 'Lens', 'Lille', 'Lyon', 'Marseille', 'Monaco', 'Montpellier', 'Nantes', 'Nice', 'Paris Saint-Germain', 'Reims', 'Rennes', 'Saint-Etienne', 'Strasbourg', 'Toulouse'].map(n => ({ name: n, league: 'Ligue 1', country: 'France' })),
  // Eredivisie (Netherlands)
  ...['Ajax', 'AZ Alkmaar', 'Feyenoord', 'PSV Eindhoven', 'FC Twente', 'FC Utrecht', 'Sparta Rotterdam', 'Go Ahead Eagles', 'Heerenveen', 'NEC Nijmegen', 'PEC Zwolle', 'Heracles Almelo', 'Fortuna Sittard', 'RKC Waalwijk', 'Willem II', 'NAC Breda', 'Almere City', 'Groningen'].map(n => ({ name: n, league: 'Eredivisie', country: 'Netherlands' })),
  // Primeira Liga (Portugal)
  ...['Benfica', 'Porto', 'Sporting CP', 'Braga', 'Vitoria Guimaraes', 'Gil Vicente', 'Boavista', 'Famalicao', 'Casa Pia', 'Moreirense', 'Arouca', 'Estoril', 'Rio Ave', 'Estrela Amadora', 'Nacional', 'AVS'].map(n => ({ name: n, league: 'Primeira Liga', country: 'Portugal' })),
  // Belgian Pro League
  ...['Club Brugge', 'Anderlecht', 'Genk', 'Royal Antwerp', 'Gent', 'Union Saint-Gilloise', 'Standard Liege', 'Cercle Brugge', 'Mechelen', 'Westerlo', 'Charleroi', 'OH Leuven', 'Sint-Truiden', 'Kortrijk', 'Eupen', 'RWDM'].map(n => ({ name: n, league: 'Belgian Pro League', country: 'Belgium' })),
  // Scottish Premiership
  ...['Celtic', 'Rangers', 'Aberdeen', 'Hearts', 'Hibernian', 'Dundee United', 'Kilmarnock', 'Motherwell', 'St Mirren', 'Ross County', 'Dundee', 'St Johnstone'].map(n => ({ name: n, league: 'Scottish Premiership', country: 'Scotland' })),
  // Turkish Super Lig
  ...['Galatasaray', 'Fenerbahce', 'Besiktas', 'Trabzonspor', 'Istanbul Basaksehir', 'Antalyaspor', 'Adana Demirspor', 'Konyaspor', 'Alanyaspor', 'Sivasspor', 'Kasimpasa', 'Hatayspor', 'Kayserispor', 'Gaziantep', 'Rizespor', 'Samsunspor', 'Pendikspor', 'Fatih Karagumruk'].map(n => ({ name: n, league: 'Turkish Süper Lig', country: 'Turkey' })),
  // Israeli Premier League
  ...['מכבי חיפה', 'מכבי תל אביב', 'הפועל באר שבע', 'בית"ר ירושלים', 'הפועל תל אביב', 'מכבי נתניה', 'הפועל חיפה', 'עירוני קריית שמונה', 'בני סכנין', 'מכבי פתח תקווה', 'הפועל ירושלים', 'מ.ס אשדוד', 'הפועל חדרה', 'הפועל פתח תקווה', 'בני יהודה', 'עירוני טבריה'].map(n => ({ name: n, league: "Ligat Ha'Al", country: 'Israel' })),
];

const STADIUMS_SEED: { name: string; city: string; country: string; capacity: number; team_name: string }[] = [
  // Israel — Major
  { name: 'Sammy Ofer Stadium', city: 'Haifa', country: 'Israel', capacity: 30780, team_name: 'מכבי חיפה' },
  { name: 'Bloomfield Stadium', city: 'Tel Aviv', country: 'Israel', capacity: 29400, team_name: 'הפועל תל אביב' },
  { name: 'Turner Stadium', city: 'Beer Sheva', country: 'Israel', capacity: 16126, team_name: 'הפועל באר שבע' },
  { name: 'Teddy Stadium', city: 'Jerusalem', country: 'Israel', capacity: 31733, team_name: 'בית"ר ירושלים' },
  { name: 'Netanya Stadium', city: 'Netanya', country: 'Israel', capacity: 13610, team_name: 'מכבי נתניה' },
  { name: 'HaMoshava Stadium', city: 'Petah Tikva', country: 'Israel', capacity: 11500, team_name: 'מכבי פתח תקווה' },
  { name: 'Doha Stadium', city: 'Haifa', country: 'Israel', capacity: 14002, team_name: 'הפועל חיפה' },
  { name: 'Municipal Stadium', city: 'Kiryat Shmona', country: 'Israel', capacity: 5300, team_name: 'עירוני קריית שמונה' },
  { name: 'Doha Stadium', city: 'Sakhnin', country: 'Israel', capacity: 8500, team_name: 'בני סכנין' },
  { name: 'Green Stadium', city: 'Hadera', country: 'Israel', capacity: 8500, team_name: 'הפועל חדרה' },
  { name: 'Yud-Alef Stadium', city: 'Ashdod', country: 'Israel', capacity: 7800, team_name: 'מ.ס אשדוד' },
  { name: 'Ramat Gan Stadium', city: 'Ramat Gan', country: 'Israel', capacity: 15000, team_name: 'בני יהודה' },
  // Israel — Additional
  { name: 'Toto Turner Stadium', city: 'Beer Sheva', country: 'Israel', capacity: 16126, team_name: 'הפועל באר שבע' },
  { name: 'Ness Ziona Stadium', city: 'Ness Ziona', country: 'Israel', capacity: 3500, team_name: 'סקציה נס ציונה' },
  { name: 'Lod Municipal Stadium', city: 'Lod', country: 'Israel', capacity: 6000, team_name: 'הפועל כפר שלם' },
  { name: 'Alapot Stadium', city: 'Acre', country: 'Israel', capacity: 5000, team_name: 'הפועל עכו' },
  { name: 'Haberfeld Stadium', city: 'Rishon LeZion', country: 'Israel', capacity: 4500, team_name: 'הפועל ראשון לציון' },
  { name: 'Vasermil Stadium', city: 'Beer Sheva', country: 'Israel', capacity: 5000, team_name: 'הפועל באר שבע' },
  { name: 'Winter Stadium', city: 'Raanana', country: 'Israel', capacity: 3000, team_name: 'הפועל רעננה' },
  { name: 'Herzliya Municipal Stadium', city: 'Herzliya', country: 'Israel', capacity: 5000, team_name: 'הפועל הרצליה' },
  { name: 'Grundman Stadium', city: 'Ramat HaSharon', country: 'Israel', capacity: 4000, team_name: 'הפועל רמת השרון' },
  { name: 'Afula Municipal Stadium', city: 'Afula', country: 'Israel', capacity: 5000, team_name: 'הפועל עפולה' },
  { name: 'Nazareth Illit Stadium', city: 'Nof HaGalil', country: 'Israel', capacity: 5000, team_name: 'מכבי נצרת עילית' },
  { name: 'Tiberias Municipal Stadium', city: 'Tiberias', country: 'Israel', capacity: 5000, team_name: 'עירוני טבריה' },
  { name: 'Ramla Municipal Stadium', city: 'Ramla', country: 'Israel', capacity: 6000, team_name: 'הפועל רמלה' },
  { name: 'Givat Olga Stadium', city: 'Hadera', country: 'Israel', capacity: 3000, team_name: 'הפועל חדרה' },
  { name: 'Levita Stadium', city: 'Bnei Yehuda', country: 'Israel', capacity: 3000, team_name: 'בני יהודה' },
  { name: 'Yehud Municipal Stadium', city: 'Yehud', country: 'Israel', capacity: 3000, team_name: 'מכבי יהוד' },
  { name: 'Bat Yam Municipal Stadium', city: 'Bat Yam', country: 'Israel', capacity: 4000, team_name: 'הפועל בת ים' },
  { name: 'Kfar Saba Stadium', city: 'Kfar Saba', country: 'Israel', capacity: 5200, team_name: 'הפועל כפר סבא' },
  { name: 'Sar-Tov Stadium', city: 'Ramat Gan', country: 'Israel', capacity: 3500, team_name: 'הפועל רמת גן' },
  { name: 'Jaffa Stadium', city: 'Jaffa', country: 'Israel', capacity: 3000, team_name: 'מכבי יפו' },
  { name: 'Dimona Stadium', city: 'Dimona', country: 'Israel', capacity: 3000, team_name: 'הפועל דימונה' },
  { name: 'Eilat Stadium', city: 'Eilat', country: 'Israel', capacity: 3000, team_name: 'הפועל אילת' },
  { name: 'Acre Municipal Stadium', city: 'Acre', country: 'Israel', capacity: 3500, team_name: 'מכבי עכו' },
  { name: 'Petah Tikva Municipal Stadium', city: 'Petah Tikva', country: 'Israel', capacity: 7000, team_name: 'הפועל פתח תקווה' },
  { name: 'Beit Shean Stadium', city: 'Beit Shean', country: 'Israel', capacity: 3000, team_name: 'הפועל בית שאן' },
  { name: 'Kiryat Ata Stadium', city: 'Kiryat Ata', country: 'Israel', capacity: 3000, team_name: 'מכבי קריית אתא' },
  { name: 'Ashkelon Municipal Stadium', city: 'Ashkelon', country: 'Israel', capacity: 5500, team_name: 'הפועל אשקלון' },
  // England
  { name: 'Old Trafford', city: 'Manchester', country: 'England', capacity: 74310, team_name: 'Manchester United' },
  { name: 'Anfield', city: 'Liverpool', country: 'England', capacity: 61276, team_name: 'Liverpool' },
  { name: 'Emirates Stadium', city: 'London', country: 'England', capacity: 60704, team_name: 'Arsenal' },
  { name: 'Stamford Bridge', city: 'London', country: 'England', capacity: 40343, team_name: 'Chelsea' },
  { name: 'Etihad Stadium', city: 'Manchester', country: 'England', capacity: 53400, team_name: 'Manchester City' },
  { name: 'Tottenham Hotspur Stadium', city: 'London', country: 'England', capacity: 62850, team_name: 'Tottenham' },
  // Spain
  { name: 'Santiago Bernabeu', city: 'Madrid', country: 'Spain', capacity: 81044, team_name: 'Real Madrid' },
  { name: 'Camp Nou', city: 'Barcelona', country: 'Spain', capacity: 99354, team_name: 'Barcelona' },
  { name: 'Wanda Metropolitano', city: 'Madrid', country: 'Spain', capacity: 68456, team_name: 'Atletico Madrid' },
  // Germany
  { name: 'Allianz Arena', city: 'Munich', country: 'Germany', capacity: 75024, team_name: 'Bayern Munich' },
  { name: 'Signal Iduna Park', city: 'Dortmund', country: 'Germany', capacity: 81365, team_name: 'Borussia Dortmund' },
  // Italy
  { name: 'San Siro', city: 'Milan', country: 'Italy', capacity: 75923, team_name: 'AC Milan' },
  { name: 'Allianz Stadium', city: 'Turin', country: 'Italy', capacity: 41507, team_name: 'Juventus' },
  { name: 'Stadio Diego Armando Maradona', city: 'Naples', country: 'Italy', capacity: 54726, team_name: 'Napoli' },
  // France
  { name: 'Parc des Princes', city: 'Paris', country: 'France', capacity: 47929, team_name: 'Paris Saint-Germain' },
  // Netherlands
  { name: 'Johan Cruyff Arena', city: 'Amsterdam', country: 'Netherlands', capacity: 55865, team_name: 'Ajax' },
  { name: 'De Kuip', city: 'Rotterdam', country: 'Netherlands', capacity: 47500, team_name: 'Feyenoord' },
  // Portugal
  { name: 'Estadio da Luz', city: 'Lisbon', country: 'Portugal', capacity: 64642, team_name: 'Benfica' },
  { name: 'Estadio do Dragao', city: 'Porto', country: 'Portugal', capacity: 50033, team_name: 'Porto' },
  // Scotland
  { name: 'Celtic Park', city: 'Glasgow', country: 'Scotland', capacity: 60411, team_name: 'Celtic' },
  { name: 'Ibrox Stadium', city: 'Glasgow', country: 'Scotland', capacity: 50817, team_name: 'Rangers' },
  // Turkey
  { name: 'Turk Telekom Stadium', city: 'Istanbul', country: 'Turkey', capacity: 52695, team_name: 'Galatasaray' },
  { name: 'Sukru Saracoglu Stadium', city: 'Istanbul', country: 'Turkey', capacity: 50530, team_name: 'Fenerbahce' },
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

  // Seed known clubs if empty
  try {
    const clubCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM known_clubs').get() as any;
    if (clubCount.count === 0 && KNOWN_CLUBS_SEED.length > 0) {
      const insertClub = sqliteDb.prepare('INSERT OR IGNORE INTO known_clubs (name, league, country) VALUES (?, ?, ?)');
      const insertAll = sqliteDb.transaction(() => {
        KNOWN_CLUBS_SEED.forEach(c => insertClub.run(c.name, c.league, c.country));
      });
      insertAll();
      console.log(`[db] Seeded ${KNOWN_CLUBS_SEED.length} known clubs`);
    }
  } catch (e: any) {
    console.warn('[db] Known clubs seed error:', e.message);
  }

  // Seed stadiums if empty
  try {
    const stadiumCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM stadiums').get() as any;
    if (stadiumCount.count === 0 && STADIUMS_SEED.length > 0) {
      const insertStadium = sqliteDb.prepare('INSERT OR IGNORE INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?)');
      const insertAll = sqliteDb.transaction(() => {
        STADIUMS_SEED.forEach(s => insertStadium.run(s.name, s.city, s.country, s.capacity, s.team_name));
      });
      insertAll();
      console.log(`[db] Seeded ${STADIUMS_SEED.length} stadiums`);
    }
  } catch (e: any) {
    console.warn('[db] Stadiums seed error:', e.message);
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
    matches: ['match_date', 'shots_on_target', 'total_shots', 'penalties_won', 'penalties_scored', 'corners', 'fouls', 'crosses_completed', 'crosses_total', 'clear_cut_chances', 'pass_accuracy', 'woodwork', 'final_third_passes', 'offsides', 'own_goals', 'venue', 'opponent_manager', 'opponent_formation', 'has_advanced_stats', 'stadium'],
    players: ['position', 'retired', 'birth_date', 'secondary_positions'],
    seasons: ['team_name', 'team_color'],
    match_player_stats: ['rating', 'yellow_cards', 'red_cards', 'position'],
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

  // Add tenure_id to seasons if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE seasons ADD COLUMN IF NOT EXISTS tenure_id INTEGER REFERENCES tenures(id)`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add current_tenure_id to saves if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE saves ADD COLUMN IF NOT EXISTS current_tenure_id INTEGER REFERENCES tenures(id)`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add is_archived to saves if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE saves ADD COLUMN IF NOT EXISTS is_archived INTEGER DEFAULT 0`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add position and retired to players if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE players ADD COLUMN IF NOT EXISTS position TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }
  try {
    await db.run(`ALTER TABLE players ADD COLUMN IF NOT EXISTS retired INTEGER DEFAULT 0`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add stadium to matches
  try { await db.run('ALTER TABLE matches ADD COLUMN IF NOT EXISTS stadium TEXT'); } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add transfer info columns to players
  for (const col of ['signed_from TEXT', 'transfer_type TEXT', 'transfer_fee TEXT', 'signed_season_id INTEGER', 'left_to TEXT', 'departure_type TEXT', 'departure_fee TEXT']) {
    try {
      await db.run(`ALTER TABLE players ADD COLUMN IF NOT EXISTS ${col}`);
    } catch (e: any) {
      if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
    }
  }

  // Add position to match_player_stats and birth_date to players
  for (const stmt of [
    'ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS position TEXT',
    'ALTER TABLE players ADD COLUMN IF NOT EXISTS birth_date TEXT',
    'ALTER TABLE players ADD COLUMN IF NOT EXISTS secondary_positions TEXT',
  ]) {
    try { await db.run(stmt); } catch (e: any) {
      if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
    }
  }

  // One-time migration: create a default Save + Tenure and assign all existing unlinked seasons
  try {
    const saveCount = await db.get('SELECT COUNT(*) as count FROM saves') as any;
    if ((saveCount?.count ?? 0) == 0) {
      const seasonCount = await db.get('SELECT COUNT(*) as count FROM seasons') as any;
      if ((seasonCount?.count ?? 0) > 0) {
        const teamRow = await db.get(`
          SELECT team_name, team_color FROM seasons
          WHERE team_name IS NOT NULL
          GROUP BY team_name, team_color
          ORDER BY COUNT(*) DESC
          LIMIT 1
        `) as any;
        const saveResult = await db.run("INSERT INTO saves (name) VALUES ('Save 1')");
        const saveId = saveResult.lastInsertRowid;
        const tenureResult = await db.run(
          'INSERT INTO tenures (save_id, team_name, team_color) VALUES (?, ?, ?)',
          saveId, teamRow?.team_name || 'Unknown', teamRow?.team_color || null
        );
        const tenureId = tenureResult.lastInsertRowid;
        await db.run('UPDATE seasons SET tenure_id = ? WHERE tenure_id IS NULL', tenureId);
        await db.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', tenureId, saveId);
        console.log(`[db] Migration: created default Save #${saveId} + Tenure #${tenureId}, linked all existing seasons`);
      }
    }
  } catch (e: any) {
    console.warn('[db] Default save migration error:', e.message);
  }

  // Backfill current_tenure_id for any saves that are missing it
  try {
    await db.run(`
      UPDATE saves SET current_tenure_id = (
        SELECT id FROM tenures WHERE save_id = saves.id ORDER BY started_at DESC LIMIT 1
      ) WHERE current_tenure_id IS NULL
    `);
  } catch (e: any) {
    console.warn('[db] current_tenure_id backfill error:', e.message);
  }

  // Seed Hall of Fame if empty
  try {
    const hofCount = await db.get('SELECT COUNT(*) as count FROM hall_of_fame') as any;
    if ((hofCount?.count ?? 0) == 0 && MACCABI_HAIFA_SEED.length > 0) {
      for (let i = 0; i < MACCABI_HAIFA_SEED.length; i++) {
        const s = MACCABI_HAIFA_SEED[i];
        await db.run(
          'INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
          s.team, s.category, s.player, s.value, s.num, s.detail, s.shirt, i
        );
      }
      console.log(`[db] Seeded ${MACCABI_HAIFA_SEED.length} Hall of Fame records to PostgreSQL`);
    }
  } catch (e: any) {
    console.warn('[db] PG Hall of Fame seed error:', e.message);
  }

  // Seed known clubs if empty
  try {
    const clubCount = await db.get('SELECT COUNT(*) as count FROM known_clubs') as any;
    if ((clubCount?.count ?? 0) == 0 && KNOWN_CLUBS_SEED.length > 0) {
      for (const c of KNOWN_CLUBS_SEED) {
        await db.run('INSERT INTO known_clubs (name, league, country) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING', c.name, c.league, c.country);
      }
      console.log(`[db] Seeded ${KNOWN_CLUBS_SEED.length} known clubs to PostgreSQL`);
    }
  } catch (e: any) {
    console.warn('[db] PG known clubs seed error:', e.message);
  }

  // Seed stadiums if empty
  try {
    const stadiumCount = await db.get('SELECT COUNT(*) as count FROM stadiums') as any;
    if ((stadiumCount?.count ?? 0) == 0 && STADIUMS_SEED.length > 0) {
      for (const s of STADIUMS_SEED) {
        await db.run('INSERT INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name, city) DO NOTHING', s.name, s.city, s.country, s.capacity, s.team_name);
      }
      console.log(`[db] Seeded ${STADIUMS_SEED.length} stadiums to PostgreSQL`);
    }
  } catch (e: any) {
    console.warn('[db] PG stadiums seed error:', e.message);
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

  // Migrate generic positions to specific
  for (const [from, to] of [['Goalkeeper', 'GK'], ['Defender', 'CB'], ['Midfielder', 'CM'], ['Attacker', 'ST']] as const) {
    try { await db.run('UPDATE players SET position = ? WHERE position = ?', to, from); } catch (_) {}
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
    dbStartupLog('[db] DATABASE_URL set — using Neon PostgreSQL as primary');
    const pgDb = await initPgDb();
    dbStartupLog('[db] PostgreSQL initialized successfully');
    return pgDb;
  }
  dbStartupLog('[db] No DATABASE_URL — using SQLite (local development)');
  const sqliteDb = await initSqliteDb();
  dbStartupLog('[db] SQLite initialized successfully');
  return sqliteDb;
}

