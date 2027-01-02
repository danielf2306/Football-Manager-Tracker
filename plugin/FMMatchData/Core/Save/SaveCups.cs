using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>The cups worked out from the save: knockout rounds and cup groups, as screen reads.</summary>
    public sealed class SaveCupsResult
    {
        public List<KnockoutRound> Rounds = new();
        public List<LeagueTable> Groups = new();
        /// <summary>A UEFA competition's league phase we play in (0.42.2): one table of every club, as a table read on screen.</summary>
        public List<LeagueTable> LeaguePhases = new();
        /// <summary>What was skipped and why (unnamed clubs, a round that doesn't add up …).</summary>
        public List<string> Notes = new();
    }

    /// <summary>
    /// Cups from the save (FM Match Data 0.38.0). fix_man gives every fixture of the game world a STAGE
    /// (SaveFixture.Stage): each round of a cup has its own, a cup's group stage one for its groups. A
    /// stage is named by the match frames of its fixtures (SaveLeague.Heads — the competition FM
    /// names), else by our own stored match that day. Per domestic cup / UEFA competition:
    ///  · knockout rounds — a stage where every club meets one opponent; stages of one competition
    ///    with no club in common, within two weeks, are one round (FM gives each semi-final a stage).
    ///    A domestic cup counts only when the club plays in it.
    ///    A domestic round is keyed by its number of ties (CupRoundKey: 16 → r32 … 1 → final); a UEFA
    ///    one is named by its place among the competition's spring rounds (Feb–June only).
    ///  · cup groups (domestic cups) — a stage where clubs meet several opponents: each set of clubs
    ///    that play one another is a group, its table counted from the played games.
    /// A round with a club the history can't name yet is skipped, and so is one whose tie of ours
    /// doesn't give our stored score.
    /// </summary>
    public static class SaveCups
    {
        public static SaveCupsResult Build(IEnumerable<SaveFixture> fixtures, IEnumerable<SaveFrameHead> heads, int clubRow,
            Func<int, string?> clubName, Func<string, string?> ourCompetitionOn, Func<string, (int For, int Against)?> ourScoreOn,
            Func<string, IReadOnlyCollection<string>, string?> knownGroupLabel)
        {
            var res = new SaveCupsResult();
            var named = new Dictionary<(int, int, string), string>();
            foreach (var h in heads)
                if (!h.Friendly && !string.IsNullOrWhiteSpace(h.Competition)) named[(h.HomeRow, h.AwayRow, h.Date)] = h.Competition!.Trim();

            // Each stage, named.
            var stages = new List<(string Comp, List<SaveFixture> Fx)>();
            foreach (var g in fixtures.Where(f => f.Stage > 0).GroupBy(f => f.Stage))
            {
                var list = g.OrderBy(f => f.Date, StringComparer.Ordinal).ToList();
                var comp = list.Select(f => named.TryGetValue((f.HomeRow, f.AwayRow, f.Date), out var n) ? n : null).Where(n => n != null)
                    .GroupBy(n => n!).OrderByDescending(x => x.Count()).Select(x => x.Key).FirstOrDefault();
                if (comp == null && list.FirstOrDefault(f => f.HomeRow == clubRow || f.AwayRow == clubRow) is { } ours) comp = ourCompetitionOn(ours.Date);
                if (comp == null || Competitions.IsFriendly(comp)) continue;
                var uefa = Competitions.Uefa(comp);
                if (uefa == null && !Competitions.IsCup(Competitions.Normalize(comp))) continue;
                stages.Add((comp, list));
            }

            foreach (var byComp in stages.GroupBy(s => Competitions.Uefa(s.Comp) ?? Competitions.Normalize(s.Comp)))
            {
                var uefa = Competitions.Uefa(byComp.First().Comp) != null;
                // A domestic cup only when the club plays in it (0.40.0 — the log listed every country's cup).
                if (!uefa && !byComp.Any(s => s.Fx.Any(f => f.HomeRow == clubRow || f.AwayRow == clubRow))) continue;
                var fmName = byComp.GroupBy(s => s.Comp).OrderByDescending(x => x.Sum(s => s.Fx.Count)).First().Key;
                var knockout = new List<List<SaveFixture>>();
                var groupStages = new List<List<SaveFixture>>();
                foreach (var (_, fx) in byComp)
                {
                    if (KnockoutShaped(fx)) knockout.Add(fx);
                    else if (!uefa) groupStages.Add(fx);
                }

                // Rounds: knockout stages of this competition within 3 days of one another.
                var rounds = new List<List<SaveFixture>>();
                foreach (var st in knockout.OrderBy(x => x[0].Date, StringComparer.Ordinal))
                {
                    var last = rounds.LastOrDefault();
                    // One round: stages with none of the last round's clubs, within two weeks of it (0.40.0 — the
                    // Toto Cup's semi-finals were played days apart, two stages of one tie each, both kept as "the final").
                    var near = last != null && Days(last[^1].Date, st[0].Date) <= 14 && !Clubs(last).Overlaps(Clubs(st)) && KnockoutShaped(last.Concat(st).ToList());
                    // Two legs FM keeps as two stages: the same pairs again, within three weeks.
                    var secondLeg = last != null && Days(last[^1].Date, st[0].Date) <= 21 && Pairs(last).SetEquals(Pairs(st)) && Pairs(last).Count == last.Count && KnockoutShaped(last.Concat(st).ToList());
                    if (near || secondLeg) last!.AddRange(st);
                    else rounds.Add(new List<SaveFixture>(st));
                }
                if (uefa) rounds = rounds.Where(r => Month(r[0].Date) is >= 2 and <= 6).ToList();

                // 0.42.2: a UEFA league phase (September to January) — one table of all its clubs, only
                // with us in it (the user's rule, 0.34.14). It used to come only from FM's table screen.
                if (uefa)
                {
                    var phase = byComp.SelectMany(st => st.Fx).Where(f => Month(f.Date) is >= 9 or 1).ToList();
                    var phaseTable = LeaguePhase(phase, clubRow, clubName, ourScoreOn, fmName, res.Notes);
                    if (phaseTable != null) res.LeaguePhases.Add(new LeagueTable { Competition = fmName, Rows = phaseTable });
                }

                var built = new List<(List<SaveFixture> Fx, List<KnockoutTie> Ties)>();
                foreach (var r in rounds)
                {
                    var pairs = r.GroupBy(f => (Math.Min(f.HomeRow, f.AwayRow), Math.Max(f.HomeRow, f.AwayRow))).ToList();
                    var unnamed = pairs.SelectMany(p => new[] { p.Key.Item1, p.Key.Item2 }).Where(row => string.IsNullOrWhiteSpace(clubName(row))).Distinct().ToList();
                    if (unnamed.Count > 0) { res.Notes.Add($"{fmName} round of {r[0].Date}: {unnamed.Count} club(s) not named yet (rows {string.Join(", ", unnamed.Take(5))})"); continue; }
                    if (uefa && pairs.Count > 1 && pairs.Any(p => p.Count() != 2)) { res.Notes.Add($"{fmName} round of {r[0].Date}: not both legs in the save — skipped"); continue; }
                    var ties = pairs.Select(p => Tie(p.OrderBy(f => f.Date, StringComparer.Ordinal).ToList(), uefa, clubName)).Where(t => t != null).Select(t => t!).ToList();
                    // Our own tie must give our stored score (one match: that day's; two legs: each leg's).
                    var bad = r.Where(f => f.Played && (f.HomeRow == clubRow || f.AwayRow == clubRow)).FirstOrDefault(f =>
                    {
                        var stored = ourScoreOn(f.Date);
                        if (stored == null) return false;
                        var (gf, ga) = f.HomeRow == clubRow ? (f.HomeGoals!.Value, f.AwayGoals!.Value) : (f.AwayGoals!.Value, f.HomeGoals!.Value);
                        return stored.Value.For != gf || stored.Value.Against != ga;
                    });
                    if (bad != null) { res.Notes.Add($"{fmName} round of {r[0].Date}: our tie isn't our stored score — skipped"); continue; }
                    built.Add((r, ties));
                }
                // A domestic cup has one final: of several one-tie rounds only the last is it.
                if (!uefa) built = built.Where((b, i) => b.Ties.Count != 1 || !built.Skip(i + 1).Any(x => x.Ties.Count == 1)).ToList();
                for (int i = 0; i < built.Count; i++)
                {
                    var stage = uefa ? UefaStage(built[i].Ties.Count, built.Skip(i + 1).Any(b => b.Ties.Count == 8)) : null;
                    if (uefa && stage == null) continue;
                    res.Rounds.Add(new KnockoutRound { Competition = fmName, Stage = stage, Ties = built[i].Ties });
                }

                // Groups: the clubs of a group stage that play one another.
                var groupFx = groupStages.SelectMany(x => x).ToList();
                if (groupFx.Count == 0) continue;
                var groups = Components(groupFx);
                var letter = 0;
                foreach (var g in groups.OrderBy(g => g.Min(f => f.Date), StringComparer.Ordinal).ThenBy(g => g.Min(f => Math.Min(f.HomeRow, f.AwayRow))))
                {
                    var rows = g.SelectMany(f => new[] { f.HomeRow, f.AwayRow }).Distinct().ToList();
                    var unnamed = rows.Where(row => string.IsNullOrWhiteSpace(clubName(row))).ToList();
                    if (unnamed.Count > 0) { res.Notes.Add($"{fmName} group: {unnamed.Count} club(s) not named yet"); letter++; continue; }
                    var teams = rows.Select(row => clubName(row)!).ToList();
                    var label = knownGroupLabel(fmName, teams) ?? "Group " + (char)('A' + letter);
                    letter++;
                    var table = GroupTable(g, rows, clubName);
                    if (table.Count == 0) continue;
                    res.Groups.Add(new LeagueTable { Competition = fmName, IsGroup = true, Group = label, Rows = table });
                }
            }
            return res;
        }

        /// <summary>
        /// A UEFA league phase's table from its fixtures: null when we're not in it, it's too small to be
        /// one (under 24 clubs), no game is played yet, a club isn't named, or our own games aren't our
        /// stored scores (each note says which).
        /// </summary>
        public static List<TableRowDto>? LeaguePhase(List<SaveFixture> fx, int clubRow, Func<int, string?> clubName,
            Func<string, (int For, int Against)?> ourScoreOn, string fmName, List<string> notes)
        {
            if (fx.Count == 0) return null;
            var rows = Clubs(fx).ToList();
            if (!rows.Contains(clubRow)) return null;
            if (rows.Count < 24) return null;
            if (!fx.Any(f => f.Played)) return null;
            var unnamed = rows.Where(r => string.IsNullOrWhiteSpace(clubName(r))).ToList();
            if (unnamed.Count > 0) { notes.Add($"{fmName} league phase: {unnamed.Count} club(s) not named yet (rows {string.Join(", ", unnamed.Take(5))})"); return null; }
            var bad = fx.Where(f => f.Played && (f.HomeRow == clubRow || f.AwayRow == clubRow)).FirstOrDefault(f =>
            {
                var stored = ourScoreOn(f.Date);
                if (stored == null) return false;
                var (gf, ga) = f.HomeRow == clubRow ? (f.HomeGoals!.Value, f.AwayGoals!.Value) : (f.AwayGoals!.Value, f.HomeGoals!.Value);
                return stored.Value.For != gf || stored.Value.Against != ga;
            });
            if (bad != null) { notes.Add($"{fmName} league phase: our game of {bad.Date} isn't our stored score — skipped"); return null; }
            var seen = new HashSet<(int, int, string)>();
            var once = fx.Where(f => seen.Add((f.HomeRow, f.AwayRow, f.Date))).ToList();
            var table = GroupTable(once, rows, clubName);
            return table.Count == 0 ? null : table;
        }

        /// <summary>Every club of the stage meets one opponent (once, or home and away).</summary>
        public static bool KnockoutShaped(List<SaveFixture> fx)
        {
            var opp = new Dictionary<int, int>();
            foreach (var f in fx)
            {
                if (opp.TryGetValue(f.HomeRow, out var a) && a != f.AwayRow) return false;
                if (opp.TryGetValue(f.AwayRow, out var b) && b != f.HomeRow) return false;
                opp[f.HomeRow] = f.AwayRow;
                opp[f.AwayRow] = f.HomeRow;
            }
            return fx.GroupBy(f => (Math.Min(f.HomeRow, f.AwayRow), Math.Max(f.HomeRow, f.AwayRow))).All(p => p.Count() <= 2);
        }

        /// <summary>A tie: one match (a domestic cup), or two legs (UEFA) — aggregate and winner once both are played.</summary>
        public static KnockoutTie? Tie(List<SaveFixture> legs, bool twoLegs, Func<int, string?> clubName)
        {
            var first = legs[0];
            var t = new KnockoutTie { Home = clubName(first.HomeRow) ?? "", Away = clubName(first.AwayRow) ?? "" };
            if (!twoLegs || legs.Count == 1)
            {
                var f = legs[^1];
                var flip = f.HomeRow != first.HomeRow;
                if (!f.Played) return t;
                int h = flip ? f.AwayGoals!.Value : f.HomeGoals!.Value, a = flip ? f.HomeGoals!.Value : f.AwayGoals!.Value;
                t.HomeScore = h; t.AwayScore = a;
                if (twoLegs) { t.AggregateHome = h; t.AggregateAway = a; }
                int? hp = flip ? f.AwayPens : f.HomePens, ap = flip ? f.HomePens : f.AwayPens;
                if (h != a) t.Winner = h > a ? "home" : "away";
                else if (hp != null && ap != null && hp != ap) { t.Winner = hp > ap ? "home" : "away"; t.DecidedOnPenalties = true; }
                if (twoLegs && legs.Count == 1) t.Winner = null;   // the second leg isn't in the save yet
                return t;
            }
            var l1 = legs[0]; var l2 = legs[1];
            if (!l1.Played) return t;
            int aggH = l1.HomeGoals!.Value, aggA = l1.AwayGoals!.Value;
            t.HomeScore = l1.HomeGoals; t.AwayScore = l1.AwayGoals;
            if (l2.Played)
            {
                aggH += l2.AwayGoals!.Value; aggA += l2.HomeGoals!.Value;
                t.HomeScore = l2.AwayGoals; t.AwayScore = l2.HomeGoals;
                if (aggH != aggA) t.Winner = aggH > aggA ? "home" : "away";
                else if (l2.HomePens != null && l2.AwayPens != null && l2.HomePens != l2.AwayPens)
                { t.Winner = l2.AwayPens > l2.HomePens ? "home" : "away"; t.DecidedOnPenalties = true; }
            }
            t.AggregateHome = aggH; t.AggregateAway = aggA;
            return t;
        }

        /// <summary>A UEFA spring round by its ties: 8 = the knockout play-off when another 8-tie round follows, else the round of 16.</summary>
        public static string? UefaStage(int ties, bool another8Later) => ties switch
        {
            8 => another8Later ? "Knock Out Play Off Round" : "Round of 16",
            4 => "Quarter-finals",
            2 => "Semi-finals",
            1 => "Final",
            _ => null,
        };

        private static HashSet<int> Clubs(List<SaveFixture> fx) => fx.SelectMany(f => new[] { f.HomeRow, f.AwayRow }).ToHashSet();

        private static HashSet<(int, int)> Pairs(List<SaveFixture> fx) =>
            fx.Select(f => (Math.Min(f.HomeRow, f.AwayRow), Math.Max(f.HomeRow, f.AwayRow))).ToHashSet();

        private static List<List<SaveFixture>> Components(List<SaveFixture> fx)
        {
            var parent = new Dictionary<int, int>();
            int Find(int x) { if (!parent.TryGetValue(x, out var p)) return parent[x] = x; return p == x ? x : parent[x] = Find(p); }
            foreach (var f in fx) parent[Find(f.HomeRow)] = Find(f.AwayRow);
            return fx.GroupBy(f => Find(f.HomeRow)).Select(g => g.ToList()).ToList();
        }

        private static List<TableRowDto> GroupTable(List<SaveFixture> fx, List<int> rows, Func<int, string?> clubName)
        {
            var acc = rows.ToDictionary(r => r, _ => new int[6]);
            foreach (var f in fx.Where(f => f.Played))
            {
                Count(acc[f.HomeRow], f.HomeGoals!.Value, f.AwayGoals!.Value);
                Count(acc[f.AwayRow], f.AwayGoals!.Value, f.HomeGoals!.Value);
            }
            if (acc.Values.All(a => a[0] == 0)) return new List<TableRowDto>();
            var list = acc.Select(kv => new TableRowDto
            {
                Team = clubName(kv.Key)!, Played = kv.Value[0], Won = kv.Value[1], Drawn = kv.Value[2], Lost = kv.Value[3],
                GoalsFor = kv.Value[4], GoalsAgainst = kv.Value[5], GoalDifference = kv.Value[4] - kv.Value[5], Points = kv.Value[1] * 3 + kv.Value[2],
            }).OrderByDescending(r => r.Points).ThenByDescending(r => r.GoalDifference).ThenByDescending(r => r.GoalsFor).ThenBy(r => r.Team, StringComparer.Ordinal).ToList();
            for (int i = 0; i < list.Count; i++) list[i].Position = i + 1;
            return list;

            static void Count(int[] a, int gf, int ga)
            {
                a[0]++; a[4] += gf; a[5] += ga;
                if (gf > ga) a[1]++; else if (gf == ga) a[2]++; else a[3]++;
            }
        }

        private static int Days(string a, string b) =>
            DateTime.TryParseExact(a, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var x)
            && DateTime.TryParseExact(b, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var y) ? (int)Math.Abs((y - x).TotalDays) : int.MaxValue;

        private static int Month(string d) => d.Length >= 7 && int.TryParse(d.Substring(5, 2), out var m) ? m : 0;
    }
}
