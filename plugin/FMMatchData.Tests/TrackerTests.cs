using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>The Tracker window's pages, built from a small history.</summary>
public class TrackerTests
{
    private const string Save = "s1", Club = "Maccabi Haifa";

    private static StoredPlayer P(string name, int? fmId, int g = 0, int a = 0, double? rating = 7.0, int? min = 90, bool started = true, int yellow = 0) =>
        new() { Name = name, FmId = fmId, Goals = g, Assists = a, Rating = rating, Minutes = min, Started = started, Yellow = yellow, Red = 0 };

    private static StoredMatch M(string id, string date, string opp, int gf, int ga, string venue = "home", string comp = "Ligat Ha'Al", params StoredPlayer[] players) => new()
    {
        Id = id, SaveKey = Save, Club = Club, Date = date, Opponent = opp, GoalsFor = gf, GoalsAgainst = ga, Venue = venue, Competition = comp,
        Players = players.ToList(),
    };

    private static History Sample()
    {
        var h = new History { Saves = { new SaveInfo { Key = Save, Name = "Maccabi Rebuild", GameVersion = "FM27", Club = Club } } };
        h.Matches.Add(M("m1", "2026-08-20", "Hapoel Haifa", 3, 0, "home", "Ligat Ha'Al", P("Kani", 1, g: 2, rating: 8.4), P("Lavi", 2, a: 2, rating: 7.6), P("Glazer", 3, rating: 7.0)));
        h.Matches.Add(M("m2", "2026-08-27", "Beitar Jerusalem", 1, 1, "away", "Ligat Ha'Al", P("Kani", 1, g: 1, rating: 7.1), P("Lavi", 2, rating: 6.8), P("Glazer", 3, rating: 6.5, yellow: 1)));
        h.Matches.Add(M("m3", "2026-09-03", "Celtic", 0, 2, "home", "Champions League", P("Kani", 1, rating: 6.2), P("Lavi", 2, rating: 6.4), P("Sub Guy", 4, rating: 6.0, min: 20, started: false)));
        h.Matches.Add(M("m4", "2026-09-10", "Hapoel Haifa", 2, 1, "away", "Ligat Ha'Al", P("Kani", 1, g: 1, a: 1, rating: 7.8), P("Lavi", 2, g: 1, rating: 7.5)));
        // Last season: a different season shows separately.
        h.Matches.Add(M("old", "2026-03-01", "Hapoel Haifa", 5, 0, "home", "Ligat Ha'Al", P("Kani", 1, g: 3, rating: 9.0)));
        h.Matches[0].Goals = new List<StoredGoal> { new() { Scorer = "Kani", Assist = "Lavi", Minute = 12 }, new() { Scorer = "Kani", Minute = 50, Penalty = true }, new() { Scorer = "Lavi", Minute = 88 } };
        h.Matches[2].TheirGoals = new List<StoredTheirGoal> { new() { Scorer = "Høgh", Minute = 30, Penalty = true }, new() { Scorer = "Høgh", Minute = 60 } };
        h.Matches[2].TheirScorers = new List<string> { "Høgh", "Høgh" };
        h.Matches[0].TeamStats = new TeamStatLines { Us = { ["possession"] = 60, ["xg"] = 2.4 }, Them = { ["possession"] = 40, ["xg"] = 0.3 } };
        h.Tables.Add(new StoredTable
        {
            SaveKey = Save, Season = "2026/27", Competition = "Ligat Ha'Al", Played = 3,
            Rows = { new TableRowDto { Position = 1, Team = Club, Played = 3, Won = 2, Drawn = 1, Points = 7, GoalDifference = 4 }, new TableRowDto { Position = 2, Team = "Hapoel Be'er-Sheva", Played = 3, Points = 6 } },
        });
        h.Fixtures.Add(new StoredFixture { SaveKey = Save, Date = "2026-09-17", Opponent = "Hapoel Haifa", Venue = "home", Competition = "Ligat Ha'Al" });
        h.Fixtures.Add(new StoredFixture { SaveKey = Save, Date = "2026-09-20", Opponent = "Ironi Tiberias", Venue = "away", Competition = "Ligat Ha'Al" });
        h.Squads.Add(new StoredSquad { SaveKey = Save, Club = Club, Players = { new StoredSquadPlayer { FmId = 1, Name = "Kani", Shirt = 9 }, new StoredSquadPlayer { FmId = 99, Name = "Reserve Keeper", Shirt = 40, Positions = { "GK" } } } });
        return h;
    }

