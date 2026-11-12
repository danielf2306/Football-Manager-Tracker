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
        }

        private static File _data = new();
        private static HashSet<string> _cups = new();

        public static void Load(string json)
        {
            _data = JsonSerializer.Deserialize<File>(json) ?? new File();
            _cups = new HashSet<string>(_data.Cups);
        }

        /// <summary>FM's (or a Hebrew) name → the app's; a European main stage between 15 Jun and 1 Sep → its qualifier.</summary>
        public static string Normalize(string name, string? date = null)
        {
            var t = name.Trim();
            var mapped = _data.Names.TryGetValue(t, out var m) ? m : t;
            return SummerQualifier(mapped, date);
        }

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
