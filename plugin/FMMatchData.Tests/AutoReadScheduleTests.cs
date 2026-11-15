using System;
using FMMatchData.Core;
using Xunit;

/// <summary>The plugin reads FM's screens by itself — how soon, how often, and when not.</summary>
public class AutoReadScheduleTests
{
    private static readonly DateTime T0 = new(2026, 11, 12, 20, 0, 0);
    private static DateTime At(double s) => T0.AddSeconds(s);

    [Fact]
    public void ReadsANewTreeAlmostAtOnceThenEveryInterval()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        Assert.False(s.Due(1, At(0)));
        Assert.True(s.Due(1, At(0.3)));
        s.Read(1, At(0.3), TimeSpan.FromMilliseconds(20));
        Assert.False(s.Due(1, At(20)));
        Assert.True(s.Due(1, At(20.3)));
    }

    [Fact]
    public void AScreenChangeIsReadWithinASecondAndAFewTimesMore()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        s.Due(1, At(0));
        s.Read(1, At(1), TimeSpan.Zero);
        Assert.False(s.SeeTab("Overview", At(2)));          // the first title seen is no change
        Assert.True(s.SeeTab("Competitions", At(10)));
        Assert.False(s.Due(1, At(10.2)));
        Assert.True(s.Due(1, At(10.3)));                    // 0.3 s after the change
        s.Read(1, At(10.3), TimeSpan.Zero);
        Assert.True(s.Due(1, At(10.8)));                    // then 0.8, 2 and 5 s
        s.Read(1, At(10.8), TimeSpan.Zero);
        Assert.True(s.Due(1, At(12)));
        s.Read(1, At(12), TimeSpan.Zero);
        Assert.True(s.Due(1, At(15)));
        s.Read(1, At(15), TimeSpan.Zero);
        Assert.False(s.Due(1, At(34)));                     // then back to every 20 s
        Assert.True(s.Due(1, At(35)));
        Assert.False(s.SeeTab("Competitions", At(36)));     // the same title again: nothing
    }

    [Fact]
    public void ATreeWhoseShapeChangesIsReadAtOnceButNotAllTheTime()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        s.Read(1, At(0), TimeSpan.Zero);
        s.Read(2, At(0), TimeSpan.Zero);
        Assert.False(s.SeeShape(1, 111, At(1)));          // first sight: nothing to compare with
        Assert.False(s.SeeShape(1, 111, At(1.2)));
        Assert.True(s.SeeShape(1, 222, At(5)));            // a report was opened: this tree, now
        Assert.False(s.Due(1, At(5.2)));
        Assert.True(s.Due(1, At(5.31)));
        Assert.False(s.Due(2, At(5.3)));                   // the other tree keeps its interval
        s.Read(1, At(5.31), TimeSpan.Zero);
        Assert.True(s.Due(1, At(5.82)));                    // …and again at 0.8, 2 and 5 s
        // A tree that keeps moving starts one burst per 3 s, and the change isn't lost.
        Assert.False(s.SeeShape(1, 333, At(6)));
        Assert.False(s.SeeShape(1, 444, At(7)));
        Assert.True(s.SeeShape(1, 444, At(8.1)));
        Assert.False(s.SeeShape(1, 444, At(12)));
        // Looked at five times a second, each tree on its own.
        Assert.True(s.ShapeCheckDue(1, At(20)));
        Assert.False(s.ShapeCheckDue(1, At(20.1)));
        Assert.True(s.ShapeCheckDue(2, At(20.1)));
        Assert.True(s.ShapeCheckDue(1, At(20.21)));
    }

    [Fact]
    public void ASlowReadSkipsTheBurstTimesItOverran()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        s.Due(1, At(0));
        s.SeeTab("A", At(0));
        s.SeeTab("B", At(1));
        // The first read only finishes at 3.5 s: the 0.8 and 2 s reads are gone, the 5 s one stays.
        s.Read(1, At(3.5), TimeSpan.Zero);
        Assert.False(s.Due(1, At(5.9)));
        Assert.True(s.Due(1, At(6)));
    }

    [Fact]
    public void TheTabTitleIsLookedAtFiveTimesASecond()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        Assert.True(s.TabCheckDue(At(0)));
        Assert.False(s.TabCheckDue(At(0.1)));
        Assert.True(s.TabCheckDue(At(0.2)));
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

    [Fact]
    public void ATableIsStoredOnlyOnceTwoReadsAgree()
    {
        var s = new AutoReadSchedule(TimeSpan.FromSeconds(20));
        Assert.False(s.Stable("table:Ligat Ha'Al", "8 rows"));   // FM still filling it
        Assert.False(s.Stable("table:Ligat Ha'Al", "14 rows"));
        Assert.True(s.Stable("table:Ligat Ha'Al", "14 rows"));   // two reads agree
        Assert.False(s.Stable("ko:State Cup", "16 ties"));       // each part on its own
    }
}
