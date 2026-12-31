using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>One stage of a cup as the save tells it: a table (a group, a European league phase) or a knockout round.</summary>
    public sealed class SaveCupStage
    {
        /// <summary>The app's name of the competition ("State Cup", "Europa League").</summary>
        public string Competition = "";
        public LeagueTable? Table;
        public KnockoutRound? Round;
        /// <summary>The fixtures it was worked out from — ours are checked against the stored matches.</summary>
        public List<SaveFixture> Fixtures = new();
    }

    /// <summary>The cups of a read, and why anything was left out.</summary>
    public sealed class SaveCupsRead
    {
        public List<SaveCupStage> Stages = new();
        public List<string> Notes = new();
    }

    /// <summary>What storing the cups did: each stage's result and whether it goes to the app.</summary>
    public sealed class SaveCupResult
    {
        public SaveCupStage Stage = null!;
        public StandingsResult Result = null!;
        public bool ForApp;
    }

    /// <summary>
    /// Cups and European competitions from the save (FM Match Data 0.38.0) — no screen needed.
    /// A fixture's record names its stage by an id, the same for every match of one cup round or
    /// group stage (the user's State Cup 2026/27: 4917 the 64-team round, 6088 … 6093 the 32-team
    /// round to the final). match_stats_cfg names the competition and the stage ("Semi Final") of the
    /// matches FM set up; joined through a match they share, the id brings in the WHOLE round. A
    /// stage where a club meets two others is a table, else a knockout round. Only competitions we
    /// play in, and only where every club is named; a qualifying round isn't kept (as on screen).
    /// </summary>
    public static class SaveCups
    {
        /// <summary>The label of our group while FM hasn't named it — a group screen's own name replaces it (Standings).</summary>
        public const string OurGroup = "Our group";

        /// <summary>The app's cup / European competition for a match, or null (a league, a friendly, a qualifier).</summary>
        public static string? Cup(string? competition, string? stage, string date)
        {
            if (string.IsNullOrWhiteSpace(competition) || Competitions.IsFriendly(competition)) return null;
            if ((stage ?? "").IndexOf("qualif", StringComparison.OrdinalIgnoreCase) >= 0) return null;
            if (Competitions.Uefa(competition) is { } uefa) return Competitions.SummerQualifier(uefa, date) == uefa ? uefa : null;
            var app = Competitions.Normalize(competition!.Trim());
            return Competitions.IsCup(app) ? app : null;
        }

        public static SaveCupsRead Read(IReadOnlyList<SaveFrameHead> heads, byte[] fixMan, int clubRow, string since, Func<int, string?> clubName)
        {
            var res = new SaveCupsRead();
            var cups = heads.Where(h => !h.Friendly && string.CompareOrdinal(h.Date, since) >= 0)
                .Select(h => (Head: h, Cup: Cup(h.Competition, h.Stage, h.Date))).Where(x => x.Cup != null).ToList();
            var ours = new HashSet<string>(cups.Where(x => x.Head.HomeRow == clubRow || x.Head.AwayRow == clubRow).Select(x => x.Cup!));
            cups = cups.Where(x => ours.Contains(x.Cup!)).ToList();
            if (cups.Count == 0) return res;

            var index = SaveFixtures.Index(fixMan, new HashSet<(int, int, string)>(cups.Select(x => (x.Head.HomeRow, x.Head.AwayRow, x.Head.Date))));
            var stages = new Dictionary<int, (string Cup, string Raw, string? Stage)>();
            var unsure = new HashSet<int>();
            foreach (var (h, cup) in cups)
            {
                if (!index.TryGetValue((h.HomeRow, h.AwayRow, h.Date), out var f) || f.StageId == 0) continue;
                if (stages.TryGetValue(f.StageId, out var had))
                {
                    if (had.Cup != cup) unsure.Add(f.StageId);
                    else if (had.Stage == null && h.Stage != null) stages[f.StageId] = (cup!, h.Competition!, h.Stage);
                }
                else stages[f.StageId] = (cup!, h.Competition!, h.Stage);
            }
            foreach (var id in unsure) stages.Remove(id);
            var all = SaveFixtures.ByStage(fixMan, stages.Keys, since);
            foreach (var (id, s) in stages.OrderBy(kv => all.TryGetValue(kv.Key, out var l) ? l[0].Date : "", StringComparer.Ordinal))
                if (all.TryGetValue(id, out var fixtures))
                    Stage(res, s.Cup, s.Raw, s.Stage, fixtures, clubRow, clubName);
            return res;
        }

        private static void Stage(SaveCupsRead res, string cup, string raw, string? stage, List<SaveFixture> fixtures, int clubRow, Func<int, string?> clubName)
        {
            var label = $"{cup}{(stage != null ? " " + stage : "")}";
            var meets = new Dictionary<int, HashSet<int>>();
            HashSet<int> Of(int row) => meets.TryGetValue(row, out var m) ? m : meets[row] = new HashSet<int>();
            foreach (var f in fixtures) { Of(f.HomeRow).Add(f.AwayRow); Of(f.AwayRow).Add(f.HomeRow); }
            string? Unnamed(IEnumerable<int> rows)
            {
                var none = rows.Where(r => string.IsNullOrWhiteSpace(clubName(r))).ToList();
                return none.Count == 0 ? null : $"{none.Count} of its clubs not named yet (rows {string.Join(", ", none.Take(4))})";
            }

            if (!meets.Values.Any(m => m.Count > 1))
            {
                if (stage == null) { res.Notes.Add($"{label}: FM names no round — left out"); return; }
                // A round goes by its number of ties, so one or two that FM doesn't call the final or the
                // semi-finals (a third place match) would be taken for them.
                if (fixtures.Select(f => (Math.Min(f.HomeRow, f.AwayRow), Math.Max(f.HomeRow, f.AwayRow))).Distinct().Count() <= 2
                    && Competitions.KnockoutRoundKey(stage) is not ("sf" or "final")) { res.Notes.Add($"{label}: not a round of the bracket — left out"); return; }
                if (Unnamed(meets.Keys) is { } why) { res.Notes.Add($"{label}: {why}"); return; }
                res.Stages.Add(new SaveCupStage { Competition = cup, Fixtures = fixtures, Round = Round(raw, stage, fixtures, r => clubName(r)!) });
                return;
            }

            // A table: every group is a set of clubs that meet only each other.
            var groups = Groups(meets);
            var uefa = Competitions.Uefa(raw) != null;
            if (uefa && groups.Count > 1) { res.Notes.Add($"{label}: not one table — left out"); return; }
            foreach (var g in groups)
            {
                var mine = fixtures.Where(f => g.Contains(f.HomeRow)).ToList();
                if (!mine.Any(f => f.Played)) continue;
                // One group per stage id carries FM's name; several under one id leave only ours known.
                var name = uefa ? null : groups.Count == 1 && stage != null && stage.StartsWith("Group", StringComparison.OrdinalIgnoreCase) && stage.Length > 6 ? stage
                    : g.Contains(clubRow) ? OurGroup : null;
                if (!uefa && name == null) continue;
                if (Unnamed(g) is { } why) { res.Notes.Add($"{(name != null ? $"{cup} {name}" : label)}: {why}"); continue; }
                res.Stages.Add(new SaveCupStage
                {
                    Competition = cup, Fixtures = mine,
                    Table = new LeagueTable { Competition = raw, Stage = stage, Group = name, IsGroup = !uefa, Rows = Table(g, mine, r => clubName(r)!) },
                });
            }
        }

        private static List<HashSet<int>> Groups(Dictionary<int, HashSet<int>> meets)
        {
            var left = new HashSet<int>(meets.Keys);
            var list = new List<HashSet<int>>();
            while (left.Count > 0)
            {
                var g = new HashSet<int>();
                var todo = new Stack<int>(new[] { left.First() });
                while (todo.Count > 0)
                {
                    var r = todo.Pop();
                    if (!g.Add(r)) continue;
                    left.Remove(r);
                    foreach (var o in meets[r]) if (!g.Contains(o)) todo.Push(o);
                }
                list.Add(g);
            }
            return list;
        }

        /// <summary>Points, then goal difference, then goals, then the name — FM's own tie-breaks aren't in the save
        /// (Apply keeps an order read on screen when only the order differs).</summary>
        public static List<TableRowDto> Table(IEnumerable<int> clubs, IEnumerable<SaveFixture> fixtures, Func<int, string> name)
        {
            var acc = clubs.ToDictionary(r => r, r => new TableRowDto { Team = name(r), Won = 0, Drawn = 0, Lost = 0 });
            foreach (var f in fixtures.Where(f => f.Played))
            {
                Count(acc[f.HomeRow], f.HomeGoals!.Value, f.AwayGoals!.Value);
                Count(acc[f.AwayRow], f.AwayGoals!.Value, f.HomeGoals!.Value);
            }
            var rows = acc.Values.OrderByDescending(r => r.Points).ThenByDescending(r => r.GoalDifference).ThenByDescending(r => r.GoalsFor)
                .ThenBy(r => r.Team, StringComparer.Ordinal).ToList();
            for (int i = 0; i < rows.Count; i++) rows[i].Position = i + 1;
            return rows;

            static void Count(TableRowDto r, int gf, int ga)
            {
                r.Played++; r.GoalsFor += gf; r.GoalsAgainst += ga; r.GoalDifference = r.GoalsFor - r.GoalsAgainst;
                if (gf > ga) { r.Won++; r.Points += 3; } else if (gf == ga) { r.Drawn++; r.Points++; } else r.Lost++;
            }
        }

        /// <summary>A knockout round as its screen gives it: one match a tie, or two legs added up (the first leg's host is home).</summary>
        public static KnockoutRound Round(string competition, string stage, IEnumerable<SaveFixture> fixtures, Func<int, string> name)
        {
            var round = new KnockoutRound { Competition = competition, Stage = stage };
            foreach (var pair in fixtures.GroupBy(f => (Math.Min(f.HomeRow, f.AwayRow), Math.Max(f.HomeRow, f.AwayRow))))
            {
                var legs = pair.OrderBy(f => f.Date, StringComparer.Ordinal).ToList();
                var one = legs[0];
                var t = new KnockoutTie { Home = name(one.HomeRow), Away = name(one.AwayRow) };
                int? home = one.HomeGoals, away = one.AwayGoals, pensHome = one.HomePens, pensAway = one.AwayPens;
                var decided = one.Played;
                if (legs.Count > 1)
                {
                    var two = legs[1];   // played at the other club's ground
                    // Added up only once both are played: half an aggregate would read as a decided tie.
                    if (one.Played && two.Played)
                    {
                        home = one.HomeGoals + two.AwayGoals;
                        away = one.AwayGoals + two.HomeGoals;
                        t.AggregateHome = home; t.AggregateAway = away;
                    }
                    (pensHome, pensAway) = (two.AwayPens, two.HomePens);
                    decided = one.Played && two.Played;
                    if (decided) { t.HomeScore = two.AwayGoals; t.AwayScore = two.HomeGoals; }
                }
                else { t.HomeScore = home; t.AwayScore = away; }
                if (decided)
                {
                    if (home != away) t.Winner = home > away ? "home" : "away";
                    else if (pensHome != null && pensAway != null && pensHome != pensAway) { t.Winner = pensHome > pensAway ? "home" : "away"; t.DecidedOnPenalties = true; }
                }
                round.Ties.Add(t);
            }
            return round;
        }

        /// <summary>
        /// Stores the stages as screen reads (Standings), each only when our own matches in it read as they
        /// are stored. An older save never takes a newer table or round back, a table whose rows are the
        /// stored ones in another order keeps the stored order (FM's own tie-breaks), and a round takes the
        /// stored tree's spelling and order, so a save and a screen of the same round are the same round.
        /// </summary>
        public static List<SaveCupResult> Apply(History h, string saveKey, string club, int clubRow, string? season, SaveCupsRead read, string? today)
        {
            var results = new List<SaveCupResult>();
            foreach (var s in read.Stages)
            {
                var r = new SaveCupResult { Stage = s };
                results.Add(r);
                if (Wrong(h, saveKey, clubRow, s) is { } wrong) { r.Result = new StandingsResult { Log = $"{s.Competition}: not stored — {wrong}" }; continue; }
                r.Result = s.Table != null ? ApplyTable(h, saveKey, club, season, s, today) : ApplyRound(h, saveKey, club, season, s);
                r.ForApp = r.Result.Status == "done" || (r.Result.Status == "unchanged" && r.Result.Log != Kept);
            }
            return results;
        }

        private const string Kept = "the stored one stays";

        /// <summary>One of our matches of the stage, stored with another score: then none of it is trusted.</summary>
        private static string? Wrong(History h, string saveKey, int clubRow, SaveCupStage s)
        {
            foreach (var f in s.Fixtures.Where(f => f.Played && (f.HomeRow == clubRow || f.AwayRow == clubRow)))
            {
                var home = f.HomeRow == clubRow;
                int gf = (home ? f.HomeGoals : f.AwayGoals)!.Value, ga = (home ? f.AwayGoals : f.HomeGoals)!.Value;
                var day = h.Matches.Where(m => m.SaveKey == saveKey && m.Date != null && m.Date.StartsWith(f.Date, StringComparison.Ordinal)).ToList();
                if (day.Count > 0 && !day.Any(m => m.GoalsFor == gf && m.GoalsAgainst == ga)) return $"our match of {f.Date} reads {gf}-{ga}, stored {day[0].GoalsFor}-{day[0].GoalsAgainst}";
            }
            return null;
        }

        private static StandingsResult ApplyTable(History h, string saveKey, string club, string? season, SaveCupStage s, string? today)
        {
            var t = s.Table!;
            bool SameClubs(StoredTable x) => x.Rows.Count == t.Rows.Count && x.Rows.All(r => t.Rows.Any(o => ClubKey.Same(o.Team, r.Team)));
            var stored = h.Tables.Where(x => x.SaveKey == saveKey && x.Season == season && x.Competition == s.Competition && (x.Group != null) == t.IsGroup && SameClubs(x))
                .OrderBy(x => x.Rows.Sum(r => r.Played)).LastOrDefault();
            if (stored != null)
            {
                // The group goes by the name a screen gave it.
                if (t.IsGroup && t.Group == OurGroup) t.Group = stored.Group;
                foreach (var r in t.Rows) r.Team = stored.Rows.First(o => ClubKey.Same(o.Team, r.Team)).Team;
                int had = stored.Rows.Sum(r => r.Played), now = t.Rows.Sum(r => r.Played);
                if (had > now) return new StandingsResult { Status = "unchanged", Log = Kept };
                if (had == now && t.Rows.All(r => stored.Rows.Any(o => o.Team == r.Team && o.Played == r.Played && o.Points == r.Points && o.GoalsFor == r.GoalsFor && o.GoalsAgainst == r.GoalsAgainst)))
                    return new StandingsResult { Status = "unchanged", Log = Kept };
            }
            return Standings.ApplyTable(h, saveKey, club, season, t, today);
        }

        private static StandingsResult ApplyRound(History h, string saveKey, string club, string? season, SaveCupStage s)
        {
            var round = s.Round!;
            var key = Brackets.ScreenRound(round).Key;
            var tree = h.Brackets.FirstOrDefault(b => b.SaveKey == saveKey && b.Season == season && b.Competition == s.Competition)?.Ties ?? new List<BracketTie>();
            var spelt = tree.SelectMany(t => new[] { t.HomeTeam, t.AwayTeam }).Where(n => !string.IsNullOrEmpty(n)).Distinct().ToList();
            string As(string name) => spelt.FirstOrDefault(n => ClubKey.Same(n, name)) ?? name;
            foreach (var t in round.Ties) { t.Home = As(t.Home); t.Away = As(t.Away); }
            var had = tree.Where(t => t.RoundKey == key).OrderBy(t => t.Slot ?? 0).ToList();
            int Slot(KnockoutTie t)
            {
                var i = had.FindIndex(x => x.HomeTeam == t.Home && x.AwayTeam == t.Away || x.HomeTeam == t.Away && x.AwayTeam == t.Home);
                return i < 0 ? int.MaxValue : i;
            }
            round.Ties = round.Ties.OrderBy(Slot).ToList();
            if (had.Count(t => t.WinnerTeam != null) > round.Ties.Count(t => t.Winner != null)) return new StandingsResult { Status = "unchanged", Log = Kept };
            // The same ties with the same winners: a screen's copy may say less or more (its legs) — it stays.
            if (had.Count == round.Ties.Count && round.Ties.All(t => had.Any(x => x.HomeTeam == t.Home && x.AwayTeam == t.Away
                && x.WinnerTeam == (t.Winner == "home" ? t.Home : t.Winner == "away" ? t.Away : null)
                && x.AggHome == (t.AggregateHome ?? t.HomeScore) && x.AggAway == (t.AggregateAway ?? t.AwayScore))))
                return new StandingsResult { Status = "unchanged", Log = Kept };
            return Standings.ApplyKnockout(h, saveKey, club, season, round);
        }
    }
}
