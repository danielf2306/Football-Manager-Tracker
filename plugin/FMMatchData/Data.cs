using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using FMMatchData.Core;
using FMMatchData.Core.Screens;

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
        /// <summary>history.json's writer: snapshots taken under Gate, written outside it, never an older over a newer.</summary>
        private static Core.Sync.HistoryFile? _file;
        /// <summary>The sync with the app (Core/Sync/SyncCoordinator) over this history, its lock and file, and the Bridge's outbox.</summary>
        private static Core.Sync.SyncCoordinator Coordinator => _sync ??= new Core.Sync.SyncCoordinator(
            new Core.Sync.LocalHistory(() => History, Gate, _file ??= new Core.Sync.HistoryFile(HistoryPath)), new AppHandoff.Outbox());
        private static Core.Sync.SyncCoordinator? _sync;

        public static void Load(string folder, string saveOverride, string gameVersion)
        {
            GameVersion = gameVersion;
            SaveOverride = saveOverride.Trim();
            Folder = Directory.CreateDirectory(folder).FullName;
            _file = new Core.Sync.HistoryFile(HistoryPath);
            _sync = null;
            Core.Images.ImageIndex.CapturedFolder = Path.Combine(Folder, "faces");
            try { History = Store.Load(HistoryPath); }
            catch (Exception e)
            {
                // Never lose a history that didn't parse: keep it aside and start a new one.
                var bad = HistoryPath + $".unreadable-{DateTime.Now:yyyyMMdd-HHmmss}";
                try { File.Move(HistoryPath, bad); } catch { }
                Plugin.Log.LogError($"history.json couldn't be read ({e.Message}) — kept as {Path.GetFileName(bad)}, starting a new one");
                History = new History();
            }

            History.Version = 2;
            var repaired = DataFixes.ApplyBuiltInAliases(History);
            if (!History.Repairs.Contains("squads-foreign"))
            {
                // Before 0.22.2 every squad opened in FM — any club's — was added to ours.
                var gone = Squads.DropForeign(History);
                History.Repairs.Add("squads-foreign");
                repaired = true;
                if (gone > 0) Plugin.Log.LogInfo($"Squad: {gone} players of other clubs taken out — open Squad → First Team once to read your reserves again");
            }
            if (!History.Repairs.Contains("transfers-foreign"))
            {
                // Before 0.23.14 any club's Transfer History opened in FM was stored as ours.
                var gone = Squads.DropForeignTransfers(History);
                History.Repairs.Add("transfers-foreign");
                repaired = true;
                if (gone > 0) Plugin.Log.LogInfo($"Transfers: {gone} moves of other clubs taken out");
            }
            if (!History.Repairs.Contains("injuries-foreign"))
            {
                // Before 0.23.15 an injured player on any club's list was stored as ours.
                var gone = Injuries.DropForeign(History);
                History.Repairs.Add("injuries-foreign");
                repaired = true;
                if (gone > 0) Plugin.Log.LogInfo($"Injuries: {gone} of other clubs' players taken out");
            }
            if (!History.Repairs.Contains("injuries-history"))
            {
                // Before 0.34.9 FM's injury HISTORY lists were stored as players out now, for good.
                var gone = Injuries.DropPast(History);
                History.Repairs.Add("injuries-history");
                repaired = true;
                if (gone > 0) Plugin.Log.LogInfo($"Injuries: {gone} read from an injury history taken out");
            }
            if (!History.Repairs.Contains("slipped-club-ids"))
            {
                // Before 0.34.11 a club played today could take the next opponent's id (and crest).
                var dropped = ClubIdLearning.ForgetSlippedIds(History);
                History.Repairs.Add("slipped-club-ids");
                repaired = true;
                if (dropped.Count > 0) Plugin.Log.LogInfo($"Crests: ids forgotten for {string.Join(", ", dropped)} (taken from the club played next)");
            }
            if (!History.Repairs.Contains("link-club-keys"))
            {
                // Before 0.42.1 some clubs were learnt under a name with FM's link code in front.
                var cleaned = ClubIdLearning.CleanLinkKeys(History);
                History.Repairs.Add("link-club-keys");
                repaired = true;
                if (cleaned > 0) Plugin.Log.LogInfo($"Crests: {cleaned} club name(s) learnt with FM's link code cleaned");
            }
            if (!History.Repairs.Contains("uefa-foreign"))
            {
                // Before 0.34.14 a UEFA league phase was stored even when we weren't in it.
                var gone = Standings.DropForeignUefa(History);
                History.Repairs.Add("uefa-foreign");
                repaired = true;
                if (gone > 0) Plugin.Log.LogInfo($"Tables: {gone} UEFA table(s) of a competition you're not in taken out");
            }
            if (!History.Repairs.Contains("report-twins"))
            {
                // Before 0.24.6 a report naming the opponent shorter than the whistle ("Ikhud
                // Qalansawe" / "Sport Club Ikhud Qalansawe") made a second copy of the match.
                var folded = MatchMerge.FoldReportTwins(History);
                History.Repairs.Add("report-twins");
                repaired = true;
                if (folded > 0) Plugin.Log.LogInfo($"Matches: {folded} copies made from a report folded into the recorded match");
            }
            // 0.30.5: one man stored twice in a match ("Saba" + "Sabia" with his full name) — folded.
            var shadows = DataFixes.ShadowRows(History);
            if (shadows.Count > 0)
            {
                DataFixes.FoldShadowRows(History);
                repaired = true;
                Plugin.Log.LogInfo($"Players: {string.Join(", ", shadows.Select(x => $"{x.Merge} → {x.Keep}"))} — the same man twice in a match, merged");
            }
            // 0.29.3: a match naming no manager takes him from the season's other meetings with the club.
            var managers = ManagerFill.Apply(History);
            if (managers > 0) { repaired = true; Plugin.Log.LogInfo($"Matches: {managers} given their opposing manager from the season's other meetings with the club"); }
            if (repaired) { try { Store.Save(History, HistoryPath); } catch { } }
            LoadCompetitions();
            LoadClubColors();
            LoadWorldMap();
            LoadLeagueRules();
            var imported = ImportFromApp();
            // Matches stored under FM's own competition names (before 0.3.0) → the app's.
            var renamed = 0;
            foreach (var m in History.Matches)
            {
                if (m.Competition == null) continue;
                var c = Competitions.Normalize(m.Competition, m.Date);
                if (c != m.Competition) { m.Competition = c; renamed++; }
            }
            if (renamed > 0) Plugin.Log.LogInfo($"{renamed} matches filed under the app's competition names");
            Real = LoadReal();
            Persist();
            Plugin.Log.LogInfo($"Data: {History.Matches.Count} matches in {History.Saves.Count} saves ({imported} just imported), {History.Tables.Count} tables, {History.Brackets.Count} knockout trees, {Real.Count} real-world records → {Folder}");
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
                Plugin.Log.LogInfo($"Imported the app's export: {added} new matches, {export.Saves.Count} saves, {export.Tables.Count} tables, {export.Brackets.Count} knockout trees, {export.HallOfFame.Count} Hall of Fame entries, {export.Real.Count} real-world records");
                return added;
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("import.json couldn't be imported (left in place): " + e.Message);
                return 0;
            }
        }

        private static void LoadCompetitions()
        {
            try
            {
                using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("FMMatchData.competitions.json");
                if (s == null) { Plugin.Log.LogWarning("Built-in competition names missing — FM's names are kept as they are"); return; }
                using var r = new StreamReader(s);
                Competitions.Load(r.ReadToEnd());
            }
            catch (Exception e) { Plugin.Log.LogWarning("Built-in competition names couldn't be read: " + e.Message); }
        }

        private static void LoadLeagueRules()
        {
            try
            {
                using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("FMMatchData.leaguerules.json");
                if (s == null) { Plugin.Log.LogWarning("Built-in league rules missing — tables show only the zones FM marks"); return; }
                using var r = new StreamReader(s);
                LeagueZones.Load(r.ReadToEnd());
            }
            catch (Exception e) { Plugin.Log.LogWarning("Built-in league rules couldn't be read: " + e.Message); }
        }

        private static void LoadWorldMap()
        {
            try
            {
                using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("FMMatchData.worldmap.json");
                if (s == null) { Plugin.Log.LogWarning("Built-in world map missing — All saves → Nations shows no map"); return; }
                using var r = new StreamReader(s);
                WorldMap.Load(r.ReadToEnd());
            }
            catch (Exception e) { Plugin.Log.LogWarning("Built-in world map couldn't be read: " + e.Message); }
        }

        private static void LoadClubColors()
        {
            try
            {
                using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("FMMatchData.clubcolors.json");
                if (s == null) { Plugin.Log.LogWarning("Built-in club colours missing — clubs get colours from their names"); return; }
                using var r = new StreamReader(s);
                ClubColors.Load(r.ReadToEnd());
            }
            catch (Exception e) { Plugin.Log.LogWarning("Built-in club colours couldn't be read: " + e.Message); }
        }

        // ── Pictures from FM's graphics folder (Core.Images.ImageIndex) ──────────────────

        /// <summary>The crests, competition logos and faces on this PC; empty until the background index is built.</summary>
        public static Core.Images.ImageIndex Images = new();

        /// <summary>Indexes FM's graphics folder in the background (the configured one, else Documents\Sports Interactive\Football Manager NN\graphics).</summary>
        public static void StartImages(string configured)
        {
            var nn = GameVersion.StartsWith("FM") && GameVersion.Length > 2 ? GameVersion.Substring(2) : "27";
            var folder = configured.Trim().Length > 0 ? configured.Trim()
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Sports Interactive", $"Football Manager {nn}", "graphics");
            new System.Threading.Thread(() =>
            {
                try
                {
                    var watch = System.Diagnostics.Stopwatch.StartNew();
                    var ix = Core.Images.ImageIndex.Build(folder);
                    Images = ix;
                    Plugin.Log.LogInfo($"Pictures: {ix.Crests.Count + ix.CrestsByName.Count} club crests, {ix.CompLogos.Count + ix.CompLogosByName.Count} competition logos, {ix.DroppedFaces.Count} FaceDrop pictures, {ix.FaceFolders.Count} facepack folders ({ix.MappedFaces.Count} mapped faces) in {folder} — {watch.ElapsedMilliseconds} ms");
                }
                catch (Exception e) { Plugin.Log.LogWarning($"Pictures: {folder} couldn't be read: {e.Message}"); }
            }) { IsBackground = true, Name = "FMMatchData pictures" }.Start();
        }

        /// <summary>A player's picture by FM id — for a list that isn't the Tracker's page (the head-to-head panel).</summary>
        public static string? FaceFile(long? fmId) => fmId is long id ? Images.Face(id) : null;

        /// <summary>The crest file of a club by the name the web app keeps it under (its learnt / known FM id first), or null.</summary>
        public static string? CrestFile(string club) => Images.Crest(club, IdOf(club));

        /// <summary>What a row of the Tracker shows beside its text: a club's crest and colour, or a player's face.</summary>
        public readonly struct RowVisual
        {
            public readonly string? Crest, Color, Face;
            public RowVisual(string? crest, string? color, string? face) { Crest = crest; Color = color; Face = face; }
            public bool Any => Crest != null || Color != null || Face != null;
        }

        /// <summary>The save the Tracker window shows — a player's face is looked up in it (Core.FaceIds).</summary>
        private static string? _shownSave;

        /// <summary>The FM person id of a player by the name the shown save keeps him under.</summary>
        public static long? FmIdOf(string name) { lock (Gate) return FaceIds.Of(History, _shownSave, name); }

        private static readonly HashSet<string> NoFaceLogged = new();

        /// <summary>The picture + colour for what a row opens ("club:…", "match:…", "player:…") or a named club.</summary>
        public static RowVisual Visual(string? open, string? club = null)
        {
            if (club == null && open != null)
            {
                if (open.StartsWith("club:")) club = open.Substring(5);
                else if (open.StartsWith("match:"))
                {
                    var id = open.Substring(6);
                    lock (Gate) club = History.Matches.FirstOrDefault(m => m.Id == id)?.Opponent;
                }
                else if (open.StartsWith("player:"))
                {
                    var player = open.Substring(7);
                    var fmId = FmIdOf(player);
                    var face = fmId is long fm ? Images.Face(fm) : null;
                    // Why a player has no picture, once per player — the log answers it without guessing.
                    if (face == null && Images.FaceFolders.Count + Images.MappedFaces.Count > 0 && NoFaceLogged.Add(player))
                        Plugin.Log.LogInfo(fmId == null
                            ? $"Pictures: no face for \"{player}\" — his FM id isn't known in this save (not in the squad read, a match or a profile under that name)"
                            : $"Pictures: no face for \"{player}\" — FM id {fmId}: no picture file for that id; open his profile in FM once and FM's own picture is kept");
                    return new RowVisual(null, null, face);
                }
                else if (open.StartsWith("allplayer:"))
                {
                    // Across every save: his face only when the name is one person everywhere.
                    long? id;
                    lock (Gate) id = FaceIds.Of(History, null, open.Substring(10));
                    return new RowVisual(null, null, id is long fm ? Images.Face(fm) : null);
                }
            }
            if (string.IsNullOrEmpty(club)) return default;
            return new RowVisual(Images.Crest(club, IdOf(club!)), ClubColors.Of(club), null);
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
                // FM27 doesn't name the club you manage on most screens: the last one known stands in.
                if (club.Length == 0) club = CurrentClub.Length > 0 ? CurrentClub : ClubOfId(CurrentClubId) ?? History.Clubs.GetValueOrDefault(GameVersion, "");
                // Still unknown, and this FM version has exactly one open save: that's the one (a career just started).
                if (club.Length == 0)
                {
                    var open = History.Saves.Where(x => !x.Closed && x.GameVersion == GameVersion && x.Club.Length > 0).ToList();
                    if (open.Count == 1) club = open[0].Club;
                }
                if (club.Length > 0 && History.Clubs.GetValueOrDefault(GameVersion) != club) History.Clubs[GameVersion] = club;
                if (club.Length > 0 && CurrentClubId > 0) LearnClub(club, CurrentClubId);
                // A save started by hand in the Tracker is the one being played, until it's closed.
                var pinned = History.Playing.TryGetValue(GameVersion, out var pk) ? History.Saves.FirstOrDefault(x => x.Key == pk && !x.Closed) : null;
                if (pinned != null && (club.Length == 0 || ClubKey.Same(pinned.Club, club))) s = pinned;
                else if (SaveOverride.Length > 0)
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
            // Serialized under the lock, written outside it (unless the caller holds it) — through the
            // one HistoryFile, so this and the sync's write can't put an older history over a newer.
            var file = _file ??= new Core.Sync.HistoryFile(HistoryPath);
            Core.Sync.HistorySnapshot snapshot;
            try { lock (Gate) snapshot = file.Capture(History); }
            catch (Exception e) { Plugin.Log.LogError("history.json couldn't be written: " + e.Message); return; }
            try { file.Write(snapshot); }
            catch (Exception e) { Plugin.Log.LogError("history.json couldn't be written: " + e.Message); }
        }

        /// <summary>A match recorded at the final whistle, filed under its save; false when already stored.</summary>
        /// <summary>The club you manage, as FM's tree names it (the Tracker window reads it twice a second).</summary>
        public static volatile string CurrentClub = "";

        /// <summary>FM's id of the club you manage (Human/Team/UniqueId — bound at the root of FM27's trees, unlike its name).</summary>
        public static long CurrentClubId;

        private static string? ClubOfId(long id)
        {
            if (id <= 0) return null;
            var key = History.ClubIds.FirstOrDefault(kv => kv.Value == id).Key;
            if (key == null) return null;
            return History.Saves.Select(x => x.Club).FirstOrDefault(c => c.Length > 0 && ClubKey.Of(c) == key);
        }

        /// <summary>Remembers a club's FM id (ours, the next opponent's) — it finds the crest in a logo pack named by id.</summary>
        public static void LearnClub(string club, long id) => LearnClubNamed(club, id);

        /// <summary>
        /// A club FM named together with its id (its club page): kept, and the id taken away from any
        /// other name it was paired with by inference. True when it is news.
        /// </summary>
        public static bool LearnClubNamed(string club, long id)
        {
            club = FMMatchData.Core.Screens.Bindings.PlainName(club);
            var key = ClubKey.Of(club);
            if (key.Length == 0 || id <= 0) return false;
            lock (Gate)
            {
                if (History.ClubIds.TryGetValue(key, out var had) && had == id) return false;
                foreach (var other in History.ClubIds.Where(kv => kv.Value == id && kv.Key != key).Select(kv => kv.Key).ToList()) History.ClubIds.Remove(other);
                History.ClubIds[key] = id;
            }
            _clubIdsDirty = true;
            return true;
        }

        /// <summary>The next opponent's id, paired with the save's next fixture (Core.ClubIdLearning). The club learnt, or null.</summary>
        public static string? LearnNextOpponent(long id, string club, string? today)
        {
            lock (Gate)
            {
                var save = SaveFor(club, today, create: false);
                if (save == null) return null;
                var name = ClubIdLearning.NextOpponent(History, save.Key, id, today);
                if (name == null) return null;
                History.ClubIds[ClubKey.Of(name)] = id;
                _clubIdsDirty = true;
                return name;
            }
        }

        /// <summary>The in-game date of the last screen read — what Data → Activity files an entry under.</summary>
        public static volatile string? LastGameDay;

        /// <summary>Notes something the plugin saved (Data → Activity); written out with the next flush.</summary>
        public static void NoteActivity(string title, string? detail, string tone, string how)
        {
            lock (Gate) Activity.Add(History, _lastSaveKey.Length > 0 ? _lastSaveKey : null, title, detail, tone, how, LastGameDay, DateTime.UtcNow);
            _clubIdsDirty = true;
        }

        private static volatile bool _clubIdsDirty;

        /// <summary>Saves newly learnt club ids (called now and then from the game thread, never per frame).</summary>
        /// <summary>Stored fee texts written again in the game's currency (after the rate is known).</summary>
        public static void RefreshFees()
        {
            lock (Gate)
            {
                if (History == null || !Core.Squads.RefreshFeeTexts(History, GameVersion)) return;
                Persist();
                Plugin.Log.LogInfo("Transfers: stored fees written again as FM shows them");
            }
        }

        public static void FlushLearnt()
        {
            if (!_clubIdsDirty) return;
            _clubIdsDirty = false;
            Persist();
            Plugin.Log.LogInfo("Crests: clubs FM named — " + KnownRowsAndIds());
        }

        /// <summary>Remembers a team's database row, as its link in FM's tree carries it (a league-table row, the next opponent).</summary>
        public static void LearnClubRow(string club, int? row)
        {
            club = FMMatchData.Core.Screens.Bindings.PlainName(club);
            var key = ClubKey.Of(club);
            if (key.Length == 0 || row is not int r || r <= 0) return;
            lock (Gate)
            {
                var k = $"{GameVersion}|{key}";
                if (History.ClubRows.TryGetValue(k, out var had) && had == r) return;
                History.ClubRows[k] = r;
            }
            _clubIdsDirty = true;
        }

        /// <summary>
        /// FM's id of a club — only when FM named it (ours, an opponent's). 0.14.1 also worked ids out
        /// from database rows (ClubIdGuess); in the user's game that drew other clubs' crests, so a club
        /// FM hasn't named has no crest until it does.
        /// </summary>
        private static long? IdOf(string club)
        {
            lock (Gate)
            {
                var key = ClubKey.Of(club);
                if (History.ClubIds.TryGetValue(key, out var id)) return id;
                // 0.41.0: the save's row → id table, for any club whose row a screen's link gave.
                if (History.ClubRows.TryGetValue($"{GameVersion}|{key}", out var row)
                    && History.ClubRowIds.TryGetValue($"{GameVersion}|{row}", out var byRow)) return byRow;
                // 0.42.0: a club no screen linked, by the name the save gives its row.
                if (SaveNameRows().TryGetValue(key, out var named)
                    && History.ClubRowIds.TryGetValue($"{GameVersion}|{named}", out var byName)) return byName;
                return KnownClubIds.Of(club);
            }
        }

        private static Dictionary<string, int>? _saveNameRows;

        /// <summary>ClubKey of a save-given name → its row (0.42.0); a name two rows share is left out. Call under Gate.</summary>
        private static Dictionary<string, int> SaveNameRows()
        {
            if (_saveNameRows != null) return _saveNameRows;
            var map = new Dictionary<string, int>();
            var twice = new HashSet<string>();
            var prefix = GameVersion + "|";
            foreach (var kv in History.ClubRowNames)
            {
                if (!kv.Key.StartsWith(prefix, StringComparison.Ordinal)
                    || !int.TryParse(kv.Key.Substring(prefix.Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out var row)) continue;
                var k = ClubKey.Of(kv.Value);
                if (k.Length == 0) continue;
                if (map.TryGetValue(k, out var had) && had != row) twice.Add(k); else map[k] = row;
            }
            foreach (var k in twice) map.Remove(k);
            return _saveNameRows = map;
        }

        /// <summary>Keeps the save's row → FM id table (0.41.0) and row → name table (0.42.0) for this FM version.</summary>
        private static void ApplySaveClubIds(Core.Save.SaveReadResult r)
        {
            if (r.ClubIds.Count == 0) { Plugin.Log.LogInfo("[save] club ids from the save: none found"); return; }
            int added = 0, named = 0, names = 0;
            lock (Gate)
            {
                foreach (var (row, name) in r.ClubNames)
                {
                    var k = $"{GameVersion}|{row}";
                    if (History.ClubRowNames.TryGetValue(k, out var had) && had == name) continue;
                    History.ClubRowNames[k] = name;
                    names++;
                }
                if (names > 0) _saveNameRows = null;
                foreach (var (row, id) in r.ClubIds)
                {
                    var k = $"{GameVersion}|{row}";
                    if (History.ClubRowIds.TryGetValue(k, out var had) && had == id) continue;
                    History.ClubRowIds[k] = id;
                    added++;
                }
                var prefix = GameVersion + "|";
                named = History.ClubRows.Count(kv => kv.Key.StartsWith(prefix, StringComparison.Ordinal) && History.ClubRowIds.ContainsKey(prefix + kv.Value));
            }
            if (added > 0 || names > 0) _clubIdsDirty = true;
            Plugin.Log.LogInfo($"[save] club ids from the save: {r.ClubIds.Count} clubs ({added} new), {r.ClubNames.Count} named ({names} new) — {named} of the clubs seen on screens now have their id (crest)");
        }

        /// <summary>The clubs whose database row AND id are both known, for the log: what the two have to do with each other.</summary>
        public static string KnownRowsAndIds()
        {
            lock (Gate)
            {
                var prefix = GameVersion + "|";
                return string.Join(", ", History.ClubRows.Where(kv => kv.Key.StartsWith(prefix, StringComparison.Ordinal) && History.ClubIds.ContainsKey(kv.Key.Substring(prefix.Length)))
                    .OrderBy(kv => kv.Value).Select(kv => $"{kv.Key.Substring(prefix.Length)} row {kv.Value} = id {History.ClubIds[kv.Key.Substring(prefix.Length)]}"));
            }
        }

        /// <summary>The club you manage: as FM's tree names it, else the last one known for this FM version (kept in the history).</summary>
        public static string KnownClub
        {
            get { if (CurrentClub.Length > 0) return CurrentClub; lock (Gate) return History.Clubs.GetValueOrDefault(GameVersion, ""); }
        }

        /// <summary>
        /// A match from the final whistle: "added", "exists", or "foreign: …" when it isn't the club
        /// you manage (FM27 runs other clubs' matches through the engine, and the recorder hears
        /// their whistle — DataFixes.Foreign, the app's foreignMatchCheck). Names merged earlier
        /// are applied first.
        /// </summary>
        public static string Record(StoredMatch m)
        {
            var current = CurrentClub;
            // Neither side is the club you manage (checked on both, so a name FM spells two ways never rejects your own match).
            if (current.Length > 0 && m.Club.Length > 0 && !ClubKey.Same(current, m.Club) && !ClubKey.Same(current, m.Opponent))
                return $"foreign: neither {m.Club} nor {m.Opponent} is {current}";
            lock (Gate)
            {
                var known = SaveFor(m.Club, m.Date, create: false);
                if (known != null && DataFixes.Foreign(History, known.Key, m))
                    return "foreign: hardly any of its players play for you";
                var save = known ?? SaveFor(m.Club, m.Date, create: true);
                m.SaveKey = save?.Key ?? "";
                DataFixes.ApplyAliases(History, m);
                if (!Store.Add(History, m)) return "exists";
            }
            Persist();
            return "added";
        }

        // ── Reading the save (Core/Save, 0.28.0 — phase A: read and compare, nothing written) ──────

        /// <summary>FM's games folder (Documents\Sports Interactive\Football Manager NN\games), or [Save] Folder.</summary>
        public static string SavesFolder = "";
        private static volatile bool _saveReading;
        public static bool SaveReading => _saveReading;

        /// <summary>The club's row in FM's database (learnt from its links), or null.</summary>
        public static int? ClubRowOf(string club)
        {
            lock (Gate) return History.ClubRows.TryGetValue($"{GameVersion}|{ClubKey.Of(club)}", out var r) ? r : null;
        }

        /// <summary>The name a database row goes by in this history: a stored match's opponent, a table's or a fixture's club.</summary>
        private static Func<int, string?> RowNames()
        {
            Dictionary<int, string> byRow;
            lock (Gate)
            {
                var prefix = GameVersion + "|";
                var keyToRow = History.ClubRows.Where(kv => kv.Key.StartsWith(prefix, StringComparison.Ordinal))
                    .ToDictionary(kv => kv.Key.Substring(prefix.Length), kv => kv.Value);
                var names = History.Matches.Select(m => m.Opponent)
                    .Concat(History.Tables.SelectMany(t => t.Rows.Select(r => r.Team)))
                    .Concat(History.Fixtures.Select(f => f.Opponent))
                    .Concat(History.Brackets.SelectMany(b => b.Ties.SelectMany(t => new[] { t.HomeTeam, t.AwayTeam ?? "" })))
                    .Append(KnownClub)
                    .Where(n => !string.IsNullOrEmpty(n));
                byRow = new Dictionary<int, string>();
                foreach (var n in names)
                    if (keyToRow.TryGetValue(ClubKey.Of(n), out var row) && !byRow.ContainsKey(row)) byRow[row] = n;
                // 0.42.0: the names the save gave, for every club the history has no name of its own for.
                foreach (var kv in History.ClubRowNames)
                    if (kv.Key.StartsWith(prefix, StringComparison.Ordinal)
                        && int.TryParse(kv.Key.Substring(prefix.Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out var row)
                        && !byRow.ContainsKey(row)) byRow[row] = kv.Value;
            }
            return row => byRow.TryGetValue(row, out var n) ? n : null;
        }

        /// <summary>The Tracker's "Read the save now": the newest save in FM's games folder, read in the background.</summary>
        public static Core.Tracker.ActionResult ReadSaveNow(string club, string? today, bool auto = false)
        {
            if (_saveReading) return new Core.Tracker.ActionResult { Message = "Already reading the save…", Tone = "muted" };
            if (HeadToHead.MatchRunning) return new Core.Tracker.ActionResult { Message = "Not during a match — after it", Tone = "muted" };
            SaveInfo? save;
            lock (Gate) save = SaveFor(club, today, create: false);
            if (club.Length == 0) club = save?.Club ?? CurrentClub;
            var row = ClubRowOf(club);
            if (row == null)
                return new Core.Tracker.ActionResult { Message = $"{(club.Length > 0 ? club : "Your club")}'s place in FM's database isn't known yet — open the league table in FM once, then try again", Tone = "neg" };
            var path = Core.Save.SaveReader.NewestSave(SavesFolder);
            if (path == null) return new Core.Tracker.ActionResult { Message = $"No save found in {SavesFolder}", Tone = "neg" };
            var since = Core.Save.SaveReader.SeasonStart(today ?? LastGameDay ?? DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
            var names = RowNames();
            _saveReading = true;
            var file = Path.GetFileName(path);
            new System.Threading.Thread(() =>
            {
                try
                {
                    var r = Core.Save.SaveReader.Read(path, row.Value, since, names, today: today);
                    var saveNames = names;
                    names = x => saveNames(x) ?? (r.ClubNames.TryGetValue(x, out var nm) ? nm : null);
                    if (r.Ok && save != null)
                    {
                        // "club #35317": a club the history couldn't name, whose match is stored that
                        // day — it takes the stored name, remembered for later reads (0.29.3).
                        List<StoredMatch> stored;
                        lock (Gate) stored = History.Matches.Where(m => m.SaveKey == save.Key).ToList();
                        foreach (var (clubRow, name) in Core.Save.SaveCompare.NameFromStored(r.Matches, stored))
                        {
                            LearnClubRow(name, clubRow);
                            Plugin.Log.LogInfo($"[save] club row {clubRow} is {name} (its match of the day is stored)");
                        }
                        Plugin.Log.LogInfo("[save] opposing managers from the save: " + Core.Save.SaveManagers.Check(r.Matches, stored));
                    }
                    Core.Save.SaveReader.Last = r;
                    Core.Save.SaveReader.LastSaveKey = save?.Key;
                    if (r.Ok) ApplySaveClubIds(r);
                    if (r.Ok && save != null) ApplySaveLeague(r.League, save, club, today);
                    if (r.Ok && save != null) ApplySaveInjuries(r, save, today);
                    if (r.Ok && save != null) NoteSaveSquad(r, save, today);
                    if (r.Ok && save != null) ApplySaveDetails(r, save);
                    if (r.Ok && save != null) ApplySaveSchedule(r, save);
                    if (r.Ok && save != null) NoteSavePeople(r, save, today);
                    if (r.Ok && save != null) ApplySaveCups(r, save, club, today, names);
                    if (r.Ok && save != null) ApplySaveScorers(r, save, today, names);
                    if (r.Ok)
                    {
                        Plugin.Log.LogInfo($"[save] {file}: {r.Matches.Count} matches of {club} since {since} read in {r.Millis} ms — {r.Matches.Count(m => m.Stats != null)} with team numbers, {r.Matches.Count(m => m.Players.Count > 0)} with line-ups");
                        foreach (var m in r.Matches.Where(m => m.Problems.Count > 0))
                            Plugin.Log.LogWarning($"[save]   {m.Date} vs {m.Opponent}: {string.Join("; ", m.Problems)}");
                        if (!auto) Toasts.Show("The save is read", $"{r.Matches.Count} matches — Data → From the save", "pos");
                        else
                        {
                            // Read by itself (0.31.0): filled in at once, the same as the button.
                            var f = FillFromSave(club, today, auto: true);
                            Core.Save.SaveReader.AutoNote = $"{DateTime.Now:HH:mm} — {file}: {f.Message}";
                        }
                    }
                    else
                    {
                        Plugin.Log.LogWarning($"[save] {file} couldn't be read: {r.Error}");
                        if (!auto) Toasts.Show("The save couldn't be read", r.Error ?? "", "neg");
                        else Core.Save.SaveReader.AutoNote = $"{DateTime.Now:HH:mm} — {file} couldn't be read: {r.Error}";
                    }
                }
                catch (Exception e) { Plugin.Log.LogWarning("[save] reading failed: " + e); }
                finally { _saveReading = false; TrackerWindow.Redraw(); }
            }) { IsBackground = true, Name = "FMMatchData save reader", Priority = System.Threading.ThreadPriority.BelowNormal }.Start();
            return new Core.Tracker.ActionResult { Message = $"Reading {file} — about a minute", Tone = "muted" };
        }

        /// <summary>
        /// The Tracker's "Fill in from the save" (0.29.0, phase B): the last read's matches written into
        /// the history fill-only (Core/Save/SaveFill) and handed to FMTrackerBridge for the app.
        /// </summary>
        public static Core.Tracker.ActionResult FillFromSave(string club, string? today, bool auto = false)
        {
            var read = Core.Save.SaveReader.Last;
            if (read == null || !read.Ok) return new Core.Tracker.ActionResult { Message = "Read the save first", Tone = "muted" };
            if (HeadToHead.MatchRunning) return new Core.Tracker.ActionResult { Message = "Not during a match — after it", Tone = "muted" };
            List<Core.Save.SaveFillResult> results;
            List<(string Key, Dictionary<string, object?> Wire)> forApp;
            bool handed;
            lock (Gate)
            {
                var save = SaveFor(club, today, create: false);
                if (save == null || save.Key != Core.Save.SaveReader.LastSaveKey)
                    return new Core.Tracker.ActionResult { Message = "The read is of another save — read it again", Tone = "neg" };
                (results, forApp) = Core.Save.SaveFill.Run(History, save.Key, save.Club.Length > 0 ? save.Club : club, read);
                foreach (var r in results) DataFixes.ApplyAliases(History, r.Match);
                if (results.Count > 0) ManagerFill.Apply(History);
                handed = AppHandoff.PublishSaveMatches(forApp);
                if (handed) Core.Save.SaveFill.MarkSent(History, forApp.Select(x => x.Key));
            }
            int created = results.Count(r => r.Created), filled = results.Count(r => !r.Created);
            if (results.Count > 0 || (handed && forApp.Count > 0)) Persist();
            foreach (var r in results)
                Plugin.Log.LogInfo($"[save] {(r.Created ? "added" : "filled")} {Line(r.Match)}{(r.Created ? "" : ": " + string.Join(", ", r.Filled))}");
            var app = forApp.Count == 0 ? "" : handed ? $"; {forApp.Count} handed to FMTrackerBridge for the app" : "; nothing handed over for the app (FMTrackerBridge 0.13.0+ isn't here)";
            Plugin.Log.LogInfo($"[save] filled from the save: {created} added, {filled} completed{app}");
            if (results.Count == 0)
                return new Core.Tracker.ActionResult { Message = "Nothing to fill — the history already has what the save holds" + app, Tone = "muted" };
            var detail = string.Join(" · ", new[] { created > 0 ? $"{created} added" : null, filled > 0 ? $"{filled} completed" : null }.Where(x => x != null));
            NoteActivity(auto ? "Filled from the save by itself" : "Filled from the save", detail + app, "pos", auto ? "auto" : "save");
            Toasts.Show("Filled from the save", detail, "pos");
            return new Core.Tracker.ActionResult { Message = $"Filled from the save: {detail}{app}", Tone = "pos", Changed = true };
        }

        /// <summary>
        /// The two-way sync with the app (0.30.0): the app's history, as FMTrackerBridge fetched it, compared
        /// with ours (Core/Sync/AppSync) — what the app has and we lack is kept (fill-only), what we have and
        /// the app lacks is handed to the Bridge for /api/plugin/matches. Run by AppSyncRunner, off the game thread.
        /// </summary>
        public static void SyncWithApp(string json)
        {
            var o = Coordinator.Sync(json);
            if (!o.Read)
            {
                if (o.ReadError != null) Plugin.Log.LogWarning("[sync] the app's history couldn't be read: " + o.ReadError);
                return;
            }
            var rep = o.Report;
            Plugin.Log.LogInfo("[sync] " + Core.Sync.SyncText.LogLine(o));
            foreach (var l in rep.FromApp) Plugin.Log.LogInfo($"[sync]   from the app: {l.Date} vs {l.Opponent} {l.Score} — {l.What}");
            if (o.Matches.Handed) foreach (var l in o.Matches.Lines) Plugin.Log.LogInfo("[sync]   handed to FMTrackerBridge: " + l);
            if (o.Fixes.Handed) foreach (var l in o.Fixes.Lines) Plugin.Log.LogInfo("[sync]   fix handed to FMTrackerBridge: " + l);
            if (o.Local == Core.Sync.LocalSave.Failed)
                Plugin.Log.LogError("[sync] history.json couldn't be written — what this sync changed is only in memory until a later write works: " + o.SaveError);
            var parts = Core.Sync.SyncText.Parts(o);
            if (parts.Count > 0)
                NoteActivity("Synced with the app", string.Join(" · ", parts) + (o.Local == Core.Sync.LocalSave.Failed ? " — not saved on this PC" : ""), o.Local == Core.Sync.LocalSave.Failed ? "neg" : "pos", "sync");
            if (Core.Sync.SyncText.Toast(o) is { } t) Toasts.Show(t.Title, t.Detail, t.Tone);
            TrackerWindow.Redraw();
        }

        /// <summary>Data → Sync with the app → "Sync now": the Bridge fetches at once.</summary>
        public static Core.Tracker.ActionResult SyncNow()
        {
            if (!AppHandoff.BridgeHere()) return new Core.Tracker.ActionResult { Message = "FMTrackerBridge 0.14.0+ isn't here — it fetches the app's history", Tone = "neg" };
            if (HeadToHead.MatchRunning) return new Core.Tracker.ActionResult { Message = "Not during a match — after it", Tone = "muted" };
            lock (Gate) History.AppSync.RequestedAt = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture);
            AppHandoff.AskSyncNow();
            Plugin.Log.LogInfo("[sync] Sync now pressed — asking FMTrackerBridge for the app's history");
            return new Core.Tracker.ActionResult { Message = "Syncing with the app — a few seconds", Tone = "muted", Changed = true };
        }

        /// <summary>A Tracker button (edit, delete, merge, Hall of Fame …) on the save FM is playing; saved when it changed something.</summary>
        public static Core.Tracker.ActionResult RunAction(string club, string? today, string action, IDictionary<string, string> fields)
        {
            Core.Tracker.ActionResult r;
            if (action == "savefile.read") return ReadSaveNow(club, today);
            if (action == "savefile.fill") return FillFromSave(club, today);
            if (action == "appsync.now") return SyncNow();
            if (action == "appsync.refresh") return new Core.Tracker.ActionResult { Message = "", Changed = true };
            lock (Gate)
            {
                var save = SaveFor(club, today, create: false);
                if (club.Length == 0) club = save?.Club ?? "";
                fields = new Dictionary<string, string>(fields) { ["gameVersion"] = GameVersion };
                if (today != null && !fields.ContainsKey("today")) fields["today"] = today;
                r = Core.Tracker.TrackerActions.Run(History, save?.Key ?? "", club, action, fields);
            }
            if (r.Changed) Persist();
            if ((action.StartsWith("save.new") || action.StartsWith("save.play")) && r.Changed && History.Clubs.TryGetValue(GameVersion, out var started)) CurrentClub = started;
            Plugin.Log.LogInfo($"[tracker] {action}: {r.Message}");
            return r;
        }

        /// <summary>The club you manage in FM's tree, else every club this FM version has saves for.</summary>
        private static IEnumerable<string> Clubs(string club) =>
            club.Length > 0 ? new[] { club } : History.Saves.Where(x => x.GameVersion == GameVersion).Select(x => x.Club).Where(c => c.Length > 0).Distinct();

        private static List<StoredMatch> MatchesOf(SaveInfo? save, string club) =>
            save != null ? History.Matches.Where(m => m.SaveKey == save.Key).ToList()
                : History.Matches.Where(m => ClubKey.Same(m.Club, club)).ToList();

        private static string Line(StoredMatch m) => $"{m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}{(m.Date != null ? $" ({m.Date})" : "")}";

        /// <summary>
        /// A Full-Time Report (or its Advanced Stats tab) folded into its match — the one just
        /// recorded, or an old one — fill-only; a match the history lacks is added when the
        /// report's goals add up.
        /// </summary>
        public static ScreenResult ApplyReport(MatchReport report, string club, string? today)
        {
            StoredMatch? m;
            string? side = null, ourClub = null;
            int added;
            bool created = false;
            lock (Gate)
            {
                foreach (var c in Clubs(club))
                {
                    side = MatchMerge.OurSide(report, c);
                    if (side != null) { ourClub = c; break; }
                }
                if (side == null || ourClub == null)
                    return new ScreenResult { Log = $"a report of {report.HomeTeam ?? "?"} v {report.AwayTeam ?? "?"} — not your club's match, nothing stored" };
                var save = SaveFor(ourClub, today, create: false);
                m = MatchMerge.FindForReport(MatchesOf(save, ourClub), report, side);
                if (m != null) { added = MatchMerge.ApplyReport(m, report, side); DataFixes.ApplyAliases(History, m); }
                else
                {
                    m = MatchMerge.FromReport(report, side, ourClub);
                    if (m == null)
                        return new ScreenResult
                        {
                            Log = $"report of {report.HomeTeam} {report.HomeGoals}-{report.AwayGoals} {report.AwayTeam} ({report.Date ?? "no date"}): not in the history, and its goal list doesn't add up — not added"
                                + (report.HomeGoals == null && report.ResultText != null ? $" (FM's result \"{report.ResultText}\" gave no score)" : ""),
                            Toast = "Match not in the history",
                            Detail = "Its report doesn't list every goal, so it wasn't added",
                            Tone = "muted",
                        };
                    save ??= SaveFor(ourClub, today ?? report.Date, create: true);
                    m.SaveKey = save?.Key ?? "";
                    DataFixes.ApplyAliases(History, m);
                    created = Store.Add(History, m);
                    added = created ? 1 : 0;
                }
            }
            if (added > 0) Persist();
            if (created)
                return new ScreenResult { Log = $"added from its report: {Line(m)}", Toast = "Match added from its report", Detail = Line(m) };
            return added > 0
                ? new ScreenResult { Log = $"report → {Line(m)}: {added} values added", Toast = "Match report saved", Detail = $"{Line(m)} · {added} new values" }
                : new ScreenResult { Log = $"report → {Line(m)}: nothing new", Toast = "Already saved", Detail = Line(m), Tone = "muted" };
        }

        /// <summary>FM27's Player Stats screen folded into the match it belongs to (found by the ratings).</summary>
        public static ScreenResult ApplyPlayerStats(PlayerStatsScreen screen, string club, string? today)
        {
            StoredMatch? m = null;
            int added = 0;
            lock (Gate)
            {
                foreach (var c in Clubs(club))
                {
                    var pool = MatchesOf(SaveFor(c, today, create: false), c);
                    var id = PlayerStatsParser.PickMatch(screen, MatchMerge.StatsRows(pool));
                    if (id == null) continue;
                    m = pool.First(x => x.Id == id);
                    added = MatchMerge.ApplyPlayerStats(m, screen);
                    DataFixes.ApplyAliases(History, m);
                    break;
                }
            }
            if (m == null)
                return new ScreenResult
                {
                    Log = $"Player Stats screen ({screen.Players.Count} players): no stored match has these ratings — record the match (or read its report) first",
                    Toast = "Which match is this?",
                    Detail = "No saved match has these ratings — open its Full-Time Report and press the key first",
                    Tone = "muted",
                };
            if (added > 0) Persist();
            return added > 0
                ? new ScreenResult { Log = $"player stats → {Line(m)}: {added} values added", Toast = "Player stats saved", Detail = $"{Line(m)} · {added} new values" }
                : new ScreenResult { Log = $"player stats → {Line(m)}: nothing new", Toast = "Already saved", Detail = Line(m), Tone = "muted" };
        }

        /// <summary>Our league's table worked out from the save (0.35.0), stored like a table read on
        /// screen — only when every club is named and our own row equals our stored league record.</summary>
        private static void ApplySaveLeague(Core.Save.SaveLeagueTable? t, SaveInfo save, string club, string? today)
        {
            if (t == null) return;
            if (t.Problem != null && t.Rows.Count == 0) { Note(t.Problem); return; }
            if (t.Unnamed.Count > 0) { Note($"{t.Unnamed.Count} club(s) not named yet (rows {string.Join(", ", t.Unnamed.Take(6))}) — open the {t.Competition} table in FM once"); return; }
            var season = Store.SeasonOf(today);
            var app = Competitions.Normalize(t.Competition);
            StandingsResult res;
            lock (Gate)
            {
                var ours = History.Matches.Where(m => m.SaveKey == save.Key && Store.SeasonOf(m.Date) == season && Competitions.Normalize(m.Competition ?? "") == app).ToList();
                var wrong = Core.Save.SaveLeague.Check(t, club.Length > 0 ? club : save.Club, ours);
                if (wrong != null) { Note($"not stored — {wrong}"); return; }
                res = Standings.ApplyTable(History, save.Key, club.Length > 0 ? club : save.Club, season,
                    new LeagueTable { Competition = t.Competition, Rows = t.Rows }, today);
            }
            var toApp = res.Status is "done" or "unchanged" ? AppHandoff.PublishSaveTable(t.Competition, today, t.Rows) : false;
            Note($"{t.Games} games, {t.Rows.Count} clubs → {res.Log}{(toApp ? " · handed to FMTrackerBridge for the app" : "")}");
            if (res.Status == "done")
            {
                Persist();
                foreach (var (title, body, tone) in res.Toasts) Toasts.Show(title, body + " · from the save", tone);
                NoteActivity($"{t.Competition} table from the save", $"{t.Games} games · {t.Rows.Count} clubs", "pos", "save");
            }

            void Note(string what)
            {
                Plugin.Log.LogInfo($"[save] league table from the save: {what}");
                Core.Save.SaveReader.LeagueNote = $"{DateTime.Now:HH:mm} — {what}";
            }
        }

        /// <summary>
        /// Who is out injured, from the save (0.36.0): new injuries stored under a placeholder until the
        /// Medical Centre names them, players the save names fit closed — then handed to the app.
        /// </summary>
        private static void ApplySaveInjuries(Core.Save.SaveReadResult r, SaveInfo save, string? today)
        {
            if (r.Injuries == null) { Plugin.Log.LogInfo("[save] injuries from the save: no injury list read"); return; }
            StandingsResult res;
            lock (Gate) res = Injuries.ApplySave(History, save.Key, r.Injuries, r.InjuryKnown, today);
            var toApp = AppHandoff.PublishSaveInjuries(today, r.Injuries, r.InjuryKnown);
            Plugin.Log.LogInfo($"[save] injuries from the save: {r.Injuries.Count} of ours out ({string.Join(", ", r.Injuries.Select(i => $"{i.Name} since {i.Since ?? "?"}, back {i.BackFrom}"))}) → {res.Log}{(toApp ? " · handed to FMTrackerBridge for the app" : "")}");
            if (res.Status != "done") return;
            Persist();
            foreach (var (title, body, tone) in res.Toasts) Toasts.Show(title, body + " · from the save", tone);
            NoteActivity("Injuries from the save", res.Log, "neg", "save");
        }

        /// <summary>
        /// Players' details from the save (0.37.4): birth date, full name, nation — fill-only into the
        /// profiles, then handed to the app (every player read, so the app fills what IT lacks).
        /// </summary>
        private static void NoteSavePeople(Core.Save.SaveReadResult r, SaveInfo save, string? today)
        {
            var people = r.Squad?.Details.Values.ToList();
            if (people == null || people.Count == 0) { Plugin.Log.LogInfo("[save] players' details from the save: none read"); return; }
            var lineupNames = new Dictionary<int, string>();
            foreach (var m in r.Matches)
                foreach (var p in m.Players)
                    if (p.FmId > 0 && p.Name.Length > 0 && !lineupNames.ContainsKey(p.FmId)) lineupNames[p.FmId] = p.Name;
            (StandingsResult Result, List<PlayerProfile> Changed) fill;
            Dictionary<int, string> nations;
            lock (Gate)
            {
                fill = Core.Save.SavePeople.Fill(History, save.Key, people, lineupNames);
                nations = Core.Save.SavePeople.NationNames(History, people);
            }
            var toApp = AppHandoff.PublishSavePlayers(people, nations);
            Plugin.Log.LogInfo("[save] players' details from the save → " + fill.Result.Log + (toApp ? " · handed to FMTrackerBridge for the app" : ""));
            var withContract = people.Where(p => p.Contract != null).ToList();
            var contractsToApp = AppHandoff.PublishSaveContracts(people, today);
            Plugin.Log.LogInfo($"[save] contracts from the save: {withContract.Count} of {people.Count} players"
                + (withContract.Count > 0 ? " (" + string.Join("; ", withContract.Take(4).Select(p => $"{lineupNames.GetValueOrDefault(p.FmId, p.FmId.ToString())}: {p.Contract!.Start}–{p.Contract.End}, £{p.Contract.WeeklyPounds}/wk")) + ")" : "")
                + (contractsToApp ? " · handed to FMTrackerBridge for the app" : ""));
            if (fill.Result.Status != "done") return;
            Persist();
            foreach (var (title, body, tone) in fill.Result.Toasts) Toasts.Show(title, body, tone);
            NoteActivity("Players' details from the save", fill.Result.Log, "pos", "save");
        }

        /// <summary>
        /// The next matches from the save (0.37.3): stored as a schedule read (Fixtures.Apply — the
        /// window it names is replaced, a new next match pops up), then handed to the app.
        /// </summary>
        private static void ApplySaveSchedule(Core.Save.SaveReadResult r, SaveInfo save)
        {
            if (r.Upcoming == null) { Plugin.Log.LogInfo("[save] next matches from the save: none" + (r.UpcomingNote.Length > 0 ? $" ({r.UpcomingNote})" : "")); return; }
            StandingsResult res;
            lock (Gate)
            {
                Core.Save.SaveSchedule.KeepStored(r.Upcoming, History.Fixtures.Where(f => f.SaveKey == save.Key));
                res = Fixtures.Apply(History, save.Key, r.Upcoming);
            }
            var toApp = AppHandoff.PublishSaveSchedule(r.Upcoming);
            Plugin.Log.LogInfo($"[save] next matches from the save: {string.Join(", ", r.Upcoming.Fixtures.Select(f => $"{f.Date} {f.Opponent} ({f.Venue[0]})"))}"
                + (r.UpcomingNote.Length > 0 ? $" — {r.UpcomingNote}" : "") + $" → {res.Log}{(toApp ? " · handed to FMTrackerBridge for the app" : "")}");
            if (res.Status != "done") return;
            Persist();
            foreach (var (title, body, tone) in res.Toasts) Toasts.Show(title, body + " · from the save", tone);
            NoteActivity("Next matches from the save", res.Log, "pos", "save");
        }

        private static string _detailDifferences = "";

        /// <summary>
        /// Our players' birth dates, nations and heights from the save (0.38.0): fill-only into their
        /// profiles, then handed to the app. What differs is listed (log and Activity), never changed.
        /// </summary>
        private static void ApplySaveDetails(Core.Save.SaveReadResult r, SaveInfo save)
        {
            if (r.Details.Count == 0) { Plugin.Log.LogInfo("[save] players' details from the save: none"); return; }
            Core.Save.SaveDetailsResult res;
            List<Dictionary<string, object?>> wire;
            lock (Gate)
            {
                res = Core.Save.SaveDetails.Apply(History, save.Key, r.Details);
                wire = Core.Save.SaveDetails.Wire(History, r.Details);
            }
            var toApp = AppHandoff.PublishSavePlayers(wire);
            var differs = string.Join("; ", res.Differences);
            Plugin.Log.LogInfo($"[save] players' details from the save: {r.Details.Count} players ({r.Squad?.Births.Count ?? 0} birth dates from game_db, checked on {r.Squad?.BirthsChecked ?? 0}) → "
                + $"{res.Filled.Count} filled{(res.Filled.Count > 0 ? " (" + string.Join("; ", res.Filled.Select(f => $"{f.Player}: {string.Join(", ", f.Added)}")) + ")" : "")}"
                + (differs.Length > 0 ? $"; not like here, left alone: {differs}" : "") + (toApp ? " · handed to FMTrackerBridge for the app" : ""));
            if (res.Filled.Count > 0)
            {
                Persist();
                Toasts.Show("Player details", (res.Filled.Count == 1 ? res.Filled[0].Player : $"{res.Filled.Count} players") + " · from the save", "pos");
                NoteActivity("Player details from the save", string.Join("; ", res.Filled.Take(4).Select(f => $"{f.Player}: {string.Join(", ", f.Added)}")) + (res.Filled.Count > 4 ? $" … {res.Filled.Count} players" : ""), "pos", "save");
            }
            // Told once for each new list of differences, not on every save.
            if (differs.Length > 0 && differs != _detailDifferences) NoteActivity("The save says otherwise — nothing changed", differs, "muted", "save");
            _detailDifferences = differs;
        }

        /// <summary>The league's top scorers from the save (0.38.0): stored for the Tables tab and handed to the app.</summary>
        private static void ApplySaveScorers(Core.Save.SaveReadResult r, SaveInfo save, string? today, Func<int, string?> names)
        {
            var sc = r.Scorers;
            if (sc == null || sc.Competition == null || sc.Rows.Count == 0) { Plugin.Log.LogInfo("[save] league top scorers from the save: none read"); return; }
            var unnamedClubs = sc.Rows.Where(x => string.IsNullOrWhiteSpace(names(x.ClubRow))).Select(x => x.ClubRow).Distinct().ToList();
            var rows = sc.Rows.Where(x => !string.IsNullOrWhiteSpace(names(x.ClubRow)))
                .Select(x => new StoredScorer { Name = x.Name, FmId = x.FmId, Club = names(x.ClubRow)!, Goals = x.Goals, Penalties = x.Penalties, Assists = x.Assists }).ToList();
            var season = Store.SeasonOf(today);
            var comp = Competitions.Normalize(sc.Competition);
            bool changed;
            lock (Gate)
            {
                var had = History.LeagueScorers.FirstOrDefault(x => x.SaveKey == save.Key && x.Season == season);
                changed = had == null || System.Text.Json.JsonSerializer.Serialize(had.Rows) != System.Text.Json.JsonSerializer.Serialize(rows);
                if (changed)
                {
                    if (had != null) History.LeagueScorers.Remove(had);
                    History.LeagueScorers.Add(new StoredScorers { SaveKey = save.Key, Season = season, Competition = comp, Date = today, Games = sc.Games, Rows = rows });
                }
            }
            var toApp = AppHandoff.PublishSaveScorers(comp, today, sc.Games, rows);
            var top = rows.FirstOrDefault();
            Plugin.Log.LogInfo($"[save] league top scorers from the save: {sc.Games} games, {sc.Goals} goals, {rows.Count} scorers"
                + (top != null ? $" (top: {top.Name}, {top.Club}, {top.Goals})" : "") + (sc.Unnamed > 0 ? $", {sc.Unnamed} goals with no name" : "")
                + (unnamedClubs.Count > 0 ? $", clubs not named yet: {string.Join(", ", unnamedClubs.Take(6))}" : "")
                + $" → {(changed ? "saved" : "unchanged")}{(toApp ? " · handed to FMTrackerBridge for the app" : "")}");
            if (!changed) return;
            Persist();
            NoteActivity($"{comp} top scorers from the save", top != null ? $"{top.Name} ({top.Club}) {top.Goals}" : "", "pos", "save");
        }

        /// <summary>
        /// The cups from the save (0.38.0): each knockout round and cup group worked out from fix_man's stages
        /// (Core.Save.SaveCups) and our European league phase, stored as a screen read would be — never over a
        /// newer one (Core.Save.SaveCupsStore, 0.39.0) — then handed to the app.
        /// </summary>
        private static void ApplySaveCups(Core.Save.SaveReadResult r, SaveInfo save, string club, string? today, Func<int, string?> names)
        {
            if (r.SeasonFixtures.Count == 0) { Plugin.Log.LogInfo("[save] cups from the save: no fixtures read"); return; }
            var us = club.Length > 0 ? club : save.Club;
            var season = Store.SeasonOf(today);
            List<StoredMatch> ours;
            List<StoredTable> groups;
            lock (Gate)
            {
                ours = History.Matches.Where(m => m.SaveKey == save.Key && !string.IsNullOrEmpty(m.Date) && Store.SeasonOf(m.Date) == season).ToList();
                groups = History.Tables.Where(t => t.SaveKey == save.Key && t.Season == season && t.Group != null).ToList();
            }
            string? CompetitionOn(string day) => ours.FirstOrDefault(m => m.Date == day)?.Competition;
            (int, int)? ScoreOn(string day) => ours.Where(m => m.Date == day).Select(m => ((int, int)?)(m.GoalsFor, m.GoalsAgainst)).FirstOrDefault();
            var cups = Core.Save.SaveCups.Build(r.SeasonFixtures, r.Heads, r.ClubRow, names, CompetitionOn, ScoreOn,
                (comp, teams) =>
                {
                    var app = Competitions.Normalize(comp);
                    return groups.FirstOrDefault(t => t.Competition == app && t.Rows.Count == teams.Count && t.Rows.All(row => teams.Any(n => ClubKey.Same(n, row.Team))))?.Group;
                });
            var saved = new List<string>();
            var toasts = new List<(string, string, string)>();
            var sent = 0;
            lock (Gate)
            {
                foreach (var round in cups.Rounds)
                {
                    var res = Core.Save.SaveCupsStore.Round(History, save.Key, us, season, round);
                    if (res.Status is "done" or "unchanged" && AppHandoff.PublishSaveCup(round, null, today)) sent++;
                    if (res.Status == "done") { saved.Add(res.Log); toasts.AddRange(res.Toasts); }
                    else cups.Notes.Add(res.Log);
                }
                foreach (var g in cups.Groups)
                {
                    var res = Core.Save.SaveCupsStore.Table(History, save.Key, us, season, g, today);
                    if (res.Status is "done" or "unchanged" && AppHandoff.PublishSaveCup(null, g, today)) sent++;
                    if (res.Status == "done") { saved.Add(res.Log); toasts.AddRange(res.Toasts); }
                    else cups.Notes.Add(res.Log);
                }
                foreach (var t in cups.LeaguePhases)
                {
                    var res = Core.Save.SaveCupsStore.Table(History, save.Key, us, season, t, today);
                    if (res.Status is "done" or "unchanged" && AppHandoff.PublishSaveTable(t.Competition!, today, t.Rows)) sent++;
                    if (res.Status == "done") { saved.Add(res.Log); toasts.AddRange(res.Toasts); }
                    else cups.Notes.Add(res.Log);
                }
            }
            Plugin.Log.LogInfo($"[save] cups from the save: {cups.Rounds.Count} knockout round(s), {cups.Groups.Count} group(s), {cups.LeaguePhases.Count} UEFA league phase(s) → {(saved.Count > 0 ? string.Join("; ", saved) : "nothing new")}"
                + (cups.Notes.Count > 0 ? $" — {string.Join("; ", cups.Notes.Take(8))}" : "") + (sent > 0 ? $" · {sent} handed to FMTrackerBridge for the app" : ""));
            if (saved.Count == 0) return;
            Persist();
            foreach (var (title, body, tone) in toasts.Take(3)) Toasts.Show(title, body + " · from the save", tone);
            NoteActivity("Cups from the save", string.Join("; ", saved.Take(4)), "pos", "save");
        }

        /// <summary>
        /// The squad in the save (0.37.0, phase A): compared with the Tracker's in the log, and the bytes
        /// around the club's record written to "save research\club-record.bin" for the transfers research.
        /// </summary>
        private static void NoteSaveSquad(Core.Save.SaveReadResult r, SaveInfo save, string? today)
        {
            if (r.Squad == null) { Plugin.Log.LogInfo("[save] squad from the save: no squad list found"); return; }
            StoredSquad? stored;
            lock (Gate) stored = History.Squads.FirstOrDefault(q => q.SaveKey == save.Key);
            var (added, missing) = Core.Save.SaveSquad.Compare(r.Squad, stored);
            Plugin.Log.LogInfo($"[save] squad from the save: {r.Squad.Players.Count} players ({r.Squad.Known} played this season, {r.Squad.Players.Count(p => p.FmId == 0)} without an FM id) at game_db {r.Squad.Offset} — "
                + $"{added.Count} not in the Tracker's squad ({string.Join(", ", added.Take(12))}), {missing.Count} of the Tracker's not in the save's ({string.Join(", ", missing.Take(12).Select(p => p.Name))})");
            Plugin.Log.LogInfo("[save] squad lists in game_db (offset × players, ours): " + string.Join(", ", r.Squad.Candidates.Select(c => $"{c.Offset} × {c.Count} ({c.Known})")));
            // 0.37.2: fill-only — the save's players missing from the Tracker's squad are added (the
            // app gets the squad with the next sync); nobody is taken out (loanees in aren't in the list).
            var lineupNames = new Dictionary<int, string>();
            foreach (var m in r.Matches) foreach (var p in m.Players) if (p.FmId > 0 && p.Name.Length > 0) lineupNames[p.FmId] = p.Name;
            StandingsResult fill;
            lock (Gate) fill = Core.Save.SaveSquad.Fill(History, save.Key, save.Club, r.Squad, lineupNames, today);
            Plugin.Log.LogInfo("[save] squad from the save → " + fill.Log);
            if (fill.Status == "done")
            {
                Persist();
                foreach (var (title, body, tone) in fill.Toasts) Toasts.Show(title, body + " · from the save", tone);
                NoteActivity("Squad from the save", fill.Log, "pos", "save");
            }
            try
            {
                if (r.Squad.Around == null) return;
                var dir = Path.Combine(Folder, "save research");
                Directory.CreateDirectory(dir);
                File.WriteAllBytes(Path.Combine(dir, "club-record.bin"), r.Squad.Around);
            }
            catch (Exception e) { Plugin.Log.LogWarning("[save] couldn't write club-record.bin: " + e.Message); }
        }

        /// <summary>League tables / cup groups read on screen, into the save FM is playing.</summary>
        public static List<StandingsResult> ApplyTables(List<LeagueTable> tables, string club, string? today)
        {
            var results = new List<StandingsResult>();
            lock (Gate)
            {
                var save = SaveFor(club, today, create: club.Length > 0);
                if (save == null) return new List<StandingsResult> { new() { Log = "tables: no save found (the club you manage isn't known yet)" } };
                foreach (var t in tables) results.Add(Standings.ApplyTable(History, save.Key, club.Length > 0 ? club : save.Club, Store.SeasonOf(today), t, today));
            }
            if (results.Any(r => r.Status == "done")) Persist();
            return results;
        }

        /// <summary>A knockout round read on screen, merged into its tree.</summary>
        public static StandingsResult ApplyKnockout(KnockoutRound round, string club, string? today)
        {
            StandingsResult r;
            lock (Gate)
            {
                var save = SaveFor(club, today, create: club.Length > 0);
                if (save == null) return new StandingsResult { Log = "knockout: no save found (the club you manage isn't known yet)" };
                r = Standings.ApplyKnockout(History, save.Key, club.Length > 0 ? club : save.Club, Store.SeasonOf(today), round);
            }
            if (r.Status == "done") Persist();
            return r;
        }

        /// <summary>Squad → First Team (the club you manage only), as the save's current squad.</summary>
        /// <summary>FM's schedule tile (on most screens): the save's next matches.</summary>
        public static StandingsResult ApplySchedule(Schedule schedule, string club, string? today)
        {
            StandingsResult r;
            lock (Gate)
            {
                var save = SaveFor(club, today ?? schedule.GameDate, create: club.Length > 0);
                if (save == null) return new StandingsResult { Log = "schedule: no save found (the club you manage isn't known yet)" };
                r = Fixtures.Apply(History, save.Key, schedule);
            }
            if (r.Status == "done") Persist();
            return r;
        }

        public static StandingsResult ApplySquad(Squad squad, string club, string? today)
        {
            StandingsResult r;
            lock (Gate)
            {
                var save = SaveFor(club, today, create: club.Length > 0);
                if (save == null) return new StandingsResult { Log = "squad: no save found (the club you manage isn't known yet)" };
                r = Squads.ApplySquad(History, save.Key, club.Length > 0 ? club : save.Club, squad, today);
            }
            if (r.Status == "done") Persist();
            return r;
        }

        /// <summary>A season's Transfer History, each move kept once.</summary>
        public static StandingsResult ApplyTransfers(TransferHistory screen, string club, string? today)
        {
            StandingsResult r;
            lock (Gate)
            {
                var save = SaveFor(club, today, create: club.Length > 0);
                if (save == null) return new StandingsResult { Log = "transfers: no save found (the club you manage isn't known yet)" };
                r = Squads.ApplyTransfers(History, save.Key, screen, today);
            }
            if (r.Status == "done") Persist();
            return r;
        }

        /// <summary>Matches of the save being played (its latest season) that still miss data — the Tracker tab's badge.</summary>
        public static int MissingCount(string club, string? today)
        {
            lock (Gate) return Core.Tracker.TrackerScope.MissingCount(History, SaveFor(club, today ?? LastGameDay, create: false)?.Key, GameVersion, club);
        }

        /// <summary>
        /// The window's page. The host says where the game is (the save it resolved to, the club, the
        /// dates); which save the page is about and what it holds is Core.Tracker.TrackerScope's.
        /// </summary>
        public static Core.Tracker.TrackerPage BuildTracker(string club, string? today, string? saveKey, string? season, string tab, string? open, string? view = null)
        {
            lock (Gate)
            {
                var page = Core.Tracker.TrackerScope.Page(History, new Core.Tracker.TrackerQuery
                {
                    GameVersion = GameVersion, Club = club, PlayingKey = SaveFor(club, today, create: false)?.Key,
                    Today = today, LastGameDay = LastGameDay, SaveKey = saveKey, Season = season, Tab = tab, Open = open, View = view,
                }, Real);
                _shownSave = page.SaveKey;
                return page;
            }
        }

        /// <summary>
        /// A player's FM profile screen → his details (FM's values win). Only the club's own players:
        /// the profile names his club, else he must already be in this save's squad or matches.
        /// </summary>
        public static StandingsResult ApplyProfile(ScreenProfile p, string club, string? today)
        {
            List<string> changed;
            lock (Gate)
            {
                // FM27's tree may not name the club you manage on this screen — never the profile's own
                // club instead: that made every player opened in FM "ours".
                if (club.Length == 0) club = CurrentClub.Length > 0 ? CurrentClub : History.Clubs.GetValueOrDefault(GameVersion, "");
                var save = SaveFor(club, today, create: false);
                if (save == null) return new StandingsResult { Log = $"profile of {p.Name}: no save yet" };
                var ours = (p.Club != null && ClubKey.Same(p.Club, club.Length > 0 ? club : save.Club))
                    || History.Squads.Any(s => s.SaveKey == save.Key && s.Players.Any(x => x.FmId == p.FmId))
                    || History.Matches.Any(m => m.SaveKey == save.Key && m.Players.Any(x => x.FmId == p.FmId));
                if (!ours) return new StandingsResult { Status = "skipped", Log = $"profile of {p.Name} ({p.Club ?? "?"}): not your player, not kept" };
                changed = Profiles.ApplyScreen(History, p, today);
            }
            if (changed.Count == 0) return new StandingsResult { Status = "unchanged", Log = $"profile of {p.Name}: nothing new" };
            Persist();
            var r = new StandingsResult { Status = "done", Log = $"profile of {p.Name}: {string.Join(", ", changed)}" };
            r.Toasts.Add(($"Saved: {p.Name}", string.Join(" · ", changed), "pos"));
            return r;
        }

        /// <summary>The Medical Centre's injury lists, into the save FM is playing.</summary>
        public static StandingsResult ApplyInjuries(List<ScreenInjury> injuries, string club, string? today)
        {
            StandingsResult r;
            lock (Gate)
            {
                if (club.Length == 0) club = CurrentClub;
                var save = SaveFor(club, today, create: false);
                if (save == null) return new StandingsResult { Log = "injuries: no save yet" };
                var ours = Injuries.Ours(History, save.Key, injuries);
                if (ours.Count == 0) return new StandingsResult { Log = $"injuries: {injuries.Count} on screen, none of your players — not stored" };
                // Only who is out now — FM's injury histories carry the same rows (0.34.9).
                var current = Injuries.CurrentRows(ours);
                if (current.Count == 0)
                {
                    var back = Injuries.Close(History, save.Key, today);
                    r = new StandingsResult { Log = $"injuries: {ours.Count} on screen, past injuries — not stored", Status = back > 0 ? "done" : "" };
                }
                else r = Injuries.Apply(History, save.Key, current, today);
            }
            if (r.Status == "done") Persist();
            return r;
        }

        /// <summary>The competition of the stored fixture of that day against that club (Fixtures.CompetitionOn).</summary>
        public static string? CompetitionOfFixture(string? date, string? opponent)
        {
            lock (Gate) return Fixtures.CompetitionOn(History.Fixtures, date, opponent);
        }

        /// <summary>0.33.2: the save's next fixture from the stored schedule — Team Selection names none since FM 27.2.1.</summary>
        public static StoredFixture? NextFixture(string club, string? gameDate)
        {
            var save = SaveFor(club, gameDate, create: false);
            if (save == null) return null;
            lock (Gate) return Fixtures.Next(History, save.Key, gameDate ?? LastGameDay);
        }

        public static PanelPair BuildPanel(string club, string opponent, string? venue, string? gameDate, string? competition = null)
        {
            // Before a new career's first match no save fits yet: this save's view is empty.
            var save = SaveFor(club, gameDate, create: false);
            lock (Gate) return PanelBuilder.Build(History, Real, save?.Key ?? "", club, opponent, venue, gameDate, competition);
        }
    }
}
