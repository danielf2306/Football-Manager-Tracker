using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMTrackerBridge;
using Xunit;

/// <summary>The history completed from FM's screens — fill-only, as the app does it.</summary>
public class MatchMergeTests
{
    public MatchMergeTests() => ScreenGoldenTests.LoadCompetitions();

    private static MatchReport Report(string name) => ReportParser.Parse(ScreenGoldenTests.Fixture(name))!;

    [Fact]
    public void ACompleteReportMakesAWholeMatch()
    {
        // Maccabi Haifa 5-2 Celtic (UCL): Høgh twice for them, the first a penalty (30').
        var r = Report("report-ucl-celtic-penalty");
        Assert.Equal("home", MatchMerge.OurSide(r, "Maccabi Haifa"));
        var m = MatchMerge.FromReport(r, "home", "Maccabi Haifa")!;
        Assert.Equal((5, 2), (m.GoalsFor, m.GoalsAgainst));
        Assert.Equal("Celtic", m.Opponent);
        Assert.Equal(5, m.Goals!.Count);
        Assert.DoesNotContain(m.Goals, g => g.Penalty);
        Assert.Equal(new[] { "Høgh", "Høgh" }, m.TheirGoals!.Select(g => g.Scorer));
        Assert.Equal(new[] { true, false }, m.TheirGoals.Select(g => g.Penalty));
        Assert.Equal(new[] { "Høgh", "Høgh" }, m.TheirScorers);
        Assert.All(m.Players.Where(p => p.Rating != null), p => Assert.NotNull(p.Minutes));
        Assert.NotEmpty(m.TeamStats!.Us);
        Assert.NotEmpty(m.TheirPlayers!);
        Assert.Contains("report", m.Reads!);
        // Every goal's scorer is one of our players.
        Assert.All(m.Goals.Where(g => !g.OwnGoal), g => Assert.Contains(m.Players, p => p.Name == g.Scorer && p.Goals > 0));
    }

    [Fact]
    public void AnIncompleteTileMakesNoMatch()
    {
        // Plugins before 0.8.4 cut the tile at 10 rows: a 14-1 never adds up on our side.
        var r = Report("report-cup-ein-mahil-14-1");
        var side = r.HomeGoals == 14 ? "home" : "away";
        Assert.Null(MatchMerge.FromReport(r, side, side == "home" ? r.HomeTeam! : r.AwayTeam!));
    }

    [Fact]
    public void NotOurMatch()
    {
        var r = Report("report-ucl-celtic-penalty");
        Assert.Null(MatchMerge.OurSide(r, "Hapoel Haifa"));
    }

    [Fact]
    public void TheWhistleStaysAuthoritative()
    {
        var r = Report("report-ucl-celtic-penalty");
        var whole = MatchMerge.FromReport(r, "home", "Maccabi Haifa")!;
        var someone = whole.Players.First(p => p.Rating != null);
        // As recorded at the final whistle: no ratings, its own minutes, an existing goal list.
        var m = new StoredMatch
        {
            Id = "fm-1", Club = "Maccabi Haifa", Opponent = "Celtic", Date = r.Date, Venue = "home", GoalsFor = 5, GoalsAgainst = 2,
            Players = whole.Players.Select(p => new StoredPlayer { Name = p.Name, Goals = p.Goals, Assists = p.Assists, Minutes = p.Name == someone.Name ? 33 : null }).ToList(),
            Goals = new List<StoredGoal> { new() { Scorer = "Whistle", Minute = 1 } },
            Reads = new List<string> { "whistle" },
        };
        var added = MatchMerge.ApplyReport(m, r, "home");
        Assert.True(added > 0);
        Assert.Equal(33, m.Players.First(p => p.Name == someone.Name).Minutes);
        Assert.Equal(someone.Rating, m.Players.First(p => p.Name == someone.Name).Rating);
        Assert.Equal("Whistle", Assert.Single(m.Goals!).Scorer);
        Assert.Equal(new[] { "whistle", "report" }, m.Reads);
        // A second read adds nothing.
        Assert.Equal(0, MatchMerge.ApplyReport(m, r, "home"));
    }

