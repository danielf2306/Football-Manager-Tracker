using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Screens;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// The window's other sections — the app's Monthly Summary, Transfers, Season Review,
    /// Achievements, Compare Seasons, per-season charts and Career Summary — and the manager
    /// and stadium pages opened from a row.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static double? TeamAvgRating(IEnumerable<StoredMatch> ms)
        {
            var r = ms.SelectMany(m => m.Players).Where(p => p.Rating > 0).Select(p => p.Rating!.Value).ToList();
            return r.Count > 0 ? r.Average() : null;
        }

        private static string MonthName(string ym, string format = "MMMM yyyy") =>
            DateTime.TryParseExact(ym + "-01", "yyyy-MM-dd", Inv, DateTimeStyles.None, out var d) ? d.ToString(format, Inv) : ym;

        // ── Matches · By month ─────────────────────────────────────────

        /// <summary>A month's own record, zeros left out: "3W 1D".</summary>
        private static string ShortRecord(ICollection<StoredMatch> ms) => string.Join(" ", new[] { "W", "D", "L" }
            .Select(r => (r, n: ms.Count(m => ResultOf(m) == r))).Where(x => x.n > 0).Select(x => $"{x.n}{x.r}"));

        private static void MonthsView(TrackerPage page, Ctx c)
        {
            if (c.Ms.Count == 0) { page.Blocks.Add(NoSeasonMatches("By month")); return; }
            var dated = c.Ms.Where(m => m.Date != null && m.Date.Length >= 7).ToList();
            if (dated.Count == 0) { RecordCard(page, Block.Empty_("By month", "No match this season has its date, so its month isn't known.", DateFill), "secondwide", Matches(c.Ms.Count)); return; }
            var months = dated.GroupBy(m => m.Date!.Substring(0, 7)).OrderBy(g => g.Key, StringComparer.Ordinal).ToList();
            foreach (var g in months)
            {
                var l = g.ToList();
                RecordCard(page, new Block { Kind = "month", Title = MonthName(g.Key), Matches = l.Select(MatchRowOf).ToList() }, "secondmonth",
                    $"{Matches(l.Count)} · {ShortRecord(l)} · {l.Sum(m => m.GoalsFor)}–{l.Sum(m => m.GoalsAgainst)}");
            }
            var undated = c.Ms.Count - dated.Count;
            page.Blocks[^1].Note = Sentences("Score: your club first. A row opens its match report.", undated > 0 ? $"{Matches(undated)} with no date {(undated == 1 ? "isn't" : "aren't")} listed in any month." : "");
            RecordCard(page, Block.Bars_("Points per game", months.Select(g =>
            {
                var ppg = g.Sum(Points) / (double)g.Count();
                return new Bar { Label = MonthName(g.Key, "MMM yyyy"), Value = F2(ppg), Fraction = ppg / 3, Tone = ppg >= 2 ? "pos" : ppg < 1 ? "neg" : null };
            })), "secondside", "by month");
            // Player of each month: the best average rating with 2+ rated games that month.
            var potm = months.Select(g =>
            {
                var best = Totals(g).Where(t => t.Rated >= 2).OrderByDescending(t => t.Avg).FirstOrDefault();
                return best == null ? null : new Line { Text = best.Name, Sub = MonthName(g.Key), Value = F2(best.Avg!.Value), Tone = "gold", Open = "player:" + best.Name };
            }).Where(x => x != null).Select(x => x!).ToList();
            if (potm.Count > 0) RecordCard(page, Block.Lines_("Player of the month", potm), "secondside", "best average rating · 2+ games");
            // Each month's top scorer, and the team's average rating where the month has one.
            var scorers = months.Select(g =>
            {
                var top = Totals(g).Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).FirstOrDefault();
                return top == null ? null : new Line
                {
                    Text = top.Name, Value = Goals(top.Goals), Tone = "pos", Open = "player:" + top.Name,
                    Sub = MonthName(g.Key) + (TeamAvgRating(g) is double avg ? $" · team rating {F2(avg)}" : ""),
                };
            }).Where(x => x != null).Select(x => x!).ToList();
            if (scorers.Count > 0) RecordCard(page, Block.Lines_("Top scorer of the month", scorers), "secondside", "goals");
        }

        // ── Squad · Transfers ──────────────────────────────────────────

        private static void TransfersView(TrackerPage page, Ctx c)
        {
            var moves = c.H.Transfers.Where(t => t.SaveKey == c.SaveKey && (c.Season == null || t.Season == c.Season)).ToList();
            if (moves.Count == 0) { RecordCard(page, Block.Empty_("Transfers", "No transfers saved for this season — open Transfers → Transfer History in FM."), "secondwide", ""); return; }
            string Money(double v) => SquadParser.FormatFee(v) ?? "€0";
            var ins = moves.Where(t => t.Direction == "in").OrderBy(t => t.Date ?? "").ToList();
            var outs = moves.Where(t => t.Direction != "in").OrderBy(t => t.Date ?? "").ToList();
            var spent = ins.Sum(Squads.ShownFee);
            var got = outs.Sum(Squads.ShownFee);
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "secondtiles",
                Tiles =
                {
                    new Tile { Label = "Signed", Value = ins.Count.ToString(Inv), Tone = "pos" },
                    new Tile { Label = "Left", Value = outs.Count.ToString(Inv), Tone = "neg" },
                    new Tile { Label = "Spent", Value = Money(spent) },
                    new Tile { Label = "Received", Value = Money(got) },
                    new Tile { Label = "Net", Value = (got > spent ? "+" : got < spent ? "−" : "") + Money(Math.Abs(got - spent)), Tone = got > spent ? "pos" : got < spent ? "neg" : null },
                },
            });
            string Where(StoredTransfer t, bool incoming) => string.Join(" · ", new[]
            {
                string.IsNullOrEmpty(t.Club) ? "club not named" : (incoming ? "from " : "to ") + t.Club, string.IsNullOrEmpty(t.Date) ? "" : ShortDate(t.Date),
            }.Where(x => x.Length > 0));
            Line Move(StoredTransfer t, bool incoming) => new()
            {
                Text = t.Name,
                Sub = Where(t, incoming),
                SubClubs = string.IsNullOrEmpty(t.Club) ? null : new List<Named> { new() { Name = t.Club!, Text = Where(t, incoming) } },
                Value = MoveFee(t),
                Tone = t.Loan ? "muted" : null,
                Open = "player:" + t.Name,
            };
            const string from = "From FM's Transfer History. A loan has no fee.";
            if (ins.Count > 0) RecordCard(page, Block.Lines_("In", ins.Select(t => Move(t, true))), "secondlist", Players(ins.Count), from);
            if (outs.Count > 0) RecordCard(page, Block.Lines_("Out", outs.Select(t => Move(t, false))), "secondlist", Players(outs.Count), from);
        }

        // ── Home · Season review ───────────────────────────────────────

        /// <summary>How far we went in a knockout tree: "Winners", "Final", "Semi-finals" … or null.</summary>
        public static string? CupRun(StoredBracket b, string club)
        {
            var ours = b.Ties.Where(t => ClubKey.Same(t.HomeTeam, club) || (t.AwayTeam != null && ClubKey.Same(t.AwayTeam, club)))
                .OrderBy(t => Array.IndexOf(Brackets.Rounds, t.RoundKey)).ToList();
            if (ours.Count == 0) return null;
            var last = ours[^1];
            var label = last.RoundKey switch { "r32" => "Round of 32", "playoff" => "Knockout play-off", "r16" => "Round of 16", "qf" => "Quarter-finals", "sf" => "Semi-finals", "final" => "Final", _ => last.RoundKey };
            if (last.WinnerTeam == null) return label + " (to play)";
            if (ClubKey.Same(last.WinnerTeam, club)) return last.RoundKey == "final" ? "Winners" : label + " — through";
            return last.RoundKey == "final" ? "Runners-up" : "Out in the " + label;
        }

        private static void ReviewView(TrackerPage page, Ctx c)
        {
            var ms = c.Ms;
            if (ms.Count == 0) { page.Blocks.Add(NoSeasonMatches("Season review")); return; }
            var season = Matches(ms.Count);
            var table = LeagueTable(c.H, c.SaveKey, c.Season, c.Club);
            var us = table?.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, c.Club));
            var finished = c.Season != Store.SeasonOf(c.Today);
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "secondtiles",
                Tiles =
                {
                    new Tile { Label = "Matches", Value = ms.Count.ToString(Inv), Sub = Record(ms) },
                    new Tile { Label = "Goals", Value = $"{ms.Sum(m => m.GoalsFor)}–{ms.Sum(m => m.GoalsAgainst)}" },
                    new Tile { Label = us != null ? (finished ? "League finish" : "League now") : "Points per game", Value = us != null ? Standings.Ordinal(us.Position) : F2(ms.Sum(Points) / (double)ms.Count), Tone = us?.Position == 1 ? "gold" : null, Sub = us != null ? $"{us.Points} pts" : null },
                },
            });
            var cups = c.H.Brackets.Where(b => b.SaveKey == c.SaveKey && b.Season == c.Season).Select(b => (b.Competition, run: CupRun(b, c.Club))).Where(x => x.run != null).ToList();
            var comps = new List<Line>();
            if (us != null && table != null) comps.Add(new Line { Text = table.Competition, Value = $"{Standings.Ordinal(us.Position)} of {table.Rows.Count}", Tone = us.Position == 1 ? "gold" : null });
            comps.AddRange(cups.Select(x => new Line { Text = x.Competition, Value = x.run!, Tone = x.run == "Winners" ? "gold" : x.run!.StartsWith("Out") ? "neg" : null }));
            foreach (var g in ms.GroupBy(m => m.Competition ?? "Other").Where(g => comps.All(l => l.Text != g.Key)))
                comps.Add(new Line { Text = g.Key, Value = $"{g.Count()} · {Record(g)}", Tone = "muted" });
            RecordCard(page, Block.Lines_("Competitions", comps), "secondmain", season, us != null || cups.Count > 0 ? "A league place is from FM's league table and a cup run from its knockout screens; the rest is the record of the matches." : "The record of each competition's matches.");

            var totals = Totals(ms);
            var top = totals.OrderByDescending(t => t.Goals).ThenByDescending(t => t.Assists).FirstOrDefault(t => t.Goals > 0);
            var creator = totals.OrderByDescending(t => t.Assists).FirstOrDefault(t => t.Assists > 0);
            var minRated = Math.Max(3, ms.Count / 3);
            var best = totals.Where(t => t.Rated >= minRated).OrderByDescending(t => t.Avg).FirstOrDefault();
            var ever = totals.OrderByDescending(t => t.Apps).ThenByDescending(t => t.Minutes).FirstOrDefault();
            var awards = new List<Line>();
            if (best != null) awards.Add(new Line { Text = best.Name, Sub = $"Player of the season · {best.Rated} rated games", Value = F2(best.Avg!.Value), Tone = "gold", Open = "player:" + best.Name });
            if (top != null) awards.Add(new Line { Text = top.Name, Sub = "Top scorer", Value = Goals(top.Goals), Tone = "pos", Open = "player:" + top.Name });
            if (creator != null) awards.Add(new Line { Text = creator.Name, Sub = "Most assists", Value = $"{creator.Assists} assist{(creator.Assists == 1 ? "" : "s")}", Open = "player:" + creator.Name });
            if (ever != null) awards.Add(new Line { Text = ever.Name, Sub = "Ever-present", Value = $"{ever.Apps} app{(ever.Apps == 1 ? "" : "s")}", Open = "player:" + ever.Name });
            RecordCard(page, awards.Count > 0 ? Block.Lines_("The season's players", awards) : Block.Empty_("The season's players", "No match this season has its players yet. They come with the match report."), "secondside", season);

            var moments = new List<Line>();
            string At(StoredMatch m) => $"{m.Opponent} ({VenueLetter(m.Venue)}) · {ShortDate(m.Date)}";
            var win = ms.Where(m => ResultOf(m) == "W").OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).FirstOrDefault();
            var loss = ms.Where(m => ResultOf(m) == "L").OrderByDescending(m => m.GoalsAgainst - m.GoalsFor).ThenByDescending(m => m.GoalsAgainst).FirstOrDefault();
            if (win != null) moments.Add(new Line { Text = "Best win", Sub = At(win), SubClubs = new List<Named> { new() { Name = win.Opponent, Text = At(win) } }, Value = $"{win.GoalsFor}–{win.GoalsAgainst}", Tone = "pos", Open = "match:" + win.Id });
            if (loss != null) moments.Add(new Line { Text = "Worst defeat", Sub = At(loss), SubClubs = new List<Named> { new() { Name = loss.Opponent, Text = At(loss) } }, Value = $"{loss.GoalsFor}–{loss.GoalsAgainst}", Tone = "neg", Open = "match:" + loss.Id });
            var dated = ms.Where(m => m.Date != null).ToList();
            var unbeaten = Longest(dated, m => ResultOf(m) != "L");
            if (unbeaten.Length >= 3) moments.Add(new Line { Text = "Longest unbeaten run", Sub = $"{ShortDate(unbeaten.From)} – {ShortDate(unbeaten.To)}", Value = unbeaten.Length.ToString(Inv), Tone = "pos", Open = "run:season/unbeaten/longest" });
            if (moments.Count > 0) RecordCard(page, Block.Lines_("Moments", moments), "secondmain", season);
        }

        // ── Home · Achievements (the whole save) ───────────────────────

        public static List<Line> Achievements(Ctx c)
        {
            var list = new List<Line>();
            var current = Store.SeasonOf(c.Today);
            foreach (var season in c.All.Select(SeasonOf).Where(s => s != null).Distinct().OrderBy(s => s, StringComparer.Ordinal))
            {
                var club = c.All.Last(m => SeasonOf(m) == season).Club;
                var t = LeagueTable(c.H, c.SaveKey, season, club);
                var us = t?.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, club));
                if (us?.Position == 1)
                    list.Add(new Line { Text = season == current ? $"Top of the {t!.Competition}" : $"{t!.Competition} champions", Sub = season + (season == current ? " · so far" : ""), Value = "1st", Tone = "gold" });
                foreach (var b in c.H.Brackets.Where(b => b.SaveKey == c.SaveKey && b.Season == season))
                    if (CupRun(b, club) == "Winners") list.Add(new Line { Text = $"{b.Competition} winners", Sub = season, Value = "Cup", Tone = "gold" });
            }
            foreach (var m in c.All.Where(m => m.GoalsFor - m.GoalsAgainst >= 5))
                list.Add(new Line { Text = $"{m.GoalsFor}-{m.GoalsAgainst} vs {m.Opponent}", Clubs = OneClub(m.Opponent), Sub = $"A win by five or more · {ShortDate(m.Date)}", Value = "Rout", Tone = "pos", Open = "match:" + m.Id });
            foreach (var (m, p) in c.All.SelectMany(m => m.Players.Where(p => p.Goals >= 3).Select(p => (m, p))))
                list.Add(new Line { Text = $"{p.Name} — {p.Goals} goals", Player = new Named { Name = p.Name, Text = p.Name }, Sub = $"vs {m.Opponent} · {ShortDate(m.Date)}", SubClubs = new List<Named> { new() { Name = m.Opponent, Text = $"vs {m.Opponent} · {ShortDate(m.Date)}" } }, Value = p.Goals >= 4 ? "Haul" : "Hat-trick", Tone = "gold", Open = "match:" + m.Id });
            var dated = c.All.Where(m => m.Date != null).ToList();
            var unbeaten = Longest(dated, m => ResultOf(m) != "L");
            if (unbeaten.Length >= 10) list.Add(new Line { Text = $"{unbeaten.Length} games unbeaten", Sub = $"{ShortDate(unbeaten.From)} – {ShortDate(unbeaten.To)}", Value = "Run", Tone = "pos", Open = "run:save/unbeaten/longest" });
            var wins = Longest(dated, m => ResultOf(m) == "W");
            if (wins.Length >= 5) list.Add(new Line { Text = $"{wins.Length} wins in a row", Sub = $"{ShortDate(wins.From)} – {ShortDate(wins.To)}", Value = "Run", Tone = "pos", Open = "run:save/wins/longest" });
            var sheets = Longest(dated, m => m.GoalsAgainst == 0);
            if (sheets.Length >= 4) list.Add(new Line { Text = $"{sheets.Length} clean sheets in a row", Sub = $"{ShortDate(sheets.From)} – {ShortDate(sheets.To)}", Value = "Run", Tone = "pos", Open = "run:save/cleansheets/longest" });
            foreach (var t in Totals(c.All))
                foreach (var mark in new[] { 50, 100, 150, 200 }.Where(x => t.Goals >= x))
                    list.Add(new Line { Text = $"{t.Name} — {mark} goals", Player = new Named { Name = t.Name, Text = t.Name }, Sub = "for the club in this save", Value = "Milestone", Tone = "gold", Open = "player:" + t.Name });
            return list;
        }

        private static void AchievementsView(TrackerPage page, Ctx c)
        {
            var list = Achievements(c);
            var played = c.All.Select(SeasonOf).Where(x => x != null).Distinct().Count();
            page.Scope = "Whole save" + (played == 0 ? "" : played == 1 ? " · 1 season" : $" · {played} seasons");
            if (list.Count == 0) { RecordCard(page, Block.Empty_("Achievements", "None yet — titles, cups, routs, hat-tricks and long runs show up here."), "secondwide", ""); return; }
            RecordCard(page, Block.Lines_($"{list.Count} in this save", list), "secondwide", "whole save", "A match, a run or a player opens from its row. Titles come from FM's league table, cups from its knockout screens.");
        }

        // ── Records · Compare seasons ──────────────────────────────────

        private static List<(string Season, List<StoredMatch> Ms)> BySeason(Ctx c) =>
            c.All.GroupBy(SeasonOf).Where(g => g.Key != null).OrderBy(g => g.Key, StringComparer.Ordinal).Select(g => (g.Key!, g.ToList())).ToList();

        private static void CompareView(TrackerPage page, Ctx c)
        {
            var seasons = BySeason(c);
            if (seasons.Count == 0) { RecordCard(page, Block.Empty_("Season against season", "No match in this save has its date, so there is no season to compare.", DateFill), "recordwide", "whole save"); return; }
            var b = new Block
            {
                Kind = "table",
                Title = "Season against season",
                Columns =
                {
                    new Column { Title = "Season", Width = 90 }, new Column { Title = "P", Width = 40, Numeric = true }, new Column { Title = "PPG", Width = 55, Numeric = true },
                    new Column { Title = "Win %", Width = 60, Numeric = true }, new Column { Title = "For/g", Width = 60, Numeric = true }, new Column { Title = "Ag/g", Width = 60, Numeric = true },
                    new Column { Title = "CS", Width = 40, Numeric = true }, new Column { Title = "League", Width = 70, Numeric = true }, new Column { Title = "Top scorer" },
                },
            };
            foreach (var (season, ms) in seasons.AsEnumerable().Reverse())
            {
                var pos = LeaguePlace(c, season, ms);
                var top = Totals(ms).Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).FirstOrDefault();
                b.Rows.Add(new TableRowView
                {
                    Cells =
                    {
                        SeasonLabel(c, season), ms.Count.ToString(Inv), F2(ms.Sum(Points) / (double)ms.Count), Pct(ms.Count(m => ResultOf(m) == "W"), ms.Count),
                        F2(ms.Sum(m => m.GoalsFor) / (double)ms.Count), F2(ms.Sum(m => m.GoalsAgainst) / (double)ms.Count), ms.Count(m => m.GoalsAgainst == 0).ToString(Inv),
                        pos != null ? Standings.Ordinal(pos.Value) : "—", top != null ? $"{top.Name} ({top.Goals})" : "—",
                    },
                    Tones = { null, null, null, null, "pos", "neg", null, pos == 1 ? "gold" : null, top != null ? null : "muted" },
                    Us = InProgress(c, season),
                    Player = top != null ? new Named { Name = top.Name, Text = $"{top.Name} ({top.Goals})" } : null,
                });
            }
            RecordCard(page, b, "recordwide", "whole save", Sentences(StillPlaying(c, seasons.Select(x => x.Season)),
                seasons.Count == 1 ? "One season so far, so there is nothing to compare it with yet." : "", "PPG points per game · CS clean sheets.", NoPlace(b, 7)));
        }

        // ── Records · Per season (the app's stat-per-season charts) ─────

        private static void TrendsView(TrackerPage page, Ctx c)
        {
            var seasons = BySeason(c);
            if (seasons.Count == 0) { RecordCard(page, Block.Empty_("Per season", "No match in this save has its date, so there is no season to show.", DateFill), "recordwide", "whole save"); return; }
            // needs: what a season must have for this number — said when a season (or every one) lacks it.
            void Chart(string title, Func<List<StoredMatch>, double?> value, Func<double, string> fmt, string? tone = null, string needs = "")
            {
                var each = seasons.Select(s => (s.Season, v: value(s.Ms))).ToList();
                var vals = each.Where(x => x.v != null).ToList();
                if (vals.Count == 0) { RecordCard(page, Block.Empty_(title, $"No match in this save has {needs}"), "recordcard", "whole save"); return; }
                var max = vals.Max(x => x.v!.Value);
                RecordCard(page, Block.Bars_(title, vals.Select(x => new Bar { Label = SeasonLabel(c, x.Season), Value = fmt(x.v!.Value), Fraction = max > 0 ? x.v!.Value / max : 0, Tone = tone })), "recordcard", "whole save",
                    vals.Count < each.Count ? $"Not shown: {string.Join(", ", each.Where(x => x.v == null).Select(x => x.Season))}, with no match that has {needs}" : "");
            }
            double? TeamStat(List<StoredMatch> ms, string key)
            {
                var v = ms.Where(m => m.TeamStats?.Us.ContainsKey(key) == true).Select(m => m.TeamStats!.Us[key]).ToList();
                return v.Count > 0 ? v.Average() : null;
            }
            const string teamStats = " in FM's team stats (they come with the match report).";
            Chart("Points per game", ms => ms.Sum(Points) / (double)ms.Count, F2, "gold");
            Chart("Goals scored per game", ms => ms.Sum(m => m.GoalsFor) / (double)ms.Count, F2, "pos");
            Chart("Goals conceded per game", ms => ms.Sum(m => m.GoalsAgainst) / (double)ms.Count, F2, "neg");
            Chart("Clean sheets", ms => ms.Count(m => m.GoalsAgainst == 0), v => v.ToString("0", Inv));
            Chart("Average possession", ms => TeamStat(ms, "possession"), v => F1(v) + "%", null, "possession" + teamStats);
            Chart("xG per game", ms => TeamStat(ms, "xg"), F2, null, "xG" + teamStats);
            Chart("Average player rating", TeamAvgRating, F2, "gold", "its players' ratings (they come with the match report).");
        }

        // ── Records · Career ───────────────────────────────────────────

        /// <summary>
        /// The titles and cups of the context's save, the season being played left out. They are counted from
        /// FM's tables and knockout trees: with none read, how many isn't known (Read = false).
        /// </summary>
        private static (List<Line> Won, bool Read) Trophies(Ctx c) =>
            (Achievements(c).Where(l => l.Value is "1st" or "Cup" && !(l.Sub ?? "").Contains("so far")).ToList(),
             c.H.Tables.Any(t => t.SaveKey == c.SaveKey) || c.H.Brackets.Any(b => b.SaveKey == c.SaveKey));

        private static void CareerView(TrackerPage page, Ctx c)
        {
            if (c.All.Count == 0) { RecordCard(page, Block.Empty_("Career", "No matches in this save yet.", "Play one: it's recorded at the final whistle."), "recordwide", "whole save"); return; }
            var spells = new List<(string Club, List<StoredMatch> Ms)>();
            foreach (var m in c.All)
                if (spells.Count == 0 || !ClubKey.Same(spells[^1].Club, m.Club)) spells.Add((m.Club, new List<StoredMatch> { m }));
                else spells[^1].Ms.Add(m);
            var (trophies, read) = Trophies(c);
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "recordtiles",
                Tiles =
                {
                    new Tile { Label = "Matches", Value = c.All.Count.ToString(Inv), Sub = Record(c.All) },
                    new Tile { Label = "Win rate", Value = Pct(c.All.Count(m => ResultOf(m) == "W"), c.All.Count), Tone = "pos" },
                    new Tile { Label = "Seasons", Value = c.All.Select(SeasonOf).Where(s => s != null).Distinct().Count().ToString(Inv) },
                    new Tile { Label = "Trophies", Value = read ? trophies.Count.ToString(Inv) : "—", Tone = read ? "gold" : "muted", Sub = read ? null : "no table or cup read yet" },
                },
            });
            RecordCard(page, Block.Lines_("Clubs", spells.Select(s => new Line
            {
                Text = s.Club,
                Clubs = new List<Named> { new() { Name = s.Club, Text = s.Club } },
                Sub = $"{SeasonOf(s.Ms[0]) ?? "?"} – {SeasonOf(s.Ms[^1]) ?? "?"} · {F2(s.Ms.Sum(Points) / (double)s.Ms.Count)} pts per game",
                Value = $"{s.Ms.Count} · {Record(s.Ms)}",
            })), "recordmain", "whole save");
            const string from = "League titles are read from FM's league table once the season is over, cups from FM's knockout screens.";
            RecordCard(page, trophies.Count > 0 ? Block.Lines_("Trophies", trophies) : Block.Empty_("Trophies", (read ? "None counted in this save yet. " : "No league table or knockout screen was read in this save yet. ") + from), "recordside", "whole save", trophies.Count > 0 ? from : "");
        }

        // ── opened: a manager, a stadium ───────────────────────────────

        private static void ManagerPage(TrackerPage page, List<StoredMatch> all, string name)
        {
            page.Detail = true;
            page.Title = name;
            var met = all.Where(m => !string.IsNullOrEmpty(m.OpponentManager) && NormName(m.OpponentManager) == NormName(name)).ToList();
            page.Subtitle = met.Count > 0 ? $"{met.Count} meetings" : "Not met in this save";
            // His latest club's crest heads the page — ours beside his name would say he is our manager.
            if (met.Count > 0) page.HeadClub = met[^1].Opponent;
            if (met.Count > 0) page.SubClubs = met.Select(m => m.Opponent).Where(x => x.Length > 0).Distinct().Select(x => new Named { Name = x, Text = x }).ToList();
            if (met.Count == 0) { page.Blocks.Add(Block.Empty_("Meetings", "No recorded match in this save names him as the opposing manager.", "A match's report in FM names its managers.")); return; }
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Tiles =
                {
                    new Tile { Label = "Won", Value = met.Count(m => ResultOf(m) == "W").ToString(Inv), Tone = "pos" },
                    new Tile { Label = "Drawn", Value = met.Count(m => ResultOf(m) == "D").ToString(Inv), Tone = "muted" },
                    new Tile { Label = "Lost", Value = met.Count(m => ResultOf(m) == "L").ToString(Inv), Tone = "neg" },
                    new Tile { Label = "Goals", Value = $"{met.Sum(m => m.GoalsFor)}–{met.Sum(m => m.GoalsAgainst)}" },
                },
            });
            page.Blocks.Add(Block.Lines_("Meetings", met.AsEnumerable().Reverse().Select(MatchLine)));
        }

        private static void StadiumPage(TrackerPage page, List<StoredMatch> all, string stadium)
        {
            page.Detail = true;
            page.Title = stadium;
            var at = all.Where(m => m.Stadium != null && NormName(m.Stadium) == NormName(stadium)).ToList();
            page.Subtitle = at.Count > 0 ? $"{at.Count} matches in this save" : "No match here in this save";
            if (at.Count == 0) { page.Blocks.Add(Block.Empty_("Matches here", "No recorded match in this save names this ground.", "A match's ground comes from its Full-Time Report in FM.")); return; }
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Tiles =
                {
                    new Tile { Label = "Won", Value = at.Count(m => ResultOf(m) == "W").ToString(Inv), Tone = "pos" },
                    new Tile { Label = "Drawn", Value = at.Count(m => ResultOf(m) == "D").ToString(Inv), Tone = "muted" },
                    new Tile { Label = "Lost", Value = at.Count(m => ResultOf(m) == "L").ToString(Inv), Tone = "neg" },
                    new Tile { Label = "Goals", Value = $"{at.Sum(m => m.GoalsFor)}–{at.Sum(m => m.GoalsAgainst)}" },
                },
            });
            var att = at.Where(m => m.Attendance != null).ToList();
            if (att.Count > 0) page.Blocks.Add(Block.Lines_("Crowds", new[]
            {
                new Line { Text = "Average attendance", Value = att.Average(m => m.Attendance!.Value).ToString("N0", Inv) },
                new Line { Text = "Biggest crowd", Value = att.Max(m => m.Attendance!.Value).ToString("N0", Inv) },
            }));
            page.Blocks.Add(Block.Lines_("Matches here", at.AsEnumerable().Reverse().Select(MatchLine)));
        }
    }
}
