using System;
using System.Globalization;

namespace FMMatchData.Core.Save
{
    /// <summary>A player's contract as the save keeps it (FM Match Data 0.40.0).</summary>
    public sealed class SaveContract
    {
        /// <summary>"2026-06-08".</summary>
        public string? Start;
        /// <summary>"2029-05-31".</summary>
        public string End = "";
        /// <summary>The weekly wage in £ (FM holds money in pounds).</summary>
        public int? WeeklyPounds;
    }

    /// <summary>
    /// Contracts from game_db (0.40.0, learnt on the user's 2027/28 save against FM's Contract screen —
    /// Glazer 8/6/2026–31/5/2029 €727K p/a, Lavi 11/6/2026–31/5/2029 €1.45M, Zemura 1/7/2027–31/5/2031
    /// €1.61M). A person's record carries, 550–1050 bytes before its player part (SaveSquad.PersonAt):
    /// "ff 03 04 00 00 00 &lt;x&gt; 00 00 00 &lt;u16&gt; 00 00 &lt;u32&gt; ff×8 &lt;end: u16 day word, u16 year&gt; &lt;start&gt;
    /// &lt;k&gt; 00 &lt;k&gt; …" (up to 1,400 bytes back when blocks of other clubs come first) and, 55 bytes after the end date, past "7d 03 00 00 00 00 00 00", the weekly wage
    /// in £ as a u32 (12017 × 52 × 1.1641 = €727K); the club's row is the u16 at 47 ("7d 03" = 893).
    /// </summary>
    public static class SaveContracts
    {
        public const int LookBack = 1500;
        /// <summary>0.42.3: only "ff 03 04 00 00 00" — the byte after it varies (0, 2, 3, 4, 7 in the user's
        /// save; it was required to be 0, so most players' contracts were missed: 5 of 34).</summary>
        private static readonly byte[] Anchor = { 0xFF, 0x03, 0x04, 0, 0, 0 };

        /// <summary>
        /// The contract with <paramref name="clubRow"/>: a record can carry more blocks of this shape (Glazer
        /// three — ends 31/5/2029, 31/12/2029, 30/6/2029); the club's row sits as a u16 47 bytes past the
        /// end date (893 = Maccabi Haifa: "7d 03"). With no row given, the block that names any row before the wage.
        /// </summary>
        public static SaveContract? Before(byte[] b, int head, int floor, int clubRow = 0)
        {
            if (head < 0 || head > b.Length) return null;
            for (int a = Math.Min(head, b.Length) - 90; a >= Math.Max(floor, head - LookBack); a--)
            {
                if (a < 0 || a + 90 > b.Length) continue;
                bool hit = true;
                for (int k = 0; k < Anchor.Length; k++) if (b[a + k] != Anchor[k]) { hit = false; break; }
                if (!hit) continue;
                for (int k = 18; k < 26; k++) if (b[a + k] != 0xFF) { hit = false; break; }
                // "xx 00 xx" after the dates: 02 00 02 00 for Glazer / Lavi / Zemura, but 01 00 01 00, 03 00 03 00,
                // 0d 00 0d 00, 10 00 10 00, 03 00 03 40 … for the rest (0.42.3 — only 02 was taken before).
                if (!hit || b[a + 34] == 0 || b[a + 35] != 0 || b[a + 36] != b[a + 34]) continue;
                var end = Date(b, a + 26);
                if (end == null) continue;
                int e = a + 26;
                var row = BitConverter.ToUInt16(b, e + 47);
                if (clubRow > 0 ? row != clubRow : row == 0) continue;
                bool zeros = true;
                for (int z = 49; z < 55; z++) if (b[e + z] != 0) { zeros = false; break; }
                if (!zeros) continue;
                var w = BitConverter.ToInt32(b, e + 55);
                return new SaveContract { Start = Date(b, a + 30), End = end, WeeklyPounds = w > 0 && w < 5_000_000 ? w : null };
            }
            return null;
        }

