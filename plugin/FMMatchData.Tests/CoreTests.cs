using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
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
        Assert.Equal("Head to head", pair.ThisSave.Sections[0].Title);
        Assert.Equal("Played 1 · W1 D0 L0", pair.ThisSave.Sections[0].Rows[0].Text);
        Assert.NotNull(pair.ThisSave.Forecast);
        // 174 real + the 3 FM meetings across both saves.
        Assert.Equal(177, pair.ThisSave.Real!.Combined!.Played);
        Assert.Equal("+2 W · +1 L", pair.ThisSave.Real.Delta);

        var all = pair.AllSaves;
        Assert.Null(all.Forecast);
        Assert.Equal("Maccabi Haifa across 2 saves · FM Match Data", all.Subtitle);
        Assert.Equal(new[] { "All saves", "Save by save", "Best and worst", "Your scorers vs Hapoel Haifa", "Their scorers vs you", "Latest meetings" },
            all.Sections.Select(s => s.Title));
        Assert.Equal("Played 3 · W2 D0 L1", all.Sections[0].Rows[0].Text);
        Assert.Equal("FM26 · Played 2 · W1 D0 L1", all.Sections[0].Rows[2].Text);
        Assert.Equal("Ratner · in 2 saves", all.Sections[3].Rows[0].Text);
        Assert.Equal("Hugi", all.Sections[4].Rows[0].Text);
    }

    [Fact]
    public void FirstMeetingAndNoRealRecord()
    {
        var pair = PanelBuilder.Build(Sample(), new RealRecord[0], "s27", "Maccabi Haifa", "Hapoel Jerusalem", "away", "2026-11-10");
        Assert.Equal("First meeting with Hapoel Jerusalem in this save", pair.ThisSave.Sections[0].Rows[0].Text);
        Assert.Null(pair.ThisSave.Real);
        Assert.Equal("Maccabi Haifa has never played Hapoel Jerusalem in any save", pair.AllSaves.Sections[0].Rows[0].Text);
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
