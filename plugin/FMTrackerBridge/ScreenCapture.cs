using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Sends FM26 screens to the app as binding lines; the server reads them
    /// (src/pluginScreens.ts), so where FM keeps a rating or a table row is
    /// known server-side only.
    ///
    ///  • After each match: the match recorded at the final whistle waits
    ///    here until the Full-Time Report is on screen (that's when FM loads
    ///    ratings and team stats), then goes out together with the report.
    ///    No report within the timeout, or the next match starts → the match
    ///    is sent on its own.
    ///  • The dump key: besides writing the file (unchanged), a recognised
    ///    screen — a match report (and its Player Stats tab), a league
    ///    table, a knockout round, the squad, the Transfer History — is sent.
    /// </summary>
    public static class ScreenCapture
    {
        // Keep in sync with SCREEN_LINE_FILTER in src/pluginScreens.ts.
        private static readonly Regex LineFilter = new(
            @"(/MatchResult\d+/0/|AllPlayerStats|/tactic-positions\d+/[0-9A-F]+/2/5/(Person/UniqueId|PlayerIndex)$|(Home|Away)(Team)?Stats/|/table\d+/Items/|/Stages\d+/|StageName$|PanelTitle$|IsPanelActive$|game/CurrentGameDa(te|y)$|FixtureSchedule\d+/|/BindingVariables0/2/4/3/A/0/6/3/[0-9A-F]+/6/Items/[0-9A-F]+/[0-9A-F]+/(_remap0/Fixture/FixtureDate|Team/Name|2/binding/MatchVenueShort|binding/HasResult|HasData1/binding/ResultLinkableNoSpaces|comp/ShortName)$|/playertable\d+/Items/[0-9A-F]+/(.*/)?(binding/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person/UniqueId|Team/IsHuman)$|selectedyeartest/(PropertyValue|DisplayValue)$|/PlayerStatsExpanded\d+/.*/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/binding/Name|\d+/3/Person/UniqueId)$|/TileVariables\d+/IsFixture\d+/items\d+/[0-9A-F]+/(ReportTeamSetter\d+/)?row/(TimeString|IncidentType|TeamSelectionIndex|Player/InitialSurname|Player2/InitialSurname)$|^\./[0-9a-f]{32}[0-9A-F]+/Fixture/(Result|FixtureDate)$|/Fixture/(PlayerOfTheMatch/Name|PlayerOfTheMatchRating|Stadium/NameForComp|Weather/WeatherWindDescriptionString)$|/(Home|Away)Team\d+/(Team/Name|Fixture/(Home|Away)TeamManager/Name)$|/0/comp/Name$|/(home|away)Stats/|/ishometeam$|/shotmapreference/Shots[A-Za-z]+$|/_remap\d+/(Home|Away)ShotMap$|/tactic-positions\d+/[0-9A-F]+/(Position/MatchRating|2/Position/(Player/ShirtName|SquadNumber|ScoredInMatch|RedCardedInMatch|MatchWasSubbedOn))$|/reportteamremapper[0-9A-F]+/StreamedTable[0-9A-F]+/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/1/_remap0/InitialSurname)$|/Items/[0-9A-F]+/(binding/[A-Z][A-Za-z]+|[0-9A-F]+/binding/Name|[0-9A-F]+/2/3/1/Person/UniqueId|[0-9A-F]+/Player/SquadNumber)$|/group-table\d+/Items/[0-9A-F]+/([0-9A-F]+/)+(row/LeagueGames(Won|Drawn|Lost)|Team/LeagueTableName)$|^\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+/SpeakToVariables\d+/BindingVariables\d+/comp/Name$|/items0/[0-9A-F]+/1/([0-9A-F]+/(Team/Name|_remap0/(Home|Away)Team)|row/(HomeScore|AwayScore|AggregateHomeScore|AggregateAwayScore|ScoreType|HomeResultType|AwayResultType)|is(Home|Away)TeamGreyedOut)$)",
            RegexOptions.Compiled);
        // FM26: …/MatchResult<n>/0/Fixture/Result; FM27: the report card's own ./<id>/Fixture/Result.
        private static readonly Regex ReportResult = new(@"(/MatchResult\d+/0|^\./[0-9a-f]{32}[0-9A-F]+)/Fixture/Result = (\d+) - (\d+)( [A-Za-z]+)?$", RegexOptions.Compiled);

        private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(30);
        private static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(2);

        internal static bool AutoSend = true;
        internal static bool SendOnKey = true;

        private sealed class Pending
        {
            public MatchDto Match = null!;
            public int HomeGoals, AwayGoals;
            public DateTime Since;
        }

        private static Pending? _pending;
        // Per Bindings instance (by native pointer): several trees may tick.
        private static readonly Dictionary<IntPtr, DateTime> NextCheck = new();

        public static void Install(Harmony harmony)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Screen capture: SI.Bindable.Bindings.Update not found — matches are sent without ratings");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(ScreenCapture).GetMethod(nameof(OnUpdate), BindingFlags.Static | BindingFlags.NonPublic)));
            Plugin.Log.LogInfo($"Screen capture armed (auto-send after matches: {AutoSend}, send on key: {SendOnKey})");
        }

        /// <summary>From the match recorder at the final whistle.</summary>
        public static void MatchRecorded(MatchDto match, int homeGoals, int awayGoals)
        {
            if (!AutoSend) return;
            Flush("the next match started before its report was opened");
            _pending = new Pending { Match = match, HomeGoals = homeGoals, AwayGoals = awayGoals, Since = DateTime.UtcNow };
            Plugin.Log.LogInfo("Match waiting for its Full-Time Report (ratings + team stats) before it is sent");
        }

        /// <summary>From the dump key, on the main thread.</summary>
        public static void KeyPressed(object bindings)
        {
            if (!SendOnKey) return;
            try
            {
                var lines = Collect(bindings);
                MatchDto? match = null;
                var p = _pending;
                if (p != null && IsReportFor(lines, p)) { match = p.Match; _pending = null; }
                Send(lines, match, "key");
            }
            catch (Exception e) { Plugin.Log.LogError("Sending the screen failed (game unaffected): " + e); }
        }

        private static void OnUpdate(object __instance)
        {
            var p = _pending;
            if (p == null) return;
            try
            {
                var now = DateTime.UtcNow;
                if (now - p.Since > Timeout) { Flush("no Full-Time Report within 30 minutes"); return; }
                var key = Pointer(__instance);
                if (NextCheck.TryGetValue(key, out var next) && now < next) return;
                NextCheck[key] = now + CheckEvery;

                var lines = Collect(__instance);
                if (!IsReportFor(lines, p)) return;
                _pending = null;
                Send(lines, p.Match, "auto");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Watching for the match report failed (game unaffected): " + e);
                Flush("error while reading the report");
            }
        }

        private static List<string> Collect(object bindings) =>
            BindingTreeDump.Collect(bindings, p => LineFilter.IsMatch(p));

        /// <summary>The report of the waiting match, with ratings loaded.</summary>
        private static bool IsReportFor(List<string> lines, Pending p)
        {
            var scoreMatches = lines.Any(l =>
            {
                var m = ReportResult.Match(l);
                return m.Success && int.Parse(m.Groups[2].Value) == p.HomeGoals && int.Parse(m.Groups[3].Value) == p.AwayGoals;
            });
            // FM26 rows bind row/TotalRating, FM27's table binding/TotalRating.
            return scoreMatches && lines.Any(l => l.Contains("/row/TotalRating = ") || (l.Contains("/StreamedTable") && l.Contains("/binding/TotalRating = ")));
        }

        private static void Send(List<string> lines, MatchDto? match, string trigger)
        {
            if (lines.Count == 0 && match == null) return;
            MatchCapture.ReportScreen(lines, match, trigger);
        }

        /// <summary>Sends a waiting match without its report.</summary>
        private static void Flush(string why)
        {
            var p = _pending;
            if (p == null) return;
            _pending = null;
            Plugin.Log.LogWarning($"Sending the match without ratings: {why}");
            MatchCapture.Report(p.Match);
        }

        private static IntPtr Pointer(object o)
        {
            try { return Refl.Get(o, "Pointer") is IntPtr ptr ? ptr : IntPtr.Zero; }
            catch { return IntPtr.Zero; }
        }
    }
}
