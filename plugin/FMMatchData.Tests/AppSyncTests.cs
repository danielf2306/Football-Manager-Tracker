using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Sync;
using Xunit;

/// <summary>The two-way sync with the app (0.30.0): pairing, what each side lacks, what never goes back.</summary>
public class AppSyncTests
{
    private const string Now = "2026-12-04T10:00:00Z";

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

    private static AppExport App(params StoredMatch[] ms)
    {
        var e = new AppExport { ExportedAt = Now };
        e.Saves.Add(new SaveInfo { Key = "app-3", Name = "Haifa FM27", GameVersion = "FM27", Club = "Maccabi Haifa" });
        e.Matches.AddRange(ms);
        return e;
    }

    [Fact]
    public void PairsByDayScoreAndClubWhateverTheIds()
    {
        var ours = M("save-2026-09-14-893", "fm27-haifa", "2026-09-14", "Sport Club Ikhud Qalansawe", 2, 0);
        var app = M("app-41", "app-3", "2026-09-14", "Ikhud Qalansawe", 2, 0, "app");
        var pairs = AppSync.Pair(new List<StoredMatch> { ours }, new List<StoredMatch> { app }, _ => "FM27", _ => "FM27");
        Assert.Single(pairs);
        // Another score that day is not the same match.
        var other = M("app-42", "app-3", "2026-09-14", "Ikhud Qalansawe", 1, 0, "app");
        Assert.Empty(AppSync.Pair(new List<StoredMatch> { ours }, new List<StoredMatch> { other }, _ => "FM27", _ => "FM27"));
        // Nor the same day in another FM.
        Assert.Empty(AppSync.Pair(new List<StoredMatch> { ours }, new List<StoredMatch> { app }, _ => "FM27", _ => "FM26"));
    }

    [Fact]
    public void FillsEachSideWithWhatItLacks()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        ours.Players.Add(new StoredPlayer { Name = "Glazer", FmId = 7, Rating = 7.4, Minutes = 90, Stats = new Dictionary<string, double> { ["xG"] = 0.4 } });
        ours.Stadium = "Sammy Ofer";
        var app = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        app.AppId = 41;
        app.Players.Add(new StoredPlayer { Name = "Glazer", FmId = 7, Rating = 0 });
        app.Weather = "Sunny";
        var h = Ours(ours);

        var r = AppSync.Run(h, App(app), Now);

