using System;
using System.IO;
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
        public const string Version = "0.1.0";
    }

    /// <summary>
    /// Collects match / player / table data from inside FM26 and sends it to
    /// the FM Stats Tracker web app (football-manager-tracker.onrender.com) —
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

        public override void Load()
        {
            Log = base.Log;

            _serverUrl = Config.Bind("Server", "Url", "https://football-manager-tracker.onrender.com",
                "Web app address.");
            _token = Config.Bind("Server", "Token", "",
                "Must equal PLUGIN_TOKEN in the server's environment (Render → Environment).");
            _save = Config.Bind("Server", "Save", "",
                "Save name (or id) in the web app to send matches to. Leave empty if you have only one save.");
            _runDiscovery = Config.Bind("Discovery", "RunOnNextLaunch", true,
                "Write a map of FM26's classes to BepInEx/FMTrackerBridge/discovery/. Turns itself off after one run.");
            _discoveryDelay = Config.Bind("Discovery", "DelaySeconds", 45,
                "Wait this long after the game starts, so its assemblies are loaded.");
            _discoveryKeywords = Config.Bind("Discovery", "Keywords",
                "Match|Fixture|Result|Report|Rating|Player|Squad|Stat|Goal|Event|League|Table|Standing|Competition|Transfer|Contract|Club|Team|Season|Manager|Stadium|Calendar|Date",
                "Regex — only classes whose full name matches are written out in detail.");

            var dataDir = Directory.CreateDirectory(Path.Combine(Paths.BepInExRootPath, "FMTrackerBridge")).FullName;

            if (string.IsNullOrWhiteSpace(_token.Value))
            {
                Log.LogWarning("No Server.Token set in BepInEx/config/" + PluginInfo.Guid + ".cfg — data is queued but not sent until you add it.");
            }

            _client = new TrackerClient(_serverUrl.Value, _token.Value, dataDir, Log);
            MatchCapture.Client = _client;
            MatchCapture.SaveName = _save.Value;
            if (!string.IsNullOrWhiteSpace(_token.Value)) _client.Start();

            // Phase 2 capture hooks live in this assembly as [HarmonyPatch]
            // classes; PatchAll is a no-op until there are some.
            new Harmony(PluginInfo.Guid).PatchAll();

            Task.Run(CheckConnectionAsync);
            if (_runDiscovery.Value) Task.Run(() => RunDiscoveryAsync(Path.Combine(dataDir, "discovery")));

            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded → {_serverUrl.Value}");
        }

        private async Task CheckConnectionAsync()
        {
            if (_client == null || string.IsNullOrWhiteSpace(_token.Value)) return;
            var body = await _client.PingAsync().ConfigureAwait(false);
            if (body == null) { Log.LogWarning("Web app not reachable yet — will keep retrying in the background."); return; }
            try
            {
                using var doc = JsonDocument.Parse(body);
                foreach (var s in doc.RootElement.GetProperty("saves").EnumerateArray())
                {
                    var season = s.TryGetProperty("activeSeason", out var a) && a.ValueKind == JsonValueKind.Object
                        ? a.GetProperty("name").GetString() : "(no season)";
                    Log.LogInfo($"Connected. Save #{s.GetProperty("id").GetInt32()} \"{s.GetProperty("name").GetString()}\" — active season {season}");
                }
            }
            catch (Exception e) { Log.LogInfo("Connected (" + e.Message + ")"); }
        }

        private async Task RunDiscoveryAsync(string outDir)
        {
            try
            {
                await Task.Delay(TimeSpan.FromSeconds(Math.Max(0, _discoveryDelay.Value))).ConfigureAwait(false);
                TypeDiscovery.Run(outDir, _discoveryKeywords.Value, Log);
                _runDiscovery.Value = false;
                Config.Save();
            }
            catch (Exception e)
            {
                Log.LogError("Type discovery failed: " + e);
            }
        }
    }
}
