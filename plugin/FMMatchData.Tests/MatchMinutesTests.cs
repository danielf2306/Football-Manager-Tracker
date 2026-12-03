using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.Json.Nodes;
using FMTrackerBridge;
using Xunit;

/// <summary>The whistle recording's clock (MatchParser's minutes), on the real
/// Toto Cup recording the app's matchEventStats is tested on.</summary>
public class MatchMinutesTests
{
    private static List<MatchMinutes.Ev> Tiberias()
    {
        var path = Path.Combine(ScreenGoldenTests.RepoRoot(), "src", "__fixtures__", "match-events", "tiberias-2-2.json.gz");
        using var gz = new GZipStream(File.OpenRead(path), CompressionMode.Decompress);
        var me = JsonNode.Parse(new StreamReader(gz).ReadToEnd())!["match_events"]!;
        var kinds = me["kinds"]!.AsArray().Select(k => (string)k!).ToList();
        return me["rows"]!.AsArray().Select(r =>
        {
            var row = r!.AsArray();
            return new MatchMinutes.Ev((int)row[0]!, kinds[(int)row[3]!], row.Count - 4);
        }).ToList();
    }

    [Fact]
    public void AHalfTimeChangeIsMadeAt45()
    {
        var ev = Tiberias();
        var starts = MatchMinutes.PeriodStarts(ev);
        Assert.Equal(2, starts.Count);
        var ht = ev.FindIndex(e => e.Kind == "EventSubstitutionAtHalfTime");
        // Logged 82 slices before the second-half kick-off, on the first half's clock (48').
        Assert.Equal(48, MatchMinutes.Minute(starts, ev[ht].Slice));
        Assert.Equal(45, MatchMinutes.SubMinute(ev, starts, ht));
    }

    [Fact]
    public void AChangeDuringPlayKeepsItsMinute()
    {
        var ev = Tiberias();
        var starts = MatchMinutes.PeriodStarts(ev);
        var triple = ev.FindIndex(e => e.Kind == "EventTripleSubstitution");
        Assert.Equal(68, MatchMinutes.SubMinute(ev, starts, triple));
        var late = ev.FindLastIndex(e => e.Kind == "EventDoubleSubstitution");
        Assert.Equal(MatchMinutes.Minute(starts, ev[late].Slice), MatchMinutes.SubMinute(ev, starts, late));
    }

    [Fact]
    public void AChangeBeforeExtraTimeIsMadeAt90()
    {
        const int m = MatchMinutes.SlicesPerMinute;
        var ev = new List<MatchMinutes.Ev>
        {
            new(0, "EventKickOff", 1),
            new(30 * m, "EventPassShortRight", 2),
            new(47 * m, "EventKickOff", 1),           // second half
            new(47 * m + 30 * m, "EventPassShortRight", 2),
            new(47 * m + 50 * m, "EventSubstitution", 2), // 45+5 on the clock, in the break
            new(47 * m + 50 * m + 30, "EventFullTimeImportantPlayerCouldHaveSettledMatch", 1),
            new(47 * m + 50 * m + 90, "EventKickOff", 1), // extra time
            new(47 * m + 50 * m + 5 * m, "EventPassShortRight", 2),
        };
        ev = ev.OrderBy(e => e.Slice).ToList();
        var starts = MatchMinutes.PeriodStarts(ev);
        Assert.Equal(3, starts.Count);
        var sub = ev.FindIndex(e => e.Kind == "EventSubstitution");
        Assert.Equal(96, MatchMinutes.Minute(starts, ev[sub].Slice));
        Assert.Equal(90, MatchMinutes.SubMinute(ev, starts, sub));
    }

    [Fact]
    public void AChangeFollowedByPlayIsNotAtTheBreak()
    {
        const int m = MatchMinutes.SlicesPerMinute;
        var ev = new List<MatchMinutes.Ev>
        {
            new(0, "EventKickOff", 1),
            new(45 * m + 30, "EventSubstitution", 2),      // 45+1, in stoppage time
            new(45 * m + 60, "EventTakeThrowIn", 2),       // play goes on
            new(46 * m, "EventKickOff", 1),                // second half
        };
        var starts = MatchMinutes.PeriodStarts(ev);
        Assert.Equal(46, MatchMinutes.SubMinute(ev, starts, 1));
    }
}
