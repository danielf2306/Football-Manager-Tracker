using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using ZstdSharp;

namespace FMMatchData.Core.Save
{
    /// <summary>A person a match frame names: his save index ("dref"), FM id and names.</summary>
    public sealed class SavePerson
    {
        public uint Dref;
        public int FmId;
        public string First = "", Last = "";
        /// <summary>The name FM shows when he has one ("Bruninho"), else null.</summary>
        public string? Common;
        public string Name => Common ?? (First.Length > 0 ? First + " " + Last : Last);
        /// <summary>"1996-03-11", or null when it wasn't where it should be (0.38.0).</summary>
        public string? BirthDate;
        // ── from his full record in the frame (matchday squad, manager, staff), else 0 / null ──
        /// <summary>FM's ids of his nation and his second one (SaveNations names the ones known).</summary>
        public int NationId, SecondNationId;
        /// <summary>cm.</summary>
        public int? Height;
        /// <summary>The frame holds his full record, not only his name.</summary>
        public bool Full;
    }

    /// <summary>A player of the match: shirt, side (0 home, 1 away), positions and minutes.</summary>
    public sealed class SaveLineupEntry
    {
        public uint Dref;
        public int Shirt, Side;
        public uint StartMask, FinalMask;
        public int On, Off, Red;
        public bool Started => StartMask != 0;
        public bool Played => StartMask != 0 || FinalMask != 0;
        /// <summary>His minutes on the pitch, the match being 90 (or 120 with extra time) long.</summary>
        public int Minutes(int full) => Played ? Math.Max(0, (Red != 0 ? Red : Off != 0 ? Off : full) - On) : 0;
    }

    /// <summary>One match frame of match_stats_cfg.</summary>
    public sealed class SaveMatchFrame
    {
        public int HomeRow, AwayRow;
        public string Date = "";
        public string? Competition, Stadium;
        public bool Friendly;
        public Dictionary<uint, SavePerson> People = new();
        public List<SaveLineupEntry> Lineup = new();
        /// <summary>The stage FM names ("Semi Final", "Upper Playoffs"), or null (0.38.0).</summary>
        public string? Stage;
        /// <summary>Each side's manager (his dref), or null — see SaveMatchFrames.Managers (0.38.0).</summary>
        public uint? HomeManager, AwayManager;
        /// <summary>90, or 120 when a change came after 100' (a sub in added time is 90+, never past 100).
        /// The fixture's own extra-time mark is the better answer when there is one.</summary>
        public int FullTime { get { foreach (var e in Lineup) if (e.Played && (e.On > 100 || e.Off > 100)) return 120; return 90; } }
    }

    /// <summary>
    /// match_stats_cfg — one zstd frame per match FM set up (the match engine's input): both clubs
    /// ("03 02 &lt;u32 row&gt;"), the kick-off (u32 minutes since 0001-01-01 at 11), the competition and
    /// ground (the first length-prefixed strings), every person with his FM id and names
    /// ("0b 02 &lt;dref&gt; 02 &lt;fm id&gt; 02 ffffffff first, last[, common]") and the line-up
    /// (17-byte "02 &lt;dref&gt; &lt;shirt&gt;&lt;side&gt; 02 &lt;start mask&gt; 02 &lt;final mask&gt;", minute off +67,
    /// on +71, red +74 — The Director's SaveMatches / FrameSquads). The club's own matches carry it all.
    /// </summary>
    public static class SaveMatchFrames
    {
        private static readonly byte[] Magic = { 0x28, 0xB5, 0x2F, 0xFD };

        /// <summary>The frames of the club (its row), from the block's bytes.</summary>
        public static List<SaveMatchFrame> Of(byte[] block, int clubRow)
        {
            var list = new List<SaveMatchFrame>();
            foreach (var f in Frames(block))
            {
                var clubs = Clubs(f);
                if (clubs.Count < 2 || (clubs[0] != clubRow && clubs[1] != clubRow)) continue;
                list.Add(Parse(f, clubs));
            }
            list.Sort((x, y) => string.CompareOrdinal(x.Date, y.Date));
            return list;
        }

        /// <summary>Every frame of one competition (0.38.0, the league's top scorers), parsed.</summary>
        public static List<SaveMatchFrame> OfCompetition(byte[] block, string competition)
        {
            var list = new List<SaveMatchFrame>();
            foreach (var f in Frames(block))
            {
                var clubs = Clubs(f);
                if (clubs.Count < 2) continue;
                var brief = Brief(f, clubs);
                if (brief.Friendly || !string.Equals(brief.Competition?.Trim(), competition, StringComparison.OrdinalIgnoreCase)) continue;
                list.Add(Parse(f, clubs));
            }
            return list;
        }

