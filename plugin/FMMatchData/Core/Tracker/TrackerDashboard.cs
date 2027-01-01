using System;
using System.Collections.Generic;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// 0.17.0: the app's Dashboard as the Home tab's first section — the last match, the season at
    /// a glance, the league around us, the runs going now, what's next, who is carrying the side —
    /// and the squad by nation (Squad → By nation; the nation comes from each player's FM profile,
    /// read by itself when it is opened).
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static readonly (string Label, Func<StoredMatch, bool> Keep, string Tone)[] Runs =
        {
            ("Unbeaten", m => ResultOf(m) != "L", "pos"), ("Wins in a row", m => ResultOf(m) == "W", "pos"),
            ("Scored in", m => m.GoalsFor > 0, "pos"), ("Clean sheets", m => m.GoalsAgainst == 0, "pos"),
            ("Without a win", m => ResultOf(m) != "W", "neg"), ("Defeats in a row", m => ResultOf(m) == "L", "neg"),
        };

        private static void DashboardView(TrackerPage page, Ctx c)
        {
            var ms = c.Ms;
            // ── the last match and the next one, side by side ──
            var last = ms.LastOrDefault();
            var next = c.H.Fixtures.Where(f => f.SaveKey == c.SaveKey && (c.Today == null || string.CompareOrdinal(f.Date, c.Today) >= 0))
                .OrderBy(f => f.Date, StringComparer.Ordinal).Take(5).ToList();
            var table = LeagueTable(c.H, c.SaveKey, c.Season, c.Club);
            var us = table?.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, c.Club));
            page.Blocks.Add(new Block { Kind = "matchcards", Cards = { LastCard(last, c.Club), NextCard(next.FirstOrDefault(), c.Club, c.All, table) } });

            // ── the league in one strip: place, points, the last five results ──
            if (us != null || ms.Count > 0)
            {
                var snap = new Block { Kind = "snapshot", Title = us != null ? table!.Competition : "", Form = string.Concat(ms.TakeLast(5).Select(ResultOf)) };
                if (us != null)
                {
                    snap.Tiles.Add(new Tile { Label = "Position", Value = Standings.Ordinal(us.Position) });
                    snap.Tiles.Add(new Tile { Label = "Points", Value = us.Points.ToString(Inv) });
                }
                page.Blocks.Add(snap);
            }

            // ── matches of this season still missing data: Data → Missing data's own count ──
            var inUse = ms.Any(Coverage.HasPlayerStats);
            var open = ms.Count(m => Coverage.Of(m, inUse).Count > 0);
            if (open > 0)
                page.Blocks.Add(new Block { Kind = "link", Note = $"{open} {(open == 1 ? "match" : "matches")} missing data →", Open = "view:data/missing" });

            // ── the season at a glance ──
            // every competitive match of the season — friendlies out, as the app's "Season so far"
            var played = ms.Where(m => !Competitions.IsFriendly(m.Competition)).ToList();
            int w = played.Count(m => ResultOf(m) == "W"), d = played.Count(m => ResultOf(m) == "D"), l = played.Count(m => ResultOf(m) == "L");
            var tiles = new Block { Kind = "tiles" };
            // No match played: nothing was won, drawn or scored 0–0 — the last-match card says it in words.
            if (played.Count > 0)
            {
                tiles.Tiles.Add(new Tile { Label = "Played", Value = played.Count.ToString(Inv) });
                tiles.Tiles.Add(new Tile { Label = "Won", Value = w.ToString(Inv), Tone = "pos" });
                tiles.Tiles.Add(new Tile { Label = "Drawn", Value = d.ToString(Inv), Tone = "muted" });
                tiles.Tiles.Add(new Tile { Label = "Lost", Value = l.ToString(Inv), Tone = "neg" });
                tiles.Tiles.Add(new Tile { Label = "Goals", Value = $"{played.Sum(m => m.GoalsFor)}–{played.Sum(m => m.GoalsAgainst)}" });
            }
            if (us != null) tiles.Tiles.Add(new Tile { Label = table!.Competition, Value = Standings.Ordinal(us.Position), Sub = $"{us.Points} pts", Tone = "gold" });
            if (tiles.Tiles.Count > 0) page.Blocks.Add(tiles);
            // 0.34.15 — the app's "Season so far" points: the league's (3 / 1 / 0) and Europe's apart.
            var pts = SeasonPoints(played, table?.Competition, us?.Points);
            if (pts.League != null || pts.Euro != null)
            {
                var points = new Block { Kind = "tiles", Title = "Points" };
                if (pts.League != null) points.Tiles.Add(new Tile { Label = pts.LeagueName ?? "League", Value = pts.League.Value.ToString(Inv), Sub = "3 a win, 1 a draw", Tone = "gold" });
                if (pts.Euro != null) points.Tiles.Add(new Tile { Label = pts.EuroName ?? "Europe", Value = pts.Euro.Value.ToString(Inv), Sub = "league phase · 3 a win", Tone = "pos" });
                page.Blocks.Add(points);
            }
            if (ms.Count > 0) page.Blocks.Add(new Block { Kind = "form", Title = "Form", Form = string.Concat(ms.TakeLast(10).Select(ResultOf)) });

            // ── per game ──
            if (ms.Count > 0)
            {
                var per = new Block { Kind = "tiles", Title = "Per game" };
                per.Tiles.Add(new Tile { Label = "Scored", Value = F2(ms.Average(m => (double)m.GoalsFor)) });
                per.Tiles.Add(new Tile { Label = "Conceded", Value = F2(ms.Average(m => (double)m.GoalsAgainst)) });
                per.Tiles.Add(new Tile { Label = "Clean sheets", Value = ms.Count(m => m.GoalsAgainst == 0).ToString(Inv), Sub = $"of {ms.Count}" });
                double? Avg(string key)
                {
                    var with = ms.Where(m => m.TeamStats != null && m.TeamStats.Us.ContainsKey(key)).Select(m => m.TeamStats!.Us[key]).ToList();
                    return with.Count > 0 ? with.Average() : null;
                }
                if (Avg("possession") is double poss) per.Tiles.Add(new Tile { Label = "Possession", Value = $"{Math.Round(poss)}%" });
                if (Avg("xg") is double xg) per.Tiles.Add(new Tile { Label = "xG", Value = F2(xg) });
                var ratings = ms.SelectMany(m => m.Players).Where(p => p.Rating is > 0).Select(p => p.Rating!.Value).ToList();
                if (ratings.Count > 0) per.Tiles.Add(new Tile { Label = "Team rating", Value = F2(ratings.Average()), Tone = ratings.Average() >= 7 ? "gold" : null });
                page.Blocks.Add(per);
            }

            // ── the league around us ──
            if (table != null && us != null)
            {
                var rows = table.Rows.OrderBy(r => r.Position).ToList();
                var at = rows.FindIndex(r => ReferenceEquals(r, us));
                var from = Math.Max(0, Math.Min(at - 2, rows.Count - 5));
                var around = new StoredTable { SaveKey = table.SaveKey, Season = table.Season, Competition = table.Competition, Played = table.Played, Rows = rows.Skip(from).Take(5).ToList(), Zones = table.Zones };
                var block = TableBlock(around, c.Club);
                block.Title = $"{table.Competition} — around us";
                var notes = new List<string>();
                var leader = rows[0];
                if (!ReferenceEquals(leader, us)) notes.Add($"{Pts(leader.Points - us.Points)} behind {leader.Team}");
                else if (rows.Count > 1) notes.Add($"{Pts(us.Points - rows[1].Points)} clear at the top");
                var drop = rows.Where(r => LeagueZones.Label(table, r.Position) is { } z && LeagueZones.Tone(z) == "neg").OrderBy(r => r.Position).FirstOrDefault();
                if (drop != null && us.Position < drop.Position) notes.Add($"{Pts(us.Points - drop.Points)} above the drop");
                notes.Add($"after {table.Played} games");
                block.Note = string.Join(" · ", notes);
                page.Blocks.Add(block);
            }

            // ── runs going now ──
            var dated = ms.Where(m => m.Date != null).ToList();
            var going = Runs.Select(k => (k, n: Current(dated, k.Keep))).Where(x => x.n >= 2).ToList();
            if (going.Count > 0)
                page.Blocks.Add(new Block { Kind = "tiles", Title = "Going now", Tiles = going.Select(x => new Tile { Label = x.k.Label, Value = x.n.ToString(Inv), Tone = x.k.Tone }).ToList() });

            // ── what's next ──
            if (next.Count > 0)
                page.Blocks.Add(Block.Lines_("Next matches", next.Select(f =>
                {
                    var met = c.All.Where(m => ClubKey.Same(m.Opponent, f.Opponent)).ToList();
                    return new Line
                    {
                        Text = $"{(f.Venue == "away" ? "at " : "vs ")}{f.Opponent}",
                        Sub = string.Join(" · ", new[] { f.Competition, DayDate(f.Date) + (f.Kickoff != null ? ", " + f.Kickoff : "") }.Where(x => !string.IsNullOrEmpty(x))),
                        Value = met.Count > 0 ? Record(met) : "first meeting",
                        Tone = met.Count > 0 ? null : "muted",
                        Open = "club:" + f.Opponent,
                    };
                })));

            // ── who is carrying the side ──
            var totals = Totals(ms);
            var top = totals.Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).Take(5).ToList();
            if (top.Count > 0)
                page.Blocks.Add(Block.Lines_("Top scorers", top.Select(t => new Line { Text = t.Name, Sub = $"{t.Assists} assists · {t.Apps} apps", Value = t.Goals.ToString(Inv), Open = "player:" + t.Name })));
            var makers = totals.Where(t => t.Assists > 0).OrderByDescending(t => t.Assists).ThenByDescending(t => t.Goals).Take(5).ToList();
            if (makers.Count > 0)
                page.Blocks.Add(Block.Lines_("Most assists", makers.Select(t => new Line { Text = t.Name, Sub = $"{t.Goals} goals · {t.Apps} apps", Value = t.Assists.ToString(Inv), Open = "player:" + t.Name })));
            var need = Math.Max(1, (int)Math.Ceiling(ms.Count / 3.0));
            var rated = totals.Where(t => t.Avg != null && t.Rated >= need).OrderByDescending(t => t.Avg).Take(5).ToList();
            if (rated.Count > 0)
                page.Blocks.Add(Block.Lines_("Best average rating", rated.Select(t => new Line { Text = t.Name, Sub = $"{t.Rated} rated matches", Value = F2(t.Avg!.Value), Tone = t.Avg >= 7.2 ? "gold" : null, Open = "player:" + t.Name })));

            if (InjuredBlock(c.H, c.SaveKey, c.Today) is { } injured) page.Blocks.Add(injured);
            if (ms.Count > 1) page.Blocks.Add(Block.Lines_("Latest results", ms.AsEnumerable().Reverse().Skip(1).Take(5).Select(MatchLine)));
        }


        /// <summary>The Dashboard's left card: the season's last match as a scoreboard, home first.</summary>
        private static MatchCard LastCard(StoredMatch? m, string club)
        {
            if (m == null) return new MatchCard { Heading = "Last match", Empty = "No match played yet this season. Each one is recorded at its final whistle." };
            var home = m.Venue != "away";
            var result = ResultOf(m);
            // A level score settled by a shootout with a winner: said from OUR side. The shootout is stored
            // ours first (PensFor / PensAgainst), so this never depends on which side of the card we are on.
            // Wording only — the match's result, the form and the table stay a draw.
            var shootout = result == "D" && Decided.Pens(m) is { } pens && pens.For != pens.Against ? (pens.For > pens.Against ? "W" : "L") : null;
            var card = new MatchCard
            {
                Heading = "Last match",
                Home = home ? club : m.Opponent, Away = home ? m.Opponent : club,
                Score = home ? $"{m.GoalsFor} – {m.GoalsAgainst}" : $"{m.GoalsAgainst} – {m.GoalsFor}",
                Status = "Full time",
                Result = shootout == "W" ? "Won on pens" : shootout == "L" ? "Lost on pens" : result == "W" ? "Win" : result == "L" ? "Defeat" : "Draw",
                Tone = ToneOf(shootout ?? result),
                Decided = Decided.Label(m, homeFirst: true),
                Open = "match:" + m.Id, Button = "Match report →",
            };
            card.Meta.AddRange(new[]
            {
                DayDate(m.Date), m.Competition, m.Stadium,
                m.Attendance is > 0 ? $"{m.Attendance.Value.ToString("N0", Inv)} fans" : null,
                string.IsNullOrEmpty(m.OpponentManager) ? null : "their manager " + m.OpponentManager,
                m.Weather,
            }.Where(x => !string.IsNullOrEmpty(x) && x != "—")!);
            (home ? card.HomeScorers : card.AwayScorers).AddRange(CardScorers(m));
            (home ? card.AwayScorers : card.HomeScorers).AddRange(TheirCardScorers(m));
            (home ? card.HomeBookings : card.AwayBookings).AddRange(CardBookings(m));
            (home ? card.HomeSubs : card.AwaySubs).AddRange(CardSubs(m));
            card.Stats.AddRange(CardStats(m, home));
            // FM's own Player of the Match when the match keeps one, else the best rating among ours.
            var best = m.Potm != null ? (Name: m.Potm, Rating: m.PotmRating)
                : m.Players.Where(p => p.Rating is > 0).OrderByDescending(p => p.Rating).Select(p => (Name: p.Name, Rating: p.Rating)).FirstOrDefault();
            if (!string.IsNullOrEmpty(best.Name))
            {
                card.Star = new CardScorer { Name = best.Name!, Detail = best.Rating is > 0 ? F1(best.Rating.Value) : null, Open = m.Players.Any(p => p.Name == best.Name) ? "player:" + best.Name : null };
                card.StarLabel = m.Potm != null ? "Player of the match" : "Best of ours";
            }
            (home ? card.AwayBookings : card.HomeBookings).AddRange(TheirCardBookings(m));
            return card;
        }

        /// <summary>Our scorers of a match for its card: the goal list when there is one (first goal
        /// first, minutes beside the name), else the players' own goal counts.</summary>
        private static IEnumerable<CardScorer> CardScorers(StoredMatch m)
        {
            string? Page(string name) => m.Players.Any(p => p.Name == name) ? "player:" + name : null;
            if (m.Goals is { Count: > 0 })
                return m.Goals.Where(g => !g.Missed && !string.IsNullOrEmpty(g.Scorer))
                    .GroupBy(g => (g.Scorer, g.OwnGoal))
                    .OrderBy(g => g.Min(x => x.Minute > 0 ? x.Minute : int.MaxValue))
                    .Select(g =>
                    {
                        var minutes = string.Join(" ", g.OrderBy(x => x.Minute).Select(x => x.Minute > 0 ? $"{x.Minute}'{(x.Penalty ? " (pen)" : "")}" : (x.Penalty ? "(pen)" : "")).Where(x => x.Length > 0));
                        var detail = minutes.Length > 0 ? minutes : g.Count() > 1 ? "×" + g.Count() : null;
                        var scorer = new CardScorer
                        {
                            Name = g.Key.Scorer,
                            Detail = g.Key.OwnGoal ? (detail == null ? "(og)" : detail + " (og)") : detail,
                            Open = g.Key.OwnGoal ? null : Page(g.Key.Scorer),
                        };
                        if (!g.Key.OwnGoal)
                            scorer.Assists.AddRange(g.OrderBy(x => x.Minute).Where(x => !string.IsNullOrEmpty(x.Assist)).GroupBy(x => x.Assist!)
                                .Select(x => new CardScorer { Name = x.Key, Detail = x.Count() > 1 ? "×" + x.Count() : null, Open = Page(x.Key) }));
                        return scorer;
                    });
            return m.Players.Where(p => p.Goals > 0).OrderByDescending(p => p.Goals)
                .Select(p => new CardScorer { Name = p.Name, Detail = p.Goals > 1 ? "×" + p.Goals : null, Open = "player:" + p.Name });
        }

        /// <summary>Our booked and sent-off players: reds first, then by minute where one is known.</summary>
        private static IEnumerable<CardBooking> CardBookings(StoredMatch m) =>
            m.Players.Where(p => p.Yellow is > 0 || p.Red is > 0)
                .OrderByDescending(p => p.Red is > 0)
                .ThenBy(p => (p.Red is > 0 ? p.RedMinute : p.YellowMinute) ?? int.MaxValue)
                .Select(p =>
                {
                    var minute = p.Red is > 0 ? p.RedMinute ?? (p.Yellow is > 0 ? null : p.YellowMinute) : p.YellowMinute;
                    return new CardBooking
                    {
                        Name = p.Name,
                        Marks = new string('y', Math.Min(p.Yellow ?? 0, 2)) + (p.Red is > 0 ? "r" : ""),
                        Detail = minute is > 0 ? minute + "'" : null,
                        Open = "player:" + p.Name,
                    };
                });

        /// <summary>Their sent-off players — a report keeps no yellows for the other side.</summary>
        private static IEnumerable<CardBooking> TheirCardBookings(StoredMatch m) =>
            (m.TheirPlayers ?? new List<StoredTheirPlayer>()).Where(p => p.Red && !string.IsNullOrEmpty(p.Name))
                .Select(p => new CardBooking { Name = p.Name, Marks = "r" });

        /// <summary>Our changes, minute by minute. Who replaced whom isn't stored, so the players who
        /// came on and went off in one minute are listed together, never paired by guess.</summary>
        private static IEnumerable<CardSub> CardSubs(StoredMatch m) =>
            m.Players.Where(p => p.SubOn is > 0).Select(p => (Minute: p.SubOn!.Value, On: true, p.Name))
                .Concat(m.Players.Where(p => p.SubOff is > 0).Select(p => (Minute: p.SubOff!.Value, On: false, p.Name)))
                .GroupBy(x => x.Minute).OrderBy(g => g.Key)
                .Select(g =>
                {
                    var sub = new CardSub { Minute = g.Key + "'" };
                    sub.On.AddRange(g.Where(x => x.On).Select(x => x.Name));
                    sub.Off.AddRange(g.Where(x => !x.On).Select(x => x.Name));
                    return sub;
                });

        /// <summary>The headline team stats for the card, home side first. A value a side doesn't have is
        /// "—", never 0, and a stat neither side has is left out.</summary>
        private static IEnumerable<CardStat> CardStats(StoredMatch m, bool home, bool all = false)
        {
            if (m.TeamStats == null) yield break;
            var keys = all
                ? new[]
                {
                    ("possession", "Possession", "%"), ("xg", "xG", ""), ("shots", "Shots", ""), ("shotsOnTarget", "On target", ""), ("clearCutChances", "Clear-cut chances", ""),
                    ("passAccuracy", "Pass accuracy", "%"), ("corners", "Corners", ""), ("fouls", "Fouls", ""), ("offsides", "Offsides", ""), ("distance", "Distance (km)", ""),
                }
                : new[]
                {
                    ("possession", "Possession", "%"), ("xg", "xG", ""), ("shots", "Shots", ""), ("shotsOnTarget", "On target", ""),
                    ("passAccuracy", "Pass accuracy", "%"), ("corners", "Corners", ""),
                };
            foreach (var (key, label, unit) in keys)
            {
                var hasUs = m.TeamStats.Us.TryGetValue(key, out var us);
                var hasThem = m.TeamStats.Them.TryGetValue(key, out var them);
                if (!hasUs && !hasThem) continue;
                string V(bool has, double v) => !has ? "—" : (key == "xg" ? F2(v) : (v % 1 == 0 ? v.ToString("0", Inv) : F1(v))) + unit;
                var (h, a) = home ? (us, them) : (them, us);
                yield return new CardStat
                {
                    Label = label,
                    Home = home ? V(hasUs, us) : V(hasThem, them),
                    Away = home ? V(hasThem, them) : V(hasUs, us),
                    HomeShare = hasUs && hasThem && h + a > 0 ? h / (h + a) : null,
                };
                // 0.34.14: the match page's shot conversion (goals ÷ shots), worked out — FM shows none.
                if (all && key == "shotsOnTarget" && ShotConversion(m) is var (cu, ct) && (cu != null || ct != null))
                    yield return new CardStat
                    {
                        Label = "Conversion",
                        Home = (home ? cu : ct) ?? "—",
                        Away = (home ? ct : cu) ?? "—",
                    };
            }
        }

        /// <summary>The season's points as the app's "Season so far" counts them (seasonHero): the
        /// league's — its table row when there is one, else 3 / 1 / 0 over its matches — and the UEFA
        /// competition's league phase (3 / 1 / 0; September – January — knockouts and qualifiers out). The league is the
        /// table's competition, else the one most played that is no cup, UEFA round or friendly.</summary>
        public static (int? League, string? LeagueName, int? Euro, string? EuroName) SeasonPoints(IReadOnlyList<StoredMatch> ms, string? leagueName, int? tablePoints)
        {
            static string R(StoredMatch m) => m.GoalsFor > m.GoalsAgainst ? "W" : m.GoalsFor == m.GoalsAgainst ? "D" : "L";
            var name = leagueName ?? ms
                .Where(m => !string.IsNullOrEmpty(m.Competition) && Competitions.Uefa(m.Competition) == null && !Competitions.IsCup(m.Competition)
                    && !Competitions.IsFriendly(m.Competition) && m.Competition!.IndexOf("qualif", StringComparison.OrdinalIgnoreCase) < 0
                    && m.Competition.IndexOf("super cup", StringComparison.OrdinalIgnoreCase) < 0)
                .GroupBy(m => m.Competition!).OrderByDescending(g => g.Count()).Select(g => g.Key).FirstOrDefault();
            int? league = tablePoints;
            if (league == null && name != null)
            {
                var lm = ms.Where(m => m.Competition == name).ToList();
                if (lm.Count > 0) league = lm.Sum(m => R(m) == "W" ? 3 : R(m) == "D" ? 1 : 0);
            }
            // the UEFA LEAGUE PHASE only (September – January; knockouts from February), 3 / 1 / 0
            var eu = ms.Where(m => Competitions.Uefa(m.Competition) != null && LeaguePhase(m.Date)).ToList();
            int? euro = eu.Count > 0 ? eu.Sum(m => R(m) == "W" ? 3 : R(m) == "D" ? 1 : 0) : null;
            var euroName = eu.Count > 0 ? string.Join(" / ", eu.Select(m => Competitions.Uefa(m.Competition)!).Distinct()) : null;
            return (league, league != null ? name : null, euro, euroName);
        }

        private static bool LeaguePhase(string? date) =>
            date == null || date.Length < 7 || !int.TryParse(date.Substring(5, 2), out var mo) || mo >= 7 || mo == 1;

        /// <summary>Each side's goals ÷ shots as "14.3%" — null where its shots aren't known (or are 0).</summary>
        public static (string? Us, string? Them) ShotConversion(StoredMatch m)
        {
            if (m.TeamStats == null) return (null, null);
            static string? Pct(int goals, Dictionary<string, double> side) =>
                side.TryGetValue("shots", out var shots) && shots > 0 && goals <= shots ? F1(goals * 100.0 / shots) + "%" : null;
            return (Pct(m.GoalsFor, m.TeamStats.Us), Pct(m.GoalsAgainst, m.TeamStats.Them));
        }

        /// <summary>Their scorers for the card: the goal list with minutes when there is one, else the
        /// names the match keeps (a name twice = two goals). Never a link — they aren't our players.</summary>
        private static IEnumerable<CardScorer> TheirCardScorers(StoredMatch m)
        {
            if (m.TheirGoals is { Count: > 0 })
                return m.TheirGoals.Where(g => !string.IsNullOrEmpty(g.Scorer))
                    .GroupBy(g => g.Scorer)
                    .OrderBy(g => g.Min(x => x.Minute > 0 ? x.Minute : int.MaxValue))
                    .Select(g =>
                    {
                        var minutes = string.Join(" ", g.OrderBy(x => x.Minute).Select(x => x.Minute > 0 ? $"{x.Minute}'{(x.Penalty ? " (pen)" : "")}" : (x.Penalty ? "(pen)" : "")).Where(x => x.Length > 0));
                        return new CardScorer { Name = g.Key, Detail = minutes.Length > 0 ? minutes : g.Count() > 1 ? "×" + g.Count() : null };
                    });
            return m.TheirScorers.Where(n => !string.IsNullOrEmpty(n)).GroupBy(n => n)
                .Select(g => new CardScorer { Name = g.Key, Detail = g.Count() > 1 ? "×" + g.Count() : null });
        }

        /// <summary>The right card: the first upcoming fixture — nothing it doesn't name is made up.</summary>
        private static MatchCard NextCard(StoredFixture? f, string club, List<StoredMatch> all, StoredTable? table)
        {
            if (f == null) return new MatchCard { Heading = "Next match", Empty = "No upcoming fixture read yet. It comes from FM's schedule, on screen or in the save." };
            var away = f.Venue == "away";
            var card = new MatchCard
            {
                Heading = "Next match",
                Home = away ? f.Opponent : club, Away = away ? club : f.Opponent,
                Venue = away ? "Away" : f.Venue == "home" ? "Home" : null,
            };
            card.Meta.AddRange(new[] { DayDate(f.Date), f.Kickoff, f.Competition }.Where(x => !string.IsNullOrEmpty(x) && x != "—")!);

            // What this save already knows about them — each row only when there is something to say.
            var met = all.Where(m => ClubKey.Same(m.Opponent, f.Opponent) || MatchMerge.LooselySameClub(m.Opponent, f.Opponent)).ToList();
            if (met.Count > 0)
            {
                int w = met.Count(m => ResultOf(m) == "W"), d = met.Count(m => ResultOf(m) == "D"), l = met.Count(m => ResultOf(m) == "L");
                card.Facts.Add(new Line { Text = "This save against them", Value = $"{w}W {d}D {l}L · {met.Sum(m => m.GoalsFor)}–{met.Sum(m => m.GoalsAgainst)}" });
                var prev = met[^1];
                var r = ResultOf(prev);
                card.Facts.Add(new Line
                {
                    Text = "Last meeting",
                    Value = $"{(r == "W" ? "Won" : r == "L" ? "Lost" : "Drew")} {prev.GoalsFor}–{prev.GoalsAgainst} {(prev.Venue == "away" ? "away" : "at home")}",
                    Sub = DayDate(prev.Date) is { Length: > 0 } day && day != "—" ? day : null,
                    Tone = ToneOf(r), Open = "match:" + prev.Id,
                });
            }
            if (table?.Rows.FirstOrDefault(row => ClubKey.Same(row.Team, f.Opponent)) is { } them)
                card.Facts.Add(new Line { Text = "Their league place", Value = $"{Standings.Ordinal(them.Position)} · {Pts(them.Points)}" });
            return card;
        }

        private static string Pts(int n) => n == 1 ? "1 pt" : $"{n} pts";

        // ── Squad → By nation ──────────────────────────────────────────

        private static void NationsView(TrackerPage page, Ctx c)
        {
            // Everyone who played for us in this save, plus the squad FM lists.
            var people = Totals(c.All).ToDictionary(t => t.FmId != null ? "id:" + t.FmId : "n:" + NormName(t.Name), t => t);
            var squad = c.H.Squads.FirstOrDefault(s => s.SaveKey == c.SaveKey);
            if (squad != null)
                foreach (var p in squad.Players)
                {
                    var known = people.ContainsKey("id:" + p.FmId) || people.Values.Any(t => NormName(t.Name) == NormName(p.Name));
                    if (!known) people["id:" + p.FmId] = new PlayerTotals { Name = p.Name, FmId = p.FmId > 0 && p.FmId <= int.MaxValue ? (int)p.FmId : null };
                }
            if (people.Count == 0) { RecordCard(page, Block.Empty_("By nation", "No players yet — open Squad in FM, or play a match."), "secondwide", ""); return; }

            var rows = people.Values.Select(t => (t, profile: Profiles.View(c.H, c.SaveKey, t.Name, t.FmId))).ToList();
            var groups = rows.Where(r => !string.IsNullOrWhiteSpace(r.profile.Nation)).GroupBy(r => r.profile.Nation!.Trim(), StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).ToList();
            var unknown = rows.Where(r => string.IsNullOrWhiteSpace(r.profile.Nation)).ToList();

            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "secondtiles",
                Tiles =
                {
                    new Tile { Label = "Players", Value = rows.Count.ToString(Inv) },
                    new Tile { Label = "Nations", Value = groups.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Nation not read yet", Value = unknown.Count.ToString(Inv), Tone = unknown.Count > 0 ? "muted" : "pos" },
                },
            });
            if (groups.Count > 0)
                RecordCard(page, Block.Bars_("Players per nation", groups.Select(g => new Bar { Label = g.Key, Flag = g.Key, Value = g.Count().ToString(Inv), Fraction = g.Count() / (double)groups[0].Count() })), "secondwide", $"{rows.Count - unknown.Count} of {Players(rows.Count)}");

            Line Row((PlayerTotals t, PlayerProfile profile) r) => new Line
            {
                Text = r.t.Name,
                Sub = string.Join(" · ", new[] { r.profile.Position, r.profile.Shirt is int s ? "#" + s : null, r.profile.SecondNation != null ? "also " + r.profile.SecondNation : null }.Where(x => !string.IsNullOrEmpty(x))),
                Value = r.t.Apps > 0 ? $"{r.t.Apps} apps · {r.t.Goals} G · {r.t.Assists} A" : "not played",
                Tone = r.t.Apps > 0 ? null : "muted",
                Flag = r.profile.Nation,
                Open = "player:" + r.t.Name,
            };
            foreach (var g in groups)
                RecordCard(page, new Block { Title = g.Key, Flag = g.Key, Lines = g.OrderByDescending(r => r.t.Apps).ThenBy(r => r.t.Name, StringComparer.Ordinal).Select(Row).ToList() }, "secondlist", Players(g.Count()));
            if (unknown.Count > 0)
                RecordCard(page, Block.Lines_("Nation not read yet", unknown.OrderByDescending(r => r.t.Apps).ThenBy(r => r.t.Name, StringComparer.Ordinal).Select(Row)), "secondwide", Players(unknown.Count),
                    "A player's nation is read from his profile in FM: open it once and it is saved by itself. You can also type it on his page here.");
        }
    }
}
