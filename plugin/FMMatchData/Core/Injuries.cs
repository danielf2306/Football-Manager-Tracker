using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>
    /// Injuries read from the Medical Centre (history.injuries). FM's lists show who is out
    /// now — not always everyone (the overview's "Nearing return" lists a few) — so an injury
    /// is never closed because a list left the player out: it's over once its expected return
    /// date has passed, or once he plays a recorded match after it began.
    /// </summary>
    public static class Injuries
    {
        private static DateTime? Date(string? s) =>
            DateTime.TryParseExact(s ?? "", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

        private static string Ymd(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        /// <summary>
        /// FM ids known to be the save's own players — its squad (also who left) and who played its
        /// matches; null while fewer than 11 are known (too few to tell whose list this is).
        /// </summary>
        private static HashSet<long>? OurIds(History h, string saveKey)
        {
            var ids = new HashSet<long>(h.Matches.Where(m => m.SaveKey == saveKey).SelectMany(m => m.Players).Where(p => p.FmId > 0).Select(p => (long)p.FmId!.Value));
            foreach (var s in h.Squads.Where(x => x.SaveKey == saveKey))
            {
                foreach (var p in s.Players) if (p.FmId > 0) ids.Add(p.FmId);
                foreach (var p in s.Former) if (p.FmId > 0) ids.Add(p.FmId);
            }
            return ids.Count >= 11 ? ids : null;
        }

        /// <summary>
        /// The injuries of OUR players among a screen's rows (0.23.15): any list row with an injury
        /// was stored — another club's squad list or medical page made its injured players ours.
        /// </summary>
        public static List<ScreenInjury> Ours(History h, string saveKey, List<ScreenInjury> screen) =>
            OurIds(h, saveKey) is { } ids ? screen.Where(i => ids.Contains(i.FmId)).ToList() : screen;

        /// <summary>One-off repair: stored injuries of players the save doesn't know. How many went.</summary>
        public static int DropForeign(History h)
        {
            var gone = 0;
            foreach (var save in h.Injuries.Select(i => i.SaveKey).Distinct().ToList())
                if (OurIds(h, save) is { } ids) gone += h.Injuries.RemoveAll(i => i.SaveKey == save && !ids.Contains(i.FmId));
            return gone;
        }

        public static StandingsResult Apply(History h, string saveKey, List<ScreenInjury> screen, string? today)
        {
            var r = new StandingsResult();
            Close(h, saveKey, today);
            var added = new List<StoredInjury>();
            var updated = 0;
            foreach (var s in screen.GroupBy(x => (x.FmId, x.Description)).Select(g => g.First()))
            {
                var open = h.Injuries.FirstOrDefault(i => i.SaveKey == saveKey && i.FmId == s.FmId && i.Recovered == null
                    && string.Equals(i.Description, s.Description, StringComparison.OrdinalIgnoreCase));
                var expectedReturn = s.ReturnDays is int days && Date(today) is DateTime t ? Ymd(t.AddDays(days)) : null;
                if (open == null)
                {
                    var i = new StoredInjury
                    {
                        SaveKey = saveKey, FmId = s.FmId, Name = s.Name, Description = s.Description, Since = today, Expected = s.Expected,
                        ExpectedReturn = expectedReturn, Duration = s.Duration, Severity = s.Severity, LastSeen = today,
                    };
                    h.Injuries.Add(i);
                    added.Add(i);
                    continue;
                }
                var before = (open.Expected, open.ExpectedReturn, open.Duration);
                open.Expected = s.Expected ?? open.Expected;
                open.ExpectedReturn = expectedReturn ?? open.ExpectedReturn;
                open.Duration = s.Duration ?? open.Duration;
                open.Severity = s.Severity ?? open.Severity;
                open.LastSeen = today ?? open.LastSeen;
                if (before != (open.Expected, open.ExpectedReturn, open.Duration)) updated++;
            }
            if (added.Count == 0 && updated == 0)
            {
                r.Status = "unchanged";
                r.Log = $"injuries: {screen.Count} on screen, nothing new";
                return r;
            }
            r.Status = "done";
            r.Log = $"injuries: {added.Count} new, {updated} updated" + (added.Count > 0 ? " — " + string.Join(", ", added.Select(a => $"{a.Name} ({a.Description})")) : "");
            if (added.Count <= 3)
                foreach (var a in added) r.Toasts.Add(($"Injured: {a.Name}", a.Description + (a.Expected != null ? $" · out {a.Expected}" : ""), "neg"));
            else
                r.Toasts.Add(("Injuries saved", $"{added.Count} players out: {string.Join(", ", added.Take(3).Select(a => a.Name))} +{added.Count - 3}.", "neg"));
            return r;
        }

        /// <summary>Closes the save's injuries whose expected return has passed, or whose player has played since.</summary>
        public static int Close(History h, string saveKey, string? today)
        {
            var now = Date(today);
            var closed = 0;
            foreach (var i in h.Injuries.Where(i => i.SaveKey == saveKey && i.Recovered == null))
            {
                var back = Date(i.ExpectedReturn);
                var played = h.Matches.Where(m => m.SaveKey == saveKey && string.CompareOrdinal(m.Date ?? "", i.Since ?? "9999") > 0)
                    .Where(m => m.Players.Any(p => p.FmId == i.FmId && (p.Minutes ?? 1) > 0))
                    .Select(m => m.Date).OrderBy(d => d, StringComparer.Ordinal).FirstOrDefault();
                if (played != null) { i.Recovered = played; closed++; }
                else if (back != null && now != null && now.Value > back.Value.AddDays(7)) { i.Recovered = Ymd(back.Value); closed++; }
            }
            return closed;
        }

        /// <summary>The save's players out now.</summary>
        public static List<StoredInjury> Current(History h, string saveKey, string? today)
        {
            Close(h, saveKey, today);
            return h.Injuries.Where(i => i.SaveKey == saveKey && i.Recovered == null).OrderBy(i => i.ExpectedReturn ?? "9999", StringComparer.Ordinal).ToList();
        }
    }
}
