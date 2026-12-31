using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Save;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>Cups from the save (0.38.0): the user's State Cup 2026/27 semi-finals and final, and small made-up stages.</summary>
public class SaveCupsTests
{
    private const int Haifa = 893;
    private static readonly Dictionary<int, string> Names = new()
    {
        [893] = "Maccabi Haifa", [886] = "Hapoel Beer Sheva", [7062] = "Hapoel Jerusalem", [17730] = "Hapoel Hadera",
        [885] = "Beitar Jerusalem", [897] = "Maccabi Tel Aviv", [10223] = "Ironi Kiryat Shmona", [10214] = "Hapoel Ramat Gan",
    };
    private static string? Name(int row) => Names.TryGetValue(row, out var n) ? n : null;

    public SaveCupsTests() => Competitions.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "competitions.json")));

    private static SaveFrameHead H(int home, int away, string date, string comp, string? stage) => new() { HomeRow = home, AwayRow = away, Date = date, Competition = comp, Stage = stage };

    private static SaveCupsRead StateCup() => SaveCups.Read(new[]
    {
        H(17730, 893, "2027-04-07", "Gvia HaMedina", "Semi Final"),
        H(893, 886, "2027-05-19", "Gvia HaMedina", "Final"),
        H(893, 891, "2027-04-11", "Ligat Ha'Al", "Upper Playoffs"),
        H(897, 885, "2027-04-08", "Toto Cup Al", "Semi Final"),     // a cup with no match of ours: left out
    }, SaveDetailsTests.Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01", Name);

    [Fact]
    public void OneFrameBringsInTheWholeRound()
    {
        var read = StateCup();
        Assert.Equal(new[] { "Semi Final", "Final" }, read.Stages.Select(s => s.Round!.Stage));
        var semis = read.Stages[0].Round!.Ties;
        // The other semi-final has no frame of its own here: its stage id brought it in.
        Assert.Equal(new[] { "Hapoel Hadera", "Hapoel Jerusalem" }, semis.Select(t => t.Home).OrderBy(x => x, StringComparer.Ordinal));
        var ours = semis.Single(t => t.Home == "Hapoel Hadera");
        Assert.Equal(("Maccabi Haifa", 0, 4, "away"), (ours.Away, ours.HomeScore, ours.AwayScore, ours.Winner));
        var final = read.Stages[1].Round!.Ties.Single();
        Assert.Equal(("Maccabi Haifa", "Hapoel Beer Sheva", (string?)null), (final.Home, final.Away, final.Winner));
    }

    [Fact]
    public void ARoundIsStoredInTheTreesSpellingAndNeverTakenBack()
    {
        var h = new History();
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-04-07", Club = "Maccabi Haifa", Opponent = "Hapoel Hadera", Competition = "State Cup", GoalsFor = 4, GoalsAgainst = 0 });
        h.Brackets.Add(new StoredBracket { SaveKey = "s", Season = "2026/27", Competition = "State Cup", Ties = { new BracketTie { RoundKey = "qf", Slot = 0, HomeTeam = "Hapoel Be'er-Sheva", AwayTeam = "Beitar Jerusalem", AggHome = 1, AggAway = 0, WinnerTeam = "Hapoel Be'er-Sheva" } } });
        var res = SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2026/27", StateCup(), "2027-04-20");
        Assert.All(res, r => Assert.Equal("done", r.Result.Status));
        Assert.All(res, r => Assert.True(r.ForApp));
        var tree = h.Brackets.Single().Ties;
        Assert.Equal(new[] { "qf", "sf", "sf", "final" }, tree.Select(t => t.RoundKey));
        Assert.Equal("Hapoel Be'er-Sheva", tree.Last().AwayTeam);
        Assert.Equal("Maccabi Haifa", tree.Single(t => t.RoundKey == "sf" && t.HomeTeam == "Hapoel Hadera").WinnerTeam);

        // The same save again: nothing changes and nothing is sent.
        var again = SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2026/27", StateCup(), "2027-04-20");
        Assert.All(again, r => Assert.Equal(("unchanged", false), (r.Result.Status, r.ForApp)));

        // The final was played since and read on screen: an older save leaves it.
        var final = h.Brackets.Single().Ties.Last();
        final.AggHome = 3; final.AggAway = 2; final.WinnerTeam = "Maccabi Haifa";
        SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2026/27", StateCup(), "2027-05-20");
        Assert.Equal("Maccabi Haifa", h.Brackets.Single().Ties.Last().WinnerTeam);
    }

    [Fact]
    public void AMatchOfOursStoredWithAnotherScoreStopsTheRound()
    {
        var h = new History();
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-04-07", Club = "Maccabi Haifa", Opponent = "Hapoel Hadera", Competition = "State Cup", GoalsFor = 3, GoalsAgainst = 0 });
        var res = SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2026/27", StateCup(), "2027-04-20");
        Assert.Contains("reads 4-0, stored 3-0", res[0].Result.Log);
        Assert.False(res[0].ForApp);
    }

    private static SaveFixture F(int home, int away, string date, int? hg = null, int? ag = null, int? hp = null, int? ap = null) =>
        new() { HomeRow = home, AwayRow = away, Date = date, HomeGoals = hg, AwayGoals = ag, HomePens = hp, AwayPens = ap, StageId = 9 };

    [Fact]
    public void ATieOverTwoLegsAndOneOnPenalties()
    {
        var two = SaveCups.Round("UEFA Europa League", "Quarter Final", new[] { F(893, 885, "2028-04-01", 2, 1), F(885, 893, "2028-04-08", 1, 0, 3, 4) }, r => Name(r)!).Ties.Single();
        Assert.Equal(("Maccabi Haifa", 2, 2, "home", true), (two.Home, two.AggregateHome, two.AggregateAway, two.Winner, two.DecidedOnPenalties));
        // After the first leg nothing is decided and no half aggregate is given.
        var half = SaveCups.Round("UEFA Europa League", "Quarter Final", new[] { F(893, 885, "2028-04-01", 2, 1), F(885, 893, "2028-04-08") }, r => Name(r)!).Ties.Single();
        Assert.Equal(((int?)null, (string?)null), (half.AggregateHome, half.Winner));
        var pens = SaveCups.Round("Toto Cup Al", "Semi Final", new[] { F(893, 10223, "2027-08-15", 1, 1, 5, 4) }, r => Name(r)!).Ties.Single();
        Assert.Equal((1, 1, "home"), (pens.HomeScore, pens.AwayScore, pens.Winner));
    }

    [Fact]
    public void AGroupTakesItsScreenNameAndKeepsTheScreensOrder()
    {
        var games = new[] { F(893, 885, "2027-07-25", 2, 0), F(897, 10223, "2027-07-25", 1, 1), F(885, 897, "2027-07-28", 0, 0), F(10223, 893, "2027-07-28") };
        var rows = SaveCups.Table(new[] { 893, 885, 897, 10223 }, games, r => Name(r)!);
        Assert.Equal(("Maccabi Haifa", 1, 3, 2), (rows[0].Team, rows[0].Played, rows[0].Points, rows[0].GoalDifference));
        Assert.Equal("Maccabi Tel Aviv", rows[1].Team);

        SaveCupsRead Read() => new()
        {
            Stages = { new SaveCupStage { Competition = "Toto Cup", Fixtures = games.ToList(), Table = new LeagueTable { Competition = "Toto Cup Al", Group = SaveCups.OurGroup, IsGroup = true, Rows = SaveCups.Table(new[] { 893, 885, 897, 10223 }, games, r => Name(r)!) } } },
        };
        var h = new History();
        Assert.Equal("done", SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2027/28", Read(), "2027-07-29")[0].Result.Status);
        Assert.Equal("Our group", h.Tables.Single().Group);

        // The group screen names it, and breaks a tie its own way: both stay after the next save.
        var screen = new LeagueTable { Competition = "Toto Cup Al", Group = "Group B", IsGroup = true, Rows = SaveCups.Table(new[] { 893, 885, 897, 10223 }, games, r => Name(r)!) };
        (screen.Rows[1].Position, screen.Rows[2].Position) = (3, 2);
        Standings.ApplyTable(h, "s", "Maccabi Haifa", "2027/28", screen, "2027-07-29");
        Assert.Equal("Group B", h.Tables.Single().Group);
        var res = SaveCups.Apply(h, "s", "Maccabi Haifa", Haifa, "2027/28", Read(), "2027-07-30")[0];
        Assert.Equal(("unchanged", false), (res.Result.Status, res.ForApp));
        Assert.Equal(3, h.Tables.Single().Rows.Single(r => r.Team == screen.Rows[1].Team).Position);
    }

    [Theory]
    [InlineData("Gvia HaMedina", "Semi Final", "2027-04-07", "State Cup")]
    [InlineData("UEFA Europa League", "League Stage", "2027-09-16", "Europa League")]
    [InlineData("UEFA Europa League", "Third Qualifying Round", "2027-08-05", null)]
    [InlineData("UEFA Champions League", "Play-Off Round", "2027-08-19", null)]
    [InlineData("Ligat Ha'Al", "Upper Playoffs", "2027-04-03", null)]
    [InlineData("Friendly", null, "2026-06-27", null)]
    public void OnlyCupsAndEuropesMainStages(string comp, string? stage, string date, string? expected) => Assert.Equal(expected, SaveCups.Cup(comp, stage, date));

    [Fact]
    public void OneMatchThatIsntTheFinalIsNoFinal()
    {
        var read = SaveCups.Read(new[] { H(893, 886, "2027-05-19", "Gvia HaMedina", "Third Place Playoff") },
            SaveDetailsTests.Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01", Name);
        Assert.Empty(read.Stages);
        Assert.Contains("not a round of the bracket", read.Notes.Single());
    }

    [Fact]
    public void AClubWithNoNameLeavesTheRoundOut()
    {
        var read = SaveCups.Read(new[] { H(17730, 893, "2027-04-07", "Gvia HaMedina", "Semi Final") },
            SaveDetailsTests.Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01", r => r == 7062 ? null : Name(r));
        Assert.Empty(read.Stages);
        Assert.Contains("rows 7062", read.Notes.Single());
    }
}
