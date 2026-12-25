using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Text.Json;
using System.Threading.Tasks;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;

namespace FMTrackerBridge
{
    public static class PluginInfo
    {
        public const string Guid = "com.fmstats.trackerbridge";
        public const string Name = "FM Tracker Bridge";
        public const string Version = "0.14.5";
    }

    /// <summary>
    /// Collects match / player / table data from inside Football Manager
    /// (built against FM26; GameInfo says which FM it runs in) and sends it to
    /// the FM Stats Tracker web app (fm-tracker.onrender.com) —
    /// no screenshots, no OCR. See plugin/README.md.
    /// </summary>
    [BepInPlugin(PluginInfo.Guid, PluginInfo.Name, PluginInfo.Version)]
    public class Plugin : BasePlugin
    {
        internal static new ManualLogSource Log = null!;
        private TrackerClient? _client;

        private ConfigEntry<string> _serverUrl = null!;
        private ConfigEntry<string> _token = null!;
        private ConfigEntry<string> _save = null!;
        private ConfigEntry<bool> _runDiscovery = null!;
        private ConfigEntry<int> _discoveryDelay = null!;
        private ConfigEntry<string> _discoveryKeywords = null!;
        private ConfigEntry<string> _discoveryFullAssemblies = null!;
        private ConfigEntry<string> _referenceSchemas = null!;
        private ConfigEntry<int> _discoveryCompleted = null!;
        private ConfigEntry<string> _discoveryGame = null!;
        private ConfigEntry<bool> _fullTimeProbe = null!;
        private ConfigEntry<bool> _recordMatches = null!;
        private ConfigEntry<bool> _dumpBindings = null!;
        private ConfigEntry<int> _dumpHotkey = null!;
        private ConfigEntry<int> _probeDepth = null!;
        private ConfigEntry<bool> _autoSend = null!;
        private ConfigEntry<bool> _sendOnKey = null!;
        private ConfigEntry<bool> _fromMatchData = null!;
        private ConfigEntry<bool> _uploadPictures = null!;
        private ConfigEntry<int> _keepAwakeMinutes = null!;
        private ConfigEntry<int> _syncMinutes = null!;
        private ConfigEntry<int> _probeSnapshots = null!;
        private ConfigEntry<bool> _matchData = null!;
        private ConfigEntry<int> _matchDataKey = null!;
        private ConfigEntry<bool> _matchDataAutoOpen = null!;
        private ConfigEntry<bool> _toasts = null!;
        private ConfigEntry<int> _toastSeconds = null!;

        // Bump when discovery learns to collect something new, so installs
        // that already ran an older one run it again once.
        private const int DiscoveryVersion = 2;

