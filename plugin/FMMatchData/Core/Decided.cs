using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// How a match was settled beyond 90 minutes — the app's src/matchDecided.ts.
    /// Extra time: the whistle recorder plays a match of more than two periods
    /// as 120 minutes, so a player with more than 90 means it went to extra time
    /// (also for matches stored before StoredMatch.ExtraTime existed). Penalties:
    /// the report's shootout kicks (ReportParser.Shootout), ours first.
    /// </summary>
    public static class Decided
    {
        /// <summary>A player with more than 90 minutes (and no more than 130 — never a stray value).</summary>
        public static bool FromMinutes(IEnumerable<int?> minutes) => minutes.Any(m => m > 90 && m <= 130);

        public static bool ExtraTime(StoredMatch m) => m.ExtraTime ?? FromMinutes(m.Players.Select(p => p.Minutes));

        /// <summary>The shootout, ours first — only when both sides are known.</summary>
        public static (int For, int Against)? Pens(StoredMatch m) =>
            m.PensFor is int f && m.PensAgainst is int a && f >= 0 && a >= 0 ? (f, a) : null;

        /// <summary>
        /// "AET", "pens 4–3", "AET · pens 4–3" — null for a match settled in 90'.
        /// The shootout ours first, or home first beside a home-first score
        /// (the match page's title, the Dashboard's scoreboard).
        /// </summary>
        public static string? Label(StoredMatch m, bool homeFirst = false)
        {
            var parts = new List<string>();
            if (ExtraTime(m)) parts.Add("AET");
            if (Pens(m) is { } p)
            {
                var swap = homeFirst && m.Venue == "away";
                parts.Add($"pens {(swap ? p.Against : p.For)}–{(swap ? p.For : p.Against)}");
            }
            return parts.Count > 0 ? string.Join(" · ", parts) : null;
        }

        /// <summary>The label in brackets after a score ("3-2 (AET)"), or "".</summary>
        public static string Suffix(StoredMatch m) => Label(m) is { } l ? $" ({l})" : "";

        /// <summary>For a narrow score cell: "aet", "p 4-3", "aet p 4-3" — ours first; "" for 90'.</summary>
        public static string Short(StoredMatch m)
        {
            var parts = new List<string>();
            if (ExtraTime(m)) parts.Add("aet");
            if (Pens(m) is { } p) parts.Add($"p {p.For}-{p.Against}");
            return string.Join(" ", parts);
        }
    }
}
