using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core
{
    /// <summary>Two names in a save that look like one player.</summary>
    public sealed class SuspectPair
    {
        /// <summary>The name to keep (more appearances, or the one with an FM id) and the one to fold into it.</summary>
        public string Keep = "", Merge = "";
        public int KeepApps, MergeApps;
        public string Reason = "";
        /// <summary>Same FM id, or the same name but for accents / case — near certain.</summary>
        public bool Sure;
    }

    /// <summary>
    /// Fixing the data from inside FM (phase 5, SCOPE.md) — the app's similar-name prompt,
    /// "Merge two players", match edit / delete / restore, the foreign-match check and the
    /// Hall of Fame. Pure: Data.cs runs these under its lock and saves.
    /// </summary>
    public static class DataFixes
    {
        // ── names ────────────────────────────────────────────────────────

        private static string Pair(string a, string b)
        {
            var x = NormName(a); var y = NormName(b);
            return string.CompareOrdinal(x, y) <= 0 ? x + "|" + y : y + "|" + x;
        }

        public static bool IsNotSame(History h, string a, string b)
        {
            var key = Pair(a, b);
            return h.NotSame.Any(p => p.Count == 2 && Pair(p[0], p[1]) == key);
        }

        /// <summary>Levenshtein distance (small names — plain DP).</summary>
        public static int Distance(string a, string b)
        {
            var d = new int[a.Length + 1, b.Length + 1];
            for (var i = 0; i <= a.Length; i++) d[i, 0] = i;
            for (var j = 0; j <= b.Length; j++) d[0, j] = j;
            for (var i = 1; i <= a.Length; i++)
                for (var j = 1; j <= b.Length; j++)
                    d[i, j] = Math.Min(Math.Min(d[i - 1, j] + 1, d[i, j - 1] + 1), d[i - 1, j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
            return d[a.Length, b.Length];
        }

        /// <summary>"Pedro Brazão" / "Brazão" / "P. Brazão" — one is the other's surname (with or without the initial that fits).</summary>
        public static bool SurnameMatch(string a, string b)
        {
            var x = NormName(a).Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var y = NormName(b).Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (x.Length == 0 || y.Length == 0 || x[^1] != y[^1]) return false;
            // "brazao" vs "pedro brazao": a surname alone.
            if (x.Length == 1 || y.Length == 1) return x.Length != y.Length;
            // "o glazer" vs "omri glazer": an initial that fits the other's first name.
            if (x.Length != 2 || y.Length != 2) return false;
            var (initial, name) = x[0].Length == 1 ? (x[0], y[0]) : (y[0], x[0]);
            return initial.Length == 1 && name.Length > 1 && name.StartsWith(initial, StringComparison.Ordinal);
        }

        private sealed class Who
        {
            public string Name = "";
            public HashSet<int> FmIds = new();
            public HashSet<string> Matches = new();
        }

        /// <summary>
        /// Names of one save that may be one player: the same FM id or the same name but for accents
        /// (sure); one the other's surname, or one letter or two apart (check). Never two names that
        /// played in the same match, two different FM ids, or a pair confirmed as different.
        /// </summary>
        public static List<SuspectPair> SuspectedDuplicates(History h, string saveKey)
        {
            var who = new Dictionary<string, Who>();
            foreach (var m in h.Matches.Where(m => m.SaveKey == saveKey))
                foreach (var p in m.Players)
                {
                    if (!who.TryGetValue(p.Name, out var w)) who[p.Name] = w = new Who { Name = p.Name };
                    if (p.FmId != null) w.FmIds.Add(p.FmId.Value);
                    w.Matches.Add(m.Id);
                }
            var list = who.Values.ToList();
            var output = new List<SuspectPair>();
            for (var i = 0; i < list.Count; i++)
                for (var j = i + 1; j < list.Count; j++)
                {
                    var a = list[i]; var b = list[j];
                    if (a.Matches.Overlaps(b.Matches) || IsNotSame(h, a.Name, b.Name)) continue;
                    var sharedId = a.FmIds.Overlaps(b.FmIds);
                    if (!sharedId && a.FmIds.Count > 0 && b.FmIds.Count > 0) continue; // two FM ids: two people
                    string? reason = null; var sure = false;
                    if (sharedId) { reason = "same FM id"; sure = true; }
                    else if (NormName(a.Name) == NormName(b.Name)) { reason = "same name, other spelling"; sure = true; }
                    else if (SurnameMatch(a.Name, b.Name)) reason = "same surname";
                    else
                    {
                        var x = NormName(a.Name); var y = NormName(b.Name);
                        if (Math.Min(x.Length, y.Length) >= 6 && Distance(x, y) <= 2) reason = "similar spelling";
                    }
                    if (reason == null) continue;
                    // Keep the one with an FM id, else the longer record, else the longer (fuller) name.
                    var keepA = a.FmIds.Count > 0 && b.FmIds.Count == 0 || (a.FmIds.Count > 0) == (b.FmIds.Count > 0)
                        && (a.Matches.Count > b.Matches.Count || a.Matches.Count == b.Matches.Count && a.Name.Length >= b.Name.Length);
                    var (k, mg) = keepA ? (a, b) : (b, a);
                    output.Add(new SuspectPair { Keep = k.Name, Merge = mg.Name, KeepApps = k.Matches.Count, MergeApps = mg.Matches.Count, Reason = reason, Sure = sure });
                }
            return output.OrderByDescending(p => p.Sure).ThenByDescending(p => p.KeepApps + p.MergeApps).ThenBy(p => p.Keep, StringComparer.Ordinal).ToList();
        }

        public static void MarkNotSame(History h, string a, string b)
        {
            if (!IsNotSame(h, a, b)) h.NotSame.Add(new List<string> { a, b });
        }

        /// <summary>The name a merge folded this one into, else the name itself.</summary>
        public static string Resolve(History h, string name)
        {
            var seen = 0;
            while (h.NameAliases.TryGetValue(NormName(name), out var to) && NormName(to) != NormName(name) && seen++ < 8) name = to;
            return name;
        }

        /// <summary>Folds one player's row into another's in one match, fill-only (goals / assists: the larger).</summary>
        private static void Fold(StoredPlayer into, StoredPlayer from)
        {
            into.Goals = Math.Max(into.Goals, from.Goals);
            into.Assists = Math.Max(into.Assists, from.Assists);
            if (!(into.Rating > 0)) into.Rating = from.Rating;
            into.FmId ??= from.FmId; into.FullName ??= from.FullName; into.Position ??= from.Position; into.Started ??= from.Started;
            into.Minutes ??= from.Minutes; into.SubOn ??= from.SubOn; into.SubOff ??= from.SubOff; into.Yellow ??= from.Yellow; into.Red ??= from.Red;
            into.YellowMinute ??= from.YellowMinute; into.RedMinute ??= from.RedMinute;
            if (from.Stats != null)
            {
                into.Stats ??= new Dictionary<string, double>();
                foreach (var (k, v) in from.Stats) if (!into.Stats.ContainsKey(k)) into.Stats[k] = v;
            }
        }

        /// <summary>Renames <paramref name="from"/> to <paramref name="to"/> in one match (rows folded, goals renamed); how many things changed.</summary>
        public static int RenameIn(StoredMatch m, string from, string to)
        {
            var n = 0;
            var key = NormName(from);
            var target = m.Players.FirstOrDefault(p => NormName(p.Name) == NormName(to));
            foreach (var p in m.Players.Where(p => NormName(p.Name) == key).ToList())
            {
                if (target != null && !ReferenceEquals(target, p)) { Fold(target, p); m.Players.Remove(p); }
                else { p.Name = to; target = p; }
                n++;
            }
            foreach (var g in m.Goals ?? new List<StoredGoal>())
            {
                if (NormName(g.Scorer) == key && !g.OwnGoal) { g.Scorer = to; n++; }
                if (g.Assist != null && NormName(g.Assist) == key) { g.Assist = to; n++; }
            }
            return n;
        }

        /// <summary>
        /// "Same player": every row of <paramref name="merge"/> becomes <paramref name="keep"/> — in
        /// every save (players are one person across saves, as in the app), the squads and the
        /// transfers too — and the name is remembered, so later matches land on him.
        /// </summary>
        public static int MergePlayers(History h, string keep, string merge)
        {
            if (NormName(keep) == NormName(merge) && keep == merge) return 0;
            var n = h.Matches.Sum(m => RenameIn(m, merge, keep));
            foreach (var s in h.Squads)
            {
                foreach (var p in s.Players.Where(p => NormName(p.Name) == NormName(merge))) { p.Name = keep; n++; }
                foreach (var p in s.Former.Where(p => NormName(p.Name) == NormName(merge))) { p.Name = keep; n++; }
            }
            foreach (var t in h.Transfers.Where(t => NormName(t.Name) == NormName(merge))) { t.Name = keep; n++; }
            h.NameAliases[NormName(merge)] = keep;
            // Names that pointed at the merged one now point at the one kept.
            foreach (var k in h.NameAliases.Where(kv => NormName(kv.Value) == NormName(merge)).Select(kv => kv.Key).ToList()) h.NameAliases[k] = keep;
            // His details follow him: the merged name's profile fills the kept one (or becomes it).
            var gone = h.Players.FirstOrDefault(p => NormName(p.Name) == NormName(merge));
            if (gone != null)
            {
                h.Players.Remove(gone);
                gone.Name = keep;
                Profiles.FillFrom(h, gone);
            }
            return n;
        }

        /// <summary>
        /// Names the user said are always one player (USER_NAME_ALIASES, src/nameAliases.ts): FM27's
        /// formation tile names Bruninho by his shirt, "Bruno".
        /// </summary>
        public static readonly (string From, string To)[] BuiltInAliases = { ("Bruno", "Bruninho") };

        /// <summary>The built-in aliases remembered, and rows already stored under the old name folded in. True when something changed.</summary>
        public static bool ApplyBuiltInAliases(History h)
        {
            var changed = false;
            foreach (var (from, to) in BuiltInAliases)
            {
                var stored = h.Matches.Any(m => m.Players.Any(p => NormName(p.Name) == NormName(from)) || (m.Goals ?? new List<StoredGoal>()).Any(g => NormName(g.Scorer) == NormName(from) || (g.Assist != null && NormName(g.Assist) == NormName(from))));
                if (!stored && h.NameAliases.TryGetValue(NormName(from), out var was) && was == to) continue;
                MergePlayers(h, to, from);
                changed = true;
            }
            return changed;
        }

        /// <summary>
        /// One man stored twice in one match: a row with his FM id and a row with no FM id and no
        /// numbers carrying the same full name under another short name — the Hapoel Ramat Gan
        /// match held "Saba" (FM id, 48 numbers) and "Sabia" ("Dia'a Saba", nothing else). Each
        /// such pair, (name kept, name folded), once; never a name that carries an FM id of its
        /// own anywhere, nor one the user marked "not the same".
        /// </summary>
        public static List<(string Keep, string Merge)> ShadowRows(History h)
        {
            var withId = new Dictionary<string, HashSet<int>>();
            foreach (var p in h.Matches.SelectMany(m => m.Players).Where(p => p.FmId != null))
            {
                var k = NormName(p.Name);
                if (!withId.TryGetValue(k, out var set)) withId[k] = set = new HashSet<int>();
                set.Add(p.FmId!.Value);
            }
            var output = new List<(string, string)>();
            var seen = new HashSet<string>();
            foreach (var m in h.Matches)
                foreach (var b in m.Players.Where(p => p.FmId == null && (p.Stats == null || p.Stats.Count == 0) && !string.IsNullOrWhiteSpace(p.FullName)))
                {
                    if (withId.ContainsKey(NormName(b.Name))) continue;
                    var full = NormName(b.FullName!);
                    var hits = m.Players.Where(a => !ReferenceEquals(a, b) && a.FmId != null && NormName(a.Name) != NormName(b.Name)
                        && a.FullName != null && NormName(a.FullName) == full).ToList();
                    if (hits.Count != 1) continue;
                    var a = hits[0];
                    if (b.Rating > 0 && a.Rating > 0 && Math.Abs(b.Rating.Value - a.Rating.Value) > 0.05) continue;
                    if (IsNotSame(h, a.Name, b.Name)) continue;
                    if (seen.Add(NormName(b.Name))) output.Add((a.Name, b.Name));
                }
            return output;
        }

        /// <summary>Every <see cref="ShadowRows"/> pair merged (<see cref="MergePlayers"/>); how many names were folded.</summary>
        public static int FoldShadowRows(History h)
        {
            var pairs = ShadowRows(h);
            foreach (var (keep, merge) in pairs) MergePlayers(h, keep, merge);
            return pairs.Count;
        }

        /// <summary>A match coming in: its names merged away earlier become the names kept.</summary>
        public static int ApplyAliases(History h, StoredMatch m)
        {
            if (h.NameAliases.Count == 0) return 0;
            var n = 0;
            var names = m.Players.Select(p => p.Name).Concat((m.Goals ?? new List<StoredGoal>()).SelectMany(g => new[] { g.Scorer, g.Assist ?? "" })).Where(x => x.Length > 0).Distinct().ToList();
            foreach (var name in names)
            {
                var to = Resolve(h, name);
                if (to != name) n += RenameIn(m, name, to);
            }
            return n;
        }

        // ── not our match ───────────────────────────────────────────────

        /// <summary>
        /// foreignMatchCheck (src/pluginApi.ts): FM27 can run other clubs' matches through the full
        /// engine and the recorder hears their whistle. A save that knows 11+ FM ids, a match naming
        /// 7+, under 30% of them known → not our match.
        /// </summary>
        public static bool Foreign(History h, string saveKey, StoredMatch m)
        {
            var known = new HashSet<int>(h.Matches.Where(x => x.SaveKey == saveKey).SelectMany(x => x.Players).Where(p => p.FmId != null).Select(p => p.FmId!.Value));
            foreach (var s in h.Squads.Where(s => s.SaveKey == saveKey)) foreach (var p in s.Players) if (p.FmId is > 0 and <= int.MaxValue) known.Add((int)p.FmId);
            var ids = m.Players.Where(p => p.FmId > 0).Select(p => p.FmId!.Value).Distinct().ToList();
            if (known.Count < 11 || ids.Count < 7) return false;
            return ids.Count(known.Contains) / (double)ids.Count < 0.3;
        }

        // ── matches ─────────────────────────────────────────────────────

        public static readonly string[] Venues = { "home", "away", "neutral" };

        /// <summary>Saves a match's edited fields; an error message when one is wrong (nothing is saved then).</summary>
        public static string? EditMatch(History h, string id, IDictionary<string, string> f)
        {
            var m = h.Matches.FirstOrDefault(x => x.Id == id);
            if (m == null) return "That match is no longer there.";
            string V(string k) => f.TryGetValue(k, out var v) ? v.Trim() : "";
            var opponent = V("opponent");
            if (f.ContainsKey("opponent") && opponent.Length == 0) return "The opponent can't be empty.";
            var date = V("date");
            if (date.Length > 0 && !DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) return "The date must look like 2026-09-14.";
            var venue = V("venue").ToLowerInvariant();
            if (venue.Length > 0 && !Venues.Contains(venue)) return "The venue is home, away or neutral.";
            int? Score(string k) => int.TryParse(V(k), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) && v >= 0 && v <= 40 ? v : null;
            if (f.ContainsKey("goalsFor") && Score("goalsFor") == null || f.ContainsKey("goalsAgainst") && Score("goalsAgainst") == null) return "A score is a number from 0 to 40.";

            if (f.ContainsKey("opponent")) m.Opponent = opponent;
            if (f.ContainsKey("competition")) m.Competition = V("competition").Length > 0 ? V("competition") : null;
            if (f.ContainsKey("date")) { m.Date = date.Length > 0 ? date : null; m.Season = Store.SeasonOf(m.Date) ?? m.Season; }
            if (venue.Length > 0) m.Venue = venue;
            if (f.ContainsKey("stadium")) m.Stadium = V("stadium").Length > 0 ? V("stadium") : null;
            if (Score("goalsFor") is int gf) m.GoalsFor = gf;
            if (Score("goalsAgainst") is int ga) m.GoalsAgainst = ga;
            return null;
        }

        public static bool DeleteMatch(History h, string id)
        {
            var m = h.Matches.FirstOrDefault(x => x.Id == id);
            if (m == null) return false;
            h.Matches.Remove(m);
            h.Deleted.RemoveAll(x => x.Id == id);
            h.Deleted.Add(m);
            return true;
        }

        public static bool RestoreMatch(History h, string id)
        {
            var m = h.Deleted.FirstOrDefault(x => x.Id == id);
            if (m == null) return false;
            h.Deleted.Remove(m);
            if (!h.Matches.Any(x => x.Id == id)) h.Matches.Add(m);
            return true;
        }

        // ── Hall of Fame ────────────────────────────────────────────────

        /// <summary>Adds (id "new") or changes an entry; an error message when it can't.</summary>
        public static string? SaveHof(History h, string club, string id, IDictionary<string, string> f)
        {
            string V(string k) => f.TryGetValue(k, out var v) ? v.Trim() : "";
            if (V("category").Length == 0) return "Give the entry a category (Legend, Trophy, Record …).";
            if (V("player").Length == 0 && V("value").Length == 0) return "Fill in a name or a value.";
            int? shirt = null;
            if (V("shirt").Length > 0)
            {
                if (!int.TryParse(V("shirt"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var s) || s < 0 || s > 99) return "A shirt number is 0–99.";
                shirt = s;
            }
            var e = id == "new" ? null : h.HallOfFame.FirstOrDefault(x => x.Id == id);
            if (e == null)
            {
                if (id != "new") return "That entry is no longer there.";
                e = new HofEntry { Id = "hof-" + Guid.NewGuid().ToString("N").Substring(0, 12), Club = club, Sort = h.HallOfFame.Count(x => ClubKey.Same(x.Club, club)) };
                h.HallOfFame.Add(e);
            }
            e.Category = V("category");
            e.Player = V("player").Length > 0 ? V("player") : null;
            e.Value = V("value").Length > 0 ? V("value") : null;
            e.Detail = V("detail").Length > 0 ? V("detail") : null;
            e.Shirt = shirt;
            return null;
        }

        public static bool DeleteHof(History h, string id) => h.HallOfFame.RemoveAll(x => x.Id == id) > 0;
    }
}
