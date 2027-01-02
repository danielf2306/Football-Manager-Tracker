# FM Match Data — the app inside FM, beside the web app

The goal: `plugin/FMMatchData` is the whole app inside Football Manager — no
server, no internet needed. Data lives on the PC (`Documents\FM Match Data`)
and the UI is drawn in FM's own UI Toolkit.

**Decided 2026-11-17: the web app (Render) stays.** The Tracker in FM and the
web app run side by side and are kept in sync — FMTrackerBridge sends what FM
Match Data reads, so a fix or a new screen goes into BOTH. Render is not
switched off.

## Phases

| # | Phase | State |
|---|---|---|
| 1 | **Capture everything without the server** — the whistle recording, Full-Time Report, Advanced Stats, FM27 Player Stats, league tables / UEFA league phase / cup groups, knockout rounds, squad, Transfer History, the schedule tile (next matches). Read by itself (`AutoReadSchedule`), INS as fallback. | ✅ 0.2.0 – 0.6.0 |
| 2 | **Full local store** — `history.json` holds matches, tables, brackets, squads, transfers, fixtures; the app's data comes across once via `/api/offline-export`. | ✅ (grows with each screen) |
| 3 | **"Tracker" window in FM** — a "TRACKER" tab in FM's top bar (beside DoF / Search, 0.9.1) + F9; a save picker (every save, FM26 + FM27, 0.9.2); club colours, crests, competition logos and faces from your graphics packs (0.10.0); tabs Home / Matches / Squad / Stats / Records, each with its sections, a season picker, a match / player / club / manager / stadium opened from any row (`Core/Tracker`, `TrackerWindow.cs`). | 🚧 0.8.0 — see "Built so far" |
| 4 | **Port the calculations** (`src/*.ts` → `Core/*.cs`, each pinned by tests). | |
| 5 | **Data fixes in FM** — a Data tab: names that may be one player (Same / Different), merging any two players, deleted matches (restore), remembered names; editing / deleting a match from its page; the Hall of Fame (Records → Hall of Fame, add / edit / delete); matches that aren't yours never recorded (`Core/DataFixes`, `TrackerData.cs`). | 🚧 0.9.0 — tried in FM 2026-12-05: duplicates (Same / Different), merging, match edit / delete / restore all work (text boxes too); the Hall of Fame not yet tried |
| 6 | ~~Switch Render off~~ — dropped (2026-11-17): the web app stays beside the Tracker. | ✖ |
| 7 | **Sync with the app** — two-way, every few minutes (0.30.0): matches, profiles, tables; the Tracker's fixes (merges, match edits / deletes, Hall of Fame, players' details) since 0.32.0, squads since 0.33.0. Still to come: transfers, injuries; reading + filling from the save by itself on each FM save came in 0.31.0. | 🚧 0.30.0 |
| 8 | **Look like FM** (the user's request, 2026-12-04 — LAST, after the data work): the Tracker window styled as close to FM's own screens as possible — FM's fonts, colours, panel / tab / table / button look, row heights and spacing, header bars, crest and face sizes, hover / selected states; read FM's own UI Toolkit styles (USS classes, fonts, colours on its elements) rather than imitate them by eye. | ⏳ last |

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
Career Universe, Career Atlas), Season Review, Achievements,
Compare Seasons, Rival stats + manager profile, Records, Career Summary,
Stat-per-season charts, and all ten Stats-tab sections (Match Analysis,
Playing Style, Players · Goals, Players · Form, League Analysis, Streaks &
Records, Projections, Lineup & Partnerships, Rivals, Stadiums).

## Built so far (0.8.0)

