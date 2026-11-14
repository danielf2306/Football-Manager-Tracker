using System;
using System.Globalization;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// Which save FM is playing, worked out from FM itself — no name to type in. A save is
    /// the club you manage in one FM version, and its in-game date only moves forward. So the
    /// save is the one of the same club and FM version whose last match is on or before
    /// today's game date (and not more than MaxGapDays before it); of several, the one played
    /// most recently. None → a new save, created when its first match is recorded. A closed
    /// save (a finished career, closed in the Tracker's Data → Saves) is never picked — so a new
    /// career with the same club starts its own save instead of joining the old one.
    /// </summary>
    public static class SaveResolver
    {
        /// <summary>An in-game gap longer than this (more than a season) is a different save.</summary>
        public const int MaxGapDays = 400;

        private static DateTime? Parse(string? date) =>
            date != null && DateTime.TryParseExact(date.Length >= 10 ? date.Substring(0, 10) : date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

        public static DateTime? LastDate(History h, string saveKey) =>
            h.Matches.Where(m => m.SaveKey == saveKey).Select(m => Parse(m.Date)).Where(d => d != null).Max();

        /// <summary>
        /// The save this game is, or null when none fits (and <paramref name="create"/> is false).
        /// With <paramref name="create"/>, a fitting save is created and added to the history.
        /// </summary>
        public static SaveInfo? Resolve(History h, string club, string gameVersion, string? gameDate, bool create)
        {
            if (string.IsNullOrWhiteSpace(club)) return null;
            var ck = ClubKey.Of(club);
            var today = Parse(gameDate);
            var candidates = h.Saves
                .Where(s => !s.Closed && s.GameVersion == gameVersion && ClubKey.Of(s.Club) == ck)
                .Select(s => (Save: s, Last: LastDate(h, s.Key), Count: h.Matches.Count(m => m.SaveKey == s.Key)))
                .Where(c => today == null || c.Last == null || (c.Last <= today && (today.Value - c.Last.Value).TotalDays <= MaxGapDays))
                .OrderByDescending(c => c.Last.HasValue)
                .ThenByDescending(c => c.Last)
                .ThenByDescending(c => c.Count)
                .ToList();
            if (candidates.Count > 0) return candidates[0].Save;
            if (!create) return null;

            var name = $"{club} ({gameVersion})";
            for (var n = 2; h.Saves.Any(s => string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase)); n++) name = $"{club} ({gameVersion}) {n}";
            return Store.EnsureSave(h, "local-" + Guid.NewGuid().ToString("N").Substring(0, 12), name, gameVersion, club);
        }
    }
}
