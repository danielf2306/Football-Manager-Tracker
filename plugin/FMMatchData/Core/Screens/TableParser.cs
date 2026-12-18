using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    public sealed class TableRowDto
    {
        [JsonPropertyName("position")] public int Position { get; set; }
        [JsonPropertyName("team")] public string Team { get; set; } = "";
        [JsonPropertyName("played")] public int Played { get; set; }
        [JsonPropertyName("won")] public int? Won { get; set; }
        [JsonPropertyName("drawn")] public int? Drawn { get; set; }
        [JsonPropertyName("lost")] public int? Lost { get; set; }
        [JsonPropertyName("goalsFor")] public int GoalsFor { get; set; }
        [JsonPropertyName("goalsAgainst")] public int GoalsAgainst { get; set; }
        [JsonPropertyName("goalDifference")] public int GoalDifference { get; set; }
        [JsonPropertyName("points")] public int Points { get; set; }
    }

    /// <summary>A league table, or one group of a cup's group stage (Group set).</summary>
    public sealed class LeagueTable
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "league_table";
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("stage")] public string? Stage { get; set; }
        /// <summary>Set (maybe to null) only on a group-stage screen — the TypeScript's optional `group`.</summary>
        [JsonPropertyName("group")] public string? Group { get; set; }
        [JsonIgnore] public bool IsGroup { get; set; }
        /// <summary>FM's own zones for this table (LeagueZones.Parse) — set by the reader, not by the parser.</summary>
        [JsonIgnore] public Dictionary<int, string>? Zones { get; set; }
        [JsonPropertyName("rows")] public List<TableRowDto> Rows { get; set; } = new();
    }

    public sealed class KnockoutTie
    {
        [JsonPropertyName("home")] public string Home { get; set; } = "";
        [JsonPropertyName("away")] public string Away { get; set; } = "";
        /// <summary>This leg; null = not played yet.</summary>
        [JsonPropertyName("homeScore")] public int? HomeScore { get; set; }
        [JsonPropertyName("awayScore")] public int? AwayScore { get; set; }
        [JsonPropertyName("aggregateHome")] public int? AggregateHome { get; set; }
        [JsonPropertyName("aggregateAway")] public int? AggregateAway { get; set; }
        [JsonPropertyName("decidedOnPenalties")] public bool DecidedOnPenalties { get; set; }
        /// <summary>"home" / "away" once FM greys out the loser.</summary>
        [JsonPropertyName("winner")] public string? Winner { get; set; }
    }

    public sealed class KnockoutRound
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "knockout";
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("stage")] public string? Stage { get; set; }
        [JsonPropertyName("ties")] public List<KnockoutTie> Ties { get; set; } = new();
    }

    /// <summary>C# port of parseLeagueTables / parseKnockoutRound (src/pluginScreens.ts).</summary>
    public static class TableParser
    {
        private const RegexOptions O = RegexOptions.Compiled | RegexOptions.CultureInvariant;
        private static readonly Regex RxStage = new(@"/selectedstage/StageName$", O);
        private static readonly Regex RxComp26 = new(@"^(.*/Stages\d+/\d+/\d+)/comp/Name$", O);
        private static readonly Regex RxComp27 = new(@"^(\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+)/SpeakToVariables\d+/BindingVariables\d+(?:/[0-9A-F]+){0,4}/comp/Name$", O);
        private static readonly Regex RxGroupName = new(@"^(.*/groups-list\d+/items0/\d+)(?:/\d+)?/row/StageName$", O);
        private static readonly Regex RxRow26 = new(@"^((.*/Stages\d+/\d+/\d+)/.*/(?:group-)?table\d+/Items)/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxRow27 = new(@"^((\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+)/.*/(?:group-)?table\d+/Items)/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxGroupTable = new(@"^(.*/groups-list\d+/items0/\d+)(?:/\d+)?/group-table\d+/Items$", O);
        private static readonly Regex RxTeamName = new(@"^[0-9A-F]+/Team/Name$", O);
        private static readonly Regex RxTableName = new(@"^[0-9A-F]+(/[0-9A-F]+)*/Team/LeagueTableName$", O);

        private sealed class Raw
        {
            public string? Comp;
            public string? Group;
            public Dictionary<string, Dictionary<string, string>> Rows = new();
        }

        public static List<LeagueTable> ParseLeagueTables(List<BindingLine> lines)
        {
            var tables = new Dictionary<string, Raw>();
            var comps = new Dictionary<string, string>();
            var groups = new Dictionary<string, string>();
            string? stage = null;
            foreach (var l in lines)
            {
                var path = l.Path;
                if (IsPortal(path)) continue;
                if (RxStage.IsMatch(path)) { stage = l.Value; continue; }
                var m = RxComp26.Match(path);
                if (!m.Success) m = RxComp27.Match(path);
                if (m.Success) { comps[m.Groups[1].Value] = DecodeLink(l.Value).Display; continue; }
                m = RxGroupName.Match(path);
                if (m.Success) { groups[m.Groups[1].Value] = l.Value; continue; }
                m = RxRow26.Match(path);
                if (!m.Success) m = RxRow27.Match(path);
                if (!m.Success) continue;
                if (!tables.TryGetValue(m.Groups[1].Value, out var t))
                {
                    var g = RxGroupTable.Match(m.Groups[1].Value);
                    tables[m.Groups[1].Value] = t = new Raw { Comp = m.Groups[2].Value, Group = g.Success ? g.Groups[1].Value : null };
                }
                if (!t.Rows.TryGetValue(m.Groups[3].Value, out var row)) t.Rows[m.Groups[3].Value] = row = new();
                if (!row.ContainsKey(m.Groups[4].Value)) row[m.Groups[4].Value] = l.Value;
            }

            var output = new List<LeagueTable>();
            foreach (var t in tables.Values)
            {
                var rows = new List<TableRowDto>();
                foreach (var r in t.Rows.Values)
                {
                    var pos = Int(r.GetValueOrDefault("binding/TablePosition"));
                    // FM26: <col>/Team/Name; FM27: <col>/3/4/Team/LeagueTableName.
                    var nameKey = r.Keys.FirstOrDefault(k => RxTeamName.IsMatch(k)) ?? r.Keys.FirstOrDefault(k => RxTableName.IsMatch(k));
                    if (pos == null || nameKey == null) continue;
                    int? Pick(string suffix) => Int(r.FirstOrDefault(kv => kv.Key.EndsWith(suffix, StringComparison.Ordinal)).Value);
                    rows.Add(new TableRowDto
                    {
                        Position = pos.Value,
                        Team = DecodeLink(r[nameKey]).Display,
                        Played = Int(r.GetValueOrDefault("binding/LeagueGamesPlayed")) ?? 0,
                        Won = Pick("/row/LeagueGamesWon"),
                        Drawn = Pick("/row/LeagueGamesDrawn"),
                        Lost = Pick("/row/LeagueGamesLost"),
                        GoalsFor = Int(r.GetValueOrDefault("binding/LeagueGoalsFor")) ?? 0,
                        GoalsAgainst = Int(r.GetValueOrDefault("binding/LeagueGoalsAgainst")) ?? 0,
                        GoalDifference = Int(r.GetValueOrDefault("binding/LeagueGoalDifference")) ?? 0,
                        Points = Int(r.GetValueOrDefault("binding/LeaguePoints")) ?? 0,
                    });
                }
                if (rows.Count == 0) continue;
                rows = rows.OrderBy(x => x.Position).ToList();
                var comp = t.Comp != null && comps.TryGetValue(t.Comp, out var c) && c.Length > 0 ? c : null;
                output.Add(new LeagueTable
                {
                    Competition = comp,
                    Stage = stage,
                    IsGroup = t.Group != null,
                    Group = t.Group != null && groups.TryGetValue(t.Group, out var gn) ? gn : null,
                    Rows = rows,
                });
            }
            // Groups in name order (FM lists them bottom-up).
            return output.OrderBy(x => x.Group ?? "", StringComparer.Ordinal).ToList();
        }

        private static readonly Regex RxStageComp = new(@"/Stages\d+/\d+/\d+/comp/Name$", O);
        private static readonly Regex RxCardComp = new(@"^\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+/SpeakToVariables\d+/BindingVariables\d+(?:/[0-9A-F]+){0,4}/comp/Name$", O);
        private static readonly Regex RxTie26 = new(@"/Stages\d+/\d+/\d+/.*/StreamedObjectList\d+/items0/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxTie27 = new(@"^(\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+/SpeakToVariables\d+/.*)/items0/([0-9A-F]+)/(1/.*)$", O);
        private static readonly Regex RxSlot = new(@"^1/(\d+)/Team/Name$", O);

        public static KnockoutRound? ParseKnockoutRound(List<BindingLine> lines)
        {
            var ties = new Dictionary<string, Dictionary<string, string>>();
            string? stage = null, comp = null;
            foreach (var l in lines)
            {
                var path = l.Path;
                if (IsPortal(path)) continue;
                if (RxStage.IsMatch(path)) { stage = l.Value; continue; }
                if (RxStageComp.IsMatch(path) || RxCardComp.IsMatch(path)) { comp = DecodeLink(l.Value).Display; continue; }
                var m = RxTie26.Match(path);
                var m27 = m.Success ? null : RxTie27.Match(path);
                if (!m.Success && (m27 == null || !m27.Success)) continue;
                var key = m.Success ? m.Groups[1].Value : $"{m27!.Groups[1].Value}|{m27.Groups[2].Value}";
                var field = m.Success ? m.Groups[2].Value : m27!.Groups[3].Value;
                if (!ties.TryGetValue(key, out var t)) ties[key] = t = new();
                if (!t.ContainsKey(field)) t[field] = l.Value;
            }

            var output = new List<KnockoutTie>();
            foreach (var t in ties.Values)
            {
                // Two name slots; which is the home side is in the slot's own _remap0/HomeTeam|AwayTeam.
                string? home = null, away = null;
                foreach (var k in t.Keys)
                {
                    var s = RxSlot.Match(k);
                    if (!s.Success) continue;
                    if (t.ContainsKey($"1/{s.Groups[1].Value}/_remap0/HomeTeam")) home = t[k];
                    else if (t.ContainsKey($"1/{s.Groups[1].Value}/_remap0/AwayTeam")) away = t[k];
                }
                if (string.IsNullOrEmpty(home) || string.IsNullOrEmpty(away)
                    || !(t.ContainsKey("1/row/HomeScore") || t.ContainsKey("1/row/AggregateHomeScore") || t.ContainsKey("1/row/ScoreType"))) continue;
                var scoreType = t.GetValueOrDefault("1/row/ScoreType");
                var played = scoreType != null && scoreType != "0";
                bool Grey(string k) => Bool(t.GetValueOrDefault(k));
                output.Add(new KnockoutTie
                {
                    Home = DecodeLink(home).Display,
                    Away = DecodeLink(away).Display,
                    HomeScore = played ? Int(t.GetValueOrDefault("1/row/HomeScore")) : null,
                    AwayScore = played ? Int(t.GetValueOrDefault("1/row/AwayScore")) : null,
                    AggregateHome = played ? Int(t.GetValueOrDefault("1/row/AggregateHomeScore")) : null,
                    AggregateAway = played ? Int(t.GetValueOrDefault("1/row/AggregateAwayScore")) : null,
                    // FM marks a shoot-out with a "p" result type next to the winner.
                    DecidedOnPenalties = Regex.IsMatch(t.GetValueOrDefault("1/row/HomeResultType") ?? "", "p", RegexOptions.IgnoreCase)
                        || Regex.IsMatch(t.GetValueOrDefault("1/row/AwayResultType") ?? "", "p", RegexOptions.IgnoreCase),
                    Winner = !played ? null
                        : Grey("1/isHomeTeamGreyedOut") && !Grey("1/isAwayTeamGreyedOut") ? "away"
                        : Grey("1/isAwayTeamGreyedOut") && !Grey("1/isHomeTeamGreyedOut") ? "home"
                        : null,
                });
            }
            if (output.Count == 0) return null;
            return new KnockoutRound { Competition = comp, Stage = stage, Ties = output };
        }
    }
}
