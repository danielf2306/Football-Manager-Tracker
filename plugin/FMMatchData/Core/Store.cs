using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace FMMatchData.Core
{
    /// <summary>One save (or club spell) the history belongs to.</summary>
    public sealed class SaveInfo
    {
        [JsonPropertyName("key")] public string Key { get; set; } = "";
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("gameVersion")] public string GameVersion { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
    }

    public sealed class StoredPlayer
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
    }

    /// <summary>One match of the club you manage, recorded in FM or imported from the app.</summary>
    public sealed class StoredMatch
    {
        /// <summary>"fm-&lt;FM match id&gt;" or "app-&lt;app match id&gt;" — the dedupe key.</summary>
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        /// <summary>"2026/27".</summary>
        [JsonPropertyName("season")] public string? Season { get; set; }
        /// <summary>In-game date, "2026-09-14".</summary>
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        [JsonPropertyName("goalsFor")] public int GoalsFor { get; set; }
        [JsonPropertyName("goalsAgainst")] public int GoalsAgainst { get; set; }
        [JsonPropertyName("players")] public List<StoredPlayer> Players { get; set; } = new();
        /// <summary>One entry per goal they scored against us.</summary>
        [JsonPropertyName("theirScorers")] public List<string> TheirScorers { get; set; } = new();
        /// <summary>"fm" (recorded by this plugin) or "app" (imported).</summary>
        [JsonPropertyName("source")] public string Source { get; set; } = "fm";
        [JsonPropertyName("recordedAt")] public string? RecordedAt { get; set; }
    }

    /// <summary>A real-world all-time record (the app's real_h2h row).</summary>
    public sealed class RealRecord
    {
        [JsonPropertyName("team_name")] public string TeamName { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("played")] public int? Played { get; set; }
        [JsonPropertyName("wins")] public int? Wins { get; set; }
        [JsonPropertyName("draws")] public int? Draws { get; set; }
        [JsonPropertyName("losses")] public int? Losses { get; set; }
        [JsonPropertyName("goals_for")] public int? GoalsFor { get; set; }
        [JsonPropertyName("goals_against")] public int? GoalsAgainst { get; set; }
        [JsonPropertyName("scope")] public string? Scope { get; set; }
        [JsonPropertyName("as_of")] public string? AsOf { get; set; }
        [JsonPropertyName("source_url")] public string? SourceUrl { get; set; }
        [JsonPropertyName("source_note")] public string? SourceNote { get; set; }
        [JsonPropertyName("confidence")] public string? Confidence { get; set; }
        [JsonPropertyName("is_user_edited")] public int IsUserEdited { get; set; }
    }

    /// <summary>The whole local history — history.json in the data folder.</summary>
    public sealed class History
    {
        [JsonPropertyName("version")] public int Version { get; set; } = 1;
        [JsonPropertyName("saves")] public List<SaveInfo> Saves { get; set; } = new();
        [JsonPropertyName("matches")] public List<StoredMatch> Matches { get; set; } = new();
    }

    /// <summary>What the app's GET /api/offline-export hands out, once.</summary>
    public sealed class AppExport
    {
        [JsonPropertyName("exportedAt")] public string? ExportedAt { get; set; }
        [JsonPropertyName("saves")] public List<SaveInfo> Saves { get; set; } = new();
        [JsonPropertyName("matches")] public List<StoredMatch> Matches { get; set; } = new();
        [JsonPropertyName("real")] public List<RealRecord> Real { get; set; } = new();
    }

    public static class Store
    {
        public static readonly JsonSerializerOptions Json = new()
        {
            WriteIndented = false,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        public static History Load(string path)
        {
            if (!File.Exists(path)) return new History();
            return JsonSerializer.Deserialize<History>(File.ReadAllText(path), Json) ?? new History();
        }

        /// <summary>Written to a temp file and moved over, so a crash never leaves half a file.</summary>
        public static void Save(History h, string path)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(h, Json));
            if (File.Exists(path)) File.Replace(tmp, path, null);
            else File.Move(tmp, path);
        }

        /// <summary>Adds a match unless one with its id is stored; true when added.</summary>
        public static bool Add(History h, StoredMatch m)
        {
            if (m.Id.Length > 0 && h.Matches.Any(x => x.Id == m.Id)) return false;
            h.Matches.Add(m);
            return true;
        }

        public static SaveInfo EnsureSave(History h, string key, string name, string gameVersion, string club)
        {
            var s = h.Saves.FirstOrDefault(x => x.Key == key);
            if (s == null) { s = new SaveInfo { Key = key, Name = name, GameVersion = gameVersion, Club = club }; h.Saves.Add(s); }
            if (s.Club.Length == 0 && club.Length > 0) s.Club = club;
            return s;
        }

        /// <summary>Folds an app export in: its saves and matches (deduped by id); returns how many matches were new.</summary>
        public static int Import(History h, AppExport e)
        {
            foreach (var s in e.Saves) EnsureSave(h, s.Key, s.Name, s.GameVersion, s.Club);
            return e.Matches.Count(m => Add(h, m));
        }

        /// <summary>"2026-09-14" → "2026/27" (an Israeli season runs July–June).</summary>
        public static string? SeasonOf(string? date)
        {
            if (date == null || date.Length < 7 || !int.TryParse(date.Substring(0, 4), out var y) || !int.TryParse(date.Substring(5, 2), out var mo)) return null;
            var start = mo >= 7 ? y : y - 1;
            return $"{start}/{(start + 1) % 100:00}";
        }
    }
}
