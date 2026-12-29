using System;
using System.Collections.Generic;
using System.Globalization;

namespace FMMatchData.Core.Save
{
    /// <summary>One goal of a fixture as the save keeps it (fix_man).</summary>
    public sealed class SaveGoal
    {
        /// <summary>The person's index in the save (a "dref") — the match frames name him.</summary>
        public uint Scorer;
        public uint? Assist;
        /// <summary>0 = the home side's goal, 1 = the away side's.</summary>
        public int Side;
        /// <summary>0 goal, 2 penalty, 3 a missed penalty (not a goal); others not seen yet.</summary>
        public int Kind;
        /// <summary>As FM shows it: the minute plus the minutes added (45+3 → 48).</summary>
        public int Minute;
        public bool Counts => Kind != 3;
    }

    /// <summary>A fixture of the club in the save — teams by database row, the score, the goals.</summary>
    public sealed class SaveFixture
    {
        public int HomeRow, AwayRow;
        /// <summary>"2027-04-03".</summary>
        public string Date = "";
        /// <summary>Null until played.</summary>
        public int? HomeGoals, AwayGoals;
        public bool ExtraTime;
        public int? HomePens, AwayPens;
        public int? Attendance;
        public List<SaveGoal> Goals = new();
        public bool Played => HomeGoals != null && AwayGoals != null;
    }

    /// <summary>
    /// fix_man — every fixture of the game world. A record ENDS with its teams and date
    /// ("&lt;u32 home row&gt; ff k 00 &lt;u32 away row&gt; ff k &lt;u16 day-of-year | flags&gt; &lt;u16 year&gt;");
    /// before them sit "01 1f &lt;4 bytes&gt;", the score (home: full time, after extra time, pens, ?;
    /// away the same; ff = none), the attendance, a second count, 4 bytes, the number of goal rows
    /// and 16 bytes per goal: scorer, assister (ffffffff = none), the clock (¼ s), side, kind,
    /// minute, minutes added. Checked against the user's whole 2026/27 season (85 of 86 goals to the
    /// minute — FM's own report showed the 86th a minute later).
    /// </summary>
    public static class SaveFixtures
    {
        /// <summary>Bytes between the last goal row and the head (12 in every played fixture read).</summary>
        public const int RecordGap = 12;

