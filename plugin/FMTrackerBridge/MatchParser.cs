using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace FMTrackerBridge
{
    /// <summary>
    /// Turns a recorded match (MatchReading.MatchRec) into the app's MatchDto.
    /// Every rule here was checked against a real match log (Maccabi
    /// Petach-Tikva 0-8 Maccabi Haifa) and its full-time screenshots:
    ///
    ///   EventGoalScored      ids = [scorer, assister?], Team = scoring side
    ///   EventYellowCard      ids = [player]
    ///   EventSecondYellowCard / EventSentOff*  → red card
    ///   substitutions come under many kinds (EventSubstitution,
    ///     EventTripleSubstitution, EventSubbedOffPlayerOnHattrick,
    ///     EventReplacingInjuredPlayer, …) with players in varying order,
    ///     so "played" = the first 11 the game lists per team, plus any
    ///     bench player who shows up in any event.
    ///   Minutes: TimeSlice is ¼ s of match clock (breaks excluded). Every
    ///     goal is followed by exactly one restart kick-off; any other
    ///     kick-off starts a new period. The app stores 45+2 as 47, i.e.
    ///     period base + elapsed minute.
    ///
    /// Not here yet: ratings, positions, team stats — those come from the
    /// UI's binding tree.
    /// </summary>
    public static class MatchParser
    {
        private const int SlicesPerMinute = 240;
        private static readonly int[] PeriodBase = { 0, 45, 90, 105 };
        private static readonly int[] PeriodLength = { 45, 45, 15, 15 };

        public sealed class Result
        {
            public MatchDto Match = new();
            public List<string> Notes = new();
        }

        public static Result Parse(MatchReading.MatchRec r, string? gameDate)
        {
            var res = new Result();
            var ours = r.UserTeam;
            var theirs = 1 - ours;
            var ourSide = ours == 0 ? "Home" : "Away";
            var byId = r.Players.GroupBy(p => p.Id).ToDictionary(g => g.Key, g => g.First());
            var events = r.Events.OrderBy(e => e.TimeSlice).ToList();

            var m = res.Match;
            m.GoalsFor = ours == 0 ? r.HomeGoals : r.AwayGoals;
            m.GoalsAgainst = ours == 0 ? r.AwayGoals : r.HomeGoals;
            m.Venue = ours == 0 ? "home" : "away";
            m.MatchDate = gameDate;
            m.Opponent = TeamName(events, ourSide == "Home" ? "Away" : "Home") ?? "";
            m.FmMatchId = r.MatchId > 0 ? r.MatchId.ToString() : null;
            m.CompetitionType = string.IsNullOrEmpty(r.CompetitionType) ? null : r.CompetitionType;
            m.CompetitionId = r.CompetitionId > 0 ? r.CompetitionId : null;
            if (m.Opponent == "") res.Notes.Add("opponent name not found in commentary");

            // ── minutes ────────────────────────────────────────────────
            var periodStarts = PeriodStarts(events);
            int Minute(int slice)
            {
                var p = 0;
                while (p + 1 < periodStarts.Count && slice >= periodStarts[p + 1]) p++;
                var b = p < PeriodBase.Length ? PeriodBase[p] : PeriodBase[^1];
                return b + (slice - periodStarts[p]) / SlicesPerMinute + 1;
            }

            // ── who played ─────────────────────────────────────────────
            var squad = r.Players.Where(p => p.Team == ours).OrderBy(p => p.Order).ToList();
            var starters = new HashSet<int>(squad.Take(11).Select(p => p.Id));
            // A bench player only appears in events once he's on the pitch.
            var mentioned = new HashSet<int>(events.SelectMany(e => e.PlayerIds));
            var played = squad.Where(p => starters.Contains(p.Id) || mentioned.Contains(p.Id)).ToList();

            var lines = played.ToDictionary(p => p.Id, p => new PlayerLineDto
            {
                Name = AppName(p),
                FmId = p.Id > 0 ? p.Id : null,
                Started = starters.Contains(p.Id),
            });

            // ── subs & minutes ─────────────────────────────────────────
            // Sub events name the players in no fixed order, so decide per
            // player: on the pitch → going off; on the bench → coming on.
            var onPitch = new HashSet<int>(starters);
            var bench = new HashSet<int>(squad.Select(p => p.Id).Where(id => !starters.Contains(id)));
            var subOn = new Dictionary<int, int>();
            var subOff = new Dictionary<int, int>();
            foreach (var e in events)
            {
                var minute = Minute(e.TimeSlice);
                if (IsSubEvent(e.Kind))
                {
                    var offs = e.PlayerIds.Where(onPitch.Contains).ToList();
                    var ons = e.PlayerIds.Where(id => bench.Contains(id) && !subOn.ContainsKey(id)).ToList();
                    foreach (var id in offs) { onPitch.Remove(id); subOff[id] = minute; }
                    foreach (var id in ons) { onPitch.Add(id); subOn[id] = minute; }
                }
                else if (e.Kind == "EventSecondYellowCard" || e.Kind == "EventSentOff" || e.Kind.StartsWith("EventSentOffFor"))
                {
                    foreach (var id in e.PlayerIds.Take(1).Where(onPitch.Contains)) { onPitch.Remove(id); subOff[id] = minute; }
                }
            }
            var fullTime = periodStarts.Count > 2 ? 120 : 90;
            foreach (var (id, line) in lines)
            {
                // A bench player who played but whose sub event we didn't
                // recognise: his first appearance is the best estimate.
                if (!line.Started!.Value && !subOn.ContainsKey(id))
                {
                    var first = events.FirstOrDefault(e => e.PlayerIds.Contains(id));
                    if (first != null) subOn[id] = Minute(first.TimeSlice);
                }
                if (subOn.TryGetValue(id, out var on)) line.SubOnMinute = on;
                if (subOff.TryGetValue(id, out var off)) line.SubOffMinute = off;
                var from = line.SubOnMinute ?? 0;
                var to = line.SubOffMinute ?? fullTime;
                line.MinutesPlayed = Math.Clamp(Math.Min(to, fullTime) - Math.Min(from, fullTime), 0, fullTime);
            }

            // ── goals ──────────────────────────────────────────────────
            foreach (var e in events.Where(e => e.Kind == "EventGoalScored"))
            {
                var scorerId = e.PlayerIds.Length > 0 ? e.PlayerIds[0] : -1;
                var assistId = e.PlayerIds.Length > 1 ? e.PlayerIds[1] : -1;
                byId.TryGetValue(scorerId, out var scorer);
                var minute = Minute(e.TimeSlice);
                var penalty = Near(events, e.TimeSlice, k => k.StartsWith("EventScoredPenalty") || k == "EventScoredIllegalPenalty");
                // A goal credited to a player of the other side is an own goal.
                var ownGoal = (scorer != null && SideOf(scorer.Team) != e.Team)
                    || Near(events, e.TimeSlice, k => k == "EventOwnGoal" || k == "EventGoalieOwnGoal");

                if (e.Team == ourSide)
                {
                    var ge = new GoalEventDto
                    {
                        PlayerName = scorer != null ? AppName(scorer) : scorerId.ToString(),
                        Minute = minute,
                        IsPenalty = penalty,
                        IsOwnGoal = ownGoal,
                    };
                    if (!ownGoal && lines.TryGetValue(scorerId, out var sl)) sl.Goals++;
                    if (!ownGoal && assistId != -1 && byId.TryGetValue(assistId, out var assister) && assister.Team == ours)
                    {
                        ge.AssistPlayerName = AppName(assister);
                        if (lines.TryGetValue(assistId, out var al)) al.Assists++;
                    }
                    m.GoalEvents.Add(ge);
                }
                else if (!ownGoal)
                {
                    m.OppositionGoalEvents.Add(new OppositionGoalDto
                    {
                        ScorerName = scorer != null ? AppName(scorer) : scorerId.ToString(),
                        Minute = minute,
                        IsPenalty = penalty,
                    });
                }
            }

            // ── missed penalties (ours) ────────────────────────────────
            foreach (var e in events.Where(e => IsMissedPenalty(e.Kind)))
            {
                var take = events.LastOrDefault(x => x.Kind == "EventTakePenalty" && x.TimeSlice <= e.TimeSlice && e.TimeSlice - x.TimeSlice < SlicesPerMinute);
                var takerId = take?.PlayerIds.FirstOrDefault() ?? -1;
                if (byId.TryGetValue(takerId, out var taker) && taker.Team == ours)
                    m.GoalEvents.Add(new GoalEventDto { PlayerName = AppName(taker), Minute = Minute(e.TimeSlice), IsPenalty = true, IsPenaltyMissed = true });
            }

            // ── cards ──────────────────────────────────────────────────
            foreach (var e in events)
            {
                var id = e.PlayerIds.Length > 0 ? e.PlayerIds[0] : -1;
                if (!lines.TryGetValue(id, out var line)) continue;
                if (e.Kind == "EventYellowCard") line.YellowCards = 1;
                else if (e.Kind == "EventSecondYellowCard") { line.YellowCards = 1; line.RedCards = 1; }
                else if (e.Kind == "EventSentOff" || e.Kind.StartsWith("EventSentOffFor")) line.RedCards = 1;
            }

            // ── FM moments the app turns into pushes ───────────────────
            foreach (var e in events.Where(e => PushKinds.Contains(e.Kind)))
            {
                var id = e.PlayerIds.Length > 0 ? e.PlayerIds[0] : -1;
                if (byId.TryGetValue(id, out var who) && who.Team == ours)
                    m.FmEvents.Add(new FmEventDto { Kind = e.Kind, Minute = Minute(e.TimeSlice), FmId = id });
            }

            m.Players = lines.Values.ToList();
            m.Attendance = r.Attendance > 0 ? r.Attendance : null;
            m.MatchEvents = Compact(events, Minute);
            m.PenaltiesScored = m.GoalEvents.Count(g => g.IsPenalty && !g.IsPenaltyMissed && !g.IsOwnGoal);
            m.PenaltiesWon = m.GoalEvents.Count(g => g.IsPenalty && !g.IsOwnGoal);

            var scored = m.GoalEvents.Count(g => !g.IsPenaltyMissed);
            if (scored != m.GoalsFor) res.Notes.Add($"goal events ({scored}) ≠ score ({m.GoalsFor})");
            return res;

            string SideOf(int team) => team == 0 ? "Home" : "Away";
        }

        /// <summary>The whole commentary, each kind named once.</summary>
        private static MatchEventsDto Compact(List<MatchReading.EventRec> events, Func<int, int> minute)
        {
            var dto = new MatchEventsDto();
            var index = new Dictionary<string, int>();
            foreach (var e in events)
            {
                if (string.IsNullOrEmpty(e.Kind)) continue;
                if (!index.TryGetValue(e.Kind, out var k)) { k = dto.Kinds.Count; index[e.Kind] = k; dto.Kinds.Add(e.Kind); }
                var side = e.Team == "Home" ? 0 : e.Team == "Away" ? 1 : -1;
                var row = new int[4 + e.PlayerIds.Length];
                row[0] = e.TimeSlice; row[1] = minute(e.TimeSlice); row[2] = side; row[3] = k;
                Array.Copy(e.PlayerIds, 0, row, 4, e.PlayerIds.Length);
                dto.Rows.Add(row);
            }
            return dto;
        }

        /// <summary>Slice where each period starts: 0, then every kick-off that
        /// isn't the restart owed to a goal. The match clock skips the break,
        /// so a 45+2 goal and the second-half kick-off can be a minute apart —
        /// timing can't tell them apart, pairing can.</summary>
        private static List<int> PeriodStarts(List<MatchReading.EventRec> events)
        {
            var starts = new List<int> { 0 };
            var restartsOwed = 0;
            foreach (var e in events)
            {
                if (e.Kind == "EventGoalScored") { restartsOwed++; continue; }
                if (e.Kind != "EventKickOff") continue;
                if (restartsOwed > 0) { restartsOwed--; continue; }
                // Guard against a stray kick-off event mid-half.
                var p = starts.Count - 1;
                var minLength = (p < PeriodLength.Length ? PeriodLength[p] : 15) * SlicesPerMinute * 3 / 4;
                if (e.TimeSlice - starts[p] >= minLength) starts.Add(e.TimeSlice);
            }
            return starts;
        }

        private static bool Near(List<MatchReading.EventRec> events, int slice, Func<string, bool> kind) =>
            events.Any(x => Math.Abs(x.TimeSlice - slice) <= SlicesPerMinute / 2 && kind(x.Kind));

        /// <summary>Event kinds forwarded as fm_events (see src/pluginPushes.ts).</summary>
        private static readonly HashSet<string> PushKinds = new()
        {
            "EventPlayerInjuredForcedOff", "EventPlayerInjuredSentOff",
            "EventFirstEverGoalForClub", "EventScoredAgainstFormerClub",
        };

        /// <summary>Kinds seen carrying substitutions: EventSubstitution,
        /// EventDoubleSubstitution, EventTripleSubstitution(AtHalfTime),
        /// EventReplacingInjuredPlayer, EventSubbedOffPlayerOnHattrick, …
        /// plus an injured player leaving with no replacement.</summary>
        private static bool IsSubEvent(string kind) =>
            kind.Contains("Substitution") || kind.Contains("Replacing") || kind.Contains("SubbedOff")
            || kind == "EventPlayerInjuredForcedOff";

        private static bool IsMissedPenalty(string kind) =>
            kind.StartsWith("EventMissedPenalty") || kind.StartsWith("EventSavedPenalty") || kind == "EventSavesPenalty"
            || kind is "EventPenaltyHitsPost" or "EventPenaltyHitsBar" or "EventPenaltyHitOver" or "EventPenaltyHitWide";

        /// <summary>"O. Glazer" → "Glazer": the app keys players by the name
        /// the ratings panel shows, which drops the initial.</summary>
        public static string AppName(MatchReading.PlayerRec p)
        {
            var n = p.BillboardName.Trim();
            var m = Regex.Match(n, @"^\p{Lu}\.\s+(.+)$");
            if (m.Success) return m.Groups[1].Value;
            if (n.Length > 0) return n;
            var s = p.ShirtName.Trim();
            var comma = s.IndexOf(',');
            return comma > 0 ? s.Substring(0, comma) : s;
        }

        private static readonly Regex[] TeamPatterns =
        {
            new(@"^(?:Corner|Corner-kick|Free kick|Goal kick) to (.+?)[.!]*$"),
            new(@"^That'll be an? (.+?) (?:corner|free kick|throw)"),
            new(@"for a goal kick to (.+?)[.!]*$"),
            new(@"blew for an? (.+?) free kick"),
            new(@"will allow (.+?) to keep"),
            new(@"chance for (.+?) to do"),
            new(@"^(.+?) (?:are given|were awarded|are awarded) a free kick"),
        };

        /// <summary>The most common team name in restart commentary for a side —
        /// these lines use the short name the match screen shows.</summary>
        /// <summary>Our own club's name as the commentary calls it (the other side of Opponent).</summary>
        public static string? OurTeamName(MatchReading.MatchRec r) =>
            TeamName(r.Events.OrderBy(e => e.TimeSlice).ToList(), r.UserTeam == 0 ? "Home" : "Away");

        private static string? TeamName(List<MatchReading.EventRec> events, string side)
        {
            var counts = new Dictionary<string, int>();
            foreach (var e in events.Where(e => e.Team == side && e.PlayerIds.Length == 0))
                foreach (var re in TeamPatterns)
                {
                    var m = re.Match(e.Text);
                    if (!m.Success) continue;
                    var name = m.Groups[1].Value.Trim();
                    if (name.Length >= 3) counts[name] = counts.TryGetValue(name, out var c) ? c + 1 : 1;
                    break;
                }
            // Ties go to the shorter name — the one the match screen shows
            // ("Maccabi Petach-Tikva", not "Maccabi Ironi Petach-Tikva").
            return counts.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key.Length).Select(kv => kv.Key).FirstOrDefault();
        }

        /// <summary>FM's packed date (GameDate.Data1) → YYYY-MM-DD.
        /// year = v &gt;&gt; 17, day-of-year = (v &gt;&gt; 8) &amp; 0x1FF; checked against
        /// two match dates (6 and 13 Feb 2027).</summary>
        public static string? DecodeGameDate(long packed)
        {
            if (packed <= 0) return null;
            var year = (int)(packed >> 17);
            var dayOfYear = (int)((packed >> 8) & 0x1FF);
            if (year < 1900 || year > 2300 || dayOfYear < 1 || dayOfYear > 366) return null;
            return new DateTime(year, 1, 1).AddDays(dayOfYear - 1).ToString("yyyy-MM-dd");
        }
    }
}
