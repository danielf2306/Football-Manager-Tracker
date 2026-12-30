using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace FMMatchData.Core.Save
{
    /// <summary>A player out injured now, as injury_manager lists him (every club's).</summary>
    public sealed class SaveInjuryNow
    {
        public uint Dref;
        /// <summary>The two dates FM keeps (yyyy-MM-dd): back in training, then fit — never before today.</summary>
        public string BackFrom = "", BackBy = "";
    }

    /// <summary>An injury event of the log (every injury since the save began): when, whose, at which club.</summary>
    public sealed class SaveInjuryEvent
    {
        public uint Dref;
        public string Date = "";
        public int ClubRow;
        /// <summary>Hurt in a match (the day's slot is the kick-off's) rather than in training.</summary>
        public bool InMatch;
        /// <summary>0 minor … 3 major — FM's InjurySeverity.</summary>
        public int Severity;
    }

    /// <summary>One of our players out injured, from the save (named through the season's match frames).</summary>
    public sealed class SaveInjury
    {
        public int FmId;
        public string Name = "";
        /// <summary>The day he was hurt (from the log), or null.</summary>
        public string? Since;
        public string BackFrom = "", BackBy = "";
        public bool InMatch;
        public int? Severity;
    }

    /// <summary>
    /// injury_manager (FM Match Data 0.36.0, learnt on the user's 2027/28 save against the Medical Centre:
    /// Glazer — shin splints, Major, hurt in training 12 Aug — and Toklomati — ankle ligaments, Major,
    /// hurt v Bnei Yehuda 5 Sep).
    /// It starts "03 01 'tad.' …", the count of players out now as a u32 at 12, then a 14-byte record
    /// each: 01, two dates (u16 day word + u16 year — the day word's low 9 bits the day of the year,
    /// the rest the time slot), the person's dref (u32), a flag byte. Further on, the log of every
    /// injury: 15-byte records 01, date, dref, club row (u32), in-a-match (0 / 1), severity (0–3).
    /// The injury's NAME isn't there (not found yet) — the Medical Centre's screen still gives it.
    /// </summary>
    public static class SaveInjuries
    {
        public static string? Ymd(int word, int year)
        {
            var doy = word & 0x1FF;
            if (year < 2000 || year > 2100 || doy < 1 || doy > 366) return null;
            return new DateTime(year, 1, 1).AddDays(doy - 1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        private static ushort U16(byte[] b, int i) => BitConverter.ToUInt16(b, i);
        private static uint U32(byte[] b, int i) => BitConverter.ToUInt32(b, i);

        /// <summary>The players out now — empty when the block doesn't read as the known shape.</summary>
        public static List<SaveInjuryNow> Current(byte[] b)
        {
            var list = new List<SaveInjuryNow>();
            if (b.Length < 16 || b[2] != (byte)'t' || b[3] != (byte)'a' || b[4] != (byte)'d') return list;
            var n = U32(b, 12);
            if (n > 200000 || 16 + n * 14L > b.Length) return list;
            for (var k = 0; k < n; k++)
            {
                var i = 16 + k * 14;
                if (b[i] != 1) return new List<SaveInjuryNow>();
                var from = Ymd(U16(b, i + 1), U16(b, i + 3));
                var by = Ymd(U16(b, i + 5), U16(b, i + 7));
                if (from == null || by == null) return new List<SaveInjuryNow>();
                list.Add(new SaveInjuryNow { Dref = U32(b, i + 9), BackFrom = from, BackBy = by });
            }
            return list;
        }

        private static bool LogAt(byte[] b, int i, out SaveInjuryEvent e)
        {
            e = null!;
            if (i < 0 || i + 15 > b.Length || b[i] != 1 || b[i + 13] > 1 || b[i + 14] > 9) return false;
            var date = Ymd(U16(b, i + 1), U16(b, i + 3));
            var club = U32(b, i + 9);
            if (date == null || club == 0 || club > 1_000_000) return false;
            e = new SaveInjuryEvent { Date = date, Dref = U32(b, i + 5), ClubRow = (int)club, InMatch = b[i + 13] == 1, Severity = b[i + 14] };
            return true;
        }

        /// <summary>
        /// The injury log: the longest run of 15-byte event records after the list of who is out now
        /// (8 in a row at least, so a stray match can't pass for it).
        /// </summary>
        public static List<SaveInjuryEvent> Log(byte[] b)
        {
            var best = new List<SaveInjuryEvent>();
            var start = 16 + (b.Length >= 16 ? (int)Math.Min(U32(b, 12), 200000u) * 14 : 0);
            for (var i = start; i + 15 * 8 <= b.Length; i++)
            {
                if (b[i] != 1) continue;
                var run = new List<SaveInjuryEvent>();
                var j = i;
                while (LogAt(b, j, out var e)) { run.Add(e); j += 15; }
                if (run.Count >= 8 && run.Count > best.Count) { best = run; i = j - 1; }
            }
            return best;
        }

        /// <summary>
        /// Our players out now: who the list names among the club's people (dref → FM id and name, from
        /// the season's match frames), unless the log's latest injury of his was at another club.
        /// </summary>
        public static List<SaveInjury> Ours(List<SaveInjuryNow> now, List<SaveInjuryEvent> log, IReadOnlyDictionary<uint, (int FmId, string Name)> ours, int clubRow, string? today)
        {
            var outList = new List<SaveInjury>();
            foreach (var n in now)
            {
                if (!ours.TryGetValue(n.Dref, out var p) || p.FmId <= 0) continue;
                var last = log.Where(e => e.Dref == n.Dref && (today == null || string.CompareOrdinal(e.Date, today) <= 0))
                    .OrderBy(e => e.Date, StringComparer.Ordinal).LastOrDefault();
                if (last != null && last.ClubRow != clubRow) continue;
                outList.Add(new SaveInjury
                {
                    FmId = p.FmId, Name = p.Name, Since = last?.Date, BackFrom = n.BackFrom, BackBy = n.BackBy,
                    InMatch = last?.InMatch ?? false, Severity = last?.Severity,
                });
            }
            return outList.GroupBy(i => i.FmId).Select(g => g.First()).ToList();
        }

        /// <summary>The description an injury from the save carries until a screen names it.</summary>
        public static string Placeholder(bool inMatch) => inMatch ? InMatchText : TrainingText;
        public const string InMatchText = "Injured in a match";
        public const string TrainingText = "Injured in training";
        public static bool IsPlaceholder(string? d) => d == InMatchText || d == TrainingText;
    }
}
