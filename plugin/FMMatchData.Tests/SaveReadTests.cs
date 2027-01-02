using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Save;
using Xunit;

/// <summary>
/// Reading the save (Core/Save) on slices of the user's own FM27 save (2026/27, Maccabi Haifa =
/// database row 893): the season's fix_man records, the Netanya + Hadera match frames and the
/// world database window holding their team numbers. The expected values are what the screens
/// stored for the same matches (FM Match Data's history.json).
/// </summary>
public class SaveReadTests
{
    private const int Haifa = 893, Netanya = 895, Hadera = 17730;

    private static byte[] Fixture(string name)
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", name);
        if (!name.EndsWith(".gz")) return File.ReadAllBytes(path);
        using var gz = new GZipStream(File.OpenRead(path), CompressionMode.Decompress);
        using var ms = new MemoryStream();
        gz.CopyTo(ms);
        return ms.ToArray();
    }

    private static List<SaveFixture> Season() => SaveFixtures.Of(Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa);

    [Fact]
    public void TheSeasonsFixturesWithTheirScoresAndGoals()
    {
        var season = Season();
        Assert.True(season.Count(f => f.Played) >= 43);
        var netanya = season.Single(f => f.Date == "2027-04-03");
        Assert.Equal((Netanya, Haifa, 1, 2), (netanya.HomeRow, netanya.AwayRow, netanya.HomeGoals, netanya.AwayGoals));
        Assert.Equal(new[] { 32, 71, 75 }, netanya.Goals.Select(g => g.Minute));
        Assert.Equal(new[] { 0, 1, 1 }, netanya.Goals.Select(g => g.Side));
        Assert.Equal(57366u, netanya.Goals[2].Scorer);     // Dia Saba
        Assert.Equal(94883u, netanya.Goals[2].Assist);     // Pedro Brazão
        Assert.Equal(6965, netanya.Attendance);

        var hadera = season.Single(f => f.Date == "2027-04-07");
        Assert.Equal((0, 4), (hadera.HomeGoals, hadera.AwayGoals));
        Assert.Equal(2, hadera.Goals[0].Kind);              // Novaković from the spot
        Assert.Null(hadera.Goals[0].Assist);

        // 45+3 is the 48th minute.
        Assert.Contains(season.Single(f => f.Date == "2027-02-15").Goals, g => g.Minute == 48);
        // The cup tie won after extra time, with a missed penalty (kind 3) that isn't a goal.
        var cup = season.Single(f => f.Date == "2026-10-14");
        Assert.True(cup.ExtraTime);
        Assert.Equal((2, 3), (cup.HomeGoals, cup.AwayGoals));
        Assert.Equal(5, cup.Goals.Count(g => g.Counts));
        Assert.Contains(cup.Goals, g => g.Minute == 116);
    }

    [Fact]
    public void AFixtureNotPlayedYetNeverTakesAnotherFixturesScore()
    {
        Assert.All(Season().Where(f => string.CompareOrdinal(f.Date, "2027-04-11") >= 0), f => Assert.False(f.Played));

        // A save written on match day, before kick-off (the user's 0.29.0 run): another fixture's
        // played record (2-1, a goal at 27') sits a little before our unplayed head.
        var bytes = new List<byte>();
        void U32(uint v) => bytes.AddRange(System.BitConverter.GetBytes(v));
        void Head(uint home, uint away, ushort doy, ushort year)
        {
            U32(home); bytes.AddRange(new byte[] { 0xFF, 1, 0 }); U32(away); bytes.AddRange(new byte[] { 0xFF, 1 });
            bytes.AddRange(System.BitConverter.GetBytes(doy)); bytes.AddRange(System.BitConverter.GetBytes(year));
        }
        bytes.AddRange(new byte[] { 0x01, 0x1F, 0, 0, 0, 0, 2, 0xFF, 0xFF, 0xFF, 1, 0xFF, 0xFF, 0xFF });
        U32(1449); U32(0); U32(0); U32(1);
        U32(56522); U32(uint.MaxValue); U32(4000); bytes.AddRange(new byte[] { 1, 0, 27, 0 });
        bytes.AddRange(new byte[SaveFixtures.RecordGap]);
        Head(4000, 4001, 101, 2027);
        bytes.AddRange(new byte[60]);
        Head(Haifa, 891, 101, 2027);   // 11 April 2027, not played yet
        bytes.AddRange(new byte[8]);

        var ours = SaveFixtures.Of(bytes.ToArray(), Haifa).Single();
        Assert.Equal("2027-04-11", ours.Date);
        Assert.False(ours.Played);
        Assert.Empty(ours.Goals);
        Assert.Null(ours.Attendance);
    }

    [Fact]
    public void TheMatchFramesNameEveryoneAndHoldTheLineUps()
    {
        var frames = SaveMatchFrames.Of(Fixture("match_stats_cfg-netanya-hadera.zst"), Haifa);
        Assert.Equal(new[] { "2027-04-03", "2027-04-07" }, frames.Select(f => f.Date));
        var netanya = frames[0];
        Assert.Equal((Netanya, Haifa), (netanya.HomeRow, netanya.AwayRow));
        Assert.Equal("Ligat Ha'Al", netanya.Competition);
        Assert.Equal("Miriam Stadium (Netanya)", netanya.Stadium);
        Assert.Equal(("Dia Saba", 42029692), (netanya.People[57366].Name, netanya.People[57366].FmId));
        Assert.Equal("Bruninho", netanya.People.Values.Single(p => p.FmId == 19338024).Name);   // his common name
        var ours = netanya.Lineup.Where(e => e.Side == 1 && e.Played).ToList();
        Assert.Equal(16, ours.Count);
        Assert.Equal(11, ours.Count(e => e.Started));
        var glazer = ours.Single(e => netanya.People[e.Dref].FmId == 42058059);
        Assert.Equal(90, glazer.Minutes(netanya.FullTime));
        // Came on at half time: the save counts 45 minutes, the Player Stats screen 42 (it counts from
        // 48', after the added time) — the save's minutes are close, not exact (538 of 654 equal).
        var jebara = ours.Single(e => netanya.People[e.Dref].FmId == 2000130356);
        Assert.False(jebara.Started);
        Assert.Equal(45, jebara.Minutes(netanya.FullTime));
    }

    [Fact]
    public void TheWorldDatabaseKeepsEachSidesNumbers()
    {
        using var s = new MemoryStream(Fixture("game_db-netanya-hadera.bin"));
        var lines = SaveTeamStats.Scan(s, Haifa);
        var n = lines.Single(l => l.Date == "2027-04-03");
        Assert.Equal((Netanya, 589, 519, 455, 379, 13, 6, 58), (n.OpponentRow, n.PassesAttempted, n.PassesCompleted, n.TheirPassesAttempted, n.TheirPassesCompleted, n.Shots, n.TheirShots, n.Possession));
        var h = lines.Single(l => l.Date == "2027-04-07");
        Assert.Equal((Hadera, 597, 527, 315, 257, 10, 12, 67), (h.OpponentRow, h.PassesAttempted, h.PassesCompleted, h.TheirPassesAttempted, h.TheirPassesCompleted, h.Shots, h.TheirShots, h.Possession));
    }

    [Fact]
    public void AMatchIsComparedWithTheStoredOne()
    {
        var f = Season().Single(x => x.Date == "2027-04-03");
        var frame = SaveMatchFrames.Of(Fixture("match_stats_cfg-netanya-hadera.zst"), Haifa)[0];
        using var s = new MemoryStream(Fixture("game_db-netanya-hadera.bin"));
        var m = SaveReader.Build(f, frame, SaveTeamStats.Scan(s, Haifa), Haifa, row => row == Netanya ? "Maccabi Netanya" : null);
        Assert.Empty(m.Problems);
        Assert.Equal(("Maccabi Netanya", "away", 2, 1), (m.Opponent, m.Venue, m.GoalsFor, m.GoalsAgainst));
        Assert.Equal(new[] { "Neta Lavi", "Dia Saba" }, m.Goals.Where(g => g.Ours).Select(g => g.Scorer));
        Assert.Equal("Pedro Brazão", m.Goals.Last().Assist);

        // As the screens stored it (history.json): the same — nothing differs.
        var stored = new StoredMatch
        {
            Date = "2027-04-03", Opponent = "Maccabi Netanya", Venue = "away", GoalsFor = 2, GoalsAgainst = 1,
            Goals = new List<StoredGoal> { new() { Scorer = "Neta Lavi", Assist = "Jebara", Minute = 71 }, new() { Scorer = "Saba", Assist = "Brazão", Minute = 75 } },
            Players = new List<StoredPlayer> { new() { Name = "Glazer", FmId = 42058059, Minutes = 90 }, new() { Name = "Jebara", FmId = 2000130356, Minutes = 42 } },   // 42 vs 45: within 5
            TeamStats = new TeamStatLines
            {
                Us = new Dictionary<string, double> { ["passesAttempted"] = 589, ["passesCompleted"] = 519, ["shots"] = 13, ["possession"] = 58 },
                Them = new Dictionary<string, double> { ["passesAttempted"] = 455, ["passesCompleted"] = 379, ["shots"] = 6 },
            },
        };
        var c = SaveCompare.Compare(m, stored);
        Assert.True(c.Status == "same", string.Join("; ", c.Differences));
        Assert.Contains(c.WouldFill, x => x.StartsWith("player Dia Saba"));   // the stored match listed only two players

        // A goal stored a minute differently still counts as the same; another scorer doesn't.
        stored.Goals[1].Scorer = "Toklomati";
        c = SaveCompare.Compare(m, stored);
        Assert.Equal("differs", c.Status);
        Assert.Contains(c.Differences, x => x.Contains("75' Dia Saba"));

        Assert.Equal("new", SaveCompare.Compare(m, null).Status);
        // A friendly the history doesn't have is never added — not "new to us".
        var friendly = SaveCompare.Compare(new SaveMatch { Date = m.Date, Opponent = "Hapoel Nof HaGalil", Friendly = true, GoalsFor = 2, GoalsAgainst = 0 }, null);
        Assert.Equal("friendly", friendly.Status);
        Assert.Empty(friendly.WouldFill);
    }

    [Fact]
    public void MinutesThatDifferNameThePlayer()
    {
        var m = new SaveMatch { Date = "2027-01-16", Opponent = "Hapoel Petah Tikva", GoalsFor = 0, GoalsAgainst = 0,
            Players = { new SaveMatchPlayer { Name = "Omri Glazer", FmId = 7, Minutes = 78, Started = true, SubOff = 78 } } };
        var s = new StoredMatch { Date = "2027-01-16", Opponent = "Hapoel Petah Tikva", Players = { new StoredPlayer { Name = "Glazer", FmId = 7, Minutes = 90 } } };
        var c = SaveCompare.Compare(m, s);
        Assert.Equal("differs", c.Status);
        Assert.Contains(c.Differences, d => d == "minutes: Omri Glazer 90' stored, 78' in the save");
    }

    [Fact]
    public void AnUnnamedClubTakesTheNameOfItsStoredMatchOfTheDay()
    {
        var read = new List<SaveMatch>
        {
            new SaveMatch { Date = "2027-01-20", Opponent = "club #35317", OpponentRow = 35317 },
            new SaveMatch { Date = "2026-07-22", Opponent = "club #17672", OpponentRow = 17672, Friendly = true },
        };
        var stored = new[] { new StoredMatch { Date = "2027-01-20", Opponent = "Maccabi Bnei Reineh" } };
        var learnt = SaveCompare.NameFromStored(read, stored);
        Assert.Equal(new[] { (35317, "Maccabi Bnei Reineh") }, learnt);
        Assert.Equal("Maccabi Bnei Reineh", read[0].Opponent);
        Assert.Equal("club #17672", read[1].Opponent);
    }

    [Theory]
    [InlineData("Bruninho", "Bruninho", true)]
    [InlineData("Glazer", "Omri Glazer", true)]
    [InlineData("O. Glazer", "Omri Glazer", true)]
    [InlineData("Novaković", "Andrija Novakovic", true)]
    [InlineData("Saba", "Neta Lavi", false)]
    public void NamesAcrossSpellings(string a, string b, bool same) => Assert.Equal(same, SaveCompare.SameName(a, b));
}

