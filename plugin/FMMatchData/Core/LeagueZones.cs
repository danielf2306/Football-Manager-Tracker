using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>
    /// What a place in a league table is worth. Two sources, merged per place:
    ///  • FM's own table marks its zones — each row binds `binding/StageQualificationPlaceColorGroupId`
    ///    and the legend under the table names the groups ("Ch.", "Rel."; fixture
    ///    fm27-league-table-links) → <see cref="Parse"/>, kept on the stored table;
    ///  • the app's per-league rules (LEAGUE_FORMATS[…].defaultRules in src/leagues.ts — the European
    ///    places FM's regular-season stage doesn't mark), shipped as Data/leaguerules.json.
    /// FM's mark wins where it has one for a place the rules leave empty; the rules name the rest.
    /// </summary>
    public static class LeagueZones
    {
        private static Dictionary<string, Dictionary<int, string>> _rules = new();

        public static void Load(string json)
        {
            var raw = JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(json) ?? new();
            _rules = raw.ToDictionary(kv => Key(kv.Key), kv => kv.Value.ToDictionary(p => int.Parse(p.Key), p => p.Value));
        }

        private static string Key(string league) => Regex.Replace(league.ToLowerInvariant(), "[^a-z0-9]", "");

        private static readonly Regex RowZone = new(@"^(.*/table\d+)/Items/([0-9A-F]+)/binding/(TablePosition|StageQualificationPlaceColorGroupId)$", RegexOptions.Compiled);
        private static readonly Regex Legend = new(@"^(.*)/items0/([0-9A-F]+)/row/(ShortName|LeagueTableColorGroupId)$", RegexOptions.Compiled);

        /// <summary>The zones FM draws on the league table on screen: place → FM's short name ("Ch.", "Rel.").</summary>
        public static Dictionary<int, string> Parse(List<BindingLine> lines)
        {
            var names = new Dictionary<string, (string? Name, string? Group)>();
            var rows = new Dictionary<string, (int? Place, string? Group)>();
            string? table = null;
            foreach (var l in lines)
            {
                var g = Legend.Match(l.Path);
                if (g.Success)
                {
                    var k = g.Groups[1].Value + "/" + g.Groups[2].Value;
                    names.TryGetValue(k, out var n);
                    names[k] = g.Groups[3].Value == "ShortName" ? (l.Value.Trim(), n.Group) : (n.Name, l.Value.Trim());
                    continue;
                }
                var m = RowZone.Match(l.Path);
                if (!m.Success) continue;
                table ??= m.Groups[1].Value;
                if (m.Groups[1].Value != table) continue;          // the first table on the screen
                rows.TryGetValue(m.Groups[2].Value, out var r);
                rows[m.Groups[2].Value] = m.Groups[3].Value == "TablePosition" ? (Bindings.Int(l.Value), r.Group) : (r.Place, l.Value.Trim());
            }
            var byGroup = new Dictionary<string, string>();
            foreach (var n in names.Values)
                if (!string.IsNullOrEmpty(n.Name) && !string.IsNullOrEmpty(n.Group)) byGroup[n.Group!] = n.Name!;
            var zones = new Dictionary<int, string>();
            foreach (var r in rows.Values)
                if (r.Place is int place && r.Group != null && r.Group != "0" && byGroup.TryGetValue(r.Group, out var name)) zones[place] = name;
            return zones;
        }

        private static readonly Dictionary<string, string> FmNames = new(StringComparer.OrdinalIgnoreCase)
        {
            ["Ch."] = "Champion", ["Rel."] = "Relegation", ["Prom."] = "Promotion", ["Pro."] = "Promotion",
            ["UCL"] = "Champions League", ["UEL"] = "Europa League", ["UECL"] = "Conference League",
        };

        /// <summary>What the place is worth in that table, or null: the app's rule for it, else FM's own mark.</summary>
        public static string? Label(StoredTable t, int place)
        {
            if (t.Group != null) return null;
            if (_rules.TryGetValue(Key(t.Competition), out var rules) && rules.TryGetValue(place, out var rule)) return rule;
            if (t.Zones != null && t.Zones.TryGetValue(place, out var fm)) return FmNames.TryGetValue(fm, out var full) ? full : fm;
            return null;
        }

        /// <summary>gold = the title, neg = relegation, pos = Europe / promotion, muted = anything else.</summary>
        public static string Tone(string label)
        {
            var l = label.ToLowerInvariant();
            if (l.Contains("releg")) return "neg";
            if (l == "champion" || l == "champions") return "gold";
            if (l.Contains("league") || l.Contains("promotion") || l.Contains("europ") || l.Contains("libertadores")) return "pos";
            return "muted";
        }

        /// <summary>"1 Champion · 2 Europa League Qualifiers · 3–4 Conference League Qualifiers · 13–14 Relegation".</summary>
        public static string Legend_(StoredTable t)
        {
            var parts = new List<string>();
            var places = t.Rows.Select(r => r.Position).Distinct().OrderBy(p => p).ToList();
            for (var i = 0; i < places.Count; i++)
            {
                var label = Label(t, places[i]);
                if (label == null) continue;
                var j = i;
                while (j + 1 < places.Count && places[j + 1] == places[j] + 1 && Label(t, places[j + 1]) == label) j++;
                parts.Add($"{(j > i ? $"{places[i]}–{places[j]}" : places[i].ToString())} {label}");
                i = j;
            }
            return string.Join(" · ", parts);
        }
    }
}
