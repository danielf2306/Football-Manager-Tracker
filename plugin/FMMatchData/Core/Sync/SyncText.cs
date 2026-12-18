using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core.Sync
{
    /// <summary>
    /// What a sync's outcome reads as — the log line, the pop-up, the activity entry. Kept in one
    /// place so the words follow the outcome: "from the app" for what the history took, "handed to
    /// FMTrackerBridge" for what its queue took (never "sent" or "saved in the app" — nothing here
    /// knows that), "applied in the app" only for fixes the app's own export lists, and "not saved on
    /// this PC" when history.json couldn't be written. Pure.
    /// </summary>
    public static class SyncText
    {
        private static string N(int n, string one, string many) => $"{n} {(n == 1 ? one : many)}";

        /// <summary>What came in and what was handed over, for one line; empty when nothing did.</summary>
        public static List<string> Parts(SyncOutcome o)
        {
            var rep = o.Report;
            var parts = new List<string>();
            if (rep.FromApp.Count > 0) parts.Add(N(rep.FromApp.Count, "match", "matches") + " from the app");
            if (rep.ProfilesFromApp > 0) parts.Add(N(rep.ProfilesFromApp, "player detail", "player details") + " from the app");
            if (rep.TablesFromApp > 0) parts.Add(N(rep.TablesFromApp, "table", "tables") + " from the app");
            if (rep.SquadsFromApp > 0) parts.Add(N(rep.SquadsFromApp, "squad", "squads") + " from the app");
            if (o.Matches.Handed) parts.Add(N(o.Matches.Count, "match", "matches") + " handed to FMTrackerBridge");
            if (o.Fixes.Handed) parts.Add(N(o.Fixes.Count, "fix", "fixes") + " handed to FMTrackerBridge");
            if (o.Squads.Handed) parts.Add(N(o.Squads.Count, "squad", "squads") + " handed to FMTrackerBridge");
            if (o.FixesConfirmed > 0) parts.Add(N(o.FixesConfirmed, "fix", "fixes") + " applied in the app");
            return parts;
        }

        /// <summary>What is still here though the app lacks it, and why; empty when nothing is.</summary>
        public static List<string> Held(SyncOutcome o)
        {
            var held = new List<string>();
            int none = o.Handoffs.Where(x => x.Status == BridgeHandoff.NoBridge).Sum(x => x.Count),
                failed = o.Handoffs.Where(x => x.Status == BridgeHandoff.Failed).Sum(x => x.Count);
            if (none > 0) held.Add($"{none} for the app wait for FMTrackerBridge 0.14.0+ (it isn't running)");
            if (failed > 0) held.Add($"{failed} for the app weren't taken by FMTrackerBridge — they go with the next sync");
            return held;
        }

        public static string LogLine(SyncOutcome o)
        {
            var rep = o.Report;
            var parts = Parts(o);
            var held = Held(o);
            return $"{rep.Paired} paired of {rep.OurMatches} here / {rep.AppMatches} in the app"
                + (parts.Count > 0 ? " — " + string.Join(" · ", parts) : " — nothing new")
                + (held.Count > 0 ? "; " + string.Join("; ", held) : "")
                + (o.Local == LocalSave.Failed ? "; NOT saved on this PC" : "");
        }

        /// <summary>The pop-up, or null for a sync nobody asked for that changed nothing.</summary>
        public static (string Title, string Detail, string Tone)? Toast(SyncOutcome o)
        {
            var parts = Parts(o);
            var detail = string.Join(" · ", parts);
            if (o.Local == LocalSave.Failed)
                return ("Sync not saved on this PC", (detail.Length > 0 ? detail + " — " : "") + "history.json couldn't be written", "neg");
            if (parts.Count > 0) return ("Synced with the app", detail, "pos");
            if (o.HandoffFailed) return ("Synced with the app", "FMTrackerBridge didn't take what the app lacks — it goes with the next sync", "gold");
            if (o.Asked) return ("Synced with the app", $"Nothing new — {o.Report.Paired} of {o.Report.OurMatches} paired, the app lacks {o.Report.MissingInApp.Count}", "muted");
            return null;
        }
    }
}
