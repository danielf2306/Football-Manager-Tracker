using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Sync
{
    /// <summary>One match line of a sync report.</summary>
    public sealed class SyncLine
    {
        [JsonPropertyName("matchId")] public string MatchId { get; set; } = "";
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("score")] public string Score { get; set; } = "";
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        [JsonPropertyName("what")] public string What { get; set; } = "";
    }

    /// <summary>What the last sync with the app found and did — Data → Sync with the app.</summary>
    public sealed class SyncReport
    {
        [JsonPropertyName("at")] public string At { get; set; } = "";
        [JsonPropertyName("exportedAt")] public string? ExportedAt { get; set; }
        [JsonPropertyName("appMatches")] public int AppMatches { get; set; }
        [JsonPropertyName("ourMatches")] public int OurMatches { get; set; }
        [JsonPropertyName("paired")] public int Paired { get; set; }
        /// <summary>From the app into the history: matches completed / added, players' details filled.</summary>
        [JsonPropertyName("fromApp")] public List<SyncLine> FromApp { get; set; } = new();
        [JsonPropertyName("profilesFromApp")] public int ProfilesFromApp { get; set; }
        [JsonPropertyName("tablesFromApp")] public int TablesFromApp { get; set; }
        /// <summary>What the app lacks (each is handed to FMTrackerBridge once — Sent).</summary>
        [JsonPropertyName("missingInApp")] public List<SyncLine> MissingInApp { get; set; } = new();
        [JsonPropertyName("handed")] public int Handed { get; set; }
        /// <summary>The app lacks it, but it isn't sent — and why.</summary>
        [JsonPropertyName("notSent")] public List<SyncLine> NotSent { get; set; } = new();
        /// <summary>True when the matches for the app were handed to FMTrackerBridge.</summary>
        [JsonPropertyName("bridge")] public bool Bridge { get; set; }
        /// <summary>Fixes made in the Tracker: confirmed by the app this sync, handed to FMTrackerBridge, still waiting (0.32.0).</summary>
        [JsonPropertyName("fixesConfirmed")] public int FixesConfirmed { get; set; }
        [JsonPropertyName("fixesHanded")] public int FixesHanded { get; set; }
        [JsonPropertyName("fixesWaiting")] public List<string> FixesWaiting { get; set; } = new();
        /// <summary>Squads: taken from the app for saves with none here, and handed to the app (0.32.0).</summary>
        [JsonPropertyName("squadsFromApp")] public int SquadsFromApp { get; set; }
        [JsonPropertyName("squadsHanded")] public int SquadsHanded { get; set; }
        /// <summary>
        /// This run only, never written to history.json: a Bridge was there and didn't take what it was
        /// offered; and why history.json couldn't be written (null = it was, or there was nothing to write).
        /// </summary>
        [JsonIgnore] public bool HandoffFailed { get; set; }
        [JsonIgnore] public string? LocalSaveError { get; set; }
    }

    /// <summary>An app save's squad (/api/plugin/export "squads", 0.32.0).</summary>
    public sealed class AppSquad
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("readAt")] public string? ReadAt { get; set; }
        [JsonPropertyName("players")] public List<StoredSquadPlayer> Players { get; set; } = new();
    }

    /// <summary>One save's squad for the app: {"team", "players"} as a squad screen read.</summary>
    public sealed class SquadSend
    {
        public int AppSaveId;
        public string SaveKey = "";
        public string Key = "";
        public Dictionary<string, object?> Wire = new();
    }

    /// <summary>history.appSync: the last report and the fingerprints of what went to the app.</summary>
    public sealed class SyncState
    {
        [JsonPropertyName("sent")] public List<string> Sent { get; set; } = new();
        /// <summary>fingerprint → "tries|exportedAt of the app copy it was sent against" (0.30.1).</summary>
        [JsonPropertyName("tries")] public Dictionary<string, string> Tries { get; set; } = new();
        [JsonPropertyName("last")] public SyncReport? Last { get; set; }
        /// <summary>When "Sync now" was pressed and no sync has answered it yet (0.30.3) — the page shows "Syncing…".</summary>
        [JsonPropertyName("requestedAt")] public string? RequestedAt { get; set; }
        /// <summary>saveKey → fingerprint of the squad the app last got from here (or gave us), 0.32.0.</summary>
        [JsonPropertyName("squadsSent")] public Dictionary<string, string> SquadsSent { get; set; } = new();
    }

    /// <summary>One match for the app: /api/plugin/matches as FMTrackerBridge sends it.</summary>
    public sealed class SyncSend
    {
        public string Key = "";
        public int AppSaveId;
        public Dictionary<string, object?> Wire = new();
    }

    /// <summary>
    /// The two-way sync with the web app (0.30.0). Every few minutes FMTrackerBridge fetches the app's
    /// whole history (GET /api/plugin/export — the import.json shape) and this compares it with ours:
    /// a match both have is paired (same id, else the same day + score + club, opponent loosely), and
    /// each side gets what it lacks, FILL-ONLY. Into the history: MatchMerge.FillFrom, the app's
    /// matches we lack (never one we deleted, never a second match on a stored day), players' details,
    /// tables / trees / Hall of Fame. To the app: every match whose app copy lacks something
    /// (Missing) — or that the app lacks entirely, when its save is the app's — as the stored record
    /// itself (Wire), each fingerprint once. A match that came FROM the app and is gone there was
    /// deleted there: it is never sent back.
    /// </summary>
    public static class AppSync
    {
        private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;

        public sealed class Result
        {
            public SyncReport Report = new();
            public List<SyncSend> ToApp = new();
            /// <summary>Fixes for the app, by the app save each batch goes to.</summary>
            public List<(int AppSaveId, List<TrackerFix> Fixes)> FixesToApp = new();
            public List<SquadSend> SquadsToApp = new();
            public bool Changed;
        }

        public static Result Run(History h, AppExport e, string now)
        {
            var res = new Result();
            var rep = res.Report;
            rep.At = now;
            rep.ExportedAt = e.ExportedAt;
            if (e.Fixes.Count > 0)
            {
                rep.FixesConfirmed = TrackerFixes.Acknowledge(h, e.Fixes);
                if (rep.FixesConfirmed > 0) res.Changed = true;
            }
            var sent = new HashSet<string>(h.AppSync.Sent);
            var appSaves = e.Saves.ToDictionary(s => s.Key, s => s);
            string Version(string saveKey, bool ours) =>
                ((ours ? h.Saves.FirstOrDefault(s => s.Key == saveKey) : appSaves.GetValueOrDefault(saveKey))?.GameVersion) ?? "";

            var mine = h.Matches.ToList();
            var app = e.Matches.ToList();
            rep.AppMatches = app.Count;
            rep.OurMatches = mine.Count;

            // ── pairs ──
            var pairs = Pair(mine, app, s => Version(s, true), s => Version(s, false));
            rep.Paired = pairs.Count;
            var appOf = pairs.ToDictionary(p => p.Ours, p => p.App);
            var paired = new HashSet<StoredMatch>(pairs.Select(p => p.App));
            var (ourToApp, appToOurs) = MapSaves(h, e, pairs);

            // ── from the app ──
            foreach (var (ours, a) in pairs)
            {
                if (a.AppId != null && ours.AppId != a.AppId) { ours.AppId = a.AppId; res.Changed = true; }
                var added = MatchMerge.FillFrom(ours, Clone(a));
                if (added > 0) DataFixes.ApplyAliases(h, ours); // a name merged here, still old in the app
                if (added > 0) { rep.FromApp.Add(LineOf(ours, $"completed ({added} value{(added == 1 ? "" : "s")})")); res.Changed = true; }
            }
            var addedNow = new HashSet<StoredMatch>();
            foreach (var a in app.Where(a => !paired.Contains(a)))
            {
                var key = appToOurs.TryGetValue(a.SaveKey, out var k) ? k : a.SaveKey;
                if (h.Deleted.Any(d => d.Id == a.Id || (d.SaveKey == key && SameMatch(d, a)))) continue; // deleted in the Tracker
                if (a.Date != null && h.Matches.Any(m => m.SaveKey == key && m.Date != null && m.Date.StartsWith(a.Date, StringComparison.Ordinal))) continue; // one match a day
                if (h.Matches.Any(m => m.Id == a.Id)) continue;
                if (!h.Saves.Any(s => s.Key == key) && appSaves.TryGetValue(a.SaveKey, out var info))
                    Store.EnsureSave(h, key, info.Name, info.GameVersion, info.Club);
                var copy = Clone(a);
                copy.SaveKey = key;
                // The app may hold a name spelt another way ("Ligat ha'Al") — filed as ours.
                if (copy.Competition != null) copy.Competition = Competitions.Normalize(copy.Competition, copy.Date);
                DataFixes.ApplyAliases(h, copy);
                h.Matches.Add(copy);
                addedNow.Add(copy);
                rep.FromApp.Add(LineOf(copy, "added from the app"));
                res.Changed = true;
            }
            foreach (var p in e.Players)
            {
                var before = Json(Profiles.Find(h, p.Name, p.FmId));
                Profiles.FillFrom(h, p);
                var after = Json(Profiles.Find(h, p.Name, p.FmId));
                if (before != after) { rep.ProfilesFromApp++; res.Changed = true; }
            }
            foreach (var t in e.Tables)
            {
                var key = appToOurs.TryGetValue(t.SaveKey, out var k) ? k : t.SaveKey;
                if (h.Tables.Any(x => x.SaveKey == key && x.Season == t.Season && x.Competition == t.Competition && x.Group == t.Group && (t.Group != null || x.Played == t.Played))) continue;
                t.SaveKey = key;
                h.Tables.Add(t);
                rep.TablesFromApp++;
                res.Changed = true;
            }
            foreach (var b in e.Brackets)
            {
                var key = appToOurs.TryGetValue(b.SaveKey, out var k) ? k : b.SaveKey;
                if (h.Brackets.Any(x => x.SaveKey == key && x.Season == b.Season && x.Competition == b.Competition)) continue;
                b.SaveKey = key;
                h.Brackets.Add(b);
                rep.TablesFromApp++;
                res.Changed = true;
            }
            foreach (var f in e.HallOfFame)
                if (!h.HallOfFame.Any(x => x.Id == f.Id) && !TrackerFixes.HofGone(h, f.Id)) { h.HallOfFame.Add(f); res.Changed = true; }
            var squadsTaken = new HashSet<string>();
            foreach (var sq in e.Squads)
            {
                var key = appToOurs.TryGetValue(sq.SaveKey, out var k) ? k : sq.SaveKey;
                var save = h.Saves.FirstOrDefault(s => s.Key == key);
                if (save == null || sq.Players.Count == 0 || h.Squads.Any(s => s.SaveKey == key)) continue;
                var stored = new StoredSquad
                {
                    SaveKey = key, Club = save.Club, ReadAt = sq.ReadAt,
                    Players = sq.Players.Where(p => p.FmId > 0 && p.Name.Length > 0).GroupBy(p => p.FmId).Select(g => g.First()).ToList(),
                };
                if (stored.Players.Count == 0) continue;
                h.Squads.Add(stored);
                squadsTaken.Add(key);
                h.AppSync.SquadsSent[key] = Fingerprint(SquadWire(stored));
                rep.SquadsFromApp++;
                res.Changed = true;
            }

            // ── to the app ──
            foreach (var ours in h.Matches)
            {
                if (ours.Date == null || Friendly(ours) || addedNow.Contains(ours)) continue;
                appOf.TryGetValue(ours, out var a);
                List<string> missing;
                int appSave;
                if (a != null)
                {
                    missing = Missing(a, ours);
                    if (missing.Count == 0) continue;
                    appSave = AppSaveId(a.SaveKey);
                }
                else
                {
                    if (ours.Source == "app" && !h.AppFixes.Restored.Contains(ours.Id)) { rep.NotSent.Add(LineOf(ours, "came from the app and isn't there any more — deleted there?")); continue; }
                    if (!ourToApp.TryGetValue(ours.SaveKey, out var ak) || AppSaveId(ak) == 0) { rep.NotSent.Add(LineOf(ours, "its save isn't in the app")); continue; }
                    if (string.IsNullOrWhiteSpace(ours.Competition)) { rep.NotSent.Add(LineOf(ours, "no competition named yet — open its report in FM")); continue; }
                    missing = new List<string> { "the whole match" };
                    appSave = AppSaveId(ak);
                }
                if (appSave == 0) continue;
                var wire = Wire(ours, a);
                var fp = Fingerprint(wire);
                var line = LineOf(ours, string.Join(", ", missing));
                rep.MissingInApp.Add(line);
                if (sent.Contains(fp) && !SendAgain(h, fp, e.ExportedAt)) { line.What += " · handed to the Bridge before"; continue; }
                res.ToApp.Add(new SyncSend { Key = fp, AppSaveId = appSave, Wire = wire });
            }

            // ── squads ──
            foreach (var sq in h.Squads)
            {
                if (sq.Players.Count == 0 || squadsTaken.Contains(sq.SaveKey)) continue;
                if (!ourToApp.TryGetValue(sq.SaveKey, out var ak) || AppSaveId(ak) == 0) continue;
                var wire = SquadWire(sq);
                var fp = Fingerprint(wire);
                if (h.AppSync.SquadsSent.TryGetValue(sq.SaveKey, out var was) && was == fp) continue;
                res.SquadsToApp.Add(new SquadSend { AppSaveId = AppSaveId(ak), SaveKey = sq.SaveKey, Key = fp, Wire = wire });
            }

            // ── the Tracker's fixes ──
            var anySave = ourToApp.Values.Select(AppSaveId).FirstOrDefault(n => n > 0);
            if (anySave == 0) anySave = e.Saves.Where(s => !s.Closed).Select(s => AppSaveId(s.Key)).FirstOrDefault(n => n > 0);
            var batches = new Dictionary<int, List<TrackerFix>>();
            foreach (var f in h.AppFixes.Pending)
            {
                var appSave = anySave;
                if (f.Kind is "match.edit" or "match.delete")
                {
                    appSave = f.SaveKey != null && ourToApp.TryGetValue(f.SaveKey, out var ak) ? AppSaveId(ak) : 0;
                    if (f.Match != null && f.Match.AppId == null)
                    {
                        var m = h.Matches.Concat(h.Deleted).FirstOrDefault(x => x.Id == f.MatchId);
                        if (m?.AppId != null) { f.Match.AppId = m.AppId; res.Changed = true; }
                    }
                }
                if (appSave == 0) { rep.FixesWaiting.Add(TrackerFixes.Describe(f) + " — its save isn't in the app"); continue; }
                if (f.Tries >= TrackerFixes.MaxTries) { rep.FixesWaiting.Add(TrackerFixes.Describe(f) + $" — the app didn't take it ({f.Tries} tries)"); continue; }
                if (!TrackerFixes.Due(f, e.ExportedAt)) { rep.FixesWaiting.Add(TrackerFixes.Describe(f) + " — sent, waiting for the app"); continue; }
                if (!batches.TryGetValue(appSave, out var list)) batches[appSave] = list = new List<TrackerFix>();
                list.Add(f);
            }
            foreach (var (save, list) in batches)
                for (var i = 0; i < list.Count; i += 50) res.FixesToApp.Add((save, list.Skip(i).Take(50).ToList()));
            return res;
        }

        /// <summary>Tries of one record before it waits for the record itself to change.</summary>
        public const int MaxTries = 3;

        /// <summary>
        /// A record sent before that the app still lacks goes again — when the app's history has changed
        /// since that send (a send the app failed to take, e.g. a 500, left it the same) and fewer than
        /// MaxTries were made. The same export compared again (a 304) never sends twice.
        /// </summary>
        public static bool SendAgain(History h, string fp, string? exportedAt)
        {
            if (!h.AppSync.Tries.TryGetValue(fp, out var t)) return true; // sent before 0.30.1: one more try
            var bar = t.IndexOf('|');
            var tries = bar > 0 && int.TryParse(t.Substring(0, bar), NumberStyles.None, Ci, out var n) ? n : 1;
            var at = bar >= 0 ? t.Substring(bar + 1) : "";
            return tries < MaxTries && !string.Equals(at, exportedAt ?? "", StringComparison.Ordinal);
        }

        /// <summary>The fingerprints FMTrackerBridge took — sent again only by SendAgain, or when the record changes.</summary>
        public static void MarkSent(History h, IEnumerable<string> keys, string? exportedAt = null)
        {
            foreach (var k in keys)
            {
                if (!h.AppSync.Sent.Contains(k)) h.AppSync.Sent.Add(k);
                var tries = 0;
                if (h.AppSync.Tries.TryGetValue(k, out var t))
                {
                    var bar = t.IndexOf('|');
                    if (bar > 0) int.TryParse(t.Substring(0, bar), NumberStyles.None, Ci, out tries);
                }
                h.AppSync.Tries[k] = (tries + 1).ToString(Ci) + "|" + (exportedAt ?? "");
            }
            if (h.AppSync.Sent.Count > 2000)
            {
                foreach (var old in h.AppSync.Sent.Take(h.AppSync.Sent.Count - 2000)) h.AppSync.Tries.Remove(old);
                h.AppSync.Sent.RemoveRange(0, h.AppSync.Sent.Count - 2000);
            }
        }

        /// <summary>"app-12" → 12; 0 for a key that isn't the app's.</summary>
        public static int AppSaveId(string? key) =>
            key != null && key.StartsWith("app-", StringComparison.Ordinal) && int.TryParse(key.Substring(4), NumberStyles.None, Ci, out var n) ? n : 0;

        // ── pairing ─────────────────────────────────────────────────────────────

        /// <summary>
        /// Our match ↔ the app's: the same id ("fm-&lt;FM id&gt;" / "app-&lt;id&gt;"), else the one app match of the
        /// same FM version on the same day with the same score, our club and their club (loosely —
        /// "Sport Club Ikhud Qalansawe" / "Ikhud Qalansawe"). A club plays once a day, so the day decides.
        /// </summary>
        public static List<(StoredMatch Ours, StoredMatch App)> Pair(List<StoredMatch> mine, List<StoredMatch> app,
            Func<string, string> ourVersion, Func<string, string> appVersion)
        {
            var pairs = new List<(StoredMatch, StoredMatch)>();
            var taken = new HashSet<StoredMatch>();
            var byId = app.Where(a => a.Id.Length > 0).GroupBy(a => a.Id).ToDictionary(g => g.Key, g => g.First());
            var rest = new List<StoredMatch>();
            foreach (var m in mine)
            {
                if (m.Id.Length > 0 && byId.TryGetValue(m.Id, out var a) && !taken.Contains(a)) { pairs.Add((m, a)); taken.Add(a); }
                else rest.Add(m);
            }
            var byDay = app.Where(a => a.Date != null).GroupBy(a => a.Date!.Substring(0, Math.Min(10, a.Date!.Length))).ToDictionary(g => g.Key, g => g.ToList());
            foreach (var m in rest)
            {
                if (m.Date == null || !byDay.TryGetValue(m.Date.Substring(0, Math.Min(10, m.Date.Length)), out var day)) continue;
                var v = ourVersion(m.SaveKey);
                var hits = day.Where(a => !taken.Contains(a) && SameMatch(m, a) && (v.Length == 0 || appVersion(a.SaveKey).Length == 0 || appVersion(a.SaveKey) == v)).Take(2).ToList();
                if (hits.Count != 1) continue;
                pairs.Add((m, hits[0]));
                taken.Add(hits[0]);
            }
            return pairs;
        }

        private static bool SameMatch(StoredMatch m, StoredMatch a) =>
            m.GoalsFor == a.GoalsFor && m.GoalsAgainst == a.GoalsAgainst
            && (m.Date == null || a.Date == null || m.Date.StartsWith(a.Date.Substring(0, Math.Min(10, a.Date.Length)), StringComparison.Ordinal))
            && SameClub(m.Opponent, a.Opponent) && (m.Club.Length == 0 || a.Club.Length == 0 || SameClub(m.Club, a.Club));

        private static bool SameClub(string a, string b) => ClubKey.Same(a, b) || MatchMerge.LooselySameClub(a, b);

        /// <summary>
        /// Our save ↔ the app's: the same key ("app-12", from import.json), else the app save most of its
        /// pairs fall in, else the one open app save of the same FM version and club.
        /// </summary>
        public static (Dictionary<string, string> OurToApp, Dictionary<string, string> AppToOurs) MapSaves(History h, AppExport e,
            List<(StoredMatch Ours, StoredMatch App)> pairs)
        {
            var ourToApp = new Dictionary<string, string>();
            var appToOurs = new Dictionary<string, string>();
            var appKeys = new HashSet<string>(e.Saves.Select(s => s.Key));
            foreach (var s in h.Saves)
            {
                if (appKeys.Contains(s.Key)) { ourToApp[s.Key] = s.Key; continue; }
                var best = pairs.Where(p => p.Ours.SaveKey == s.Key).GroupBy(p => p.App.SaveKey).OrderByDescending(g => g.Count()).FirstOrDefault();
                if (best != null) { ourToApp[s.Key] = best.Key; continue; }
                var same = e.Saves.Where(a => !a.Closed && a.GameVersion == s.GameVersion && a.Club.Length > 0 && ClubKey.Same(a.Club, s.Club)).Take(2).ToList();
                if (same.Count == 1 && !s.Closed) ourToApp[s.Key] = same[0].Key;
            }
            foreach (var a in e.Saves)
            {
                if (h.Saves.Any(s => s.Key == a.Key)) { appToOurs[a.Key] = a.Key; continue; }
                var best = pairs.Where(p => p.App.SaveKey == a.Key).GroupBy(p => p.Ours.SaveKey).OrderByDescending(g => g.Count()).FirstOrDefault();
                if (best != null) appToOurs[a.Key] = best.Key;
                else if (ourToApp.FirstOrDefault(kv => kv.Value == a.Key) is { Key: { } k }) appToOurs[a.Key] = k;
            }
            return (ourToApp, appToOurs);
        }

        // ── what the app lacks ──────────────────────────────────────────────────

        /// <summary>What our match holds and the app's copy doesn't — the words the Sync page shows.</summary>
        public static List<string> Missing(StoredMatch app, StoredMatch ours)
        {
            var out_ = new List<string>();
            int newPlayers = 0, ratings = 0, minutes = 0, stats = 0, subs = 0;
            foreach (var p in ours.Players)
            {
                var a = MatchMerge.FindPlayer(app.Players, p.FmId, p.Name, p.FullName) ?? SameNameOnce(ours.Players, app.Players, p);
                if (a == null) { newPlayers++; continue; }
                if (p.Rating > 0 && !(a.Rating > 0)) ratings++;
                if (p.Minutes != null && a.Minutes == null) minutes++;
                if ((p.SubOn != null && a.SubOn == null) || (p.SubOff != null && a.SubOff == null)) subs++;
                if (p.Stats != null && (a.Stats?.Count ?? 0) < AppStatKeysMax
                    && p.Stats.Any(kv => AppTakesStat(kv.Key, kv.Value) && (a.Stats == null || !a.Stats.ContainsKey(kv.Key)))) stats++;
            }
            if (newPlayers > 0) out_.Add(newPlayers == 1 ? "a player" : $"{newPlayers} players");
            if (ratings > 0) out_.Add($"ratings for {ratings}");
            if (minutes > 0) out_.Add($"minutes for {minutes}");
            else if (subs > 0) out_.Add($"substitutions for {subs}");
            if (stats > 0) out_.Add($"FM stats for {stats}");
            var ourGoals = (ours.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).ToList();
            var appGoals = (app.Goals ?? new List<StoredGoal>()).Where(g => !g.Missed).ToList();
            if (appGoals.Count == 0 && ourGoals.Count > 0) out_.Add("goals");
            else
            {
                var assists = ourGoals.Count(g => g.Assist != null && appGoals.Any(x => x.Minute == g.Minute && x.Assist == null && Bindings.NormName(Bindings.AppName(x.Scorer)) == Bindings.NormName(Bindings.AppName(g.Scorer))));
                if (assists > 0) out_.Add(assists == 1 ? "an assist" : $"{assists} assists");
            }
            if ((app.TheirGoals == null || app.TheirGoals.Count == 0) && ours.TheirGoals is { Count: > 0 }) out_.Add("their scorers");
            if (ours.TeamStats != null && (ours.TeamStats.Us.Keys.Any(k => app.TeamStats == null || !app.TeamStats.Us.ContainsKey(k))
                || ours.TeamStats.Them.Keys.Any(k => app.TeamStats == null || !app.TeamStats.Them.ContainsKey(k)))) out_.Add("team stats");
            if (ours.TheirPlayers is { Count: > 0 } && (app.TheirPlayers == null || app.TheirPlayers.Count == 0)) out_.Add("their ratings");
            if (!string.IsNullOrEmpty(ours.OpponentManager) && ours.ManagerInferred != true && string.IsNullOrEmpty(app.OpponentManager)) out_.Add("their manager");
            if (!string.IsNullOrEmpty(ours.Stadium) && string.IsNullOrEmpty(app.Stadium)) out_.Add("ground");
            if (ours.Attendance != null && app.Attendance == null) out_.Add("crowd");
            if (!string.IsNullOrEmpty(ours.Potm) && string.IsNullOrEmpty(app.Potm)) out_.Add("player of the match");
            if (!string.IsNullOrEmpty(ours.Weather) && string.IsNullOrEmpty(app.Weather)) out_.Add("weather");
            if (ours.ExtraTime == true && app.ExtraTime != true) out_.Add("extra time");
            if (ours.PensFor != null && ours.PensAgainst != null && app.PensFor == null) out_.Add("penalties");
            return out_;
        }

        /// <summary>
        /// The app's own pairing of a player left over (pairSameNameLeftovers, src/pluginEnrich.ts): a
        /// name found once on each side of the match is one man even when the FM ids differ — players are
        /// global there, so its row can carry a namesake's id (0.30.2).
        /// </summary>
        private static StoredPlayer? SameNameOnce(List<StoredPlayer> ours, List<StoredPlayer> app, StoredPlayer p)
        {
            var key = NameKey(p.Name);
            if (key.Length == 0 || ours.Count(x => NameKey(x.Name) == key) != 1) return null;
            var hits = app.Where(x => NameKey(x.Name) == key).Take(2).ToList();
            return hits.Count == 1 ? hits[0] : null;
        }

        private static string NameKey(string? name) => Bindings.NormName(Bindings.AppName(name ?? ""));

        /// <summary>The app keeps at most this many FM numbers per player (MAX_KEYS, src/playerMatchStats.ts).</summary>
        public const int AppStatKeysMax = 300;
        private static readonly System.Text.RegularExpressions.Regex AppStatKey = new("^[A-Z][A-Za-z0-9]{1,48}$");

        /// <summary>A number the app keeps (sanitizePlayerStats: KEY_RE, finite, |n| ≤ 1,000,000) — one it drops is never "missing".</summary>
        public static bool AppTakesStat(string key, double value) =>
            AppStatKey.IsMatch(key) && !double.IsNaN(value) && !double.IsInfinity(value) && Math.Abs(value) <= 1_000_000;

        // ── the record, as the app's /api/plugin/matches takes it ──────────────

        /// <summary>
        /// Our stored match in the shape of FMTrackerBridge/Models.cs MatchDto + the extras the app reads
        /// (fm_stats, card minutes, fm_team_stats, fm_info, fm_opposition_players, extra_time / pens),
        /// with the app's own id of its copy (app_match_id) or FM's (fm_match_id) to find it by.
        /// A manager taken from other meetings is left out — the app infers its own.
        /// </summary>
        public static Dictionary<string, object?> Wire(StoredMatch m, StoredMatch? appCopy)
        {
            var goals = m.Goals ?? new List<StoredGoal>();
            var w = new Dictionary<string, object?>
            {
                ["opponent"] = appCopy?.Opponent ?? m.Opponent,
                ["competition"] = m.Competition ?? appCopy?.Competition ?? "",
                ["match_date"] = m.Date,
                ["goals_for"] = m.GoalsFor,
                ["goals_against"] = m.GoalsAgainst,
                ["venue"] = m.Venue,
                ["has_advanced_stats"] = m.Players.Any(p => p.Rating > 0),
                ["players"] = m.Players.Select(p => new Dictionary<string, object?>
                {
                    ["name"] = p.Name,
                    ["fm_id"] = p.FmId,
                    ["position"] = p.Position,
                    ["goals"] = p.Goals,
                    ["assists"] = p.Assists,
                    ["rating"] = p.Rating ?? 0,
                    ["yellow_cards"] = p.Yellow ?? 0,
                    ["red_cards"] = p.Red ?? 0,
                    ["started"] = p.Started,
                    ["minutes_played"] = p.Minutes,
                    ["sub_on_minute"] = p.SubOn,
                    ["sub_off_minute"] = p.SubOff,
                    ["yellow_card_minute"] = p.YellowMinute,
                    ["red_card_minute"] = p.RedMinute,
                    ["fm_stats"] = p.Stats,
                    ["full_name"] = p.FullName,
                }).ToList(),
                ["goal_events"] = goals.Select(g => new Dictionary<string, object?>
                {
                    ["player_name"] = g.Scorer,
                    ["assist_player_name"] = g.Assist,
                    ["minute"] = g.Minute,
                    ["is_own_goal"] = g.OwnGoal,
                    ["is_penalty"] = g.Penalty,
                    ["is_penalty_missed"] = g.Missed,
                }).ToList(),
                ["opposition_goal_events"] = (m.TheirGoals ?? new List<StoredTheirGoal>())
                    .Select(g => new Dictionary<string, object?> { ["scorer_name"] = g.Scorer, ["minute"] = g.Minute, ["is_penalty"] = g.Penalty }).ToList(),
            };
            if ((appCopy?.AppId ?? (appCopy != null ? AppMatchId(appCopy.Id) : null)) is int aid) w["app_match_id"] = aid;
            var fmId = FmMatchId(m.Id) ?? (appCopy != null ? FmMatchId(appCopy.Id) : null);
            if (fmId != null) w["fm_match_id"] = fmId;
            if (!string.IsNullOrWhiteSpace(m.Stadium)) w["stadium"] = m.Stadium;
            if (!string.IsNullOrWhiteSpace(m.OpponentManager) && m.ManagerInferred != true) w["opponent_manager"] = m.OpponentManager;
            if (m.Attendance is > 0) w["attendance"] = m.Attendance;
            if (m.ExtraTime == true) w["extra_time"] = true;
            if (m.PensFor != null && m.PensAgainst != null) { w["pens_for"] = m.PensFor; w["pens_against"] = m.PensAgainst; }
            if (m.TeamStats != null && (m.TeamStats.Us.Count > 0 || m.TeamStats.Them.Count > 0))
                w["fm_team_stats"] = new Dictionary<string, object> { ["us"] = m.TeamStats.Us, ["them"] = m.TeamStats.Them };
            if (m.Potm != null || m.Weather != null)
                w["fm_info"] = new Dictionary<string, object?> { ["potm"] = m.Potm, ["potm_rating"] = m.PotmRating, ["weather"] = m.Weather };
            if (m.TheirPlayers is { Count: > 0 })
                w["fm_opposition_players"] = m.TheirPlayers.Select(p => new Dictionary<string, object?>
                {
                    ["name"] = p.Name, ["full_name"] = p.FullName, ["shirt"] = p.Shirt, ["rating"] = p.Rating,
                    ["goals"] = p.Goals, ["assists"] = p.Assists, ["red"] = p.Red, ["sub"] = p.Sub,
                }).ToList();
            return w;
        }

        /// <summary>A stored squad as the app's importer takes a squad screen read (src/trackerFixes.ts normalizeTrackerSquad).</summary>
        public static Dictionary<string, object?> SquadWire(StoredSquad s) => new()
        {
            ["team"] = s.Club.Length > 0 ? s.Club : null,
            ["players"] = s.Players.OrderBy(p => p.FmId).Select(p => new Dictionary<string, object?>
            {
                ["fmId"] = p.FmId, ["name"] = p.Name, ["fullName"] = p.FullName, ["shirtNumber"] = p.Shirt,
                ["positions"] = p.Positions, ["fmPositions"] = p.FmPositions,
            }).ToList(),
        };

        /// <summary>
        /// Part of every fingerprint: a new one (0.30.4 — the server answered resends of an unchanged
        /// eventId from its stored outcome, so no fix reached them) sends each record the app still lacks
        /// once more with fresh tries.
        /// </summary>
        public const string FingerprintVersion = "tracker|2|";

        public static string Fingerprint(Dictionary<string, object?> wire)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(FingerprintVersion + JsonSerializer.Serialize(wire)));
            return Convert.ToHexString(bytes, 0, 10).ToLowerInvariant();
        }

        private static string? FmMatchId(string id) =>
            id.StartsWith("fm-", StringComparison.Ordinal) && id.Length > 3 && id.Substring(3).All(char.IsDigit) ? id.Substring(3) : null;

        private static int? AppMatchId(string id) =>
            id.StartsWith("app-", StringComparison.Ordinal) && int.TryParse(id.Substring(4), NumberStyles.None, Ci, out var n) ? n : null;

        private static bool Friendly(StoredMatch m) =>
            m.Competition != null && m.Competition.IndexOf("friendl", StringComparison.OrdinalIgnoreCase) >= 0;

        private static SyncLine LineOf(StoredMatch m, string what) => new()
        {
            MatchId = m.Id, SaveKey = m.SaveKey, Date = m.Date, Opponent = m.Opponent, Venue = m.Venue,
            Score = $"{m.GoalsFor}-{m.GoalsAgainst}", What = what,
        };

        private static StoredMatch Clone(StoredMatch m) =>
            JsonSerializer.Deserialize<StoredMatch>(JsonSerializer.Serialize(m, Store.Json), Store.Json)!;

        private static string Json(object? o) => o == null ? "" : JsonSerializer.Serialize(o, Store.Json);
    }
}
