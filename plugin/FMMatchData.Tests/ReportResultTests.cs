using FMMatchData.Core.Screens;
using Xunit;

namespace FMMatchData.Tests;

/// <summary>Pins Bindings.ParseResult to parseReportResult (src/pluginScreens.ts).</summary>
public class ReportResultTests
{
    [Theory]
    [InlineData("2 - 1", 2, 1, false)]
    [InlineData("1 - 1 p", 1, 1, true)]
    [InlineData("2 - 1 aet", 2, 1, false)]
    [InlineData("2 - 1 (a.e.t.)", 2, 1, false)]
    [InlineData("2-1 AET", 2, 1, false)]
    [InlineData("0 – 0 pens", 0, 0, true)]
    [InlineData("e 2 - 1", 2, 1, false)]
    [InlineData("p 1 - 1", 1, 1, true)]
    public void ReadsTheScoreWhateverFollows(string raw, int home, int away, bool shootout)
    {
        var r = Bindings.ParseResult(raw);
        Assert.NotNull(r);
        Assert.Equal((home, away, shootout), r!.Value);
    }

    [Theory]
    [InlineData("vs")]
    [InlineData("")]
    [InlineData(null)]
    public void NoScore(string? raw) => Assert.Null(Bindings.ParseResult(raw));
}