    private static TrackerPage Page(string tab = "home", string? open = null, string? season = null) =>
        TrackerBuilder.Build(Sample(), Save, Club, season, tab, open, "2026-09-12");

    [Fact]
    public void HomeShowsTheSeasonAtAGlance()
    {
        var p = Page();
        Assert.Equal(Club, p.Title);
        Assert.Equal("2026/27 · Maccabi Rebuild", p.Subtitle);
        Assert.Equal(new[] { "2026/27", "2025/26" }, p.Seasons);
        var tiles = p.Blocks.First(b => b.Kind == "tiles").Tiles;
        Assert.Equal(new[] { "4", "2", "1", "1", "6–4" }, tiles.Take(5).Select(t => t.Value));
        Assert.Equal(("Ligat Ha'Al", "1st", "7 pts"), (tiles[5].Label, tiles[5].Value, tiles[5].Sub));
        Assert.Equal("WDLW", p.Blocks.First(b => b.Kind == "form").Form);
        var next = p.Blocks.First(b => b.Title == "Next matches").Lines;
        Assert.Equal("vs Hapoel Haifa", next[0].Text);
        Assert.Equal("W3 D0 L0", next[0].Value);          // every save meeting, last season's too
        Assert.Equal("first meeting", next[1].Value);
        Assert.Equal("Kani", p.Blocks.First(b => b.Title == "Top scorers").Lines[0].Text);
        Assert.Contains(p.Blocks, b => b.Kind == "table" && b.Rows.Any(r => r.Us));
    }

    [Fact]
    public void MatchesAreNewestFirstAndOpenTheMatch()
    {
        var p = Page("matches");
        var rows = p.Blocks.Single().Rows;
        Assert.Equal(4, rows.Count);
        Assert.Equal(("Hapoel Haifa", "2-1", "pos", "match:m4"), (rows[0].Cells[2], rows[0].Cells[4], rows[0].Tones[4], rows[0].Open));
        Assert.Equal("neg", rows[1].Tones[4]);
    }

    [Fact]
    public void SquadAddsUpBySeasonAndListsWhoHasNotPlayed()
    {
        var p = Page("squad");
        var t = p.Blocks.First(b => b.Kind == "table");
        Assert.Equal(new[] { "Kani", "Lavi", "Glazer", "Sub Guy" }, t.Rows.Select(r => r.Cells[0]));
        var kani = t.Rows[0].Cells;
        Assert.Equal(("4", "360", "4", "1", "7.38"), (kani[1], kani[2], kani[3], kani[4], kani[5]));
        Assert.Equal("1 (1)", t.Rows[3].Cells[1]);   // one appearance, off the bench
        Assert.Equal("40. Reserve Keeper", p.Blocks.Single(b => b.Title == "Not played yet").Lines.Single().Text);
    }

    [Fact]
    public void StatsSplitAndAverage()
    {
        var p = Page("stats");
        var comps = p.Blocks.Single(b => b.Title == "By competition").Lines;
        Assert.Equal(("Ligat Ha'Al", "3  ·  W2 D1 L0  ·  6–2"), (comps[0].Text, comps[0].Value));
        var when = p.Blocks.Single(b => b.Title.StartsWith("When the goals come")).Lines;
        Assert.Equal("1 – 0", when[0].Value);   // 12' ours
        Assert.Equal("0 – 1", when[1].Value);   // 30' theirs
        var perGame = p.Blocks.Single(b => b.Title.StartsWith("Per game")).Lines;
        Assert.Equal(("Possession", "60.0%  –  40.0%"), (perGame[0].Text, perGame[0].Value));
    }

