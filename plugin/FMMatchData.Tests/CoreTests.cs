using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

public class ClubKeyTests
{
    [Theory]
    [InlineData("Kiryat-Shmona", "Ironi Kiryat Shmona")]
    [InlineData("Hapoel Ironi Kiryat-Shmona", "Ironi Kiryat Shmona")]
    [InlineData("S.C. Ashdod", "FC Ashdod")]
    [InlineData("Hapoel Be'er-Sheva", "Hapoel Beer Sheva")]
    [InlineData("Maccabi Petach-Tikva", "Maccabi Petah Tikva")]
    [InlineData("Hapoel Tel-Aviv", "Hapoel Tel Aviv")]
    [InlineData("Bnei Reineh", "Maccabi Bnei Reineh")]
    [InlineData("Hapoel Ramat Gan Giv'atayim", "Hapoel Ramat Gan")]
    [InlineData("Hapoel Nazareth Illit", "Hapoel Nof HaGalil")]
    [InlineData("Bodø/Glimt", "Bodo Glimt")]
    public void SameClub(string a, string b) => Assert.Equal(ClubKey.Of(b), ClubKey.Of(a));

    [Fact]
    public void DifferentClubsStayApart()
    {
        Assert.NotEqual(ClubKey.Of("Hapoel Haifa"), ClubKey.Of("Maccabi Haifa"));
        Assert.NotEqual(ClubKey.Of("Hapoel Tel Aviv"), ClubKey.Of("Maccabi Tel Aviv"));
    }
}

public class ForecastTests
{
    private static StoredMatch G(int gf, int ga, string venue = "home") => new() { GoalsFor = gf, GoalsAgainst = ga, Venue = venue };
    private static readonly List<StoredMatch> Ours = new() { G(3, 0), G(1, 1), G(0, 2), G(2, 1), G(4, 0), G(1, 0), G(0, 0), G(2, 2), G(3, 1) };
    private static readonly List<StoredMatch> Meetings = new() { G(2, 1, "home"), G(0, 1, "away") };

    [Fact]
    public void MatchesTheAppWithoutATable()
    {
        // TypeScript: {"ourGoals":1.8,"theirGoals":0.8,"win":59,"draw":23,"loss":18,"score":{"for":1,"against":0},"confidence":"medium"}
        var p = Forecast.Predict(Ours, null, new List<TableRow>(), Meetings, "home");
        Assert.Equal((1.8, 0.8), (p.OurGoals, p.TheirGoals));
        Assert.Equal((59, 23, 18), (p.Win, p.Draw, p.Loss));
        Assert.Equal((1, 0), (p.ScoreFor, p.ScoreAgainst));
        Assert.Equal("medium", p.Confidence);
        Assert.Equal(new[] { "Our 9 matches this season (the last 6 count double)", "Home advantage", "2 past meetings" }, p.Basis);
    }

    [Fact]
    public void MatchesTheAppWithATable()
    {
        // TypeScript: {"ourGoals":1.2,"theirGoals":1.1,"win":37,"draw":28,"loss":35,"score":{"for":1,"against":1},"confidence":"high"}
        var league = Enumerable.Range(0, 14).Select(_ => new TableRow { Played = 20, GoalsFor = 27, GoalsAgainst = 27 }).ToList();
        var p = Forecast.Predict(Ours, new TableRow { Played = 12, GoalsFor = 20, GoalsAgainst = 11 }, league, Meetings, "away");
        Assert.Equal((1.2, 1.1), (p.OurGoals, p.TheirGoals));
        Assert.Equal((37, 28, 35), (p.Win, p.Draw, p.Loss));
        Assert.Equal((1, 1), (p.ScoreFor, p.ScoreAgainst));
        Assert.Equal("high", p.Confidence);
        Assert.Equal("League average 1.4 goals per team per game", p.Basis[0]);
    }

    [Fact]
    public void Pct3AddsUpTo100()
    {
        Assert.Equal(new[] { 51, 21, 28 }, Forecast.Pct3(75, 30, 41));
        Assert.Equal(new[] { 48, 25, 27 }, Forecast.Pct3(84, 44, 46));
        Assert.Equal(new[] { 34, 33, 33 }, Forecast.Pct3(1, 1, 1));
        Assert.Equal(new[] { 0, 0, 0 }, Forecast.Pct3(0, 0, 0));
    }
}

