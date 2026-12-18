using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace FMMatchData.Core.Sync
{
    /// <summary>
    /// The batches the sync hands to FMTrackerBridge, as it sends them to /api/plugin/matches —
    /// the text itself, so it is made once (under the history lock, from the live records) and
    /// enqueued later. The format is the Bridge's and the app's: don't change it here alone.
    /// </summary>
    public static class TrackerEnvelopes
    {
        /// <summary>
        /// What the sync found the app lacks: one match per batch,
        /// {"eventId": "tracker-&lt;fingerprint&gt;", "source": "tracker", "appSaveId": N, "matches": [wire]} —
        /// the app fills / adds it in that app save.
        /// </summary>
        public static List<string> Matches(IReadOnlyList<SyncSend> sends) =>
            sends.Select(x => JsonSerializer.Serialize(new Dictionary<string, object>
            {
                ["eventId"] = "tracker-" + x.Key, ["source"] = "tracker", ["appSaveId"] = x.AppSaveId,
                ["matches"] = new List<object> { x.Wire },
            })).ToList();

        /// <summary>
        /// The Tracker's fixes (0.32.0, TrackerFixes): one batch per app save,
        /// {"eventId": "fixes-&lt;hash&gt;", "source": "tracker", "appSaveId": N, "matches": [], "fixes": [...]} —
        /// the app applies each fix once (src/trackerFixes.ts).
        /// </summary>
        public static List<string> Fixes(IReadOnlyList<(int AppSaveId, List<TrackerFix> Fixes)> batches) =>
            batches.Select(b => JsonSerializer.Serialize(new Dictionary<string, object>
            {
                ["eventId"] = "fixes-" + Hash(b.Fixes.Select(f => f.Id + "|" + f.Tries)).ToString("x16"),
                ["source"] = "tracker", ["appSaveId"] = b.AppSaveId,
                ["matches"] = new List<object>(), ["fixes"] = b.Fixes,
            }, Store.Json)).ToList();

        /// <summary>
        /// The Tracker's squads (0.32.0): {"eventId": "squad-&lt;fingerprint&gt;", "source": "tracker",
        /// "appSaveId": N, "matches": [], "squad": {team, players}} — the app takes it as a squad screen read.
        /// </summary>
        public static List<string> Squads(IReadOnlyList<SquadSend> sends) =>
            sends.Select(x => JsonSerializer.Serialize(new Dictionary<string, object>
            {
                ["eventId"] = "squad-" + x.Key, ["source"] = "tracker", ["appSaveId"] = x.AppSaveId,
                ["matches"] = new List<object>(), ["squad"] = x.Wire,
            })).ToList();

        // FNV-1a over the lines (AppHandoff's own hash — the event id of a fixes batch must stay what it was).
        private static ulong Hash(IEnumerable<string> lines)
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
