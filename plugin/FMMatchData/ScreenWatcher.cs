using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMTrackerBridge;
using HarmonyLib;

namespace FMMatchData
{
    /// <summary>
    /// Reads FM's screens into the local history — what FMTrackerBridge sends to the app,
    /// done here on the PC (Core/Screens, a tested port of the app's src/pluginScreens.ts):
    ///
    ///  • After each match: the match recorded at the final whistle waits until its
    ///    Full-Time Report is on screen (that's when FM loads ratings and team stats), then
    ///    the report completes it — ratings, both teams' stats, player numbers, the
    ///    opponent's manager, stadium, weather, player of the match. Fill-only.
    ///  • The key (INS by default — the same as FMTrackerBridge, so one press feeds both):
    ///    a Full-Time Report (also an old match's — it completes it, or adds it when the
    ///    history doesn't have it and the report's goals add up), its Advanced Stats tab,
    ///    FM27's Player Stats screen (numbers, minutes, missing ratings), a league table
    ///    (also a UEFA league phase or a cup's groups) and a knockout round (UEFA, or a
    ///    domestic cup from its 32-team round — merged into the competition's tree).
    ///
    /// Everything runs on the game's thread inside SI.Bindable.Bindings.Update; the key is
    /// polled on a background thread.
    /// </summary>
    internal static class ScreenWatcher
    {
        private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(30);
        private static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(2);
        // FM26: …/MatchResult<n>/0/Fixture/Result; FM27: the report card's own ./<id>/Fixture/Result.
        private static readonly Regex ReportResult = new(@"(/MatchResult\d+/0|^\./[0-9a-f]{32}[0-9A-F]+)/Fixture/Result = (\d+) - (\d+)( [A-Za-z]+)?$", RegexOptions.Compiled);

        private sealed class Pending
        {
            public string MatchId = "";
            public int HomeGoals, AwayGoals;
            public DateTime Since;
        }

        internal static bool AfterMatch = true;
        private static Pending? _pending;
        private static volatile bool _keyRequested;
        private static readonly Dictionary<IntPtr, DateTime> NextCheck = new();
        private static bool _failedLogged;

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        public static void Install(Harmony harmony, int key)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Screens: SI.Bindable.Bindings.Update not found — matches are stored without ratings, and the key does nothing");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(ScreenWatcher).GetMethod(nameof(OnUpdate), BindingFlags.Static | BindingFlags.NonPublic)));
            if (key > 0)
            {
                new Thread(() =>
                {
                    var was = false;
                    GetAsyncKeyState(key); // clears a stale "pressed since last call" bit
                    while (true)
                    {
                        var s = GetAsyncKeyState(key);
                        var down = (s & 0x8000) != 0;
                        // A remote-desktop tap goes down and up within one poll; the low bit still sees it.
                        if ((down && !was) || (!down && (s & 1) != 0)) _keyRequested = true;
                        was = down;
                        Thread.Sleep(50);
                    }
                }) { IsBackground = true, Name = "FMMatchData screen key" }.Start();
            }
            Plugin.Log.LogInfo($"Screens armed (reports after each match{(key > 0 ? $", key 0x{key:X2} reads the screen on show" : "")})");
        }

        /// <summary>From the recorder at the final whistle: wait for this match's report.</summary>
        public static void MatchRecorded(string matchId, int homeGoals, int awayGoals)
        {
            if (!AfterMatch) return;
            _pending = new Pending { MatchId = matchId, HomeGoals = homeGoals, AwayGoals = awayGoals, Since = DateTime.UtcNow };
            Plugin.Log.LogInfo("Waiting for the Full-Time Report (ratings + team stats)");
        }

        private static void OnUpdate(object __instance)
        {
            Toasts.Tick();
            if (_keyRequested)
            {
                _keyRequested = false;
                Safe(() => Read(__instance, "key"), "reading the screen");
                return;
            }
            var p = _pending;
            if (p == null) return;
            var now = DateTime.UtcNow;
            if (now - p.Since > Timeout)
            {
                _pending = null;
                Plugin.Log.LogWarning("No Full-Time Report within 30 minutes — the match stays without ratings (open its report later and press the key)");
                return;
            }
            var ptr = Refl.Get(__instance, "Pointer") is IntPtr x ? x : IntPtr.Zero;
            if (NextCheck.TryGetValue(ptr, out var next) && now < next) return;
            NextCheck[ptr] = now + CheckEvery;
            Safe(() =>
            {
                var lines = BindPath.Collect(__instance, path => Bindings.LineFilter.IsMatch(path));
                if (!IsReportFor(lines, p)) return;
                _pending = null;
                Read(__instance, "auto", lines);
            }, "watching for the report");
        }

