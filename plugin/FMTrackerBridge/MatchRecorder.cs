using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.Json;
using HarmonyLib;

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
                var rec = Read(controller);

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

        public sealed class PlayerRec
        {
            public int Id, Shirt, Team, Order;
            public bool Captain, Keeper;
            public string ShirtName = "", BillboardName = "";
            public string Name => !string.IsNullOrWhiteSpace(BillboardName) ? BillboardName : ShirtName;
        }

        public sealed class EventRec
        {
            public int TimeSlice, Data1;
            public string Kind = "", Team = "", Text = "", PlayerTeams = "";
            public int[] PlayerIds = Array.Empty<int>();
            // TimeSlice is a quarter-second of match time (5978.75 s ↔ slice 23915).
            public int Minute => TimeSlice / 240 + 1;
        }

        public sealed class MatchRec
        {
            public int HomeGoals, AwayGoals, UserTeam, CompetitionYear;
            public long MatchId;
            public int ClubId, CompetitionId, StadiumId, Attendance;
            public string CompetitionType = "", Period = "";
            public bool UserIsHome => UserTeam == 0;
            public List<PlayerRec> Players = new();
            public List<EventRec> Events = new();
        }

        private static MatchRec Read(object? controller)
        {
            var setup = Refl.Get(controller, "Setup");
            var match = Refl.Get(controller, "Match");
            var state = Refl.Get(match, "m_matchState");
            var info = Refl.Get(setup, "MatchInfo");
            var ids = Refl.Get(setup, "UniqueIds");
            var stadium = Refl.Get(Refl.Get(setup, "Stadium"), "stadiumSetupInfo");

            var rec = new MatchRec
            {
                HomeGoals = Refl.Int(state, "HomeGoals"),
                AwayGoals = Refl.Int(state, "AwayGoals"),
                Period = Refl.Str(state, "Period"),
                UserTeam = Refl.Int(info, "userTeamId"),
                CompetitionType = Refl.Str(info, "competitionType"),
                CompetitionYear = Refl.Int(info, "competitionYear"),
                ClubId = Refl.Int(ids, "teamUniqueId"),
                CompetitionId = Refl.Int(ids, "parentCompUniqueId"),
                MatchId = Refl.Get<long>(ids, "matchUniqueId") ?? 0,
                StadiumId = Refl.Int(stadium, "stadiumID"),
                Attendance = Refl.Int(stadium, "attendance"),
            };

            var order = 0;
            foreach (var e in Refl.Items(Refl.Get(setup, "Entities")))
            {
                if (Refl.Str(e, "kind") != "Player") continue;
                rec.Players.Add(new PlayerRec
                {
                    Id = Refl.Int(e, "uniqueID"),
                    Shirt = Refl.Int(e, "shirtNumber"),
                    Team = Refl.Int(e, "teamIndex"),
                    Order = order++,
                    Captain = Refl.Int(Refl.Get(e, "isCaptain"), "value") != 0,
                    Keeper = Refl.Int(Refl.Get(e, "isWearingGoalKeeperKit"), "value") != 0,
                    // BlittableString.ToString() marshals the native C string.
                    ShirtName = Refl.Get(e, "shirtName")?.ToString() ?? "",
                    BillboardName = Refl.Get(e, "billboardName")?.ToString() ?? "",
                });
            }

            foreach (var ev in Refl.Items(Refl.Get(match, "m_commentaryEvents")))
            {
                var past = Refl.Items(Refl.Get(ev, "TextPast")).FirstOrDefault()?.ToString();
                var present = Refl.Items(Refl.Get(ev, "TextPresent")).FirstOrDefault()?.ToString();
                rec.Events.Add(new EventRec
                {
                    TimeSlice = Refl.Int(ev, "TimeSlice"),
                    Data1 = Refl.Int(ev, "Data1"),
                    Kind = Refl.Str(ev, "CommentaryEventID"),
                    Team = Refl.Str(ev, "Team"),
                    PlayerTeams = Refl.Str(ev, "PlayerTeams"),
                    Text = string.IsNullOrEmpty(past) ? present ?? "" : past!,
                    PlayerIds = Refl.Items(Refl.Get(ev, "PlayerUniqueIDs")).Select(x => x is int i ? i : -1).Where(i => i != -1).ToArray(),
                });
            }
            return rec;
        }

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

        /// <summary>The in-game date from the binding tree — during a match the
        /// game date is the match day. "GameDate { Data1 = 265694249, … }".</summary>
        private static string? ReadGameDate(object? controller)
        {
            try
            {
                // FM26 binds game/CurrentGameDate; FM27 renamed it CurrentGameDay.
                var bindings = Refl.Get(controller, "m_bindingSubsystem");
                var text = BindingTreeDump.ValueAt(bindings, "game/CurrentGameDate")
                    ?? BindingTreeDump.ValueAt(bindings, "game/CurrentGameDay");
                var m = text == null ? null : System.Text.RegularExpressions.Regex.Match(text, @"Data1\s*=\s*(\d+)");
                return m != null && m.Success ? MatchParser.DecodeGameDate(long.Parse(m.Groups[1].Value)) : null;
            }
            catch { return null; }
        }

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
