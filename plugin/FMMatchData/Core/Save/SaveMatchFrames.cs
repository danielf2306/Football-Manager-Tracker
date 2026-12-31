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
            return m;
        }

        public static SaveMatchFrame Parse(byte[] f, List<int> clubs)
        {
            var m = Brief(f, clubs);

            for (int i = 0; i + 15 <= f.Length; i++)
            {
                if (f[i] != 0x0B || f[i + 1] != 2 || f[i + 6] != 2 || f[i + 11] != 2 || BitConverter.ToUInt32(f, i + 12) != uint.MaxValue) continue;
                var p = new SavePerson { Dref = BitConverter.ToUInt32(f, i + 2), FmId = (int)BitConverter.ToUInt32(f, i + 7) };
                int at = i + 16;
                var names = new List<string>();
                while (names.Count < 3 && Str(f, at, out var s, out var next)) { names.Add(s); at = next; }
                if (names.Count < 2) continue;
                p.First = names[0]; p.Last = names[1];
                if (names.Count == 3) p.Common = names[2];
                if (!m.People.ContainsKey(p.Dref)) m.People[p.Dref] = p;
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
            return m;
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
