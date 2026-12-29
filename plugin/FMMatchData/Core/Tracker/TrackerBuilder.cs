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
    public static partial class TrackerBuilder
    {
        internal static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        // ── small helpers ───────────────────────────────────────────────

        public static string ResultOf(StoredMatch m) => m.GoalsFor > m.GoalsAgainst ? "W" : m.GoalsFor < m.GoalsAgainst ? "L" : "D";
        internal static string ToneOf(string r) => r == "W" ? "pos" : r == "L" ? "neg" : "muted";
        internal static string VenueLetter(string v) => v == "home" ? "H" : v == "away" ? "A" : "N";
        internal static string F1(double x) => (Math.Floor(x * 10 + 0.5) / 10).ToString("0.0", Inv);
        internal static string F2(double x) => (Math.Floor(x * 100 + 0.5) / 100).ToString("0.00", Inv);

        public static string ShortDate(string? date) =>
            date != null && DateTime.TryParseExact(date.Length >= 10 ? date.Substring(0, 10) : date, "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d)
                ? d.ToString("d MMM yy", Inv) : "—";

        internal static string DayDate(string? date) =>
            date != null && DateTime.TryParseExact(date.Length >= 10 ? date.Substring(0, 10) : date, "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d)
                ? d.ToString("ddd d MMM", Inv) : "—";

        public static string? SeasonOf(StoredMatch m) => PanelBuilder.SeasonOf(m);

        /// <summary>Oldest first: by date, undated ones by when they were stored.</summary>
        public static List<StoredMatch> Chrono(IEnumerable<StoredMatch> ms) =>
            ms.OrderBy(m => m.Date ?? "9999").ThenBy(m => m.RecordedAt ?? "").ToList();

        internal static string Record(IEnumerable<StoredMatch> ms)
        {
            var l = ms.ToList();
            return $"W{l.Count(m => ResultOf(m) == "W")} D{l.Count(m => ResultOf(m) == "D")} L{l.Count(m => ResultOf(m) == "L")}";
        }

        internal static Line MatchLine(StoredMatch m) => new()
        {
            Text = $"{m.Opponent} ({VenueLetter(m.Venue)})",
            Sub = string.Join(" · ", new[] { m.Competition, ShortDate(m.Date), Decided.Label(m) }.Where(x => !string.IsNullOrEmpty(x))),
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

        public static TrackerPage Build(History h, string saveKey, string club, string? season, string tab, string? open, string? today, string? view = null, IEnumerable<RealRecord>? real = null)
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
            page.Views = Tabs.Views[page.Tab].ToList();
            page.View = page.Views.Any(v => v.Id == view) ? view : page.Views[0].Id;
            // The Data tab and the Hall of Fame work before the first match too.
            // Before the first match the save can already hold what FM's screens gave: the squad, injuries,
            // tables, the next matches — those tabs show it; only the match-based ones wait for a match.
            var hasScreens = h.Squads.Any(s => s.SaveKey == saveKey) || h.Tables.Any(t => t.SaveKey == saveKey)
                || h.Fixtures.Any(f => f.SaveKey == saveKey) || h.Brackets.Any(b => b.SaveKey == saveKey) || h.Transfers.Any(t => t.SaveKey == saveKey);
            var needsMatches = !(hasScreens && (page.Tab is "squad" or "tables" or "home" && page.View is not ("review" or "achievements")));
            if (all.Count == 0 && open == null && needsMatches && page.Tab != "data" && page.Tab != "allsaves" && !(page.Tab == "records" && page.View == "hof"))
            {
                page.Blocks.Add(Block.Note_("No matches yet", "Play a match — it's recorded at the final whistle. Your history from the app comes in once from import.json (see the plugin's README)."));
                return page;
            }

            var ctx = new Ctx { H = h, SaveKey = saveKey, Club = club, Season = season, All = all, Ms = inSeason, Today = today, Real = real ?? Array.Empty<RealRecord>() };
            // A player's age is his age "now" in the save shown: the game date, else the save's last match.
            ctx.AgeDay = today ?? all.Select(m => m.Date).Where(d => !string.IsNullOrEmpty(d)).OrderBy(d => d, StringComparer.Ordinal).LastOrDefault();
            if (open != null && OpenPage(page, ctx, open)) return page;
            switch (page.Tab, page.View)
            {
                case ("matches", "months"): MonthsView(page, ctx); break;
                case ("matches", _): MatchesTab(page, inSeason); break;
                case ("squad", "transfers"): TransfersView(page, ctx); break;
                case ("squad", "nations"): NationsView(page, ctx); break;
                case ("squad", _):
                    // Two scopes on one page: injuries are the save's (now), the table the selected season's.
                    var injured = InjuredBlock(h, saveKey, today)
                        // No open injury on record says nothing about fitness: only that no list read shows one.
                        ?? Block.Note_("Out injured", h.Injuries.Any(i => i.SaveKey == saveKey)
                            ? "No open injury on record. This list only knows what FM's Medical Centre showed when it was last read."
                            : "No injury information yet — it comes from FM's Medical Centre once that screen has been read.");
                    injured.Slot = "injured";
                    injured.Source = "Medical Centre · current save";
                    page.Blocks.Add(injured);
                    SquadTab(page, h, saveKey, inSeason);
                    break;
                case ("tables", _): TablesView(page, ctx, page.View!); break;
                case ("stats", _): StatsView(page, ctx, page.View!); break;
                case ("records", "compare"): CompareView(page, ctx); break;
                case ("records", "trends"): TrendsView(page, ctx); break;
                case ("records", "career"): CareerView(page, ctx); break;
                case ("records", "hof"): HofView(page, ctx); break;
                case ("data", _): DataView(page, ctx, page.View!); break;
                case ("allsaves", _): AllSavesView(page, ctx, page.View!); break;
                case ("records", _): RecordsTab(page, h, saveKey, all); break;
                case ("home", "review"): ReviewView(page, ctx); break;
                case ("home", "achievements"): AchievementsView(page, ctx); break;
                default: DashboardView(page, ctx); break;
            }
            return page;
        }

        /// <summary>The latest read of our league's table this season (the one we're in, not a UEFA phase or a cup group).</summary>
        public static StoredTable? LeagueTable(History h, string saveKey, string? season, string club) =>
            h.Tables.Where(t => t.SaveKey == saveKey && t.Season == season && t.Group == null && Competitions.Uefa(t.Competition) == null
                    && t.Rows.Any(r => ClubKey.Same(r.Team, club)))
                .OrderByDescending(t => t.Played).ThenByDescending(t => t.ReadAt ?? "").FirstOrDefault();

        internal static Block TableBlock(StoredTable t, string club)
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
            b.Note = LeagueZones.Legend_(t);
            foreach (var r in t.Rows)
            {
                var zone = LeagueZones.Label(t, r.Position) is { } label ? LeagueZones.Tone(label) : null;
                b.Rows.Add(new TableRowView
                {
                    Zone = zone,
                    Tones = { zone is "muted" ? null : zone },
                    Cells = { r.Position.ToString(Inv), r.Team, r.Played.ToString(Inv), (r.Won ?? 0).ToString(Inv), (r.Drawn ?? 0).ToString(Inv), (r.Lost ?? 0).ToString(Inv), (r.GoalDifference > 0 ? "+" : "") + r.GoalDifference.ToString(Inv), r.Points.ToString(Inv) },
                    Us = ClubKey.Same(r.Team, club),
                    Open = ClubKey.Same(r.Team, club) ? null : "club:" + r.Team,
                    Club = r.Team,
                });
            }
            return b;
        }

        // ── Matches ─────────────────────────────────────────────────────

        private static void MatchesTab(TrackerPage page, List<StoredMatch> ms)
        {
            if (ms.Count == 0) { page.Blocks.Add(Block.Note_("Matches", "No matches this season yet.")); return; }
            int N(string r) => ms.Count(m => ResultOf(m) == r);
            var b = new Block
            {
                Kind = "matchlist",
                Title = "All matches",
                // The season's record, said to be the season's: the list's filters never change it.
                Note = $"Season{(page.Season != null ? " " + page.Season : "")}: {ms.Count} played · {N("W")} won · {N("D")} drawn · {N("L")} lost",
            };
            foreach (var m in ms.AsEnumerable().Reverse()) b.Matches.Add(MatchRowOf(m));
            page.Blocks.Add(b);
        }

        internal static MatchRow MatchRowOf(StoredMatch m)
        {
            var result = ResultOf(m);
            // How it was settled, apart from W / D / L. The shootout is stored ours first, like the score here.
            var notes = new List<string>();
            if (Decided.ExtraTime(m)) notes.Add("AET");
            if (Decided.Pens(m) is { } p)
                notes.Add(result == "D" && p.For != p.Against ? $"{(p.For > p.Against ? "Won" : "Lost")} on pens {p.For}–{p.Against}" : $"pens {p.For}–{p.Against}");
            return new MatchRow
            {
                Id = m.Id,
                Date = m.Date != null && DateTime.TryParseExact(m.Date.Length >= 10 ? m.Date.Substring(0, 10) : m.Date, "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d) ? d.ToString("d MMM", Inv) : "—",
                Opponent = m.Opponent ?? "",
                Competition = m.Competition ?? "",
                Venue = m.Venue is "home" or "away" ? m.Venue : "neutral",
                VenueLetter = VenueLetter(m.Venue),
                Score = $"{m.GoalsFor}–{m.GoalsAgainst}",
                Result = result,
                Note = string.Join(" · ", notes),
                Open = "match:" + m.Id,
            };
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
                    Slot = "roster",
                    Source = $"{(page.Season != null ? "Season " + page.Season : "Selected season")} · recorded matches · most appearances first",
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
                var idle = squad.Players.Where(p => !playedIds.Contains(p.FmId) && !playedNames.Contains(NormName(p.Name)) && !playedNames.Contains(NormName(AppName(p.Name)))
                    // …nor under his surname alone, as an FM27 report stores him ("Glazer").
                    && !RowNamesOf(h, saveKey, p.Name).Overlaps(playedNames))
                    .OrderBy(p => p.Shirt ?? 999).ToList();
                if (idle.Count > 0)
                {
                    var notPlayed = Block.Lines_("Not played yet", idle.Select(p => new Line
                    {
                        Text = (p.Shirt != null ? $"{p.Shirt}. " : "") + p.Name, Value = string.Join(", ", p.Positions), Tone = "muted", Open = "player:" + p.Name,
                    }));
                    notPlayed.Slot = "idle";
                    notPlayed.Source = $"Latest squad read · no recorded appearance{(page.Season != null ? " in " + page.Season : "")}";
                    page.Blocks.Add(notPlayed);
                }
            }
            if (totals.Count == 0)
            {
                var none = Block.Note_("Squad", squad == null
                    ? "No players this season yet — they come in with the first match, or open Squad → First Team in FM."
                    : $"No recorded appearances{(page.Season != null ? " in " + page.Season : " this season")} yet — players are listed here once a match of the season is recorded.");
                none.Slot = "roster";
                page.Blocks.Add(none);
            }
        }

        // ── Records (the whole save) ────────────────────────────────────

        public sealed class Run
        {
            public int Length; public string? From, To;
            /// <summary>Where its last match stands in the list it was found in.</summary>
            public int End = -1;
        }

        /// <summary>The longest run of matches (oldest first) that pass <paramref name="keep"/>.</summary>
        public static Run Longest(IList<StoredMatch> chrono, Func<StoredMatch, bool> keep)
        {
            var best = new Run();
            int len = 0, i = -1; string? from = null;
            foreach (var m in chrono)
            {
                i++;
                if (keep(m)) { if (len++ == 0) from = m.Date; if (len > best.Length) best = new Run { Length = len, From = from, To = m.Date, End = i }; }
                else len = 0;
            }
            return best;
        }

        /// <summary>The kinds of run the Tracker counts: the id its page is opened by, its name on a card, and which matches keep it going.</summary>
        internal static readonly (string Id, string Label, Func<StoredMatch, bool> Keep, string Tone)[] RunKinds =
        {
            ("wins", "Wins", m => ResultOf(m) == "W", "pos"), ("unbeaten", "Unbeaten", m => ResultOf(m) != "L", "pos"), ("cleansheets", "Clean sheets", m => m.GoalsAgainst == 0, "pos"),
            ("scoring", "Scoring", m => m.GoalsFor > 0, "pos"), ("winless", "Without a win", m => ResultOf(m) != "W", "neg"), ("defeats", "Defeats", m => ResultOf(m) == "L", "neg"),
        };

        /// <summary>
        /// A run opened from its row ("run:season/wins/longest", "…/now"): exactly the matches the row
        /// counted, oldest first, each opening its report. False when there is no such run any more.
        /// </summary>
        private static bool RunPage(TrackerPage page, Ctx c, string arg)
        {
            var parts = arg.Split('/');
            if (parts.Length != 3 || parts[0] != "season" || parts[2] is not ("longest" or "now")) return false;
            var kind = RunKinds.FirstOrDefault(k => k.Id == parts[1]);
            if (kind.Id == null) return false;
            var ms = c.Ms.Where(m => m.Date != null).ToList();
            var now = parts[2] == "now";
            List<StoredMatch> run;
            if (now) run = ms.Skip(ms.Count - Current(ms, kind.Keep)).ToList();
            else { var r = Longest(ms, kind.Keep); run = ms.Skip(r.End - r.Length + 1).Take(r.Length).ToList(); }
            if (run.Count == 0) return false;
            page.Detail = true;
            var many = run.Count == 1 ? "1 match" : $"{run.Count} matches in a row";
            var b = new Block
            {
                Kind = "runlist",
                Title = kind.Label,
                Source = now ? "Going now" : "Longest this season",
                Note = $"{(now ? "Going now" : "The longest this season")}: {many}, {ShortDate(run[0].Date)}{(run.Count > 1 ? " – " + ShortDate(run[^1].Date) : "")}. Oldest first.",
            };
            foreach (var m in run) { var row = MatchRowOf(m); row.Date = ShortDate(m.Date); b.Matches.Add(row); }
            page.Blocks.Add(b);
            return true;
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

        private static bool OpenPage(TrackerPage page, Ctx ctx, string open)
        {
            var all = ctx.All;
            var i = open.IndexOf(':');
            if (i < 0) return false;
            var kind = open.Substring(0, i);
            var arg = open.Substring(i + 1);
            switch (kind)
            {
                case "savematch":
                    return SaveMatchPage(page, ctx, arg);
                case "match":
                    var m = all.FirstOrDefault(x => x.Id == arg);
                    if (m == null) return false;
                    MatchPage(page, m);
                    MatchEdit(page, m);
                    return true;
                case "run":
                    return RunPage(page, ctx, arg);
                case "player":
                    PlayerPage(page, all, arg, ctx);
                    PlayerProfileBlocks(page, ctx, arg);
                    return true;
                case "club":
                    ClubPage(page, all, arg);
                    ClubExtras(page, ctx, arg);
                    return true;
                case "manager":
                    ManagerPage(page, all, arg);
                    return true;
                case "allplayer":
                    AllPlayerPage(page, ctx, arg);
                    return true;
                case "nation":
                    NationPage(page, ctx, arg);
                    return true;
                case "careerplayers":
                    page.Title = "Players";
                    page.Subtitle = "Every save";
                    AllPlayersView(page, ctx, Chrono(ctx.H.Matches), arg);
                    return true;
                case "stadium":
                    StadiumPage(page, all, arg);
                    return true;
                case "mergeinto":
                    MergeIntoPage(page, ctx, arg);
                    return true;
                case "hof":
                    HofPage(page, ctx, arg);
                    return true;
                case "save":
                    SavePage(page, ctx, arg);
                    return true;
            }
            return false;
        }

        private static void MatchPage(TrackerPage page, StoredMatch m)
        {
            page.Detail = true;
            page.Title = m.Venue == "away" ? $"{m.Opponent} {m.GoalsAgainst}-{m.GoalsFor} {m.Club}" : $"{m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}";
            page.Subtitle = string.Join(" · ", new[] { Decided.Label(m, homeFirst: true), m.Competition, DayDate(m.Date), m.Stadium }.Where(x => !string.IsNullOrEmpty(x)));

            // The report's own score header: home side first by the stored venue (a neutral ground: ours first,
            // as everywhere else), the shootout said by club name so it reads the same from either side.
            var home = m.Venue != "away";
            var settled = new List<string>();
            if (Decided.ExtraTime(m)) settled.Add("AET");
            if (Decided.Pens(m) is { } pens)
                settled.Add(m.GoalsFor == m.GoalsAgainst && pens.For != pens.Against
                    ? $"{(pens.For > pens.Against ? m.Club : m.Opponent)} won {Math.Max(pens.For, pens.Against)}–{Math.Min(pens.For, pens.Against)} on penalties"
                    : $"penalties {(home ? pens.For : pens.Against)}–{(home ? pens.Against : pens.For)}");
            var head = new MatchCard
            {
                Home = home ? m.Club : m.Opponent, Away = home ? m.Opponent : m.Club,
                Score = home ? $"{m.GoalsFor} – {m.GoalsAgainst}" : $"{m.GoalsAgainst} – {m.GoalsFor}",
                Decided = settled.Count > 0 ? string.Join(" · ", settled) : null,
                Open = "match:" + m.Id,
            };
            foreach (var x in new[] { m.Competition, DayDate(m.Date), m.Stadium }) if (!string.IsNullOrEmpty(x) && x != "—") head.Meta.Add(x!);
            page.Blocks.Add(new Block { Kind = "reporthead", Cards = { head } });
            var first = page.Blocks.Count;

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
                // every other number FM's Player Stats screen gave, a table per tab
                page.Blocks.AddRange(PlayerStatCatalog.MatchBlocks(m));
            }

            // Both teams' numbers, each under its own club, home side first like the score. A number FM
            // didn't give is "—", never 0.
            var stats = CardStats(m, home, all: true).ToList();
            if (stats.Count > 0)
            {
                var card = new MatchCard { Home = head.Home, Away = head.Away };
                card.Stats.AddRange(stats);
                page.Blocks.Add(new Block { Kind = "teamstats", Title = "Match stats", Cards = { card } });
            }

            var info = new List<Line>();
            if (m.Potm != null) info.Add(new Line { Text = "Player of the match", Value = m.Potm + (m.PotmRating != null ? $" ({F2(m.PotmRating.Value)})" : ""), Tone = "gold" });
            if (m.OpponentManager != null) info.Add(new Line { Text = "Their manager", Value = m.OpponentManager, Sub = m.ManagerInferred == true ? "from the other meetings this season" : null });
            if (m.Attendance != null) info.Add(new Line { Text = "Attendance", Value = m.Attendance.Value.ToString("N0", Inv) });
            if (m.Weather != null) info.Add(new Line { Text = "Weather", Value = m.Weather });
            if (info.Count > 0) page.Blocks.Add(Block.Lines_("Match facts", info));

            // The report's sections. Overview: the moments and the team stats, then a strip with the
            // player of the match and the crowd / their manager; every fact stays whole under Match facts.
            foreach (var b in page.Blocks.Skip(first))
                b.Group = b.Kind == "table" ? (b.Title == "Players" ? "players" : "advanced") : b.Title == "Match facts" ? "facts" : "overview";
            var strip = new MatchCard();
            if (m.Potm != null)
            {
                strip.Star = new CardScorer { Name = m.Potm, Detail = m.PotmRating != null ? F2(m.PotmRating.Value) : null, Open = m.Players.Any(p => p.Name == m.Potm) ? "player:" + m.Potm : null };
                strip.StarLabel = "Player of the match";
            }
            if (m.Attendance != null) strip.Meta.Add(m.Attendance.Value.ToString("N0", Inv) + " attendance");
            if (m.OpponentManager != null) strip.Meta.Add("Opposing manager " + m.OpponentManager + (m.ManagerInferred == true ? " (from the other meetings this season)" : ""));
            if (strip.Star != null || strip.Meta.Count > 0)
                page.Blocks.Insert(page.Blocks.FindLastIndex(b => b.Group == "overview") + 1, new Block { Kind = "reportstrip", Group = "overview", Cards = { strip } });
        }

        /// <summary>
        /// The names a save's match rows keep for the player the page was opened as. A page opened from
        /// the squad list carries FM's squad name ("Omri Glazer") while a report stores him as "Glazer":
        /// such a row is his when it is the surname of exactly one squad player — him.
        /// </summary>
        internal static HashSet<string> RowNamesOf(History h, string saveKey, string name)
        {
            var mine = new HashSet<string> { NormName(name) };
            var squad = h.Squads.Where(s => s.SaveKey == saveKey)
                .SelectMany(s => s.Players.Select(p => (p.Name, p.FullName, p.FmId)).Concat(s.Former.Select(p => (p.Name, p.FullName, p.FmId)))).ToList();
            var found = squad.Where(p => NormName(p.Name) == NormName(name) || (p.FullName != null && NormName(p.FullName) == NormName(name))).Take(1).ToList();
            if (found.Count == 0) return mine;
            var me = found[0];
            bool EndsWith(string? full, string tail) => full != null && NormName(full).EndsWith(" " + tail, StringComparison.Ordinal);
            foreach (var row in h.Matches.Where(m => m.SaveKey == saveKey).SelectMany(m => m.Players).Select(p => NormName(p.Name)).Distinct())
            {
                if (row.Length == 0 || mine.Contains(row)) continue;
                var owners = squad.Where(p => EndsWith(p.Name, row) || EndsWith(p.FullName, row)).Select(p => p.FmId).Distinct().ToList();
                if (owners.Count == 1 && owners[0] == me.FmId) mine.Add(row);
            }
            return mine;
        }

        private static void PlayerPage(TrackerPage page, List<StoredMatch> all, string name, Ctx c)
        {
            page.Detail = true;
            var names = RowNamesOf(c.H, c.SaveKey, name);
            bool Is(StoredPlayer p) => names.Contains(NormName(p.Name)) || NormName(AppName(p.Name)) == NormName(AppName(name));
            var ids = new HashSet<int>(all.SelectMany(m => m.Players).Where(Is).Where(p => p.FmId != null).Select(p => p.FmId!.Value));
            // …and the id FM's squad list gives him, whatever name his rows carry.
            if (FaceIds.Of(c.H, c.SaveKey, name) is long squadId && squadId > 0 && squadId <= int.MaxValue) ids.Add((int)squadId);
            bool Mine(StoredPlayer p) => (p.FmId != null && ids.Contains(p.FmId.Value)) || Is(p);
            var games = all.Where(m => m.Players.Any(Mine)).ToList();
            page.Title = name;
            var full = games.SelectMany(m => m.Players).Where(Mine).Select(p => p.FullName).FirstOrDefault(f => f != null);
            page.Subtitle = full != null && full != name ? full : "";
            if (games.Count == 0)
            {
                var none = Block.Note_("No matches", "He hasn't played a recorded match in this save yet.");
                none.Slot = "nomatches";
                page.Blocks.Add(none);
                return;
            }

            var t = Totals(games.Select(m => new StoredMatch { Players = m.Players.Where(Mine).ToList() })).First();
            var tiles = new Block { Kind = "tiles", Slot = "performance", Source = "Whole save · recorded matches" };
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
                Slot = "seasons",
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

            var last = Block.Lines_("Last matches", games.AsEnumerable().Reverse().Take(10).Select(m =>
            {
                var p = m.Players.First(Mine);
                var line = MatchLine(m);
                var bits = new List<string>();
                if (p.Goals > 0) bits.Add($"{p.Goals} G");
                if (p.Assists > 0) bits.Add($"{p.Assists} A");
                if (p.Rating > 0) bits.Add(F2(p.Rating!.Value));
                line.Sub = string.Join(" · ", new[] { line.Sub, string.Join("  ", bits) }.Where(x => !string.IsNullOrEmpty(x)));
                return line;
            }));
            last.Slot = "last";
            page.Blocks.Add(last);
            var detailed = PlayerStatCatalog.TotalsBlocks(games.Select(m => m.Players.First(Mine)));
            foreach (var d in detailed) { d.Slot = "stats"; d.Source = "FM's Player Stats screen"; }
            page.Blocks.AddRange(detailed);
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
