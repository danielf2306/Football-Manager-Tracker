using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// What in-game data a match still lacks, and which FM screen fills it — the app's
    /// src/matchCoverage.ts (matchGaps / screensFor):
    ///   ratings / team stats → the match's Full-Time Report;
    ///   minutes → FM27: the Player Stats screen (its Time column); FM26: the report;
    ///   advanced stats → the report's "View Stats" (FM27) / Advanced Stats tab;
    ///   player stats → the Player Stats screen — counted only once some match of the season has
    ///   them (until then that screen isn't being read at all and the gap would be on every row).
    /// </summary>
    public static class Coverage
    {
        public static readonly (string Id, string Label, string Screen)[] Gaps =
        {
            ("ratings", "Ratings", "Full-Time Report"),
            ("minutes", "Minutes", "Player Stats (FM27) / Full-Time Report (FM26)"),
            ("team_stats", "Team stats", "Full-Time Report"),
            ("advanced", "Advanced stats", "View Stats (FM27) / Advanced Stats tab"),
            ("player_stats", "Player stats", "Player Stats"),
        };

        /// <summary>Keys only the report's advanced stats carry.</summary>
        private static readonly string[] AdvancedKeys = { "passesAttempted", "progressivePasses", "finalThirdPasses", "longShots" };

        public static bool HasPlayerStats(StoredMatch m) => m.Players.Any(p => p.Stats is { Count: > 0 });

        public static List<string> Of(StoredMatch m, bool playerStatsInUse)
        {
            var gaps = new List<string>();
            if (m.Players.Count > 0 && !m.Players.Any(p => p.Rating is > 0)) gaps.Add("ratings");
            if (m.Players.Count > 0 && !m.Players.Any(p => p.Minutes is > 0)) gaps.Add("minutes");
            var us = m.TeamStats?.Us;
            if (us == null || us.Count == 0) gaps.Add("team_stats");
            if (us == null || !AdvancedKeys.Any(us.ContainsKey)) gaps.Add("advanced");
            if (playerStatsInUse && !HasPlayerStats(m)) gaps.Add("player_stats");
            return gaps;
        }

        /// <summary>
        /// How many matches of a save's latest season still miss something — the number on the
        /// Tracker tab, the same count as Data → Missing data's "matches to complete".
        /// </summary>
        public static int OpenCount(History h, string? saveKey)
        {
            if (string.IsNullOrEmpty(saveKey)) return 0;
            var ms = h.Matches.Where(m => m.SaveKey == saveKey).ToList();
            var season = ms.Select(PanelBuilder.SeasonOf).Where(s => s != null).OrderBy(s => s, StringComparer.Ordinal).LastOrDefault();
            var inSeason = ms.Where(m => PanelBuilder.SeasonOf(m) == season).ToList();
            var inUse = inSeason.Any(HasPlayerStats);
            return inSeason.Count(m => Of(m, inUse).Count > 0);
        }

        public static string Label(string gap) => Gaps.First(g => g.Id == gap).Label;

        /// <summary>The FM screens to open for a match, in the order to open them.</summary>
        public static List<string> Screens(IEnumerable<string> gaps) =>
            gaps.Select(g => Gaps.First(x => x.Id == g).Screen).Distinct().ToList();
    }

    /// <summary>One thing the plugin saved, for Data → Activity (the app's plugin screen).</summary>
    public sealed class ActivityEntry
    {
        [System.Text.Json.Serialization.JsonPropertyName("at")] public string At { get; set; } = "";
        /// <summary>The in-game date it happened on.</summary>
        [System.Text.Json.Serialization.JsonPropertyName("day")] public string? Day { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("saveKey")] public string? SaveKey { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("title")] public string Title { get; set; } = "";
        [System.Text.Json.Serialization.JsonPropertyName("detail")] public string? Detail { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("tone")] public string Tone { get; set; } = "pos";
        /// <summary>"auto" (read by itself), "key" (INS), "whistle" (the recorder).</summary>
        [System.Text.Json.Serialization.JsonPropertyName("how")] public string How { get; set; } = "auto";
    }

    public static class Activity
    {
        public const int Keep = 300;

        public static void Add(History h, string? saveKey, string title, string? detail, string tone, string how, string? day, DateTime nowUtc)
        {
            if (string.IsNullOrWhiteSpace(title)) return;
            var last = h.Activity.LastOrDefault();
            // The same line twice in a row (a screen read again) is one entry.
            if (last != null && last.Title == title && last.Detail == detail && last.SaveKey == saveKey) { last.At = nowUtc.ToString("o"); return; }
            h.Activity.Add(new ActivityEntry { At = nowUtc.ToString("o"), Day = day, SaveKey = saveKey, Title = title, Detail = string.IsNullOrWhiteSpace(detail) ? null : detail, Tone = tone, How = how });
            if (h.Activity.Count > Keep) h.Activity.RemoveRange(0, h.Activity.Count - Keep);
        }
    }
}
