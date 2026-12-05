using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json.Serialization;

namespace FMMatchData.Core.Sync
{
    /// <summary>How a fix finds the app's copy of a match: its app id, FM's id, else the day + score + club it had.</summary>
    public sealed class FixMatchRef
    {
        [JsonPropertyName("appId")] public int? AppId { get; set; }
        [JsonPropertyName("fmMatchId")] public string? FmMatchId { get; set; }
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("opponent")] public string? Opponent { get; set; }
        [JsonPropertyName("goalsFor")] public int GoalsFor { get; set; }
        [JsonPropertyName("goalsAgainst")] public int GoalsAgainst { get; set; }
    }

    /// <summary>
    /// One fix made in the Tracker, waiting for the app (src/trackerFixes.ts holds the same shape —
    /// the wire is this object itself; saveKey / matchId / at / tries stay local).
    /// </summary>
    public sealed class TrackerFix
    {
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        /// <summary>merge · match.edit · match.delete · hof.save · hof.delete · player.save</summary>
        [JsonPropertyName("kind")] public string Kind { get; set; } = "";
        [JsonPropertyName("at")] public string? At { get; set; }
        [JsonPropertyName("keep")] public string? Keep { get; set; }
        [JsonPropertyName("merge")] public string? Merge { get; set; }
        [JsonPropertyName("saveKey")] public string? SaveKey { get; set; }
        [JsonPropertyName("matchId")] public string? MatchId { get; set; }
        [JsonPropertyName("match")] public FixMatchRef? Match { get; set; }
        /// <summary>match.edit: the fields that changed (opponent, competition, date, venue, stadium, goalsFor, goalsAgainst); empty = cleared.</summary>
        [JsonPropertyName("set")] public Dictionary<string, string?>? Set { get; set; }
        [JsonPropertyName("hofAppId")] public int? HofAppId { get; set; }
        [JsonPropertyName("trackerRef")] public string? TrackerRef { get; set; }
        [JsonPropertyName("club")] public string? Club { get; set; }
        [JsonPropertyName("category")] public string? Category { get; set; }
        [JsonPropertyName("player")] public string? Player { get; set; }
        [JsonPropertyName("value")] public string? Value { get; set; }
        [JsonPropertyName("detail")] public string? Detail { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("name")] public string? Name { get; set; }
        [JsonPropertyName("fmId")] public long? FmId { get; set; }
        [JsonPropertyName("birthDate")] public string? BirthDate { get; set; }
        [JsonPropertyName("position")] public string? Position { get; set; }
        [JsonPropertyName("nation")] public string? Nation { get; set; }
        /// <summary>Times handed to FMTrackerBridge, and the app export it was handed against.</summary>
        [JsonPropertyName("tries")] public int Tries { get; set; }
        [JsonPropertyName("triedAt")] public string? TriedAt { get; set; }
    }

    /// <summary>A fix the app took (or found nothing to do for) — the last ones, for the Sync page.</summary>
    public sealed class FixDone
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "";
        [JsonPropertyName("status")] public string Status { get; set; } = "";
        [JsonPropertyName("note")] public string Note { get; set; } = "";
        [JsonPropertyName("at")] public string? At { get; set; }
    }

    /// <summary>history.appFixes: the fixes the app hasn't confirmed yet, and what they leave behind.</summary>
    public sealed class FixOutbox
    {
        [JsonPropertyName("pending")] public List<TrackerFix> Pending { get; set; } = new();
        [JsonPropertyName("done")] public List<FixDone> Done { get; set; } = new();
        /// <summary>Hall of Fame entries deleted here — never taken back from the app.</summary>
        [JsonPropertyName("deletedHof")] public List<string> DeletedHof { get; set; } = new();
        /// <summary>Matches restored here after a delete reached the app: sent back whole, though they came from the app.</summary>
        [JsonPropertyName("restored")] public List<string> Restored { get; set; } = new();
    }

    /// <summary>One line of /api/plugin/export's "fixes": a fix the app applied.</summary>
    public sealed class AppFixState
    {
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        [JsonPropertyName("status")] public string Status { get; set; } = "";
        [JsonPropertyName("note")] public string? Note { get; set; }
        [JsonPropertyName("appRef")] public string? AppRef { get; set; }
    }

    /// <summary>
    /// The Tracker's fixes, carried to the app by the sync (0.32.0): every merge, match edit / delete
    /// and Hall of Fame / player-details change is kept in history.appFixes until the app's export
    /// lists it as applied. Edits of one thing not yet sent fold into one fix. Pure.
    /// </summary>
    public static class TrackerFixes
    {
        private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;
        public const int MaxTries = 5;
        public static readonly string[] MatchFields = { "opponent", "competition", "date", "venue", "stadium", "goalsFor", "goalsAgainst" };

        private static string NewId() => "fix-" + Guid.NewGuid().ToString("N").Substring(0, 16);
        private static string Now() => DateTime.UtcNow.ToString("o", Ci);

        private static TrackerFix? Unsent(History h, Func<TrackerFix, bool> same) => h.AppFixes.Pending.FirstOrDefault(f => f.Tries == 0 && same(f));

        /// <summary>How the app finds this match: its app id, FM's id, and what it is now.</summary>
        public static FixMatchRef RefOf(StoredMatch m) => new()
        {
            AppId = m.AppId ?? (m.Id.StartsWith("app-", StringComparison.Ordinal) && int.TryParse(m.Id.Substring(4), NumberStyles.None, Ci, out var a) ? a : null),
            FmMatchId = m.Id.StartsWith("fm-", StringComparison.Ordinal) && m.Id.Length > 3 && m.Id.Substring(3).All(char.IsDigit) ? m.Id.Substring(3) : null,
            Date = m.Date?.Length >= 10 ? m.Date.Substring(0, 10) : m.Date,
            Opponent = m.Opponent,
            GoalsFor = m.GoalsFor,
            GoalsAgainst = m.GoalsAgainst,
        };

        private static Dictionary<string, string?> Fields(StoredMatch m) => new()
        {
            ["opponent"] = m.Opponent,
            ["competition"] = m.Competition,
            ["date"] = m.Date?.Length >= 10 ? m.Date.Substring(0, 10) : m.Date,
            ["venue"] = m.Venue,
            ["stadium"] = m.Stadium,
            ["goalsFor"] = m.GoalsFor.ToString(Ci),
            ["goalsAgainst"] = m.GoalsAgainst.ToString(Ci),
        };

        public static void Merged(History h, string keep, string merge) =>
            h.AppFixes.Pending.Add(new TrackerFix { Id = NewId(), Kind = "merge", At = Now(), Keep = keep, Merge = merge });

        /// <summary>A match about to be edited: call before, then <see cref="Edited"/> after — only what changed goes.</summary>
        public static (FixMatchRef Ref, Dictionary<string, string?> Before) BeforeEdit(StoredMatch m) => (RefOf(m), Fields(m));

        public static void Edited(History h, StoredMatch m, (FixMatchRef Ref, Dictionary<string, string?> Before) before)
        {
            var now = Fields(m);
            var changed = MatchFields.Where(k => (before.Before[k] ?? "") != (now[k] ?? "")).ToDictionary(k => k, k => now[k]);
            if (changed.Count == 0) return;
            var open = Unsent(h, f => f.Kind == "match.edit" && f.MatchId == m.Id);
            if (open != null) { foreach (var (k, v) in changed) open.Set![k] = v; return; }
            h.AppFixes.Pending.Add(new TrackerFix { Id = NewId(), Kind = "match.edit", At = Now(), SaveKey = m.SaveKey, MatchId = m.Id, Match = before.Ref, Set = changed });
        }

        public static void Deleted(History h, StoredMatch m)
        {
            // An edit not sent yet is moot; one sent may be applied first — it finds the match by its id.
            var unsentEdit = Unsent(h, f => f.Kind == "match.edit" && f.MatchId == m.Id);
            var reference = unsentEdit?.Match ?? RefOf(m);
            h.AppFixes.Pending.RemoveAll(f => f.Tries == 0 && f.Kind == "match.edit" && f.MatchId == m.Id);
            h.AppFixes.Pending.Add(new TrackerFix { Id = NewId(), Kind = "match.delete", At = Now(), SaveKey = m.SaveKey, MatchId = m.Id, Match = reference });
        }

        /// <summary>A delete not sent yet is simply dropped; one the app may have taken lets the match go back whole.</summary>
        public static void Restored(History h, StoredMatch m)
        {
            if (h.AppFixes.Pending.RemoveAll(f => f.Tries == 0 && f.Kind == "match.delete" && f.MatchId == m.Id) > 0) return;
            if (!h.AppFixes.Restored.Contains(m.Id)) h.AppFixes.Restored.Add(m.Id);
        }

        private static int? HofAppId(string id) =>
            id.StartsWith("app-hof-", StringComparison.Ordinal) && int.TryParse(id.Substring(8), NumberStyles.None, Ci, out var n) ? n : null;

        public static void HofSaved(History h, HofEntry e)
        {
            var appId = HofAppId(e.Id);
            var open = Unsent(h, f => f.Kind == "hof.save" && (f.TrackerRef == e.Id || (appId != null && f.HofAppId == appId)));
            var f = open ?? new TrackerFix { Id = NewId(), Kind = "hof.save" };
            f.At = Now(); f.HofAppId = appId; f.TrackerRef = appId == null ? e.Id : null;
            f.Club = e.Club; f.Category = e.Category; f.Player = e.Player; f.Value = e.Value; f.Detail = e.Detail; f.Shirt = e.Shirt;
            if (open == null) h.AppFixes.Pending.Add(f);
        }

        public static void HofDeleted(History h, HofEntry e)
        {
            var appId = HofAppId(e.Id);
            if (!h.AppFixes.DeletedHof.Contains(e.Id)) h.AppFixes.DeletedHof.Add(e.Id);
            // An entry made here keeps its "hof-…" id until the app confirms it (then it is "app-hof-N"):
            // with no save of it out yet, it never reached the app and needs no delete.
            var sent = appId != null || h.AppFixes.Pending.Any(f => f.Kind == "hof.save" && f.TrackerRef == e.Id && f.Tries > 0);
            h.AppFixes.Pending.RemoveAll(f => f.Tries == 0 && f.Kind == "hof.save" && (f.TrackerRef == e.Id || (appId != null && f.HofAppId == appId)));
            if (!sent) return;
            h.AppFixes.Pending.Add(new TrackerFix { Id = NewId(), Kind = "hof.delete", At = Now(), HofAppId = appId, TrackerRef = appId == null ? e.Id : null });
        }

        public static void PlayerSaved(History h, PlayerProfile p)
        {
            var open = Unsent(h, f => f.Kind == "player.save" && f.Name == p.Name);
            var f = open ?? new TrackerFix { Id = NewId(), Kind = "player.save", Name = p.Name };
            f.At = Now(); f.FmId = p.FmId; f.BirthDate = p.BirthDate; f.Position = p.Position; f.Shirt = p.Shirt; f.Nation = p.Nation;
            if (open == null) h.AppFixes.Pending.Add(f);
        }

        /// <summary>
        /// The app's export lists the fixes it applied: they leave the outbox (kept a while under Done);
        /// a Hall of Fame entry made here takes the app's id, so the sync never brings it back twice.
        /// How many were confirmed.
        /// </summary>
        public static int Acknowledge(History h, IEnumerable<AppFixState> applied)
        {
            var byId = applied.Where(a => a.Id.Length > 0).GroupBy(a => a.Id).ToDictionary(g => g.Key, g => g.First());
            var n = 0;
            foreach (var f in h.AppFixes.Pending.ToList())
            {
                if (!byId.TryGetValue(f.Id, out var a)) continue;
                h.AppFixes.Pending.Remove(f);
                n++;
                h.AppFixes.Done.Insert(0, new FixDone { Kind = f.Kind, Status = a.Status, Note = a.Note ?? "", At = Now() });
                if (f.Kind == "hof.save" && f.TrackerRef != null && a.AppRef is { } appRef && HofAppId(appRef) is int hid)
                {
                    foreach (var e in h.HallOfFame.Where(x => x.Id == f.TrackerRef)) e.Id = appRef;
                    if (h.AppFixes.DeletedHof.Contains(f.TrackerRef) && !h.AppFixes.DeletedHof.Contains(appRef)) h.AppFixes.DeletedHof.Add(appRef);
                    foreach (var other in h.AppFixes.Pending.Where(x => x.TrackerRef == f.TrackerRef)) { other.HofAppId = hid; other.TrackerRef = null; }
                }
            }
            if (h.AppFixes.Done.Count > 50) h.AppFixes.Done.RemoveRange(50, h.AppFixes.Done.Count - 50);
            return n;
        }

        /// <summary>A Hall of Fame entry of the app the Tracker must not take: deleted here, or its delete is on the way.</summary>
        public static bool HofGone(History h, string id) =>
            h.AppFixes.DeletedHof.Contains(id) || (HofAppId(id) is int n && h.AppFixes.Pending.Any(f => f.Kind == "hof.delete" && f.HofAppId == n));

        public static void MarkSent(History h, IEnumerable<TrackerFix> fixes, string? exportedAt)
        {
            foreach (var f in fixes) { f.Tries++; f.TriedAt = exportedAt ?? ""; }
        }

        /// <summary>Ready to go: not given up on, and not already handed against this same app export.</summary>
        public static bool Due(TrackerFix f, string? exportedAt) =>
            f.Tries < MaxTries && !(f.Tries > 0 && string.Equals(f.TriedAt ?? "", exportedAt ?? "", StringComparison.Ordinal));

        public static string Describe(TrackerFix f) => f.Kind switch
        {
            "merge" => $"{f.Merge} → {f.Keep}",
            "match.edit" => $"edit {f.Match?.Date} vs {f.Match?.Opponent} ({string.Join(", ", f.Set?.Keys ?? Enumerable.Empty<string>())})",
            "match.delete" => $"delete {f.Match?.Date} vs {f.Match?.Opponent}",
            "hof.save" => $"Hall of Fame: {f.Player ?? f.Value}",
            "hof.delete" => "Hall of Fame: remove an entry",
            "player.save" => $"{f.Name}'s details",
            _ => f.Kind,
        };
    }
}
