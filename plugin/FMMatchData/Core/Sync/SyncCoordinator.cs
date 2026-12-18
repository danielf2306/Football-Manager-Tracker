using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;

namespace FMMatchData.Core.Sync
{
    /// <summary>
    /// What became of something offered to FMTrackerBridge. The most this side can ever know is
    /// <see cref="Handed"/>: the Bridge's queue took it. Whether the web app then stored it is the
    /// Bridge's and the app's business — nothing here says "sent" or "saved in the app".
    /// </summary>
    public enum BridgeHandoff
    {
        /// <summary>There was nothing to hand over.</summary>
        Nothing,
        /// <summary>The Bridge's queue took it. Not a delivery: the queue is in memory, and the app hasn't answered.</summary>
        Handed,
        /// <summary>No FMTrackerBridge is running: it stays here for a later sync.</summary>
        NoBridge,
        /// <summary>A Bridge was there and the handing over failed: it stays here for a later sync.</summary>
        Failed,
    }

    /// <summary>What became of the sync's changes to the history on this PC (history.json).</summary>
    public enum LocalSave
    {
        /// <summary>The sync left nothing to write.</summary>
        NotNeeded,
        /// <summary>history.json holds it.</summary>
        Saved,
        /// <summary>The write failed: the changes are in memory only, until a later write works.</summary>
        Failed,
    }

    /// <summary>
    /// FMTrackerBridge's outbox as the sync uses it (AppHandoff: the queue the Bridge makes at load and
    /// sends to /api/plugin/matches). One way: batches go in, nothing comes back about them.
    /// </summary>
    public interface IBridgeOutbox
    {
        /// <summary>True when a Bridge is there to take batches.</summary>
        bool Here { get; }
        /// <summary>
        /// Hands the batches (TrackerEnvelopes) over, all or none: <see cref="BridgeHandoff.Handed"/>,
        /// <see cref="BridgeHandoff.NoBridge"/> or <see cref="BridgeHandoff.Failed"/>.
        /// </summary>
        BridgeHandoff Hand(IReadOnlyList<string> batches);
    }

    /// <summary>One kind of thing the sync had for the app (matches, fixes, squads) and what became of it.</summary>
    public sealed class HandoffResult
    {
        public BridgeHandoff Status = BridgeHandoff.Nothing;
        /// <summary>How many records were offered (handed, or still waiting here).</summary>
        public int Count;
        /// <summary>A line per record offered.</summary>
        public List<string> Lines = new();
        public bool Handed => Status == BridgeHandoff.Handed;
        /// <summary>How many the Bridge took.</summary>
        public int HandedCount => Handed ? Count : 0;
    }

    /// <summary>
    /// What one sync did — plain data for the caller to log and show. Four things are kept apart:
    /// what was saved on this PC (<see cref="Local"/>), what was handed to FMTrackerBridge and what
    /// wasn't (<see cref="Matches"/> / <see cref="Fixes"/> / <see cref="Squads"/>), and the one thing the
    /// app itself confirms — the fixes its export lists as applied (<see cref="FixesConfirmed"/>).
    /// </summary>
    public sealed class SyncOutcome
    {
        /// <summary>False when the app's history couldn't be read at all (nothing was done).</summary>
        public bool Read = true;
        public string? ReadError;
        /// <summary>The sync's report (also kept as history.appSync.last).</summary>
        public SyncReport Report = new();
        /// <summary>The history took something from the app.</summary>
        public bool Changed;
        /// <summary>"Sync now" had been pressed.</summary>
        public bool Asked;
        public bool Bridge;
        public HandoffResult Matches = new(), Fixes = new(), Squads = new();
        /// <summary>Fixes the app's own export lists as applied — the only confirmation there is.</summary>
        public int FixesConfirmed => Report.FixesConfirmed;
        public LocalSave Local = LocalSave.NotNeeded;
        public string? SaveError;

        public IEnumerable<HandoffResult> Handoffs => new[] { Matches, Fixes, Squads };
        public bool AnyHanded => Handoffs.Any(x => x.Handed);
        public bool HandoffFailed => Handoffs.Any(x => x.Status == BridgeHandoff.Failed);
    }

