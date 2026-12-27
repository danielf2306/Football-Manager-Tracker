using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>League tables and knockout trees kept on the PC — the server's import rules.</summary>
public class StandingsTests
{
    public StandingsTests() => ScreenGoldenTests.LoadCompetitions();

    private static List<LeagueTable> Tables(string name) => TableParser.ParseLeagueTables(ScreenGoldenTests.Fixture(name));
    private static KnockoutRound Round(string name) => TableParser.ParseKnockoutRound(ScreenGoldenTests.Fixture(name))!;
    private const string Save = "local-1", Season = "2026/27";

    [Fact]
    public void OurLeagueTableIsKeptPerPointOfTheSeason()
    {
        var h = new History();
        var t = Tables("table-ligat-haal").Single();
        var r = Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, t, "2027-03-01");
        Assert.Equal("done", r.Status);
        var stored = Assert.Single(h.Tables);
        Assert.Equal(("Ligat Ha'Al", 24, (string?)null), (stored.Competition, stored.Played, stored.Group));
        Assert.Equal("Ligat Ha'Al — 1st", r.Toasts.Single().Title);
        Assert.Equal("70 pts after 24 games", r.Toasts.Single().Body);

        // The same read again: unchanged.
        Assert.Equal("unchanged", Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, t, "2027-03-01").Status);

        // A corrected read of the same point replaces it.
        var fixedRead = Tables("table-ligat-haal").Single();
        fixedRead.Rows.First(x => x.Team == "Hapoel Haifa").Points += 1;
        Assert.Equal("done", Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, fixedRead, "2027-03-01").Status);
        Assert.Equal(34, Assert.Single(h.Tables).Rows.First(x => x.Team == "Hapoel Haifa").Points);

        // A later round is a new table; our move shows.
        var later = Tables("table-ligat-haal").Single();
        foreach (var row in later.Rows) row.Played += 1;
        var top = later.Rows.Single(x => x.Team == "Maccabi Haifa");
        var second = later.Rows.Single(x => x.Position == 2);
        (top.Position, second.Position) = (2, 1);
        var moved = Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, later, "2027-03-08");
        Assert.Equal(2, h.Tables.Count);
        Assert.Equal("Ligat Ha'Al — 2nd (down from 1st)", moved.Toasts.Single().Title);
    }

    [Fact]
    public void ALeagueTableWithoutUsIsNotKept()
    {
        var h = new History();
        var r = Standings.ApplyTable(h, Save, "Beitar Jerusalem FC Moscow", Season, Tables("table-ligat-haal").Single(), null);
        Assert.Equal("skipped", r.Status);
        Assert.Empty(h.Tables);
    }

    [Fact]
    public void TheUefaLeaguePhaseIsFiledUnderTheAppsName()
    {
        var h = new History();
        var r = Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, Tables("table-ucl-league-phase").Single(), "2027-01-30");
        Assert.Equal("done", r.Status);
        Assert.Equal(("Champions League", 8, 36), (h.Tables[0].Competition, h.Tables[0].Played, h.Tables[0].Rows.Count));
    }

    [Fact]
    public void AUefaLeaguePhaseWithoutUsIsNotKept()
    {
        var h = new History();
        var r = Standings.ApplyTable(h, Save, "Hapoel Ironi Kiryat Shmona", Season, Tables("table-ucl-league-phase").Single(), "2027-01-30");
        Assert.NotEqual("done", r.Status);
        Assert.Empty(h.Tables);
    }

    [Fact]
    public void StoredUefaTablesWithoutUsAreTakenOut()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = Save, Club = "Maccabi Haifa" });
        Standings.ApplyTable(h, Save, "Maccabi Haifa", Season, Tables("table-ucl-league-phase").Single(), "2027-01-30");
        h.Tables.Add(new StoredTable { SaveKey = "local-2", Season = Season, Competition = "Champions League", Played = 8, Rows = h.Tables[0].Rows });
        h.Saves.Add(new SaveInfo { Key = "local-2", Club = "Hapoel Ironi Kiryat Shmona" });
        Assert.Equal(1, Standings.DropForeignUefa(h));
        Assert.Equal(Save, Assert.Single(h.Tables).SaveKey);
    }

    [Fact]
    public void TotoCupGroupsAreOneTableEach()
    {
        var h = new History();
        var groups = Tables("table-toto-cup-groups");
        foreach (var g in groups) Assert.Equal("done", Standings.ApplyTable(h, Save, "Hapoel Haifa", Season, g, "2026-09-01").Status);
        Assert.Equal(new[] { "Group A", "Group B" }, h.Tables.Select(t => t.Group));
        Assert.All(h.Tables, t => Assert.Equal("Toto Cup", t.Competition));
        // Re-read: unchanged; a changed group replaces only itself.
        Assert.All(groups, g => Assert.Equal("unchanged", Standings.ApplyTable(h, Save, "Hapoel Haifa", Season, g, "2026-09-01").Status));
        groups[1].Rows[0].Points += 3;
        Assert.Equal("done", Standings.ApplyTable(h, Save, "Hapoel Haifa", Season, groups[1], "2026-09-08").Status);
        Assert.Equal(2, h.Tables.Count);
    }

    [Fact]
    public void KnockoutRoundsBuildOneTree()
    {
        var h = new History();
        // We aren't in the play-off round (straight to the Round of 16): with no Champions League
        // match of ours this season the tree isn't ours to keep…
        Assert.Contains("doesn't play in it", Standings.ApplyKnockout(h, Save, "Maccabi Haifa", Season, Round("ko-ucl-playoff")).Log);
        Assert.Empty(h.Brackets);
        // …with one, it is.
        h.Matches.Add(new StoredMatch { Id = "cl", SaveKey = Save, Club = "Maccabi Haifa", Opponent = "Celtic", Competition = "Champions League", Date = "2026-10-20" });
        var playoff = Standings.ApplyKnockout(h, Save, "Maccabi Haifa", Season, Round("ko-ucl-playoff"));
        Assert.Equal("done", playoff.Status);
        var draw = Standings.ApplyKnockout(h, Save, "Maccabi Haifa", Season, Round("ko-ucl-r16-draw"));
        var tree = Assert.Single(h.Brackets);
        Assert.Equal("Champions League", tree.Competition);
        Assert.Equal(new[] { "playoff", "r16" }, tree.Ties.Select(t => t.RoundKey).Distinct());
        Assert.Equal(Enumerable.Range(0, tree.Ties.Count(t => t.RoundKey == "r16")), tree.Ties.Where(t => t.RoundKey == "r16").Select(t => t.Slot!.Value));
        // Our draw: Roma.
        var toast = Assert.Single(draw.Toasts);
        Assert.Equal("Champions League draw — Roma", toast.Title);
        Assert.Equal("Maccabi Haifa will face Roma in the Round of 16", toast.Body);
        // Pressing again changes nothing.
        Assert.Equal("unchanged", Standings.ApplyKnockout(h, Save, "Maccabi Haifa", Season, Round("ko-ucl-r16-draw")).Status);
    }

    [Fact]
    public void ACupRoundWeWonSaysSo()
    {
        var h = new History();
        var r = Standings.ApplyKnockout(h, Save, "Maccabi Haifa", Season, Round("ko-state-cup-fourth-round"));
        Assert.Equal("State Cup", h.Brackets.Single().Competition);
        Assert.Contains(r.Toasts, t => t.Title == "Through in the State Cup" && t.Body == "Knocked out Hapoel Acre in the Round of 32");
        var ours = h.Brackets.Single().Ties.Single(t => t.AwayTeam == "Maccabi Haifa");
        Assert.Equal((0, 4, 0, 4), (ours.Leg1HomeScore!.Value, ours.Leg1AwayScore!.Value, ours.AggHome!.Value, ours.AggAway!.Value));
    }

    [Fact]
    public void ARoundTheAppDoesNotDrawIsSkipped()
    {
        var round = Round("ko-state-cup-fourth-round");
        round.Ties = round.Ties.Take(5).ToList(); // a 5-tie round: before the 32-team bracket
        var r = Standings.ApplyKnockout(new History(), Save, "Maccabi Haifa", Season, round);
        Assert.Equal("skipped", r.Status);
    }

    [Theory]
    [InlineData(1, "1st")]
    [InlineData(2, "2nd")]
    [InlineData(3, "3rd")]
    [InlineData(11, "11th")]
    [InlineData(12, "12th")]
    [InlineData(22, "22nd")]
    public void Ordinals(int n, string s) => Assert.Equal(s, Standings.Ordinal(n));
}