        private static void Safe(Action a, string what)
        {
            try { a(); }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError($"Screens: {what} failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>The report of the waiting match, with ratings loaded.</summary>
        private static bool IsReportFor(List<string> lines, Pending p)
        {
            var score = lines.Any(l =>
            {
                var m = ReportResult.Match(l);
                return m.Success && int.Parse(m.Groups[2].Value) == p.HomeGoals && int.Parse(m.Groups[3].Value) == p.AwayGoals;
            });
            // FM26 rows bind row/TotalRating, FM27's table binding/TotalRating.
            return score && lines.Any(l => l.Contains("/row/TotalRating = ") || (l.Contains("/StreamedTable") && l.Contains("/binding/TotalRating = ")));
        }

        private static void Read(object tree, string trigger, List<string>? collected = null)
        {
            var raw = collected ?? BindPath.Collect(tree, path => Bindings.LineFilter.IsMatch(path));
            var lines = Bindings.Parse(raw);
            var clubRaw = BindPath.ValueAt(tree, "Human/Team/Name");
            var club = clubRaw != null ? Bindings.DecodeLink(clubRaw).Display : "";
            if (string.IsNullOrEmpty(club)) club = HeadToHead.LastClub;
            var today = Bindings.DecodeGameDate(BindPath.ValueAt(tree, "game/CurrentGameDate") ?? BindPath.ValueAt(tree, "game/CurrentGameDay"));

            var found = false;
            var report = ReportParser.Parse(lines);
            if (report != null && (report.Players.Count > 0 || report.HomeGoals != null))
            {
                found = true;
                Show(Data.ApplyReport(report, club ?? "", today), trigger);
            }
            else if (PlayerStatsParser.Parse(lines) is { } stats)
            {
                found = true;
                Show(Data.ApplyPlayerStats(stats, club ?? "", today), trigger);
            }
            // The report screen carries no table; on any other screen a table and a knockout round
            // are read too (the server's parseScreen does the same).
            var tables = TableParser.ParseLeagueTables(lines);
            if (tables.Count > 0)
            {
                found = true;
                foreach (var r in Data.ApplyTables(tables, club ?? "", today)) Show(r, trigger);
            }
            if (TableParser.ParseKnockoutRound(lines) is { } round)
            {
                found = true;
                Show(Data.ApplyKnockout(round, club ?? "", today), trigger);
            }
            if (!found && trigger == "key")
            {
                Plugin.Log.LogInfo($"Screens (key): nothing to store on this screen ({raw.Count} lines read) — open a match report, its Player Stats, a league table or a knockout round");
                Toasts.Show("Nothing to save here", "Open a match report, a league table or a cup round and press the key again", "muted");
            }
        }

        private static void Show(ScreenResult r, string trigger)
        {
            Plugin.Log.LogInfo($"Screens ({trigger}): {r.Log}");
            if (r.Toast != null) Toasts.Show(r.Toast, r.Detail, r.Tone);
        }

        private static void Show(StandingsResult r, string trigger)
        {
            Plugin.Log.LogInfo($"Screens ({trigger}): {r.Log}");
            if (r.Status == "unchanged" && trigger == "key") { Toasts.Show("Already saved", r.Log, "muted"); return; }
            if (r.Status == "skipped" && trigger == "key") { Toasts.Show("Not saved", r.Log, "muted"); return; }
            foreach (var (title, body, tone) in r.Toasts) Toasts.Show(title, body, tone);
        }
    }

    /// <summary>What a screen read did, for the log and the pop-up.</summary>
    internal sealed class ScreenResult
    {
        public string Log = "";
        public string? Toast;
        public string Detail = "";
        public string Tone = "pos";
    }
}