| Tab | Sections |
|---|---|
| Home | Dashboard (0.17.0: the last match, the season at a glance, per-game numbers, the league around us, runs going now, next matches, scorers / assists / ratings, who is injured) · Season review · Achievements |
| Matches | All matches · By month (the Monthly Summary, with a player of the month) |
| Squad | Players (+ who hasn't played) · By nation (0.17.0) · Transfers |
| Stats | Match analysis · Playing style · Players · Goals · Players · Form · League analysis · Streaks & records · Projections · Lineup & partnerships · Rivals · Stadiums |
| Tables (0.11.0) | League (+ our place through the season) · Cup groups · Europe (UEFA league phase) · Knockouts (every tree, round by round) |
| Records | Records · Compare seasons · Per season (the stat-per-season charts) · Career · Hall of Fame (0.9.0, editable) |
| Data (0.9.0) | Saves (close / reopen / rename — 0.13.0) · Missing data · Activity (0.18.0 — the app's plugin screen) · Check names · Merge players · Deleted matches · Remembered names |
| Squad (0.12.0) | + Out injured (the Medical Centre, read by itself) |
| All saves (0.19.0) | Career (Career Universe: every save added up, each save's record, leaderboards with a player merged across saves, biggest wins, opponents met most) · Players (Player Universe: everyone, with a search box) · Nations (Career Atlas: players per country, each once — a world map with each country painted as in the app — 0.19.2 — then bars and lists) |
| Opened from a row | a match · a player (+ his details, editable — 0.11.0; read from his FM profile + injuries — 0.12.0) · a club (+ the real-world record and every save — 0.11.0) · a manager (Rival stats / Manager profile) · a stadium |

0.20.0: every player row carries his nation's flag (built-in pictures), and a birth date shows his age on the save's current day.

0.24.0: a match settled beyond 90' says so — "AET" / "pens 4–3" on its row, in the Matches table's score, on the match page and the Dashboard's last match (`Core/Decided`, the app's `src/matchDecided.ts`).

0.24.1: an old match added from its report now takes FM27's Player Stats screen too — the screen's full names ("Sagiv Jehezkel") are matched to the report's surnames ("Jehezkel"); a scorer the report counted short (2 goals in the goal list, 1 on his row) is put right when the screen agrees.
0.24.2: a report of a match decided in extra time is read again — FM writes a mark after the score ("2 - 1" + its extra-time mark), and the result was read only as "2 - 1" or "1 - 1 p", so such a report had no score, matched no match and filled nothing (`Bindings.ParseResult`, the app's `parseReportResult`).
0.24.3: FM27 writes the extra-time mark BEFORE the score ("e 2 - 1", from the user's log), which 0.24.2 still missed — a prefix is read past now too.
0.24.4: an FM27 update moved the player profile header one level (…/3/Person/… → …/4/Person/…), so profiles were no longer read — any one-digit level is read now (fixture fm27-player-profile-brazao).
0.24.5: the report click-through clicked the OTHER club's "… Player Stats" title in an away match (the home tile, on the left, was still on the stats from an earlier match), so the opponent's tabs were read and matched no stored match. Only our tile's title is clicked now (`Core/ReportTiles.PickOurs`: the short name of the tile that offered "<our club> Stats", else the one that isn't the other club's / starts with our initials; none → no click).
0.24.6: the whistle names FM's full club name ("Sport Club Ikhud Qalansawe"), the report the short one ("Ikhud Qalansawe"), so the report made a second copy of the match and every screen after it filled that copy — the recorded match stayed "missing". A report now finds its match by day + score when one opponent name is inside the other (`MatchMerge.LooselySameClub`), and the copies made before are folded into the recorded match once (`FoldReportTwins`, repair "report-twins"). The app the same (`findExistingMatch` / `reportTwinPlan`, folded at boot).
0.24.7: copying FM's own player pictures (0.22.0, `FaceCapture`) is OFF by default under a new key, `[Images] CopyGamePictures` (the old `KeepGamePictures`, true in every cfg, is ignored): it walks every texture FM holds (`Resources.FindObjectsOfTypeAll`), it ran the moment FM autosaved right before the user's FM closed, and it had never kept a picture. Never while a match runs either.
0.24.8: FM27's 2026-11-28 update moved the schedule tile one level (`…/4/3/A/…` → `…/4/3/B/…`), so the next matches were no longer read — any level is read now (`ScheduleParser`, `Bindings.LineFilter`; fixture fm27-schedule-tile-moved). The app the same (Bridge 0.10.13).
0.25.0: what FM Match Data reads by itself reaches the web app — every read that stored something new (or is the first of its kind this session), each step of a list sweep and each click-through read is handed to FMTrackerBridge 0.11.0 (`AppHandoff`, AppDomain data `FMPlugins.AppScreens.v1`), which sends it like INS. INS is no longer needed for the app.

Not ported (user's decision, 0.19.0): the **season article** — it is Claude-written,
and without the server there's no model to write it. It stays in the web app.
0.26.0: a picture lookup for FMTrackerBridge (`AppHandoff.PublishImageLookup`), which uploads the faces and crests the web app lacks.
0.26.1: a list FM hasn't laid out yet (NaN height) is no longer swept; "Hapoel Hadera Givat Olga Shulem Schwarz" (FM27's whistle) keys as Hapoel Hadera.
0.27.0: the Medical Centre's injured rows go to the app too (`AppHandoff.PublishInjuries`) — the app's Squad tab shows "Out injured" and marks injured players.
0.28.0: reading the save file, phase A — Data → From the save reads the newest save (button) and shows each match of the season beside what the screens stored (same / new / differs) with what it would fill. Nothing written yet.
0.29.0: reading the save file, phase B — "Fill in from the save" writes what the history lacks (fill-only: goals, minutes, the rest of the line-up, team numbers, crowd; missing competitive matches added) and hands the same to the app through FMTrackerBridge 0.13.0 (one push per read). Still by button; reading by itself on each autosave comes next.
0.31.0: read + filled by itself — every time FM writes a save (autosave or by hand) and it has stood still for 10 s, it is read in the background and filled in (`SaveAutoWatcher`, pure `Core/Save/AutoSaveSchedule`; `[Save] ReadByItself`, default on). Never during a match; waits until the game date and the club's database row are known. The buttons stay.

0.32.0: the Tracker's fixes reach the app — a player merge, a match edited / deleted (restored too: sent back whole), a Hall of Fame entry added / changed / removed and a player's details are kept in `history.appFixes` (`Core/Sync/TrackerFixes`) and handed to FMTrackerBridge with the sync, one batch per app save inside a `/api/plugin/matches` call (no Bridge change). The app applies each once (`src/trackerFixes.ts`, table `tracker_fixes`) and lists it in its export, which takes it out of the outbox; Data → Sync with the app shows the fixes on the way and the last ones taken. "Not the same player" stays here (the app has no such list).

0.33.0: squads in the sync — a save's squad here (its reads merged) goes to the app whenever it changes (`AppSync.SquadWire`, fingerprint in `history.appSync.squadsSent`), taken by the app as a squad screen read (`importSquadScreen`: shirts, positions, FM ids, new players, the birth-date alert); a save with no squad here takes the app's (`/api/plugin/export` `squads`).

0.33.1: the Tracker's text boxes show what is typed — FM's text classes, a size and a drawn label's font on every part of the box, applied again once laid out; the parts are logged once.
0.33.2 (FM 27.2.1): Team Selection no longer binds the next opponent at the tree's root — Head to Head looks for it anywhere in the tree, then falls back to the next fixture read from the schedule; a match recorded at the whistle takes its competition from that day's stored fixture (`Fixtures.CompetitionOn`), so the sync sends it to the app.
0.33.3 (FM 27.2.1): the report card's score and date moved under the card's variables (`./<card>/2/SpeakToVariables7/BindingVariables5/8/Fixture/Result`) — the line filter, the report parser and the after-match watcher take both forms, so reports are read again (by themselves and on INS).
0.33.4 (FM 27.2.1): tables and cup rounds name their competition from the card's new place; the Player Stats screen is read beside the report card now bound under it; the schedule comes from the home screen's week calendar (the old side tile is gone).
0.33.5: a competition spelt with another case / punctuation ("Ligat ha'Al", from the app) is filed under the app's name (`Competitions.Key`, the app's `canonicalCompetition`), at load and on sync — the Season review listed it as a competition of its own.
0.34.10: friendlies are left out entirely — not recorded at the whistle (FM's `IsFriendly` on Team Selection, the competition or its type), and their report / Player Stats are neither stored, scrolled nor clicked through (`Competitions.IsFriendly`; the app's `isFriendlyCompetition` drops them too). After the whistle the report's scroll and click-through wait for the report's own screen (`ScreenClicks.ReportOnScreen`): the team talk shows the score first and used to spend them, so the report had to be opened twice.
0.34.11: a club played today no longer takes the next opponent's id (and crest) — `ClubIdLearning.NextOpponent` skips fixtures already played; ids slipped that way are forgotten once (repair "slipped-club-ids", `ForgetSlippedIds`). Riga FC had Bnei Reineh's.
0.38.0: more from the save, no screen needed — our players' birth dates, nations and heights and the opposing managers (`Core/Save/SaveDetails`; fill-only, what the save says otherwise is listed and left alone; managers only once the rule agrees with the stored reports).
0.38.0 / 0.39.0: cups and Europe from the save (`Core/Save/SaveCups`, `SaveCupsStore`) — whole knockout rounds, cup groups and our league phase, stored as round / table screens, never over a newer read, and handed to the app.
0.29.1: a save match carries FM's match id (`fm_match_id`) when the history recorded it at the whistle, so the app finds its own copy by id. The app (server) now never adds a second match on a day it already has one: the same score there is completed, another score left alone; copies the first run added are folded at boot.
0.29.2: a fixture not played yet in the save (FM writes it on match day, before kick-off) is no longer given another fixture's score and goals — its record must end right before its head.
0.29.3: a match naming no opposing manager takes him from the season's other meetings with the club (Core/ManagerFill = the app's src/managerFill.ts), marked as such; a report naming the man replaces it.
0.29.4: From the save — friendlies read "friendly · not kept"; minute differences name the players (save vs stored, on / off in the match page); an unnamed club ("club #N") with a stored match that day takes its name and is remembered.
0.29.5: a change made in a break reads 45' / 90' (the recorder logged it on the ended period's clock — 48', 96'); stored ones are put right from the save, in the history and the app (save matches are sent once more).
0.30.0: two-way sync with the web app (needs FMTrackerBridge 0.14.0) — every 5 minutes (`[Sync] Minutes` in the Bridge) the app's history is fetched and compared with the Tracker's (`Core/Sync/AppSync`): each side gets what the other has and it lacks, fill-only — matches completed / added both ways, players' details, tables, trees and Hall of Fame into the Tracker. A match the app deleted is never sent back. Data → Sync with the app shows the last sync, what the app lacks, what was taken from it and what stays here, with "Sync now". Still one-way or not synced: squads, transfers, injuries, Tracker edits / merges / deletes.
0.38.2: the Head to Head panel in the Tracker's look (`HeadToHeadView.cs`, drawing only) — a card per section with its own scope, both clubs' form, the save's win rate beside the real one, the forecast with what it is based on.
0.41.0: the remaining views in the new look (By month with each month's record and matches, By nation, Transfers, Season review, Achievements) and one way to say that something is missing — empty, no match for the filter, waiting on the app, failed — each with what fills it (drawing only).
0.42.0: a crest beside every club name on the opened pages too — the player page's Last matches, Signed from and Transfers, a match report's goals and team stats, a manager's clubs, a save match (drawing only).
0.43.0: the opened club, manager, stadium, save and save-match pages in the new look — records with their own scope, lists as cards, a save match under a score board; a scorer against us stands beside his initials, and Key moments too draws initials where there is no picture (drawing only).
0.44.0: the Hall of Fame entry's form in the new look too, and a match report's header wraps in a narrow window instead of cutting the club's name (drawing only).
0.45.0: the redesign joined with main's 0.40.1 and 0.41.0 (every club's crest from the FM ids in the save, "Gvia HaMedina Winner" filed as the State Cup) — no screen changed.
0.46.0: the redesign joined with main's 0.41.1 (every team's FM id from game_db, so every club seen on a screen gets its crest) — no screen changed.
0.47.0: the redesign joined with main's 0.42.0–0.42.2 (every club's name from the save, club keys without FM's link code, the UEFA league phase from every matchday) — no screen changed. Main's own 0.42.0–0.42.2 builds carry the old look; the redesign's 0.42.0 above is another build.
