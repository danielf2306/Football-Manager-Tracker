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
