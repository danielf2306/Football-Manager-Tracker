using System;
using System.IO;
using System.Text.RegularExpressions;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;

namespace FMMatchData
{
    public static class PluginInfo
    {
        public const string Guid = "com.fmstats.matchdata";
        public const string Name = "FM Match Data";
        public const string Version = "0.1.1";
    }

    /// <summary>
    /// The FM Stats Tracker's "Match Data" panel without the app: a "Head to Head" button on
    /// FM's Team Selection screen (and F7) with the forecast, head-to-head in this save and
    /// across every save, their scorers, your best players against them, milestones within
    /// reach and the real-world all-time record — all from data on this PC (Data.cs). Every
    /// match is recorded at the final whistle (Recorder.cs). Read-only towards the game, and
    /// independent of FMTrackerBridge: both can run side by side.
    /// </summary>
    [BepInPlugin(PluginInfo.Guid, PluginInfo.Name, PluginInfo.Version)]
    public class Plugin : BasePlugin
    {
        internal static new ManualLogSource Log = null!;

        public override void Load()
        {
            Log = base.Log;
            var enabled = Config.Bind("General", "Enabled", true, "Master switch. false = the plugin does nothing.");
            var folder = Config.Bind("Data", "Folder", "",
                "Where the history and real-world records live. Empty = Documents\\FM Match Data (shared by FM26 and FM27, so \"All saves\" spans both).");
            var save = Config.Bind("Data", "Save", "",
                "Leave empty: the plugin finds the save by itself — the club you manage, the FM version and the in-game date (a save's date only moves forward). Only to force a save, type its name here.");
            var key = Config.Bind("Panel", "Key", 0x76,
                "Windows virtual-key code that opens / closes the Head to Head panel on Team Selection (0x76 = F7, 0 = off).");
            var autoOpen = Config.Bind("Panel", "OpensItself", false,
                "Open the panel by itself when the Team Selection screen of a new fixture comes up.");
            var record = Config.Bind("Recorder", "Enabled", true, "Record every match at the final whistle into the history.");
            if (!enabled.Value) { Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} disabled in config"); return; }

            var gameVersion = DetectGame();
            var dataFolder = folder.Value.Trim().Length > 0
                ? folder.Value.Trim()
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "FM Match Data");
            Data.Load(dataFolder, save.Value, gameVersion);

            var harmony = new Harmony(PluginInfo.Guid);
            if (record.Value) Recorder.Install(harmony);
            HeadToHead.AutoOpen = autoOpen.Value;
            HeadToHead.Install(harmony, key.Value);
            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded ({gameVersion}) → {Data.Folder}");
        }

        /// <summary>"FM27" from the game folder or executable ("Football Manager 27"), else "FM".</summary>
        private static string DetectGame()
        {
            foreach (var s in new[] { Paths.GameRootPath, Paths.ProcessName })
            {
                var m = Regex.Match(s ?? "", @"Football Manager\s*(?:20)?(\d{2})", RegexOptions.IgnoreCase);
                if (m.Success) return "FM" + m.Groups[1].Value;
            }
            return "FM";
        }
    }
}
