using FMMatchData.Core;
using Xunit;

/// <summary>canonicalCompetition (src/competitionNames.ts): a name spelt with another case is no new competition.</summary>
public class CompetitionSpellingTests
{
    public CompetitionSpellingTests() => ScreenGoldenTests.LoadCompetitions();

    [Theory]
    [InlineData("Ligat ha'Al", "Ligat Ha'Al")]
    [InlineData("LIGAT HA'AL", "Ligat Ha'Al")]
    [InlineData("Ligat TOTO Winner", "Ligat Ha'Al")]
    [InlineData("toto cup", "Toto Cup")]
    [InlineData("gvia hamedina", "State Cup")]
    [InlineData("Ligat Ha'Al", "Ligat Ha'Al")]
    [InlineData("Friendly", "Friendly")]
    public void Normalize(string given, string expected) => Assert.Equal(expected, Competitions.Normalize(given));
}

/// <summary>0.34.10: friendlies are left out — isFriendlyCompetition (src/competitionNames.ts).</summary>
public class FriendlyTests
{
    [Theory]
    [InlineData("Friendly", true)]
    [InlineData("Club Friendly", true)]
    [InlineData("Ligat Ha'Al", false)]
    [InlineData("MajorEuro", false)]
    [InlineData(null, false)]
    public void IsFriendly(string? name, bool expected) => Assert.Equal(expected, FMMatchData.Core.Competitions.IsFriendly(name));
}

public class PlainNameTests
{
    [Fact]
    public void ALinkedClubNameShowsOnlyTheName()
    {
        Assert.Equal("Maccabi Haifa", FMMatchData.Core.Screens.Bindings.PlainName("\u0001BAAAACAXMTEBIGMGMDEXHAAAAGRPDUFBULSAZMVYZHODABHM=\u0002Maccabi Haifa\u0001"));
        Assert.Equal("Maccabi Haifa", FMMatchData.Core.Screens.Bindings.PlainName("\u0001BAAAACAXMTEBIGMGMDEXHAAAAGRPDUFBULSAZMVYZHODABHM=\u0001Maccabi Haifa\u0001"));
        Assert.Equal("Celtic", FMMatchData.Core.Screens.Bindings.PlainName("Celtic"));
        Assert.Equal("", FMMatchData.Core.Screens.Bindings.PlainName(null));
    }
}