    /// <summary>
    /// One sync with the app, start to finish (0.30.0's Data.SyncWithApp): the app's history is compared
    /// with ours under the history lock (AppSync.Run — fill-only, what was deleted stays deleted), what
    /// the app lacks is handed to FMTrackerBridge and history.json is written — both OUTSIDE that lock,
    /// so the game thread never waits for a disk or a queue.
    ///
    /// What keeps that safe: (1) one sync at a time — a second waits for the first to finish; (2) every
    /// record on its way to the Bridge is marked sent in the same locked step that picked it, and
    /// unmarked if the Bridge didn't take it, so an edit made meanwhile is a new record, never folded
    /// into one already out; (3) the history is written from a numbered snapshot (HistoryFile), so an
    /// older one never lands over a newer. The history's owner keeps the lock; this never holds it
    /// across I/O.
    /// </summary>
    public sealed class SyncCoordinator
    {
        private readonly ILocalHistory _local;
        private readonly IBridgeOutbox _bridge;
        private readonly Func<DateTime> _utcNow;
        private readonly object _oneAtATime = new();

        public SyncCoordinator(ILocalHistory local, IBridgeOutbox bridge, Func<DateTime>? utcNow = null)
        {
            _local = local;
            _bridge = bridge;
            _utcNow = utcNow ?? (() => DateTime.UtcNow);
        }

        /// <summary>The app's history as FMTrackerBridge fetched it (GET /api/plugin/export).</summary>
        public SyncOutcome Sync(string json)
        {
            AppExport? export;
            try { export = JsonSerializer.Deserialize<AppExport>(json, Store.Json); }
            catch (Exception e) { return new SyncOutcome { Read = false, ReadError = e.Message }; }
            return export == null ? new SyncOutcome { Read = false } : Sync(export);
        }