    [Fact]
    public void TheAdvancedStatsTabAddsToTheReport()
    {
        var r = Report("report-hapoel-jerusalem");
        var side = MatchMerge.OurSide(r, "Maccabi Haifa")!;
        var m = MatchMerge.FromReport(r, side, "Maccabi Haifa") ?? new StoredMatch
        {
            Id = "x", Opponent = (side == "home" ? r.AwayTeam : r.HomeTeam)!, Date = r.Date, Venue = side,
            GoalsFor = r.Goals(side)!.Value, GoalsAgainst = r.Goals(side == "home" ? "away" : "home")!.Value,
        };
        MatchMerge.ApplyReport(m, r, side);
        var before = m.TeamStats!.Us.Count;
        var adv = Report("advanced-stats-hapoel-jerusalem");
        Assert.Same(m, MatchMerge.FindForReport(new[] { m }, adv, side));
        Assert.True(MatchMerge.ApplyReport(m, adv, side) > 0);
        Assert.True(m.TeamStats.Us.Count > before);
    }

    [Fact]
    public void FindsTheMatchByDateScoreAndOpponent()
    {
        var r = Report("report-ucl-celtic-penalty");
        StoredMatch M(string id, string opp, int gf, int ga, string? date) => new() { Id = id, Opponent = opp, GoalsFor = gf, GoalsAgainst = ga, Date = date };
        var list = new List<StoredMatch> { M("a", "Celtic", 5, 2, "2000-01-01"), M("b", "Celtic FC", 5, 2, r.Date), M("c", "Celtic", 2, 5, r.Date) };
        Assert.Equal("b", MatchMerge.FindForReport(list, r, "home")!.Id);
        // Undated: only when it's the only one.
        var undated = new List<StoredMatch> { M("u", "Celtic", 5, 2, null) };
        Assert.Equal("u", MatchMerge.FindForReport(undated, r, "home")!.Id);
        undated.Add(M("v", "Celtic", 5, 2, null));
        Assert.Null(MatchMerge.FindForReport(undated, r, "home"));
    }

    [Fact]
    public void Fm27PlayerStatsFillAMatchRecordedAtTheWhistle()
    {
        var st = PlayerStatsParser.Parse(ScreenGoldenTests.Fixture("fm27-player-stats-kiryat-shmona"))!;
        var played = st.Players.Where(p => p.Rating != null).ToList();
        // Stored at the whistle: who played, goals and assists, no ratings, no minutes.
        StoredMatch Whistle(string id) => new()
        {
            Id = id,
            Players = played.Select(p => new StoredPlayer { Name = Bindings.AppName(p.Name), FmId = p.FmId, Goals = p.Goals, Assists = p.Assists }).ToList(),
        };
        var other = new StoredMatch { Id = "other", Players = played.Take(4).Select(p => new StoredPlayer { Name = p.Name, Rating = 6.1, Goals = 0, Assists = 0 }).ToList() };
        var m = Whistle("fm-77");
        var matches = new[] { other, m };
        Assert.Equal("fm-77", PlayerStatsParser.PickMatch(st, MatchMerge.StatsRows(matches)));

        Assert.True(MatchMerge.ApplyPlayerStats(m, st) > 0);
        var glazer = m.Players.Single(p => p.FmId == 42058059);
        Assert.Equal(6.87, glazer.Rating);
        Assert.Equal(8, glazer.Stats!["TotalSaves"]);
        Assert.All(m.Players, p => Assert.NotNull(p.Rating));
        Assert.Contains(m.Players, p => p.Minutes != null);
        Assert.Contains("player_stats", m.Reads!);
        // Now rated, it's found by its ratings; a second press adds nothing.
        Assert.Equal("fm-77", PlayerStatsParser.PickMatch(st, MatchMerge.StatsRows(matches)));
        Assert.Equal(0, MatchMerge.ApplyPlayerStats(m, st));
    }