        /// <summary>
        /// 0.43.0 — retired (the user's Dasa, who retired at the end of 2026/27): a person who stopped playing
        /// carries a contract block of the same shape whose "k 00 k" pair is "00 00 00 40" (Dasa: 29/5/2027–
        /// 31/5/2028, a new job's row, £196 a week; Eliyahu Balilti, no longer playing either, the same) — never
        /// seen on a player's contract. The start of the newest such block, when no playing contract (k ≠ 0)
        /// started later; else null.
        /// </summary>
        public static string? NonPlayingSince(byte[] b, int head, int floor)
        {
            if (head < 0 || head > b.Length) return null;
            string? staff = null, playing = null;
            for (int a = Math.Min(head, b.Length) - 90; a >= Math.Max(floor, head - LookBack); a--)
            {
                if (a < 0 || a + 90 > b.Length) continue;
                bool hit = true;
                for (int k = 0; k < Anchor.Length; k++) if (b[a + k] != Anchor[k]) { hit = false; break; }
                if (!hit) continue;
                for (int k = 18; k < 26; k++) if (b[a + k] != 0xFF) { hit = false; break; }
                if (!hit || Date(b, a + 26) == null) continue;
                int e = a + 26;
                bool zeros = true;
                for (int z = 49; z < 55; z++) if (b[e + z] != 0) { zeros = false; break; }
                if (!zeros) continue;
                var start = Date(b, a + 30);
                if (start == null) continue;
                bool isStaff = b[a + 34] == 0 && b[a + 35] == 0 && b[a + 36] == 0 && b[a + 37] == 0x40;
                bool isPlaying = b[a + 34] != 0 && b[a + 35] == 0 && b[a + 36] == b[a + 34];
                if (isStaff && (staff == null || string.CompareOrdinal(start, staff) > 0)) staff = start;
                else if (isPlaying && (playing == null || string.CompareOrdinal(start, playing) > 0)) playing = start;
            }
            return staff != null && (playing == null || string.CompareOrdinal(staff, playing) > 0) ? staff : null;
        }

        private static string? Date(byte[] b, int at)
        {
            var year = BitConverter.ToUInt16(b, at + 2);
            var doy = BitConverter.ToUInt16(b, at) & 0x1FF;
            if (year < 1990 || year > 2100 || doy < 1 || doy > (DateTime.IsLeapYear(year) ? 366 : 365)) return null;
            return new DateTime(year, 1, 1).AddDays(doy - 1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// The wage as FM's Contract screen shows it: a year of it in the shown currency (× rate), cut —
        /// not rounded — to three figures: "€727K p/a", "€1.45M p/a" (1,455,217), "€1.61M p/a" (1,616,420).
        /// </summary>
        public static string? WageText(int? weeklyPounds, double rate)
        {
            if (weeklyPounds is not int w || w <= 0) return null;
            var a = w * 52.0 * (rate > 0 ? rate : 1);
            var c = CultureInfo.InvariantCulture;
            string v;
            if (a >= 10_000_000) v = (Math.Floor(a / 100_000) / 10).ToString("0.#", c) + "M";
            else if (a >= 1_000_000) v = (Math.Floor(a / 10_000) / 100).ToString("0.##", c) + "M";
            else if (a >= 100_000) v = Math.Floor(a / 1_000).ToString("0", c) + "K";
            else if (a >= 1_000) v = (Math.Floor(a / 100) / 10).ToString("0.#", c) + "K";
            else v = Math.Floor(a).ToString("0", c);
            return "€" + v + " p/a";
        }

        /// <summary>"2029-05-31" → "31/5/2029", as FM's screen writes a date.</summary>
        public static string? Shown(string? ymd) =>
            ymd != null && DateTime.TryParseExact(ymd, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
                ? d.ToString("d/M/yyyy", CultureInfo.InvariantCulture) : null;
    }
}