public class ReportTests
{
    [Fact]
    public void MilestonesAsInTheApp()
    {
        var out_ = Milestones.Near(new[] { ("Ratner", 99, 3, 120), ("Glazer", 8, 48, 49), ("Far", 5, 2, 30) });
        Assert.Equal(new[] { "Ratner:goals:100:1", "Glazer:apps:50:1", "Glazer:assists:50:2", "Glazer:goals:10:2" },
            out_.Select(m => $"{m.Name}:{m.Type}:{m.Target}:{m.Needed}"));
        Assert.Equal("1 goal from 100", Milestones.Describe(out_[0]));
        Assert.Equal("next game is his 50th appearance", Milestones.Describe(out_[1]));
    }

    [Fact]
    public void RealWorldCardAsInTheApp()
    {
        var real = new RealRecord { TeamName = "Maccabi Haifa", Opponent = "Maccabi Netanya", Wins = 75, Draws = 30, Losses = 41, Scope = "league only (top flight)", AsOf = "2026-11-06", Confidence = "medium" };
        var c = RealWorld.Card(real, new Rec { Played = 1, Wins = 1, GoalsFor = 3 })!;
        Assert.Equal((146, 51, 21, 28), (c.Played, c.PctW, c.PctD, c.PctL));
        Assert.Equal("League only (top flight)", c.Scope);
        Assert.Equal("6 Nov 2026", c.AsOf);
        Assert.Equal("+1 W", c.Delta);
        Assert.Equal((147, 76, 30, 41), (c.Combined!.Played, c.Combined.Wins, c.Combined.Draws, c.Combined.Losses));
        Assert.Equal(100, c.FmWinPct);
        Assert.Null(c.Goals);
        Assert.Equal("user", RealWorld.Card(new RealRecord { Wins = 1, Draws = 0, Losses = 0, IsUserEdited = 1 }, null)!.Confidence);
        Assert.Null(RealWorld.Card(new RealRecord { Wins = null }, null));
    }

    [Fact]
    public void TheirScorersGroupSpellings()
    {
        var ms = new List<StoredMatch>
        {
            new() { TheirScorers = new() { "Hugi", "Hugí" } },
            new() { TheirScorers = new() { "hugi", "Other" } },
        };
        var t = Scorers.Against(ms);
        Assert.Equal(3, t[0].Goals);
        Assert.Equal("Other", t[1].Name);
    }

    [Fact]
    public void ImportedAndRecordedMatchesShareASeason()
    {
        Assert.Equal("2026/27", PanelBuilder.SeasonOf(new StoredMatch { Season = "26/27 Season", Date = "2026-08-10" }));
        Assert.Equal("26/27 Season", PanelBuilder.SeasonOf(new StoredMatch { Season = "26/27 Season" }));
    }

    [Fact]
    public void SeasonFromDate()
    {
        Assert.Equal("2026/27", Store.SeasonOf("2026-09-14"));
        Assert.Equal("2025/26", Store.SeasonOf("2026-05-02"));
        Assert.Null(Store.SeasonOf(null));
    }
}

public class PanelTests
{
    private static History Sample()
    {
        var h = new History();
        Store.EnsureSave(h, "s26", "Maccabi Dynasty", "FM26", "Maccabi Haifa");
        Store.EnsureSave(h, "s27", "Maccabi Rebulid", "FM27", "Maccabi Haifa");
        StoredMatch M(string id, string save, string opp, int gf, int ga, string date, string venue, string comp, params (string, int, int)[] players) => new()
        {
            Id = id, SaveKey = save, Club = "Maccabi Haifa", Opponent = opp, GoalsFor = gf, GoalsAgainst = ga, Date = date, Venue = venue, Competition = comp,
            Players = players.Select(p => new StoredPlayer { Name = p.Item1, Goals = p.Item2, Assists = p.Item3, Rating = 7.5 }).ToList(),
        };
        h.Matches.Add(M("a1", "s26", "Hapoel Haifa", 4, 0, "2026-09-01", "home", "Ligat Ha'Al", ("Ratner", 2, 0)));
        h.Matches.Add(M("a2", "s26", "Hapoel Haifa", 1, 2, "2027-01-01", "away", "State Cup"));
        h.Matches[1].TheirScorers.Add("Hugi");
        h.Matches.Add(M("f1", "s27", "Hapoel Haifa", 1, 0, "2026-08-10", "away", "Toto Cup", ("Ratner", 1, 0)));
        h.Matches.Add(M("f2", "s27", "Bnei Sakhnin", 3, 0, "2026-09-20", "home", "Ligat Ha'Al", ("Glazer", 1, 2)));
        return h;
    }

