using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Every per-player number FM's Player Stats screen gives (StoredPlayer.Stats, FM's own keys),
    /// grouped the way FM groups its tabs — the C# side of GROUPS in src/playerMatchStats.ts. The
    /// numbers were read and stored since 0.2.0 but no page of the Tracker showed them (0.23.11).
    /// </summary>
    public static class PlayerStatCatalog
    {
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        /// <summary>A number of one group: a single key, or a made / attempted pair.</summary>
        public sealed record Def(string Label, string? Key = null, string? Made = null, string? Tried = null, string Fmt = "");

        public static readonly (string Group, Def[] Defs)[] Groups =
        {
            ("Attacking", new[]
            {
                new Def("xG", "ExpectedGoals", Fmt: "2"), new Def("xA", "ExpectedAssists", Fmt: "2"),
                new Def("Shots on target", Made: "ShotsOnTarget", Tried: "TotalShots"), new Def("Clear-cut chances", "ClearCutChances"),
                new Def("Key passes", "KeyPasses"), new Def("Woodwork", "ShotHitWoodwork"), new Def("Free-kick goals", "DirectFreeKickGoals"),
            }),
            ("Passing", new[]
            {
                new Def("Passes", Made: "PassCompleted", Tried: "PassAttempts"), new Def("Short", Made: "ShortPassesCompleted", Tried: "ShortPassesAttempted"),
                new Def("Medium", Made: "MediumPassesCompleted", Tried: "MediumPassesAttempted"), new Def("Long", Made: "LongPassesCompleted", Tried: "LongPassesAttempted"),
                new Def("Progressive", "ProgressivePasses"), new Def("Final third (open play)", "OpenPlayFinalThirdPasses"),
                new Def("Crosses", Made: "CrossesCompleted", Tried: "CrossAttempts"), new Def("Open-play crosses", Made: "OpenPlayCrossesCompleted", Tried: "OpenPlayCrossesAttempted"),
            }),
            ("Defending", new[]
            {
                new Def("Tackles", Made: "TackleCompleted", Tried: "TackleAttempts"), new Def("Key tackles", "KeyTackles"), new Def("Possession won", "PossessionWon"),
                new Def("Clearances", "Clearances"), new Def("Blocks", "ShotsBlockedDefending"), new Def("Aerial duels", Made: "AerialDuelsCompleted", Tried: "AerialDuelsAttempted"),
                new Def("Key headers", "KeyHeaders"), new Def("Fouls", "FoulsMade"), new Def("Fouled", "FoulsAgainst"), new Def("Mistakes → goal", "GoalMistakes"),
            }),
            ("Goalkeeping", new[]
            {
                new Def("Saves", "TotalSaves"), new Def("Held", "SavesHeld"), new Def("Parried", "SavesParried"), new Def("Tipped", "SavesTipped"),
                new Def("Save attempts", "SaveAttempts"), new Def("Save %", "SavesPercentage", Fmt: "%"), new Def("Shots faced", "ShotsFaced"), new Def("Conceded", "Conceded"),
            }),
            ("Physical", new[] { new Def("Distance", "DistanceRan", Fmt: "km"), new Def("Sprints", "Sprints") }),
            ("Set pieces", new[]
            {
                new Def("Corners", "Corners"), new Def("Throw-ins", "ThrowIns"), new Def("Attacking free kicks", "AttackingFreeKicks"), new Def("Defending free kicks", "DefendingFreeKicks"),
            }),
        };

        private static readonly HashSet<string> Known = new(Groups.SelectMany(g => g.Defs).SelectMany(d => new[] { d.Key, d.Made, d.Tried }).Where(k => k != null)!
            .Append("PassCompletionPercentage")!);

        private static readonly HashSet<string> NotSummed = new() { "PassCompletionPercentage", "SavesPercentage" };

        /// <summary>"PassesCompleted" → "Passes completed" (a key the catalogue doesn't know).</summary>
        public static string Label(string key)
        {
            var sb = new System.Text.StringBuilder();
            for (var i = 0; i < key.Length; i++)
            {
                var ch = key[i];
                if (i > 0 && char.IsUpper(ch) && (char.IsLower(key[i - 1]) || char.IsDigit(key[i - 1]) || (i + 1 < key.Length && char.IsLower(key[i + 1])))) sb.Append(' ');
                sb.Append(i == 0 ? ch : char.ToLowerInvariant(ch));
            }
            return sb.ToString();
        }

        private static string Num(double v, string fmt) => fmt switch
        {
            "2" => TrackerBuilder.F2(v),
            "1" => TrackerBuilder.F1(v),
            "km" => TrackerBuilder.F1(v) + " km",
            "%" => Math.Round(v, MidpointRounding.AwayFromZero).ToString("0", Inv) + "%",
            _ => v % 1 == 0 ? v.ToString("0", Inv) : TrackerBuilder.F1(v),
        };

        private static string? Cell(Dictionary<string, double>? s, Def d, bool pct)
        {
            if (s == null) return null;
            if (d.Made != null && d.Tried != null)
            {
                var hasM = s.TryGetValue(d.Made, out var m);
                var hasT = s.TryGetValue(d.Tried, out var t);
                if (!hasM && !hasT) return null;
                if (!hasT) return Num(m, "");
                return $"{Num(m, "")}/{Num(t, "")}" + (pct && t > 0 ? $" · {Math.Round(m / t * 100, MidpointRounding.AwayFromZero).ToString("0", Inv)}%" : "");
            }
            return d.Key != null && s.TryGetValue(d.Key, out var v) ? Num(v, d.Fmt) : null;
        }

        private static bool Positive(Dictionary<string, double>? s, Def d) =>
            s != null && new[] { d.Key, d.Made, d.Tried }.Any(k => k != null && s.TryGetValue(k, out var v) && v > 0);

        /// <summary>
        /// A match's player numbers: one table per group, a row per player with a number in it, a
        /// column per number somebody has. The Goalkeeping table lists only who made / faced a save.
        /// </summary>
        public static List<Block> MatchBlocks(StoredMatch m)
        {
            var blocks = new List<Block>();
            var players = m.Players.Where(p => p.Stats is { Count: > 0 })
                .OrderByDescending(p => p.Started == true).ThenByDescending(p => p.Minutes ?? 0).ToList();
            if (players.Count == 0) return blocks;
            foreach (var (group, defs) in Groups)
            {
                var cols = defs.Where(d => players.Any(p => Positive(p.Stats, d))).ToList();
                if (cols.Count == 0) continue;
                var rows = players.Where(p => group != "Goalkeeping" || cols.Any(d => Positive(p.Stats, d))).ToList();
                var b = new Block { Kind = "table", Title = "Player stats · " + group };
                b.Columns.Add(new Column { Title = "Player" });
                foreach (var d in cols) b.Columns.Add(new Column { Title = d.Label, Width = Math.Max(70, 22 + d.Label.Length * 8), Numeric = true });
                foreach (var p in rows)
                {
                    var row = new TableRowView { Open = "player:" + p.Name };
                    row.Cells.Add(p.Name + (p.Started == false ? " (sub)" : ""));
                    row.Tones.Add(null);
                    foreach (var d in cols)
                    {
                        row.Cells.Add(Cell(p.Stats, d, pct: false) ?? "—");
                        row.Tones.Add(Positive(p.Stats, d) ? null : "muted");
                    }
                    b.Rows.Add(row);
                }
                blocks.Add(b);
            }
            return blocks;
        }

        /// <summary>
        /// One player over many matches: each number added up over the matches carrying it, with
        /// its per-90 over the minutes of those matches (270+ minutes), pairs as made/attempted · %.
        /// </summary>
        public static List<Block> TotalsBlocks(IEnumerable<StoredPlayer> rows)
        {
            var with = rows.Where(p => p.Stats is { Count: > 0 }).ToList();
            var blocks = new List<Block>();
            if (with.Count == 0) return blocks;
            (double Sum, int Minutes, int N)? Total(string? key)
            {
                if (key == null) return null;
                var has = with.Where(p => p.Stats!.ContainsKey(key)).ToList();
                if (has.Count == 0) return null;
                return (has.Sum(p => p.Stats![key]), has.Sum(p => p.Minutes ?? 0), has.Count);
            }
            string? Per90((double Sum, int Minutes, int N) t, string fmt = "") => t.Minutes >= 90
                ? $"{(fmt == "km" ? TrackerBuilder.F1(t.Sum / t.Minutes * 90) + " km" : TrackerBuilder.F2(t.Sum / t.Minutes * 90))} per 90" : null;
            foreach (var (group, defs) in Groups)
            {
                var lines = new List<Line>();
                var any = false;
                foreach (var d in defs)
                {
                    if (d.Made != null && d.Tried != null)
                    {
                        var m = Total(d.Made); var t = Total(d.Tried);
                        if (m == null && t == null) continue;
                        if ((m?.Sum ?? 0) > 0 || (t?.Sum ?? 0) > 0) any = true;
                        var made = m?.Sum ?? 0;
                        lines.Add(new Line
                        {
                            Text = d.Label,
                            Sub = m != null ? Per90(m.Value) : null,
                            Value = t != null ? $"{Num(made, "")}/{Num(t.Value.Sum, "")}" + (t.Value.Sum > 0 ? $" · {Math.Round(made / t.Value.Sum * 100, MidpointRounding.AwayFromZero).ToString("0", Inv)}%" : "") : Num(made, ""),
                        });
                    }
                    else if (d.Key != null && !NotSummed.Contains(d.Key) && Total(d.Key) is { } v)
                    {
                        if (v.Sum > 0) any = true;
                        lines.Add(new Line { Text = d.Label, Sub = Per90(v, d.Fmt), Value = Num(v.Sum, d.Fmt) });
                    }
                }
                if (any) blocks.Add(Block.Lines_($"FM match stats · {group}", lines));
            }
            var other = with.SelectMany(p => p.Stats!.Keys).Distinct().Where(k => !Known.Contains(k)).OrderBy(k => k, StringComparer.Ordinal)
                .Select(k => (Key: k, T: Total(k)!.Value)).Where(x => x.T.Sum != 0).ToList();
            if (other.Count > 0) blocks.Add(Block.Lines_("FM match stats · Other", other.Select(x => new Line { Text = Label(x.Key), Sub = Per90(x.T), Value = Num(x.T.Sum, "") })));
            if (blocks.Count > 0) blocks[0].Note = $"From FM's Player Stats screen — {with.Count} match{(with.Count == 1 ? "" : "es")} carry these numbers.";
            return blocks;
        }
    }
}
