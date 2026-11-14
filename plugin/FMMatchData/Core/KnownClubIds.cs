using System.Collections.Generic;

namespace FMMatchData.Core
{
    /// <summary>
    /// FM's ids of the Ligat Ha'Al clubs, for their crests before FM names them itself (it binds a
    /// club's id only for ours and the next opponent). Read off the user's game log (0.16.5): the
    /// FM27 Heb Stadiums mod lists each ground with its clubs' ids, and each id here agrees with the
    /// club's row in FM's database (rows climb with ids: Beitar row 885 / 1083 … Maccabi Tel-Aviv 897 /
    /// 1097; Bnei Sakhnin 10212 / 7860421 … Kiryat-Shmona 10223 / 7861687). An id FM names always wins.
    /// </summary>
    public static class KnownClubIds
    {
        private static readonly Dictionary<string, long> Ids = new()
        {
            [ClubKey.Of("Beitar Jerusalem")] = 1083,
            [ClubKey.Of("Hapoel Be'er-Sheva")] = 1085,
            [ClubKey.Of("Hapoel Haifa")] = 1087,
            [ClubKey.Of("Hapoel Petach-Tikva")] = 1089,
            [ClubKey.Of("Hapoel Tel-Aviv")] = 1090,
            [ClubKey.Of("Maccabi Haifa")] = 1093,
            [ClubKey.Of("Maccabi Netanya")] = 1095,
            [ClubKey.Of("Maccabi Petach-Tikva")] = 1096,
            [ClubKey.Of("Maccabi Tel-Aviv")] = 1097,
            [ClubKey.Of("Hapoel Jerusalem")] = 1300671,
            [ClubKey.Of("Bnei Sakhnin")] = 7860421,
            [ClubKey.Of("Hapoel Ramat-Gan")] = 7860423,
            [ClubKey.Of("Kiryat-Shmona")] = 7861687,
        };

        public static long? Of(string club) => Ids.TryGetValue(ClubKey.Of(club), out var id) ? id : null;
    }
}
