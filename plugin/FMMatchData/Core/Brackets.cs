using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>One tie of a knockout tree in the app's knockout_ties shape (src/knockoutBracket.ts BracketTie).</summary>
    public sealed class BracketTie
    {
        [JsonPropertyName("round_key")] public string RoundKey { get; set; } = "";
        [JsonPropertyName("slot")] public int? Slot { get; set; }
        [JsonPropertyName("home_team")] public string HomeTeam { get; set; } = "";
        [JsonPropertyName("away_team")] public string? AwayTeam { get; set; }
        [JsonPropertyName("leg1_home_score")] public int? Leg1HomeScore { get; set; }
        [JsonPropertyName("leg1_away_score")] public int? Leg1AwayScore { get; set; }
        [JsonPropertyName("leg2_home_score")] public int? Leg2HomeScore { get; set; }
        [JsonPropertyName("leg2_away_score")] public int? Leg2AwayScore { get; set; }
        [JsonPropertyName("agg_home")] public int? AggHome { get; set; }
        [JsonPropertyName("agg_away")] public int? AggAway { get; set; }
        [JsonPropertyName("pens_home")] public int? PensHome { get; set; }
        [JsonPropertyName("pens_away")] public int? PensAway { get; set; }
        [JsonPropertyName("winner_team")] public string? WinnerTeam { get; set; }
    }

    /// <summary>knockoutScreenRound's result: the competition the app files it under, the round, its ties — or why not.</summary>
    public sealed class ScreenRound
    {
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("key")] public string? Key { get; set; }
        [JsonPropertyName("ties")] public List<BracketTie>? Ties { get; set; }
        [JsonPropertyName("skip")] public string? Skip { get; set; }
    }

    public sealed class BracketChange
    {
        /// <summary>"draw", "advanced", "eliminated" or "champion".</summary>
        public string Type = "";
        public string? Round;
        public string? Opponent;
        public string? Winner, RunnerUp;
        public bool IsUs;
    }

    /// <summary>
    /// C# port of src/knockoutScreen.ts and src/knockoutBracket.ts: an FM knockout round as
    /// the ties of one bracket round, the whole tree normalised (aggregates, winners, slots)
    /// and what changed since the last copy — our draw, progress or exit, the champion.
    /// </summary>
    public static class Brackets
    {
        public static readonly string[] Rounds = { "r32", "playoff", "r16", "qf", "sf", "final" };

        public static string RoundLabel(string r) => r switch
        {
            "r32" => "the Round of 32", "playoff" => "the knockout play-off", "r16" => "the Round of 16",
            "qf" => "the quarter-finals", "sf" => "the semi-finals", "final" => "the final", _ => r,
        };

        /// <summary>knockoutScreenRound — names are normalised by Competitions (FM's "Gvia HaMedina" → "State Cup").</summary>
        public static ScreenRound ScreenRound(KnockoutRound round)
        {
            var uefa = Competitions.Uefa(round.Competition);
            var cupName = uefa != null ? null : Competitions.Normalize((round.Competition ?? "").Trim());
            var competition = uefa ?? (Competitions.IsCup(cupName) ? cupName : null);
            var key = uefa != null ? Competitions.KnockoutRoundKey(round.Stage) : Competitions.CupRoundKey(round.Stage, round.Ties.Count);
            if (competition == null) return new ScreenRound { Skip = $"not a knockout competition the app tracks ({round.Competition ?? "?"} / {round.Stage ?? "?"})" };
            if (key == null)
                return new ScreenRound
                {
                    Skip = uefa != null
                        ? $"not a UEFA knockout round the app knows ({round.Competition ?? "?"} / {round.Stage ?? "?"})"
                        : $"{competition}: {round.Stage ?? "this round"} ({round.Ties.Count} ties) is before the 32-team bracket",
                };
            return new ScreenRound
            {
                Competition = competition,
                Key = key,
                Ties = round.Ties.Select(t =>
                {
                    // A cup tie is one match: its score is the tie's (FM shows an aggregate only for two-legged ties).
                    var oneMatch = uefa == null && t.AggregateHome == null;
                    return new BracketTie
                    {
                        RoundKey = key,
                        HomeTeam = t.Home,
                        AwayTeam = t.Away,
                        Leg1HomeScore = oneMatch ? t.HomeScore : null,
                        Leg1AwayScore = oneMatch ? t.AwayScore : null,
                        AggHome = t.AggregateHome ?? (uefa != null ? null : t.HomeScore),
                        AggAway = t.AggregateAway ?? (uefa != null ? null : t.AwayScore),
                        WinnerTeam = t.Winner == "home" ? t.Home : t.Winner == "away" ? t.Away : null,
                    };
                }).ToList(),
            };
        }

        private static bool Same(string? a, string? b) => !string.IsNullOrEmpty(a) && !string.IsNullOrEmpty(b) && a.Trim().ToLowerInvariant() == b.Trim().ToLowerInvariant();
        private static int? Score(int? v) => v is >= 0 and < 100 ? v : null;
        private static string? Team(string? v) => string.IsNullOrWhiteSpace(v) ? null : (v.Trim().Length > 120 ? v.Trim().Substring(0, 120) : v.Trim());

        /// <summary>normalizePluginBracket for ties already in our shape: deduped, completed, slotted. Null when none is usable.</summary>
        public static List<BracketTie>? Normalize(IEnumerable<BracketTie> raw)
        {
            var ties = new List<BracketTie>();
            var seen = new HashSet<string>();
            foreach (var x in raw.Take(64))
            {
                if (!Rounds.Contains(x.RoundKey)) return null;
                var home = Team(x.HomeTeam);
                if (home == null) continue;
                var away = Team(x.AwayTeam);
                if (!seen.Add($"{x.RoundKey}|{home.ToLowerInvariant()}|{(away ?? "").ToLowerInvariant()}")) continue;
                var final = x.RoundKey == "final";
                var t = new BracketTie
                {
                    RoundKey = x.RoundKey,
                    HomeTeam = home,
                    AwayTeam = away,
                    Leg1HomeScore = Score(x.Leg1HomeScore),
                    Leg1AwayScore = Score(x.Leg1AwayScore),
                    Leg2HomeScore = final ? null : Score(x.Leg2HomeScore),
                    Leg2AwayScore = final ? null : Score(x.Leg2AwayScore),
                    AggHome = Score(x.AggHome),
                    AggAway = Score(x.AggAway),
                    PensHome = Score(x.PensHome),
                    PensAway = Score(x.PensAway),
                    WinnerTeam = Team(x.WinnerTeam),
                };
                CompleteTie(t);
                ties.Add(t);
            }
            if (ties.Count == 0) return null;
            AssignSlots(ties);
            return ties;
        }

        /// <summary>Aggregate from both legs (or the one-off final), winner from aggregate / penalties; undecided stays undecided.</summary>
        public static void CompleteTie(BracketTie t)
        {
            if (t.AggHome == null && t.AggAway == null)
            {
                if (t.RoundKey == "final" && t.Leg1HomeScore != null && t.Leg1AwayScore != null)
                {
                    t.AggHome = t.Leg1HomeScore;
                    t.AggAway = t.Leg1AwayScore;
                }
                else if (t.Leg1HomeScore != null && t.Leg1AwayScore != null && t.Leg2HomeScore != null && t.Leg2AwayScore != null)
                {
                    t.AggHome = t.Leg1HomeScore + t.Leg2AwayScore;
                    t.AggAway = t.Leg1AwayScore + t.Leg2HomeScore;
                }
            }
            if (t.WinnerTeam != null && !Same(t.WinnerTeam, t.HomeTeam) && !Same(t.WinnerTeam, t.AwayTeam)) t.WinnerTeam = null;
            if (t.WinnerTeam != null || t.AwayTeam == null || t.AggHome == null || t.AggAway == null) return;
            // Two-legged ties are only decided once leg 2 has been played.
            var decided = t.RoundKey == "final" || t.Leg2HomeScore != null || t.Leg1HomeScore == null;
            if (!decided) return;
            if (t.AggHome > t.AggAway) t.WinnerTeam = t.HomeTeam;
            else if (t.AggAway > t.AggHome) t.WinnerTeam = t.AwayTeam;
            else if (t.PensHome != null && t.PensAway != null && t.PensHome != t.PensAway)
                t.WinnerTeam = t.PensHome > t.PensAway ? t.HomeTeam : t.AwayTeam;
        }

        /// <summary>Stable top-to-bottom order per round.</summary>
        private static void AssignSlots(List<BracketTie> ties)
        {
            var sorted = ties.OrderBy(t => Array.IndexOf(Rounds, t.RoundKey)).ToList();
            ties.Clear();
            ties.AddRange(sorted);
            var next = new Dictionary<string, int>();
            foreach (var t in ties)
            {
                var s = next.GetValueOrDefault(t.RoundKey);
                t.Slot = s;
                next[t.RoundKey] = s + 1;
            }
        }

        /// <summary>bracketChanges: our new opponent once drawn, our progress or exit once decided, the champion.</summary>
        public static List<BracketChange> Changes(List<BracketTie> before, List<BracketTie> after, string? ourTeam)
        {
            var output = new List<BracketChange>();
            bool HasUs(BracketTie t, string us) => Same(t.HomeTeam, us) || Same(t.AwayTeam, us);
            string OtherSide(BracketTie t, string us) => (Same(t.HomeTeam, us) ? t.AwayTeam : t.HomeTeam) ?? "";
            if (ourTeam != null)
            {
                foreach (var t in after)
                {
                    if (!HasUs(t, ourTeam) || t.AwayTeam == null) continue;
                    var prev = before.FirstOrDefault(p => p.RoundKey == t.RoundKey && HasUs(p, ourTeam));
                    var opponent = OtherSide(t, ourTeam);
                    if (prev == null || prev.AwayTeam == null) output.Add(new BracketChange { Type = "draw", Round = t.RoundKey, Opponent = opponent });
                    if (t.WinnerTeam != null && prev?.WinnerTeam == null)
                        output.Add(new BracketChange { Type = Same(t.WinnerTeam, ourTeam) ? "advanced" : "eliminated", Round = t.RoundKey, Opponent = opponent });
                }
            }
            var fin = after.FirstOrDefault(t => t.RoundKey == "final" && t.WinnerTeam != null && t.AwayTeam != null);
            var prevFinal = before.FirstOrDefault(t => t.RoundKey == "final");
            var weWonFinal = output.Any(c => c.Type == "advanced" && c.Round == "final");
            if (fin != null && prevFinal?.WinnerTeam == null && !weWonFinal)
            {
                var winner = fin.WinnerTeam!;
                output.Add(new BracketChange
                {
                    Type = "champion",
                    Winner = winner,
                    RunnerUp = Same(winner, fin.HomeTeam) ? fin.AwayTeam : fin.HomeTeam,
                    IsUs = ourTeam != null && Same(winner, ourTeam),
                });
            }
            return output;
        }
    }
}
