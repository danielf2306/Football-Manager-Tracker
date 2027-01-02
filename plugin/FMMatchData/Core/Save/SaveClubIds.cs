using System;
using System.Collections.Generic;

namespace FMMatchData.Core.Save
{
    /// <summary>
    /// Every club's FM id by its database row, from the save (FM Match Data 0.41.0). FM binds a club's
    /// id on screen only for ours and the next opponent, so other clubs had no crest — the logo packs
    /// name crests by id. play_fixture_manager keeps each ground with the clubs that play there:
    /// "&lt;name&gt; 03 02 &lt;u32 row&gt; 02 &lt;u32 FM id&gt; &lt;tag&gt; 00 01 …" — learnt on the user's 2027/28 save:
    /// 1,180 clubs, every known pair agrees (Maccabi Haifa 893 = 1093, Beitar 885 = 1083, Maccabi
    /// Tel-Aviv 897 = 1097; Roazhon Park → Rennes 733 = 884, Philips Stadion → PSV 840 = 1028,
    /// Vitality Stadium → Bournemouth 471 = 600), and ids climb with rows throughout. The rows come
    /// from the screens' team links (history.clubRows), so a club seen in any table gets its crest.
    /// </summary>
    public static class SaveClubIds
    {
        public const string Block = "play_fixture_manager";

        /// <summary>
        /// Every team of the world database (0.41.1): game_db keeps each team as "64 ff 24 &lt;u32 club&gt;
        /// &lt;name&gt; &lt;short name&gt; &lt;u32 row&gt; &lt;u32 FM id&gt; &lt;u32 FM id&gt; 0a 00", each name "u32 length, text, one
        /// byte" — a first team's are empty (its names are kept elsewhere), a B team's "FC Džiugas B".
        /// Learnt from the user's clubs research (CSKA Sofia 14720 = 22069955, Riga 19256 = 47053664,
        /// Bnei Sakhnin 10212 = 7860421; rows climb in file order).
        /// </summary>
        public static Dictionary<int, long> FromGameDb(System.IO.Stream s)
        {
            var map = new Dictionary<int, long>();
            var bad = new HashSet<int>();
            const int Chunk = 8 << 20, Keep = 256;
            var buf = new byte[Chunk + Keep];
            int have = 0;
            while (true)
            {
                bool last = false;
                while (have < buf.Length)
                {
                    int got = s.Read(buf, have, buf.Length - have);
                    if (got <= 0) { last = true; break; }
                    have += got;
                }
                if (have == 0) break;
                int end = last ? have : have - Keep;
                var span = new ReadOnlySpan<byte>(buf, 0, have);
                for (int from = 0; from < end;)
                {
                    int i = span.Slice(from, end - from).IndexOf(Marker);
                    if (i < 0) break;
                    i += from;
                    from = i + 1;
                    if (TeamAt(buf, i + Marker.Length, have, out var row, out var id))
                    {
                        if (map.TryGetValue(row, out var had)) { if (had != id) bad.Add(row); }
                        else map[row] = id;
                    }
                }
                if (last) break;
                Buffer.BlockCopy(buf, have - Keep, buf, 0, Keep);
                have = Keep;
            }
            foreach (var r in bad) map.Remove(r);
            return map;
        }

        private static readonly byte[] Marker = { 0x64, 0xFF, 0x24 };

        /// <summary>The row and FM id of the team record whose club index starts at `p` (just past the marker).</summary>
        public static bool TeamAt(byte[] b, int p, int len, out int row, out long id)
        {
            row = 0; id = 0;
            int q = p + 4;
            // Name and short name: "u32 length, text, one byte" each (a first team's are empty).
            for (int n = 0; n < 2; n++)
            {
                if (q + 4 > len) return false;
                uint l = BitConverter.ToUInt32(b, q);
                if (l > 80) return false;
                q += 4 + (int)l + 1;
            }
            if (q + 14 > len) return false;
            uint r = BitConverter.ToUInt32(b, q), a = BitConverter.ToUInt32(b, q + 4), c = BitConverter.ToUInt32(b, q + 8);
            if (a != c || a == 0 || a == uint.MaxValue || r == 0 || r >= 5_000_000 || b[q + 12] != 0x0A || b[q + 13] != 0x00) return false;
            row = (int)r; id = a;
            return true;
        }

        /// <summary>Row → FM id; a row read with two different ids is left out.</summary>
        public static Dictionary<int, long> Of(byte[] b)
        {
            var map = new Dictionary<int, long>();
            var bad = new HashSet<int>();
            for (int i = 0; i + 14 <= b.Length; i++)
            {
                if (b[i] != 0x03 || b[i + 1] != 0x02 || b[i + 6] != 0x02 || b[i + 12] != 0x00 || b[i + 13] != 0x01) continue;
                long row = BitConverter.ToUInt32(b, i + 2);
                long id = BitConverter.ToUInt32(b, i + 7);
                if (row <= 0 || row >= 5_000_000 || id <= 0 || id == uint.MaxValue) continue;
                var r = (int)row;
                if (map.TryGetValue(r, out var had)) { if (had != id) bad.Add(r); continue; }
                map[r] = id;
            }
            foreach (var r in bad) map.Remove(r);
            return map;
        }
    }
}
