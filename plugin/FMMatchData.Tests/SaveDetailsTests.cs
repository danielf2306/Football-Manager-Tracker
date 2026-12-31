using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Save;
using Xunit;

/// <summary>
/// Players' details and the opposing manager from the save (0.38.0), on the user's own Netanya and
/// Hadera match frames. The dates, nations and managers are the ones the app holds for the same
/// players and matches (FM's own profile and report screens gave them).
/// </summary>
public class SaveDetailsTests
{
    private const int Haifa = 893;

    internal static byte[] Fixture(string name)
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", "save", name);
        if (!name.EndsWith(".gz")) return File.ReadAllBytes(path);
        using var gz = new GZipStream(File.OpenRead(path), CompressionMode.Decompress);
        using var ms = new MemoryStream();
        gz.CopyTo(ms);
        return ms.ToArray();
    }

    private static List<SaveMatchFrame> Frames() => SaveMatchFrames.Of(Fixture("match_stats_cfg-netanya-hadera.zst"), Haifa);

    [Theory]
    [InlineData(42058059, "1996-03-11", 775, 790)]      // Glazer
    [InlineData(2000109819, "2004-10-02", 800, 775)]    // Krupskyi, Ukraine
    [InlineData(62248917, "2003-12-23", 795, 0)]        // Ratnik, Slovenia
    [InlineData(37064804, "1998-03-19", 387, 784)]      // Pinas, Suriname + Netherlands
    [InlineData(63023511, "1994-12-05", 794, 0)]        // Duda, Slovakia
    [InlineData(83261936, "2002-12-30", 788, 0)]        // Brazão, Portugal
    [InlineData(19338024, "2000-04-27", 1651, 0)]       // Bruninho (a common name shifts the record), Brazil
    [InlineData(2000188095, "2004-08-09", 775, 7)]      // Toklomati, Israel + Benin
    [InlineData(2000051881, "2002-09-19", 796, 0)]      // Lorenzo, Spain
    public void BirthDateAndNationsOfOurPlayers(int fmId, string born, int nation, int second)
    {
        var d = SaveDetails.Of(Frames(), Haifa).Single(x => x.FmId == fmId);
        Assert.Equal((born, nation, second), (d.BirthDate, d.NationId, d.SecondNationId));
    }

    [Fact]
    public void EveryoneInTheSquadHasADateAndTheHeightIsTheProfilesOne()
    {
        var details = SaveDetails.Of(Frames(), Haifa);
        Assert.Equal(24, details.Count);   // everyone in our two matchday squads
        Assert.Equal("", string.Join(" / ", details.Where(d => !(d.BirthDate != null && d.NationId > 0 && d.Height is > 160 and < 200)).Select(d => $"{d.Name} {d.FmId} {d.BirthDate} {d.NationId} {d.Height}")));
        Assert.Equal(177, details.Single(d => d.FmId == 83261936).Height);   // fixture fm27-player-profile-brazao: 177 cm
        Assert.DoesNotContain(details, d => d.FmId == 7861671);              // their manager isn't our player
    }

    [Fact]
    public void EachSidesManagerAndTheStage()
    {
        var f = Frames();
        SavePerson P(SaveMatchFrame m, uint? d) => m.People[d!.Value];
        Assert.Equal("Ronny Levy", P(f[0], f[0].HomeManager).Name);
        Assert.Equal("Niso Avitan", P(f[1], f[1].HomeManager).Name);
        // The other side of the same rule: the user himself manages Haifa, away in both.
        Assert.Equal(f[0].AwayManager, f[1].AwayManager);
        Assert.DoesNotContain(f[0].Lineup, e => e.Dref == f[0].AwayManager);
        Assert.Equal("R. Levy", SaveManagers.Display(P(f[0], f[0].HomeManager)));
        Assert.Equal(new[] { "Upper Playoffs", "Semi Final" }, f.Select(x => x.Stage));

        var fx = SaveFixtures.Of(Fixture("fix_man-maccabi-haifa-2026-27.bin.gz"), Haifa).Single(x => x.Date == "2027-04-07");
        Assert.Equal("N. Avitan", SaveReader.Build(fx, f[1], new List<SaveTeamStatLine>(), Haifa, _ => "Hapoel Hadera").OpponentManager);
    }

    private static SaveMatch M(string date, string? boss) => new() { Date = date, Opponent = "Club " + date, OpponentRow = 1, GoalsFor = 1, GoalsAgainst = 0, OpponentManager = boss };
    private static StoredMatch S(string date, string? boss, bool inferred = false) => new() { SaveKey = "s", Id = date, Date = date, Opponent = "Club " + date, GoalsFor = 1, GoalsAgainst = 0, OpponentManager = boss, ManagerInferred = inferred ? true : null };

    [Fact]
    public void ManagersAreUsedOnlyOnceTheReportsAgree()
    {
        var matches = new List<SaveMatch> { M("2027-08-01", "R. Levy"), M("2027-08-08", "T. Henry"), M("2027-08-15", "E. Barda"), M("2027-08-22", "V. Dambrauskas") };
        var stored = new List<StoredMatch> { S("2027-08-01", "R. Levy"), S("2027-08-08", "T. Henry"), S("2027-08-15", "E. Barda"), S("2027-08-22", null) };
        Assert.StartsWith("3 of 3", SaveManagers.Check(matches, stored));
        var filled = SaveFill.Apply(stored[3], matches[3], new Dictionary<int, string>());
        Assert.Contains("their manager", filled);
        Assert.Equal("V. Dambrauskas", stored[3].OpponentManager);
        // A report's own man stays; one inferred from the other meetings gives way.
        var kept = S("2027-08-22", "A. Other"); SaveFill.Apply(kept, matches[3], new Dictionary<int, string>());
        Assert.Equal("A. Other", kept.OpponentManager);
        var guess = S("2027-08-22", "A. Other", inferred: true); SaveFill.Apply(guess, matches[3], new Dictionary<int, string>());
        Assert.Equal(("V. Dambrauskas", (bool?)null), (guess.OpponentManager, guess.ManagerInferred));

        // Too few to compare, or the wrong men: none is used.
        Assert.StartsWith("not used", SaveManagers.Check(matches, stored.Take(2).ToList()));
        Assert.All(matches, m => Assert.Null(m.OpponentManager));
        var wrong = new List<SaveMatch> { M("2027-08-01", "X. Assistant"), M("2027-08-08", "T. Henry"), M("2027-08-15", "E. Barda"), M("2027-08-22", "V. Dambrauskas") };
        Assert.StartsWith("not used", SaveManagers.Check(wrong, new List<StoredMatch> { S("2027-08-01", "R. Levy"), S("2027-08-08", "T. Henry"), S("2027-08-15", "E. Barda"), S("2027-08-22", "V. Dambrauskas") }));
    }

    [Fact]
    public void DetailsFillOnlyWhatIsEmptyAndListWhatDiffers()
    {
        var h = new History();
        h.Players.Add(new PlayerProfile { Name = "Glazer", FmId = 42058059 });
        h.Players.Add(new PlayerProfile { Name = "Y. Levi", FmId = 2000231529, BirthDate = "2005-08-01", Nation = "Israel" });
        h.Players.Add(new PlayerProfile { Name = "Cornud", FmId = 48038601, BirthDate = "1996-12-12", Nation = "France" });
        h.Players.Add(new PlayerProfile { Name = "Jebara", FmId = 2000130356, Nation = "Sweden" });
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-04-07", Players = { new StoredPlayer { Name = "Don", FmId = 12093350 } } });
        var details = SaveDetails.Of(Frames(), Haifa);
        var res = SaveDetails.Apply(h, "s", details);

        var glazer = h.Players.Single(p => p.FmId == 42058059);
        Assert.Equal(("1996-03-11", "Israel", 192), (glazer.BirthDate, glazer.Nation, glazer.Height));
        // The app and the save disagree: the stored date stays and the difference is named.
        Assert.Equal("2005-08-01", h.Players.Single(p => p.FmId == 2000231529).BirthDate);
        Assert.Contains(res.Differences, d => d.Player == "Y. Levi" && d.Field == "born" && d.Stored == "2005-08-01" && d.InSave == "2005-08-15");
        // The same two nations the other way round are no difference; the missing one is filled.
        var cornud = h.Players.Single(p => p.FmId == 48038601);
        Assert.Equal(("France", "Israel"), (cornud.Nation, cornud.SecondNation));
        Assert.DoesNotContain(res.Differences, d => d.Player == "Cornud");
        Assert.Contains(res.Differences, d => d.Player == "Jebara" && d.Field == "nation");
        Assert.Null(h.Players.Single(p => p.FmId == 2000130356).SecondNation);
        // A player the save's matches name gets a card under that name; one they don't, none.
        Assert.Equal("Ivory Coast", h.Players.Single(p => p.FmId == 12093350).Nation);
        Assert.Equal(5, h.Players.Count);

        var again = SaveDetails.Apply(h, "s", details);
        Assert.Empty(again.Filled);
        Assert.Equal(res.Differences.Count, again.Differences.Count);
        var wire = SaveDetails.Wire(h, details).Single(w => (int)w["fm_id"]! == 2000231529);
        Assert.Equal(("Y. Levi", "2005-08-15"), ((string)wire["name"]!, (string)wire["birth_date"]!));
    }

    [Fact]
    public void ANationIsLearntFromTwoProfilesThatAgree()
    {
        var details = new List<SavePlayerDetail> { new() { FmId = 1, NationId = 555 }, new() { FmId = 2, NationId = 555 }, new() { FmId = 3, NationId = 555, Name = "New" }, new() { FmId = 4, NationId = 556 } };
        var h = new History();
        h.Players.Add(new PlayerProfile { Name = "A", FmId = 1, Nation = "Latvia" });
        Assert.False(SaveNations.Names(h, details).ContainsKey(555));
        h.Players.Add(new PlayerProfile { Name = "B", FmId = 2, Nation = "Latvia" });
        Assert.Equal("Latvia", SaveNations.Names(h, details)[555]);
        h.Players[1].Nation = "Estonia";
        Assert.False(SaveNations.Names(h, details).ContainsKey(555));
    }

    [Fact]
    public void GameDbBirthDatesAreBelievedOnlyWhenEveryKnownOneIsRight()
    {
        uint Raw(string d) => (uint)((DateTime.Parse(d) - new DateTime(1, 1, 1)).Days * 1440);
        var born = Enumerable.Range(1, 9).ToDictionary(i => (uint)i, i => $"2000-01-{i:00}");
        var read = born.ToDictionary(kv => kv.Key, kv => (FmId: (int)kv.Key + 100, Raw: Raw(kv.Value)));
        read[50] = (150, Raw("2006-01-24"));
        var list = new SaveSquadList();
        SaveSquad.Births(list, read, born);
        Assert.Equal("2006-01-24", list.Births[150]);
        Assert.Equal(9, list.BirthsChecked);

        read[3] = (103, Raw("2001-05-05"));
        var no = new SaveSquadList();
        SaveSquad.Births(no, read, born);
        Assert.Empty(no.Births);
    }
}
