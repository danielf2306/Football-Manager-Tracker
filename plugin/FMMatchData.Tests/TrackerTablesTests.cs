using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>0.11.0: the Tables tab, knockout trees, the club page's real-world card + every save, and player details.</summary>
public class TrackerTablesTests
{
    private const string Save = "s1", Old = "s0", Club = "Maccabi Haifa";

    private static StoredMatch M(string id, string save, string date, string opp, int gf, int ga) => new()
    {
        Id = id, SaveKey = save, Club = Club, Date = date, Opponent = opp, GoalsFor = gf, GoalsAgainst = ga, Competition = "Ligat Ha'Al",
        Players = { new StoredPlayer { Name = "Kani", FmId = 1, Goals = gf > 0 ? 1 : 0, Rating = 7 } },
    };

    private static History Sample()
    {
        var h = new History
        {
            Saves =
            {
                new SaveInfo { Key = Save, Name = "Maccabi Rebuild", GameVersion = "FM27", Club = Club },
                new SaveInfo { Key = Old, Name = "Maccabi Dynasty", GameVersion = "FM26", Club = Club },
            },
        };
        h.Matches.Add(M("a", Save, "2026-08-20", "Hapoel Haifa", 2, 0));
        h.Matches.Add(M("b", Save, "2026-09-20", "Hapoel Haifa", 1, 1));
        h.Matches.Add(M("c", Old, "2025-10-01", "Hapoel Haifa", 0, 1));
        TableRowDto R(int pos, string team, int pl, int pts) => new() { Position = pos, Team = team, Played = pl, Points = pts };
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2026/27", Competition = "Ligat Ha'Al", Played = 2, Rows = { R(3, Club, 2, 4), R(1, "Beitar Jerusalem", 2, 6) } });
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2026/27", Competition = "Ligat Ha'Al", Played = 5, Rows = { R(1, Club, 5, 13), R(2, "Beitar Jerusalem", 5, 10) } });
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2026/27", Competition = "Toto Cup", Group = "Group B", Played = 2, Rows = { R(1, Club, 2, 6), R(2, "Bnei Sakhnin", 2, 3) } });
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2026/27", Competition = "Champions League", Played = 4, Rows = { R(12, Club, 4, 7), R(1, "Real Madrid", 4, 12) } });
        h.Brackets.Add(new StoredBracket
        {
            SaveKey = Save, Season = "2026/27", Competition = "State Cup",
            Ties =
            {
                new BracketTie { RoundKey = "r16", Slot = 1, HomeTeam = Club, AwayTeam = "Hapoel Haifa", Leg1HomeScore = 3, Leg1AwayScore = 1, AggHome = 3, AggAway = 1, WinnerTeam = Club },
                new BracketTie { RoundKey = "qf", Slot = 1, HomeTeam = "Beitar Jerusalem", AwayTeam = Club },
            },
        });
        return h;
    }

    private static readonly RealRecord[] Real =
    {
        new() { TeamName = Club, Opponent = "Hapoel Haifa", Played = 174, Wins = 84, Draws = 44, Losses = 46, GoalsFor = 290, GoalsAgainst = 200, Scope = "all competitions", AsOf = "2026-11-06", Confidence = "medium" },
    };

    private static TrackerPage Page(string tab = "home", string? open = null, string? view = null, History? h = null) =>
        TrackerBuilder.Build(h ?? Sample(), Save, Club, "2026/27", tab, open, "2026-10-01", view, Real);

