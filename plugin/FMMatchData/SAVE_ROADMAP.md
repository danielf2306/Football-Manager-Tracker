# Reading the save — what comes next (decided 2027-01-02: build all of it)

What FM Match Data reads from the `.fm` today: matches of our club (fix_man +
match_stats_cfg), team numbers, our league's table, cups, top scorers, injuries,
the squad list, players' details and contracts, next matches, every team's FM id
(crests). Each item below goes to BOTH the in-game Tracker and the app (through
`FMPlugins.SaveMatches.v1` → `/api/plugin/matches`), like the rest.

Order = value first: an item that unblocks others goes before them.

| # | What | Where in the save | Unblocks / gives | State |
|---|---|---|---|---|
| 1 | **Every club's name** | game_db club records: "<u32 len> name <u32 len> short name … <u32 club> <FM id> <FM id>", joined to the team records (row → FM id) | no more "club #N": next matches past the first unknown club, cup rounds (91 unnamed clubs in the State Cup round), league / cup tables from the save, crests by name | ✅ 0.42.0 (check in game) |
| 2 | **Transfer history** | `transfer_man` (3,500 places with club ids in the clubs research) | every move with date, fee, direction — no Transfer History screen needed; loans out / in | research |
| 3 | **Every player's season stats** | `player_stats` (the Director reads 6,025 players) | league-wide leaders (scorers, assists, ratings), the opponent's players before a match | research |
| 4 | **Players' past seasons** | `player_stats_hist_ls` | a player's career before he joined (apps / goals per club per season) | research |
| 5 | **Competition history** | `comp_history_ls`, `tc_league_history_ls`, `tc_cup_history_ls` | past champions, final tables of earlier seasons | research |
| 6 | **Awards** | `award_man`, `award_club_hist_ls`, `award_year_hist_ls` | player of the month, team of the season, club awards | research |
| 7 | **Club records** | `tc_record_man` | biggest win, most goals in a season … as FM keeps them | research |
| 8 | **Finances** | `finance_manager` (the Director: transfer budget, wage budget, wage bill) | a money card on Home | research |
| 9 | **Retirements & regens** | `retirement_manager`, `regeneration_manager` | retired players marked by themselves (Dasa), regens never asked for a birth date | research |
| 10 | **Injury history** | `injury_histories_ls` | every past injury of a player, not only the current ones | research |

Not in the save (stays with the screens): exact match ratings and per-match
Player Stats.

Research material on hand: the user's "- people.zip" (players' ids, small
blocks whole) and "- clubs.zip" (clubs' ids). A new item that needs more asks
for `people-research.bat` / `clubs-research.bat` with the right ids.
