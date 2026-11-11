using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.Json;
using HarmonyLib;
using static FMTrackerBridge.MatchReading;

namespace FMTrackerBridge
{
    /// <summary>
    /// Reads a finished match at the final whistle (FM.Match.FullTimeState
    /// .OnStateEnter, main thread). What the full-time snapshot proved is
    /// there:
    ///   Match.m_matchState      → HomeGoals / AwayGoals
    ///   Setup.MatchInfo         → userTeamId (0 = we're home), competition type/year
    ///   Setup.UniqueIds         → our club id, competition id, match id
    ///   Setup.Entities          → every player: FM unique id, shirt no., team, names
    ///   Match.m_commentaryEvents→ ~1500 events: type, team, time, player ids, text
    ///
    /// Writes, per match, to BepInEx/FMTrackerBridge/matches/:
    ///   match-&lt;ts&gt;.txt          readable report + the full event log
    ///   match-&lt;ts&gt;.preview.json the match as recorded (sent with its
    ///                          Full-Time Report — see ScreenCapture)
    /// and, once per session, the complete commentary-event enum.
    ///
    /// Ratings and team stats (possession, xG…) aren't on these objects — they
    /// live in the UI's binding tree, which BindingTreeDump writes alongside.
    /// </summary>
    public static class MatchRecorder
    {
        private const string Target = "FM.Match.FullTimeState";

        private static string _outDir = "";
        private static bool _dumpBindings;
        private static bool _enumWritten;

        public static void Install(Harmony harmony, string outDir, bool dumpBindings)
        {
            _outDir = outDir;
            _dumpBindings = dumpBindings;

            var enter = Refl.Method(Target + ":OnStateEnter");
            var exit = Refl.Method(Target + ":OnStateExit");
            if (enter == null)
            {
                Plugin.Log.LogWarning($"Match recorder: {Target}.OnStateEnter not found — an FM update (or a new FM) changed it?");
                return;
            }
            harmony.Patch(enter, postfix: new HarmonyMethod(typeof(MatchRecorder).GetMethod(nameof(OnEnter), BindingFlags.Static | BindingFlags.NonPublic)));
            // Leaving full time = the player has looked at the report, so the
            // UI has requested ratings/stats by then — the better moment for
            // the binding tree.
            if (exit != null && dumpBindings)
                harmony.Patch(exit, postfix: new HarmonyMethod(typeof(MatchRecorder).GetMethod(nameof(OnExit), BindingFlags.Static | BindingFlags.NonPublic)));
            Plugin.Log.LogInfo($"Match recorder armed on {Target} (binding dumps: {dumpBindings})");
        }

        private static string _lastStamp = "";

        private static void OnEnter(object __instance)
        {
            try
            {
                Directory.CreateDirectory(_outDir);
                _lastStamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
                var controller = Refl.Get(__instance, "Controller");
                var rec = MatchReading.Read(controller);

                var date = ReadGameDate(controller);
                var parsed = MatchParser.Parse(rec, date);
                File.WriteAllText(Path.Combine(_outDir, $"match-{_lastStamp}.txt"), Report(rec), Encoding.UTF8);
                File.WriteAllText(Path.Combine(_outDir, $"match-{_lastStamp}.preview.json"),
                    JsonSerializer.Serialize(Preview(rec, parsed), new JsonSerializerOptions(TrackerClient.Json) { WriteIndented = true }), Encoding.UTF8);
                if (!_enumWritten) { WriteEnums(controller); _enumWritten = true; }

                var us = rec.UserIsHome ? "home" : "away";
                Plugin.Log.LogInfo($"Match recorded: {rec.HomeGoals}-{rec.AwayGoals} (we were {us}) vs {parsed.Match.Opponent} on {date ?? "?"}, "
                    + $"{parsed.Match.Players.Count} played, {parsed.Match.GoalEvents.Count} goal events, {rec.Events.Count} events → matches/match-{_lastStamp}.txt"
                    + (parsed.Notes.Count > 0 ? "  ⚠ " + string.Join("; ", parsed.Notes) : ""));

                if (_dumpBindings) BindingTreeDump.Run(controller, Path.Combine(_outDir, $"bindings-enter-{_lastStamp}.txt"));
                ScreenCapture.MatchRecorded(parsed.Match, rec.HomeGoals, rec.AwayGoals);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Match recorder failed (game unaffected): " + e);
            }
        }