public class TrackerSaveViewTests
{
    [Fact]
    public void DataFromTheSaveListsEachMatchWithItsStatus()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "s1", Name = "Maccabi Saved", Club = "Maccabi Haifa", GameVersion = "FM27" });
        h.Matches.Add(new StoredMatch { Id = "a", SaveKey = "s1", Club = "Maccabi Haifa", Opponent = "Maccabi Netanya", Date = "2027-04-03", Venue = "away", GoalsFor = 2, GoalsAgainst = 1,
            Goals = new() { new() { Scorer = "Neta Lavi", Minute = 71 }, new() { Scorer = "Saba", Minute = 75 } } });
        var read = new SaveReadResult { File = "x.fm", ReadAt = System.DateTime.Now, FileTime = System.DateTime.Now };
        read.Matches.Add(new SaveMatch { Date = "2027-04-03", Opponent = "Maccabi Netanya", OpponentRow = 895, Venue = "away", GoalsFor = 2, GoalsAgainst = 1,
            Goals = { new() { Ours = true, Scorer = "Neta Lavi", Minute = 71 }, new() { Ours = true, Scorer = "Dia Saba", Minute = 75 }, new() { Ours = false, Scorer = "Nadav Niddam", Minute = 32 } } });
        read.Matches.Add(new SaveMatch { Date = "2026-07-22", Opponent = "Hapoel Ironi Kiryat Shmona", OpponentRow = 17672, GoalsFor = 5, GoalsAgainst = 2 });
        SaveReader.Last = read;
        try
        {
            var page = FMMatchData.Core.Tracker.TrackerBuilder.Build(h, "s1", "Maccabi Haifa", null, "data", null, "2027-04-08", "fromsave");
            var lines = page.Blocks.Where(b => b.Kind == "lines").SelectMany(b => b.Lines).ToList();
            Assert.Contains(lines, l => l.Actions.Any(a => a.Action == "savefile.read"));
            Assert.Contains(lines, l => l.Text.StartsWith("2-1 vs Maccabi Netanya") && l.Value == "✓ same");
            Assert.Contains(lines, l => l.Text.StartsWith("5-2 vs Hapoel Ironi Kiryat Shmona") && l.Value == "new to us");
            var detail = FMMatchData.Core.Tracker.TrackerBuilder.Build(h, "s1", "Maccabi Haifa", null, "data", "savematch:2027-04-03|895", "2027-04-08", "fromsave");
            Assert.Equal("2-1 vs Maccabi Netanya", detail.Title);
        }
        finally { SaveReader.Last = null; }
    }
}

/// <summary>Phase B (0.29.0): what the save holds is written into the history fill-only and handed to the app.</summary>
public class SaveFillTests
{
    private const int Haifa = 893, Netanya = 895;