public class CompetitionNameTests
{
    public CompetitionNameTests() => ScreenGoldenTests.LoadCompetitions();

    [Theory]
    [InlineData("Ligat TOTO Winner", "2026-10-01", "Ligat Ha'Al")]
    [InlineData("Gvia HaMedina", null, "State Cup")]
    [InlineData("Gvia HaToto Al", null, "Toto Cup")]
    [InlineData("UEFA Champions League", "2026-10-21", "Champions League")]
    [InlineData("UEFA Champions League", "2026-07-28", "CL Qualifiers")]
    [InlineData("Some Other Cup", null, "Some Other Cup")]
    public void FilesFmNamesTheAppsWay(string fm, string? date, string app) => Assert.Equal(app, Competitions.Normalize(fm, date));

    [Fact]
    public void KnowsTheCups()
    {
        Assert.True(Competitions.IsCup("State Cup"));
        Assert.True(Competitions.IsCup("Toto Cup"));
        Assert.False(Competitions.IsCup("Ligat Ha'Al"));
    }
}

/// <summary>0.34.14: the match page's shot conversion.</summary>
public class ShotConversionTests
{
    [Fact]
    public void ConversionIsGoalsOverShotsForEachSide()
    {
        var m = new StoredMatch { GoalsFor = 3, GoalsAgainst = 0, TeamStats = new TeamStatLines() };
        m.TeamStats.Us["shots"] = 21; m.TeamStats.Them["shots"] = 6;
        Assert.Equal(("14.3%", "0.0%"), FMMatchData.Core.Tracker.TrackerBuilder.ShotConversion(m));
        m.TeamStats.Them.Remove("shots");
        Assert.Equal(("14.3%", (string?)null), FMMatchData.Core.Tracker.TrackerBuilder.ShotConversion(m));
    }
}

