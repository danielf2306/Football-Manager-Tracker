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