    private static SaveMatch Netanya2_1()
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save");
        byte[] fix;
        using (var gz = new GZipStream(File.OpenRead(Path.Combine(path, "fix_man-maccabi-haifa-2026-27.bin.gz")), CompressionMode.Decompress))
        using (var ms = new MemoryStream()) { gz.CopyTo(ms); fix = ms.ToArray(); }
        var f = SaveFixtures.Of(fix, Haifa).Single(x => x.Date == "2027-04-03");
        var frame = SaveMatchFrames.Of(File.ReadAllBytes(Path.Combine(path, "match_stats_cfg-netanya-hadera.zst")), Haifa)[0];
        using var s = new MemoryStream(File.ReadAllBytes(Path.Combine(path, "game_db-netanya-hadera.bin")));
        return SaveReader.Build(f, frame, SaveTeamStats.Scan(s, Haifa), Haifa, row => row == Netanya ? "Maccabi Netanya" : null);
    }

    private static StoredMatch Stored() => new()
    {
        Id = "fm-1", SaveKey = "s1", Club = "Maccabi Haifa", Competition = "Ligat Ha'Al",
        Date = "2027-04-03", Opponent = "Maccabi Netanya", Venue = "away", GoalsFor = 2, GoalsAgainst = 1,
        Goals = new List<StoredGoal> { new() { Scorer = "Neta Lavi", Minute = 71 }, new() { Scorer = "Saba", Assist = "Brazão", Minute = 75 } },
        Players = new List<StoredPlayer>
        {
            new() { Name = "Glazer", FmId = 42058059, Minutes = 90, Rating = 7.1 },
            new() { Name = "Jebara" },   // from a report: no FM id, no minutes
        },
    };

    [Fact]
    public void AStoredMatchIsOnlyCompletedNeverChanged()
    {
        var m = Netanya2_1();
        var s = Stored();
        var filled = SaveFill.Apply(s, m, new Dictionary<int, string> { [42058059] = "Glazer" });

        var jebara = s.Players.Single(p => p.Name == "Jebara");
        Assert.Equal((2000130356, 45, false), (jebara.FmId, jebara.Minutes, jebara.Started));
        Assert.Equal(16, s.Players.Count);                        // the rest of the line-up added
        Assert.Equal(7.1, s.Players[0].Rating);                   // what was stored stays
        Assert.Equal("Brazão", s.Goals![1].Assist);               // not the save's "Pedro Brazão"
        Assert.Equal(2, s.Goals.Count);
        Assert.Equal(589, s.TeamStats!.Us["passesAttempted"]);
        Assert.Equal(42, s.TeamStats.Them["possession"]);
        Assert.Equal(6965, s.Attendance);
        Assert.Equal("Miriam Stadium (Netanya)", s.Stadium);
        Assert.Contains("team numbers", filled);
        Assert.Contains("save", s.Reads!);

        // A second fill adds nothing.
        Assert.Empty(SaveFill.Apply(s, m, new Dictionary<int, string>()));
    }

    [Fact]
    public void AMatchWithAnotherScoreIsLeftAlone()
    {
        var s = Stored();
        s.GoalsFor = 3;
        Assert.Empty(SaveFill.Apply(s, Netanya2_1(), new Dictionary<int, string>()));
        Assert.Equal(2, s.Players.Count);
    }

    [Fact]
    public void AMissingMatchIsAddedUnderTheHistorysNames()
    {
        var m = Netanya2_1();
        var made = SaveFill.NewMatch(m, "Maccabi Haifa", "s1", new Dictionary<int, string> { [42029692] = "Saba" })!;
        Assert.Equal(("save-2027-04-03-895", "Ligat Ha'Al", "2026/27", "save"), (made.Id, made.Competition, made.Season, made.Source));
        Assert.Equal(new[] { "Neta Lavi", "Saba" }, made.Goals!.Select(g => g.Scorer));
        Assert.Equal(1, made.Players.Single(p => p.Name == "Saba").Goals);
        Assert.Equal(16, made.Players.Count);

        m.Friendly = true;
        Assert.Null(SaveFill.NewMatch(m, "Maccabi Haifa", "s1", new Dictionary<int, string>()));
        m.Friendly = false;
        m.Opponent = "club #895";
        Assert.Null(SaveFill.NewMatch(m, "Maccabi Haifa", "s1", new Dictionary<int, string>()));
    }

    [Fact]
    public void TheAppGetsEachMatchOnceUntilTheSaveSaysMore()
    {
        var h = new History();
        h.Matches.Add(Stored());
        var read = new SaveReadResult();
        read.Matches.Add(Netanya2_1());

        var (results, forApp) = SaveFill.Run(h, "s1", "Maccabi Haifa", read);
        Assert.Single(results);
        Assert.False(results[0].Created);
        var wire = Assert.Single(forApp).Wire;
        Assert.Equal("Maccabi Netanya", wire["opponent"]);
        Assert.Equal("Ligat Ha'Al", wire["competition"]);
        var players = (List<Dictionary<string, object?>>)wire["players"]!;
        Assert.Contains(players, p => (string?)p["name"] == "Glazer" && (int?)p["minutes_played"] == 90);
        Assert.NotNull(wire["fm_team_stats"]);
        // A match recorded at the whistle carries FM's id, so the app finds its copy by it.
        Assert.Equal("1", wire["fm_match_id"]);

        SaveFill.MarkSent(h, forApp.Select(x => x.Key));
        var again = SaveFill.Run(h, "s1", "Maccabi Haifa", read);
        Assert.Empty(again.Results);
        Assert.Empty(again.ForApp);
    }
}

/// <summary>0.35.0: the league table worked out from the save's match frames + fix_man scores.</summary>
public class SaveLeagueTests
{
    private const int Haifa = 893, Netanya = 895, Hadera = 17730;

    public SaveLeagueTests() => ScreenGoldenTests.LoadCompetitions();

