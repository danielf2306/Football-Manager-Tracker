using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>The next matches, kept from FM's schedule tile.</summary>
public class FixtureTests
{
    public FixtureTests() => ScreenGoldenTests.LoadCompetitions();

    private static Schedule Tile(string name) => ScheduleParser.Parse(ScreenGoldenTests.Fixture(name))!;

    [Fact]
    public void KeepsTheNextMatchesUnderTheAppsCompetitionNames()
    {
        var h = new History();
        var r = Fixtures.Apply(h, "s1", Tile("report-hapoel-jerusalem"));
        Assert.Equal("done", r.Status);
        var next = Fixtures.Next(h, "s1", "2027-02-21")!;
        Assert.Equal(("2027-02-24", "Kiryat-Shmona", "home", "State Cup"), (next.Date, next.Opponent, next.Venue, next.Competition));
        Assert.Equal("Next up: Kiryat-Shmona (H)", r.Toasts.Single().Title);
        Assert.StartsWith("State Cup · Wed 24 Feb", r.Toasts.Single().Body);
        Assert.DoesNotContain(h.Fixtures, f => string.CompareOrdinal(f.Date, "2027-02-21") < 0);
        // The same tile again: unchanged, no pop-up.
        Assert.Equal("unchanged", Fixtures.Apply(h, "s1", Tile("report-hapoel-jerusalem")).Status);
    }

    [Fact]
    public void ALaterTileMovesTheWindowAndSaysWhatIsNext()
    {
        var h = new History();
        Fixtures.Apply(h, "s1", Tile("report-hapoel-jerusalem"));       // game date 21 Feb
        var later = Fixtures.Apply(h, "s1", Tile("report-ucl-ferencvaros")); // game date 1 Mar
        Assert.Equal("done", later.Status);
        Assert.Equal("Next up: Roma (A)", later.Toasts.Single().Title);
        Assert.Equal("2027-03-03", h.Fixtures.OrderBy(f => f.Date).First().Date); // February's are gone
        Assert.Equal("Champions League", h.Fixtures.First(f => f.Opponent == "Roma").Competition);
    }

    [Fact]
    public void Fm27sSideTileWorksToo()
    {
        var h = new History();
        var r = Fixtures.Apply(h, "s1", Tile("fm27-schedule-tile"));
        Assert.Equal("done", r.Status);
        var next = Fixtures.Next(h, "s1", "2026-08-29")!;
        Assert.Equal(("Beitar Jerusalem", "Ligat Ha'Al"), (next.Opponent, next.Competition));
    }

    [Fact]
    public void SavesDoNotMix()
    {
        var h = new History();
        Fixtures.Apply(h, "s1", Tile("report-hapoel-jerusalem"));
        Fixtures.Apply(h, "s2", Tile("fm27-schedule-tile"));
        Assert.Equal("Kiryat-Shmona", Fixtures.Next(h, "s1", null)!.Opponent);
        Assert.Equal("Beitar Jerusalem", Fixtures.Next(h, "s2", null)!.Opponent);
    }

    [Fact]
    public void NamesAWhistleMatchsCompetitionFromTheStoredFixture()
    {
        var fx = new List<StoredFixture>
        {
            new() { SaveKey = "s1", Date = "2027-05-19", Opponent = "Hapoel Be'er-Sheva", Competition = "Ligat Ha'Al" },
            new() { SaveKey = "s1", Date = "2027-05-22", Opponent = "Beitar Jerusalem", Competition = "Ligat Ha'Al" },
            new() { SaveKey = "s1", Date = "2027-05-26", Opponent = "Ikhud Qalansawe", Competition = "State Cup" },
        };
        Assert.Equal("Ligat Ha'Al", Fixtures.CompetitionOn(fx, "2027-05-19", "Hapoel Be'er-Sheva"));
        // The whistle's full club name matches loosely.
        Assert.Equal("State Cup", Fixtures.CompetitionOn(fx, "2027-05-26", "Sport Club Ikhud Qalansawe"));
        Assert.Null(Fixtures.CompetitionOn(fx, "2027-05-19", "Beitar Jerusalem"));
        Assert.Null(Fixtures.CompetitionOn(fx, null, "Beitar Jerusalem"));
    }
}