        Assert.Equal("Sunny", ours.Weather); // from the app
        Assert.Equal(41, ours.AppId);
        var send = Assert.Single(r.ToApp);
        Assert.Equal(3, send.AppSaveId);
        Assert.Equal(41, send.Wire["app_match_id"]);
        Assert.Equal("555", send.Wire["fm_match_id"]);
        var line = Assert.Single(r.Report.MissingInApp);
        Assert.Contains("ratings for 1", line.What);
        Assert.Contains("minutes for 1", line.What);
        Assert.Contains("ground", line.What);
    }

    [Fact]
    public void SendsNothingTwiceAndNothingTheAppHas()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        ours.Stadium = "Sammy Ofer";
        var app = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app");
        var h = Ours(ours);
        var r = AppSync.Run(h, App(app), Now);
        AppSync.MarkSent(h, r.ToApp.Select(x => x.Key), Now);
        Assert.Empty(AppSync.Run(h, App(app), Now).ToApp);

        app.Stadium = "Sammy Ofer";
        Assert.Empty(AppSync.Run(h, App(app), Now).Report.MissingInApp);
    }

    [Fact]
    public void ARecordTheAppStillLacksGoesAgainOnlyWhenTheAppChanged()
    {
        var ours = M("fm-556", "fm27-haifa", "2027-01-23", "Hapoel Ramat Gan", 1, 0);
        ours.Stadium = "Sammy Ofer";
        var app = M("fm-556", "app-3", "2027-01-23", "Hapoel Ramat Gan", 1, 0, "app");
        var h = Ours(ours);
        var e1 = App(app); e1.ExportedAt = "t1";
        var r = AppSync.Run(h, e1, Now);
        Assert.Single(r.ToApp);
        AppSync.MarkSent(h, r.ToApp.Select(x => x.Key), "t1");
        // the same export compared again (304): nothing
        Assert.Empty(AppSync.Run(h, e1, Now).ToApp);
        // the app's history moved on and it still lacks the ground (the send failed): once more, up to MaxTries
        for (var i = 2; i <= AppSync.MaxTries; i++)
        {
            var e = App(app); e.ExportedAt = "t" + i;
            var again = AppSync.Run(h, e, Now);
            Assert.Single(again.ToApp);
            AppSync.MarkSent(h, again.ToApp.Select(x => x.Key), e.ExportedAt);
        }
        var later = App(app); later.ExportedAt = "t9";
        Assert.Empty(AppSync.Run(h, later, Now).ToApp);
    }

    [Fact]
    public void ARecordSentBeforeTriesWereKeptGetsOneMoreTry()
    {
        var ours = M("fm-557", "fm27-haifa", "2027-01-23", "Hapoel Ramat Gan", 1, 0);
        ours.Stadium = "Sammy Ofer";
        var app = M("fm-557", "app-3", "2027-01-23", "Hapoel Ramat Gan", 1, 0, "app");
        var h = Ours(ours);
        var r = AppSync.Run(h, App(app), Now);
        h.AppSync.Sent.Add(r.ToApp[0].Key); // as 0.30.0 kept it
        Assert.Single(AppSync.Run(h, App(app), Now).ToApp);
    }

    [Fact]
    public void ANameOnceOnEachSideIsOneManWhateverTheFmIds()
    {
        var ours = M("fm-558", "fm27-haifa", "2027-01-23", "Hapoel Ramat Gan", 1, 0);
        ours.Players.Add(new StoredPlayer { Name = "Levi", FmId = 111, Rating = 7.1 });
        var app = M("fm-558", "app-3", "2027-01-23", "Hapoel Ramat Gan", 1, 0, "app");
        app.Players.Add(new StoredPlayer { Name = "Levi", FmId = 999, Rating = 7.1 });
        Assert.DoesNotContain("a player", AppSync.Missing(app, ours));
    }

    [Fact]
    public void NumbersTheAppDropsAreNeverMissing()
    {
        var ours = M("fm-559", "fm27-haifa", "2027-01-23", "Hapoel Ramat Gan", 1, 0);
        ours.Players.Add(new StoredPlayer { Name = "Levi", FmId = 111, Stats = new() { ["Tackles"] = 2, ["bad key"] = 1, ["Huge"] = 5_000_000 } });
        var app = M("fm-559", "app-3", "2027-01-23", "Hapoel Ramat Gan", 1, 0, "app");
        app.Players.Add(new StoredPlayer { Name = "Levi", FmId = 111, Stats = new() { ["Tackles"] = 2 } });
        Assert.Empty(AppSync.Missing(app, ours));
        ours.Players[0].Stats!["Interceptions"] = 3;
        Assert.Contains("FM stats for 1", AppSync.Missing(app, ours));
    }

    [Fact]
    public void AMatchTheAppLacksGoesWholeToItsSave()
    {
        var known = M("fm-1", "fm27-haifa", "2026-09-01", "Beitar Jerusalem", 3, 1);
        var missing = M("save-2026-09-20-885", "fm27-haifa", "2026-09-20", "Hapoel Tel Aviv", 2, 0, "save");
        var app = M("fm-1", "app-3", "2026-09-01", "Beitar Jerusalem", 3, 1, "app");
        var r = AppSync.Run(Ours(known, missing), App(app), Now);
        var send = Assert.Single(r.ToApp);
        Assert.Equal("Hapoel Tel Aviv", send.Wire["opponent"]);
        Assert.Equal(3, send.AppSaveId);
        Assert.False(send.Wire.ContainsKey("app_match_id"));
    }

    [Fact]
    public void AMatchThatCameFromTheAppIsNeverSentBack()
    {
        // Deleted in the app since: reported, not re-created.
        var gone = M("app-17", "app-3", "2026-08-30", "Bnei Sakhnin", 0, 1, "app");
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "app-3", Name = "Haifa FM27", GameVersion = "FM27", Club = "Maccabi Haifa" });
        h.Matches.Add(gone);
        var r = AppSync.Run(h, App(), Now);
        Assert.Empty(r.ToApp);
        Assert.Contains("deleted there", Assert.Single(r.Report.NotSent).What);
    }

    [Fact]
    public void AddsTheAppsMatchesButNeverOneDeletedHereOrASecondOnADay()
    {
        var h = Ours(M("fm-9", "fm27-haifa", "2026-11-02", "Maccabi Netanya", 1, 0));
        var deleted = M("app-50", "app-3", "2026-11-09", "Hapoel Jerusalem", 2, 2, "app");
        h.Deleted.Add(M("fm-77", "fm27-haifa", "2026-11-09", "Hapoel Jerusalem", 2, 2));
        var sameDay = M("app-51", "app-3", "2026-11-02", "Maccabi Netanya", 2, 0, "app");
        var fresh = M("app-52", "app-3", "2026-11-16", "Maccabi Bnei Reineh", 4, 0, "app");
        var pairedTwin = M("fm-9", "app-3", "2026-11-02", "Maccabi Netanya", 1, 0, "app");

        var r = AppSync.Run(h, App(pairedTwin, deleted, sameDay, fresh), Now);

        Assert.True(r.Changed);
        var added = h.Matches.Single(m => m.Id == "app-52");
        Assert.Equal("fm27-haifa", added.SaveKey); // mapped onto our save by the pair
        Assert.DoesNotContain(h.Matches, m => m.Id == "app-50" || m.Id == "app-51");
        // Just added from the app: nothing to send back.
        Assert.Empty(r.ToApp);
        Assert.DoesNotContain(r.Report.NotSent, l => l.MatchId == "app-52");
    }

    [Fact]
    public void AMatchOfASaveTheAppDoesntHaveStaysHere()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "fm26-tlv", Name = "TLV", GameVersion = "FM26", Club = "Hapoel Tel Aviv" });
        h.Matches.Add(new StoredMatch { Id = "fm-3", SaveKey = "fm26-tlv", Club = "Hapoel Tel Aviv", Opponent = "Bnei Yehuda", Competition = "Ligat Ha'Al", Date = "2025-09-01", GoalsFor = 1 });
        var r = AppSync.Run(h, App(), Now);
        Assert.Empty(r.ToApp);
        Assert.Contains("isn't in the app", Assert.Single(r.Report.NotSent).What);
    }

    [Fact]
    public void AnInferredManagerIsNeitherMissingNorSent()
    {
        var ours = M("fm-5", "fm27-haifa", "2026-10-20", "Hapoel Beer Sheva", 0, 0);
        ours.OpponentManager = "R. Kozuch";
        ours.ManagerInferred = true;
        var app = M("fm-5", "app-3", "2026-10-20", "Hapoel Beer Sheva", 0, 0, "app");
        var r = AppSync.Run(Ours(ours), App(app), Now);
        Assert.Empty(r.ToApp);
        Assert.False(AppSync.Wire(ours, app).ContainsKey("opponent_manager"));
    }

    [Fact]
    public void SavesMapByClubAndVersionBeforeAnyPair()
    {
        var h = Ours();
        var (ourToApp, _) = AppSync.MapSaves(h, App(), new List<(StoredMatch, StoredMatch)>());
        Assert.Equal("app-3", ourToApp["fm27-haifa"]);
    }

    [Fact]
    public void TheDataPageShowsTheLastSync()
    {
        var ours = M("fm-555", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        ours.Stadium = "Sammy Ofer";
        var h = Ours(ours);
        var r = AppSync.Run(h, App(M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 1, "app")), Now);
        h.AppSync.Last = r.Report;
        var page = FMMatchData.Core.Tracker.TrackerBuilder.Build(h, "fm27-haifa", "Maccabi Haifa", null, "data", null, "2026-10-02", "syncapp");
        Assert.Contains(page.Blocks, b => b.Title.StartsWith("The app lacks · 1"));
        Assert.Contains(page.Blocks.SelectMany(b => b.Lines), l => l.Actions.Any(a => a.Action == "appsync.now") && l.Actions.Any(a => a.Action == "appsync.refresh"));
    }

    private static History Synced(string? asked = null, Action<SyncReport>? change = null)
    {
        var a = M("fm-1", "fm27-haifa", "2026-10-01", "Hapoel Haifa", 1, 1);
        var h = Ours(a);
        var rep = new SyncReport { At = "2026-12-31T06:00:00Z", OurMatches = 1, AppMatches = 1, Paired = 1, Bridge = true };
        rep.MissingInApp.Add(new SyncLine { MatchId = "fm-1", SaveKey = "fm27-haifa", Date = "2026-10-01", Opponent = "Hapoel Haifa", Score = "1-1", What = "minutes" });
        rep.MissingInApp.Add(new SyncLine { MatchId = "x", SaveKey = "another", Date = "2026-10-02", Opponent = "Beitar Jerusalem", Score = "2-0", What = "minutes" });
        change?.Invoke(rep);
        h.AppSync.Last = rep; h.AppSync.RequestedAt = asked;
        return h;
    }

    private static FMMatchData.Core.Tracker.TrackerPage SyncPageOf(History h) =>
        FMMatchData.Core.Tracker.TrackerBuilder.Build(h, "fm27-haifa", "Maccabi Haifa", null, "data", null, "2026-12-05", "syncapp");

    [Fact]
    public void AStaleCountNamesTheSyncItCameFrom()
    {
        var p = SyncPageOf(Synced(asked: "2026-12-31T06:30:00Z"));
        var state = p.Blocks.Single(b => b.Title == "Sync with the app").Lines.Single();
        Assert.StartsWith("No answer yet (asked at ", state.Text);
        Assert.Equal(("No answer", "gold"), (state.Badge, state.BadgeTone));
        var tiles = p.Blocks.Single(b => b.Kind == "tiles");
        Assert.Contains("not the one asked for at", tiles.Note);
        Assert.DoesNotContain("asked for", SyncPageOf(Synced()).Blocks.Single(b => b.Kind == "tiles").Note);
        // The tile counts every save, the list this one's — and says so.
        Assert.Equal(("2", "1 in this save"), (tiles.Tiles[3].Value, tiles.Tiles[3].Sub));
        var lacks = p.Blocks.Single(b => b.Title == "The app lacks · 1");
        Assert.Equal(("match:fm-1", "Hapoel Haifa", "this save"), (lacks.Lines.Single().Open, lacks.Lines.Single().Clubs!.Single().Name, lacks.Source));
        Assert.StartsWith("Save · ", p.Scope);
    }

    [Fact]
    public void EachSyncStateHasItsOwnWord()
    {
        string? Badge(History h) => SyncPageOf(h).Blocks.Single(b => b.Title == "Sync with the app").Lines.Single().Badge;
        Assert.Equal("Not synced", Badge(Ours()));
        Assert.Equal("Synced", Badge(Synced()));
        Assert.Equal("Waiting", Badge(Synced(asked: DateTime.UtcNow.ToString("o"))));
        Assert.Equal("Not handed over", Badge(Synced(change: r => r.HandoffFailed = true)));
        Assert.Equal("Not handed over", Badge(Synced(change: r => r.Bridge = false)));
        var unsaved = Synced(change: r => r.LocalSaveError = "in use");
        Assert.Equal("Not saved here", Badge(unsaved));
        Assert.Contains(SyncPageOf(unsaved).Blocks, b => b.Title == "Not saved on this PC" && b.State == "failed");
        Assert.Single(SyncPageOf(Ours()).Blocks);   // never synced: the state alone, no made-up counts
    }

    [Fact]
    public void HandedOverIsExplainedUnderTheListItIsAbout()
    {
        var p = SyncPageOf(Synced(change: r => r.Handed = 2));
        Assert.StartsWith("Handed to FMTrackerBridge means its queue has it", p.Blocks.Single(b => b.Title.StartsWith("The app lacks")).Note);
        // No match of this save among them: the sentence stands alone.
        p = SyncPageOf(Synced(change: r => { r.Handed = 1; r.MissingInApp.RemoveAt(0); }));
        Assert.Contains(p.Blocks, b => b.Slot == "datanote" && b.Note.StartsWith("Handed to FMTrackerBridge means"));
    }

    [Fact]
    public void SyncNowShowsSyncingUntilASyncAnswersIt()
    {
        var asked = new System.DateTime(2027, 1, 1, 10, 0, 0, System.DateTimeKind.Utc);
        var s = new SyncState { RequestedAt = asked.ToString("o") };
        Assert.Equal("waiting", FMMatchData.Core.Tracker.TrackerBuilder.SyncPending(s, asked.AddSeconds(10)));
        Assert.Equal("late", FMMatchData.Core.Tracker.TrackerBuilder.SyncPending(s, asked.AddSeconds(120)));
        s.Last = new SyncReport { At = asked.AddSeconds(-60).ToString("o") };
        Assert.Equal("waiting", FMMatchData.Core.Tracker.TrackerBuilder.SyncPending(s, asked.AddSeconds(10)));
        s.Last = new SyncReport { At = asked.AddSeconds(5).ToString("o") };
        Assert.Null(FMMatchData.Core.Tracker.TrackerBuilder.SyncPending(s, asked.AddSeconds(10)));
        Assert.Null(FMMatchData.Core.Tracker.TrackerBuilder.SyncPending(new SyncState(), asked));
    }
}
