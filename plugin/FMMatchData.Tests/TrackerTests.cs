using System.IO;
using System;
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

    private static TrackerPage Page(string tab = "home", string? open = null, string? season = null, string? view = null) =>
        TrackerBuilder.Build(Sample(), Save, Club, season, tab, open, "2026-09-12", view);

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
    public void TheDashboardLeadsWithTheLastMatchAndTheLeagueAroundUs()
    {
        var p = Page();
        Assert.Equal("Dashboard", p.Views[0].Label);
        // Two cards side by side: the last match as a scoreboard, home first (we were away), and the next fixture.
        Assert.Equal("matchcards", p.Blocks[0].Kind);
        var last = p.Blocks[0].Cards[0];
        Assert.Equal(("Last match", "Hapoel Haifa", "1 – 2", Club, "pos", "Win", "Full time"), (last.Heading, last.Home, last.Score, last.Away, last.Tone, last.Result, last.Status));
        Assert.Equal(("match:m4", "Match report →"), (last.Open, last.Button));
        Assert.Equal(new[] { "Thu 10 Sep", "Ligat Ha'Al" }, last.Meta);   // no ground or crowd stored: none shown
        Assert.Null(last.Decided);
        var next = p.Blocks[0].Cards[1];
        Assert.Equal(("Next match", Club, "Hapoel Haifa", "Home"), (next.Heading, next.Home, next.Away, next.Venue));
        Assert.Equal(new[] { "Thu 17 Sep", "Ligat Ha'Al" }, next.Meta);   // no kick-off stored: none made up
        Assert.Null(next.Score); Assert.Null(next.Open); Assert.Null(next.Button); Assert.Null(next.Empty);
        // The league strip: competition, place, points, the last five results (newest last).
        var snap = p.Blocks[1];
        Assert.Equal(("snapshot", "Ligat Ha'Al", "WDLW"), (snap.Kind, snap.Title, snap.Form));
        Assert.Equal(new[] { ("Position", "1st"), ("Points", "7") }, snap.Tiles.Select(t => (t.Label, t.Value)));
        // Data → Missing data's own count for this save and season, as a link to that section.
        var link = p.Blocks[2];
        Assert.Equal(("link", "4 matches missing data →", "view:data/missing"), (link.Kind, link.Note, link.Open));
        // Our scorers sit on the card, each opening his own page; the block below keeps the best player.
        Assert.Equal(new[] { ("Kani", "player:Kani"), ("Lavi", "player:Lavi") }, p.Blocks[0].Cards[0].AwayScorers.Select(x => (x.Name, x.Open!)).ToArray());
        var star = p.Blocks[0].Cards[0];
        Assert.Equal(("Kani", "7.8", "player:Kani", "Best of ours"), (star.Star!.Name, star.Star.Detail, star.Star.Open, star.StarLabel));
        Assert.DoesNotContain(p.Blocks, b => b.Title == "From the last match");   // it lives on the card now
        // Everything that was below is still there.
        Assert.Equal("WDLW", p.Blocks.First(b => b.Kind == "form").Form);
        Assert.Equal(2, p.Blocks.First(b => b.Title == "Next matches").Lines.Count);
        var per = p.Blocks.First(b => b.Title == "Per game").Tiles;
        Assert.Equal(new[] { "1.50", "1.00", "1" }, per.Take(3).Select(t => t.Value));
        Assert.Equal("60%", per.First(t => t.Label == "Possession").Value);
        var around = p.Blocks.First(b => b.Kind == "table");
        Assert.Equal("Ligat Ha'Al — around us", around.Title);
        Assert.Equal("1 pt clear at the top · after 3 games", around.Note);
        Assert.True(around.Rows[0].Us);
        Assert.DoesNotContain(p.Blocks, b => b.Title == "Going now");        // W D L W: no run of two yet
        Assert.DoesNotContain(p.Blocks, b => b.Title == "Latest results" && b.Lines[0].Open == "match:m4");   // the last match isn't listed twice
    }

    [Fact]
    public void TheSquadByNation()
    {
        var h = Sample();
        h.Players.Add(new PlayerProfile { Name = "Kani", FmId = 1, Nation = "Brazil", Position = "ST" });
        h.Players.Add(new PlayerProfile { Name = "Lavi", FmId = 2, Nation = "Israel" });
        h.Players.Add(new PlayerProfile { Name = "Glazer", FmId = 3, Nation = "Israel", SecondNation = "Germany" });
        var p = TrackerBuilder.Build(h, Save, Club, null, "squad", null, "2026-09-12", "nations");
        var tiles = p.Blocks[0].Tiles;
        Assert.Equal(new[] { "5", "2", "2" }, tiles.Select(t => t.Value));   // Kani, Lavi, Glazer, Sub Guy + the reserve keeper; two nations; two unread
        Assert.Equal("Israel", p.Blocks.First(b => b.Kind == "bars").Bars[0].Label);
        var israel = p.Blocks.First(b => b.Title == "Israel" && b.Source == "2 players");
        Assert.Equal(new[] { "Lavi", "Glazer" }, israel.Lines.Select(l => l.Text));
        Assert.Contains("also Germany", israel.Lines[1].Sub);
        Assert.Equal("player:Lavi", israel.Lines[0].Open);
        var unknown = p.Blocks.First(b => b.Title == "Nation not read yet");
        Assert.Equal("2 players", unknown.Source);
        Assert.Contains("profile in FM", unknown.Note);
        Assert.Contains(unknown.Lines, l => l.Text == "Reserve Keeper" && l.Value == "not played");
    }

    [Fact]
    public void TheDashboardCardsKeepTheScoreHomeFirstAndSayHowItWasDecided()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");                       // away, 2-1 to us
        m.GoalsFor = 1; m.GoalsAgainst = 1; m.ExtraTime = true; m.PensFor = 4; m.PensAgainst = 3;
        m.Stadium = "Sammy Ofer"; m.Attendance = 12345;
        h.Fixtures[0].Kickoff = "20:30"; h.Fixtures[0].Venue = "away";
        var cards = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards;
        Assert.Equal(("Hapoel Haifa", "1 – 1", Club, "Won on pens", "pos"), (cards[0].Home, cards[0].Score, cards[0].Away, cards[0].Result, cards[0].Tone));
        Assert.Equal("AET · pens 3–4", cards[0].Decided);                 // home first, like the score — we, away, took it 4–3
        Assert.Equal(new[] { "Thu 10 Sep", "Ligat Ha'Al", "Sammy Ofer", "12,345 fans" }, cards[0].Meta);
        Assert.Equal(("Hapoel Haifa", Club, "Away"), (cards[1].Home, cards[1].Away, cards[1].Venue));
        Assert.Equal(new[] { "Thu 17 Sep", "20:30", "Ligat Ha'Al" }, cards[1].Meta);
    }

    [Fact]
    public void TheLastMatchCardNamesOurScorersFirstGoalFirst()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        var ours = m.Players[0].Name;
        m.Goals = new List<StoredGoal>
        {
            new() { Scorer = ours, Minute = 70, Penalty = true },
            new() { Scorer = "Their Back", Minute = 12, OwnGoal = true },
            new() { Scorer = ours, Minute = 30 },
            new() { Scorer = ours, Minute = 80, Missed = true },          // a missed penalty is no goal
        };
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(new[] { ("Their Back", "12' (og)", (string?)null), (ours, "30' 70' (pen)", "player:" + ours) },
            card.AwayScorers.Select(s => (s.Name, s.Detail!, s.Open)).ToArray());   // we were away: ours under the away club

        // No assister named: none shown.
        Assert.All(card.AwayScorers, x => Assert.Empty(x.Assists));
        // Our assisters sit with the scorer, each once, in goal order; an own goal has none.
        var second = m.Players[1].Name;
        m.Goals[0].Assist = second; m.Goals[2].Assist = second; m.Goals[1].Assist = "Nobody";
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Empty(card.AwayScorers[0].Assists);
        Assert.Equal(new[] { (second, "×2", "player:" + second) }, card.AwayScorers[1].Assists.Select(x => (x.Name, x.Detail!, x.Open!)).ToArray());
        m.Goals[0].Assist = null; m.Goals[2].Assist = null; m.Goals[1].Assist = null;

        // Theirs go under their own club, with minutes, and open nothing.
        m.TheirGoals = new List<StoredTheirGoal> { new() { Scorer = "Høgh", Minute = 55, Penalty = true }, new() { Scorer = "Azulay", Minute = 8 }, new() { Scorer = "Høgh", Minute = 90 } };
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(new[] { ("Azulay", "8'", (string?)null), ("Høgh", "55' (pen) 90'", null) }, card.HomeScorers.Select(s => (s.Name, s.Detail!, s.Open)).ToArray());
        // Only names kept: a name twice is two goals.
        m.TheirGoals = null; m.TheirScorers = new List<string> { "Høgh", "Høgh", "Azulay" };
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(new[] { ("Høgh", "×2"), ("Azulay", null) }, card.HomeScorers.Select(s => (s.Name, s.Detail)).ToArray());
        Assert.All(card.HomeScorers, x => Assert.Empty(x.Assists));     // never for the other side

        // No goal list: the players' own counts, and no minute is made up.
        m.Goals = null; m.Players[0].Goals = 2;
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        var first = card.AwayScorers.First(s => s.Name == ours);
        Assert.Equal(("×2", "player:" + ours), (first.Detail, first.Open));
    }

    [Fact]
    public void TheLastMatchCardShowsBookingsRedsFirst()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");                       // away
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Empty(card.HomeBookings); Assert.Empty(card.AwayBookings);  // nothing stored, nothing shown

        m.Players[0].Yellow = 1; m.Players[0].YellowMinute = 40;
        m.Players[1].Yellow = 2; m.Players[1].Red = 1; m.Players[1].RedMinute = 77;
        m.TheirPlayers = new List<StoredTheirPlayer> { new() { Name = "Høgh", Red = true }, new() { Name = "Azulay" } };
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(new[] { (m.Players[1].Name, "yyr", "77'", "player:" + m.Players[1].Name), (m.Players[0].Name, "y", "40'", "player:" + m.Players[0].Name) },
            card.AwayBookings.Select(b => (b.Name, b.Marks, b.Detail!, b.Open!)).ToArray());
        // Theirs under their club: reds only, no minute, no link.
        Assert.Equal(new[] { ("Høgh", "r", (string?)null, (string?)null) }, card.HomeBookings.Select(b => (b.Name, b.Marks, b.Detail, b.Open)).ToArray());

        // A yellow with no minute stored: none made up.
        m.Players[0].YellowMinute = null;
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Null(card.AwayBookings.First(b => b.Marks == "y").Detail);
    }

    [Fact]
    public void TheLastMatchCardListsOurChangesByMinute()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");                       // away: ours under the away club
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Empty(card.HomeSubs); Assert.Empty(card.AwaySubs);

        m.Players[0].SubOff = 60;
        m.Players.Add(new StoredPlayer { Name = "Sub One", SubOn = 60, SubOff = 85 });
        m.Players.Add(new StoredPlayer { Name = "Sub Two", SubOn = 85 });
        m.Players.Add(new StoredPlayer { Name = "Sub Three", SubOn = 46 });   // nobody stored as going off then
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Empty(card.HomeSubs);                                        // the other side's changes aren't stored
        Assert.Equal(new[] { ("46'", "Sub Three", ""), ("60'", "Sub One", m.Players[0].Name), ("85'", "Sub Two", "Sub One") },
            card.AwaySubs.Select(x => (x.Minute, string.Join(",", x.On), string.Join(",", x.Off))).ToArray());
    }

    [Fact]
    public void TheLastMatchCardNamesFmsPlayerOfTheMatchEvenWhenHeIsTheirs()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        m.Potm = "Høgh"; m.PotmRating = 9.1;
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(("Høgh", "9.1", (string?)null, "Player of the match"), (card.Star!.Name, card.Star.Detail, card.Star.Open, card.StarLabel));

        // Nobody rated and no POTM: no star, none made up.
        m.Potm = null; m.PotmRating = null;
        foreach (var pl in m.Players) pl.Rating = null;
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Null(card.Star); Assert.Null(card.StarLabel);
    }

    [Fact]
    public void TheLastMatchCardComparesTheTeamsHomeFirst()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");                       // away: they are the home side
        m.TeamStats = null;
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Empty(card.Stats);

        m.TeamStats = new TeamStatLines();
        m.TeamStats.Us["possession"] = 60; m.TeamStats.Them["possession"] = 40;
        m.TeamStats.Us["xg"] = 1.456;                                       // theirs not kept: a dash, no bar, no zero
        m.TeamStats.Us["shots"] = 0; m.TeamStats.Them["shots"] = 0;         // both zero: shown, no bar to split
        m.OpponentManager = "R. Kozuch"; m.Weather = "Rain";
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(new[] { ("Possession", "40%", "60%", (double?)0.4), ("xG", "—", "1.46", null), ("Shots", "0", "0", null) },
            card.Stats.Select(x => (x.Label, x.Home, x.Away, x.HomeShare)).ToArray());
        Assert.Contains("their manager R. Kozuch", card.Meta);
        Assert.Contains("Rain", card.Meta);
    }

    [Fact]
    public void TheNextMatchCardSaysWhatThisSaveKnowsOfTheOpponent()
    {
        var h = Sample();
        var f = h.Fixtures.Where(x => x.SaveKey == Save).OrderBy(x => x.Date).First(x => string.CompareOrdinal(x.Date, "2026-09-12") >= 0);
        var met = h.Matches.Where(m => m.SaveKey == Save && m.Opponent == f.Opponent).OrderBy(m => m.Date).ToList();
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[1];
        if (met.Count > 0)
        {
            var record = card.Facts.First(x => x.Text == "This save against them");
            Assert.StartsWith($"{met.Count(m => m.GoalsFor > m.GoalsAgainst)}W ", record.Value);
            Assert.Equal("match:" + met[^1].Id, card.Facts.First(x => x.Text == "Last meeting").Open);
        }
        // An opponent this save never met and no table names: nothing made up.
        f.Opponent = "Never Met FC";
        card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[1];
        Assert.Empty(card.Facts);
    }

    [Theory]
    [InlineData("away", 4, 3, "Won on pens", "pos", "pens 3–4")]     // we were the away side: the label is ours, the score home first
    [InlineData("home", 4, 3, "Won on pens", "pos", "pens 4–3")]
    [InlineData("away", 2, 4, "Lost on pens", "neg", "pens 4–2")]
    [InlineData("home", 2, 4, "Lost on pens", "neg", "pens 2–4")]
    [InlineData("home", null, null, "Draw", "muted", null)]            // a plain draw
    [InlineData("home", 4, null, "Draw", "muted", null)]               // one side of the shootout unknown
    [InlineData("away", 3, 3, "Draw", "muted", "pens 3–3")]            // a tile that stopped short: no winner to name
    public void ALevelScoreSettledOnPenaltiesSaysWhoWonFromOurSide(string venue, int? pensFor, int? pensAgainst, string label, string tone, string? decided)
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        m.Venue = venue; m.GoalsFor = 1; m.GoalsAgainst = 1; m.ExtraTime = false; m.PensFor = pensFor; m.PensAgainst = pensAgainst;
        var p = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12");
        var card = p.Blocks[0].Cards[0];
        Assert.Equal((label, tone, decided, "1 – 1"), (card.Result, card.Tone, card.Decided, card.Score));
        // Wording only: the form strip and the season's tiles still count a draw.
        Assert.EndsWith("D", p.Blocks.First(b => b.Kind == "snapshot").Form);
        Assert.Equal("D", TrackerBuilder.ResultOf(m));
    }

    [Fact]
    public void AShootoutNeverRewordsAMatchWonOrLostInPlay()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");                       // 2-1 to us
        m.PensFor = 1; m.PensAgainst = 5;                                 // stray shootout figures on a match that wasn't level
        var card = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(("Win", "pos"), (card.Result, card.Tone));
    }

    [Fact]
    public void TheDashboardShowsOnlyWhatIsKnown()
    {
        // No fixture, no table: a plain message, and the strip keeps the form without a made-up place.
        var h = Sample();
        h.Fixtures.Clear(); h.Tables.Clear();
        var p = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12");
        var next = p.Blocks[0].Cards[1];
        Assert.StartsWith("No upcoming fixture read yet. It comes from FM's schedule", next.Empty);
        Assert.Equal(("", "", (string?)null, (string?)null), ( next.Home, next.Away, next.Score, next.Open));
        var snap = p.Blocks.First(b => b.Kind == "snapshot");
        Assert.Equal(("", "WDLW"), (snap.Title, snap.Form));
        Assert.Empty(snap.Tiles);

        // A table and a fixture but no match yet: no fake score, nothing to click, no form, no missing-data link.
        var fresh = Sample();
        fresh.Matches.Clear();
        p = TrackerBuilder.Build(fresh, Save, Club, null, "home", null, "2026-09-12");
        var last = p.Blocks[0].Cards[0];
        Assert.StartsWith("No match played yet this season.", last.Empty);
        // Nothing was played, so nothing reads 0 or 0–0: only the league place is left.
        Assert.Equal(new[] { "1st" }, p.Blocks.Where(b => b.Kind == "tiles" && b.Title == "").SelectMany(b => b.Tiles).Select(t => t.Value));
        Assert.Equal(((string?)null, (string?)null, (string?)null, (string?)null), (last.Score, last.Status, last.Open, last.Button));
        Assert.Equal("Hapoel Haifa", p.Blocks[0].Cards[1].Away);
        Assert.DoesNotContain(p.Blocks, b => b.Kind == "link");
        Assert.All(p.Blocks.Where(b => b.Kind == "snapshot"), b => Assert.Equal("", b.Form));

        // More than five matches: the strip keeps the last five, the detailed form its ten.
        var long_ = Sample();
        for (var i = 0; i < 3; i++) long_.Matches.Add(M("x" + i, "2026-09-1" + (1 + i), "Bnei Sakhnin", i, 1));
        p = TrackerBuilder.Build(long_, Save, Club, null, "home", null, "2026-09-14");
        Assert.Equal("LWLDW", p.Blocks.First(b => b.Kind == "snapshot").Form);
        Assert.Equal("WDLWLDW", p.Blocks.First(b => b.Kind == "form").Form);
    }

    [Fact]
    public void TheMissingDataLinkCountsAsTheDataTabDoes()
    {
        // One match of the season: singular, and the same number Data → Missing data heads its list with.
        var h = Sample();
        h.Matches.RemoveAll(m => m.Id is "m1" or "m2" or "m3");
        var home = TrackerBuilder.Build(h, Save, Club, null, "home", null, "2026-09-12");
        Assert.Equal("1 match missing data →", home.Blocks.First(b => b.Kind == "link").Note);
        var data = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-12", "missing");
        Assert.Contains(data.Blocks, b => b.Title == "1 matches to complete");
        // Last season is counted for last season only.
        var old = TrackerBuilder.Build(Sample(), Save, Club, "2025/26", "home", null, "2026-09-12");
        Assert.Equal("1 match missing data →", old.Blocks.First(b => b.Kind == "link").Note);
    }

    [Fact]
    public void MissingDataNamesTheScreensToOpen()
    {
        var p = Page("data", view: "missing");
        var tiles = p.Blocks[0].Tiles;
        Assert.Equal(("Matches", "4"), (tiles[0].Label, tiles[0].Value));
        Assert.Equal("0", tiles[1].Value);                                    // none has its advanced stats
        var rows = p.Blocks.Last(b => b.Lines.Count > 0).Lines;
        Assert.Equal(4, rows.Count);
        Assert.Equal("match:m4", rows[0].Open);                               // newest first
        Assert.Contains("missing team stats, advanced stats", rows[0].Sub);   // rated, with minutes: only the report's stats
        Assert.Equal("Full-Time Report → View Stats (FM27) / Advanced Stats tab", rows[0].Value);
        // m1 has possession + xG (the report), not the advanced ones.
        Assert.Contains("missing advanced stats", rows[3].Sub);
        Assert.DoesNotContain("team stats,", rows[3].Sub);
        Assert.Equal("2–1 vs Hapoel Haifa (A)", rows[0].Text);
        Assert.Equal("Hapoel Haifa", rows[0].Clubs!.Single().Name);           // beside its crest
        Assert.All(rows, r => Assert.True(r.WrapValue && r.Sub!.Contains("missing ") && r.Actions.Count == 0));   // words only, never without what is missing
    }

    [Fact]
    public void ASeasonWithEveryMatchCompleteSaysSo()
    {
        var h = Sample();
        foreach (var m in h.Matches)
        {
            foreach (var p in m.Players) { p.Rating = 7; p.Minutes = 90; }
            m.TeamStats = new TeamStatLines { Us = { ["passesAttempted"] = 400 }, Them = { ["passesAttempted"] = 300 } };
        }
        var page = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-12", "missing");
        Assert.Equal(new[] { ("Matches", "4"), ("Complete", "4") }, page.Blocks[0].Tiles.Select(t => (t.Label, t.Value)));
        Assert.StartsWith("Every match of the season has its ratings", page.Blocks[1].Note);
        Assert.Equal(2, page.Blocks.Count);
    }

    [Fact]
    public void AnActivityRowShowsTheOnePlayerOrClubItNames()
    {
        var h = Sample();
        h.Squads[0].Players.AddRange(new[] { new StoredSquadPlayer { FmId = 7, Name = "Levi" }, new StoredSquadPlayer { FmId = 8, Name = "Dor Levi" }, new StoredSquadPlayer { FmId = 9, Name = "Zahavi" } });
        var t = new System.DateTime(2026, 11, 14, 10, 0, 0, System.DateTimeKind.Utc);
        void Add(string title, string? detail) { t = t.AddMinutes(1); Activity.Add(h, Save, title, detail, "pos", "auto", "2026-09-11", t); }
        Add("Match recorded", "Maccabi Haifa 2-1 Hapoel Haifa");
        Add("Dor Levi joined", "from Hapoel Haifa");
        Add("Injuries saved", "Levi, Zahavi");
        Add("Table saved", "Levites and others");
        var rows = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-12", "activity").Blocks.Single().Lines;
        Assert.Null(rows[0].Player);                                          // "Levi" inside a longer word is nobody
        Assert.Null(rows[1].Player);                                          // two players: no one picture stands for both
        Assert.Equal("Dor Levi", rows[2].Player!.Name);                       // not the shorter "Levi" inside it
        Assert.Null(rows[2].Clubs);
        Assert.Equal("Hapoel Haifa", rows[3].Clubs!.Single().Name);           // the other club, not ours
    }

    [Fact]
    public void ActivityListsWhatWasSavedNewestFirst()
    {
        var h = Sample();
        var t = new System.DateTime(2026, 11, 14, 10, 0, 0, System.DateTimeKind.Utc);
        Activity.Add(h, Save, "Match recorded", "Maccabi Haifa 2-1 Hapoel Haifa", "pos", "whistle", "2026-09-10", t);
        Activity.Add(h, Save, "Squad saved", "25 players", "pos", "auto", "2026-09-11", t.AddMinutes(1));
        Activity.Add(h, Save, "Squad saved", "25 players", "pos", "auto", "2026-09-11", t.AddMinutes(2));   // read again: one entry
        Activity.Add(h, "another", "Elsewhere", null, "pos", "key", "2026-09-11", t);
        Assert.Equal(3, h.Activity.Count);
        var p = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-12", "activity");
        Assert.Equal(2, p.Blocks.Count);                                      // one block per game day, this save only
        Assert.Equal(("Squad saved", "by itself"), (p.Blocks[0].Lines[0].Text, p.Blocks[0].Lines[0].Value));
        Assert.Equal(("Match recorded", "final whistle"), (p.Blocks[1].Lines[0].Text, p.Blocks[1].Lines[0].Value));
    }

    [Fact]
    public void MatchesAreNewestFirstAndOpenTheMatch()
    {
        var b = Page("matches").Blocks.Single();
        Assert.Equal("matchlist", b.Kind);
        Assert.Equal(new[] { "m4", "m3", "m2", "m1" }, b.Matches.Select(r => r.Id));
        var r = b.Matches[0];                                              // away: the score is still ours first
        Assert.Equal(("10 Sep", "Hapoel Haifa", "Ligat Ha'Al", "away", "A", "2–1", "W", "", "match:m4"),
            (r.Date, r.Opponent, r.Competition, r.Venue, r.VenueLetter, r.Score, r.Result, r.Note, r.Open));
        Assert.Equal(("0–2", "L"), (b.Matches[1].Score, b.Matches[1].Result));
        Assert.Equal("Season 2026/27: 4 played · 2 won · 1 drawn · 1 lost", b.Note);
    }

    [Theory]
    [InlineData(false, 4, 3, "Won on pens 4–3")]
    [InlineData(true, 2, 4, "AET · Lost on pens 2–4")]
    [InlineData(true, null, null, "AET")]
    [InlineData(false, 3, 3, "pens 3–3")]                                 // no winner known: said as stored, never as a result
    [InlineData(false, 4, null, "")]                                      // half a shootout is no shootout
    public void AMatchRowSaysHowItWasSettledApartFromTheResult(bool extraTime, int? pensFor, int? pensAgainst, string note)
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        m.GoalsFor = 1; m.GoalsAgainst = 1; m.ExtraTime = extraTime; m.PensFor = pensFor; m.PensAgainst = pensAgainst;
        var b = TrackerBuilder.Build(h, Save, Club, null, "matches", null, "2026-09-12").Blocks.Single();
        Assert.Equal(("1–1", "D", note), (b.Matches[0].Score, b.Matches[0].Result, b.Matches[0].Note));
        Assert.Equal("Season 2026/27: 4 played · 1 won · 2 drawn · 1 lost", b.Note);   // the record counts a draw
    }

    [Fact]
    public void AMatchRowCopesWithMissingData()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        m.Competition = null; m.Venue = ""; m.Date = "2026-09-10T20:30";
        var r = TrackerBuilder.Build(h, Save, Club, null, "matches", null, "2026-09-12").Blocks.Single().Matches[0];
        Assert.Equal(("10 Sep", "", "neutral", "N"), (r.Date, r.Competition, r.Venue, r.VenueLetter));
    }

    [Fact]
    public void TheMatchListFiltersByCompetitionAndVenueOverItsOwnRows()
    {
        var rows = Page("matches").Blocks.Single().Matches;
        Assert.Equal(new[] { "Champions League", "Ligat Ha'Al" }, MatchList.Competitions(rows));
        Assert.Equal(new[] { "home", "away" }, MatchList.Venues(rows));
        string? c = null, v = null;
        Assert.Equal(4, MatchList.Apply(rows, ref c, ref v).Count);
        c = "Ligat Ha'Al"; v = "away";
        Assert.Equal(new[] { "m4", "m2" }, MatchList.Apply(rows, ref c, ref v).Select(r => r.Id));   // order kept
        c = "Champions League"; v = "away";                                // each exists, together they leave nothing
        Assert.Empty(MatchList.Apply(rows, ref c, ref v));
        Assert.Equal(("Champions League", "away"), (c, v));
        c = "State Cup"; v = "neutral";                                    // left over from another season: counts as all, and is cleared
        Assert.Equal(4, MatchList.Apply(rows, ref c, ref v).Count);
        Assert.Null(c); Assert.Null(v);
    }

    [Fact]
    public void ASeasonWithoutMatchesSaysSoInsteadOfAnEmptyList()
    {
        var h = Sample();
        h.Matches.RemoveAll(m => m.Id != "old");
        var p = TrackerBuilder.Build(h, Save, Club, "2026/27", "matches", null, "2026-09-12");
        Assert.Equal(("note", "No matches this season yet."), (p.Blocks.Single().Kind, p.Blocks.Single().Note));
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
    public void TheRosterPageSaysWhereEachPartComesFrom()
    {
        var p = Page("squad");
        Assert.Equal("table", p.Blocks.Single(b => b.Slot == "roster").Kind);
        Assert.Contains("recorded matches", p.Blocks.Single(b => b.Slot == "roster").Source);
        Assert.StartsWith("Latest squad read", p.Blocks.Single(b => b.Slot == "idle").Source);
        // No injury on record is said as that — never as everyone being fit.
        var injured = p.Blocks.Single(b => b.Slot == "injured");
        Assert.Equal(("note", "Medical Centre · current save"), (injured.Kind, injured.Source));
        Assert.DoesNotContain("fit", injured.Note);
        // The other Squad views carry no roster slots.
        Assert.DoesNotContain(Page("squad", view: "nations").Blocks, b => b.Slot is "roster" or "injured" or "idle");
    }

    [Fact]
    public void StatsSplitAndAverage()
    {
        var p = Page("stats");
        var comps = p.Blocks.Single(b => b.Title == "By competition").Lines;
        Assert.Equal(("Ligat Ha'Al", "3  ·  W2 D1 L0  ·  6–2"), (comps[0].Text, comps[0].Value));
        var when = p.Blocks.Single(b => b.Title.StartsWith("When the goals come")).Bars;
        Assert.Equal("1 – 0", when[0].Value);   // 12' ours
        Assert.Equal("0 – 1", when[1].Value);   // 30' theirs
        // Every band stays, also the ones with no goals.
        Assert.Equal(7, when.Count);
        Assert.Equal(("0 – 0", 0.0), (when[2].Value, when[2].Fraction));
        var perGame = Page("stats", view: "style").Blocks.Single(b => b.Title.StartsWith("Per game"));
        Assert.Equal(("split", "Per game, us – them (1 match with FM stats)", "1 of 4 matches has FM's team stats"), (perGame.Kind, perGame.Title, perGame.Source));
        Assert.Equal(("Possession", "60.0%", "40.0%", (double?)0.6), (perGame.Splits[0].Label, perGame.Splits[0].Us, perGame.Splits[0].Them, perGame.Splits[0].Share));
        Assert.Contains("3 matches without team stats are left out", perGame.Note);
    }

    [Fact]
    public void BothStatsViewsOpenWithTheSeasonsFigures()
    {
        foreach (var view in new[] { "analysis", "style" })
        {
            var tiles = Page("stats", view: view).Blocks.Single(b => b.Slot == "keytiles").Tiles;
            Assert.Equal(new[] { ("Record", "W2 D1 L1"), ("Goals", "6–4"), ("xG", "2.4"), ("Possession", "60.0%"), ("Clean sheets", "1") }, tiles.Select(t => (t.Label, t.Value)));
            Assert.Equal(new[] { "from 1 match", "from 1 match", "of 4" }, tiles.Skip(2).Select(t => t.Sub!));
        }
        // Every card says which matches it is built from — in its head or its title.
        Assert.All(Page("stats").Blocks.Where(b => b.Slot is "statmain" or "statside"), b => Assert.Contains("match", b.Title + b.Source));

        // No team stats: the figures they give are unknown, never 0, and the note stands where the bars would.
        var h = Sample();
        foreach (var m in h.Matches) { m.TeamStats = null; m.Goals = null; m.TheirGoals = null; }
        var style = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "style").Blocks;
        Assert.Equal(new[] { ("—", "not read yet"), ("—", "not read yet") }, style[0].Tiles.Skip(2).Take(2).Select(t => (t.Value, t.Sub!)));
        Assert.Equal(("note", "Playing style", "0 of 4 matches"), (style[1].Kind, style[1].Title, style[1].Source));
        Assert.Contains("No match this season has FM's team stats yet", style[1].Note);
        Assert.Equal(2, style.Count);
        var goals = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12").Blocks.Single(b => b.Title.StartsWith("When the goals come"));
        Assert.Equal("note", goals.Kind);

        // A number only one side has: a dash and no share. Both zero: shown, nothing to split.
        h.Matches[0].TeamStats = new TeamStatLines { Us = { ["xg"] = 1.5, ["offsides"] = 0 }, Them = { ["offsides"] = 0 } };
        var one = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "style").Blocks.Single(b => b.Kind == "split").Splits;
        Assert.Equal(new[] { ("xG", "1.50", "—", (double?)null), ("Offsides", "0.0", "0.0", null) }, one.Select(x => (x.Label, x.Us, x.Them, x.Share)));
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
        // The season still being played says so, and is marked; a finished one isn't.
        Assert.Equal(new[] { "2026/27 · so far", "2025/26" }, seasons.Select(r => r.Cells[0]));
        Assert.Equal(new[] { true, false }, seasons.Select(r => r.Us));
        Assert.Equal("1st", seasons[0].Cells[6]);
        Assert.Equal("Whole save · 2 seasons", p.Scope);
        Assert.All(p.Blocks, b => Assert.StartsWith("whole save", b.Source));
        // Each result names its opponent for the crest; each run opens exactly its matches, over the seasons.
        Assert.All(results, l => { Assert.StartsWith("match:", l.Open); Assert.Contains(l.SubClubs!.Single().Name, l.Sub); });
        foreach (var l in runs)
        {
            var run = Page("records", open: l.Open).Blocks.Single();
            Assert.Equal(("runlist", l.Value), (run.Kind, run.Matches.Count.ToString()));
            Assert.Equal(l.Sub, $"{run.Matches[0].Date} – {run.Matches[^1].Date}");
        }
    }

    /// <summary>What the save can't say yet is named with its reason: never an empty row or a made-up zero.</summary>
    [Fact]
    public void RecordsNameWhatIsMissing()
    {
        TrackerPage At(History h, string? today, string view) => TrackerBuilder.Build(h, Save, Club, null, "records", null, today, view);
        var h = new History { Saves = { new SaveInfo { Key = Save, Name = "Haifa", Club = Club, GameVersion = "FM27" } } };
        // Before the first match: one note; the Hall of Fame still opens.
        foreach (var view in new[] { "records", "compare", "trends", "career" })
        {
            var empty = At(h, "2026-09-12", view);
            Assert.Equal("note", empty.Blocks.Single().Kind);
            Assert.Equal("Whole save · no matches yet", empty.Scope);
        }
        Assert.Equal(new[] { "recordadd", "recordwide" }, At(h, "2026-09-12", "hof").Blocks.Select(b => b.Slot));
        Assert.Equal("The club · every save", At(h, "2026-09-12", "hof").Scope);

        // One goalless draw: no win, no defeat, no goal, no players, no table.
        h.Matches.Add(new StoredMatch { Id = "a", SaveKey = Save, Club = Club, Opponent = "Hapoel Haifa", Venue = "home", Date = "2026-08-20" });
        var p = At(h, "2026-09-12", "records");
        var results = p.Blocks.Single(b => b.Title == "Results");
        Assert.Equal("note", results.Kind);
        Assert.Contains("no biggest win", results.Note);
        var runs = p.Blocks.Single(b => b.Title == "Runs");
        Assert.Equal(new[] { "Unbeaten run", "Clean sheets in a row", "Games without a win" }, runs.Lines.Select(l => l.Text));
        Assert.Contains("a win, a match we scored in", runs.Note);
        Assert.All(p.Blocks.Where(b => b.Slot == "recordlist"), b => Assert.Equal("note", b.Kind));
        Assert.Contains("A dash under League", p.Blocks.Single(b => b.Title == "Season by season").Note);
        Assert.DoesNotContain(p.Blocks.SelectMany(b => b.Lines), l => l.Value is "0" or "0-0");
        Assert.Contains("nothing to compare", At(h, "2026-09-12", "compare").Blocks.Single().Note);
        var career = At(h, "2026-09-12", "career");
        Assert.Equal(("—", "no table or cup read yet"), (career.Blocks[0].Tiles[3].Value, career.Blocks[0].Tiles[3].Sub));
        Assert.Equal("note", career.Blocks.Single(b => b.Title == "Trophies").Kind);
        // The numbers that need FM's stats say so; the ones from the score are there.
        var trends = At(h, "2026-09-12", "trends").Blocks;
        Assert.Equal(new[] { "Average possession", "xG per game", "Average player rating" }, trends.Where(b => b.Kind == "note").Select(b => b.Title));
        // A second, finished season with ratings only: the first is named as not shown.
        h.Matches.Add(new StoredMatch { Id = "b", SaveKey = Save, Club = Club, Opponent = "Celje", Venue = "away", GoalsFor = 1, Date = "2025-10-20", Players = { new StoredPlayer { Name = "Kani", Rating = 7.5, Goals = 1 } } });
        trends = At(h, "2026-09-12", "trends").Blocks;
        Assert.StartsWith("Not shown: 2026/27", trends.Single(b => b.Title == "Average player rating").Note);
        Assert.Equal(new[] { "2025/26", "2026/27 · so far" }, trends[0].Bars.Select(x => x.Label));
        var compare = At(h, "2026-09-12", "compare").Blocks.Single();
        Assert.Equal((null, "Kani", "Kani (1)"), (compare.Rows[0].Player, compare.Rows[1].Player!.Name, compare.Rows[1].Cells[8]));
        // A save other than the one being played has no game date: nothing is marked, the caption says why.
        Assert.DoesNotContain(At(h, null, "compare").Blocks.Single().Rows, r => r.Us);
        Assert.Contains("may have been left unfinished", At(h, null, "compare").Blocks.Single().Note);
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
        var stats = p.Blocks.Single(b => b.Kind == "teamstats").Cards[0];
        Assert.Equal((Club, "Hapoel Haifa"), (stats.Home, stats.Away));
        Assert.Contains(stats.Stats, x => (x.Label, x.Home, x.Away) == ("xG", "2.40", "0.30"));
        // An away match reads home side first.
        Assert.Equal("Beitar Jerusalem 1-1 Maccabi Haifa", Page(open: "match:m2").Title);
    }

    [Fact]
    public void TheReportHeaderIsHomeFirstByTheStoredVenue()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m2");                       // away, 1-1
        m.Stadium = "Teddy"; m.TeamStats = new TeamStatLines { Us = { ["possession"] = 55, ["shots"] = 9 }, Them = { ["possession"] = 45 } };
        var p = TrackerBuilder.Build(h, Save, Club, null, "matches", "match:m2", "2026-09-12");
        var head = p.Blocks[0];
        Assert.Equal("reporthead", head.Kind);
        Assert.Equal(("Beitar Jerusalem", "1 – 1", Club, (string?)null), (head.Cards[0].Home, head.Cards[0].Score, head.Cards[0].Away, head.Cards[0].Decided));
        Assert.Equal(new[] { "Ligat Ha'Al", "Thu 27 Aug", "Teddy" }, head.Cards[0].Meta);
        // The stats follow the same sides: ours are on the right when we played away; a number FM didn't give is a dash.
        var stats = p.Blocks.Single(b => b.Kind == "teamstats").Cards[0];
        Assert.Equal(("Beitar Jerusalem", Club), (stats.Home, stats.Away));
        Assert.Equal(new[] { ("Possession", "45%", "55%"), ("Shots", "—", "9") }, stats.Stats.Select(x => (x.Label, x.Home, x.Away)));
        Assert.Null(stats.Stats[1].HomeShare);
    }

    [Theory]
    [InlineData("away", true, 4, 3, "AET · Maccabi Haifa won 4–3 on penalties")]
    [InlineData("home", false, 2, 4, "Beitar Jerusalem won 4–2 on penalties")]
    [InlineData("away", false, 3, 3, "penalties 3–3")]                    // no winner known: the kicks as stored, nobody named
    [InlineData("away", false, 5, null, null)]
    [InlineData("home", true, null, null, "AET")]
    public void TheReportHeaderSaysHowALevelMatchWasSettledByClubName(string venue, bool extraTime, int? pensFor, int? pensAgainst, string? decided)
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m2");
        m.Venue = venue; m.ExtraTime = extraTime; m.PensFor = pensFor; m.PensAgainst = pensAgainst;
        var head = TrackerBuilder.Build(h, Save, Club, null, "matches", "match:m2", "2026-09-12").Blocks[0].Cards[0];
        Assert.Equal(("1 – 1", decided), (head.Score, head.Decided));
    }

    [Fact]
    public void TheReportKeepsEveryBlockInASection()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m1");
        m.Potm = "Kani"; m.PotmRating = 8.4; m.Attendance = 12345; m.OpponentManager = "R. Kozuch"; m.ManagerInferred = true; m.Weather = "Dry";
        var p = TrackerBuilder.Build(h, Save, Club, null, "matches", "match:m1", "2026-09-12");
        Assert.Null(p.Blocks[0].Group);                                   // the header is always there
        Assert.All(p.Blocks.Skip(1), b => Assert.NotNull(b.Group));
        Assert.Equal(new[] { "overview", "players", "facts", "edit" }, p.Blocks.Skip(1).Select(b => b.Group!).Distinct().OrderBy(g => System.Array.IndexOf(new[] { "overview", "players", "advanced", "facts", "edit" }, g)));
        Assert.Equal(new[] { "lines", "teamstats", "reportstrip" }, p.Blocks.Where(b => b.Group == "overview").Select(b => b.Kind));
        var strip = p.Blocks.Single(b => b.Kind == "reportstrip").Cards[0];
        Assert.Equal(("Player of the match", "Kani", "8.40", "player:Kani"), (strip.StarLabel, strip.Star!.Name, strip.Star.Detail, strip.Star.Open));
        Assert.Equal(new[] { "12,345 attendance", "Opposing manager R. Kozuch (from the other meetings this season)" }, strip.Meta);
        // Every fact, the inferred label included, is still whole under Match facts; the players still open.
        var facts = p.Blocks.Single(b => b.Group == "facts").Lines;
        Assert.Equal(new[] { "Player of the match", "Their manager", "Attendance", "Weather" }, facts.Select(l => l.Text));
        Assert.Equal("from the other meetings this season", facts[1].Sub);
        Assert.All(p.Blocks.Single(b => b.Group == "players").Rows, r => Assert.StartsWith("player:", r.Open));
        var edit = p.Blocks.Single(b => b.Group == "edit");
        Assert.Equal(new[] { "match.save:m1", "match.delete:m1" }, edit.Actions.Select(a => a.Action));
    }

    [Fact]
    public void ASparseReportHasNoEmptySections()
    {
        var h = Sample();
        var m = h.Matches.First(x => x.Id == "m4");
        m.Players.Clear(); m.Competition = null; m.Stadium = null;
        var p = TrackerBuilder.Build(h, Save, Club, null, "matches", "match:m4", "2026-09-12");
        Assert.Equal(new[] { "reporthead", "edit" }, p.Blocks.Select(b => b.Kind));
        Assert.Equal(new[] { "Thu 10 Sep" }, p.Blocks[0].Cards[0].Meta);
    }

    [Fact]
    public void APlayersPageSaysWhatEachPartIs()
    {
        // The window lays the page out by these: his numbers are the whole save's, each part is named.
        var kani = Page(open: "player:Kani");
        var tiles = kani.Blocks.Single(b => b.Slot == "performance");
        Assert.Equal(("tiles", "Whole save · recorded matches"), (tiles.Kind, tiles.Source));
        Assert.Equal("By season", kani.Blocks.Single(b => b.Slot == "seasons").Title);
        Assert.Equal("Last matches", kani.Blocks.Single(b => b.Slot == "last").Title);
        Assert.Equal("edit", kani.Blocks.Single(b => b.Slot == "edit").Kind);
        Assert.DoesNotContain(kani.Blocks, b => b.Slot == null);
        // Nobody by that name played: an honest note, no numbers, the form still there.
        var none = Page(open: "player:Nobody Atall");
        Assert.Equal("He hasn't played a recorded match in this save yet.", none.Blocks.Single(b => b.Slot == "nomatches").Note);
        Assert.DoesNotContain(none.Blocks, b => b.Kind == "tiles" || b.Slot == "seasons" || b.Slot == "last");
        Assert.Contains(none.Blocks, b => b.Slot == "edit");
    }

    [Fact]
    public void APlayerAndAClubOpen()
    {
        var kani = Page(open: "player:Kani");
        Assert.Equal(new[] { "5", "7", "1" }, kani.Blocks[0].Tiles.Take(3).Select(t => t.Value));
        Assert.Equal(new[] { "2026/27", "2025/26" }, kani.Blocks.Single(b => b.Title == "By season").Rows.Select(r => r.Cells[0]));
        var celtic = Page(open: "club:Celtic");
        Assert.Equal("1 meeting in this save", celtic.Subtitle);
        Assert.Equal(("Høgh", "2"), (celtic.Blocks.Single(b => b.Title == "Their scorers against us").Lines[0].Text, celtic.Blocks.Single(b => b.Title == "Their scorers against us").Lines[0].Value));
    }

    [Fact]
    public void AnotherSeasonAndAnEmptySave()
    {
        var last = Page("matches", season: "2025/26");
        Assert.Single(last.Blocks.Single().Matches);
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

    /// <summary>A second save (FM26) where Kani — the same FM id — played too, plus a player of its own.</summary>
    private static History TwoSaves()
    {
        var h = Sample();
        h.Saves.Add(new SaveInfo { Key = "old-save", Name = "First go", GameVersion = "FM26", Club = Club });
        var a = M("o1", "2025-09-01", "Hapoel Haifa", 4, 0, "home", "Ligat Ha'Al", P("Kani", 1, g: 2, rating: 8.0), P("Pierrot", 7, g: 2, rating: 8.2));
        var b = M("o2", "2025-09-08", "Maccabi Tel-Aviv", 0, 1, "away", "Ligat Ha'Al", P("Kani", 1, rating: 6.0), P("Pierrot", 7, rating: 6.1));
        a.SaveKey = b.SaveKey = "old-save";
        h.Matches.Add(a); h.Matches.Add(b);
        h.Players.Add(new PlayerProfile { Name = "Kani", FmId = 1, Nation = "Israel" });
        h.Players.Add(new PlayerProfile { Name = "Pierrot", FmId = 7, Nation = "Haiti", SecondNation = "Israel" });
        return h;
    }

    private static TrackerPage All(string view, string? open = null) =>
        TrackerBuilder.Build(TwoSaves(), Save, Club, null, "allsaves", open, "2026-09-12", view);

    [Fact]
    public void CareerAddsUpEverySave()
    {
        var p = All("universe");
        var tiles = p.Blocks.First(b => b.Kind == "tiles").Tiles;
        Assert.Equal(new[] { "7", "57%", "3", "1" }, tiles.Where(t => t.Label != "Trophies").Select(t => t.Value));   // matches, win rate, seasons, clubs
        Assert.Equal(("15–5 goals", "W4 D1 L2"), (tiles[0].Sub, tiles[1].Sub));
        Assert.Equal("Every save · 2 saves", p.Scope);
        Assert.All(p.Blocks.Where(b => b.Kind != "tiles"), b => Assert.False(string.IsNullOrEmpty(b.Source)));   // each card names its scope
        var saves = p.Blocks.Single(b => b.Title == "Your saves").Lines;
        Assert.Equal(new[] { "Maccabi Rebuild", "First go" }, saves.Select(l => l.Text));
        var top = p.Blocks.Single(b => b.Title.StartsWith("Top scorers")).Lines[0];
        Assert.Equal(("Kani", "9", "allplayer:Kani"), (top.Text, top.Value, top.Open));   // 7 in one save + 2 in the other
        Assert.EndsWith("in 2 saves", top.Sub);
        Assert.Equal("+5", p.Blocks.Single(b => b.Title == "Biggest wins").Lines[0].Value);
    }

    [Fact]
    public void AllSavesMarksThePlayingAndTheClosedSave()
    {
        var h = TwoSaves();
        var old = h.Saves.Single(s => s.Key == "old-save");
        old.Closed = true; old.ClosedOn = "2026-06-03";
        h.Saves.Add(new SaveInfo { Key = "idle", Name = "Not started", GameVersion = "FM27", Club = "FC Ashdod" });
        // The closed save is the one on screen; the other is still the one marked as being played.
        var p = TrackerScope.Page(h, new TrackerQuery { GameVersion = "FM27", Club = Club, PlayingKey = Save, SaveKey = "old-save", Today = "2026-09-12", Tab = "allsaves" });
        var card = p.Blocks.Single(b => b.Title == "Your saves");
        Assert.Equal(new[] { ("Maccabi Rebuild", "now playing"), ("First go", "closed") }, card.Lines.Select(l => (l.Text, l.Badge!)));
        Assert.EndsWith("closed 3 Jun 26", card.Lines[1].Sub);
        Assert.Contains("1 save with no match yet isn't listed.", card.Note);
        Assert.Equal("Every save · 2 saves", p.Scope);
        Assert.Equal(7.ToString(), p.Blocks.First(b => b.Kind == "tiles").Tiles[0].Value);   // the closed save still counts
    }

    [Fact]
    public void AllSavesTrophiesLeaveOutTheSeasonBeingPlayed()
    {
        StoredTable First(string save, string season) => new() { SaveKey = save, Season = season, Competition = "Ligat Ha'Al", Played = 5, Rows = { new TableRowDto { Position = 1, Team = Club, Played = 5, Points = 15 } } };
        Tile Trophies(History h, string shown) => TrackerScope.Page(h, new TrackerQuery { GameVersion = "FM27", Club = Club, PlayingKey = Save, SaveKey = shown, Today = "2026-09-12", Tab = "allsaves" })
            .Blocks.First(b => b.Kind == "tiles").Tiles.Single(t => t.Label == "Trophies");
        var h = TwoSaves();
        h.Tables.Clear(); h.Brackets.Clear();
        Assert.Equal(("—", "no table or cup read yet"), (Trophies(h, Save).Value, Trophies(h, Save).Sub));
        h.Tables.Add(First("old-save", "2025/26"));
        Assert.Equal(("1", "1 league · 0 cups · not known in 1 save"), (Trophies(h, Save).Value, Trophies(h, Save).Sub));
        h.Tables.Add(First(Save, "2026/27"));   // top so far — not won, whichever save is on screen
        Assert.Equal("1", Trophies(h, Save).Value);
        Assert.Equal("1", Trophies(h, "old-save").Value);
    }

    [Fact]
    public void AllSavesWithNoMatchKeepsItsNote()
    {
        foreach (var view in new[] { "universe", "players", "nations" })
        {
            var b = TrackerBuilder.Build(new History { Saves = { new SaveInfo { Key = Save, Club = Club } } }, Save, Club, null, "allsaves", null, "2026-09-12", view).Blocks.Single();
            Assert.Equal(("note", "No matches in any save yet."), (b.Kind, b.Note));
        }
    }

    [Fact]
    public void AnAllSavesSearchWithNoResultSaysSo()
    {
        var p = All("players", "careerplayers:zidane");
        Assert.Equal("Nobody called \"zidane\" played in any save.", p.Blocks.Single(b => b.Kind == "note").Note);
        Assert.Equal("zidane", p.Blocks.Single(b => b.Kind == "edit").Fields.Single().Value);
        Assert.Contains("Most assists — every save", All("players").Blocks.Select(b => b.Title));
    }

    [Fact]
    public void APlayerIsShownAcrossSaves()
    {
        var p = All("players", "allplayer:Kani");
        Assert.Equal("Kani", p.Title);
        Assert.Equal(new[] { "7", "9" }, p.Blocks.First(b => b.Kind == "tiles").Tiles.Take(2).Select(t => t.Value));
        var each = p.Blocks.Single(b => b.Title == "In each save").Lines;
        Assert.Equal(new[] { "Maccabi Rebuild", "First go" }, each.Select(l => l.Text));
        Assert.StartsWith("2 apps · 2 G", each[1].Value);
    }

    [Fact]
    public void SearchingOpensThePlayersFound()
    {
        var r = TrackerActions.Run(TwoSaves(), Save, Club, "career.search:", new Dictionary<string, string> { ["q"] = " pier " });
        Assert.Equal("careerplayers:pier", r.Open);
        Assert.False(r.Changed);
        var found = All("players", r.Open).Blocks.Single(b => b.Kind == "lines").Lines;
        Assert.Equal(new[] { "Pierrot" }, found.Select(l => l.Text));
        Assert.Null(TrackerActions.Run(TwoSaves(), Save, Club, "career.search:", new Dictionary<string, string>()).Open);
    }

    [Fact]
    public void NationsCountEachPlayerOnce()
    {
        var p = All("nations");
        var tiles = p.Blocks.First(b => b.Kind == "tiles").Tiles;
        // Kani, Lavi, Glazer, Sub Guy, Pierrot + the reserve keeper from the squad read; two have a country.
        Assert.Equal(new[] { "6", "2", "4" }, tiles.Select(t => t.Value));
        // The map: Israel once for Kani and once for Pierrot's second passport; Haiti once.
        WorldMap.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "worldmap.json")));
        var dots = All("nations").Blocks.Single(b => b.Kind == "map").Dots;
        Assert.Equal(new[] { ("Israel", "2", "nation:Israel"), ("Haiti", "1", "nation:Haiti") }, dots.Select(d => (d.Label, d.Value, d.Open!)));
        Assert.Equal((0.42, "IL", 0.28, "HT"), (dots[0].Shade, dots[0].Iso, dots[1].Shade, dots[1].Iso));   // painted, stronger with 2
        Assert.InRange(dots[0].X, dots[0].Box.X, dots[0].Box.X + dots[0].Box.W);   // the number sits inside the country's picture
        Assert.InRange(dots[0].X, 0.58, 0.61);   // the eastern Mediterranean
        Assert.True(dots[1].X < 0.35 && dots[1].Y > dots[0].Y - 0.1);   // the Caribbean, west of it
        var israel = All("nations", "nation:Israel");
        Assert.Equal("Kani", israel.Blocks.First(b => b.Kind == "lines").Lines.Single().Text);
        Assert.Equal("Pierrot", israel.Blocks.Single(b => b.Title.StartsWith("Second passport")).Lines.Single().Text);
    }

    [Fact]
    public void AgeIsCountedOnTheGameDateElseTheSavesLastMatch()
    {
        var h = Sample();
        h.Players.Add(new PlayerProfile { Name = "Kani", FmId = 1, BirthDate = "2000-09-11", Nation = "England" });
        string Born(string? today) => TrackerBuilder.Build(h, Save, Club, null, "squad", "player:Kani", today, null)
            .Blocks.SelectMany(b => b.Lines).Single(l => l.Text == "Born").Value!;
        Assert.Equal("11 Sep 2000 · age 26", Born("2026-09-12"));
        Assert.Equal("11 Sep 2000 · age 25", Born(null));   // another save's page: its last match, 10 Sep 2026
    }

    [Fact]
    public void APlayerOpenedByHisSquadNameGetsTheMatchesStoredUnderHisSurname()
    {
        var h = Sample();
        // FM27's report names him "Glazer" (and those rows carry no FM id); the squad list "Omri Glazer".
        foreach (var p in h.Matches.SelectMany(m => m.Players).Where(p => p.Name == "Glazer")) p.FmId = null;
        h.Squads[0].Players.Add(new StoredSquadPlayer { FmId = 3, Name = "Omri Glazer", Shirt = 1 });
        var page = TrackerBuilder.Build(h, Save, Club, null, "squad", "player:Omri Glazer", "2026-09-12", null);
        Assert.Equal("2", page.Blocks.First(b => b.Kind == "tiles").Tiles[0].Value);   // m1 + m2
        Assert.DoesNotContain(page.Blocks, b => b.Title == "No matches");
        // …and the Squad tab doesn't list him again as someone who hasn't played.
        var squadTab = TrackerBuilder.Build(h, Save, Club, null, "squad", null, "2026-09-12", null);
        Assert.DoesNotContain(squadTab.Blocks.Where(x => x.Title == "Not played yet").SelectMany(x => x.Lines), l => l.Text == "Omri Glazer");
        // Two squad players sharing the surname: the rows are nobody's by name alone.
        h.Squads[0].Players.Add(new StoredSquadPlayer { FmId = 77, Name = "Dan Glazer", Shirt = 30 });
        var unsure = TrackerBuilder.Build(h, Save, Club, null, "squad", "player:Omri Glazer", "2026-09-12", null);
        Assert.Contains(unsure.Blocks, b => b.Title == "No matches");
    }

    [Fact]
    public void OpenedPagesCarryTheClubBehindEveryClubName()
    {
        var h = Sample();
        h.Squads[0].Players.Add(new StoredSquadPlayer { FmId = 2, Name = "Dor Lavi", Shirt = 8 });
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "in", Date = "2026-07-02", Name = "Dor Lavi", Club = "Hapoel Tel-Aviv", FeeText = "€500K", Type = "Bought" });
        foreach (var m in h.Matches) { m.OpponentManager = "R. Levy"; m.TheirGoals = new() { new StoredTheirGoal { Scorer = "Them", Minute = 5 } }; }
        TrackerPage Open(string open) => TrackerBuilder.Build(h, Save, Club, null, "squad", open, "2026-09-12", null);

        var player = Open("player:Lavi");
        var last = player.Blocks.Single(b => b.Slot == "last").Lines;
        Assert.NotEmpty(last);
        Assert.All(last, l => Assert.StartsWith(Assert.Single(l.Clubs!).Name + " (", l.Text));
        Assert.Equal("Hapoel Tel-Aviv", player.Blocks.Single(b => b.Slot == "about").Lines.Single(l => l.Text == "Signed from").ValueClub);
        Assert.Equal("Hapoel Tel-Aviv", Assert.Single(player.Blocks.Single(b => b.Slot == "transfers").Lines.Single().Clubs!).Name);

        var mine = h.Matches.Where(m => m.SaveKey == Save).ToList();
        var theirs = Open("match:" + mine[0].Id).Blocks.Single(b => b.Title == "Key moments").Lines.Single(l => l.Text.EndsWith("Them"));
        Assert.Equal(mine[0].Opponent, Assert.Single(theirs.SubClubs!).Name);
        Assert.True(theirs.Player!.NotOurs);

        // A manager's clubs stand beside their crests, not in one line of text; his own club heads his page.
        var manager = Open("manager:R. Levy");
        Assert.Equal($"{mine.Count} meetings", manager.Subtitle);
        Assert.All(manager.Blocks.Single(b => b.Title == "Meetings").Lines, l => Assert.StartsWith(Assert.Single(l.Clubs!).Name + " (", l.Text));
        Assert.Equal(mine.Select(m => m.Opponent).ToHashSet(), manager.SubClubs!.Select(x => x.Name).ToHashSet());
        Assert.Equal(mine.OrderBy(m => m.Date, StringComparer.Ordinal).Last().Opponent, manager.HeadClub);
        Assert.Equal(h.Saves.Single(s => s.Key == Save).Club, Open("save:" + Save).HeadClub);
    }

    /// <summary>The pages opened from a row are cards too: every block has its place, and a card says what it counts.</summary>
    [Fact]
    public void OpenedPagesAreCardsThatSayWhatTheyCount()
    {
        var h = Sample();
        foreach (var m in h.Matches) { m.OpponentManager = "R. Levy"; m.Stadium = "Sammy Ofer"; m.Attendance = 30000; }
        // A scorer of theirs with the name of one of our players is not our player.
        h.Players.Add(new PlayerProfile { Name = "Kani", FmId = 1, Nation = "Brazil" });
        h.Matches[0].TheirScorers.Add("Kani");
        h.HallOfFame.Add(new HofEntry { Id = "h1", Club = Club, Category = "Legends", Player = "Kani", Value = "2023–2027", Shirt = 10 });
        foreach (var open in new[] { "manager:R. Levy", "stadium:Sammy Ofer", "club:" + h.Matches[0].Opponent, "save:" + Save, "hof:new", "hof:h1", "manager:Nobody", "stadium:Nowhere", "club:Real Nowhere", "save:gone" })
        {
            var page = TrackerBuilder.Build(h, Save, Club, null, "stats", open, "2026-09-12");
            Assert.NotEmpty(page.Blocks);
            Assert.All(page.Blocks, b => { Assert.StartsWith("open", b.Slot); Assert.False(string.IsNullOrEmpty(b.Source), open + " / " + b.Title); });
        }
        var theirs = TrackerBuilder.Build(h, Save, Club, null, "stats", "club:" + h.Matches[0].Opponent, "2026-09-12").Blocks.Single(b => b.Title == "Their scorers against us").Lines.Single(l => l.Text == "Kani").Player!;
        Assert.Equal((true, (string?)null), (theirs.NotOurs, theirs.Flag));
        // A Hall of Fame entry: the same fields and buttons, the man it names beside his flag.
        var entry = TrackerBuilder.Build(h, Save, Club, null, "records", "hof:h1", "2026-09-12");
        Flags.Apply(entry, h, Save);
        Assert.Equal(("Kani", "Brazil"), (entry.HeadPlayer!.Name, entry.HeadPlayer.Flag));
        var form = Assert.Single(entry.Blocks);
        Assert.Equal(new[] { ("category", "Legends"), ("player", "Kani"), ("value", "2023–2027"), ("detail", ""), ("shirt", "10") }, form.Fields.Select(f => (f.Key, f.Value)));
        Assert.Equal(new[] { "hof.save:h1", "hof.delete:h1" }, form.Actions.Select(a => a.Action));
        // What the save's line under its name used to say stands in its facts.
        var s = h.Saves.Single(x => x.Key == Save);
        s.Closed = true; s.ClosedOn = "2027-06-03";
        var about = TrackerBuilder.Build(h, Save, Club, null, "data", "save:" + Save, "2026-09-12").Blocks.Single(b => b.Slot == "openabout").Lines;
        Assert.Equal(h.Matches.Count(m => m.SaveKey == Save).ToString(), about.Single(l => l.Text == "Matches").Value);
        Assert.Equal(s.Club, about.Single(l => l.Text == "Club").ValueClub);
        Assert.Equal("Closed Thu 3 Jun 2027", about.Single(l => l.Text == "State").Value);
    }

    [Fact]
    public void TransferTotalsAreInEurosAndAddUpToTheRows()
    {
        var h = Sample();
        void Move(string dir, string name, double? fee, string? text, bool loan = false) =>
            h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = dir, Name = name, Club = "Ashdod", Fee = fee, FeeText = text, Loan = loan });
        // FM holds £ (5,168,214); the rows show €, and so do the totals, whatever the rate is set to.
        Move("in", "One", 5168214, "€6M"); Move("in", "Two", 429516, "€500K"); Move("in", "Three", 0, null); Move("in", "Four", 900000, "€1M", loan: true);
        Move("out", "Five", 2000000, "€2.3M"); Move("out", "Six", 750, null);
        string[] Money() => TrackerBuilder.Build(h, Save, Club, "2026/27", "squad", null, "2026-09-12", "transfers")
            .Blocks.First(b => b.Slot == "secondtiles").Tiles.Skip(2).Select(t => t.Value).ToArray();
        Assert.Equal(new[] { "€6.5M", "€2.3M", "−€4.2M" }, Money());
        h.Transfers.RemoveAll(t => t.Direction == "in" && !t.Loan);
        h.Transfers.RemoveAll(t => t.Direction == "out");
        Assert.Equal(new[] { "€0", "€0", "€0" }, Money());
        // A row with no stored text is written in euros too.
        Move("in", "Seven", 257710, null);
        Squads.FeeRate = 1.1641;
        try
        {
            Assert.Equal(new[] { "€300K", "€0", "−€300K" }, Money());
            Assert.Contains(TrackerBuilder.Build(h, Save, Club, "2026/27", "squad", null, "2026-09-12", "transfers").Blocks.SelectMany(b => b.Lines), l => l.Text == "Seven" && l.Value == "€300K");
        }
        finally { Squads.FeeRate = 1; }
    }

    [Fact]
    public void APlayersPageShowsHowHeCame()
    {
        var h = Sample();
        h.Squads[0].Players.Add(new StoredSquadPlayer { FmId = 2, Name = "Dor Lavi", Shirt = 8 });
        // Transfer History names him as the squad does; his match rows say "Lavi".
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "in", Date = "2026-07-02", Name = "Dor Lavi", Club = "Hapoel Tel-Aviv", Fee = 429516, FeeText = "€500K", Type = "Bought" });
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "in", Date = "2026-07-05", Name = "Someone Else", Club = "Ashdod", Type = "Free" });
        foreach (var open in new[] { "player:Lavi", "player:Dor Lavi" })
        {
            var page = TrackerBuilder.Build(h, Save, Club, null, "squad", open, "2026-09-12", null);
            var signed = page.Blocks.Single(b => b.Title == "About him").Lines.Single(l => l.Text == "Signed from");
            Assert.Equal("Hapoel Tel-Aviv · €500K · 2026/27", signed.Value);
            var move = page.Blocks.Single(b => b.Title == "Transfers").Lines.Single();
            Assert.Equal(("Bought — from Hapoel Tel-Aviv", "€500K", "club:Hapoel Tel-Aviv"), (move.Text, move.Value, move.Open));
        }
        // Nobody's moves leak onto another page.
        Assert.DoesNotContain(TrackerBuilder.Build(h, Save, Club, null, "squad", "player:Kani", "2026-09-12", null).Blocks, b => b.Title == "Transfers");
    }

    [Fact]
    public void APlayerLoanedStraightOutStillHasHisFace()
    {
        var h = Sample();
        // Out on loan this season: FM's squad list still shows him, and that read is where his id comes from.
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "out", Date = "2026-08-01", Name = "Gilad Litman", Club = "Hapoel Acre", Loan = true, Type = "Loan Out" });
        var squad = new Squad { Players = { new SquadPlayer { FmId = 555, Name = "Gilad Litman" }, new SquadPlayer { FmId = 1, Name = "Kani", ShirtNumber = 9 } } };
        Squads.ApplySquad(h, Save, Club, squad, "2026-09-12");
        Assert.DoesNotContain(h.Squads[0].Players, p => p.Name == "Gilad Litman");   // not in the squad…
        Assert.Equal(555, FaceIds.Of(h, Save, "Gilad Litman"));                       // …but his face is found
        Squads.ApplySquad(h, Save, Club, squad, "2026-09-13");
        Assert.Single(h.Squads[0].Former, f => f.FmId == 555);                        // once
        // A player known only from his FM profile is found too.
        h.Players.Add(new PlayerProfile { Name = "Ondrej Duda", FmId = 777 });
        Assert.Equal(777, FaceIds.Of(h, Save, "Ondrej Duda"));
    }

    [Fact]
    public void TheTabCountsMatchesMissingData()
    {
        var h = Sample();
        // This season's four matches: none has minutes for all… m1 alone has team stats.
        Assert.Equal(4, Coverage.OpenCount(h, Save));
        Assert.Equal(0, Coverage.OpenCount(h, "no-such-save"));
        Assert.Equal(0, Coverage.OpenCount(h, null));
    }

    [Fact]
    public void PlayerRowsGetTheirFlag()
    {
        WorldMap.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "worldmap.json")));
        var h = Sample();
        h.Players.Add(new PlayerProfile { Name = "Kani", FmId = 1, Nation = "England" });
        var page = TrackerBuilder.Build(h, Save, Club, null, "squad", null, "2026-09-12", null);
        Flags.Apply(page, h, Save);
        var rows = page.Blocks.SelectMany(b => b.Lines.Select(l => (l.Open, l.Flag)).Concat(b.Rows.Select(r => (r.Open, r.Flag))))
            .Where(l => l.Open != null && l.Open.StartsWith("player:")).ToList();
        Assert.All(rows, l => Assert.Equal(l.Open == "player:Kani" ? "England" : null, l.Flag));
        Assert.Contains(rows, l => l.Flag == "England");
        Assert.Equal("GB-ENG", WorldMap.FlagIso("England"));   // its own flag, though it sits on the UK on the map
        Assert.Equal("GB", WorldMap.Iso("England"));
        Assert.True(File.Exists(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "flags", "GB-ENG.png")));
        // The bars of players too, and both players of a partnership — each looked up by his own name.
        var goals = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "goals");
        Flags.Apply(goals, h, Save);
        Assert.Equal("England", goals.Blocks[1].Bars.Single(b => b.Open == "player:Kani").Flag);
        var lineup = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "partnerships");
        Flags.Apply(lineup, h, Save);
        var pairs = lineup.Blocks.Single(b => b.Title == "Goal partnerships").Bars;
        Assert.All(pairs, b => Assert.Equal(b.Label, string.Join(" ", b.Players!.Select(p => p.Text))));
        Assert.All(pairs.SelectMany(b => b.Players!), p => Assert.Equal(p.Name == "Kani" ? "England" : null, p.Flag));
        Assert.Contains(pairs.SelectMany(b => b.Players!), p => p.Flag == "England");
        // Squad → By nation: the card is headed by the flag, and so is each name in it.
        var byNation = TrackerBuilder.Build(h, Save, Club, null, "squad", null, "2026-09-12", "nations");
        Flags.Apply(byNation, h, Save);
        var england = byNation.Blocks.Single(b => b.Flag == "England" && b.Lines.Count > 0);
        Assert.All(england.Lines, l => Assert.Equal("England", l.Flag));
    }

    [Fact]
    public void EveryTabHasItsSections()
    {
        foreach (var (tab, _) in Tabs.All)
            foreach (var (view, _) in Tabs.Views[tab])
            {
                var p = Page(tab, view: view);
                Assert.Equal(view, p.View);
                Assert.NotEmpty(p.Blocks);
            }
        Assert.Equal("overview", Page("home", view: "nonsense").View);
    }

    [Fact]
    public void MatchAnalysisReadsTheTimeline()
    {
        var p = Page("stats");
        var tiles = p.Blocks.First(b => b.Kind == "tiles").Tiles;
        Assert.Equal("4 matches · 1.75 points per game · 50% won", tiles[0].Sub);   // 7 pts from 4 games, 2 of 4 won
        var scores = p.Blocks.Single(b => b.Title == "Most common scores").Bars;
        Assert.Equal(4, scores.Count);
        var first = p.Blocks.Single(b => b.Title.StartsWith("First goal")).Lines;
        Assert.Equal("W1 D0 L0", first[0].Value);   // 3-0: every goal known, we scored first
        Assert.Equal("W0 D0 L1", first[1].Value);   // 0-2 Celtic
    }

    [Fact]
    public void PlayersGoalsAndForm()
    {
        var goals = Page("stats", view: "goals").Blocks.First(b => b.Kind == "table").Rows;
        Assert.Equal(("Kani", "4", "1", "1", "5"), (goals[0].Cells[0], goals[0].Cells[1], goals[0].Cells[2], goals[0].Cells[3], goals[0].Cells[4]));
        Assert.Equal("1.25", goals[0].Cells[6]);   // 5 G+A in 360 min
        var form = Page("stats", view: "form").Blocks.Single().Rows;
        Assert.Equal(new[] { "Kani", "Lavi" }, form.Select(r => r.Cells[0]));   // Glazer: rated in only 2 of the last 4
        Assert.Equal("8.4  7.1  6.2  7.8", form[0].Cells[1]);
        // The chips are the very ratings of that text, oldest first.
        Assert.All(form, r => Assert.Equal(r.Cells[1], string.Join("  ", r.Ratings!.Select(TrackerBuilder.F1))));
        Assert.All(goals, r => Assert.Null(r.Ratings));
    }

    /// <summary>Players · Goals / Form / Lineup are cards: the table (or the XI) beside the bars, each saying what it is built from.</summary>
    [Fact]
    public void PlayerSectionsAreCards()
    {
        var goals = Page("stats", view: "goals").Blocks;
        Assert.Equal(new[] { "statmain", "statside" }, goals.Select(b => b.Slot));
        Assert.Equal(new[] { "Player", "G", "Pen", "A", "G+A", "Min", "per 90" }, goals[0].Columns.Select(c => c.Title));
        Assert.EndsWith("4 matches", goals[0].Source);
        var scorers = goals[0].Rows.Count(r => r.Cells[1] != "0");
        Assert.StartsWith(scorers.ToString(), goals[1].Source);
        Assert.Equal(scorers, goals[1].Bars.Count);
        Assert.StartsWith("4 · ", goals[1].Bars[0].Value);
        Assert.All(goals[0].Rows, r => Assert.StartsWith("player:", r.Open));
        Assert.All(goals[1].Bars, b => Assert.StartsWith("player:", b.Open));

        var lineup = Page("stats", view: "partnerships").Blocks;
        Assert.Equal(new[] { "Goal partnerships", "Most used XI", "Minutes played" }, lineup.Select(b => b.Title));
        Assert.Equal("statmain", lineup[1].Slot);
        Assert.Equal("starts of 4 matches", lineup[1].Source);

        // Nobody scored, nobody rated: a note that says so, never a row of zeros.
        var h = new History { Saves = { new SaveInfo { Key = Save, Name = "Sample", GameVersion = "FM27", Club = Club } } };
        h.Matches.Add(new StoredMatch { Id = "x", SaveKey = Save, Club = Club, Date = "2026-08-01", Opponent = "Celtic", Competition = "Ligat Ha'Al", Players = { new StoredPlayer { Name = "Kani", FmId = 9, Rating = 7.1 } } });
        foreach (var view in new[] { "goals", "form", "partnerships" })
        {
            var note = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", view).Blocks.Single();
            Assert.Equal(("note", "statmain", "1 match"), (note.Kind, note.Slot, note.Source));
            Assert.NotEqual("", note.Note);
        }
    }

    [Fact]
    public void LeagueAndProjections()
    {
        var league = Page("stats", view: "league");
        Assert.Equal("1st", league.Blocks[0].Tiles[0].Value);
        Assert.Equal("+1", league.Blocks[0].Tiles[2].Value);   // 7 vs 6
        // A 14-club league: 26 games; 7 pts from 3 games → 7 + 7/3 × 23 ≈ 61.
        var h = Sample();
        var t = h.Tables.Single();
        for (var i = 3; i <= 14; i++) t.Rows.Add(new TableRowDto { Position = i, Team = "Club " + i, Played = 3, Points = 3 });
        var proj = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "projections");
        Assert.Equal("1st", proj.Blocks[0].Tiles[0].Value);
        Assert.Equal(("61", "over 26 games"), (proj.Blocks[0].Tiles[1].Value, proj.Blocks[0].Tiles[1].Sub));
        Assert.True(proj.Blocks[1].Rows[0].Us);
        Assert.Contains("play-off splits aren't modelled", proj.Blocks[1].Title);

        // Everything read from the table says so; the clubs around us carry their gap and their crest, ours is marked.
        Assert.All(league.Blocks.Where(b => b.Slot != "keytiles"), b => Assert.StartsWith("league table", b.Source));
        var around = league.Blocks.Single(b => b.Title == "Around us").Lines;
        Assert.Equal(("1st · our row", "7 pts", true), (around[0].Sub, around[0].Value, around[0].Us));
        Assert.Equal(("2nd · below us", "−1 pt", "pos"), (around[1].Sub, around[1].Value, around[1].Tone));
        Assert.All(around, l => Assert.Equal(l.Text, l.Clubs!.Single().Name));
        // Read once: no one-bar path, a note saying what is missing.
        Assert.Equal("note", league.Blocks.Single(b => b.Title == "Our position through the season").Kind);
        // All 26 games played: the table is final, nothing is projected.
        foreach (var r in t.Rows) r.Played = 26;
        t.Played = 26;
        var over = TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", "projections");
        Assert.Equal(new[] { "note", "table" }, over.Blocks.Select(b => b.Kind));
        Assert.Contains("season is over", over.Blocks[0].Note);
        // No table: a note, never zeros.
        h.Tables.Clear();
        foreach (var view in new[] { "league", "projections" })
            Assert.Equal(("note", "not read"), TrackerBuilder.Build(h, Save, Club, null, "stats", null, "2026-09-12", view).Blocks.Select(b => (b.Kind, b.Source)).Single());
    }

    [Fact]
    public void StreaksPartnershipsRivals()
    {
        var streaks = Page("stats", view: "streaks");
        Assert.Equal("1", streaks.Blocks.Single(b => b.Title == "Going now").Lines.Single(l => l.Text == "Wins").Value);
        var pairs = Page("stats", view: "partnerships").Blocks.First(b => b.Kind == "bars").Bars;
        Assert.Equal("Lavi → Kani", pairs.Single().Label);
        var rivals = Page("stats", view: "rivals").Blocks.First().Rows;
        Assert.Equal(("Hapoel Haifa", "2", "3 · W3 D0 L0"), (rivals[0].Cells[0], rivals[0].Cells[1], rivals[0].Cells[6]));
        // A hat-trick opens its match, and still names the scorer and the club for their pictures.
        foreach (var hat in streaks.Blocks.Where(b => b.Title == "Hat-tricks").SelectMany(b => b.Lines))
        {
            Assert.StartsWith("match:", hat.Open);
            Assert.Equal(hat.Text, hat.Player!.Name);
            Assert.Contains(hat.SubClubs!.Single().Name, hat.Sub);
        }
    }

    /// <summary>Every run row opens exactly the matches its number counts, oldest first — also a run of one, a long one, and with undated matches about.</summary>
    [Fact]
    public void ARunOpensItsMatches()
    {
        var rnd = new Random(11);
        for (var n = 1; n <= 40; n += 3)
        {
            var h = new History { Saves = { new SaveInfo { Key = Save, Name = "Haifa", Club = Club, GameVersion = "FM27" } } };
            for (var i = 0; i < n; i++)
                h.Matches.Add(new StoredMatch
                {
                    Id = "r" + i, SaveKey = Save, Club = Club, Opponent = "Club " + i % 7, Venue = i % 2 == 0 ? "home" : "away", Competition = "Ligat Ha'Al",
                    // The last batch is one unbroken unbeaten run.
                    GoalsFor = n == 40 ? 2 : rnd.Next(0, 4), GoalsAgainst = n == 40 ? 1 : rnd.Next(0, 3),
                    Date = i % 9 == 8 ? null : new DateTime(2026, 7, 10).AddDays(i * 5).ToString("yyyy-MM-dd"),
                });
            TrackerPage At(string? open) => TrackerBuilder.Build(h, Save, Club, "2026/27", "stats", open, "2027-06-01", "streaks");
            var rows = At(null).Blocks.Where(b => b.Title is "Going now" or "Longest this season").SelectMany(b => b.Lines.Select(l => (b.Title, Line: l))).ToList();
            Assert.NotEmpty(rows);
            foreach (var (card, l) in rows)
            {
                var page = At(l.Open);
                Assert.True(page.Detail);
                var run = Assert.Single(page.Blocks);
                Assert.Equal(("runlist", l.Text, card), (run.Kind, run.Title, run.Source));
                Assert.Equal(l.Value, run.Matches.Count.ToString());
                var ms = run.Matches.Select(r => h.Matches.Single(m => "match:" + m.Id == r.Open)).ToList();
                // In a row: no dated match is skipped between the first and the last, and each keeps the run going.
                var dated = h.Matches.Where(m => m.Date != null).OrderBy(m => m.Date).ToList();
                Assert.Equal(dated.Skip(dated.IndexOf(ms[0])).Take(ms.Count), ms);
                Assert.All(ms, m => Assert.True(l.Text switch
                {
                    "Wins" => m.GoalsFor > m.GoalsAgainst, "Unbeaten" => m.GoalsFor >= m.GoalsAgainst, "Clean sheets" => m.GoalsAgainst == 0,
                    "Scoring" => m.GoalsFor > 0, "Without a win" => m.GoalsFor <= m.GoalsAgainst, _ => m.GoalsFor < m.GoalsAgainst,
                }));
                if (card == "Going now") Assert.Equal(dated[^1], ms[^1]);
                else Assert.Equal(l.Sub, $"{TrackerBuilder.ShortDate(ms[0].Date)} – {TrackerBuilder.ShortDate(ms[^1].Date)}");
            }
        }
        // A run that isn't there (any more): the section itself, not an empty page.
        Assert.False(Page("stats", open: "run:season/defeats/now", view: "streaks").Detail);
        Assert.False(Page("stats", open: "run:season/nonsense/longest", view: "streaks").Detail);
    }

    [Fact]
    public void ByMonthTransfersReview()
    {
        // Each month carries its own record and then its own matches, the oldest month first.
        var byMonth = Page("matches", view: "months").Blocks;
        var months = byMonth.Where(b => b.Kind == "month").ToList();
        Assert.Equal(new[] { "August 2026", "September 2026" }, months.Select(b => b.Title));
        Assert.StartsWith("2 matches · 1W 1D · ", months[0].Source);   // no "0L"
        Assert.Equal(Page("matches").Blocks.Single().Matches.Select(r => r.Id).Reverse(), months.SelectMany(b => b.Matches).Select(r => r.Id));
        Assert.All(months.SelectMany(b => b.Matches), r => Assert.Equal("match:" + r.Id, r.Open));
        Assert.Matches("^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [0-9]{1,2}$", months[0].Matches[0].Day);
        var scorer = byMonth.Single(b => b.Title == "Top scorer of the month").Lines[0];
        Assert.Equal(("Kani", "3 goals", "player:Kani"), (scorer.Text, scorer.Value, scorer.Open));
        Assert.StartsWith("August 2026", scorer.Sub);

        var h = Sample();
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "in", Name = "New Guy", Club = "Ajax", Fee = 2_500_000, Date = "2026-07-10" });
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Season = "2026/27", Direction = "out", Name = "Old Guy", Club = "Gent", Fee = 1_000_000 });
        var t = TrackerBuilder.Build(h, Save, Club, null, "squad", null, "2026-09-12", "transfers");
        Assert.Equal(new[] { "1", "1", "€2.5M", "€1M", "−€1.5M" }, t.Blocks[0].Tiles.Select(x => x.Value));
        var came = t.Blocks.Single(b => b.Title == "In").Lines[0];
        Assert.Equal(("from Ajax · 10 Jul 26", "Ajax"), (came.Sub, came.SubClubs!.Single().Name));
        Assert.Equal("to Gent", t.Blocks.Single(b => b.Title == "Out").Lines[0].Sub);

        var review = Page("home", view: "review");
        Assert.Equal("1st", review.Blocks[0].Tiles[2].Value);
        Assert.Equal("League now", review.Blocks[0].Tiles[2].Label);   // the season isn't over
        Assert.Contains(review.Blocks.Single(b => b.Title == "The season's players").Lines, l => l.Text == "Kani" && l.Sub == "Top scorer" && l.Value == "4 goals");
    }

    [Fact]
    public void EveryEmptyViewSaysWhyAndNeverDrawsAnEmptyBlock()
    {
        var bare = new History { Saves = { new SaveInfo { Key = Save, Name = "S", GameVersion = "FM27", Club = Club } } };
        // A season with nothing in it, beside one that has matches; and a match that carries nothing but its score.
        var season = Sample(); season.Matches.RemoveAll(m => m.Id != "old"); season.Tables.Clear(); season.Brackets.Clear();
        var score = Sample(); score.Matches.RemoveAll(m => m.Id != "m1"); score.Tables.Clear(); score.Squads.Clear();
        foreach (var m in score.Matches) { m.Players.Clear(); m.Goals = null; m.TheirGoals = null; m.TeamStats = null; m.OpponentManager = null; m.Stadium = null; }
        var undated = Sample(); foreach (var m in undated.Matches) { m.Season = "2026/27"; m.Date = null; }
        foreach (var h in new[] { bare, season, score, undated })
            foreach (var (tab, views) in Tabs.Views)
                foreach (var (view, _) in views)
                {
                    var p = TrackerBuilder.Build(h, Save, Club, "2026/27", tab, null, "2026-09-12", view);
                    Assert.NotEmpty(p.Blocks);
                    foreach (var b in p.Blocks)
                    {
                        var where = $"{tab}/{view}: {b.Title}";
                        switch (b.Kind)
                        {
                            case "note": Assert.True(b.Note.Trim().Length > 0 || b.Slot == "tree", where); break;
                            case "lines": Assert.True(b.Lines.Count > 0, where); break;
                            case "table": Assert.True(b.Rows.Count > 0, where); break;
                            case "bars": Assert.True(b.Bars.Count > 0, where); break;
                            case "tiles": Assert.True(b.Tiles.Count > 0, where); break;
                            case "month": case "matchlist": Assert.True(b.Matches.Count > 0, where); break;
                        }
                        Assert.Contains(b.State, new[] { null, "empty", "filter", "waiting", "failed" });
                        // A state offers only what the plugin itself does — an FM screen is named in words.
                        if (b.State == "empty") { Assert.Empty(b.Actions); Assert.Null(b.Open); }
                    }
                }
        string State(History h, string tab, string view) => TrackerBuilder.Build(h, Save, Club, "2026/27", tab, null, "2026-09-12", view).Blocks.First(b => b.State != null).State!;
        Assert.All(new[] { ("matches", "list"), ("matches", "months"), ("home", "review"), ("stats", "analysis"), ("squad", "transfers"), ("tables", "league") }, x => Assert.Equal("empty", State(season, x.Item1, x.Item2)));
        // The same cause in the same words on every view, each with what fills it.
        Assert.All(new[] { ("matches", "list"), ("matches", "months"), ("home", "review"), ("stats", "form") }, x =>
        {
            var b = TrackerBuilder.Build(season, Save, Club, "2026/27", x.Item1, null, "2026-09-12", x.Item2).Blocks.Single();
            Assert.Equal("No matches this season yet.", b.Note);
            Assert.Contains("final whistle", b.Fill);
        });
        // Matches with no date aren't "no matches": their months aren't known. One with a date: its month, and the rest counted.
        Assert.Contains("its month isn't known", TrackerBuilder.Build(undated, Save, Club, "2026/27", "matches", null, "2026-09-12", "months").Blocks.Single().Note);
        undated.Matches[0].Date = "2026-09-05";
        var one = TrackerBuilder.Build(undated, Save, Club, "2026/27", "matches", null, "2026-09-12", "months").Blocks.Single(b => b.Kind == "month");
        Assert.Single(one.Matches);
        Assert.Contains($"{undated.Matches.Count - 1} matches with no date aren't listed", one.Note);
        // A search that finds nobody is a filter, not an empty history.
        Assert.Equal("filter", Page("allsaves", open: "careerplayers:zidane").Blocks.Single(b => b.Kind == "note").State);
        // A page opened on nobody says so under its name.
        Assert.All(new[] { "manager:Nobody", "stadium:Nowhere", "club:Real Nowhere" }, open => Assert.Equal("empty", Page("stats", open: open).Blocks.Single(b => b.State != null).State));
    }

    [Fact]
    public void AchievementsCompareCareerAndOpenedPages()
    {
        var h = Sample();
        h.Brackets.Add(new StoredBracket { SaveKey = Save, Season = "2025/26", Competition = "State Cup", Ties = { new BracketTie { RoundKey = "final", HomeTeam = Club, AwayTeam = "Bnei Sakhnin", WinnerTeam = Club } } });
        var c = new Ctx { H = h, SaveKey = Save, Club = Club, All = TrackerBuilder.Chrono(h.Matches), Today = "2026-09-12" };
        var ach = TrackerBuilder.Achievements(c);
        Assert.Contains(ach, l => l.Text == "State Cup winners" && l.Sub == "2025/26");
        Assert.Contains(ach, l => l.Text == "Top of the Ligat Ha'Al" && l.Sub!.Contains("so far"));
        Assert.Contains(ach, l => l.Text == "Kani — 3 goals" && l.Value == "Hat-trick");
        Assert.Contains(ach, l => l.Text == "5-0 vs Hapoel Haifa");

        var compare = Page("records", view: "compare").Blocks.Single().Rows;
        Assert.Equal(("2026/27 · so far", "1.75"), (compare[0].Cells[0], compare[0].Cells[2]));
        var career = TrackerBuilder.Build(h, Save, Club, null, "records", null, "2026-09-12", "career");
        Assert.Equal("1", career.Blocks[0].Tiles[3].Value);   // the cup; the league is only "so far"

        h.Matches[0].OpponentManager = "R. Kozuch";
        h.Matches[3].OpponentManager = "R. Kozuch";
        h.Matches[0].Stadium = h.Matches[2].Stadium = "Sammy Ofer";
        h.Matches[0].Attendance = 30000;
        var manager = TrackerBuilder.Build(h, Save, Club, null, "stats", "manager:R. Kozuch", "2026-09-12");
        Assert.Equal(new[] { "2", "0", "0" }, manager.Blocks[0].Tiles.Take(3).Select(x => x.Value));
        var ground = TrackerBuilder.Build(h, Save, Club, null, "stats", "stadium:Sammy Ofer", "2026-09-12");
        Assert.Equal("2 matches in this save", ground.Subtitle);
        Assert.Equal("30,000", ground.Blocks.Single(b => b.Title == "Crowds").Lines[0].Value);
    }
}