        public SyncOutcome Sync(AppExport export)
        {
            lock (_oneAtATime)
            {
                var o = new SyncOutcome();
                try { o.Bridge = _bridge.Here; } catch { o.Bridge = false; }
                var bridge = o.Bridge;

                // 1 — under the history lock: compare, take what we lack, pick and mark what goes out.
                var outbound = _local.Locked(h =>
                {
                    var r = AppSync.Run(h, export, _utcNow().ToString("o", CultureInfo.InvariantCulture));
                    if (r.Changed) ManagerFill.Apply(h);
                    o.Report = r.Report;
                    o.Changed = r.Changed;
                    o.Asked = h.AppSync.RequestedAt != null;
                    h.AppSync.RequestedAt = null;
                    var x = new Outbound();
                    var fixes = r.FixesToApp.SelectMany(b => b.Fixes).ToList();
                    o.Matches.Count = r.ToApp.Count;
                    o.Matches.Lines = r.ToApp.Select(s => $"{s.Wire.GetValueOrDefault("match_date")} vs {s.Wire.GetValueOrDefault("opponent")}").ToList();
                    o.Fixes.Count = fixes.Count;
                    o.Fixes.Lines = fixes.Select(TrackerFixes.Describe).ToList();
                    o.Squads.Count = r.SquadsToApp.Count;
                    o.Squads.Lines = r.SquadsToApp.Select(s => s.SaveKey).ToList();
                    if (!bridge)
                    {
                        foreach (var k in o.Handoffs) if (k.Count > 0) k.Status = BridgeHandoff.NoBridge;
                        return x;
                    }
                    if (r.ToApp.Count > 0)
                    {
                        x.Matches = TrackerEnvelopes.Matches(r.ToApp);
                        foreach (var s in r.ToApp)
                            x.MatchMarks.Add((s.Key, h.AppSync.Sent.Contains(s.Key), h.AppSync.Tries.TryGetValue(s.Key, out var t) ? t : null));
                        AppSync.MarkSent(h, r.ToApp.Select(s => s.Key), export.ExportedAt);
                        foreach (var s in r.ToApp) x.MatchSet[s.Key] = h.AppSync.Tries.GetValueOrDefault(s.Key);
                    }
                    if (r.FixesToApp.Count > 0)
                    {
                        x.Fixes = TrackerEnvelopes.Fixes(r.FixesToApp); // before they're marked: the batch carries each fix as it was
                        x.FixMarks = fixes.Select(f => (f, f.Tries, f.TriedAt)).ToList();
                        TrackerFixes.MarkSent(h, fixes, export.ExportedAt);
                    }
                    if (r.SquadsToApp.Count > 0)
                    {
                        x.Squads = TrackerEnvelopes.Squads(r.SquadsToApp);
                        foreach (var s in r.SquadsToApp)
                        {
                            x.SquadMarks.Add((s.SaveKey, s.Key, h.AppSync.SquadsSent.TryGetValue(s.SaveKey, out var was) ? was : null));
                            h.AppSync.SquadsSent[s.SaveKey] = s.Key;
                        }
                    }
                    return x;
                });

                // 2 — outside it: the Bridge.
                o.Matches.Status = Hand(outbound.Matches, o.Matches.Status);
                o.Fixes.Status = Hand(outbound.Fixes, o.Fixes.Status);
                o.Squads.Status = Hand(outbound.Squads, o.Squads.Status);

                // 3 — under it again: unmark what the Bridge didn't take, close the report, take the snapshot.
                var snapshot = _local.Locked(h =>
                {
                    if (!o.Matches.Handed) UnmarkMatches(h, outbound);
                    if (!o.Fixes.Handed) foreach (var (f, tries, at) in outbound.FixMarks) if (f.Tries == tries + 1) { f.Tries = tries; f.TriedAt = at; }
                    if (!o.Squads.Handed)
                        foreach (var (save, key, was) in outbound.SquadMarks)
                        {
                            if (!h.AppSync.SquadsSent.TryGetValue(save, out var now) || now != key) continue;
                            if (was == null) h.AppSync.SquadsSent.Remove(save); else h.AppSync.SquadsSent[save] = was;
                        }
                    o.Report.Bridge = bridge;
                    o.Report.Handed = o.Matches.HandedCount;
                    o.Report.FixesHanded = o.Fixes.HandedCount;
                    o.Report.SquadsHanded = o.Squads.HandedCount;
                    o.Report.HandoffFailed = o.HandoffFailed;
                    h.AppSync.Last = o.Report;
                    return o.Changed || o.AnyHanded || o.Asked ? _local.Capture(h) : null;
                });

                // 4 — outside it: the disk.
                if (snapshot != null)
                {
                    try { _local.Write(snapshot); o.Local = LocalSave.Saved; }
                    catch (Exception e)
                    {
                        o.Local = LocalSave.Failed;
                        o.SaveError = e.Message;
                        // The Sync page reads the report: it must not look saved.
                        _local.Locked(h => o.Report.LocalSaveError = e.Message);
                    }
                }
                return o;
            }
        }

        private sealed class Outbound
        {
            public List<string> Matches = new(), Fixes = new(), Squads = new();
            /// <summary>Each fingerprint: whether it was among the sent, and its tries, before this sync marked it.</summary>
            public List<(string Key, bool WasSent, string? Tries)> MatchMarks = new();
            /// <summary>What this sync set each fingerprint's tries to.</summary>
            public Dictionary<string, string?> MatchSet = new();
            public List<(TrackerFix Fix, int Tries, string? TriedAt)> FixMarks = new();
            public List<(string SaveKey, string Key, string? Was)> SquadMarks = new();
        }

        /// <summary>What became of one kind's batches; <paramref name="before"/> stands when there were none to hand.</summary>
        private BridgeHandoff Hand(List<string> batches, BridgeHandoff before)
        {
            if (batches.Count == 0) return before;
            try
            {
                var r = _bridge.Hand(batches);
                return r == BridgeHandoff.Nothing ? BridgeHandoff.Failed : r; // offered something: "nothing" is no answer
            }
            catch { return BridgeHandoff.Failed; }
        }

        private static void UnmarkMatches(History h, Outbound x)
        {
            foreach (var (key, wasSent, tries) in x.MatchMarks)
            {
                // Only our own mark is taken back.
                if (!h.AppSync.Tries.TryGetValue(key, out var now) || now != x.MatchSet.GetValueOrDefault(key)) continue;
                if (tries == null) h.AppSync.Tries.Remove(key); else h.AppSync.Tries[key] = tries;
                if (!wasSent) h.AppSync.Sent.Remove(key);
            }
        }
    }
}
