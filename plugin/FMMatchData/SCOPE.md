# FM Match Data — replacing the Render app inside FM

The goal: `plugin/FMMatchData` becomes the whole app, inside Football Manager —
no server, no internet. Data lives on the PC (`Documents\FM Match Data`), the
UI is drawn in FM's own UI Toolkit, and Render is switched off at the end.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | **Capture everything without the server** — the whistle recording, Full-Time Report, Advanced Stats, FM27 Player Stats, league tables / UEFA league phase / cup groups, knockout rounds, squad, Transfer History, the schedule tile (next matches). Read by itself (`AutoReadSchedule`), INS as fallback. | ✅ 0.2.0 – 0.6.0 |
| 2 | **Full local store** — `history.json` holds matches, tables, brackets, squads, transfers, fixtures; the app's data comes across once via `/api/offline-export`. | ✅ (grows with each screen) |
| 3 | **"Tracker" window in FM** — a "Tracker" tab bottom-left + F9; tabs Home / Matches / Squad / Stats / Records, a season picker, a match / player / club opened from any row (`Core/Tracker`, `TrackerWindow.cs`). | 🚧 0.7.0 — first version; the screens kept below are added tab by tab |
| 4 | **Port the calculations** (`src/*.ts` → `Core/*.cs`, each pinned by tests). | |
| 5 | **Data fixes in FM** — confirm similar names, merge players, edit a match. | |
| 6 | **Switch Render off** — a last `/api/offline-export`, then shut it down. | |

## Scope — decided 2026-11-12

Built in FM: everything the app has, **except** the screens below, which are
**not** ported (the user's decision):

| # | Not ported |
|---|---|
| 9 | Compare Saves |
| 11 | Streak matches (the sheet listing a streak's matches) |
| 12 | What If |
| 13 | Adding a match by hand + editing a league-table row (FM gives both) |
| 14 | Clutch |
| 28 | Trophies / Competitions manager (season trophies and competitions are derived from the data: final table position, cup brackets) |

Gone with the server anyway (no in-game equivalent): screenshot OCR uploads,
Google Drive, phone push notifications (in-game pop-ups instead), the login,
the Electron app, the browser HTML reports, Wikipedia / trophy-photo imports,
CSV import / export.

Kept and to be built in FM: the match sheet, Home / Matches / Squad, player
profile + edit, club page, pre-match, league tables, knockout / cup trees,
Dashboard, the plugin screen, Monthly Summary, Goal Partnerships, Transfers,
Hall of Fame editing, Stadiums, Players by nation, the career maps (Player /
Career Universe, Career Atlas), Season Review + season article, Achievements,
Compare Seasons, Rival stats + manager profile, Records, Career Summary,
Stat-per-season charts, and all ten Stats-tab sections (Match Analysis,
Playing Style, Players · Goals, Players · Form, League Analysis, Streaks &
Records, Projections, Lineup & Partnerships, Rivals, Stadiums).