        public override void Load()
        {
            Log = base.Log;
            GameInfo.Detect();
            Log.LogInfo("Game: " + GameInfo.Describe());

            _serverUrl = Config.Bind("Server", "Url", "https://fm-tracker.onrender.com",
                "Web app address.");
            _token = Config.Bind("Server", "Token", "",
                "Must equal PLUGIN_TOKEN in the server's environment (Render → Environment).");
            _save = Config.Bind("Server", "Save", "",
                "Save name (or id) in the web app to send matches to. Leave empty if you have only one save.");
            _runDiscovery = Config.Bind("Discovery", "RunOnNextLaunch", true,
                "Write a map of the game's classes to BepInEx/FMTrackerBridge/discovery/. Turns itself off after one run.");
            _discoveryDelay = Config.Bind("Discovery", "DelaySeconds", 45,
                "Wait this long after the game starts, so its assemblies are loaded.");
            _discoveryKeywords = Config.Bind("Discovery", "Keywords",
                "Match|Fixture|Result|Report|Rating|Player|Squad|Stat|Goal|Event|League|Table|Standing|Competition|Transfer|Contract|Club|Team|Season|Manager|Stadium|Calendar|Date",
                "Regex — only classes whose full name matches are written out in detail.");
            _discoveryFullAssemblies = Config.Bind("Discovery", "FullAssemblies",
                "SI.Bindable,SI.Core,FM.GamePlugin,SI.Match,FM.Match,FMGame",
                "Assemblies written out whole, ignoring Keywords.");
            _referenceSchemas = Config.Bind("Discovery", "ReferenceSchemas",
                "FM.UI.MatchStatsReference,FM.UI.MatchRatingsReference,FM.UI.PlayerMatchStatsReference,FM.UI.MatchReference," +
                "FM.UI.FixtureReference,FM.UI.FixtureIncidentReference,FM.UI.FixtureEventInfoReference,FM.UI.FixtureLineupReference," +
                "FM.UI.LeagueTableRowReference,FM.UI.PlayerFormMatchRatingsStatsReference,FM.UI.PlayerFormFixtureDetailsReference," +
                "FM.UI.MediaNewsMatchResultReference,FM.UI.PenaltyShootoutResultReference",
                "Data references whose property list (which stats exist and what they are called) is written out.");
            _discoveryCompleted = Config.Bind("Discovery", "CompletedVersion", 0,
                "Internal — the discovery version that last ran. Don't edit.");
            // A cfg copied from an FM26 install into FM27 would otherwise
            // skip discovery — and FM27's class map is exactly what's needed.
            _discoveryGame = Config.Bind("Discovery", "CompletedGame", "",
                "Internal — the FM (FM26, FM27 …) discovery last ran in. Don't edit.");
            // New key (the 0.2 one defaulted on): the raw object dump did its
            // job — the recorder below reads those objects properly now.
            _fullTimeProbe = Config.Bind("Probe", "FullTimeObjectDump", false,
                "At the final whistle, write the raw match objects to discovery/fulltime-*.txt.");
            _recordMatches = Config.Bind("Recorder", "Enabled", true,
                "At the final whistle, write the match (score, players, full event log) to FMTrackerBridge/matches/.");
            _dumpBindings = Config.Bind("Recorder", "DumpBindingTree", true,
                "Also write the UI binding tree (where ratings and team stats live) at full time. Can pause the game a few seconds.");
            // New key name (was DumpKey, Scroll Lock) so the old default doesn't
            // stick in configs BepInEx already wrote — INS is the key in use.
            _dumpHotkey = Config.Bind("Recorder", "SendKey", 0x2D,
                "Windows virtual-key code that writes the binding tree of the current screen to matches/ and sends a recognised screen (0x2D = Insert, 0x91 = Scroll Lock, 0x13 = Pause, 0 = off)."); 
            _autoSend = Config.Bind("Sender", "AutoSendMatches", true,
                "After each match, send it to the app — with ratings and team stats, taken from the Full-Time Report once it's open.");
            _sendOnKey = Config.Bind("Sender", "SendOnKey", true,
                "The dump key also sends the screen to the app when it's a match report, a league table or a knockout round.");
            _fromMatchData = Config.Bind("Sender", "SendWhatMatchDataReads", true,
                "With FM Match Data installed: every screen it reads by itself and finds something new on (the next matches, a table, the squad, a profile, a match report and its Player Stats tabs) is sent to the app too — no INS needed.");
            _uploadPictures = Config.Bind("Sender", "UploadPictures", true,
                "Send the web app the player pictures and club crests it lacks, from FM's graphics folder (facepacks, logo packs, FaceDrop) — found through FM Match Data, so it needs FM Match Data too.");
            _keepAwakeMinutes = Config.Bind("Sender", "KeepAwakeMinutes", 5,
                "While the game runs, wake the web app this often (minutes) so a free Render instance isn't asleep when a match arrives. 0 = off.");
            _syncMinutes = Config.Bind("Sync", "Minutes", 5,
                "With FM Match Data installed: every this many minutes the app's history is fetched and compared with the in-game Tracker's — each side gets what the other has and it lacks (fill-only; nothing is ever overwritten or deleted). 0 = off.");
            _probeDepth = Config.Bind("Probe", "MaxDepth", 4,
                "How deep the full-time snapshot follows object references.");
            _probeSnapshots = Config.Bind("Probe", "SnapshotsPerSession", 2,
                "Full-time snapshots per game launch (each match = one).");

            _matchData = Config.Bind("InGame", "MatchDataButton", true,
                "A \"Match Data\" button on FM's Team Selection screen before a match: the app's forecast, head-to-head, their scorers against you, the table, and milestones within reach, in a panel over FM. Read-only.");
            _matchDataKey = Config.Bind("InGame", "MatchDataKey", 0x77,
                "Windows virtual-key code that opens / closes the Match Data panel on the Team Selection screen (0x77 = F8, 0 = off).");
            _matchDataAutoOpen = Config.Bind("InGame", "MatchDataOpensItself", false,
                "Open the Match Data panel by itself when the Team Selection screen of a new fixture comes up.");
            _toasts = Config.Bind("InGame", "PopUps", true,
                "Pop-ups inside FM when the app detects something worth a push — a milestone, a club record, a streak.");
            _toastSeconds = Config.Bind("InGame", "PopUpSeconds", 8,
                "How long each pop-up stays.");

            var dataDir = Directory.CreateDirectory(Path.Combine(Paths.BepInExRootPath, "FMTrackerBridge")).FullName;

            if (string.IsNullOrWhiteSpace(_token.Value))
            {
                Log.LogWarning("No Server.Token set in BepInEx/config/" + PluginInfo.Guid + ".cfg — data is queued but not sent until you add it.");
            }

            _client = new TrackerClient(_serverUrl.Value, _token.Value, dataDir, Log);
            MatchCapture.Client = _client;
            MatchCapture.SaveName = _save.Value;
            if (!string.IsNullOrWhiteSpace(_token.Value))
            {
                _client.Start();
                if (_keepAwakeMinutes.Value > 0) _client.StartKeepAwake(TimeSpan.FromMinutes(_keepAwakeMinutes.Value));
                if (_uploadPictures.Value) ImageUpload.Start(_client, Log, TimeSpan.FromMinutes(10));
                if (_syncMinutes.Value > 0) AppSyncFetch.Start(_client, Log, TimeSpan.FromMinutes(_syncMinutes.Value));
            }

            var discoveryDir = Path.Combine(dataDir, "discovery");
            var harmony = new Harmony(PluginInfo.Guid);
            if (_fullTimeProbe.Value) FullTimeProbe.Install(harmony, discoveryDir, _probeDepth.Value, _probeSnapshots.Value);
            if (_recordMatches.Value) MatchRecorder.Install(harmony, Path.Combine(dataDir, "matches"), _dumpBindings.Value);
            if (_dumpHotkey.Value > 0) HotkeyDump.Install(harmony, Path.Combine(dataDir, "matches"), _dumpHotkey.Value);
            ScreenCapture.AutoSend = _autoSend.Value && _recordMatches.Value && !string.IsNullOrWhiteSpace(_token.Value);
            ScreenCapture.SendOnKey = _sendOnKey.Value && !string.IsNullOrWhiteSpace(_token.Value);
            ScreenCapture.FromMatchData = _fromMatchData.Value && !string.IsNullOrWhiteSpace(_token.Value);
            ScreenCapture.PendingFile = Path.Combine(dataDir, "pending-match.json");
            if (ScreenCapture.AutoSend || ScreenCapture.SendOnKey || ScreenCapture.FromMatchData) ScreenCapture.Install(harmony);
            if (ScreenCapture.AutoSend) ScreenCapture.SendLeftOver();
            GameToasts.Enabled = _toasts.Value;
            GameToasts.Seconds = _toastSeconds.Value;
            if (_matchData.Value || _toasts.Value)
            {
                // The panel's own UI frame also draws the pop-ups; with the button off only those run.
                MatchPreview.Client = string.IsNullOrWhiteSpace(_token.Value) ? null : _client;
                MatchPreview.SaveName = _save.Value;
                MatchPreview.AutoOpen = _matchDataAutoOpen.Value;
                MatchPreview.Enabled = _matchData.Value;
                MatchPreview.Install(harmony, _matchData.Value ? _matchDataKey.Value : 0);
            }

            Task.Run(CheckConnectionAsync);
            var newGame = GameInfo.Game != null && _discoveryGame.Value != GameInfo.Game;
            if (newGame && _discoveryGame.Value.Length > 0)
                Log.LogInfo($"First launch in {GameInfo.Game} (discovery last ran in {_discoveryGame.Value}) — mapping the game's classes again");
            if (_runDiscovery.Value || _discoveryCompleted.Value < DiscoveryVersion || newGame)
            {
                // A dedicated thread, not the pool: the schema dump attaches
                // it to the IL2CPP runtime, which shouldn't leak onto a pool
                // thread other code reuses.
                new Thread(() => RunDiscovery(discoveryDir)) { IsBackground = true, Name = "FMTrackerBridge discovery" }.Start();
            }

            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded → {_serverUrl.Value}");
        }

