# CLAUDE.md

This file provides guidance for AI assistants working in this repository.

## Project Overview

**FM Stats Tracker** is a full-stack Football Manager statistics tracking application. It uses Claude AI (Anthropic) to extract match and player stats from Football Manager screenshots via OCR, and stores them in a local SQLite database. The app provides season-level aggregations, player leaderboards, streaks, and visual analytics.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript (ES2022 target), Vite 6, Tailwind CSS 4 |
| Backend | Express 4, Node.js, TypeScript (via tsx) |
| Database | SQLite (better-sqlite3) |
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
│   ├── main.tsx            # React app mount point
│   ├── App.tsx             # Entire frontend application (single large component)
│   ├── db.ts               # SQLite schema init (better-sqlite3)
│   ├── index.css           # Tailwind CSS directives
│   ├── components/ui/
│   │   ├── button.tsx      # Reusable Button component (shadcn-style)
│   │   └── card.tsx        # Reusable Card components (shadcn-style)
│   └── lib/
│       └── utils.ts        # `cn()` helper for merging Tailwind classes
```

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

### Frontend (`src/App.tsx`)

A single large React component (~1,205 lines) with all UI logic:
- React hooks (`useState`, `useEffect`) for all state — no external state management library
- `fetch()` for all API calls
- Views: season list → season stats (matches, players, charts, streaks)
- Modals: season creation, match editing, monthly summary, date-range filter
- Client-side image compression before upload (max 1600×1600, JPEG 80%)

### Database (`src/db.ts`)

SQLite schema with four tables:

```
seasons           (id, name, created_at)
players           (id, name UNIQUE)
matches           (id, season_id, opponent, competition, match_date,
                  goals_for, goals_against, possession, xg, oppda,
                  shot_conversion, created_at)
match_player_stats (id, match_id, player_id, goals, assists)
```

- `better-sqlite3` is **synchronous** — no `await` needed for DB calls
- `match_date` column is added dynamically if absent (migration guard in `db.ts`)
- Foreign keys are not enforced by default in SQLite (keep this in mind when deleting)

## Key Conventions

### TypeScript

- Strict mode is **not** enabled (`strict` is absent in tsconfig, defaulting to `false`). Avoid introducing `any` types unnecessarily.
- Path alias `@/` maps to the **project root** (not `src/`). Use `@/src/...` for src imports.
- All source files use `.tsx`/`.ts` extensions.
- No `noEmit`-bypassing — type check with `npm run lint` before committing.

### Styling

- Tailwind CSS 4 utility classes everywhere — no separate CSS files except `src/index.css` (contains only `@import "tailwindcss"`).
- Use the `cn()` helper from `@/src/lib/utils` when conditionally combining classes.
- Dark mode is implemented inline using Tailwind classes (e.g., `dark:bg-gray-900`).
- The shadcn-style `Button` and `Card` components in `src/components/ui/` are the only reusable component abstractions; prefer extending these before adding new component files.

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

1. **`better-sqlite3` is synchronous** — never wrap its calls in `async/await`. Mixing it with async Express handlers is fine since the sync call blocks only that request.
2. **Path alias `@/` is root-relative**, not `src/`-relative. An import like `@/src/db` resolves to `<root>/src/db.ts`.
3. **No ORM** — all queries are raw SQL strings. Be careful with column names and escaping.
4. **`match_date` migration guard** — `src/db.ts` dynamically adds the column on startup; do not add it to the `CREATE TABLE` statement without removing the guard.
5. **Single-file frontend** — `src/App.tsx` is intentionally a monolithic component. Extract sub-components only when they are clearly reusable (e.g., into `src/components/ui/`).
6. **`ANTHROPIC_API_KEY` is server-side only** — The key is used only in `server.ts` and is never exposed to the browser bundle via `vite.config.ts`.
