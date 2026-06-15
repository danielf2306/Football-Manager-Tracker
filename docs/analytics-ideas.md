# Analytics ideas — derivable from existing data only

> Goal: surface more insight **without any new data entry** — using only the
> columns already captured. This doc is the persistent record of the
> brainstorm (so it survives across sessions).

## Data we already have to work with

- **matches**: goals_for/against, possession, xg, oppda, shot_conversion,
  shots_on_target, total_shots, penalties_won/scored, corners, fouls,
  crosses_completed/total, clear_cut_chances, pass_accuracy, woodwork,
  final_third_passes, offsides, own_goals, venue, opponent_manager,
  opponent_formation, stadium, match_date, competition, has_advanced_stats
- **match_player_stats**: goals, assists, rating, yellow/red cards, position
- **match_goals**: minute, is_penalty, is_own_goal, assist_player_id (our goals)
- **players**: position, secondary_positions, birth_date, retired, is_youth, shirt_number
- **league_table_snapshots / entries**: position, points, GF/GA/GD over time
- **season_trophies / qualifications**, **season_competitions**

### Known limitations (so we don't over-promise)
- **No opponent goal minutes** — only `goals_against` total. So "scored first",
  comeback/collapse timing, and game-state analysis can't be done cleanly.
- **No minutes played** — only appearances. "Per-90" is approximated by "per app".
- **xG is team-level per match**, not per player — no per-player finishing-vs-xG.

---

## Already implemented (don't rebuild)

**Statistics tab:** Home vs Away · Performance by month · Goals by position ·
Goal timing · Attack & build-up · Defence & discipline · Season timeline ·
Season milestones · Half-season comparison · League projection · League
analysis (by table zone) · xG analysis · Momentum (last 5) · Goal
contributions · Player milestones · Ratings distribution · Hot players ·
Power rankings · Compare players · Tactical DNA (style + formations faced) ·
Dominance index · Impact score · Rival managers · Goal partnerships · Rivals ·
Stadiums.

**Records (all-time):** age records, all-time playing style, win rates
home/away, goals & conceded per match, signature players, trophy cabinet.

**Player profile:** debut/last match, milestones, clutch (late goals,
penalties, goals in wins), assist partnerships, per-season splits, real-world
totals.

---

## New ideas (not yet built)

### A. Team / results
1. **Per-competition record table** — W/D/L, GF/GA, GD, win% for each
   competition side-by-side (ליגת העל / גביע / אלופות …). *matches.competition + goals.*
2. **Winning-margin distribution** — how often you win/lose by 1 / 2 / 3+ goals;
   blowouts vs nervy 1-0s, and your most common scoreline. *goals_for/against.*
3. **BTTS / clean-sheet / failed-to-score rates** — three headline KPIs, split
   home vs away. *goals.*
4. **Goal-source split** — % of goals from penalties vs open play (and own
   goals for/against). *match_goals.is_penalty / is_own_goal.*
5. **Set-piece & penalty dependency** — penalties won→scored conversion, and
   share of total goals that come from the spot. *match_goals + matches.*

### B. Players
6. **Multi-goal games** — braces / hat-tricks per player, with the matches.
   *match_player_stats.goals ≥ 2.*
7. **Decisiveness (G+A per appearance)** — ranked; who actually swings games.
   *match_player_stats.*
8. **Rating consistency** — per-player rating volatility (std-dev / floor) →
   "Mr Reliable" vs streaky. *match_player_stats.rating.*
9. **Penalty specialists** — penalty goals & reliability per taker.
   *match_goals.is_penalty + player.*
10. **Discipline table** — cards per game per player; the "dirtiest XI".
    *match_player_stats cards.*
11. **Positional versatility** — players who featured in multiple roles vs their
    listed position. *match_player_stats.position + players.secondary_positions.*
12. **Academy / youth impact** — goals, assists, apps and age-at-match for
    `is_youth` players; best U21. *players.is_youth + birth_date.*
13. **Squad reliance / goal concentration** — % of goals from the top scorer and
    top 3; a depth score flagging over-reliance. *match_player_stats.goals.*

### C. League & context
14. **League-position timeline** — your table position match-by-match across the
    season's snapshots (a single trend line). *league_table_snapshots/entries.*
15. **Strength of schedule** — points won vs top-half vs bottom-half opponents
    (using snapshot positions), extending the zone analysis. *snapshots + matches.*
16. **Rolling form line** — full-season rolling PPG (not just last 5). *matches.*

### D. Calendar / fitness
17. **Fixture-congestion effect** — results when rested (≥6 days) vs congested
    (≤3 days between matches). *match_date gaps.*

### E. Discipline impact
18. **Red-card impact** — results in matches where you got a red vs not.
    *match_player_stats.red_cards + match result.*

---

## Suggested first build (highest value / lowest effort)
1, 2, 3 (team headline framing) · 6, 7, 13 (player insight) · 14 (league trend).