    [Fact]
    public void TheLeaguesScorersAreACardNamingEachMansPictureAndClub()
    {
        var h = Sample();
        h.LeagueScorers.Add(new StoredScorers { SaveKey = Save, Season = "2026/27", Competition = "Ligat Ha'Al", Games = 63, Date = "2026-11-12",
            Rows = { new StoredScorer { Name = "Ariel Kani", FmId = 1, Club = Club, Goals = 9 }, new StoredScorer { Name = "Zahi Ahmed", FmId = 7, Club = "Hapoel Be'er-Sheva", Goals = 9, Penalties = 2 } } });
        var b = Page("tables", h: h).Blocks.Single(x => x.Title == "Ligat Ha'Al — top scorers");
        Assert.Equal(("tablecard", "from the save · 63 league games · 12 Nov 26"), (b.Slot, b.Source));
        Assert.Equal(new long?[] { 1, 7 }, b.Rows.Select(r => r.FaceId));
        Assert.Equal(new[] { "1", "1" }, b.Rows.Select(r => r.Cells[0]));
        Assert.Equal(new[] { "player:Kani", null }, b.Rows.Select(r => r.Open));   // ours opens under the name his matches keep
        Assert.Equal(("Hapoel Be'er-Sheva", false), (b.Rows[1].Club, b.Rows[1].Us));
    }

    [Fact]
    public void LeagueTabShowsTheLatestTableAndOurPath()
    {
        var p = Page("tables");
        var table = p.Blocks.First(b => b.Kind == "table");
        Assert.Equal("Ligat Ha'Al", table.Title);
        Assert.Equal("after 5 games", table.Source);
        Assert.True(table.Rows[0].Us);
        var path = p.Blocks.Single(b => b.Kind == "bars").Bars;
        Assert.Equal(new[] { "3rd · 4 pts", "1st · 13 pts" }, path.Select(b => b.Value));
    }

    [Fact]
    public void CupGroupsAndEurope()
    {
        var group = Page("tables", view: "cups").Blocks.Single();
        Assert.Equal(("Toto Cup · Group B", "after 2 games", "tablecard"), (group.Title, group.Source, group.Slot));
        Assert.StartsWith("Champions League", Page("tables", view: "europe").Blocks.Single().Title);
        var empty = new History { Saves = Sample().Saves };
        empty.Matches.Add(M("a", Save, "2026-08-20", "Hapoel Haifa", 2, 0));
        Assert.Equal("note", Page("tables", view: "europe", h: empty).Blocks.Single().Kind);
    }

    [Fact]
    public void ATableCardSaysWhatItCoversAndTheLeagueViewWhatWasRead()
    {
        var h = Sample();
        h.Tables.Single(t => t.Competition == "Ligat Ha'Al" && t.Played == 5).ReadAt = "2026-11-12T14:22:00";
        // Last season's tables: the only way a competition is known to be missing this season.
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2025/26", Competition = "Toto Cup", Group = "Group C", Played = 3 });
        h.Tables.Add(new StoredTable { SaveKey = Save, Season = "2025/26", Competition = "Ligat Ha'Al", Played = 30 });
        var p = TrackerBuilder.Build(h, Save, Club, "2026/27", "tables", null, "2026-10-01", null, Real);
        var table = p.Blocks.Single(b => b.Slot == "tablecard");
        Assert.Equal("after 5 games · read 12 Nov 14:22", table.Source);
        // The columns stay TableBlock's.
        Assert.Equal(new[] { "#", "Club", "P", "W", "D", "L", "GD", "Pts" }, table.Columns.Select(c => c.Title));
        var path = p.Blocks.Single(b => b.Slot == "path");
        Assert.Equal(("Our place through the season", "2 reads", "gold"), (path.Title, path.Source, path.Bars[1].Tone));
        var read = p.Blocks.Single(b => b.Slot == "readlist");
        Assert.Equal("4 competitions", read.Source);
        Assert.Equal(new[] { "Ligat Ha'Al", "Champions League", "Toto Cup · Group B", "Toto Cup · Group C" }, read.Lines.Select(l => l.Text));
        Assert.Equal("read 12 Nov · after 5 games", read.Lines[0].Sub);
        Assert.Equal(("—", "not read this season — open Toto Cup's group stage in FM"), (read.Lines[3].Value, read.Lines[3].Sub));

        // Nothing read of a kind: a card naming the competition when the save knows it, never an empty table.
        var none = new History { Saves = Sample().Saves };
        none.Tables.Add(new StoredTable { SaveKey = Save, Season = "2025/26", Competition = "Ligat Ha'Al", Played = 30 });
        var league = TrackerBuilder.Build(none, Save, Club, "2026/27", "tables", null, "2026-10-01", null, Real);
        var missing = league.Blocks.Single(b => b.Slot == "tablemissing");
        Assert.Equal(("note", "Ligat Ha'Al"), (missing.Kind, missing.Title));
        Assert.Contains("open the league table in FM", missing.Note);
        Assert.DoesNotContain(league.Blocks, b => b.Kind == "table");
        var cups = TrackerBuilder.Build(none, Save, Club, "2026/27", "tables", null, "2026-10-01", "cups", Real).Blocks.Single();
        Assert.Equal(("Cup groups", "tablemissing"), (cups.Title, cups.Slot));
    }