    [Fact]
    public void ThisSaveAndAllSaves()
    {
        var real = new[] { new RealRecord { TeamName = "Maccabi Haifa", Opponent = "Hapoel Haifa", Wins = 84, Draws = 44, Losses = 46, Scope = "all competitions" } };
        var pair = PanelBuilder.Build(Sample(), real, "s27", "Maccabi Haifa", "Hapoel Haifa", "home", "2026-11-10");

        Assert.Equal("Maccabi Haifa vs Hapoel Haifa", pair.ThisSave.Title);
        // This save, both clubs' form, the real record, the two win rates, the forecast — then the players.
        Assert.Equal(new[] { "This save · 1 meeting", "Form · last five", "Real world · all-time", "Your win rate and the real one", "Forecast", "Your best vs Hapoel Haifa" },
            pair.ThisSave.Sections.Select(s => s.Title));
        Assert.Equal(new[] { "1", "0", "0", "1–0" }, pair.ThisSave.Sections[0].Tiles.Select(t => t.Value));
        Assert.NotNull(pair.ThisSave.Forecast);
        // 174 real + the 3 FM meetings across both saves.
        Assert.Equal(177, pair.ThisSave.Real!.Combined!.Played);
        Assert.Equal("+2 W · +1 L", pair.ThisSave.Real.Delta);

        var all = pair.AllSaves;
        Assert.Null(all.Forecast);
        Assert.Equal("Maccabi Haifa across 2 saves · FM Match Data", all.Subtitle);
        Assert.Equal(new[] { "All saves", "Save by save", "Real world · all-time", "FM win rate and the real one", "Best and worst", "Your scorers vs Hapoel Haifa", "Their scorers vs you", "Latest meetings" },
            all.Sections.Select(s => s.Title));
        Assert.Equal("Played 3 · W2 D0 L1", all.Sections[0].Rows[0].Text);
        Assert.Equal("FM26 · Played 2 · W1 D0 L1", all.Sections[0].Rows[2].Text);
        Assert.Equal(("Ratner", "in 2 saves"), (all.Sections[5].Rows[0].Text, all.Sections[5].Rows[0].Sub));
        Assert.Equal("Hugi", all.Sections[6].Rows[0].Text);
    }

    [Fact]
    public void FirstMeetingAndNoRealRecord()
    {
        var pair = PanelBuilder.Build(Sample(), new RealRecord[0], "s27", "Maccabi Haifa", "Hapoel Jerusalem", "away", "2026-11-10");
        Assert.Equal("First meeting with Hapoel Jerusalem in this save", pair.ThisSave.Sections[0].Rows[0].Text);
        Assert.Null(pair.ThisSave.Real);
        Assert.Equal("Maccabi Haifa has never played Hapoel Jerusalem in any save", pair.AllSaves.Sections[0].Rows[0].Text);

        // Unknown is a dash and a sentence, never a zero.
        var rates = pair.ThisSave.Sections.Single(s => s.Title == "Your win rate and the real one");
        Assert.All(rates.Rows, r => Assert.Equal("—", r.Value));
        Assert.Equal("No real-world record against Hapoel Jerusalem is stored", pair.ThisSave.Sections[2].Rows[0].Text);
        Assert.Empty(pair.ThisSave.Sections[0].Tiles);
        Assert.Empty(pair.ThisSave.Sections[2].Tiles);
        Assert.Null(pair.ThisSave.Forecast);
        Assert.StartsWith("None yet", pair.ThisSave.Sections[4].Rows[0].Text);
    }

    private static PanelSection Of(PanelModel m, string title) => m.Sections.Single(s => s.Title.StartsWith(title));

    [Fact]
    public void HeaderNamesTheFixtureFromTheScheduleHomeClubFirst()
    {
        var h = Sample();
        h.Fixtures.Add(new StoredFixture { SaveKey = "s27", Date = "2026-11-14", Opponent = "Hapoel Haifa", Venue = "away", Competition = "Ligat Ha'Al", Kickoff = "20:00" });
        PanelFixture F(string opp, string? venue, string? comp) => PanelBuilder.Build(h, new RealRecord[0], "s27", "Maccabi Haifa", opp, venue, "2026-11-10", comp).ThisSave.Fixture;

        var f = F("Hapoel Haifa", "away", null);
        Assert.Equal(("Hapoel Haifa", "Maccabi Haifa"), (f.Home, f.Away));
        Assert.Equal(new[] { "Ligat Ha'Al", "14 Nov 2026 · 20:00", "Away" }, f.Meta);
        // Another competition or venue is another match: its date isn't borrowed.
        Assert.Equal(new[] { "State Cup", "Match date not read yet", "Away" }, F("Hapoel Haifa", "away", "State Cup").Meta);
        Assert.Equal(new[] { "Competition not read yet", "Match date not read yet", "Home" }, F("Hapoel Haifa", "home", null).Meta);
        // Nobody named yet.
        f = F("", "", null);
        Assert.Equal(("Maccabi Haifa", PanelBuilder.NoOpponent), (f.Home, f.Away));
        Assert.Equal("Venue not read yet", f.Meta[2]);
    }

