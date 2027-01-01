using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// 0.11.0: the Tables tab (league, cup groups, UEFA league phase, knockout trees), the club
    /// page's real-world card and record across every save, and the player page's details
    /// (age, position, shirt, nation) with their edit form.
    /// </summary>
    public static partial class TrackerBuilder
    {
        // ── Tables ──────────────────────────────────────────────────────

        public static readonly Dictionary<string, string> RoundNames = new()
        {
            ["r32"] = "Round of 32", ["playoff"] = "Knockout play-off", ["r16"] = "Round of 16",
            ["qf"] = "Quarter-finals", ["sf"] = "Semi-finals", ["final"] = "Final",
        };

        /// <summary>Each table's latest read this season: one per competition (and group).</summary>
        private static List<StoredTable> LatestTables(Ctx c, Func<StoredTable, bool> keep) =>
            c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season == c.Season && keep(t))
                .GroupBy(t => (t.Competition, t.Group))
                .Select(g => g.OrderByDescending(t => t.Played).ThenByDescending(t => t.ReadAt ?? "", StringComparer.Ordinal).First())
                .OrderBy(t => t.Competition, StringComparer.Ordinal).ThenBy(t => t.Group ?? "", StringComparer.Ordinal)
                .ToList();

        private static bool WithUs(StoredTable t, Ctx c) => t.Rows.Any(r => ClubKey.Same(r.Team, c.Club));
        private static bool IsLeague(StoredTable t) => t.Group == null && Competitions.Uefa(t.Competition) == null;
        private static bool IsPhase(StoredTable t) => t.Group == null && Competitions.Uefa(t.Competition) != null;
        private static string TableName(StoredTable t) => t.Competition + (t.Group != null ? " · " + t.Group : "");

        /// <summary>When a table was read, on this PC's clock ("12 Nov 14:22"); null when it wasn't kept.</summary>
        internal static string? ReadTime(string? readAt, bool time = true) =>
            readAt != null && DateTime.TryParse(readAt, Inv, System.Globalization.DateTimeStyles.RoundtripKind, out var d)
                ? (d.Kind == DateTimeKind.Utc ? d.ToLocalTime() : d).ToString(time ? "d MMM HH:mm" : "d MMM", Inv) : null;

        /// <summary>How much of a table was read: its own games played and when ("after 9 games · read 12 Nov 14:22").</summary>
        private static string Covers(StoredTable t, bool time = true) =>
            $"after {t.Played} game{(t.Played == 1 ? "" : "s")}" + (ReadTime(t.ReadAt, time) is { } at ? " · read " + at : "");

        /// <summary>The Tables tab's card for one table: TableBlock as it is, its name and what it covers apart.</summary>
        private static Block TableCard(StoredTable t, Ctx c)
        {
            var b = TableBlock(t, c.Club);
            b.Slot = "tablecard"; b.Title = TableName(t); b.Source = Covers(t);
            return b;
        }

        /// <summary>The FM screen that fills a table of this kind.</summary>
        private static string ScreenFor(StoredTable t) =>
            t.Group != null ? $"open {t.Competition}'s group stage in FM" : IsPhase(t) ? "open its table in FM" : "open the league table in FM";

        /// <summary>
        /// Tables the save holds from another season with none this season — the only competitions
        /// known to be missing (nothing is read or guessed for it). One per competition (and group).
        /// </summary>
        private static List<StoredTable> NotReadThisSeason(Ctx c, Func<StoredTable, bool> keep)
        {
            var read = c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season == c.Season).Select(t => (t.Competition, t.Group)).ToHashSet();
            return c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season != c.Season && keep(t) && !read.Contains((t.Competition, t.Group)))
                .GroupBy(t => (t.Competition, t.Group)).Select(g => g.First())
                .OrderBy(t => t.Competition, StringComparer.Ordinal).ThenBy(t => t.Group ?? "", StringComparer.Ordinal).ToList();
        }

        /// <summary>No table of this kind this season: a card per competition known to be missing, else one saying which screen to open.</summary>
        private static void MissingCards(TrackerPage page, Ctx c, Func<StoredTable, bool> keep, string title, string sentence)
        {
            var known = NotReadThisSeason(c, keep);
            if (known.Count == 0) { page.Blocks.Add(new Block { Kind = "note", State = "empty", Slot = "tablemissing", Title = title, Note = sentence }); return; }
            foreach (var t in known)
                page.Blocks.Add(new Block { Kind = "note", State = "empty", Slot = "tablemissing", Title = TableName(t), Note = $"No table read this season yet — {ScreenFor(t)}." });
        }

        private static void TablesView(TrackerPage page, Ctx c, string view)
        {
            switch (view)
            {
                case "cups":
                {
                    var groups = LatestTables(c, t => t.Group != null);
                    if (groups.Count == 0) { MissingCards(page, c, t => t.Group != null, "Cup groups", "No cup group read this season yet — open the Toto Cup's group stage in FM."); return; }
                    // Our group first.
                    foreach (var t in groups.OrderByDescending(t => WithUs(t, c))) page.Blocks.Add(TableCard(t, c));
                    return;
                }
                case "europe":
                {
                    var phases = LatestTables(c, IsPhase);
                    if (phases.Count == 0) { MissingCards(page, c, IsPhase, "Europe", "No UEFA league phase read this season — open its table in FM."); return; }
                    foreach (var t in phases) page.Blocks.Add(TableCard(t, c));
                    return;
                }
                case "knockouts":
                    KnockoutsView(page, c);
                    return;
                default:
                {
                    var leagues = LatestTables(c, IsLeague);
                    if (leagues.Count == 0) MissingCards(page, c, IsLeague, "League", "No league table read this season yet — open the league table in FM.");
                    // Ours first, then any other league table FM showed.
                    foreach (var t in leagues.OrderByDescending(t => WithUs(t, c))) page.Blocks.Add(TableCard(t, c));
                    LeaguePath(page, c, leagues.FirstOrDefault(t => WithUs(t, c)));
                    LeagueScorers(page, c);
                    ReadList(page, c);
                    return;
                }
            }
        }

        /// <summary>
        /// "What was read this season": each table the save holds for the season (its latest read, with
        /// the games it covers and the day it was read), then the ones known to be missing — said to be
        /// missing, never shown as zero.
        /// </summary>
        private static void ReadList(TrackerPage page, Ctx c)
        {
            var read = LatestTables(c, _ => true);
            var missing = NotReadThisSeason(c, _ => true);
            if (read.Count == 0 && missing.Count == 0) return;
            var lines = read.OrderByDescending(IsLeague).ThenByDescending(t => WithUs(t, c)).Select(t => new Line { Text = TableName(t), Sub = (ReadTime(t.ReadAt, false) is { } at ? $"read {at} · " : "") + $"after {t.Played} game{(t.Played == 1 ? "" : "s")}", Value = "table" })
                .Concat(missing.Select(t => new Line { Text = TableName(t), Sub = "not read this season — " + ScreenFor(t), Value = "—", Tone = "muted" }));
            var all = read.Count + missing.Count;
            page.Blocks.Add(new Block { Kind = "lines", Slot = "readlist", Title = "What was read this season", Source = $"{all} competition{(all == 1 ? "" : "s")}", Lines = lines.ToList() });
        }

        /// <summary>The league's top scorers, from the save (0.38.0): the top 20, our players highlighted.</summary>
        private static void LeagueScorers(TrackerPage page, Ctx c)
        {
            var s = c.H.LeagueScorers.FirstOrDefault(x => x.SaveKey == c.SaveKey && x.Season == c.Season);
            if (s == null || s.Rows.Count == 0) return;
            var b = new Block
            {
                Kind = "table",
                Slot = "tablecard",
                Title = $"{s.Competition} — top scorers",
                Source = $"from the save · {s.Games} league games{(s.Date != null ? " · " + ShortDate(s.Date) : "")}",
                Columns =
                {
                    new Column { Title = "#", Width = 34, Numeric = true }, new Column { Title = "Player" }, new Column { Title = "Club" },
                    new Column { Title = "G", Width = 44, Numeric = true }, new Column { Title = "Pen", Width = 44, Numeric = true },
                    new Column { Title = "A", Width = 44, Numeric = true },
                },
            };
            var known = Save.SaveFill.KnownNames(c.H.Matches.Where(m => m.SaveKey == c.SaveKey));
            int place = 0, shown = 0, last = -1;
            foreach (var r in s.Rows.Where(r => r.Goals > 0).Take(20))
            {
                shown++;
                if (r.Goals != last) { place = shown; last = r.Goals; }
                var us = ClubKey.Same(r.Club, c.Club);
                b.Rows.Add(new TableRowView
                {
                    Cells = { place.ToString(), r.Name, r.Club, r.Goals.ToString(), r.Penalties.ToString(), r.Assists.ToString() },
                    Us = us,
                    Club = r.Club,
                    FaceId = r.FmId > 0 ? r.FmId : null,
                    Open = us ? "player:" + (known.TryGetValue(r.FmId, out var stored) ? stored : r.Name) : null,
                });
            }
            if (b.Rows.Count > 0) page.Blocks.Add(b);
        }

        /// <summary>Our place each time the table was read this season.</summary>
        private static void LeaguePath(TrackerPage page, Ctx c, StoredTable? league)
        {
            if (league == null) return;
            var reads = c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season == c.Season && t.Competition == league.Competition && t.Group == null)
                .Select(t => (t.Played, Row: t.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, c.Club))))
                .Where(x => x.Row != null).GroupBy(x => x.Played).Select(g => g.First()).OrderBy(x => x.Played).ToList();
            if (reads.Count < 2) return;
            var size = Math.Max(1, league.Rows.Count);
            var path = Block.Bars_("Our place through the season", reads.Select(x => new Bar
            {
                Label = $"After {x.Played} games",
                Value = $"{Standings.Ordinal(x.Row!.Position)} · {x.Row.Points} pts",
                Fraction = (size - x.Row.Position + 1) / (double)size,
                Tone = x.Row.Position == 1 ? "gold" : null,
            }));
            path.Slot = "path"; path.Source = $"{reads.Count} reads";
            page.Blocks.Add(path);
        }

        /// <summary>
        /// Every knockout tree of the season: a card per competition ("tree" — our cup run and how much
        /// was read), its rounds under it ("treeround", latest first). A tie: both sides and the score
        /// (aggregate over two legs, penalties) — ours highlighted, through / out.
        /// </summary>
        private static void KnockoutsView(TrackerPage page, Ctx c)
        {
            var trees = c.H.Brackets.Where(b => b.SaveKey == c.SaveKey && b.Season == c.Season && b.Ties.Count > 0)
                .OrderByDescending(b => b.Ties.Any(t => Ours(t, c.Club))).ThenBy(b => b.Competition, StringComparer.Ordinal).ToList();
            if (trees.Count == 0) page.Blocks.Add(new Block { Kind = "note", State = "empty", Slot = "tablemissing", Title = "Knockouts", Note = "No cup round read this season yet — open a cup's or Europe's knockout round in FM." });
            foreach (var b in trees)
            {
                page.Blocks.Add(new Block { Kind = "note", Slot = "tree", Title = b.Competition, Note = CupRun(b, c.Club) ?? "", Source = TreeCovers(b) });
                foreach (var round in b.Ties.GroupBy(t => t.RoundKey).OrderByDescending(g => Array.IndexOf(Brackets.Rounds, g.Key)))
                {
                    var title = $"{b.Competition} · {RoundNames.GetValueOrDefault(round.Key, round.Key)}";
                    var block = Block.Lines_(title, round.OrderByDescending(t => Ours(t, c.Club)).ThenBy(t => t.Slot ?? 99).Select(t => TieLine(t, c.Club)));
                    block.Slot = "treeround";
                    page.Blocks.Add(block);
                }
            }
            TreeList(page, c, trees);
        }

        /// <summary>How much of a tree was read, counted from its stored ties ("4 rounds read · 1 to play").</summary>
        private static string TreeCovers(StoredBracket b)
        {
            var rounds = b.Ties.Select(t => t.RoundKey).Distinct().Count();
            var toPlay = b.Ties.Count(t => t.WinnerTeam == null);
            return $"{rounds} round{(rounds == 1 ? "" : "s")} read" + (toPlay > 0 ? $" · {toPlay} to play" : "");
        }

        /// <summary>
        /// Knockout competitions with no round read this season, as far as the save can tell: one our club
        /// plays in this season (a match, a fixture, a table with us in it), or a domestic cup read in
        /// another season — we enter it every year. Europe from another season isn't missing: a tree is
        /// only ever kept for a competition we play in (Standings.ApplyKnockout).
        /// </summary>
        private static List<string> TreesNotRead(Ctx c, List<StoredBracket> read)
        {
            var ours = c.Ms.Select(m => m.Competition)
                .Concat(c.H.Fixtures.Where(f => f.SaveKey == c.SaveKey && Store.SeasonOf(f.Date) == c.Season).Select(f => f.Competition))
                .Concat(c.H.Tables.Where(t => t.SaveKey == c.SaveKey && t.Season == c.Season && WithUs(t, c)).Select(t => (string?)t.Competition))
                .Concat(c.H.Brackets.Where(b => b.SaveKey == c.SaveKey && (b.Season == c.Season || Competitions.IsCup(b.Competition))).Select(b => (string?)b.Competition))
                .Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => Competitions.Normalize(x!.Trim()));
            return ours.Select(x => Competitions.Uefa(x) ?? (Competitions.IsCup(x) ? x : null)).Where(x => x != null).Select(x => x!)
                .Distinct().Where(x => read.All(b => b.Competition != x)).OrderBy(x => x, StringComparer.Ordinal).ToList();
        }

        /// <summary>"Every knockout tree this season": the rounds read of each competition, then the ones not read and the FM screen that fills them — words only, nothing to click.</summary>
        private static void TreeList(TrackerPage page, Ctx c, List<StoredBracket> read)
        {
            var missing = TreesNotRead(c, read);
            var all = read.Count + missing.Count;
            if (all == 0) return;
            var lines = read.Select(b =>
                {
                    var rounds = b.Ties.Select(t => t.RoundKey).Distinct().OrderBy(k => Array.IndexOf(Brackets.Rounds, k)).Select(k => RoundNames.GetValueOrDefault(k, k)).ToList();
                    return new Line { Text = b.Competition, Sub = string.Join(" · ", rounds), Value = $"{rounds.Count} round{(rounds.Count == 1 ? "" : "s")}" };
                })
                .Concat(missing.Select(x => new Line { Text = x, Sub = $"no round read yet — open the {x}'s knockout round in FM", Value = "—", Tone = "muted" }));
            page.Blocks.Add(new Block { Kind = "lines", Slot = "treelist", Title = "Every knockout tree this season", Source = $"{all} competition{(all == 1 ? "" : "s")}", Lines = lines.ToList() });
        }

        private static bool Ours(BracketTie t, string club) => ClubKey.Same(t.HomeTeam, club) || (t.AwayTeam != null && ClubKey.Same(t.AwayTeam, club));

        private static Line TieLine(BracketTie t, string club)
        {
            var ours = Ours(t, club);
            var opponent = ClubKey.Same(t.HomeTeam, club) ? t.AwayTeam : t.HomeTeam;
            string? score = null;
            var legs = new List<string>();
            if (t.Leg1HomeScore != null && t.Leg1AwayScore != null) legs.Add($"{t.Leg1HomeScore}-{t.Leg1AwayScore}");
            if (t.Leg2HomeScore != null && t.Leg2AwayScore != null) legs.Add($"{t.Leg2AwayScore}-{t.Leg2HomeScore}");
            if (t.AggHome != null && t.AggAway != null) score = $"{t.AggHome}–{t.AggAway}";
            else if (legs.Count == 1) score = legs[0].Replace("-", "–");
            if (score != null && t.PensHome != null && t.PensAway != null) score += $" ({t.PensHome}–{t.PensAway} p)";
            var sub = new List<string>();
            if (legs.Count == 2) sub.Add("legs " + string.Join(", ", legs));
            if (t.WinnerTeam != null) sub.Add(t.WinnerTeam + " through");
            else sub.Add("to play");
            return new Line
            {
                Text = $"{t.HomeTeam}  v  {t.AwayTeam ?? "?"}",
                Sub = string.Join(" · ", sub),
                Value = score ?? "—",
                Tone = !ours ? null : t.WinnerTeam == null ? "gold" : ClubKey.Same(t.WinnerTeam, club) ? "pos" : "neg",
                Open = ours && opponent != null ? "club:" + opponent : null,
                Us = ours,
                Clubs = new[] { t.HomeTeam, t.AwayTeam }.Where(x => !string.IsNullOrEmpty(x)).Select(x => new Named { Name = x!, Text = x! }).ToList(),
            };
        }

        // ── Club page: the real world and every save ────────────────────

        private static void ClubExtras(TrackerPage page, Ctx c, string club)
        {
            // Every save of this club (FM26 and FM27 alike), as the Head to Head panel's "All saves".
            var clubKey = ClubKey.Of(c.Club);
            var saves = c.H.Saves.Where(s => ClubKey.Of(s.Club) == clubKey || s.Key == c.SaveKey).ToList();
            var keys = saves.Select(s => s.Key).ToHashSet();
            var every = c.H.Matches.Where(m => keys.Contains(m.SaveKey) && ClubKey.Of(m.Club) == clubKey && ClubKey.Same(m.Opponent, club)).ToList();
            var rec = Rec.Of(every);

            var realRow = c.Real.FirstOrDefault(r => ClubKey.Of(r.TeamName) == clubKey && ClubKey.Of(r.Opponent) == ClubKey.Of(club));
            var card = RealWorld.Card(realRow, rec.Played > 0 ? rec : null);
            if (card != null)
            {
                var tiles = new Block
                {
                    Kind = "tiles",
                    Slot = "opentiles",
                    Title = "All-time · real world",
                    Source = card.Scope ?? "Real matches",
                    Tiles =
                    {
                        new Tile { Label = "Meetings", Value = card.Played.ToString(Inv), Sub = card.Goals != null ? "goals " + card.Goals : null },
                        new Tile { Label = "Won", Value = card.Wins.ToString(Inv), Sub = card.PctW + "%", Tone = "pos" },
                        new Tile { Label = "Drawn", Value = card.Draws.ToString(Inv), Sub = card.PctD + "%", Tone = "muted" },
                        new Tile { Label = "Lost", Value = card.Losses.ToString(Inv), Sub = card.PctL + "%", Tone = "neg" },
                    },
                };
                page.Blocks.Insert(0, tiles);
                var lines = new List<Line>();
                if (card.Combined != null)
                    lines.Add(new Line
                    {
                        Text = "Real + your FM saves",
                        Sub = card.Delta,
                        Value = $"{card.Combined.Played} · W{card.Combined.Wins} D{card.Combined.Draws} L{card.Combined.Losses}",
                        Tone = "gold",
                    });
                lines.Add(new Line { Text = "Real win rate", Value = card.RealWinPct + "%" });
                if (card.FmWinPct != null) lines.Add(new Line { Text = "Your FM win rate", Value = card.FmWinPct + "%", Tone = card.FmWinPct > card.RealWinPct ? "pos" : card.FmWinPct < card.RealWinPct ? "neg" : null });
                var asOf = string.Join(" · ", new[] { card.AsOf != null ? "as of " + card.AsOf : null, card.Confidence == "user" ? "your figures" : card.Confidence != null ? card.Confidence + " confidence" : null }.Where(x => x != null));
                if (asOf.Length > 0) lines.Add(new Line { Text = asOf, Sub = card.Note, Tone = "muted" });
                var real = Block.Lines_(card.Combined != null ? "Real world and your saves" : "Real world", lines);
                real.Slot = "openside"; real.Source = card.Combined != null ? "every save" : "real matches";
                page.Blocks.Insert(1, real);
            }

            if (every.Count > 0 && saves.Count > 1)
            {
                var bySave = every.GroupBy(m => m.SaveKey).Select(g => (Save: saves.FirstOrDefault(s => s.Key == g.Key), Rec: Rec.Of(g))).Where(x => x.Save != null)
                    .OrderByDescending(x => x.Rec.Played).ToList();
                RecordCard(page, Block.Lines_("Every save", bySave.Select(x => new Line
                {
                    Text = x.Save!.Name.Length > 0 ? x.Save.Name : x.Save.Club,
                    Clubs = ClubOf(x.Save.Club, x.Save.Club),
                    Sub = x.Save.GameVersion,
                    Value = $"W{x.Rec.Wins} D{x.Rec.Draws} L{x.Rec.Losses} · {x.Rec.GoalsFor}–{x.Rec.GoalsAgainst}",
                    Tone = x.Save.Key == c.SaveKey ? "gold" : null,
                })), "openside", $"{Count(rec.Played, "meeting")} · W{rec.Wins} D{rec.Draws} L{rec.Losses}");
            }
        }

        // ── Player page: who he is, and editing it ──────────────────────

        internal static string MoveFee(StoredTransfer t) =>
            t.Loan ? "loan" : t.FeeText ?? (t.Fee > 0 ? Squads.FeeText(t.Fee!.Value) : "free");

        /// <summary>
        /// A player's moves in a save, oldest first. Transfer History names him as FM's lists do
        /// ("Tiago Morais") while his page may be opened under a report's name ("Morais"): his squad
        /// row (by FM id, else by name) lends its names, and a surname counts when one squad player owns it.
        /// </summary>
        internal static List<StoredTransfer> TransfersOf(History h, string saveKey, string name, long? fmId)
        {
            string N(string? x) => Screens.Bindings.NormName(x ?? "");
            var names = new HashSet<string> { N(name) };
            var squad = h.Squads.Where(s => s.SaveKey == saveKey)
                .SelectMany(s => s.Players.Select(p => (p.Name, p.FullName, p.FmId)).Concat(s.Former.Select(p => (p.Name, p.FullName, p.FmId)))).ToList();
            var id = fmId ?? FaceIds.Of(h, saveKey, name);
            var mine = squad.Where(p => (id != null && p.FmId == id) || N(p.Name) == N(name) || (p.FullName != null && N(p.FullName) == N(name))).ToList();
            if (mine.Count == 0)
            {
                var bySurname = squad.Where(p => N(p.Name).EndsWith(" " + N(name), StringComparison.Ordinal)).ToList();
                if (bySurname.Select(p => p.FmId).Distinct().Count() == 1) mine = bySurname;
            }
            foreach (var p in mine) { names.Add(N(p.Name)); if (p.FullName != null) names.Add(N(p.FullName)); }
            names.Remove("");
            return h.Transfers.Where(t => t.SaveKey == saveKey && (names.Contains(N(t.Name)) || (t.FullName != null && names.Contains(N(t.FullName)))))
                .OrderBy(t => t.Date ?? t.Season ?? "", StringComparer.Ordinal).ToList();
        }

        private static void PlayerProfileBlocks(TrackerPage page, Ctx c, string name)
        {
            long? fmId = c.All.SelectMany(m => m.Players).Where(p => Screens.Bindings.NormName(p.Name) == Screens.Bindings.NormName(name) && p.FmId != null)
                .Select(p => (long?)p.FmId!.Value).FirstOrDefault();
            var v = Profiles.View(c.H, c.SaveKey, name, fmId);
            var facts = new List<Line>();
            var age = Profiles.Age(v.BirthDate, c.AgeDay);
            if (v.BirthDate != null)
            {
                var born = DateTime.TryParseExact(v.BirthDate, "yyyy-MM-dd", Inv, System.Globalization.DateTimeStyles.None, out var b) ? b.ToString("d MMM yyyy", Inv) : v.BirthDate;
                facts.Add(new Line { Text = "Born", Value = born + (age != null ? $" · age {age}" : "") });
            }
            if (v.Position != null) facts.Add(new Line { Text = "Position", Value = v.Position + (string.IsNullOrEmpty(v.SecondaryPositions) ? "" : $" ({v.SecondaryPositions.Replace(",", ", ")})") });
            if (v.Shirt != null) facts.Add(new Line { Text = "Shirt", Value = "#" + v.Shirt.Value.ToString(Inv) });
            if (v.Nation != null) facts.Add(new Line { Text = "Nation", Flag = v.Nation, Value = v.Nation + (v.SecondNation != null ? " / " + v.SecondNation : "") });
            if (v.Height != null) facts.Add(new Line { Text = "Height", Value = v.Height + " cm" });
            if (v.Feet != null) facts.Add(new Line { Text = "Feet", Value = v.Feet });
            if (v.ContractEnd != null) facts.Add(new Line { Text = "Contract", Value = "until " + v.ContractEnd + (v.Wage != null ? " · " + v.Wage : "")
                + (Core.Save.SaveContracts.Shown(v.ContractStart) is { } since ? " · since " + since : "") });
            if (v.Value != null) facts.Add(new Line { Text = "Value", Value = v.Value });
            if (v.Caps != null) facts.Add(new Line { Text = "International", Value = v.Caps });
            if (v.FmId != null) facts.Add(new Line { Text = "FM id", Value = v.FmId.Value.ToString(Inv), Tone = "muted" });
            if (v.ReadOn != null) facts.Add(new Line { Text = "From his FM profile", Value = DayDate(v.ReadOn), Tone = "muted" });
            // Under his tiles (apps, goals …), above the season table.
            // How he came (and went): Transfers → Transfer History, as read for this save.
            var moves = TransfersOf(c.H, c.SaveKey, name, v.FmId);
            var signed = moves.LastOrDefault(t => t.Direction == "in");
            if (signed != null)
                facts.Add(new Line { Text = signed.Loan ? "On loan from" : "Signed from", ValueClub = signed.Club, Value = string.Join(" · ", new[] { signed.Club ?? "?", MoveFee(signed), signed.Season }.Where(x => !string.IsNullOrEmpty(x))) });
            if (moves.Count > 0)
            {
                var transfers = Block.Lines_("Transfers", moves.AsEnumerable().Reverse().Select(t => new Line
                {
                    Text = $"{t.Type} — {(t.Direction == "in" ? "from" : "to")} {t.Club ?? "?"}",
                    Sub = string.Join(" · ", new[] { t.Season, ShortDate(t.Date) }.Where(x => !string.IsNullOrEmpty(x))),
                    Value = MoveFee(t), Tone = t.Direction == "in" ? "pos" : "muted",
                    Open = t.Club != null ? "club:" + t.Club : null,
                    Clubs = ClubOf(t.Club ?? "", t.Club ?? ""),
                }));
                transfers.Slot = "transfers"; transfers.Source = "Transfer History";
                page.Blocks.Add(transfers);
            }
            if (facts.Count > 0)
            {
                var about = Block.Lines_("About him", facts);
                about.Slot = "about";
                page.Blocks.Insert(Math.Min(page.Blocks.Count, page.Blocks.FindIndex(b => b.Kind == "tiles") + 1), about);
            }
            if (age != null && page.Subtitle.IndexOf("age", StringComparison.Ordinal) < 0)
                page.Subtitle = string.Join(" · ", new[] { page.Subtitle, $"age {age}", v.Position }.Where(x => !string.IsNullOrEmpty(x)));

            // His injuries (Medical Centre reads), newest first.
            var hurt = v.FmId is long id
                ? c.H.Injuries.Where(i => i.SaveKey == c.SaveKey && i.FmId == id).OrderByDescending(i => i.Since ?? "", StringComparer.Ordinal).ToList()
                : new List<StoredInjury>();
            if (hurt.Count > 0)
            {
                Injuries.Close(c.H, c.SaveKey, c.Today);
                var injuries = Block.Lines_("Injuries", hurt.Select(i => new Line
                {
                    Text = i.Description,
                    Sub = string.Join(" · ", new[] { i.Since != null ? "from " + DayDate(i.Since) : null, i.Duration }.Where(x => x != null)),
                    Value = i.Recovered != null ? "back " + DayDate(i.Recovered) : i.Expected != null ? "out " + i.Expected : "out",
                    Tone = i.Recovered != null ? "muted" : "neg",
                }));
                injuries.Slot = "injuries"; injuries.Source = "Medical Centre";
                page.Blocks.Add(injuries);
            }

            page.Blocks.Add(new Block
            {
                Kind = "edit",
                Title = "Edit his details",
                Slot = "edit",
                Fields =
                {
                    new Field { Key = "birthDate", Label = "Born (YYYY-MM-DD)", Value = v.BirthDate ?? "" },
                    new Field { Key = "position", Label = "Position", Value = v.Position ?? "", Options = Profiles.Positions.ToList() },
                    new Field { Key = "shirt", Label = "Shirt number", Value = v.Shirt?.ToString(Inv) ?? "" },
                    new Field { Key = "nation", Label = "Nation", Value = v.Nation ?? "" },
                },
                Actions = { new ActionButton { Label = "Save", Action = "player.save:" + name + (v.FmId != null ? "|" + v.FmId.Value.ToString(Inv) : ""), Tone = "pos" } },
            });
        }

        /// <summary>Who is out injured now (Medical Centre reads) — on the Squad tab.</summary>
        internal static Block? InjuredBlock(History h, string saveKey, string? today)
        {
            var now = Injuries.Current(h, saveKey, today);
            if (now.Count == 0) return null;
            return Block.Lines_("Out injured", now.Select(i => new Line
            {
                Text = i.Name,
                Sub = i.Description + (i.Since != null ? " · since " + DayDate(i.Since) : ""),
                Value = i.ExpectedReturn != null ? "back ~" + DayDate(i.ExpectedReturn) : i.Expected ?? "out",
                Tone = "neg",
                Open = "player:" + i.Name,
            }));
        }
    }
}