    [Fact]
    public void KnockoutsLatestRoundFirstOursHighlighted()
    {
        var blocks = Page("tables", view: "knockouts").Blocks;
        Assert.Equal("Quarter-finals (to play)", blocks[0].Note);
        Assert.Equal("State Cup · Quarter-finals", blocks[1].Title);
        Assert.Equal("gold", blocks[1].Lines[0].Tone);
        var r16 = blocks[2].Lines.Single();
        Assert.Equal(("3–1", "pos", "club:Hapoel Haifa"), (r16.Value, r16.Tone, r16.Open));
        // Every tie names its clubs in the order it reads, so each gets its own crest — ours and theirs.
        Assert.All(blocks.Where(b => b.Slot == "treeround").SelectMany(b => b.Lines), l => Assert.Equal(l.Text, string.Join("  v  ", l.Clubs!.Select(x => x.Name))));
    }

    [Fact]
    public void AKnockoutCardSaysWhatWasReadAndKeepsEachTiesOwnWords()
    {
        ScreenGoldenTests.LoadCompetitions(); // which names are domestic cups: the app's list
        var h = Sample();
        h.Brackets.Add(new StoredBracket
        {
            SaveKey = Save, Season = "2026/27", Competition = "Conference League",
            Ties =
            {
                // Two legs with an aggregate; two legs settled on penalties; one still to play; a single leg.
                new BracketTie { RoundKey = "r16", Slot = 1, HomeTeam = "Rapid Wien", AwayTeam = "Celje", Leg1HomeScore = 2, Leg1AwayScore = 0, Leg2HomeScore = 1, Leg2AwayScore = 1, AggHome = 3, AggAway = 1, WinnerTeam = "Rapid Wien" },
                new BracketTie { RoundKey = "r16", Slot = 2, HomeTeam = Club, AwayTeam = "AEK Athens", Leg1HomeScore = 2, Leg1AwayScore = 2, Leg2HomeScore = 1, Leg2AwayScore = 1, AggHome = 3, AggAway = 3, PensHome = 3, PensAway = 4, WinnerTeam = "AEK Athens" },
                new BracketTie { RoundKey = "qf", Slot = 1, HomeTeam = "Rapid Wien", AwayTeam = "AEK Athens" },
            },
        });
        // The Toto Cup is known from its group table with us in it, the Champions League from its league phase.
        var p = Page("tables", view: "knockouts", h: h);
        var trees = p.Blocks.Where(b => b.Slot == "tree").ToList();
        Assert.Equal(new[] { ("Conference League", "Out in the Round of 16", "2 rounds read · 1 to play"), ("State Cup", "Quarter-finals (to play)", "2 rounds read · 1 to play") },
            trees.Select(b => (b.Title, b.Note, b.Source!)));
        Assert.Equal(new[] { "Conference League · Quarter-finals", "Conference League · Round of 16", "State Cup · Quarter-finals", "State Cup · Round of 16" },
            p.Blocks.Where(b => b.Slot == "treeround").Select(b => b.Title));

        var r16 = p.Blocks.Single(b => b.Title == "Conference League · Round of 16").Lines;
        Assert.Equal(("Maccabi Haifa  v  AEK Athens", "legs 2-2, 1-1 · AEK Athens through", "3–3 (3–4 p)", "neg", "club:AEK Athens", true), (r16[0].Text, r16[0].Sub, r16[0].Value, r16[0].Tone, r16[0].Open, r16[0].Us));
        Assert.Equal(("legs 2-0, 1-1 · Rapid Wien through", "3–1", null, null, false), (r16[1].Sub, r16[1].Value, r16[1].Tone, r16[1].Open, r16[1].Us));
        var others = p.Blocks.Single(b => b.Title == "Conference League · Quarter-finals").Lines.Single();
        Assert.Equal(("to play", "—", null, false), (others.Sub, others.Value, others.Tone, others.Us));

        var list = p.Blocks.Single(b => b.Slot == "treelist");
        Assert.Equal(("Every knockout tree this season", "4 competitions"), (list.Title, list.Source));
        Assert.Equal(new[] { "Conference League", "State Cup", "Champions League", "Toto Cup" }, list.Lines.Select(l => l.Text));
        Assert.Equal(("Round of 16 · Quarter-finals", "2 rounds"), (list.Lines[1].Sub, list.Lines[1].Value));
        Assert.Equal(("no round read yet — open the Toto Cup's knockout round in FM", "—"), (list.Lines[3].Sub, list.Lines[3].Value));
        // Words only.
        Assert.All(list.Lines, l => Assert.Null(l.Open));
    }