    [Fact]
    public void Fm27PlayerStatsFindAMatchMadeFromItsReport()
    {
        // The user's Maccabi Haifa 2-0 Tseirey Kfar Kana: the match came from its report — report
        // surnames ("Jehezkel"), ratings, no FM ids — while the screen names "Sagiv Jehezkel".
        var st = PlayerStatsParser.Parse(ScreenGoldenTests.Fixture("fm27-player-stats-kiryat-shmona"))!;
        var played = st.Players.Where(p => p.Rating != null).ToList();
        var m = new StoredMatch
        {
            Id = "report",
            Players = played.Select(p => new StoredPlayer
            {
                Name = Bindings.AppName(Bindings.InitialSurname(p.Name) ?? p.Name), Rating = p.Rating, Goals = p.Goals, Assists = p.Assists,
            }).ToList(),
        };
        Assert.Contains(m.Players, p => p.Name == "Jehezkel");
        Assert.Equal("report", PlayerStatsParser.PickMatch(st, MatchMerge.StatsRows(new[] { m })));
        Assert.True(MatchMerge.ApplyPlayerStats(m, st) > 0);
        Assert.Equal(42051391, m.Players.Single(p => p.Name == "Jehezkel").FmId);
    }

    [Fact]
    public void AScorerCountedShortIsPutRightWhenTheScreenAgreesWithTheGoalList()
    {
        var st = PlayerStatsParser.Parse(ScreenGoldenTests.Fixture("fm27-player-stats-kiryat-shmona"))!;
        var scorer = st.Players.First(p => p.Goals > 0);
        var name = Bindings.AppName(Bindings.InitialSurname(scorer.Name) ?? scorer.Name);
        var row = new StoredPlayer { Name = name, Rating = scorer.Rating, Goals = scorer.Goals - 1 };
        var m = new StoredMatch
        {
            Id = "x", Players = new List<StoredPlayer> { row },
            Goals = Enumerable.Range(0, scorer.Goals).Select(i => new StoredGoal { Scorer = name, Minute = 10 + i }).ToList(),
        };
        MatchMerge.ApplyPlayerStats(m, st);
        Assert.Equal(scorer.Goals, row.Goals);
        // The goal list says otherwise: the row is left as it was.
        var other = new StoredPlayer { Name = name, Rating = scorer.Rating, Goals = scorer.Goals - 1 };
        MatchMerge.ApplyPlayerStats(new StoredMatch { Id = "y", Players = new List<StoredPlayer> { other }, Goals = new List<StoredGoal>() }, st);
        Assert.Equal(scorer.Goals - 1, other.Goals);
    }

    [Fact]
    public void ASurnameSharedByTwoIsNeverGuessed()
    {
        var players = new List<StoredPlayer> { new() { Name = "Levi" }, new() { Name = "Levi" } };
        Assert.Null(MatchMerge.FindPlayer(players, 1, "Yarin Levi", null));
        players.RemoveAt(1);
        Assert.Same(players[0], MatchMerge.FindPlayer(players, 1, "Yarin Levi", null));
    }

