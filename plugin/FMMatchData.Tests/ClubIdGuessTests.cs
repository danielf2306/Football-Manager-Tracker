using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>A club's FM id from its database row (the real rows of FM27's Ligat Ha'Al table).</summary>
public class ClubIdGuessTests
{
    [Fact]
    public void BetweenTwoKnownClubsWithTheSameGapItIsCertain()
    {
        var known = new[] { (885, 1085L), (897, 1097L) };          // Beitar Jerusalem, Maccabi Tel-Aviv
        Assert.Equal(1093, ClubIdGuess.Of(893, known));            // Maccabi Haifa
        Assert.Equal(1085, ClubIdGuess.Of(885, known));
    }

    [Fact]
    public void ANearbyKnownClubLendsItsGap()
    {
        var known = new[] { (893, 1093L) };                        // only ours
        Assert.Equal(1086, ClubIdGuess.Of(886, known));            // Hapoel Be'er-Sheva
        Assert.Equal(1097, ClubIdGuess.Of(897, known));
        Assert.Null(ClubIdGuess.Of(10223, known));                 // Kiryat-Shmona: nobody near
        Assert.Null(ClubIdGuess.Of(7062, known));
    }

    [Fact]
    public void AGuessNeverCrossesAKnownClub()
    {
        // Rows climb with ids: the nearer club's gap would put this one on the other club's id.
        var known = new[] { (100, 300L), (104, 301L) };
        Assert.Null(ClubIdGuess.Of(103, known));
    }

    [Fact]
    public void TheRowsComeFromTheLeagueTablesLinks()
    {
        var rows = ProfileInjuryTests.Dump("fm27-league-table-links")
            .Where(l => l.Path.EndsWith("Team/LeagueTableName"))
            .Select(l => Bindings.DecodeLink(l.Value)).GroupBy(l => l.Display).ToDictionary(g => g.Key, g => g.First().RefIndex);
        Assert.Equal(14, rows.Count);
        Assert.Equal(893, rows["Maccabi Haifa"]);
        Assert.Equal(885, rows["Beitar Jerusalem"]);
        Assert.Equal(10258, rows["Ironi Tiberias"]);
        // With only our id known (1093), the neighbours in the database get theirs.
        Assert.Equal(1097, ClubIdGuess.Of(rows["Maccabi Tel-Aviv"]!.Value, new[] { (893, 1093L) }));
    }

    [Fact]
    public void NothingKnownNothingGuessed() => Assert.Null(ClubIdGuess.Of(893, System.Array.Empty<(int, long)>()));
}