    [Fact]
    public void RecordsSpanTheWholeSave()
    {
        var p = Page("records");
        var results = p.Blocks.Single(b => b.Title == "Results").Lines;
        Assert.Equal(("Biggest win", "5-0", "match:old"), (results[0].Text, results[0].Value, results[0].Open));
        var runs = p.Blocks.Single(b => b.Title == "Runs").Lines;
        Assert.Equal("3", runs.Single(l => l.Text == "Unbeaten run").Value);   // 5-0, 3-0, 1-1
        Assert.Equal("Kani", p.Blocks.Single(b => b.Title == "All-time top scorers").Lines[0].Text);
        Assert.Equal("7", p.Blocks.Single(b => b.Title == "All-time top scorers").Lines[0].Value);
        var seasons = p.Blocks.Single(b => b.Title == "Season by season").Rows;
        Assert.Equal(new[] { "2026/27", "2025/26" }, seasons.Select(r => r.Cells[0]));
        Assert.Equal("1st", seasons[0].Cells[6]);
    }

    [Fact]
    public void AMatchOpensWithItsMomentsPlayersAndStats()
    {
        var p = Page(open: "match:m1");
        Assert.True(p.Detail);
        Assert.Equal("Maccabi Haifa 3-0 Hapoel Haifa", p.Title);
        var moments = p.Blocks.Single(b => b.Title == "Key moments").Lines;
        Assert.Equal(new[] { "12'  Kani", "50'  Kani (pen)", "88'  Lavi" }, moments.Select(l => l.Text));
        Assert.Equal("assist: Lavi", moments[0].Sub);
        Assert.Equal("8.40", p.Blocks.Single(b => b.Title == "Players").Rows[0].Cells[4]);
        Assert.Contains(p.Blocks, b => b.Title.StartsWith("Match stats") && b.Lines.Any(l => l.Value == "2.40  –  0.30"));
        // An away match reads home side first.
        Assert.Equal("Beitar Jerusalem 1-1 Maccabi Haifa", Page(open: "match:m2").Title);
    }

    [Fact]
    public void APlayerAndAClubOpen()
    {
        var kani = Page(open: "player:Kani");
        Assert.Equal(new[] { "5", "7", "1" }, kani.Blocks[0].Tiles.Take(3).Select(t => t.Value));
        Assert.Equal(new[] { "2026/27", "2025/26" }, kani.Blocks.Single(b => b.Title == "By season").Rows.Select(r => r.Cells[0]));
        var celtic = Page(open: "club:Celtic");
        Assert.Equal("1 meetings in this save", celtic.Subtitle);
        Assert.Equal(("Høgh", "2"), (celtic.Blocks.Single(b => b.Title == "Their scorers against us").Lines[0].Text, celtic.Blocks.Single(b => b.Title == "Their scorers against us").Lines[0].Value));
    }

    [Fact]
    public void AnotherSeasonAndAnEmptySave()
    {
        var last = Page("matches", season: "2025/26");
        Assert.Single(last.Blocks.Single().Rows);
        var empty = TrackerBuilder.Build(new History(), "none", "", null, "home", null, "2026-09-12");
        Assert.Equal("No matches yet", empty.Blocks.Single().Title);
    }

    [Fact]
    public void RowsStoredByNameJoinTheirFmId()
    {
        var ms = new[]
        {
            new StoredMatch { Players = { new StoredPlayer { Name = "Kani", FmId = 1, Goals = 1 } } },
            new StoredMatch { Players = { new StoredPlayer { Name = "Kani", Goals = 2 } } },
        };
        var t = Assert.Single(TrackerBuilder.Totals(ms));
        Assert.Equal((2, 3), (t.Apps, t.Goals));
    }
}