        public static string? Ymd(int dayWord, int year)
        {
            var doy = dayWord & 0x1FF;
            if (year < 2000 || year > 2100 || doy < 1 || doy > 366) return null;
            return new DateTime(year, 1, 1).AddDays(doy - 1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        /// <summary>Every fixture of a club (its database row) in fix_man, in date order.</summary>
        public static List<SaveFixture> Of(byte[] b, int clubRow)
        {
            var club = BitConverter.GetBytes((uint)clubRow);
            var found = new SortedDictionary<int, SaveFixture>();
            for (int at = 0; (at = IndexOf(b, club, at)) >= 0; at++)
            {
                // Home first: <club> ff k 00 <other> ff k <date>.
                if (at + 17 <= b.Length && b[at + 4] == 0xFF && b[at + 6] == 0 && b[at + 11] == 0xFF)
                    Add(b, at, at, found);
                // Away: <other> ff k 00 <club> ff k <date> — the head starts 7 bytes before.
                if (at >= 7 && at + 10 <= b.Length && b[at - 3] == 0xFF && b[at - 1] == 0 && b[at + 4] == 0xFF)
                    Add(b, at - 7, at - 7, found);
            }
            var list = new List<SaveFixture>(found.Values);
            list.Sort((x, y) => string.CompareOrdinal(x.Date, y.Date));
            return list;
        }

        /// <summary>The fixtures asked for (home row, away row, day), anywhere in fix_man — any club's
        /// (0.35.0, the league table from the save). One pass over the block.</summary>
        public static Dictionary<(int, int, string), SaveFixture> Index(byte[] b, ICollection<(int, int, string)> wanted)
        {
            var found = new Dictionary<(int, int, string), SaveFixture>();
            if (wanted.Count == 0) return found;
            for (int at = 0; at + 17 <= b.Length; at++)
            {
                if (b[at + 4] != 0xFF || b[at + 6] != 0 || b[at + 11] != 0xFF) continue;
                var date = Ymd(BitConverter.ToUInt16(b, at + 13), BitConverter.ToUInt16(b, at + 15));
                if (date == null) continue;
                var key = ((int)BitConverter.ToUInt32(b, at), (int)BitConverter.ToUInt32(b, at + 7), date);
                if (!wanted.Contains(key) || (found.TryGetValue(key, out var had) && had.Played)) continue;
                var f = new SaveFixture { HomeRow = key.Item1, AwayRow = key.Item2, Date = date };
                ReadRecord(b, at, f);
                found[key] = f;
            }
            return found;
        }

        private static void Add(byte[] b, int head, int key, SortedDictionary<int, SaveFixture> found)
        {
            if (found.ContainsKey(key) || head + 17 > b.Length) return;
            var date = Ymd(BitConverter.ToUInt16(b, head + 13), BitConverter.ToUInt16(b, head + 15));
            if (date == null) return;
            var f = new SaveFixture { HomeRow = (int)BitConverter.ToUInt32(b, head), AwayRow = (int)BitConverter.ToUInt32(b, head + 7), Date = date };
            ReadRecord(b, head, f);
            found[key] = f;
        }

        /// <summary>
        /// The score and goals stored before the head: the "01 1f" record whose goal rows end exactly
        /// 12 bytes before it (every played fixture of the user's season does). A fixture not played
        /// yet has no record of its own, and the nearest "01 1f" before it is ANOTHER fixture's — a
        /// save written on match day, before kick-off, gave our 2-0 against Hapoel Tel Aviv someone
        /// else's 2-1 (0.29.2).
        /// </summary>
        private static void ReadRecord(byte[] b, int head, SaveFixture f)
        {
            int best = -1;
            for (int i = head - 38; i >= Math.Max(0, head - 1500); i--)
            {
                if (b[i] != 0x01 || b[i + 1] != 0x1F || !ScoreLike(b, i + 6)) continue;
                var rows = BitConverter.ToUInt32(b, i + 26);
                if (rows <= 40 && i + 30 + 16 * (long)rows == head - RecordGap) { best = i; break; }
            }
            if (best < 0) return;
            int s = best + 6;
            int? V(int i) => b[i] == 0xFF ? null : b[i];
            var home = new[] { V(s), V(s + 1), V(s + 2) };
            var away = new[] { V(s + 4), V(s + 5), V(s + 6) };
            if (home[0] == null || away[0] == null) return;   // not played yet
            f.ExtraTime = home[1] != null && away[1] != null;
            f.HomeGoals = f.ExtraTime ? home[1] : home[0];
            f.AwayGoals = f.ExtraTime ? away[1] : away[0];
            if (home[2] != null && away[2] != null) { f.HomePens = home[2]; f.AwayPens = away[2]; }
            var att = BitConverter.ToUInt32(b, s + 8);
            if (att > 0 && att < 200000) f.Attendance = (int)att;
            var n = (int)BitConverter.ToUInt32(b, s + 20);
            int p = s + 24;
            if (n < 0 || n > 40 || p + 16 * n > head) return;
            for (int k = 0; k < n; k++, p += 16)
            {
                var assist = BitConverter.ToUInt32(b, p + 4);
                f.Goals.Add(new SaveGoal
                {
                    Scorer = BitConverter.ToUInt32(b, p),
                    Assist = assist == uint.MaxValue ? null : assist,
                    Side = b[p + 12], Kind = b[p + 13], Minute = b[p + 14] + b[p + 15],
                });
            }
        }

        /// <summary>"h ? ? ? a ? ? ?": each side's full-time goals a small number, the rest small or ff.</summary>
        private static bool ScoreLike(byte[] b, int s)
        {
            bool Ok(byte x) => x == 0xFF || x < 40;
            return b[s] < 40 && b[s + 4] < 40 && Ok(b[s + 1]) && Ok(b[s + 2]) && Ok(b[s + 5]) && Ok(b[s + 6]);
        }

        private static int IndexOf(byte[] hay, byte[] needle, int from)
        {
            if (from >= hay.Length) return -1;
            var i = hay.AsSpan(from).IndexOf(needle);
            return i < 0 ? -1 : i + from;
        }
    }
}