    [Fact]
    public void FormSaysWhatIsKnownOfEachClub()
    {
        var h = Sample();
        PanelSection Form(string opp) => Of(PanelBuilder.Build(h, new RealRecord[0], "s27", "Maccabi Haifa", opp, "away", "2026-11-10").ThisSave, "Form");
        var form = Form("Hapoel Haifa");
        // Away: them first. Their results are never read, so they are said to be missing.
        Assert.Equal(new[] { "Hapoel Haifa", "Maccabi Haifa" }, form.Rows.Select(r => r.Text));
        Assert.Equal(new[] { "", "WW" }, form.Rows.Select(r => r.Form));
        Assert.Equal("not in a league table read this season · their last five results aren't read", form.Rows[0].Sub);
        Assert.Equal("3.00 points per game over 2 matches, all competitions", form.Rows[1].Sub);
        Assert.Equal("your 2 matches of 2 this season · to 20 Sep 2026", form.Source);

        h.Tables.Add(new StoredTable
        {
            SaveKey = "s27", Season = "2026/27", Competition = "Ligat Ha'Al", Played = 9,
            Rows = { new TableRowDto { Position = 2, Team = "Maccabi Haifa", Played = 9, Won = 6, Drawn = 1, Points = 19 }, new TableRowDto { Position = 4, Team = "Hapoel Haifa", Played = 9, Won = 5 } },
        });
        form = Form("Hapoel Haifa");
        Assert.Equal("2nd in Ligat Ha'Al · 2.11 points per game over 9", form.Rows[1].Sub);
        // Five wins and no points: the column wasn't read, which is not nought.
        Assert.StartsWith("4th in Ligat Ha'Al · 9 played, points not read", form.Rows[0].Sub);
    }

    [Fact]
    public void EachRecordKeepsItsOwnScope()
    {
        var real = new[] { new RealRecord { TeamName = "Maccabi Haifa", Opponent = "Hapoel Haifa", Wins = 84, Draws = 44, Losses = 46, GoalsFor = 270, GoalsAgainst = 188, Scope = "all competitions", AsOf = "2026-11-06", Confidence = "medium", SourceNote = "season pages" } };
        var m = PanelBuilder.Build(Sample(), real, "s27", "Maccabi Haifa", "Hapoel Haifa", "home", "2026-11-10").ThisSave;

        var world = Of(m, "Real world");
        Assert.Equal(new[] { "174", "84", "44", "46" }, world.Tiles.Select(t => t.Value));
        Assert.Equal(new[] { "All competitions · goals 270–188", "48%", "25%", "27%" }, world.Tiles.Select(t => t.Sub));
        Assert.EndsWith("as of 6 Nov 2026", world.Source);
        Assert.Equal("medium confidence · season pages", world.Note);
        Assert.Equal("177 games (174 real, 3 in FM) · W86 D44 L47 · 276–190", world.Rows[0].Sub);

        var rates = Of(m, "Your win rate");
        Assert.Equal(new[] { ("100%", "this save, 1 meeting"), ("67%", "3 meetings in 2 saves"), ("48%", "all-time record · 174 meetings · as of 6 Nov 2026") }, rates.Rows.Select(r => (r.Value!, r.Sub!)));

        // The forecast names what it was worked out from, and that the real record isn't in it.
        var forecast = Of(m, "Forecast");
        Assert.StartsWith("Based on: Our 2 matches this season", forecast.Note);
        Assert.Contains("real-world record isn't part of it", forecast.Note);

        var meeting = m.Sections[0].Rows[^1];
        Assert.Equal(("Hapoel Haifa", "0–1", "Maccabi Haifa", "W", "Toto Cup · 10 Aug 2026"), (meeting.Home, meeting.Score, meeting.Away, meeting.Value, meeting.Sub));
    }

