using System;
using System.IO;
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
            @"(/MatchResult\d+/0/|AllPlayerStats|/tactic-positions\d+/[0-9A-F]+/2/5/(Person/UniqueId|PlayerIndex)$|(Home|Away)(Team)?Stats/|/table\d+/Items/|/Stages\d+/|StageName$|PanelTitle$|IsPanelActive$|game/CurrentGameDa(te|y)$|FixtureSchedule\d+/|/BindingVariables0/2/4/3/[0-9A-F]/0/6/3/[0-9A-F]+/6/Items/[0-9A-F]+/[0-9A-F]+/(_remap0/Fixture/FixtureDate|Team/Name|2/binding/MatchVenueShort|binding/HasResult|HasData1/binding/ResultLinkableNoSpaces|comp/ShortName)$|/playertable\d+/Items/[0-9A-F]+/(.*/)?(binding/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person/UniqueId|Team/IsHuman)$|selectedyeartest/(PropertyValue|DisplayValue)$|/PlayerStatsExpanded\d+/.*/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/binding/Name|\d+/3/Person/UniqueId)$|/TileVariables\d+/IsFixture\d+/items\d+/[0-9A-F]+/(ReportTeamSetter\d+/)?row/(TimeString|IncidentType|TeamSelectionIndex|Player/InitialSurname|Player2/InitialSurname)$|^\./[0-9a-f]{32}[0-9A-F]+/([0-9A-F]+/SpeakToVariables\d+/BindingVariables\d+/[0-9A-F]+/)?Fixture/(Result|FixtureDate)$|/Fixture/(PlayerOfTheMatch/Name|PlayerOfTheMatchRating|Stadium/NameForComp|Weather/WeatherWindDescriptionString)$|/(Home|Away)Team\d+/(Team/Name|Fixture/(Home|Away)TeamManager/Name)$|/0/comp/Name$|/(home|away)Stats/|/ishometeam$|/shotmapreference/Shots[A-Za-z]+$|/_remap\d+/(Home|Away)ShotMap$|/tactic-positions\d+/[0-9A-F]+/(Position/MatchRating|2/Position/(Player/ShirtName|SquadNumber|ScoredInMatch|RedCardedInMatch|MatchWasSubbedOn))$|/reportteamremapper[0-9A-F]+/StreamedTable[0-9A-F]+/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/1/_remap0/InitialSurname)$|/Items/[0-9A-F]+/(binding/[A-Z][A-Za-z]+|[0-9A-F]+/binding/Name|[0-9A-F]+/2/3/1/Person/UniqueId|[0-9A-F]+/Player/SquadNumber)$|/group-table\d+/Items/[0-9A-F]+/([0-9A-F]+/)+(row/LeagueGames(Won|Drawn|Lost)|Team/LeagueTableName)$|^\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+/SpeakToVariables\d+/BindingVariables\d+(?:/[0-9A-F]+){0,4}/comp/Name$|/items0/[0-9A-F]+/1/([0-9A-F]+/(Team/Name|_remap0/(Home|Away)Team)|row/(HomeScore|AwayScore|AggregateHomeScore|AggregateAwayScore|ScoreType|HomeResultType|AwayResultType)|is(Home|Away)TeamGreyedOut)$|/PlayerReportHeaderRemapper[^/]*/([0-9A-F]/Person/(Name|DateOfBirth|PositionCombinedStringLong|SquadNumber)|[0-9A-F]/[0-9A-F]+/(Nation/Name|Team/Name)|PictureTeamRemapper\d+/[0-9A-F]/1/Person/UniqueId)$|/table\d+/Team/Club/DomesticDivision/SeasonTransferInfo/SeasonTransfers(In|Out)Players$|/frame-\d+/Team/Name$|/(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day[0-9A-F]+/(EventsList\d+/(day/Date|items\d+/[0-9A-F]+/Event/(EventType|MatchVenueShort|TeamOpponent/AbbreviatedName|Competition/ShortName))|day/HasDayPassed)$)",
            RegexOptions.Compiled);
        // FM26: …/MatchResult<n>/0/Fixture/Result; FM27: the report card's own ./<id>/Fixture/Result.
        // FM 27.2.1: under the card's variables, ./<id>/2/SpeakToVariables7/BindingVariables5/8/Fixture/Result.
        private static readonly Regex ReportResult = new(@"(/MatchResult\d+/0|^\./[0-9a-f]{32}[0-9A-F]+(?:/[0-9A-F]+/SpeakToVariables\d+/BindingVariables\d+/[0-9A-F]+)?)/Fixture/Result = \D{0,12}?(\d+)\s*[-–]\s*(\d+)(?!\d)", RegexOptions.Compiled);

        private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(30);
        private static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(2);

        internal static bool AutoSend = true;
        internal static bool SendOnKey = true;
        /// <summary>Send what FM Match Data reads by itself (0.11.0) — `[Sender] SendWhatMatchDataReads`.</summary>
        internal static bool FromMatchData = true;

        // FM Match Data hands the screens it read by itself here (FMMatchData/AppHandoff.cs —
        // keep the name and the shape alike): [why, line, line …], lines cut to LineFilter.
        private const string HandoffSlot = "FMPlugins.AppScreens.v1";
        /// <summary>0.13.0: matches FM Match Data read from the save file (FMMatchData/AppHandoff.cs PublishSaveMatches) — this plugin makes the queue.</summary>
        private const string SaveSlot = "FMPlugins.SaveMatches.v1";
        private static DateTime _nextHandoff;

        private sealed class Pending
        {
            public MatchDto Match = null!;
            public int HomeGoals, AwayGoals;
            public DateTime Since;
        }

        private static Pending? _pending;

        /// <summary>
        /// The report already sent, watched on (0.10.4): FM fills a report in stages — the ratings
        /// after the screen opens, the substitutes' rows as the list scrolls, the advanced team stats
        /// when "View Stats" is opened — and one send, the moment the report appeared, missed all of
        /// that (a match in the app with no ratings). While the same report stays on screen, a read
        /// that shows a rated row or a team stat not sent yet is sent again; the app fills, never overwrites.
        /// </summary>
        private sealed class Follow
        {
            /// <summary>The followed report's score; null when the follow began on a Player Stats screen, which shows none.</summary>
            public int? HomeGoals, AwayGoals;
            public int Sends;
            public DateTime Until;
            public readonly HashSet<string> Sent = new();
        }

        private static Follow? _follow;
        private static readonly TimeSpan FollowFor = TimeSpan.FromMinutes(15);
        // 0.10.10: FM Match Data's click-through reads every view of the report and every tab of the
        // Player Stats screen — each tab is one send, so 8 cut it short.
        private const int MaxFollowSends = 24, EnoughRated = 7, EnoughPlayerNumbers = 10;
        private static readonly TimeSpan RatingsWait = TimeSpan.FromSeconds(20);
        private static DateTime? _reportSeen;
        private static readonly Regex RatedRow = new(@"^(.*)/(?:row|binding)/TotalRating = ([0-9.]+)", RegexOptions.Compiled);
        /// <summary>A player's number on a stats table (FM27's Player Stats screen, the report tile's player stats).</summary>
        private static readonly Regex PlayerNumber = new(@"^(.*/Items/[0-9A-F]+/binding/[A-Za-z]+) = -?[0-9.]+$", RegexOptions.Compiled);
        /// <summary>FM27's Player Stats screen: a row's person — the screen binds no score.</summary>
        private static readonly Regex StatsScreenPerson = new(@"/Items/[0-9A-F]+/[0-9A-F]+/2/3/1/Person/UniqueId = ", RegexOptions.Compiled);

        /// <summary>
        /// What a report read holds that's worth sending: every row with a rating above 0, every team
        /// stat, and (0.10.10) every player number — a Player Stats tab adds columns to rows already sent.
        /// </summary>
        private static HashSet<string> Worth(List<string> lines)
        {
            var found = new HashSet<string>();
            foreach (var l in lines)
            {
                var m = RatedRow.Match(l);
                if (m.Success)
                {
                    if (double.TryParse(m.Groups[2].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var r) && r > 0) found.Add("r:" + m.Groups[1].Value);
                    continue;
                }
                var pn = PlayerNumber.Match(l);
                if (pn.Success) { found.Add("p:" + pn.Groups[1].Value); continue; }
                var eq = l.IndexOf(" = ", StringComparison.Ordinal);
                if (eq > 0 && l.IndexOf("Stats/", StringComparison.Ordinal) is var at && at >= 0 && at < eq) found.Add("s:" + l.Substring(0, eq));
            }
            return found;
        }

        /// <summary>A Player Stats screen (FM26's PlayerStatsExpanded, FM27's rated person rows): the app finds its match by the players.</summary>
        private static bool IsPlayerStatsScreen(List<string> lines) =>
            lines.Any(l => l.Contains("/PlayerStatsExpanded")) ||
            (lines.Any(l => StatsScreenPerson.IsMatch(l)) && lines.Any(l => RatedRow.IsMatch(l)));

        /// <summary>The score of a report on screen, if one is.</summary>
        private static (int Home, int Away)? ReportScore(List<string> lines)
        {
            foreach (var l in lines)
            {
                var m = ReportResult.Match(l);
                if (m.Success) return (int.Parse(m.Groups[2].Value), int.Parse(m.Groups[3].Value));
            }
            return null;
        }

        /// <summary>
        /// 0.10.10: INS on a report (or its Player Stats screen) follows it like a report read after the
        /// whistle, so the views and tabs FM Match Data's click-through opens next reach the app too.
        /// </summary>
        private static void FollowFromKey(List<string> lines)
        {
            if (!AutoSend) return;
            var score = ReportScore(lines);
            if (score == null && !IsPlayerStatsScreen(lines)) return;
            var f = _follow;
            var same = f != null && (score == null || (f.HomeGoals == score.Value.Home && f.AwayGoals == score.Value.Away));
            if (!same) f = _follow = new Follow { HomeGoals = score?.Home, AwayGoals = score?.Away };
            f!.Until = DateTime.UtcNow + FollowFor;
            foreach (var w in Worth(lines)) f.Sent.Add(w);
        }

        private static bool ScoreOnScreen(List<string> lines, int home, int away) => lines.Any(l =>
        {
            var m = ReportResult.Match(l);
            return m.Success && int.Parse(m.Groups[2].Value) == home && int.Parse(m.Groups[3].Value) == away;
        });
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
            if (FromMatchData)
                lock (typeof(AppDomain))
                    if (AppDomain.CurrentDomain.GetData(SaveSlot) is not System.Collections.Concurrent.ConcurrentQueue<string>)
                        AppDomain.CurrentDomain.SetData(SaveSlot, new System.Collections.Concurrent.ConcurrentQueue<string>());
            Plugin.Log.LogInfo($"Screen capture armed (auto-send after matches: {AutoSend}, send on key: {SendOnKey}, what FM Match Data reads by itself: {FromMatchData})");
        }

        /// <summary>From the match recorder at the final whistle.</summary>
        public static void MatchRecorded(MatchDto match, int homeGoals, int awayGoals)
        {
            if (!AutoSend) return;
            Flush("the next match started before its report was opened");
            _follow = null; _reportSeen = null;
            _pending = new Pending { Match = match, HomeGoals = homeGoals, AwayGoals = awayGoals, Since = DateTime.UtcNow };
            KeepPending(match);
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
                if (p != null && IsReportFor(lines, p)) { match = p.Match; _pending = null; ForgetPending(); }
                Send(lines, match, "key");
                FollowFromKey(lines);
            }
            catch (Exception e) { Plugin.Log.LogError("Sending the screen failed (game unaffected): " + e); }
        }

        private static void OnUpdate(object __instance)
        {
            TakeHandoffs();
            var p = _pending;
            if (p == null) { FollowUp(__instance); return; }
            try
            {
                var now = DateTime.UtcNow;
                if (now - p.Since > Timeout) { Flush("no Full-Time Report within 30 minutes"); return; }
                var key = Pointer(__instance);
                if (NextCheck.TryGetValue(key, out var next) && now < next) return;
                NextCheck[key] = now + CheckEvery;

                var lines = Collect(__instance);
                if (!IsReportFor(lines, p)) return;
                // The rows are bound before their ratings: wait for most of the XI to be rated
                // (20 s at most — a report that never rates is still sent).
                var worth = Worth(lines);
                var rated = worth.Count(w => w.StartsWith("r:", StringComparison.Ordinal));
                _reportSeen ??= now;
                if (rated < EnoughRated && now - _reportSeen.Value < RatingsWait) return;
                _pending = null; ForgetPending(); _reportSeen = null;
                _follow = new Follow { HomeGoals = p.HomeGoals, AwayGoals = p.AwayGoals, Until = now + FollowFor };
                foreach (var w in worth) _follow.Sent.Add(w);
                Plugin.Log.LogInfo($"Report read with {rated} rated player(s) — watching it for more (ratings, substitutes, View Stats)");
                Send(lines, p.Match, "auto");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Watching for the match report failed (game unaffected): " + e);
                Flush("error while reading the report");
            }
        }

        /// <summary>
        /// 0.11.0: what FM Match Data read by itself and stored as new — a table, the next matches,
        /// the squad as it scrolled, a profile, a report's views and its Player Stats tabs — is sent
        /// to the app as if INS had been pressed, so the key is no longer needed. A waiting match
        /// rides with its report; a report the follow already sent everything of is skipped.
        /// </summary>
        private static void TakeHandoffs()
        {
            if (!FromMatchData) return;
            var now = DateTime.UtcNow;
            if (now < _nextHandoff) return;
            _nextHandoff = now.AddMilliseconds(250);
            try
            {
                if (AppDomain.CurrentDomain.GetData(HandoffSlot) is not System.Collections.Concurrent.ConcurrentQueue<string[]> q) return;
                while (q.TryDequeue(out var item))
                {
                    if (item == null || item.Length < 2) continue;
                    var lines = item.Skip(1).ToList();
                    MatchDto? match = null;
                    var p = _pending;
                    if (p != null && IsReportFor(lines, p))
                    {
                        match = p.Match; _pending = null; ForgetPending(); _reportSeen = null;
                        _follow = new Follow { HomeGoals = p.HomeGoals, AwayGoals = p.AwayGoals, Until = now + FollowFor };
                        foreach (var w in Worth(lines)) _follow.Sent.Add(w);
                    }
                    else if (_follow is { } f && ((f.HomeGoals is int h && f.AwayGoals is int a && ScoreOnScreen(lines, h, a)) || IsPlayerStatsScreen(lines)))
                    {
                        // The followed report: only what the follow hasn't sent yet is worth a request.
                        var fresh = Worth(lines).Where(w => !f.Sent.Contains(w)).ToList();
                        if (fresh.Count == 0) continue;
                        foreach (var w in fresh) f.Sent.Add(w);
                    }
                    Send(lines, match, "fmd-" + item[0]);
                }
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is System.Collections.Concurrent.ConcurrentQueue<string> saved)
                    while (saved.TryDequeue(out var json)) MatchCapture.ReportSaveMatches(json);
            }
            catch (Exception e) { Plugin.Log.LogError("Sending what FM Match Data read failed (game unaffected): " + e.Message); }
        }

        /// <summary>The report already sent is still on screen and shows something new: sent again.</summary>
        private static void FollowUp(object bindings)
        {
            var f = _follow;
            if (f == null) return;
            try
            {
                var now = DateTime.UtcNow;
                if (now > f.Until || f.Sends >= MaxFollowSends) { _follow = null; return; }
                var key = Pointer(bindings);
                if (NextCheck.TryGetValue(key, out var next) && now < next) return;
                NextCheck[key] = now + CheckEvery;
                var lines = Collect(bindings);
                // The report itself (its score), or — 0.10.10 — its Player Stats screen, which binds no
                // score: the app finds that screen's match by the players and fills it, never overwrites.
                var onReport = f.HomeGoals is int h && f.AwayGoals is int a && ScoreOnScreen(lines, h, a);
                if (!onReport && !IsPlayerStatsScreen(lines)) return;
                var fresh = Worth(lines).Where(w => !f.Sent.Contains(w)).ToList();
                int rated = fresh.Count(w => w.StartsWith("r:", StringComparison.Ordinal)),
                    stats = fresh.Count(w => w.StartsWith("s:", StringComparison.Ordinal)),
                    numbers = fresh.Count(w => w.StartsWith("p:", StringComparison.Ordinal));
                // A few new numbers at a time aren't worth a request: a new rated row, a block of team
                // stats, or a new tab's player numbers.
                if (rated == 0 && stats < 6 && numbers < EnoughPlayerNumbers) return;
                foreach (var w in fresh) f.Sent.Add(w);
                f.Sends++;
                Plugin.Log.LogInfo($"The report shows more ({rated} more rated, {stats} more team stats, {numbers} more player numbers) — sending it again");
                Send(lines, null, "auto");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Following the match report failed (game unaffected): " + e);
                _follow = null;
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
            _pending = null; ForgetPending();
            Plugin.Log.LogWarning($"Sending the match without ratings: {why}");
            MatchCapture.Report(p.Match);
        }

        /// <summary>0.14.2: the match waiting for its report is kept on disk — FM closed a minute
        /// after the whistle used to lose it (it lived only in memory). The next start sends it.</summary>
        internal static string PendingFile = "";

        private static void KeepPending(MatchDto match)
        {
            if (PendingFile.Length == 0) return;
            try { File.WriteAllText(PendingFile, System.Text.Json.JsonSerializer.Serialize(match, TrackerClient.Json)); }
            catch (Exception e) { Plugin.Log.LogWarning("Couldn't keep the waiting match on disk: " + e.Message); }
        }

        private static void ForgetPending()
        {
            if (PendingFile.Length == 0) return;
            try { if (File.Exists(PendingFile)) File.Delete(PendingFile); } catch { }
        }

        /// <summary>At load: a match recorded before FM last closed, its report never read — sent now (no ratings;
        /// opening its report later fills them).</summary>
        internal static void SendLeftOver()
        {
            if (PendingFile.Length == 0 || !File.Exists(PendingFile)) return;
            try
            {
                var match = System.Text.Json.JsonSerializer.Deserialize<MatchDto>(File.ReadAllText(PendingFile), TrackerClient.Json);
                if (match != null)
                {
                    Plugin.Log.LogInfo($"Sending the match recorded before FM closed: {match.MatchDate} vs {match.Opponent} {match.GoalsFor}-{match.GoalsAgainst}");
                    MatchCapture.Report(match);
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("The match left from last time couldn't be read: " + e.Message); }
            ForgetPending();
        }

        private static IntPtr Pointer(object o)
        {
            try { return Refl.Get(o, "Pointer") is IntPtr ptr ? ptr : IntPtr.Zero; }
            catch { return IntPtr.Zero; }
        }
    }
}
