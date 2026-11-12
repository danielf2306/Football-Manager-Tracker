using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// The Tracker window's pages, built from the local history — the app's Home / Matches /
    /// Squad / Stats / Records tabs, plus a match, a player and a club opened from them.
    /// Pure: the plugin only draws what this returns (TrackerWindow.cs). English only — FM
    /// draws Hebrew back to front.
    /// </summary>
    public static class TrackerBuilder
    {
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        // ── small helpers ───────────────────────────────────────────────

        public static string ResultOf(StoredMatch m) => m.GoalsFor > m.GoalsAgainst ? "W" : m.GoalsFor < m.GoalsAgainst ? "L" : "D";
        private static string ToneOf(string r) => r == "W" ? "pos" : r == "L" ? "neg" : "muted";
        private static string VenueLetter(string v) => v == "home" ? "H" : v == "away" ? "A" : "N";
        private static string F1(double x) => (Math.Floor(x * 10 + 0.5) / 10).ToString("0.0", Inv);
        private static string F2(double x) => (Math.Floor(x * 100 + 0.5) / 100).ToString("0.00", Inv);

        public static string ShortDate(string? date) =>
            date != null && DateTime.TryParseExact(date.Length >= 10 ? date.Substring(0, 10) : date, "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d)
                ? d.ToString("d MMM yy", Inv) : "—";

        private static string DayDate(string? date) =>
            date != null && DateTime.TryParseExact(date.Length >= 10 ? date.Substring(0, 10) : date, "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d)
                ? d.ToString("ddd d MMM", Inv) : "—";

        public static string? SeasonOf(StoredMatch m) => PanelBuilder.SeasonOf(m);

        /// <summary>Oldest first: by date, undated ones by when they were stored.</summary>
        public static List<StoredMatch> Chrono(IEnumerable<StoredMatch> ms) =>
            ms.OrderBy(m => m.Date ?? "9999").ThenBy(m => m.RecordedAt ?? "").ToList();

        private static string Record(IEnumerable<StoredMatch> ms)
        {
            var l = ms.ToList();
            return $"W{l.Count(m => ResultOf(m) == "W")} D{l.Count(m => ResultOf(m) == "D")} L{l.Count(m => ResultOf(m) == "L")}";
        }

        private static Line MatchLine(StoredMatch m) => new()
        {
            Text = $"{m.Opponent} ({VenueLetter(m.Venue)})",
            Sub = string.Join(" · ", new[] { m.Competition, ShortDate(m.Date) }.Where(x => !string.IsNullOrEmpty(x))),
            Value = $"{m.GoalsFor}-{m.GoalsAgainst}",
            Tone = ToneOf(ResultOf(m)),
            Open = "match:" + m.Id,
        };

        /// <summary>One player across matches — keyed by FM id when the rows carry one, else by name.</summary>
        public sealed class PlayerTotals
        {
            public string Name = "";
            public int? FmId;
            /// <summary>Subs = appearances off the bench (Started false); a row with no start / sub info counts in neither.</summary>
            public int Apps, Starts, Subs, Minutes, Goals, Assists, Yellow, Red, Rated;
            public double RatingSum;
            public double? Avg => Rated > 0 ? RatingSum / Rated : null;
        }

        public static List<PlayerTotals> Totals(IEnumerable<StoredMatch> ms)
        {
            var byKey = new Dictionary<string, PlayerTotals>();
            var idOfName = new Dictionary<string, string>();
            foreach (var m in ms)
                foreach (var p in m.Players)
                {
                    var nameKey = "n:" + NormName(p.Name);
                    string key;
                    if (p.FmId != null) { key = "id:" + p.FmId; idOfName[nameKey] = key; }
                    else key = idOfName.TryGetValue(nameKey, out var k) ? k : nameKey;
                    if (!byKey.TryGetValue(key, out var t)) byKey[key] = t = new PlayerTotals { Name = p.Name, FmId = p.FmId };
                    t.Apps++;
                    if (p.Started == true) t.Starts++;
                    else if (p.Started == false) t.Subs++;
                    t.Minutes += p.Minutes ?? 0;
                    t.Goals += p.Goals;
                    t.Assists += p.Assists;
                    t.Yellow += p.Yellow ?? 0;
                    t.Red += p.Red ?? 0;
                    if (p.Rating > 0) { t.Rated++; t.RatingSum += p.Rating.Value; }
                }
            // A row stored by name before its FM id was known joins the id's row.
            foreach (var (nameKey, idKey) in idOfName)
                if (byKey.TryGetValue(nameKey, out var loose) && byKey.TryGetValue(idKey, out var t))
                {
                    t.Apps += loose.Apps; t.Starts += loose.Starts; t.Subs += loose.Subs; t.Minutes += loose.Minutes; t.Goals += loose.Goals; t.Assists += loose.Assists;
                    t.Yellow += loose.Yellow; t.Red += loose.Red; t.Rated += loose.Rated; t.RatingSum += loose.RatingSum;
                    byKey.Remove(nameKey);
                }
            return byKey.Values.ToList();
        }

        // ── the page ────────────────────────────────────────────────────

        public static TrackerPage Build(History h, string saveKey, string club, string? season, string tab, string? open, string? today)
        {
            var save = h.Saves.FirstOrDefault(s => s.Key == saveKey);
            var all = Chrono(h.Matches.Where(m => m.SaveKey == saveKey));
            if (club.Length == 0) club = save?.Club ?? all.LastOrDefault()?.Club ?? "";
            var seasons = all.Select(SeasonOf).Where(s => s != null).Select(s => s!).Distinct().OrderByDescending(s => s, StringComparer.Ordinal).ToList();
            var current = Store.SeasonOf(today);
            if (current != null && !seasons.Contains(current)) seasons.Insert(0, current);
            if (season == null || !seasons.Contains(season)) season = seasons.FirstOrDefault();
            var inSeason = all.Where(m => SeasonOf(m) == season).ToList();

            var page = new TrackerPage
            {
                Title = club.Length > 0 ? club : "FM Match Data",
                Subtitle = string.Join(" · ", new[] { season, save?.Name }.Where(x => !string.IsNullOrEmpty(x))),
                Seasons = seasons,
                Season = season,
                Tab = Tabs.All.Any(t => t.Id == tab) ? tab : "home",
            };
            if (all.Count == 0 && open == null)
            {
                page.Blocks.Add(Block.Note_("No matches yet", "Play a match — it's recorded at the final whistle. Your history from the app comes in once from import.json (see the plugin's README)."));
                return page;
            }

            if (open != null && OpenPage(page, h, saveKey, all, inSeason, open)) return page;
            switch (page.Tab)
            {
                case "matches": MatchesTab(page, inSeason); break;
                case "squad": SquadTab(page, h, saveKey, inSeason); break;
                case "stats": StatsTab(page, inSeason); break;
                case "records": RecordsTab(page, h, saveKey, all); break;
                default: HomeTab(page, h, saveKey, club, season, all, inSeason, today); break;
            }
            return page;
        }

        // ── Home ────────────────────────────────────────────────────────

        private static void HomeTab(TrackerPage page, History h, string saveKey, string club, string? season, List<StoredMatch> all, List<StoredMatch> ms, string? today)
        {
            var w = ms.Count(m => ResultOf(m) == "W");
            var d = ms.Count(m => ResultOf(m) == "D");
            var l = ms.Count(m => ResultOf(m) == "L");
            var tiles = new Block { Kind = "tiles" };
            tiles.Tiles.Add(new Tile { Label = "Played", Value = ms.Count.ToString(Inv) });
            tiles.Tiles.Add(new Tile { Label = "Won", Value = w.ToString(Inv), Tone = "pos" });
            tiles.Tiles.Add(new Tile { Label = "Drawn", Value = d.ToString(Inv), Tone = "muted" });
            tiles.Tiles.Add(new Tile { Label = "Lost", Value = l.ToString(Inv), Tone = "neg" });
            tiles.Tiles.Add(new Tile { Label = "Goals", Value = $"{ms.Sum(m => m.GoalsFor)}–{ms.Sum(m => m.GoalsAgainst)}" });
            var table = LeagueTable(h, saveKey, season, club);
            var us = table?.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, club));
            if (us != null) tiles.Tiles.Add(new Tile { Label = table!.Competition, Value = Standings.Ordinal(us.Position), Sub = $"{us.Points} pts", Tone = "gold" });
            page.Blocks.Add(tiles);

            if (ms.Count > 0) page.Blocks.Add(new Block { Kind = "form", Title = "Form", Form = string.Concat(ms.TakeLast(10).Select(ResultOf)) });

            var next = h.Fixtures.Where(f => f.SaveKey == saveKey && (today == null || string.CompareOrdinal(f.Date, today) >= 0))
                .OrderBy(f => f.Date, StringComparer.Ordinal).Take(5).ToList();
            if (next.Count > 0)
                page.Blocks.Add(Block.Lines_("Next matches", next.Select(f =>
                {
                    var met = all.Where(m => ClubKey.Same(m.Opponent, f.Opponent)).ToList();
                    return new Line
                    {
                        Text = $"{(f.Venue == "away" ? "at " : "vs ")}{f.Opponent}",
                        Sub = string.Join(" · ", new[] { f.Competition, DayDate(f.Date) + (f.Kickoff != null ? ", " + f.Kickoff : "") }.Where(x => !string.IsNullOrEmpty(x))),
                        Value = met.Count > 0 ? Record(met) : "first meeting",
                        Tone = met.Count > 0 ? null : "muted",
                        Open = "club:" + f.Opponent,
                    };
                })));

            if (ms.Count > 0) page.Blocks.Add(Block.Lines_("Latest results", ms.AsEnumerable().Reverse().Take(5).Select(MatchLine)));

            var totals = Totals(ms);
            var scorers = totals.Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).Take(5).ToList();
            if (scorers.Count > 0)
                page.Blocks.Add(Block.Lines_("Top scorers", scorers.Select(t => new Line
                {
                    Text = t.Name, Sub = $"{t.Assists} assists · {t.Apps} apps", Value = t.Goals.ToString(Inv), Open = "player:" + t.Name,
                })));

            if (table != null) page.Blocks.Add(TableBlock(table, club));
        }

        /// <summary>The latest read of our league's table this season (the one we're in, not a UEFA phase or a cup group).</summary>
        public static StoredTable? LeagueTable(History h, string saveKey, string? season, string club) =>
            h.Tables.Where(t => t.SaveKey == saveKey && t.Season == season && t.Group == null && Competitions.Uefa(t.Competition) == null
                    && t.Rows.Any(r => ClubKey.Same(r.Team, club)))
                .OrderByDescending(t => t.Played).ThenByDescending(t => t.ReadAt ?? "").FirstOrDefault();

        private static Block TableBlock(StoredTable t, string club)
        {
            var b = new Block
            {
                Kind = "table",
                Title = $"{t.Competition}{(t.Group != null ? " · " + t.Group : "")} — after {t.Played} games",
                Columns =
                {
                    new Column { Title = "#", Width = 34, Numeric = true }, new Column { Title = "Club" },
                    new Column { Title = "P", Width = 40, Numeric = true }, new Column { Title = "W", Width = 40, Numeric = true },
                    new Column { Title = "D", Width = 40, Numeric = true }, new Column { Title = "L", Width = 40, Numeric = true },
                    new Column { Title = "GD", Width = 50, Numeric = true }, new Column { Title = "Pts", Width = 50, Numeric = true },
                },
            };
            foreach (var r in t.Rows)
            {
                b.Rows.Add(new TableRowView
                {
                    Cells = { r.Position.ToString(Inv), r.Team, r.Played.ToString(Inv), (r.Won ?? 0).ToString(Inv), (r.Drawn ?? 0).ToString(Inv), (r.Lost ?? 0).ToString(Inv), (r.GoalDifference > 0 ? "+" : "") + r.GoalDifference.ToString(Inv), r.Points.ToString(Inv) },
                    Us = ClubKey.Same(r.Team, club),
                    Open = ClubKey.Same(r.Team, club) ? null : "club:" + r.Team,
                });
            }
            return b;
        }

        // ── Matches ─────────────────────────────────────────────────────

        private static void MatchesTab(TrackerPage page, List<StoredMatch> ms)
        {
            if (ms.Count == 0) { page.Blocks.Add(Block.Note_("Matches", "No matches this season yet.")); return; }
            var b = new Block
            {
                Kind = "table",
                Title = $"{ms.Count} matches · {Record(ms)}",
                Columns =
                {
                    new Column { Title = "Date", Width = 90 }, new Column { Title = "Competition", Width = 170 }, new Column { Title = "Opponent" },
                    new Column { Title = "", Width = 30 }, new Column { Title = "Score", Width = 60, Numeric = true },
                },
            };
            foreach (var m in ms.AsEnumerable().Reverse())
            {
                var tone = ToneOf(ResultOf(m));
                b.Rows.Add(new TableRowView
                {
                    Cells = { ShortDate(m.Date), m.Competition ?? "", m.Opponent, VenueLetter(m.Venue), $"{m.GoalsFor}-{m.GoalsAgainst}" },
                    Tones = { null, "muted", null, "muted", tone },
                    Open = "match:" + m.Id,
                });
            }
            page.Blocks.Add(b);
        }

        // ── Squad ───────────────────────────────────────────────────────

        private static void SquadTab(TrackerPage page, History h, string saveKey, List<StoredMatch> ms)
        {
            var totals = Totals(ms).OrderByDescending(t => t.Apps).ThenByDescending(t => t.Minutes).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
            if (totals.Count > 0)
            {
                var b = new Block
                {
                    Kind = "table",
                    Title = $"{totals.Count} players used",
                    Columns =
                    {
                        new Column { Title = "Player" }, new Column { Title = "Apps (sub)", Width = 85, Numeric = true }, new Column { Title = "Min", Width = 60, Numeric = true },
                        new Column { Title = "G", Width = 40, Numeric = true }, new Column { Title = "A", Width = 40, Numeric = true },
                        new Column { Title = "Avg", Width = 55, Numeric = true }, new Column { Title = "YC", Width = 40, Numeric = true },
                    },
                };
                foreach (var t in totals)
                    b.Rows.Add(new TableRowView
                    {
                        Cells = { t.Name, $"{t.Apps}{(t.Subs > 0 ? $" ({t.Subs})" : "")}", t.Minutes > 0 ? t.Minutes.ToString(Inv) : "—", t.Goals.ToString(Inv), t.Assists.ToString(Inv), t.Avg is double a ? F2(a) : "—", t.Yellow.ToString(Inv) },
                        Tones = { null, null, "muted", t.Goals > 0 ? "pos" : "muted", t.Assists > 0 ? "pos" : "muted", t.Avg >= 7.2 ? "gold" : null, t.Yellow > 0 ? null : "muted" },
                        Open = "player:" + t.Name,
                    });
                page.Blocks.Add(b);
            }
            // The squad FM showed last, players who haven't played yet.
            var squad = h.Squads.FirstOrDefault(s => s.SaveKey == saveKey);
            if (squad != null)
            {
                var playedIds = new HashSet<long>(totals.Where(t => t.FmId != null).Select(t => (long)t.FmId!.Value));
                var playedNames = new HashSet<string>(totals.Select(t => NormName(t.Name)));
                var idle = squad.Players.Where(p => !playedIds.Contains(p.FmId) && !playedNames.Contains(NormName(p.Name)) && !playedNames.Contains(NormName(AppName(p.Name))))
                    .OrderBy(p => p.Shirt ?? 999).ToList();
                if (idle.Count > 0)
                    page.Blocks.Add(Block.Lines_("Not played yet", idle.Select(p => new Line
                    {
                        Text = (p.Shirt != null ? $"{p.Shirt}. " : "") + p.Name, Value = string.Join(", ", p.Positions), Tone = "muted", Open = "player:" + p.Name,
                    })));
            }
            if (totals.Count == 0 && squad == null) page.Blocks.Add(Block.Note_("Squad", "No players this season yet — they come in with the first match, or open Squad → First Team in FM."));
        }

        // ── Stats ───────────────────────────────────────────────────────

        private static void StatsTab(TrackerPage page, List<StoredMatch> ms)
        {
            if (ms.Count == 0) { page.Blocks.Add(Block.Note_("Stats", "No matches this season yet.")); return; }
            string Rec(IEnumerable<StoredMatch> x)
            {
                var l = x.ToList();
                return $"{l.Count}  ·  {Record(l)}  ·  {l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}";
            }
            page.Blocks.Add(Block.Lines_("By competition", ms.GroupBy(m => m.Competition ?? "Other").OrderByDescending(g => g.Count())
                .Select(g => new Line { Text = g.Key, Value = Rec(g) })));
            page.Blocks.Add(Block.Lines_("Home and away", new[] { ("home", "Home"), ("away", "Away"), ("neutral", "Neutral") }
                .Where(v => ms.Any(m => m.Venue == v.Item1)).Select(v => new Line { Text = v.Item2, Value = Rec(ms.Where(m => m.Venue == v.Item1)) })));

            var n = ms.Count;
            page.Blocks.Add(Block.Lines_("Goals", new[]
            {
                new Line { Text = "Scored per game", Value = F2(ms.Sum(m => m.GoalsFor) / (double)n) },
                new Line { Text = "Conceded per game", Value = F2(ms.Sum(m => m.GoalsAgainst) / (double)n) },
                new Line { Text = "Clean sheets", Value = ms.Count(m => m.GoalsAgainst == 0).ToString(Inv), Tone = "pos" },
                new Line { Text = "Failed to score", Value = ms.Count(m => m.GoalsFor == 0).ToString(Inv), Tone = "neg" },
                new Line { Text = "Both teams scored", Value = ms.Count(m => m.GoalsFor > 0 && m.GoalsAgainst > 0).ToString(Inv) },
            }));

            // When the goals come, ours and theirs, from the matches whose goals are known.
            var ours = ms.SelectMany(m => m.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).ToList();
            var theirs = ms.SelectMany(m => m.TheirGoals ?? new List<StoredTheirGoal>()).ToList();
            if (ours.Count + theirs.Count > 0)
            {
                var bands = new[] { (1, 15, "1–15'"), (16, 30, "16–30'"), (31, 45, "31–45'"), (46, 60, "46–60'"), (61, 75, "61–75'"), (76, 90, "76–90'"), (91, 200, "90+ / ET") };
                int Band(int minute) => Array.FindIndex(bands, b => minute >= b.Item1 && minute <= b.Item2);
                page.Blocks.Add(Block.Lines_("When the goals come (for – against)", bands.Select((b, i) => new Line
                {
                    Text = b.Item3, Value = $"{ours.Count(g => Band(Math.Max(1, g.Minute)) == i)} – {theirs.Count(g => Band(Math.Max(1, g.Minute)) == i)}",
                })));
                var pens = ours.Count(g => g.Penalty);
                var og = ours.Count(g => g.OwnGoal);
                if (pens + og > 0) page.Blocks.Add(Block.Lines_("Our goals", new[]
                {
                    new Line { Text = "Penalties scored", Value = pens.ToString(Inv) },
                    new Line { Text = "Own goals in our favour", Value = og.ToString(Inv) },
                }));
            }

            // Both teams' FM numbers, per game over the matches that carry each.
            var withStats = ms.Where(m => m.TeamStats != null).ToList();
            if (withStats.Count > 0)
            {
                var keys = new[]
                {
                    ("possession", "Possession", "%"), ("xg", "xG", ""), ("shots", "Shots", ""), ("shotsOnTarget", "On target", ""),
                    ("clearCutChances", "Clear-cut chances", ""), ("passAccuracy", "Pass accuracy", "%"), ("corners", "Corners", ""),
                    ("fouls", "Fouls", ""), ("distance", "Distance (km)", ""),
                };
                var lines = new List<Line>();
                foreach (var (key, label, unit) in keys)
                {
                    var us = withStats.Where(m => m.TeamStats!.Us.ContainsKey(key)).Select(m => m.TeamStats!.Us[key]).ToList();
                    var them = withStats.Where(m => m.TeamStats!.Them.ContainsKey(key)).Select(m => m.TeamStats!.Them[key]).ToList();
                    if (us.Count == 0) continue;
                    string Avg(List<double> v) => v.Count == 0 ? "—" : (key == "xg" ? F2(v.Average()) : F1(v.Average())) + unit;
                    lines.Add(new Line { Text = label, Value = $"{Avg(us)}  –  {Avg(them)}" });
                }
                if (lines.Count > 0) page.Blocks.Add(Block.Lines_($"Per game, us – them ({withStats.Count} matches with FM stats)", lines));
            }

            var totals = Totals(ms);
            var assisters = totals.Where(t => t.Assists > 0).OrderByDescending(t => t.Assists).ThenByDescending(t => t.Goals).Take(5).ToList();
            if (assisters.Count > 0) page.Blocks.Add(Block.Lines_("Top assists", assisters.Select(t => new Line { Text = t.Name, Value = t.Assists.ToString(Inv), Open = "player:" + t.Name })));
            var minRated = Math.Max(3, n / 4);
            var best = totals.Where(t => t.Rated >= minRated).OrderByDescending(t => t.Avg).Take(5).ToList();
            if (best.Count > 0) page.Blocks.Add(Block.Lines_($"Best average rating ({minRated}+ rated games)", best.Select(t => new Line { Text = t.Name, Sub = $"{t.Rated} games", Value = F2(t.Avg!.Value), Tone = "gold", Open = "player:" + t.Name })));
        }

        // ── Records (the whole save) ────────────────────────────────────

        public sealed class Run { public int Length; public string? From, To; }

        /// <summary>The longest run of matches (oldest first) that pass <paramref name="keep"/>.</summary>
        public static Run Longest(IList<StoredMatch> chrono, Func<StoredMatch, bool> keep)
        {
            var best = new Run();
            int len = 0; string? from = null;
            foreach (var m in chrono)
            {
                if (keep(m)) { if (len++ == 0) from = m.Date; if (len > best.Length) best = new Run { Length = len, From = from, To = m.Date }; }
                else len = 0;
            }
            return best;
        }

        private static void RecordsTab(TrackerPage page, History h, string saveKey, List<StoredMatch> all)
        {
            var lines = new List<Line>();
            var bigWin = all.Where(m => m.GoalsFor > m.GoalsAgainst).OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).FirstOrDefault();
            if (bigWin != null) lines.Add(new Line { Text = "Biggest win", Sub = $"{bigWin.Opponent} ({VenueLetter(bigWin.Venue)}) · {ShortDate(bigWin.Date)}", Value = $"{bigWin.GoalsFor}-{bigWin.GoalsAgainst}", Tone = "pos", Open = "match:" + bigWin.Id });
            var bigLoss = all.Where(m => m.GoalsFor < m.GoalsAgainst).OrderByDescending(m => m.GoalsAgainst - m.GoalsFor).ThenByDescending(m => m.GoalsAgainst).FirstOrDefault();
            if (bigLoss != null) lines.Add(new Line { Text = "Heaviest defeat", Sub = $"{bigLoss.Opponent} ({VenueLetter(bigLoss.Venue)}) · {ShortDate(bigLoss.Date)}", Value = $"{bigLoss.GoalsFor}-{bigLoss.GoalsAgainst}", Tone = "neg", Open = "match:" + bigLoss.Id });
            var most = all.OrderByDescending(m => m.GoalsFor + m.GoalsAgainst).FirstOrDefault();
            if (most != null) lines.Add(new Line { Text = "Most goals in a match", Sub = $"{most.Opponent} · {ShortDate(most.Date)}", Value = $"{most.GoalsFor}-{most.GoalsAgainst}", Open = "match:" + most.Id });
            if (lines.Count > 0) page.Blocks.Add(Block.Lines_("Results", lines));

            string Span(Run r) => r.Length == 0 ? "" : $"{ShortDate(r.From)} – {ShortDate(r.To)}";
            var dated = all.Where(m => m.Date != null).ToList();
            var runs = new[]
            {
                ("Wins in a row", Longest(dated, m => ResultOf(m) == "W"), "pos"),
                ("Unbeaten run", Longest(dated, m => ResultOf(m) != "L"), "pos"),
                ("Clean sheets in a row", Longest(dated, m => m.GoalsAgainst == 0), "pos"),
                ("Scoring in a row", Longest(dated, m => m.GoalsFor > 0), "pos"),
                ("Games without a win", Longest(dated, m => ResultOf(m) != "W"), "neg"),
            };
            page.Blocks.Add(Block.Lines_("Runs", runs.Where(r => r.Item2.Length > 0).Select(r => new Line { Text = r.Item1, Sub = Span(r.Item2), Value = r.Item2.Length.ToString(Inv), Tone = r.Item3 })));

            var totals = Totals(all);
            Block Top(string title, Func<PlayerTotals, int> by, string unit) => Block.Lines_(title,
                totals.Where(t => by(t) > 0).OrderByDescending(by).ThenBy(t => t.Name, StringComparer.Ordinal).Take(8)
                    .Select(t => new Line { Text = t.Name, Value = by(t).ToString(Inv), Sub = unit.Length > 0 ? $"{t.Apps} apps" : null, Open = "player:" + t.Name }));
            if (totals.Any(t => t.Goals > 0)) page.Blocks.Add(Top("All-time top scorers", t => t.Goals, "apps"));
            if (totals.Any(t => t.Assists > 0)) page.Blocks.Add(Top("Most assists", t => t.Assists, "apps"));
            page.Blocks.Add(Top("Most appearances", t => t.Apps, ""));

            var seasons = new Block
            {
                Kind = "table",
                Title = "Season by season",
                Columns =
                {
                    new Column { Title = "Season" }, new Column { Title = "P", Width = 45, Numeric = true }, new Column { Title = "W", Width = 45, Numeric = true },
                    new Column { Title = "D", Width = 45, Numeric = true }, new Column { Title = "L", Width = 45, Numeric = true },
                    new Column { Title = "Goals", Width = 70, Numeric = true }, new Column { Title = "League", Width = 90, Numeric = true },
                },
            };
            foreach (var g in all.GroupBy(SeasonOf).Where(g => g.Key != null).OrderByDescending(g => g.Key, StringComparer.Ordinal))
            {
                var l = g.ToList();
                var club = l.Last().Club;
                var t = LeagueTable(h, saveKey, g.Key, club);
                var pos = t?.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, club))?.Position;
                seasons.Rows.Add(new TableRowView
                {
                    Cells = { g.Key!, l.Count.ToString(Inv), l.Count(m => ResultOf(m) == "W").ToString(Inv), l.Count(m => ResultOf(m) == "D").ToString(Inv), l.Count(m => ResultOf(m) == "L").ToString(Inv), $"{l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}", pos != null ? Standings.Ordinal(pos.Value) : "—" },
                    Tones = { null, null, "pos", "muted", "neg", null, pos == 1 ? "gold" : null },
                });
            }
            page.Blocks.Add(seasons);
        }

        // ── opened pages ────────────────────────────────────────────────

        private static bool OpenPage(TrackerPage page, History h, string saveKey, List<StoredMatch> all, List<StoredMatch> inSeason, string open)
        {
            var i = open.IndexOf(':');
            if (i < 0) return false;
            var kind = open.Substring(0, i);
            var arg = open.Substring(i + 1);
            switch (kind)
            {
                case "match":
                    var m = all.FirstOrDefault(x => x.Id == arg);
                    if (m == null) return false;
                    MatchPage(page, m);
                    return true;
                case "player":
                    PlayerPage(page, all, arg);
                    return true;
                case "club":
                    ClubPage(page, all, arg);
                    return true;
            }
            return false;
        }

        private static void MatchPage(TrackerPage page, StoredMatch m)
        {
            page.Detail = true;
            page.Title = m.Venue == "away" ? $"{m.Opponent} {m.GoalsAgainst}-{m.GoalsFor} {m.Club}" : $"{m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}";
            page.Subtitle = string.Join(" · ", new[] { m.Competition, DayDate(m.Date), m.Stadium }.Where(x => !string.IsNullOrEmpty(x)));

            var moments = new List<(int Minute, Line Line)>();
            foreach (var g in m.Goals ?? new List<StoredGoal>())
                moments.Add((g.Minute, new Line
                {
                    Text = $"{g.Minute}'  {g.Scorer}{(g.OwnGoal ? " (o.g.)" : "")}{(g.Penalty && !g.Missed ? " (pen)" : "")}{(g.Missed ? " — penalty missed" : "")}",
                    Sub = g.Assist != null ? "assist: " + g.Assist : null,
                    Tone = g.Missed ? "muted" : "pos",
                    Open = g.OwnGoal ? null : "player:" + g.Scorer,
                }));
            foreach (var g in m.TheirGoals ?? new List<StoredTheirGoal>())
                moments.Add((g.Minute, new Line { Text = $"{g.Minute}'  {g.Scorer}{(g.Penalty ? " (pen)" : "")}", Sub = m.Opponent, Tone = "neg" }));
            foreach (var p in m.Players.Where(p => p.Red > 0))
                moments.Add((p.RedMinute ?? 999, new Line { Text = $"{(p.RedMinute != null ? p.RedMinute + "'  " : "")}{p.Name} — sent off", Tone = "neg" }));
            if (moments.Count > 0) page.Blocks.Add(Block.Lines_("Key moments", moments.OrderBy(x => x.Minute).Select(x => x.Line)));
            else if (m.TheirScorers.Count > 0) page.Blocks.Add(Block.Lines_("Their scorers", m.TheirScorers.Select(s => new Line { Text = s, Tone = "neg" })));

            if (m.Players.Count > 0)
            {
                var b = new Block
                {
                    Kind = "table",
                    Title = "Players",
                    Columns =
                    {
                        new Column { Title = "Player" }, new Column { Title = "Min", Width = 55, Numeric = true }, new Column { Title = "G", Width = 40, Numeric = true },
                        new Column { Title = "A", Width = 40, Numeric = true }, new Column { Title = "Rating", Width = 65, Numeric = true }, new Column { Title = "Cards", Width = 60, Numeric = true },
                    },
                };
                foreach (var p in m.Players.OrderByDescending(p => p.Started == true).ThenByDescending(p => p.Minutes ?? 0))
                {
                    var cards = (p.Yellow > 0 ? "Y" : "") + (p.Red > 0 ? "R" : "");
                    b.Rows.Add(new TableRowView
                    {
                        Cells = { p.Name + (p.Started == false ? " (sub)" : ""), p.Minutes?.ToString(Inv) ?? "—", p.Goals.ToString(Inv), p.Assists.ToString(Inv), p.Rating is double r ? F2(r) : "—", cards.Length > 0 ? cards : "" },
                        Tones = { null, "muted", p.Goals > 0 ? "pos" : "muted", p.Assists > 0 ? "pos" : "muted", p.Rating >= 7.5 ? "gold" : null, p.Red > 0 ? "neg" : "muted" },
                        Open = "player:" + p.Name,
                    });
                }
                page.Blocks.Add(b);
            }

            if (m.TeamStats != null && m.TeamStats.Us.Count > 0)
            {
                var keys = new[]
                {
                    ("possession", "Possession", "%"), ("xg", "xG", ""), ("shots", "Shots", ""), ("shotsOnTarget", "On target", ""), ("clearCutChances", "Clear-cut chances", ""),
                    ("passAccuracy", "Pass accuracy", "%"), ("corners", "Corners", ""), ("fouls", "Fouls", ""), ("offsides", "Offsides", ""), ("distance", "Distance (km)", ""),
                };
                string V(Dictionary<string, double> d, string k, string unit) => d.TryGetValue(k, out var v) ? (k == "xg" ? F2(v) : (v % 1 == 0 ? v.ToString("0", Inv) : F1(v))) + unit : "—";
                page.Blocks.Add(Block.Lines_($"Match stats · {m.Club} – {m.Opponent}", keys.Where(k => m.TeamStats.Us.ContainsKey(k.Item1) || m.TeamStats.Them.ContainsKey(k.Item1))
                    .Select(k => new Line { Text = k.Item2, Value = $"{V(m.TeamStats.Us, k.Item1, k.Item3)}  –  {V(m.TeamStats.Them, k.Item1, k.Item3)}" })));
            }

            var info = new List<Line>();
            if (m.Potm != null) info.Add(new Line { Text = "Player of the match", Value = m.Potm + (m.PotmRating != null ? $" ({F2(m.PotmRating.Value)})" : ""), Tone = "gold" });
            if (m.OpponentManager != null) info.Add(new Line { Text = "Their manager", Value = m.OpponentManager });
            if (m.Attendance != null) info.Add(new Line { Text = "Attendance", Value = m.Attendance.Value.ToString("N0", Inv) });
            if (m.Weather != null) info.Add(new Line { Text = "Weather", Value = m.Weather });
            if (info.Count > 0) page.Blocks.Add(Block.Lines_("Match facts", info));
        }

        private static void PlayerPage(TrackerPage page, List<StoredMatch> all, string name)
        {
            page.Detail = true;
            var key = NormName(name);
            bool Is(StoredPlayer p) => NormName(p.Name) == key || NormName(AppName(p.Name)) == NormName(AppName(name));
            var ids = new HashSet<int>(all.SelectMany(m => m.Players).Where(Is).Where(p => p.FmId != null).Select(p => p.FmId!.Value));
            bool Mine(StoredPlayer p) => (p.FmId != null && ids.Contains(p.FmId.Value)) || Is(p);
            var games = all.Where(m => m.Players.Any(Mine)).ToList();
            page.Title = name;
            var full = games.SelectMany(m => m.Players).Where(Mine).Select(p => p.FullName).FirstOrDefault(f => f != null);
            page.Subtitle = full != null && full != name ? full : "";
            if (games.Count == 0) { page.Blocks.Add(Block.Note_("No matches", "He hasn't played a recorded match in this save yet.")); return; }

            var t = Totals(games.Select(m => new StoredMatch { Players = m.Players.Where(Mine).ToList() })).First();
            var tiles = new Block { Kind = "tiles" };
            tiles.Tiles.Add(new Tile { Label = "Apps", Value = t.Apps.ToString(Inv), Sub = t.Starts > 0 ? $"{t.Starts} starts" : null });
            tiles.Tiles.Add(new Tile { Label = "Goals", Value = t.Goals.ToString(Inv), Tone = "pos" });
            tiles.Tiles.Add(new Tile { Label = "Assists", Value = t.Assists.ToString(Inv), Tone = "pos" });
            if (t.Avg != null) tiles.Tiles.Add(new Tile { Label = "Avg rating", Value = F2(t.Avg.Value), Tone = "gold" });
            if (t.Minutes > 0) tiles.Tiles.Add(new Tile { Label = "Minutes", Value = t.Minutes.ToString(Inv), Sub = t.Minutes >= 90 ? $"{F2((t.Goals + t.Assists) * 90.0 / t.Minutes)} G+A per 90" : null });
            page.Blocks.Add(tiles);

            var bySeason = new Block
            {
                Kind = "table",
                Title = "By season",
                Columns =
                {
                    new Column { Title = "Season" }, new Column { Title = "Apps", Width = 55, Numeric = true }, new Column { Title = "G", Width = 45, Numeric = true },
                    new Column { Title = "A", Width = 45, Numeric = true }, new Column { Title = "Avg", Width = 60, Numeric = true },
                },
            };
            foreach (var g in games.GroupBy(SeasonOf).OrderByDescending(g => g.Key ?? "", StringComparer.Ordinal))
            {
                var s = Totals(g.Select(m => new StoredMatch { Players = m.Players.Where(Mine).ToList() })).First();
                bySeason.Rows.Add(new TableRowView { Cells = { g.Key ?? "—", s.Apps.ToString(Inv), s.Goals.ToString(Inv), s.Assists.ToString(Inv), s.Avg is double a ? F2(a) : "—" } });
            }
            page.Blocks.Add(bySeason);

            page.Blocks.Add(Block.Lines_("Last matches", games.AsEnumerable().Reverse().Take(10).Select(m =>
            {
                var p = m.Players.First(Mine);
                var line = MatchLine(m);
                var bits = new List<string>();
                if (p.Goals > 0) bits.Add($"{p.Goals} G");
                if (p.Assists > 0) bits.Add($"{p.Assists} A");
                if (p.Rating > 0) bits.Add(F2(p.Rating!.Value));
                line.Sub = string.Join(" · ", new[] { line.Sub, string.Join("  ", bits) }.Where(x => !string.IsNullOrEmpty(x)));
                return line;
            })));
        }

        private static void ClubPage(TrackerPage page, List<StoredMatch> all, string club)
        {
            page.Detail = true;
            page.Title = club;
            var met = all.Where(m => ClubKey.Same(m.Opponent, club)).ToList();
            page.Subtitle = met.Count > 0 ? $"{met.Count} meetings in this save" : "Not met in this save yet";
            if (met.Count == 0) return;
            var tiles = new Block { Kind = "tiles" };
            tiles.Tiles.Add(new Tile { Label = "Won", Value = met.Count(m => ResultOf(m) == "W").ToString(Inv), Tone = "pos" });
            tiles.Tiles.Add(new Tile { Label = "Drawn", Value = met.Count(m => ResultOf(m) == "D").ToString(Inv), Tone = "muted" });
            tiles.Tiles.Add(new Tile { Label = "Lost", Value = met.Count(m => ResultOf(m) == "L").ToString(Inv), Tone = "neg" });
            tiles.Tiles.Add(new Tile { Label = "Goals", Value = $"{met.Sum(m => m.GoalsFor)}–{met.Sum(m => m.GoalsAgainst)}" });
            page.Blocks.Add(tiles);
            page.Blocks.Add(Block.Lines_("Meetings", met.AsEnumerable().Reverse().Select(MatchLine)));
            var their = Scorers.Against(met);
            if (their.Count > 0) page.Blocks.Add(Block.Lines_("Their scorers against us", their.Take(6).Select(s => new Line { Text = s.Name, Value = s.Goals.ToString(Inv), Tone = "neg" })));
            var ours = Totals(met).Where(t => t.Goals + t.Assists > 0).OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).Take(6).ToList();
            if (ours.Count > 0) page.Blocks.Add(Block.Lines_("Our best against them", ours.Select(t => new Line { Text = t.Name, Sub = $"{t.Apps} apps", Value = $"{t.Goals} G · {t.Assists} A", Open = "player:" + t.Name })));
        }
    }
}
