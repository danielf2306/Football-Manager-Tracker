using System;
using System.Collections.Generic;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>What every section of the window reads: the save, its club and season, their matches.</summary>
    public sealed class Ctx
    {
        public History H = new();
        public string SaveKey = "", Club = "";
        public string? Season, Today;
        /// <summary>The day a player's age is counted on: the game date, else the shown save's last match.</summary>
        public string? AgeDay;
        /// <summary>Every match of the save, oldest first.</summary>
        public List<StoredMatch> All = new();
        /// <summary>The season's matches, oldest first.</summary>
        public List<StoredMatch> Ms = new();
        /// <summary>The real-world all-time records (built in + realworld.json).</summary>
        public IEnumerable<RealRecord> Real = Array.Empty<RealRecord>();
        /// <summary>The save FM is playing and its game date, whichever save is shown — All saves marks the one and leaves its unfinished season out of the trophies.</summary>
        public string? Playing, PlayingDay;
    }

    /// <summary>The Stats tab's ten sections (the app's Statistics screen).</summary>
    public static partial class TrackerBuilder
    {
        private static int Points(StoredMatch m) => ResultOf(m) == "W" ? 3 : ResultOf(m) == "D" ? 1 : 0;
        private static string Pct(int part, int whole) => whole == 0 ? "—" : $"{Math.Floor(part * 100.0 / whole + 0.5):0}%";

        /// <summary>A match whose goals are all known, ours and theirs — its timeline can be read.</summary>
        public static bool FullTimeline(StoredMatch m) =>
            (m.Goals?.Count(g => !g.Missed) ?? 0) == m.GoalsFor && (m.TheirGoals?.Count ?? 0) == m.GoalsAgainst;

        /// <summary>The goals in order, +1 ours / -1 theirs.</summary>
        public static List<(int Minute, int Side)> Timeline(StoredMatch m) =>
            (m.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).Select(g => (g.Minute, 1))
                .Concat((m.TheirGoals ?? new List<StoredTheirGoal>()).Select(g => (g.Minute, -1)))
                .OrderBy(x => x.Item1).ToList();

        private static void StatsView(TrackerPage page, Ctx c, string view)
        {
            if (c.Ms.Count == 0 && view != "league" && view != "projections")
            {
                var none = NoSeasonMatches("Stats");
                none.Slot = "statmain"; none.Source = "0 matches";
                page.Blocks.Add(none);
                return;
            }
            switch (view)
            {
                case "style": StyleSection(page, c); break;
                case "goals": GoalsSection(page, c); break;
                case "form": FormSection(page, c); break;
                case "league": LeagueSection(page, c); break;
                case "streaks": StreaksSection(page, c); break;
                case "projections": ProjectionsSection(page, c); break;
                case "partnerships": PartnershipsSection(page, c); break;
                case "rivals": RivalsSection(page, c); break;
                case "stadiums": StadiumsSection(page, c); break;
                default: AnalysisSection(page, c); break;
            }
        }

        // ── Match analysis ─────────────────────────────────────────────

        private static string Matches(int n) => $"{n} match{(n == 1 ? "" : "es")}";
        private static string Players(int n) => $"{n} player{(n == 1 ? "" : "s")}";
        private static string Goals(int n) => $"{n} goal{(n == 1 ? "" : "s")}";

        /// <summary>The season's matches with FM's team stats, and those of them that carry a number (both sides' when asked).</summary>
        private static List<StoredMatch> WithTeamStats(Ctx c) => c.Ms.Where(m => m.TeamStats != null && m.TeamStats.Us.Count > 0).ToList();
        private static List<StoredMatch> Carrying(IEnumerable<StoredMatch> ms, string key, bool both = false) =>
            ms.Where(m => m.TeamStats!.Us.ContainsKey(key) && (!both || m.TeamStats.Them.ContainsKey(key))).ToList();

        /// <summary>A card of the Stats pages: where it sits, the matches behind it and its caption.</summary>
        private static void StatCard(TrackerPage page, Block b, bool main, string? source, string note = "")
        {
            b.Slot = main ? "statmain" : "statside"; b.Source = source;
            // A note card keeps its own sentence.
            if (note.Length > 0) b.Note = note;
            page.Blocks.Add(b);
        }

        /// <summary>A card across the page: a table that wants every column readable.</summary>
        private static void WideCard(TrackerPage page, Block b, string? source, string note = "")
        {
            StatCard(page, b, true, source, note);
            b.Slot = "statwide";
        }

        /// <summary>Marks a card as read from FM's league table, not from our matches.</summary>
        private static string FromTable(StoredTable t) => "league table · " + Covers(t);

        /// <summary>
        /// The season's figures both views open with. xG and possession come from the matches with FM's team
        /// stats only — with none, they are "—", never 0.
        /// </summary>
        private static void KeyTiles(TrackerPage page, Ctx c)
        {
            var ms = c.Ms;
            var n = ms.Count;
            int gf = ms.Sum(m => m.GoalsFor), ga = ms.Sum(m => m.GoalsAgainst);
            var stats = WithTeamStats(c);
            var xg = Carrying(stats, "xg", both: true);
            var poss = Carrying(stats, "possession");
            string From(List<StoredMatch> l) => l.Count > 0 ? "from " + Matches(l.Count) : "not read yet";
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "keytiles",
                Tiles =
                {
                    new Tile { Label = "Record", Value = Record(ms), Sub = $"{Matches(n)} · {F2(ms.Sum(Points) / (double)n)} points per game · {Pct(ms.Count(m => ResultOf(m) == "W"), n)} won" },
                    new Tile { Label = "Goals", Value = $"{gf}–{ga}", Sub = $"per game: {F2(gf / (double)n)} scored, {F2(ga / (double)n)} conceded" },
                    new Tile { Label = "xG", Value = xg.Count > 0 ? F1(xg.Sum(m => m.TeamStats!.Us["xg"])) : "—", Sub = From(xg) },
                    new Tile { Label = "Possession", Value = poss.Count > 0 ? F1(poss.Average(m => m.TeamStats!.Us["possession"])) + "%" : "—", Sub = From(poss) },
                    new Tile { Label = "Clean sheets", Value = ms.Count(m => m.GoalsAgainst == 0).ToString(Inv), Sub = $"of {n}", Tone = "pos" },
                },
            });
        }

        private static void AnalysisSection(TrackerPage page, Ctx c)
        {
            var ms = c.Ms;
            var n = ms.Count;
            KeyTiles(page, c);

            // The timeline: when the goals come, who scored first, comebacks.
            var ours = ms.SelectMany(m => m.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).ToList();
            var theirs = ms.SelectMany(m => m.TheirGoals ?? new List<StoredTheirGoal>()).ToList();
            if (ours.Count + theirs.Count > 0)
            {
                var bands = new[] { (1, 15, "1–15'"), (16, 30, "16–30'"), (31, 45, "31–45'"), (46, 60, "46–60'"), (61, 75, "61–75'"), (76, 90, "76–90'"), (91, 200, "90+ / ET") };
                int Band(int minute) => Array.FindIndex(bands, b => minute >= b.Item1 && minute <= b.Item2);
                var us = bands.Select((_, i) => ours.Count(g => Band(Math.Max(1, g.Minute)) == i)).ToList();
                var them = bands.Select((_, i) => theirs.Count(g => Band(Math.Max(1, g.Minute)) == i)).ToList();
                var most = Math.Max(1, us.Max());
                var all = ms.Count(FullTimeline);
                StatCard(page, Block.Bars_("When the goals come (for – against)", bands.Select((b, i) => new Bar { Label = b.Item3, Value = $"{us[i]} – {them[i]}", Fraction = us[i] / (double)most })),
                    true, all == n ? $"{Matches(n)} · every goal known" : $"every goal known in {all} of {Matches(n)}", "A bar's length is our goals in that band; the numbers read us – them.");
            }
            else
                StatCard(page, Block.Empty_("When the goals come (for – against)", ""), true, Matches(n), ms.Sum(m => m.GoalsFor + m.GoalsAgainst) == 0
                    ? "No goals in this season's matches yet." : "No goal is listed with its minute yet — they come from the recording at the whistle or each match's Full-Time Report.");
            string Rec(IEnumerable<StoredMatch> x)
            {
                var l = x.ToList();
                return $"{l.Count}  ·  {Record(l)}  ·  {l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}";
            }
            StatCard(page, Block.Lines_("Home and away", new[] { ("home", "Home"), ("away", "Away"), ("neutral", "Neutral") }
                .Where(v => ms.Any(m => m.Venue == v.Item1)).Select(v => new Line { Text = v.Item2, Value = Rec(ms.Where(m => m.Venue == v.Item1)) })), false, Matches(n));

            var lines = ms.GroupBy(m => $"{m.GoalsFor}-{m.GoalsAgainst}").OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).Take(6).ToList();
            StatCard(page, Block.Bars_("Most common scores", lines.Select(g => new Bar
            {
                Label = g.Key, Value = g.Count().ToString(Inv), Fraction = g.Count() / (double)lines[0].Count(), Tone = ToneOf(ResultOf(g.First())),
            })), false, Matches(n));

            StatCard(page, Block.Lines_("Goals", new[]
            {
                new Line { Text = "Failed to score", Value = ms.Count(m => m.GoalsFor == 0).ToString(Inv), Tone = "neg" },
                new Line { Text = "Both teams scored", Value = ms.Count(m => m.GoalsFor > 0 && m.GoalsAgainst > 0).ToString(Inv) },
                new Line { Text = "3+ goals scored", Value = ms.Count(m => m.GoalsFor >= 3).ToString(Inv), Tone = "pos" },
                new Line { Text = "Over 2.5 goals", Value = ms.Count(m => m.GoalsFor + m.GoalsAgainst >= 3).ToString(Inv) },
            }), false, Matches(n));

            var known = ms.Where(m => FullTimeline(m) && m.GoalsFor + m.GoalsAgainst > 0).ToList();
            if (known.Count > 0)
            {
                var first = known.Where(m => Timeline(m)[0].Side > 0).ToList();
                var behind = known.Where(m => Timeline(m)[0].Side < 0).ToList();
                bool WasBehind(StoredMatch m)
                {
                    var score = 0;
                    foreach (var (_, side) in Timeline(m)) { score += side; if (score < 0) return true; }
                    return false;
                }
                var comebacks = known.Where(m => ResultOf(m) != "L" && WasBehind(m)).ToList();
                StatCard(page, Block.Lines_($"First goal ({Matches(known.Count)} with every goal known)", new[]
                {
                    new Line { Text = "Scored first", Sub = Matches(first.Count), Value = Record(first), Tone = "pos" },
                    new Line { Text = "Conceded first", Sub = Matches(behind.Count), Value = Record(behind), Tone = "neg" },
                    new Line { Text = "Points won from behind", Sub = string.Join(", ", comebacks.Select(m => $"{m.Opponent} {m.GoalsFor}-{m.GoalsAgainst}").Take(4)), SubClubs = comebacks.Take(4).Select(m => new Named { Name = m.Opponent, Text = $"{m.Opponent} {m.GoalsFor}-{m.GoalsAgainst}" }).ToList(), Value = comebacks.Sum(Points).ToString(Inv), Tone = "gold" },
                }), true, null);
            }
            StatCard(page, Block.Lines_("By competition", ms.GroupBy(m => m.Competition ?? "Other").OrderByDescending(g => g.Count())
                .Select(g => new Line { Text = g.Key, Value = Rec(g) })), true, Matches(n));
        }

        // ── Playing style ──────────────────────────────────────────────

        private static readonly (string Key, string Label, string Unit)[] TeamKeys =
        {
            ("possession", "Possession", "%"), ("xg", "xG", ""), ("shots", "Shots", ""), ("shotsOnTarget", "On target", ""),
            ("clearCutChances", "Clear-cut chances", ""), ("passAccuracy", "Pass accuracy", "%"), ("progressivePasses", "Progressive passes", ""),
            ("crossesCompleted", "Crosses completed", ""), ("tacklesWon", "Tackles won", ""), ("headersWon", "Headers won", ""),
            ("corners", "Corners", ""), ("fouls", "Fouls", ""), ("offsides", "Offsides", ""), ("oppda", "OPPDA", ""), ("distance", "Distance (km)", ""),
        };

        private static void StyleSection(TrackerPage page, Ctx c)
        {
            KeyTiles(page, c);
            var withStats = WithTeamStats(c);
            var n = c.Ms.Count;
            if (withStats.Count == 0)
            {
                StatCard(page, Block.Empty_("Playing style", ""), true, $"0 of {Matches(n)}", "No match this season has FM's team stats yet — they come from each match's Full-Time Report.");
                return;
            }
            var split = new Block { Kind = "split", Title = $"Per game, us – them ({Matches(withStats.Count)} with FM stats)" };
            foreach (var (key, label, unit) in TeamKeys)
            {
                var us = Carrying(withStats, key).Select(m => m.TeamStats!.Us[key]).ToList();
                var them = withStats.Where(m => m.TeamStats!.Them.ContainsKey(key)).Select(m => m.TeamStats!.Them[key]).ToList();
                if (us.Count == 0) continue;
                string Avg(List<double> v) => v.Count == 0 ? "—" : (key is "xg" or "oppda" ? F2(v.Average()) : F1(v.Average())) + unit;
                var both = them.Count > 0 ? us.Average() + them.Average() : 0;
                split.Splits.Add(new SplitBar { Label = label, Us = Avg(us), Them = Avg(them), Share = both > 0 ? us.Average() / both : null });
            }
            var without = n - withStats.Count;
            StatCard(page, split, true, $"{withStats.Count} of {Matches(n)} {(withStats.Count == 1 ? "has" : "have")} FM's team stats",
                without > 0 ? $"{Matches(without)} without team stats {(without == 1 ? "is" : "are")} left out of these averages, not counted as zero." : "");

            var poss = Carrying(withStats, "possession");
            if (poss.Count > 0)
                StatCard(page, Block.Lines_("Possession and results", new[]
                {
                    new Line { Text = "More of the ball (over 50%)", Value = Record(poss.Where(m => m.TeamStats!.Us["possession"] > 50)) },
                    new Line { Text = "Less of the ball", Value = Record(poss.Where(m => m.TeamStats!.Us["possession"] <= 50)) },
                }), false, Matches(poss.Count));

            var xg = Carrying(withStats, "xg", both: true);
            if (xg.Count > 0)
            {
                double gf = xg.Sum(m => m.GoalsFor), ga = xg.Sum(m => m.GoalsAgainst), xf = xg.Sum(m => m.TeamStats!.Us["xg"]), xa = xg.Sum(m => m.TeamStats!.Them["xg"]);
                string Diff(double d) => (d >= 0 ? "+" : "") + F1(d);
                StatCard(page, Block.Lines_($"Goals against expected ({Matches(xg.Count)})", new[]
                {
                    new Line { Text = "Scored", Sub = $"from {F1(xf)} xG", Value = $"{gf:0} ({Diff(gf - xf)})", Tone = gf >= xf ? "pos" : "neg" },
                    new Line { Text = "Conceded", Sub = $"from {F1(xa)} xG against", Value = $"{ga:0} ({Diff(ga - xa)})", Tone = ga <= xa ? "pos" : "neg" },
                }), false, null);
            }
            var shots = Carrying(withStats, "shots");
            var totalShots = shots.Sum(m => m.TeamStats!.Us["shots"]);
            if (totalShots > 0)
                StatCard(page, Block.Lines_("Finishing", new[]
                {
                    new Line { Text = "Shots per goal", Value = shots.Sum(m => m.GoalsFor) > 0 ? F1(totalShots / shots.Sum(m => m.GoalsFor)) : "—" },
                    new Line { Text = "Conversion", Value = Pct(shots.Sum(m => m.GoalsFor), (int)totalShots) },
                }), false, Matches(shots.Count));
        }

        // ── Players · Goals ────────────────────────────────────────────

        private static void GoalsSection(TrackerPage page, Ctx c)
        {
            var totals = Totals(c.Ms).Where(t => t.Goals + t.Assists > 0).OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).ToList();
            if (totals.Count == 0) { StatCard(page, c.Ms.Any(m => m.Players.Count > 0) ? Block.Empty_("Players · Goals", "Nobody has scored or set one up in this season's recorded matches yet.")
                : Block.Empty_("Players · Goals", "No match this season has its players yet. They come with the match report."), true, Matches(c.Ms.Count)); return; }
            var pens = c.Ms.SelectMany(m => m.Goals ?? new List<StoredGoal>()).Where(g => g.Penalty && !g.Missed && !g.OwnGoal)
                .GroupBy(g => NormName(g.Scorer)).ToDictionary(g => g.Key, g => g.Count());
            var b = new Block
            {
                Kind = "table",
                Title = "Goals and assists",
                Columns =
                {
                    new Column { Title = "Player" }, new Column { Title = "G", Width = 45, Numeric = true }, new Column { Title = "Pen", Width = 50, Numeric = true },
                    new Column { Title = "A", Width = 45, Numeric = true }, new Column { Title = "G+A", Width = 55, Numeric = true },
                    new Column { Title = "Min", Width = 60, Numeric = true }, new Column { Title = "per 90", Width = 65, Numeric = true },
                },
            };
            foreach (var t in totals)
                b.Rows.Add(new TableRowView
                {
                    Cells =
                    {
                        t.Name, t.Goals.ToString(Inv), pens.GetValueOrDefault(NormName(t.Name)).ToString(Inv), t.Assists.ToString(Inv), (t.Goals + t.Assists).ToString(Inv),
                        t.Minutes > 0 ? t.Minutes.ToString(Inv) : "—", t.Minutes >= 270 ? F2((t.Goals + t.Assists) * 90.0 / t.Minutes) : "—",
                    },
                    Tones = { null, "pos", "muted", null, "gold", "muted", null },
                    Open = "player:" + t.Name,
                });
            var goals = c.Ms.Sum(m => m.GoalsFor);
            StatCard(page, b, true, $"{Goals(goals)} · {Matches(c.Ms.Count)}", "A penalty counts in G and shows again in Pen. Per 90 is goals plus assists, from 270 minutes on.");
            var scorers = totals.Where(t => t.Goals > 0).ToList();
            if (goals == 0 || scorers.Count == 0) return;
            var shown = scorers.Take(8).ToList();
            StatCard(page, Block.Bars_($"Share of our {Goals(goals)}", shown.Select(t => new Bar
            {
                Label = t.Name, Value = $"{t.Goals} · {Pct(t.Goals, goals)}", Fraction = t.Goals / (double)goals, Open = "player:" + t.Name,
            })), false, shown.Count < scorers.Count ? $"{shown.Count} of {scorers.Count} scorers" : $"{scorers.Count} scorer{(scorers.Count == 1 ? "" : "s")}");
        }

        // ── Players · Form ─────────────────────────────────────────────

        private static void FormSection(TrackerPage page, Ctx c)
        {
            var last5 = c.Ms.TakeLast(5).ToList();
            var season = Totals(c.Ms).Where(t => t.Rated > 0).ToDictionary(t => t.FmId?.ToString() ?? "n:" + NormName(t.Name));
            var rows = new List<(PlayerTotals T, double Recent, List<double> Ratings)>();
            foreach (var t in season.Values)
            {
                bool Mine(StoredPlayer p) => t.FmId != null ? p.FmId == t.FmId : NormName(p.Name) == NormName(t.Name);
                var ratings = last5.Select(m => m.Players.FirstOrDefault(Mine)?.Rating).Where(r => r > 0).Select(r => r!.Value).ToList();
                if (ratings.Count >= 3) rows.Add((t, ratings.Average(), ratings));
            }
            if (rows.Count == 0) { StatCard(page, Block.Empty_("Players · Form", "Form needs ratings in at least three of the last five matches, and nobody has them yet.", "A match's ratings come with its report in FM."), true, Matches(c.Ms.Count)); return; }
            var b = new Block
            {
                Kind = "table",
                Title = "Last five matches",
                Columns =
                {
                    new Column { Title = "Player" }, new Column { Title = "Ratings", Width = 200 }, new Column { Title = "Last 5", Width = 65, Numeric = true },
                    new Column { Title = "Season", Width = 65, Numeric = true }, new Column { Title = "Trend", Width = 65, Numeric = true },
                },
            };
            foreach (var (t, recent, ratings) in rows.OrderByDescending(r => r.Recent))
            {
                var diff = recent - t.Avg!.Value;
                b.Rows.Add(new TableRowView
                {
                    Cells = { t.Name, string.Join("  ", ratings.Select(F1)), F2(recent), F2(t.Avg.Value), (diff >= 0 ? "+" : "") + F2(diff) },
                    Tones = { null, "muted", recent >= 7.2 ? "gold" : null, null, diff >= 0.15 ? "pos" : diff <= -0.15 ? "neg" : "muted" },
                    Open = "player:" + t.Name,
                    Ratings = ratings,
                });
            }
            StatCard(page, b, true, "rated in 3 or more of the last 5", "Ratings run from the oldest match to the latest. A player rated in fewer than three of the last five is not ranked here.");
        }

        // ── League analysis ────────────────────────────────────────────

        private static List<StoredTable> SeasonTables(Ctx c) =>
            c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season == c.Season && t.Group == null && Competitions.Uefa(t.Competition) == null
                && t.Rows.Any(r => ClubKey.Same(r.Team, c.Club))).OrderBy(t => t.Played).ToList();

        /// <summary>A regular double round-robin's games for the clubs in the table (play-off splits aren't modelled).</summary>
        private static int SeasonGames(StoredTable t) => (t.Rows.Count - 1) * 2;

        /// <summary>The league table itself, as the Tables tab shows it, across the page.</summary>
        private static Block WideTable(StoredTable t, Ctx c)
        {
            var b = TableCard(t, c);
            b.Slot = "statwide"; b.Source = FromTable(t);
            return b;
        }

        private static void LeagueSection(TrackerPage page, Ctx c)
        {
            var tables = SeasonTables(c);
            if (tables.Count == 0) { StatCard(page, Block.Empty_("League analysis", "No league table read this season yet — open your league's table in FM."), true, "not read"); return; }
            var last = tables[^1];
            var us = last.Rows.First(r => ClubKey.Same(r.Team, c.Club));
            var leader = last.Rows.OrderBy(r => r.Position).First();
            var below = last.Rows.FirstOrDefault(r => r.Position == us.Position + 1);
            var games = SeasonGames(last);
            var tiles = new Block { Kind = "tiles", Slot = "keytiles" };
            tiles.Tiles.Add(new Tile { Label = "Position", Value = Standings.Ordinal(us.Position), Tone = "gold", Sub = $"{us.Points} pts" });
            tiles.Tiles.Add(new Tile { Label = "Points per game", Value = us.Played > 0 ? F2(us.Points / (double)us.Played) : "—", Sub = $"{us.Played} played" });
            tiles.Tiles.Add(new Tile { Label = us.Position == 1 ? "Lead over 2nd" : "Behind the leader", Value = us.Position == 1 ? (below != null ? $"+{us.Points - below.Points}" : "—") : $"{leader.Points - us.Points}", Tone = us.Position == 1 ? "pos" : "neg", Sub = us.Position == 1 ? below?.Team : leader.Team });
            tiles.Tiles.Add(new Tile { Label = "Games left", Value = Math.Max(0, games - us.Played).ToString(Inv), Sub = $"of {games} in a double round-robin" });
            tiles.Tiles.Add(new Tile
            {
                Label = "Goal difference", Value = (us.GoalDifference > 0 ? "+" : "") + us.GoalDifference, Tone = us.GoalDifference > 0 ? "pos" : us.GoalDifference < 0 ? "neg" : null,
                Sub = us.GoalsFor + us.GoalsAgainst > 0 ? $"{us.GoalsFor}–{us.GoalsAgainst}" : null,
            });
            page.Blocks.Add(tiles);
            // Two places either way, each with its gap to us; our own row between them.
            StatCard(page, Block.Lines_("Around us", last.Rows.Where(r => Math.Abs(r.Position - us.Position) <= 2).OrderBy(r => r.Position).Select(r =>
            {
                var gap = r.Points - us.Points;
                return new Line
                {
                    Text = r.Team, Clubs = new List<Named> { new() { Name = r.Team, Text = r.Team } }, Us = r == us,
                    Sub = Standings.Ordinal(r.Position) + (r == us ? " · our row" : r.Position < us.Position ? " · above us" : " · below us"),
                    Value = r == us ? $"{us.Points} pts" : gap == 0 ? "level" : $"{(gap > 0 ? "+" : "−")}{Math.Abs(gap)} pt{(Math.Abs(gap) == 1 ? "" : "s")}",
                    Tone = r == us || gap == 0 ? null : gap > 0 ? "neg" : "pos",
                    Open = r == us ? null : "club:" + r.Team,
                };
            })), true, FromTable(last), "The number beside a club is its points against ours.");
            if (tables.Count > 1)
            {
                var n = last.Rows.Count;
                StatCard(page, Block.Bars_("Our position through the season", tables.Select(t =>
                {
                    var r = t.Rows.First(x => ClubKey.Same(x.Team, c.Club));
                    return new Bar { Label = $"After {t.Played}", Value = $"{Standings.Ordinal(r.Position)} · {r.Points} pts", Fraction = (n - r.Position + 1) / (double)n, Tone = r.Position == 1 ? "gold" : null };
                })), false, $"league table · {tables.Count} reads");
            }
            else StatCard(page, Block.Empty_("Our position through the season", "The league table was read once so far. The path shows from its second read — open the table in FM again later in the season."), false, "league table · 1 read");
            page.Blocks.Add(WideTable(last, c));
        }

        // ── Streaks & records (the season) ─────────────────────────────

        /// <summary>How long a run is still going at the last match (newest backwards).</summary>
        public static int Current(IList<StoredMatch> chrono, Func<StoredMatch, bool> keep)
        {
            var n = 0;
            for (var i = chrono.Count - 1; i >= 0 && keep(chrono[i]); i--) n++;
            return n;
        }

        private static void StreaksSection(TrackerPage page, Ctx c)
        {
            var ms = c.Ms.Where(m => m.Date != null).ToList();
            if (ms.Count == 0) StatCard(page, Block.Empty_("Streaks", "No match this season has its date, so its runs aren't known.", DateFill), true, Matches(c.Ms.Count));
            if (ms.Count > 0) StatCard(page, Block.Lines_("Going now", RunKinds.Select(k => (k, n: Current(ms, k.Keep))).Where(x => x.n > 0)
                .Select(x => new Line { Text = x.k.Label, Value = x.n.ToString(Inv), Tone = x.k.Tone, Open = $"run:season/{x.k.Id}/now" })), true, ms[^1].Date is { } day ? "matches in a row, up to " + ShortDate(day) : null);
            if (ms.Count > 0) StatCard(page, Block.Lines_("Longest this season", RunKinds.Select(k => (k, r: Longest(ms, k.Keep))).Where(x => x.r.Length > 0)
                .Select(x => new Line { Text = x.k.Label, Sub = $"{ShortDate(x.r.From)} – {ShortDate(x.r.To)}", Value = x.r.Length.ToString(Inv), Tone = x.k.Tone, Open = $"run:season/{x.k.Id}/longest" })), true, Matches(ms.Count));
            var hat = c.Ms.SelectMany(m => m.Players.Where(p => p.Goals >= 3).Select(p => (m, p))).ToList();
            if (hat.Count > 0)
                WideCard(page, Block.Lines_("Hat-tricks", hat.Select(x =>
                {
                    var against = $"vs {x.m.Opponent} · {ShortDate(x.m.Date)}";
                    return new Line
                    {
                        Text = x.p.Name, Player = new Named { Name = x.p.Name, Text = x.p.Name }, Sub = against, SubClubs = new List<Named> { new() { Name = x.m.Opponent, Text = against } },
                        Value = $"{x.p.Goals} goals", Tone = "gold", Open = "match:" + x.m.Id,
                    };
                })), Matches(c.Ms.Count));
        }

        // ── Projections ────────────────────────────────────────────────

        private static void ProjectionsSection(TrackerPage page, Ctx c)
        {
            var tables = SeasonTables(c);
            if (tables.Count == 0) { StatCard(page, Block.Empty_("Projections", "Projections need a league table — open your league's table in FM."), true, "not read"); return; }
            var t = tables[^1];
            var games = SeasonGames(t);
            if (t.Played >= games) { StatCard(page, Block.Note_("Projections", "The league season is over — the table is final."), true, FromTable(t)); page.Blocks.Add(WideTable(t, c)); return; }
            var proj = t.Rows.Select(r => (r, pts: r.Played > 0 ? r.Points + r.Points / (double)r.Played * (games - r.Played) : r.Points))
                .OrderByDescending(x => x.pts).ThenByDescending(x => x.r.GoalDifference).ToList();
            var us = proj.FindIndex(x => ClubKey.Same(x.r.Team, c.Club));
            if (us >= 0)
                page.Blocks.Add(new Block
                {
                    Kind = "tiles",
                    Slot = "keytiles",
                    Tiles =
                    {
                        new Tile { Label = "Projected finish", Value = Standings.Ordinal(us + 1), Tone = "gold", Sub = $"now {Standings.Ordinal(proj[us].r.Position)}" },
                        new Tile { Label = "Projected points", Value = Math.Round(proj[us].pts).ToString(Inv), Sub = $"over {games} games" },
                    },
                });
            var b = new Block
            {
                Kind = "table",
                Title = $"Every club at its current pace over {games} games (a regular double round-robin; play-off splits aren't modelled)",
                Columns =
                {
                    new Column { Title = "#", Width = 34, Numeric = true }, new Column { Title = "Club" }, new Column { Title = "Now", Width = 60, Numeric = true },
                    new Column { Title = "P", Width = 40, Numeric = true }, new Column { Title = "Pace", Width = 60, Numeric = true }, new Column { Title = "Projected", Width = 85, Numeric = true },
                },
            };
            for (var i = 0; i < proj.Count; i++)
            {
                var (r, pts) = proj[i];
                b.Rows.Add(new TableRowView
                {
                    Cells = { (i + 1).ToString(Inv), r.Team, r.Points.ToString(Inv), r.Played.ToString(Inv), r.Played > 0 ? F2(r.Points / (double)r.Played) : "—", Math.Round(pts).ToString(Inv) },
                    Us = i == us,
                    Club = r.Team,
                });
            }
            WideCard(page, b, FromTable(t), "Each club's own points per game, repeated to the end — a pace, not a forecast.");
        }

        // ── Lineup & partnerships ──────────────────────────────────────

        private static void PartnershipsSection(TrackerPage page, Ctx c)
        {
            var pairs = c.Ms.SelectMany(m => m.Goals ?? new List<StoredGoal>()).Where(g => g.Assist != null && !g.OwnGoal && !g.Missed)
                .GroupBy(g => (g.Assist!, g.Scorer)).Select(g => (g.Key.Item1, g.Key.Item2, n: g.Count())).OrderByDescending(x => x.n).Take(10).ToList();
            if (pairs.Count > 0)
                StatCard(page, Block.Bars_("Goal partnerships", pairs.Select(p => new Bar
                {
                    Label = $"{p.Item1} → {p.Item2}", Value = p.n.ToString(Inv), Fraction = p.n / (double)pairs[0].n,
                    Players = new List<Named> { new() { Name = p.Item1, Text = p.Item1 + " →" }, new() { Name = p.Item2, Text = p.Item2 } },
                })), false, "assist → goal");
            var totals = Totals(c.Ms);
            var starters = totals.Where(t => t.Starts > 0).OrderByDescending(t => t.Starts).ThenByDescending(t => t.Minutes).Take(11).ToList();
            if (starters.Count > 0)
                StatCard(page, Block.Lines_("Most used XI", starters.Select(t => new Line { Text = t.Name, Sub = t.Minutes > 0 ? $"{t.Minutes} min" : null, Value = $"{t.Starts} of {c.Ms.Count}", Open = "player:" + t.Name })), true, $"starts of {Matches(c.Ms.Count)}");
            var minutes = totals.Where(t => t.Minutes > 0).OrderByDescending(t => t.Minutes).Take(10).ToList();
            var possible = c.Ms.Count * 90;
            if (minutes.Count > 0)
                StatCard(page, Block.Bars_("Minutes played", minutes.Select(t => new Bar { Label = t.Name, Value = t.Minutes.ToString(Inv), Fraction = Math.Min(1, t.Minutes / (double)possible), Open = "player:" + t.Name })), false, $"full bar = {possible} min");
            if (pairs.Count == 0 && starters.Count == 0) StatCard(page, Block.Empty_("Lineup & partnerships", "No goal this season names who set it up, and no match says who started.", "Both are kept when a match is recorded at the final whistle, or come from its report in FM."), true, Matches(c.Ms.Count));
        }

        // ── Rivals ─────────────────────────────────────────────────────

        private static void RivalsSection(TrackerPage page, Ctx c)
        {
            var b = new Block
            {
                Kind = "table",
                Title = "Every opponent this season",
                Columns =
                {
                    new Column { Title = "Opponent" }, new Column { Title = "P", Width = 40, Numeric = true }, new Column { Title = "W", Width = 40, Numeric = true },
                    new Column { Title = "D", Width = 40, Numeric = true }, new Column { Title = "L", Width = 40, Numeric = true }, new Column { Title = "Goals", Width = 70, Numeric = true },
                    new Column { Title = "All saves' meetings", Width = 150, Numeric = true },
                },
            };
            foreach (var g in c.Ms.GroupBy(m => ClubKey.Of(m.Opponent)).OrderByDescending(g => g.Count()).ThenBy(g => g.First().Opponent, StringComparer.Ordinal))
            {
                var l = g.ToList();
                var ever = c.All.Where(m => ClubKey.Of(m.Opponent) == g.Key).ToList();
                b.Rows.Add(new TableRowView
                {
                    Cells = { l[0].Opponent, l.Count.ToString(Inv), l.Count(m => ResultOf(m) == "W").ToString(Inv), l.Count(m => ResultOf(m) == "D").ToString(Inv), l.Count(m => ResultOf(m) == "L").ToString(Inv), $"{l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}", $"{ever.Count} · {Record(ever)}" },
                    Tones = { null, null, "pos", "muted", "neg", null, "muted" },
                    Open = "club:" + l[0].Opponent,
                });
            }
            StatCard(page, b, true, $"{b.Rows.Count} club{(b.Rows.Count == 1 ? "" : "s")} · {Matches(c.Ms.Count)}", "The last column counts the meetings in every save, not only this season's.");
            var managers = c.All.Where(m => !string.IsNullOrEmpty(m.OpponentManager)).GroupBy(m => NormName(m.OpponentManager)).Where(g => g.Count() >= 2)
                .OrderByDescending(g => g.Count()).Take(10).ToList();
            if (managers.Count > 0)
                StatCard(page, Block.Lines_("Managers faced most (whole save)", managers.Select(g => new Line
                {
                    Text = g.First().OpponentManager!, Sub = string.Join(", ", g.Select(m => m.Opponent).Distinct().Take(3)),
                    SubClubs = g.Select(m => m.Opponent).Distinct().Take(3).Select(x => new Named { Name = x, Text = x }).ToList(), Value = $"{g.Count()} · {Record(g)}", Open = "manager:" + g.First().OpponentManager,
                })), false, "met twice or more");
        }

        // ── Stadiums ───────────────────────────────────────────────────

        private static void StadiumsSection(TrackerPage page, Ctx c)
        {
            var at = c.Ms.Where(m => !string.IsNullOrEmpty(m.Stadium)).ToList();
            if (at.Count == 0) { StatCard(page, Block.Empty_("Stadiums", "No stadium known yet — it comes from each match's Full-Time Report."), true, $"0 of {Matches(c.Ms.Count)}"); return; }
            var b = new Block
            {
                Kind = "table",
                Title = $"Where we played ({at.Count} of {c.Ms.Count} matches)",
                Columns =
                {
                    new Column { Title = "Stadium" }, new Column { Title = "P", Width = 40, Numeric = true }, new Column { Title = "Record", Width = 120, Numeric = true },
                    new Column { Title = "Goals", Width = 70, Numeric = true },
                },
            };
            foreach (var g in at.GroupBy(m => m.Stadium!.Trim()).OrderByDescending(g => g.Count(m => m.Venue == "home")).ThenByDescending(g => g.Count()))
            {
                var l = g.ToList();
                b.Rows.Add(new TableRowView
                {
                    Cells = { g.Key + (l.All(m => m.Venue == "home") ? "  (home)" : ""), l.Count.ToString(Inv), Record(l), $"{l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}" },
                    Open = "stadium:" + g.Key,
                });
            }
            var unknown = c.Ms.Count - at.Count;
            WideCard(page, b, $"{b.Rows.Count} ground{(b.Rows.Count == 1 ? "" : "s")}", unknown == 0 ? "" : $"{Matches(unknown)} with no stadium known yet — it comes from each match's Full-Time Report.");
        }
    }
}