    [Fact]
    public void ASeasonWithNoKnockoutsNamesOnlyWhatOurClubCouldRead()
    {
        ScreenGoldenTests.LoadCompetitions(); // which names are domestic cups: the app's list
        var h = new History { Saves = Sample().Saves };
        h.Matches.Add(M("a", Save, "2026-08-20", "Hapoel Haifa", 2, 0));
        var bare = Page("tables", view: "knockouts", h: h).Blocks.Single();
        Assert.Equal(("note", "tablemissing", "Knockouts"), (bare.Kind, bare.Slot, bare.Title));
        Assert.Contains("No cup round read this season yet", bare.Note);

        // Last season's trees: the domestic cup comes round again, Europe only when we are in it.
        foreach (var name in new[] { "State Cup", "Europa League" })
            h.Brackets.Add(new StoredBracket { SaveKey = Save, Season = "2025/26", Competition = name, Ties = { new BracketTie { RoundKey = "sf", HomeTeam = Club, AwayTeam = "Hapoel Haifa" } } });
        var p = Page("tables", view: "knockouts", h: h);
        Assert.DoesNotContain(p.Blocks, b => b.Slot is "tree" or "treeround");
        Assert.Equal(new[] { "State Cup" }, p.Blocks.Single(b => b.Slot == "treelist").Lines.Select(l => l.Text));
    }

    [Fact]
    public void ClubPageHasTheRealWorldAndEverySave()
    {
        var p = Page(open: "club:Hapoel Haifa");
        Assert.Equal(new[] { "174", "84", "44", "46" }, p.Blocks[0].Tiles.Select(t => t.Value));
        var combined = p.Blocks[1].Lines[0];
        Assert.Equal(("Real + your FM saves", "177 · W85 D45 L47"), (combined.Text, combined.Value));
        var every = p.Blocks.Single(b => b.Title.StartsWith("Every save"));
        Assert.Equal("Every save · 3 meetings · W1 D1 L1", every.Title);
        Assert.Equal(2, every.Lines.Count);
    }