    private static byte[] Bytes(string name)
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", name);
        if (!name.EndsWith(".gz")) return File.ReadAllBytes(path);
        using var gz = new GZipStream(File.OpenRead(path), CompressionMode.Decompress);
        using var ms = new MemoryStream();
        gz.CopyTo(ms);
        return ms.ToArray();
    }

    private static string? Name(int row) => row switch { Haifa => "Maccabi Haifa", Netanya => "Maccabi Netanya", Hadera => "Hapoel Hadera", _ => null };

    [Fact]
    public void TheLeagueGamesOfTheFramesMakeTheTable()
    {
        var heads = SaveLeague.Heads(Bytes("match_stats_cfg-netanya-hadera.zst"));
        Assert.Contains(heads, h => h.HomeRow == Netanya && h.AwayRow == Haifa && h.Date == "2027-04-03" && h.Competition == "Ligat Ha'Al");
        Assert.Equal("Ligat Ha'Al", SaveLeague.OurLeague(heads, Haifa, "2026-07-01"));

        var t = SaveReader.LeagueOf(Bytes("match_stats_cfg-netanya-hadera.zst"), Bytes("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01", Name)!;
        Assert.Null(t.Problem);
        Assert.Equal(1, t.Games);
        var us = t.Rows[0];
        Assert.Equal(("Maccabi Haifa", 1, 1, 1, 0, 0, 2, 1, 3), (us.Team, us.Position, us.Played, us.Won, us.Drawn, us.Lost, us.GoalsFor, us.GoalsAgainst, us.Points));
        Assert.Equal(("Maccabi Netanya", 2, 0), (t.Rows[1].Team, t.Rows[1].Position, t.Rows[1].Points));
    }

    [Fact]
    public void AClubWithNoNameOrAWrongOwnRowIsNotTrusted()
    {
        var t = SaveReader.LeagueOf(Bytes("match_stats_cfg-netanya-hadera.zst"), Bytes("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01",
            row => row == Haifa ? "Maccabi Haifa" : null)!;
        Assert.Equal(new[] { Netanya }, t.Unnamed);

        var named = SaveReader.LeagueOf(Bytes("match_stats_cfg-netanya-hadera.zst"), Bytes("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa, "2026-07-01", Name)!;
        var stored = new List<StoredMatch> { new() { Competition = "Ligat Ha'Al", GoalsFor = 2, GoalsAgainst = 1 } };
        Assert.Null(SaveLeague.Check(named, "Maccabi Haifa", stored));
        stored.Add(new StoredMatch { Competition = "Ligat Ha'Al", GoalsFor = 1, GoalsAgainst = 1 });
        Assert.NotNull(SaveLeague.Check(named, "Maccabi Haifa", stored));
    }

    [Fact]
    public void OnlyLeaguesLookLikeALeague()
    {
        Assert.True(SaveLeague.LooksLeague("Ligat Ha'Al"));
        Assert.False(SaveLeague.LooksLeague("Toto Cup"));
        Assert.False(SaveLeague.LooksLeague("UEFA Europa League"));
        Assert.False(SaveLeague.LooksLeague("Friendly"));
        Assert.False(SaveLeague.LooksLeague("Super Cup"));
    }
}

/// <summary>0.36.0: who is out injured, from injury_manager (real records of the user's 2027/28 save, 12 Sep 2027).</summary>
public class SaveInjuryTests
{
    private const int Haifa = 893;
    private const uint Glazer = 57497, Toklomati = 137613;

    private static byte[] Block() => File.ReadAllBytes(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", "injury_manager-glazer-toklomati.bin"));

    private static readonly Dictionary<uint, (int, string)> Ours = new()
    {
        [Glazer] = (42058059, "Omri Glazer"), [Toklomati] = (2000188095, "Idan Toklomati"), [57366] = (42029692, "Saba"),
    };

    [Fact]
    public void TheListAndTheLogRead()
    {
        var now = SaveInjuries.Current(Block());
        Assert.Equal(3, now.Count);
        var g = now.Single(n => n.Dref == Glazer);
        Assert.Equal(("2027-09-18", "2027-10-04"), (g.BackFrom, g.BackBy));
        var log = SaveInjuries.Log(Block());
        Assert.Equal(11, log.Count);
        var t = log.Last(e => e.Dref == Toklomati);
        Assert.Equal(("2027-09-05", Haifa, true, 3), (t.Date, t.ClubRow, t.InMatch, t.Severity)); // v Bnei Yehuda, Major
        Assert.Equal(("2027-08-12", false, 3), log.Where(e => e.Dref == Glazer).Select(e => (e.Date, e.InMatch, e.Severity)).Last()); // training
    }

    [Fact]
    public void OnlyOurPlayersCount()
    {
        var ours = SaveInjuries.Ours(SaveInjuries.Current(Block()), SaveInjuries.Log(Block()), Ours, Haifa, "2027-09-12");
        Assert.Equal(new[] { "Idan Toklomati", "Omri Glazer" }, ours.Select(o => o.Name).OrderBy(x => x));
        var tok = ours.Single(o => o.FmId == 2000188095);
        Assert.Equal(("2027-09-05", "2027-09-22", true, (int?)3), (tok.Since, tok.BackFrom, tok.InMatch, tok.Severity));
        // His last injury at another club: not ours any more.
        Assert.Empty(SaveInjuries.Ours(SaveInjuries.Current(Block()), SaveInjuries.Log(Block()), Ours, 886, "2027-09-12"));
    }

    [Fact]
    public void TheHistoryTakesThemAndAScreenNamesThem()
    {
        var h = new History();
        h.Injuries.Add(new StoredInjury { SaveKey = "s", FmId = 42058059, Name = "Glazer", Description = "Shin splints", Since = "2027-08-17", ExpectedReturn = null });
        h.Injuries.Add(new StoredInjury { SaveKey = "s", FmId = 42029692, Name = "Saba", Description = "A twisted ankle", Since = "2027-09-01" });
        var save = SaveInjuries.Ours(SaveInjuries.Current(Block()), SaveInjuries.Log(Block()), Ours, Haifa, "2027-09-12");
        var known = new HashSet<int>(Ours.Values.Select(v => v.Item1));
        var r = Injuries.ApplySave(h, "s", save, known, "2027-09-12");
        Assert.Equal("done", r.Status);
        var glazer = h.Injuries.Single(i => i.FmId == 42058059);
        Assert.Equal(("Shin splints", "2027-08-17", "2027-09-18"), (glazer.Description, glazer.Since, glazer.ExpectedReturn)); // kept, return filled
        var tok = h.Injuries.Single(i => i.FmId == 2000188095);
        Assert.Equal((SaveInjuries.InMatchText, "2027-09-05", "2027-09-22"), (tok.Description, tok.Since, tok.ExpectedReturn));
        Assert.Equal("2027-09-12", h.Injuries.Single(i => i.FmId == 42029692).Recovered); // Saba isn't on the save's list: fit
        Assert.Equal("unchanged", Injuries.ApplySave(h, "s", save, known, "2027-09-12").Status);

        // The Medical Centre then names Toklomati's injury: the same one, not a second.
        Injuries.Apply(h, "s", new List<FMMatchData.Core.Screens.ScreenInjury> { new() { FmId = 2000188095, Name = "Toklomati", Description = "Moderately sprained ankle ligaments", Expected = "12 days - 4 weeks" } }, "2027-09-13");
        var named = h.Injuries.Where(i => i.FmId == 2000188095).ToList();
        Assert.Single(named);
        Assert.Equal(("Moderately sprained ankle ligaments", "2027-09-05", null), (named[0].Description, named[0].Since, named[0].Recovered));
    }
}

/// <summary>0.37.0: the squad list in game_db (the real list of the user's 2027/28 save, set in filler).</summary>
public class SaveSquadTests
{
    private static readonly uint[] List = { 21397, 36343, 57452, 57497, 65410, 94883, 148049, 148268, 166671, 175675, 177748, 57512, 137613, 57869, 112770, 57366, 126560, 57684, 123065, 151546, 218525, 57783, 70385, 48900, 57457, 174708, 31181, 131886 };

    private static Dictionary<uint, int> Ours() => new()
    {
        [57497] = 42058059, [57366] = 42029692, [57512] = 42058467, [94883] = 83261936, [126560] = 2000130356, [151546] = 2000248062,
        [137613] = 2000188095, [36343] = 19338024, [57452] = 42051397, [65410] = 48038601, [57869] = 42094193, [112770] = 2000051881,
        [57684] = 42074305, [123065] = 2000109819, [57783] = 42082430, [70385] = 53181718, [48900] = 29164969, [31181] = 16337125, [177748] = 2000360197,
    };

    private static void U32(List<byte> b, uint v) => b.AddRange(System.BitConverter.GetBytes(v));

    [Fact]
    public void TheListWithMostOfOurPlayersIsTheSquadAndPersonRecordsNameTheRest()
    {
        var b = new List<byte>();
        b.AddRange(new byte[5000]);
        // A decoy: a short list with a few of ours (a match day squad of another season, say).
        U32(b, 5); foreach (var d in new uint[] { 57497, 57366, 57512, 1, 2 }) U32(b, d);
        b.AddRange(new byte[3000]);
        b.AddRange(new byte[] { 0x14, 0x00, 0x04, 0x00, 0x00, 0x39 });
        U32(b, (uint)List.Length); foreach (var d in List) U32(b, d);
        b.AddRange(new byte[4000]);
        // The person record of a squad player who hasn't played: "00 02 40 18 04 00 00 00 dref fmid fmid".
        b.AddRange(new byte[] { 0x00, 0x02, 0x40, 0x18, 0x04, 0x00, 0x00, 0x00 }); U32(b, 218525); U32(b, 2000999001); U32(b, 2000999001);
        b.AddRange(new byte[2000]);
        var sq = SaveSquad.Scan(new MemoryStream(b.ToArray()), Ours())!;
        Assert.Equal(28, sq.Players.Count);
        Assert.Equal(19, sq.Known);
        Assert.Equal(2000999001, sq.Players.Single(p => p.Dref == 218525).FmId);
        Assert.Equal(42058059, sq.Players.Single(p => p.Dref == 57497).FmId);
        Assert.Equal(8, sq.Players.Count(p => p.FmId == 0));

        var stored = new StoredSquad { Players = { new StoredSquadPlayer { FmId = 42058059, Name = "Glazer" }, new StoredSquadPlayer { FmId = 62248917, Name = "Ratnik" } } };
        var (added, missing) = SaveSquad.Compare(sq, stored);
        Assert.Equal(new[] { "Ratnik" }, missing.Select(p => p.Name)); // sold — not in the save's squad
        Assert.Contains(2000999001, added);
        Assert.DoesNotContain(42058059, added);
    }

    // The list of every player under contract (the user's club-record.bin: 100 players, youth teams
    // included, loanees in left out) holds more of ours than the first team's — it's never the squad.
    private static readonly uint[] Contracted = { 106287, 299277, 300504, 300501, 300503, 300502, 299480, 21397, 298974, 45889, 299069, 299278, 299280, 299276, 299094, 57497, 57452, 148049, 94883, 36343, 57256, 54777, 218526, 57302, 20888, 57269, 218525, 299374, 207122, 223297, 299410, 299093, 299297, 35005, 106556, 35340, 299161, 137613, 148268, 77504, 299102, 299423, 57869, 57512, 57451, 89311, 77787, 112770, 48476, 106800, 299458, 299279, 299206, 65410, 299459, 126560, 299491, 54437, 72572, 58024, 177748, 57684, 123065, 95640, 327934, 57366, 299412, 166671, 299411, 299343, 57970, 103166, 299218, 299272, 299468, 299118, 299141, 178383, 189969, 300545, 234572, 299092, 299578, 299632, 301026, 301162, 301025, 301488, 151546, 301169, 300295, 300294, 300293, 300296, 300297, 57783, 301127, 300394, 300400, 31181 };

    [Fact]
    public void TheClubsWholeContractListIsNotTheSquad()
    {
        var ours = Ours();
        int fake = 2001000000;
        foreach (var d in Contracted.Where(d => !List.Contains(d)).Take(20)) ours[d] = fake++;
        var b = new List<byte>(new byte[2000]);
        U32(b, (uint)Contracted.Length); foreach (var d in Contracted) U32(b, d);
        b.AddRange(new byte[3000]);
        U32(b, (uint)List.Length); foreach (var d in List) U32(b, d);
        b.AddRange(new byte[2000]);
        var sq = SaveSquad.Scan(new MemoryStream(b.ToArray()), ours)!;
        Assert.Equal(28, sq.Players.Count);
        Assert.Contains(sq.Players, p => p.Dref == 175675); // in the first team, not on the contract list
        Assert.Single(sq.Candidates); // 100 players is past MaxCount: never a candidate
    }

    [Fact]
    public void TheSavesSquadOnlyAddsNamedPlayersAndNeverTakesOneOut()
    {
        var h = new History();
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-08-01", Players = { new StoredPlayer { Name = "Glazer", FmId = 42058059 } } });
        h.Players.Add(new PlayerProfile { Name = "Mordechai", FmId = 2000232394, Shirt = 41 });
        h.Squads.Add(new StoredSquad
        {
            SaveKey = "s", Club = "Maccabi Haifa",
            Players = { new StoredSquadPlayer { FmId = 2000365946, Name = "Raul Kumar" } }, // on loan here: not in the save's list
        });
        var list = new SaveSquadList { Players = { (57497u, 42058059), (1u, 2000232394), (2u, 2000308968), (3u, 2000999999), (4u, 0) } };
        var lineups = new Dictionary<int, string> { [2000308968] = "Amir" };

        var r = SaveSquad.Fill(h, "s", "Maccabi Haifa", list, lineups, "2027-09-13");
        Assert.Equal("done", r.Status);
        var sq = h.Squads.Single();
        Assert.Equal(new[] { "Raul Kumar", "Glazer", "Mordechai", "Amir" }, sq.Players.Select(p => p.Name));
        Assert.Equal(41, sq.Players.Single(p => p.Name == "Mordechai").Shirt);
        Assert.Contains("1 with no name yet", r.Log); // 2000999999: no name anywhere — not added

        Assert.Equal("unchanged", SaveSquad.Fill(h, "s", "Maccabi Haifa", list, lineups, "2027-09-14").Status);
    }

    [Fact]
    public void APlayerMissingFromTheSavesListWhoHasntPlayedThisSeasonLeavesTheSquad()
    {
        var h = new History();
        var listIds = Enumerable.Range(0, 16).Select(i => 2000100000 + i).ToList();
        var m = new StoredMatch { SaveKey = "s", Date = "2027-08-20" };
        m.Players.Add(new StoredPlayer { Name = "Raul Kumar", FmId = 2000365946 }); // bought this summer: played, not in the list
        h.Matches.Add(m);
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-03-01", Players = { new StoredPlayer { Name = "Dasa", FmId = 42017841 } } }); // last season only
        var sq = new StoredSquad { SaveKey = "s", Club = "Maccabi Haifa" };
        sq.Players.Add(new StoredSquadPlayer { FmId = 2000365946, Name = "Raul Kumar" });
        sq.Players.Add(new StoredSquadPlayer { FmId = 42017841, Name = "Eli Dasa" });
        sq.Players.Add(new StoredSquadPlayer { FmId = 0, Name = "No id" });
        foreach (var id in listIds) sq.Players.Add(new StoredSquadPlayer { FmId = id, Name = "P" + id });
        h.Squads.Add(sq);
        var list = new SaveSquadList();
        foreach (var id in listIds) list.Players.Add(((uint)id, id));

        var r = SaveSquad.Fill(h, "s", "Maccabi Haifa", list, new Dictionary<int, string>(), "2027-09-13");
        Assert.Equal("done", r.Status);
        Assert.DoesNotContain(sq.Players, p => p.Name == "Eli Dasa");
        Assert.Contains(sq.Players, p => p.Name == "Raul Kumar");
        Assert.Contains(sq.Players, p => p.Name == "No id");
        Assert.Equal("2027-09-13", sq.Former.Single(f => f.Name == "Eli Dasa").Until);

        // A list with too few known ids never takes anyone out.
        sq.Players.Add(new StoredSquadPlayer { FmId = 42017841, Name = "Eli Dasa" });
        var small = new SaveSquadList();
        foreach (var id in listIds.Take(5)) small.Players.Add(((uint)id, id));
        SaveSquad.Fill(h, "s", "Maccabi Haifa", small, new Dictionary<int, string>(), "2027-09-13");
        Assert.Contains(sq.Players, p => p.Name == "Eli Dasa");
    }

    /// <summary>0.42.4: the save's list leaves out this summer's signings — one who hasn't played yet stays.</summary>
    [Fact]
    public void ASummerSigningWhoHasntPlayedYetStays()
    {
        var h = new History();
        var listIds = Enumerable.Range(0, 16).Select(i => 2000100000 + i).ToList();
        var sq = new StoredSquad { SaveKey = "s", Club = "Maccabi Haifa", Started = "2027-07-02" };
        sq.Players.Add(new StoredSquadPlayer { FmId = 2000414314, Name = "Nevio Scherrer", Since = "2027-07-02" });
        sq.Players.Add(new StoredSquadPlayer { FmId = 2000999999, Name = "Late Signing", Since = "2027-08-30" });
        foreach (var id in listIds) sq.Players.Add(new StoredSquadPlayer { FmId = id, Name = "P" + id, Since = "2027-07-02" });
        h.Squads.Add(sq);
        h.Transfers.Add(new StoredTransfer { SaveKey = "s", Direction = "in", Date = "2027-07-01", Name = "Nevio Scherrer", Club = "Nice", Type = "Bought" });
        var list = new SaveSquadList();
        foreach (var id in listIds) list.Players.Add(((uint)id, id));

        SaveSquad.Fill(h, "s", "Maccabi Haifa", list, new Dictionary<int, string>(), "2027-09-13");
        Assert.Contains(sq.Players, p => p.Name == "Nevio Scherrer");
        Assert.Contains(sq.Players, p => p.Name == "Late Signing");
    }

    [Fact]
    public void NoListWithoutEnoughOfOurPlayers()
    {
        var b = new List<byte>(new byte[100]);
        U32(b, 6); foreach (var d in new uint[] { 57497, 57366, 57512, 94883, 7, 8 }) U32(b, d);
        b.AddRange(new byte[100]);
        Assert.Null(SaveSquad.Scan(new MemoryStream(b.ToArray()), Ours()));
    }
}

public class SaveShootoutAndScheduleTests
{
    private static SaveGoal G(int side, int kind, uint clock, int minute) => new() { Side = side, Kind = kind, Clock = clock, Minute = minute, Scorer = 1 };

    [Fact]
    public void ShootoutKicksAreNotGoalsOfTheMatch()
    {
        // Kiryat Shmona 1-1, 5-4 on penalties: two match goals, then nine shootout kicks (one missed each way + an extra miss).
        var f = new SaveFixture { HomeGoals = 1, AwayGoals = 1, HomePens = 5, AwayPens = 4 };
        f.Goals.Add(G(0, 0, 1000, 12));
        f.Goals.Add(G(1, 2, 20000, 70));
        uint c = 30000;
        foreach (var (side, kind) in new[] { (0, 2), (1, 2), (0, 2), (1, 3), (0, 2), (1, 2), (0, 3), (1, 2), (0, 2), (1, 2), (0, 2), (1, 3) })
            f.Goals.Add(G(side, kind, c++, 120));
        Assert.True(SaveFixtures.MarkShootout(f));
        Assert.Equal(1, f.Goals.Count(g => g.Counts && g.Side == 0));
        Assert.Equal(1, f.Goals.Count(g => g.Counts && g.Side == 1));
        Assert.False(f.Goals[1].Shootout);   // the match penalty stays a goal
    }

    [Fact]
    public void NoPensOrNumbersThatDontFitLeaveEveryRow()
    {
        var f = new SaveFixture { HomeGoals = 2, AwayGoals = 0 };
        f.Goals.Add(G(0, 0, 1, 10));
        f.Goals.Add(G(0, 2, 2, 50));
        Assert.False(SaveFixtures.MarkShootout(f));
        Assert.All(f.Goals, g => Assert.True(g.Counts));

        var odd = new SaveFixture { HomeGoals = 1, AwayGoals = 1, HomePens = 4, AwayPens = 2 };
        odd.Goals.Add(G(0, 0, 1, 10));
        odd.Goals.Add(G(1, 0, 2, 50));
        odd.Goals.Add(G(0, 2, 3, 120));
        Assert.False(SaveFixtures.MarkShootout(odd));
        Assert.All(odd.Goals, g => Assert.False(g.Shootout));
    }

    [Fact]
    public void TheNextMatchesComeFromUnplayedFixturesAndStopAtAnUnnamedClub()
    {
        var fx = new List<SaveFixture>
        {
            new() { HomeRow = 893, AwayRow = 885, Date = "2027-09-10", HomeGoals = 2, AwayGoals = 0 },   // played
            new() { HomeRow = 893, AwayRow = 885, Date = "2027-09-17" },
            new() { HomeRow = 900, AwayRow = 893, Date = "2027-09-21" },
            new() { HomeRow = 893, AwayRow = 950, Date = "2027-09-24" },                                 // a friendly
            new() { HomeRow = 893, AwayRow = 999, Date = "2027-09-28" },                                 // unnamed
            new() { HomeRow = 893, AwayRow = 885, Date = "2027-10-02" },
        };
        var heads = new List<SaveFrameHead>
        {
            new() { HomeRow = 893, AwayRow = 885, Date = "2027-09-17", Competition = "Ligat Ha'Al" },
            new() { HomeRow = 893, AwayRow = 950, Date = "2027-09-24", Competition = "Friendly", Friendly = true },
        };
        var names = new Dictionary<int, string> { [885] = "Beitar Jerusalem", [900] = "Hapoel Beer Sheva", [950] = "Riga FC" };
        var s = SaveSchedule.Upcoming(fx, heads, 893, "2027-09-13", r => names.TryGetValue(r, out var n) ? n : null, out var note)!;
        Assert.Equal(new[] { "Beitar Jerusalem", "Hapoel Beer Sheva" }, s.Fixtures.Select(f => f.Opponent));
        Assert.Equal("Ligat Ha'Al", s.Fixtures[0].Competition);
        Assert.Equal("away", s.Fixtures[1].Venue);
        Assert.Null(s.Fixtures[1].Competition);
        Assert.Contains("club #999", note);

        SaveSchedule.KeepStored(s, new[] { new StoredFixture { SaveKey = "s", Date = "2027-09-21", Opponent = "Hapoel Be'er-Sheva", Competition = "Ligat Ha'Al", Kickoff = "19:30" } });
        Assert.Equal("19:30", s.Fixtures[1].Kickoff);
        Assert.Equal("Ligat Ha'Al", s.Fixtures[1].Competition);
    }
}

public class SavePeopleTests
{
    private static byte[] Window(string name) => File.ReadAllBytes(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", name));

    private static SavePersonDetails? Read(string file, int fmId)
    {
        var b = Window(file);
        for (int i = 0; i + 20 < b.Length; i++)
            if (SaveSquad.PersonAt(b, i, b.Length) is { } p && p.FmId == fmId) return SavePeople.DetailsBefore(b, i, 0);
        return null;
    }

    [Fact]
    public void BirthDateNationAndFullNameComeFromThePersonRecord()
    {
        var glazer = Read("person-glazer.bin", 42058059)!;
        Assert.Equal("1996-03-11", glazer.BirthDate);
        Assert.Null(glazer.FullName);
        Assert.Equal(149, glazer.Nation);

        var zemura = Read("person-zemura.bin", 29164969)!;
        Assert.Equal("1999-11-14", zemura.BirthDate);
        Assert.Equal("Jordan Bhekithemba Zemura", zemura.FullName);
        Assert.Equal(50, zemura.Nation);

        // Lavi's name frame starts with a number, not ffffffff.
        var lavi = Read("person-lavi.bin", 42058467)!;
        Assert.Equal("1996-08-25", lavi.BirthDate);
        Assert.Equal(149, lavi.Nation);
    }

    [Fact]
    public void ProfilesAreFilledOnlyWhereEmptyAndNationsAreNamedFromKnownProfiles()
    {
        var h = new History();
        h.Players.Add(new PlayerProfile { Name = "Glazer", FmId = 42058059, Nation = "Israel" });
        h.Players.Add(new PlayerProfile { Name = "Neta Lavi", FmId = 42058467, BirthDate = "1996-08-26" });
        var m = new StoredMatch { SaveKey = "s", Date = "2027-08-20" };
        m.Players.Add(new StoredPlayer { Name = "Zemura", FmId = 29164969 });
        h.Matches.Add(m);
        var people = new[]
        {
            new SavePersonDetails { FmId = 42058059, BirthDate = "1996-03-11", Nation = 149 },
            new SavePersonDetails { FmId = 42058467, BirthDate = "1996-08-25", Nation = 149 },
            new SavePersonDetails { FmId = 29164969, BirthDate = "1999-11-14", FullName = "Jordan Bhekithemba Zemura", Nation = 50 },
            new SavePersonDetails { FmId = 2000999999, BirthDate = "2007-01-01", Nation = 149 },
        };
        var (r, changed) = SavePeople.Fill(h, "s", people, new Dictionary<int, string>());
        Assert.Equal("done", r.Status);
        Assert.Equal("1996-03-11", h.Players.Single(p => p.FmId == 42058059).BirthDate);
        Assert.Equal("1996-08-26", h.Players.Single(p => p.FmId == 42058467).BirthDate);   // what was there stays
        Assert.Equal("Israel", h.Players.Single(p => p.FmId == 42058467).Nation);         // row 149 = Israel, from Glazer
        var z = h.Players.Single(p => p.FmId == 29164969);
        Assert.Equal("Zemura", z.Name);
        Assert.Equal("Jordan Bhekithemba Zemura", z.FullName);
        Assert.Null(z.Nation);                                                            // row 50 isn't named yet
        Assert.DoesNotContain(h.Players, p => p.FmId == 2000999999);                      // nobody names him
        Assert.Contains("1 with no name yet", r.Log);
        Assert.Equal("unchanged", SavePeople.Fill(h, "s", people, new Dictionary<int, string>()).Result.Status);
    }
}

/// <summary>Cups from the save (0.38.0): fix_man's stage per fixture, and the rounds / groups SaveCups builds.</summary>
public class SaveCupsTests
{
    public SaveCupsTests() => ScreenGoldenTests.LoadCompetitions();

    private static byte[] FixMan()
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", "fix_man-maccabi-haifa-2026-27.bin.gz");
        using var gz = new GZipStream(File.OpenRead(path), CompressionMode.Decompress);
        using var ms = new MemoryStream();
        gz.CopyTo(ms);
        return ms.ToArray();
    }

    [Fact]
    public void EachStateCupRoundHasItsOwnStage()
    {
        var all = SaveFixtures.Between(FixMan(), "2026-07-01", "2027-06-30");
        // The user's State Cup: round of 32 on 4 Nov … the final against Hapoel Be'er Sheva (row 886) on 19 May
        // (not played yet in this slice — the save is from before 11 April).
        var final = all.Single(f => f.Date == "2027-05-19" && f.HomeRow == 893);
        Assert.Equal(0x17cd, final.Stage);
        Assert.Equal(886, final.AwayRow);
        Assert.False(final.Played);
        var stages = all.Where(f => f.HomeRow == 893 || f.AwayRow == 893).Where(f => f.Stage is >= 0x17c8 and <= 0x17cd).OrderBy(f => f.Date).Select(f => f.Stage).ToList();
        Assert.Equal(new List<int> { 0x17c8, 0x17c9, 0x17ca, 0x17cb, 0x17cc, 0x17cd }, stages);
        Assert.Equal(0x01d2, all.First(f => f.Date == "2026-08-29" && f.HomeRow == 893).Stage);   // a league game
    }

    private static SaveFixture Fx(int stage, string date, int home, int away, int? hg, int? ag, int? hp = null, int? ap = null) =>
        new() { Stage = stage, Date = date, HomeRow = home, AwayRow = away, HomeGoals = hg, AwayGoals = ag, HomePens = hp, AwayPens = ap };

    private static string? Name(int row) => row switch { 1 => "Maccabi Haifa", 2 => "Hapoel Be'er Sheva", 3 => "Maccabi Tel Aviv", 4 => "Hapoel Tel Aviv", 5 => "Beitar Jerusalem", 6 => "Bnei Sakhnin", 7 => "Ironi Tiberias", 8 => "Hapoel Haifa", _ => null };

    private static SaveCupsResult Build(IEnumerable<SaveFixture> fx, Func<string, (int, int)?>? score = null) =>
        SaveCups.Build(fx, new List<SaveFrameHead>(), 1, Name, _ => "State Cup", score ?? (_ => null), (_, _) => null);

    [Fact]
    public void ACupSemiFinalAndFinalBecomeRounds()
    {
        var fx = new List<SaveFixture>
        {
            Fx(10, "2027-04-07", 1, 2, 2, 0), Fx(10, "2027-04-08", 3, 4, 1, 1, 4, 3),   // semi-finals: one stage (the user's 0x17cc), a day apart
            Fx(12, "2027-05-19", 1, 3, 3, 2),
        };
        var r = Build(fx);
        Assert.Equal(2, r.Rounds.Count);
        Assert.Equal(2, r.Rounds[0].Ties.Count);
        Assert.Equal("sf", Competitions.CupRoundKey(r.Rounds[0].Stage, r.Rounds[0].Ties.Count));
        var pens = r.Rounds[0].Ties.Single(t => t.Home == "Maccabi Tel Aviv");
        Assert.True(pens.DecidedOnPenalties);
        Assert.Equal("home", pens.Winner);
        Assert.Equal("final", Competitions.CupRoundKey(r.Rounds[1].Stage, r.Rounds[1].Ties.Count));
        Assert.Equal((3, 2), (r.Rounds[1].Ties[0].HomeScore!.Value, r.Rounds[1].Ties[0].AwayScore!.Value));
    }

    [Fact]
    public void SemiFinalsOnDifferentDaysAreOneRoundAndOtherCountriesCupsAreLeftOut()
    {
        var fx = new List<SaveFixture>
        {
            Fx(40, "2027-11-20", 1, 2, 2, 0), Fx(41, "2027-11-27", 3, 4, 1, 0),   // the Toto Cup's semis: a stage each, a week apart
            Fx(42, "2027-12-08", 1, 3, 1, 0),
            Fx(50, "2027-11-20", 5, 6, 1, 0), Fx(51, "2027-12-01", 5, 7, 2, 0),   // a cup the club isn't in
        };
        var toto = new List<SaveFrameHead> { new() { HomeRow = 3, AwayRow = 4, Date = "2027-11-27", Competition = "Toto Cup" } };
        var r = SaveCups.Build(fx, toto, 1, Name, _ => "Toto Cup", _ => null, (_, _) => null);
        Assert.Equal(2, r.Rounds.Count);
        Assert.Equal("sf", Competitions.CupRoundKey(r.Rounds[0].Stage, r.Rounds[0].Ties.Count));
        Assert.Equal("final", Competitions.CupRoundKey(r.Rounds[1].Stage, r.Rounds[1].Ties.Count));
        var heads = new List<SaveFrameHead> { new() { HomeRow = 5, AwayRow = 6, Date = "2027-11-20", Competition = "DFB-Pokal" }, new() { HomeRow = 5, AwayRow = 7, Date = "2027-12-01", Competition = "DFB-Pokal" } };
        var other = SaveCups.Build(fx.Skip(3).ToList(), heads, 1, Name, _ => null, _ => null, (_, _) => null);
        Assert.Empty(other.Rounds);
        Assert.Empty(other.Notes);
    }

    [Fact]
    public void ARoundWithAClubNotNamedOrNotOurScoreIsSkipped()
    {
        var r = Build(new List<SaveFixture> { Fx(10, "2027-04-07", 1, 2, 2, 0), Fx(10, "2027-04-07", 3, 99, 1, 0) });
        Assert.Empty(r.Rounds);
        Assert.Contains(r.Notes, n => n.Contains("not named"));
        r = Build(new List<SaveFixture> { Fx(10, "2027-04-07", 1, 2, 2, 0), Fx(10, "2027-04-07", 3, 4, 1, 0) }, _ => (1, 0));
        Assert.Empty(r.Rounds);
        Assert.Contains(r.Notes, n => n.Contains("stored score"));
    }

    [Fact]
    public void AGroupStageBecomesATable()
    {
        var fx = new List<SaveFixture>
        {
            Fx(20, "2026-07-25", 1, 7, 5, 0), Fx(20, "2026-07-25", 6, 8, 1, 1),
            Fx(20, "2026-07-28", 7, 6, 0, 2), Fx(20, "2026-07-28", 8, 1, 0, 2),
            Fx(20, "2026-08-06", 1, 6, 4, 1), Fx(20, "2026-08-06", 7, 8, 1, 0),
        };
        var r = SaveCups.Build(fx, new List<SaveFrameHead>(), 1, Name, _ => "Toto Cup", _ => null, (_, _) => "Group C");
        Assert.Empty(r.Rounds);
        var g = Assert.Single(r.Groups);
        Assert.Equal("Group C", g.Group);
        Assert.True(g.IsGroup);
        Assert.Equal("Maccabi Haifa", g.Rows[0].Team);
        Assert.Equal(9, g.Rows[0].Points);
        Assert.Equal(4, g.Rows.Count);
    }

    [Fact]
    public void UefaLegsKeptAsTwoStagesAreOneTie()
    {
        var fx = new List<SaveFixture>
        {
            Fx(30, "2027-03-02", 5, 1, 2, 1), Fx(30, "2027-03-03", 3, 4, 0, 0), Fx(30, "2027-03-03", 2, 6, 1, 0), Fx(30, "2027-03-02", 7, 8, 3, 3),
            Fx(31, "2027-03-10", 1, 5, 4, 1), Fx(31, "2027-03-10", 4, 3, 1, 2), Fx(31, "2027-03-09", 6, 2, 2, 0), Fx(31, "2027-03-09", 8, 7, 1, 1),
        };
        var r = SaveCups.Build(fx, new List<SaveFrameHead>(), 1, Name, _ => "UEFA Champions League", _ => null, (_, _) => null);
        var round = Assert.Single(r.Rounds);
        Assert.Equal("Quarter-finals", round.Stage);
        var ours = round.Ties.Single(t => t.Away == "Maccabi Haifa");
        Assert.Equal((3, 5), (ours.AggregateHome!.Value, ours.AggregateAway!.Value));
        Assert.Equal("away", ours.Winner);
        var level = round.Ties.Single(t => t.Home == "Ironi Tiberias");
        Assert.Null(level.Winner);   // 4-4 on aggregate, no shootout read
    }

    /// <summary>0.42.2: the Europa League league phase — 24+ clubs, every club against a few — becomes one table.</summary>
    [Fact]
    public void AUefaLeaguePhaseBecomesOneTable()
    {
        static string? Club(int row) => row switch { 1 => "Maccabi Haifa", <= 40 => "Club " + row, _ => null };
        var fx = new List<SaveFixture>();
        // Two matchdays of 36 clubs (rows 1–36), each a stage of its own; we beat row 2, then draw with row 3.
        for (int k = 0; k < 18; k++) fx.Add(Fx(900, "2027-09-25", 1 + 2 * k, 2 + 2 * k, k == 0 ? 2 : 1, 0));
        fx.Add(Fx(901, "2027-10-02", 1, 3, 1, 1));
        fx.Add(Fx(901, "2027-10-02", 2, 4, 1, 0));
        for (int k = 2; k < 18; k++) fx.Add(Fx(901, "2027-10-02", 1 + 2 * k, 2 + 2 * k, 1, 0));
        var heads = fx.Select(f => new SaveFrameHead { HomeRow = f.HomeRow, AwayRow = f.AwayRow, Date = f.Date, Competition = "UEFA Europa League" }).ToList();
        var res = SaveCups.Build(fx, heads, 1, Club, _ => null, d => d == "2027-09-25" ? (2, 0) : (1, 1), (_, _) => null);
        var t = Assert.Single(res.LeaguePhases);
        Assert.Equal("UEFA Europa League", t.Competition);
        Assert.Equal(36, t.Rows.Count);
        var us = t.Rows.Single(r => r.Team == "Maccabi Haifa");
        Assert.Equal((2, 1, 1, 0, 3, 1, 4), (us.Played, us.Won, us.Drawn, us.Lost, us.GoalsFor, us.GoalsAgainst, us.Points));
        Assert.Empty(res.Rounds);   // the matchdays look knockout-shaped, but they aren't spring rounds

        // Not in it → no table; our score not the stored one → skipped with a note.
        Assert.Empty(SaveCups.Build(fx, heads, 99, Club, _ => null, _ => null, (_, _) => null).LeaguePhases);
        var wrong = SaveCups.Build(fx, heads, 1, Club, _ => null, _ => (0, 0), (_, _) => null);
        Assert.Empty(wrong.LeaguePhases);
        Assert.Contains(wrong.Notes, n => n.Contains("league phase"));
    }
}

/// <summary>Contracts from the save (0.40.0): the user's three players against FM's Contract screen.</summary>
public class SaveContractsTests
{
    private static SaveContract? Read(string file, int head = 2040)
    {
        var b = File.ReadAllBytes(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", file));
        return SaveContracts.Before(b, head, 0, 893);   // the player part starts at 2040 in each slice; 893 = Maccabi Haifa
    }

    /// <summary>0.42.3: most of the squad's blocks carry "01 00 01 00" (not 02) after the dates, or a
    /// non-zero byte after "ff 03 04 00 00 00" — only 5 of 34 contracts were read before.</summary>
    [Fact]
    public void ContractsWithOtherMarkersAreReadToo()
    {
        var a = Read("person-42082430.bin", 2036)!;      // 01 00 01 00
        Assert.Equal(("2027-06-11", "2030-05-31", (int?)27438), (a.Start, a.End, a.WeeklyPounds));
        var b = Read("person-2000248062.bin", 2036)!;    // "ff 03 04 00 00 00 02 …", 03 00 03 00
        Assert.Equal(("2027-06-01", "2032-05-31", (int?)6838), (b.Start, b.End, b.WeeklyPounds));
    }

    /// <summary>0.43.0: Dasa retired at the end of 2026/27 — his record's only contract block is the
    /// non-playing one ("00 00 00 40" after the dates, 29/5/2027–31/5/2028); a player has none.</summary>
    [Fact]
    public void ARetiredPlayersNonPlayingContractIsFound()
    {
        var dir = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save");
        var dasa = File.ReadAllBytes(Path.Combine(dir, "person-dasa.bin"));
        Assert.Equal(((uint, int)?)(57256u, 42017841), SaveSquad.PersonAt(dasa, 2036, dasa.Length));   // "00 22 40 18 04 …"
        Assert.Equal("2027-05-29", SaveContracts.NonPlayingSince(dasa, 2036, 0));
        Assert.Null(SaveContracts.Before(dasa, 2036, 0, 893));
        foreach (var (file, head) in new[] { ("person-42082430.bin", 2036), ("person-glazer.bin", 2040), ("person-shtaifman.bin", 2036) })
            Assert.Null(SaveContracts.NonPlayingSince(File.ReadAllBytes(Path.Combine(dir, file)), head, 0));
    }

    /// <summary>0.43.0: a head ending "05 00 00 00" (Shtaifman) is a person too — his details and contract were never read.</summary>
    [Fact]
    public void AHeadWithFiveIsAPersonToo()
    {
        var b = File.ReadAllBytes(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", "person-shtaifman.bin"));
        Assert.Equal(((uint, int)?)(218525u, 2000515602), SaveSquad.PersonAt(b, 2036, b.Length));
        var c = Read("person-shtaifman.bin", 2036)!;
        Assert.Equal(("2016-07-01", "2031-05-31", (int?)206), (c.Start, c.End, c.WeeklyPounds));
    }

    [Fact]
    public void ContractDatesAndWageAgreeWithFmsScreen()
    {
        var glazer = Read("person-glazer.bin")!;
        Assert.Equal(("2026-06-08", "2029-05-31", (int?)12017), (glazer.Start, glazer.End, glazer.WeeklyPounds));
        var lavi = Read("person-lavi.bin")!;
        Assert.Equal(("2026-06-11", "2029-05-31", (int?)24040), (lavi.Start, lavi.End, lavi.WeeklyPounds));
        var zemura = Read("person-zemura.bin")!;
        Assert.Equal(("2027-07-01", "2031-05-31", (int?)26703), (zemura.Start, zemura.End, zemura.WeeklyPounds));
        Assert.Equal("€727K p/a", SaveContracts.WageText(12017, 1.1641));
        Assert.Equal("€1.45M p/a", SaveContracts.WageText(24040, 1.164101));
        Assert.Equal("€1.61M p/a", SaveContracts.WageText(26703, 1.164101));
        Assert.Equal("31/5/2029", SaveContracts.Shown("2029-05-31"));
    }
}

/// <summary>League top scorers from the save (0.38.0).</summary>
public class SaveScorersTests
{
    private static SaveMatchFrame Frame(int home, int away, string date, params (uint Dref, int Side, string Last)[] people)
    {
        var f = new SaveMatchFrame { HomeRow = home, AwayRow = away, Date = date, Competition = "Ligat ha'Al" };
        foreach (var p in people)
        {
            f.People[p.Dref] = new SavePerson { Dref = p.Dref, FmId = (int)p.Dref + 1000, First = "A.", Last = p.Last };
            f.Lineup.Add(new SaveLineupEntry { Dref = p.Dref, Side = p.Side, StartMask = 1 });
        }
        return f;
    }

    private static SaveFixture Fx(int stage, int home, int away, string date, int hg, int ag, params SaveGoal[] goals)
    {
        var f = new SaveFixture { Stage = stage, HomeRow = home, AwayRow = away, Date = date, HomeGoals = hg, AwayGoals = ag };
        f.Goals.AddRange(goals);
        return f;
    }

    [Fact]
    public void GoalsCountForTheScorerButNotOwnGoalsOrMisses()
    {
        var frames = new List<SaveMatchFrame>
        {
            Frame(1, 2, "2026-08-22", (10, 0, "Mohamed"), (11, 0, "Kinda"), (20, 1, "Gomez")),
            Frame(2, 1, "2026-08-29", (20, 0, "Gomez"), (10, 1, "Mohamed")),
        };
        var fixtures = new List<SaveFixture>
        {
            Fx(5, 1, 2, "2026-08-22", 3, 1,
                new SaveGoal { Scorer = 10, Assist = 11, Side = 0, Kind = 0 },
                new SaveGoal { Scorer = 10, Side = 0, Kind = 2 },
                new SaveGoal { Scorer = 20, Side = 0, Kind = 0 },          // an own goal: Gomez plays for the away side
                new SaveGoal { Scorer = 20, Side = 1, Kind = 0 },
                new SaveGoal { Scorer = 20, Side = 1, Kind = 3 }),         // a missed penalty
            Fx(5, 2, 1, "2026-08-29", 0, 1, new SaveGoal { Scorer = 10, Side = 1, Kind = 0 }),
            Fx(5, 3, 4, "2026-08-29", 1, 0, new SaveGoal { Scorer = 99, Side = 0, Kind = 0 }),   // same stage, no frame
            Fx(9, 1, 3, "2026-10-14", 5, 0, new SaveGoal { Scorer = 10, Side = 0, Kind = 0 }),   // a cup game
        };
        var r = SaveScorers.Build(fixtures, frames, "Ligat ha'Al");
        Assert.Equal(3, r.Games);
        Assert.Equal(1, r.Unnamed);
        var top = r.Rows[0];
        Assert.Equal(("A. Mohamed", 3, 1, 1), (top.Name, top.Goals, top.Penalties, top.ClubRow));
        Assert.Equal(1, r.Rows.Single(x => x.Name == "A. Kinda").Assists);
        Assert.Equal(1, r.Rows.Single(x => x.Name == "A. Gomez").Goals);
    }
}

public class SaveClubIdsTests
{
    private static byte[] Hex(string s) => System.Linq.Enumerable.ToArray(System.Linq.Enumerable.Select(s.Split(' ', System.StringSplitOptions.RemoveEmptyEntries), h => System.Convert.ToByte(h, 16)));

    [Fact]
    public void GroundsGiveEachClubsRowAndId()
    {
        // As play_fixture_manager holds them (the user's 2027/28 save): Roazhon Park → Rennes and
        // Rennes B, Haifa International Stadium → Maccabi Haifa and Hapoel Haifa, Rajko Mitić
        // (a newer club's id, tag 0b), and one row read with two ids — left out.
        var b = Hex(
            "52 6f 61 7a 68 6f 6e 03 02 dd 02 00 00 02 74 03 00 00 00 00 01 2b 02 00 00 74 03 00 00 00 " +
            "03 02 59 06 00 00 02 d5 07 00 00 00 00 01 92 05 00 00 d5 07 00 00 00 0b 02 77 01 01 00 02 fa 2a ec 02 " +
            "53 74 61 64 69 75 6d 03 02 7d 03 00 00 02 45 04 00 00 00 00 01 cb 02 00 00 45 04 00 00 00 " +
            "03 02 da 90 00 00 02 db 7a 41 77 0b 00 01 70 05 00 00 a3 07 00 00 00 " +
            "03 02 10 00 00 00 02 20 00 00 00 00 00 01 03 02 10 00 00 00 02 21 00 00 00 00 00 01");
        var map = SaveClubIds.Of(b);
        Assert.Equal(884, map[733]);
        Assert.Equal(2005, map[1625]);
        Assert.Equal(1093, map[893]);
        Assert.Equal(0x77417adbL, map[37082]);
        Assert.False(map.ContainsKey(16));
        Assert.Equal(4, map.Count);
    }

    [Fact]
    public void WorldDatabaseGivesEveryTeamsRowAndId()
    {
        // game_db's team records as the user's clubs research found them: Riga (a first team — empty
        // names), FC Džiugas B (named B team), and a look-alike whose ids differ — not a team.
        var b = Hex(
            "00 64 ff 24 b0 49 00 00 00 00 00 00 00 00 00 00 00 00 38 4b 00 00 60 fb cd 02 60 fb cd 02 0a 00 05 e0 " +
            "64 ff 24 9c 1a 00 00 0d 00 00 00 46 43 20 44 c5 be 69 75 67 61 73 20 42 00 0a 00 00 00 44 c5 be 69 75 67 61 73 20 42 00 " +
            "3d 4b 00 00 7a 05 ce 02 7a 05 ce 02 0a 00 00 2e " +
            "64 ff 24 01 00 00 00 00 00 00 00 00 00 00 00 00 00 05 00 00 00 07 00 00 00 08 00 00 00 0a 00 00 00");
        var map = SaveClubIds.FromGameDb(new MemoryStream(b));
        Assert.Equal(47053664, map[19256]);
        Assert.Equal(47056250, map[19261]);
        Assert.Equal(2, map.Count);
    }

    [Fact]
    public void WorldDatabaseNamesEveryClub()
    {
        // A club record starts with its names and ends with "<club> <FM id> <FM id> 00 …", the next
        // record's names 35 bytes after the first id (the user's clubs research: Riga FC's id
        // 47053664 comes right before FK Panevėžys's names).
        var s = new MemoryStream();
        void U32(uint v) => s.Write(BitConverter.GetBytes(v));
        void Names(string a, string b)
        {
            var x = System.Text.Encoding.UTF8.GetBytes(a); var y = System.Text.Encoding.UTF8.GetBytes(b);
            U32((uint)x.Length); s.Write(x); U32((uint)y.Length); s.Write(y);
        }
        void End(uint id) { U32(0x4bb0); U32(id); U32(id); s.Write(new byte[27]); }
        s.Write(new byte[40]);
        End(47052704);                       // the club before — no names seen for it
        Names("Riga FC", "Riga");
        s.Write(new byte[120]);
        End(47053664);
        Names("FK Panevėžys", "Panevėžys");  // the next club: its id isn't in the slice
        s.Write(new byte[60]);
        // Riga's team record: row 19256 = 47053664.
        s.Write(Hex("64 ff 24 b0 49 00 00 00 00 00 00 00 00 00 00 00 00 38 4b 00 00 60 fb cd 02 60 fb cd 02 0a 00"));
        s.Write(new byte[300]);
        var t = SaveClubIds.ScanGameDb(new MemoryStream(s.ToArray()));
        Assert.Equal(("Riga FC", "Riga"), t.Names[47053664]);
        Assert.Equal("Riga FC", t.NameOf(19256));
        Assert.False(t.Names.ContainsKey(47052704));
        Assert.Single(t.Names);
    }
}
