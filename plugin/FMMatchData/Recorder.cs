using System;
using System.Linq;
using System.Reflection;
using FMMatchData.Core;
using FMTrackerBridge;
using HarmonyLib;

namespace FMMatchData
{
    /// <summary>
    /// At the final whistle (FM.Match.FullTimeState.OnStateEnter, the game's thread) reads the
    /// match with FMTrackerBridge's own reader and parser (linked files) and adds it to the
    /// local history: score, venue, date, every player of ours with his FM id, minutes,
    /// substitutions, cards, goals and assists, our goals (minute, assister, penalty, own goal)
    /// and theirs, the attendance (Core.MatchMerge.FromWhistle). Its Full-Time Report then
    /// adds the ratings and stats (ScreenWatcher).
    /// Keyed "fm-&lt;FM match id&gt;", so the same match is never stored twice (an app import
    /// of it carries the same id). Filed under the save Data.SaveFor finds (club + FM version +
    /// in-game date) — a new career gets its own save with its first match.
    /// </summary>
    internal static class Recorder
    {
        private const string Target = "FM.Match.FullTimeState";

        public static void Install(Harmony harmony)
        {
            var enter = Refl.Method(Target + ":OnStateEnter");
            if (enter == null)
            {
                Plugin.Log.LogWarning($"Recorder: {Target}.OnStateEnter not found — matches won't be recorded (an FM update changed it?)");
                return;
            }
            harmony.Patch(enter, postfix: new HarmonyMethod(typeof(Recorder).GetMethod(nameof(OnFullTime), BindingFlags.Static | BindingFlags.NonPublic)));
            Plugin.Log.LogInfo($"Recorder armed on {Target}");
        }

        private static void OnFullTime(object __instance)
        {
            HeadToHead.MatchOver();   // the whistle went: the report is the whole match from here on, and screens are read again
            try
            {
                var controller = Refl.Get(__instance, "Controller");
                var rec = MatchReading.Read(controller);
                var date = MatchReading.ReadGameDate(controller, BindPath.ValueAt);
                var parsed = MatchParser.Parse(rec, date).Match;
                var fixture = HeadToHead.LastFixture;
                var competition = fixture.Competition.Length > 0 && ClubKey.Same(fixture.Opponent, parsed.Opponent) ? fixture.Competition
                    : !string.IsNullOrEmpty(parsed.Competition) ? parsed.Competition
                    : Data.CompetitionOfFixture(date, parsed.Opponent);

                // 0.34.10: a friendly is left out entirely (the app keeps none) — not stored, its report
                // not waited for, read, scrolled or clicked through.
                if (Core.Competitions.IsFriendly(competition) || Core.Competitions.IsFriendly(rec.CompetitionType) || HeadToHead.NextIsFriendly)
                {
                    Plugin.Log.LogInfo($"A friendly ({parsed.Opponent} {rec.HomeGoals}-{rec.AwayGoals}) — not recorded; friendlies are left out");
                    return;
                }
                var m = MatchMerge.FromWhistle(parsed, MatchParser.OurTeamName(rec) ?? HeadToHead.LastClub, competition, date);
                if (m.Opponent.Length == 0) { Plugin.Log.LogWarning("Recorder: the opponent's name wasn't found in the commentary — match not stored"); return; }
                var result = Data.Record(m);
                if (result.StartsWith("foreign"))
                {
                    Plugin.Log.LogInfo($"Not recorded — {m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent} isn't your match ({result.Substring(9)})");
                    return;
                }
                Plugin.Log.LogInfo(result == "added"
                    ? $"Recorded {m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent} ({m.Venue}{(m.Competition != null ? ", " + m.Competition : "")}, {date ?? "no date"}) → history.json"
                    : $"Already in the history: {m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}");
                if (result == "added")
                {
                    if (date != null) Data.LastGameDay = date;
                    Data.NoteActivity("Match recorded", $"{m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}{(m.Competition != null ? " · " + m.Competition : "")}", "pos", "whistle");
                }
                // Its Full-Time Report completes it: ratings, both teams' stats, player numbers.
                ScreenWatcher.MatchRecorded(m.Id, rec.HomeGoals, rec.AwayGoals);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Recorder failed (game unaffected): " + e);
            }
        }
    }
}