        public static IEnumerable<byte[]> Frames(byte[] block)
        {
            using var d = new Decompressor();
            for (int p = IndexOf(block, Magic, 0); p >= 0;)
            {
                int used = FrameSize(block, p);
                byte[]? data = null;
                if (used > 0)
                {
                    try { data = d.Unwrap(block.AsSpan(p, used)).ToArray(); } catch (Exception) { data = null; }
                }
                if (data == null) { p = IndexOf(block, Magic, p + 4); continue; }
                yield return data;
                int next = p + used;
                p = next + 4 <= block.Length && block.AsSpan(next, 4).SequenceEqual(Magic) ? next : IndexOf(block, Magic, p + 4);
            }
        }

        private static unsafe int FrameSize(byte[] b, int p)
        {
            fixed (byte* ptr = &b[p])
            {
                var n = ZstdSharp.Unsafe.Methods.ZSTD_findFrameCompressedSize(ptr, (nuint)(b.Length - p));
                return ZstdSharp.Unsafe.Methods.ZSTD_isError(n) ? -1 : (int)n;
            }
        }

        public static List<int> Clubs(byte[] f)
        {
            var list = new List<int>();
            int end = Math.Min(600, f.Length);
            for (int i = 0; i + 11 <= end && list.Count < 2;)
            {
                if (f[i] == 3 && f[i + 1] == 2 && f[i + 6] == 2) { list.Add((int)BitConverter.ToUInt32(f, i + 2)); i += 11; }
                else i++;
            }
            return list;
        }

        /// <summary>Clubs, day, friendly, competition and ground only — no people, no line-up.</summary>
        public static SaveMatchFrame Brief(byte[] f, List<int> clubs)
        {
            var m = new SaveMatchFrame { HomeRow = clubs[0], AwayRow = clubs[1] };
            try { m.Date = new DateTime(1, 1, 1).AddMinutes(BitConverter.ToUInt32(f, 11)).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); } catch (Exception) { }
            m.Friendly = f.Length > 19 && BitConverter.ToUInt32(f, 15) == 0;
            var strings = new List<string>();
            for (int i = 20; i < Math.Min(1500, f.Length - 4) && strings.Count < 3;)
            {
                if (Str(f, i, out var s, out var next) && s.Length >= 3) { strings.Add(s); i = next; }
                else i++;
            }
            if (strings.Count > 1) m.Competition = strings[1];
            if (strings.Count > 2) m.Stadium = strings[2];
            m.Stage = StageOf(f);
            return m;
        }

        /// <summary>
        /// The stage's name (0.38.0): the first string after the referee — the first person of the
        /// frame — closed by "02 ffffffff ffffffff" ("Semi Final", "Upper Playoffs").
        /// </summary>
        private static string? StageOf(byte[] f)
        {
            for (int i = 20; i < Math.Min(1500, f.Length - 16); i++)
            {
                if (!IsPerson(f, i)) continue;
                int at = i + 16;
                for (int k = 0; k < 3 && Str(f, at, out _, out var next); k++) at = next;
                for (int j = at; j < Math.Min(at + 120, f.Length - 9); j++)
                    if (Str(f, j, out var s, out var end) && s.Length >= 3 && end + 9 <= f.Length && f[end] == 2
                        && BitConverter.ToUInt32(f, end + 1) == uint.MaxValue && BitConverter.ToUInt32(f, end + 5) == uint.MaxValue) return s;
                return null;
            }
            return null;
        }

        private static bool IsPerson(byte[] f, int i) =>
            i + 16 <= f.Length && f[i] == 0x0B && f[i + 1] == 2 && f[i + 6] == 2 && f[i + 11] == 2 && BitConverter.ToUInt32(f, i + 12) == uint.MaxValue;

        public static SaveMatchFrame Parse(byte[] f, List<int> clubs)
        {
            var m = Brief(f, clubs);

            var order = new List<SavePerson>();
            for (int i = 0; i + 16 <= f.Length; i++)
            {
                if (!IsPerson(f, i)) continue;
                var p = new SavePerson { Dref = BitConverter.ToUInt32(f, i + 2), FmId = (int)BitConverter.ToUInt32(f, i + 7) };
                int at = i + 16;
                var names = new List<string>();
                while (names.Count < 3 && Str(f, at, out var s, out var next)) { names.Add(s); at = next; }
                if (names.Count < 2) continue;
                p.First = names[0]; p.Last = names[1];
                if (names.Count == 3) p.Common = names[2];
                Details(f, at, p);
                order.Add(p);
                // Named in a short record first, in his full one further on: the details are kept from either.
                if (!m.People.TryGetValue(p.Dref, out var had)) m.People[p.Dref] = p;
                else if (p.Full && !had.Full) m.People[p.Dref] = p;
            }

            var seen = new HashSet<uint>();
            for (int i = 0; i + 17 <= f.Length;)
            {
                if (f[i] != 2 || f[i + 7] != 2 || f[i + 12] != 2) { i++; continue; }
                var dref = BitConverter.ToUInt32(f, i + 1);
                var sideShirt = BitConverter.ToUInt16(f, i + 5);
                var start = BitConverter.ToUInt32(f, i + 8);
                var final = BitConverter.ToUInt32(f, i + 13);
                if (dref != uint.MaxValue && (sideShirt >> 8) <= 1 && !seen.Contains(dref) && ((start | final) & 0xFFCF8000u) == 0 && i + 74 < f.Length)
                {
                    seen.Add(dref);
                    m.Lineup.Add(new SaveLineupEntry
                    {
                        Dref = dref, Shirt = sideShirt & 0xFF, Side = sideShirt >> 8, StartMask = start, FinalMask = final,
                        Off = f[i + 67], On = f[i + 71], Red = f[i + 74],
                    });
                }
                i += 17;
            }
            Managers(m, order);
            return m;
        }

