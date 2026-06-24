# CLAUDE.md

This file provides guidance for AI assistants working in this repository.

## Project Overview

**FM Stats Tracker** is a full-stack Football Manager statistics tracking application. It uses Claude AI (Anthropic) to extract match and player stats from Football Manager screenshots via OCR, and stores them in a local SQLite database. The app provides season-level aggregations, player leaderboards, streaks, and visual analytics.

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
│   ├── db.ts               # SQLite schema init + migrations (better-sqlite3)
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
```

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
| `start` | `tsx server.ts` | Alias for `dev` (used in production-like environments) |
| `build` | `vite build` | Production bundle to `/dist` |
| `preview` | `vite preview` | Preview production build |
| `lint` | `tsc --noEmit` | TypeScript type check (no test runner yet) |
| `clean` | `rm -rf dist` | Remove build artifacts |

### No Test Suite

There are currently **no automated tests**. `npm run lint` runs TypeScript type checking only. When adding tests, Vitest is the recommended choice (already aligns with the Vite ecosystem).

## Architecture

### Backend (`server.ts`)

Single Express server file handling:
- **Database initialization**: Imports from `src/db.ts`, runs on startup
- **REST API routes** (all prefixed `/api/`):
  - `GET /api/seasons` - List seasons
  - `POST /api/seasons` - Create season
  - `GET /api/seasons/:id/stats` - Full season stats (accepts `?competition=` filter)
  - `DELETE /api/seasons/:id/stats` - Delete all matches for a season/competition
  - `PUT /api/matches/:id` - Update match fields
  - `DELETE /api/matches/:id` - Delete a match
  - `POST /api/upload-stats` - OCR image(s) and/or text via Claude and persist stats
  - `PUT /api/players/:id` - Rename a player
- **Claude OCR pipeline**: Processes base64-encoded images using tool use for structured JSON output
- **Stat calculations**: Win/loss streaks, clean sheet streaks, player scoring/assist streaks
- **Vite dev middleware**: Injected in development for HMR passthrough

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

Tables (the save hierarchy in bold):

```
saves → tenures → seasons → matches → match_player_stats / match_goals
```

- **saves** (id, name, current_tenure_id, is_archived) — a save file
- **tenures** (id, save_id, team_name, team_color[, team_color_2]) — a club spell within a save
- **seasons** (id, name, tenure_id, team_name, league_name, is_ended, league_position, …)
- **matches** (id, season_id, opponent, competition, goals_for/against, match_date, venue, stadium, + ~20 advanced-stat columns: possession, xg, oppda, shots, pass_accuracy, corners, …)
- **match_player_stats** (id, match_id, player_id, goals, assists, rating, yellow/red_cards, position)
- **match_goals** (id, match_id, player_id, minute, is_own_goal, is_penalty, assist_player_id, …)
- **players** (id, name **UNIQUE**, position, shirt_number, birth_date, is_youth, retired, + transfer columns)
- Season config: **season_competitions**, **season_trophies**, **season_league_qualifications**, **team_season_qualifications**, **team_historical_placements**
- League tables: **league_table_snapshots** → **league_table_entries** (uploaded standings)
- Career/meta: **hall_of_fame**, **player_transfers**, **stadiums**, **known_clubs**, **preferences**, **app_config**

Notes:
- `players` is **global** (shared across saves), keyed by unique name.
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
- Use `better-sqlite3` **prepared statements** for any parameterised queries to prevent SQL injection.
- The Claude model to use is currently `claude-sonnet-4-6`. Update only after confirming backward compatibility with the tool input schema.
- Claude calls use tool use (`tool_choice: { type: 'tool', name: 'extract_match_stats' }`) for reliable structured JSON output — keep the `input_schema` in sync with how `server.ts` parses the response.

### Competition Names

The app recognises Hebrew competition names. When working with competition filtering or display logic, handle these values:

- `ליגת העל` (top league)
- `גביע המדינה` (state cup)
- `גביע הטוטו` (toto cup)
- `ליגת האלופות` (Champions League)
- `מוקדמות ליגת האלופות` (CL qualifiers)
- `אלוף האלופים` (Super Cup)

### Image Upload / Stat Entry

- The `POST /api/upload-stats` body accepts `{ seasonId, text?, images? }`. At least one of `text` or `images` is required.
- Frontend compresses images to **≤1600×1600px** at **80% JPEG quality** before sending.
- Up to **4 images** can be submitted per request.
- Images are base64-encoded (data URL format) and included in the `images` array.
- `text` can be used for manual stat input or as additional context alongside images.
- The OCR prompt includes strict instructions against "autocorrecting" fictional player names — Claude must transcribe exactly what it reads.

### Goal Scorer & Assister Recognition (OCR)

When reading match screenshots that show goal events with scorer and assister:

- **Home matches**: the **scorer** is on the **left** side, the **assister** is on the **right** side.
- **Away matches**: the **scorer** is on the **right** side, the **assister** is on the **left** side.

This is critical for correctly attributing goals and assists from Football Manager screenshots.

## Environment Variables

| Variable | Required | In `.env.example` | Description |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | Yes | Anthropic API key for Claude AI OCR |
| `APP_URL` | No | Yes | Public URL of the app (injected automatically in AI Studio / Cloud Run) |
| `DB_PATH` | No | No | Custom path to SQLite file (default: `fm_stats.db` in cwd). Creates parent dirs if needed. |
| `DISABLE_HMR` | No | No | Set to `true` to disable Vite HMR (e.g. in cloud environments where file-watching causes flicker) |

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
