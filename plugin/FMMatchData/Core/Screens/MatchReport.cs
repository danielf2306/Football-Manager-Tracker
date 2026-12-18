using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    public sealed class ReportPlayer
    {
        [JsonPropertyName("side")] public string Side { get; set; } = "home";
        /// <summary>Shirt name as FM shows it ("Gabay").</summary>
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("playerIndex")] public int? PlayerIndex { get; set; }
        [JsonPropertyName("fmId")] public int? FmId { get; set; }
        /// <summary>null = didn't play.</summary>
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("yellow")] public bool Yellow { get; set; }
        [JsonPropertyName("red")] public bool Red { get; set; }
        [JsonPropertyName("subbedOn")] public bool SubbedOn { get; set; }
        [JsonPropertyName("subbedOff")] public bool SubbedOff { get; set; }
        /// <summary>Every other number the row binds, by FM's key (the app's match_player_stats.fm_stats).</summary>
        [JsonPropertyName("stats")] public Dictionary<string, double> Stats { get; set; } = new();
        /// <summary>The minute of his substitution (row/MatchTime), on or off.</summary>
        [JsonPropertyName("subMinute")] public int? SubMinute { get; set; }
        /// <summary>FM's incident on the row: 1 came on, 2 went off, 3 booked, 4 sent off.</summary>
        [JsonPropertyName("incident")] public int? Incident { get; set; }
        [JsonPropertyName("yellowMinute")] public int? YellowMinute { get; set; }
        [JsonPropertyName("redMinute")] public int? RedMinute { get; set; }
        /// <summary>FM27's report table: rating, goals and assists only — cards and subs unknown, not "none".</summary>
        [JsonPropertyName("keyStatsOnly")] public bool? KeyStatsOnly { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        /// <summary>FM27's formation tile: known only from the lineup (a goal there is a "scored" flag).</summary>
        [JsonPropertyName("lineupOnly")] public bool? LineupOnly { get; set; }
    }

    public sealed class ReportEvent
    {
        [JsonPropertyName("minute")] public int? Minute { get; set; }
        [JsonPropertyName("side")] public string? Side { get; set; }
        [JsonPropertyName("incident")] public int? Incident { get; set; }
        [JsonPropertyName("player")] public LinkTextDto? Player { get; set; }
        [JsonPropertyName("assist")] public LinkTextDto? Assist { get; set; }
    }

    /// <summary>LinkText as the TypeScript serialises it.</summary>
    public sealed class LinkTextDto
    {
        [JsonPropertyName("display")] public string Display { get; set; } = "";
        [JsonPropertyName("full")] public string? Full { get; set; }
        [JsonPropertyName("refIndex")] public int? RefIndex { get; set; }
        public static LinkTextDto From(LinkText l) => new() { Display = l.Display, Full = l.Full, RefIndex = l.RefIndex };
    }

    public sealed class PlayerOfTheMatch
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
    }

    /// <summary>A Full-Time Report (or its Match Stats / Advanced Stats / Player Stats tab) — parseMatchReport's MatchReport.</summary>
    public sealed class MatchReport
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "match_report";
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("homeTeam")] public string? HomeTeam { get; set; }
        [JsonPropertyName("awayTeam")] public string? AwayTeam { get; set; }
        [JsonPropertyName("homeGoals")] public int? HomeGoals { get; set; }
        [JsonPropertyName("awayGoals")] public int? AwayGoals { get; set; }
        /// <summary>Settled on penalties ("1 - 1 p"); the kicks are in Events, never goals.</summary>
        [JsonPropertyName("shootout")] public bool Shootout { get; set; }
        /// <summary>The result as FM bound it — for the log when no score could be read from it.</summary>
        [JsonIgnore] public string? ResultText { get; set; }
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("stadium")] public string? Stadium { get; set; }
        [JsonPropertyName("weather")] public string? Weather { get; set; }
        [JsonPropertyName("playerOfTheMatch")] public PlayerOfTheMatch? PlayerOfTheMatch { get; set; }
        /// <summary>Each side's manager as the report shows him: initial + surname ("D. Fisher").</summary>
        [JsonPropertyName("homeManager")] public string? HomeManager { get; set; }
        [JsonPropertyName("awayManager")] public string? AwayManager { get; set; }
        /// <summary>Team stats by the TypeScript's TeamStats keys (possession, xg, shots …).</summary>
        [JsonPropertyName("home")] public Dictionary<string, double> Home { get; set; } = new();
        [JsonPropertyName("away")] public Dictionary<string, double> Away { get; set; } = new();
        [JsonPropertyName("players")] public List<ReportPlayer> Players { get; set; } = new();
        [JsonPropertyName("events")] public List<ReportEvent> Events { get; set; } = new();

        public Dictionary<string, double> Stats(string side) => side == "home" ? Home : Away;
        public int? Goals(string side) => side == "home" ? HomeGoals : AwayGoals;
        public string? Team(string side) => side == "home" ? HomeTeam : AwayTeam;
    }

    /// <summary>A player's minutes (the app's match_player_stats columns).</summary>
    public sealed class Minutes
    {
        [JsonPropertyName("started")] public bool Started { get; set; }
        [JsonPropertyName("minutes_played")] public int? MinutesPlayed { get; set; }
        [JsonPropertyName("sub_on_minute")] public int? SubOnMinute { get; set; }
        [JsonPropertyName("sub_off_minute")] public int? SubOffMinute { get; set; }
    }

    /// <summary>
    /// C# port of parseMatchReport and the report helpers in src/pluginScreens.ts — FM26's
    /// and FM27's Full-Time Report: ratings, team stats, the Match Events tile (goals with
    /// assisters, minutes), cards, substitutions and every other number a player row binds.
    /// Same rules as the app: a goal list is only given when the tile accounts for the whole
    /// score, and a penalty is never kept as a plain goal.
    /// </summary>
    public static class ReportParser
    {
        private static readonly Dictionary<string, string> StatKeys = new()
        {
            ["TotalPossession"] = "possession", ["ExpectedGoals"] = "xg", ["NonPenaltyExpectedGoals"] = "npxg",
            ["TotalShots"] = "shots", ["ShotsOnTarget"] = "shotsOnTarget", ["ChancesCreated"] = "clearCutChances",
            ["Corners"] = "corners", ["FoulsMade"] = "fouls", ["YellowCards"] = "yellowCards", ["RedCards"] = "redCards",
            ["Offsides"] = "offsides", ["PassCompleted"] = "passesCompleted", ["PassAttempts"] = "passesAttempted",
            ["PassCompletionPercentage"] = "passAccuracy", ["CrossesCompleted"] = "crossesCompleted", ["CrossAttempts"] = "crossesAttempted",
            ["CrossCompletionPercentage"] = "crossAccuracy", ["HeaderCompleted"] = "headersWon", ["HeaderAttempts"] = "headersAttempted",
            ["TackleCompleted"] = "tacklesWon", ["TackleAttempts"] = "tacklesAttempted", ["LongShots"] = "longShots",
            ["ShotHitWoodwork"] = "woodwork", ["ShotsBlockedDefending"] = "shotsBlocked", ["FinalThirdPasses"] = "finalThirdPasses",
            ["ProgressivePasses"] = "progressivePasses", ["BallShare"] = "ballShare", ["OppositionPassesPerDefensiveAction"] = "oppda",
            ["DistanceRan"] = "distance", ["AverageRatingFloat"] = "averageRating",
        };

        /// <summary>FM27's shot map tile: one side's shots by outcome.</summary>
        private static readonly Dictionary<string, string> ShotMapKeys = new()
        {
            ["ShotsOnTarget"] = "shotsOnTarget", ["ShotsMissed"] = "shotsOffTarget", ["ShotsSaved"] = "shotsSaved", ["ShotsBlocked"] = "shotsBlocked",
        };

        private static readonly HashSet<string> NotDetailStats = new() { "TotalRating", "Goals", "Assists", "IncidentType", "MatchTime" };
        private static readonly HashSet<string> NotPlayerStats = new() { "TotalRating", "Goals", "Assists", "YellowCardedInMatch", "RedCardedInMatch", "IncidentType", "Position", "MatchTime" };

        private const RegexOptions O = RegexOptions.Compiled | RegexOptions.CultureInvariant;
        private static readonly Regex RxMatchResult = new(@"/MatchResult\d+/0/(.*)$", O);
        private static readonly Regex RxEventRow = new(@"^(.*/TileVariables\d+/IsFixture\d+/items\d+)/([0-9A-F]+)/(?:ReportTeamSetter\d+/)?row/(.+)$", O);
        private static readonly Regex RxTeamStat = new(@"/(Home|Away|home|away)(?:Team)?Stats/([A-Za-z]+)$", O);
        private static readonly Regex RxCardFixture = new(@"^\./[0-9a-f]{32}[0-9A-F]+/(?:[0-9A-F]+/SpeakToVariables\d+/BindingVariables\d+/[0-9A-F]+/)?(Fixture/(?:Result|FixtureDate))$", O);
        private static readonly Regex RxHeader27 = new(@"^(.*)/(Fixture/(?:PlayerOfTheMatch/Name|PlayerOfTheMatchRating|Stadium/NameForComp|Weather/WeatherWindDescriptionString)|(?:Home|Away)Team\d+/(?:Team/Name|Fixture/(?:Home|Away)TeamManager/Name)|comp/Name)$", O);
        private static readonly Regex RxHeaderTeamNo = new(@"^(Home|Away)Team\d+/", O);
        private static readonly Regex RxTable27 = new(@"^(.*/reportteamremapper[0-9A-F]+/StreamedTable[0-9A-F]+)/Items/([0-9A-F]+)/(.+)$", O);
        private static readonly Regex RxIsHome = new(@"^(.*)/ishometeam$", O);
        private static readonly Regex RxShotMap = new(@"^(.*)/(?:shotmapreference/(Shots[A-Za-z]+)|_remap\d+/(Home|Away)ShotMap)$", O);
        private static readonly Regex RxLineup27 = new(@"^(.*/tactic-positions\d+)/([0-9A-F]+)/(Position/MatchRating|2/Position/.+)$", O);
        private static readonly Regex RxAllPlayerStats = new(@"TeamFormation(Home|Away)Carousel[^/]*/.*/AllPlayerStats[^/]*/TileVariables\d+/\d+/items0/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxDetail = new(@"/PlayerStatsExpanded\d+/.*/Items/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxTactic = new(@"^(.*/tactic-positions\d+/[0-9A-F]+/2/5)/(Person/UniqueId|PlayerIndex)$", O);
        private static readonly Regex RxBindingKey = new(@"^binding/([A-Z][A-Za-z0-9]+)$", O);
        private static readonly Regex RxRowKey = new(@"^row/([A-Z][A-Za-z0-9]+)$", O);
        private static readonly Regex RxName27 = new(@"^\d+/1/_remap0/InitialSurname$", O);
        private static readonly Regex RxDetailFmId = new(@"(^|/)3/Person/UniqueId$", O);
        private static readonly Regex RxDetailName = new(@"^\d+/binding/Name$", O);
        private static readonly Regex RxBlock = new(@"^(\d+)/Team/Name$", O);

        private static void First(Dictionary<string, string> d, string k, string v) { if (!d.ContainsKey(k)) d[k] = v; }

        private static T Get<TK, T>(Dictionary<TK, T> d, TK k) where TK : notnull where T : new()
        {
            if (!d.TryGetValue(k, out var v)) { v = new T(); d[k] = v; }
            return v;
        }

        private static string? Find(Dictionary<string, string> r, Regex key) => r.FirstOrDefault(kv => key.IsMatch(kv.Key)).Value;

        private static double? Rating(double? r) => r != null && r > 0 ? Round2(r.Value) : null;

        public static MatchReport? Parse(List<BindingLine> lines)
        {
            var fx = new Dictionary<string, string>();
            var home = new Dictionary<string, double>();
            var away = new Dictionary<string, double>();
            var rows = new Dictionary<string, Dictionary<string, string>>();
            var indexToFm = new Dictionary<int, int>();
            var tactic = new Dictionary<string, Dictionary<string, string>>();
            var detail = new Dictionary<string, Dictionary<string, string>>();
            var eventTiles = new Dictionary<string, Dictionary<int, Dictionary<string, string>>>();
            var header27 = new Dictionary<string, Dictionary<string, string>>();
            var table27 = new Dictionary<string, Dictionary<int, Dictionary<string, string>>>();
            var isHome27 = new Dictionary<string, bool>();
            var shotMaps = new Dictionary<string, (string? side, Dictionary<string, string> stats)>();
            var lineup27 = new Dictionary<string, Dictionary<int, Dictionary<string, string>>>();

            foreach (var line in lines)
            {
                var path = line.Path;
                var value = line.Value;
                if (IsPortal(path)) continue;
                var m = RxMatchResult.Match(path);
                if (m.Success) { First(fx, m.Groups[1].Value, value); continue; }

                // FM numbers the tile's rows in hex: …/items0/9, A … F, 10 (16).
                m = RxEventRow.Match(path);
                if (m.Success)
                {
                    var tile = Get(eventTiles, m.Groups[1].Value);
                    First(Get(tile, Hex(m.Groups[2].Value)), m.Groups[3].Value, value);
                    continue;
                }

                m = RxTeamStat.Match(path);
                if (m.Success)
                {
                    var n = Num(value);
                    var target = m.Groups[1].Value.ToLowerInvariant() == "home" ? home : away;
                    if (StatKeys.TryGetValue(m.Groups[2].Value, out var key) && n != null && !target.ContainsKey(key)) target[key] = n.Value;
                    continue;
                }

                m = RxCardFixture.Match(path);
                if (m.Success) { First(fx, m.Groups[1].Value, value); continue; }

                m = RxHeader27.Match(path);
                if (m.Success)
                {
                    var h = Get(header27, m.Groups[1].Value);
                    First(h, RxHeaderTeamNo.Replace(m.Groups[2].Value, "$1Team/"), value);
                    continue;
                }

                m = RxTable27.Match(path);
                if (m.Success)
                {
                    var t = Get(table27, m.Groups[1].Value);
                    First(Get(t, Hex(m.Groups[2].Value)), m.Groups[3].Value, value);
                    continue;
                }

                m = RxIsHome.Match(path);
                if (m.Success) { isHome27[m.Groups[1].Value] = value == "True"; continue; }

                m = RxShotMap.Match(path);
                if (m.Success)
                {
                    if (!shotMaps.TryGetValue(m.Groups[1].Value, out var tile)) tile = (null, new Dictionary<string, string>());
                    if (m.Groups[2].Success) tile.stats[m.Groups[2].Value] = value;
                    else tile.side = m.Groups[3].Value == "Home" ? "home" : "away";
                    shotMaps[m.Groups[1].Value] = tile;
                    continue;
                }

                m = RxLineup27.Match(path);
                if (m.Success && !path.Contains("/2/5/"))
                {
                    var t = Get(lineup27, m.Groups[1].Value);
                    Get(t, Hex(m.Groups[2].Value))[m.Groups[3].Value] = value;
                    continue;
                }

                m = RxAllPlayerStats.Match(path);
                if (m.Success)
                {
                    First(Get(rows, m.Groups[1].Value + "|" + m.Groups[2].Value), m.Groups[3].Value, value);
                    continue;
                }

                m = RxDetail.Match(path);
                if (m.Success)
                {
                    First(Get(detail, m.Groups[1].Value), m.Groups[2].Value, value);
                    continue;
                }

                m = RxTactic.Match(path);
                if (m.Success) Get(tactic, m.Groups[1].Value)[m.Groups[2].Value] = value;
            }

            foreach (var t in tactic.Values)
            {
                var idx = Int(t.GetValueOrDefault("PlayerIndex"));
                var id = Int(t.GetValueOrDefault("Person/UniqueId"));
                if (idx != null && id != null) indexToFm[idx.Value] = id.Value;
            }

            if (!fx.ContainsKey("Fixture/Result") && rows.Count == 0 && table27.Count == 0) return null;

            var keyed = new List<(int key, ReportPlayer p)>();
            foreach (var (k, r) in rows)
            {
                var nameRaw = r.GetValueOrDefault("2/row/Player/ShirtName");
                if (string.IsNullOrEmpty(nameRaw)) continue;
                var link = DecodeLink(nameRaw);
                var parts = k.Split('|');
                var isHome = parts[0] == "Home";
                keyed.Add(((isHome ? 0 : 1000) + Hex(parts[1]), new ReportPlayer
                {
                    Side = isHome ? "home" : "away",
                    Name = link.Display,
                    FullName = link.Full,
                    PlayerIndex = link.RefIndex,
                    FmId = link.RefIndex != null && indexToFm.TryGetValue(link.RefIndex.Value, out var fm) ? fm : null,
                    Rating = Rating(Num(r.GetValueOrDefault("row/TotalRating"))),
                    Goals = Int(r.GetValueOrDefault("row/Goals")) ?? 0,
                    Assists = Int(r.GetValueOrDefault("row/Assists")) ?? 0,
                    Yellow = Bool(r.GetValueOrDefault("row/YellowCardedInMatch")),
                    Red = Bool(r.GetValueOrDefault("row/RedCardedInMatch")),
                    SubbedOn = Bool(r.GetValueOrDefault("2/WasSubbedOn")),
                    SubbedOff = Bool(r.GetValueOrDefault("2/WasSubbedOff")),
                    Stats = RowStats(r),
                    SubMinute = Int(r.GetValueOrDefault("row/MatchTime")),
                    Incident = Int(r.GetValueOrDefault("row/IncidentType")),
                }));
            }

            // FM27: one team's table; its side is the nearest tile above it that says ishometeam.
            foreach (var (tablePath, items) in table27)
            {
                var owner = Owner(isHome27, tablePath);
                if (owner == null) continue;
                var side = isHome27[owner] ? "home" : "away";
                foreach (var (ix, r) in items)
                {
                    // The name column moves (2/1 on most rows, 3/1 on the first).
                    var nameRaw = Find(r, RxName27);
                    if (string.IsNullOrEmpty(nameRaw)) continue;
                    var link = DecodeLink(nameRaw);
                    var stats = new Dictionary<string, double>();
                    foreach (var (k, v) in r)
                    {
                        var sm = RxBindingKey.Match(k);
                        if (!sm.Success || NotDetailStats.Contains(sm.Groups[1].Value)) continue;
                        if (Num(v) is double n) stats[sm.Groups[1].Value] = n;
                    }
                    keyed.Add(((side == "home" ? 0 : 1000) + ix, new ReportPlayer
                    {
                        Side = side,
                        Name = AppName(link.Display),
                        FullName = link.Full,
                        PlayerIndex = link.RefIndex,
                        Rating = Rating(Num(r.GetValueOrDefault("binding/TotalRating"))),
                        Goals = Int(r.GetValueOrDefault("binding/Goals")) ?? 0,
                        Assists = Int(r.GetValueOrDefault("binding/Assists")) ?? 0,
                        Stats = stats,
                        KeyStatsOnly = true,
                    }));
                }
            }

            // FM27's formation tile: the XI of the team its dropdown shows, kept only for a
            // side the table doesn't list.
            foreach (var (tilePath, items) in lineup27)
            {
                var owner = Owner(isHome27, tilePath);
                if (owner == null) continue;
                var side = isHome27[owner] ? "home" : "away";
                if (keyed.Any(x => x.p.Side == side)) continue;
                foreach (var (ix, r) in items)
                {
                    var nameRaw = r.GetValueOrDefault("2/Position/Player/ShirtName");
                    if (string.IsNullOrEmpty(nameRaw)) continue;
                    var link = DecodeLink(nameRaw);
                    keyed.Add(((side == "home" ? 0 : 1000) + 500 + ix, new ReportPlayer
                    {
                        Side = side,
                        Name = AppName(link.Display),
                        FullName = link.Full,
                        PlayerIndex = link.RefIndex,
                        Rating = Rating(Num(r.GetValueOrDefault("Position/MatchRating"))),
                        Goals = Bool(r.GetValueOrDefault("2/Position/ScoredInMatch")) ? 1 : 0,
                        Red = Bool(r.GetValueOrDefault("2/Position/RedCardedInMatch")),
                        SubbedOn = Bool(r.GetValueOrDefault("2/Position/MatchWasSubbedOn")),
                        KeyStatsOnly = true,
                        Shirt = Int(r.GetValueOrDefault("2/Position/SquadNumber")),
                        LineupOnly = true,
                    }));
                }
            }
            foreach (var (side, stats) in shotMaps.Values)
            {
                if (side == null) continue;
                var target = side == "home" ? home : away;
                foreach (var (k, v) in stats)
                    if (ShotMapKeys.TryGetValue(k, out var key) && Num(v) is double n && !target.ContainsKey(key)) target[key] = n;
            }

            // FM's own order: home list then away, each by row index.
            var players = keyed.OrderBy(x => x.key).Select(x => x.p).ToList();
            ApplyPlayerStatsScreen(players, detail);

            // FM27's header block: the one that names the teams.
            var h27 = header27.Values.Where(h => h.ContainsKey("HomeTeam/Team/Name") || h.ContainsKey("AwayTeam/Team/Name"))
                .OrderByDescending(h => h.Count).FirstOrDefault() ?? new Dictionary<string, string>();
            foreach (var k in new[] { "Fixture/PlayerOfTheMatch/Name", "Fixture/PlayerOfTheMatchRating", "Fixture/Stadium/NameForComp", "Fixture/Weather/WeatherWindDescriptionString", "comp/Name" })
                if (!fx.ContainsKey(k) && h27.TryGetValue(k, out var hv)) fx[k] = hv;
            // The biggest tile is the report's (an FM26 tile is the only one).
            var eventRows = eventTiles.Values.OrderByDescending(t => t.Count).FirstOrDefault() ?? new Dictionary<int, Dictionary<string, string>>();

            // "1 - 1 p": a draw settled on penalties — the score is still 1-1.
            var result = Bindings.ParseResult(fx.GetValueOrDefault("Fixture/Result"));
            var potmRaw = fx.GetValueOrDefault("Fixture/PlayerOfTheMatch/Name");
            var potm = !string.IsNullOrEmpty(potmRaw) ? DecodeLink(potmRaw) : null;
            string? Display(string? v) => !string.IsNullOrEmpty(v) ? NullIfEmpty(DecodeLink(v).Display) : null;
            // The two team blocks move (4 home / 3 away on a league report, 6 / 5 on a UEFA one);
            // each carries its side's manager.
            var blocks = fx.Keys.Select(k => RxBlock.Match(k)).Where(x => x.Success).Select(x => x.Groups[1].Value).Distinct()
                .OrderByDescending(b => int.Parse(b)).ToList();
            var homeIx = blocks.FirstOrDefault(b => fx.ContainsKey($"{b}/Fixture/HomeTeamManager/InitialSurname"))
                ?? blocks.FirstOrDefault(b => !fx.ContainsKey($"{b}/Fixture/AwayTeamManager/InitialSurname")) ?? "4";
            var awayIx = blocks.FirstOrDefault(b => fx.ContainsKey($"{b}/Fixture/AwayTeamManager/InitialSurname"))
                ?? blocks.FirstOrDefault(b => b != homeIx) ?? "3";
            // FM27 names each manager in full ("Daniel Fisher") — kept the FM26 way.
            string? Manager27(string? v) => !string.IsNullOrEmpty(v) ? InitialSurname(DecodeLink(v).Display) : null;

            return new MatchReport
            {
                Date = DecodeGameDate(fx.GetValueOrDefault("Fixture/FixtureDate")),
                HomeTeam = Display(fx.GetValueOrDefault($"{homeIx}/Team/Name")) ?? Display(h27.GetValueOrDefault("HomeTeam/Team/Name")),
                AwayTeam = Display(fx.GetValueOrDefault($"{awayIx}/Team/Name")) ?? Display(h27.GetValueOrDefault("AwayTeam/Team/Name")),
                HomeGoals = result?.Home,
                AwayGoals = result?.Away,
                Shootout = result?.Shootout ?? false,
                ResultText = fx.GetValueOrDefault("Fixture/Result"),
                Competition = Display(fx.GetValueOrDefault("comp/Name")),
                Stadium = NullIfEmpty(fx.GetValueOrDefault("Fixture/Stadium/NameForComp")),
                Weather = NullIfEmpty(fx.GetValueOrDefault("Fixture/Weather/WeatherWindDescriptionString")),
                PlayerOfTheMatch = potm == null ? null : new PlayerOfTheMatch { Name = potm.Display, FullName = potm.Full, Rating = Num(fx.GetValueOrDefault("Fixture/PlayerOfTheMatchRating")) },
                HomeManager = Display(fx.GetValueOrDefault($"{homeIx}/Fixture/HomeTeamManager/InitialSurname")) ?? Manager27(h27.GetValueOrDefault("HomeTeam/Fixture/HomeTeamManager/Name")),
                AwayManager = Display(fx.GetValueOrDefault($"{awayIx}/Fixture/AwayTeamManager/InitialSurname")) ?? Manager27(h27.GetValueOrDefault("AwayTeam/Fixture/AwayTeamManager/Name")),
                Home = home,
                Away = away,
                Events = eventRows.OrderBy(kv => kv.Key).Select(kv =>
                {
                    var e = kv.Value;
                    var side = Int(e.GetValueOrDefault("TeamSelectionIndex"));
                    var p = e.GetValueOrDefault("Player/InitialSurname");
                    var a = e.GetValueOrDefault("Player2/InitialSurname");
                    return new ReportEvent
                    {
                        Minute = EventMinute(e.GetValueOrDefault("TimeString")),
                        Side = side == 0 ? "home" : side == 1 ? "away" : null,
                        Incident = Int(e.GetValueOrDefault("IncidentType")),
                        Player = !string.IsNullOrEmpty(p) ? LinkTextDto.From(DecodeLink(p)) : null,
                        Assist = !string.IsNullOrEmpty(a) ? LinkTextDto.From(DecodeLink(a)) : null,
                    };
                }).ToList(),
                Players = players,
            };
        }

        private static string? NullIfEmpty(string? s) => string.IsNullOrEmpty(s) ? null : s;

        /// <summary>The longest path among the tiles that contain <paramref name="path"/>.</summary>
        private static string? Owner(Dictionary<string, bool> tiles, string path) =>
            tiles.Keys.Where(d => path.StartsWith(d + "/", StringComparison.Ordinal)).OrderByDescending(d => d.Length).FirstOrDefault();

        private static Dictionary<string, double> RowStats(Dictionary<string, string> r)
        {
            var output = new Dictionary<string, double>();
            foreach (var (k, v) in r)
            {
                var m = RxRowKey.Match(k);
                if (!m.Success || NotPlayerStats.Contains(m.Groups[1].Value)) continue;
                if (Num(v) is double n) output[m.Groups[1].Value] = n;
            }
            return output;
        }

        /// <summary>FM26's report Player Stats screen (PlayerStatsExpanded) folded into the report's players.</summary>
        private static void ApplyPlayerStatsScreen(List<ReportPlayer> players, Dictionary<string, Dictionary<string, string>> detail)
        {
            foreach (var r in detail.Values)
            {
                var fmId = Int(Find(r, RxDetailFmId));
                var nameRaw = Find(r, RxDetailName);
                var link = !string.IsNullOrEmpty(nameRaw) ? DecodeLink(nameRaw) : null;
                var full = NormName(link?.Full ?? link?.Display ?? "");
                var p = (fmId != null ? players.FirstOrDefault(x => x.FmId == fmId) : null)
                    ?? (full.Length > 0 ? players.FirstOrDefault(x => NormName(x.FullName ?? "") == full || NormName(x.Name) == full) : null);
                if (p == null) continue;
                if (p.FmId == null && fmId != null) p.FmId = fmId;
                foreach (var (k, v) in r)
                {
                    var m = RxBindingKey.Match(k);
                    if (!m.Success || NotDetailStats.Contains(m.Groups[1].Value)) continue;
                    if (Num(v) is double n && !p.Stats.ContainsKey(m.Groups[1].Value)) p.Stats[m.Groups[1].Value] = n;
                }
                var incident = Int(r.GetValueOrDefault("binding/IncidentType"));
                var minute = Int(r.GetValueOrDefault("binding/MatchTime"));
                if (minute == null) continue;
                if (incident == 4) p.RedMinute = minute;
                else if (incident == 3 && p.Yellow) p.YellowMinute = minute;
                if ((incident == 1 || incident == 2) && p.SubMinute == null) p.SubMinute = minute;
            }
        }

        // ── into the app's shapes ───────────────────────────────────────────

        /// <summary>A report has no extra-time flag: a substitution after 90' means 120.</summary>
        public static int MatchLength(MatchReport r) => r.Players.Any(p => (p.SubMinute ?? 0) > 90) ? 120 : 90;

        /// <summary>His minutes as the report shows them; null when he didn't play (or FM27's rows, which can't tell).</summary>
        public static Minutes? PlayerMinutes(ReportPlayer p, int matchLength = 90)
        {
            if (p.KeyStatsOnly == true) return null;
            if (p.Rating == null && !p.SubbedOn) return null;
            var t = p.SubMinute;
            if (p.SubbedOn && p.SubbedOff) return new Minutes { Started = false };
            if (p.SubbedOn) return new Minutes { Started = false, MinutesPlayed = t != null ? Math.Max(1, matchLength - t.Value) : null, SubOnMinute = t };
            if (p.SubbedOff) return new Minutes { Started = true, MinutesPlayed = t, SubOffMinute = t };
            if (p.Red || p.Incident == 4) return new Minutes { Started = true, MinutesPlayed = p.RedMinute };
            return new Minutes { Started = true, MinutesPlayed = matchLength };
        }

        // The Match Events tile's codes, each confirmed on a real match.
        public const int EventGoal = 0, EventOwnGoal = 1, EventPenalty = 2, EventSentOff = 3, EventShootoutScored = 4, EventShootoutMissed = 5;
        private static bool IsGoal(int? c) => c == EventGoal || c == EventOwnGoal || c == EventPenalty;

        private static string Other(string side) => side == "home" ? "away" : "home";

        /// <summary>A side took a penalty the tile doesn't show as scored (xG beyond npxG).</summary>
        private static bool UnmarkedPenalty(MatchReport r, string s)
        {
            var t = r.Stats(s);
            return t.TryGetValue("xg", out var xg) && t.TryGetValue("npxg", out var npxg) && xg - npxg > 0.3
                && !r.Events.Any(e => e.Side == s && e.Incident == EventPenalty);
        }

        public static bool PenaltyXg(MatchReport r) => UnmarkedPenalty(r, "home") || UnmarkedPenalty(r, "away");

        public static List<int> UnknownEventCodes(MatchReport r)
        {
            bool Shootout(int c) => r.Shootout && (c == EventShootoutScored || c == EventShootoutMissed);
            return r.Events.Where(e => e.Incident != null).Select(e => e.Incident!.Value)
                .Where(c => !IsGoal(c) && c != EventSentOff && !Shootout(c)).Distinct().ToList();
        }

        /// <summary>"G. Mora" → "Mora": the tile's short name as the player rows spell it.</summary>
        private static string TileName(LinkTextDto l) => Regex.Replace(l.Display, @"^[^\s.]+\.\s*", "").Trim();

        /// <summary>A side's row for a tile name — by full name, else by surname.</summary>
        private static ReportPlayer? RowFor(MatchReport r, string s, LinkTextDto? l)
        {
            if (l == null) return null;
            var full = NormName(l.Full ?? "");
            var surname = NormName(TileName(l));
            var pool = r.Players.Where(p => p.Side == s).ToList();
            return (full.Length > 0 ? pool.FirstOrDefault(p => NormName(p.FullName ?? "") == full) : null)
                ?? pool.FirstOrDefault(p => NormName(p.Name) == surname);
        }

        /// <summary>
        /// The match's goals from the Match Events tile — null unless the tile accounts for every
        /// goal of the score, and none while a penalty can't be told from a goal.
        /// </summary>
        public static ReportGoals? Goals(MatchReport r, string side)
        {
            if (UnknownEventCodes(r).Count > 0) return null;
            if (PenaltyXg(r)) return null;
            var goals = r.Events.Where(e => IsGoal(e.Incident) && e.Player != null && e.Side != null).ToList();
            int Count(string s) => goals.Count(e => e.Side == s);
            if (r.HomeGoals == null || r.AwayGoals == null) return null;
            if (Count("home") != r.HomeGoals || Count("away") != r.AwayGoals) return null;
            var them = Other(side);
            var output = new ReportGoals();
            foreach (var e in goals)
            {
                var minute = e.Minute ?? 0;
                if (e.Incident == EventOwnGoal)
                {
                    // Theirs into their own net counts for us; ours into our own net has no scorer to keep.
                    if (e.Side == side)
                        output.GoalEvents.Add(new GoalEvent { PlayerName = RowFor(r, them, e.Player)?.Name ?? AppName(e.Player!.Display), Minute = minute, IsOwnGoal = true });
                    continue;
                }
                var isPenalty = e.Incident == EventPenalty;
                if (e.Side == side)
                {
                    var theirs = RowFor(r, side, e.Player) != null ? null : RowFor(r, them, e.Player);
                    var scorer = theirs != null ? null : RowFor(r, side, e.Player)?.Name ?? TileName(e.Player!);
                    output.GoalEvents.Add(new GoalEvent
                    {
                        PlayerName = scorer ?? theirs!.Name,
                        AssistPlayerName = scorer != null && e.Assist != null ? RowFor(r, side, e.Assist)?.Name ?? TileName(e.Assist) : null,
                        Minute = minute,
                        IsOwnGoal = scorer == null,
                        IsPenalty = isPenalty && scorer != null,
                    });
                }
                else if (RowFor(r, side, e.Player) == null)
                {
                    output.OppositionGoalEvents.Add(new OppositionGoal { ScorerName = RowFor(r, them, e.Player)?.Name ?? AppName(e.Player!.Display), Minute = minute, IsPenalty = isPenalty });
                }
            }
            return output;
        }

        /// <summary>Their scorers alone, when the tile can't give the whole match but their side adds up.</summary>
        public static List<OppositionGoal>? OppositionGoals(MatchReport r, string side)
        {
            if (UnknownEventCodes(r).Count > 0) return null;
            var them = Other(side);
            if (UnmarkedPenalty(r, them)) return null;
            var theirScore = r.Goals(them);
            if (theirScore == null) return null;
            var counted = r.Events.Where(e => e.Side == them && e.Player != null && IsGoal(e.Incident)).ToList();
            if (counted.Count != theirScore) return null;
            var ours = new HashSet<string>(r.Players.Where(p => p.Side == side).SelectMany(p => new[] { NormName(p.FullName ?? ""), NormName(p.Name) }).Where(x => x.Length > 0));
            var output = new List<OppositionGoal>();
            foreach (var e in counted)
            {
                if (e.Incident == EventOwnGoal) continue;
                var full = NormName(e.Player!.Full ?? "");
                var surname = NormName(Regex.Replace(e.Player.Display, @"^[^\s.]+\.\s*", ""));
                if ((full.Length > 0 && ours.Contains(full)) || ours.Contains(surname)) continue;
                var row = r.Players.FirstOrDefault(p => p.Side == them && ((full.Length > 0 && NormName(p.FullName ?? "") == full) || NormName(p.Name) == surname));
                output.Add(new OppositionGoal { ScorerName = row?.Name ?? AppName(e.Player.Display), Minute = e.Minute ?? 0, IsPenalty = e.Incident == EventPenalty });
            }
            return output;
        }

        /// <summary>Our side's players who played, in the plugin's match-player shape — plus scorers / assisters the tile names but the rows leave out.</summary>
        public static List<OutPlayer> Players(MatchReport r, string side)
        {
            var length = MatchLength(r);
            var rated = r.Players.Where(p => p.Side == side && p.Rating != null).Select(p =>
            {
                var mins = PlayerMinutes(p, length);
                return new OutPlayer
                {
                    Started = mins?.Started,
                    MinutesPlayed = mins?.MinutesPlayed,
                    SubOnMinute = mins?.SubOnMinute,
                    SubOffMinute = mins?.SubOffMinute,
                    Name = p.Name,
                    Goals = p.Goals,
                    Assists = p.Assists,
                    Rating = p.Rating,
                    YellowCards = p.KeyStatsOnly == true ? null : p.Yellow ? 1 : 0,
                    RedCards = p.KeyStatsOnly == true ? null : p.Red ? 1 : 0,
                    FmId = p.FmId,
                    FullName = p.FullName,
                    FmStats = p.Stats.Count > 0 ? p.Stats : null,
                    YellowCardMinute = p.YellowMinute,
                    RedCardMinute = p.RedMinute,
                };
            }).ToList();
            var listed = new HashSet<string>(rated.Select(p => p.Name));
            rated.AddRange(EventOnlyPlayers(r, side, listed));
            return rated;
        }

        private static IEnumerable<OutPlayer> EventOnlyPlayers(MatchReport r, string side, HashSet<string> listed)
        {
            // Only from a complete tile — a capped one could undercount their goals.
            if (Goals(r, side) == null) return Enumerable.Empty<OutPlayer>();
            var extra = new Dictionary<string, OutPlayer>();
            void Add(LinkTextDto? l, bool goal)
            {
                if (l == null) return;
                var name = RowFor(r, side, l)?.Name ?? TileName(l);
                if (name.Length == 0 || listed.Contains(name)) return;
                if (!extra.TryGetValue(name, out var e)) extra[name] = e = new OutPlayer { Name = name };
                if (goal) e.Goals++; else e.Assists++;
            }
            foreach (var e in r.Events)
            {
                if (e.Side != side || (e.Incident != EventGoal && e.Incident != EventPenalty)) continue;
                if (RowFor(r, Other(side), e.Player) == null) Add(e.Player, true);
                Add(e.Assist, false);
            }
            return extra.Values;
        }

        /// <summary>Their players as the report rates them.</summary>
        public static List<TheirPlayer> TheirPlayers(MatchReport r, string side) =>
            r.Players.Where(p => p.Side != side && (p.Rating != null || p.SubbedOn)).Select(p => new TheirPlayer
            {
                Name = p.Name, FullName = p.FullName, Shirt = p.Shirt, Rating = p.Rating, Goals = p.Goals, Assists = p.Assists, Red = p.Red, Sub = p.SubbedOn,
            }).ToList();

        /// <summary>sanitizeTeamStats's rounding: xG / npxG / OPPDA / average rating to 2 decimals, the rest to 1; nonsense dropped.</summary>
        public static Dictionary<string, double> CleanTeamStats(Dictionary<string, double> raw)
        {
            var output = new Dictionary<string, double>();
            foreach (var k in TeamStatKeys)
            {
                if (!raw.TryGetValue(k, out var v) || double.IsNaN(v) || double.IsInfinity(v) || v < 0 || v > 100_000) continue;
                output[k] = k is "xg" or "npxg" or "oppda" or "averageRating" ? Round2(v) : Math.Floor(v * 10 + 0.5) / 10;
            }
            return output;
        }

        public static readonly string[] TeamStatKeys =
        {
            "possession", "xg", "npxg", "shots", "shotsOnTarget", "shotsOffTarget", "shotsSaved", "clearCutChances", "longShots", "shotsBlocked", "woodwork",
            "passesCompleted", "passesAttempted", "passAccuracy", "progressivePasses", "finalThirdPasses", "ballShare",
            "crossesCompleted", "crossesAttempted", "crossAccuracy", "headersWon", "headersAttempted", "tacklesWon", "tacklesAttempted",
            "corners", "offsides", "fouls", "yellowCards", "redCards", "oppda", "distance", "averageRating",
        };

        /// <summary>
        /// The shootout's score, ours first (reportShootout): the tile's kicks
        /// (4 scored / 5 missed, in FM's order) only when they end the shootout
        /// by the rules on the very last kick listed — five each, then sudden
        /// death. A tile that stops short or runs on gives nothing.
        /// </summary>
        public static (int For, int Against)? Shootout(MatchReport r, string side)
        {
            if (!r.Shootout) return null;
            var kicks = r.Events.Where(e => (e.Incident == EventShootoutScored || e.Incident == EventShootoutMissed) && (e.Side == "home" || e.Side == "away")).ToList();
            if (kicks.Count == 0) return null;
            int takenH = 0, takenA = 0, scoredH = 0, scoredA = 0;
            bool Decided()
            {
                if (takenH <= 5 && takenA <= 5)
                {
                    if (scoredH > scoredA + (5 - takenA)) return true;
                    if (scoredA > scoredH + (5 - takenH)) return true;
                }
                return takenH == takenA && takenH >= 5 && scoredH != scoredA;
            }
            for (var i = 0; i < kicks.Count; i++)
            {
                var k = kicks[i];
                var scored = k.Incident == EventShootoutScored;
                if (k.Side == "home") { takenH++; if (scored) scoredH++; }
                else { takenA++; if (scored) scoredA++; }
                if (Decided())
                {
                    if (i != kicks.Count - 1) return null;
                    return side == "home" ? (scoredH, scoredA) : (scoredA, scoredH);
                }
            }
            return null;
        }

        /// <summary>A whole match from a report alone (reportToMatch).</summary>
        public static ReportMatch ToMatch(MatchReport r, string side)
        {
            var us = side == "home";
            var goals = Goals(r, side);
            var pens = Shootout(r, side);
            return new ReportMatch
            {
                Opponent = (us ? r.AwayTeam : r.HomeTeam) ?? "",
                Competition = r.Competition ?? "",
                MatchDate = r.Date,
                GoalsFor = (us ? r.HomeGoals : r.AwayGoals) ?? 0,
                GoalsAgainst = (us ? r.AwayGoals : r.HomeGoals) ?? 0,
                Venue = side,
                PensFor = pens?.For,
                PensAgainst = pens?.Against,
                Stadium = r.Stadium,
                OpponentManager = us ? r.AwayManager : r.HomeManager,
                TeamStats = new TeamStatsPair { Us = CleanTeamStats(r.Stats(side)), Them = CleanTeamStats(r.Stats(Other(side))) },
                Info = new ReportInfo
                {
                    Weather = r.Weather,
                    Potm = r.PlayerOfTheMatch?.Name,
                    PotmRating = r.PlayerOfTheMatch?.Rating is double pr ? Round2(pr) : null,
                },
                OppositionPlayers = TheirPlayers(r, side),
                Players = Players(r, side),
                GoalEvents = goals?.GoalEvents,
                OppositionGoalEvents = goals?.OppositionGoalEvents ?? OppositionGoals(r, side),
            };
        }
    }

    public sealed class GoalEvent
    {
        [JsonPropertyName("player_name")] public string PlayerName { get; set; } = "";
        [JsonPropertyName("assist_player_name")] public string? AssistPlayerName { get; set; }
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("is_own_goal")] public bool IsOwnGoal { get; set; }
        [JsonPropertyName("is_penalty")] public bool IsPenalty { get; set; }
    }

    public sealed class OppositionGoal
    {
        [JsonPropertyName("scorer_name")] public string ScorerName { get; set; } = "";
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("is_penalty")] public bool IsPenalty { get; set; }
    }

    public sealed class ReportGoals
    {
        [JsonPropertyName("goal_events")] public List<GoalEvent> GoalEvents { get; set; } = new();
        [JsonPropertyName("opposition_goal_events")] public List<OppositionGoal> OppositionGoalEvents { get; set; } = new();
    }

    /// <summary>One of our players as reportPlayers gives him.</summary>
    public sealed class OutPlayer
    {
        [JsonPropertyName("started")] public bool? Started { get; set; }
        [JsonPropertyName("minutes_played")] public int? MinutesPlayed { get; set; }
        [JsonPropertyName("sub_on_minute")] public int? SubOnMinute { get; set; }
        [JsonPropertyName("sub_off_minute")] public int? SubOffMinute { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        [JsonPropertyName("yellow_cards")] public int? YellowCards { get; set; }
        [JsonPropertyName("red_cards")] public int? RedCards { get; set; }
        [JsonPropertyName("fm_id")] public int? FmId { get; set; }
        [JsonPropertyName("full_name")] public string? FullName { get; set; }
        [JsonPropertyName("fm_stats")] public Dictionary<string, double>? FmStats { get; set; }
        [JsonPropertyName("yellow_card_minute")] public int? YellowCardMinute { get; set; }
        [JsonPropertyName("red_card_minute")] public int? RedCardMinute { get; set; }
    }

    public sealed class TheirPlayer
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("full_name")] public string? FullName { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("red")] public bool Red { get; set; }
        [JsonPropertyName("sub")] public bool Sub { get; set; }
    }

    public sealed class TeamStatsPair
    {
        [JsonPropertyName("us")] public Dictionary<string, double> Us { get; set; } = new();
        [JsonPropertyName("them")] public Dictionary<string, double> Them { get; set; } = new();
    }

    public sealed class ReportInfo
    {
        [JsonPropertyName("weather")] public string? Weather { get; set; }
        [JsonPropertyName("potm")] public string? Potm { get; set; }
        [JsonPropertyName("potm_rating")] public double? PotmRating { get; set; }
    }

    /// <summary>reportToMatch's result (the scalar stat columns are in TeamStats.Us).</summary>
    public sealed class ReportMatch
    {
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("competition")] public string Competition { get; set; } = "";
        [JsonPropertyName("match_date")] public string? MatchDate { get; set; }
        [JsonPropertyName("goals_for")] public int GoalsFor { get; set; }
        [JsonPropertyName("goals_against")] public int GoalsAgainst { get; set; }
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        /// <summary>The shootout, ours first (reportShootout) — absent without one.</summary>
        [JsonPropertyName("pens_for")] public int? PensFor { get; set; }
        [JsonPropertyName("pens_against")] public int? PensAgainst { get; set; }
        [JsonPropertyName("stadium")] public string? Stadium { get; set; }
        [JsonPropertyName("opponent_manager")] public string? OpponentManager { get; set; }
        [JsonPropertyName("fm_team_stats")] public TeamStatsPair TeamStats { get; set; } = new();
        [JsonPropertyName("fm_info")] public ReportInfo Info { get; set; } = new();
        [JsonPropertyName("fm_opposition_players")] public List<TheirPlayer> OppositionPlayers { get; set; } = new();
        [JsonPropertyName("players")] public List<OutPlayer> Players { get; set; } = new();
        [JsonPropertyName("goal_events")] public List<GoalEvent>? GoalEvents { get; set; }
        [JsonPropertyName("opposition_goal_events")] public List<OppositionGoal>? OppositionGoalEvents { get; set; }
    }
}
