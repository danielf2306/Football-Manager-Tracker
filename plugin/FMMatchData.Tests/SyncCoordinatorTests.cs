using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FMMatchData.Core;
using FMMatchData.Core.Sync;
using Xunit;

/// <summary>
/// One sync with the app end to end (Core/Sync/SyncCoordinator) with no game: a history on a temp
/// folder, a Bridge that is a list. What is kept, what is handed over, what is written — and what
/// the result says when the Bridge or the disk isn't there.
/// </summary>
public class SyncCoordinatorTests : IDisposable
{
    private const string Now = "2026-12-04T10:00:00Z";
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "fmd-sync-" + Guid.NewGuid().ToString("N"));
    private string HistoryPath => Path.Combine(_dir, "history.json");

    public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

    private sealed class FakeBridge : IBridgeOutbox
    {
        public bool Here { get; set; } = true;
        public BridgeHandoff Answer = BridgeHandoff.Handed;
        public Action? OnHand;
        public readonly List<string> Batches = new();
        public BridgeHandoff Hand(IReadOnlyList<string> batches)
        {
            OnHand?.Invoke();
            if (Answer == BridgeHandoff.Handed) lock (Batches) Batches.AddRange(batches);
            return Answer;
        }
        public List<string> EventIds() { lock (Batches) return Batches.Select(b => JsonDocument.Parse(b).RootElement.GetProperty("eventId").GetString()!).ToList(); }
    }

    /// <summary>A history, its lock and its file — what Data is to the plugin.</summary>
    private sealed class Rig
    {
        public readonly History H;
        public readonly object Gate = new();
        public readonly HistoryFile File;
        public readonly FakeBridge Bridge = new();
        public readonly SyncCoordinator Sync;
        public Action<string, string> Disk = Store.Write;
        public Rig(History h, string path)
        {
            H = h;
            File = new HistoryFile(path, (p, json) =>
            {
                Assert.False(Monitor.IsEntered(Gate), "the disk is written outside the history lock");
                Disk(p, json);
            });
            Bridge.OnHand = () => Assert.False(Monitor.IsEntered(Gate), "the Bridge is handed to outside the history lock");
            Sync = new SyncCoordinator(new LocalHistory(() => H, Gate, File), Bridge, () => DateTime.Parse(Now).ToUniversalTime());
        }
    }

    private static StoredMatch M(string id, string save, string date, string opp, int gf, int ga, string source = "fm") => new()
    {
        Id = id, SaveKey = save, Club = "Maccabi Haifa", Opponent = opp, Competition = "Ligat Ha'Al", Date = date,
        GoalsFor = gf, GoalsAgainst = ga, Source = source,
    };

    private static History Ours(params StoredMatch[] ms)
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "fm27-haifa", Name = "Haifa", GameVersion = "FM27", Club = "Maccabi Haifa" });
        h.Matches.AddRange(ms);
        return h;
    }

    /// <summary>The app's export as text — each sync reads its own copy, as each fetch gives one.</summary>
    private static string App(params StoredMatch[] ms)
    {
        var e = new AppExport { ExportedAt = Now };
        e.Saves.Add(new SaveInfo { Key = "app-3", Name = "Haifa FM27", GameVersion = "FM27", Club = "Maccabi Haifa" });
        e.Matches.AddRange(ms);
        return JsonSerializer.Serialize(e, Store.Json);
    }

    /// <summary>Ours has a ground the app's copy lacks (→ to the app); the app has a match we lack (→ from the app).</summary>
    private (History H, string Export) BothWays()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        ours.Stadium = "Sammy Ofer";
        var twin = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        twin.AppId = 41;
        var fresh = M("app-52", "app-3", "2026-11-16", "Maccabi Bnei Reineh", 4, 0, "app");
        return (Ours(ours), App(twin, fresh));
    }

    [Fact]
    public void TheSameExportTwiceAddsNothingTwice()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);

        var first = rig.Sync.Sync(export);
        Assert.True(first.Changed);
        Assert.Equal(LocalSave.Saved, first.Local);
        Assert.Equal(1, first.Matches.HandedCount);
        Assert.Equal(2, h.Matches.Count);

        var second = rig.Sync.Sync(export);
        Assert.False(second.Changed);
        Assert.Empty(second.Report.FromApp);
        Assert.Equal(BridgeHandoff.Nothing, second.Matches.Status);
        Assert.Equal(LocalSave.NotNeeded, second.Local);
        Assert.Equal(2, h.Matches.Count);
        Assert.Equal(h.Matches.Count, h.Matches.Select(m => m.Id).Distinct().Count());
        Assert.Single(rig.Bridge.Batches); // handed once, not again for the same export

        var stored = Store.Load(HistoryPath);
        Assert.Equal(new[] { "app-52", "fm-555" }, stored.Matches.Select(m => m.Id).OrderBy(x => x).ToArray());
        Assert.Single(stored.AppSync.Sent);
    }

    [Fact]
    public void WithNoBridgeWhatCameFromTheAppIsSavedAndNothingIsSaidToBeHanded()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Here = false;

        var o = rig.Sync.Sync(export);

        Assert.False(o.Bridge);
        Assert.True(o.Changed);
        Assert.Equal(LocalSave.Saved, o.Local);
        Assert.Contains(Store.Load(HistoryPath).Matches, m => m.Id == "app-52");
        Assert.Equal(BridgeHandoff.NoBridge, o.Matches.Status);
        Assert.Equal(1, o.Matches.Count); // one waits here
        Assert.Equal(0, o.Matches.HandedCount);
        Assert.False(o.AnyHanded);
        Assert.False(o.HandoffFailed);
        Assert.False(o.Report.Bridge);
        Assert.Equal(0, o.Report.Handed);
        Assert.Single(o.Report.MissingInApp); // still listed as what the app lacks
        Assert.Empty(rig.Bridge.Batches);
        Assert.Empty(h.AppSync.Sent);
        Assert.Empty(h.AppSync.Tries);
    }

    [Fact]
    public void AFailedHistoryWriteIsReportedEvenWhenTheBridgeTookItsShare()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath) { Disk = (_, _) => throw new IOException("disk full") };

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.Handed, o.Matches.Status); // the Bridge has it
        Assert.Equal(LocalSave.Failed, o.Local);
        Assert.Equal("disk full", o.SaveError);
        Assert.Equal("disk full", h.AppSync.Last!.LocalSaveError);
        Assert.False(File.Exists(HistoryPath));

        // The history in memory still holds it: the next write that works puts it on disk.
        rig.Disk = Store.Write;
        HistorySnapshot s;
        lock (rig.Gate) s = rig.File.Capture(h);
        Assert.True(rig.File.Write(s));
        var stored = Store.Load(HistoryPath);
        Assert.Contains(stored.Matches, m => m.Id == "app-52");
        Assert.Single(stored.AppSync.Sent);
    }

    [Fact]
    public void AnExportThatCannotBeReadDoesNothing()
    {
        var (h, _) = BothWays();
        var rig = new Rig(h, HistoryPath);
        var o = rig.Sync.Sync("{ not json");
        Assert.False(o.Read);
        Assert.NotNull(o.ReadError);
        Assert.Equal(LocalSave.NotNeeded, o.Local);
        Assert.False(o.AnyHanded);
        Assert.Single(h.Matches);
        Assert.False(File.Exists(HistoryPath));
    }

    [Fact]
    public void ADeletedMatchStaysDeletedWhenTheSameExportComesBack()
    {
        var kept = M("fm-9", "fm27-haifa", "2026-11-02", "Maccabi Netanya", 1, 0);
        var h = Ours(kept);
        // One deleted here that came from the app, one recorded here and deleted — the app still has both.
        h.Deleted.Add(M("app-50", "fm27-haifa", "2026-11-09", "Hapoel Jerusalem", 2, 2, "app"));
        h.Deleted.Add(M("fm-77", "fm27-haifa", "2026-11-23", "Bnei Sakhnin", 3, 1));
        var export = App(
            M("fm-9", "app-3", "2026-11-02", "Maccabi Netanya", 1, 0, "app"),
            M("app-50", "app-3", "2026-11-09", "Hapoel Jerusalem", 2, 2, "app"),
            M("app-60", "app-3", "2026-11-23", "Bnei Sakhnin", 3, 1, "app"));
        var rig = new Rig(h, HistoryPath);

        for (var i = 0; i < 2; i++)
        {
            var o = rig.Sync.Sync(export);
            Assert.Empty(o.Report.FromApp);
            Assert.Equal(new[] { "fm-9" }, h.Matches.Select(m => m.Id).ToArray());
            Assert.Equal(2, h.Deleted.Count);
        }
        Assert.DoesNotContain(rig.Bridge.Batches, b => b.Contains("Hapoel Jerusalem") || b.Contains("Bnei Sakhnin"));
    }

    // ── the boundaries the lock no longer covers ──

    [Fact]
    public void ASecondSyncWaitsForTheFirstSoNothingIsHandedTwice()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        using var inHand = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var calls = 0;
        rig.Bridge.OnHand = () =>
        {
            if (Interlocked.Increment(ref calls) != 1) return;
            inHand.Set();
            Assert.True(release.Wait(TimeSpan.FromSeconds(10)));
        };

        var a = Task.Run(() => rig.Sync.Sync(export));
        Assert.True(inHand.Wait(TimeSpan.FromSeconds(10)));
        var b = Task.Run(() => rig.Sync.Sync(export));
        Assert.False(b.Wait(300)); // the first is still at the Bridge: the second hasn't run
        // The history lock is free meanwhile — the game thread isn't waiting for the Bridge.
        Assert.True(Monitor.TryEnter(rig.Gate, 1000));
        Monitor.Exit(rig.Gate);
        release.Set();
        Assert.True(Task.WaitAll(new Task[] { a, b }, TimeSpan.FromSeconds(10)));

        Assert.Equal(1, a.Result.Matches.HandedCount);
        Assert.Equal(BridgeHandoff.Nothing, b.Result.Matches.Status);
        Assert.Single(rig.Bridge.EventIds());
        Assert.Equal(2, h.Matches.Count);
    }

    [Fact]
    public void AnEditMadeWhileTheBridgeIsHandedToIsKeptAndWritten()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.OnHand = () =>
        {
            // The user, in the Tracker, while the sync is between its two locked steps.
            lock (rig.Gate) h.Matches.Add(M("fm-600", "fm27-haifa", "2026-12-01", "Hapoel Tel Aviv", 2, 0));
        };

        var o = rig.Sync.Sync(export);

        Assert.Equal(LocalSave.Saved, o.Local);
        Assert.Contains(h.Matches, m => m.Id == "fm-600");
        Assert.Equal(new[] { "app-52", "fm-555", "fm-600" }, Store.Load(HistoryPath).Matches.Select(m => m.Id).OrderBy(x => x).ToArray());
    }

    [Fact]
    public void AnOlderSnapshotNeverLandsOverANewerOne()
    {
        var h = Ours(M("fm-1", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1));
        var gate = new object();
        var file = new HistoryFile(HistoryPath);
        HistorySnapshot older, newer;
        lock (gate) older = file.Capture(h);
        lock (gate) { h.Matches.Add(M("fm-2", "fm27-haifa", "2026-10-08", "Beitar Jerusalem", 2, 0)); newer = file.Capture(h); }

        Assert.True(file.Write(newer));
        Assert.False(file.Write(older)); // finished late: dropped, the file keeps the newer history
        Assert.Equal(2, Store.Load(HistoryPath).Matches.Count);
    }

    [Fact]
    public void AnOlderSnapshotIsStillWrittenWhenTheNewerOnesWriteFailed()
    {
        var h = Ours(M("fm-1", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1));
        var fail = true;
        var file = new HistoryFile(HistoryPath, (p, json) => { if (fail) throw new IOException("locked"); Store.Write(p, json); });
        var older = file.Capture(h);
        var newer = file.Capture(h);
        Assert.Throws<IOException>(() => file.Write(newer));
        fail = false;
        Assert.True(file.Write(older));
        Assert.True(File.Exists(HistoryPath));
    }

    [Fact]
    public void WhatTheBridgeDidNotTakeIsNotMarkedSentAndGoesNextTime()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Answer = BridgeHandoff.Failed;

        var o = rig.Sync.Sync(export);
        Assert.True(o.Bridge && o.HandoffFailed);
        Assert.Equal(BridgeHandoff.Failed, o.Matches.Status);
        Assert.Equal(0, o.Matches.HandedCount);
        Assert.Equal(0, o.Report.Handed);
        Assert.Empty(h.AppSync.Sent);
        Assert.Empty(h.AppSync.Tries);

        rig.Bridge.Answer = BridgeHandoff.Handed;
        var again = rig.Sync.Sync(export); // the same export: still goes, it was never out
        Assert.Equal(1, again.Matches.HandedCount);
        Assert.Single(h.AppSync.Sent);
        Assert.StartsWith("1|", h.AppSync.Tries.Values.Single());
    }

    [Fact]
    public void AFixEditedWhileItIsHandedOverBecomesANewFixNotAChangeToTheOneOut()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        var h = Ours(ours);
        var before = TrackerFixes.BeforeEdit(ours);
        ours.Stadium = "Sammy Ofer";
        TrackerFixes.Edited(h, ours, before);
        var twin = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        twin.Stadium = "Sammy Ofer";
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.OnHand = () =>
        {
            lock (rig.Gate)
            {
                var b = TrackerFixes.BeforeEdit(ours);
                ours.Stadium = "Teddy";
                TrackerFixes.Edited(h, ours, b);
            }
        };

        var o = rig.Sync.Sync(App(twin));

        Assert.Equal(1, o.Fixes.HandedCount);
        Assert.Equal(2, h.AppFixes.Pending.Count);
        var sent = h.AppFixes.Pending[0];
        Assert.Equal(1, sent.Tries);
        Assert.Equal("Sammy Ofer", sent.Set!["stadium"]); // what the Bridge has is what the fix still says
        Assert.Equal(0, h.AppFixes.Pending[1].Tries);
        Assert.Equal("Teddy", h.AppFixes.Pending[1].Set!["stadium"]);
        var batch = JsonDocument.Parse(rig.Bridge.Batches.Single(b => b.Contains("\"fixes\":[{"))).RootElement;
        Assert.Equal("Sammy Ofer", batch.GetProperty("fixes")[0].GetProperty("set").GetProperty("stadium").GetString());
    }

    [Fact]
    public void AFixTheBridgeDidNotTakeIsStillUnsent()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        var h = Ours(ours);
        var before = TrackerFixes.BeforeEdit(ours);
        ours.Stadium = "Sammy Ofer";
        TrackerFixes.Edited(h, ours, before);
        var twin = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        twin.Stadium = "Sammy Ofer";
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Answer = BridgeHandoff.Failed;

        var o = rig.Sync.Sync(App(twin));

        Assert.Equal(BridgeHandoff.Failed, o.Fixes.Status);
        var f = Assert.Single(h.AppFixes.Pending);
        Assert.Equal(0, f.Tries);
        Assert.True(string.IsNullOrEmpty(f.TriedAt));
    }

    // ── saved here / handed to the Bridge / no Bridge / failed: each says what it is, and no more ──

    private static string Said(SyncOutcome o) =>
        string.Join("\n", SyncText.Parts(o).Concat(SyncText.Held(o)).Append(SyncText.LogLine(o)).Append(SyncText.Toast(o)?.Title ?? "").Append(SyncText.Toast(o)?.Detail ?? ""));

    private static string SyncPage(History h) =>
        string.Join("\n", FMMatchData.Core.Tracker.TrackerBuilder.Build(h, "fm27-haifa", "Maccabi Haifa", null, "data", null, "2026-12-05", "syncapp")
            .Blocks.SelectMany(b => new[] { b.Title, b.Note }.Concat(b.Lines.Select(l => l.Text + " " + l.Sub))));

    /// <summary>Words that would claim more than a queue taking a batch: nothing here may use them for a handoff.</summary>
    private static void AssertNoDeliveryClaim(string text)
    {
        foreach (var claim in new[] { "sent to the app", "saved in the app", "saved on the website", "uploaded", "delivered", "confirmed", "applied in the app" })
            Assert.DoesNotContain(claim, text, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void AHandoffIsHandedToTheBridgeAndNeverCalledDelivered()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.Handed, o.Matches.Status);
        Assert.Equal(LocalSave.Saved, o.Local);
        Assert.Equal(0, o.FixesConfirmed); // the app confirmed nothing
        var said = Said(o);
        Assert.Contains("1 match handed to FMTrackerBridge", said);
        AssertNoDeliveryClaim(said);
        var page = SyncPage(h);
        Assert.Contains("1 handed to FMTrackerBridge for the app", page);
        Assert.Contains("whether the web app took it shows in the next sync", page);
        AssertNoDeliveryClaim(page);
        // The app still lacks it as far as anyone here knows: it stays listed.
        Assert.Contains("The app lacks · 1", page);
        Assert.Equal(("Synced with the app", "pos"), (SyncText.Toast(o)!.Value.Title, SyncText.Toast(o)!.Value.Tone));
    }

    [Fact]
    public void OnlyAFixTheAppsExportListsIsCalledApplied()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        var h = Ours(ours);
        var before = TrackerFixes.BeforeEdit(ours);
        ours.Stadium = "Sammy Ofer";
        TrackerFixes.Edited(h, ours, before);
        var id = h.AppFixes.Pending.Single().Id;
        var twin = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        twin.Stadium = "Sammy Ofer";
        var rig = new Rig(h, HistoryPath);

        var handed = rig.Sync.Sync(App(twin));
        Assert.Equal(BridgeHandoff.Handed, handed.Fixes.Status);
        Assert.Equal(0, handed.FixesConfirmed);
        Assert.Contains("1 fix handed to FMTrackerBridge", Said(handed));
        AssertNoDeliveryClaim(Said(handed));
        Assert.Single(h.AppFixes.Pending); // still waiting for the app's word

        // The app's next export lists the fix: that, and only that, is "applied in the app".
        var e = JsonSerializer.Deserialize<AppExport>(App(twin), Store.Json)!;
        e.ExportedAt = "2026-12-04T10:05:00Z";
        e.Fixes.Add(new AppFixState { Id = id, Status = "done", Note = "edit" });
        var confirmed = rig.Sync.Sync(JsonSerializer.Serialize(e, Store.Json));
        Assert.Equal(1, confirmed.FixesConfirmed);
        Assert.Contains("1 fix applied in the app", SyncText.Parts(confirmed));
        Assert.Equal(BridgeHandoff.Nothing, confirmed.Fixes.Status);
        Assert.Empty(h.AppFixes.Pending);
    }

    [Fact]
    public void WithNoBridgeNothingIsSaidToBeHandedOnlySavedHere()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Here = false;

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.NoBridge, o.Matches.Status);
        Assert.Equal(LocalSave.Saved, o.Local);
        Assert.DoesNotContain(SyncText.Parts(o), p => p.Contains("handed"));
        Assert.Contains("1 match from the app", SyncText.Parts(o));
        Assert.Contains("1 for the app wait for FMTrackerBridge", string.Join("\n", SyncText.Held(o)));
        AssertNoDeliveryClaim(Said(o));
        var page = SyncPage(h);
        Assert.Contains("isn't running — nothing was handed over", page);
        Assert.DoesNotContain("handed to FMTrackerBridge for the app", page);
        AssertNoDeliveryClaim(page);
    }

    [Fact]
    public void ABridgeThatGoesAwayBeforeTheHandoffIsNoBridgeNotHanded()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Answer = BridgeHandoff.NoBridge; // Here said yes, the queue was gone by the time of the handoff

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.NoBridge, o.Matches.Status);
        Assert.False(o.AnyHanded);
        Assert.Empty(h.AppSync.Sent);
        Assert.Equal(0, h.AppSync.Last!.Handed);
    }

    [Fact]
    public void AFailedHandoffIsFailedNotHandedAndWhatCameInIsStillSavedHere()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Answer = BridgeHandoff.Failed;

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.Failed, o.Matches.Status);
        Assert.Equal(LocalSave.Saved, o.Local);
        Assert.Contains(Store.Load(HistoryPath).Matches, m => m.Id == "app-52");
        Assert.DoesNotContain(SyncText.Parts(o), p => p.Contains("handed"));
        Assert.Contains("weren't taken by FMTrackerBridge", string.Join("\n", SyncText.Held(o)));
        AssertNoDeliveryClaim(Said(o));
        var page = SyncPage(h);
        Assert.Contains("FMTrackerBridge didn't take what it was offered", page);
        Assert.DoesNotContain("handed to FMTrackerBridge for the app", page);
    }

    [Fact]
    public void ABridgeThatThrowsIsAFailedHandoff()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.OnHand = () => throw new InvalidOperationException("queue gone");

        var o = rig.Sync.Sync(export);

        Assert.Equal(BridgeHandoff.Failed, o.Matches.Status);
        Assert.Empty(h.AppSync.Sent);
        Assert.Equal(LocalSave.Saved, o.Local); // what came from the app is kept all the same
    }

    [Fact]
    public void AFailedHistoryWriteIsNeverCalledSavedWhateverTheBridgeTook()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath) { Disk = (_, _) => throw new IOException("disk full") };

        var o = rig.Sync.Sync(export);

        Assert.Equal(LocalSave.Failed, o.Local);
        Assert.Equal(BridgeHandoff.Handed, o.Matches.Status); // each is told as it is
        var toast = SyncText.Toast(o)!.Value;
        Assert.Equal(("Sync not saved on this PC", "neg"), (toast.Title, toast.Tone));
        Assert.Contains("history.json couldn't be written", toast.Detail);
        Assert.Contains("NOT saved on this PC", SyncText.LogLine(o));
        AssertNoDeliveryClaim(Said(o));
        var page = SyncPage(h);
        Assert.Contains("Not saved on this PC", page);
        Assert.Contains("disk full", page);

        // The next sync that does get written clears it.
        rig.Disk = Store.Write;
        lock (rig.Gate) h.AppSync.RequestedAt = Now;
        var next = rig.Sync.Sync(export);
        Assert.Equal(LocalSave.Saved, next.Local);
        Assert.DoesNotContain("Not saved on this PC", SyncPage(h));
    }

    [Fact]
    public void WhatOnlyThisRunKnowsIsNotWrittenIntoTheHistoryFile()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Bridge.Answer = BridgeHandoff.Failed;
        rig.Sync.Sync(export);
        Assert.True(h.AppSync.Last!.HandoffFailed);

        // history.json is what it always was: the report's stored fields, no new ones.
        var last = JsonDocument.Parse(File.ReadAllText(HistoryPath)).RootElement.GetProperty("appSync").GetProperty("last");
        var known = new[] { "at", "exportedAt", "appMatches", "ourMatches", "paired", "fromApp", "profilesFromApp", "tablesFromApp", "missingInApp",
            "handed", "notSent", "bridge", "fixesConfirmed", "fixesHanded", "fixesWaiting", "squadsFromApp", "squadsHanded" };
        Assert.Empty(last.EnumerateObject().Select(p => p.Name).Except(known));
        // …and a history written before reads back the same and writes back the same text.
        var text = File.ReadAllText(HistoryPath);
        Assert.Equal(text, Store.Serialize(Store.Load(HistoryPath)));
    }

    // ── the batches are what FMTrackerBridge has always been handed ──

    [Fact]
    public void TheBatchesKeepTheirShape()
    {
        var (h, export) = BothWays();
        var rig = new Rig(h, HistoryPath);
        rig.Sync.Sync(export);

        var root = JsonDocument.Parse(rig.Bridge.Batches.Single()).RootElement;
        Assert.Equal(new[] { "eventId", "source", "appSaveId", "matches" }, root.EnumerateObject().Select(p => p.Name).ToArray());
        Assert.Equal("tracker-" + h.AppSync.Sent.Single(), root.GetProperty("eventId").GetString());
        Assert.Equal("tracker", root.GetProperty("source").GetString());
        Assert.Equal(3, root.GetProperty("appSaveId").GetInt32());
        var match = Assert.Single(root.GetProperty("matches").EnumerateArray());
        Assert.Equal(41, match.GetProperty("app_match_id").GetInt32());
        Assert.Equal("Hapoel Haifa", match.GetProperty("opponent").GetString());

        var fix = new TrackerFix { Id = "fix-1", Kind = "merge", Keep = "Saba", Merge = "Sabia" };
        var fixes = JsonDocument.Parse(TrackerEnvelopes.Fixes(new[] { (3, new List<TrackerFix> { fix }) }).Single()).RootElement;
        Assert.Equal(new[] { "eventId", "source", "appSaveId", "matches", "fixes" }, fixes.EnumerateObject().Select(p => p.Name).ToArray());
        Assert.Matches("^fixes-[0-9a-f]{16}$", fixes.GetProperty("eventId").GetString()!);
        Assert.Equal(0, fixes.GetProperty("matches").GetArrayLength());
        Assert.Equal("fix-1", fixes.GetProperty("fixes")[0].GetProperty("id").GetString());

        var squad = JsonDocument.Parse(TrackerEnvelopes.Squads(new[] { new SquadSend { AppSaveId = 3, SaveKey = "fm27-haifa", Key = "abc", Wire = new Dictionary<string, object?> { ["team"] = "Maccabi Haifa" } } }).Single()).RootElement;
        Assert.Equal(new[] { "eventId", "source", "appSaveId", "matches", "squad" }, squad.EnumerateObject().Select(p => p.Name).ToArray());
        Assert.Equal("squad-abc", squad.GetProperty("eventId").GetString());

        // To the letter — what AppHandoff wrote before the batches were made in Core (the hash is FNV-1a of "fix-1|0\n").
        Assert.Equal("{\"eventId\":\"fixes-3aaaa23d0b3d4404\",\"source\":\"tracker\",\"appSaveId\":3,\"matches\":[],\"fixes\":[{\"id\":\"fix-1\",\"kind\":\"merge\",\"keep\":\"Saba\",\"merge\":\"Sabia\",\"tries\":0}]}",
            TrackerEnvelopes.Fixes(new[] { (3, new List<TrackerFix> { fix }) }).Single());
        Assert.Equal("{\"eventId\":\"squad-abc\",\"source\":\"tracker\",\"appSaveId\":3,\"matches\":[],\"squad\":{\"team\":\"Maccabi Haifa\"}}",
            TrackerEnvelopes.Squads(new[] { new SquadSend { AppSaveId = 3, SaveKey = "fm27-haifa", Key = "abc", Wire = new Dictionary<string, object?> { ["team"] = "Maccabi Haifa" } } }).Single());
        Assert.Equal("{\"eventId\":\"tracker-k1\",\"source\":\"tracker\",\"appSaveId\":3,\"matches\":[{\"opponent\":\"Hapoel Haifa\",\"goals_for\":1}]}",
            TrackerEnvelopes.Matches(new[] { new SyncSend { Key = "k1", AppSaveId = 3, Wire = new Dictionary<string, object?> { ["opponent"] = "Hapoel Haifa", ["goals_for"] = 1 } } }).Single());
    }
}
