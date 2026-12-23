using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace FMMatchData.Core
{
    /// <summary>
    /// The app's competition names (src/competitionNames.ts, src/leagues.ts CUP_COMPETITIONS,
    /// src/competitionRules.ts), from Data/competitions.json — generated from the TypeScript
    /// and embedded in the DLL — so FM's "Gvia HaMedina" is filed as the app's "State Cup".
    /// Until Load is called every name passes through unchanged.
    /// </summary>
    public static class Competitions
    {
        private sealed class File
        {
            [JsonPropertyName("names")] public Dictionary<string, string> Names { get; set; } = new();
            [JsonPropertyName("cups")] public List<string> Cups { get; set; } = new();
            [JsonPropertyName("summerQualifiers")] public Dictionary<string, string> SummerQualifiers { get; set; } = new();
            [JsonPropertyName("known")] public List<string> Known { get; set; } = new();
        }

        private static File _data = new();
        private static HashSet<string> _cups = new();

        public static void Load(string json)
        {
            _data = JsonSerializer.Deserialize<File>(json) ?? new File();
            _cups = new HashSet<string>(_data.Cups);
            // Each key → the one app name it stands for (null when two share a key).
            _byKey = new Dictionary<string, string?>();
            void Add(string key, string target)
            {
                if (key.Length == 0) return;
                if (_byKey.TryGetValue(key, out var had)) { if (had != target) _byKey[key] = null; }
                else _byKey[key] = target;
            }
            foreach (var kv in _data.Names) { Add(Key(kv.Key), kv.Value); Add(Key(kv.Value), kv.Value); }
            foreach (var k in _data.Known.Concat(_data.Cups)) Add(Key(k), k);
        }

        private static Dictionary<string, string?> _byKey = new();

        /// <summary>competitionKey: case, accents and punctuation set aside ("Ligat ha'Al" = "Ligat Ha'Al").</summary>
        public static string Key(string name)
        {
            var d = name.Normalize(System.Text.NormalizationForm.FormD);
            var sb = new System.Text.StringBuilder(d.Length);
            foreach (var ch in d)
            {
                if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
                if (char.IsLetterOrDigit(ch)) sb.Append(char.ToLowerInvariant(ch));
            }
            return sb.ToString();
        }

        /// <summary>FM's (or a Hebrew) name → the app's; a European main stage between 15 Jun and 1 Sep → its qualifier.</summary>
        public static string Normalize(string name, string? date = null)
        {
            var t = name.Trim();
            // canonicalCompetition: an alias, else the one known name spelt the same but for
            // case / punctuation ("Ligat ha'Al" → "Ligat Ha'Al").
            var mapped = _data.Names.TryGetValue(t, out var m) ? m
                : _byKey.TryGetValue(Key(t), out var k) && k != null ? k : t;
            return SummerQualifier(mapped, date);
        }

        /// <summary>A friendly ("Friendly", "Club Friendly", FM's competition type "Friendly") — the app keeps none.</summary>
        public static bool IsFriendly(string? name) =>
            name != null && name.IndexOf("friendl", StringComparison.OrdinalIgnoreCase) >= 0;

        public static string? NormalizeOrNull(string? name, string? date = null) =>
            string.IsNullOrWhiteSpace(name) ? null : Normalize(name!, date);

        /// <summary>applySummerQualifierRule.</summary>
        public static string SummerQualifier(string competition, string? date)
        {
            if (!_data.SummerQualifiers.TryGetValue(competition, out var q) || date == null) return competition;
            if (!DateTime.TryParse(date, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var d)) return competition;
            var inWindow = (d.Month == 6 && d.Day >= 15) || d.Month == 7 || d.Month == 8 || (d.Month == 9 && d.Day <= 1);
            return inWindow ? q : competition;
        }

        /// <summary>A domestic cup the app draws as a bracket (State Cup, Toto Cup, FA Cup …).</summary>
        public static bool IsCup(string? name) => name != null && _cups.Contains(name);

        /// <summary>uefaCompetition: "UEFA Champions League" → "Champions League"; null for anything else (qualifiers too).</summary>
        public static string? Uefa(string? name)
        {
            var k = (name ?? "").ToLowerInvariant();
            if (k.Contains("qualif")) return null;
            if (k.Contains("champions league")) return "Champions League";
            if (k.Contains("europa league")) return "Europa League";
            if (k.Contains("conference league")) return "Conference League";
            return null;
        }

        /// <summary>knockoutRoundKey: FM's stage name → our bracket round.</summary>
        public static string? KnockoutRoundKey(string? stage)
        {
            var k = Regex.Replace((stage ?? "").ToLowerInvariant(), "[^a-z0-9]", "");
            if (k.Length == 0) return null;
            if (k.Contains("playoff")) return "playoff";
            if (k is "roundof16" or "lastsixteen" or "last16") return "r16";
            if (k.StartsWith("quarterfinal")) return "qf";
            if (k.StartsWith("semifinal")) return "sf";
            if (k == "final") return "final";
            return null;
        }

        /// <summary>cupRoundKey: a domestic cup round by its name, else by its number of ties (16 → r32 … 1 → final).</summary>
        public static string? CupRoundKey(string? stage, int ties)
        {
            var named = KnockoutRoundKey(stage);
            if (named != null && named != "playoff") return named;
            return ties switch { 16 => "r32", 8 => "r16", 4 => "qf", 2 => "sf", 1 => "final", _ => null };
        }
    }
}
