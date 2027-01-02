using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// Whose id FM just named. Every tree binds "Human/Team/NextMatchOpponent/UniqueId" — an id
    /// without a name; the save's next fixture (read from FM's schedule tile) has the name. Paired
    /// only when nothing contradicts it: the club has no id yet and the id is no other club's.
    /// </summary>
    public static class ClubIdLearning
    {
        /// <summary>The club the next opponent's id belongs to, or null when it can't be told safely.</summary>
        public static string? NextOpponent(History h, string saveKey, long id, string? today)
        {
            if (id <= 0 || string.IsNullOrEmpty(today)) return null;
            // 0.34.11: never a fixture already played. On match day, after the whistle, FM's next
            // opponent is the NEXT club while today's fixture (Riga) still reads as "today or later" —
            // Riga was given Bnei Reineh's id, and with it their crest.
            var next = h.Fixtures.Where(f => f.SaveKey == saveKey && string.CompareOrdinal(f.Date, today) >= 0
                    && !h.Matches.Any(m => m.SaveKey == saveKey && m.Date == f.Date))
                .OrderBy(f => f.Date, StringComparer.Ordinal).FirstOrDefault();
            if (next == null || next.Opponent.Length == 0) return null;
            // A fixture list read long ago may miss a match arranged since: only a fixture of the coming three weeks.
            if (DateTime.TryParse(next.Date, out var d) && DateTime.TryParse(today, out var t) && (d - t).TotalDays > 21) return null;
            var key = ClubKey.Of(next.Opponent);
            if (key.Length == 0) return null;
            if (h.ClubIds.TryGetValue(key, out var has)) return null;            // already known (FM named it with the name)
            if (KnownClubIds.Of(next.Opponent) is long built && built != id) return null;
            if (h.ClubIds.Any(kv => kv.Value == id)) return null;                // that id is another club's
            return next.Opponent;
        }

        /// <summary>
        /// Repairs (0.34.11) what the match-day slip above left: a club X whose id was learnt while the
        /// club after it (Y, within three weeks) never got one — Y's id was taken by X. Such X ids are
        /// forgotten (learnt again when X is next up or its club page opens). Returns the clubs dropped.
        /// </summary>
        public static List<string> ForgetSlippedIds(History h)
        {
            var dropped = new List<string>();
            foreach (var save in h.Matches.Select(m => m.SaveKey).Concat(h.Fixtures.Select(f => f.SaveKey)).Distinct().ToList())
            {
                var line = h.Matches.Where(m => m.SaveKey == save && !string.IsNullOrEmpty(m.Date)).Select(m => (Date: m.Date!, m.Opponent))
                    .Concat(h.Fixtures.Where(f => f.SaveKey == save).Select(f => (f.Date, f.Opponent)))
                    .GroupBy(x => x.Date).Select(g => g.First()).OrderBy(x => x.Date, StringComparer.Ordinal).ToList();
                for (var i = 0; i + 1 < line.Count; i++)
                {
                    var (x, y) = (line[i], line[i + 1]);
                    var kx = ClubKey.Of(x.Opponent); var ky = ClubKey.Of(y.Opponent);
                    if (kx.Length == 0 || ky.Length == 0 || kx == ky) continue;
                    if (!DateTime.TryParse(x.Date, out var dx) || !DateTime.TryParse(y.Date, out var dy) || (dy - dx).TotalDays > 21) continue;
                    if (!h.ClubIds.ContainsKey(kx) || h.ClubIds.ContainsKey(ky) || KnownClubIds.Of(x.Opponent) != null) continue;
                    h.ClubIds.Remove(kx);
                    dropped.Add(x.Opponent);
                }
            }
            return dropped;
        }
    
        /// <summary>
        /// Before 0.42.1 a club's row / id could be learnt under a name with FM's link code still in
        /// front ("baaaacax… psv"). The code can't be cut out of a stored key reliably (it splits at
        /// "+" and "/"), so those entries are forgotten — learnt again from the next screen or from
        /// the save's own row table. Returns how many were dropped.
        /// </summary>
        public static int CleanLinkKeys(History h)
        {
            var n = 0;
            foreach (var k in h.ClubIds.Keys.Where(ClubKey.HasLinkCode).ToList()) { h.ClubIds.Remove(k); n++; }
            foreach (var k in h.ClubRows.Keys.Where(k => ClubKey.HasLinkCode(k.Substring(k.IndexOf('|') + 1))).ToList()) { h.ClubRows.Remove(k); n++; }
            return n;
        }
    }
}
