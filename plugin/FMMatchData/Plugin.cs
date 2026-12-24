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
        public const string Version = "0.34.12";
    }

    /// <summary>
    /// The FM Stats Tracker's "Match Data" panel without the app: a "Head to Head" button on
    /// FM's Team Selection screen (and F7) with the forecast, head-to-head in this save and
    /// across every save, their scorers, your best players against them, milestones within
    /// reach and the real-world all-time record — all from data on this PC (Data.cs). Every
    /// match is recorded at the final whistle (Recorder.cs) and completed from its Full-Time
    /// Report and, on the key, from FM27's Player Stats screen (ScreenWatcher.cs). Read-only
    /// towards the game, and independent of FMTrackerBridge: both can run side by side.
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
            var afterMatch = Config.Bind("Screens", "ReadReportAfterMatch", true,
                "After a match, wait for its Full-Time Report and add the ratings, both teams' stats and every player's numbers to the match.");
            var autoRead = Config.Bind("Screens", "AutoRead", true,
                "Read every screen by itself — match reports, Player Stats, league tables, cup rounds — 0.3 s after it opens (again at 0.8, 2 and 5 s) and every so often (never during a match). No key needed.");
            var autoEvery = Config.Bind("Screens", "AutoReadSeconds", 20,
                "How often an open screen is read again when it hasn't changed (it's read right after every screen change anyway). Doubles by itself on a slow PC.");
            var wholeLists = Config.Bind("Screens", "ReadWholeLists", true,
                "FM only loads the rows of a list that are on screen. true = the squad, the Transfer History and a match report's player list are scrolled through by themselves once (a few seconds, then put back) so every row is read; false = only the rows on screen.");
            var clickReports = Config.Bind("Screens", "ClickThroughReports", false,
                "OFF unless you switch it on. On a match report the plugin clicks for you, once per report (always on the key): every view of the player list's dropdown (\"Key Statistics\" …) is picked, read and the first one put back; \"View Stats\" is opened, read and closed with Esc; then the \"Player Stats\" tab is picked and read — FM stays on that tab. A few seconds of screens changing by themselves, never while the match is being played. Every step is logged as \"Clicks: …\".");
            // 0.24.7: a new key, OFF — the old KeepGamePictures (true in every cfg) is ignored. The
            // copy walks every texture FM holds, and in the user's game it ran the moment FM
            // autosaved, right before FM closed; it had never kept a picture.
            var keepFaces = Config.Bind("Images", "CopyGamePictures", false,
                "OFF unless you switch it on (experimental). For a player with no picture file (facepack / FaceDrop): copy the picture FM itself shows — when his profile or his squad row is on screen — to Documents\\FM Match Data\\faces\\<id>.png. It looks through every picture FM has loaded, which may upset FM while it saves.");
            var feeRate = Config.Bind("Screens", "FeeRate", 1.1641,
                "FM holds transfer fees in pounds. The rate to the currency FM shows you: 1.1641 = euro (FM's own rate), 1 = pounds as held.");
            var screenKey = Config.Bind("Screens", "Key", 0x2D,
                "Fallback: Windows virtual-key code that saves the screen on show right now, and says what it did (0x2D = INS, the same key as FMTrackerBridge, so one press feeds both; 0 = off). Not needed with AutoRead.");
            var toasts = Config.Bind("Screens", "PopUps", true, "Show a short pop-up in FM when a screen was saved.");
            var trackerKey = Config.Bind("Tracker", "Key", 0x78,
                "Windows virtual-key code that opens / closes the Tracker window — the app inside FM: Home, Matches, Squad, Stats, Records (0x78 = F9, 0 = off).");
            var trackerButton = Config.Bind("Tracker", "Button", true, "Show a \"TRACKER\" tab in FM's top bar (beside the DoF / Search buttons) that opens the window.");
            var graphicsFolder = Config.Bind("Images", "GraphicsFolder", "",
                "FM's graphics folder, where your logo packs and facepacks are (crests, competition logos and faces in the Tracker). Empty = Documents\\Sports Interactive\\Football Manager 27\\graphics.");
            var savesFolder = Config.Bind("Save", "Folder", "",
                "FM's games folder, where your saves are (Data → From the save reads the newest one). Empty = Documents\\Sports Interactive\\Football Manager 27\\games.");
            var saveAuto = Config.Bind("Save", "ReadByItself", true,
                "Every time FM saves (autosave or by hand), read the new save in the background and fill in what the history lacks — the same as Data → From the save → \"Read the save now\" + \"Fill in from the save\". Fill-only, never during a match; the app gets what's new through FMTrackerBridge.");
            var syncApp = Config.Bind("Sync", "WithTheApp", true,
                "With FMTrackerBridge 0.14.0+: every few minutes compare the history with the web app's — each side gets what the other has and it lacks (fill-only; nothing is overwritten or deleted). Data → Sync with the app shows what happened.");
            if (!enabled.Value) { Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} disabled in config"); return; }

            var gameVersion = DetectGame();
            var dataFolder = folder.Value.Trim().Length > 0
                ? folder.Value.Trim()
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "FM Match Data");
            Data.Load(dataFolder, save.Value, gameVersion);
            Data.StartImages(graphicsFolder.Value);
            var nn = gameVersion.StartsWith("FM") && gameVersion.Length > 2 ? gameVersion.Substring(2) : "27";
            Data.SavesFolder = savesFolder.Value.Trim().Length > 0 ? savesFolder.Value.Trim()
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Sports Interactive", $"Football Manager {nn}", "games");

            var harmony = new Harmony(PluginInfo.Guid);
            if (record.Value) Recorder.Install(harmony);
            ScreenWatcher.AfterMatch = afterMatch.Value;
            ScreenWatcher.Auto = autoRead.Value;
            ListSweep.Enabled = wholeLists.Value;
            ScreenClicks.MoveMouse = Config.Bind("Screens", "MoveMouseForClicks", true,
                "While a report is clicked through, put the real mouse pointer on each thing clicked (it goes back afterwards). Without it the clicks only work while the mouse is off FM's window.").Value;
            ScreenClicks.Enabled = clickReports.Value;
            FaceCapture.Enabled = keepFaces.Value;
            FMMatchData.Core.Squads.FeeRate = feeRate.Value > 0 ? feeRate.Value : 1;
            Data.RefreshFees();
            ScreenWatcher.Schedule = new FMMatchData.Core.AutoReadSchedule(TimeSpan.FromSeconds(Math.Max(5, autoEvery.Value)));
            Toasts.Enabled = toasts.Value;
            ScreenWatcher.Install(harmony, screenKey.Value);
            AppHandoff.PublishImageLookup();
            if (syncApp.Value) AppSyncRunner.Start();
            SaveAutoWatcher.Enabled = saveAuto.Value;
            SaveAutoWatcher.Start();
            TrackerWindow.ShowButton = trackerButton.Value;
            TrackerWindow.Install(harmony, trackerKey.Value);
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
