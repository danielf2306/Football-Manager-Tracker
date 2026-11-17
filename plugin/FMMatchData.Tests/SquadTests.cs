using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>The squad and Transfer History screens kept in the local history (Core.Squads), on real FM screens.</summary>
public class SquadTests
{
    private static Squad RealSquad() => SquadParser.ParseSquad(ScreenGoldenTests.Fixture("squad-first-team"))!;
    private static TransferHistory RealTransfers() => SquadParser.ParseTransferHistory(ScreenGoldenTests.Fixture("transfer-history"))!;

    [Fact]
    public void OnlyOurSquadIsRead()
    {
        var lines = ScreenGoldenTests.Fixture("squad-first-team")
            .Select(l => l.Path.EndsWith("Team/IsHuman") ? new BindingLine(l.Path, "False") : l).ToList();
        Assert.Null(SquadParser.ParseSquad(lines));
    }

    [Fact]
    public void FirstReadSavesTheSquadThenNothingNew()
    {
        var h = new History();
        var r = Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-08-01");
        Assert.Equal("done", r.Status);
        Assert.Equal(("Squad saved", "25 players · shirt numbers and positions", "pos"), r.Toasts.Single());
        var coulibaly = h.Squads.Single().Players.First(p => p.Name == "Karim Coulibaly");
        Assert.Equal(2, coulibaly.Shirt);
        Assert.Equal("Abdoul Karim Coulibaly", coulibaly.FullName);
        Assert.Equal(new[] { "LB", "CB", "CDM" }, coulibaly.Positions);
        Assert.Equal("2026-08-01", coulibaly.Since);

        var again = Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-08-05");
        Assert.Equal("unchanged", again.Status);
        Assert.Empty(again.Toasts);
    }

    [Fact]
    public void AReadThatShowsPartOfTheListNeverDropsPlayers()
    {
        // FM binds only the rows on screen: scrolling shows other players, nobody "left".
        var h = new History();
        var top = RealSquad(); top.Players.RemoveRange(15, top.Players.Count - 15);
        var bottom = RealSquad(); bottom.Players.RemoveRange(0, 10);
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", top, "2026-08-01");
        var r = Squads.ApplySquad(h, "s1", "Maccabi Haifa", bottom, "2026-08-01");
        Assert.Equal("done", r.Status);
        Assert.Empty(r.Toasts);                           // the list filling up isn't news
        Assert.Equal(25, h.Squads.Single().Players.Count);
        Assert.Empty(h.Squads.Single().Former);
        Assert.Equal("unchanged", Squads.ApplySquad(h, "s1", "Maccabi Haifa", top, "2026-08-02").Status);
    }

    [Fact]
    public void JoinsAndShirtChangesBecomeOnePopUpAndATransferOutLeaves()
    {
        var h = new History();
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-08-01");
        var next = RealSquad();
        var leaving = next.Players[1];
        next.Players.RemoveAt(1);
        next.Players[0].ShirtNumber = 5;
        next.Players.Add(new SquadPlayer { FmId = 42, Name = "New Boy", ShirtNumber = 30, Positions = { "ST" }, FmPositions = "ST (C)" });

        var r = Squads.ApplySquad(h, "s1", "Maccabi Haifa", next, "2027-01-10");
        var (title, body, _) = r.Toasts.Single();
        Assert.Equal("Squad updated", title);
        Assert.Equal("New in the squad: New Boy · Shirt numbers: Karim Coulibaly #5 (was #2).", body);
        Assert.Contains(h.Squads.Single().Players, p => p.FmId == leaving.FmId); // missing from a read ≠ gone
        Assert.Equal("2027-01-10", h.Squads.Single().Players.Single(p => p.FmId == 42).Since);

        // He leaves when the Transfer History says so.
        var sale = new TransferHistory { Season = "2026/27", Transfers = { new ScreenTransfer { Direction = "out", Type = "Sold", Name = leaving.Name, Club = "Elsewhere", Date = "2027-01-20", Fee = 1000000 } } };
        Squads.ApplyTransfers(h, "s1", sale, "2027-01-21");
        var former = h.Squads.Single().Former.Single();
        Assert.Equal((leaving.FmId, "2026-08-01", "2027-01-20"), (former.FmId, former.Since, former.Until));

        // Back from a loan: in the squad again, no longer a former player.
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2027-07-01");
        Assert.DoesNotContain(h.Squads.Single().Former, f => f.FmId == leaving.FmId);
    }

    [Fact]
    public void APlayerOutOnLoanIsNotInTheSquadThoughFmListsHim()
    {
        // FM's squad list keeps showing a player who is out on loan (Kenji Gorré at Baltika).
        var h = new History();
        var loaned = RealSquad().Players[3];
        var loan = new TransferHistory { Season = "2026/27", Transfers = { new ScreenTransfer { Direction = "out", Type = "Loan Out", Loan = true, Name = loaned.Name, Club = "Baltika", Date = "2026-07-23" } } };
        // The squad was read first (he's in), then the Transfer History: he leaves, though the loan began before the read.
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-07-24");
        Squads.ApplyTransfers(h, "s1", loan, "2026-07-24");
        Assert.DoesNotContain(h.Squads.Single().Players, p => p.FmId == loaned.FmId);
        // Later squad reads still list him: he stays out, and nobody "joins".
        var again = Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-09-01");
        Assert.Equal("unchanged", again.Status);
        Assert.Equal(24, h.Squads.Single().Players.Count);
        // The season after, the list has him back.
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2027-07-05");
        Assert.Contains(h.Squads.Single().Players, p => p.FmId == loaned.FmId);
    }

