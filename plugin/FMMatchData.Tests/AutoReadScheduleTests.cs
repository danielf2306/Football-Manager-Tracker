using System;
using FMMatchData.Core;
using Xunit;

/// <summary>The plugin reads FM's screens by itself — how often, and when not.</summary>
public class AutoReadScheduleTests
{
    private static readonly DateTime T0 = new(2026, 11, 12, 20, 0, 0);
    private static DateTime At(double s) => T0.AddSeconds(s);

    [Fact]
    public void ReadsANewTreeOnceItSettledThenEveryInterval()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        Assert.False(s.Due(1, At(0)));
        Assert.True(s.Due(1, At(1.5)));
        s.Read(1, At(1.5), TimeSpan.FromMilliseconds(20));
        Assert.False(s.Due(1, At(20)));
        Assert.True(s.Due(1, At(21.5)));
    }

    [Fact]
    public void AScreenChangeReadsEveryTreeSoonAndOnceMore()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        s.Due(1, At(0)); s.Due(2, At(0));
        s.Read(1, At(2), TimeSpan.Zero);
        s.Read(2, At(2), TimeSpan.Zero);
        Assert.False(s.SeeTab("Overview", At(3)));      // the first title seen is no change
        Assert.True(s.SeeTab("Competitions", At(4)));
        Assert.False(s.Due(1, At(5)));
        Assert.True(s.Due(1, At(5.5)));
        Assert.True(s.Due(2, At(5.5)));
        s.Read(1, At(5.5), TimeSpan.Zero);
        Assert.True(s.Due(1, At(10.5)));                // the follow-up, 5 s on
        s.Read(1, At(10.5), TimeSpan.Zero);
        Assert.False(s.Due(1, At(30)));                 // then back to every 20 s
        Assert.True(s.Due(1, At(30.5)));
        Assert.False(s.SeeTab("Competitions", At(31))); // the same title again: nothing
    }

    [Fact]
    public void ASlowTreeIsReadLessOften()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20)) { MaxInterval = TimeSpan.FromSeconds(60) };
        s.Due(1, At(0));
        s.Read(1, At(2), TimeSpan.FromMilliseconds(400));
        Assert.Equal(TimeSpan.FromSeconds(40), s.Interval);
        s.Read(1, At(50), TimeSpan.FromMilliseconds(400));
        s.Read(1, At(120), TimeSpan.FromMilliseconds(400));
        Assert.Equal(TimeSpan.FromSeconds(60), s.Interval);
    }

    [Fact]
    public void TheSameLinesAreNotReadTwice()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        Assert.True(s.Changed(1, new[] { "a = 1", "b = 2" }));
        Assert.False(s.Changed(1, new[] { "a = 1", "b = 2" }));
        Assert.True(s.Changed(2, new[] { "a = 1", "b = 2" }));   // another tree
        Assert.True(s.Changed(1, new[] { "a = 1", "b = 3" }));
        Assert.NotEqual(AutoReadSchedule.Hash(new[] { "ab", "c" }), AutoReadSchedule.Hash(new[] { "a", "bc" }));
    }
}
