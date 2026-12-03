using System;
using System.Collections.Generic;
using System.IO;

namespace FMMatchData.Core.Save
{
    /// <summary>A club's numbers of one match as the world database keeps them (its perspective first).</summary>
    public sealed class SaveTeamStatLine
    {
        public int OpponentRow;
        public string Date = "";
        public int PassesAttempted, PassesCompleted, TheirPassesAttempted, TheirPassesCompleted;
        public int Shots, TheirShots;
        public int Possession;
    }

    /// <summary>
    /// game_db (the world database, hundreds of MB) keeps every club's matches with their numbers:
    /// "&lt;u32 club row&gt; &lt;u32 opponent row&gt; &lt;date&gt;", 12 bytes, 16 × ff, 01, then u16s —
    /// passes attempted / completed (ours, theirs) at +47, shots (ours, theirs) at +55 — and
    /// possession at +91. Found by the user's Netanya match (589 / 519 and 455 / 379, 13 and 6
    /// shots, 58 %); the other u16s aren't known yet. Read as a stream, a piece at a time.
    /// </summary>
    public static class SaveTeamStats
    {
        public static List<SaveTeamStatLine> Scan(Stream gameDb, int clubRow, string? since = null)
        {
            var club = BitConverter.GetBytes((uint)clubRow);
            var found = new Dictionary<string, SaveTeamStatLine>();
            const int Chunk = 16 << 20, Keep = 256;
            var buf = new byte[Chunk + Keep];
            int have = 0;
            while (true)
            {
                bool last = false;
                while (have < buf.Length)
                {
                    int got = gameDb.Read(buf, have, buf.Length - have);
                    if (got <= 0) { last = true; break; }
                    have += got;
                }
                int scanEnd = last ? have : have - Keep;
                for (int at = 0; at < scanEnd;)
                {
                    int i = buf.AsSpan(at, scanEnd - at).IndexOf(club);
                    if (i < 0) break;
                    i += at;
                    if (i + 92 <= have && Read(buf, i) is { } line && (since == null || string.CompareOrdinal(line.Date, since) >= 0))
                        found[line.Date + "|" + line.OpponentRow] = line;
                    at = i + 1;
                }
                if (last) break;
                Buffer.BlockCopy(buf, have - Keep, buf, 0, Keep);
                have = Keep;
            }
            var list = new List<SaveTeamStatLine>(found.Values);
            list.Sort((x, y) => string.CompareOrdinal(x.Date, y.Date));
            return list;
        }

        /// <summary>The record at `i` (the club's row), or null when it isn't one.</summary>
        public static SaveTeamStatLine? Read(byte[] b, int i)
        {
            for (int k = 24; k < 40; k++) if (b[i + k] != 0xFF) return null;
            if (b[i + 40] != 0x01) return null;
            var date = SaveFixtures.Ymd(BitConverter.ToUInt16(b, i + 8), BitConverter.ToUInt16(b, i + 10));
            if (date == null) return null;
            int U(int at) => BitConverter.ToUInt16(b, i + at);
            var line = new SaveTeamStatLine
            {
                OpponentRow = (int)BitConverter.ToUInt32(b, i + 4), Date = date,
                PassesAttempted = U(47), PassesCompleted = U(49), TheirPassesAttempted = U(51), TheirPassesCompleted = U(53),
                Shots = U(55), TheirShots = U(57), Possession = b[i + 91],
            };
            if (line.PassesCompleted > line.PassesAttempted || line.TheirPassesCompleted > line.TheirPassesAttempted
                || line.Possession > 100 || line.Shots > 80 || line.TheirShots > 80) return null;
            return line;
        }
    }
}