    [Fact]
    public void AnUnnamedOpponentHidesNothingElse()
    {
        var m = PanelBuilder.Build(Sample(), new RealRecord[0], "s27", "Maccabi Haifa", "", "", "2026-11-10").ThisSave;
        Assert.Contains("hasn't named the next opponent", m.Sections[0].Rows[0].Text);
        Assert.Equal("WW", Of(m, "Form").Rows[0].Form);
        Assert.Equal(PanelBuilder.NoOpponent, Of(m, "Form").Rows[1].Text);
        Assert.Contains("until FM names the opponent", Of(m, "Real world").Rows[0].Text);
        Assert.Null(Of(m, "Your win rate").Rows[0].Value);
    }

    [Fact]
    public void StoreRoundTripsAndDedupes()
    {
        var h = Sample();
        var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "fmmd-" + System.Guid.NewGuid().ToString("N") + ".json");
        Store.Save(h, path);
        var back = Store.Load(path);
        Assert.Equal(h.Matches.Count, back.Matches.Count);
        Assert.False(Store.Add(back, new StoredMatch { Id = "a1" }));
        Assert.Equal(1, Store.Import(back, new AppExport { Matches = new() { new StoredMatch { Id = "a1" }, new StoredMatch { Id = "a9", SaveKey = "s26" } } }));
        System.IO.File.Delete(path);
    }
}

public class SaveResolverTests
{
    private static History Saves()
    {
        var h = new History();
        Store.EnsureSave(h, "app-8", "Maccabi Rebulid", "FM27", "Maccabi Haifa");
        Store.EnsureSave(h, "app-7", "Maccabi Haifa Rebulid", "FM26", "Maccabi Haifa");
        Store.EnsureSave(h, "app-5", "Bring Back Leicester", "FM27", "Leicester City");
        h.Matches.Add(new StoredMatch { Id = "a", SaveKey = "app-8", Club = "Maccabi Haifa", Opponent = "X", Date = "2026-11-07" });
        h.Matches.Add(new StoredMatch { Id = "b", SaveKey = "app-7", Club = "Maccabi Haifa", Opponent = "X", Date = "2026-11-30" });
        h.Matches.Add(new StoredMatch { Id = "c", SaveKey = "app-5", Club = "Leicester City", Opponent = "X", Date = "2026-10-01" });
        return h;
    }

    [Fact]
    public void ContinuesTheSaveOfThisClubVersionAndDate()
    {
        var s = SaveResolver.Resolve(Saves(), "Maccabi Haifa", "FM27", "2026-11-10", create: false);
        Assert.Equal("app-8", s!.Key);
    }

    [Fact]
    public void ANewSaveStartsEarlierThanTheOldOnesLastMatch()
    {
        var h = Saves();
        // A fresh FM27 Maccabi Haifa career in July 2026 can't be the save already in November.
        Assert.Null(SaveResolver.Resolve(h, "Maccabi Haifa", "FM27", "2026-07-01", create: false));
        var created = SaveResolver.Resolve(h, "Maccabi Haifa", "FM27", "2026-07-01", create: true)!;
        Assert.StartsWith("local-", created.Key);
        Assert.Equal("Maccabi Haifa (FM27)", created.Name);
        Assert.Contains(h.Saves, s => s.Key == created.Key);
    }

    [Fact]
    public void OtherClubsOtherVersionsAndLongGapsDontCount()
    {
        var h = Saves();
        Assert.Null(SaveResolver.Resolve(h, "Hapoel Haifa", "FM27", "2026-11-10", create: false));
        Assert.Equal("app-7", SaveResolver.Resolve(h, "Maccabi Haifa", "FM26", "2026-12-05", create: false)!.Key);
        Assert.Null(SaveResolver.Resolve(h, "Maccabi Haifa", "FM27", "2028-03-01", create: false));
    }

    [Fact]
    public void TheMostRecentlyPlayedWinsAndNamesStayUnique()
    {
        var h = Saves();
        Store.EnsureSave(h, "local-x", "Maccabi Haifa (FM27)", "FM27", "Maccabi Haifa");
        h.Matches.Add(new StoredMatch { Id = "d", SaveKey = "local-x", Club = "Maccabi Haifa", Opponent = "X", Date = "2026-11-09" });
        Assert.Equal("local-x", SaveResolver.Resolve(h, "Maccabi Haifa", "FM27", "2026-11-10", create: false)!.Key);
        var again = SaveResolver.Resolve(h, "Maccabi Haifa", "FM27", "2026-07-01", create: true)!;
        Assert.Equal("Maccabi Haifa (FM27) 2", again.Name);
    }
}
