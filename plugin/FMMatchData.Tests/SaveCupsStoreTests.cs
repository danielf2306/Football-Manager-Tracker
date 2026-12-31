using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Save;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>Storing the cups read from the save beside what the screens gave (0.39.0), and the European league phase.</summary>
public class SaveCupsStoreTests
{
    private const int Haifa = 893;
    private const string Club = "Maccabi Haifa";
    private static readonly Dictionary<int, string> Names = new()
    {
        [893] = Club, [886] = "Hapoel Beer Sheva", [7062] = "Hapoel Jerusalem", [17730] = "Hapoel Hadera",
        [885] = "Beitar Jerusalem", [897] = "Maccabi Tel Aviv", [10223] = "Ironi Kiryat Shmona", [10214] = "Hapoel Ramat Gan",
    };
    private static string? Name(int row) => Names.TryGetValue(row, out var n) ? n : null;

    public SaveCupsStoreTests() => Competitions.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "competitions.json")));

    private static SaveFrameHead H(int home, int away, string date, string comp, string? stage = null) => new() { HomeRow = home, AwayRow = away, Date = date, Competition = comp, Stage = stage };
    private static SaveFixture F(int home, int away, string date, int? hg = null, int? ag = null, int stage = 9) =>
        new() { HomeRow = home, AwayRow = away, Date = date, HomeGoals = hg, AwayGoals = ag, Stage = stage };

    /// <summary>The user's State Cup 2026/27 as fix_man keeps it: one frame a round names the whole round.</summary>
    private static List<KnockoutRound> StateCup() => SaveCups.Build(
        SaveFixtures.Between(SaveDetailsTests.Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), "2027-04-01", "2027-06-30"),
        new[] { H(17730, 893, "2027-04-07", "Gvia HaMedina", "Semi Final"), H(893, 886, "2027-05-19", "Gvia HaMedina", "Final") },
        Haifa, Name, _ => null, _ => null, (_, _) => null).Rounds;

    [Fact]
    public void OneFrameBringsInTheWholeRound()
    {
        var rounds = StateCup();
        Assert.Equal(new[] { 2, 1 }, rounds.Select(r => r.Ties.Count));
        Assert.Contains(rounds[0].Ties, t => t.Home == "Hapoel Jerusalem");   // no frame of its own
        var ours = rounds[0].Ties.Single(t => t.Home == "Hapoel Hadera");
        Assert.Equal((Club, 0, 4, "away"), (ours.Away, ours.HomeScore, ours.AwayScore, ours.Winner));
    }

    [Fact]
    public void ARoundTakesTheTreesSpellingAndIsNeverTakenBack()
    {
        var h = new History();
        h.Brackets.Add(new StoredBracket { SaveKey = "s", Season = "2026/27", Competition = "State Cup", Ties = { new BracketTie { RoundKey = "qf", Slot = 0, HomeTeam = "Hapoel Be'er-Sheva", AwayTeam = "Beitar Jerusalem", AggHome = 1, AggAway = 0, WinnerTeam = "Hapoel Be'er-Sheva" } } });
        foreach (var r in StateCup()) Assert.Equal("done", SaveCupsStore.Round(h, "s", Club, "2026/27", r).Status);
        var tree = h.Brackets.Single().Ties;
        Assert.Equal(new[] { "qf", "sf", "sf", "final" }, tree.Select(t => t.RoundKey));
        Assert.Equal("Hapoel Be'er-Sheva", tree.Last().AwayTeam);
        foreach (var r in StateCup()) Assert.Equal("unchanged", SaveCupsStore.Round(h, "s", Club, "2026/27", r).Status);

        // The final was played since and read on screen: an older save leaves it, and says so.
        var final = h.Brackets.Single().Ties.Last();
        final.AggHome = 3; final.AggAway = 2; final.WinnerTeam = Club;
        var older = SaveCupsStore.Round(h, "s", Club, "2026/27", StateCup()[1]);
        Assert.Equal("older", older.Status);
        Assert.Contains(SaveCupsStore.Kept, older.Log);
        Assert.Equal((3, Club), (h.Brackets.Single().Ties.Last().AggHome!.Value, h.Brackets.Single().Ties.Last().WinnerTeam));
    }

    private static LeagueTable Group(string label, params SaveFixture[] games) => new()
    {
        Competition = "Toto Cup Al", IsGroup = true, Group = label,
        Rows = SaveCups.GroupTable(games.ToList(), games.SelectMany(f => new[] { f.HomeRow, f.AwayRow }).Distinct().ToList(), Name),
    };

    [Fact]
    public void AGroupKeepsTheScreensNameAndOrder()
    {
        var games = new[] { F(893, 885, "2027-07-25", 2, 0), F(897, 10223, "2027-07-25", 1, 1), F(885, 897, "2027-07-28", 0, 0), F(10223, 893, "2027-07-28") };
        var h = new History();
        Assert.Equal("done", SaveCupsStore.Table(h, "s", Club, "2027/28", Group("Group A", games), "2027-07-29").Status);

        // The screen names the group and breaks a tie its own way: one table, and both stay after the next save.
        var screen = Group("Group B", games);
        (screen.Rows[1].Position, screen.Rows[2].Position) = (3, 2);
        Standings.ApplyTable(h, "s", Club, "2027/28", screen, "2027-07-29");
        Assert.Equal("Group B", h.Tables.Single().Group);
        var again = Group("Group A", games);
        Assert.Equal("unchanged", SaveCupsStore.Table(h, "s", Club, "2027/28", again, "2027-07-30").Status);
        Assert.Equal("Group B", again.Group);
        Assert.Equal(screen.Rows[2].Team, again.Rows[1].Team);   // the app gets the screen's order too

        // A save from before the second round of games takes nothing back.
        Assert.Equal("older", SaveCupsStore.Table(h, "s", Club, "2027/28", Group("Group A", games[0], games[1], F(885, 897, "2027-07-28"), F(10223, 893, "2027-07-28")), "2027-07-26").Status);
        Assert.Equal(2, h.Tables.Single().Rows.Single(r => r.Team == "Maccabi Tel Aviv").Played);
    }

    [Fact]
    public void AGuessedLetterNeverReplacesAnotherGroup()
    {
        var h = new History();
        Standings.ApplyTable(h, "s", Club, "2027/28", Group("Group A", F(886, 7062, "2027-07-25", 1, 0), F(7062, 17730, "2027-07-28", 1, 0)), "2027-07-29");
        SaveCupsStore.Table(h, "s", Club, "2027/28", Group("Group A", F(893, 885, "2027-07-25", 2, 0), F(885, 897, "2027-07-28", 1, 1)), "2027-07-29");
        Assert.Equal(new[] { "Group A", "Group B" }, h.Tables.Select(t => t.Group));
        Assert.Contains(h.Tables[0].Rows, r => r.Team == "Hapoel Beer Sheva");
        Assert.Contains(h.Tables[1].Rows, r => r.Team == Club);
    }

    private static List<LeagueTable> Phase(IEnumerable<SaveFixture> fx, List<string> notes, string comp = "UEFA Europa League", (int, int)? score = null) =>
        SaveCupsStore.LeaguePhases(fx, new[] { H(893, 885, "2027-09-16", comp) }, Haifa, Name, _ => null, d => d == "2027-09-16" ? score : null, notes);

    [Fact]
    public void TheEuropeanLeaguePhaseIsATable()
    {
        var games = new[] { F(893, 885, "2027-09-16", 2, 0), F(897, 893, "2027-09-30", 1, 1), F(885, 897, "2027-10-21"), F(885, 897, "2027-10-22", 3, 0), F(886, 7062, "2027-09-16", 1, 0, stage: 10) };
        var notes = new List<string>();
        var t = Assert.Single(Phase(games, notes));
        Assert.Empty(notes);
        Assert.False(t.IsGroup);
        Assert.Equal((Club, 2, 4), (t.Rows[0].Team, t.Rows[0].Played, t.Rows[0].Points));
        Assert.Equal(3, t.Rows.Count);
        Assert.Equal(2, t.Rows.Single(r => r.Team == "Beitar Jerusalem").Played);   // the moved game counted once
        var h = new History();
        Assert.Equal("done", SaveCupsStore.Table(h, "s", Club, "2027/28", t, "2027-10-23").Status);
        Assert.Equal(("Europa League", (string?)null), (h.Tables.Single().Competition, h.Tables.Single().Group));

        Assert.Empty(Phase(games, notes, score: (1, 0)));
        Assert.Contains("stored score", notes.Single());
        Assert.Empty(Phase(games, notes, comp: "Toto Cup Al"));                             // a cup's groups are SaveCups'
        notes.Clear();
        Assert.Empty(Phase(games.Append(F(893, 99, "2027-11-04")), notes));
        Assert.Contains("not named yet", notes.Single());
    }

    [Fact]
    public void AGroupWithAnotherScoreOfOursIsLeftOut()
    {
        var res = SaveCups.Build(new[] { F(893, 885, "2027-07-25", 2, 0), F(885, 897, "2027-07-28", 1, 1) }, new List<SaveFrameHead>(), Haifa, Name, _ => "Toto Cup", _ => (3, 0), (_, _) => null);
        Assert.Empty(res.Groups);
        Assert.Contains("stored score", res.Notes.Single());
    }
}
