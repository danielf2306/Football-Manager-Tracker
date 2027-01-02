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
    /// <summary>What game_db says of every team: row → FM id, and each club's names by FM id.</summary>
    public sealed class SaveClubTable
    {
        public Dictionary<int, long> Rows = new();
        public Dictionary<long, (string Name, string Short)> Names = new();

        /// <summary>The club's name by its row (a first team's row → its FM id → its club's names), or null.</summary>
        public string? NameOf(int row) => Rows.TryGetValue(row, out var id) && Names.TryGetValue(id, out var n) ? n.Name : null;
    }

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
        public static Dictionary<int, long> FromGameDb(System.IO.Stream s) => ScanGameDb(s).Rows;

        /// <summary>
        /// The team records (row → FM id) and, in the same pass, every club's name (0.42.0). A club
        /// record STARTS with its names — "&lt;u32 len&gt; name &lt;u32 len&gt; short name" — and ENDS with
        /// "&lt;u32 club&gt; &lt;FM id&gt; &lt;FM id&gt; 00 …", the next record's names 35 bytes after the first id
        /// (the user's clubs research: "Riga FC" / "Riga" … 47053664, then "FK Panevėžys"; a big club's
        /// record runs past 2 KB). So each names block found 35 bytes after an id pair starts a club,
        /// and the next such block gives that club's id.
        /// </summary>
        public static SaveClubTable ScanGameDb(System.IO.Stream s)
        {
            var t = new SaveClubTable();
            var bad = new HashSet<int>();
            const int Chunk = 8 << 20, Ahead = 256, Behind = 64, MaxRecord = 1 << 18;
            var buf = new byte[Chunk + Ahead + Behind];
            int have = 0, from = 0;
            long baseOff = 0;
            (string Name, string Short)? cur = null;
            long curAt = 0;
            while (true)
            {
                bool last = false;
                while (have < buf.Length)
                {
                    int got = s.Read(buf, have, buf.Length - have);
                    if (got <= 0) { last = true; break; }
                    have += got;
                }
                if (have <= from) break;
                int end = last ? have : have - Ahead;
                for (int n = from; n < end; n++)
                {
                    if (buf[n] == 0x64 && n + 2 < have && buf[n + 1] == 0xFF && buf[n + 2] == 0x24
                        && TeamAt(buf, n + 3, have, out var row, out var id))
                    {
                        if (t.Rows.TryGetValue(row, out var had)) { if (had != id) bad.Add(row); }
                        else t.Rows[row] = id;
                    }
                    uint l = BitConverter.ToUInt32(buf, n);
                    if (n < 35 || l == 0 || l > 80 || buf[n - 27] != 0) continue;
                    uint a = BitConverter.ToUInt32(buf, n - 35);
                    if (a == 0 || a == uint.MaxValue || a != BitConverter.ToUInt32(buf, n - 31)) continue;
                    if (!NamesAt(buf, n, have, out var name, out var shortName)) continue;
                    long at = baseOff + n;
                    if (cur != null && at - curAt <= MaxRecord && !t.Names.ContainsKey(a)) t.Names[a] = cur.Value;
                    cur = (name, shortName);
                    curAt = at;
                }
                if (last) break;
                int keepFrom = end - Behind;
                Buffer.BlockCopy(buf, keepFrom, buf, 0, have - keepFrom);
                baseOff += keepFrom;
                have -= keepFrom;
                from = Behind;
            }
            foreach (var r in bad) t.Rows.Remove(r);
            return t;
        }

        /// <summary>A club's names at `p`: "u32 len, UTF-8 name, u32 len, UTF-8 short name", both printable.</summary>
        public static bool NamesAt(byte[] b, int p, int len, out string name, out string shortName)
        {
            name = shortName = "";
            if (p + 8 > len) return false;
            int l1 = (int)BitConverter.ToUInt32(b, p);
            if (l1 < 1 || l1 > 80 || p + 8 + l1 > len) return false;
            int l2 = (int)BitConverter.ToUInt32(b, p + 4 + l1);
            if (l2 < 1 || l2 > 80 || p + 8 + l1 + l2 > len) return false;
            if (!Text(b, p + 4, l1, out name) || !Text(b, p + 8 + l1, l2, out shortName)) return false;
            return true;
        }

        private static readonly System.Text.UTF8Encoding Strict = new(false, true);

        private static bool Text(byte[] b, int at, int n, out string s)
        {
            s = "";
            try { s = Strict.GetString(b, at, n); } catch (Exception) { return false; }
            if (s.Length == 0 || !char.IsLetterOrDigit(s[0])) return false;
            bool letter = false;
            foreach (var c in s)
            {
                if (char.IsControl(c)) return false;
                if (char.IsLetter(c)) letter = true;
            }
            return letter;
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