    [Fact]
    public void OneNewPlayerJoins()
    {
        var h = new History();
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-08-01");
        var next = RealSquad();
        next.Players.Add(new SquadPlayer { FmId = 42, Name = "New Boy" });
        Assert.Equal("New Boy joins the squad", Squads.ApplySquad(h, "s1", "Maccabi Haifa", next, "2026-08-02").Toasts.Single().Item1);
    }

    [Fact]
    public void SavesAreKeptApart()
    {
        var h = new History();
        Squads.ApplySquad(h, "s1", "Maccabi Haifa", RealSquad(), "2026-08-01");
        Assert.Equal("Squad saved", Squads.ApplySquad(h, "s2", "Maccabi Haifa", RealSquad(), "2026-08-01").Toasts.Single().Item1);
        Assert.Equal(2, h.Squads.Count);
    }

    [Fact]
    public void TransferHistoryIsKeptOnceWithOneSummary()
    {
        var h = new History();
        var screen = RealTransfers();
        var r = Squads.ApplyTransfers(h, "s1", screen, "2026-09-01");
        Assert.Equal("done", r.Status);
        Assert.Equal(18, h.Transfers.Count);
        var (title, body, _) = r.Toasts.Single();
        Assert.Equal("2026/27 transfers saved", title);
        Assert.StartsWith("In (", body);
        var mora = h.Transfers.Single(t => t.Name == "Gilberto Mora");
        Assert.Equal(("in", "Bought", "Tijuana", "€7.92M", "2026/27"), (mora.Direction, mora.Type, mora.Club, mora.FeeText, mora.Season));

        var again = Squads.ApplyTransfers(h, "s1", RealTransfers(), "2026-09-05");
        Assert.Equal("unchanged", again.Status);
        Assert.Equal(18, h.Transfers.Count);
    }

    [Fact]
    public void AFewNewTransfersGetAPopUpEach()
    {
        var h = new History();
        var screen = RealTransfers();
        var late = screen.Transfers.Where(t => t.Name is "Crysencio Summerville" or "Jon Morcillo").ToList();
        screen.Transfers.RemoveAll(t => late.Contains(t));
        Squads.ApplyTransfers(h, "s1", screen, "2026-08-01");

        var r = Squads.ApplyTransfers(h, "s1", RealTransfers(), "2026-09-01");
        Assert.Equal(new[] { ("Sold: Jon Morcillo", "To Athletic Club · €2.98M", "muted"), ("Signed: Crysencio Summerville", "From Al-Hilal · €4.37M", "pos") }, r.Toasts);
    }

    [Fact]
    public void Fm27TransferHistoryNamesItsOwnTables()
    {
        // FM27 has no TransferHistoryTable level, and its arrivals table is not the first one.
        var t = SquadParser.ParseTransferHistory(ProfileInjuryTests.Dump("fm27-transfer-history"))!;
        Assert.Equal(("2026/27", 2026), (t.Season, t.Year));
        var lavi = t.Transfers.Single(x => x.Name == "Neta Lavi");
        Assert.Equal(("in", "Bought", "FC Machida", "2026-06-11"), (lavi.Direction, lavi.Type, lavi.Club, lavi.Date));
        var arazi = t.Transfers.Single(x => x.Name == "Amit Arazi");
        Assert.Equal(("out", "Loan Out", "Bnei Yehuda"), (arazi.Direction, arazi.Type, arazi.Club));
        Assert.Equal(("in", "Free"), t.Transfers.Where(x => x.Name == "Eli Dasa").Select(x => (x.Direction, x.Type)).Single());
        Assert.Equal(("out", "Released", (string?)null), t.Transfers.Where(x => x.Name == "Michael Ohana").Select(x => (x.Direction, x.Type, x.Club)).Single());
        Assert.Equal(10, t.Transfers.Count(x => x.Direction == "in")); // of 11: FM binds the rows near the screen
    }

