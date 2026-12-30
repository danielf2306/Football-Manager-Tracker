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
    /// date has passed, once he plays a recorded match after it began, once he has another
    /// injury, or — FM having given no estimate — two weeks after a list last showed it.
    /// The app's twin is src/pluginInjuries.ts — keep the rules alike.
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

        /// <summary>
        /// The rows that say a player is out NOW (the app's currentInjuries). FM lists past injuries
        /// too — a player's or the squad's injury history — with a description like any other but
        /// no estimate, and each was stored as somebody out for good. A row counts when FM gives
        /// its expected return or marks it "(Current Injury)"; one with neither only when it names
        /// no time missed and the read holds one injury per player (a player has one at a time).
        /// </summary>
        public static List<ScreenInjury> CurrentRows(List<ScreenInjury> screen)
        {
            var history = screen.GroupBy(s => s.FmId).Any(g => g.Select(s => s.Description.ToLowerInvariant()).Distinct().Count() > 1);
            return screen.Where(s => s.ReturnDays != null || s.Expected != null || s.Marked || (!history && s.Duration == null)).ToList();
        }

        /// <summary>One-off repair: injuries FM gave no estimate for — read from an injury history. How many went.</summary>
        public static int DropPast(History h) => h.Injuries.RemoveAll(i => i.Expected == null && i.ExpectedReturn == null);

        /// <summary>Days an injury with no estimate stays open after it was last seen on a list.</summary>
        public const int StaleDays = 14;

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
                // An injury the save found (0.36.0) is this one: the screen gives it its name.
                var fromSave = open == null ? h.Injuries.FirstOrDefault(i => i.SaveKey == saveKey && i.FmId == s.FmId && i.Recovered == null
                    && Save.SaveInjuries.IsPlaceholder(i.Description)) : null;
                if (fromSave != null) { fromSave.Description = s.Description; open = fromSave; updated++; }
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
            if (added.Count > 0) Close(h, saveKey, today);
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

        /// <summary>
        /// Closes the save's injuries that are over: he has played since; FM's expected return is
        /// well past (as many days as the estimate was long when last seen, 2 at least, a week at
        /// most); with no estimate, two weeks without it on a list; or he has a newer injury.
        /// </summary>
        public static int Close(History h, string saveKey, string? today)
        {
            var now = Date(today);
            var closed = 0;
            var open = h.Injuries.Where(i => i.SaveKey == saveKey && i.Recovered == null).ToList();
            // One injury at a time: a player's newest open one stays, the others ended when it began.
            foreach (var g in open.GroupBy(i => i.FmId).Where(g => g.Count() > 1))
            {
                var newest = g.Select((i, n) => (i, n)).OrderBy(x => x.i.Since ?? "", StringComparer.Ordinal).ThenBy(x => x.n).Last().i;
                foreach (var i in g.Where(i => !ReferenceEquals(i, newest))) { i.Recovered = newest.Since ?? i.Since ?? today; closed++; }
            }
            foreach (var i in open.Where(i => i.Recovered == null))
            {
                var back = Date(i.ExpectedReturn);
                var played = h.Matches.Where(m => m.SaveKey == saveKey && string.CompareOrdinal(m.Date ?? "", i.Since ?? "9999") > 0)
                    .Where(m => m.Players.Any(p => p.FmId == i.FmId && (p.Minutes ?? 1) > 0))
                    .Select(m => m.Date).OrderBy(d => d, StringComparer.Ordinal).FirstOrDefault();
                if (played != null) { i.Recovered = played; closed++; continue; }
                if (now == null) continue;
                var seen = Date(i.LastSeen) ?? Date(i.Since);
                if (back != null)
                {
                    var grace = Math.Min(7, Math.Max(2, seen != null ? (int)(back.Value - seen.Value).TotalDays : 7));
                    if (now.Value > back.Value.AddDays(grace)) { i.Recovered = Ymd(back.Value); closed++; }
                }
                else if (seen != null && now.Value > seen.Value.AddDays(StaleDays)) { i.Recovered = Ymd(seen.Value); closed++; }
            }
            return closed;
        }

        /// <summary>
        /// Who the save says is out (0.36.0; the app's planSaveInjuries — keep alike). A player with an
        /// open injury keeps it (its expected return filled when it had none, seen today); anyone else
        /// gets one under a placeholder ("Injured in training") from the day the log says he was hurt,
        /// back by the save's first date. A player the save names (`known`) who isn't on its list is fit:
        /// his open injury ends today.
        /// </summary>
        public static StandingsResult ApplySave(History h, string saveKey, List<Save.SaveInjury> save, ICollection<int> known, string? today)
        {
            var r = new StandingsResult();
            // No Close first: an injury with no estimate would end as stale before the save says he's still out.
            var added = new List<StoredInjury>();
            int updated = 0, recovered = 0;
            foreach (var s in save)
            {
                var open = h.Injuries.Where(i => i.SaveKey == saveKey && i.FmId == s.FmId && i.Recovered == null)
                    .OrderBy(i => i.Since ?? "", StringComparer.Ordinal).LastOrDefault();
                // The save says he is still out: an injury of that day closed by time is open again.
                if (open == null && s.Since != null)
                {
                    open = h.Injuries.LastOrDefault(i => i.SaveKey == saveKey && i.FmId == s.FmId && i.Since == s.Since && i.Recovered != null);
                    if (open != null) { open.Recovered = null; updated++; }
                }
                if (open != null)
                {
                    var before = (open.ExpectedReturn, open.Severity, open.LastSeen);
                    if (open.ExpectedReturn == null || Save.SaveInjuries.IsPlaceholder(open.Description)) open.ExpectedReturn = s.BackFrom;
                    open.Severity ??= s.Severity;
                    open.LastSeen = today ?? open.LastSeen;
                    if (before.ExpectedReturn != open.ExpectedReturn || before.Severity != open.Severity) updated++;
                    continue;
                }
                var i = new StoredInjury
                {
                    SaveKey = saveKey, FmId = s.FmId, Name = s.Name, Description = Save.SaveInjuries.Placeholder(s.InMatch),
                    Since = s.Since ?? today, ExpectedReturn = s.BackFrom, Severity = s.Severity, LastSeen = today,
                };
                h.Injuries.Add(i);
                added.Add(i);
            }
            var out_ = new HashSet<long>(save.Select(s => (long)s.FmId));
            foreach (var i in h.Injuries.Where(i => i.SaveKey == saveKey && i.Recovered == null && known.Contains((int)i.FmId) && !out_.Contains(i.FmId)))
            {
                i.Recovered = today ?? i.LastSeen ?? i.Since;
                recovered++;
            }
            recovered += Close(h, saveKey, today);
            if (added.Count + updated + recovered == 0)
            {
                r.Status = "unchanged";
                r.Log = $"injuries: {save.Count} out in the save, nothing new";
                return r;
            }
            r.Status = "done";
            r.Log = $"injuries: {added.Count} new, {updated} updated, {recovered} fit again" + (added.Count > 0 ? " — " + string.Join(", ", added.Select(a => a.Name)) : "");
            if (added.Count <= 3)
                foreach (var a in added) r.Toasts.Add(($"Injured: {a.Name}", a.Description + (a.ExpectedReturn != null ? $" · back about {a.ExpectedReturn}" : ""), "neg"));
            else
                r.Toasts.Add(("Injuries found in the save", $"{added.Count} players out: {string.Join(", ", added.Take(3).Select(a => a.Name))} +{added.Count - 3}.", "neg"));
            return r;
        }

        /// <summary>The save's players out now.</summary>
        public static List<StoredInjury> Current(History h, string saveKey, string? today)
        {
            Close(h, saveKey, today);
            return h.Injuries.Where(i => i.SaveKey == saveKey && i.Recovered == null).OrderBy(i => i.ExpectedReturn ?? "9999", StringComparer.Ordinal).ToList();
        }
    }
}
