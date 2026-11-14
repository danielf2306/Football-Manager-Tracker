using FMMatchData.Core;
using Xunit;

/// <summary>A player's face is found by his id in the save on screen, not by his name in another save.</summary>
public class FaceIdTests
{
    private static History Two()
    {
        var h = new History();
        // An old save, imported from the app: its "Levi" is another man.
        h.Matches.Add(new StoredMatch { Id = "old", SaveKey = "fm26", Date = "2025-09-01", Players = { new StoredPlayer { Name = "Levi", FmId = 111 }, new StoredPlayer { Name = "Dasa", FmId = 42017841 } } });
        h.Matches.Add(new StoredMatch { Id = "new", SaveKey = "fm27", Date = "2026-07-25", Players = { new StoredPlayer { Name = "Levi", FmId = 222 }, new StoredPlayer { Name = "Glazer", FmId = 333 } } });
        h.Squads.Add(new StoredSquad { SaveKey = "fm27", Players = { new StoredSquadPlayer { Name = "Yarin Levi", FullName = "Yarin Levi", FmId = 222 }, new StoredSquadPlayer { Name = "Sean Goldberg", FmId = 444 } } });
        return h;
    }

    [Fact]
    public void TheSaveOnScreenDecides()
    {
        var h = Two();
        Assert.Equal(222, FaceIds.Of(h, "fm27", "Levi"));
        Assert.Equal(111, FaceIds.Of(h, "fm26", "Levi"));
        Assert.Equal(444, FaceIds.Of(h, "fm27", "Sean Goldberg"));   // from the squad FM listed
    }

    [Fact]
    public void AnotherSaveIsAskedOnlyForANameThatIsOnePerson()
    {
        var h = Two();
        Assert.Equal(42017841, FaceIds.Of(h, "fm27", "Dasa"));       // one Dasa anywhere
        Assert.Null(FaceIds.Of(h, "none", "Levi"));                  // two men: no face rather than the wrong one
        Assert.Null(FaceIds.Of(h, "fm27", "Nobody"));
    }
}

/// <summary>A player is shown as FM's squad list names him, whatever name his match rows are stored under.</summary>
public class DisplayNameTests
{
    [Fact]
    public void TheSquadsNameIsShownAndTheRowStillOpensTheStoredOne()
    {
        var h = new History();
        h.Matches.Add(new StoredMatch { Id = "m", SaveKey = "s", Date = "2026-07-25", Players = { new StoredPlayer { Name = "Glazer", FmId = 1 }, new StoredPlayer { Name = "Tsunami", FmId = 2 }, new StoredPlayer { Name = "Brazão", FmId = 3 } } });
        h.Squads.Add(new StoredSquad { SaveKey = "s", Players = { new StoredSquadPlayer { Name = "Omri Glazer", FmId = 1 }, new StoredSquadPlayer { Name = "Tsunami", FmId = 2 }, new StoredSquadPlayer { Name = "Pedro Brazão", FmId = 3 } } });
        Assert.Equal("Omri Glazer", FMMatchData.Core.Tracker.DisplayNames.Of(h, "s", "Glazer"));
        Assert.Null(FMMatchData.Core.Tracker.DisplayNames.Of(h, "s", "Tsunami"));       // already his name
        Assert.Null(FMMatchData.Core.Tracker.DisplayNames.Of(h, "other", "Glazer"));    // another save: untouched

        var page = new FMMatchData.Core.Tracker.TrackerPage { Title = "Brazão" };
        var block = new FMMatchData.Core.Tracker.Block();
        block.Lines.Add(new FMMatchData.Core.Tracker.Line { Text = "Glazer", Open = "player:Glazer" });
        block.Lines.Add(new FMMatchData.Core.Tracker.Line { Text = "Omri Glazer", Open = "player:Glazer" });
        block.Rows.Add(new FMMatchData.Core.Tracker.TableRowView { Cells = { "1", "Brazão", "90" }, Open = "player:Brazão" });
        page.Blocks.Add(block);
        FMMatchData.Core.Tracker.DisplayNames.Apply(page, h, "s", "player:Brazão");
        Assert.Equal("Pedro Brazão", page.Title);
        Assert.Equal(new[] { "Omri Glazer", "Omri Glazer" }, new[] { block.Lines[0].Text, block.Lines[1].Text });
        Assert.Equal("Pedro Brazão", block.Rows[0].Cells[1]);
        Assert.Equal("player:Glazer", block.Lines[0].Open);
    }
}