/// <summary>0.34.15: the Dashboard's points — league 3/1/0, Europe's league phase 3/1 (knockouts, qualifiers out).</summary>
public class SeasonPointsTests
{
    public SeasonPointsTests() => ScreenGoldenTests.LoadCompetitions();

    private static StoredMatch M(string comp, int gf, int ga, string? date = null) => new() { Competition = comp, GoalsFor = gf, GoalsAgainst = ga, Date = date };

    [Fact]
    public void LeagueAndEuropeArePointedApart()
    {
        var ms = new List<StoredMatch>
        {
            M("Ligat Ha'Al", 2, 0), M("Ligat Ha'Al", 1, 0), M("Ligat Ha'Al", 3, 1),
            M("Europa League", 4, 0, "2027-09-23"), M("Europa League", 1, 1, "2027-10-07"), M("Europa League", 2, 0, "2028-02-15"), M("EL Qualifiers", 1, 1), M("CL Qualifiers", 0, 1), M("Toto Cup", 0, 0), M("Super Cup", 2, 0),
        };
        var p = FMMatchData.Core.Tracker.TrackerBuilder.SeasonPoints(ms, null, null);
        Assert.Equal((9, "Ligat Ha'Al", 4, "Europa League"), (p.League, p.LeagueName, p.Euro, p.EuroName));
        Assert.Equal(10, FMMatchData.Core.Tracker.TrackerBuilder.SeasonPoints(ms, "Ligat Ha'Al", 10).League);
    }
}
