using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>0.12.0: a player's profile and the Medical Centre, read from real FM27 dumps (fixtures/).</summary>
public class ProfileInjuryTests
{
    /// <summary>A dump as the plugin would read it: only the lines its filters keep.</summary>
    internal static List<BindingLine> Dump(string name)
    {
        using var gz = new GZipStream(File.OpenRead(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData.Tests", "fixtures", name + ".txt.gz")), CompressionMode.Decompress);
        using var reader = new StreamReader(gz, Encoding.UTF8);
        return Bindings.Parse(reader.ReadToEnd()).Where(l => Bindings.LineFilter.IsMatch(l.Path) || ProfileParser.ExtraFilter.IsMatch(l.Path) || ClubPageParser.Filter.IsMatch(l.Path)).ToList();
    }

    [Fact]
    public void ThePlayerProfileHeader()
    {
        var p = ProfileParser.ParseProfile(Dump("fm27-player-profile-dasa"))!;
        Assert.Equal((42017841L, "Eli Dasa", "Elazar Dasa"), (p.FmId, p.Name, p.FullName));
        Assert.Equal("Israel", p.Nation);
        Assert.Equal(33, p.Age);
        Assert.StartsWith("1992-", p.BirthDate);
        Assert.Equal(2, p.Shirt);
        Assert.Equal("Defender/Wing-Back (Right)", p.PositionsText);
        Assert.Equal(new[] { "RB", "RWB" }, p.Positions);
        Assert.Equal(177, p.Height);
        Assert.Equal("Maccabi Haifa", p.Club);
        Assert.Equal(("31/5/2028", "€545K p/a", "€350K - €550K"), (p.ContractEnd, p.Wage, p.Value));
        Assert.Equal(("Very Strong", "Reasonable"), (p.RightFoot, p.LeftFoot));
        Assert.Equal("81 caps / 1 goal", p.Caps);
        // The Medical Centre isn't a profile, and the profile has no injury rows.
        Assert.Null(ProfileParser.ParseProfile(Dump("fm27-medical-centre")));
    }

    [Fact]
    public void TheHeaderAfterAnFmUpdateMovedItALevel()
    {
        // An FM27 update put the header's fields under ".../4/" instead of ".../3/".
        var p = ProfileParser.ParseProfile(Dump("fm27-player-profile-brazao"))!;
        Assert.Equal((83261936L, "Pedro Brazão", "Pedro David Brazão Teixeira"), (p.FmId, p.Name, p.FullName));
        Assert.Equal(("Portugal", 23, 30, "Maccabi Haifa"), (p.Nation, p.Age, p.Shirt, p.Club));
        Assert.Equal("2002-12-30", p.BirthDate);
        Assert.Equal("Attacking Midfielder (Right, Left, Center)", p.PositionsText);
        Assert.Equal(177, p.Height);
        Assert.Equal(("31/5/2029", "€533K p/a", "€950K - €2.3M"), (p.ContractEnd, p.Wage, p.Value));
        Assert.Equal(("Reasonable", "Very Strong"), (p.RightFoot, p.LeftFoot));
        Assert.Equal("No Caps", p.Caps);
    }

    [Theory]
    [InlineData("Defender/Wing-Back (Right)", new[] { "RB", "RWB" })]
    [InlineData("Defender (Right, Centre), Defensive Midfielder", new[] { "RB", "CB", "CDM" })]
    [InlineData("Attacking Midfielder (Left), Striker (Centre)", new[] { "LW", "ST" })]
    [InlineData("Goalkeeper", new[] { "GK" })]
    public void LongPositionNames(string text, string[] codes) => Assert.Equal(codes, ProfileParser.LongPositions(text));

    [Fact]
    public void TheMedicalCentreInjuries()
    {
        var list = ProfileParser.ParseInjuries(Dump("fm27-medical-centre"));
        Assert.Equal(4, list.Count);
        var kayouf = list.Single(i => i.FmId == 42083315);
        Assert.Equal((42083315L, "Shareef Kayouf", "A ruptured Achilles tendon"), (kayouf.FmId, kayouf.Name, kayouf.Description));
        Assert.Equal(("5 months", "6 - 8 months", 187), (kayouf.Duration, kayouf.Expected, kayouf.ReturnDays));
        Assert.Contains(list, i => i.Description == "A torn PCL");
        Assert.Empty(ProfileParser.ParseInjuries(Dump("fm27-player-profile-dasa")));
    }

    [Fact]
    public void AClubPageNamesTheClubWithItsId()
    {
        // The title bar, the card's id and the card's own name all say Hapoel Haifa.
        Assert.Equal(("Hapoel Haifa", 1087L), ClubPageParser.Parse(Dump("fm27-club-page-hapoel-haifa")));
        // No club page on screen (a player's profile over the squad list): nothing is learnt.
        Assert.Null(ClubPageParser.Parse(Dump("fm27-player-profile-dasa")));
        // A card naming another club than the title bar never counts.
        var lines = Dump("fm27-club-page-hapoel-haifa").Where(l => !l.Path.Contains("/BindingVariables2/4/4/0/2/Team/Name")).ToList();
        Assert.Null(ClubPageParser.Parse(lines));
    }

    [Fact]
    public void TheNextOpponentsIdGoesToTheNextFixture()
    {
        var h = new History();
        h.Fixtures.Add(new StoredFixture { SaveKey = "a", Date = "2026-08-24", Opponent = "Sturm Graz" });
        h.Fixtures.Add(new StoredFixture { SaveKey = "a", Date = "2026-08-30", Opponent = "Hapoel Tel-Aviv" });
        Assert.Equal("Sturm Graz", ClubIdLearning.NextOpponent(h, "a", 555, "2026-08-20"));
        Assert.Null(ClubIdLearning.NextOpponent(h, "a", 555, null));
        Assert.Null(ClubIdLearning.NextOpponent(h, "b", 555, "2026-08-20"));
        // Already known, or the id is another club's, or the fixture is far off: nothing.
        h.ClubIds[ClubKey.Of("Someone Else")] = 555;
        Assert.Null(ClubIdLearning.NextOpponent(h, "a", 555, "2026-08-20"));
        h.ClubIds.Clear();
        h.ClubIds[ClubKey.Of("Sturm Graz")] = 9;
        Assert.Null(ClubIdLearning.NextOpponent(h, "a", 555, "2026-08-20"));
        h.ClubIds.Clear();
        Assert.Null(ClubIdLearning.NextOpponent(h, "a", 555, "2026-07-01"));
        // A built-in id that disagrees wins.
        Assert.Null(ClubIdLearning.NextOpponent(h, "a", 555, "2026-08-25"));
    }

    [Fact]
    public void TheSquadListNamesItsClub()
    {
        // FM27 keeps the squad list bound under a profile; the frame above it names whose it is.
        var squad = SquadParser.ParseSquad(Dump("fm27-player-profile-dasa"))!;
        Assert.Equal("Maccabi Haifa", squad.Team);
        Assert.True(squad.Players.Count > 20);
    }

    [Fact]
    public void ProfileReadsFillHisDetailsAndSayWhatChanged()
    {
        var h = new History { Players = { new PlayerProfile { Name = "Dasa", FmId = 42017841, Position = "RWB", Shirt = 22 } } };
        var p = ProfileParser.ParseProfile(Dump("fm27-player-profile-dasa"))!;
        var changed = Profiles.ApplyScreen(h, p, "2026-11-02");
        var d = h.Players.Single();
        Assert.Equal(("RWB", "RB", 2, "Israel", 177), (d.Position, d.SecondaryPositions, d.Shirt, d.Nation, d.Height)); // RWB stays primary
        Assert.Contains("#2", changed);
        Assert.Contains("Israel", changed);
        Assert.Empty(Profiles.ApplyScreen(h, p, "2026-11-03"));
    }

    [Fact]
    public void InjuriesOpenOnceAndCloseWhenHePlaysOrTimePasses()
    {
        var h = new History();
        var list = ProfileParser.ParseInjuries(Dump("fm27-medical-centre"));
        var r = Injuries.Apply(h, "s1", list, "2026-11-02");
        Assert.Equal("done", r.Status);
        Assert.Equal(("Injuries saved", "neg"), (r.Toasts.Single().Title, r.Toasts.Single().Tone));
        Assert.Equal(4, h.Injuries.Count);
        Assert.Equal("2027-05-08", h.Injuries.First(i => i.FmId == 42083315).ExpectedReturn);
        Assert.Equal("unchanged", Injuries.Apply(h, "s1", list, "2026-11-02").Status);

        // A few days on: a shorter return estimate updates the open injury, no new one.
        list.Single(i => i.FmId == 42083315).ReturnDays = 150;
        Assert.Equal("done", Injuries.Apply(h, "s1", list, "2026-11-20").Status);
        Assert.Equal(4, h.Injuries.Count);

        // He plays → back; another is past his return date → back too.
        h.Matches.Add(new StoredMatch { SaveKey = "s1", Date = "2026-12-01", Players = { new StoredPlayer { Name = "Kayouf", FmId = 42083315, Minutes = 30 } } });
        Assert.Equal(3, Injuries.Current(h, "s1", "2026-12-02").Count);
        Assert.Equal("2026-12-01", h.Injuries.First(i => i.FmId == 42083315).Recovered);
        Assert.Empty(Injuries.Current(h, "s1", "2027-12-31"));
    }

    private static ScreenInjury Row(long id, string what, string? duration = null, string? expected = null, int? days = null, bool marked = false) =>
        new() { FmId = id, Name = "P" + id, Description = what, Duration = duration, Expected = expected, ReturnDays = days, Marked = marked };

    [Fact]
    public void AnInjuryHistoryIsNotWhoIsOutNow()
    {
        Assert.Equal(4, Injuries.CurrentRows(ProfileParser.ParseInjuries(Dump("fm27-medical-centre"))).Count);
        // One player with several injuries at once: a history — only rows FM gives an estimate for stay.
        var read = new List<ScreenInjury> { Row(1, "Flu"), Row(1, "A tight calf"), Row(2, "A cold"), Row(3, "A groin strain", expected: "2 - 3 weeks", days: 16) };
        Assert.Equal(new long[] { 3 }, Injuries.CurrentRows(read).Select(i => i.FmId));
        // A time missed FM doesn't mark current is an injury that is over.
        Assert.Empty(Injuries.CurrentRows(new() { Row(1, "A sports hernia", duration: "5 weeks") }));
        Assert.Single(Injuries.CurrentRows(new() { Row(1, "A sports hernia", duration: "5 weeks", marked: true) }));
        Assert.Equal(2, Injuries.CurrentRows(new() { Row(1, "A thigh strain"), Row(2, "Flu") }).Count);
    }

    [Fact]
    public void AnInjuryEndsWithItsEstimateANewerOneOrSilence()
    {
        var h = new History();
        // A short estimate is over soon after it, not a week later.
        Injuries.Apply(h, "s1", new() { Row(1, "A tight groin", expected: "1 - 2 days", days: 1) }, "2027-07-02");
        Assert.Single(Injuries.Current(h, "s1", "2027-07-05"));
        Assert.Empty(Injuries.Current(h, "s1", "2027-07-06"));
        Assert.Equal("2027-07-03", h.Injuries[0].Recovered);
        // No estimate: over once two weeks pass without it on a list.
        Injuries.Apply(h, "s1", new() { Row(2, "A thigh strain") }, "2027-07-10");
        Injuries.Apply(h, "s1", new() { Row(2, "A thigh strain") }, "2027-07-12");
        Assert.Single(Injuries.Current(h, "s1", "2027-07-26"));
        Assert.Empty(Injuries.Current(h, "s1", "2027-07-27"));
        // A player's newer injury ends his older one.
        Injuries.Apply(h, "s1", new() { Row(3, "A torn ACL", expected: "6 - 8 months", days: 200) }, "2027-08-01");
        Injuries.Apply(h, "s1", new() { Row(3, "Flu", expected: "3 days", days: 3) }, "2027-08-10");
        var open = Injuries.Current(h, "s1", "2027-08-10");
        Assert.Equal("Flu", Assert.Single(open).Description);
        Assert.Equal("2027-08-10", h.Injuries.First(i => i.Description == "A torn ACL").Recovered);
    }

    [Fact]
    public void StoredHistoryRowsAreTakenOutOnce()
    {
        var h = new History();
        h.Injuries.Add(new StoredInjury { SaveKey = "s1", FmId = 1, Description = "Flu" });
        h.Injuries.Add(new StoredInjury { SaveKey = "s1", FmId = 2, Description = "A torn ACL", Expected = "6 - 8 months", ExpectedReturn = "2028-01-01" });
        Assert.Equal(1, Injuries.DropPast(h));
        Assert.Equal(2, Assert.Single(h.Injuries).FmId);
    }
}
