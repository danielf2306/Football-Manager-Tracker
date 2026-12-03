using FMMatchData.Core;
using Xunit;

/// <summary>A change made in a break, put right from the save (the app's src/breakChanges.test.ts).</summary>
public class BreakChangesTests
{
    [Fact]
    public void AHalfTimeChangeMovesBackTo45()
    {
        // Hapoel Petah Tikva: stored off 52' / on 52', the save 45 / 45.
        var off = new StoredPlayer { Name = "A", Minutes = 52, SubOff = 52 };
        var on = new StoredPlayer { Name = "B", Minutes = 38, SubOn = 52 };
        Assert.True(BreakChanges.Fix(off, null, 45));
        Assert.True(BreakChanges.Fix(on, 45, null));
        Assert.Equal((45, 45), (off.SubOff!.Value, off.Minutes!.Value));
        Assert.Equal((45, 45), (on.SubOn!.Value, on.Minutes!.Value));
    }

    [Fact]
    public void AChangeBeforeExtraTimeMovesBackTo90()
    {
        var p = new StoredPlayer { Name = "Ratnik", Minutes = 24, SubOn = 96 };
        Assert.True(BreakChanges.Fix(p, 90, null));
        Assert.Equal((90, 30), (p.SubOn!.Value, p.Minutes!.Value));
    }

    [Fact]
    public void AChangeDuringPlayIsLeftAlone()
    {
        var p = new StoredPlayer { Name = "Morais", Minutes = 42, SubOn = 48 };
        Assert.False(BreakChanges.Fix(p, 58, null));
        Assert.Null(BreakChanges.PastBreak(45, 45));
        Assert.Null(BreakChanges.PastBreak(66, 45));
        Assert.Equal(48, p.SubOn);
    }
}
