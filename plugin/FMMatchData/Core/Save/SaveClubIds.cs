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