        private static void OnExit(object __instance)
        {
            try
            {
                var controller = Refl.Get(__instance, "Controller");
                BindingTreeDump.Run(controller, Path.Combine(_outDir, $"bindings-exit-{(_lastStamp == "" ? DateTime.Now.ToString("yyyyMMdd-HHmmss") : _lastStamp)}.txt"));
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Binding dump failed (game unaffected): " + e);
            }
        }

        // ── reading ──────────────────────────────────────────────────────

        // ── output ───────────────────────────────────────────────────────

        private static string Report(MatchRec r)
        {
            var sb = new StringBuilder();
            sb.AppendLine($"# FMTrackerBridge match record — {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            sb.AppendLine($"score {r.HomeGoals}-{r.AwayGoals}  period={r.Period}  userTeam={r.UserTeam} ({(r.UserIsHome ? "home" : "away")})");
            sb.AppendLine($"club={r.ClubId} competition={r.CompetitionId} type={r.CompetitionType} year={r.CompetitionYear} match={r.MatchId} stadium={r.StadiumId} attendance={r.Attendance}");
            sb.AppendLine();
            sb.AppendLine("## Players (team 0 = home, 1 = away; order as the game lists them)");
            foreach (var p in r.Players.OrderBy(p => p.Team).ThenBy(p => p.Order))
                sb.AppendLine($"  t{p.Team} #{p.Shirt,-3} id={p.Id,-11} {(p.Keeper ? "GK " : "   ")}{(p.Captain ? "(C) " : "")}{p.Name}   [shirt=\"{p.ShirtName}\" billboard=\"{p.BillboardName}\"]");
            sb.AppendLine();
            var names = r.Players.GroupBy(p => p.Id).ToDictionary(g => g.Key, g => g.First().Name);
            sb.AppendLine("## Event kinds in this match (count)");
            foreach (var g in r.Events.GroupBy(e => e.Kind).OrderByDescending(g => g.Count()))
                sb.AppendLine($"  {g.Count(),5}  {g.Key}");
            sb.AppendLine();
            sb.AppendLine("## All events  (raw minute | @time slice | team | kind | data1 | players | text)");
            foreach (var e in r.Events)
            {
                var who = string.Join(", ", e.PlayerIds.Select(id => names.TryGetValue(id, out var n) ? $"{n}#{id}" : id.ToString()));
                sb.AppendLine($"  {e.Minute,3}' @{e.TimeSlice,-6} {e.Team,-5} {e.Kind,-34} {e.Data1,5}  [{who}]  {e.Text}");
            }
            return sb.ToString();
        }

        /// <summary>The MatchDto this match becomes (not sent yet), plus the FM
        /// ids the server will key on later and the parser's warnings.</summary>
        private static object Preview(MatchRec r, MatchParser.Result parsed) => new
        {
            note = "As recorded at the final whistle. Sent to the app with the Full-Time Report's ratings and team stats (ScreenCapture).",
            warnings = parsed.Notes,
            match = parsed.Match,
            fm = new
            {
                r.MatchId, r.ClubId, r.CompetitionId, r.CompetitionType, r.CompetitionYear, r.StadiumId, r.Attendance,
                players = r.Players.Where(p => p.Team == r.UserTeam).OrderBy(p => p.Order)
                    .Select(p => new { p.Id, name = MatchParser.AppName(p), p.Shirt, p.Keeper, p.Captain }),
            },
        };

        private static string? ReadGameDate(object? controller) => MatchReading.ReadGameDate(controller, BindingTreeDump.ValueAt);

        /// <summary>Every value of the enums the parser will switch on — the
        /// type map cut them at 80.</summary>
        private static void WriteEnums(object? controller)
        {
            var names = new[] { "SI.MatchTypes.CommentaryEventDefinitions", "SI.Match.CommentaryEventFlags", "SI.Match.IncidentImportance", "FM.Match.FixtureTeam", "SI.Match.MatchEventPlayerTeams" };
            var sb = new StringBuilder();
            foreach (var n in names)
            {
                var t = Refl.FindType(n);
                sb.AppendLine($"## {n}");
                if (t == null || !t.IsEnum) { sb.AppendLine("  (not found)"); continue; }
                foreach (var v in Enum.GetValues(t)) sb.AppendLine($"  {Convert.ToInt64(v),6}  {v}");
                sb.AppendLine();
            }
            File.WriteAllText(Path.Combine(_outDir, "enums.txt"), sb.ToString(), Encoding.UTF8);
        }
    }
}
