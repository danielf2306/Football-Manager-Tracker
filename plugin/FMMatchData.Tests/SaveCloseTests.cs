using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>0.13.0: closing a finished career so a new save of the same club starts its own history.</summary>
public class SaveCloseTests
{
    private const string Club = "Maccabi Haifa";

    private static History Career()
    {
        var h = new History { Saves = { new SaveInfo { Key = "old", Name = "Maccabi Rebuild", GameVersion = "FM27", Club = Club } } };
        h.Matches.Add(new StoredMatch { Id = "m1", SaveKey = "old", Club = Club, Opponent = "Hapoel Haifa", Date = "2026-11-02", GoalsFor = 2 });
        return h;
    }

    [Fact]
    public void AClosedSaveIsNeverThePlayingOne()
    {
        var h = Career();
        // Before closing: a new career's game date a few weeks after the old save's last match would land in it.
        Assert.Equal("old", SaveResolver.Resolve(h, Club, "FM27", "2026-11-20", create: false)!.Key);

        var r = TrackerActions.Run(h, "old", Club, "save.close:old", new Dictionary<string, string> { ["today"] = "2026-11-14" });
        Assert.True(r.Changed);
        Assert.Equal((true, "2026-11-14"), (h.Saves[0].Closed, h.Saves[0].ClosedOn));

        Assert.Null(SaveResolver.Resolve(h, Club, "FM27", "2026-11-20", create: false));
        var fresh = SaveResolver.Resolve(h, Club, "FM27", "2026-07-01", create: true)!;
        Assert.NotEqual("old", fresh.Key);
        Assert.Equal("Maccabi Haifa (FM27)", fresh.Name);

        // Reopen brings it back.
        TrackerActions.Run(h, "old", Club, "save.reopen:old", new Dictionary<string, string>());
        Assert.False(h.Saves[0].Closed);
        Assert.Null(h.Saves[0].ClosedOn);
    }

    [Fact]
    public void RenameKeepsNamesApart()
    {
        var h = Career();
        h.Saves.Add(new SaveInfo { Key = "new", Name = "Maccabi Haifa (FM27)", GameVersion = "FM27", Club = Club });
        Assert.Equal("neg", TrackerActions.Run(h, "new", Club, "save.rename:new", new Dictionary<string, string> { ["name"] = "maccabi rebuild" }).Tone);
        Assert.True(TrackerActions.Run(h, "new", Club, "save.rename:new", new Dictionary<string, string> { ["name"] = "Maccabi Dynasty II" }).Changed);
        Assert.Equal("Maccabi Dynasty II", h.Saves[1].Name);
    }

    [Fact]
    public void TheDataTabListsSavesWithCloseAndReopen()
    {
        var h = Career();
        var page = TrackerBuilder.Build(h, "old", Club, null, "data", null, "2026-11-14");
        Assert.Equal("saves", page.View);
        Assert.Equal("save.new:", page.Blocks.Single(b => b.Title == "Start a new save").Actions.Single().Action);
        var line = page.Blocks.Single(b => b.Title == "Saves").Lines.Single();
        Assert.Equal(("Maccabi Rebuild", "save.close:old", "now playing"), (line.Text, line.Actions.Single().Action, line.Value));
        h.Saves[0].Closed = true;
        line = TrackerBuilder.Build(h, "old", Club, null, "data", null, "2026-11-14").Blocks.Single(b => b.Title == "Saves").Lines.Single();
        Assert.Equal(("save.reopen:old", "muted"), (line.Actions.Single().Action, line.Tone));
        var edit = TrackerBuilder.Build(h, "old", Club, null, "data", "save:old", "2026-11-14").Blocks.Single(b => b.Kind == "edit");
        Assert.Equal("Maccabi Rebuild", edit.Fields.Single().Value);
    }

    [Fact]
    public void NowPlayingIsTheSaveFmPlaysNotTheOnePicked()
    {
        var h = Career();
        h.Saves.Add(new SaveInfo { Key = "new", Name = "Second go", GameVersion = "FM27", Club = Club });
        var p = TrackerBuilder.Build(h, "old", Club, null, "data", null, "2026-11-14", "saves", null, "new", "2026-11-14");
        Assert.Equal("Save · Maccabi Rebuild", p.Scope);
        var lines = p.Blocks.Single(b => b.Title == "Saves").Lines;
        Assert.Equal(new[] { ("Second go", "now playing"), ("Maccabi Rebuild", null) }, lines.Select(l => (l.Text, l.Value)));
        Assert.Equal(new[] { "save.play:old", "save.close:old" }, lines[1].Actions.Select(a => a.Action));
    }

    [Fact]
    public void ANewSaveStartedByHandIsPinnedUntilClosed()
    {
        var h = Career();
        var none = TrackerActions.Run(h, "old", Club, "save.new:", new Dictionary<string, string> { ["club"] = " ", ["gameVersion"] = "FM27" });
        Assert.Equal("neg", none.Tone);
        var r = TrackerActions.Run(h, "old", Club, "save.new:", new Dictionary<string, string> { ["name"] = "", ["club"] = Club, ["gameVersion"] = "FM27" });
        Assert.True(r.Changed);
        var made = h.Saves.Last();
        Assert.Equal(("Maccabi Haifa (FM27)", Club, "FM27"), (made.Name, made.Club, made.GameVersion));
        Assert.Equal((made.Key, Club), (h.Playing["FM27"], h.Clubs["FM27"]));
        // The same name again is refused; closing the save drops the pin.
        Assert.Equal("neg", TrackerActions.Run(h, "old", Club, "save.new:", new Dictionary<string, string> { ["club"] = Club, ["gameVersion"] = "FM27" }).Tone);
        TrackerActions.Run(h, "old", Club, "save.close:" + made.Key, new Dictionary<string, string>());
        Assert.Empty(h.Playing);
    }

    [Fact]
    public void AnImportedSaveCanBeSetAsTheOnePlayed()
    {
        var h = Career();
        h.Saves[0].Closed = true;
        h.Saves.Add(new SaveInfo { Key = "app-9", Name = "Haifa Again", GameVersion = "FM27", Club = Club });
        h.Saves.Add(new SaveInfo { Key = "app-1", Name = "Maccabi Dynasty", GameVersion = "FM26", Club = Club });
        var lines = TrackerBuilder.Build(h, "", Club, null, "data", null, "2026-06-08").Blocks.Single(b => b.Title == "Saves").Lines;
        Assert.Contains(lines.Single(l => l.Text == "Haifa Again").Actions, a => a.Action == "save.play:app-9");
        var fm27 = new Dictionary<string, string> { ["gameVersion"] = "FM27" };
        Assert.Equal("neg", TrackerActions.Run(h, "", Club, "save.play:app-1", fm27).Tone);  // an FM26 save
        Assert.Equal("neg", TrackerActions.Run(h, "", Club, "save.play:old", fm27).Tone);    // closed
        Assert.True(TrackerActions.Run(h, "", Club, "save.play:app-9", fm27).Changed);
        Assert.Equal(("app-9", Club), (h.Playing["FM27"], h.Clubs["FM27"]));
    }
}
