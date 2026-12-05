using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using FMMatchData.Core;
using FMMatchData.Core.Sync;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>The Tracker's fixes carried to the app (0.32.0): recorded, folded, sent, confirmed.</summary>
public class TrackerFixesTests
{
    private const string Now = "2026-12-05T10:00:00Z";

    private static StoredMatch M(string id, string save, string date, string opp, int gf, int ga, string source = "fm") => new()
    {
        Id = id, SaveKey = save, Club = "Maccabi Haifa", Opponent = opp, Competition = "Ligat Ha'Al", Date = date,
        GoalsFor = gf, GoalsAgainst = ga, Source = source,
    };

    private static History Ours(params StoredMatch[] ms)
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "app-3", Name = "Haifa", GameVersion = "FM27", Club = "Maccabi Haifa" });
        h.Matches.AddRange(ms);
        return h;
    }

    private static AppExport App(string exportedAt = Now, params StoredMatch[] ms)
    {
        var e = new AppExport { ExportedAt = exportedAt };
        e.Saves.Add(new SaveInfo { Key = "app-3", Name = "Haifa FM27", GameVersion = "FM27", Club = "Maccabi Haifa" });
        e.Matches.AddRange(ms);
        return e;
    }

    private static ActionResult Run(History h, string action, Dictionary<string, string>? f = null) =>
        TrackerActions.Run(h, "app-3", "Maccabi Haifa", action, f ?? new Dictionary<string, string>());

    [Fact]
    public void AnEditSendsOnlyWhatChangedAndFoldsUntilSent()
    {
        var m = M("app-41", "app-3", "2026-09-14", "Beitar Jerusalem", 2, 1, "app");
        m.AppId = 41;
        var h = Ours(m);
        var form = new Dictionary<string, string> { ["opponent"] = "Beitar Jerusalem", ["competition"] = "Ligat Ha'Al", ["date"] = "2026-09-14", ["venue"] = "home", ["goalsFor"] = "3", ["goalsAgainst"] = "1" };
        Assert.True(Run(h, "match.save:app-41", form).Changed);
        var fix = Assert.Single(h.AppFixes.Pending);
        Assert.Equal("match.edit", fix.Kind);
        Assert.Equal(new[] { "goalsFor" }, fix.Set!.Keys.ToArray());
        Assert.Equal(41, fix.Match!.AppId);
        Assert.Equal(2, fix.Match.GoalsFor); // as it was — how the app finds its copy

        form["venue"] = "away";
        Run(h, "match.save:app-41", form);
        fix = Assert.Single(h.AppFixes.Pending);
        Assert.Equal("3", fix.Set!["goalsFor"]);
        Assert.Equal("away", fix.Set["venue"]);

        // Saving with no change records nothing more.
        Run(h, "match.save:app-41", form);
        Assert.Single(h.AppFixes.Pending);
    }

    [Fact]
    public void ADeleteReplacesAnUnsentEditAndARestoreCancelsAnUnsentDelete()
    {
        var m = M("app-41", "app-3", "2026-09-14", "Beitar Jerusalem", 2, 1, "app");
        var h = Ours(m);
        Run(h, "match.save:app-41", new Dictionary<string, string> { ["stadium"] = "Teddy" });
        Run(h, "match.delete:app-41");
        var fix = Assert.Single(h.AppFixes.Pending);
        Assert.Equal("match.delete", fix.Kind);
        Run(h, "match.restore:app-41");
        Assert.Empty(h.AppFixes.Pending);
        Assert.Empty(h.AppFixes.Restored);
    }

    [Fact]
    public void ARestoreAfterTheDeleteWentOutSendsTheMatchBackWhole()
    {
        var m = M("app-41", "app-3", "2026-09-14", "Beitar Jerusalem", 2, 1, "app");
        var h = Ours(m);
        Run(h, "match.delete:app-41");
        var r = AppSync.Run(h, App(), Now);
        TrackerFixes.MarkSent(h, r.FixesToApp.SelectMany(x => x.Fixes), Now);
        // The app deleted it and confirmed.
        var e = App("2026-12-05T10:05:00Z");
        e.Fixes.Add(new AppFixState { Id = h.AppFixes.Pending[0].Id, Status = "done", Note = "deleted" });
        AppSync.Run(h, e, Now);
        Assert.Empty(h.AppFixes.Pending);

        Run(h, "match.restore:app-41");
        Assert.Contains("app-41", h.AppFixes.Restored);
        var again = AppSync.Run(h, App("2026-12-05T10:10:00Z"), Now);
        Assert.Single(again.ToApp); // came from the app, but restored here: it goes back
    }

    [Fact]
    public void FixesGoInOneBatchPerAppSaveAndWaitForTheAppToConfirm()
    {
        var h = Ours(M("app-41", "app-3", "2026-09-14", "Beitar Jerusalem", 2, 1, "app"));
        Run(h, "merge:Saba|Sabia");
        Run(h, "match.delete:app-41");
        var r = AppSync.Run(h, App(), Now);
        var (save, fixes) = Assert.Single(r.FixesToApp);
        Assert.Equal(3, save);
        Assert.Equal(2, fixes.Count);
        TrackerFixes.MarkSent(h, fixes, Now);

        // The same export compared again: not sent twice.
        Assert.Empty(AppSync.Run(h, App(), Now).FixesToApp);
        // A newer export that hasn't taken them: once more.
        Assert.Single(AppSync.Run(h, App("2026-12-05T10:05:00Z"), Now).FixesToApp);

        var e = App("2026-12-05T10:10:00Z");
        e.Fixes.AddRange(h.AppFixes.Pending.Select(f => new AppFixState { Id = f.Id, Status = "done", Note = TrackerFixes.Describe(f) }));
        var done = AppSync.Run(h, e, Now);
        Assert.Equal(2, done.Report.FixesConfirmed);
        Assert.Empty(h.AppFixes.Pending);
        Assert.Equal(2, h.AppFixes.Done.Count);
    }

    [Fact]
    public void AHallOfFameEntryMadeHereTakesTheAppsIdAndIsNeverTakenBackTwice()
    {
        var h = Ours();
        Run(h, "hof.save:new", new Dictionary<string, string> { ["category"] = "Legend", ["player"] = "Omri Glazer", ["shirt"] = "1" });
        var entry = Assert.Single(h.HallOfFame);
        var fix = Assert.Single(h.AppFixes.Pending);
        Assert.Equal(entry.Id, fix.TrackerRef);
        Assert.Null(fix.HofAppId);

        var r = AppSync.Run(h, App(), Now);
        TrackerFixes.MarkSent(h, r.FixesToApp.SelectMany(x => x.Fixes), Now);
        var e = App("2026-12-05T10:05:00Z");
        e.Fixes.Add(new AppFixState { Id = fix.Id, Status = "done", AppRef = "app-hof-77" });
        e.HallOfFame.Add(new HofEntry { Id = "app-hof-77", Club = "Maccabi Haifa", Category = "Legend", Player = "Omri Glazer", Shirt = 1 });
        AppSync.Run(h, e, Now);
        Assert.Equal("app-hof-77", Assert.Single(h.HallOfFame).Id);

        // Deleted here: its delete names the app's entry, and the sync doesn't bring it back meanwhile.
        Run(h, "hof.delete:app-hof-77");
        var del = Assert.Single(h.AppFixes.Pending);
        Assert.Equal(77, del.HofAppId);
        AppSync.Run(h, e, Now);
        Assert.Empty(h.HallOfFame);
    }

    [Fact]
    public void AnEntryMadeAndDeletedBeforeItWentOutLeavesNothingToSend()
    {
        var h = Ours();
        Run(h, "hof.save:new", new Dictionary<string, string> { ["category"] = "Legend", ["player"] = "Omri Glazer" });
        Run(h, "hof.delete:" + h.HallOfFame[0].Id);
        Assert.Empty(h.AppFixes.Pending);
    }

    [Fact]
    public void AMergeIsAppliedToWhatTheAppStillHasUnderTheOldName()
    {
        var ours = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 0);
        ours.Players.Add(new StoredPlayer { Name = "Saba", FmId = 9, Rating = 7.2 });
        ours.Players.Add(new StoredPlayer { Name = "Sabia", FullName = "Dia'a Saba" });
        var h = Ours(ours);
        Run(h, "merge:Saba|Sabia");
        Assert.Single(h.Matches[0].Players);
        var app = M("fm-555", "app-3", "2026-10-01", "Hapoel Haifa", 1, 0, "app");
        app.Players.Add(new StoredPlayer { Name = "Saba", FmId = 9, Rating = 7.2 });
        app.Players.Add(new StoredPlayer { Name = "Sabia", FullName = "Dia'a Saba", Rating = 6.1 });
        AppSync.Run(h, App(Now, app), Now);
        Assert.Equal(new[] { "Saba" }, h.Matches[0].Players.Select(p => p.Name).ToArray());
    }

    [Fact]
    public void TheWireCarriesTheServersFieldNames()
    {
        var h = Ours(M("app-41", "app-3", "2026-09-14", "Beitar Jerusalem", 2, 1, "app"));
        Run(h, "match.save:app-41", new Dictionary<string, string> { ["stadium"] = "" , ["opponent"] = "Beitar" });
        var json = JsonSerializer.Serialize(h.AppFixes.Pending[0], Store.Json);
        Assert.Contains("\"kind\":\"match.edit\"", json);
        Assert.Contains("\"match\":{\"appId\":41", json);
        Assert.Contains("\"opponent\":\"Beitar\"", json);
    }

    private static StoredSquad Squad(string save, params (long Id, string Name, int Shirt)[] ps) => new()
    {
        SaveKey = save, Club = "Maccabi Haifa",
        Players = ps.Select(p => new StoredSquadPlayer { FmId = p.Id, Name = p.Name, Shirt = p.Shirt, Positions = new List<string> { "MC" } }).ToList(),
    };

    [Fact]
    public void TheSquadGoesToTheAppWhenItChangesOnly()
    {
        var h = Ours();
        h.Squads.Add(Squad("app-3", (7, "Omri Glazer", 1), (9, "Saba", 8)));
        var r = AppSync.Run(h, App(), Now);
        var send = Assert.Single(r.SquadsToApp);
        Assert.Equal(3, send.AppSaveId);
        Assert.Equal("Maccabi Haifa", send.Wire["team"]);
        h.AppSync.SquadsSent[send.SaveKey] = send.Key;

        Assert.Empty(AppSync.Run(h, App(), Now).SquadsToApp);
        h.Squads[0].Players[1].Shirt = 10;
        Assert.Single(AppSync.Run(h, App(), Now).SquadsToApp);
    }

    [Fact]
    public void ASaveWithNoSquadHereTakesTheAppsAndDoesntSendItBack()
    {
        var h = Ours();
        var e = App();
        e.Squads.Add(new AppSquad { SaveKey = "app-3", Players = { new StoredSquadPlayer { FmId = 7, Name = "Omri Glazer", Shirt = 1 } } });
        var r = AppSync.Run(h, e, Now);
        Assert.Equal(1, r.Report.SquadsFromApp);
        Assert.Equal("Omri Glazer", Assert.Single(Assert.Single(h.Squads).Players).Name);
        Assert.Empty(r.SquadsToApp);
        Assert.Empty(AppSync.Run(h, e, Now).SquadsToApp);

        // A save that has its own squad keeps it.
        var h2 = Ours();
        h2.Squads.Add(Squad("app-3", (9, "Saba", 8)));
        AppSync.Run(h2, e, Now);
        Assert.Equal("Saba", Assert.Single(Assert.Single(h2.Squads).Players).Name);
    }
}