        /// <summary>
        /// The birth date and, in a full record, the nations and the height (0.38.0). After the names:
        /// (4 bytes without a common name) 10 bytes, the FM id again and the birth date as minutes since
        /// 0001-01-01, the unit of the kick-off. A full record goes on with "02 &lt;fm id&gt;", the shown and the
        /// short name, 7 bytes, his caps, nation, second nation (ffffffff = none), 8 bytes, the age and
        /// the birth date once more; the height (f32, metres) follows the short name's second spelling
        /// ("Glazer, O"). The three numbers right after the first birth date belong to the NAMES (where
        /// they come from), not to the player — never read as a nationality.
        /// </summary>
        private static void Details(byte[] f, int at, SavePerson p)
        {
            int q = at + (p.Common == null ? 14 : 10);
            if (q + 40 > f.Length || BitConverter.ToUInt32(f, q) != (uint)p.FmId) return;
            var born = BitConverter.ToUInt32(f, q + 4);
            p.BirthDate = Day(born);
            if (p.BirthDate == null || f[q + 30] != 2 || BitConverter.ToUInt32(f, q + 31) != (uint)p.FmId) return;
            if (!Str(f, q + 35, out _, out var a) || !Str(f, a, out var shortName, out a) || a + 32 > f.Length) return;
            if (BitConverter.ToUInt32(f, a + 28) != born) return;
            p.Full = true;
            p.NationId = Nation(BitConverter.ToUInt32(f, a + 11));
            p.SecondNationId = Nation(BitConverter.ToUInt32(f, a + 15));
            for (int i = a + 32; i < Math.Min(a + 1200, f.Length - 8); i++)
            {
                if (!Str(f, i, out var again, out var next) || !again.StartsWith(shortName, StringComparison.Ordinal) || next + 4 > f.Length) continue;
                var metres = BitConverter.ToSingle(f, next);
                var cm = (int)Math.Round(metres * 100);
                if (cm is >= 140 and <= 220 && Math.Abs(metres * 100 - cm) < 0.01) p.Height = cm;
                break;
            }

            static int Nation(uint id) => id is > 0 and < 100000 ? (int)id : 0;
        }

        /// <summary>A birth date held as minutes since 0001-01-01: a whole day between 1930 and 2060, else null.</summary>
        public static string? Day(uint minutes)
        {
            if (minutes % 1440 != 0) return null;
            var d = new DateTime(1, 1, 1).AddDays(minutes / 1440);
            return d.Year is >= 1930 and <= 2060 ? d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
        }

        /// <summary>
        /// Each side's manager (0.38.0). The frame lists a side as its matchday squad in short records,
        /// then full records: the manager first, his staff, the players. So the first full record after
        /// a run of a side's line-up is its manager — never someone in a line-up. SaveManagers checks
        /// the rule against the managers FM's reports gave before any is used.
        /// </summary>
        private static void Managers(SaveMatchFrame m, List<SavePerson> order)
        {
            var side = new Dictionary<uint, int>();
            foreach (var e in m.Lineup) side[e.Dref] = e.Side;
            int run = 0, of = -1;
            foreach (var p in order)
            {
                if (!p.Full && side.TryGetValue(p.Dref, out var s))
                {
                    run = s == of ? run + 1 : 1;
                    of = s;
                    continue;
                }
                if (p.Full && run >= 7 && !side.ContainsKey(p.Dref))
                {
                    if (of == 0) m.HomeManager ??= p.Dref; else m.AwayManager ??= p.Dref;
                }
                if (p.Full) run = 0;
            }
        }

        /// <summary>A "u32 length + UTF-8" string of 1–60 printable characters at `at`.</summary>
        private static bool Str(byte[] f, int at, out string s, out int next)
        {
            s = ""; next = at;
            if (at + 4 > f.Length) return false;
            var n = BitConverter.ToUInt32(f, at);
            if (n < 1 || n > 60 || at + 4 + n > f.Length) return false;
            for (int k = at + 4; k < at + 4 + n; k++) if (f[k] < 0x20 || f[k] == 0x7F) return false;
            try { s = new UTF8Encoding(false, true).GetString(f, at + 4, (int)n); } catch (Exception) { return false; }
            next = at + 4 + (int)n;
            return true;
        }

        private static int IndexOf(byte[] hay, byte[] needle, int from)
        {
            if (from >= hay.Length) return -1;
            var i = hay.AsSpan(from).IndexOf(needle);
            return i < 0 ? -1 : i + from;
        }
    }
}
