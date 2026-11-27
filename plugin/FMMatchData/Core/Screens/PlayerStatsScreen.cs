using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    public sealed class StatsScreenPlayer
    {
        [JsonPropertyName("fmId")] public int FmId { get; set; }
        /// <summary>FM's display name — "Omri Glazer", "Bruninho".</summary>
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("stats")] public Dictionary<string, double> Stats { get; set; } = new();
        /// <summary>The Time column: 1 came on, 2 went off, 3 booked, 4 sent off, 6 came on and went off.</summary>
        [JsonPropertyName("incident")] public int? Incident { get; set; }
        [JsonPropertyName("matchTime")] public int? MatchTime { get; set; }
    }

    public sealed class PlayerStatsScreen
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "player_match_stats";
        /// <summary>The screen's own "ishometeam" — the team shown played at home.</summary>
        [JsonPropertyName("home")] public bool? Home { get; set; }
        [JsonPropertyName("players")] public List<StatsScreenPlayer> Players { get; set; } = new();
    }

    /// <summary>One stored player row of a match, for <see cref="PlayerStatsParser.PickMatch"/>.</summary>
    public sealed class StatsMatchRow
    {
        public string MatchId = "";
        public int? FmId;
        public string Name = "";
        public double? Rating;
        public int? Goals;
        public int? Assists;
    }

    /// <summary>
    /// C# port of parsePlayerMatchStats / statsScreenMinutes / pickStatsMatch
    /// (src/pluginScreens.ts): FM27's Player Stats screen of a match — one team, every
    /// player with his FM id and ~55 numbers; its Time column is the only place FM27
    /// shows substitutions. It names no match: PickMatch finds it by the players' ratings.
    /// </summary>
    public static class PlayerStatsParser
    {
        private static readonly HashSet<string> NotScreenStats = new() { "TotalRating", "Goals", "Assists", "IncidentType", "MatchTime", "Player" };
        private const RegexOptions O = RegexOptions.Compiled | RegexOptions.CultureInvariant;
        private static readonly Regex RxExpanded = new(@"/PlayerStatsExpanded\d+/", O);
        private static readonly Regex RxTop = new(@"^\./([0-9a-f]{32}[0-9A-F]+)/ishometeam$", O);
        private static readonly Regex RxItem = new(@"^(.*)/Items/([0-9A-F]+)/(binding/[A-Z][A-Za-z]+|[0-9A-F]+/binding/Name|[0-9A-F]+/2/3/1/Person/UniqueId|[0-9A-F]+/Player/SquadNumber)$", O);
        private static readonly Regex RxColumn = new(@"^[0-9A-F]+/", O);
        private static readonly Regex RxStat = new(@"^binding/([A-Z][A-Za-z]+)$", O);
        private static readonly Regex RxRoot = new(@"^\./([0-9a-f]{32}[0-9A-F]+)/", O);

        public static PlayerStatsScreen? Parse(List<BindingLine> lines)
        {
            var tables = new Dictionary<string, Dictionary<int, Dictionary<string, string>>>();
            var isHome = new Dictionary<string, bool>();
            foreach (var l in lines)
            {
                if (IsPortal(l.Path) || RxExpanded.IsMatch(l.Path)) continue;
                var top = RxTop.Match(l.Path);
                if (top.Success) { isHome[top.Groups[1].Value] = l.Value == "True"; continue; }
                var m = RxItem.Match(l.Path);
                if (!m.Success) continue;
                if (!tables.TryGetValue(m.Groups[1].Value, out var t)) tables[m.Groups[1].Value] = t = new();
                var ix = Hex(m.Groups[2].Value);
                if (!t.TryGetValue(ix, out var row)) t[ix] = row = new();
                var key = RxColumn.Replace(m.Groups[3].Value, "");
                if (!row.ContainsKey(key)) row[key] = l.Value;
            }

            (string path, List<StatsScreenPlayer> players)? best = null;
            foreach (var (path, items) in tables)
            {
                var players = new List<StatsScreenPlayer>();
                foreach (var (_, r) in items.OrderBy(kv => kv.Key))
                {
                    var fmId = Int(r.GetValueOrDefault("2/3/1/Person/UniqueId"));
                    if (fmId == null || fmId <= 0) continue;
                    var stats = new Dictionary<string, double>();
                    foreach (var (k, v) in r)
                    {
                        var sm = RxStat.Match(k);
                        if (!sm.Success || NotScreenStats.Contains(sm.Groups[1].Value)) continue;
                        if (Num(v) is double n) stats[sm.Groups[1].Value] = Round2(n);
                    }
                    var nameRaw = r.GetValueOrDefault("binding/Name");
                    var link = !string.IsNullOrEmpty(nameRaw) ? DecodeLink(nameRaw) : null;
                    var rating = Num(r.GetValueOrDefault("binding/TotalRating"));
                    players.Add(new StatsScreenPlayer
                    {
                        FmId = fmId.Value,
                        Name = link?.Display ?? "",
                        FullName = link?.Full,
                        Shirt = Int(r.GetValueOrDefault("Player/SquadNumber")),
                        Rating = rating != null && rating > 0 ? Round2(rating.Value) : null,
                        Goals = Int(r.GetValueOrDefault("binding/Goals")) ?? 0,
                        Assists = Int(r.GetValueOrDefault("binding/Assists")) ?? 0,
                        Stats = stats,
                        Incident = Int(r.GetValueOrDefault("binding/IncidentType")),
                        MatchTime = Int(r.GetValueOrDefault("binding/MatchTime")),
                    });
                }
                // A real stats table: several players, each with a few numbers.
                if (players.Count < 5 || players.Count(p => p.Stats.Count >= 3) < 5) continue;
                if (best == null || players.Count > best.Value.players.Count) best = (path, players);
            }
            if (best == null) return null;
            var root = RxRoot.Match(best.Value.path);
            return new PlayerStatsScreen
            {
                Home = root.Success && isHome.TryGetValue(root.Groups[1].Value, out var h) ? h : null,
                Players = best.Value.players,
            };
        }

        /// <summary>Each player's minutes from the Time column, by FM id (statsScreenMinutes).</summary>
        public static Dictionary<int, Minutes> PlayerMinutes(PlayerStatsScreen screen)
        {
            var output = new Dictionary<int, Minutes>();
            var played = screen.Players.Where(p => p.Rating != null).ToList();
            var length = played.Any(p => (p.Incident is 1 or 2 or 6) && p.MatchTime > 90) ? 120 : 90;
            foreach (var p in played)
            {
                var t = p.MatchTime;
                switch (p.Incident)
                {
                    case 0: case null: case 3:
                        output[p.FmId] = new Minutes { Started = true, MinutesPlayed = length };
                        break;
                    case 1:
                        if (t != null) output[p.FmId] = new Minutes { Started = false, MinutesPlayed = Math.Max(1, length - t.Value), SubOnMinute = t };
                        break;
                    case 2:
                        if (t != null) output[p.FmId] = new Minutes { Started = true, MinutesPlayed = t, SubOffMinute = t };
                        break;
                    case 4:
                        if (t != null) output[p.FmId] = new Minutes { Started = true, MinutesPlayed = t };
                        break;
                }
            }
            // On-and-off players: pair each with a departure nobody came on for.
            var both = played.Where(p => p.Incident == 6 && p.MatchTime != null).OrderBy(p => p.MatchTime!.Value).ToList();
            if (both.Count > 0)
            {
                var ons = new Dictionary<int, int>();
                foreach (var p in played) if (p.Incident == 1 && p.MatchTime != null) ons[p.MatchTime.Value] = ons.GetValueOrDefault(p.MatchTime.Value) + 1;
                var free = new List<int>();
                foreach (var p in played.Where(x => x.Incident == 2).Concat(both).Where(x => x.MatchTime != null).OrderBy(x => x.MatchTime!.Value))
                {
                    var t = p.MatchTime!.Value;
                    var n = ons.GetValueOrDefault(t);
                    if (n > 0) ons[t] = n - 1;
                    else free.Add(t);
                }
                if (free.Count == both.Count && both.Select((p, i) => free[i] < p.MatchTime!.Value).All(x => x))
                {
                    for (var i = 0; i < both.Count; i++)
                        output[both[i].FmId] = new Minutes { Started = false, MinutesPlayed = both[i].MatchTime!.Value - free[i], SubOnMinute = free[i], SubOffMinute = both[i].MatchTime };
                }
            }
            return output;
        }

        /// <summary>
        /// Which stored match a Player Stats screen belongs to: the most of its rated players
        /// with the same rating, goals and assists (3+, and most of those found); else, for a
        /// match stored without ratings, the one holding most of its players (7+ and 70%) with
        /// every goal and assist agreeing. A tie is no answer.
        /// </summary>
        public static string? PickMatch(PlayerStatsScreen screen, IEnumerable<StatsMatchRow> rows)
        {
            var rated = screen.Players.Where(p => p.Rating != null).ToList();
            if (rated.Count < 3) return null;
            var byMatch = new Dictionary<string, List<StatsMatchRow>>();
            foreach (var r in rows)
            {
                if (!byMatch.TryGetValue(r.MatchId, out var list)) byMatch[r.MatchId] = list = new();
                list.Add(r);
            }
            var byRating = new List<(string id, int n)>();
            var byLineup = new List<(string id, int n)>();
            foreach (var (matchId, list) in byMatch)
            {
                int hits = 0, found = 0, unrated = 0, unratedAgree = 0;
                foreach (var p in rated)
                {
                    // The screen names a player as his squad does ("Sagiv Jehezkel"); a match made from a
                    // report stores the report's surname ("Jehezkel") and no FM id — his surname counts too.
                    var keys = new HashSet<string>(new[] { NormName(p.Name), NormName(AppName(p.Name)), NormName(p.FullName ?? ""), NormName(AppName(InitialSurname(p.Name) ?? "")) }.Where(x => x.Length > 0));
                    var r = list.FirstOrDefault(x => x.FmId != null && x.FmId == p.FmId) ?? list.FirstOrDefault(x => keys.Contains(NormName(x.Name)));
                    if (r == null) continue;
                    var ga = (r.Goals ?? 0) == p.Goals && (r.Assists ?? 0) == p.Assists;
                    double? stored = r.Rating != null && r.Rating > 0 ? r.Rating : null;
                    if (stored == null)
                    {
                        unrated++;
                        if (ga) unratedAgree++;
                        continue;
                    }
                    found++;
                    if (Math.Abs(stored.Value - p.Rating!.Value) <= 0.011 && ga) hits++;
                }
                if (hits >= 3 && hits >= found * 0.6) byRating.Add((matchId, hits));
                else if (found == 0 && unrated >= 7 && unrated >= rated.Count * 0.7 && unratedAgree == unrated) byLineup.Add((matchId, unrated));
            }
            foreach (var ok in new[] { byRating, byLineup })
            {
                if (ok.Count == 0) continue;
                var sorted = ok.OrderByDescending(x => x.n).ToList();
                if (sorted.Count > 1 && sorted[1].n == sorted[0].n) return null;
                return sorted[0].id;
            }
            return null;
        }
    }
}
