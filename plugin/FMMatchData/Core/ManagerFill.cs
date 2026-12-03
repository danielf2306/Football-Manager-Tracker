using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>
    /// A match with no opposing manager takes him from the other meetings with that club in the
    /// same save and season (0.29.3) — the app's src/managerFill.ts, keep the two alike. A match
    /// read from the save, or recorded at the whistle without its report, names no manager. The
    /// meeting just before and the one just after decide: one of them alone, or both the same man;
    /// two different men (a change of manager in between) leave it empty. An undated match only
    /// when every meeting names one man. A name given this way is marked (ManagerInferred): it
    /// never feeds another match, follows the meetings around it, and a report naming the man
    /// replaces it (MatchMerge). A name FM gave is never changed.
    /// </summary>
    public static class ManagerFill
    {
        private static bool Named(StoredMatch m) => !string.IsNullOrWhiteSpace(m.OpponentManager);
        private static bool Given(StoredMatch m) => Named(m) && m.ManagerInferred != true;
        private static string Day(StoredMatch m) => m.Date == null ? "" : m.Date.Length > 10 ? m.Date.Substring(0, 10) : m.Date;

        /// <summary>The manager for one match from the meetings around it, or null.</summary>
        public static string? FromMeetings(StoredMatch target, IEnumerable<StoredMatch> meetings)
        {
            var known = meetings.Where(m => !ReferenceEquals(m, target) && Given(m)).ToList();
            if (known.Count == 0) return null;
            string? One(List<StoredMatch> rows)
            {
                if (rows.Count == 0) return null;
                var keys = rows.Select(r => Bindings.NormName(r.OpponentManager)).Distinct().Count();
                return keys == 1 ? rows[0].OpponentManager!.Trim() : null;
            }
            var d = Day(target);
            var dated = known.Where(m => Day(m).Length > 0).OrderBy(Day, System.StringComparer.Ordinal).ToList();
            if (d.Length == 0 || dated.Count == 0) return One(known);
            var before = dated.LastOrDefault(m => string.CompareOrdinal(Day(m), d) <= 0);
            var after = dated.FirstOrDefault(m => string.CompareOrdinal(Day(m), d) > 0);
            return One(new[] { before, after }.Where(m => m != null).Select(m => m!).ToList());
        }

        /// <summary>Fills (or brings up to date) every inferred manager of the history; the number changed.</summary>
        public static int Apply(History h)
        {
            var changed = 0;
            var groups = h.Matches.Where(m => !string.IsNullOrEmpty(m.Opponent))
                .GroupBy(m => (m.SaveKey, m.Season ?? Store.SeasonOf(m.Date) ?? "", ClubKey.Of(m.Opponent)));
            foreach (var g in groups)
            {
                var list = g.ToList();
                if (!list.Any(Given)) continue;
                foreach (var m in list)
                {
                    if (Given(m)) continue;
                    var manager = FromMeetings(m, list);
                    if (manager == null || manager == m.OpponentManager?.Trim()) continue;
                    m.OpponentManager = manager;
                    m.ManagerInferred = true;
                    changed++;
                }
            }
            return changed;
        }
    }
}