    [Fact]
    public void TheWhistleRecordingKeepsEverything()
    {
        var dto = new MatchDto
        {
            FmMatchId = "123", Opponent = "Hapoel Haifa", GoalsFor = 2, GoalsAgainst = 1, Venue = "away", Attendance = 9000, CompetitionId = 7864595,
            Players =
            {
                new PlayerLineDto { Name = "Kani", FmId = 1, Goals = 1, Started = true, MinutesPlayed = 90, YellowCards = 1 },
                new PlayerLineDto { Name = "Lavi", FmId = 2, Assists = 1, Started = false, SubOnMinute = 60, MinutesPlayed = 30 },
            },
            GoalEvents =
            {
                new GoalEventDto { PlayerName = "Kani", AssistPlayerName = "Lavi", Minute = 70 },
                new GoalEventDto { PlayerName = "Kani", Minute = 80, IsPenalty = true, IsPenaltyMissed = true },
                new GoalEventDto { PlayerName = "Mizrahi", Minute = 88, IsOwnGoal = true },
            },
            OppositionGoalEvents = { new OppositionGoalDto { ScorerName = "Ohana", Minute = 12 } },
        };
        var m = MatchMerge.FromWhistle(dto, "Maccabi Haifa", "Toto Cup", "2026-08-01");
        Assert.Equal("fm-123", m.Id);
        Assert.Equal("2026/27", m.Season);
        Assert.Equal(7864595, m.CompetitionId);
        Assert.Equal(9000, m.Attendance);
        Assert.Equal(new int?[] { 90, 30 }, m.Players.Select(p => p.Minutes));
        Assert.Null(m.Players[0].Rating);
        Assert.Equal(1, m.Players[0].Yellow);
        Assert.Equal(3, m.Goals!.Count);
        Assert.True(m.Goals[1].Missed);
        Assert.Equal(new[] { "Ohana" }, m.TheirScorers);
        Assert.Equal(new[] { "whistle" }, m.Reads);
    }
}

public class ImportTests
{
    [Fact]
    public void ARicherExportCompletesWhatAnOlderImportStored()
    {
        var h = new History();
        var old = new AppExport
        {
            Saves = { new SaveInfo { Key = "app-1", Name = "Maccabi", GameVersion = "FM26", Club = "Maccabi Haifa" } },
            Matches = { new StoredMatch { Id = "app-5", SaveKey = "app-1", Opponent = "Celtic", GoalsFor = 2, GoalsAgainst = 0, Players = { new StoredPlayer { Name = "Kani", Goals = 2, Rating = 8.1 } } } },
        };
        Assert.Equal(1, Store.Import(h, old));
        var richer = new AppExport
        {
            Matches =
            {
                new StoredMatch
                {
                    Id = "app-5", Opponent = "Celtic", GoalsFor = 2, GoalsAgainst = 0, Stadium = "Sammy Ofer",
                    Players = { new StoredPlayer { Name = "Kani", Goals = 2, Rating = 7.0, FmId = 9, Minutes = 90 }, new StoredPlayer { Name = "Lavi", Assists = 1, Rating = 7.2 } },
                    Goals = new List<StoredGoal> { new() { Scorer = "Kani", Assist = "Lavi", Minute = 10 }, new() { Scorer = "Kani", Minute = 50 } },
                },
            },
        };
        Assert.Equal(0, Store.Import(h, richer));
        var m = Assert.Single(h.Matches);
        Assert.Equal("Sammy Ofer", m.Stadium);
        Assert.Equal(2, m.Goals!.Count);
        var kani = m.Players.Single(p => p.Name == "Kani");
        Assert.Equal(8.1, kani.Rating); // what was stored stays
        Assert.Equal((9, 90), (kani.FmId!.Value, kani.Minutes!.Value));
        Assert.Contains(m.Players, p => p.Name == "Lavi");
    }

    [Fact]
    public void TablesAndTreesComeAcrossOnce()
    {
        var h = new History();
        var e = new AppExport
        {
            Tables = { new StoredTable { SaveKey = "app-1", Season = "2026/27", Competition = "Ligat Ha'Al", Played = 5 } },
            Brackets = { new StoredBracket { SaveKey = "app-1", Season = "2026/27", Competition = "State Cup", Ties = { new BracketTie { RoundKey = "r16", HomeTeam = "A", AwayTeam = "B" } } } },
        };
        Store.Import(h, e);
        Store.Import(h, e);
        Assert.Single(h.Tables);
        Assert.Single(h.Brackets);
    }
}
