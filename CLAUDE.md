# CLAUDE.md

This file provides guidance for AI assistants working in this repository.

> **Language: always answer the user in Hebrew** — every chat reply,
> explanation and question, in every session. Code, comments, commit
> messages, PRs and these docs stay in English.

## Project Overview

**FM Stats Tracker** is a full-stack Football Manager statistics tracking application. It uses Claude AI (Anthropic) to extract match and player stats from Football Manager screenshots via OCR, and stores them in SQLite (or PostgreSQL). The app provides season-level aggregations, player leaderboards, streaks, and visual analytics. It ships as a web app (Render); the in-game side runs as BepInEx plugins inside FM (`plugin/`).

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript (ES2022 target), Vite 6, Tailwind CSS 4 |
| Backend | Express 4, Node.js, TypeScript (via tsx) |
| Database | SQLite (`better-sqlite3`) **or** PostgreSQL, via an async `db-wrapper` |
| AI/OCR | Anthropic Claude (`claude-sonnet-4-6`) via `@anthropic-ai/sdk` |
| Charts | Recharts |
| Animations | Motion (Framer Motion successor) |
| Icons | Lucide React |
| CSS Utilities | clsx, tailwind-merge |
| Cloud sync | Google Drive (`googleapis`) — optional image picker |

## Repository Structure

```
Football-Manager-Tracker/
├── index.html              # Vite HTML entry point
├── server.ts               # Express backend (API routes, DB access, Claude AI integration)
├── vite.config.ts          # Vite + Tailwind + HMR config
├── tsconfig.json           # TypeScript config (ES2022 target, react-jsx, path alias @/)
├── package.json            # Scripts and dependencies
├── metadata.json           # Google AI Studio app metadata
├── .env.example            # Required environment variable template
├── src/
│   ├── main.tsx            # React app mount point (mounts AppV2)
│   ├── db.ts               # Schema init + migrations + seed (SQLite/Postgres)
│   ├── db-wrapper.ts       # Async DB abstraction over better-sqlite3 / pg
│   ├── index.css           # Tailwind directives + the V10 design tokens (--surface/--ink/--accent/…)
│   ├── leagues.ts          # League formats + competition registry (shared data)
│   ├── components/ui/      # Shared primitives (Sheet, ConfirmDialog, KpiTile, LabelTiny, button, card, …)
│   ├── lib/                # Shared helpers (theme, utils, …)
│   └── v2/                 # THE APP — the V10 "Broadcast" UI
│       ├── AppV2.tsx       # Root shell: SavesHome → SaveLanding → SaveScope
│       ├── views/          # Screens + sheets (SaveScope, Statistics, MatchesList, *Sheet, …)
│       ├── components/     # NavShell, StatsShell, StatsKit, motion, data-quality badges, …
│       ├── hooks/          # useFetch, PreferencesProvider, ToastProvider, …
│       ├── lib/            # competitionColor, clubColor, seasonCard, …
│       └── styles/         # Scoped CSS kits: sheets.css (.bcast), saves.css, stats.css
└── plugin/FMTrackerBridge/ # C# BepInEx 6 (IL2CPP) mod for FM26 — sends match data straight to /api/plugin/*
```

> **Electron retired** (2026-12-13): the desktop app was unused — the DLLs run
> inside FM — so `electron/`, its scripts and dependencies were removed from
> `main`. The last code with it is on the **`archive/electron`** branch.

> **V9 retired.** The former single-file frontend (`src/App.tsx`, ~21k lines) and
> its version picker were removed once V10 reached feature + style parity. That
> code is preserved on the **`archive/v9`** branch for restore if ever needed.

## Development Workflow

### Environment Setup

1. Copy `.env.example` to `.env.local` and populate:
   ```
   ANTHROPIC_API_KEY=<your_anthropic_api_key>
   APP_URL=<app_url_if_needed>
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```
   Runs Express on `http://localhost:3000`. Vite middleware handles HMR for the frontend.

### Available Scripts

| Script | Command | Purpose |
|---|---|---|
| `dev` | `tsx server.ts` | Start full-stack dev server (port 3000) |
| `start` | `node start.mjs` | Production launcher (rebuilds native deps, then serves) |
| `build` | `npm rebuild better-sqlite3 && vite build` | Rebuild native deps + production bundle to `/dist` |
| `preview` | `vite preview` | Preview production build |
| `lint` | `tsc --noEmit` | TypeScript type check |
| `test` | `vitest run` | Run the unit test suite once |
| `test:watch` | `vitest` | Run tests in watch mode |
| `clean` | `rm -rf dist` | Remove build artifacts |

### Tests

Unit tests run on **Vitest** (`npm test`). Current coverage is focused on pure
logic helpers — e.g. `src/clubNames.test.ts`, `src/v2/lib/bestXI.test.ts`,
`src/v2/lib/profileData.test.ts`, `src/v2/lib/statsSections.test.ts`. Prefer
adding tests for new pure functions in `src/v2/lib/`; `npm run lint` still
covers type-checking.

