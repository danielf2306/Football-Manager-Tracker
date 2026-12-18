import { planStadiumResync, pairsToRun, type StadiumDbRow } from './dataMigrationPlan.ts';
import { type Db, createSqliteDb, createPgDb } from './db-wrapper.ts';
import { planRedundantIndexes, REDUNDANT_PG_INDEX_NAMES } from './redundantIndexes.ts';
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

// ─── Indexes ────────────────────────────────────────────────────────────────
// Idempotent CREATE INDEX statements covering the hot read paths. SQLite and
// PostgreSQL both accept `CREATE INDEX IF NOT EXISTS`, so the same string runs
// against either backend after the schema is applied. players(name) is already
// covered by its UNIQUE constraint, and seasons has no save_id column (it
// links via tenures.tenure_id) so we skip those here.
const INDEXES = `
  CREATE INDEX IF NOT EXISTS idx_mps_player ON match_player_stats(player_id);
  CREATE INDEX IF NOT EXISTS idx_mps_match ON match_player_stats(match_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_mps_match_player ON match_player_stats(match_id, player_id);
  CREATE INDEX IF NOT EXISTS idx_matches_season ON matches(season_id);
  CREATE INDEX IF NOT EXISTS idx_match_goals_match ON match_goals(match_id);
  CREATE INDEX IF NOT EXISTS idx_match_goals_player ON match_goals(player_id);
  CREATE INDEX IF NOT EXISTS idx_match_goals_assist ON match_goals(assist_player_id);
  CREATE INDEX IF NOT EXISTS idx_tenures_save ON tenures(save_id);
  CREATE INDEX IF NOT EXISTS idx_seasons_tenure ON seasons(tenure_id);
  CREATE INDEX IF NOT EXISTS idx_player_transfers_player ON player_transfers(player_id);
  CREATE INDEX IF NOT EXISTS idx_player_transfers_save ON player_transfers(save_id);
  CREATE INDEX IF NOT EXISTS idx_player_transfers_season ON player_transfers(season_id);
  CREATE INDEX IF NOT EXISTS idx_season_comps_season ON season_competitions(season_id);
  CREATE INDEX IF NOT EXISTS idx_league_snapshots_season ON league_table_snapshots(season_id);
  CREATE INDEX IF NOT EXISTS idx_league_entries_snapshot ON league_table_entries(snapshot_id);
  CREATE INDEX IF NOT EXISTS idx_knockout_brackets_season ON knockout_brackets(season_id);
  CREATE INDEX IF NOT EXISTS idx_knockout_ties_bracket ON knockout_ties(bracket_id);
`;

// ─── PostgreSQL Schema (all columns included from the start) ────────────────

