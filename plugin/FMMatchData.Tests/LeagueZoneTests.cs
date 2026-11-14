using System.IO;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>A league table's zones: FM's own marks (a real FM27 table) and the app's per-league rules.</summary>
public class LeagueZoneTests
{
    public LeagueZoneTests() =>
        LeagueZones.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "leaguerules.json")));

    [Fact]
    public void FmMarksTheLeaderAndTheBottomTwo()
    {
        var zones = LeagueZones.Parse(ProfileInjuryTests.Dump("fm27-league-table-links"));
        Assert.Equal(new[] { (1, "Ch."), (13, "Rel."), (14, "Rel.") }, zones.OrderBy(z => z.Key).Select(z => (z.Key, z.Value)));
    }

    private static StoredTable Table(string competition, int clubs) => new()
    {
        Competition = competition, Played = 3,
        Rows = Enumerable.Range(1, clubs).Select(i => new TableRowDto { Position = i, Team = "Club " + i, Played = 3 }).ToList(),
    };

    [Fact]
    public void TheEuropeanPlacesComeFromTheLeaguesRules()
    {
        var t = Table("Ligat Ha'Al", 14);
        t.Zones = new() { [1] = "Ch.", [13] = "Rel.", [14] = "Rel." };
        Assert.Equal("1 Champion · 2 Europa League Qualifiers · 3–4 Conference League Qualifiers · 13–14 Relegation", LeagueZones.Legend_(t));
        var b = TrackerBuilder.TableBlock(t, "Club 5");
        Assert.Equal(new[] { "gold", "pos", "pos", "pos", null, "neg" }, new[] { 0, 1, 2, 3, 4, 13 }.Select(i => b.Rows[i].Zone));
        Assert.Equal(LeagueZones.Legend_(t), b.Note);
    }

    [Fact]
    public void ALeagueWithoutRulesShowsWhatFmMarks()
    {
        var t = Table("Some League", 10);
        Assert.Equal("", LeagueZones.Legend_(t));
        t.Zones = new() { [1] = "Ch.", [10] = "Rel.", [2] = "Q" };
        Assert.Equal("1 Champion · 2 Q · 10 Relegation", LeagueZones.Legend_(t));
        // A cup group has no league zones.
        t.Group = "Group A";
        Assert.Equal("", LeagueZones.Legend_(t));
    }
}
