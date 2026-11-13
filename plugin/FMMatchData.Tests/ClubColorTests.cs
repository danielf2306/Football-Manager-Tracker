using System.IO;
using FMMatchData.Core;
using Xunit;

/// <summary>Core.ClubColors gives the app's colours (the same names as src/clubColorsPluginData.test.ts).</summary>
public class ClubColorTests
{
    private static readonly object Gate = new();
    private static bool _loaded;

    private static void Load()
    {
        lock (Gate)
        {
            if (_loaded) return;
            ClubColors.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "clubcolors.json")));
            _loaded = true;
        }
    }

    [Theory]
    [InlineData("Maccabi Haifa", "#179244", "#FFFFFF")]
    [InlineData("Man Utd", "#DA291C", "#FFFFFF")]
    [InlineData("Charlton Athletic", "#D4021D", "#FFFFFF")]
    [InlineData("Maccabi Tel-Aviv", "#FFE500", "#005BAC")]
    [InlineData("Beitar Jerusalem", "#FCD200", "#000000")]
    [InlineData("Juventus", "#000000", "#FFFFFF")]
    [InlineData("Nowhere United Rovers", null, null)]
    public void SameAsTheApp(string name, string? primary, string? secondary)
    {
        Load();
        Assert.Equal(primary, ClubColors.Primary(name));
        Assert.Equal(secondary, ClubColors.Secondary(name));
    }

    [Fact]
    public void FmApostrophesStillFindTheClub()
    {
        Load();
        Assert.Equal("#E2231A", ClubColors.Primary("Hapoel Be'er-Sheva"));
    }

    [Fact]
    public void UnknownClubsGetAStableHashedColour()
    {
        Load();
        // The app: clubAccent("Nowhere United Rovers") = hue 181.
        Assert.Equal(181u, ClubColors.Hash32("Nowhere United Rovers") % 360);
        Assert.Equal(ClubColors.Of("Nowhere United Rovers"), ClubColors.Of("Nowhere United Rovers"));
        Assert.StartsWith("#", ClubColors.Of("Nowhere United Rovers"));
    }
}
