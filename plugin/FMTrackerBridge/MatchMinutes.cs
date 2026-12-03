using System;
using System.Collections.Generic;

namespace FMTrackerBridge
{
    /// <summary>
    /// The whistle recording's clock, pure (no game types) so FMMatchData links
    /// it and FMMatchData.Tests pins it. TimeSlice is ¼ s of match clock with
    /// the breaks left out; a minute is the period's base + the elapsed minute
    /// (45+2 → 47, as the app stores it).
    /// </summary>
    public static class MatchMinutes
    {
        public const int SlicesPerMinute = 240;
        public static readonly int[] PeriodBase = { 0, 45, 90, 105 };
        private static readonly int[] PeriodLength = { 45, 45, 15, 15 };

        /// <summary>One commentary event, as far as the clock cares.</summary>
        public struct Ev
        {
            public int Slice;
            public string Kind;
            public int Players;
            public Ev(int slice, string kind, int players) { Slice = slice; Kind = kind ?? ""; Players = players; }
        }

        /// <summary>Slice where each period starts: 0, then every kick-off that
        /// isn't the restart owed to a goal. The match clock skips the break,
        /// so a 45+2 goal and the second-half kick-off can be a minute apart —
        /// timing can't tell them apart, pairing can.</summary>
        public static List<int> PeriodStarts(IReadOnlyList<Ev> events)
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
                if (e.Slice - starts[p] >= minLength) starts.Add(e.Slice);
            }
            return starts;
        }

        public static int PeriodOf(IReadOnlyList<int> starts, int slice)
        {
            var p = 0;
            while (p + 1 < starts.Count && slice >= starts[p + 1]) p++;
            return p;
        }

        public static int Base(int period) => period < PeriodBase.Length ? PeriodBase[period] : PeriodBase[^1];

        public static int Minute(IReadOnlyList<int> starts, int slice)
        {
            var p = PeriodOf(starts, slice);
            return Base(p) + (slice - starts[p]) / SlicesPerMinute + 1;
        }

        public static bool IsSubEvent(string kind) =>
            kind.Contains("Substitution") || kind.Contains("Replacing") || kind.Contains("SubbedOff")
            || kind == "EventPlayerInjuredForcedOff";

        /// <summary>A change made in a break ("EventSubstitutionAtHalfTime")
        /// is logged on the clock of the period that just ended, a moment before
        /// the next kick-off — so a half-time change read 48' / 52' and one before
        /// extra time 96', where FM and the save say 45' / 90'. Such a change
        /// takes the next period's base: it is followed by nothing but other
        /// changes and play-less commentary up to the kick-off that starts the
        /// next period, within two minutes of clock.</summary>
        public static int SubMinute(IReadOnlyList<Ev> events, IReadOnlyList<int> starts, int index)
        {
            var e = events[index];
            var p = PeriodOf(starts, e.Slice);
            if (p + 1 >= starts.Count) return Minute(starts, e.Slice);
            var next = starts[p + 1];
            var atBreak = e.Kind.Contains("AtHalfTime") || e.Kind.Contains("BeforeExtraTime");
            if (!atBreak && next - e.Slice > 2 * SlicesPerMinute) return Minute(starts, e.Slice);
            if (!atBreak)
            {
                for (var j = index + 1; j < events.Count && events[j].Slice < next; j++)
                    if (!IsSubEvent(events[j].Kind) && !Breakish(events[j])) return Minute(starts, e.Slice);
            }
            return Base(p + 1);
        }

        /// <summary>Commentary that belongs to a break, not to play.</summary>
        private static bool Breakish(Ev e) =>
            e.Players == 0 || e.Kind.Contains("HalfTime") || e.Kind.EndsWith("Half") || e.Kind.Contains("FullTime")
            || e.Kind.Contains("ExtraTime") || e.Kind.Contains("Break");
    }
}