export const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS saves (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    current_tenure_id INTEGER,
    is_archived INTEGER DEFAULT 0,
    game_version TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS tenures (
    id SERIAL PRIMARY KEY,
    save_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    team_color TEXT,
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    team_color_2 TEXT,
    FOREIGN KEY (save_id) REFERENCES saves (id)
  );

  CREATE TABLE IF NOT EXISTS seasons (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    team_name TEXT,
    team_color TEXT,
    tenure_id INTEGER,
    league_name TEXT,
    is_ended INTEGER DEFAULT 0,
    league_position INTEGER,
    team_color_2 TEXT,
    FOREIGN KEY (tenure_id) REFERENCES tenures (id)
  );

  CREATE TABLE IF NOT EXISTS players (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    position TEXT,
    retired INTEGER DEFAULT 0,
    birth_date TEXT,
    secondary_positions TEXT,
    shirt_number INTEGER,
    is_youth INTEGER DEFAULT 0,
    signed_from TEXT,
    transfer_type TEXT,
    transfer_fee TEXT,
    signed_season_id INTEGER,
    left_to TEXT,
    departure_type TEXT,
    departure_fee TEXT,
    alerts_muted INTEGER DEFAULT 0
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
    tactical_analysis TEXT,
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
    FOREIGN KEY (player_id) REFERENCES players (id),
    UNIQUE(match_id, player_id)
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
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    UNIQUE(season_id, competition)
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
    points_deduction INTEGER NOT NULL DEFAULT 0,
    deduction_reason TEXT,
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

  CREATE TABLE IF NOT EXISTS knockout_brackets (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    competition TEXT NOT NULL,
    label TEXT,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS knockout_ties (
    id SERIAL PRIMARY KEY,
    bracket_id INTEGER NOT NULL,
    round_key TEXT NOT NULL,
    slot INTEGER NOT NULL,
    home_team TEXT,
    away_team TEXT,
    leg1_home_score INTEGER,
    leg1_away_score INTEGER,
    leg2_home_score INTEGER,
    leg2_away_score INTEGER,
    agg_home INTEGER,
    agg_away INTEGER,
    pens_home INTEGER,
    pens_away INTEGER,
    winner_team TEXT,
    FOREIGN KEY (bracket_id) REFERENCES knockout_brackets (id) ON DELETE CASCADE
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
    season_label TEXT,
    transfer_type TEXT NOT NULL,
    club TEXT,
    fee TEXT,
    save_id INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (player_id) REFERENCES players (id),
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    FOREIGN KEY (save_id) REFERENCES saves (id)
  );

  CREATE TABLE IF NOT EXISTS known_clubs (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    league TEXT,
    country TEXT
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS stadiums (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT,
    country TEXT,
    capacity INTEGER,
    team_name TEXT,
    is_active INTEGER DEFAULT 1,
    rw_wins INTEGER DEFAULT 0,
    rw_draws INTEGER DEFAULT 0,
    rw_losses INTEGER DEFAULT 0,
    rw_goals_for INTEGER DEFAULT 0,
    rw_goals_against INTEGER DEFAULT 0,
    rw_notes TEXT,
    is_user_edited INTEGER DEFAULT 0,
    UNIQUE(name, city)
  );

  CREATE TABLE IF NOT EXISTS team_color_overrides (
    id SERIAL PRIMARY KEY,
    team_name TEXT NOT NULL UNIQUE,
    primary_hex TEXT NOT NULL,
    secondary_hex TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Explicit home-stadium override per opponent. When set, the rival
  -- enrichment endpoint uses this instead of the auto-detected
  -- most-common-away-stadium (which is wrong when we've only played
  -- them at neutral cup venues, or when the ground name in our
  -- matches is inconsistent).
  CREATE TABLE IF NOT EXISTS team_home_stadiums (
    team_name TEXT PRIMARY KEY,
    stadium_name TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Short-name override per team (e.g. "BEI" for Beitar Jerusalem).
  -- clubShortName() returns this when set, otherwise falls back to the
  -- auto-derived initials from the full name. Used by every place that
  -- shows the compact crest — SavesHome tiles, HomeHero, RivalsHomeSection.
  CREATE TABLE IF NOT EXISTS team_short_names (
    team_name TEXT PRIMARY KEY,
    short_name TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Optional logo/crest per team, stored as a data URL (base64
  -- inline). Capped at a small size in the API so we don't turn
  -- crest tiles into megabyte-sized img tags.
  CREATE TABLE IF NOT EXISTS team_logos (
    team_name TEXT PRIMARY KEY,
    logo_data_url TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  -- Where the crest lives in Supabase Storage, when it has been uploaded
  -- there (see src/teamLogoStorage.ts). NULL means base-64 only.
  ALTER TABLE team_logos ADD COLUMN IF NOT EXISTS storage_path TEXT;
  ALTER TABLE team_logos ADD COLUMN IF NOT EXISTS mime_type TEXT;
  ALTER TABLE team_logos ADD COLUMN IF NOT EXISTS byte_size INTEGER;
  -- A crest in the bucket will later drop its base-64 copy, so the column
  -- must allow NULL. A no-op after the first boot.
  ALTER TABLE team_logos ALTER COLUMN logo_data_url DROP NOT NULL;

  -- Per-competition trophy image override. Bundled defaults live in
  -- /public/trophies/<slug>.webp and take over when no row exists here.
  -- Keyed by the canonical competition string used in matches.competition.
  CREATE TABLE IF NOT EXISTS competition_trophies (
    competition TEXT PRIMARY KEY,
    trophy_data_url TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  -- Where an auto-imported trophy picture came from ("Wikipedia (en) ·
  -- Meisterschale"). NULL for the user's own uploads.
  ALTER TABLE competition_trophies ADD COLUMN IF NOT EXISTS credit TEXT;

  -- Per-competition badge / logo. Separate row from the trophy image so
  -- the two can be uploaded and cleared independently — the trophy is
  -- the cup, the logo is the emblem that reads well beside a competition
  -- label. Keyed the same way as competition_trophies.
  CREATE TABLE IF NOT EXISTS competition_logos (
    competition TEXT PRIMARY KEY,
    logo_data_url TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Per-competition FM identifier (numeric or short slug the user enters
  -- from their FM graphics folder). Used by the facepack-style
  -- PowerShell scripts to look up ...\graphics\competitions\<fm_id>.png
  -- and PUT the file at /api/competitions/:comp/{trophy,logo}. Kept in
  -- its own table so it never touches the image rows.
  CREATE TABLE IF NOT EXISTS competition_meta (
    competition TEXT PRIMARY KEY,
    fm_id TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Mid-length "display name" per team ("B. Sakhnin" for Bnei Sakhnin,
  -- "M. Haifa" for Maccabi Haifa). Distinct from team_short_names —
  -- that one drives the 3-5-char tile label. This one drives the
  -- text shown beside the tile in match cards, hero cards, etc. Falls
  -- back to the first word of the full name when unset.
  CREATE TABLE IF NOT EXISTS team_display_names (
    team_name TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Optional headshot/photo per player, stored as a data URL (base64
  -- inline). Same 300 KB API cap as team_logos so avatar tiles stay
  -- cheap. Keyed on players.id so a rename doesn't break the join.
  CREATE TABLE IF NOT EXISTS player_photos (
    player_id INTEGER PRIMARY KEY,
    photo_data_url TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Optional photo of the ground, stored as a data URL (base64 inline),
  -- keyed on the stadium name the way matches.stadium records it. Served
  -- by its own endpoint rather than inlined into the stadium payload, so
  -- the JSON (and its localStorage mirror) stays small.
  CREATE TABLE IF NOT EXISTS stadium_images (
    stadium_name TEXT PRIMARY KEY,
    image_data_url TEXT NOT NULL,
    credit TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  -- Where the photo lives in Supabase Storage, when it has been uploaded
  -- there (see src/stadiumImageStorage.ts). NULL means base-64 only.
  ALTER TABLE stadium_images ADD COLUMN IF NOT EXISTS storage_path TEXT;
  ALTER TABLE stadium_images ADD COLUMN IF NOT EXISTS mime_type TEXT;
  ALTER TABLE stadium_images ADD COLUMN IF NOT EXISTS byte_size INTEGER;
  -- Once a photo is in the bucket its base-64 copy is cleared, so the
  -- column must allow NULL. A no-op after the first boot.
  ALTER TABLE stadium_images ALTER COLUMN image_data_url DROP NOT NULL;

  -- A user's ruling on a pair of stadium names the duplicate scan flagged.
  -- Only 'separate' rulings need storing: a merge rewrites the rows, so the
  -- pair can never come back, but "these really are two different grounds"
  -- has to stick or the scan nags about it on every run. Keyed on the
  -- normalised names, lowest first, so the pair matches whichever order the
  -- caller supplies.
  CREATE TABLE IF NOT EXISTS stadium_merge_decisions (
    id SERIAL PRIMARY KEY,
    pair_key TEXT NOT NULL UNIQUE,
    name_a TEXT NOT NULL,
    name_b TEXT NOT NULL,
    decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Names the user has merged away, and what they were merged into. Applied
  -- at INGEST, not just to existing rows: without this, re-uploading a
  -- screenshot that OCRs as the old name silently recreates the duplicate
  -- the user just resolved. The alias column is the retired name, canonical
  -- the surviving one; both stored as written so the stadium reads back
  -- exactly as the user chose.
  CREATE TABLE IF NOT EXISTS stadium_aliases (
    alias TEXT PRIMARY KEY,
    canonical TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Same shape as stadium_aliases, for team-name spelling drift
  -- ("Hapoel Be'er Sheva" vs "Hapoel Be'er-Sheva", "Kiryat-Shmona" vs
  -- "Ironi Kiryat Shmona", "Nott'm Forest" vs "Nottingham Forest").
  -- Applied on ingest by resolveTeamAlias() in server.ts so a re-uploaded
  -- OCR mis-spelling lands on the survivor and stops splitting standings.
  CREATE TABLE IF NOT EXISTS team_aliases (
    alias TEXT PRIMARY KEY,
    canonical TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- FM save-game Unique ID per player. Stable across saves for real
  -- players — the same Yildiz has the same fm_id no matter what club
  -- he was transferred to in the save. Lets us match a facepack
  -- (files named <fm_id>.png) to our tracker rows in bulk. Nullable
  -- because we don't require it — only players the user maps get it.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS fm_id INTEGER;
  CREATE INDEX IF NOT EXISTS idx_players_fm_id ON players(fm_id);

  -- In-game plugin data (plugin/FMTrackerBridge). fm_match_id is FM's own
  -- match id, so a match can never be saved twice whatever path it came
  -- in by. Minutes / sub minutes are only known for plugin-recorded
  -- matches — NULL for OCR uploads, and per-90 stats only count rows
  -- that have them.
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS fm_match_id TEXT;
  CREATE INDEX IF NOT EXISTS idx_matches_fm_match_id ON matches(fm_match_id);
  -- Both teams' match stats from FM's report (src/matchTeamStats.ts), JSON.
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS fm_team_stats TEXT;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS minutes_played INTEGER;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS sub_on_minute INTEGER;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS sub_off_minute INTEGER;
  -- FM's other per-player numbers from a match report (src/playerMatchStats.ts), JSON.
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS fm_stats TEXT;
  -- Card minutes from the report's Player Stats screen (in-game plugin).
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS yellow_card_minute INTEGER;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS red_card_minute INTEGER;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS started INTEGER;
  -- From the plugin (0.9.4+): FM's player of the match, the weather and the
  -- attendance; their players as the report rates them (JSON); per-player
  -- commentary counts and how each goal was scored / set up
  -- (src/matchEventStats.ts).
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS weather TEXT;
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS attendance INTEGER;
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS fm_potm TEXT;
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS fm_potm_rating REAL;
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS fm_opposition_players TEXT;
  ALTER TABLE match_player_stats ADD COLUMN IF NOT EXISTS event_stats TEXT;
  ALTER TABLE match_goals ADD COLUMN IF NOT EXISTS goal_type TEXT;
  ALTER TABLE match_goals ADD COLUMN IF NOT EXISTS assist_type TEXT;
  -- A player's FM id in another FM version (players.fm_id holds one) — set
  -- by the unify tool (/api/players/unify, src/playerUnify.ts) so the
  -- plugin's next match finds him by either id.
  CREATE TABLE IF NOT EXISTS player_fm_aliases (
    fm_id INTEGER PRIMARY KEY,
    player_id INTEGER NOT NULL
  );

  -- The player's real full name (e.g. "Cédric Don") — often only the
  -- last name lives in players.name because that's how the OCR reads
  -- match reports. Populated from FM's Squad HTML export so the photo-
  -- search LLM prompt has an unambiguous identifier.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS full_name TEXT;

  -- FM "newgen" / regen marker. Set to 1 for AI-generated youth players
  -- who don't exist in real life. Excluded from the photo-search LLM
  -- prompt so we don't waste turns looking for photos that can't
  -- possibly exist.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS is_regen INTEGER DEFAULT 0;

  -- Deprecated first pass at nationality — kept for backward compat but
  -- no longer read/written. See nation and second_nation below.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS birth_country TEXT;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS national_team_country TEXT;

  -- Player nationality, FM shape: nation is the primary international
  -- side (the country whose shirt they wear at senior level), and
  -- second_nation is a dual citizenship / eligibility second (e.g.
  -- Shtaifman is nation=Israel, second_nation=Austria). Both are
  -- nullable free-text ISO-ish English names ("Israel", "Brazil",
  -- "England"); the UI maps them to flag emoji via
  -- src/v2/lib/countryFlags.ts.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS nation TEXT;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS second_nation TEXT;

  -- Per-save override on top of players.full_name. Same OCR last-name
  -- can be different real players in different saves (e.g. "Khalaili"
  -- is Anan in one save and Iyad in another). The display layer prefers
  -- the per-save value over the global full_name when the active save
  -- has an entry here.
  CREATE TABLE IF NOT EXISTS player_save_full_names (
    save_id INTEGER NOT NULL,
    player_name TEXT NOT NULL,
    full_name TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (save_id, player_name)
  );
  CREATE INDEX IF NOT EXISTS idx_player_save_full_names_save ON player_save_full_names(save_id);

  -- Temporary / alternate stadiums a team occasionally plays at
  -- (e.g. a season opener held at a shared regional ground while the
  -- main stadium is being renovated). The team's primary ground still
  -- lives in team_home_stadiums; this table just lists the extras so
  -- the Rivals card can surface them as context, and the match-detail
  -- stadium picker can suggest them for matches against that team.
  CREATE TABLE IF NOT EXISTS team_alternate_stadiums (
    id SERIAL PRIMARY KEY,
    team_name TEXT NOT NULL,
    stadium_name TEXT NOT NULL,
    note TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_team_alt_stadiums_team ON team_alternate_stadiums(team_name);

  -- Known opposition squad — manually added or auto-discovered from
  -- opposition scorer rows. Feeds the "their squad" panel on the team
  -- profile and lets the UI enrich scorer names with position / notes
  -- when a match report surfaces one of them. Global by team name
  -- (same pattern as team_home_stadiums and team_color_overrides).
  CREATE TABLE IF NOT EXISTS opposition_players (
    id SERIAL PRIMARY KEY,
    team_name TEXT NOT NULL,
    player_name TEXT NOT NULL,
    position TEXT,
    note TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(team_name, player_name)
  );
  CREATE INDEX IF NOT EXISTS idx_opposition_players_team ON opposition_players(team_name);

  -- Opposition scorers — one row per goal our OPPONENT scored against
  -- us in a specific match. Only populated for matches against clubs
  -- currently marked as rivals in save_rivals (see /api/upload-stats
  -- and PUT /api/matches/:id), so the OCR pipeline only spends the
  -- tokens where the user actually cares. Feeds the "top scorer
  -- against you" line in the Rivals card enrichment.
  CREATE TABLE IF NOT EXISTS match_opposition_goals (
    id SERIAL PRIMARY KEY,
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    scorer_name TEXT NOT NULL,
    minute INTEGER,
    is_penalty INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_match_opposition_goals_match ON match_opposition_goals(match_id);

  CREATE TABLE IF NOT EXISTS player_name_resolutions (
    ocr_name TEXT PRIMARY KEY,
    resolved_name TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Every payload the in-game plugin (plugin/FMTrackerBridge) sends lands
  -- here first, so a failed or half-understood upload is never lost and
  -- can be re-run. client_event_id makes resends idempotent.
  CREATE TABLE IF NOT EXISTS plugin_inbox (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    client_event_id TEXT UNIQUE,
    save_id INTEGER,
    season_id INTEGER,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'received',
    result TEXT,
    error TEXT,
    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP
  );
  -- Where the request's time went (src/requestTiming.ts), JSON.
  ALTER TABLE plugin_inbox ADD COLUMN IF NOT EXISTS timing TEXT;

  -- Claude-written texts kept so they aren't paid for twice (src/aiWriting.ts):
  -- a season column per season (kind = 'season_article').
  -- The real-world head-to-head of a club against an opponent (Maccabi
  -- Haifa vs Hapoel Haifa, all time), from the web — src/realH2h.ts. The
  -- pre-match report and the in-game panel show it next to the FM record.
  -- Seeded from src/realH2hSeed.ts; a row the user edits is kept.
  CREATE TABLE IF NOT EXISTS real_h2h (
    id SERIAL PRIMARY KEY,
    team_name TEXT NOT NULL,
    opponent TEXT NOT NULL,
    played INTEGER,
    wins INTEGER,
    draws INTEGER,
    losses INTEGER,
    goals_for INTEGER,
    goals_against INTEGER,
    scope TEXT,
    as_of TEXT,
    source_url TEXT,
    source_note TEXT,
    is_user_edited INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (team_name, opponent)
  );
  -- How sure the research was ('high' / 'medium' / 'low'); NULL = the user's own figure.
  ALTER TABLE real_h2h ADD COLUMN IF NOT EXISTS confidence TEXT;

  -- Who is out injured, from FM's Medical Centre (src/pluginInjuries.ts):
  -- one open row per player + injury; recovered once he plays after it
  -- began, or a week past FM's expected return.
  CREATE TABLE IF NOT EXISTS player_injuries (
    id SERIAL PRIMARY KEY,
    save_id INTEGER NOT NULL,
    fm_id BIGINT NOT NULL,
    player_id INTEGER,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    since TEXT,
    expected TEXT,
    expected_return TEXT,
    duration TEXT,
    severity INTEGER,
    last_seen TEXT,
    recovered TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_player_injuries_save ON player_injuries(save_id);

  -- Fixes made in the in-game Tracker, applied once each (src/trackerFixes.ts).
  CREATE TABLE IF NOT EXISTS tracker_fixes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    app_ref TEXT,
    tracker_ref TEXT,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ai_texts (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    ref_key TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (kind, ref_key)
  );

  -- The club's next matches as FM lists them (the plugin reads the home
  -- screen's schedule tile). Replaced per date window on every read.
  CREATE TABLE IF NOT EXISTS upcoming_fixtures (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL,
    match_date TEXT NOT NULL,
    opponent TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT 'home',
    competition TEXT,
    kickoff TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Registered push targets. One row per install of the Android APK. The
  -- token is the FCM device token; platform is the OS; last_seen tracks
  -- freshness so we can prune stale installs.
  CREATE TABLE IF NOT EXISTS push_devices (
    id SERIAL PRIMARY KEY,
    device_token TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL DEFAULT 'android',
    save_id INTEGER,
    enabled INTEGER DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Per-category on/off. Categories are declared in code (see PUSH_CATEGORIES)
  -- and default to enabled; rows here only exist for overrides the user set.
  CREATE TABLE IF NOT EXISTS push_preferences (
    category TEXT PRIMARY KEY,
    enabled INTEGER DEFAULT 1,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

  -- Save-scoped rivals: clubs and/or managers the user has marked as
  -- their "rival" for a given save. Drives the rival_milestone push
  -- category — a derby fires when a match is uploaded against a matching
  -- club/manager, and later on a league table snapshot when a rival's
  -- position crosses ours. Either kind is optional so the user can mark
  -- "any club managed by X" as a rival, or a specific club by name.
  CREATE TABLE IF NOT EXISTS save_rivals (
    id SERIAL PRIMARY KEY,
    save_id INTEGER NOT NULL REFERENCES saves(id) ON DELETE CASCADE,
    club_name TEXT,
    manager_name TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    -- The club the user was MANAGING when this rival was marked. Rivalries
    -- belong to the club, not to the save file: start a second save at the
    -- same club and the same enemies come with it. Stamped at creation so a
    -- save that later switches clubs keeps its old rivals attached to the
    -- club they were made for, instead of following the manager.
    team_name TEXT,
    CHECK (club_name IS NOT NULL OR manager_name IS NOT NULL)
  );
  CREATE INDEX IF NOT EXISTS idx_save_rivals_save ON save_rivals(save_id);
  -- NOTE: the team_name index is NOT here. PG_SCHEMA runs against existing
  -- databases too, where CREATE TABLE IF NOT EXISTS is a no-op and the
  -- column therefore does not exist yet — indexing it here aborts the whole
  -- schema exec and the server never boots. It is created in initPgDb()
  -- after the matching ALTER TABLE, with the other PG column migrations.

  -- De-duplication log — every push we've delivered has a stable event_key
  -- (e.g. "hattrick:match:123:player:5") so the same trigger never fires
  -- twice from a re-run of the rule engine.
  CREATE TABLE IF NOT EXISTS push_events (
    id SERIAL PRIMARY KEY,
    event_key TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    data_json TEXT,
    team_color TEXT,
    severity TEXT DEFAULT 'regular',
    seen_at TIMESTAMP,
    resolved_at TIMESTAMP,
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  ALTER TABLE push_events ADD COLUMN IF NOT EXISTS team_color TEXT;
  ALTER TABLE push_events ADD COLUMN IF NOT EXISTS severity TEXT DEFAULT 'regular';
  ALTER TABLE push_events ADD COLUMN IF NOT EXISTS seen_at TIMESTAMP;
  ALTER TABLE push_events ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP;
  ALTER TABLE push_events ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMP;
  ALTER TABLE league_table_snapshots ADD COLUMN IF NOT EXISTS competition TEXT;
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
  { sql: 'ALTER TABLE league_table_entries ADD COLUMN points_deduction INTEGER NOT NULL DEFAULT 0', label: 'points_deduction' },
  { sql: 'ALTER TABLE league_table_entries ADD COLUMN deduction_reason TEXT', label: 'deduction_reason' },
  // NULL = main domestic league (default), otherwise the European competition
  // name ('Champions League' / 'Europa League' / 'Conference League').
  // Lets a season carry a league table AND one European table per
  // competition the club participates in, keyed on (season_id, competition).
  { sql: 'ALTER TABLE league_table_snapshots ADD COLUMN competition TEXT', label: 'league_snapshots_competition' },
  { sql: 'ALTER TABLE seasons ADD COLUMN tenure_id INTEGER', label: 'tenure_id' },
  { sql: 'ALTER TABLE saves ADD COLUMN current_tenure_id INTEGER', label: 'current_tenure_id' },
  { sql: 'ALTER TABLE saves ADD COLUMN is_archived INTEGER DEFAULT 0', label: 'is_archived' },
  { sql: 'ALTER TABLE saves ADD COLUMN game_version TEXT', label: 'game_version' },
  { sql: 'ALTER TABLE players ADD COLUMN signed_from TEXT', label: 'signed_from' },
  { sql: 'ALTER TABLE players ADD COLUMN transfer_type TEXT', label: 'transfer_type' },
  { sql: 'ALTER TABLE players ADD COLUMN transfer_fee TEXT', label: 'transfer_fee' },
  { sql: 'ALTER TABLE players ADD COLUMN signed_season_id INTEGER', label: 'signed_season_id' },
  { sql: 'ALTER TABLE players ADD COLUMN left_to TEXT', label: 'left_to' },
  { sql: 'ALTER TABLE players ADD COLUMN departure_type TEXT', label: 'departure_type' },
  { sql: 'ALTER TABLE players ADD COLUMN departure_fee TEXT', label: 'departure_fee' },
  { sql: 'ALTER TABLE players ADD COLUMN alerts_muted INTEGER DEFAULT 0', label: 'alerts_muted' },
  { sql: 'ALTER TABLE seasons ADD COLUMN is_ended INTEGER DEFAULT 0', label: 'is_ended' },
  { sql: 'ALTER TABLE seasons ADD COLUMN league_position INTEGER', label: 'league_position' },
  { sql: 'ALTER TABLE seasons ADD COLUMN league_name TEXT', label: 'league_name' },
  { sql: 'ALTER TABLE player_transfers ADD COLUMN season_label TEXT', label: 'pt_season_label' },
  { sql: 'ALTER TABLE player_transfers ADD COLUMN save_id INTEGER', label: 'pt_save_id' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN position TEXT', label: 'mps_position' },
  { sql: 'ALTER TABLE players ADD COLUMN birth_date TEXT', label: 'birth_date' },
  { sql: 'ALTER TABLE players ADD COLUMN secondary_positions TEXT', label: 'secondary_positions' },
  { sql: 'ALTER TABLE players ADD COLUMN shirt_number INTEGER', label: 'players_shirt_number' },
  { sql: 'ALTER TABLE players ADD COLUMN is_youth INTEGER DEFAULT 0', label: 'players_is_youth' },
  { sql: 'ALTER TABLE matches ADD COLUMN stadium TEXT', label: 'stadium' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_wins INTEGER DEFAULT 0', label: 'rw_wins' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_draws INTEGER DEFAULT 0', label: 'rw_draws' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_losses INTEGER DEFAULT 0', label: 'rw_losses' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_goals_for INTEGER DEFAULT 0', label: 'rw_goals_for' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_goals_against INTEGER DEFAULT 0', label: 'rw_goals_against' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN rw_notes TEXT', label: 'rw_notes' },
  { sql: 'ALTER TABLE stadiums ADD COLUMN is_user_edited INTEGER DEFAULT 0', label: 'stadium_is_user_edited' },
  { sql: 'ALTER TABLE tenures ADD COLUMN team_color_2 TEXT', label: 'tenure_team_color_2' },
  { sql: 'ALTER TABLE seasons ADD COLUMN team_color_2 TEXT', label: 'season_team_color_2' },
  { sql: 'ALTER TABLE matches ADD COLUMN tactical_analysis TEXT', label: 'tactical_analysis' },
  {
    sql: `CREATE TABLE IF NOT EXISTS player_name_resolutions (
      ocr_name TEXT PRIMARY KEY,
      resolved_name TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'player_name_resolutions',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS plugin_inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      client_event_id TEXT UNIQUE,
      save_id INTEGER,
      season_id INTEGER,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'received',
      result TEXT,
      error TEXT,
      received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      processed_at DATETIME
    )`,
    label: 'plugin_inbox',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS upcoming_fixtures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      season_id INTEGER NOT NULL,
      match_date TEXT NOT NULL,
      opponent TEXT NOT NULL,
      venue TEXT NOT NULL DEFAULT 'home',
      competition TEXT,
      kickoff TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'upcoming_fixtures',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS push_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_token TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL DEFAULT 'android',
      save_id INTEGER,
      enabled INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'push_devices',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS push_preferences (
      category TEXT PRIMARY KEY,
      enabled INTEGER DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'push_preferences',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS push_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      data_json TEXT,
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'push_events',
  },
  { sql: 'ALTER TABLE push_events ADD COLUMN team_color TEXT', label: 'push_events_team_color' },
  { sql: "ALTER TABLE push_events ADD COLUMN severity TEXT DEFAULT 'regular'", label: 'push_events_severity' },
  { sql: 'ALTER TABLE push_events ADD COLUMN seen_at DATETIME', label: 'push_events_seen_at' },
  { sql: 'ALTER TABLE push_events ADD COLUMN resolved_at DATETIME', label: 'push_events_resolved_at' },
  { sql: 'ALTER TABLE push_events ADD COLUMN dismissed_at DATETIME', label: 'push_events_dismissed_at' },
  {
    sql: `CREATE TABLE IF NOT EXISTS save_rivals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      save_id INTEGER NOT NULL,
      club_name TEXT,
      manager_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      CHECK (club_name IS NOT NULL OR manager_name IS NOT NULL)
    )`,
    label: 'save_rivals',
  },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_save_rivals_save ON save_rivals(save_id)', label: 'save_rivals_idx' },
  { sql: 'ALTER TABLE save_rivals ADD COLUMN team_name TEXT', label: 'save_rivals_team_name' },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_save_rivals_team ON save_rivals(team_name)', label: 'save_rivals_team_idx' },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_home_stadiums (
      team_name TEXT PRIMARY KEY,
      stadium_name TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_home_stadiums',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS match_opposition_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      scorer_name TEXT NOT NULL,
      minute INTEGER,
      is_penalty INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'match_opposition_goals',
  },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_match_opposition_goals_match ON match_opposition_goals(match_id)', label: 'match_opposition_goals_idx' },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_alternate_stadiums (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_name TEXT NOT NULL,
      stadium_name TEXT NOT NULL,
      note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_alternate_stadiums',
  },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_team_alt_stadiums_team ON team_alternate_stadiums(team_name)', label: 'team_alternate_stadiums_idx' },
  {
    sql: `CREATE TABLE IF NOT EXISTS opposition_players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_name TEXT NOT NULL,
      player_name TEXT NOT NULL,
      position TEXT,
      note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(team_name, player_name)
    )`,
    label: 'opposition_players',
  },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_opposition_players_team ON opposition_players(team_name)', label: 'opposition_players_idx' },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_short_names (
      team_name TEXT PRIMARY KEY,
      short_name TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_short_names',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_logos (
      team_name TEXT PRIMARY KEY,
      logo_data_url TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_logos',
  },
  { sql: 'ALTER TABLE team_logos ADD COLUMN storage_path TEXT', label: 'team_logos_storage_path' },
  { sql: 'ALTER TABLE team_logos ADD COLUMN mime_type TEXT', label: 'team_logos_mime_type' },
  { sql: 'ALTER TABLE team_logos ADD COLUMN byte_size INTEGER', label: 'team_logos_byte_size' },
  {
    sql: `CREATE TABLE IF NOT EXISTS competition_trophies (
      competition TEXT PRIMARY KEY,
      trophy_data_url TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'competition_trophies',
  },
  {
    sql: 'ALTER TABLE competition_trophies ADD COLUMN credit TEXT',
    label: 'credit',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS competition_logos (
      competition TEXT PRIMARY KEY,
      logo_data_url TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'competition_logos',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS competition_meta (
      competition TEXT PRIMARY KEY,
      fm_id TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'competition_meta',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_display_names (
      team_name TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_display_names',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS player_photos (
      player_id INTEGER PRIMARY KEY,
      photo_data_url TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'player_photos',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS stadium_images (
      stadium_name TEXT PRIMARY KEY,
      image_data_url TEXT NOT NULL,
      credit TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'stadium_images',
  },
  { sql: 'ALTER TABLE stadium_images ADD COLUMN storage_path TEXT', label: 'stadium_images_storage_path' },
  { sql: 'ALTER TABLE stadium_images ADD COLUMN mime_type TEXT', label: 'stadium_images_mime_type' },
  { sql: 'ALTER TABLE stadium_images ADD COLUMN byte_size INTEGER', label: 'stadium_images_byte_size' },
  {
    sql: `CREATE TABLE IF NOT EXISTS stadium_merge_decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pair_key TEXT NOT NULL UNIQUE,
      name_a TEXT NOT NULL,
      name_b TEXT NOT NULL,
      decided_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'stadium_merge_decisions',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS stadium_aliases (
      alias TEXT PRIMARY KEY,
      canonical TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'stadium_aliases',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS team_aliases (
      alias TEXT PRIMARY KEY,
      canonical TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'team_aliases',
  },
  { sql: 'ALTER TABLE players ADD COLUMN fm_id INTEGER', label: 'fm_id' },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_players_fm_id ON players(fm_id)', label: 'idx_players_fm_id' },
  { sql: 'ALTER TABLE matches ADD COLUMN fm_match_id TEXT', label: 'fm_match_id' },
  { sql: 'CREATE INDEX IF NOT EXISTS idx_matches_fm_match_id ON matches(fm_match_id)', label: 'idx_matches_fm_match_id' },
  { sql: 'ALTER TABLE matches ADD COLUMN fm_team_stats TEXT', label: 'fm_team_stats' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN minutes_played INTEGER', label: 'minutes_played' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN sub_on_minute INTEGER', label: 'sub_on_minute' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN sub_off_minute INTEGER', label: 'sub_off_minute' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN fm_stats TEXT', label: 'mps_fm_stats' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN yellow_card_minute INTEGER', label: 'mps_yellow_card_minute' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN red_card_minute INTEGER', label: 'mps_red_card_minute' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN started INTEGER', label: 'mps_started' },
  { sql: 'ALTER TABLE matches ADD COLUMN weather TEXT', label: 'matches_weather' },
  { sql: 'ALTER TABLE matches ADD COLUMN attendance INTEGER', label: 'matches_attendance' },
  { sql: 'ALTER TABLE matches ADD COLUMN fm_potm TEXT', label: 'matches_fm_potm' },
  { sql: 'ALTER TABLE matches ADD COLUMN fm_potm_rating REAL', label: 'matches_fm_potm_rating' },
  { sql: 'ALTER TABLE matches ADD COLUMN fm_opposition_players TEXT', label: 'matches_fm_opposition_players' },
  { sql: 'ALTER TABLE match_player_stats ADD COLUMN event_stats TEXT', label: 'mps_event_stats' },
  { sql: 'ALTER TABLE match_goals ADD COLUMN goal_type TEXT', label: 'match_goals_goal_type' },
  { sql: 'ALTER TABLE match_goals ADD COLUMN assist_type TEXT', label: 'match_goals_assist_type' },
  { sql: 'CREATE TABLE IF NOT EXISTS player_fm_aliases (fm_id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL)', label: 'player_fm_aliases' },
  { sql: 'ALTER TABLE players ADD COLUMN full_name TEXT', label: 'full_name' },
  { sql: 'ALTER TABLE players ADD COLUMN is_regen INTEGER DEFAULT 0', label: 'is_regen' },
  { sql: 'ALTER TABLE players ADD COLUMN birth_country TEXT', label: 'birth_country' },
  { sql: 'ALTER TABLE players ADD COLUMN national_team_country TEXT', label: 'national_team_country' },
  { sql: 'ALTER TABLE players ADD COLUMN nation TEXT', label: 'nation' },
  { sql: 'ALTER TABLE players ADD COLUMN second_nation TEXT', label: 'second_nation' },
  {
    sql: `CREATE TABLE IF NOT EXISTS player_save_full_names (
      save_id INTEGER NOT NULL,
      player_name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (save_id, player_name)
    )`,
    label: 'player_save_full_names',
  },
  {
    sql: 'CREATE INDEX IF NOT EXISTS idx_player_save_full_names_save ON player_save_full_names(save_id)',
    label: 'idx_player_save_full_names_save',
  },
  { sql: 'ALTER TABLE plugin_inbox ADD COLUMN timing TEXT', label: 'plugin_inbox_timing' },
  {
    sql: `CREATE TABLE IF NOT EXISTS ai_texts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      ref_key TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (kind, ref_key)
    )`,
    label: 'ai_texts',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS real_h2h (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_name TEXT NOT NULL,
      opponent TEXT NOT NULL,
      played INTEGER,
      wins INTEGER,
      draws INTEGER,
      losses INTEGER,
      goals_for INTEGER,
      goals_against INTEGER,
      scope TEXT,
      as_of TEXT,
      source_url TEXT,
      source_note TEXT,
      is_user_edited INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (team_name, opponent)
    )`,
    label: 'real_h2h',
  },
  { sql: 'ALTER TABLE real_h2h ADD COLUMN confidence TEXT', label: 'real_h2h_confidence' },
  // How a match was settled beyond 90' (src/matchDecided.ts).
  { sql: 'ALTER TABLE matches ADD COLUMN extra_time INTEGER', label: 'matches_extra_time' },
  { sql: 'ALTER TABLE matches ADD COLUMN pens_for INTEGER', label: 'matches_pens_for' },
  { sql: 'ALTER TABLE matches ADD COLUMN pens_against INTEGER', label: 'matches_pens_against' },
  // 1 = opponent_manager came from the season's other meetings (src/managerFill.ts).
  { sql: 'ALTER TABLE matches ADD COLUMN manager_inferred INTEGER', label: 'matches_manager_inferred' },
  {
    sql: `CREATE TABLE IF NOT EXISTS player_injuries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      save_id INTEGER NOT NULL,
      fm_id INTEGER NOT NULL,
      player_id INTEGER,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      since TEXT,
      expected TEXT,
      expected_return TEXT,
      duration TEXT,
      severity INTEGER,
      last_seen TEXT,
      recovered TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'player_injuries',
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS tracker_fixes (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      app_ref TEXT,
      tracker_ref TEXT,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    label: 'tracker_fixes',
  },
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
    points_deduction INTEGER NOT NULL DEFAULT 0,
    deduction_reason TEXT,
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

  CREATE TABLE IF NOT EXISTS knockout_brackets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id INTEGER NOT NULL,
    competition TEXT NOT NULL,
    label TEXT,
    uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (season_id) REFERENCES seasons (id)
  );

  CREATE TABLE IF NOT EXISTS knockout_ties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bracket_id INTEGER NOT NULL,
    round_key TEXT NOT NULL,
    slot INTEGER NOT NULL,
    home_team TEXT,
    away_team TEXT,
    leg1_home_score INTEGER,
    leg1_away_score INTEGER,
    leg2_home_score INTEGER,
    leg2_away_score INTEGER,
    agg_home INTEGER,
    agg_away INTEGER,
    pens_home INTEGER,
    pens_away INTEGER,
    winner_team TEXT,
    FOREIGN KEY (bracket_id) REFERENCES knockout_brackets (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS player_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    season_id INTEGER,
    season_label TEXT,
    transfer_type TEXT NOT NULL,
    club TEXT,
    fee TEXT,
    save_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (player_id) REFERENCES players (id),
    FOREIGN KEY (season_id) REFERENCES seasons (id),
    FOREIGN KEY (save_id) REFERENCES saves (id)
  );

  CREATE TABLE IF NOT EXISTS known_clubs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    league TEXT,
    country TEXT
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS stadiums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    city TEXT,
    country TEXT,
    capacity INTEGER,
    team_name TEXT,
    is_active INTEGER DEFAULT 1,
    rw_wins INTEGER DEFAULT 0,
    rw_draws INTEGER DEFAULT 0,
    rw_losses INTEGER DEFAULT 0,
    rw_goals_for INTEGER DEFAULT 0,
    rw_goals_against INTEGER DEFAULT 0,
    rw_notes TEXT,
    UNIQUE(name, city)
  );

  CREATE TABLE IF NOT EXISTS team_color_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_name TEXT NOT NULL UNIQUE,
    primary_hex TEXT NOT NULL,
    secondary_hex TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`;

// Maccabi Haifa historical seed data
const MACCABI_HAIFA_SEED = [
  // Top Scorers All Time (league goals)
  { team: 'Maccabi Haifa', category: 'top_scorer', player: 'Zahi Armeli', value: '90 league goals', num: 90, shirt: 9, detail: '1980-1992' },
  { team: 'Maccabi Haifa', category: 'top_scorer', player: 'Yaniv Katan', value: '73 league goals', num: 73, shirt: 7, detail: '1998-2008, 2010-2013' },
  { team: 'Maccabi Haifa', category: 'top_scorer', player: 'Reuven Atar', value: '68 league goals', num: 68, shirt: 11, detail: '1990-1998' },

  // Most Appearances
  { team: 'Maccabi Haifa', category: 'most_appearances', player: 'Alon Harazi', value: '495 league apps', num: 495, shirt: 3, detail: '1988-2006' },
  { team: 'Maccabi Haifa', category: 'most_appearances', player: 'Nir Davidovich', value: '378 league apps', num: 378, shirt: 1, detail: '1996-2014' },
  { team: 'Maccabi Haifa', category: 'most_appearances', player: 'Yaniv Katan', value: '350 league apps', num: 350, shirt: 7, detail: '1998-2008, 2010-2013' },

  // Club Legends
  { team: 'Maccabi Haifa', category: 'legend', player: 'Alon Harazi', value: 'Club Legend', num: 0, shirt: 3, detail: 'Most appearances in club history - 495 apps, 29 goals' },
  { team: 'Maccabi Haifa', category: 'legend', player: 'Zahi Armeli', value: 'Club Legend', num: 0, shirt: 9, detail: 'All-time top scorer - 90 league goals' },
  { team: 'Maccabi Haifa', category: 'legend', player: 'Yaniv Katan', value: 'Club Legend', num: 0, shirt: 7, detail: 'Champions League hero, 350 apps, 73 goals' },
  { team: 'Maccabi Haifa', category: 'legend', player: 'Nir Davidovich', value: 'Club Legend', num: 0, shirt: 1, detail: 'Legendary goalkeeper - 378 league appearances' },
  { team: 'Maccabi Haifa', category: 'legend', player: 'Reuven Atar', value: 'Club Legend', num: 0, shirt: 11, detail: '68 league goals, part of the golden era' },

  // Trophies
  { team: 'Maccabi Haifa', category: 'trophy_league', player: null, value: "Ligat Ha'Al", num: 15, shirt: null, detail: '1984, 1985, 1989, 1991, 1994, 2001, 2002, 2004, 2005, 2006, 2009, 2011, 2021, 2022, 2023' },
  { team: 'Maccabi Haifa', category: 'trophy_cup', player: null, value: 'State Cup', num: 6, shirt: null, detail: '1962, 1991, 1993, 1995, 1998, 2016' },
  { team: 'Maccabi Haifa', category: 'trophy_toto', player: null, value: 'Toto Cup', num: 5, shirt: null, detail: '1994, 2002, 2006, 2008, 2021' },
  { team: 'Maccabi Haifa', category: 'trophy_super', player: null, value: 'Super Cup', num: 5, shirt: null, detail: '1964, 1986, 1990, 2022, 2024' },

  // Club Records
  { team: 'Maccabi Haifa', category: 'record', player: null, value: 'Most wins in a season', num: 28, shirt: null, detail: '1993/94 season' },
  { team: 'Maccabi Haifa', category: 'record', player: null, value: 'Longest unbeaten run (league)', num: 46, shirt: null, detail: '46 matches, 1993-1995' },
  { team: 'Maccabi Haifa', category: 'record', player: null, value: 'Best league win rate', num: 81, shirt: null, detail: '81% win rate, 1993/94' },
  { team: 'Maccabi Haifa', category: 'record', player: 'Zahi Armeli', value: 'Most goals in a season', num: 25, shirt: 9, detail: '25 goals, 1987/88' },
];

// Real-world playing positions for the seeded Maccabi Haifa legends. The
// Hall-of-Fame table has no position column, and the seed never created
// `players` rows, so these legends showed up on their profile cards with
// "Position unknown". This map drives an idempotent `players` backfill on
// startup so their position (and shirt number) hydrate everywhere — V9 and
// V10 both read position straight off the players table.
const MACCABI_HAIFA_LEGEND_PROFILES: { name: string; position: string; shirt: number }[] = [
  { name: 'Zahi Armeli', position: 'ST', shirt: 9 },
  { name: 'Yaniv Katan', position: 'ST', shirt: 7 },
  { name: 'Reuven Atar', position: 'AM', shirt: 11 },
  { name: 'Alon Harazi', position: 'LB', shirt: 3 },
  { name: 'Nir Davidovich', position: 'GK', shirt: 1 },
];

// Top 10 leagues clubs seed data
export const KNOWN_CLUBS_SEED: { name: string; league: string; country: string }[] = [
  // Premier League (England — 2026/27)
  ...['Arsenal', 'Aston Villa', 'Bournemouth', 'Brentford', 'Brighton', 'Chelsea', 'Coventry City', 'Crystal Palace', 'Everton', 'Fulham', 'Hull City', 'Ipswich Town', 'Leeds United', 'Liverpool', 'Manchester City', 'Manchester United', 'Newcastle United', 'Nottingham Forest', 'Sunderland', 'Tottenham'].map(n => ({ name: n, league: 'Premier League', country: 'England' })),
  // Championship (England — 2026/27)
  ...['Birmingham City', 'Blackburn Rovers', 'Bolton Wanderers', 'Bristol City', 'Burnley', 'Cardiff City', 'Charlton Athletic', 'Derby County', 'Lincoln City', 'Middlesbrough', 'Millwall', 'Norwich City', 'Portsmouth', 'Preston North End', 'Queens Park Rangers', 'Sheffield United', 'Southampton', 'Stoke City', 'Swansea City', 'Watford', 'West Bromwich Albion', 'West Ham', 'Wolverhampton', 'Wrexham'].map(n => ({ name: n, league: 'EFL Championship', country: 'England' })),
  // League One (England — 2026/27)
  ...['AFC Wimbledon', 'Barnsley', 'Blackpool', 'Bradford City', 'Burton Albion', 'Doncaster Rovers', 'Huddersfield Town', 'Leicester City', 'Leyton Orient', 'Luton Town', 'Mansfield Town', 'Oxford United', 'Peterborough United', 'Plymouth Argyle', 'Reading', 'Sheffield Wednesday', 'Stevenage', 'Stockport County', 'Wigan Athletic', 'Wycombe Wanderers'].map(n => ({ name: n, league: 'League One', country: 'England' })),
  // La Liga (Spain — 2026/27)
  ...['Real Madrid', 'Barcelona', 'Atletico Madrid', 'Sevilla', 'Real Sociedad', 'Real Betis', 'Valencia', 'Athletic Bilbao', 'Villarreal', 'Celta Vigo', 'Espanyol', 'Getafe', 'Osasuna', 'Rayo Vallecano', 'Deportivo Alaves', 'Levante', 'Elche', 'Racing Santander', 'Deportivo La Coruna', 'Malaga'].map(n => ({ name: n, league: 'La Liga', country: 'Spain' })),
  // La Liga 2 (Spain — 2026/27)
  ...['Albacete', 'Almeria', 'Andorra', 'Burgos', 'Cadiz', 'Castellon', 'Ceuta', 'Cordoba', 'Eibar', 'Granada', 'Las Palmas', 'Leganes', 'Real Valladolid', 'Sporting Gijon', 'Real Oviedo', 'Girona', 'Mallorca', 'Tenerife', 'Eldense'].map(n => ({ name: n, league: 'La Liga 2', country: 'Spain' })),
  // Bundesliga (Germany — 2026/27)
  ...['Bayern Munich', 'Borussia Dortmund', 'RB Leipzig', 'Bayer Leverkusen', 'Eintracht Frankfurt', 'VfB Stuttgart', 'Borussia Monchengladbach', 'Werder Bremen', 'Hoffenheim', 'Mainz', 'Freiburg', 'Augsburg', 'Union Berlin', '1. FC Koln', 'Hamburger SV', 'Schalke 04', 'Elversberg', 'Paderborn 07'].map(n => ({ name: n, league: 'Bundesliga', country: 'Germany' })),
  // 2. Bundesliga (Germany — 2026/27)
  ...['1. FC Kaiserslautern', '1. FC Magdeburg', '1. FC Nurnberg', 'Arminia Bielefeld', 'Bochum', 'Darmstadt 98', 'Dynamo Dresden', 'Eintracht Braunschweig', 'Greuther Furth', 'Hannover 96', 'Hertha BSC', 'Holstein Kiel', 'Karlsruher SC', 'Wolfsburg', 'Heidenheim', 'St. Pauli', 'VfL Osnabruck', 'Energie Cottbus'].map(n => ({ name: n, league: '2. Bundesliga', country: 'Germany' })),
  // 3. Liga (Germany — 2026/27)
  ...['Alemannia Aachen', 'FC Ingolstadt', 'FC Saarbrucken', 'Hansa Rostock', 'Jahn Regensburg', 'MSV Duisburg', 'Rot-Weiss Essen', 'SC Verl', 'SpVgg Unterhaching', 'TSV 1860 Munich', 'Viktoria Koln', 'VfB Stuttgart II', 'Waldhof Mannheim', 'Wehen Wiesbaden', 'Borussia Dortmund II', 'Fortuna Dusseldorf', 'Preussen Munster', 'Fortuna Koln', 'SV Meppen', 'Sonnenhof Grossaspach', 'Wurzburger Kickers'].map(n => ({ name: n, league: '3. Liga', country: 'Germany' })),
  // Serie A (Italy — 2026/27)
  ...['Juventus', 'AC Milan', 'Inter Milan', 'Napoli', 'Roma', 'Lazio', 'Atalanta', 'Fiorentina', 'Bologna', 'Cagliari', 'Como', 'Genoa', 'Lecce', 'Parma', 'Sassuolo', 'Torino', 'Udinese', 'Venezia', 'Frosinone', 'Monza'].map(n => ({ name: n, league: 'Serie A', country: 'Italy' })),
  // Serie B (Italy — 2026/27)
  ...['Avellino', 'Carrarese', 'Catanzaro', 'Cesena', 'Empoli', 'Entella', 'Juve Stabia', 'Mantova', 'Modena', 'Padova', 'Palermo', 'Sampdoria', 'Sudtirol', 'Cremonese', 'Hellas Verona', 'Pisa', 'Vicenza', 'Arezzo', 'Benevento', 'Ascoli'].map(n => ({ name: n, league: 'Serie B', country: 'Italy' })),
  // Ligue 1 (France — 2026/27)
  ...['Paris Saint-Germain', 'Marseille', 'Lyon', 'Monaco', 'Lille', 'Lens', 'Nice', 'Strasbourg', 'Brest', 'Rennes', 'Toulouse', 'Auxerre', 'Angers', 'Le Havre', 'Lorient', 'Paris FC', 'Troyes', 'Le Mans'].map(n => ({ name: n, league: 'Ligue 1', country: 'France' })),
  // Ligue 2 (France — 2026/27)
  ...['Annecy', 'Boulogne', 'Clermont', 'Dunkerque', 'Grenoble', 'Guingamp', 'Laval', 'Montpellier', 'Nancy', 'Pau', 'Red Star', 'Reims', 'Rodez', 'Saint-Etienne', 'Metz', 'Nantes', 'Dijon', 'Sochaux'].map(n => ({ name: n, league: 'Ligue 2', country: 'France' })),
  // Championnat National (France — 2026/27)
  ...['Aubagne', 'Avranches', 'Bourg-en-Bresse', 'Concarneau', 'Marignane Gignac', 'Martigues', 'Nimes', 'Orleans', 'Paris 13 Atletico', 'Quevilly-Rouen', 'Rouen', 'Valenciennes', 'Versailles', 'Villefranche', 'Bastia', 'Amiens'].map(n => ({ name: n, league: 'Championnat National', country: 'France' })),
  // Eredivisie (Netherlands — 2026/27)
  ...['Ajax', 'AZ Alkmaar', 'Feyenoord', 'PSV', 'FC Twente', 'FC Utrecht', 'Sparta Rotterdam', 'Go Ahead Eagles', 'Heerenveen', 'NEC Nijmegen', 'PEC Zwolle', 'Fortuna Sittard', 'RKC Waalwijk', 'Willem II', 'Almere City', 'Groningen', 'ADO Den Haag', 'Cambuur'].map(n => ({ name: n, league: 'Eredivisie', country: 'Netherlands' })),
  // Primeira Liga (Portugal — 2026/27)
  ...['Benfica', 'Porto', 'Sporting CP', 'Braga', 'Vitoria Guimaraes', 'Gil Vicente', 'Boavista', 'Famalicao', 'Casa Pia', 'Moreirense', 'Arouca', 'Estoril', 'Rio Ave', 'Estrela Amadora', 'Nacional', 'Santa Clara', 'Maritimo', 'Academico de Viseu'].map(n => ({ name: n, league: 'Liga Portugal', country: 'Portugal' })),
  // Belgian Pro League (2026/27)
  ...['Club Brugge', 'Anderlecht', 'Genk', 'Royal Antwerp', 'Gent', 'Union Saint-Gilloise', 'Standard Liege', 'Cercle Brugge', 'Mechelen', 'Westerlo', 'Charleroi', 'OH Leuven', 'Sint-Truiden', 'Eupen', 'RWDM', 'SK Beveren', 'Kortrijk', 'Lommel SK'].map(n => ({ name: n, league: 'Belgian Pro League', country: 'Belgium' })),
  // Scottish Premiership
  ...['Celtic', 'Rangers', 'Aberdeen', 'Hearts', 'Hibernian', 'Dundee United', 'Kilmarnock', 'Motherwell', 'St Mirren', 'Ross County', 'Dundee', 'St Johnstone'].map(n => ({ name: n, league: 'Scottish Premiership', country: 'Scotland' })),
  // Turkish Super Lig (2026/27)
  ...['Galatasaray', 'Fenerbahce', 'Besiktas', 'Trabzonspor', 'Istanbul Basaksehir', 'Adana Demirspor', 'Konyaspor', 'Alanyaspor', 'Sivasspor', 'Kasimpasa', 'Hatayspor', 'Gaziantep', 'Rizespor', 'Samsunspor', 'Pendikspor', 'Erzurumspor', 'Amed SK', 'Corum FK'].map(n => ({ name: n, league: 'Süper Lig', country: 'Turkey' })),
  // Israeli Premier League (2026/27)
  ...['Maccabi Haifa', 'Maccabi Tel Aviv', 'Hapoel Tel Aviv', 'Hapoel Beer Sheva', 'Beitar Jerusalem', 'Maccabi Petah Tikva', 'Maccabi Netanya', 'Ironi Kiryat Shmona', 'Hapoel Petah Tikva', 'Hapoel Haifa', 'Bnei Sakhnin', 'Hapoel Ramat Gan', 'Hapoel Jerusalem', 'Ironi Tiberias'].map(n => ({ name: n, league: "Ligat Ha'Al", country: 'Israel' })),
  // Liga Leumit (Israel — 2nd tier — 2026/27)
  ...['Bnei Yehuda', 'Hapoel Rishon LeZion', 'Hapoel Afula', "Hapoel Ra'anana", 'Hapoel Kfar Shalem', 'FC Ashdod', "Ironi Modi'in", 'Maccabi Kiryat Gat', 'MS Kiryat Yam', 'MS Kafr Qasim', 'Maccabi Herzliya', 'Maccabi Ahi Nazareth', 'Maccabi Bnei Reineh', 'Hapoel Kfar Saba', 'Maccabi Jaffa', 'Hapoel Acre'].map(n => ({ name: n, league: 'Liga Leumit', country: 'Israel' })),
  // Saudi Pro League (Saudi Arabia — 2026/27)
  ...['Al-Ahli', 'Al-Ettifaq', 'Al-Fateh', 'Al-Fayha', 'Al-Hazem', 'Al-Hilal', 'Al-Ittihad', 'Al-Khaleej', 'Al-Kholood', 'Al-Nassr', 'Al-Qadsiah', 'Al-Riyadh', 'Al-Shabab', 'Al-Taawoun', 'Neom', 'Abha', 'Al-Faisaly', 'Al-Diriyah'].map(n => ({ name: n, league: 'Saudi Pro League', country: 'Saudi Arabia' })),
  // J1 League (Japan)
  ...['Avispa Fukuoka', 'Cerezo Osaka', 'Fagiano Okayama', 'FC Tokyo', 'Gamba Osaka', 'JEF United Chiba', 'Kashima Antlers', 'Kashiwa Reysol', 'Kawasaki Frontale', 'Kyoto Sanga', 'Machida Zelvia', 'Mito HollyHock', 'Nagoya Grampus', 'Sanfrecce Hiroshima', 'Shimizu S-Pulse', 'Tokyo Verdy', 'Urawa Red Diamonds', 'V-Varen Nagasaki', 'Vissel Kobe', 'Yokohama F. Marinos'].map(n => ({ name: n, league: 'J1 League', country: 'Japan' })),
  // J2 League (Japan)
  ...['Albirex Niigata', 'Blaublitz Akita', 'FC Imabari', 'Fujieda MYFC', 'Hokkaido Consadole Sapporo', 'Iwaki FC', 'Jubilo Iwata', 'Kataller Toyama', 'Montedio Yamagata', 'Oita Trinita', 'Omiya Ardija', 'Sagan Tosu', 'Shonan Bellmare', 'Tegevajaro Miyazaki', 'Tochigi City', 'Tokushima Vortis', 'Vanraure Hachinohe', 'Vegalta Sendai', 'Ventforet Kofu', 'Yokohama FC'].map(n => ({ name: n, league: 'J2 League', country: 'Japan' })),
  // Major League Soccer (USA)
  ...['Atlanta United FC', 'Austin FC', 'Charlotte FC', 'Chicago Fire FC', 'Colorado Rapids', 'Columbus Crew', 'D.C. United', 'FC Cincinnati', 'FC Dallas', 'Houston Dynamo FC', 'Inter Miami CF', 'LA Galaxy', 'Los Angeles FC', 'Minnesota United FC', 'Nashville SC', 'New England Revolution', 'New York City FC', 'New York Red Bulls', 'Orlando City SC', 'Philadelphia Union', 'Portland Timbers', 'Real Salt Lake', 'San Diego FC', 'San Jose Earthquakes', 'Seattle Sounders FC', 'Sporting Kansas City', 'St. Louis City SC'].map(n => ({ name: n, league: 'Major League Soccer', country: 'USA' })),
  // Major League Soccer (Canada)
  ...['CF Montreal', 'Toronto FC', 'Vancouver Whitecaps'].map(n => ({ name: n, league: 'Major League Soccer', country: 'Canada' })),
  // Serie A (Brazil)
  ...['Athletico Paranaense', 'Atletico Mineiro', 'Bahia', 'Botafogo', 'Chapecoense', 'Corinthians', 'Coritiba', 'Cruzeiro', 'Flamengo', 'Fluminense', 'Gremio', 'Internacional', 'Mirassol', 'Palmeiras', 'Red Bull Bragantino', 'Remo', 'Santos', 'Sao Paulo', 'Vasco da Gama', 'Vitoria'].map(n => ({ name: n, league: 'Brasileirão', country: 'Brazil' })),
  // Primera Division (Argentina)
  ...['Aldosivi', 'Argentinos Juniors', 'Atletico Tucuman', 'Banfield', 'Barracas Central', 'Belgrano', 'Boca Juniors', 'Central Cordoba (SdE)', 'Defensa y Justicia', 'Deportivo Riestra', 'Estudiantes (LP)', 'Estudiantes (RC)', 'Gimnasia y Esgrima (LP)', 'Gimnasia y Esgrima (M)', 'Huracan', 'Independiente', 'Independiente Rivadavia', 'Instituto', 'Lanus', "Newell's Old Boys", 'Platense', 'Racing (Argentina)', 'River Plate', 'Rosario Central', 'San Lorenzo', 'Sarmiento (J)', 'Talleres (C)', 'Tigre', 'Union', 'Velez Sarsfield'].map(n => ({ name: n, league: 'Liga Profesional', country: 'Argentina' })),
  // Primera A (Colombia)
  ...['Aguilas Doradas', 'Alianza FC', 'America de Cali', 'Atletico Bucaramanga', 'Atletico Nacional', 'Boyaca Chico', 'Cucuta Deportivo', 'Deportes Tolima', 'Deportivo Cali', 'Deportivo Pasto', 'Deportivo Pereira', 'Fortaleza CEIF', 'Independiente Medellin', 'Independiente Santa Fe', 'Internacional de Bogota', 'Jaguares de Cordoba', 'Junior', 'Llaneros', 'Millonarios', 'Once Caldas'].map(n => ({ name: n, league: 'Primera A', country: 'Colombia' })),
  // Primera Division (Chile)
  ...['Audax Italiano', 'Cobresal', 'Colo-Colo', 'Coquimbo Unido', 'Deportes Concepcion', 'Deportes La Serena', 'Deportes Limache', 'Everton de Viña del Mar', 'Huachipato', 'Nublense', "O'Higgins", 'Palestino', 'Union La Calera', 'Universidad Catolica (Chile)', 'Universidad de Chile', 'Universidad de Concepcion'].map(n => ({ name: n, league: 'Primera División (Chile)', country: 'Chile' })),
  // Primera Division (Uruguay)
  ...['Albion', 'Boston River', 'Central Espanol', 'Cerro', 'Cerro Largo', 'Danubio', 'Defensor Sporting', 'Deportivo Maldonado', 'Juventud', 'Liverpool (Uruguay)', 'Montevideo City Torque', 'Montevideo Wanderers', 'Nacional (Uruguay)', 'Penarol', 'Progreso', 'Racing (Uruguay)'].map(n => ({ name: n, league: 'Primera División (Uruguay)', country: 'Uruguay' })),
  // LigaPro (Ecuador — 2026)
  ...['Aucas', 'Barcelona SC', 'Delfin', 'Deportivo Cuenca', 'Emelec', 'Guayaquil City', 'Independiente del Valle', 'LDU Quito', 'Leones', 'Leones del Norte', 'Libertad (Ecuador)', 'Macara', 'Manta', 'Mushuc Runa', 'Orense', 'Tecnico Universitario', 'Universidad Catolica (Ecuador)'].map(n => ({ name: n, league: 'LigaPro', country: 'Ecuador' })),
  // Primera Division (Paraguay)
  ...['2 de Mayo', 'Cerro Porteno', 'Guarani', 'Libertad (Paraguay)', 'Nacional (Paraguay)', 'Olimpia', 'Recoleta', 'Rubio Nu', 'Sportivo Ameliano', 'Sportivo Luqueno', 'Sportivo San Lorenzo', 'Sportivo Trinidense'].map(n => ({ name: n, league: 'División Profesional (Paraguay)', country: 'Paraguay' })),
  // Liga 1 (Peru)
  ...['ADT', 'Alianza Atletico', 'Alianza Lima', 'Atletico Grau', 'Cajamarca', 'Cienciano', 'Comerciantes Unidos', 'Cusco', 'Deportivo Garcilaso', 'Deportivo Moquegua', 'Juan Pablo II College', 'Los Chankas', 'Melgar', 'Sport Boys', 'Sport Huancayo', 'Sporting Cristal', 'Universitario', 'UTC'].map(n => ({ name: n, league: 'Liga 1', country: 'Peru' })),
  // Liga Portugal 2 (Portugal — 2026/27)
  ...['Benfica B', 'Chaves', 'Farense', 'Feirense', 'Felgueiras', 'Leixoes', 'Lusitania Lourosa', 'Oliveirense', 'Pacos de Ferreira', 'Penafiel', 'Portimonense', 'Porto B', 'Sporting CP B', 'Torreense', 'Uniao de Leiria', 'Vizela', 'AVS', 'Tondela', 'Amarante', 'Academica'].map(n => ({ name: n, league: 'Liga Portugal 2', country: 'Portugal' })),
  // Premier League (England)
  ...['Arsenal', 'Aston Villa', 'Chelsea', 'Crystal Palace', 'Liverpool', 'Manchester City', 'Newcastle United', 'Nottingham Forest', 'Tottenham'].map(n => ({ name: n, league: 'Premier League', country: 'England' })),
  // La Liga (Spain)
  ...['Athletic Bilbao', 'Atletico Madrid', 'Barcelona', 'Celta Vigo', 'Rayo Vallecano', 'Real Betis', 'Real Madrid', 'Villarreal'].map(n => ({ name: n, league: 'La Liga', country: 'Spain' })),
  // Serie A (Italy)
  ...['Atalanta', 'Bologna', 'Fiorentina', 'Inter Milan', 'Juventus', 'Napoli', 'Roma'].map(n => ({ name: n, league: 'Serie A', country: 'Italy' })),
  // Bundesliga (Germany)
  ...['Bayer Leverkusen', 'Bayern Munich', 'Borussia Dortmund', 'Eintracht Frankfurt', 'Mainz', 'Freiburg', 'VfB Stuttgart'].map(n => ({ name: n, league: 'Bundesliga', country: 'Germany' })),
  // Ligue 1 (France)
  ...['Lille', 'Lyon', 'Marseille', 'Monaco', 'Nice', 'Paris Saint-Germain', 'Strasbourg'].map(n => ({ name: n, league: 'Ligue 1', country: 'France' })),
  // Eredivisie (Netherlands)
  ...['Ajax', 'AZ Alkmaar', 'Feyenoord', 'Go Ahead Eagles', 'PSV', 'FC Utrecht'].map(n => ({ name: n, league: 'Eredivisie', country: 'Netherlands' })),
  // Primeira Liga (Portugal)
  ...['Benfica', 'Braga', 'Porto', 'Santa Clara', 'Sporting CP'].map(n => ({ name: n, league: 'Liga Portugal', country: 'Portugal' })),
  // Belgian Pro League (Belgium)
  ...['Anderlecht', 'Charleroi', 'Club Brugge', 'Genk', 'Union Saint-Gilloise'].map(n => ({ name: n, league: 'Belgian Pro League', country: 'Belgium' })),
  // Scottish Premiership (Scotland)
  ...['Aberdeen', 'Celtic', 'Dundee United', 'Hibernian', 'Rangers'].map(n => ({ name: n, league: 'Scottish Premiership', country: 'Scotland' })),
  // Austrian Bundesliga (Austria — 2026/27)
  ...['Austria Wien', 'Rapid Wien', 'Red Bull Salzburg', 'Sturm Graz', 'Wolfsberger AC', 'Austria Lustenau'].map(n => ({ name: n, league: 'Austrian Bundesliga', country: 'Austria' })),
  // Swiss Super League (Switzerland — 2026/27)
  ...['Basel', 'Lausanne-Sport', 'Lugano', 'Servette', 'Young Boys', 'Vaduz'].map(n => ({ name: n, league: 'Swiss Super League', country: 'Switzerland' })),
  // Swiss Challenge League (Switzerland — 2026/27)
  ...['Winterthur'].map(n => ({ name: n, league: 'Swiss Challenge League', country: 'Switzerland' })),
  // Super Lig (Turkey)
  ...['Besiktas', 'Fenerbahce', 'Galatasaray', 'Istanbul Basaksehir', 'Samsunspor'].map(n => ({ name: n, league: 'Süper Lig', country: 'Turkey' })),
  // Czech First League (Czechia — 2026/27)
  ...['Banik Ostrava', 'Sigma Olomouc', 'Slavia Prague', 'Sparta Prague', 'Viktoria Plzen', 'Zbrojovka Brno'].map(n => ({ name: n, league: 'Czech First League', country: 'Czechia' })),
  // Super League Greece (Greece — 2026/27)
  ...['AEK Athens', 'Aris', 'Olympiacos', 'Panathinaikos', 'PAOK', 'Iraklis', 'Kalamata'].map(n => ({ name: n, league: 'Super League Greece', country: 'Greece' })),
  // Ukrainian Premier League (Ukraine — 2026/27)
  ...['Dynamo Kyiv', 'Polissya Zhytomyr', 'Shakhtar Donetsk', 'Bukovyna Chernivtsi', 'Chornomorets Odesa'].map(n => ({ name: n, league: 'Ukrainian Premier League', country: 'Ukraine' })),
  // Danish Superliga (Denmark — 2026/27)
  ...['Brondby', 'Copenhagen', 'Midtjylland', 'Silkeborg', 'Lyngby'].map(n => ({ name: n, league: 'Danish Superliga', country: 'Denmark' })),
  // Eliteserien (Norway — 2026/27)
  ...['Bodo/Glimt', 'Brann', 'Fredrikstad', 'Rosenborg', 'Viking', 'Lillestrøm', 'Start', 'Aalesund'].map(n => ({ name: n, league: 'Eliteserien', country: 'Norway' })),
  // Allsvenskan (Sweden — 2026/27)
  ...['AIK', 'BK Hacken', 'Hammarby IF', 'Malmo FF', 'Västerås SK', 'Kalmar FF', 'Örgryte IS'].map(n => ({ name: n, league: 'Allsvenskan', country: 'Sweden' })),
  // Ekstraklasa (Poland — 2026/27)
  ...['Jagiellonia Bialystok', 'Lech Poznan', 'Legia Warsaw', 'Rakow Czestochowa', 'Wisła Kraków', 'Śląsk Wrocław', 'Wieczysta Kraków'].map(n => ({ name: n, league: 'Ekstraklasa', country: 'Poland' })),
  // HNL (Croatia — 2026/27)
  ...['Dinamo Zagreb', 'Hajduk Split', 'Rijeka', 'Varazdin', 'Rudeš'].map(n => ({ name: n, league: 'HNL', country: 'Croatia' })),
  // Serbian SuperLiga (Serbia — 2026/27)
  ...['Novi Pazar', 'Partizan', 'Radnicki 1923', 'Red Star Belgrade', 'Zemun', 'Mačva'].map(n => ({ name: n, league: 'Serbian SuperLiga', country: 'Serbia' })),
  // Liga I (Romania — 2026/27)
  ...['CFR Cluj', 'FCSB', 'Universitatea Cluj', 'Universitatea Craiova', 'Corvinul Hunedoara', 'Sepsi OSK'].map(n => ({ name: n, league: 'Liga I', country: 'Romania' })),
  // Nemzeti Bajnoksag I (Hungary — 2026/27)
  ...['Ferencvaros', 'Gyori ETO', 'Paks', 'Puskas Akademia', 'Vasas', 'Kispest-Honvéd'].map(n => ({ name: n, league: 'Nemzeti Bajnoksag I', country: 'Hungary' })),
  // Cypriot First Division (Cyprus — 2026/27)
  ...['AEK Larnaca', 'Aris Limassol', 'Omonia', 'Pafos', 'Nea Salamina', 'Karmiotissa', 'Omonia 29M'].map(n => ({ name: n, league: 'Cypriot First Division', country: 'Cyprus' })),
  // Israeli Premier League (Israel)
  ...['Beitar Jerusalem', 'Hapoel Beer Sheva', 'Maccabi Haifa', 'Maccabi Tel Aviv'].map(n => ({ name: n, league: "Ligat Ha'Al", country: 'Israel' })),
  // First Professional League (Bulgaria — 2026/27)
  ...['Arda', 'Cherno More', 'Levski Sofia', 'Ludogorets Razgrad', 'Dunav Ruse'].map(n => ({ name: n, league: 'First Professional League', country: 'Bulgaria' })),
  // Slovak First League (Slovakia — 2026/27)
  ...['Kosice', 'Slovan Bratislava', 'Spartak Trnava', 'Zilina', 'Dukla Banská Bystrica'].map(n => ({ name: n, league: 'Slovak First League', country: 'Slovakia' })),
  // PrvaLiga (Slovenia — 2026/27)
  ...['Celje', 'Koper', 'Maribor', 'Olimpija Ljubljana', 'Brinje Grosuplje'].map(n => ({ name: n, league: 'PrvaLiga', country: 'Slovenia' })),
  // Azerbaijan Premier League (Azerbaijan)
  ...['Araz-Naxcivan', 'Qarabag', 'Sabah', 'Zira'].map(n => ({ name: n, league: 'Azerbaijan Premier League', country: 'Azerbaijan' })),
  // Kazakhstan Premier League (Kazakhstan)
  ...['Aktobe', 'Astana', 'Kairat', 'Ordabasy'].map(n => ({ name: n, league: 'Kazakhstan Premier League', country: 'Kazakhstan' })),
  // Moldovan Super Liga (Moldova)
  ...['Milsami Orhei', 'Petrocub Hincesti', 'Sheriff Tiraspol', 'Zimbru Chisinau'].map(n => ({ name: n, league: 'Moldovan Super Liga', country: 'Moldova' })),
  // Latvian Higher League (Latvia — 2026)
  ...['Auda', 'Daugavpils', 'RFS', 'Riga', 'Ogre United'].map(n => ({ name: n, league: 'Latvian Higher League', country: 'Latvia' })),
  // A Lyga (Lithuania — 2026)
  ...['Banga', 'Hegelmann', 'Kauno Zalgiris', 'Zalgiris', 'TransINVEST'].map(n => ({ name: n, league: 'A Lyga', country: 'Lithuania' })),
  // Meistriliiga (Estonia — 2026)
  ...['FCI Levadia', 'Flora', 'Nomme Kalju', 'Paide Linnameeskond', 'Nõmme United'].map(n => ({ name: n, league: 'Meistriliiga', country: 'Estonia' })),
  // Veikkausliiga (Finland — 2026/27)
  ...['HJK', 'Ilves', 'KuPS', 'SJK', 'FC Lahti', 'TPS'].map(n => ({ name: n, league: 'Veikkausliiga', country: 'Finland' })),
  // Armenian Premier League (Armenia)
  ...['Ararat-Armenia', 'Noah', 'Pyunik', 'Urartu'].map(n => ({ name: n, league: 'Armenian Premier League', country: 'Armenia' })),
  // Erovnuli Liga (Georgia — 2026)
  ...['Dila Gori', 'Iberia 1999', 'Spaeri', 'Torpedo Kutaisi', 'Rustavi', 'Meshakhte'].map(n => ({ name: n, league: 'Erovnuli Liga', country: 'Georgia' })),
  // Belarusian Premier League (Belarus — 2026)
  ...['Dinamo Minsk', 'Dynamo Brest', 'Neman Grodno', 'Torpedo-BelAZ Zhodino', 'Baranovichi', 'Dnepr Mogilev', 'Belshina Bobruisk'].map(n => ({ name: n, league: 'Belarusian Premier League', country: 'Belarus' })),
  // Football Superleague of Kosovo (Kosovo)
  ...['Ballkani', 'Drita', 'Malisheva', 'Prishtina'].map(n => ({ name: n, league: 'Football Superleague of Kosovo', country: 'Kosovo' })),
  // Besta deild karla (Iceland — 2026)
  ...['Breidablik', 'KA', 'Valur', 'Vikingur Reykjavik', 'Þór Akureyri', 'Keflavík'].map(n => ({ name: n, league: 'Besta deild karla', country: 'Iceland' })),
  // NIFL Premiership (Northern Ireland — 2026/27)
  ...['Cliftonville', 'Dungannon Swifts', 'Larne', 'Linfield', 'Limavady United'].map(n => ({ name: n, league: 'NIFL Premiership', country: 'Northern Ireland' })),
  // Cymru Premier (Wales — 2026/27)
  ...['Haverfordwest County', 'Penybont', 'The New Saints', 'Airbus UK Broughton', 'Ammanford', 'Cambrian United', 'Holywell Town', 'Llandudno', 'Trefelin BGC'].map(n => ({ name: n, league: 'Cymru Premier', country: 'Wales' })),
  // League of Ireland Premier Division (Republic of Ireland — 2026)
  ...['Shamrock Rovers', 'Shelbourne', "St Patrick's Athletic", 'Dundalk'].map(n => ({ name: n, league: 'League of Ireland Premier Division', country: 'Republic of Ireland' })),
  // Luxembourg National Division (Luxembourg)
  ...['Differdange 03', 'F91 Dudelange', 'Racing Union', 'UNA Strassen'].map(n => ({ name: n, league: 'Luxembourg National Division', country: 'Luxembourg' })),
  // Maltese Premier League (Malta — 2026/27)
  ...['Birkirkara', 'Floriana', 'Hamrun Spartans', 'Hibernians', 'Balzan', "Birżebbuġa St. Peter's"].map(n => ({ name: n, league: 'Maltese Premier League', country: 'Malta' })),
  // Kategoria Superiore (Albania — 2026/27)
  ...['Dinamo City', 'Egnatia', 'Partizani', 'Vllaznia', 'Laçi', 'Skënderbeu'].map(n => ({ name: n, league: 'Kategoria Superiore', country: 'Albania' })),
  // Macedonian First League (North Macedonia — 2026/27)
  ...['Shkendija', 'Sileks', 'Vardar', 'Bregalnica Štip', 'Skopje', 'Kumanovo', 'Bashkimi', 'Shkëndija Haraçinë'].map(n => ({ name: n, league: 'Macedonian First League', country: 'North Macedonia' })),
  // Montenegrin First League (Montenegro)
  ...['Buducnost Podgorica', 'Decic', 'Sutjeska'].map(n => ({ name: n, league: 'Montenegrin First League', country: 'Montenegro' })),
  // Premier League of Bosnia and Herzegovina (2026/27)
  ...['Borac Banja Luka', 'Sarajevo', 'Zeljeznicar', 'Zrinjski Mostar', 'Čelik Zenica', 'BSK Banja Luka'].map(n => ({ name: n, league: 'Premier League of Bosnia and Herzegovina', country: 'Bosnia and Herzegovina' })),
  // Betri deildin (Faroe Islands — 2026)
  ...['HB', 'KI', 'NSI', 'Vikingur Gota', 'Skála ÍF', 'AB Argir'].map(n => ({ name: n, league: 'Betri deildin', country: 'Faroe Islands' })),
  // Primera Divisio (Andorra)
  ...["Atletic Club d'Escaldes", 'FC Santa Coloma', "Inter Club d'Escaldes"].map(n => ({ name: n, league: 'Primera Divisio', country: 'Andorra' })),
  // Campionato Sammarinese (San Marino)
  ...['La Fiorita', 'Tre Fiori', 'Virtus'].map(n => ({ name: n, league: 'Campionato Sammarinese', country: 'San Marino' })),
  // Gibraltar Football League (Gibraltar)
  ...['Lincoln Red Imps', 'Magpies', "St Joseph's"].map(n => ({ name: n, league: 'Gibraltar Football League', country: 'Gibraltar' })),
  // Liechtenstein Cup League (Liechtenstein) — Liechtenstein has no domestic
  // league; its clubs play in the Swiss pyramid. Kept as a unique placeholder
  // so the competition name does not collide with Switzerland's tier-2.
  ...['Vaduz'].map(n => ({ name: n, league: 'Liechtenstein Cup League', country: 'Liechtenstein' })),
];

export const STADIUMS_SEED: { name: string; city: string; country: string; capacity: number; team_name: string | null }[] = [
  // ===== ENGLAND - Premier League =====
  { name: 'Old Trafford', city: 'Manchester', country: 'England', capacity: 74310, team_name: 'Manchester United' },
  { name: 'Anfield', city: 'Liverpool', country: 'England', capacity: 61276, team_name: 'Liverpool' },
  { name: 'Emirates Stadium', city: 'London', country: 'England', capacity: 60704, team_name: 'Arsenal' },
  { name: 'Stamford Bridge', city: 'London', country: 'England', capacity: 40343, team_name: 'Chelsea' },
  { name: 'Etihad Stadium', city: 'Manchester', country: 'England', capacity: 53400, team_name: 'Manchester City' },
  { name: 'Tottenham Hotspur Stadium', city: 'London', country: 'England', capacity: 62850, team_name: 'Tottenham' },
  { name: 'Villa Park', city: 'Birmingham', country: 'England', capacity: 42749, team_name: 'Aston Villa' },
  { name: 'Vitality Stadium', city: 'Bournemouth', country: 'England', capacity: 11307, team_name: 'AFC Bournemouth' },
  { name: 'Gtech Community Stadium', city: 'London', country: 'England', capacity: 17250, team_name: 'Brentford' },
  { name: 'Amex Stadium', city: 'Brighton', country: 'England', capacity: 31800, team_name: 'Brighton & Hove Albion' },
  { name: 'Turf Moor', city: 'Burnley', country: 'England', capacity: 21944, team_name: 'Burnley' },
  { name: 'Selhurst Park', city: 'London', country: 'England', capacity: 25194, team_name: 'Crystal Palace' },
  { name: 'Hill Dickinson Stadium', city: 'Liverpool', country: 'England', capacity: 52769, team_name: 'Everton' },
  { name: 'Craven Cottage', city: 'London', country: 'England', capacity: 29589, team_name: 'Fulham' },
  { name: 'Elland Road', city: 'Leeds', country: 'England', capacity: 37608, team_name: 'Leeds United' },
  { name: "St James' Park", city: 'Newcastle', country: 'England', capacity: 52257, team_name: 'Newcastle United' },
  { name: 'City Ground', city: 'Nottingham', country: 'England', capacity: 30404, team_name: 'Nottingham Forest' },
  { name: 'Stadium of Light', city: 'Sunderland', country: 'England', capacity: 49000, team_name: 'Sunderland' },
  { name: 'London Stadium', city: 'London', country: 'England', capacity: 62500, team_name: 'West Ham United' },
  { name: 'Molineux Stadium', city: 'Wolverhampton', country: 'England', capacity: 31750, team_name: 'Wolverhampton Wanderers' },
  // ===== ENGLAND - EFL Championship =====
  { name: 'Ewood Park', city: 'Blackburn', country: 'England', capacity: 31367, team_name: 'Blackburn Rovers' },
  { name: 'Ashton Gate', city: 'Bristol', country: 'England', capacity: 27000, team_name: 'Bristol City' },
  { name: 'Coventry Building Society Arena', city: 'Coventry', country: 'England', capacity: 32609, team_name: 'Coventry City' },
  { name: 'Pride Park Stadium', city: 'Derby', country: 'England', capacity: 32956, team_name: 'Derby County' },
  { name: 'MKM Stadium', city: 'Hull', country: 'England', capacity: 25400, team_name: 'Hull City' },
  { name: 'Riverside Stadium', city: 'Middlesbrough', country: 'England', capacity: 34742, team_name: 'Middlesbrough' },
  { name: 'The Den', city: 'London', country: 'England', capacity: 20146, team_name: 'Millwall' },
  { name: 'Carrow Road', city: 'Norwich', country: 'England', capacity: 27244, team_name: 'Norwich City' },
  { name: 'Kassam Stadium', city: 'Oxford', country: 'England', capacity: 12500, team_name: 'Oxford United' },
  { name: 'Fratton Park', city: 'Portsmouth', country: 'England', capacity: 21100, team_name: 'Portsmouth' },
  { name: 'Deepdale', city: 'Preston', country: 'England', capacity: 23404, team_name: 'Preston North End' },
  { name: 'Loftus Road', city: 'London', country: 'England', capacity: 18439, team_name: 'Queens Park Rangers' },
  { name: 'Bramall Lane', city: 'Sheffield', country: 'England', capacity: 32050, team_name: 'Sheffield United' },
  { name: 'Hillsborough Stadium', city: 'Sheffield', country: 'England', capacity: 39732, team_name: 'Sheffield Wednesday' },
  { name: 'bet365 Stadium', city: 'Stoke-on-Trent', country: 'England', capacity: 30089, team_name: 'Stoke City' },
  { name: 'Swansea.com Stadium', city: 'Swansea', country: 'England', capacity: 21088, team_name: 'Swansea City' },
  { name: 'Vicarage Road', city: 'Watford', country: 'England', capacity: 22200, team_name: 'Watford' },
  { name: 'The Hawthorns', city: 'West Bromwich', country: 'England', capacity: 26850, team_name: 'West Bromwich Albion' },
  { name: 'Portman Road', city: 'Ipswich', country: 'England', capacity: 30311, team_name: 'Ipswich Town' },
  { name: 'King Power Stadium', city: 'Leicester', country: 'England', capacity: 32259, team_name: 'Leicester City' },
  { name: "St Mary's Stadium", city: 'Southampton', country: 'England', capacity: 32384, team_name: 'Southampton' },
  { name: "St Andrew's", city: 'Birmingham', country: 'England', capacity: 29409, team_name: 'Birmingham City' },
  { name: 'Racecourse Ground', city: 'Wrexham', country: 'England', capacity: 13341, team_name: 'Wrexham' },
  { name: 'The Valley', city: 'London', country: 'England', capacity: 27111, team_name: 'Charlton Athletic' },
  // ===== SPAIN =====
  { name: 'Santiago Bernabeu', city: 'Madrid', country: 'Spain', capacity: 81044, team_name: 'Real Madrid' },
  { name: 'Camp Nou', city: 'Barcelona', country: 'Spain', capacity: 99354, team_name: 'Barcelona' },
  { name: 'Wanda Metropolitano', city: 'Madrid', country: 'Spain', capacity: 68456, team_name: 'Atletico Madrid' },
  { name: 'San Mames Stadium', city: 'Bilbao', country: 'Spain', capacity: 53332, team_name: 'Athletic Bilbao' },
  { name: 'Reale Arena', city: 'San Sebastian', country: 'Spain', capacity: 39500, team_name: 'Real Sociedad' },
  { name: 'Estadio de la Ceramica', city: 'Villarreal', country: 'Spain', capacity: 23500, team_name: 'Villarreal' },
  { name: 'Benito Villamarin Stadium', city: 'Seville', country: 'Spain', capacity: 60720, team_name: 'Real Betis' },
  { name: 'Mestalla Stadium', city: 'Valencia', country: 'Spain', capacity: 49430, team_name: 'Valencia' },
  { name: 'Ramon Sanchez Pizjuan Stadium', city: 'Seville', country: 'Spain', capacity: 43883, team_name: 'Sevilla' },
  { name: 'Balaidos', city: 'Vigo', country: 'Spain', capacity: 29000, team_name: 'Celta Vigo' },
  { name: 'El Sadar Stadium', city: 'Pamplona', country: 'Spain', capacity: 23576, team_name: 'Osasuna' },
  { name: 'Mallorca Son Moix Stadium', city: 'Palma', country: 'Spain', capacity: 26000, team_name: 'Mallorca' },
  { name: 'Coliseum Alfonso Perez', city: 'Getafe', country: 'Spain', capacity: 17393, team_name: 'Getafe' },
  { name: 'Vallecas Stadium', city: 'Madrid', country: 'Spain', capacity: 14708, team_name: 'Rayo Vallecano' },
  { name: 'RCDE Stadium', city: 'Cornella de Llobregat', country: 'Spain', capacity: 40500, team_name: 'Espanyol' },
  { name: 'Mendizorrotza Stadium', city: 'Vitoria-Gasteiz', country: 'Spain', capacity: 19840, team_name: 'Alaves' },
  { name: 'Estadi Montilivi', city: 'Girona', country: 'Spain', capacity: 14500, team_name: 'Girona' },
  { name: 'Estadi Ciutat de Valencia', city: 'Valencia', country: 'Spain', capacity: 26354, team_name: 'Levante' },
  { name: 'Martinez Valero Stadium', city: 'Elche', country: 'Spain', capacity: 33732, team_name: 'Elche' },
  { name: 'Carlos Tartiere Stadium', city: 'Oviedo', country: 'Spain', capacity: 30500, team_name: 'Real Oviedo' },
  // ===== GERMANY =====
  { name: 'Allianz Arena', city: 'Munich', country: 'Germany', capacity: 75024, team_name: 'Bayern Munich' },
  { name: 'Signal Iduna Park', city: 'Dortmund', country: 'Germany', capacity: 81365, team_name: 'Borussia Dortmund' },
  { name: 'Red Bull Arena', city: 'Leipzig', country: 'Germany', capacity: 47069, team_name: 'RB Leipzig' },
  { name: 'BayArena', city: 'Leverkusen', country: 'Germany', capacity: 30210, team_name: 'Bayer Leverkusen' },
  { name: 'Deutsche Bank Park', city: 'Frankfurt', country: 'Germany', capacity: 58000, team_name: 'Eintracht Frankfurt' },
  { name: 'MHPArena', city: 'Stuttgart', country: 'Germany', capacity: 60449, team_name: 'VfB Stuttgart' },
  { name: 'Volkswagen Arena', city: 'Wolfsburg', country: 'Germany', capacity: 30000, team_name: 'VfL Wolfsburg' },
  { name: 'Mewa Arena', city: 'Mainz', country: 'Germany', capacity: 33305, team_name: 'Mainz 05' },
  { name: 'Europa-Park Stadion', city: 'Freiburg', country: 'Germany', capacity: 34700, team_name: 'SC Freiburg' },
  { name: 'PreZero Arena', city: 'Sinsheim', country: 'Germany', capacity: 30150, team_name: 'TSG Hoffenheim' },
  { name: 'Borussia-Park', city: 'Monchengladbach', country: 'Germany', capacity: 54042, team_name: 'Borussia Monchengladbach' },
  { name: 'Stadion An der Alten Foersterei', city: 'Berlin', country: 'Germany', capacity: 22012, team_name: 'Union Berlin' },
  { name: 'WWK Arena', city: 'Augsburg', country: 'Germany', capacity: 30660, team_name: 'FC Augsburg' },
  { name: 'Weserstadion', city: 'Bremen', country: 'Germany', capacity: 42100, team_name: 'Werder Bremen' },
  { name: 'Millerntor-Stadion', city: 'Hamburg', country: 'Germany', capacity: 29546, team_name: 'FC St. Pauli' },
  { name: 'Voith-Arena', city: 'Heidenheim', country: 'Germany', capacity: 15000, team_name: 'Heidenheim' },
  { name: 'Volksparkstadion', city: 'Hamburg', country: 'Germany', capacity: 57000, team_name: 'Hamburger SV' },
  { name: 'RheinEnergieStadion', city: 'Cologne', country: 'Germany', capacity: 49698, team_name: '1. FC Koln' },
  // ===== ITALY =====
  { name: 'San Siro', city: 'Milan', country: 'Italy', capacity: 75923, team_name: 'AC Milan / Inter' },
  { name: 'Allianz Stadium', city: 'Turin', country: 'Italy', capacity: 41507, team_name: 'Juventus' },
  { name: 'Stadio Diego Armando Maradona', city: 'Naples', country: 'Italy', capacity: 54726, team_name: 'Napoli' },
  { name: 'Gewiss Stadium', city: 'Bergamo', country: 'Italy', capacity: 24950, team_name: 'Atalanta' },
  { name: "Stadio Renato Dall'Ara", city: 'Bologna', country: 'Italy', capacity: 36462, team_name: 'Bologna' },
  { name: 'Unipol Domus', city: 'Cagliari', country: 'Italy', capacity: 16416, team_name: 'Cagliari' },
  { name: 'Stadio Giuseppe Sinigaglia', city: 'Como', country: 'Italy', capacity: 13602, team_name: 'Como' },
  { name: 'Stadio Giovanni Zini', city: 'Cremona', country: 'Italy', capacity: 16003, team_name: 'Cremonese' },
  { name: 'Stadio Artemio Franchi', city: 'Florence', country: 'Italy', capacity: 43147, team_name: 'Fiorentina' },
  { name: 'Stadio Luigi Ferraris', city: 'Genoa', country: 'Italy', capacity: 36599, team_name: 'Genoa' },
  { name: 'Stadio Olimpico', city: 'Rome', country: 'Italy', capacity: 70634, team_name: 'AS Roma / Lazio' },
  { name: 'Stadio Via del Mare', city: 'Lecce', country: 'Italy', capacity: 31533, team_name: 'Lecce' },
  { name: 'Stadio Ennio Tardini', city: 'Parma', country: 'Italy', capacity: 22885, team_name: 'Parma' },
  { name: 'Arena Garibaldi', city: 'Pisa', country: 'Italy', capacity: 25000, team_name: 'Pisa' },
  { name: 'Mapei Stadium', city: 'Reggio Emilia', country: 'Italy', capacity: 21584, team_name: 'Sassuolo' },
  { name: 'Stadio Olimpico Grande Torino', city: 'Turin', country: 'Italy', capacity: 28177, team_name: 'Torino' },
  { name: 'Bluenergy Stadium', city: 'Udine', country: 'Italy', capacity: 25144, team_name: 'Udinese' },
  { name: 'Stadio Marcantonio Bentegodi', city: 'Verona', country: 'Italy', capacity: 39371, team_name: 'Hellas Verona' },
  // ===== FRANCE =====
  { name: 'Parc des Princes', city: 'Paris', country: 'France', capacity: 47929, team_name: 'Paris Saint-Germain' },
  { name: 'Stade Velodrome', city: 'Marseille', country: 'France', capacity: 67394, team_name: 'Marseille' },
  { name: 'Groupama Stadium', city: 'Lyon', country: 'France', capacity: 59186, team_name: 'Lyon' },
  { name: 'Stade Louis II', city: 'Monaco', country: 'France', capacity: 18523, team_name: 'Monaco' },
  { name: 'Allianz Riviera', city: 'Nice', country: 'France', capacity: 35624, team_name: 'Nice' },
  { name: 'Stade Pierre-Mauroy', city: 'Lille', country: 'France', capacity: 50083, team_name: 'Lille' },
  { name: 'Roazhon Park', city: 'Rennes', country: 'France', capacity: 29194, team_name: 'Rennes' },
  { name: 'Stade de la Meinau', city: 'Strasbourg', country: 'France', capacity: 26109, team_name: 'Strasbourg' },
  { name: 'Stade Bollaert-Delelis', city: 'Lens', country: 'France', capacity: 38223, team_name: 'Lens' },
  { name: 'Stade de la Beaujoire', city: 'Nantes', country: 'France', capacity: 35322, team_name: 'Nantes' },
  { name: 'Stade Francis-Le Ble', city: 'Brest', country: 'France', capacity: 15931, team_name: 'Brest' },
  { name: 'Stadium de Toulouse', city: 'Toulouse', country: 'France', capacity: 33150, team_name: 'Toulouse' },
  { name: 'Stade Abbe-Deschamps', city: 'Auxerre', country: 'France', capacity: 18541, team_name: 'Auxerre' },
  { name: 'Stade Oceane', city: 'Le Havre', country: 'France', capacity: 25178, team_name: 'Le Havre' },
  { name: 'Stade Raymond Kopa', city: 'Angers', country: 'France', capacity: 17835, team_name: 'Angers' },
  { name: 'Stade du Moustoir', city: 'Lorient', country: 'France', capacity: 18890, team_name: 'Lorient' },
  { name: 'Stade Jean-Bouin', city: 'Paris', country: 'France', capacity: 20000, team_name: 'Paris FC' },
  { name: 'Stade Saint-Symphorien', city: 'Metz', country: 'France', capacity: 30000, team_name: 'Metz' },
  // ===== PORTUGAL =====
  { name: 'Estadio da Luz', city: 'Lisbon', country: 'Portugal', capacity: 64642, team_name: 'Benfica' },
  { name: 'Estadio do Dragao', city: 'Porto', country: 'Portugal', capacity: 50033, team_name: 'Porto' },
  { name: 'Estadio Jose Alvalade', city: 'Lisbon', country: 'Portugal', capacity: 50095, team_name: 'Sporting CP' },
  { name: 'Estadio Municipal de Braga', city: 'Braga', country: 'Portugal', capacity: 30286, team_name: 'Braga' },
  { name: 'Estadio D. Afonso Henriques', city: 'Guimaraes', country: 'Portugal', capacity: 30000, team_name: 'Vitoria SC' },
  { name: 'Estadio Municipal de Famalicao', city: 'Famalicao', country: 'Portugal', capacity: 5307, team_name: 'Famalicao' },
  { name: 'Estadio Antonio Coimbra da Mota', city: 'Estoril', country: 'Portugal', capacity: 5015, team_name: 'Estoril' },
  { name: 'Estadio Municipal de Rio Maior', city: 'Rio Maior', country: 'Portugal', capacity: 7000, team_name: 'Casa Pia' },
  { name: 'Parque de Jogos Comendador Joaquim de Almeida Freitas', city: 'Moreira de Conegos', country: 'Portugal', capacity: 6150, team_name: 'Moreirense' },
  { name: 'Estadio dos Arcos', city: 'Vila do Conde', country: 'Portugal', capacity: 12815, team_name: 'Rio Ave' },
  { name: 'Estadio Cidade de Barcelos', city: 'Barcelos', country: 'Portugal', capacity: 12046, team_name: 'Gil Vicente' },
  { name: 'Estadio Municipal de Arouca', city: 'Arouca', country: 'Portugal', capacity: 5500, team_name: 'Arouca' },
  { name: 'Estadio de Sao Miguel', city: 'Ponta Delgada', country: 'Portugal', capacity: 13277, team_name: 'Santa Clara' },
  { name: 'Estadio Jose Gomes', city: 'Amadora', country: 'Portugal', capacity: 9288, team_name: 'Estrela da Amadora' },
  { name: 'Estadio da Madeira', city: 'Funchal', country: 'Portugal', capacity: 5500, team_name: 'Nacional' },
  { name: 'Estadio do CD das Aves', city: 'Vila das Aves', country: 'Portugal', capacity: 5400, team_name: 'AVS' },
  { name: 'Estadio Joao Cardoso', city: 'Tondela', country: 'Portugal', capacity: 5000, team_name: 'Tondela' },
  { name: 'Estadio do Alverca', city: 'Alverca do Ribatejo', country: 'Portugal', capacity: 8316, team_name: 'Alverca' },
  // ===== NETHERLANDS =====
  { name: 'Johan Cruyff Arena', city: 'Amsterdam', country: 'Netherlands', capacity: 55865, team_name: 'Ajax' },
  { name: 'De Kuip', city: 'Rotterdam', country: 'Netherlands', capacity: 47500, team_name: 'Feyenoord' },
  { name: 'Philips Stadion', city: 'Eindhoven', country: 'Netherlands', capacity: 35000, team_name: 'PSV' },
  { name: 'AFAS Stadion', city: 'Alkmaar', country: 'Netherlands', capacity: 19500, team_name: 'AZ Alkmaar' },
  { name: 'De Grolsch Veste', city: 'Enschede', country: 'Netherlands', capacity: 30205, team_name: 'FC Twente' },
  { name: 'Stadion Galgenwaard', city: 'Utrecht', country: 'Netherlands', capacity: 23750, team_name: 'FC Utrecht' },
  { name: 'Abe Lenstra Stadion', city: 'Heerenveen', country: 'Netherlands', capacity: 27224, team_name: 'SC Heerenveen' },
  { name: 'Euroborg', city: 'Groningen', country: 'Netherlands', capacity: 22329, team_name: 'FC Groningen' },
  { name: 'Goffertstadion', city: 'Nijmegen', country: 'Netherlands', capacity: 12500, team_name: 'NEC Nijmegen' },
  { name: 'MAC3PARK Stadion', city: 'Zwolle', country: 'Netherlands', capacity: 12500, team_name: 'PEC Zwolle' },
  { name: 'Sparta Stadion Het Kasteel', city: 'Rotterdam', country: 'Netherlands', capacity: 11026, team_name: 'Sparta Rotterdam' },
  { name: 'De Adelaarshorst', city: 'Deventer', country: 'Netherlands', capacity: 7500, team_name: 'Go Ahead Eagles' },
  { name: 'Erve Asito', city: 'Almelo', country: 'Netherlands', capacity: 13500, team_name: 'Heracles Almelo' },
  { name: 'Van Donge & De Roo Stadion', city: 'Rotterdam', country: 'Netherlands', capacity: 4500, team_name: 'Excelsior' },
  { name: 'Fortuna Sittard Stadion', city: 'Sittard', country: 'Netherlands', capacity: 12500, team_name: 'Fortuna Sittard' },
  { name: 'Rat Verlegh Stadion', city: 'Breda', country: 'Netherlands', capacity: 19000, team_name: 'NAC Breda' },
  { name: 'Rabobank IJmond Stadion', city: 'IJmuiden', country: 'Netherlands', capacity: 3150, team_name: 'Telstar' },
  { name: 'Kras Stadion', city: 'Volendam', country: 'Netherlands', capacity: 7500, team_name: 'FC Volendam' },
  // ===== SCOTLAND =====
  { name: 'Celtic Park', city: 'Glasgow', country: 'Scotland', capacity: 60411, team_name: 'Celtic' },
  { name: 'Ibrox Stadium', city: 'Glasgow', country: 'Scotland', capacity: 50817, team_name: 'Rangers' },
  { name: 'Tynecastle Park', city: 'Edinburgh', country: 'Scotland', capacity: 19852, team_name: 'Heart of Midlothian' },
  { name: 'Easter Road', city: 'Edinburgh', country: 'Scotland', capacity: 20421, team_name: 'Hibernian' },
  { name: 'Pittodrie Stadium', city: 'Aberdeen', country: 'Scotland', capacity: 20866, team_name: 'Aberdeen' },
  // ===== TURKEY =====
  { name: 'Turk Telekom Stadium', city: 'Istanbul', country: 'Turkey', capacity: 52695, team_name: 'Galatasaray' },
  { name: 'Sukru Saracoglu Stadium', city: 'Istanbul', country: 'Turkey', capacity: 50530, team_name: 'Fenerbahce' },
  { name: 'Tupras Stadyumu', city: 'Istanbul', country: 'Turkey', capacity: 41903, team_name: 'Besiktas' },
  { name: 'Senol Gunes Stadium', city: 'Trabzon', country: 'Turkey', capacity: 40782, team_name: 'Trabzonspor' },
  { name: 'Basaksehir Fatih Terim Stadium', city: 'Istanbul', country: 'Turkey', capacity: 17319, team_name: 'Istanbul Basaksehir' },
  { name: 'Samsun 19 Mayis Stadium', city: 'Samsun', country: 'Turkey', capacity: 33919, team_name: 'Samsunspor' },
  { name: 'Gursel Aksel Stadium', city: 'Izmir', country: 'Turkey', capacity: 19713, team_name: 'Goztepe' },
  // ===== BELGIUM =====
  { name: 'Lotto Park', city: 'Brussels', country: 'Belgium', capacity: 21500, team_name: 'Anderlecht' },
  { name: 'Bosuilstadion', city: 'Antwerp', country: 'Belgium', capacity: 16649, team_name: 'Royal Antwerp' },
  { name: 'Jan Breydel Stadium', city: 'Bruges', country: 'Belgium', capacity: 29062, team_name: 'Club Brugge / Cercle Brugge' },
  { name: 'Stade du Pays de Charleroi', city: 'Charleroi', country: 'Belgium', capacity: 14902, team_name: 'Charleroi' },
  { name: 'Florent Beeckmanstadion', city: 'Denderleeuw', country: 'Belgium', capacity: 7000, team_name: 'Dender' },
  { name: 'Cegeka Arena', city: 'Genk', country: 'Belgium', capacity: 24956, team_name: 'KRC Genk' },
  { name: 'Planet Group Arena', city: 'Ghent', country: 'Belgium', capacity: 20000, team_name: 'KAA Gent' },
  { name: 'AFAS-stadion Achter de Kazerne', city: 'Mechelen', country: 'Belgium', capacity: 16672, team_name: 'KV Mechelen' },
  { name: 'Den Dreef Stadion', city: 'Leuven', country: 'Belgium', capacity: 10020, team_name: 'OH Leuven' },
  { name: 'Stade du Tivoli', city: 'La Louviere', country: 'Belgium', capacity: 8000, team_name: 'RAAL La Louviere' },
  { name: 'Stayen', city: 'Sint-Truiden', country: 'Belgium', capacity: 14600, team_name: 'Sint-Truiden' },
  { name: 'Stade Maurice Dufrasne', city: 'Liege', country: 'Belgium', capacity: 27670, team_name: 'Standard Liege' },
  { name: 'Joseph Marien Stadium', city: 'Brussels', country: 'Belgium', capacity: 9400, team_name: 'Union Saint-Gilloise' },
  { name: 'Het Kuipje', city: 'Westerlo', country: 'Belgium', capacity: 8035, team_name: 'Westerlo' },
  { name: 'Regenboogstadion', city: 'Waregem', country: 'Belgium', capacity: 12500, team_name: 'Zulte Waregem' },
  // ===== SERBIA =====
  { name: 'Rajko Mitic Stadium', city: 'Belgrade', country: 'Serbia', capacity: 51328, team_name: 'Red Star Belgrade' },
  { name: 'Partizan Stadium', city: 'Belgrade', country: 'Serbia', capacity: 32710, team_name: 'Partizan' },
  { name: 'Karadjordje Stadium', city: 'Novi Sad', country: 'Serbia', capacity: 14458, team_name: 'Vojvodina' },
  { name: 'TSC Arena', city: 'Backa Topola', country: 'Serbia', capacity: 4500, team_name: 'TSC Backa Topola' },
  { name: 'Cukaricki Stadium', city: 'Belgrade', country: 'Serbia', capacity: 4070, team_name: 'Cukaricki' },
  // ===== UKRAINE =====
  { name: 'Arena Lviv', city: 'Lviv', country: 'Ukraine', capacity: 34915, team_name: 'Shakhtar Donetsk' },
  { name: 'Olimpiyskiy National Sports Complex', city: 'Kyiv', country: 'Ukraine', capacity: 70050, team_name: 'Dynamo Kyiv' },
  { name: 'Polissya Stadium', city: 'Zhytomyr', country: 'Ukraine', capacity: 5928, team_name: 'Polissya Zhytomyr' },
  { name: 'Cherkasy Central Stadium', city: 'Cherkasy', country: 'Ukraine', capacity: 10321, team_name: 'LNZ Cherkasy' },
  { name: 'OSC Metalist', city: 'Kharkiv', country: 'Ukraine', capacity: 40003, team_name: 'Metalist 1925 Kharkiv' },
  // ===== POLAND =====
  { name: 'Enea Stadion', city: 'Poznan', country: 'Poland', capacity: 42837, team_name: 'Lech Poznan' },
  { name: 'Arena Zabrze', city: 'Zabrze', country: 'Poland', capacity: 24563, team_name: 'Gornik Zabrze' },
  { name: 'Stadion Miejski Bialystok', city: 'Bialystok', country: 'Poland', capacity: 22372, team_name: 'Jagiellonia Bialystok' },
  { name: 'Limanowskiego Stadium', city: 'Czestochowa', country: 'Poland', capacity: 5500, team_name: 'Rakow Czestochowa' },
  { name: 'Stadion Kazimierza Gorskiego', city: 'Plock', country: 'Poland', capacity: 10800, team_name: 'Wisla Plock' },
  // ===== CZECH REPUBLIC =====
  { name: 'Eden Arena', city: 'Prague', country: 'Czechia', capacity: 19370, team_name: 'Slavia Prague' },
  { name: 'Letna Stadium', city: 'Prague', country: 'Czechia', capacity: 18944, team_name: 'Sparta Prague' },
  { name: 'Doosan Arena', city: 'Plzen', country: 'Czechia', capacity: 11700, team_name: 'Viktoria Plzen' },
  { name: 'Andruv Stadion', city: 'Olomouc', country: 'Czechia', capacity: 12484, team_name: 'Sigma Olomouc' },
  { name: 'Mestsky Stadion Vitkovice', city: 'Ostrava', country: 'Czechia', capacity: 15123, team_name: 'Banik Ostrava' },
  // ===== CROATIA =====
  { name: 'Maksimir Stadium', city: 'Zagreb', country: 'Croatia', capacity: 24851, team_name: 'Dinamo Zagreb' },
  { name: 'Poljud Stadium', city: 'Split', country: 'Croatia', capacity: 34198, team_name: 'Hajduk Split' },
  { name: 'Stadion Andelko Herjavec', city: 'Varazdin', country: 'Croatia', capacity: 10800, team_name: 'NK Varazdin' },
  { name: 'Stadion Rujevica', city: 'Rijeka', country: 'Croatia', capacity: 8279, team_name: 'Rijeka' },
  { name: 'Stadion Gradski Koprivnica', city: 'Koprivnica', country: 'Croatia', capacity: 3134, team_name: 'Slaven Belupo' },
  // ===== ICELAND =====
  { name: 'Vikingsvollur', city: 'Reykjavik', country: 'Iceland', capacity: 1540, team_name: 'Vikingur Reykjavik' },
  { name: 'Hlidarendi', city: 'Reykjavik', country: 'Iceland', capacity: 2465, team_name: 'Valur' },
  { name: 'Samsung-vollurinn', city: 'Gardabaer', country: 'Iceland', capacity: 1500, team_name: 'Stjarnan' },
  { name: 'Kopavogsvollur', city: 'Kopavogur', country: 'Iceland', capacity: 5501, team_name: 'Breidablik' },
  { name: 'Ulfarsardalsvollur', city: 'Reykjavik', country: 'Iceland', capacity: 2000, team_name: 'Fram Reykjavik' },
  // ===== NORWAY =====
  { name: 'SR-Bank Arena', city: 'Stavanger', country: 'Norway', capacity: 15900, team_name: 'Viking' },
  { name: 'Aspmyra Stadion', city: 'Bodo', country: 'Norway', capacity: 8270, team_name: 'Bodo/Glimt' },
  { name: 'Aker Stadion', city: 'Molde', country: 'Norway', capacity: 11167, team_name: 'Molde' },
  { name: 'Brann Stadion', city: 'Bergen', country: 'Norway', capacity: 17824, team_name: 'Brann' },
  { name: 'Lerkendal Stadion', city: 'Trondheim', country: 'Norway', capacity: 21166, team_name: 'Rosenborg' },
  // ===== NEUTRAL VENUES =====
  { name: 'Wembley Stadium', city: 'London', country: 'England', capacity: 90000, team_name: 'England National Team' },
  { name: 'Stade de France', city: 'Saint-Denis', country: 'France', capacity: 80698, team_name: 'France National Team' },
  { name: 'Ataturk Olympic Stadium', city: 'Istanbul', country: 'Turkey', capacity: 76092, team_name: 'Turkey National Team' },
  { name: 'Estadio de la Cartuja', city: 'Seville', country: 'Spain', capacity: 57619, team_name: 'Spain National Team / Real Betis' },
  { name: 'Puskas Arena', city: 'Budapest', country: 'Hungary', capacity: 67215, team_name: 'Hungary National Team' },
  { name: 'Arena Nationala', city: 'Bucharest', country: 'Romania', capacity: 55634, team_name: 'Romania National Team / FCSB' },
  // ===== ISRAEL =====
  { name: 'Teddy Stadium', city: 'Jerusalem', country: 'Israel', capacity: 31733, team_name: 'Beitar Jerusalem / Hapoel Jerusalem' },
  { name: 'Sammy Ofer Stadium', city: 'Haifa', country: 'Israel', capacity: 30820, team_name: 'Maccabi Haifa / Hapoel Haifa' },
  { name: 'Bloomfield Stadium', city: 'Tel Aviv', country: 'Israel', capacity: 29400, team_name: 'Maccabi Tel Aviv / Hapoel Tel Aviv' },
  { name: 'Turner Stadium', city: 'Beer Sheva', country: 'Israel', capacity: 16126, team_name: 'Hapoel Beer Sheva' },
  { name: 'Netanya Stadium (Miriam)', city: 'Netanya', country: 'Israel', capacity: 13610, team_name: 'Maccabi Netanya / Hapoel Hadera' },
  { name: 'HaMoshava Stadium', city: 'Petah Tikva', country: 'Israel', capacity: 11500, team_name: 'Hapoel Petah Tikva / Maccabi Petah Tikva' },
  { name: 'Doha Stadium', city: 'Sakhnin', country: 'Israel', capacity: 8000, team_name: 'Bnei Sakhnin / Hapoel Sakhnin' },
  { name: 'Herzliya Stadium', city: 'Herzliya', country: 'Israel', capacity: 8100, team_name: 'Hapoel Herzliya / Maccabi Herzliya' },
  { name: 'Winter Stadium', city: 'Ramat Gan', country: 'Israel', capacity: 8000, team_name: 'Hakoah Amidar Ramat Gan / Shikun Vatikim Ramat Gan' },
  { name: 'Yud-Alef Stadium', city: 'Ashdod', country: 'Israel', capacity: 7800, team_name: 'F.C. Ashdod / Maccabi Ironi Ashdod / Beitar Ashdod' },
  { name: 'Ramat Gan Stadium', city: 'Ramat Gan', country: 'Israel', capacity: 7000, team_name: 'Hapoel Ramat Gan / Kiryat Yam SC / Beitar Ramat Gan' },
  { name: 'Haberfeld Stadium', city: 'Rishon LeZion', country: 'Israel', capacity: 6000, team_name: 'Hapoel Rishon LeZion' },
  { name: 'HaShalom Stadium', city: 'Umm al-Fahm', country: 'Israel', capacity: 5800, team_name: 'Hapoel Umm al-Fahm / Maccabi Umm al-Fahm / Tzeirei Umm al-Fahm' },
  { name: 'Levita Stadium', city: 'Kfar Saba', country: 'Israel', capacity: 5800, team_name: 'Hapoel Kfar Saba / Beitar Kfar Saba / Hapoel Aliyah Kfar Saba' },
  { name: 'Kiryat Shmona Stadium', city: 'Kiryat Shmona', country: 'Israel', capacity: 5300, team_name: 'Hapoel Ironi Kiryat Shmona' },
  { name: 'Sala Stadium', city: 'Ashkelon', country: 'Israel', capacity: 5250, team_name: 'Hapoel Ashkelon / Maccabi Ashkelon / Ironi Ashkelon' },
  { name: 'Green Stadium', city: 'Nof HaGalil', country: 'Israel', capacity: 5200, team_name: 'Hapoel Nof HaGalil / Ironi Tiberias / Bnei Reineh' },
  { name: 'Acre Municipal Stadium', city: 'Acre', country: 'Israel', capacity: 5000, team_name: 'Hapoel Acre / Ahi Acre / Maccabi Ironi Acre' },
  { name: 'Daliyat al-Karmel Municipal Stadium', city: 'Daliyat al-Karmel', country: 'Israel', capacity: 5000, team_name: 'Hapoel Daliyat al-Karmel / Maccabi Daliyat al-Karmel' },
  { name: 'Ilut Stadium', city: 'Nazareth', country: 'Israel', capacity: 4932, team_name: 'Maccabi Ahi Nazareth / Al-Nahda Nazareth / Hapoel al-Ittihad Nazareth / Beitar al-Amal Nazareth' },
  { name: 'Tiberias Municipal Stadium', city: 'Tiberias', country: 'Israel', capacity: 4500, team_name: 'Ironi Tiberias' },
  { name: 'Grundman Stadium', city: 'Ramat HaSharon', country: 'Israel', capacity: 4300, team_name: 'Hapoel Nir Ramat HaSharon / Hapoel Morasha Ramat HaSharon' },
  { name: 'Hebrew University Stadium', city: 'Jerusalem', country: 'Israel', capacity: 4000, team_name: 'Agudat Sport Nordia Jerusalem' },
  { name: 'Ness Ziona Stadium', city: 'Ness Ziona', country: 'Israel', capacity: 3500, team_name: 'Sektzia Ness Ziona' },
  { name: 'Holon Municipal Stadium', city: 'Holon', country: 'Israel', capacity: 3500, team_name: 'Otzma Holon / Agudat Sport Holon' },
  { name: 'Afula Illit Stadium', city: 'Afula', country: 'Israel', capacity: 3000, team_name: 'Hapoel Afula' },
  { name: 'HaLohamim Stadium', city: 'Holon', country: 'Israel', capacity: 3000, team_name: 'Hapoel Tzafririm Holon / Holon Yermiyahu' },
  { name: 'Lod Municipal Stadium', city: 'Lod', country: 'Israel', capacity: 3000, team_name: 'Hapoel Lod / Hapoel Bnei Lod / MS Kafr Qasim' },
  { name: 'Bat Yam Municipal Stadium', city: 'Bat Yam', country: 'Israel', capacity: 2800, team_name: 'Beitar Tel Aviv / Hapoel Bat Yam' },
  { name: 'Hatikva Neighborhood Stadium', city: 'Tel Aviv', country: 'Israel', capacity: 2570, team_name: 'Bnei Yehuda Tel Aviv / Hapoel Kfar Shalem' },
  { name: 'Ramla Municipal Stadium', city: 'Ramla', country: 'Israel', capacity: 2500, team_name: 'Hapoel Ramla / Beitar Ramla / Ironi Ramla' },
  { name: 'Maccabi Tzur Shalom Stadium', city: 'Kiryat Bialik', country: 'Israel', capacity: 2000, team_name: 'Maccabi Tzur Shalom' },
  { name: 'Maccabi Field Stadium', city: 'Kafr Qasim', country: 'Israel', capacity: 2000, team_name: 'Shimshon Kafr Qasim' },
  { name: "Modi'in Municipal Stadium", city: "Modi'in", country: 'Israel', capacity: 2000, team_name: "Ironi Modi'in / Hapoel Hevel Modi'in" },
  { name: 'Kiryat Gat Municipal Stadium', city: 'Kiryat Gat', country: 'Israel', capacity: 2000, team_name: 'Maccabi Kiryat Gat / Beitar Ironi Kiryat Gat' },
  { name: 'Shefa-Amr Stadium', city: 'Shefa-Amr', country: 'Israel', capacity: 2000, team_name: 'Hapoel Shfaram / Maccabi Shefa-Amr / Ihud Bnei Shfaram' },
  { name: 'Raanana Municipal Stadium', city: 'Raanana', country: 'Israel', capacity: 2000, team_name: "Hapoel Ra'anana / Bnei Ra'anana" },
  { name: 'Taibe Stadium', city: 'Taibe', country: 'Israel', capacity: 1500, team_name: 'Shimshon Bnei Taibe / Tzeirey Taibe' },
  { name: 'Beit Shemesh Municipal Stadium', city: 'Beit Shemesh', country: 'Israel', capacity: 1500, team_name: 'Ironi Beit Shemesh' },
  { name: 'Migdal HaEmek Municipal Stadium', city: 'Migdal HaEmek', country: 'Israel', capacity: 1500, team_name: 'Hapoel Migdal HaEmek' },
  { name: 'Beit Shean Municipal Stadium', city: 'Beit Shean', country: 'Israel', capacity: 1500, team_name: "Hapoel Beit Shean / Hapoel Bik'at HaYarden" },
  { name: 'Tirat Carmel Municipal Stadium', city: 'Tirat Carmel', country: 'Israel', capacity: 1500, team_name: 'Hapoel Tirat HaCarmel / Maccabi Ironi Tirat HaCarmel' },
  { name: 'Yavne Municipal Stadium', city: 'Yavne', country: 'Israel', capacity: 1500, team_name: 'Maccabi Yavne / Beitar Yavne' },
  { name: 'Dimona Municipal Stadium', city: 'Dimona', country: 'Israel', capacity: 1500, team_name: 'F.C. Dimona / MS Dimona' },
  { name: 'Sderot Municipal Stadium', city: 'Sderot', country: 'Israel', capacity: 1500, team_name: 'Maccabi Ironi Sderot' },
  { name: 'Ofakim Municipal Stadium', city: 'Ofakim', country: 'Israel', capacity: 1500, team_name: 'Ironi Ofakim' },
  { name: 'Kiryat Ata Municipal Stadium', city: 'Kiryat Ata', country: 'Israel', capacity: 1500, team_name: 'Maccabi Kiryat Ata Bialik' },
  { name: 'Kfar Kanna Stadium', city: 'Kfar Kanna', country: 'Israel', capacity: 1500, team_name: 'Hapoel Kfar Kanna / Tzeirei Kafr Kanna / Maccabi Nujeidat Ahmed' },
  { name: 'Tira Stadium', city: 'Tira', country: 'Israel', capacity: 1500, team_name: 'MS Tira / Tzeirey Tira' },
  { name: 'Baqa al-Gharbiyye Stadium', city: 'Baqa al-Gharbiyye', country: 'Israel', capacity: 1500, team_name: 'Hapoel Ironi Baqa al-Gharbiyye' },
  { name: 'Karmiel Municipal Stadium', city: 'Karmiel', country: 'Israel', capacity: 1500, team_name: 'Hapoel Ironi Karmiel / Hapoel SC Karmiel Sefad' },
  { name: 'Nesher Stadium', city: 'Nesher', country: 'Israel', capacity: 1500, team_name: 'Ironi Nesher' },
  { name: 'Tamra Stadium', city: 'Tamra', country: 'Israel', capacity: 1500, team_name: 'Maccabi Ironi Tamra / Tzeirei Tamra' },
  { name: 'Nahariya Municipal Stadium', city: 'Nahariya', country: 'Israel', capacity: 1500, team_name: 'Beitar Nahariya / Hapoel Nahariya' },
  { name: 'Hod HaSharon Municipal Stadium', city: 'Hod HaSharon', country: 'Israel', capacity: 1500, team_name: 'Hapoel Hod HaSharon' },
  { name: 'Pardes Hanna Stadium', city: 'Pardes Hanna-Karkur', country: 'Israel', capacity: 1500, team_name: 'F.C. Pardes Hanna-Karkur / Beitar Pardes Hanna' },
  { name: "Ma'alot-Tarshiha Stadium", city: "Ma'alot-Tarshiha", country: 'Israel', capacity: 1500, team_name: "Maccabi Sektzia Ma'alot-Tarshiha" },
  { name: 'Ariel Municipal Stadium', city: 'Ariel', country: 'Israel', capacity: 1500, team_name: 'Ironi Ariel' },
  { name: 'Netivot Stadium', city: 'Netivot', country: 'Israel', capacity: 1500, team_name: 'Maccabi Ironi Netivot' },
  { name: 'Arad Municipal Stadium', city: 'Arad', country: 'Israel', capacity: 1500, team_name: 'Hapoel Arad / M.K. Mitar' },
  { name: 'Rahat Sports Complex Stadium', city: 'Rahat', country: 'Israel', capacity: 1500, team_name: 'Hapoel Rahat / Tzeirei Rahat' },
  { name: 'Itztoni Stadium', city: 'Rehovot', country: 'Israel', capacity: 1000, team_name: "Hapoel Marmorek / Maccabi Sha'arayim / Maccabi Rehovot" },
  { name: 'Eilat Stadium', city: 'Eilat', country: 'Israel', capacity: 1000, team_name: 'Bnei Eilat' },
  { name: 'Or Akiva Municipal Stadium', city: 'Or Akiva', country: 'Israel', capacity: 1000, team_name: 'Hapoel Ironi Or Akiva' },
  { name: 'Iksal Stadium', city: 'Iksal', country: 'Israel', capacity: 1000, team_name: 'Hapoel Iksal / Maccabi Ahi Iksal' },
  { name: 'Kaukab Stadium', city: 'Kaukab Abu al-Hija', country: 'Israel', capacity: 1000, team_name: 'Hapoel Kaukab' },
  { name: 'Kiryat Yam Municipal Stadium', city: 'Kiryat Yam', country: 'Israel', capacity: 1000, team_name: 'Hapoel Kiryat Yam' },
  { name: 'Mahane Yehuda Stadium', city: 'Jerusalem', country: 'Israel', capacity: 1000, team_name: 'Hapoel Mahane Yehuda Jerusalem' },
  { name: 'Kfar Yona Stadium', city: 'Kfar Yona', country: 'Israel', capacity: 1000, team_name: 'Maccabi Ironi Kfar Yona' },
  { name: 'Yehud Municipal Stadium', city: 'Yehud', country: 'Israel', capacity: 1000, team_name: 'Hapoel Yehud' },
  { name: 'Kiryat Ono Stadium', city: 'Kiryat Ono', country: 'Israel', capacity: 1000, team_name: 'Hapoel Kiryat Ono' },
  { name: 'Pardes Katz Stadium', city: 'Bnei Brak', country: 'Israel', capacity: 1000, team_name: 'Beitar Pardes Katz / Maccabi Pardes Katz' },
  { name: 'Yokneam Municipal Stadium', city: 'Yokneam', country: 'Israel', capacity: 1000, team_name: 'Hapoel Yokneam' },
  { name: 'Kiryat Malakhi Stadium', city: 'Kiryat Malakhi', country: 'Israel', capacity: 1000, team_name: 'Maccabi Kiryat Malakhi / Maccabi Ironi Kiryat Malakhi' },
  { name: 'Or Yehuda Stadium', city: 'Or Yehuda', country: 'Israel', capacity: 1000, team_name: 'F.C. Ironi Or Yehuda' },
  { name: 'Reineh Stadium', city: 'Reineh', country: 'Israel', capacity: 1000, team_name: 'Hapoel Reineh' },
  { name: "Bu'eine Stadium", city: 'Buaina-Nujeidat', country: 'Israel', capacity: 1000, team_name: "Hapoel Bu'eine" },
  { name: 'Mashhad Stadium', city: 'Mashhad', country: 'Israel', capacity: 1000, team_name: 'Beitar Ihud Mashhad' },
  { name: "Tur'an Stadium", city: "Tur'an", country: 'Israel', capacity: 1000, team_name: "F.C. Tzeirei Tur'an" },
  { name: 'Daburiyya Stadium', city: 'Daburiyya', country: 'Israel', capacity: 1000, team_name: 'MS Daburiya / Hapoel Daburiyya' },
  { name: 'Bir al-Maksur Stadium', city: 'Bir al-Maksur', country: 'Israel', capacity: 1000, team_name: 'Ahi Bir al-Maksur / Tzeirei Bir al-Maksur' },
  { name: 'Mejdel Krum Stadium', city: 'Majd al-Krum', country: 'Israel', capacity: 1000, team_name: 'Ihud Bnei Majd al-Krum' },
  { name: 'Arabe Stadium', city: 'Arrabe', country: 'Israel', capacity: 1000, team_name: 'Ahva Arraba / Hapoel Ironi Arraba / F.C. Bnei Arraba' },
  { name: 'Qalansawe Stadium', city: 'Qalansawe', country: 'Israel', capacity: 1000, team_name: 'Hapoel Qalansawe / Bnei Qalansawe' },
  { name: 'Jat Stadium', city: 'Jatt', country: 'Israel', capacity: 800, team_name: 'Hapoel Ihud Bnei Jatt' },
  { name: "Bnei Ar'ara Stadium", city: "Ar'ara", country: 'Israel', capacity: 1000, team_name: "Hapoel Bnei Ar'ara 'Ara" },
  { name: 'Faradis Stadium', city: 'Faradis', country: 'Israel', capacity: 800, team_name: 'Hapoel Bnei Furadis' },
  { name: 'Bnei Zalafa Stadium', city: 'Zalafa', country: 'Israel', capacity: 800, team_name: 'Hapoel Bnei Zalafa' },
  { name: 'Hurfeish Stadium', city: 'Hurfeish', country: 'Israel', capacity: 800, team_name: 'Hapoel Bnei Hurfeish' },
  { name: 'Sumei Stadium', city: 'Sumei', country: 'Israel', capacity: 800, team_name: 'Hapoel Ihud Bnei Sumei' },
  { name: 'Pardesiya Stadium', city: 'Pardesiya', country: 'Israel', capacity: 800, team_name: 'Hapoel Pardesiya' },
  { name: 'Mevaseret Zion Stadium', city: 'Mevaseret Zion', country: 'Israel', capacity: 800, team_name: 'Hapoel Mevaseret Zion' },
  { name: "Be'er Yaakov Stadium", city: "Be'er Yaakov", country: 'Israel', capacity: 800, team_name: 'Beer Yaakov A.' },
  { name: 'Yeruham Sports Stadium', city: 'Yeruham', country: 'Israel', capacity: 800, team_name: 'Hapoel Yeruham / Bnei Yeruham' },
  { name: 'Segev Shalom Stadium', city: 'Segev Shalom', country: 'Israel', capacity: 800, team_name: 'Hapoel Segev Shalom / Maccabi Segev Shalom' },
  { name: 'Hura Municipal Stadium', city: 'Hura', country: 'Israel', capacity: 800, team_name: 'Maccabi Iruni Hura' },
  { name: 'Tel Sheva Stadium', city: 'Tel Sheva', country: 'Israel', capacity: 800, team_name: 'Hapoel Tel Sheva' },
  { name: 'Tuba-Zangariyye Stadium', city: 'Tuba-Zangariyye', country: 'Israel', capacity: 800, team_name: 'Hapoel Tuba-Zangariyye' },
  { name: "Givat Ze'ev Stadium", city: "Givat Ze'ev", country: 'Israel', capacity: 800, team_name: "Beitar Shabi Givat-Ze'ev" },
  { name: "Ma'ale Adumim Stadium", city: "Ma'ale Adumim", country: 'Israel', capacity: 1000, team_name: "Beitar Ironi Ma'ale Adumim / Maccabi Jerusalem Ma'ale Adumim" },
  { name: 'Beit Jann Stadium', city: 'Beit Jann', country: 'Israel', capacity: 800, team_name: null },
  { name: 'Mghar Stadium', city: 'Maghar', country: 'Israel', capacity: 800, team_name: 'Hapoel Bnei Maghar' },
  { name: "Peki'in Stadium", city: "Peki'in", country: 'Israel', capacity: 800, team_name: "Hapoel Bnei Peki'in" },
  { name: "Bnei Mu'awiya Stadium", city: "Bnei Mu'awiya", country: 'Israel', capacity: 800, team_name: "Hapoel Bnei Mu'awiya" },
  { name: 'Bnei Musmus Stadium', city: 'Musmus', country: 'Israel', capacity: 800, team_name: 'Hapoel Bnei Musmus' },
  { name: 'Kafr Manda Stadium', city: 'Kafr Manda', country: 'Israel', capacity: 800, team_name: null },
  { name: 'Nahaf Stadium', city: 'Nahaf', country: 'Israel', capacity: 800, team_name: 'Maccabi Bnei Nahf' },
  { name: 'Isfiya Stadium', city: 'Isfiya', country: 'Israel', capacity: 800, team_name: 'Hapoel Isfiya / Maccabi Isfiya' },
  { name: 'Shlomi Stadium', city: 'Shlomi', country: 'Israel', capacity: 800, team_name: 'Maccabi Ironi Shlomi' },
  { name: 'Deir Hana Stadium', city: 'Deir Hanna', country: 'Israel', capacity: 800, team_name: 'Hapoel Dir Hanna' },
  { name: 'Jaljulia Stadium', city: 'Jaljulia', country: 'Israel', capacity: 800, team_name: null },
  { name: 'Gush Yael Stadium', city: 'Yael', country: 'Israel', capacity: 700, team_name: 'Hapoel Asi Gilboa' },
  // ===== POLAND - Additional =====
  { name: 'Stadion Wojska Polskiego', city: 'Warsaw', country: 'Poland', capacity: 31103, team_name: 'Legia Warsaw' },
  { name: 'Stadion Miejski Krakow', city: 'Krakow', country: 'Poland', capacity: 33326, team_name: 'Wisla Krakow' },
  { name: 'Stadion Cracovii', city: 'Krakow', country: 'Poland', capacity: 15016, team_name: 'Cracovia' },
  { name: 'Stadion Slaski', city: 'Chorzow', country: 'Poland', capacity: 54378, team_name: 'Ruch Chorzow' },
  { name: 'Stadion Widzewa', city: 'Lodz', country: 'Poland', capacity: 18018, team_name: 'Widzew Lodz' },
  { name: 'Stadion LKS', city: 'Lodz', country: 'Poland', capacity: 18029, team_name: 'LKS Lodz' },
  { name: 'Tarczynski Arena', city: 'Wroclaw', country: 'Poland', capacity: 42771, team_name: 'Slask Wroclaw' },
  { name: 'Stadion Pogoni', city: 'Szczecin', country: 'Poland', capacity: 21163, team_name: 'Pogon Szczecin' },
  // ===== HUNGARY =====
  { name: 'Groupama Arena', city: 'Budapest', country: 'Hungary', capacity: 23698, team_name: 'Ferencvaros' },
  { name: 'Szusza Ferenc Stadion', city: 'Budapest', country: 'Hungary', capacity: 13501, team_name: 'Ujpest' },
  { name: 'Hidegkuti Nandor Stadion', city: 'Budapest', country: 'Hungary', capacity: 5322, team_name: 'MTK Budapest' },
  { name: 'Bozsik Arena', city: 'Budapest', country: 'Hungary', capacity: 8200, team_name: 'Budapest Honved' },
  { name: 'Illovszky Rudolf Stadion', city: 'Budapest', country: 'Hungary', capacity: 5054, team_name: 'Vasas SC' },
  { name: 'Nagyerdei Stadion', city: 'Debrecen', country: 'Hungary', capacity: 20340, team_name: 'Debreceni VSC' },
  { name: 'MOL Arena Sostoi', city: 'Szekesfehervar', country: 'Hungary', capacity: 14201, team_name: 'Fehervar FC' },
  { name: 'DVTK Stadion', city: 'Miskolc', country: 'Hungary', capacity: 14655, team_name: 'Diosgyori VTK' },
  { name: 'ETO Park', city: 'Gyor', country: 'Hungary', capacity: 15600, team_name: 'Gyori ETO' },
  { name: 'ZTE Arena', city: 'Zalaegerszeg', country: 'Hungary', capacity: 11200, team_name: 'Zalaegerszegi TE' },
  { name: 'Pancho Arena', city: 'Felcsut', country: 'Hungary', capacity: 3816, team_name: 'Puskas Akademia' },
  // ===== DENMARK =====
  { name: 'Parken Stadium', city: 'Copenhagen', country: 'Denmark', capacity: 38065, team_name: 'FC Copenhagen' },
  { name: 'Brondby Stadion', city: 'Brondby', country: 'Denmark', capacity: 29000, team_name: 'Brondby IF' },
  { name: 'Ceres Park', city: 'Aarhus', country: 'Denmark', capacity: 20032, team_name: 'AGF Aarhus' },
  { name: 'Blue Water Arena', city: 'Esbjerg', country: 'Denmark', capacity: 18000, team_name: 'Esbjerg fB' },
  { name: 'Nature Energy Park', city: 'Odense', country: 'Denmark', capacity: 15633, team_name: 'Odense BK' },
  { name: 'Aalborg Portland Park', city: 'Aalborg', country: 'Denmark', capacity: 13600, team_name: 'Aalborg BK' },
  { name: 'MCH Arena', city: 'Herning', country: 'Denmark', capacity: 12000, team_name: 'FC Midtjylland' },
  { name: 'Vejle Stadion', city: 'Vejle', country: 'Denmark', capacity: 10500, team_name: 'Vejle BK' },
  { name: 'Right to Dream Park', city: 'Farum', country: 'Denmark', capacity: 10300, team_name: 'FC Nordsjaelland' },
  { name: 'Cepheus Park Randers', city: 'Randers', country: 'Denmark', capacity: 10300, team_name: 'Randers FC' },
  { name: 'Silkeborg Stadium', city: 'Silkeborg', country: 'Denmark', capacity: 10000, team_name: 'Silkeborg IF' },
  { name: 'Lyngby Stadion', city: 'Lyngby', country: 'Denmark', capacity: 12000, team_name: 'Lyngby BK' },
  { name: 'Sydbank Park', city: 'Haderslev', country: 'Denmark', capacity: 10000, team_name: 'SonderjyskE' },
  // ===== SWEDEN =====
  { name: 'Strawberry Arena', city: 'Solna', country: 'Sweden', capacity: 50000, team_name: 'AIK' },
  { name: '3Arena', city: 'Stockholm', country: 'Sweden', capacity: 33000, team_name: 'Djurgardens IF / Hammarby IF' },
  { name: 'Eleda Stadion', city: 'Malmo', country: 'Sweden', capacity: 22500, team_name: 'Malmo FF' },
  { name: 'Gamla Ullevi', city: 'Gothenburg', country: 'Sweden', capacity: 18800, team_name: 'IFK Goteborg / GAIS / Orgryte IS' },
  { name: 'PlatinumCars Arena', city: 'Norrkoping', country: 'Sweden', capacity: 17234, team_name: 'IFK Norrkoping' },
  { name: 'Boras Arena', city: 'Boras', country: 'Sweden', capacity: 16899, team_name: 'IF Elfsborg' },
  { name: 'Olympia Stadium', city: 'Helsingborg', country: 'Sweden', capacity: 16000, team_name: 'Helsingborgs IF' },
  { name: 'Behrn Arena', city: 'Orebro', country: 'Sweden', capacity: 14500, team_name: 'Orebro SK' },
  { name: 'Guldfagelarena', city: 'Kalmar', country: 'Sweden', capacity: 12182, team_name: 'Kalmar FF' },
  { name: 'Jamtkraft Arena', city: 'Ostersund', country: 'Sweden', capacity: 8030, team_name: 'Ostersunds FK' },
  { name: 'Strandvallen', city: 'Hallevik', country: 'Sweden', capacity: 7500, team_name: 'Mjallby AIF' },
  { name: 'Bravida Arena', city: 'Gothenburg', country: 'Sweden', capacity: 6316, team_name: 'BK Hacken' },
  { name: 'Tipshallen', city: 'Vaxjo', country: 'Sweden', capacity: 12000, team_name: 'Vaxjo DFF' },
  // ===== FINLAND =====
  { name: 'Bolt Arena', city: 'Helsinki', country: 'Finland', capacity: 10770, team_name: 'HJK Helsinki / HIFK' },
  { name: 'Lahden Stadion', city: 'Lahti', country: 'Finland', capacity: 14200, team_name: 'FC Lahti' },
  { name: 'Veritas Stadion', city: 'Turku', country: 'Finland', capacity: 9000, team_name: 'Inter Turku / TPS' },
  { name: 'Tammelan Stadion', city: 'Tampere', country: 'Finland', capacity: 8000, team_name: 'Ilves Tampere' },
  { name: 'Savon Sanomat Areena', city: 'Kuopio', country: 'Finland', capacity: 4700, team_name: 'KuPS Kuopio' },
  { name: 'Hietalahti Stadium', city: 'Vaasa', country: 'Finland', capacity: 4200, team_name: 'VPS Vaasa' },
  { name: 'Tehtaan kentta', city: 'Valkeakoski', country: 'Finland', capacity: 3516, team_name: 'FC Haka' },
  // ===== SWITZERLAND =====
  { name: 'St. Jakob-Park', city: 'Basel', country: 'Switzerland', capacity: 37994, team_name: 'FC Basel' },
  { name: 'Wankdorf Stadium', city: 'Bern', country: 'Switzerland', capacity: 31789, team_name: 'BSC Young Boys' },
  { name: 'Stade de Geneve', city: 'Geneva', country: 'Switzerland', capacity: 30084, team_name: 'Servette FC' },
  { name: 'Letzigrund', city: 'Zurich', country: 'Switzerland', capacity: 26104, team_name: 'FC Zurich / Grasshopper Club Zurich' },
  { name: 'Kybunpark', city: 'St. Gallen', country: 'Switzerland', capacity: 19456, team_name: 'FC St. Gallen' },
  { name: 'Swissporarena', city: 'Lucerne', country: 'Switzerland', capacity: 16490, team_name: 'FC Lucerne' },
  { name: 'Stade de Tourbillon', city: 'Sion', country: 'Switzerland', capacity: 14500, team_name: 'FC Sion' },
  { name: 'Stade de la Tuiliere', city: 'Lausanne', country: 'Switzerland', capacity: 12544, team_name: 'FC Lausanne-Sport' },
  { name: 'Stockhorn Arena', city: 'Thun', country: 'Switzerland', capacity: 10187, team_name: 'FC Thun' },
  { name: 'Schutzenwiese', city: 'Winterthur', country: 'Switzerland', capacity: 8550, team_name: 'FC Winterthur' },
  { name: 'Brugglifeld', city: 'Aarau', country: 'Switzerland', capacity: 8000, team_name: 'FC Aarau' },
  { name: 'Stade Municipal Yverdon', city: 'Yverdon-les-Bains', country: 'Switzerland', capacity: 6600, team_name: 'Yverdon-Sport FC' },
  { name: 'Stadio di Cornaredo', city: 'Lugano', country: 'Switzerland', capacity: 6330, team_name: 'FC Lugano' },
  { name: 'Stadio Comunale Bellinzona', city: 'Bellinzona', country: 'Switzerland', capacity: 6000, team_name: 'AC Bellinzona' },
  { name: 'Tissot Arena', city: 'Biel', country: 'Switzerland', capacity: 5200, team_name: 'FC Biel-Bienne' },
  // ===== SCOTLAND (additional) =====
  { name: 'Hampden Park', city: 'Glasgow', country: 'Scotland', capacity: 51866, team_name: 'Scotland National Team / Queens Park' },
  { name: 'Tannadice Park', city: 'Dundee', country: 'Scotland', capacity: 14223, team_name: 'Dundee United' },
  // ===== AUSTRIA =====
  { name: 'Red Bull Arena Salzburg', city: 'Wals-Siezenheim', country: 'Austria', capacity: 30188, team_name: 'Red Bull Salzburg' },
  { name: 'Allianz Stadion', city: 'Vienna', country: 'Austria', capacity: 24288, team_name: 'Rapid Vienna' },
  { name: 'Merkur Arena', city: 'Graz', country: 'Austria', capacity: 16364, team_name: 'Sturm Graz' },
  { name: 'Generali Arena', city: 'Vienna', country: 'Austria', capacity: 17656, team_name: 'Austria Vienna' },
  { name: 'Ernst Happel Stadion', city: 'Vienna', country: 'Austria', capacity: 50865, team_name: 'Austria National Team' },
  // ===== GREECE =====
  { name: 'Karaiskakis Stadium', city: 'Piraeus', country: 'Greece', capacity: 33334, team_name: 'Olympiacos' },
  { name: 'Toumba Stadium', city: 'Thessaloniki', country: 'Greece', capacity: 28703, team_name: 'PAOK' },
  { name: 'OPAP Arena', city: 'Athens', country: 'Greece', capacity: 32500, team_name: 'AEK Athens' },
  { name: 'Apostolos Nikolaidis Stadium', city: 'Athens', country: 'Greece', capacity: 16003, team_name: 'Panathinaikos' },
  { name: 'Athens Olympic Stadium', city: 'Athens', country: 'Greece', capacity: 69618, team_name: 'Greece National Team' },
  { name: 'Kleanthis Vikelidis Stadium', city: 'Thessaloniki', country: 'Greece', capacity: 22800, team_name: 'Aris Thessaloniki' },
  // ===== CYPRUS =====
  { name: 'Stelios Kyriakides Stadium', city: 'Paphos', country: 'Cyprus', capacity: 9394, team_name: 'Pafos FC' },
  { name: 'GSP Stadium', city: 'Nicosia', country: 'Cyprus', capacity: 22859, team_name: 'APOEL Nicosia / Omonia Nicosia' },
  { name: 'AEK Arena', city: 'Larnaca', country: 'Cyprus', capacity: 8000, team_name: 'AEK Larnaca' },
  { name: 'Alphamega Stadium', city: 'Limassol', country: 'Cyprus', capacity: 10830, team_name: 'Apollon Limassol / Aris Limassol / AEL Limassol' },
  // ===== AZERBAIJAN =====
  { name: 'Tofiq Bahramov Republican Stadium', city: 'Baku', country: 'Azerbaijan', capacity: 31200, team_name: 'Qarabag FK / Azerbaijan National Team' },
  { name: 'Baku Olympic Stadium', city: 'Baku', country: 'Azerbaijan', capacity: 68700, team_name: 'Azerbaijan National Team' },
  // ===== KAZAKHSTAN =====
  { name: 'Almaty Central Stadium', city: 'Almaty', country: 'Kazakhstan', capacity: 23804, team_name: 'FC Kairat' },
  { name: 'Astana Arena', city: 'Astana', country: 'Kazakhstan', capacity: 30244, team_name: 'FC Astana / Kazakhstan National Team' },
  // ===== BULGARIA =====
  { name: 'Huvepharma Arena', city: 'Razgrad', country: 'Bulgaria', capacity: 10423, team_name: 'Ludogorets Razgrad' },
  { name: 'Vasil Levski National Stadium', city: 'Sofia', country: 'Bulgaria', capacity: 43230, team_name: 'Bulgaria National Team' },
  { name: 'Bulgarian Army Stadium', city: 'Sofia', country: 'Bulgaria', capacity: 22015, team_name: 'CSKA Sofia' },
  { name: 'Vivacom Arena - Georgi Asparuhov', city: 'Sofia', country: 'Bulgaria', capacity: 19000, team_name: 'Levski Sofia' },
  { name: 'Hristo Botev Stadium', city: 'Plovdiv', country: 'Bulgaria', capacity: 19000, team_name: 'Botev Plovdiv' },
  { name: 'Lokomotiv Stadium Plovdiv', city: 'Plovdiv', country: 'Bulgaria', capacity: 15000, team_name: 'Lokomotiv Plovdiv' },
  // ===== BOSNIA AND HERZEGOVINA =====
  { name: 'Stadion pod Bijelim Brijegom', city: 'Mostar', country: 'Bosnia and Herzegovina', capacity: 9000, team_name: 'HSK Zrinjski Mostar' },
  { name: 'Asim Ferhatovic Hase Stadium', city: 'Sarajevo', country: 'Bosnia and Herzegovina', capacity: 34500, team_name: 'FK Sarajevo / Bosnia National Team' },
  { name: 'Stadion Grbavica', city: 'Sarajevo', country: 'Bosnia and Herzegovina', capacity: 13146, team_name: 'FK Zeljeznicar' },
  { name: 'Borac Stadium', city: 'Banja Luka', country: 'Bosnia and Herzegovina', capacity: 10030, team_name: 'FK Borac Banja Luka' },
  // ===== KOSOVO =====
  { name: 'Fadil Vokrri Stadium', city: 'Pristina', country: 'Kosovo', capacity: 13980, team_name: 'FC Prishtina / Drita' },
  // ===== NORTH MACEDONIA =====
  { name: 'Tose Proeski Arena', city: 'Skopje', country: 'North Macedonia', capacity: 32580, team_name: 'North Macedonia National Team / Shkendija' },
  // ===== SLOVAKIA =====
  { name: 'Tehelne pole', city: 'Bratislava', country: 'Slovakia', capacity: 22500, team_name: 'Slovan Bratislava / Slovakia National Team' },
  // ===== SLOVENIA =====
  { name: 'Stozice Stadium', city: 'Ljubljana', country: 'Slovenia', capacity: 16038, team_name: 'NK Olimpija Ljubljana / Slovenia National Team' },
  { name: 'Stadion Zdezele', city: 'Celje', country: 'Slovenia', capacity: 13059, team_name: 'NK Celje' },
  { name: 'Ljudski vrt', city: 'Maribor', country: 'Slovenia', capacity: 11357, team_name: 'NK Maribor' },
  // ===== REPUBLIC OF IRELAND =====
  { name: 'Tallaght Stadium', city: 'Dublin', country: 'Republic of Ireland', capacity: 10000, team_name: 'Shamrock Rovers / Shelbourne' },
  { name: 'Tolka Park', city: 'Dublin', country: 'Republic of Ireland', capacity: 6500, team_name: 'Shelbourne' },
  { name: 'Aviva Stadium', city: 'Dublin', country: 'Republic of Ireland', capacity: 51711, team_name: 'Republic of Ireland National Team' },
  // ===== GIBRALTAR =====
  { name: 'Victoria Stadium', city: 'Gibraltar', country: 'Gibraltar', capacity: 5000, team_name: 'Lincoln Red Imps / Gibraltar National Team' },
  // ===== ARMENIA =====
  { name: 'Vazgen Sargsyan Republican Stadium', city: 'Yerevan', country: 'Armenia', capacity: 14403, team_name: 'Armenia National Team / Pyunik / FC Noah' },
  { name: 'Mika Stadium', city: 'Yerevan', country: 'Armenia', capacity: 7000, team_name: 'FC Ararat-Armenia' },
  { name: 'Urartu Stadium', city: 'Yerevan', country: 'Armenia', capacity: 5846, team_name: 'FC Urartu' },
  // ===== MALTA =====
  { name: 'National Stadium Ta Qali', city: 'Attard', country: 'Malta', capacity: 16997, team_name: 'Malta National Team / Hamrun Spartans' },
  { name: 'Victor Tedesco Stadium', city: 'Hamrun', country: 'Malta', capacity: 6000, team_name: 'Hamrun Spartans' },
  { name: 'Centenary Stadium', city: 'Attard', country: 'Malta', capacity: 3000, team_name: 'Floriana FC' },
  // ===== ROMANIA (additional) =====
  { name: 'Ion Oblemenco Stadium', city: 'Craiova', country: 'Romania', capacity: 30983, team_name: 'Universitatea Craiova' },
  { name: 'Steaua Stadium', city: 'Bucharest', country: 'Romania', capacity: 31254, team_name: 'FCSB / CSA Steaua Bucuresti' },
  { name: 'Stadionul Rapid', city: 'Bucharest', country: 'Romania', capacity: 14047, team_name: 'Rapid Bucuresti' },
  { name: 'Stadionul Dr. Constantin Radulescu', city: 'Cluj-Napoca', country: 'Romania', capacity: 23371, team_name: 'CFR Cluj' },
  // ===== LITHUANIA =====
  { name: 'LFF Stadium', city: 'Vilnius', country: 'Lithuania', capacity: 5422, team_name: 'FK Zalgiris Vilnius / Lithuania National Team' },
  { name: 'Darius and Girenas Stadium', city: 'Kaunas', country: 'Lithuania', capacity: 9180, team_name: 'FBK Kaunas / Kauno Zalgiris' },
  // ===== LATVIA =====
  { name: 'Skonto Stadium', city: 'Riga', country: 'Latvia', capacity: 9500, team_name: 'RFS / FK Riga' },
  { name: 'Daugava Stadium', city: 'Riga', country: 'Latvia', capacity: 10461, team_name: 'Latvia National Team' },
  // ===== ESTONIA =====
  { name: 'A. Le Coq Arena', city: 'Tallinn', country: 'Estonia', capacity: 14336, team_name: 'FC Flora / FCI Levadia / Estonia National Team' },
  // ===== WALES =====
  { name: 'Park Hall Stadium', city: 'Oswestry', country: 'Wales', capacity: 2034, team_name: 'The New Saints' },
  { name: 'Cardiff City Stadium', city: 'Cardiff', country: 'Wales', capacity: 33316, team_name: 'Cardiff City / Wales National Team' },
  // ===== NORTHERN IRELAND =====
  { name: 'Windsor Park', city: 'Belfast', country: 'Northern Ireland', capacity: 18500, team_name: 'Linfield / Northern Ireland National Team' },
  { name: 'Solitude', city: 'Belfast', country: 'Northern Ireland', capacity: 6224, team_name: 'Cliftonville' },
  { name: 'Inver Park', city: 'Larne', country: 'Northern Ireland', capacity: 4300, team_name: 'Larne FC' },
  { name: 'The Oval', city: 'Belfast', country: 'Northern Ireland', capacity: 9215, team_name: 'Glentoran' },
  // ===== FAROE ISLANDS =====
  { name: 'Torsvollur', city: 'Torshavn', country: 'Faroe Islands', capacity: 6040, team_name: 'Faroe Islands National Team' },
  { name: 'Vid Djupumyrar', city: 'Klaksvik', country: 'Faroe Islands', capacity: 4000, team_name: 'KI Klaksvik' },
  { name: 'Sarpugotu Stadium', city: 'Gota', country: 'Faroe Islands', capacity: 1000, team_name: 'Vikingur Gota' },
  // ===== ANDORRA =====
  { name: 'Estadi Nacional', city: 'Andorra la Vella', country: 'Andorra', capacity: 3306, team_name: 'FC Santa Coloma / Inter Club Escaldes / Andorra National Team' },
  // ===== LUXEMBOURG =====
  { name: 'Stade de Luxembourg', city: 'Luxembourg City', country: 'Luxembourg', capacity: 9471, team_name: 'Luxembourg National Team' },
  { name: 'Stade Jos Nosbaum', city: 'Dudelange', country: 'Luxembourg', capacity: 2558, team_name: 'F91 Dudelange' },
  { name: 'Stade Emile Mayrisch', city: 'Esch-sur-Alzette', country: 'Luxembourg', capacity: 7800, team_name: 'Fola Esch / Jeunesse Esch' },
  // ===== SAN MARINO =====
  { name: 'San Marino Stadium', city: 'Serravalle', country: 'San Marino', capacity: 6664, team_name: 'San Marino National Team / La Fiorita / Tre Penne' },
  // ===== MOLDOVA =====
  { name: 'Sheriff Stadium', city: 'Tiraspol', country: 'Moldova', capacity: 12746, team_name: 'Sheriff Tiraspol' },
  { name: 'Zimbru Stadium', city: 'Chisinau', country: 'Moldova', capacity: 10400, team_name: 'Zimbru Chisinau / Moldova National Team' },
  // ===== GEORGIA =====
  { name: 'Boris Paichadze Dinamo Arena', city: 'Tbilisi', country: 'Georgia', capacity: 54549, team_name: 'Dinamo Tbilisi / Georgia National Team' },
  { name: 'Mikheil Meskhi Stadium', city: 'Tbilisi', country: 'Georgia', capacity: 24680, team_name: null },
  { name: 'Batumi Arena', city: 'Batumi', country: 'Georgia', capacity: 20000, team_name: 'Dinamo Batumi' },
  // ===== ALBANIA =====
  { name: 'Air Albania Stadium', city: 'Tirana', country: 'Albania', capacity: 22500, team_name: 'KF Tirana / Albania National Team' },
  { name: 'Loro Borici Stadium', city: 'Shkoder', country: 'Albania', capacity: 16022, team_name: 'Vllaznia Shkoder' },
  { name: 'Selman Stermasi Stadium', city: 'Tirana', country: 'Albania', capacity: 9500, team_name: 'Dinamo Tirana / Partizani Tirana' },
  { name: 'Egnatia Stadium', city: 'Rrogozhine', country: 'Albania', capacity: 6000, team_name: 'KF Egnatia' },
  // ===== MONTENEGRO =====
  { name: 'Stadion pod Goricom', city: 'Podgorica', country: 'Montenegro', capacity: 12000, team_name: 'Buducnost Podgorica / Montenegro National Team' },
  { name: 'Stadion Niksic', city: 'Niksic', country: 'Montenegro', capacity: 10800, team_name: 'Sutjeska Niksic' },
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
  ['גביע המדינה', 'State Cup'],
  ['גביע הטוטו', 'Toto Cup'],
  ['ליגת האלופות', 'Champions League'],
  ['מוקדמות ליגת האלופות', 'CL Qualifiers'],
  ['אלוף האלופים', 'Super Cup'],
  ['Championship', 'EFL Championship'],
];

// Israeli club names: migrate legacy Hebrew → canonical English so every stored
// team reference (opponents, league tables, tenures, hall of fame, transfers,
// etc.) matches the English seed and the frontend theme/logo lookups. Targets
// must match the English keys used in src/App.tsx (TEAM_THEMES).
const ISRAELI_TEAM_MIGRATIONS: [string, string][] = [
  ['מכבי חיפה', 'Maccabi Haifa'],
  ['מכבי תל אביב', 'Maccabi Tel Aviv'],
  ['הפועל באר שבע', 'Hapoel Beer Sheva'],
  ['בית"ר ירושלים', 'Beitar Jerusalem'],
  ['הפועל תל אביב', 'Hapoel Tel Aviv'],
  ['מכבי נתניה', 'Maccabi Netanya'],
  ['הפועל חיפה', 'Hapoel Haifa'],
  ['עירוני קריית שמונה', 'Ironi Kiryat Shmona'],
  ['אירוני קרית שמונה', 'Ironi Kiryat Shmona'],
  ['בני סכנין', 'Bnei Sakhnin'],
  ['מכבי פתח תקווה', 'Maccabi Petah Tikva'],
  ['הפועל ירושלים', 'Hapoel Jerusalem'],
  ['מ.ס אשדוד', 'FC Ashdod'],
  ['FC אשדוד', 'FC Ashdod'],
  ['הפועל חדרה', 'Hapoel Hadera'],
  ['הפועל פתח תקווה', 'Hapoel Petah Tikva'],
  ['בני יהודה', 'Bnei Yehuda'],
  ['עירוני טבריה', 'Ironi Tiberias'],
  ['סקציה נס ציונה', 'Sektzia Nes Tziona'],
  // FM27's full club name at the final whistle (the report says "M. Petach Tikva").
  ['Maccabi Ironi Petach-Tikva', 'Maccabi Petah Tikva'],
  ['Maccabi Ironi Petach Tikva', 'Maccabi Petah Tikva'],
  ['Maccabi Ironi Petah Tikva', 'Maccabi Petah Tikva'],
  ['Hapoel Hadera Givat Olga Shulem Schwarz', 'Hapoel Hadera'],
];

// Collapse duplicate club spellings onto a single canonical (well-known) name.
// The target matches the frontend theme/logo keys so colours and crests resolve.
const CLUB_NAME_MERGES: [string, string][] = [
  ['Liverpool (England)', 'Liverpool'],
  ['Tottenham Hotspur', 'Tottenham'],
  ['Athletic Club', 'Athletic Bilbao'],
  ['Inter', 'Inter Milan'],
  ['Mainz 05', 'Mainz'],
  ['SC Freiburg', 'Freiburg'],
  ['Stuttgart', 'VfB Stuttgart'],
  ['AZ', 'AZ Alkmaar'],
  ['PSV Eindhoven', 'PSV'],
  ['Utrecht', 'FC Utrecht'],
  // UEFA table / match-screen aliases — Bayern alone has at least three
  // live spellings across FM screens (match card 'Bayern', standings 'FC
  // Bayern', registry 'Bayern Munich') and that was enough to split a
  // user's uploaded logo from their match card. Pointing every variant
  // at one canonical name heals that split for every table that
  // normalises on insert, and the boot migration also carries the
  // user's team_logos / team_short_names / team_display_names rows over.
  ['Bayern', 'Bayern Munich'],
  ['FC Bayern', 'Bayern Munich'],
  ['Bayern München', 'Bayern Munich'],
  ['Bayern Munchen', 'Bayern Munich'],
  // Paris Saint-Germain — FM shows all three forms depending on the view.
  ['PSG', 'Paris Saint-Germain'],
  ['Paris SG', 'Paris Saint-Germain'],
  ['Paris', 'Paris Saint-Germain'],
  // Italian giants
  ['Milan', 'AC Milan'],
  // Portuguese
  ['FC Porto', 'Porto'],
  ['Benfica', 'SL Benfica'],
  ['Sporting', 'Sporting CP'],
  ['Sp. Braga', 'Sporting Braga'],
  // French
  ['OGC Nice', 'Nice'],
  ['Olympique Marseille', 'Marseille'],
  ['OM', 'Marseille'],
  ['Olympique Lyonnais', 'Lyon'],
  ['OL', 'Lyon'],
  // Danish
  ['FC København', 'Copenhagen'],
  ['FC Kobenhavn', 'Copenhagen'],
  ['Kobenhavn', 'Copenhagen'],
  ['København', 'Copenhagen'],
  // Belgian / Dutch
  ['Club Bruges', 'Club Brugge'],
  // Ukrainian / Eastern Europe
  ['Shakhtar', 'Shakhtar Donetsk'],
  ['Dinamo', 'Dinamo Zagreb'],
  // Scottish
  ['Celtic FC', 'Celtic'],
  ['Rangers FC', 'Rangers'],
  // England — Premier League short names that appear in FM standings panels
  ['Man Utd', 'Manchester United'],
  ['Man United', 'Manchester United'],
  ['Man City', 'Manchester City'],
  ['Newcastle', 'Newcastle United'],
  ['Leeds', 'Leeds United'],
  ['Wolves', 'Wolverhampton'],
  ['Nottm Forest', 'Nottingham Forest'],
  ['Spurs', 'Tottenham'],
  ['AFC Bournemouth', 'Bournemouth'],
  // England — EFL Championship short names (FM26 standings use these)
  ['Leicester', 'Leicester City'],
  ['Birmingham', 'Birmingham City'],
  ['Norwich', 'Norwich City'],
  ['Ipswich', 'Ipswich Town'],
  ['QPR', 'Queens Park Rangers'],
  ['Blackburn', 'Blackburn Rovers'],
  ['West Brom', 'West Bromwich Albion'],
  ['Derby', 'Derby County'],
  ['Coventry', 'Coventry City'],
  ['Hull', 'Hull City'],
  ['Stoke', 'Stoke City'],
  ['Swansea', 'Swansea City'],
  ['Preston', 'Preston North End'],
  ['Charlton', 'Charlton Athletic'],
];

// Look-up table of every "legacy / shorthand → canonical" club name across
// ISRAELI_TEAM_MIGRATIONS and CLUB_NAME_MERGES. The startup migration runs
// these merges across every team-name column, but freshly-uploaded rows
// (e.g. a new league-table snapshot) need to be normalized at INSERT time
// so they match the canonical names already in the database.
const CLUB_NAME_MAP: Map<string, string> = new Map([
  ...ISRAELI_TEAM_MIGRATIONS,
  ...CLUB_NAME_MERGES,
]);
export function normalizeClubName(name: string | null | undefined): string {
  if (name == null) return '';
  const trimmed = String(name).trim();
  if (!trimmed) return '';
  return CLUB_NAME_MAP.get(trimmed) || trimmed;
}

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
  sqliteDb.pragma('foreign_keys = ON');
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

  // Seed known clubs — always upsert (INSERT OR IGNORE) so missing seed clubs
  // are backfilled on every startup, not only when the table is empty. Without
  // this, any auto-saved club leaves count > 0 and the full roster never lands.
  try {
    if (KNOWN_CLUBS_SEED.length > 0) {
      const insertClub = sqliteDb.prepare('INSERT OR IGNORE INTO known_clubs (name, league, country) VALUES (?, ?, ?)');
      const insertAll = sqliteDb.transaction(() => {
        KNOWN_CLUBS_SEED.forEach(c => insertClub.run(c.name, c.league, c.country));
      });
      insertAll();
      console.log(`[db] Upserted ${KNOWN_CLUBS_SEED.length} known clubs`);
    }
  } catch (e: any) {
    console.warn('[db] Known clubs seed error:', e.message);
  }

  // Seed/update stadiums — always upsert so new stadiums are added on updates
  try {
    if (STADIUMS_SEED.length > 0) {
      const insertStadium = sqliteDb.prepare('INSERT OR IGNORE INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?)');
      const insertAll = sqliteDb.transaction(() => {
        STADIUMS_SEED.forEach(s => insertStadium.run(s.name, s.city, s.country, s.capacity, s.team_name));
      });
      insertAll();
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
        const migration = SQLITE_MIGRATIONS.find(m => m.label === col && m.sql.includes(table))
          || SQLITE_MIGRATIONS.find(m => m.sql.includes(table) && m.sql.includes(`ADD COLUMN ${col} `));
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

  // Deduplicate match_player_stats before adding unique index
  try {
    const dupes = sqliteDb.prepare(`
      SELECT match_id, player_id, MIN(id) as keep_id, COUNT(*) as cnt
      FROM match_player_stats
      GROUP BY match_id, player_id
      HAVING COUNT(*) > 1
    `).all() as any[];
    if (dupes.length > 0) {
      console.log(`[db] Deduplicating ${dupes.length} match_player_stats rows...`);
      for (const d of dupes) {
        sqliteDb.prepare(
          'DELETE FROM match_player_stats WHERE match_id = ? AND player_id = ? AND id != ?'
        ).run(d.match_id, d.player_id, d.keep_id);
      }
    }
  } catch (e: any) {
    console.warn('[db] match_player_stats dedup warning:', e.message);
  }

  // Apply hot-path indexes AFTER migrations so all referenced columns exist
  // (e.g. match_goals.assist_player_id is added by a migration).
  try {
    await db.exec(INDEXES);
  } catch (e: any) {
    console.warn('[db] index migration warning:', e.message);
  }

  // Backfill players rows for the seeded legends so their position + shirt
  // number hydrate on their profile cards (the HoF seed never created players
  // rows, and hall_of_fame has no position column). Runs after the column
  // migrations above so players.position / players.shirt_number exist.
  // Idempotent: COALESCE only fills a value that is still NULL, so user edits
  // are never overwritten.
  try {
    const ensureP = sqliteDb.prepare('INSERT OR IGNORE INTO players (name) VALUES (?)');
    const fillP = sqliteDb.prepare(
      'UPDATE players SET position = COALESCE(position, ?), shirt_number = COALESCE(shirt_number, ?) WHERE name = ?'
    );
    const fillMany = sqliteDb.transaction(() => {
      for (const p of MACCABI_HAIFA_LEGEND_PROFILES) {
        ensureP.run(p.name);
        fillP.run(p.position, p.shirt, p.name);
      }
    });
    fillMany();
  } catch (e: any) {
    console.warn('[db] Legend profile backfill error:', e.message);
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
            FOREIGN KEY (season_id) REFERENCES seasons (id),
            UNIQUE(season_id, competition)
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

  // One-time migration: create a default Save + Tenure and assign all existing
  // unlinked seasons (same as the Postgres path in initPgDb).
  try {
    const saveCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM saves').get() as any;
    if ((saveCount?.count ?? 0) == 0) {
      const seasonCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM seasons').get() as any;
      if ((seasonCount?.count ?? 0) > 0) {
        const teamRow = sqliteDb.prepare(`
          SELECT team_name, team_color FROM seasons
          WHERE team_name IS NOT NULL
          GROUP BY team_name, team_color
          ORDER BY COUNT(*) DESC
          LIMIT 1
        `).get() as any;
        sqliteDb.transaction(() => {
          const saveResult = sqliteDb.prepare("INSERT INTO saves (name) VALUES ('Save 1')").run();
          const saveId = saveResult.lastInsertRowid;
          const tenureResult = sqliteDb.prepare(
            'INSERT INTO tenures (save_id, team_name, team_color) VALUES (?, ?, ?)'
          ).run(saveId, teamRow?.team_name || 'Unknown', teamRow?.team_color || null);
          const tenureId = tenureResult.lastInsertRowid;
          sqliteDb.prepare('UPDATE seasons SET tenure_id = ? WHERE tenure_id IS NULL').run(tenureId);
          sqliteDb.prepare('UPDATE saves SET current_tenure_id = ? WHERE id = ?').run(tenureId, saveId);
          console.log(`[db] Migration: created default Save #${saveId} + Tenure #${tenureId}, linked all existing seasons`);
        })();
      }
    }
  } catch (e: any) {
    console.warn('[db] Default save migration error:', e.message);
  }

  // Backfill current_tenure_id for any saves that are missing it
  try {
    sqliteDb.prepare(`
      UPDATE saves SET current_tenure_id = (
        SELECT id FROM tenures WHERE save_id = saves.id ORDER BY started_at DESC LIMIT 1
      ) WHERE current_tenure_id IS NULL
    `).run();
  } catch (e: any) {
    console.warn('[db] current_tenure_id backfill error:', e.message);
  }

  // Run data migrations
  await runDataMigrations(db);

  return db;
}

export async function initPgDb(): Promise<Db> {
  const { Pool } = await import('pg');

  // Remove channel_binding from connection string (not supported by node-pg)
  // AND sslmode — recent pg-connection-string treats sslmode=require as
  // verify-full, which rejects providers whose cert chain Node's trust
  // store doesn't carry (Supabase pooler, specifically). Stripping both
  // lets the pool's explicit ssl: { rejectUnauthorized: false } apply.
  let connectionString = process.env.DATABASE_URL!;
  connectionString = connectionString
    .replace(/[&?]channel_binding=[^&]*/, '')
    .replace(/[&?]sslmode=[^&]*/, '');

  // `sslmode=disable` in the URL means a server with no TLS at all (a local
  // or CI PostgreSQL); every other URL connects over TLS as before.
  const noSsl = /[?&]sslmode=disable(&|$)/.test(process.env.DATABASE_URL!);
  const pool = new Pool({
    connectionString,
    ssl: noSsl ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
  });
  // An idle pooled connection the server drops (Neon suspends its compute
  // after a few idle minutes and closes every connection) is emitted as an
  // 'error' on the pool. With no listener Node throws it as an uncaught
  // exception and the process exits — Render's "Exited with status 1". The
  // pool discards that client by itself; the next query opens a fresh one.
  pool.on('error', (err) => {
    console.warn('[db] idle PostgreSQL connection dropped:', err.message);
  });

  const db = createPgDb(pool);

  // Create tables (all columns included from the start)
  await db.exec(PG_SCHEMA);

  // Deduplicate match_player_stats before adding unique index
  try {
    await db.run(`
      DELETE FROM match_player_stats
      WHERE id NOT IN (
        SELECT MIN(id) FROM match_player_stats GROUP BY match_id, player_id
      )
    `);
  } catch (e: any) {
    console.warn('[db] PG match_player_stats dedup warning:', e.message);
  }

  console.log('[db] PostgreSQL schema initialized');

  // Add assist_player_id to match_goals if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE match_goals ADD COLUMN IF NOT EXISTS assist_player_id INTEGER`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add team_name to save_rivals (for existing PG databases). Rivalries are
  // looked up by the club being managed, not by save, so this column has to
  // exist before the rivals routes run. Its index follows the ALTER — putting
  // it in PG_SCHEMA would reference a column that an existing database does
  // not have yet and take the whole boot down with it.
  try {
    await db.run(`ALTER TABLE save_rivals ADD COLUMN IF NOT EXISTS team_name TEXT`);
    await db.run(`CREATE INDEX IF NOT EXISTS idx_save_rivals_team ON save_rivals(team_name)`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add season_label to player_transfers (free-text season for transfers that
  // predate / fall outside the saves' tracked seasons, e.g. a youth promotion year)
  try {
    await db.run(`ALTER TABLE player_transfers ADD COLUMN IF NOT EXISTS season_label TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Save-scope the transfer history so a player's transfers from one save don't
  // appear in another save's profile view.
  try {
    await db.run(`ALTER TABLE player_transfers ADD COLUMN IF NOT EXISTS save_id INTEGER REFERENCES saves(id)`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add info_marker to league_table_entries if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE league_table_entries ADD COLUMN IF NOT EXISTS info_marker TEXT`);
    await db.run(`ALTER TABLE league_table_entries ADD COLUMN IF NOT EXISTS points_deduction INTEGER NOT NULL DEFAULT 0`);
    await db.run(`ALTER TABLE league_table_entries ADD COLUMN IF NOT EXISTS deduction_reason TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add tenure_id to seasons if missing (for existing PG databases)
  try {
    await db.run(`ALTER TABLE seasons ADD COLUMN IF NOT EXISTS tenure_id INTEGER REFERENCES tenures(id)`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add league_name to seasons (active league for the season — drives table format)
  try {
    await db.run(`ALTER TABLE seasons ADD COLUMN IF NOT EXISTS league_name TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add is_ended + league_position to seasons. SQLite gets these from the
  // SQLITE_MIGRATIONS array; PG needs explicit ALTERs here so the columns
  // exist before any query references them (e.g. /api/saves/:id/compare-summary).
  try {
    await db.run(`ALTER TABLE seasons ADD COLUMN IF NOT EXISTS is_ended INTEGER DEFAULT 0`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }
  try {
    await db.run(`ALTER TABLE seasons ADD COLUMN IF NOT EXISTS league_position INTEGER`);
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

  // Which FM the save is played in ("FM26") — NULL reads as FM26 in the UI.
  try {
    await db.run(`ALTER TABLE saves ADD COLUMN IF NOT EXISTS game_version TEXT`);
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

  // Add season_label to season_trophies (standalone trophies without a season_id)
  try {
    await db.run(`ALTER TABLE season_trophies ADD COLUMN IF NOT EXISTS season_label TEXT`);
  } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }
  // Make season_id nullable for standalone trophies (existing PG databases may have NOT NULL)
  try {
    await db.run(`ALTER TABLE season_trophies ALTER COLUMN season_id DROP NOT NULL`);
  } catch (e: any) {
    if (!e.message?.includes('already')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add stadium to matches
  try { await db.run('ALTER TABLE matches ADD COLUMN IF NOT EXISTS stadium TEXT'); } catch (e: any) {
    if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
  }

  // Add real-world stat columns to stadiums
  for (const col of ['rw_wins INTEGER DEFAULT 0', 'rw_draws INTEGER DEFAULT 0', 'rw_losses INTEGER DEFAULT 0', 'rw_goals_for INTEGER DEFAULT 0', 'rw_goals_against INTEGER DEFAULT 0', 'rw_notes TEXT', 'is_user_edited INTEGER DEFAULT 0']) {
    try {
      await db.run(`ALTER TABLE stadiums ADD COLUMN IF NOT EXISTS ${col}`);
    } catch (e: any) {
      if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
    }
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
    'ALTER TABLE players ADD COLUMN IF NOT EXISTS shirt_number INTEGER',
    'ALTER TABLE players ADD COLUMN IF NOT EXISTS is_youth INTEGER DEFAULT 0',
    'ALTER TABLE players ADD COLUMN IF NOT EXISTS alerts_muted INTEGER DEFAULT 0',
    'ALTER TABLE tenures ADD COLUMN IF NOT EXISTS team_color_2 TEXT',
    'ALTER TABLE seasons ADD COLUMN IF NOT EXISTS team_color_2 TEXT',
    'ALTER TABLE matches ADD COLUMN IF NOT EXISTS tactical_analysis TEXT',
    // How a match was settled beyond 90' (src/matchDecided.ts).
    'ALTER TABLE matches ADD COLUMN IF NOT EXISTS extra_time INTEGER',
    'ALTER TABLE matches ADD COLUMN IF NOT EXISTS pens_for INTEGER',
    'ALTER TABLE matches ADD COLUMN IF NOT EXISTS pens_against INTEGER',
    // 1 = opponent_manager came from the season's other meetings (src/managerFill.ts).
    'ALTER TABLE matches ADD COLUMN IF NOT EXISTS manager_inferred INTEGER',
  ]) {
    try { await db.run(stmt); } catch (e: any) {
      if (!e.message?.includes('already exists')) console.warn('[db] PG migration warning:', e.message);
    }
  }

  // Indexes that only duplicate a UNIQUE constraint (src/redundantIndexes.ts):
  // one lookup, then skip creating them and drop any that exist.
  let redundantIndexes = planRedundantIndexes([]);
  try {
    const rows = await db.all(
      `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname IN (${REDUNDANT_PG_INDEX_NAMES.map(() => '?').join(', ')})`,
      ...REDUNDANT_PG_INDEX_NAMES,
    ) as { indexname: string }[];
    redundantIndexes = planRedundantIndexes(rows.map(r => r.indexname));
    for (const name of redundantIndexes.drop) {
      await db.run(`DROP INDEX IF EXISTS ${name}`);
      console.log(`[db] Dropped redundant index ${name}`);
    }
  } catch (e: any) {
    console.warn('[db] redundant index cleanup warning:', e.message);
  }

  // Apply hot-path indexes AFTER migrations so all referenced columns exist.
  // Execute each index individually so one failure (e.g. a duplicate-violating
  // unique index) doesn't abort the rest.
  for (const stmt of INDEXES.split(';').map(s => s.trim()).filter(Boolean)) {
    if ([...redundantIndexes.skipCreate].some(name => stmt.includes(` ${name} `))) continue;
    try {
      await db.run(stmt);
    } catch (e: any) {
      console.warn('[db] index migration warning:', e.message);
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
        await db.transaction(async (tx) => {
          const saveResult = await tx.run("INSERT INTO saves (name) VALUES ('Save 1')");
          const saveId = saveResult.lastInsertRowid;
          const tenureResult = await tx.run(
            'INSERT INTO tenures (save_id, team_name, team_color) VALUES (?, ?, ?)',
            saveId, teamRow?.team_name || 'Unknown', teamRow?.team_color || null
          );
          const tenureId = tenureResult.lastInsertRowid;
          await tx.run('UPDATE seasons SET tenure_id = ? WHERE tenure_id IS NULL', tenureId);
          await tx.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', tenureId, saveId);
          console.log(`[db] Migration: created default Save #${saveId} + Tenure #${tenureId}, linked all existing seasons`);
        });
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
      await db.transaction(async (tx) => {
        for (let i = 0; i < MACCABI_HAIFA_SEED.length; i++) {
          const s = MACCABI_HAIFA_SEED[i];
          await tx.run(
            'INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
            s.team, s.category, s.player, s.value, s.num, s.detail, s.shirt, i
          );
        }
      });
      console.log(`[db] Seeded ${MACCABI_HAIFA_SEED.length} Hall of Fame records to PostgreSQL`);
    }
  } catch (e: any) {
    console.warn('[db] PG Hall of Fame seed error:', e.message);
  }

  // Backfill players rows for the seeded legends so their position + shirt
  // number hydrate on their profile cards. Runs every startup (idempotent):
  // COALESCE only fills a position/shirt that is still NULL, so user edits win.
  try {
    for (const p of MACCABI_HAIFA_LEGEND_PROFILES) {
      await db.run('INSERT OR IGNORE INTO players (name) VALUES (?)', p.name);
      await db.run(
        'UPDATE players SET position = COALESCE(position, ?), shirt_number = COALESCE(shirt_number, ?) WHERE name = ?',
        p.position, p.shirt, p.name
      );
    }
  } catch (e: any) {
    console.warn('[db] PG legend profile backfill error:', e.message);
  }

  // Seed known clubs — always upsert so missing seed clubs are backfilled on
  // every startup, not only when the table is empty (an auto-saved club leaves
  // count > 0, which previously prevented the full roster from ever landing).
  // Batched into chunks to keep startup fast.
  try {
    if (KNOWN_CLUBS_SEED.length > 0) {
      const CHUNK = 100;
      for (let i = 0; i < KNOWN_CLUBS_SEED.length; i += CHUNK) {
        const chunk = KNOWN_CLUBS_SEED.slice(i, i + CHUNK);
        const values = chunk.map(() => '(?, ?, ?)').join(', ');
        const params = chunk.flatMap(c => [c.name, c.league, c.country]);
        await db.run(`INSERT INTO known_clubs (name, league, country) VALUES ${values} ON CONFLICT (name) DO NOTHING`, ...params);
      }
      console.log(`[db] Upserted ${KNOWN_CLUBS_SEED.length} known clubs to PostgreSQL`);
    }
  } catch (e: any) {
    console.warn('[db] PG known clubs seed error:', e.message);
  }

  // Seed/update stadiums — always upsert so new stadiums are added on updates
  try {
    // Ensure unique constraint exists (may be missing on older PG databases)
    if (!redundantIndexes.skipCreate.has('stadiums_name_city_idx')) {
      try { await db.run('CREATE UNIQUE INDEX IF NOT EXISTS stadiums_name_city_idx ON stadiums (name, city)'); } catch (_) {}
    }
    if (STADIUMS_SEED.length > 0) {
      const existing = await db.all('SELECT name, city FROM stadiums') as any[];
      const existingSet = new Set(existing.map((s: any) => `${s.name}|||${s.city}`));
      for (const s of STADIUMS_SEED) {
        if (!existingSet.has(`${s.name}|||${s.city}`)) {
          try {
            await db.run('INSERT INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?)', s.name, s.city, s.country, s.capacity, s.team_name);
          } catch (_) {}
        }
      }
    }
  } catch (e: any) {
    console.warn('[db] PG stadiums seed error:', e.message);
  }

  // Re-sync each SERIAL primary key's sequence with the table's current
  // MAX(id). After bulk-importing rows (Postgres restore, Save-export
  // re-import, the SQLite → PG migration endpoint), the sequence stays at
  // its old value and the next plain INSERT collides with an existing id
  // — surfacing in the UI as "duplicate key value violates unique
  // constraint <table>_pkey". Resetting on boot is idempotent and cheap:
  // setval() just writes a single counter. We GREATEST(…, 1) so the call
  // works on empty tables (MAX returns NULL).
  const SERIAL_TABLES = [
    'saves', 'tenures', 'seasons', 'players', 'matches',
    'match_player_stats', 'match_goals', 'season_competitions',
    'season_trophies', 'league_table_snapshots', 'league_table_entries',
    'season_league_qualifications', 'team_season_qualifications',
    'team_historical_placements', 'hall_of_fame', 'player_transfers',
    'known_clubs', 'stadiums', 'team_color_overrides',
    'stadium_merge_decisions', 'team_alternate_stadiums',
    'opposition_players', 'match_opposition_goals',
    'push_devices', 'save_rivals', 'push_events',
    'knockout_brackets', 'knockout_ties', 'plugin_inbox',
    'upcoming_fixtures', 'real_h2h', 'ai_texts', 'player_injuries',
  ];
  for (const table of SERIAL_TABLES) {
    try {
      await db.run(
        `SELECT setval(
           pg_get_serial_sequence('${table}', 'id'),
           GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${table}), 1)
         )`
      );
    } catch (e: any) {
      console.warn(`[db] PG sequence resync warning for ${table}:`, e.message);
    }
  }

  // Run data migrations (safe to run on empty DB)
  await runDataMigrations(db);

  return db;
}

/** Which of `values` are stored in any of these (table, column) pairs —
 *  one query per column. Null when a lookup fails (a table missing on an
 *  old database): the caller then runs every statement, as before. */
async function presentValues(db: Db, columns: [string, string][], values: string[]): Promise<Set<string> | null> {
  const found = new Set<string>();
  if (values.length === 0) return found;
  const marks = values.map(() => '?').join(', ');
  try {
    for (const [table, col] of columns) {
      const rows = await db.all(`SELECT DISTINCT ${col} AS v FROM ${table} WHERE ${col} IN (${marks})`, ...values) as Array<{ v: string }>;
      for (const r of rows) found.add(r.v);
    }
  } catch (_) {
    return null;
  }
  return found;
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

  // Backfill player_transfers.save_id from the row's season → tenure → save
  // chain. Existing rows pre-date the save-scoping; once each row knows which
  // save it belongs to, GET /api/players/:id/transfers can filter by save_id
  // and the same player's transfer history won't bleed across saves.
  try {
    await db.run(`
      UPDATE player_transfers
      SET save_id = (
        SELECT t.save_id
        FROM seasons s
        JOIN tenures t ON s.tenure_id = t.id
        WHERE s.id = player_transfers.season_id
      )
      WHERE save_id IS NULL AND season_id IS NOT NULL
    `);
  } catch (_) {}

  // Migrate stadium renames
  try { await db.run("UPDATE stadiums SET name = 'Kiryat Shmona Stadium' WHERE name = 'Municipal Stadium' AND city = 'Kiryat Shmona'"); } catch (_) {}

  // Resync stadium metadata to seed values. Earlier seeds shipped wrong city/team
  // for some entries (e.g. Doha Stadium = Haifa, Green Stadium = Hadera) and
  // legacy rows persisted because the seed inserter uses INSERT OR IGNORE.
  // For each canonical seed entry, drop any row sharing the same name but a
  // different city, and force-update the canonical row's metadata.
  // Rows the user edited by hand (is_user_edited = 1) are left alone — this
  // resync exists to repair stale seed data, not to undo deliberate edits.
  // Only the entries that would change a row run (planStadiumResync) — one
  // read instead of two statements per seed stadium on every boot.
  let stadiumPlan: { deletes: typeof STADIUMS_SEED; updates: typeof STADIUMS_SEED } = { deletes: STADIUMS_SEED, updates: STADIUMS_SEED };
  try {
    stadiumPlan = planStadiumResync(
      await db.all('SELECT name, city, country, capacity, team_name, is_user_edited FROM stadiums') as StadiumDbRow[],
      STADIUMS_SEED,
    );
  } catch (_) { /* fall back to running every entry */ }
  for (const s of stadiumPlan.deletes) {
    try { await db.run('DELETE FROM stadiums WHERE name = ? AND (city IS NULL OR city != ?) AND COALESCE(is_user_edited, 0) = 0', s.name, s.city); } catch (_) {}
  }
  for (const s of stadiumPlan.updates) {
    try { await db.run('UPDATE stadiums SET country = ?, capacity = ?, team_name = ? WHERE name = ? AND city = ? AND COALESCE(is_user_edited, 0) = 0', s.country, s.capacity, s.team_name, s.name, s.city); } catch (_) {}
  }

  // Netanya stadium: unify "Netanya Stadium" / "Miriam Stadium" / "Miriam Stadium (Netanya)" → "Netanya Stadium (Miriam)"
  try { await db.run("UPDATE matches SET stadium = 'Netanya Stadium (Miriam)' WHERE stadium IN ('Netanya Stadium', 'Miriam Stadium', 'Miriam Stadium (Netanya)')"); } catch (_) {}
  try { await db.run("DELETE FROM stadiums WHERE name = 'Netanya Stadium (Miriam)' AND city = 'Netanya' AND EXISTS (SELECT 1 FROM stadiums s2 WHERE s2.name = 'Netanya Stadium' AND s2.city = 'Netanya')"); } catch (_) {}
  try { await db.run("UPDATE stadiums SET name = 'Netanya Stadium (Miriam)' WHERE name = 'Netanya Stadium' AND city = 'Netanya'"); } catch (_) {}
  try { await db.run("DELETE FROM stadiums WHERE name IN ('Miriam Stadium', 'Miriam Stadium (Netanya)')"); } catch (_) {}

  // Migrate competition names to canonical values. Covers every table that
  // stores a user-facing competition / league string so renames (e.g.
  // 'Championship' → 'EFL Championship') propagate everywhere — matches,
  // season-level records, standings snapshots, and qualification rows.
  const competitionColumns: [string, string][] = [
    ['matches', 'competition'], ['season_competitions', 'competition'], ['season_trophies', 'competition'],
    ['seasons', 'league_name'], ['season_league_qualifications', 'competition'], ['team_season_qualifications', 'competition'],
  ];
  const presentCompetitions = await presentValues(db, competitionColumns, COMPETITION_MIGRATIONS.map(([from]) => from));
  for (const [from, to] of pairsToRun(COMPETITION_MIGRATIONS, presentCompetitions)) {
    try {
      await db.run('UPDATE matches SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('DELETE FROM season_competitions WHERE competition = ? AND season_id IN (SELECT season_id FROM season_competitions WHERE competition = ?)', from, to);
      await db.run('UPDATE season_competitions SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('DELETE FROM season_trophies WHERE competition = ? AND season_id IN (SELECT season_id FROM season_trophies WHERE competition = ?)', from, to);
      await db.run('UPDATE season_trophies SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('UPDATE seasons SET league_name = ? WHERE league_name = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('DELETE FROM season_league_qualifications WHERE competition = ? AND season_id IN (SELECT season_id FROM season_league_qualifications WHERE competition = ?)', from, to);
      await db.run('UPDATE season_league_qualifications SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
    try {
      await db.run('DELETE FROM team_season_qualifications WHERE competition = ? AND season_id IN (SELECT season_id FROM team_season_qualifications WHERE competition = ?)', from, to);
      await db.run('UPDATE team_season_qualifications SET competition = ? WHERE competition = ?', to, from);
    } catch (e: any) { /* ignore */ }
  }

  // Migrate Israeli club names from Hebrew to English across every column that
  // stores a team/club reference. Idempotent: once renamed, the Hebrew value no
  // longer exists, so re-running on each startup is a no-op.

  // Plain attribute columns: a row's identity is not the team, so always rename
  // in place — never delete the row.
  const plainTeamColumns: [string, string][] = [
    ['matches', 'opponent'],
    ['league_table_entries', 'team_name'],
    ['hall_of_fame', 'team_name'],
    ['tenures', 'team_name'],
    ['seasons', 'team_name'],
    ['stadiums', 'team_name'],
    ['player_transfers', 'club'],
    ['players', 'signed_from'],
    ['players', 'left_to'],
  ];
  // Season-scoped junction tables: team_name + season_id form the unique
  // key. Rename when the target slot is free; drop the old row when the
  // canonical already occupies the (team_name, season_id) tuple.
  const seasonScopedUniqueTables: string[] = [
    'team_season_qualifications',
    'team_historical_placements',
  ];
  // Globally-unique-by-team-name tables (team_name is PRIMARY KEY alone).
  // The user's uploaded logo / short name / display name / colour override
  // moves with the rename, which heals the "I attached a logo to 'FC
  // Bayern' but my match card for 'Bayern' doesn't show it" split. Drop
  // the stale `from` row when the canonical already has one — we keep the
  // user's existing canonical attachment rather than overwrite it.
  const globallyUniqueTeamTables: string[] = [
    'team_logos',
    'team_short_names',
    'team_display_names',
    'team_color_overrides',
  ];
  // CLUB_NAME_MERGES collapses duplicate club entries that differ only by
  // spelling (e.g. 'Liverpool (England)' → 'Liverpool') onto the canonical
  // well-known name, which also matches the frontend theme/logo keys.
  const teamRenames = [...ISRAELI_TEAM_MIGRATIONS, ...CLUB_NAME_MERGES];
  const presentTeams = await presentValues(
    db,
    [
      ...plainTeamColumns,
      ...[...seasonScopedUniqueTables, ...globallyUniqueTeamTables].map((t): [string, string] => [t, 'team_name']),
      ['known_clubs', 'name'],
    ],
    teamRenames.map(([from]) => from),
  );
  for (const [from, to] of pairsToRun(teamRenames, presentTeams)) {
    for (const [table, col] of plainTeamColumns) {
      try { await db.run(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`, to, from); } catch (_) {}
    }
    for (const table of seasonScopedUniqueTables) {
      try {
        await db.run(`DELETE FROM ${table} WHERE team_name = ? AND season_id IN (SELECT season_id FROM ${table} WHERE team_name = ?)`, from, to);
        await db.run(`UPDATE ${table} SET team_name = ? WHERE team_name = ?`, to, from);
      } catch (_) {}
    }
    for (const table of globallyUniqueTeamTables) {
      try {
        // Delete the stale `from` row if a canonical row already exists
        // (keeps the user's canonical attachment), then rename the stale
        // one over if the canonical slot is still empty.
        await db.run(`DELETE FROM ${table} WHERE team_name = ? AND EXISTS (SELECT 1 FROM ${table} WHERE team_name = ?)`, from, to);
        await db.run(`UPDATE ${table} SET team_name = ? WHERE team_name = ?`, to, from);
      } catch (_) {}
    }
    // known_clubs.name is UNIQUE and the canonical club is already seeded, so
    // just drop the legacy/duplicate row.
    try { await db.run('DELETE FROM known_clubs WHERE name = ?', from); } catch (_) {}
    // Alerts still open under the old name (a missing formation's "0-0 v …") read the new one.
    try {
      await db.run('UPDATE push_events SET title = REPLACE(title, ?, ?), body = REPLACE(body, ?, ?) WHERE resolved_at IS NULL AND (title LIKE ? OR body LIKE ?)',
        from, to, from, to, `%${from}%`, `%${from}%`);
    } catch (_) {}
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

