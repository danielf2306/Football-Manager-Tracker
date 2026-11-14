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

    [Theory]
    [InlineData(4369499d, "€4.37M")]
    [InlineData(216992d, "€217K")]
    [InlineData(1000000d, "€1M")]
    [InlineData(950d, "€950")]
    [InlineData(0d, null)]
    public void FeesAsTheAppWritesThem(double fee, string? text) => Assert.Equal(text, SquadParser.FormatFee(fee));
}