Save backups (`src/saveBackup.ts`: a save's export, the full backup, the
import of either, and their three routes as `saveBackupRouter`) have an
integration suite, `src/saveBackup.test.ts`, that runs over HTTP on a real schema:
`npm run test:backup` (SQLite), or `BACKUP_TEST_DB=postgres
BACKUP_TEST_DATABASE_URL=postgres://…?sslmode=disable npm run test:backup`
— it creates and drops its own databases there, never `DATABASE_URL`'s, and
fails rather than fall back to SQLite. CI runs both. A full backup restores
all or nothing (validated, then one transaction). It carries every save, the
rows that hang off none (a season with no spell — shown under the save whose
current club it names, and exported with that save —, a move naming neither
season nor save, players in no save, Hall of Fame rows of a club no save
managed) and the app-wide records: preferences, stadiums, known clubs, and the
names the user settled (`NAMED_TABLES`: team / stadium aliases, display and
short names, home grounds, colours, opposition players, name resolutions …;
real-world records, where the user's own figures beat research). A key the
target already has stays as it is there. NOT in a backup: pictures (data URLs
— past the 40 MB import cap; the plugin uploads FM's again) and the server's
bookkeeping (`app_config`, `plugin_inbox`, `push_*`, `tracker_fixes`). A new
table that holds user data needs a section here.

## Architecture

### Backend (`server.ts`)

A single large Express file (`server.ts`) with **~150 REST routes**, all prefixed `/api/`. It's too many to list — they group by area (grep `server.ts` for the exact route):

- **Saves**: `/api/saves*` — list, create, archive, rename, delete, import, export, switch-club, summaries, per-save stats/records/compare-summary/tenures.
- **Seasons**: `/api/seasons*` — CRUD, `:id/stats` (the big season payload, accepts `?competition=`), summary, compare, transfers, achievements, competitions, trophies, qualifications, league-tables, power-rankings, goal-partnerships, `export.csv`, `import-csv`.
- **Matches**: `/api/matches*` + `/api/upload-stats` (Claude OCR) — create, edit, delete, bulk-delete, restore.
- **Players**: `/api/players*`, `/api/player-*` — CRUD, rename/merge/split, cleanup, transfers, per-player matches/seasons.
- **Teams / opponents**: `/api/teams/:team/*` — overview, rivals, opponents (H2H), clutch-players, goal-partnerships.
- **League tables, stadiums, hall-of-fame, known-clubs, managers, preferences**.
- **Google Drive**: `/api/drive/*` (OAuth + image picker) and `/api/sync/status`.
- **Admin/debug**: `/api/admin/*`, `/api/debug-*`, `/api/version`, `/api/keepalive`.

Plus:
- **Database initialization**: imports from `src/db.ts`, runs on startup (schema + migrations + seed).
- **Claude OCR pipeline**: base64 images via tool use — two tools, `extract_match_stats` and `extract_league_table` — for structured JSON output.
- **Stat calculations**: streaks, clutch, power rankings, partnerships, etc.
- **Vite dev middleware**: injected in development for HMR passthrough.

### Frontend (`src/v2/`)

The app is the V10 "Broadcast" UI. `src/main.tsx` mounts `AppV2`, which routes
across three levels: **SavesHome** (pick a save) → **SaveLanding** (club splash)
→ **SaveScope** (the in-save tabs: Home / Matches / Squad / Stats / Records).

- State via React hooks: `useFetch` for data (stale-while-revalidate, localStorage-backed),
  `PreferencesProvider` for appearance prefs, `ToastProvider` for toasts — no external state library.
- Screens live in `src/v2/views/`; shared chrome/primitives in `src/v2/components/`
  and `src/components/ui/`.
- Most in-save tools are **sheets** opened from `SaveScope` or the season ⋯ menu
  (`SeasonManagerSheet`): What If, Monthly Summary, Clutch, Compare Seasons/Saves,
  Season Review, Achievements, Share-card PNG, CSV import, etc.
- Design tokens (`--surface`/`--ink`/`--accent`/`--team`/…) live in `src/index.css`;
  scoped CSS kits live in `src/v2/styles/` (`sheets.css` = the `.bcast` sheet kit,
  `saves.css`, `stats.css`). **Never hard-code hex — always reference tokens.**
- The active club's colour flows through `--team` / `--accent` and the
  `team-bg` / `team-text` / `team-border` utilities.
- Modals are bottom-sheets (mobile) / right side-panels (desktop) via the shared
  `Sheet` primitive — don't restyle the frame, only its contents.
- Client-side image compression before upload (max 1600×1600, JPEG 80%).

### Database (`src/db.ts` + `src/db-wrapper.ts`)

The app runs on **either SQLite (default, `better-sqlite3`) or PostgreSQL**, behind a thin **async** wrapper (`db-wrapper.ts`). All DB calls are `await`ed — `db.get` / `db.all` / `db.run` / `db.transaction` — and `db.isPg` distinguishes the backend where a query must differ.

Schema is applied on startup:
- **Postgres** (`PG_SCHEMA`) creates every table with all columns up front.
- **SQLite** creates base tables, then a `SQLITE_MIGRATIONS` array `ALTER`s in later columns idempotently (safe to re-run). Some reference data (e.g. Maccabi Haifa Hall-of-Fame seed) is inserted on startup too.
- **Boot cost matters**: every startup query is a network round trip to the hosted Postgres, and Render waits for all of them before the deploy is live. The fixed data fixes in `runDataMigrations` (stadium seed resync, competition / club renames) first read what's stored and run only the statements that would change a row (`src/dataMigrationPlan.ts`) — keep new boot-time passes set-based or pre-checked, never one statement per list entry.

Tables (the save hierarchy in bold):

```
saves → tenures → seasons → matches → match_player_stats / match_goals
```

- **saves** (id, name, current_tenure_id, is_archived, game_version) — a save file; `game_version` is "FM26" / "FM27" … (NULL reads as FM26 — `src/gameVersion.ts`), set via `PATCH /api/saves/:id/game-version` and the My Saves tabs
- **tenures** (id, save_id, team_name, team_color[, team_color_2]) — a club spell within a save
- **seasons** (id, name, tenure_id, team_name, league_name, is_ended, league_position, …)
- **matches** (id, season_id, opponent, competition, goals_for/against, match_date, venue, stadium, + ~20 advanced-stat columns: possession, xg, oppda, shots, pass_accuracy, corners, …; `fm_team_stats` = JSON `{ us, them }` with both teams' FM stats — `src/matchTeamStats.ts`)
- **match_player_stats** (id, match_id, player_id, goals, assists, rating, yellow/red_cards, position, + plugin-only minutes columns and `fm_stats` = JSON of FM's other per-player numbers — `src/playerMatchStats.ts`)
- **match_goals** (id, match_id, player_id, minute, is_own_goal, is_penalty, assist_player_id, …)
- **players** (id, name **UNIQUE**, position, shirt_number, birth_date, is_youth, retired, + transfer columns)
- Season config: **season_competitions**, **season_trophies**, **season_league_qualifications**, **team_season_qualifications**, **team_historical_placements**
- League tables: **league_table_snapshots** → **league_table_entries** (uploaded standings)
- Career/meta: **hall_of_fame**, **player_transfers**, **stadiums**, **known_clubs**, **preferences**, **app_config**

Notes:
- `players` is **global** (shared across saves), keyed by unique name.
- So a player's **transfer rows are read per save** (`transferBelongsToSave`,
  `src/transferFinances.ts`; `playerSaveScope()` in server.ts): a row naming
  the save, a save-less row by its season, and one with neither only for a
  player of that save alone. The profile (`/api/players/:name/seasons`) and
  the edit sheet (`/api/players/:id/transfers`) share the rule — keep them
  the same — and the season list's money badge counts the season's own rows
  (`seasonPlayerFinances`).
- **One move, one ledger row**: merging two player rows moves both rows'
  transfers onto the kept one, so a signing each had was listed (and its
  fee counted) twice. Every merge path and the boot run
  `dropRepeatedTransfers()` (server.ts; pure `duplicateTransferIds`,
  `src/transferFinances.ts` — same player, save, season, type, club; rows
  naming no season are never dropped).
- Seasons link to a save via `tenure_id` (there is **no** direct `season.save_id`).
- Foreign keys are not enforced by SQLite by default — clean up dependent rows explicitly when deleting.

## Key Conventions

### TypeScript

- Strict mode is **not** enabled (`strict` is absent in tsconfig, defaulting to `false`). Avoid introducing `any` types unnecessarily.
- Path alias `@/` maps to the **project root** (not `src/`). Use `@/src/...` for src imports.
- All source files use `.tsx`/`.ts` extensions.
- No `noEmit`-bypassing — type check with `npm run lint` before committing.

### Styling

- Tailwind CSS 4 utility classes, **plus** the V10 design-token system in `src/index.css` and the scoped CSS kits in `src/v2/styles/` (`sheets.css` → the `.bcast` sheet vocabulary, `saves.css`, `stats.css`).
- **Reference design tokens** (`var(--surface)`, `var(--ink)`, `var(--accent)`, `var(--team)`, `--pos`/`--neg`/`--gold`/…) instead of hard-coded hex.
- Use the `cn()` helper from `@/src/lib/utils` when conditionally combining classes.
- Light/dark themes are driven by `data-theme` on `<html>` (set from Settings), which the CSS in `src/index.css` keys off — every screen flips together.
- Prefer the existing primitives in `src/components/ui/` (`Sheet`, `ConfirmDialog`, `KpiTile`, `LabelTiny`, …) and the `.bcast` kit before adding new component files.

### API / Backend

- All API handlers use `try/catch` and return `{ error: string }` with an appropriate HTTP status on failure.
- Always use **parameterised queries** (`?` placeholders passed through the async `db` wrapper) — never string-concatenate user input into SQL.
- The Claude model to use is currently `claude-sonnet-4-6`. Update only after confirming backward compatibility with the tool input schema.
- Claude calls use tool use (`tool_choice: { type: 'tool', name: … }`) for reliable structured JSON. There are **two tools**: `extract_match_stats` (match upload) and `extract_league_table` (standings upload) — keep each `input_schema` in sync with how `server.ts` parses the response.

### Competition Names

Competitions are defined in **`src/leagues.ts`** (the single source of truth — `LEAGUE_FORMATS`, `LEAGUE_COMPETITIONS`, country registry), covering many countries (England, Spain, Germany, Italy, France, Israel, Scotland, …). Per-competition accent colours live in `src/v2/lib/competitionColor.ts`. The app still recognises the Israeli Hebrew names, e.g.:

- `ליגת העל` (top league)
- `גביע המדינה` (state cup)
- `גביע הטוטו` (toto cup)
- `ליגת האלופות` (Champions League)
- `מוקדמות ליגת האלופות` (CL qualifiers)
- `אלוף האלופים` (Super Cup)

### Stadium name de-duplication

`matches.stadium` is free OCR text, so one ground drifts into several
spellings — and sometimes two genuinely different names ("Sammy Ofer Stadium"
/ "Haifa International Stadium") are the same place.

- **Detection** lives in `src/stadiumNames.ts`. Two signals: the name
  (normalised — case, accents, punctuation, "Stadium"/"Arena" — plus edit
  distance) and *behaviour* — one club playing HOME matches at both. The
  behavioural signal is the only thing that catches a pair sharing no words,
  so don't remove it. Candidates are clustered, but a member reachable only
  by the behavioural link is marked `nameLinked: false` and never pre-ticked:
  transitive clustering over that signal would swallow real, distinct grounds.
- **The report** is `GET /api/stadiums/duplicates` (HTML page or JSON — see
  Live URLs). It only ever *reports*; a club can legitimately have two home
  grounds, so every merge is the user's explicit decision.
- **Merging** goes through `mergeStadiumNames()` in `server.ts`. Both
  `/api/stadiums/merge` and the older `/api/stadium-merge` (Settings → Data
  Tools) call it — keep it that way, and keep `matches.stadium` rewritten in
  exactly one place. `src/stadiumMergePaths.test.ts` enforces this.
- **A merge is durable.** The retired name is recorded in `stadium_aliases`
  and applied at *ingest* by `normalizeStadium()` in `server.ts`, so a later
  upload that OCRs the old name lands on the survivor instead of recreating
  the duplicate. Reads and writes both key on `normalizeStadium()` from
  `src/stadiumNames.ts` — an exact-string match would miss the very OCR jitter
  the alias exists for.
- **Not retroactive**: merges made before this shipped left no record. Those
  names simply reappear in the report if the OCR reads them again.

### Image Upload / Stat Entry

- The `POST /api/upload-stats` body accepts `{ seasonId, text?, images? }`. At least one of `text` or `images` is required.
- Frontend (`UploadStatsSheet`) compresses images to **≤1600×1600px** as JPEG before sending.
- Up to **21 images** (`MAX_IMAGES`) can be submitted per request.
- Images are base64-encoded (data URL format) and included in the `images` array. Images can also be picked from Google Drive (`/api/drive/*`).
- `text` can be used for manual stat input or as additional context alongside images.
- The OCR prompt includes strict instructions against "autocorrecting" fictional player names — Claude must transcribe exactly what it reads.

### Push notifications

**Every new kind of data the app starts detecting gets a matching push.**
Categories live in `PUSH_CATEGORIES` (`src/push.ts`) — the Settings screen
reads them from the server, so a new category needs no client change — and
triggers live in `src/pushTriggers.ts` / `src/pluginPushes.ts`. Pushes are
deduped by `eventKey` and honour the per-category mute; tapping one routes by
`data.playerName` (profile) or `data.matchId` (match sheet). Keep the message
builders pure and tested (see `src/pluginPushes.test.ts`).
Only an FCM answer saying the TOKEN is gone drops a device
(`isDeadTokenError`, `src/push.ts`) — `messaging/invalid-argument` is about
the message, and treating it as a dead token deleted the user's only phone
(every push after it was recorded with "no devices registered"). The app
registers again whenever it comes back to the foreground
(`refreshPushRegistration`, `src/v2/lib/pushClient.ts`).

### Extra time & penalties

`matches.extra_time` (1 = extra time played) and `matches.pens_for` /
`pens_against` (the shootout, ours first — both or neither; the score
columns stay the score after play). Pure rules in `src/matchDecided.ts`
(`decidedLabel` "AET" / "pens 4–3", `resultLine` "AFTER EXTRA TIME · WIN" /
"WON 4–3 ON PENALTIES"). Extra time comes from the minutes — the whistle
recorder plays a match of more than two periods as 120' (`MatchParser.cs`),
so a player row over 90 minutes means extra time (`decidedFromPayload` →
`saveMatchExtras`, fill-only; a boot statement marks older matches the same
way); no Bridge change. Penalties come from the report's Match Events tile
(`reportShootout`, `src/pluginScreens.ts`: kicks 4 / 5, scored only when
they end the shootout by the rules on the last kick listed — FM's tile can
stop short, the Toto Cup fixture shows 10–10), or the edit form ("After
extra time", "Penalties — you / opponent"; `PUT /api/matches/:id` touches
them only when sent). Shown on the match list row, the match sheet header
and the Dashboard's Last Match. A report's `Fixture/Result` is read by
`parseReportResult` (`src/pluginScreens.ts`; C# `Bindings.ParseResult`, and
the Bridge / FM Match Data `ReportResult` checks): the score whatever mark
follows it — an extra-time mark used to leave the report with no score, matched
to no match (Bridge 0.10.9 / FM Match Data 0.24.2). FM27 puts that mark BEFORE
the score — "e 2 - 1" in the user's game — so any short non-digit prefix is
read past too (Bridge 0.10.11 / FM Match Data 0.24.3). FM Match Data keeps the same
(`StoredMatch.extraTime` / `pensFor` / `pensAgainst`, `Core/Decided` with
the minutes fallback for matches stored before 0.24.0,
`ReportParser.Shootout`, carried by `/api/offline-export`).

### Goal check

Every season total (Home's "Top scorers" included) adds up
`match_player_stats.goals` — each player's own row per match — while a
match also keeps its goal list (`match_goals`). The two can disagree (a
FM27 report row counting a scorer short), and one man can sit on two rows.
`GET /api/matches/goal-check` (HTML / JSON, `?season=all`, `?saveId=`;
pure `src/goalCheck.ts`, page `src/goalCheckPage.ts`, `seasonGoalCheck()`
in server.ts) reports per player shown vs likely goals / assists (the goal
list where it adds up to the score with their own goals, else the row),
the matches whose rows and list disagree, and pairs that may be one player
(same FM id or `namesCouldMatch`, never two who played in one match).
Read-only — nothing is changed.
**The counts follow the goal list** (`src/goalListFix.ts`,
`syncGoalsFromGoalLists()` in server.ts): where a match's goal list is
complete (its goals + their own goals = our score, every goal named), each
player's `match_player_stats.goals` is set to his count in the list, his
assists only RAISED to it (when the list names assisters), and a list
scorer / assister with no row gets one. Runs at boot (writes only rows that
change), after uploads, plugin batches and match edits — so in the edit
form the goal list wins over a typed goal count. Lists that don't add up
are left alone (the report still shows them).

### Opposing manager names

`matches.opponent_manager` is matched by exact string (the manager page,
Rival managers, the team page, formation propagation), but one man arrives
spelled two ways — the OCR drops accents ("I. Stimac"), the plugin carries
FM's ("I. Štimac"). `src/managerNames.ts` keys names accent / case /
punctuation-insensitively (`managerKey`) and keeps one spelling per
manager: the most accented (FM's), then the most used. `canonicalManager()`
in server.ts runs before every write (match create / edit, upload-stats,
plugin enrichment) and folds the stored variants onto it;
`unifyManagerNames()` does the whole table on boot and after save / CSV
imports. Rival derbies compare by `managerKey` too.
**A manager's usual formation** (`src/formationFill.ts`,
`fillFormationsFromManagers()` in server.ts): a match naming the opposing
manager but no formation takes the one he used most in his other matches
(`managerKey`, the latest on a tie; never learnt from a `manager_inferred`
name). Fill-only, whichever path brought the manager (a report back-filling
a whistle match, the save, the Tracker, the other meetings) — only the
upload path did this before. Boot, uploads, plugin batches, report screens
(`/screens`), match edits; a fill clears the formation alert at once. The
match sheet shows what an edit wrote until the refetch lands (`saved` in
`MatchDetailSheet`) — an Edit opened before it sent the old empty formation back.

### Goal Scorer & Assister Recognition (OCR)

When reading match screenshots that show goal events with scorer and assister:

- **Home matches**: the **scorer** is on the **left** side, the **assister** is on the **right** side.
- **Away matches**: the **scorer** is on the **right** side, the **assister** is on the **left** side.

This is critical for correctly attributing goals and assists from Football Manager screenshots.

### Opposition scorers

Their goals are stored per match in `match_opposition_goals` (scorer name,
minute, penalty) for **every** opponent — from the OCR tool's
`opposition_goal_events`, the plugin's match, or a report's Match Events
tile; back-filling an existing match adds them only when it has none. The
season stats payload carries them as `matches[].opposition_goal_events`;
the match sheet merges them into Key moments (`src/v2/lib/matchTimeline.ts`)
and the opponent's page lists them as "N vs you"
(`/api/teams/:team/opposition-players`, `source: 'discovered'`).
Per save (`oppositionGoalsOfSave()` in server.ts, grouped by the pure
`src/oppositionScorers.ts` — accents/case ignored), "Next matches" on Home
shows each fixture's top 3 scorers against us (`top_scorers` on
`/api/seasons/:id/upcoming-fixtures`), and a scorer who already scored
against us in another match gets an `opposition_repeat_scorer` push
(`repeatOppositionScorerMessage`; never on a first meeting, even a brace).

**Pre-match report.** Tapping a "Next matches" card opens `PreMatchSheet`
(`src/v2/views/PreMatchSheet.tsx`, owned by SaveScope) instead of the team
page; it has a button through to the full club page. It reads
`GET /api/seasons/:id/pre-match?opponent=&venue=`, built by the pure
`buildPreMatchReport()` (`src/preMatchReport.ts`): head-to-head over the
season's club spell (record, record at this venue, last 5 meetings), their
scorers against us, their place in the latest league table vs ours, the
manager / formations they used against us, and our best players against them.
Fixtures are stored as FM spells the club ("Hapoel Be'er-Sheva"), but the
route hands each one out under the name this save's matches use, and every
opponent match here goes through `clubKey()` (canonical name + punctuation-
insensitive key) — so the card, team page and report all find the meetings.

### In-game plugin (`plugin/`)

`plugin/FMTrackerBridge` is a BepInEx 6 IL2CPP plugin that runs inside FM26
(and FM27 — one DLL) and POSTs structured data to `/api/plugin/*` (see
`plugin/README.md`).

- **Which FM** (0.9.0+): `GameInfo.cs` reads it at load and sends it as a
  User-Agent comment, `FMTrackerBridge/0.9.0 (FM27; <build>)`
  (`pluginGameFromUserAgent`, `src/pluginActivity.ts`; older plugins send
  none). With `Save` empty and several saves, `resolvePluginSave` takes the
  one live save of that `game_version`; `gameMismatchWarning` flags a save
  marked for another FM (ping → plugin log; `/activity` → plugin screen,
  only when the plugin's latest data landed in the save on screen).
  Discovery re-runs on the first launch in a new FM
  (`Discovery.CompletedGame`). The dump/send key is INS
  (`Recorder.SendKey`, 0x2D).
  `LATEST_PLUGIN_VERSION` (`src/pluginActivity.ts`, tested equal to
  `Plugin.cs`) — bump both together: an older plugin gets
  `pluginOutdatedWarning` in its log (ping) and on the plugin screen.
  A DLL swapped while FM is open loads only on the next start.
- **FM27's match report** (fixtures `fm27-*`): no `MatchResult` level —
  the card's own `./<id>/Fixture/{Result,FixtureDate}`, a header block
  (`…/0/Fixture/PlayerOfTheMatch…`, `HomeTeam<n>/Team/Name`,
  `…TeamManager/Name` in full → `initialSurname`, `0/comp/Name`), the
  stats tile (`homeStats` / `awayStats`), the events tile in `items1` with
  no `MatchEvents` level, and ONE team's player table
  (`reportteamremapper…/StreamedTable…/Items/<n>/binding/{TotalRating,
  Goals,Assists}`, name at `<col>/1/_remap0/InitialSurname` → `appName`,
  "O. Glazer" → "Glazer" like the recorder; side = nearest `ishometeam`).
  Those rows carry no cards / subs / FM ids (`keyStatsOnly` → no minutes,
  no card counts); the match recorded at the whistle supplies them. The
  "View Stats" window adds the advanced team stats (`HomeTeamStats`),
  with the report still underneath. FM27 calls the league
  "Ligat TOTO Winner". FM27's tables (fixtures `fm27-table-*`) have no
  `Stages` level: `./<card>/6/1/…/table<n>/Items` (league) or
  `…/groups-list<n>/items0/<g>/1/group-table<n>/Items` (Toto Cup groups,
  StageName at `items0/<g>/row`), the competition on the card
  (`…/SpeakToVariables<n>/BindingVariables<n>/comp/Name`), each club at
  `<col>/…/Team/LeagueTableName`. At the whistle FM27 names no
  competition and binds the date as `game/CurrentGameDay` (FM26
  `CurrentGameDate`); 0.9.6 sends `competition_id` and the server names it
  (`nameCompetitionsFromIds`: ids learnt from matches whose report gave
  the name, `app_config.fm_competition_names`, plus
  `KNOWN_FM_COMPETITIONS` — 7864595 = Toto Cup). Its formation tile rates the other side's XI
  (`lineupOnly` players) and its shot map splits each side's shots
  (`shotsOffTarget` / `shotsSaved` / `shotsBlocked`).
- **The recording & match facts** (0.9.4): the plugin sends every
  commentary event (`match_events` = `{ kinds, rows }`); the pure
  `src/matchEventStats.ts` (tested on a real recording,
  `src/__fixtures__/match-events/`) gives each goal's
  `match_goals.goal_type` / `assist_type` and each player's
  `match_player_stats.event_stats` (shots, on target, key passes,
  tackles, … — commentary counts, labelled so; fouls / crosses dropped:
  half FM's). The report gives `matches.fm_potm` / `fm_potm_rating` /
  `weather` and `fm_opposition_players`; the recording `attendance`. All
  fill-only via `saveMatchExtras()`; the match sheet reads them from
  `GET /api/matches/:id/fm-player-stats`.
- **FM27's Player Stats screen** (`parsePlayerMatchStats`, fixture
  `fm27-player-stats-kiryat-shmona`): one team, each row a person
  (`…/Items/<n>/<col>/2/3/1/Person/UniqueId`, name `<col>/binding/Name`,
  shirt `<col>/Player/SquadNumber`) with ~55 `binding/<Key>` numbers;
  each tab loads more columns, so every INS adds (fill-only) to
  `match_player_stats.fm_stats`. It names no match: `pickStatsMatch` finds
  it among the save's matches by the players' rating + goals + assists
  (3+ agreeing and most of those found; a tie is no answer) — or, for a
  match saved without ratings (sent at the whistle, every rating 0), by
  who played (7+ and 70% of the screen's players) with all goals +
  assists agreeing; the screen then fills the missing ratings. The screen
  names a player as the squad does ("Sagiv Jehezkel") while a match made
  from a report stores the surname ("Jehezkel") and no FM id, so the
  surname (`appName(initialSurname(name))`) is a key too — FM Match Data
  0.24.1 (`PickMatch`; `FindPlayer` takes it only when one player has
  it), where such a match had never been found. There, a scorer the
  report row counted short is put right when the screen agrees with the
  match's goal list (`ApplyPlayerStats`). FM27's
  report rows have no substitutions, so a match's minutes come from this
  screen's Time column (`binding/MatchTime` + `IncidentType`: 1 on, 2 off,
  3 booked, 4 sent off, 6 on-and-off — when he came on is the departure
  nobody came on for, if unambiguous) → `statsScreenMinutes`, filled into
  `minutes_played` / `started` / sub minutes (fill-only). The coverage
  panel's minutes hint names this screen for FM27. Logged as
  `player_stats`, with a push per press that added numbers
  (`playerStatsAddedMessage`, category `plugin_match_recorded`). The match sheet shows a short line per player
  (`playerStatSummary`) and the rest grouped behind "All match stats"
  (`playerStatGroups`, `src/playerMatchStats.ts`).
  Over a season: `seasonPlayerStats` (profile's "FM match stats" —
  totals + per 90 over the minutes of the matches carrying each number,
  made/attempted % from totals) via `/api/players/:name/seasons`
  (`fmStats`), and the Stats tab's "FM stat leaders" (`statLeaders`,
  `LEADER_METRICS`; total or per 90 with 270+ min) from
  `GET /api/seasons/:id/fm-stat-totals`. The same route feeds "FM per 90
  · head to head" (Players · Form: two players on an SVG radar, each
  spoke scaled to the squad's best per 90 among 270+ min players —
  `compareRadar`, `RADAR_METRICS`; defaults skip keepers) and "FM team
  numbers" (Playing Style: the squad's numbers added up, per game over
  the matches carrying each — `teamSeasonFmStats`, the route's `team`).
- **One person across FM versions** (`src/playerUnify.ts`): FM26's report
  rows showed a shirt name ("Pedro Brazão"), FM27's initial + surname
  ("Brazão"), so the FM27 save can grow a second, empty row.
  `GET /api/players/unify` (HTML / JSON) pairs FM27-only with FM26-only
  players (same FM id / full name = sure; a name match = check it);
  `POST /api/players/unify { keepId, mergeId }` folds the newer row into
  the older (`mergePlayerRows`, shared with `/api/player-merge`: matches,
  goals, transfers, photo; the kept row's empty personal fields —
  `MERGE_FILL_FIELDS` — and FM id are filled from the folded row inside
  `mergePlayerRows` itself, so "Merge two players" keeps them too), takes its FM id
  (or `player_fm_aliases` when the kept row has its own) and remembers the
  name in `player_name_resolutions` — which plugin matches now apply
  before the pipeline and back-fill (`applyNameAliases`), so the next
  match lands on him even from a report without FM ids.

- **The app inside FM** (0.10.x, read-only): `MatchPreview.cs` adds a
  "Match Data" button to FM's Team Selection title bar (FMKitPicker's
  UI-Toolkit approach, ported as `GameUi.cs`; F8 too) that opens a panel
  over FM from `GET /api/plugin/pre-match?opponent=&venue=` — rows built
  server-side by the pure `preMatchPanel()` (`src/gamePanel.ts`, English
  only: FM draws Hebrew back to front) from `preMatchData()` in server.ts,
  the same builder as the app's `/api/seasons/:id/pre-match`: the
  forecast (`predictMatch`, Poisson on our season + their table row +
  venue + H2H, `src/matchPrediction.ts`), head-to-head and milestones
  within reach (`nearMilestones`). Its "All saves" button (0.10.2) shows
  `allSavesPanel` — the club you manage against this opponent in EVERY
  save, FM26 and FM27 alike (`crossSaveHistoryFor()` in server.ts: tenures
  matched by `clubKey`; pure `buildCrossSaveHistory()`,
  `src/crossSaveHistory.ts`; also the app's "Across all your saves").
  **Real world**: `real_h2h` (`src/realH2h.ts`) holds the club's real
  all-time record against an opponent, from web research
  (`src/realH2hSeed.ts`, each row with scope / as-of / source; synced at
  boot by `syncRealH2hSeed()`, pre-checked, never over a user edit) or the
  user's own figures (`PUT /api/real-h2h`, the pre-match report's "Real
  world" Edit, `RealWorldPanel`; also first on the club page via
  `GET /api/real-h2h/for`). Both panels and the app show it first, with "With your FM
  saves" = real + every save's FM meetings (`combineRealAndFm`). The card's
  numbers come from the pure `realWorldCard()` (W/D/L %, real + FM,
  "+1 W", source name, as-of, confidence — `real_h2h.confidence`, NULL =
  the user's figures) for both the app (`RealWorldPanel`,
  `src/v2/styles/realWorld.css`) and FM (panel `realWorld`, drawn by
  `MatchPreview.RealWorld`, plugin 0.10.3). Every record is edited at
  `GET /api/real-h2h` (HTML editor, `src/realH2hPage.ts` + its script at
  `/api/real-h2h/editor.js` — the CSP blocks inline scripts; JSON to
  fetch): per club, each record with its note, a Source button, Edit,
  Reset to research / Delete (`POST /api/real-h2h/reset`), and the
  opponents met in FM with no record. `PUT /api/real-h2h` keeps a text
  field the caller leaves out. The source shows only behind Edit (app)
  and never in FM. Pairs
  match on `h2hKey` (clubKey minus an FC / SC prefix: "S.C. Ashdod").
  `GameToasts.cs` pops up
  the pushes a plugin POST fired: `sendPush` notes each one it really
  sends on the request tally (`noteFiredPush`, `src/requestTiming.ts`)
  and the plugin router adds them as `toasts` (`gameToasts()` drops the
  bookkeeping categories and emoji).
- **Claude-written texts** (`src/aiWriting.ts`, stored in `ai_texts` by
  kind + ref_key so nothing is paid for twice): the Hebrew pundit voice
  `HEBREW_PUNDIT_SYSTEM` (shared with the match analysis) and the
  season column (`/api/seasons/:id/article`, SeasonArticleSheet from the
  season ⋯ menu). UI pieces in `src/v2/components/ClaudeText.tsx`.
- **The panel without the app** — `plugin/FMMatchData` is the whole
  app inside FM. The web app STAYS beside it (decided 2026-11-17, Render is
  not switched off): keep the two in sync — what FM Match Data reads,
  FMTrackerBridge sends, and a fix goes into both. Phases and the user's
  scope decisions — which app screens are NOT ported — are in
  `plugin/FMMatchData/SCOPE.md`; read it before building in-game UI.
  `plugin/FMMatchData` (separate DLL, runs
  side by side with FMTrackerBridge: own GUID `com.fmstats.matchdata`, a
  "Head to Head" button, F7). Data on the PC (`Documents\FM Match Data`:
  `history.json`, `realworld.json` overrides, a one-off `import.json` from
  `GET /api/offline-export`). No save name to set: `Core/SaveResolver` finds
  the save from the club, the FM version and the in-game date (the save of
  that club + version whose last match is on or before today's game date,
  within 400 days; none → a new save at its first recorded match). `Core/` is pure C# — C# ports of
  `predictMatch`, `buildPreMatchReport`, the cross-save history,
  `nearMilestones`, `realWorldCard` and the panel builders, plus `ClubKey`
  (mirror of `h2hKey`); `plugin/FMMatchData.Tests` pins them to what the
  TypeScript gives (`dotnet test`, runs here — only BepInEx's feed is
  blocked).
  **Reading screens without the server** (0.2.0): `Core/Screens/` is a C#
  port of `src/pluginScreens.ts` — `Bindings` (line filter, link blobs,
  dates), `ReportParser` (parseMatchReport + reportToMatch / reportGoals /
  reportMinutes …) and `PlayerStatsParser` (FM27's Player Stats screen,
  statsScreenMinutes, pickStatsMatch). `src/pluginScreensGolden.ts` writes
  what the TypeScript gives for every fixture in
  `src/__fixtures__/plugin-screens` to `plugin/FMMatchData.Tests/golden/`;
  `ScreenGoldenTests` must give the same JSON, and
  `src/pluginScreensGolden.test.ts` fails when the golden files are stale
  or the C# line filter differs from `SCREEN_LINE_FILTER` — so a change to
  pluginScreens.ts means `UPDATE_GOLDEN=1 npx vitest run
  src/pluginScreensGolden.test.ts` and porting it until `dotnet test`
  passes. `Core/MatchMerge` builds the stored match (`FromWhistle`: FM ids,
  minutes, subs, cards, goals with minutes / assisters, their goals) and
  completes it FILL-ONLY from a report (`ApplyReport`: ratings, both teams'
  stats, `fm_stats`, manager, stadium, POTM), from FM27's Player Stats
  (`ApplyPlayerStats`) and from a re-import (`FillFrom`); an old match's
  report creates it only when its goals add up (`FromReport`).
  `ScreenWatcher.cs` waits for the report after the whistle and — 0.4.0,
  `[Screens] AutoRead` — reads every screen BY ITSELF: the pure
  `Core/AutoReadSchedule` checks FM's `PrimaryTabString` every 200 ms and
  reads each binding tree 0.3 s after it changes, again at 0.8 / 2 / 5 s,
  else every `AutoReadSeconds` (20, doubling while a walk takes >150 ms),
  never while `HeadToHead.MatchRunning`; a tree whose lines hash the same
  as its last read is skipped. A table or knockout round read by itself is
  stored only once two reads in a row agree (`Stable` — a round's tie count
  picks its round, so a half-filled list must never be stored; the tree's
  hash is forgotten so the confirming read counts); reports go in at once
  (fill-only). Auto reads pop up only what was newly saved. INS
  (`[Screens] Key`, the same key as FMTrackerBridge) stays as a fallback
  that always answers;
  `Toasts.cs` says what was saved. **Squad & transfers** (0.5.0):
  `Core/Screens/SquadParser` ports `parseSquad` / `fmPositions` /
  `parseTransferHistory` / `formatScreenFee` (golden `squad` /
  `transfers` keys); `Core/Squads` keeps one current squad per save
  (`history.squads`: shirt, positions, FM id, full name, `since`; players
  gone from a later read move to `former` with `until`) and each Transfer
  History move once per player / type / club / season (`history.transfers`)
  — pop-ups as the app's `squad_update` / transfer pushes (≤3 new
  transfers one each, more one summary). Read by itself, both wait for two
  agreeing reads (`Stable`) so a half-filled list never drops players.
  Injuries: see 0.12.0 below. **Next matches**
  (0.6.0): `Core/Screens/ScheduleParser` ports `parseSchedule` (golden
  `schedule`); `Core/Fixtures` keeps the save's upcoming fixtures
  (`history.fixtures`) by importScheduleScreen's window rule, competition
  names the app's, and pops up "Next up: X (H)" when the next match changes.
  **The Tracker window** (0.7.0, phase 3): `Core/Tracker/TrackerBuilder`
  (pure, `TrackerTests`) builds each page — Home / Matches / Squad / Stats /
  Records of a season, or a match / player / club opened from a row
  (`open` = "match:<id>" / "player:<name>" / "club:<name>") — as blocks
  (`tiles`, `lines`, `table`, `form`, `note`; `TrackerModel.cs`);
  A save picker (0.9.2: `TrackerPage.Saves`, every save of the history — FM26
  and FM27 — the playing one first; `Data.BuildTracker(…, saveKey, …)`) sits
  above the tabs. **Colour & pictures** (0.10.0): `Core/ClubColors` ports
  `clubBrandColors` / the hashed fallback over `Data/clubcolors.json`
  (generated from `src/v2/lib/clubColor.ts` by
  `src/clubColorsPluginData.test.ts`, `clubColorTable()`), and
  `Core/Images/ImageIndex` indexes FM's graphics folder (`[Images]
  GraphicsFolder`, default Documents\Sports Interactive\Football Manager NN\
  graphics) in the background: crests / competition logos from the logo
  packs (by FM id, by a file named after the club, or a config.xml record's
  `from` name → id), faces from the facepacks (the app's `facepackFileId`
  rule + `person/<id>/portrait` records; folders only, looked up with
  File.Exists). `Data.Visual(open, club)` gives a row its crest + colour
  ("club:" / "match:" → opponent) or face ("player:" → FM id from the
  history); rows get a colour rail and a picture, tables a crest in their
  name column (`TableRowView.Club`), the header the save's club colour band
  and crest (`TrackerPage.Club`). **0.11.0** (`TrackerTables.cs`): a Tables
  tab — League (each table's latest read, ours first, + "Our place through
  the season" bars), Cup groups, Europe (UEFA league phase), Knockouts
  (every tree of the season, latest round first, our tie gold / pos / neg,
  `CupRun` note); the club page leads with the real-world card
  (`RealWorld.Card` over `Ctx.Real` = built-in + realworld.json, real +
  every save's meetings) and "Every save" (that club in each save, FM26 +
  FM27); the player page gets "About him" (born + age on the game date,
  position, shirt, nation, FM id) and an edit form (`player.save:<name>|<fmId>`
  → the pure `Core/Profiles.Save`, `history.players` = `PlayerProfile`,
  filled from the save's squad read where empty). `/api/offline-export`
  now carries `players` (`exportPlayerProfiles`: birth date, positions,
  shirt, nation, full name, FM id) and `Store.Import` fills only empty
  fields (`Profiles.FillFrom`); a player merge carries his profile.
  **Player profiles & injuries, read by themselves** (0.12.0,
  `Core/Screens/ProfileParser`, C#-only — the server never saw these
  screens, so their lines come through `ProfileParser.ExtraFilter`, kept
  apart from `Bindings.LineFilter`, which must stay the app's): FM27's
  profile header (`…/PlayerReportHeaderRemapper…/3/Person/{Name,DateOfBirth,
  Age,PositionCombinedStringLong,SquadNumber,FullContract/…}`, nation at
  `3/<n>/Nation/Name`, club at `3/<n>/Team/Name`, FM id at
  `PictureTeamRemapper<n>/3/1/Person/UniqueId`, height `…/5/Person/Height`,
  feet `…FootednessString`; fixture `plugin/FMMatchData.Tests/fixtures/
  fm27-player-profile-dasa`) → `Profiles.ApplyScreen` (FM's values win;
  only the club's own players — `Data.ApplyProfile`; long position names →
  codes via `LongPositions`); any list row carrying an `InjuryDescription`
  (the Medical Centre's "Nearing return" table — fixture
  `fm27-medical-centre`) → `Core/Injuries` (`history.injuries`, one open
  injury per player + description; closed when he plays a recorded match
  after it began or a week past FM's expected return — a list leaving him
  out never closes it). Squad tab "Out injured", the player page's
  Injuries + height / feet / contract / value. Both wait for two agreeing
  auto-reads. The TRACKER tab is placed once FM's tab strip
  (`gameworldsubtabsandbookmarks/PrimaryTabString`) is bound — 0.9.2
  waited for `Human/Team/Name`, which FM27 doesn't bind at a tree's root,
  so the tab never appeared. **Closing a save** (0.13.0): Data → Saves
  (the Data tab's first section) lists every save with Close / Reopen and a
  rename page (`save:<key>`; actions `save.close|reopen|rename:<key>`, close
  needs a second click). `SaveInfo.Closed` / `ClosedOn`: `SaveResolver`
  never picks a closed save, so a new career with the same club and FM
  version starts its own save at its first match instead of joining the
  old one (whose last match may well be before the new career's date);
  the closed save stays in the picker ("· closed") and every All-saves record.
  **Starting one by hand** (0.13.1): FM27 doesn't bind `Human/Team/Name` on
  most screens, so before the first Team Selection the plugin doesn't know
  the club and no screen can open a save ("squad: no save found"). Data →
  Saves has a "Start a new save" form (name + club → `save.new:`), which
  pins the save as the one played for this FM version (`history.playing`,
  dropped when it's closed; `Data.SaveFor` prefers the pin) and remembers
  the club (`history.clubs`, `Data.KnownClub` — the fallback wherever the
  tree doesn't name it). 0.13.2: "Play this save" (`save.play:<key>`) pins
  an existing open save of this FM version the same way — for one that came
  in with import.json. 0.13.3: no button needed in the usual case —
  `Human/Team/UniqueId` IS bound at the root of FM27's trees
  (`Data.CurrentClubId`), ids are learnt per club (`history.clubIds`,
  `Data.LearnClub`: ours once the name is known, the next opponent's from
  `Human/Team/NextMatchOpponent/UniqueId`) and give the club back by id;
  with the club still unknown, the ONE open save of this FM version is the
  one played. `Data.Visual` passes a learnt id to `ImageIndex.Crest` —
  logo packs name crests by id, so a name alone found none. 0.13.4:
  Home / Squad / Tables show what the screens gave before the first match.
  0.13.5: FM binds only the squad rows on screen (~30 of 51), so a squad
  read is MERGED, never a full list — a player missing from a read stays;
  he leaves only through a Transfer History departure (`Squads.Leave`).
  Joins pop up only for ≤3 new players on a later day than the squad's
  first read (`StoredSquad.Started`); the list filling up as you scroll is
  silent.
  0.13.6–0.13.8: tables draw no colour rail (it read as a qualification
  zone) — a crest, else a colour dot; no forecast before 3 season matches
  or a past meeting (`Core/Panel`, and `preMatchData` in server.ts);
  `resolvePluginTarget` opens a save's first season by itself. FM27's
  Transfer History (fixture `plugin/FMMatchData.Tests/fixtures/
  fm27-transfer-history`, C# only, lines via `ProfileParser.ExtraFilter`)
  has no `TransferHistoryTable` level: each table names its direction
  (`table<n>/Team/Club/DomesticDivision/SeasonTransferInfo/
  SeasonTransfers{In,Out}Players` — arrivals are NOT the lower number),
  the club at `<col>/1/Club/ShortName`. `binding/Fee` is in £ while FM
  shows € (429516 → "€500K"): 0.14.1 writes `feeText` through
  `Squads.FeeText` (× `[Screens] FeeRate`, FM's 1.1641; `fee` stays as FM
  holds it). 0.22.1: rounded in FM's own steps (5K below 250K, 25K below
  1M, 0.1M below 10M, 0.5M above — "€245K", "€725K"; the app's
  `shownScreenFee` the same), and stored texts are written again from the
  held amount at load (`Squads.RefreshFeeTexts`, the running FM's saves
  only). In the app a Transfer History read rewrites a known row's fee
  when FM now shows another amount (`feeToRewrite`, `src/pluginSquad.ts`:
  this save's own "€…" rows only, and the player card's fee when it held
  the old text).
  **Whose squad** (0.22.2): FM27 binds `Tactic/Team/IsHuman = True` on
  EVERY squad list (the tactic's team, not the list's), so each squad
  opened in FM was added to ours. The players decide: with 11+ FM ids
  known from the save's matches (else its stored squad), a list is kept
  only when a quarter of it (3 at least) is among them
  (`Squads.LooksOurs` / `Trusted`; the app's `squadLooksOurs` in
  `importSquadScreen`). `Squads.DropForeign` repairs stored squads once
  (`history.repairs`): only who played in the save or came in its Transfer
  History stays — reserves return with the next Squad read. A profile is
  "ours" by the club we manage, never by the profile's own club.
  `DataFixes.BuiltInAliases` mirrors `USER_NAME_ALIASES` ("Bruno" →
  "Bruninho"), folded at load.
  0.22.3 / Bridge 0.10.7: the list also names its club — the nearest
  `…/Team/Name` above the table (FM27: `…/frame-<n>/Team/Name`, in
  `SCREEN_LINE_FILTER` and both C# copies; `Squad.team`,
  `SquadParser.ListTeam` / `listTeam`). A list naming another club is
  never stored, whoever is in it; both checks must pass. Seen only on our
  own squad so far (fixture `fm27-player-profile-dasa`) — the skip is
  logged with the club's name.
  **Whole lists** (0.14.0, `ListSweep.cs`, `[Screens] ReadWholeLists`):
  FM binds only the rows on screen, so the squad and the Transfer History
  are swept once per screen and game day (always on INS): every vertical
  `Scroller` on FM's screen is moved top to bottom (0.3 s a step), the
  rows of each step are collected, the bars put back, and the union stored
  once. Auto-reading waits while a sweep runs. 0.15.1: a match report
  / FM27's Player Stats is swept too (`ScreenWatcher.ReadMatch` at every
  step, fill-only — the substitutes below the fold), told once. Clicking FM's
  controls for the user (0.16.0 `ScreenClicks`: the report's view dropdown,
  "View Stats") was taken out again in 0.16.2 at the user's request — the
  plugin reads and adds what a screen shows, it doesn't press anything. 0.16.1:
  `HeadToHead.MatchLive` (the 3D match's start → `FullTimeState`): while
  it is set no report is stored or swept — half-time shows a
  report with half a match's numbers, and storing is fill-only. **Out on loan**: FM's squad
  list still shows a loaned-out player, so `Squads.Away` (his latest
  Transfer History move is a departure of the running season, until
  30 June) keeps him out of the stored squad and drops him when the
  transfers arrive. The app's Squad tab shows the plugin's squad read
  before the first match (`NotPlayedYet` in the empty state).
  **Other clubs' crests** (0.14.1, `Core/ClubIdGuess`): FM binds a
  club's `UniqueId` only for ours and the next opponent, but every team
  link carries the team's database ROW (`LinkText.RefIndex` — Maccabi
  Haifa row 893 / id 1093, Beitar 885 / 1085), and rows climb with ids.
  `ScreenWatcher` learns rows from every `Team/LeagueTableName` / `Team/Name`
  link (`history.clubRows`, per FM version; fixture
  `fm27-league-table-links`); `Data.IdOf` gives a club without a named id
  `row + gap` — certain between two known clubs with one gap, else from
  the nearest known club within 64 rows, never crossing a known id. **0.16.3:
  the guess is switched off** — in the user's game it drew other clubs'
  crests (the row → id gap isn't the constant the one known pair
  suggested). `Data.IdOf` uses only ids FM named; `ClubIdGuess` stays,
  unused, and every newly learnt pair is logged ("Crests: clubs FM named
  — … row N = id M") so the real relation can be read off a log. 0.16.5:
  `Core/KnownClubIds` — the Ligat Ha'Al clubs' real ids (from the user's
  log: the FM27 Heb Stadiums mod prints each ground's club ids; each
  agrees with its database row) are the fallback when FM hasn't named one. FM's
0.23.0 — crests of ANY club, never guessed: a club's own page is the
  one screen binding a club's name and id together (fixture
  `fm27-club-page-hapoel-haifa`: title bar `./OverviewTitleBar…/Club…/
  Club/Name`, the card's `…/BindingVariables<n>/Team/UniqueId`, and the
  same name under that card — all three must agree; `Core/Screens/
  ClubPageParser`, its own `Filter`), so opening a club's page once gives
  its crest everywhere, FM26 saves included (`Data.LearnClubNamed`, which
  also takes the id away from a name it was paired with by inference).
  Every tree also binds `Human/Team/NextMatchOpponent/UniqueId` with no
  name: `Core/ClubIdLearning.NextOpponent` pairs it with the save's next
  fixture (within 3 weeks, the club without an id, the id nobody's) — so
  each opponent is learnt before its match, from any screen. There is no
  bulk source of ids (no public table; the row → id relation isn't
  regular). FM's
  **Table zones** (0.15.0, `Core/LeagueZones`): FM's league table rows
  bind `binding/StageQualificationPlaceColorGroupId` and the legend under
  the table names the groups (`…/items0/<n>/row/{ShortName,
  LeagueTableColorGroupId}` — "Ch.", "Rel."); `LeagueZones.Parse` keeps
  them on the stored table (`StoredTable.Zones`). FM's regular-season
  stage marks no European places, so those come from the app's
  `LEAGUE_FORMATS[…].defaultRules`, shipped as `Data/leaguerules.json`
  (`src/leagueRulesPluginData.test.ts`, `UPDATE_GOLDEN=1`). A table row
  gets a rail (gold title / pos Europe, promotion / neg relegation —
  `TableRowView.Zone`) and the table a legend line (`Block.Note`).
  **Faces & names per save** (0.16.4): the history holds every save, and
  imported ones kept players by name alone, so one name ("Levi") carries
  different FM ids in different saves. `Core/FaceIds.Of` looks a row's
  player up in the save ON SCREEN (`Data._shownSave`: its squad, then its
  matches, latest first; another save only for a name that is one person
  everywhere) — before, the first id anywhere won and drew another man's
  face. `Core/Tracker/DisplayNames.Apply` (run by `Data.BuildTracker`)
  shows a player as FM's squad list names him ("Omri Glazer") while his
  match rows stay stored — and matched by later reports — under the
  report's name ("Glazer"); rows still open `player:<stored name>`.
  **Dashboard & nations** (0.17.0, `TrackerDashboard.cs`): Home's first
  section is the app's Dashboard (`DashboardView`: last match, W/D/L
  tiles, per-game tiles, the five table rows around us with the gap to
  the leader / the drop, runs of 2+, next matches, scorers / assists /
  ratings, injuries); Squad → By nation (`NationsView`) groups everyone
  who played in the save + the squad by `PlayerProfile.Nation` — read
  from each player's FM profile, so unread players sit in their own group.
  **The plugin screen** (0.18.0): Data → Missing data (`Core/Coverage`,
  the app's `matchGaps` / `screensFor`: per match of the season, what is
  missing — ratings, minutes, team stats, advanced stats, player stats —
  and the FM screens to open) and Data → Activity (`history.activity`,
  `Core/Activity.Add`, 300 kept: every non-muted pop-up of a screen read
  and each match recorded, by game day, with how it came — by itself /
  INS / final whistle; `Data.NoteActivity`, flushed with `FlushLearnt`).
  **All saves** (0.19.0, `TrackerCareer.cs`): a tab over every save of the
  history — Career (the app's Career Universe), Players (Player Universe;
  its search is an `edit` block whose action `career.search:` returns
  `ActionResult.Open` = "careerplayers:<q>", which the window opens) and
  Nations (Career Atlas); rows open
  `allplayer:<name>` (his line in each save) / `nation:<name>`. A player is
  one person across saves by FM id, else by name. The season article is
  NOT ported (no model without the server) — it stays in the web app.
  **The Atlas map** (0.19.2): a `map` block (`MapDot`) drawn over
  `Data/worldmap.png` — the app's own outlines, white on clear, tinted by
  the window. A country with players is PAINTED as in the app: its own
  picture (`Data/worldmap/<ISO>.png`, embedded as
  `FMMatchData.worldmap.<ISO>.png`) laid over its box (`WorldMap.Shape`)
  in the accent colour, as strong as the app's steps (`WorldMap.Shade` =
  WorldMap.tsx `bucketOpacityFor`), with its number on it — the click
  target; a small state without an outline is a dot (`WorldMap.Iso` /
  `Place` over `Data/worldmap.json`; a player counts once per shape,
  second passport included). All of it comes
  from `src/worldMapPluginData.test.ts` (WorldMap.tsx's projection +
  `countryIsoTable()`): `UPDATE_GOLDEN=1 npx vitest run
  src/worldMapPluginData.test.ts && node scripts/render_plugin_worldmap.mjs`.
  **Flags & age** (0.20.0): `Line` / `Bar` / `Block` / `TableRowView`
  carry `Flag` (a nation's name), drawn from `Data/flags/<ISO>.png`
  (229 embedded as `FMMatchData.flag.<ISO>.png`, made from flag-icons —
  MIT — by `scripts/render_plugin_flags.mjs`; `WorldMap.FlagIso`, England
  its own). `Core/Tracker/Flags.Apply` (after `DisplayNames`) gives every
  player row its flag from his profile. Ages count on `Ctx.AgeDay` — the
  game date, else the shown save's last match ("11 Mar 1996 · age 30").
  0.20.1: a player page opened by his squad name ("Omri Glazer") takes the
  rows a report stored under his surname ("Glazer" — `RowNamesOf`: the
  surname of exactly one squad player) and the squad's FM id; the Squad
  tab doesn't list him again under "Not played yet". The tab carries a red
  count of the season's matches missing data (`Coverage.OpenCount`,
  `Data.MissingCount`, every 3 s). A table's crest sits in its Opponent /
  Club / Team column. The tab is placed as soon as any tree binds the
  club id or the game date (the tab strip's tree may not update until the
  first screen change).
  0.20.2: a screen change is also seen by a tree's SHAPE (`BindPath.Shape`
  — the names of its top three levels, checked 5× a second;
  `AutoReadSchedule.SeeShape`, one burst per tree per 3 s): a match report
  opened from a list, or its Player Stats tab, doesn't move FM's tab title,
  so it used to wait for the 20 s interval and looked read only after INS.
  0.20.3: after the whistle the report is read as soon as its score is on
  a tree, and again whenever its lines change — it used to wait for the
  rated player table, which FM27 shows only in another view of the report,
  so nothing came in by itself and `AutoRead` was off for 30 minutes. The
  pending check no longer replaces `AutoRead`, and `HeadToHead.MatchOver()`
  (final whistle) ends "match running" for the readers.
  0.21.0: the report click-through is back at the user's request, behind
  `[Screens] ClickThroughReports` (default OFF — a new key, so an old
  `ClickThrough = true` left in a cfg doesn't switch it on):
  `ScreenClicks.cs` picks every view of the player list's dropdown, opens
  and closes View Stats, then picks the Player Stats tab (FM stays on it).
  Once per report, after its lists were swept, never while `MatchLive`.
  0.21.3 (first run in the user's game): View Stats is clicked, read and
  closed; the report had no "Key Statistics" dropdown; the Player Stats
  click took effect but FM put the table up later than the two fixed reads
  — the step now waits for the table itself (up to 6 s, `statsOnly`).
  0.23.2: FM27's report (the user's screenshots) has no view dropdown on
  a player list at first — the side tile of each club ("MHFC Formation
  (IP)") is a dropdown: "Maccabi Haifa Formation (IP)", "… Formation
  (OOP)", "Maccabi Haifa Stats". `ScreenClicks` picks OUR club's "… Stats"
  (the option that names `_club`), which turns the tile into "MHFC Player
  Stats" — the rated table with its own "Key Statistics" dropdown, whose
  views `Views` then picks and reads. The tile is left on the stats (the
  user wants it there); the other club's tile is opened, seen not to be
  ours, and closed.
  0.23.3: then the Player Stats screen — its tabs (Key Statistics ·
  Passing · Attacking · Defending · Goalkeeping · Set Pieces, the user's
  screenshot) are picked and read one by one to the last, the first tab
  put back, and the screen left with Esc (the user's order). The tile's
  own "Key Statistics" dropdown is only a fallback when that screen
  doesn't come up.
  0.23.4 (first run, the user's log): a tile's title is rich text with a
  club LINK in it (`<color…><link="0">…MHFC…</link></color> Formation
  (IP)`) — clicking it opened nothing, so the element FM names
  "…dropdown…" beside it is clicked (`Near`); and Esc did NOT close FM27's
  View Stats window, which then covered every later click — it is closed
  with its own X (an element named close / exit / dismiss), checked by its
  "Advanced Stats" tab being gone, and that tab is now picked and read
  too. When either isn't found the log lists the element names around it.
  0.23.5 (second run): the dropdown click works and our tile is switched
  to "Maccabi Haifa Stats"; View Stats and its Advanced tab are read. The
  window's X has no telling name (its elements: `KeyStatsTab`,
  `MoreStatsTab`, `TabsContent`, `…Row`), so it is found by place —
  `CornerButtons`: small non-text elements in the top right corner of the
  window (the widest ancestor under 60% of the screen), clicked until the
  window is gone.
  0.23.6 (third run): the X is found ("ShouldShowCloseButton") and the
  tile's views are read, but the full Player Stats screen didn't open. The
  user opens it by clicking the tile's title "MHFC Player Stats" — a text
  link, which answers only a click on the link under the pointer: the
  pointer is now MOVED onto the text first (`GameUi.PointerMoveAt`, a few
  points in from the label's left) and clicked there.
  0.23.7 (fourth run): all six tabs of the Player Stats screen are read —
  but the screen opened only when the user clicked the title himself;
  events sent into the panel (with a pointer move, at several points) do
  nothing to FM's text links, which follow the REAL mouse. After one try
  with events the real pointer is put on the title and the real button
  pressed (`RealMouseDown` — only when FM's own window, found by class
  `UnityWndClass`, is in front: `MainWindowHandle` can be BepInEx's
  console, which made every "is FM in front" check fail; the pointer is
  put back). The screen is left as the user leaves it: FM's back arrow,
  the small element top left of the screen (`BackArrows`), checked by the
  "Set Pieces" tab being gone.
  0.23.8: the user saw those clicks land on a player's name — every row
  of the tile's table carries a bare "Player Stats" text, matched before
  the title. Only "<club> Player Stats" (the tile's title) is clicked,
  and the real mouse is never used on anything else.
  0.23.9 (fifth run): the whole route works by panel events alone — tile
  → View Stats (both tabs, closed by its X) → the title "<club> Player
  Stats" → six tabs → `BackButtonWidget` — but, the user saw, only while
  the real mouse is OFF FM's window: with it over the window FM moves the
  pointer back to the mouse every frame, so a press and a release sent
  40 ms apart ended on different elements. `GameUi.Click` sends move +
  down + up together, with no frame between.
  0.23.10 (the 0.23.9 run left the report for the league's Stats page):
  `GameUi.Click` is no longer used — every click is 0.23.8's press, 40 ms,
  release. A bare "Player Stats" text is NEVER clicked (with the tile not
  switched it was a link out of the report), the tile's switch is checked
  ("… Player Stats" on screen) and without it nothing more is clicked.
  For a mouse over FM's window (`[Screens] MoveMouseForClicks`, `Aim`):
  the real pointer is put on each target before its click and put back
  when the run ends; a mouse off the window is left alone. Unverified.
  0.23.11: the route ran whole in the user's game (777 player numbers
  from one match) but no Tracker page showed `StoredPlayer.Stats`.
  `Core/Tracker/PlayerStatCatalog` (the C# side of `GROUPS` in
  `src/playerMatchStats.ts` — keep the two alike) adds to the match page
  a table per FM tab ("Player stats · Passing" …) and to the player page
  his totals with per 90 (270+ min) — `MatchBlocks` / `TotalsBlocks`.
  0.23.12: the runs that "didn't open" anything in the user's logs were a
  SECOND run by itself — for the dateless short copy of the report FM
  keeps on another tree — made while the Tracker window was open over
  FM. By itself a run never starts under the Tracker (`TrackerWindow.
  IsOpen`; one in progress stops) nor for a report without a date.
  0.23.13: nor on INS while the Tracker is open (it only moved the mouse).
  0.24.5 (Hapoel Jerusalem away, the user's log): a tile switched to the
  stats stays so in the next match, so the HOME tile (left, the
  opponent's) showed "HJFC Player Stats" first and was clicked — their
  six tabs matched no stored match. Only our tile's title is clicked:
  `Core/ReportTiles.PickOurs` (the short name of the tile that offered
  "<our club> Stats", else not the other club's / our initials; can't
  tell → no click).
  0.24.6 (Ikhud Qalansawe away): the whistle names FM's full club name
  ("Sport Club Ikhud Qalansawe"), the report the short one, so the report
  made a SECOND copy of the match ("added from its report") and every
  later screen filled it — the recorded match stayed "missing". A report
  finds its match by day + score when one name is inside the other
  (`MatchMerge.LooselySameClub`); old copies are folded in once
  (`FoldReportTwins`, repair "report-twins"). The app had the same twin —
  the streak pushes counted it, and Player Stats tied on both ("no match
  has these ratings"): `findExistingMatch` takes the same loose step
  (`sameClubLoosely`, `src/pluginEnrich.ts`) and `foldReportTwinMatches()`
  in server.ts folds the copies (no FM id; pure `reportTwinPlan`) at boot.
  **Whose transfers** (0.23.14): FM27's Transfer History names no club,
  so every club's list opened in FM was stored as ours. A list with a
  move from / to OUR club is another club's, and once the save knows 11
  players a quarter of the list (one at least) must be among them
  (`Squads.TransfersLookOurs`; the app's `transfersLookOurs` in
  `importTransfersScreen`, no plugin change). `Squads.
  DropForeignTransfers` takes the stored ones out once (`history.repairs`
  "transfers-foreign": each read judged whole by its `readAt`). Rows the
  APP already stored from another club's list are not cleaned up.
  **Every reader, whose club** (0.23.15 audit): report = our club is a
  side (`MatchMerge.OurSide`); Player Stats = ratings of a stored match;
  whistle = `Data.Record` + `DataFixes.Foreign`; league table = our row;
  squad / transfers / profile as above. Two had no check: injuries (any
  list row with an `InjuryDescription`) — now only players the save knows
  (`Injuries.Ours`, 11+ known ids; `DropForeign` repairs once) — and the
  schedule — one listing OUR club as the opponent is another club's
  (`Fixtures.Apply`). The user's call (0.23.16): cup groups are stored
  whoever plays in them (a UEFA league phase only with us in it, 0.34.14); a knockout tree
  only for a competition the club plays in — in the round, the stored
  tree, the cup's groups or a match of the season (`Standings.
  ApplyKnockout`).
  0.21.4: FM27's Transfer History rows carry no `UniqueId`, so a face needs
  the id from somewhere else — a player loaned straight out was skipped by
  the squad read (`Squads.Away`) and had none. His id is now kept among the
  squad's `former` players, and `FaceIds.Of` also looks at former players
  and at the profiles read from FM.
  0.21.5: faces also come from the FaceDrop mod's folder ("facedrop"
  beside "graphics": any png / jpg whose name carries a person id —
  `ImageIndex.DroppedFaces`, ahead of the packs), and a player row without
  a face logs why once ("Pictures: no face for …": id unknown, or no
  picture for that id).
  0.22.0 (`FaceCapture.cs`, `[Images] KeepGamePictures`): a player with no
  picture file gets FM's OWN picture — while his profile or his squad row
  is on screen, the loaded texture named after him ("person_<FM id>") is
  drawn into a render target, read back and written to
  `Documents\FM Match Data\faces\<id>.png` (`ImageIndex.CapturedFolder`,
  `ForgetFace`). The texture naming is inferred from other mods' logs, not
  seen: when nothing fits, the "person…" textures FM had loaded are logged.
  0.24.7: OFF by default under a new key, `[Images] CopyGamePictures`
  (`KeepGamePictures` is ignored) — it walks every texture FM holds, it
  ran (and failed: "Instances of abstract classes cannot be created") the
  moment FM autosaved right before the user's FM closed, and it had never
  kept a picture. Never while a match runs.
  0.21.1: the Dashboard's last match is a `scoreline` block (each club
  beside its own crest, the score between them, competition · date ·
  ground · crowd under it) — a `Line` that opens "match:" is drawn with
  the OPPONENT's crest, so our scorers' line carries no link. The player
  page shows how he came: "Signed from" in About him and a Transfers
  block (`TransfersOf` — Transfer History names him as the squad does,
  his page may be opened under a report's surname).
  `TrackerWindow.cs` only draws them (a "TRACKER" tab in FM's top bar — 0.9.1: after The Director's "DoF" button, found as the child of the row holding both "DoF" and "Search" (else before Search; looked for only once a save is loaded, never bottom-left — 0.9.2) —
  + `[Tracker] Key` F9; closed while `HeadToHead.MatchRunning`;
  redrawn on a click, never under the reader's scroll). Player totals key
  on the FM id, folding rows stored by name before it was known
  (`TrackerBuilder.Totals`). New in-game screens go into the builder as
  blocks — the renderer stays generic. 0.8.0: each tab has sections
  (`Tabs.Views`; `TrackerPage.Views` / `View`, drawn as chips) — the Stats
  tab's ten (`TrackerStats.cs`), By month / Transfers / Season review /
  Achievements / Compare seasons / Per season / Career (`TrackerExtras.cs`),
  a `bars` block, and `manager:` / `stadium:` pages. `SCOPE.md` lists what
  is built and what is still to come. **Fixing data** (0.9.0, phase 5):
  the pure `Core/DataFixes` — `SuspectedDuplicates` (same FM id / same name
  but accents = sure; same surname / initial, or ≤2 letters apart = check;
  never two names from one match, two FM ids, or a pair in
  `history.notSame`), `MergePlayers` (every save's rows, goals, squads,
  transfers; remembered in `history.nameAliases`, applied by `ApplyAliases`
  to every match stored after — whistle, report, Player Stats),
  `Foreign` (the app's foreignMatchCheck; `Data.Record` also rejects a
  match where neither side is `Data.CurrentClub`), match edit / delete
  (`history.deleted`) / restore, and the Hall of Fame (`history.hallOfFame`,
  `HofEntry`; exported by `/api/offline-export` as `hallOfFame`). The
  window's buttons are `ActionButton`s run by `TrackerActions.Run`; an
  `edit` block draws UI Toolkit `TextField`s whose values go with the
  button; merges / deletes need a second click. Data tab + Records → Hall
  of Fame + the match page's edit form live in `TrackerData.cs`. `GET /api/offline-export`
  (`src/offlineExport.ts`) hands out the same fields, and `Store.Import`
  fills an already-imported match from a richer export. It records at the final whistle with FMTrackerBridge's own
  reader / parser, LINKED files (`MatchReading.cs` split out of
  `MatchRecorder`, `MatchParser.cs`, `Models.cs`, `Refl.cs`) — keep them
  free of anything that talks to the app. The researched records ship as
  `Data/realworld.json` (embedded), equal to `src/realH2hSeed.ts`
  (`src/realH2hPluginData.test.ts`).
- **Auth**: `Authorization: Bearer <PLUGIN_TOKEN>`; the router is mounted
  *before* the cookie gate. A logged-in browser session is accepted too.
- **Names that always mean one player** (`src/nameAliases.ts`):
  `USER_NAME_ALIASES` (e.g. "Bruno" → "Bruninho" — FM27's formation tile
  names a player by his shirt) are kept as remembered names
  (`player_name_resolutions`, applied by uploads and plugin matches) and
  a row stored under the old name is folded in once at boot
  (`applyUserNameAliases`, pre-checked by the pure `aliasPlan`).
  `/api/player-merge` and the unify tool remember the merged name too
  (`rememberPlayerName`). Both live in Settings → Data tools ("Same player
  in FM26 & FM27" opens the unify page; "Merge two players" searches the
  player list and calls `/api/player-merge`). Settings → Import from FM
  hands out `scripts/upload_facepack.ps1` (bundled via Vite `?raw`,
  `src/rawImports.d.ts`) with a ready PowerShell command for this server.
  It (and `upload_facepack.py`) points at FM's `graphics` folder and finds
  a face by name — `<id>`, `face_<id>`, a club pack's `mhfc_face_<id>` —
  or by a `config.xml` record (`…/person/<id>/portrait`); kits / logos /
  iconfaces and non-portrait config records are never taken. The browser
  picker uses the same name rule (`src/v2/lib/facepackFileId.ts`).
- **FM27 report names** ("N. Ratner" → "Ratner", no FM id): before the
  similar-name prompt, `applySaveNames` (`src/pluginApi.ts`) maps a name
  the save doesn't have to the save player with the full name FM's link
  carries (`reportPlayers` passes `full_name`) — exact or first + last
  name, looked up in ANY save (players are global; the FM27 save may not
  have played him yet) — else the ONE save player (its matches + the
  stored squad) with that surname; two namesakes stay a prompt. A save's
  shown full names (`player_save_full_names`) count as full names — the
  row itself may be stored under another name. A prompt adds every player
  sharing the surname to its options, and the plugin screen's "Another
  player" box searches `GET /api/players/search?q=` (stored, full and
  shown names) to pick anyone.
- **Not our match**: FM27 can run other clubs' matches through the full
  engine and the recorder hears their whistle (three "vs Bnei Sakhnin /
  Hapoel Haifa" matches the user never played). `processPluginMatches`
  first drops any match whose players the save doesn't know
  (`foreignMatchCheck`: save knows 11+ FM ids, match names 7+, under 30%
  known → 422 "not our match", inbox `rejected`).
- **Matches reuse the OCR pipeline**: `POST /api/plugin/matches` normalises
  each match (`src/pluginApi.ts`) into the `extract_match_stats` shape and
  runs `uploadStatsHandler` with `cachedMatchesData` — no Claude call, same
  dedup / name resolution / milestones. Keep `normalizePluginMatch`, the
  plugin's `Models.cs`, and the tool `input_schema` in sync.
- **Everything is logged to `plugin_inbox`** first (idempotent on
  `client_event_id`). `needs_resolution` batches wait there until
  `POST /api/plugin/inbox/:id/retry` supplies `playerNameResolutions`
  (or `/dismiss` sets them aside).
- **The plugin screen in the app** (`src/v2/views/PluginSheet.tsx`, owned
  by AppV2; opened from Settings → In-game plugin, or by tapping a push
  carrying `data.inboxId`) reads `GET /api/plugin/activity`: when the plugin
  last called in (`app_config.plugin_last_seen`, version from its
  User-Agent), what needs the user (confirm names / retry / dismiss), and
  one line per inbox row — summarised by the pure `src/pluginActivity.ts`.
  With no `APP_PASSWORD`, these app-facing routes (`/activity`, `/inbox*`)
  are open like the rest of `/api`; the plugin's write routes still need
  the token. Squad / transfer reads that changed something are logged too.
  **Timing**: every plugin POST runs inside a tally (`src/requestTiming.ts`
  — AsyncLocalStorage; the db wrapper and `sendPush` add to it via
  `timed()`); the answer carries `timing` (server / database + query
  count / pushes / wait since the plugin's `capturedAt`), it's stored on
  the inbox rows (`plugin_inbox.timing`) and shown under each line of the
  plugin screen, and logged as `[plugin] /screens ⏱ …`.
  **Live refresh**: the open app polls `GET /api/plugin/activity/latest`
  (a marker over `plugin_inbox` + `upcoming_fixtures`) every 10 s while
  visible (`usePluginLiveRefresh`, mounted in AppV2); when it moves,
  `refreshAllFetches()` makes every mounted `useFetch` re-fetch in the
  background, so INS results show without reloading. A sheet that loads
  with its own fetch subscribes with `onDataChanged()` (the knockout
  bracket does).
- **FM identity & minutes** (`pluginMatchExtras` / `applyFmIdentity` in
  `src/pluginApi.ts`, `attachFmData` in `server.ts`): players already known
  by `players.fm_id` are renamed to their stored name before the pipeline
  runs (no similar-name prompt); after it saves, new players get their
  `fm_id`, the match gets `matches.fm_match_id` (dedupe key), and
  `match_player_stats` gets `minutes_played` / `started` / `sub_on_minute` /
  `sub_off_minute`. These are NULL for OCR uploads — per-90 maths
  (`src/minutesStats.ts`) only counts rows that have minutes.
- **Back-fill / enrichment** (`src/pluginEnrich.ts`, `enrichExistingMatch` in
  `server.ts`): a plugin match the app already has — same `fm_match_id`, or
  same date + score + opponent, or the only undated match with that score +
  opponent, anywhere in the save — is completed in place instead of skipped.
  **Fill-only**: values the app has are never overwritten; differing values
  are returned as `conflicts` (inbox result + push text). Adds the players a
  screenshot missed, minutes, FM ids, empty stats, and goal rows only when
  the match has none. A name that appears once on both sides of one match
  is the same player even when the FM ids differ (`pairSameNameLeftovers`
  — players are global, so the app's row can carry a namesake's id); the
  difference is reported as an `fm_id` conflict. `repairFmIdDuplicateRows()`
  (on boot) folds back the "Name (fmId)" rows this used to create.
  **Old seasons**: a report pressed on an old match the app doesn't have
  goes to the season its date falls in, not the active one
  (`seasonForDate`, pure `src/seasonForDate.ts`: the season whose matches
  span the date → the season whose name covers it, "2025/26" = 1 Jul–30 Jun
  → the active season only for a date after every match the save has);
  a date it can't place is skipped, never guessed. Our side is that
  season's club, so a spell at another club of the save works too. A
  match the app already has keeps its own season.
- **UEFA knockout trees** (`POST /api/plugin/events/knockout_bracket`,
  `src/knockoutBracket.ts`): the plugin sends the WHOLE tree of a
  competition; it's normalised (FM sub-competition / stage names accepted,
  aggregate + winner computed with the OCR leg convention) and saved through
  `saveKnockoutBracket()` — the same function the screenshot upload uses, so
  `knockout_ties` has one writer. `bracketChanges()` diffs old vs new for the
  `european_knockouts` pushes (our draw / progress / exit, the champion).
  The screen importer confirmed FM's "Knock Out Play Off Round" and "Round
  of 16"; QF / SF / Final names are still unconfirmed, so unknown rounds are
  rejected rather than guessed. In the drawn tree (`BracketTree`) each
  playoff tie is placed beside the R16 tie its winner reached
  (`src/v2/lib/bracketFeeders.ts`) — the R16 draw, not the slot number,
  decides who meets whom. The "Whole bracket" chip beside "🏆 Bracket"
  zooms the tree out to the card's width (`BracketTree` `fit`).
  **Domestic cups** (State Cup): a cup round screen ("Gvia HaMedina /
  Fourth Round") is kept from the 32-team round on, keyed by its number
  of ties (`cupRoundKey`: 16 → `r32`, 8 → r16, 4 → qf, 2 → sf, 1 →
  final — FM's later round names aren't confirmed); earlier rounds are
  skipped (our tie there is just a match). One-match scores are stored
  as leg 1 + aggregate; pushes go to `cup_knockouts`. The cup chip draws
  `BracketTree variant="cup"` (`CUP_LAYOUT`, every round halving), each
  column lined up with the next (`alignCupRound` — every round is drawn
  anew), starting at the cup's first round with ties (`cupLayoutFrom` —
  the Toto Cup, which we join after its groups, from its semi-finals).
  FM27's round screens (fixture `fm27-knockout-toto-semis`, plugin 0.9.7)
  drop `Stages` and the list's name — the ties hang off the screen card
  (`./<card>/6/1/SpeakToVariables…/items0/<tie>/1/…`, each tie's fields as
  FM26's), the competition on the card's `comp/Name`.
  FM's "Gvia HaToto Al" / "Toto Cup Al" are the Toto Cup. Its **group
  stage** screen (`groups-list…/group-table…/Items`, one table per group,
  named by its StageName) is read by `parseLeagueTables` (`group` set) and
  stored by `importCupGroupTable` as one snapshot per group (competition =
  the cup, label = "Group A"; a read whose rows differ replaces it —
  compared row by row with `sameTableContent`, never by the most games
  played, which stays put once the leaders reach it; each group its own
  plugin event, pushed with OUR games + points in the key). The cup chip draws them above the tree (`CupGroupTables`)
  and shows whenever the cup has in-game data, before our first match.
- **Screens** (`POST /api/plugin/screens`, `src/pluginScreens.ts`): the
  plugin sends raw FM UI binding lines ("path = value"), cut down by a line
  filter — `SCREEN_LINE_FILTER` here and `LineFilter` in `ScreenCapture.cs`
  must stay identical. The server parses them (tested against real dumps in
  `src/__fixtures__/plugin-screens/`): a Full-Time Report (ratings, team
  stats — the two team blocks under `MatchResult…/0/<n>/` move (4/3 on a
  league report, 6/5 on a UEFA one), so each side is found by the manager
  its block carries —, the opponent's manager from `Fixture/{Home,Away}TeamManager`, kept as
  FM shows it — initial + surname, "R. Kozuch", the app's convention —
  merged into the match recorded at the whistle, back-filling an old
  one, or — when the app has none — creating it: the report's Match
  Events tile (`MatchEvents…/items0/<n>/…row/{TimeString,IncidentType,
  TeamSelectionIndex,Player,Player2}` — `<n>` is HEX (9, A … F, 10);
  0 home / 1 away; incident 0 goal,
  1 own goal (on the side it counts for, the other team's player —
  confirmed on Nice 1-4 Maccabi Haifa), 2 scored penalty (no assister →
  `is_penalty` — confirmed on Maccabi Haifa 5-2 Celtic), 3 sent off,
  4 / 5 shootout kick scored / missed — known only when the result
  carries FM's "p" ("1 - 1 p" → 1-1, `MatchReport.shootout`), never
  goals; confirmed on Maccabi Haifa v Maccabi Tel-Aviv, Toto Cup) gives goals, minutes
  and assisters → `reportGoals()`, which
  returns nothing unless each side's goals add up to the score, so a
  partial tile never makes a match. Plugins before 0.8.4 matched the
  rows with `\d+`, so rows A–F (the 11th–16th event) never arrived and
  a big win never added up on our side; their scorers still land
  when their side does (`reportOppositionGoals()` — opposition goals only,
  never our `goal_events`, so it creates no match). A tile with any other
  code — or a side whose penalty xG (xG beyond npxG) has no code-2 row, a
  likely miss — makes no goals: a penalty is never saved as a plain goal.
  FM's player rows don't always list everyone: a scorer / assister of ours
  the tile names but the rows leave out is added by the tile's name with
  goals + assists and no rating (`eventOnlyPlayers`, complete tiles only),
  and back-fill fills a missing assister on goals the app already has
  (same minute + scorer, fill-only)), a league table (→ `league_table_snapshots`,
  `league_table_update` push; our own league's table without our club is
  never saved, and a read that differs from the one saved for the same
  point of the season replaces it — `sameTableContent`,
  `src/tableSnapshot.ts`), a UEFA knockout round (merged into the stored
  tree → `saveKnockoutBracket`), and the schedule tile (→ `upcoming_fixtures`,
  shown as "Next matches" on Home, `upcoming_fixtures` push when the next
  fixture changes — FM27 has no `FixtureSchedule`: plugin 0.9.8 sends the
  screen's side tile, `…/BindingVariables0/2/4/3/A/0/6/3/<n>/6/Items/<row>/
  <col>/…`, each field found by what it binds since the first row has an
  extra column; fixture `fm27-schedule-tile`), Squad → First Team (`src/pluginSquad.ts` → shirt
  numbers, positions, FM ids, full names; unknown squad players are added
  with their FM id; `squad_update` push) and Transfer History (→
  `player_transfers`, once per player/type/club/season, plus the player
  card's signed-from / left-to when empty; one push per transfer, or one
  `transfer` summary when more than 3 arrive at once). Squad reads only the
  human manager's team (`Team/IsHuman`), never a club you're browsing.
  FM's squad screen has no birth dates (the user adds them by hand), so
  squad players without one (regens — `players.is_regen` — excepted, they
  don't need one) get ONE sticky `missing_birth_date` alert per save
  listing them (ids in `data.playerIds`); a later read adds new names
  by replacing it, and `sweepResolvedBirthDatePushes` clears it once every
  listed player has a date. A squad player whose latest move in the save
  is a departure (loan out / sold / released) and who never played in it
  is left out (`awayWithoutPlaying`, `src/pushTriggers.ts`): the alert
  skips him, the sweep rewrites an open alert in place without him (no new
  push; also after a Transfer History read), and "Not played yet" doesn't
  list him. Each squad read is kept per save
  (`app_config` `plugin_squad:<saveId>`); `GET /api/saves/:id/squad-members`
  returns it plus anyone an open birth-date alert names, and the Squad tab
  lists those without a season row under "Not played yet" (a reserve
  keeper), tappable to his card. The read-only report
  `GET /api/players/birth-dates` (`src/birthDatesPage.ts`; HTML or JSON,
  `?saveId=`) lists every player of a save with FM id, shirt and birth
  date, the missing first, plus rows that may be one person twice. Shirt numbers are mirrored into `hall_of_fame`, which the UI
  reads them from.
  Every report also carries both teams' stats (`reportTeamStats` →
  `matches.fm_team_stats`, merged fill-only by `mergeTeamStats`, so the
  report's Advanced Stats tab adds to the Full-Time Report); the match
  sheet's "Match stats" section draws them us-vs-them (`comparisonRows`,
  shared `TeamComparisonCard`), and the Stats tab's "Match stats · us vs
  them" (Playing Style) shows per-game season averages (`seasonTeamStats` —
  made/attempted pairs averaged over the same matches).
  Per player, the parser keeps every other numeric `row/<Key>` a report row
  binds (`ReportPlayer.stats`, FM's key names, no list needed in advance) →
  `match_player_stats.fm_stats` (fill-only, `mergePlayerStats`); the match
  sheet loads them on open (`GET /api/matches/:id/fm-player-stats`) and
  shows them on each player's row in its Players list (`formatPlayerStat`,
  known keys first: xG · xA · pass % · distance). The report's **Player Stats** screen
  (`PlayerStatsExpanded…/StreamedTable…/Items/<k>/binding/<Key>`, one team,
  every player with an FM id) is folded in by `applyPlayerStatsScreen()`:
  xG / xA / pass % / distance join `fm_stats`, subs get their FM id, and
  its Time column (`binding/MatchTime` + `binding/IncidentType`) gives
  `match_player_stats.red_card_minute` (incident 4, and the sent-off
  player's minutes) and `yellow_card_minute` (incident 3 — confirmed on a real
  match; a booked player who was also substituted shows the sub instead,
  so his yellow keeps no minute). Rows that
  match no report player (the other team's view) are ignored. Card minutes
  show next to the card chips in the match sheet.
  Minutes come from reports too: `row/MatchTime` is the substitution minute
  (`row/IncidentType` 1 on / 2 off / 4 sent off) → `reportMinutes()` (90,
  or 120 when a sub came after 90'; a sent-off player's minutes come from
  the Player Stats screen's red-card minute, else stay unknown), so back-filling an old match fills its minutes. The plugin
  screen's "Missing in-game data" (`GET /api/saves/:id/fm-coverage`, pure
  `src/matchCoverage.ts`) lists the matches still lacking
  ratings / minutes / team stats / Advanced Stats / player stats, with the
  FM screens to open for each — every season of the save
  (`?season=all`, one chip per season with its count, starting on the
  active one). The same list is a browser report at
  `GET /api/matches/missing-data` (`src/coveragePage.ts`; HTML or JSON,
  `?season=all`, `?saveId=`; the HTML has a button per save) — both read
  `seasonCoverage()` in server.ts. FM's "Gvia HaMedina" / "UEFA Champions
  League" … are the app's State Cup / Champions League (`COMPETITION_NAME_MAP`;
  summer UEFA → the qualifier variant); rows saved under FM's names before
  that mapping are folded in on boot (`relabelFmCompetitionNames()`).
  After a match the plugin waits for the report to open
  and sends it with the match; the dump key sends whatever screen is open.
  0.10.4: FM binds a report's rows before their ratings, and one send at
  first sight left a match in the app with no ratings — the plugin now
  waits for 7 rated rows (20 s at most) and then FOLLOWS the report for
  15 minutes (`ScreenCapture.FollowUp`): a read with a rated row or a
  block of team stats not sent yet (substitutes scrolled into view,
  "View Stats") is sent again as a plain screen, which back-fills.
  0.10.10: the follow also sends each new tab of the Player Stats screen
  (10+ new per-player `binding/<Key>` numbers — FM Match Data's
  click-through opens them; that screen binds no score, so it is taken
  while a follow runs and the app finds its match by the players), up to
  24 sends; INS on a report or its Player Stats screen starts a follow too
  (`FollowFromKey`), so an old match's click-through reaches the app.
- **A player's profile screen** (Bridge 0.10.5, `src/pluginProfile.ts`):
  INS on a player's profile sends FM27's header
  (`…/PlayerReportHeaderRemapper…`, in `SCREEN_LINE_FILTER` and both C#
  copies) and `/screens` runs `parsePlayerProfile` beside `parseScreen`
  (the squad list FM keeps bound underneath is read as before) →
  `importProfileScreen`: birth date, nation, positions, shirt, FM id, full
  name onto the player's card (`planProfile` — FM's values win, the app's
  primary position stays when FM lists it). Only our players: the profile
  names our club, or the save knows him. Logged as `player_profile`, push
  `player_profile` (`playerProfileMessage`), and a filled birth date clears
  the missing-birth-date alert. FM Match Data reads the same screen for
  itself (0.12.0), so one INS updates both.
  An FM27 update (2026-11-28) moved the header's fields one level, from
  `…/PlayerReportHeaderRemapper<x>/3/Person/…` to `…/4/Person/…` (and
  `PictureTeamRemapper<n>/3/1` → `/4/1`): the filters (all three copies +
  `ProfileParser.ExtraFilter`) and both parsers take any one-digit level
  (fixture `fm27-player-profile-brazao`; Bridge 0.10.12 / FM Match Data 0.24.4).
  The same update moved the schedule tile: `…/BindingVariables0/2/4/3/A/0/
  6/3/…` → `…/4/3/B/0/6/3/…`, so neither tracker read the next matches any
  more. The level is any hex digit now (`SCREEN_LINE_FILTER`, both C#
  copies, `parseSchedule`, `ScheduleParser`; fixture
  `fm27-schedule-tile-moved`; Bridge 0.10.13 / FM Match Data 0.24.8).
- **One man, one row** (`matchPlayers`, `src/pluginSquad.ts`):
  `pairPlayers` never pairs two different FM ids, so a profile / squad /
  transfer naming a player whose row carries another id (players are
  global) made a second row — "Duda" beside "Ondrej Duda". A last pass
  pairs an unpaired name with the ONE save player of the same name or full
  name, whatever the ids; the other id is kept in `player_fm_aliases`
  (`rememberFmAlias`; `saveKnownPlayers` looks aliases up too). A profile
  that still adds a player beside a same-surname one says so on the plugin
  screen (`similar`).
- **One surname, two men** (`firstNamesAgree`, `src/pluginEnrich.ts`):
  `pairPlayers`' unique-surname step put Dixon Mohamed's loan (Transfer
  History) on Ali Mohamed, the save's only Mohamed. It now pairs only when
  the first names can agree (a bare surname, a shared first name or its
  initial; the row's full name counts). `repairMisattributedTransfers()`
  (boot; pure `misattributedTransfers`, `src/pluginSquad.ts`) moves such
  rows — found by the names logged in `plugin_inbox` — and the card fields
  they filled to the player the read named.
- **One transfer push per sweep** (`queueTransferPushes`, server.ts): FM
  Match Data's sweep sends a Transfer History list a step at a time, each a
  screen, and each step pushed its own "transfers synced". A save + season's
  new moves now wait until 30 s pass without another (3 min at most): ≤3 a
  push each, more ONE summary. FM27's full name at the whistle "Maccabi
  Ironi Petach-Tikva" is Maccabi Petah Tikva (`ISRAELI_TEAM_MIGRATIONS`,
  `CLUB_ALIASES`); the boot rename also rewrites open alerts naming the
  old spelling (`push_events`).
- **Full club names at the whistle** (`shortOpponentName`,
  `src/pluginEnrich.ts`): FM27's whistle names a club in full ("Hapoel
  Hadera Givat Olga Shulem Schwarz"), every other screen by its short name.
  `processPluginMatches` gives a recorded match the ONE shorter name the
  save already uses that is `sameClubLoosely` (its matches, next fixtures,
  tables; never our club). Known ones are also aliases (`ISRAELI_TEAM_
  MIGRATIONS`, `CLUB_ALIASES`, C# `ClubKey`). FM Match Data 0.26.1: a list
  FM hasn't laid out (NaN height, ~2^31 range) is no longer swept.
- **The match card's ★** (`matchMotm`, `src/matchMotm.ts`, season stats
  payload `matches[].motm`): FM's own Player of the Match (`fm_potm`) when
  he is ours, else our best rating — when `has_advanced_stats` or 11+
  players carry (differing) ratings. A match the plugin recorded at the
  whistle is stored with `has_advanced_stats = 0` (no ratings yet) and
  rated by the report later, so it had no star.
- **FM27's Transfer History in the app** (Bridge 0.10.6): until then only
  FM Match Data read it, so the app had no FM27 transfers — no signed-from
  on a player's card, and no way to know who was loaned out.
  `parseTransferHistory` now reads FM27's tables as the C# parser does
  (each names its direction; the direction line is in `SCREEN_LINE_FILTER`
  and both C# copies), and an FM27 save's fees are written as FM shows them
  (`shownScreenFee` × `FM_FEE_RATE` = the plugin's `Squads.FeeText`; FM26
  saves keep the amount as read). One INS on Transfer History updates both.
- **No INS needed** (Bridge 0.11.0 / FM Match Data 0.25.0): what FM Match
  Data reads BY ITSELF reaches the app. When a read by itself stored
  something new (`Show` counts it), or is the first screen of its kind this
  session (`AppHandoff.FirstSight`: report / Player Stats, each table,
  knockout round, schedule, squad, transfers, profile — never while a list
  waits for a second read, nor during the match), its lines cut to
  `Bindings.LineFilter` (= `SCREEN_LINE_FILTER`, what INS sends) go into a
  `ConcurrentQueue<string[]>` in AppDomain data `FMPlugins.AppScreens.v1`
  (`FMMatchData/AppHandoff.cs`; each item `[why, line…]`, 20 kept, the
  same lines once). So do every step of a list sweep (`ListSweep.Collect`)
  and every click-through read that added values (`ScreenClicks.Read`).
  `ScreenCapture.TakeHandoffs` (Bridge, every 250 ms on Bindings.Update)
  sends each as a screen (trigger `fmd-<why>`): a waiting match rides with
  its report, and a report the follow already sent all of is skipped.
  `[Sender] SendWhatMatchDataReads` (default true). INS stays as before.
- **Pictures straight from FM** (Bridge 0.12.0 / FM Match Data 0.26.0):
  FM Match Data puts a lookup over its index of FM's graphics folder in
  AppDomain data `FMPlugins.ImageLookup.v1` (`AppHandoff.PublishImageLookup`:
  ("face", fmId) / ("crest", club name — learnt / known id first,
  `Data.CrestFile`) → file; ("ready", "") once indexed). Every 10 minutes
  the Bridge (`ImageUpload.cs`, `[Sender] UploadPictures`) asks
  `GET /api/plugin/image-targets` (players with an FM id and no
  `player_photos`, clubs of matches / tables / spells with no `team_logos`),
  looks each up and POSTs the files (≤220 KB each) to
  `/api/plugin/images` — fill-only. Replaces running upload_facepack.ps1.
  Each upload that stored something is a `plugin_inbox` row of kind
  `images` (names of the players / clubs; "Pictures from FM" on the plugin
  screen), and `GET /api/pictures/recent` (`src/picturesPage.ts`) shows
  every picture / crest added in the last N days with its thumbnail.
- **Injuries in the app** (FM Match Data 0.27.0, `src/pluginInjuries.ts`):
  the app's line filter carries no injury lines, so when FM Match Data reads
  the Medical Centre (by itself or on INS) `AppHandoff.PublishInjuries`
  hands FMTrackerBridge just the rows with an `InjuryDescription` (their
  `ProfileParser.ExtraFilter` lines) + the game date. `/screens` parses
  them from the UNFILTERED lines (`parseScreenInjuries`, the C#
  `ParseInjuries`; fixture `fm27-medical-centre`) → `importInjuriesScreen`
  → table `player_injuries` (only the save's players once 11+ FM ids are
  known — `saveFmIds`; `planInjuries`: one open row per player +
  description; `injuryRecovered`: he played a match after it began, or a
  week past FM's expected return — `closeInjuries`). Push category
  `injury` (`injuryMessages`), inbox kind `injuries`. `GET
  /api/saves/:id/injuries` → `{ today, current, recent }`; the Squad tab
  shows "Out injured" (`OutInjured`, SquadList.tsx) and a red mark beside
  each injured player's name (`InjuryMark`, SquadRoster.tsx;
  `src/v2/lib/injuries.ts`).
  **Who is out NOW** (FM Match Data 0.34.9): FM's injury HISTORY lists carry
  the same rows with no estimate, and one read stored ~50 past injuries as
  players out for good. `currentInjuries` (C# `Injuries.CurrentRows`) keeps a
  row FM gives an expected return for or marks "(Current Injury)"; one with
  neither only when it names no time missed and the read holds one injury
  per player. An injury also ends when the player has a newer one
  (`supersededInjuries`), a few days past a short estimate (grace = the
  estimate's length when last seen, 2–7 days), or — no estimate — 14 days
  after a list last showed it (`INJURY_STALE_DAYS` / `StaleDays`). Stored
  rows with no estimate are taken out once (`dropPastInjuryRows()` at boot,
  `app_config` `injuries_history_repair`; C# repair "injuries-history").
  Keep the two rule sets alike.
- **Reading the save file** (FM Match Data 0.28.0, `Core/Save/`, phase A —
  read and compare, nothing written). Learnt from The Director's save
  reader (ImmersiveFM; its LICENCE allows use in other projects). A `.fm`
  is a 26-byte header, zstd frames and a directory after "fmf."
  (`SaveFile`; ZstdSharp 0.8.8 — the version The Director ships — goes
  beside FMMatchData.dll). Clubs are database ROWS (Maccabi Haifa 893 =
  `history.clubRows`). `SaveFixtures` (fix_man): every fixture; a record
  ENDS with its head (home row ff k 00 away row ff k date) and before it
  "01 1f", the score (ft / aet / pens per side), attendance and 16-byte
  goal rows (scorer + assister drefs, ¼-s clock, side, kind 0 / 2 pen /
  3 missed pen, minute + added). `SaveMatchFrames` (match_stats_cfg, one
  zstd frame per match): clubs, kick-off, competition + ground, every
  person (dref → FM id, first / last / common name) and the line-up
  (shirt, side, start / final masks, on / off / red minutes).
  `SaveTeamStats` (game_db, streamed): each club's matches with passes
  (ours / theirs), shots, possession. Checked on the user's 2026/27
  season: 85 of 86 goals to the minute, minutes 538 / 654 equal (half-time
  subs read 45, the screen 42–49). Exact ratings and per-match Player
  Stats are NOT in the save (only rounded recent ratings in player_stats).
  `SaveCompare` vs the stored match; Tracker Data → From the save
  (`TrackerSave.cs`, "Read the save now" = action `savefile.read`, run on a
  background thread by `Data.ReadSaveNow`; `[Save] Folder`). Fixtures:
  `plugin/FMMatchData.Tests/fixtures/save/`. `plugin/FmSaveSlim` is the
  research tool (copy small blocks / `--find` numbers across the save).
  First run in the user's game: 43 matches read in 0.8 s.
  **Phase B — filling in** (FM Match Data 0.29.0 / Bridge 0.13.0): "Fill
  in from the save" (action `savefile.fill`, `Data.FillFromSave`) runs the
  pure `Core/Save/SaveFill` over the last read: FILL-ONLY like every screen
  (goals only when none are stored, else a missing assister; minutes /
  start / subs / FM ids on stored players, the rest of the line-up added;
  their scorers; passes / shots / possession into `teamStats`; crowd,
  ground, extra time, pens). A match whose score isn't the stored one, or
  whose own numbers don't add up, is left alone; a missing competitive
  match is added (`source: "save"`, id `save-<date>-<row>`) — never a
  friendly (the app keeps none) nor an opponent not yet named ("club #N").
  Players take the name the history gives their FM id (`KnownNames`).
  The same match, as the save says it (`SaveFill.Wire`, MatchDto fields +
  `fm_team_stats`), goes to the app: FMD puts batches of 10 in AppDomain
  `FMPlugins.SaveMatches.v1` (a `ConcurrentQueue<string>` the Bridge makes
  at load; `AppHandoff.PublishSaveMatches`), the Bridge sends each to
  `/api/plugin/matches` (`MatchCapture.ReportSaveMatches`), and
  `processPluginMatches` fills / adds as for any plugin match — with
  `source: "save"` ONE push for the read (`saveFillMessage`) instead of one
  per match. `history.saveSent` keeps each match's fingerprint so a match
  goes again only when the save says more; nothing is marked sent without
  a Bridge to take it. Activity logs it "from the save".
  0.29.1 (the first run added 3 matches beside the app's own — the
  opponent spelt otherwise): the wire carries `fm_match_id` from a
  history match recorded at the whistle ("fm-<id>"), and the server places
  a save match findExistingMatch misses by DAY (`placeSaveMatch`,
  `src/pluginEnrich.ts` — a club plays once a day: one match that day
  with the same score is completed, another score / two matches are left
  alone and listed as `skipped`; only an empty day is a new match).
  `foldSaveCopies()` (boot, pure `saveCopyPlan`) folds such copies — no
  FM id, no rating, created since 2026-12-02, the one other match of that
  day with the same score — through `foldMatchInto()` (shared with
  `foldReportTwinMatches`; fill-only, minutes / subs included). The
  plugin screen names a save batch's completed / added / left-alone matches.
  0.29.2: a fixture's record is only the "01 1f" one whose goal rows end
  exactly `SaveFixtures.RecordGap` (12) bytes before its head — a save FM
  wrote on match day before kick-off has no record for that fixture, and
  the nearest "01 1f" (another club's 2-1) made our unplayed 2-0 against
  Hapoel Tel Aviv look "played, unsure" (nothing was filled or sent).
  0.29.3 / server: a match with no opposing manager (read from the save,
  or recorded at the whistle without its report) takes him from the
  season's other meetings with that club — the one just before and just
  after: either alone, or both the same man; two different men leave it
  empty (pure `managerFillPlan`, `src/managerFill.ts`; C#
  `Core/ManagerFill`, keep alike). Marked `matches.manager_inferred` /
  `StoredMatch.ManagerInferred`: never a source for another match, kept up
  to date, and replaced by a report naming the man (`enrichExistingMatch`,
  `MatchMerge`) or an edit. `fillManagersFromMeetings()` runs at boot and
  after each plugin batch / upload; the match sheet and the Tracker mark
  such a name "from the other meetings this season".
  0.29.4 (the user's From the save page): a friendly the history lacks
  reads "friendly · not kept", not "new to us"; a minutes difference names
  each player ("minutes: X 90' stored, 78' in the save") and the save
  match's player table shows on / off and the stored minutes beside the
  save's; a club the history couldn't name ("club #35317") whose match of
  that day IS stored takes its name and the row is remembered
  (`SaveCompare.NameFromStored` → `Data.LearnClubRow`).
  0.29.5 / Bridge 0.13.1 (the user checked Hapoel Petah Tikva and Ratnik:
  the SAVE's minutes are right): a change made in a break
  (`EventSubstitutionAtHalfTime`, or one before extra time) is logged on
  the ended period's clock just before the next kick-off, so the recorder
  stored 48' / 52' / 96'. `MatchMinutes.SubMinute` (pure, linked from
  FMTrackerBridge, tested on the Tiberias recording) gives such a change
  the next period's base (45 / 90 / 105): only changes and play-less
  commentary up to that kick-off, within 2 minutes. Stored ones are put
  right from the save — the one value a save match overwrites: a stored
  on / off minute 1–15 past a break the save names takes the save's, the
  minutes with it (`Core/BreakChanges`; the app's `breakChangeFix`,
  `src/breakChanges.ts`, run by `enrichExistingMatch` for save matches —
  keep alike). The wire's fingerprint is versioned ("2|"), so every save
  match goes to the app once more.
- **Reading the save by itself** (FM Match Data 0.31.0): no buttons needed — it reads the save BY ITSELF each
  time FM writes one (autosave or by hand): `SaveAutoWatcher.cs` looks at
  the newest `.fm` every 5 s, and once its path + write time + size have
  stood still 10 s (pure `Core/Save/AutoSaveSchedule`, each save once) runs
  `Data.ReadSaveNow(…, auto: true)`, which fills at once (`FillFromSave`,
  activity "by itself"; a pop-up only when something was filled). Never
  during a match; waits for the game date and the club's database row.
  `[Save] ReadByItself` (default true); Data → From the save shows the
  last run (`SaveReader.AutoNote`).
  0.31.1: the Tracker's text boxes are drawn dark with light text
  (`GameUi.DarkTextField` — FM's theme made the box light grey and the
  text white, so nothing typed could be read).
  0.33.1: the box was dark but typed text still didn't show — the text
  element inside a TextField carries none of FM's text classes, so it had
  no font. Every part now gets "sitext label-md", a size and the resolved
  font of a drawn label of the form (`GameUi.CopyFont`), applied again a
  few frames after the window draws (`TrackerWindow.RestyleInputs`); the
  parts are logged once ("[tracker] text box parts:", `GameUi.Describe`).
- **The league table from the save** (FM Match Data 0.35.0, `Core/Save/SaveLeague`):
  every read of the save (by itself on each FM save, or the button) also works
  out our league's table with no screen open — match_stats_cfg holds a frame for
  every match FM set up (both clubs' rows, the day, the competition FM names:
  `SaveMatchFrames.Brief` / `SaveLeague.Heads`), fix_man every fixture's score
  (`SaveFixtures.Index`, any club's). Our league = the league-like competition
  most of our frames name (`OurLeague`, `LooksLeague`); its games of the season
  joined to their scores → `Standings.ApplyTable`, as a table read on screen.
  Stored only when every club is named (`history.clubRows` — a club FM never
  showed in a table stays "club #N") and our own row equals our stored league
  record (`SaveLeague.Check`); else logged "[save] league table from the save: …"
  and shown on Data → From the save. Unverified on a full save: whether
  match_stats_cfg keeps every match of the season. 0.35.1: a table stored (or
  unchanged) goes to the app too — `AppHandoff.PublishSaveTable` puts
  `{source: "save", matches: [], table}` on `FMPlugins.SaveMatches.v1` (eventId =
  the table's content), the Bridge sends it to `/api/plugin/matches` as it is
  (no Bridge change), and the server takes it as a table screen read
  (`normalizeSaveTable`, src/trackerFixes.ts → `importTableScreen`, the season
  of the table's game date by `seasonForDate`; same "our row" check, dedupe and
  `league_table_update` push).
  **Injuries from the save** (FM Match Data 0.36.0, `Core/Save/SaveInjuries`):
  `injury_manager` starts "03 01 'tad.'", the count of players out NOW (every
  club's) as a u32 at 12, then 14-byte records — 01, two dates (u16 day word +
  u16 year; the word's low 9 bits the day of the year, the rest the time slot),
  the person's dref, a flag — back in training / fit (`BackFrom` / `BackBy`).
  Further on, the injury log: 15-byte records 01, date, dref, club row, in a
  match (0 / 1), severity (0–3) — the longest run of them (`Log`). Learnt on
  the user's 2027/28 save against the Medical Centre (Glazer, Toklomati;
  fixture `fixtures/save/injury_manager-glazer-toklomati.bin`). The injury's
  NAME isn't in the save. Each read (`SaveReader.InjuriesOf`) keeps the
  players of our side of the season's match frames (dref → FM id) whose
  latest log entry was at our club → `Injuries.ApplySave`: an open injury
  keeps its screen name (its expected return filled); a new one is "Injured in
  a match" / "Injured in training" (`SaveInjuries.Placeholder`) from the log's
  day, back by `BackFrom`; one closed by time with that day opens again; a
  player the save names who isn't on its list is fit today. A Medical Centre
  read then RENAMES the placeholder (`Injuries.Apply`, `planInjuries`) instead
  of opening a second. To the app: `AppHandoff.PublishSaveInjuries` puts
  `{source: "save", matches: [], injuries: {date, rows, known}}` on
  `FMPlugins.SaveMatches.v1` (no Bridge change); `/api/plugin/matches` →
  `normalizeSaveInjuries` / `planSaveInjuries` (`src/pluginInjuries.ts`, keep
  alike with ApplySave) → `importSaveInjuries()` in server.ts (inbox kind
  `injuries`, the `injury` push). 0.36.1: the stale / past-return closing
  runs AFTER the save's list is applied (both sides) — run first, it ended a
  screen-named injury with no estimate and the save then opened a second.
  **The squad in the save** (FM Match Data 0.37.0, `Core/Save/SaveSquad`,
  phase A — read and compared, nothing written): the club's record in game_db
  carries its first-team squad as a u32 count + that many person drefs (the
  user's 2027/28 save: 28, 19 of them in the season's match frames). No marker:
  it is FOUND as the list with the most of our match-frame players (8+, a third
  of the list; anchored on the four who played most). A person record starts
  "00 02 40 xx 04 00 00 00 <dref> <FM id> <FM id>" — the FM id of a squad
  player who hasn't played (`PersonAt`). Data → From the save lists who is in
  the save's squad and not the Tracker's, and the other way round
  (`SaveSquad.Compare`, by FM id); the log says the same; the 32 KB around the
  list are written to `Documents\FM Match Data\save research\club-record.bin`
  (0.37.1: 8 KB before, 56 KB after).
  0.37.1 (the user's club-record.bin): game_db also keeps a list of EVERY
  player under contract (100 — youth teams in, loanees in out), which holds
  more of our players and was taken. A squad list has at most 60
  (`MaxCount`); most of ours wins, a smaller list on a tie; the log lists
  every qualifying list ("[save] squad lists in game_db"). Beside the
  contract list sit per-competition player rows: "01 00 01 <u32 n>" then n
  43-byte records "01 <u16> 00 00 <dref> 0f 00 00 00 …" — not read.
  Right after the list sit records of transfers with fees — 05 / 06, the
  player's FM id twice, the other club's row, a kind byte, the fee in £
  (Løvik / Molde £5,168,214 = €6M; Zasano's sale to Maccabi Petah Tikva = row
  707) — but big moves (Querfeld, Scherrer, Duda's sale) aren't there, so they
  may be moves with payments still owed: not read yet.
  0.37.2 (the user confirmed Kumar / Scherrer / Viher are loanees in — the list
  leaves them out): the Tracker's squad is FILLED from the save's list
  (`SaveSquad.Fill`, run on every read): a player of the list with an FM id and a
  name the history gives that id (his matches, profile, former players, the save's
  line-ups) who isn't in the stored squad is added — never one taken out, never one
  away (`Squads.Away`); the app gets it through the squad sync. The records after
  the list are NOT a transfer history: decoded from the 0.37.1 dump they are deals
  with money still owed — 05 (26 bytes: FM id ×2, other club's row, kind, fee £) and
  06 (FM id ×2, club, amount, u16 type, u16 n; some longer, with instalments) —
  Jebara / Lillestrøm, Krupskyi / Kharkiv, Ardraa / Strømsgodset, Kasa → row 6808;
  no date, no direction, most moves missing. Transfers keep coming from FM's
  Transfer History screen.
  0.37.3 (the user: most of "Not played yet" are loaned out, Dasa retired last
  season): a stored squad player missing from the save's list AND with no match
  for us this season (from 1 July of the game date's season) is taken out to
  `former` (`SaveSquad.Fill`, only when 15+ of the list carry an FM id —
  `MinNamedForPrune`); loanees in played, so they stay. The app's
  `/api/saves/:id/squad-members` adds a birth-date alert's players only while no
  squad read is stored, so a player the squad dropped isn't listed again.
  **Shootouts** (0.37.3): fix_man keeps the shootout's kicks as goal rows (the
  user's Kiryat Shmona 1-1 read 6-5). With pens on the record, the last rows by
  the clock (`SaveGoal.Clock`) — scored 0 / 2, missed 3 — are taken from the end
  until each side's goals equal its score, and marked `Shootout` (not `Counts`)
  only when each side's scored kicks then equal its pens (`SaveFixtures.
  MarkShootout`); else every row stays and the match is left alone as before.
  **Next matches from the save** (0.37.3, `Core/Save/SaveSchedule`): fix_man's
  fixtures of our club with no score yet, from the game date for 60 days (8 at
  most), competition from the match frame when FM has set one up, friendlies out,
  the list stopping at the first club with no learnt row name. A fixture already
  stored that day against that club keeps its kick-off / competition / spelling
  (`KeepStored`); stored as a schedule read (`Fixtures.Apply`, its "Next up"
  pop-up), and handed to the app as `{source: "save", matches: [], schedule:
  {gameDate, fixtures}}` (`AppHandoff.PublishSaveSchedule`, no Bridge change) →
  `normalizeSaveSchedule` (src/trackerFixes.ts) → `importScheduleScreen`, the
  season of its game date. `FmSaveSlim --people` (the artifact's
  `people-research.bat`) searches every block, game_db included, for known
  players' FM ids (u32) and zips ±2 KB around each place + the small blocks
  whole (`injury_manager` …) as "<save> - people.zip" for the research.
  **Players' details and their manager** (FM Match Data 0.38.0, `Core/Save/
  SaveDetails`): a match frame's person record carries his birth date (u32 =
  minutes since 1 Jan 0001, right after the FM id); a full record also his
  nation, second nation (FM ids) and height in metres — the three ids right after
  the first birth date are where his NAMES come from, never his nationality. On
  the user's frames 26 of 27 birth dates equal the app's (Yarin Levi: 2005-08-01
  there, 2005-08-15 in the save). Everyone in our matchday squads → `Profiles`
  (`SaveDetails.Apply`); squad players who haven't played get a birth date from
  game_db only when every known one checked there agrees (`SaveSquad.Births`,
  8+). FILL-ONLY both sides: a birth date or nation that differs stays and is
  LISTED (log, Activity, the plugin screen) — the user's rule. Nation names:
  `SaveNations.Known`, the rest learnt from two profiles that agree; an unnamed
  id is left out. To the app as `{source: "save", matches: [], players}`
  (`AppHandoff.PublishSavePlayers`, no Bridge change) → `src/savePlayers.ts`
  (keep alike with Apply) → `importSavePlayers()` in server.ts: this save's
  players only, nobody added. The opposing manager = the first full person
  record after his side's line-up (`SaveMatchFrames.Managers`); used only once
  `SaveManagers.Check` found him right on the stored reports (3+, 9 in 10),
  filled where empty or `manager_inferred`, and sent with the match
  (`opponent_manager`).
  **Players' details from the save** (FM Match Data 0.37.4, `Core/Save/SavePeople`):
  a person's record in game_db carries, 330–620 bytes before its player part
  (`SaveSquad.PersonAt`), "<u32> 00 <u32 n> <n bytes: full name, UTF-8 — n is 0
  when FM keeps none> <u16 day word> <u16 year> <5 bytes> 00 00 00 03 01 <u16
  nation row> 00×6" (learnt on the user's 2027/28 save: 23 players, every birth
  date equal to the app's; fixtures `fixtures/save/person-{glazer,zemura,lavi}.bin`).
  `SaveSquad.Scan` keeps 2 KB more of each chunk and reads it for the squad list's
  players and our match-frame players (`DetailsBefore`, the nearest such block
  before the head). The nation's NAME isn't there: a row is named from the profiles
  read on FM's screens (`NationNames` — one name among its players, else none).
  `SavePeople.Fill` fills `history.players` FILL-ONLY (birth date, full name,
  nation, FM id; a profile added for a player the history names by that id) and
  `AppHandoff.PublishSavePlayers` hands `{source: "save", matches: [], players:
  [{fmId, birthDate, fullName, nation}]}` to the app (no Bridge change) →
  `normalizeSavePlayers` / `savePlayerFill` (src/trackerFixes.ts): the players row
  with that FM id (or alias; two rows → none) gets only what it lacks, and the
  missing-birth-date alert is swept (inbox kind `player_profile`, "Players' details
  from the save"). Positions aren't read (no fixed place found).
  The Dashboard's next-match card (0.37.4) draws its faint pitch by colour alpha,
  not element opacity — in FM an opacity layer in the clipped, rounded card hid
  everything after it (the card showed only its heading).
  **Cups from the save** (FM Match Data 0.38.0, `Core/Save/SaveCups`): fix_man gives
  every fixture of the game world a STAGE — a u16 in the 12 bytes before its head ("1f
  <stage> 00 00 <ground> …", `SaveFixture.Stage` / `SaveFixtures.StageAt`; the user's
  State Cup 0x17c8 … 0x17cd round by round, the league's season one id, each Toto Cup
  group its own). `SaveFixtures.Between` reads the season's fixtures of every club; a stage
  is named by its match frames (`SaveLeague.Heads`), else by our stored match that day;
  only domestic cups and UEFA competitions. A stage where each club meets one opponent is
  knockout — stages of one competition within 3 days are one round, a stage repeating the
  last one's pairs within 3 weeks is its second leg; a domestic round keyed by its ties
  (`CupRoundKey`), a UEFA one Feb–June only, both legs required, named by its ties
  (`UefaStage`). Any other cup stage is groups: each set of clubs that play one another,
  its table counted, labelled as a stored group with the same clubs, else "Group A" …
  A round / group with a club not named yet ("club #N") or whose tie of ours isn't our
  stored score is skipped (logged "[save] cups from the save: …"). Stored through
  `Standings.ApplyKnockout` / `ApplyTable` like screen reads (`Data.ApplySaveCups`) and
  handed to the app: `AppHandoff.PublishSaveCup` → `{source: "save", matches: [], cup:
  {date, round | group}}` (no Bridge change) → `normalizeSaveCup` (src/trackerFixes.ts)
  → `importKnockoutScreen` / `importTableScreen`, the season of its game date. Fixture
  test: `SaveCupsTests`. Unverified on a full save: whether every club's cup fixtures sit
  in fix_man (the test slice holds ours and a few others').
  0.39.0 (`Core/Save/SaveCupsStore`): they are stored beside what the screens gave — a
  round or table that says less than the stored one is left alone and not sent (an older
  save), a stored spelling, order (FM's tie-breaks aren't in the save) and group name
  stay, a guessed group letter never lands on another group, and a group screen replaces
  the same clubs under another letter (here and in `importCupGroupTable`). Our European
  league phase is a table too (`LeaguePhases`), sent as `table`.
  **League top scorers from the save** (FM Match Data 0.38.1, `Core/Save/SaveScorers`):
  the league's fixtures (those with a match frame of our league — `SaveMatchFrames.
  OfCompetition` — plus the rest of their stages) give every goal row (scorer / assister
  drefs, side, kind); a goal counts for its side's club and its scorer as the frames name
  him (kinds 0 / 2; a scorer on the other side of the line-up = an own goal, never his;
  missed pens / shootout kicks out; a scorer no frame names is counted as "no name").
  Stored as `history.leagueScorers` (one per save + season) and drawn under the league
  table on Tables → League ("<league> — top scorers", top 20, ours highlighted; a
  "tablecard", each man beside his picture — `TableRowView.FaceId` — and his club's crest);
  `AppHandoff.PublishSaveScorers` → `{source: "save", matches: [], scorers: {competition,
  date, games, rows}}` → `normalizeSaveScorers` (src/trackerFixes.ts) → app_config
  `save_league_scorers:<seasonId>`, read by `GET /api/seasons/:id/league-scorers` and drawn
  on Home under the league table (`LeagueScorersCard`, hidden until one arrived).
  Unverified on a full save: whether match_stats_cfg keeps a frame for every league match
  (goals of a match with no frame count as unnamed).
  **Contracts from the save** (FM Match Data 0.40.0, `Core/Save/SaveContracts`): a person's record in
  game_db carries, 550–1050 bytes before its player part, "ff 03 04 00×7 <u16> 00 00 <u32> ff×8 <end: day
  word + year> <start> 02 00 02 00 …" and, 55 bytes past the end date (after "7d 03 00×6"), the weekly wage
  in £ as a u32 — checked on the user's Glazer / Lavi / Zemura against FM's Contract screen (fixtures
  `person-*.bin`; the block whose u16 at +47 past the end date is our club row — a record can carry more; 12017 × 52 × 1.1641 = "€727K p/a"; FM CUTS the shown wage to three figures, "€1.45M" for
  1,455,217 — `SaveContracts.WageText`). Read beside the players' details (`SavePersonDetails.Contract`);
  `SavePeople.Fill` writes `ContractEnd` ("31/5/2029", as FM's screen), `Wage` and the new `ContractStart`
  over older values (the game's own current state), shown on the Tracker's player page. To the app:
  `AppHandoff.PublishSaveContracts` → `{source: "save", matches: [], contracts: {date, rows: [{fmId, start,
  end, weeklyPounds, wage}]}}` (no Bridge change) → `normalizeSaveContracts` (`src/saveContracts.ts`) →
  app_config `save_contracts:<saveId>`; the profile (`/api/players/:name/seasons?saveId=`) carries
  `contract` (by FM id or alias, `playerContract()`), drawn as a chip ("Contract to 31 May 2029 · €1.45M
  p/a", red in its last six months). A renewal (a later end) or a contract entering its last six months is
  pushed, category `contract` (`contractChanges` / `contractMessages`; never on the first read).
  Cups (0.40.0): knockout stages of one competition with no club in common within two weeks are one round
  (the Toto Cup's semi-finals, a stage each days apart, were both stored as "the final"), a domestic cup
  has one final (only the last one-tie round), and a domestic cup counts only when the club plays in it
  (the log listed every country's cup).
  **Every club's crest from the save** (FM Match Data 0.41.0, `Core/Save/SaveClubIds`): FM binds a club's
  id on screen only for ours and the next opponent, and logo packs name crests by id, so most clubs (a
  UEFA table's) had none. `play_fixture_manager` keeps each ground with its clubs — "<name> 03 02 <u32 row>
  02 <u32 FM id> <tag> 00 01 …" (the user's 2027/28 save: 1,180 clubs; every known pair agrees — Maccabi
  Haifa 893 = 1093, Rennes 733 = 884, PSV 840 = 1028, Bournemouth 471 = 600 — and ids climb with rows).
  Every read of the save keeps the table (`history.clubRowIds`, "FM27|893" → id; `Data.ApplySaveClubIds`,
  logged "[save] club ids from the save: …"), and `Data.IdOf` takes a club's id from it by the row its
  screen link gave (`history.clubRows`) when FM named none — the Tracker's rows and the crests the Bridge
  uploads to the app (`Data.CrestFile`) alike.
  In the user's current save that block held only 34 clubs (the research save: 1,180) — it keeps only the
  grounds of fixtures FM has set up. 0.41.1 reads every team of the world database instead
  (`SaveClubIds.FromGameDb`, from the user's "- clubs.zip" made by `clubs-research.bat` = FmSaveSlim
  `--name=clubs --people=<club ids>`): game_db keeps each team as "64 ff 24 <u32 club> <name> <short name>
  <u32 row> <u32 FM id> <u32 FM id> 0a 00", each name "u32 length, text, one byte" (empty for a first
  team; "FC Džiugas B" for a B team) — CSKA Sofia 14720 = 22069955, Riga 19256 = 47053664, Bnei Sakhnin
  10212 = 7860421, rows climbing in file order.
  **Every club's name from the save** (FM Match Data 0.42.0, `SaveClubIds.ScanGameDb`, same pass as the
  team records): a club record in game_db STARTS with "<u32 len> name <u32 len> short name" and ENDS with
  "<u32 club> <FM id> <FM id> 00 …" — the next record's names 35 bytes after the first id ("Riga FC" / "Riga"
  … 47053664, then "FK Panevėžys"), so each names block found there starts a club and the next gives its
  id; first team row → id → name (`SaveClubTable.NameOf`). Read FIRST in `SaveReader.Read`, so every
  "club #N" (next matches, cup rounds, the league table, scorers) takes the save's name when the history
  has none of its own; kept as `history.clubRowNames` ("FM27|row" → name, `RowNames` falls back to it) and
  a club no screen linked gets its crest by that name (`Data.SaveNameRows`, a name two rows share left
  out). The road map of what else the save gives is `plugin/FMMatchData/SAVE_ROADMAP.md`.
  0.42.1: a club's row / id was sometimes learnt under its name with FM's link code still in front
  (the log's "baaaacax… psv"), so that club never found its crest. `ClubKey.Of` drops a leading
  "BAAAA…" code, `LearnClubRow` / `LearnClubNamed` take `Bindings.PlainName`, and such stored keys
  are forgotten once (repair "link-club-keys", `ClubIdLearning.CleanLinkKeys`).
  **Crests again from FM** (server, no plugin change): the picture upload is fill-only, so a wrong
  crest stayed. The crests page (`/api/team-logos/manage`) has "From FM" per club and "Take every
  crest again from FM" (`POST /api/team-logos/from-fm { teams | all }`, DELETE cancels); the names
  wait in app_config `crest_replace_requests` (3 days at most, `src/crestReplace.ts`),
  `/api/plugin/image-targets` lists them (+ `replace`) and `/api/plugin/images` overwrites those —
  each leaves the list once its crest came in.
  **The UEFA league phase from the save** (FM Match Data 0.42.2): only FM's table screen stored it, so the
  Europa League table changed only when the user opened it. `SaveCups.LeaguePhase` builds it from every read
  of the save: the UEFA competition's fixtures of September–January (every matchday's stage), 24+ clubs, ours
  among them, every club named, our own games our stored scores (else a note in "[save] cups from the save").
  Stored through `SaveCupsStore.Table` (never over a newer table) like a screen read and handed to the app as a save table
  (`AppHandoff.PublishSaveTable` → `normalizeSaveTable` → `importTableScreen`'s UEFA path; no Bridge or server
  change). Ties are ordered points → GD → GF → name (FM's later tie-breaks aren't in the save).
- **Two-way sync with the app** (Bridge 0.14.0 / FM Match Data 0.30.0): the
  two stores were fed by separate reads, so the in-game Tracker held much the
  app never got (and the other way round). Every `[Sync] Minutes` (5; 0 = off)
  the Bridge (`AppSyncFetch.cs`) fetches `GET /api/plugin/export` — the same
  import.json body as `/api/offline-export` (`buildOfflineExport()` in
  server.ts, now with `appId`, `managerInferred`, a save's `closed`), ETag
  over all but `exportedAt`, so an unchanged app answers 304 and the last copy
  is compared again — into AppDomain `FMPlugins.AppExport.v1` (a queue FMD
  makes at load; FMD's "Sync now" ticks `FMPlugins.AppSyncNow.v1`). FMD's
  `AppSyncRunner` (background thread, never during a match, `[Sync]
  WithTheApp`) runs the pure `Core/Sync/AppSync`: matches pair by id, else by
  FM version + day + score + club (`ClubKey.Same` / `LooselySameClub`), each
  app match once, ambiguous → none; saves map by key, else by the pairs, else
  the one open app save of that club + version. Into the history, fill-only:
  `MatchMerge.FillFrom` on pairs, the app's unpaired matches (never one in
  `history.deleted`, never a second on a stored day), profiles, tables, trees,
  Hall of Fame. To the app: each match whose app copy lacks something
  (`AppSync.Missing` — ratings, minutes, players, FM stats, goals, assists,
  their scorers / ratings, team stats, manager unless inferred, ground, crowd,
  POTM, weather, ET / pens) or that the app lacks entirely (its save mapped,
  a competition named; never a friendly), as the stored record
  (`AppSync.Wire`, MatchDto fields + extras, `app_match_id` / `fm_match_id`),
  one per batch `{source: "tracker", appSaveId}` through
  `FMPlugins.SaveMatches.v1`; fingerprints in `history.appSync.sent`, so a
  match goes again only when it changes. A match that came FROM the app
  (`source: "app"`) and is gone there was deleted there: never sent back,
  listed under "Stays here". Server: `resolvePluginTarget` takes
  `appSaveId`; `processPluginMatches` with `source === 'tracker'` enriches
  `app_match_id` directly (`FoundBy` 'app_match_id'), else
  findExistingMatch → `placeSaveMatch`, a new match goes to its date's season
  (`seasonForDate`; none → skipped), no break-change fix, no match-day pushes —
  ONE push per sync (`queueTrackerSyncPush`, 30 s quiet / 3 min, pure
  `trackerSyncMessage` — only "Synced with the in-game Tracker · New data was uploaded", the user's wording choice); the plugin screen labels it "From the in-game Tracker
  (sync)". Tracker Data → Sync with the app (`TrackerSync.cs`) shows the last
  report (`history.appSync.last`). Not synced yet: squads, transfers,
  injuries, tracker edits / merges / deletes.
  First run in the user's game: 717 of 718 paired. Two server fixes from it:
  an unpaired incoming player whose row (by FM id, else name) is already on
  the match is paired with it, never inserted again (`enrichExistingMatch` —
  a duplicate `match_player_stats` key failed the whole batch with a 500);
  and a plugin match FM named no date is never created (the upload
  pipeline's fallback stored it on the REAL date — Ironi Tiberias 4-2 on
  3 Dec beside the 12 Dec one): it finds the one match of that club + score
  (`findExistingMatch`), else is skipped "FM named no date".
  A batch that threw half-way (that 500) stayed `received` in `plugin_inbox`,
  so every retry was answered "received" and FM Match Data, having marked it
  sent, never sent it again ("App lacks 1"). Now a throw marks the row
  `failed`, a row still `received` 2+ minutes on is run again
  (`stuckInboxRow`), and FM Match Data 0.30.1 sends a record the app still
  lacks again when the app's export has changed since (`AppSync.SendAgain`,
  `history.appSync.tries` = "tries|exportedAt", `MaxTries` 3; a 304 never
  resends; a fingerprint from 0.30.0 gets one more try).
  0.30.2 (Ramat Gan still "a player, FM stats for 1", the server answering
  "0 saved"): `AppSync.Missing` judges as the app does — a name found once on
  each side is one man whatever the FM ids (`SameNameOnce` = the server's
  `pairSameNameLeftovers`), and only numbers the app keeps count
  (`AppTakesStat` = `sanitizePlayerStats`' KEY_RE / finite / ≤1e6). The app's
  per-player cap rose from 80 to 300 keys (`MAX_KEYS`, = `AppStatKeysMax`):
  six Player Stats tabs carry more than 80, so the rest was dropped forever.
  0.30.3 / Bridge 0.14.1 (the user: "Sync now" showed nothing, only the log
  did): the press is kept (`history.appSync.requestedAt`) and the Sync page
  reads "Syncing… (asked at …)" until a sync answers it, then "No answer yet"
  after 90 s (`TrackerBuilder.SyncPending`); a Refresh button
  (`appsync.refresh`) redraws the page, times show seconds, and an asked
  sync that found nothing pops up "Nothing new — N paired, the app lacks M".
  The Bridge's log line counts matches the app already had
  ("1 already there (empty fields filled)") — "0 saved" counted new ones only.
  0.30.4 (the live inbox: every resend of Ramat Gan answered "done" in 3
  queries): a resend keeps its `eventId` ("tracker-<fingerprint>"), and
  `/matches` answered a done row from its stored outcome, so no server fix
  ever reached a record sent before. A `source: "tracker"` batch whose row is
  `done` now runs again (fill-only); `AppSync.FingerprintVersion` ("tracker|2|")
  gives each record the app still lacks a new fingerprint, so it goes once more
  with fresh tries.
  Server (the Ramat Gan record still "App lacks 1" after that): the Tracker
  held Saba twice ("Saba" with his FM id and numbers, "Sabia" with only his
  full name), `applySaveNames` renamed "Sabia" to "Saba", and the empty copy
  replaced the real one in every name-keyed map. `mergeSameNamePlayers`
  (`src/pluginApi.ts`, after every rename and once more in
  `processPluginMatches`) keeps one row per name — the one with the FM id /
  numbers first, the rest filling what it lacks.
  0.30.5: the Tracker folds such a twin itself at load (`DataFixes.
  ShadowRows` / `FoldShadowRows`: in one match, a row with no FM id and no
  numbers whose full name is another row's — that row having an FM id, the
  same rating — is merged through `MergePlayers`, every save, alias kept;
  never a name with an FM id of its own anywhere, nor a "not the same" pair).
  0.30.6 / server (Tiago Morais, Ironi Tiberias 4-2: 45' stored, 32' in the
  save): a player who left with NOBODY coming on (hurt, every change made)
  kept the recorder's full half — it counts substitutions only. The save's
  off minute and minutes win when the stored row has no off minute, no red,
  the same on minute and more minutes (`BreakChanges.Fix(…, saveMinutes)`,
  `breakChangeFix` with `save.minutes_played`). The save wire's fingerprint
  is "3|", so every save match goes to the app once more.
- **The sync's coordinator** (`Core/Sync/SyncCoordinator`, no version bump —
  same DLL, same wire): `Data.SyncWithApp` only presents its `SyncOutcome`.
  `Data` still owns the history and its lock (`LocalHistory` =
  `ILocalHistory` over `Gate`); the coordinator merges under it
  (`AppSync.Run`), then hands to the Bridge (`IBridgeOutbox` =
  `AppHandoff.Outbox`, batches made by `TrackerEnvelopes`) and writes
  history.json OUTSIDE it. What keeps that safe: one sync at a time; what
  goes out is marked sent in the locked step that picked it and unmarked if
  the Bridge didn't take it; every write (`Data.Persist` too) goes through
  the one `HistoryFile` — snapshots numbered under the lock, an older one
  never written over a newer. The outcome keeps apart `LocalSave` (saved /
  failed / not needed), `BridgeHandoff` per kind (handed / no Bridge /
  failed) and the fixes the app's export confirms; `SyncText` words them —
  "handed to FMTrackerBridge", never "sent to the app" (the queue is in
  memory and answers nothing). `SyncReport.HandoffFailed` /
  `LocalSaveError` are `[JsonIgnore]` (this run only). The window's save
  scoping (picked save → the one played → the latest open one; the picker)
  is `Core/Tracker/TrackerScope`, `Data.BuildTracker` only says where the
  game is. Tests: `SyncCoordinatorTests`, `TrackerScopeTests`.
- **The Tracker's fixes reach the app** (FM Match Data 0.32.0, no Bridge
  change): a merge, a match edit (only the fields that changed) / delete, a
  Hall of Fame save / delete and a player's details are recorded by
  `TrackerActions.Run` in `history.appFixes` (pure `Core/Sync/
  TrackerFixes`: an unsent edit of the same thing folds into one fix, a
  restore cancels an unsent delete or sends the match back whole —
  `Restored`). `AppSync.Run` hands the due ones (`Due`: ≤5 tries, never
  twice against one export) as `{source: "tracker", appSaveId, matches: [],
  fixes}` through `FMPlugins.SaveMatches.v1`; `/api/plugin/matches` sends
  such a batch to `applyTrackerFixes()` (server.ts; pure
  `src/trackerFixes.ts`: `normalizeTrackerFix`, `findFixMatch` — app id,
  FM id, else day + score + club loosely, never a guess), each fix once
  (`tracker_fixes`; a resend answers the stored outcome; inbox kind
  `tracker_fixes`). `/api/plugin/export`'s `fixes` lists them, and
  `TrackerFixes.Acknowledge` drops them from the outbox — a Hall of Fame
  entry made in the Tracker takes the app's id (`appRef` "app-hof-N";
  later saves / deletes find it by `tracker_ref`). Deleted entries are
  never taken back (`HofGone`), and an app match still carrying a merged
  name is folded on arrival (`ApplyAliases`). "Not the same" isn't sent.
  **Squads** (FM Match Data 0.33.0): each save's squad here (`history.
  squads`, reads merged) goes when its fingerprint changes (`AppSync.
  SquadWire`, `history.appSync.squadsSent`) as `{source: "tracker",
  appSaveId, matches: [], squad}`; `/api/plugin/matches` runs it through
  `normalizeTrackerSquad` → `importSquadScreen` (same checks and pushes as
  a squad read; inbox kind `squad`, "Squad from the in-game Tracker"). The
  export's `squads` (`exportSquads`, from `plugin_squad:<saveId>`) gives a
  save with no squad in the Tracker the app's, never over its own.
- **FM 27.2.1** (Bridge 0.14.2 / FM Match Data 0.33.2): Team Selection no
  longer binds `Human/Team/NextMatchOpponent/*` at the tree's root, so both
  pre-match panels had no opponent and `/api/plugin/pre-match` answered 400.
  Both now search the whole tree for it (every 10 s at most, the path logged
  once), FM Match Data then takes the stored next fixture
  (`Data.NextFixture`), and the server answers a request without an opponent
  with the season's next `upcoming_fixtures` row. The whistle recorder named
  the competition from that screen too, and AppSync never sends a match
  without one: it now falls back to that day's stored fixture
  (`Fixtures.CompetitionOn`). The Bridge keeps the match waiting for its
  report in `BepInEx/FMTrackerBridge/pending-match.json` and sends it at the
  next start (`ScreenCapture.SendLeftOver`) — closing FM before the report
  used to lose it.
  Bridge 0.14.3 / FM Match Data 0.33.3: 27.2.1 also moved the report card's
  score and date one level down, `./<card>/2/SpeakToVariables7/
  BindingVariables5/8/Fixture/{Result,FixtureDate}` (was `./<card>/Fixture/…`),
  so no report was read — not by INS, not after the whistle. Both forms are
  taken: `SCREEN_LINE_FILTER` + both C# copies, `parseMatchReport` /
  `MatchReport.RxCardFixture`, and the whistle watchers' `ReportResult`
  (fixture `fm27-report-state-cup-beer-sheva`: both formation tiles rated).
  Bridge 0.14.4 / FM Match Data 0.33.4 (the user's INS dumps, fixtures
  `fm27-2721-*`): a table / cup round card names its competition one level
  deeper, `…/SpeakToVariables5/BindingVariables5/4/<n>/0/6/comp/Name` (the
  card-comp regexes take up to four levels between); the Player Stats screen
  now has the report card bound under it, so `parseScreen` / `ReadMatch` read
  it BESIDE the report (when the report's rows carry no stats) instead of
  dropping it; and the home screen's schedule tile is gone — the week
  calendar (`<Day><n>/EventsList<n>/day/Date`, `<Day><n>/day/HasDayPassed`,
  `…/items<n>/<k>/Event/{EventType 1001 = match, MatchVenueShort,
  TeamOpponent/AbbreviatedName (tooltip = club), Competition/ShortName}`) is
  read by `parseSchedule` / `ScheduleParser` (no result, no kick-off).
- FM27's State Cup "Gvia HaMedina Winner" is the State Cup (`COMPETITION_NAME_MAP`, folded at boot by
  `relabelFmCompetitionNames`; FM Match Data 0.40.1 carries the alias).
- **One competition, one spelling** (FM Match Data 0.33.5): a name that
  differs from a known one only in case / accents / punctuation ("Ligat
  ha'Al") is filed under the app's (`canonicalCompetition`,
  `src/competitionNames.ts` — an alias, else the ONE known name with that
  `competitionKey`; C# `Competitions.Key` over `competitions.json`'s
  `known`). `normalizeCompetition` in server.ts uses it at every write and
  `unifyCompetitionSpellings()` refiles stored rows at boot; the Tracker
  re-normalises every match at load and each match the sync adds — its
  Season review listed "Ligat ha'Al · 1 match" beside the league.
- **Friendlies are left out** (FM Match Data 0.34.10): the app keeps only
  competitive matches. FM Match Data records no friendly at the whistle
  (Team Selection's `game/GameCurrentManagerClubTeam/NextMatchCompetition/
  IsFriendly`, the competition or its type — `Competitions.IsFriendly`) and
  never stores, scrolls or clicks through a friendly's report (fixture
  `fm27-2721-report-friendly-reineh`: `comp/Name` = "Friendly"); the server
  drops them too (`isFriendlyCompetition`, `src/competitionNames.ts`, in
  `processPluginMatches` and `importReportScreen`). After the whistle the
  report's scroll and click-through wait for the report's OWN screen
  (`ScreenClicks.ReportOnScreen`: a side tile, "View Stats", the Player
  Stats tabs) — the post-match team talk shows the score first, and a read
  there spent the once-per-report sweep / clicks, so the report had to be
  opened twice.
- **A club played today keeps its own crest** (FM Match Data 0.34.11): after
  the whistle FM's next opponent is the NEXT club while today's fixture
  still reads as upcoming, so Riga FC was paired with Bnei Reineh's id (and
  crest, uploaded to the app). `ClubIdLearning.NextOpponent` skips fixtures
  the save has a match on; `ForgetSlippedIds` (repair "slipped-club-ids")
  forgets an id whose next club never got one.
- **The Tracker's roster and player page** (FM Match Data 0.34.12, drawing
  only): Squad → Players is a roster table with "Out injured" / "Not played
  yet" cards (`Block.Slot` "roster" / "injured" / "idle", `Block.Source`
  = where the rows come from; Min is dropped when the window is too narrow
  for every column), and the `player:` page has its own layout
  (`TrackerWindow.Profile`, slots "performance" — the whole save's numbers —
  "seasons", "last", "about", "stats", "transfers", "injuries", "edit").
  A player opened from the roster remembers it like the Matches list
  (`ListOrigin`, `RosterRow`): Back — also after a report opened from his
  page — shows the same row. Checked offline only, not inside FM.
- **The Tracker's Tables cards** (drawing only, not released): every view
  of the Tables tab draws `TrackerWindow.TablesPage` — a page
  head (`PageHead`, to be reused by later tabs), each table a card
  (`Block.Slot` "tablecard": Title = competition · group, Source = "after
  9 games · read 12 Nov 14:22"; `TableBlock` itself unchanged, drawn by the
  shared `TableRows`), "path" (our place per read), "tablemissing" (no
  table: the competition and the FM screen to open) and "readlist" (what
  was read this season; missing = a table the save holds from another
  season only). Knockouts: a card per competition ("tree": our cup run,
  "4 rounds read · 1 to play" counted from its ties) with its rounds inside
  ("treeround", latest first; `TieLine`'s words unchanged, `Line.Us` = the
  accent rail on our tie), and "treelist" — every tree of the season, words
  only. Not read there = a cup / UEFA competition our club plays in this
  season (match, fixture, table) or a domestic cup of another season
  (`TreesNotRead`). Checked offline only.
- **The Tracker's Stats cards** (drawing only, not released): Stats →
  every section draws `TrackerWindow.StatsPage`. Match analysis / Playing style: the season's figures in one row
  (`KeyTiles`, slot "keytiles" — xG / possession only from matches with
  FM's team stats, "—" with none), then cards in slots "statmain" /
  "statside", each saying the matches behind it (`Block.Source`, caption
  `Block.Note`). "When the goals come" is bars, every band kept; the
  per-game averages are a `split` block (`SplitBar`: us, them, our share —
  null when theirs is unknown or both are zero). `Columns` is the shared
  two-column layout of the Tables and Stats cards. Players ·
  Goals / Form and Lineup & partnerships use the same page and slots, with
  their columns, sorts and rules as they were: a table card sheds Min first
  when narrow (`TableRows` `width`, the roster's rule), `TableRowView.Ratings`
  draws as chips with the number printed (`RatingChips` — green from 7.5, dull
  under 6.7, two lines when narrow), and the bars of players wrap long names
  and open the player (`BarsCard` `names`). **Every name beside its picture**
  (the user's rule, for later stages too): a player's name in a card stands
  after his picture and flag (`PlayerMark` — his initials when the PC has no
  picture, no flag until his nation is known), a club's after its crest, else
  its colour dot. A row naming someone other than what it opens carries them as
  `Named` (`Bar.Players` — a partnership's two, `Line.Clubs` — a tie's home and
  away, `Line.SubClubs`), drawn by `NamedRow`; `Flags.Apply` covers bars.
  League analysis / Projections read FM's league table only and say so
  (`FromTable` in each card's head); "Around us" = two places either way with
  each club's points against ours, "Games left" = Projections' double
  round-robin (`SeasonGames`). Slot "statwide" = a card across the page (the
  league, projection and stadium tables, hat-tricks). A table card too narrow
  for its numbers closes their columns up before the name gives way.
  A run's row (Streaks & records, both cards) opens the matches it counts —
  `run:season/<kind>/<longest|now>` → `RunPage`, a "runlist" block drawn by
  the All matches rows (`MatchRows`), oldest first; Back from a report opened
  there shows the same row (`_runOrigin`).
  Checked offline only.
- **The Tracker's Records cards** (drawing only, not released): the Records
  tab draws `TrackerWindow.RecordsPage`; its numbers are the whole save's, so
  the pill says `TrackerPage.Scope` ("Whole save · 3 seasons"), not the
  selected season — except the Hall of Fame, which is the CLUB's across every
  save. Slots: recordtiles, recordadd, recordmain / recordside, recordlist
  (three to a row), recordcard (two), recordwide. The season still being
  played reads "2026/27 · so far" (`SeasonLabel`, from the game date — a save
  other than the one being played has none, and its caption says so). What the
  save can't say yet is named in a note or a caption, never an empty row or a
  zero. A run opens its matches (`run:save/<kind>/longest`). Season against
  season is `SeasonGridCard`: its numbers never give way — narrow, the season
  and the top scorer share a line over them. Checked offline only.
- **The Tracker's All saves cards** (drawing only, not released): All saves →
  Career / Players / Nations, and what they open across saves (`allplayer:`,
  `nation:`, `careerplayers:`), draw `TrackerWindow.CareerPage` (`_career` =
  any block with a "career…" slot). Every card's head says "every save" or its
  own scope; the pill is `TrackerPage.Scope` ("Every save · 2 saves" = the
  saves with a match). `TrackerScope` hands the builder the save being played
  and its game date (`Ctx.Playing` / `PlayingDay`) whichever save is shown:
  its row is marked "now playing" (`Line.Badge`), a closed one "closed", and
  Trophies (each save by Records → Career's own rule, `Trophies(Ctx)`) leaves
  the season being played out — "—" when no save has a table or cup read. The
  scorers stand on Career, all four leaderboards on Players. A country's top
  players are `Line.SubPlayers`, a save's bar carries `Bar.Club`. `MapEl`
  draws the map as wide as its card. Checked offline only.
- **The Tracker's Data cards** (drawing only, not released): every Data section,
  and the page a merge opens (`mergeinto:`), draw `TrackerWindow.DataPage`
  (`_data` = any block with a "data…" slot).
  The sync's state is one row: the sentence, a word beside it (`Line.Badge` —
  Syncing / No answer / Synced / Not handed over / Not saved here / Not synced)
  and its two buttons. The tiles count EVERY save and name the sync they come
  from (`Block.Note`), the match lists are the shown save's. Only the last sync
  is kept, so there is no history card. In Saves, "now playing" is the save FM
  plays (`Ctx.Playing`), not the one picked in the header. Buttons go under
  their words below 640 px. The Nations map's caption says it counts second
  passports too, the lists first ones only. In Missing data the FM screens are
  words only (`Line.WrapValue`: they wrap, and go under the row when narrow).
  Check names draws a pair as `Line.Players` — each name with his picture, its
  three buttons always on a line of their own, 10 px apart. Activity entries are
  plain text: a picture stands only where one names exactly one known player, or
  one other club (`OnlyName`). Remembered names hold in every save, and say so.
  An empty section says what that means and how a row gets there. Checked offline
  only.
- **The Tracker's remaining views and its states** (FM Match Data 0.41.0, drawing
  only): By month, By nation, Transfers, Season review and Achievements draw
  `TrackerWindow.SecondPage` (`_second` = any block with a "second…" slot, or a
  tab page that is only a state). By month is one card of "month" blocks — the
  month with its own record ("4 matches · 3W 1D · 9–3", zeros left out), then its
  matches, oldest first as before; Back from a report shows the same row. Runs in
  Season review / Achievements open their matches.
  **A note standing in for missing data is a state** (`Block.State`, made with
  `Block.Empty_` / `Filtered_` / `Failed_`): four causes, each its own mark —
  "empty" (nothing recorded or read yet), "filter" (nothing fits the filter or
  search), "waiting" (on the app), "failed" (a read or write). `Note` = the cause,
  `Fill` = what fills it; an FM screen is named there in words, never as a button,
  and only an action the plugin already has goes in `Actions` (under the words,
  `StateBody`). A new view uses these, never an empty table, a bare heading or a
  0 / 0–0 for something that wasn't played
  (`EveryEmptyViewSaysWhyAndNeverDrawsAnEmptyBlock` checks every section).
  Checked offline only.
  0.42.0: the opened pages (player, match, club, manager, stadium, save, save match) draw a
  crest — else the club's colour dot — beside every club they name: `Line.Clubs` / `SubClubs`,
  `Line.ValueClub` (before the value: "Signed from", whose goal), `Column.Club`,
  `TrackerPage.SubClubs` (a manager's clubs) and `HeadClub` (whose crest heads the page).
  Every amount the Tracker shows is in €: Transfers' Spent / Received / Net add up the amounts
  its rows show (`Squads.ShownFee`), never the £ FM holds.
  0.43.0 (drawing only, checked offline only): the opened club, manager, stadium, save and
  save-match pages draw `TrackerWindow.OpenedPage` (`_page` = any block with an "open…" slot):
  each record under its own heading and scope, then cards. Meetings / Matches here are the player
  page's Last matches card; a save match has the report's score board and team numbers
  (`ScoreBoard`, `TeamNumbers`, shared with `Report`). `Named.NotOurs` = another club's player:
  never looked up among ours (a namesake would lend him his face and flag), drawn by his
  initials. 0.44.0: the Hall of Fame entry's form is drawn there too (`TrackerPage.HeadPlayer` =
  the man it names heads the window), so no page is left in the old look.
- **The Head to Head panel's cards** (FM Match Data 0.38.2, drawing only):
  `HeadToHead.cs` keeps the button, the screen checks and open / close;
  `HeadToHeadView.cs` draws, in the Tracker's plum, one card per
  `PanelSection` of `Core/Panel.cs` in the model's order: this save's meetings,
  form, the real record, the win rates, the forecast, then the players. Every
  card says what it counts (`Source` / `Note`); what isn't known is a sentence
  or "—", never 0. The opponent's last five results are never read — only their
  league row — and the card says so. The header's date comes only from the
  stored fixture against that club, venue and competition (`FixtureOf`), and a
  competition FM named for another opponent isn't shown (`_competitionOf`).
  The forecast names its `Basis`; the real record isn't part of it. Checked
  offline only.
- **Linked club names in the panels** (FM Match Data 0.34.13 / Bridge 0.14.5):
  FM binds `Human/Team/Name` as `\u0001<blob>\u0002<name>\u0001`, and the
  head-to-head panel's title showed the whole blob ("¤BAAAA…=¤MACCABI HAIFA¤
  VS CELTIC") — `StripLink` only knew a blob with no control marks. The name
  is the last part between the marks (`Bindings.PlainName`, the Bridge's
  `MatchPreview.StripLink`).
- **UEFA tables only when we're in them** (FM Match Data 0.34.14): FM's
  Champions League league phase was stored after a qualifier exit (0.23.16
  kept "tables whoever plays in them"). A UEFA league-phase table without
  our club is now skipped like our own league's — `importTableScreen`
  (server.ts), `Standings.ApplyTable`; stored ones are taken out once
  (repair "uefa-foreign", `Standings.DropForeignUefa`). Cup groups (Toto
  Cup) are still kept whole. The Tracker's match page also shows each
  side's shot conversion (goals ÷ shots, `TrackerBuilder.ShotConversion`);
  the app fills `matches.shot_conversion` the same way wherever it is 0
  (`fillShotConversions()` — boot, uploads, plugin batches, edits).
- **Stats → Summary's "Season so far"** (`seasonHero`, `src/v2/lib/statsSections.ts`,
  the user's rule): the record (W-D-L, GD, win %) over EVERY competitive
  match of the season (friendlies out); the points apart — the league's
  (3 / 1 / 0, from its table row when there is one; PPG is the league's)
  and the UEFA competition's LEAGUE PHASE (3 / 1 / 0; `isUefaLeaguePhase` —
  September to January, never knockouts or qualifiers), as a second pill
  ("3 UEL PTS").
  The Tracker's Dashboard does the same (FM Match Data 0.34.16): Played /
  W / D / L / Goals over every competitive match, and a "Points" row —
  the league's and Europe's apart (`TrackerBuilder.SeasonPoints`).
- **Moving matches between seasons** (`POST /api/matches/move { matchIds,
  seasonId }`, same save only; the competitions follow): Matches tab →
  Select → Move, for matches that landed in the old season before the new
  one was opened. Player season stats follow their matches. Transfer
  History moves read before their season existed are kept with no season
  and their FM label ("2027/28"); `POST /api/seasons` links the save's
  ones to the new season by `seasonYearToken`.
- **One INS, both plugins** (Bridge 0.10.8 / FM Match Data 0.22.4): each
  polls the key with `GetAsyncKeyState`, and a remote-desktop tap shows
  only as "pressed since the last call" — a bit the first caller clears,
  so a press reached one plugin and not the other. Whoever sees a press
  writes its tick to `AppDomain` data `FMPlugins.KeyPress.<vk>`; the other
  takes a changed tick as its own press (one trigger per 500 ms). Keep
  the two polling loops (`HotkeyDump.cs`, `ScreenWatcher.Install`) alike.
- **FMKitPicker's kit files** (0.12.0, `plugin/FMKitPicker/KitFiles.cs`, pure,
  tested in `FMMatchData.Tests/KitFileTests.cs`): front pictures are
  `<id>_home.png` or a per-club pack's `<league>\<club>\<id>_home_kit.png`;
  a folder named `3d` anywhere under `kits` holds the 3D textures — same
  names, plus the keeper's `<id>_gk_home_kit.png` … — and is never taken
  for a front picture, even when a file there shares a picture's name.
  0.12.1: a club with textures in such a 3d folder takes its kits from
  the pack ONLY (front pictures `_kit` name first); every other club keeps
  kits\3D / kits\GK / FM27_HEB\kits3d. An older folder holding nothing
  but pack clubs (`KitFiles.ShadowedByPacks`, e.g. kits\3D\Man\Israel\
  Maccabi Haifa) has its config.xml renamed `config.xml.fmkitpicker-off`
  at load, so FM registers the pack's kit3d resources alone; renamed back
  when the pack goes or `[Kits] PreferClubPacks` is false.
  0.12.2: the club's 3D keeper textures are always offered in the picker
  (they used to be dropped as "the same" as FM's keeper colours, so they
  could never be chosen); `KitLook.Texture` says which one. The keeper
  (`GkProbe.TextureFor`) wears the chosen texture, or — Auto / FM's own
  keeper kit — the club's texture in the same colours; his resource name
  comes from the pack's config.xml (`KitImages.PackResources`, pure
  `KitFiles.ConfigRecords` / `ResourceNames`), then `KeeperResources`.
  0.12.3: a 3d folder belongs to the club most of its textures are named
  for (`KitFiles.PickPackTextures`); a texture in its own club's folder
  beats one named for that club in another's (the user's Hapoel Petach
  Tikva folder held 1093_gk_* — Maccabi Haifa's id — and was read first),
  and each such stray is logged as a warning.
  0.12.4: a club keeper kit's shirt in the picker (and line-up) is drawn
  from its 3D texture (`KitLook.TexturePath` → `ShirtArt`, pixels via
  `KitImages.ReadPixels`): the front is the texture's lower middle column
  below the collar ring, the sleeves its top left / right blocks
  (`KitFiles.FabricUv`, pure) — crest and sponsor included, so no crest /
  number is laid on top.
  0.12.5: the texture is read at up to 1536 a side and sampled bilinearly,
  so the front (~450 px of it) is shrunk onto the shirt, never blown up.
  0.12.6 (the user's choice): a club with its own 3D keeper kits is offered
  only those (+ Auto) — FM's colour kits and the drawn alternatives are
  hidden; a remembered choice no longer offered falls back to Auto, and
  Auto with no texture in FM's colours wears the club's first keeper kit.
  0.12.7: the set-aside is OFF by default (`[Kits] SetAsideOlderKits`,
  new key — 0.12.1's `PreferClubPacks` is ignored): the older folders'
  config.xml carried the outfield 3D kits a pack's 3d config may not
  register, so the players came out blank (name + number only); every
  `config.xml.fmkitpicker-off` is renamed back. `KitSwap` never answers
  a kit3d id FM's registry doesn't know (`FmResources.Exists`, shared
  with `GkProbe`), logs the dressing room's kit per club and match, and
  `IndexPacks` warns about pack textures no config.xml record maps.
  0.12.8: the keeper hook (`_CreateKitAndCopyToTextureArray_d__41`)
  never ran in the user's FM27. `GkProbe` now hooks EVERY
  MatchCharacterFactory coroutine with a MatchCharacterSetup property and
  every factory method taking one (dressing the keeper in place),
  writes the factory's API to `gk-probe-api.txt`, and logs which path FM
  used. `KitSwap` logs each licensed lookup (club + kit type) and answers
  a keeper kit type with `GkProbe.KeeperResource`.
  0.12.9: hooking the factory's METHODS crashed FM (AccessViolation in
  `RandomiseCharacter`, which takes the setup by ref — Il2CppInterop's
  trampoline read it as an object). Never hook a method taking an IL2CPP
  struct by ref; only coroutine MoveNexts are hooked now (methods are just
  listed in gk-probe-api.txt). `_RenderPendingKits` keeps its setup in a
  local, so it is dressed at every step; `[keeper]` lines log once a match.
  0.12.10: `__args` on the lookup postfix (0.12.8) made the plugin's own
  `LicensedId` invoke come back empty, so no chosen kit was swapped. It's
  gone; `LicensedId` falls back to `kit3d_<team>_<kit>` and the swap to
  FM's own answer with the wanted kit (`KitSwap.Sibling`), each only when
  FM's registry has it. In the user's FM27 no factory coroutine builds a
  keeper (only `_CreateManager` / `_ApplyArmband` ran) — still open.
  0.12.11 (the user's gk-probe-api.txt): FM27 builds players in bulk —
  `_CreateMatchCharacters_d__37._prepared_5__3` (PreparedCharacter
  objects, `.Setup`) and `_CreateKits_d__43.characters` (Player). `GkProbe.
  ListStep` hooks those coroutines and dresses each keeper's setup ON the
  object (read, Dress, write back) before the kits load; an item type
  without a setup property logs its property names.
  It works: both keepers read `kit3d_<id>_gk_home` in the user's log.
  0.12.12: each match component's `Initialise` gets its OWN MatchSetup
  copy, and only the first was coloured (2D dots, walk-out line-up, team
  talk kept FM's colours) — `KitOverride.Before` now writes the chosen
  kit / keeper colours into every component's setup.
  0.12.13: FM ignores a keeper's `licensedTextureResourceID` (both keepers
  still wore colour kits in 0.12.12). A postfix on `_CreateKits_d__43.
  MoveNext` (when it returns false) CALLS — never hooks — FM's
  `ApplyLicensedKit(texture, KitTextureIndex, _renderTextureDescriptor_5__3,
  number texture)` for each keeper whose setup holds a resource GkProbe set
  (`GetLicensedKitTexture`, else the PNG via `Ui.Texture`).
  0.12.14: with the colours in all 25 component setups, the 2D dots and
  team-talk shirts still showed the home kit — they look a kit up by
  TYPE. `KitOverride.Before` (now taking `__instance`) also sets the
  chosen `kitType` for `UiComponents` (Match2DSimulation,
  FMMatchUIComponent, MatchStateCache, PlayerBillboardsComponent) — never
  the 3D builder; `[Kits] ChosenKitInMatchUi` (default true) turns it off.
  `Set` writes an enum field with `Enum.ToObject`.
  In the user's run the setup turned out SHARED: the one Set on
  FMMatchUIComponent changed every component's kitType (the line-up probe
  read 1 / 2) and FM itself asked for kit3d_<id>_third / _away — outfield
  kits right everywhere 3D. The keeper's ApplyLicensedKit never logged.
  0.12.15: `KitsStepped` logs each CreateKits state once and keeps the
  routine; `KitProbe.OnLineupEnter` calls `GkProbe.PutOnLate()` to try
  again; a keeper skipped says why.
  0.12.16: the Pep Talk's shirts are `FMTacticsShirt`s bound to
  `matchplayer.CurrentKit` (the user's ui-tree), outside any Formation
  panel or the squad bar, so `MatchPainter` skipped them. A screen with a
  title ending in "Talk" makes every unplaced shirt ours.
  0.12.17: FM EMPTIES a keeper's licensedTextureResourceID inside
  CreateKits (the user's log: "reads ''" at the end), so `PutOnKeeperKits`
  finds him by side + shirt number (`GkProbe.ByKeeper`, filled by Dress).
  The 2D match's dots (`FMMatchSimulationWidget` → `circle` + `KitNumber`,
  home squad then away, keepers first) are repainted by `MatchPainter.
  DotsTick` — the split read once per widget from FM's own colours. The
  shirt overlay is sized in percent (a team-talk shirt read 0×0 when
  painted) with the number centred and scaled for small shirts.
  0.12.18 (0.12.17's log: dots painted, keepers found, but "can't put
  on" — FM releases `_numberTextures_5__5` before CreateKits returns
  false): `GkProbe.KeepNumbers` blits each keeper's number into our own
  RenderTexture at every step while it lives, and the final
  ApplyLicensedKit uses that copy.
  0.12.19 (the user's half-time screenshot): FM keeps the match screen's
  formation panels in the tree under the in-match tactics, laid out where
  they were, so shirts in their area got the other side's kit. Panels
  count only when `Ui.Shown` (no display:none / hidden / transparent
  ancestor), a shirt's panel is found by its ancestors first
  (`PanelOf`), and a screen showing "Team Shape" + "Team Instructions"
  paints its unplaced shirts ours. Every painted number goes through
  `MatchPainter.Readable` (the kit's number, then the worn trim, else
  black / white — 3:1 contrast on the worn shirt): Hapoel Ramat-Gan's
  away texture is white, FM's kit red with a white number. A 2D dot's
  `KitNumber` is the circle's cousin (`DotNumber`), never recoloured
  before.
  0.12.20 (the user's 0.12.19 run: every keeper wore his club texture,
  but with no number): the numbers are copied BEFORE each CreateKits step
  too (a prefix — FM renders them between frames), both list entries a
  keeper's number may be at (his character index, his kit slot) are kept,
  and `KeeperNumber` reads each candidate back (`Ink`: the share of a
  64×64 read that differs from its corner) and uses the one with a number
  in it — logged per keeper. And `KitImages.ReportRegistrations` logs, at
  match load, every config.xml record registering the worn
  `kit3d_<id>_<kind>` (Maccabi Haifa's away kit came out without its
  sponsor — likely a second registration).
  0.12.21: a line-up shirt's overlay is brought up to date on every pass
  (number, picture, colour). Since 0.8.6 an `if` slipped in before that
  `else` in `MatchPainter.Overlay` and it ran only when FM's own shirt
  image was missing, so a shirt FM reused for a substitute kept the old
  player's number.
- The DLL is built by `.github/workflows/build-plugin.yml` (artifact).

## Live URLs

The deployed app is **https://fm-tracker.onrender.com** (Render,
auto-deploys from `main`). It runs in Render's **Virginia** region, next to
the Supabase database (`us-east-1`) — a DB round trip is ~3 ms there vs ~58 ms
from the old Oregon service (`football-manager-tracker.onrender.com`,
retired). Compare with `GET /api/keepalive?rtt`. Keep the app and the
database in the same region.

| What | URL |
|---|---|
| The app | https://fm-tracker.onrender.com |
| **Duplicate grounds report** | **https://fm-tracker.onrender.com/api/stadiums/duplicates** |
| **Birth dates report** | **https://fm-tracker.onrender.com/api/players/birth-dates** |
| **Missing match data report** | **https://fm-tracker.onrender.com/api/matches/missing-data** (`?season=all`, `?saveId=`) |
| **Who keeps the server awake** | **https://fm-tracker.onrender.com/api/server/wakes** (`?format=json`) |
| **Unify players across FM versions** | **https://fm-tracker.onrender.com/api/players/unify** (`?newer=FM27&older=FM26`, `?format=json`) |
| **Real-world records editor** | **https://fm-tracker.onrender.com/api/real-h2h** (`?format=json`) |
| **New pictures (faces + crests)** | **https://fm-tracker.onrender.com/api/pictures/recent** (`?days=7`, `?format=json`) |
| **Club crests (upload / replace)** | **https://fm-tracker.onrender.com/api/team-logos/manage** (`?format=json`; page `src/teamLogosPage.ts`, saves through `PUT /api/teams/:team/logo`) |
| **Goal check (top-scorer counts)** | **https://fm-tracker.onrender.com/api/matches/goal-check** (`?season=all`, `?saveId=`, `?format=json`) |

**Render free-plan hours.** The free instance sleeps after 15 minutes
without a request, and the workspace gets 750 awake hours a month. Every
request is tallied by source before anything answers it
(`src/wakeTracker.ts`: plugin / app / live refresh / uptime monitor /
GitHub Actions / bots, in 15-minute slots, each process start logged with
the request that woke it, deploys told apart by `RENDER_GIT_COMMIT`),
kept in `app_config` (`server_wake_log`, 8 days, flushed every minute and
on SIGTERM), and shown at `/api/server/wakes` (`src/wakePage.ts`) — the
"nobody using the app" hours are the ones a monitor alone kept up.

**When the user asks for "the duplicates report", "the stadiums report", or
anything about finding grounds saved under more than one name, give them that
URL directly — don't make them ask for it twice.**

The report opens in a browser as an HTML page and takes the decisions inline
(merge, or "not the same"); the same URL returns JSON to `fetch`, and
`?format=html` / `?format=json` forces either. See **Stadium name
de-duplication** under Key Conventions for how it works.

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | Anthropic API key for Claude AI OCR. |
| `DATABASE_URL` | No | PostgreSQL connection string (e.g. Neon). **When set, the app uses Postgres instead of local SQLite** — shares data across Electron + Render. |
| `DB_PATH` | No | Custom SQLite file path (default `fm_stats.db` in cwd; creates parent dirs). Ignored when `DATABASE_URL` is set. |
| `PORT` | No | HTTP port (default `3000`). |
| `APP_URL` | No | Public URL of the app (OAuth callbacks / self-links; auto-injected on AI Studio / Cloud Run). In `.env.example`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_OAUTH_REDIRECT_URI` | No | Google Drive OAuth for the image picker. Drive features are disabled if unset. |
| `DISABLE_HMR` | No | Set to `true` to disable Vite HMR (cloud environments where file-watching causes flicker). |
| `NODE_ENV` | No | `production` skips the Vite dev middleware. |
| `APP_ROOT` / `ELECTRON_STARTUP_LOG` | No | Leftovers of the retired Electron build (`archive/electron`); unused on Render. |
| `APP_PASSWORD` | No | When set, every `/api/*` call requires a signed session cookie from `POST /api/auth/login`. Leave unset for Electron / local dev. **Set this on Render to lock public traffic out.** |
| `PLUGIN_TOKEN` | No | Bearer token the FM26 plugin sends to `/api/plugin/*`. Required on Render for the plugin to work (the endpoints refuse unauthenticated writes once `APP_PASSWORD` is set). |
| `SESSION_SECRET` | No | Optional override for the cookie-signing secret. Without it the server derives a deterministic secret from `APP_PASSWORD` (sessions survive restarts; rotating the password invalidates them). |

## Security Notes

- **Auth** — `APP_PASSWORD` gates every `/api/*` (signed `fm_session` cookie). See `src/auth.ts`. Disabled when the env var is unset.
- **Rate limits** — `src/rateLimit.ts` exposes a tiny in-memory per-IP limiter. `server.ts` mounts: 240 req/min on `/api`, 8 attempts per 5 min on `/api/auth/login`, 12 req/min on `/api/upload-stats`. `app.set('trust proxy', 1)` is required so `req.ip` is real behind Render's proxy.
- **Payload caps** — `express.json` is capped at 40 MB. `/api/upload-stats` further caps images at 21×5 MB and text at 50 k chars.
- **SQL** — every query uses `?` placeholders. Audited 2026-06: the only `${…}` interpolations into SQL build `?` lists for `IN (…)` clauses or splice hardcoded SQL fragments — no user values are concatenated into SQL strings. Maintain this discipline when adding queries.
- **Error responses** — a fallback Express error handler (bottom of `server.ts`) returns a generic `Server error` body for escaped exceptions; per-route catches still return their own messages.

## Deployment Workflow

When pushing code changes, follow this **fully automated** pipeline:

1. **Write code** on a feature branch
2. **Push** the branch to remote
3. **Create a PR** to `main` using the GitHub MCP tools
4. **Merge the PR immediately** using `mcp__github__merge_pull_request` (squash merge preferred)
5. **Render auto-deploys** from `main` — no manual deploy trigger needed

> **Important**: The user does NOT need to intervene at any step. Create the PR and merge it yourself in the same session. Render's Auto-Deploy (set to "On Commit") handles the rest.

## Common Gotchas

1. **DB calls are async** — the `db-wrapper.ts` layer wraps both SQLite and PostgreSQL behind a promise API, so always `await db.get/all/run/transaction`. (It is *not* raw synchronous `better-sqlite3` — server code `await`s every query.)
2. **Path alias `@/` is root-relative**, not `src/`-relative. An import like `@/src/db` resolves to `<root>/src/db.ts`.
3. **No ORM** — all queries are raw SQL strings. Be careful with column names and escaping.
4. **Schema changes go through migrations** — SQLite adds columns via the idempotent `SQLITE_MIGRATIONS` array in `src/db.ts`; Postgres carries every column in `PG_SCHEMA`. Add a migration entry — don't edit a base `CREATE TABLE`.
5. **V10 is the only app** — the UI lives in `src/v2/` (`AppV2` + `views/` + `components/`). The old single-file `src/App.tsx` monolith (V9) was retired and archived on the `archive/v9` branch; don't re-add a single-file frontend.
6. **`ANTHROPIC_API_KEY` is server-side only** — The key is used only in `server.ts` and is never exposed to the browser bundle via `vite.config.ts`.
