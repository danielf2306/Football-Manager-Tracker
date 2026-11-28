using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// FM27's match report has a side tile per club, titled by the club's short name —
    /// "MHFC Formation (IP)", or "MHFC Player Stats" once switched to the stats. A tile switched
    /// in one match stays switched in the next, so an away match can show the OPPONENT's
    /// "HJFC Player Stats" first (the home tile is on the left). Only our club's title may be
    /// clicked: the other club's Player Stats screen matches no stored match (0.24.5).
    /// </summary>
    public static class ReportTiles
    {
        /// <summary>The club's short name a tile title starts with ("MHFC" of "MHFC Player Stats").</summary>
        public static string Abbr(string plainTitle, string suffix)
        {
            var t = plainTitle.Trim();
            if (!t.EndsWith(suffix, StringComparison.Ordinal)) return "";
            return t.Substring(0, t.Length - suffix.Length).Trim();
        }

        /// <summary>
        /// Which of the "… Player Stats" titles (their short names) is ours: the short name of
        /// the tile whose dropdown offered "&lt;our club&gt; Stats"; else, leaving out the tiles
        /// that offered another club's stats, the one whose short name starts with our club's
        /// initials ("Maccabi Haifa" → "MH…") — or the only one left. -1 when it can't be told.
        /// </summary>
        public static int PickOurs(IReadOnlyList<string> abbrs, string? ourAbbr, IEnumerable<string> theirAbbrs, string club)
        {
            if (!string.IsNullOrEmpty(ourAbbr))
            {
                for (var i = 0; i < abbrs.Count; i++)
                    if (string.Equals(abbrs[i], ourAbbr, StringComparison.OrdinalIgnoreCase)) return i;
                return -1;
            }
            var theirs = new HashSet<string>(theirAbbrs.Where(a => a.Length > 0), StringComparer.OrdinalIgnoreCase);
            var left = Enumerable.Range(0, abbrs.Count).Where(i => abbrs[i].Length > 0 && !theirs.Contains(abbrs[i])).ToList();
            var initials = Initials(club);
            if (initials.Length > 1)
            {
                var byName = left.Where(i => abbrs[i].StartsWith(initials, StringComparison.OrdinalIgnoreCase)).ToList();
                if (byName.Count == 1) return byName[0];
                if (byName.Count > 1) return -1;
            }
            return theirs.Count > 0 && left.Count == 1 ? left[0] : -1;
        }

        /// <summary>"Maccabi Haifa" → "MH", "Hapoel Be'er-Sheva" → "HB".</summary>
        public static string Initials(string club) =>
            new string((club ?? "").Split(new[] { ' ', '.' }, StringSplitOptions.RemoveEmptyEntries)
                .Where(w => char.IsLetter(w[0])).Select(w => char.ToUpperInvariant(w[0])).ToArray());
    }
}
