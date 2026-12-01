using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    public sealed class ScheduleFixture
    {
        [JsonPropertyName("date")] public string Date { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        /// <summary>"home", "away" or "neutral".</summary>
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("kickoff")] public string? Kickoff { get; set; }
        [JsonPropertyName("played")] public bool Played { get; set; }
        /// <summary>As FM shows it: home goals first ("0 - 8" away).</summary>
        [JsonPropertyName("result")] public string? Result { get; set; }
    }

    public sealed class Schedule
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "schedule";
        [JsonPropertyName("gameDate")] public string? GameDate { get; set; }
        [JsonPropertyName("fixtures")] public List<ScheduleFixture> Fixtures { get; set; } = new();
    }

    /// <summary>
    /// C# port of parseSchedule (src/pluginScreens.ts): the club's fixture list as FM's
    /// schedule tile holds it — the last few results and the next few matches, on most screens.
    /// FM26's FixtureSchedule tile, or FM27's side tile (each field found by what it binds).
    /// </summary>
    public static class ScheduleParser
    {
        private const RegexOptions O = RegexOptions.Compiled | RegexOptions.CultureInvariant;
        private static readonly Regex RxGameDate = new(@"(^|/)game/CurrentGameDa(te|y)$", O);
        private static readonly Regex RxFm26 = new(@"/FixtureSchedule\d+/.*?/items\d+/([0-9A-F]+)/(.*)$", O);
        private static readonly Regex RxFm27 = new(@"/BindingVariables0/2/4/3/[0-9A-F]/0/6/3/[0-9A-F]+/6/Items/([0-9A-F]+)/[0-9A-F]+/(_remap0/Fixture/FixtureDate|Team/Name|2/binding/MatchVenueShort|binding/HasResult|HasData1/binding/ResultLinkableNoSpaces|comp/ShortName)$", O);

        private static string Venue(string? v) => (v ?? "").ToUpperInvariant() switch { "A" => "away", "N" => "neutral", _ => "home" };
        private static string? NullIfEmpty(string? s) => string.IsNullOrEmpty(s) ? null : s;

        public static Schedule? Parse(List<BindingLine> lines)
        {
            var items = new Dictionary<string, Dictionary<string, string>>();
            string? gameDate = null;
            foreach (var l in lines)
            {
                if (gameDate == null && RxGameDate.IsMatch(l.Path)) gameDate = DecodeGameDate(l.Value);
                var m = RxFm26.Match(l.Path);
                if (!m.Success) continue;
                if (!items.TryGetValue(m.Groups[1].Value, out var it)) items[m.Groups[1].Value] = it = new();
                if (!it.ContainsKey(m.Groups[2].Value)) it[m.Groups[2].Value] = l.Value;
            }
            var fixtures = new List<ScheduleFixture>();
            var fm27 = new Dictionary<string, Dictionary<string, string>>();
            foreach (var l in lines)
            {
                var m = RxFm27.Match(l.Path);
                if (!m.Success) continue;
                if (!fm27.TryGetValue(m.Groups[1].Value, out var it)) fm27[m.Groups[1].Value] = it = new();
                if (!it.ContainsKey(m.Groups[2].Value)) it[m.Groups[2].Value] = l.Value;
            }
            foreach (var it in fm27.Values)
            {
                var date = DecodeGameDate(it.GetValueOrDefault("_remap0/Fixture/FixtureDate"));
                var team = it.GetValueOrDefault("Team/Name");
                var opp = !string.IsNullOrEmpty(team) ? DecodeLink(team).Display : "";
                if (date == null || opp.Length == 0) continue;
                var played = Bool(it.GetValueOrDefault("binding/HasResult"));
                var res = it.GetValueOrDefault("HasData1/binding/ResultLinkableNoSpaces");
                var compRaw = it.GetValueOrDefault("comp/ShortName");
                var comp = !string.IsNullOrEmpty(compRaw) ? DecodeLink(compRaw) : null;
                fixtures.Add(new ScheduleFixture
                {
                    Date = date,
                    Opponent = opp,
                    Venue = Venue(it.GetValueOrDefault("2/binding/MatchVenueShort")),
                    // The tile shows FM's short code ("IPL"); its tooltip names it.
                    Competition = comp == null ? null : (NullIfEmpty(comp.Full) ?? (comp.Display == "FR" ? "Friendly" : NullIfEmpty(comp.Display))),
                    Played = played,
                    Result = played && !string.IsNullOrEmpty(res) ? NullIfEmpty(DecodeLink(res).Display) : null,
                });
            }
            foreach (var it in items.Values)
            {
                var date = DecodeGameDate(it.GetValueOrDefault("Fixture/FixtureDate"));
                var club = it.GetValueOrDefault("2/Club/ShortName");
                var opp = !string.IsNullOrEmpty(club) ? DecodeLink(club).Display : "";
                if (date == null || opp.Length == 0) continue;
                var played = Bool(it.GetValueOrDefault("Fixture/HasResult"));
                var res = it.GetValueOrDefault("Fixture/ResultLinkableNoSpaces");
                var comp = it.GetValueOrDefault("CompRemapper1/comp/Name");
                fixtures.Add(new ScheduleFixture
                {
                    Date = date,
                    Opponent = opp,
                    Venue = Venue(it.GetValueOrDefault("Fixture/MatchVenueShort")),
                    Competition = !string.IsNullOrEmpty(comp) ? NullIfEmpty(DecodeLink(comp).Display) : null,
                    Kickoff = NullIfEmpty(it.GetValueOrDefault("Fixture/KickoffTime")),
                    Played = played,
                    Result = played && !string.IsNullOrEmpty(res) ? NullIfEmpty(DecodeLink(res).Display) : null,
                });
            }
            if (fixtures.Count == 0) return null;
            return new Schedule { GameDate = gameDate, Fixtures = fixtures.OrderBy(f => f.Date, StringComparer.Ordinal).ToList() };
        }
    }
}
