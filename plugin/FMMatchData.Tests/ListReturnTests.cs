using FMMatchData.Core.Tracker;
using Xunit;

public class ListReturnTests
{
    private static ListOrigin Origin() => new()
    {
        SaveKey = "s0", Season = "2026/27", Tab = "matches", View = "list", Competition = "Ligat Ha'Al", Venue = "home",
        MatchId = "m7", Offset = 120, Scroll = 600,
    };

    [Fact]
    public void TheReturnIsOnlyForTheListItWasTakenFrom()
    {
        var o = Origin();
        Assert.True(ListReturn.Applies(o, "s0", "2026/27", "matches", "list", "Ligat Ha'Al", "home"));
        Assert.False(ListReturn.Applies(o, "s1", "2026/27", "matches", "list", "Ligat Ha'Al", "home"));   // another save
        Assert.False(ListReturn.Applies(o, "s0", "2025/26", "matches", "list", "Ligat Ha'Al", "home"));   // another season
        Assert.False(ListReturn.Applies(o, "s0", "2026/27", "matches", "months", "Ligat Ha'Al", "home")); // By month
        Assert.False(ListReturn.Applies(o, "s0", "2026/27", "home", "list", "Ligat Ha'Al", "home"));
        Assert.False(ListReturn.Applies(o, "s0", "2026/27", "matches", "list", null, "home"));            // the filters changed
        Assert.False(ListReturn.Applies(o, "s0", "2026/27", "matches", "list", "Ligat Ha'Al", "away"));
        Assert.False(ListReturn.Applies(null, "s0", "2026/27", "matches", "list", "Ligat Ha'Al", "home"));
    }

    [Fact]
    public void TheRowGoesBackToTheOffsetItHad()
    {
        var o = Origin();
        // The rebuilt list starts at the top: the row is 720 px down, it stood 120 px down → scroll 600.
        Assert.Equal(600, ListReturn.Target(o, 0, 720, 2000));
        // Already scrolled somewhere else: the same row, the same place.
        Assert.Equal(600, ListReturn.Target(o, 300, 420, 2000));
        // The list got shorter above it (a match deleted): the row is still put where it stood.
        Assert.Equal(560, ListReturn.Target(o, 0, 680, 2000));
    }

    [Fact]
    public void TheScrollStaysInsideTheList()
    {
        var o = Origin();
        Assert.Equal(400, ListReturn.Target(o, 0, 720, 400));             // the list can't scroll that far any more
        Assert.Equal(0, ListReturn.Target(o, 0, 50, 2000));               // nor above its top
        Assert.Equal(0, ListReturn.Target(o, 0, 720, -30));               // a list shorter than its viewport
    }

    [Fact]
    public void WithoutTheRowItFallsBackToTheOldScroll()
    {
        var o = Origin();
        Assert.Equal(600, ListReturn.Target(o, 0, null, 2000));           // the row is gone
        Assert.Equal(250, ListReturn.Target(o, 0, null, 250));            // …clamped
        Assert.Equal(600, ListReturn.Target(o, 0, float.NaN, 2000));      // or couldn't be measured
        o.Offset = float.NaN;                                             // nothing was measured when it was opened
        Assert.Equal(600, ListReturn.Target(o, 0, 720, 2000));
        o.Scroll = float.NaN;
        Assert.Equal(0, ListReturn.Target(o, 0, null, 2000));
    }
}
