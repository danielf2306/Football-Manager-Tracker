using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using FMMatchData.Core;

namespace FMMatchData
{
    /// <summary>
    /// The plugin's data, all on this PC (default Documents\FM Match Data, shared by FM26
    /// and FM27 so "All saves" spans both):
    ///   history.json    every match recorded here or imported from the app
    ///   import.json     the app's one-off export (GET /api/offline-export) — folded in at
    ///                   start, then renamed import.done.json
    ///   realworld.json  your own real-world records; override the ones built in
    /// </summary>
    internal static class Data
    {
        public static string Folder = "";
        public static History History = new();
        public static List<RealRecord> Real = new();
        public static string GameVersion = "FM";
        /// <summary>A save name from the config — only to force one; empty = found automatically.</summary>
        public static string SaveOverride = "";
        private static string _lastSaveKey = "";

        private static string HistoryPath => Path.Combine(Folder, "history.json");
        private static readonly object Gate = new();

        public static void Load(string folder, string saveOverride, string gameVersion)
        {
            GameVersion = gameVersion;
            SaveOverride = saveOverride.Trim();
            Folder = Directory.CreateDirectory(folder).FullName;
            try { History = Store.Load(HistoryPath); }
            catch (Exception e)
            {
                // Never lose a history that didn't parse: keep it aside and start a new one.
                var bad = HistoryPath + $".unreadable-{DateTime.Now:yyyyMMdd-HHmmss}";
                try { File.Move(HistoryPath, bad); } catch { }
                Plugin.Log.LogError($"history.json couldn't be read ({e.Message}) — kept as {Path.GetFileName(bad)}, starting a new one");
                History = new History();
            }

            var imported = ImportFromApp();
            Real = LoadReal();
            Persist();
            Plugin.Log.LogInfo($"Data: {History.Matches.Count} matches in {History.Saves.Count} saves ({imported} just imported), {Real.Count} real-world records → {Folder}");
            Plugin.Log.LogInfo(SaveOverride.Length > 0
                ? $"Save forced in the config: \"{SaveOverride}\""
                : "The save is found by itself — your club, the FM version and the in-game date");
        }

        private static int ImportFromApp()
        {
            var path = Path.Combine(Folder, "import.json");
            if (!File.Exists(path)) return 0;
            try
            {
                var export = JsonSerializer.Deserialize<AppExport>(File.ReadAllText(path), Store.Json) ?? new AppExport();
                var added = Store.Import(History, export);
                if (export.Real.Count > 0)
                {
                    // The app's rows (your edits included) become the local overrides.
                    var mine = ReadRealFile(Path.Combine(Folder, "realworld.json"));
                    foreach (var r in export.Real)
                    {
                        mine.RemoveAll(x => ClubKey.Same(x.TeamName, r.TeamName) && ClubKey.Same(x.Opponent, r.Opponent));
                        mine.Add(r);
                    }
                    File.WriteAllText(Path.Combine(Folder, "realworld.json"), JsonSerializer.Serialize(mine, new JsonSerializerOptions(Store.Json) { WriteIndented = true }));
                }
                var done = Path.Combine(Folder, "import.done.json");
                if (File.Exists(done)) File.Delete(done);
                File.Move(path, done);
                Plugin.Log.LogInfo($"Imported the app's export: {added} new matches, {export.Saves.Count} saves, {export.Real.Count} real-world records");
                return added;
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("import.json couldn't be imported (left in place): " + e.Message);
                return 0;
            }
        }

        private static List<RealRecord> ReadRealFile(string path)
        {
            if (!File.Exists(path)) return new List<RealRecord>();
            try { return JsonSerializer.Deserialize<List<RealRecord>>(File.ReadAllText(path), Store.Json) ?? new List<RealRecord>(); }
            catch (Exception e) { Plugin.Log.LogWarning($"{Path.GetFileName(path)} couldn't be read: {e.Message}"); return new List<RealRecord>(); }
        }

        /// <summary>The records built into the DLL, with realworld.json's rows replacing theirs.</summary>
        private static List<RealRecord> LoadReal()
        {
            var built = new List<RealRecord>();
            try
            {
                using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("FMMatchData.realworld.json");
                if (s != null) built = JsonSerializer.Deserialize<List<RealRecord>>(s, Store.Json) ?? built;
            }
            catch (Exception e) { Plugin.Log.LogWarning("Built-in real-world records couldn't be read: " + e.Message); }
            foreach (var r in ReadRealFile(Path.Combine(Folder, "realworld.json")))
            {
                built.RemoveAll(x => ClubKey.Same(x.TeamName, r.TeamName) && ClubKey.Same(x.Opponent, r.Opponent));
                built.Add(r);
            }
            return built;
        }

        /// <summary>
        /// The save FM is playing: the one forced in the config, else found from the club,
        /// the FM version and the in-game date (Core.SaveResolver). With <paramref name="create"/>
        /// a new save is made when none fits (the first match of a new career).
        /// </summary>
        public static SaveInfo? SaveFor(string club, string? gameDate, bool create)
        {
            SaveInfo? s;
            lock (Gate)
            {
                if (SaveOverride.Length > 0)
                {
                    s = History.Saves.FirstOrDefault(x => string.Equals(x.Name, SaveOverride, StringComparison.OrdinalIgnoreCase));
                    if (s == null && create)
                    {
                        var key = "local-" + new string(SaveOverride.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray());
                        s = Store.EnsureSave(History, key, SaveOverride, GameVersion, club);
                    }
                }
                else s = SaveResolver.Resolve(History, club, GameVersion, gameDate, create);
                if (s != null && s.Club.Length == 0 && club.Length > 0) s.Club = club;
            }
            if (s != null && s.Key != _lastSaveKey)
            {
                _lastSaveKey = s.Key;
                Plugin.Log.LogInfo($"Playing save \"{s.Name}\" ({s.GameVersion}, {s.Club})");
            }
            return s;
        }

        public static void Persist()
        {
            lock (Gate)
            {
                try { Store.Save(History, HistoryPath); }
                catch (Exception e) { Plugin.Log.LogError("history.json couldn't be written: " + e.Message); }
            }
        }

        /// <summary>A match recorded at the final whistle, filed under its save; false when already stored.</summary>
        public static bool Record(StoredMatch m)
        {
            var save = SaveFor(m.Club, m.Date, create: true);
            lock (Gate)
            {
                m.SaveKey = save?.Key ?? "";
                if (!Store.Add(History, m)) return false;
            }
            Persist();
            return true;
        }

        public static PanelPair BuildPanel(string club, string opponent, string? venue, string? gameDate)
        {
            // Before a new career's first match no save fits yet: this save's view is empty.
            var save = SaveFor(club, gameDate, create: false);
            lock (Gate) return PanelBuilder.Build(History, Real, save?.Key ?? "", club, opponent, venue, gameDate);
        }
    }
}
