using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace FMMatchData.Core.Save
{
    /// <summary>What filling one match from the save did.</summary>
    public sealed class SaveFillResult
    {
        public StoredMatch Match = null!;
        public bool Created;
        public List<string> Filled = new();
        public bool Changed => Created || Filled.Count > 0;
    }

    /// <summary>
    /// Phase B of reading the save (FM Match Data 0.29.0): what the save holds and the history
    /// lacks is written in — FILL-ONLY, as every screen does (MatchMerge): a stored value is never
    /// overwritten, so the whistle and the report stay authoritative and the save only completes
    /// them. A match whose own numbers don't add up (SaveMatch.Problems), or whose score isn't the
    /// stored one, is left alone. A missing competitive match is added; a friendly never is (the app
    /// keeps no friendlies). Players are named as the history already names them (by FM id), so the
    /// save's "Omri Glazer" lands on the stored "Glazer". The same match goes to the app through
    /// FMTrackerBridge as a plugin match (Wire), where /api/plugin/matches fills it the same way.
    /// </summary>
    public static class SaveFill
    {
        private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;

        /// <summary>FM id → the name the history stores him under (the latest match wins).</summary>
        public static Dictionary<int, string> KnownNames(IEnumerable<StoredMatch> matches)
        {
            var names = new Dictionary<int, string>();
            foreach (var m in matches.OrderBy(m => m.Date ?? "", StringComparer.Ordinal))
                foreach (var p in m.Players)
                    if (p.FmId is int id && id > 0 && !string.IsNullOrWhiteSpace(p.Name)) names[id] = p.Name;
            return names;
        }

        /// <summary>A save match is used only when its own numbers add up and it is a real (competitive) match.</summary>
        public static bool Usable(SaveMatch m) => m.Problems.Count == 0 && m.GoalsFor != null && m.GoalsAgainst != null;

        /// <summary>An opponent the history can't name yet ("club #17672" — its database row isn't learnt).</summary>
        private static bool Unnamed(string opponent) => opponent.StartsWith("club #", StringComparison.Ordinal);

        private static string Named(IReadOnlyDictionary<int, string> names, int? fmId, string fallback) =>
            fmId is int id && id > 0 && names.TryGetValue(id, out var n) ? n : fallback;

        /// <summary>The match the history lacks, built from the save — null for a friendly, an unnamed competition or an unsure read.</summary>
        public static StoredMatch? NewMatch(SaveMatch m, string club, string saveKey, IReadOnlyDictionary<int, string> names)
        {
            if (!Usable(m) || m.Friendly || string.IsNullOrWhiteSpace(m.Competition) || Unnamed(m.Opponent)) return null;
            var s = new StoredMatch
            {
                Id = $"save-{m.Date}-{m.OpponentRow.ToString(Ci)}",
                SaveKey = saveKey,
                Club = club,
                Opponent = m.Opponent,
                Competition = Competitions.Normalize(m.Competition!, m.Date),
                Season = Store.SeasonOf(m.Date),
                Date = m.Date,
                Venue = m.Venue,
                GoalsFor = m.GoalsFor!.Value,
                GoalsAgainst = m.GoalsAgainst!.Value,
                Source = "save",
                RecordedAt = DateTime.UtcNow.ToString("o"),
                Reads = new List<string>(),
            };
            Apply(s, m, names);
            return s;
        }

        /// <summary>
        /// Fills the stored match from the save, fill-only; returns what it added ("goals", "minutes for 3",
        /// "2 players", "team numbers", "attendance" …). Nothing when the score isn't the stored one.
        /// </summary>
        public static List<string> Apply(StoredMatch s, SaveMatch m, IReadOnlyDictionary<int, string> names)
        {
            var filled = new List<string>();
            if (!Usable(m) || s.GoalsFor != m.GoalsFor || s.GoalsAgainst != m.GoalsAgainst) return filled;

            // ── goals: all of them when none is stored, else only a missing assister ──
            var ours = m.Goals.Where(g => g.Ours).OrderBy(g => g.Minute).ToList();
            s.Goals ??= new List<StoredGoal>();
            if (s.Goals.Count(g => !g.Missed) == 0 && ours.Count > 0)
            {
                foreach (var g in ours)
                    s.Goals.Add(new StoredGoal { Scorer = Named(names, g.ScorerFmId, g.Scorer), Assist = g.Assist != null ? Named(names, g.AssistFmId, g.Assist) : null, Minute = g.Minute, Penalty = g.Penalty });
                filled.Add(ours.Count == 1 ? "the goal" : $"{ours.Count} goals");
            }
            else
            {
                var assists = 0;
                foreach (var g in ours.Where(g => g.Assist != null))
                {
                    var hit = s.Goals.FirstOrDefault(x => !x.Missed && x.Assist == null && Math.Abs(x.Minute - g.Minute) <= 1
                        && (SaveCompare.SameName(x.Scorer, g.Scorer) || SaveCompare.SameName(x.Scorer, Named(names, g.ScorerFmId, g.Scorer))));
                    if (hit == null) continue;
                    hit.Assist = Named(names, g.AssistFmId, g.Assist!);
                    assists++;
                }
                if (assists > 0) filled.Add(assists == 1 ? "an assist" : $"{assists} assists");
            }
            var theirs = m.Goals.Where(g => !g.Ours).OrderBy(g => g.Minute).ToList();
            if ((s.TheirGoals == null || s.TheirGoals.Count == 0) && theirs.Count > 0 && !theirs.Any(g => g.Scorer.StartsWith("#", StringComparison.Ordinal)))
            {
                s.TheirGoals = theirs.Select(g => new StoredTheirGoal { Scorer = g.Scorer, Minute = g.Minute, Penalty = g.Penalty }).ToList();
                if (s.TheirScorers.Count == 0) s.TheirScorers = s.TheirGoals.Select(g => g.Scorer).ToList();
                filled.Add("their scorers");
            }

            // ── players: minutes and FM ids on the stored ones, the rest added ──
            int minutes = 0, ids = 0, added = 0, breaks = 0;
            var noAttribution = s.Players.Sum(p => p.Goals + p.Assists) == 0;
            foreach (var p in m.Players.Where(p => p.FmId > 0))
            {
                var name = Named(names, p.FmId, p.Name);
                var sp = s.Players.FirstOrDefault(x => x.FmId == p.FmId)
                    ?? s.Players.FirstOrDefault(x => x.FmId == null && (SaveCompare.SameName(x.Name, name) || SaveCompare.SameName(x.Name, p.Name)));
                if (sp == null)
                {
                    s.Players.Add(new StoredPlayer
                    {
                        Name = name, FmId = p.FmId, Started = p.Started, Minutes = p.Minutes, SubOn = p.SubOn, SubOff = p.SubOff,
                        Red = p.Red ? 1 : 0, RedMinute = p.RedMinute,
                        Goals = ours.Count(g => g.ScorerFmId == p.FmId), Assists = ours.Count(g => g.AssistFmId == p.FmId),
                    });
                    added++;
                    continue;
                }
                if (sp.FmId == null) { sp.FmId = p.FmId; ids++; }
                if (sp.Minutes == null)
                {
                    sp.Minutes = p.Minutes;
                    sp.Started ??= p.Started;
                    sp.SubOn ??= p.SubOn;
                    sp.SubOff ??= p.SubOff;
                    minutes++;
                }
                else
                {
                    sp.Started ??= p.Started;
                    if (BreakChanges.Fix(sp, p.SubOn, p.SubOff, p.Minutes)) breaks++;
                }
                if (sp.Red == null) { sp.Red = p.Red ? 1 : 0; sp.RedMinute ??= p.RedMinute; }
                if (noAttribution && ours.Count > 0)
                {
                    sp.Goals = ours.Count(g => g.ScorerFmId == p.FmId);
                    sp.Assists = ours.Count(g => g.AssistFmId == p.FmId);
                }
            }
            if (added > 0) filled.Add(added == 1 ? "a player" : $"{added} players");
            if (minutes > 0) filled.Add($"minutes for {minutes}");
            if (breaks > 0) filled.Add(breaks == 1 ? "a change of minutes from the save" : $"{breaks} changes of minutes from the save");
            if (ids > 0) filled.Add($"FM ids for {ids}");

            // ── team numbers, crowd, ground, how it was settled ──
            if (m.Stats is { } st)
            {
                s.TeamStats ??= new TeamStatLines();
                var before = s.TeamStats.Us.Count + s.TeamStats.Them.Count;
                Fill(s.TeamStats.Us, "passesAttempted", st.PassesAttempted);
                Fill(s.TeamStats.Us, "passesCompleted", st.PassesCompleted);
                Fill(s.TeamStats.Us, "shots", st.Shots);
                Fill(s.TeamStats.Us, "possession", st.Possession);
                Fill(s.TeamStats.Them, "passesAttempted", st.TheirPassesAttempted);
                Fill(s.TeamStats.Them, "passesCompleted", st.TheirPassesCompleted);
                Fill(s.TeamStats.Them, "shots", st.TheirShots);
                Fill(s.TeamStats.Them, "possession", 100 - st.Possession);
                if (s.TeamStats.Us.Count + s.TeamStats.Them.Count > before) filled.Add("team numbers");
            }
            if (s.Attendance == null && m.Attendance is > 0) { s.Attendance = m.Attendance; filled.Add("attendance"); }
            if (string.IsNullOrWhiteSpace(s.Stadium) && !string.IsNullOrWhiteSpace(m.Stadium)) { s.Stadium = m.Stadium; filled.Add("ground"); }
            if (string.IsNullOrWhiteSpace(s.Competition) && !string.IsNullOrWhiteSpace(m.Competition)) { s.Competition = Competitions.Normalize(m.Competition!, m.Date); filled.Add("competition"); }
            // Their manager (0.38.0): FM's own word, so it takes the place of one inferred from the other meetings.
            if (!string.IsNullOrWhiteSpace(m.OpponentManager) && (string.IsNullOrWhiteSpace(s.OpponentManager) || s.ManagerInferred == true))
            {
                s.OpponentManager = m.OpponentManager;
                s.ManagerInferred = null;
                filled.Add("their manager");
            }
            if (string.IsNullOrEmpty(s.Date)) { s.Date = m.Date; s.Season ??= Store.SeasonOf(m.Date); filled.Add("date"); }
            if (s.ExtraTime == null && m.ExtraTime) { s.ExtraTime = true; filled.Add("extra time"); }
            if (s.PensFor == null && s.PensAgainst == null && m.PensFor != null && m.PensAgainst != null) { s.PensFor = m.PensFor; s.PensAgainst = m.PensAgainst; filled.Add("penalties"); }

            if (filled.Count > 0)
            {
                s.Reads ??= new List<string>();
                if (!s.Reads.Contains("save")) s.Reads.Add("save");
            }
            return filled;
        }

        private static void Fill(Dictionary<string, double> side, string key, int value)
        {
            if (!side.ContainsKey(key)) side[key] = value;
        }

        /// <summary>
        /// The match as the app's /api/plugin/matches takes it (FMTrackerBridge/Models.cs MatchDto, plus
        /// fm_team_stats / extra_time / pens) — what the SAVE says, under the names the history uses, so
        /// the app fills its copy the same way (fill-only). Null when it can't be sent (unsure, a friendly,
        /// no competition known).
        /// </summary>
        public static Dictionary<string, object?>? Wire(SaveMatch m, StoredMatch? stored, IReadOnlyDictionary<int, string> names)
        {
            if (!Usable(m) || m.Friendly || (stored == null && Unnamed(m.Opponent))) return null;
            var competition = stored?.Competition ?? (string.IsNullOrWhiteSpace(m.Competition) ? null : Competitions.Normalize(m.Competition!, m.Date));
            if (competition == null) return null;
            var ours = m.Goals.Where(g => g.Ours).OrderBy(g => g.Minute).ToList();
            var w = new Dictionary<string, object?>
            {
                ["opponent"] = stored?.Opponent ?? m.Opponent,
                ["competition"] = competition,
                ["match_date"] = m.Date,
                ["goals_for"] = m.GoalsFor,
                ["goals_against"] = m.GoalsAgainst,
                ["venue"] = m.Venue,
                ["has_advanced_stats"] = false,
                ["players"] = m.Players.Where(p => p.FmId > 0).Select(p => new Dictionary<string, object?>
                {
                    ["name"] = Named(names, p.FmId, p.Name),
                    ["fm_id"] = p.FmId,
                    ["goals"] = ours.Count(g => g.ScorerFmId == p.FmId),
                    ["assists"] = ours.Count(g => g.AssistFmId == p.FmId),
                    ["rating"] = 0,
                    ["red_cards"] = p.Red ? 1 : 0,
                    ["started"] = p.Started,
                    ["minutes_played"] = p.Minutes,
                    ["sub_on_minute"] = p.SubOn,
                    ["sub_off_minute"] = p.SubOff,
                    ["red_card_minute"] = p.RedMinute,
                }).ToList(),
                ["goal_events"] = ours.Select(g => new Dictionary<string, object?>
                {
                    ["player_name"] = Named(names, g.ScorerFmId, g.Scorer),
                    ["assist_player_name"] = g.Assist != null ? Named(names, g.AssistFmId, g.Assist) : null,
                    ["minute"] = g.Minute,
                    ["is_penalty"] = g.Penalty,
                }).ToList(),
                ["opposition_goal_events"] = m.Goals.Where(g => !g.Ours && !g.Scorer.StartsWith("#", StringComparison.Ordinal)).OrderBy(g => g.Minute)
                    .Select(g => new Dictionary<string, object?> { ["scorer_name"] = g.Scorer, ["minute"] = g.Minute, ["is_penalty"] = g.Penalty }).ToList(),
            };
            // FM's own id of a match recorded at the whistle ("fm-<id>"): the app
            // finds its copy by it, whatever either side calls the opponent.
            if (stored?.Id is { } sid && sid.StartsWith("fm-", StringComparison.Ordinal) && sid.Length > 3 && sid.Substring(3).All(char.IsDigit))
                w["fm_match_id"] = sid.Substring(3);
            if (!string.IsNullOrWhiteSpace(m.Stadium)) w["stadium"] = m.Stadium;
            if (m.Attendance is > 0) w["attendance"] = m.Attendance;
            if (!string.IsNullOrWhiteSpace(m.OpponentManager)) w["opponent_manager"] = m.OpponentManager;
            if (m.ExtraTime) w["extra_time"] = true;
            if (m.PensFor != null && m.PensAgainst != null) { w["pens_for"] = m.PensFor; w["pens_against"] = m.PensAgainst; }
            if (m.Stats is { } st)
            {
                w["possession"] = st.Possession;
                w["total_shots"] = st.Shots;
                if (st.PassesAttempted > 0) w["pass_accuracy"] = Math.Round(100.0 * st.PassesCompleted / st.PassesAttempted);
                w["fm_team_stats"] = new Dictionary<string, object>
                {
                    ["us"] = new Dictionary<string, int> { ["passesAttempted"] = st.PassesAttempted, ["passesCompleted"] = st.PassesCompleted, ["shots"] = st.Shots, ["possession"] = st.Possession },
                    ["them"] = new Dictionary<string, int> { ["passesAttempted"] = st.TheirPassesAttempted, ["passesCompleted"] = st.TheirPassesCompleted, ["shots"] = st.TheirShots, ["possession"] = 100 - st.Possession },
                };
            }
            return w;
        }

        /// <summary>A short fingerprint of what the save says of a match (sent again only when it changes).
        /// Versioned: 0.29.5 sends every match once more, so the app puts its changes made at the
        /// break right (src/breakChanges.ts).</summary>
        public static string Hash(Dictionary<string, object?> wire)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes("3|" + JsonSerializer.Serialize(wire)));
            return Convert.ToHexString(bytes, 0, 10).ToLowerInvariant();
        }

        /// <summary>
        /// Fills every usable match of the read into the history (adding the missing ones) and returns
        /// what changed, plus the matches to hand to the app — those whose fingerprint isn't in
        /// History.SaveSent yet. The caller marks them sent (MarkSent) once FMTrackerBridge took them.
        /// </summary>
        public static (List<SaveFillResult> Results, List<(string Key, Dictionary<string, object?> Wire)> ForApp) Run(
            History h, string saveKey, string club, SaveReadResult read)
        {
            var results = new List<SaveFillResult>();
            var forApp = new List<(string Key, Dictionary<string, object?> Wire)>();
            var mine = h.Matches.Where(x => x.SaveKey == saveKey).ToList();
            var names = KnownNames(mine);
            var sent = new HashSet<string>(h.SaveSent);
            foreach (var m in read.Matches)
            {
                if (!Usable(m)) continue;
                var stored = SaveCompare.Find(mine, m);
                if (stored != null && (stored.GoalsFor != m.GoalsFor || stored.GoalsAgainst != m.GoalsAgainst)) continue;
                if (stored == null)
                {
                    var made = NewMatch(m, club, saveKey, names);
                    if (made != null && Store.Add(h, made))
                    {
                        mine.Add(made);
                        results.Add(new SaveFillResult { Match = made, Created = true });
                        stored = made;
                    }
                }
                else
                {
                    var filled = Apply(stored, m, names);
                    if (filled.Count > 0) results.Add(new SaveFillResult { Match = stored, Filled = filled });
                }
                // Names the fill just tied to an FM id ("Jebara" from a report) are his names from now on.
                if (stored != null)
                    foreach (var p in stored.Players)
                        if (p.FmId is int id && id > 0 && !string.IsNullOrWhiteSpace(p.Name)) names[id] = p.Name;
                var wire = Wire(m, stored, names);
                if (wire == null) continue;
                var hash = $"{saveKey}|{m.Date}|{m.OpponentRow.ToString(Ci)}|{Hash(wire)}";
                if (sent.Add(hash)) forApp.Add((hash, wire));
            }
            return (results, forApp);
        }

        /// <summary>Remembers what the app was given (the newest 600).</summary>
        public static void MarkSent(History h, IEnumerable<string> keys)
        {
            foreach (var k in keys) if (!h.SaveSent.Contains(k)) h.SaveSent.Add(k);
            if (h.SaveSent.Count > 600) h.SaveSent.RemoveRange(0, h.SaveSent.Count - 600);
        }
    }
}