    private static History WithOurMatch()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "a", GameVersion = "FM27" });
        var m = new StoredMatch { SaveKey = "a" };
        for (var i = 0; i < 14; i++) m.Players.Add(new StoredPlayer { Name = "Ours" + i, FmId = 100 + i });
        m.Players.Add(new StoredPlayer { Name = "Bruno", Rating = 6.59 });
        m.Players.Add(new StoredPlayer { Name = "Bruninho", FmId = 300 });
        h.Matches.Add(m);
        return h;
    }

    private static Squad List(int from, int count) =>
        new() { Players = Enumerable.Range(from, count).Select(i => new SquadPlayer { FmId = i, Name = "P" + i }).ToList() };

    [Fact]
    public void AnotherClubsSquadIsNeverStored()
    {
        var h = WithOurMatch();
        Assert.Equal("skipped", Squads.ApplySquad(h, "a", "Maccabi Haifa", List(500, 28), "2026-08-20").Status);
        Assert.Empty(h.Squads);
        // Ours: the players who played, plus reserves and a new signing.
        var ours = List(100, 14);
        ours.Players.AddRange(List(900, 12).Players);
        Assert.Equal("done", Squads.ApplySquad(h, "a", "Maccabi Haifa", ours, "2026-08-20").Status);
        Assert.Equal(26, h.Squads.Single().Players.Count);
    }

    [Fact]
    public void AListNamingAnotherClubIsNeverOurs()
    {
        var h = WithOurMatch();
        var theirs = List(100, 14); // even with our own players in it
        theirs.Team = "Hapoel Tel-Aviv";
        var r = Squads.ApplySquad(h, "a", "Maccabi Haifa", theirs, "2026-08-20");
        Assert.Equal("skipped", r.Status);
        Assert.Contains("Hapoel Tel-Aviv", r.Log);
        var ours = List(100, 14);
        ours.Team = "Maccabi Haifa";
        Assert.Equal("done", Squads.ApplySquad(h, "a", "Maccabi Haifa", ours, "2026-08-20").Status);
    }

    [Fact]
    public void ForeignPlayersAreTakenOutOfAStoredSquad()
    {
        var h = WithOurMatch();
        var squad = new StoredSquad { SaveKey = "a" };
        squad.Players.Add(new StoredSquadPlayer { FmId = 100, Name = "Ours0" });
        squad.Players.Add(new StoredSquadPlayer { FmId = 0, Name = "Some Ours3" });
        squad.Players.Add(new StoredSquadPlayer { FmId = 777, Name = "New Signing" });
        squad.Players.Add(new StoredSquadPlayer { FmId = 501, Name = "Nitai Greis" });
        h.Squads.Add(squad);
        h.Transfers.Add(new StoredTransfer { SaveKey = "a", Direction = "in", Name = "New Signing" });
        Assert.Equal(1, Squads.DropForeign(h));
        Assert.Equal(new[] { "Ours0", "Some Ours3", "New Signing" }, squad.Players.Select(p => p.Name));
    }

    [Fact]
    public void BrunoIsBruninho()
    {
        var h = WithOurMatch();
        Assert.True(DataFixes.ApplyBuiltInAliases(h));
        var rows = h.Matches[0].Players.Where(p => p.Name.StartsWith("Brun")).ToList();
        Assert.Equal("Bruninho", rows.Single().Name);
        Assert.Equal(300, rows.Single().FmId);
        Assert.Equal(6.59, rows.Single().Rating);
        Assert.Equal("Bruninho", DataFixes.Resolve(h, "Bruno"));
        Assert.False(DataFixes.ApplyBuiltInAliases(h));
    }

    [Fact]
    public void StoredFeesAreWrittenAgainForTheRunningGame()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "a", GameVersion = "FM27" });
        h.Saves.Add(new SaveInfo { Key = "b", GameVersion = "FM26" });
        h.Transfers.Add(new StoredTransfer { SaveKey = "a", Name = "Bataille", Fee = 627008, FeeText = "€627K" });
        h.Transfers.Add(new StoredTransfer { SaveKey = "b", Name = "Old", Fee = 627008, FeeText = "€627K" });
        Squads.FeeRate = 1.1641;
        try
        {
            Assert.True(Squads.RefreshFeeTexts(h, "FM27"));
            Assert.Equal(new[] { "€725K", "€627K" }, h.Transfers.Select(t => t.FeeText));
            Assert.False(Squads.RefreshFeeTexts(h, "FM27"));
        }
        finally { Squads.FeeRate = 1; }
    }

    [Theory]
    [InlineData(429516d, "€500K")]
    [InlineData(1374451d, "€1.6M")]
    [InlineData(3865644d, "€4.5M")]
    [InlineData(257710d, "€300K")]
    [InlineData(209948d, "€245K")]
    [InlineData(627008d, "€725K")]
    [InlineData(11166567d, "€13M")]
    [InlineData(0d, null)]
    public void FeesAreShownInFmsCurrency(double held, string? shown)
    {
        // FM holds £; with the € rate the plugin writes what FM's Transfer History shows.
        Squads.FeeRate = 1.1641;
        try { Assert.Equal(shown, Squads.FeeText(held)); }
        finally { Squads.FeeRate = 1; }
    }

    [Theory]
    [InlineData(4369499d, "€4.37M")]
    [InlineData(216992d, "€217K")]
    [InlineData(1000000d, "€1M")]
    [InlineData(950d, "€950")]
    [InlineData(0d, null)]
    public void FeesAsTheAppWritesThem(double fee, string? text) => Assert.Equal(text, SquadParser.FormatFee(fee));
}
