using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace FMMatchData.Core.Save
{
    /// <summary>How a match read from the save stands against the stored one.</summary>
    public sealed class SaveComparison
    {
        /// <summary>"same", "new" (not stored), "friendly" (not stored, and never kept), "differs", or "unsure" (the save's own numbers don't add up).</summary>
        public string Status = "same";
        public StoredMatch? Stored;
        public List<string> Differences = new();
        /// <summary>What the save has that the stored match lacks (what phase B would fill).</summary>
        public List<string> WouldFill = new();
    }

    public static class SaveCompare
    {
        public static StoredMatch? Find(IEnumerable<StoredMatch> stored, SaveMatch m) =>
            stored.FirstOrDefault(s => s.Date == m.Date && (ClubKey.Same(s.Opponent, m.Opponent) || MatchMerge.LooselySameClub(s.Opponent, m.Opponent)))
            ?? stored.FirstOrDefault(s => s.Date == m.Date);

        /// <summary>
        /// A club the history couldn't name ("club #35317") whose match IS stored — found by its day,
        /// a club plays once a day — takes the stored opponent's name; each such row is returned so
        /// it can be remembered (Data.LearnClubRow) and named in later reads and fills (0.29.3).
        /// </summary>
        public static List<(int Row, string Name)> NameFromStored(IEnumerable<SaveMatch> read, IEnumerable<StoredMatch> stored)
        {
            var learnt = new List<(int, string)>();
            var byDay = stored.Where(s => s.Date != null && !string.IsNullOrEmpty(s.Opponent)).GroupBy(s => s.Date!).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var m in read)
            {
                if (!m.Opponent.StartsWith("club #", StringComparison.Ordinal) || m.OpponentRow <= 0) continue;
                if (!byDay.TryGetValue(m.Date, out var day) || day.Count != 1) continue;
                m.Opponent = day[0].Opponent;
                learnt.Add((m.OpponentRow, m.Opponent));
            }
            return learnt;
        }

        public static SaveComparison Compare(SaveMatch m, StoredMatch? s)
        {
            var c = new SaveComparison { Stored = s };
            if (m.Problems.Count > 0) { c.Status = "unsure"; c.Differences.AddRange(m.Problems); }
            if (s == null)
            {
                // A friendly is never added (the app keeps none) — not "new to us" (0.29.3).
                if (m.Friendly) { if (c.Status != "unsure") c.Status = "friendly"; return c; }
                if (c.Status != "unsure") c.Status = "new";
                c.WouldFill.Add("the whole match");
                return c;
            }
            if (s.GoalsFor != m.GoalsFor || s.GoalsAgainst != m.GoalsAgainst)
                c.Differences.Add($"score: stored {s.GoalsFor}-{s.GoalsAgainst}, save {m.GoalsFor}-{m.GoalsAgainst}");

            var ours = m.Goals.Where(g => g.Ours).OrderBy(g => g.Minute).ToList();
            var stored = (s.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).OrderBy(g => g.Minute).ToList();
            if (stored.Count == 0 && ours.Count > 0) c.WouldFill.Add($"{ours.Count} goal(s) with scorers and minutes");
            else
            {
                foreach (var g in ours)
                {
                    var hit = stored.FirstOrDefault(x => Math.Abs(x.Minute - g.Minute) <= 1 && SameName(x.Scorer, g.Scorer));
                    if (hit == null) c.Differences.Add($"goal {g.Minute}' {g.Scorer}: not stored like this");
                    else if (hit.Assist == null && g.Assist != null) c.WouldFill.Add($"assist {g.Minute}' {g.Assist}");
                    else if (hit.Assist != null && g.Assist != null && !SameName(hit.Assist, g.Assist)) c.Differences.Add($"assist {g.Minute}': stored {hit.Assist}, save {g.Assist}");
                }
                foreach (var x in stored)
                    if (!ours.Any(g => Math.Abs(x.Minute - g.Minute) <= 1 && SameName(x.Scorer, g.Scorer))) c.Differences.Add($"goal {x.Minute}' {x.Scorer}: stored, not in the save");
            }

            int minutesNew = 0;
            var minutesOff = new List<string>();
            foreach (var p in m.Players.Where(p => p.FmId > 0))
            {
                var sp = s.Players.FirstOrDefault(x => x.FmId == p.FmId) ?? s.Players.FirstOrDefault(x => x.FmId == null && SameName(x.Name, p.Name));
                if (sp == null) { c.WouldFill.Add($"player {p.Name} ({p.Minutes}')"); continue; }
                if (sp.Minutes == null) minutesNew++;
                else if (BreakChanges.PastBreak(sp.SubOn, p.SubOn) != null)
                    c.WouldFill.Add($"{p.Name} came on at the break: {p.SubOn}' (stored {sp.SubOn}')");
                else if (BreakChanges.PastBreak(sp.SubOff, p.SubOff) != null)
                    c.WouldFill.Add($"{p.Name} went off at the break: {p.SubOff}' (stored {sp.SubOff}')");
                else if (Math.Abs(sp.Minutes.Value - p.Minutes) > 5) minutesOff.Add($"{p.Name} {sp.Minutes.Value}' stored, {p.Minutes}' in the save");
            }
            if (minutesNew > 0) c.WouldFill.Add($"minutes for {minutesNew} player(s)");
            // Named, so the user can tell which source is right (0.29.3 — the count alone said nothing).
            if (minutesOff.Count > 0) c.Differences.Add("minutes: " + string.Join("; ", minutesOff));

            if (m.Stats is { } st)
            {
                var us = s.TeamStats?.Us; var them = s.TeamStats?.Them;
                void Num(string key, int value, Dictionary<string, double>? side, string label)
                {
                    if (side == null || !side.TryGetValue(key, out var have)) { c.WouldFill.Add(label); return; }
                    if (Math.Abs(have - value) > 0.5) c.Differences.Add($"{label}: stored {have.ToString(CultureInfo.InvariantCulture)}, save {value}");
                }
                Num("passesAttempted", st.PassesAttempted, us, "passes attempted");
                Num("passesCompleted", st.PassesCompleted, us, "passes completed");
                Num("passesAttempted", st.TheirPassesAttempted, them, "their passes attempted");
                Num("passesCompleted", st.TheirPassesCompleted, them, "their passes completed");
                Num("shots", st.Shots, us, "shots");
                Num("shots", st.TheirShots, them, "their shots");
                Num("possession", st.Possession, us, "possession");
            }
            if (s.Attendance == null && m.Attendance != null) c.WouldFill.Add("attendance");
            if (m.OpponentManager != null && (string.IsNullOrWhiteSpace(s.OpponentManager) || s.ManagerInferred == true)) c.WouldFill.Add("their manager");
            if (c.Status != "unsure") c.Status = c.Differences.Count > 0 ? "differs" : "same";
            return c;
        }

        /// <summary>One player under two spellings: "Bruninho" / "Bruninho", "Glazer" / "Omri Glazer", "O. Glazer" / "Omri Glazer".</summary>
        public static bool SameName(string a, string b)
        {
            var x = Words(a); var y = Words(b);
            if (x.Count == 0 || y.Count == 0) return false;
            if (x[x.Count - 1] == y[y.Count - 1]) return true;
            return x.All(w => y.Contains(w)) || y.All(w => x.Contains(w));
        }

        private static List<string> Words(string s)
        {
            var d = s.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder();
            foreach (var ch in d)
            {
                if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
                sb.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' ');
            }
            return sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(w => w.Length > 1).ToList();
        }
    }
}
