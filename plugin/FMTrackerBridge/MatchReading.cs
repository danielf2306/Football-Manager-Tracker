using System;
using System.Collections.Generic;
using System.Linq;

namespace FMTrackerBridge
{
    /// <summary>
    /// Reads a finished match off FM's match controller at the final whistle
    /// (FM.Match.FullTimeState): score, every player, every commentary event,
    /// and the in-game date. Split out of MatchRecorder so the standalone
    /// FMMatchData plugin compiles the very same reader (it links this file,
    /// MatchParser.cs, Models.cs and Refl.cs) — nothing here talks to the app.
    /// </summary>
    public static class MatchReading
    {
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

        public static MatchRec Read(object? controller)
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

        /// <summary>The in-game date from the binding tree — during a match the
        /// game date is the match day. "GameDate { Data1 = 265694249, … }".</summary>
        public static string? ReadGameDate(object? controller, Func<object?, string, string?> valueAt)
        {
            try
            {
                // FM26 binds game/CurrentGameDate; FM27 renamed it CurrentGameDay.
                var bindings = Refl.Get(controller, "m_bindingSubsystem");
                var text = valueAt(bindings, "game/CurrentGameDate")
                    ?? valueAt(bindings, "game/CurrentGameDay");
                var m = text == null ? null : System.Text.RegularExpressions.Regex.Match(text, @"Data1\s*=\s*(\d+)");
                return m != null && m.Success ? MatchParser.DecodeGameDate(long.Parse(m.Groups[1].Value)) : null;
            }
            catch { return null; }
        }
    }
}
