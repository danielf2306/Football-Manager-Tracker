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
    /// local history: score, venue, date, our players' goals and assists, their scorers.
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
            try
            {
                var controller = Refl.Get(__instance, "Controller");
                var rec = MatchReading.Read(controller);
                var date = MatchReading.ReadGameDate(controller, BindPath.ValueAt);
                var parsed = MatchParser.Parse(rec, date).Match;
                var fixture = HeadToHead.LastFixture;
                var competition = fixture.Competition.Length > 0 && ClubKey.Same(fixture.Opponent, parsed.Opponent) ? fixture.Competition
                    : !string.IsNullOrEmpty(parsed.Competition) ? parsed.Competition : null;

                var m = new StoredMatch
                {
                    Id = !string.IsNullOrEmpty(parsed.FmMatchId) ? "fm-" + parsed.FmMatchId : "fm-" + Guid.NewGuid().ToString("N"),
                    Club = MatchParser.OurTeamName(rec) ?? HeadToHead.LastClub,
                    Opponent = parsed.Opponent,
                    Competition = competition,
                    Date = date,
                    Season = Store.SeasonOf(date),
                    Venue = parsed.Venue,
                    GoalsFor = parsed.GoalsFor,
                    GoalsAgainst = parsed.GoalsAgainst,
                    Players = parsed.Players.Select(p => new StoredPlayer { Name = p.Name, Goals = p.Goals, Assists = p.Assists }).ToList(),
                    TheirScorers = parsed.OppositionGoalEvents.Select(g => g.ScorerName).Where(n => !string.IsNullOrWhiteSpace(n)).ToList(),
                    Source = "fm",
                    RecordedAt = DateTime.UtcNow.ToString("o"),
                };
                if (m.Opponent.Length == 0) { Plugin.Log.LogWarning("Recorder: the opponent's name wasn't found in the commentary — match not stored"); return; }
                var added = Data.Record(m);
                Plugin.Log.LogInfo(added
                    ? $"Recorded {m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent} ({m.Venue}{(m.Competition != null ? ", " + m.Competition : "")}, {date ?? "no date"}) → history.json"
                    : $"Already in the history: {m.Club} {m.GoalsFor}-{m.GoalsAgainst} {m.Opponent}");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Recorder failed (game unaffected): " + e);
            }
        }
    }
}
