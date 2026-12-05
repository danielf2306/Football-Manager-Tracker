using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData
{
    /// <summary>
    /// What FM Match Data reads by itself reaches the web app too (0.25.0). FM Match Data reads every
    /// screen on its own; FMTrackerBridge sends a screen to the app only after a match or on INS. So
    /// whenever a read by itself stored something new — or showed a kind of screen for the first
    /// time this session (so the app catches up) — its lines, cut down to the app's own filter
    /// (Bindings.LineFilter = SCREEN_LINE_FILTER, exactly what INS would send), are handed to the
    /// Bridge through AppDomain data, and the Bridge sends them as if INS had been pressed.
    /// Nothing is sent from here: without the Bridge the queue just stays short.
    /// The slot's name and shape are shared with FMTrackerBridge/ScreenCapture.cs (TakeHandoffs).
    /// </summary>
    internal static class AppHandoff
    {
        internal const string Slot = "FMPlugins.AppScreens.v1";
        private const int MaxQueued = 20, Remember = 64;
        private static readonly Queue<ulong> Recent = new();
        private static readonly HashSet<ulong> RecentSet = new();
        private static readonly HashSet<string> Seen = new();
        private static bool _failedLogged;

        /// <summary>True for the first read this session of any of these kinds of screen ("schedule", "squad" …).</summary>
        internal static bool FirstSight(IEnumerable<string> kinds)
        {
            var any = false;
            foreach (var k in kinds) any |= Seen.Add(k);
            return any;
        }

        /// <summary>Hands the screen's lines to FMTrackerBridge for the app; the same lines are handed once.</summary>
        internal static void Publish(IEnumerable<string> raw, string why)
        {
            try
            {
                Enqueue(raw.Where(l => PathOf(l) is { } p && Bindings.LineFilter.IsMatch(p)).ToList(), why);
            }
            catch (Exception e) { Failed(e); }
        }

        private static readonly System.Text.RegularExpressions.Regex InjuryRow = new(@"^(.*?/Items/[0-9A-F]+)/", System.Text.RegularExpressions.RegexOptions.Compiled);

        /// <summary>
        /// The Medical Centre's injured rows for the app (0.27.0) — the app's line filter carries no
        /// injury lines (they would widen it to every list's names), so only the rows with an
        /// InjuryDescription go, with their names / FM ids, and the game date. Read by itself or on INS.
        /// </summary>
        internal static void PublishInjuries(IEnumerable<string> raw, string why)
        {
            try
            {
                var list = raw.ToList();
                var rows = new HashSet<string>();
                foreach (var l in list)
                    if (PathOf(l) is { } p && p.EndsWith("/InjuryDescription", StringComparison.Ordinal) && InjuryRow.Match(p) is { Success: true } m)
                        rows.Add(m.Groups[1].Value);
                if (rows.Count == 0) return;
                Enqueue(list.Where(l => PathOf(l) is { } p && (
                    p.EndsWith("game/CurrentGameDate", StringComparison.Ordinal) || p.EndsWith("game/CurrentGameDay", StringComparison.Ordinal)
                    || (ProfileParser.ExtraFilter.IsMatch(p) && InjuryRow.Match(p) is { Success: true } m && rows.Contains(m.Groups[1].Value)))).ToList(), "injuries-" + why);
            }
            catch (Exception e) { Failed(e); }
        }

        private static string? PathOf(string line)
        {
            var eq = line.IndexOf(" = ", StringComparison.Ordinal);
            return eq > 0 ? line.Substring(0, eq) : null;
        }

        private static void Enqueue(List<string> lines, string why)
        {
            if (lines.Count == 0) return;
            var h = Hash(lines);
            if (!RecentSet.Add(h)) return;
            Recent.Enqueue(h);
            while (Recent.Count > Remember) RecentSet.Remove(Recent.Dequeue());
            var q = Queue();
            q.Enqueue(new[] { why }.Concat(lines).ToArray());
            while (q.Count > MaxQueued && q.TryDequeue(out _)) { }
        }

        private static void Failed(Exception e)
        {
            if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogWarning("Handing a screen to FMTrackerBridge failed (game unaffected): " + (e.InnerException ?? e).Message); }
        }

        /// <summary>
        /// Matches read from the save file for the app (0.29.0): FMTrackerBridge (0.13.0+) puts a
        /// ConcurrentQueue&lt;string&gt; in this slot when it loads; each item is one batch for
        /// /api/plugin/matches as JSON — {"eventId", "source": "save", "matches": [...]} — and the Bridge
        /// adds the save's name and sends it. False when no Bridge took them (then they aren't marked sent).
        /// </summary>
        internal const string SaveSlot = "FMPlugins.SaveMatches.v1";

        internal static bool PublishSaveMatches(IReadOnlyList<(string Key, Dictionary<string, object?> Wire)> matches)
        {
            if (matches.Count == 0) return true;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                for (var i = 0; i < matches.Count; i += 10)
                {
                    var part = matches.Skip(i).Take(10).ToList();
                    var id = "save-" + Hash(part.Select(x => x.Key).ToList()).ToString("x16");
                    q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["eventId"] = id, ["source"] = "save", ["matches"] = part.Select(x => x.Wire).ToList(),
                    }));
                }
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// The two-way sync with the app (0.30.0): FMTrackerBridge (0.14.0+) fetches the app's history every
        /// few minutes and enqueues it here (this plugin makes the queue at load — the Bridge fetches only
        /// when it is there); AppSyncRunner compares it with the history.
        /// </summary>
        internal const string ExportSlot = "FMPlugins.AppExport.v1";

        /// <summary>The Tracker's "Sync now": a new tick here makes the Bridge fetch at once.</summary>
        internal const string SyncNowSlot = "FMPlugins.AppSyncNow.v1";

        internal static ConcurrentQueue<string>? ExportQueue()
        {
            try
            {
                lock (typeof(AppDomain))
                {
                    if (AppDomain.CurrentDomain.GetData(ExportSlot) is ConcurrentQueue<string> q) return q;
                    var made = new ConcurrentQueue<string>();
                    AppDomain.CurrentDomain.SetData(ExportSlot, made);
                    return made;
                }
            }
            catch (Exception e) { Failed(e); return null; }
        }

        internal static void AskSyncNow()
        {
            try { AppDomain.CurrentDomain.SetData(SyncNowSlot, DateTime.UtcNow.Ticks); }
            catch (Exception e) { Failed(e); }
        }

        /// <summary>True when a Bridge (0.13.0+, which makes the matches queue) is there to take what the app lacks.</summary>
        internal static bool BridgeHere()
        {
            try { return AppDomain.CurrentDomain.GetData(SaveSlot) is ConcurrentQueue<string>; }
            catch { return false; }
        }

        /// <summary>
        /// What the sync found the app lacks (Core/Sync/AppSync): one match per batch,
        /// {"eventId": "tracker-&lt;fingerprint&gt;", "source": "tracker", "appSaveId": N, "matches": [wire]} —
        /// the Bridge sends it to /api/plugin/matches, which fills / adds it in that app save.
        /// </summary>
        internal static bool PublishTrackerMatches(IReadOnlyList<FMMatchData.Core.Sync.SyncSend> sends)
        {
            if (sends.Count == 0) return true;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                foreach (var x in sends)
                    q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["eventId"] = "tracker-" + x.Key, ["source"] = "tracker", ["appSaveId"] = x.AppSaveId,
                        ["matches"] = new List<object> { x.Wire },
                    }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// The Tracker's fixes for the app (0.32.0, Core/Sync/TrackerFixes): one batch per app save,
        /// {"eventId": "fixes-&lt;hash&gt;", "source": "tracker", "appSaveId": N, "matches": [], "fixes": [...]} —
        /// the Bridge (0.14.0+) sends it to /api/plugin/matches like any Tracker batch, and the app
        /// applies each fix once (src/trackerFixes.ts). False when no Bridge took them.
        /// </summary>
        internal static bool PublishTrackerFixes(IReadOnlyList<(int AppSaveId, List<FMMatchData.Core.Sync.TrackerFix> Fixes)> batches)
        {
            if (batches.Count == 0) return true;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                foreach (var (save, fixes) in batches)
                    q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["eventId"] = "fixes-" + Hash(fixes.Select(f => f.Id + "|" + f.Tries).ToList()).ToString("x16"),
                        ["source"] = "tracker", ["appSaveId"] = save,
                        ["matches"] = new List<object>(), ["fixes"] = fixes,
                    }, FMMatchData.Core.Store.Json));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// The Tracker's squads for the app (0.32.0): {"eventId": "squad-&lt;fingerprint&gt;", "source": "tracker",
        /// "appSaveId": N, "matches": [], "squad": {team, players}} — the app takes it as a squad screen read.
        /// </summary>
        internal static bool PublishTrackerSquads(IReadOnlyList<FMMatchData.Core.Sync.SquadSend> sends)
        {
            if (sends.Count == 0) return true;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                foreach (var x in sends)
                    q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["eventId"] = "squad-" + x.Key, ["source"] = "tracker", ["appSaveId"] = x.AppSaveId,
                        ["matches"] = new List<object>(), ["squad"] = x.Wire,
                    }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// FMTrackerBridge uploads the pictures the web app lacks (0.26.0): it asks the index of FM's
        /// graphics folder through this lookup, kept in AppDomain data — ("face", "<FM id>") or
        /// ("crest", "<club name>") → the picture's file, or null; ("ready", "") → "1" once the index is built.
        /// </summary>
        internal const string ImageSlot = "FMPlugins.ImageLookup.v1";

        internal static void PublishImageLookup()
        {
            try { AppDomain.CurrentDomain.SetData(ImageSlot, new Func<string, string, string?>(LookupImage)); }
            catch (Exception e) { Plugin.Log.LogWarning("Picture lookup for FMTrackerBridge not set: " + e.Message); }
        }

        private static string? LookupImage(string kind, string key)
        {
            try
            {
                var ix = Data.Images;
                switch (kind)
                {
                    case "ready": return ix.Crests.Count + ix.CrestsByName.Count + ix.FaceFolders.Count + ix.MappedFaces.Count + ix.DroppedFaces.Count > 0 ? "1" : null;
                    case "face": return long.TryParse(key, out var id) ? ix.Face(id) : null;
                    case "crest": return Data.CrestFile(key);
                }
            }
            catch { }
            return null;
        }

        private static ConcurrentQueue<string[]> Queue()
        {
            // typeof(AppDomain) is the one object both plugins can lock on.
            lock (typeof(AppDomain))
            {
                if (AppDomain.CurrentDomain.GetData(Slot) is ConcurrentQueue<string[]> q) return q;
                var made = new ConcurrentQueue<string[]>();
                AppDomain.CurrentDomain.SetData(Slot, made);
                return made;
            }
        }

        // FNV-1a over the lines.
        private static ulong Hash(List<string> lines)
        {
            var h = 14695981039346656037UL;
            foreach (var l in lines)
            {
                foreach (var c in l) { h ^= c; h *= 1099511628211UL; }
                h ^= '\n'; h *= 1099511628211UL;
            }
            return h;
        }
    }
}