        private async Task CheckConnectionAsync()
        {
            if (_client == null || string.IsNullOrWhiteSpace(_token.Value)) return;
            var body = await _client.PingAsync(_save.Value).ConfigureAwait(false);
            if (body == null) { Log.LogWarning("Web app not reachable yet — will keep retrying in the background."); return; }
            try
            {
                using var doc = JsonDocument.Parse(body);
                var root = doc.RootElement;
                foreach (var s in root.GetProperty("saves").EnumerateArray())
                {
                    var season = s.TryGetProperty("activeSeason", out var a) && a.ValueKind == JsonValueKind.Object
                        ? a.GetProperty("name").GetString() : "(no season)";
                    var game = s.TryGetProperty("gameVersion", out var g) ? " " + g.GetString() : "";
                    Log.LogInfo($"Connected. Save #{s.GetProperty("id").GetInt32()} \"{s.GetProperty("name").GetString()}\"{game} — active season {season}");
                }
                // Which save the data goes to, and whether it's marked for
                // this FM (an FM27 install still pointed at the FM26 save).
                if (root.TryGetProperty("target", out var t) && t.ValueKind == JsonValueKind.Object)
                    Log.LogInfo($"Sending to save #{t.GetProperty("id").GetInt32()} \"{t.GetProperty("name").GetString()}\"");
                else if (root.TryGetProperty("target", out _))
                    Log.LogWarning(string.IsNullOrWhiteSpace(_save.Value)
                        ? $"Several saves exist and none is the only {GameInfo.Game ?? "one for this FM"} — set Server.Save in the config"
                        : $"Save \"{_save.Value}\" not found in the app — check Server.Save in the config");
                if (root.TryGetProperty("warning", out var w) && w.ValueKind == JsonValueKind.String)
                    Log.LogWarning(w.GetString());
            }
            catch (Exception e) { Log.LogInfo("Connected (" + e.Message + ")"); }
        }

        private void RunDiscovery(string outDir)
        {
            try
            {
                Thread.Sleep(TimeSpan.FromSeconds(Math.Max(0, _discoveryDelay.Value)));
                var full = _discoveryFullAssemblies.Value.Split(',').Select(a => a.Trim()).Where(a => a.Length > 0).ToHashSet();
                TypeDiscovery.Run(outDir, _discoveryKeywords.Value, full, Log);
                // After TypeDiscovery: it loads the interop assemblies the
                // schema dump looks the reference types up in.
                ReferenceSchemaDump.Run(outDir, _referenceSchemas.Value.Split(','), Log);
                _runDiscovery.Value = false;
                _discoveryCompleted.Value = DiscoveryVersion;
                if (GameInfo.Game != null) _discoveryGame.Value = GameInfo.Game;
                Config.Save();
            }
            catch (Exception e)
            {
                Log.LogError("Discovery failed: " + e);
            }
        }
    }
}
