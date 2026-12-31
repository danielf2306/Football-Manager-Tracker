using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>
    /// The club's next matches from the save (FM Match Data 0.37.3) — no schedule screen needed.
    /// fix_man holds every fixture, the ones not played yet too (a head with no score record);
    /// match_stats_cfg names the competition of a match FM has already set up (not always for the
    /// later ones). The opponent is named from the learnt club rows; the list stops at the first
    /// club the history can't name yet, so a gap never makes the wrong match "next". Friendlies are
    /// left out (the app keeps none).
    /// </summary>
    public static class SaveSchedule
    {
        public const int Days = 60, Max = 8;

        public static Schedule? Upcoming(IEnumerable<SaveFixture> fixtures, IEnumerable<SaveFrameHead> heads, int clubRow,
            string? today, Func<int, string?> clubName, out string note)
        {
            note = "";
            if (today == null || !DateTime.TryParseExact(today, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t))
            { note = "the game date isn't known"; return null; }
            var until = t.AddDays(Days).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var headList = heads.ToList();
            var s = new Schedule { GameDate = today };
            var seen = new HashSet<string>();
            foreach (var f in fixtures.Where(f => !f.Played && string.CompareOrdinal(f.Date, today) >= 0 && string.CompareOrdinal(f.Date, until) <= 0)
                         .OrderBy(f => f.Date, StringComparer.Ordinal))
            {
                var home = f.HomeRow == clubRow;
                if (!home && f.AwayRow != clubRow) continue;
                var other = home ? f.AwayRow : f.HomeRow;
                if (!seen.Add($"{f.Date}|{other}")) continue;
                var head = headList.FirstOrDefault(x => x.Date == f.Date && x.HomeRow == f.HomeRow && x.AwayRow == f.AwayRow);
                if (head != null && (head.Friendly || Competitions.IsFriendly(head.Competition))) continue;
                var name = clubName(other);
                if (string.IsNullOrWhiteSpace(name)) { note = $"stops at {f.Date}: club #{other} isn't named yet (open its page or a table with it in FM)"; break; }
                s.Fixtures.Add(new ScheduleFixture
                {
                    Date = f.Date, Opponent = name!, Venue = home ? "home" : "away",
                    Competition = string.IsNullOrWhiteSpace(head?.Competition) ? null : head!.Competition,
                });
                if (s.Fixtures.Count >= Max) break;
            }
            return s.Fixtures.Count > 0 ? s : null;
        }

        /// <summary>
        /// The save names no kick-off and not always the competition: a fixture already stored for
        /// that day against that club keeps its own (a schedule screen read gave them).
        /// </summary>
        public static void KeepStored(Schedule s, IEnumerable<StoredFixture> stored)
        {
            var mine = stored.ToList();
            foreach (var f in s.Fixtures)
            {
                var had = mine.FirstOrDefault(x => x.Date == f.Date && ClubKey.Same(x.Opponent, f.Opponent));
                if (had == null) continue;
                f.Competition ??= had.Competition;
                f.Kickoff ??= had.Kickoff;
                f.Opponent = had.Opponent;
            }
        }
    }
}