    [Fact]
    public void PlayerDetailsComeFromTheSquadAndAreEditable()
    {
        var h = Sample();
        h.Squads.Add(new StoredSquad { SaveKey = Save, Club = Club, Players = { new StoredSquadPlayer { FmId = 1, Name = "Kani", Shirt = 9, Positions = { "ST", "CAM" } } } });
        var p = Page(open: "player:Kani", h: h);
        var about = p.Blocks.Single(b => b.Title == "About him").Lines;
        Assert.Equal("ST (CAM)", about.Single(l => l.Text == "Position").Value);
        Assert.Equal("#9", about.Single(l => l.Text == "Shirt").Value);
        var edit = p.Blocks.Single(b => b.Kind == "edit");
        Assert.Equal("player.save:Kani|1", edit.Actions.Single().Action);

        var bad = TrackerActions.Run(h, Save, Club, "player.save:Kani|1", new Dictionary<string, string> { ["birthDate"] = "yesterday" });
        Assert.Equal("neg", bad.Tone);
        var ok = TrackerActions.Run(h, Save, Club, "player.save:Kani|1", new Dictionary<string, string> { ["birthDate"] = "11/03/1996", ["position"] = "cf", ["shirt"] = "10" });
        Assert.Equal("neg", ok.Tone); // CF isn't one of the app's codes
        ok = TrackerActions.Run(h, Save, Club, "player.save:Kani|1", new Dictionary<string, string> { ["birthDate"] = "11/03/1996", ["position"] = "st", ["shirt"] = "#10", ["nation"] = "Israel" });
        Assert.True(ok.Changed);
        var after = Page(open: "player:Kani", h: h);
        var lines = after.Blocks.Single(b => b.Title == "About him").Lines;
        Assert.Equal("11 Mar 1996 · age 30", lines.Single(l => l.Text == "Born").Value);
        Assert.Equal("#10", lines.Single(l => l.Text == "Shirt").Value);
        Assert.Contains("age 30", after.Subtitle);
    }

    [Fact]
    public void ImportedProfilesFillOnlyWhatIsEmpty()
    {
        var h = new History { Players = { new PlayerProfile { Name = "Kani", FmId = 1, Shirt = 10 } } };
        Store.Import(h, new AppExport { Players = { new PlayerProfile { Name = "Kani", FmId = 1, Shirt = 9, BirthDate = "1996-03-11" }, new PlayerProfile { Name = "Lavi" } } });
        Assert.Equal((10, "1996-03-11"), (h.Players[0].Shirt, h.Players[0].BirthDate));
        Assert.Equal(2, h.Players.Count);
    }

    [Fact]
    public void ANewSaveShowsItsSquadBeforeTheFirstMatch()
    {
        var h = new History { Saves = { new SaveInfo { Key = "new", Name = "Maccabi Saved", GameVersion = "FM27", Club = Club } } };
        Assert.Equal("No matches yet", TrackerBuilder.Build(h, "new", Club, null, "squad", null, "2026-07-02").Blocks.Single().Title);
        h.Squads.Add(new StoredSquad { SaveKey = "new", Club = Club, Players = { new StoredSquadPlayer { FmId = 1, Name = "Omri Glazer", Shirt = 1, Positions = { "GK" } } } });
        var squad = TrackerBuilder.Build(h, "new", Club, null, "squad", null, "2026-07-02");
        Assert.Equal("1. Omri Glazer", squad.Blocks.Single(b => b.Title == "Not played yet").Lines.Single().Text);
        Assert.DoesNotContain(TrackerBuilder.Build(h, "new", Club, null, "home", null, "2026-07-02").Blocks, b => b.Title == "No matches yet");
        Assert.Equal("No matches yet", TrackerBuilder.Build(h, "new", Club, null, "stats", null, "2026-07-02").Blocks.Single().Title);
        // His page opens too, with what the squad screen gave.
        var page = TrackerBuilder.Build(h, "new", Club, null, "squad", "player:Omri Glazer", "2026-07-02");
        Assert.Equal("GK", page.Blocks.Single(b => b.Title == "About him").Lines.Single(l => l.Text == "Position").Value);
    }
}
