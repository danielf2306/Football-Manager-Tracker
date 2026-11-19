using System;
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
            var next = h.Fixtures.Where(f => f.SaveKey == saveKey && string.CompareOrdinal(f.Date, today) >= 0)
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
    }
}
