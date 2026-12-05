using System;
using FMMatchData.Core.Save;
using Xunit;

namespace FMMatchData.Tests
{
    public class AutoSaveScheduleTests
    {
        private static readonly DateTime T0 = new DateTime(2026, 12, 5, 12, 0, 0, DateTimeKind.Utc);

        [Fact]
        public void ASaveIsReadOnceItStoodStill()
        {
            var s = new AutoSaveSchedule(TimeSpan.FromSeconds(10));
            var k = AutoSaveSchedule.Key("a.fm", T0, 100);
            Assert.False(s.Due(k, T0));                 // first sight
            Assert.False(s.Due(k, T0.AddSeconds(5)));   // still settling
            Assert.True(s.Due(k, T0.AddSeconds(10)));
            s.Done(k);
            Assert.False(s.Due(k, T0.AddSeconds(30)));  // read once
        }

        [Fact]
        public void ASaveStillBeingWrittenStartsAgain()
        {
            var s = new AutoSaveSchedule(TimeSpan.FromSeconds(10));
            Assert.False(s.Due(AutoSaveSchedule.Key("a.fm", T0, 100), T0));
            var grown = AutoSaveSchedule.Key("a.fm", T0.AddSeconds(8), 900);
            Assert.False(s.Due(grown, T0.AddSeconds(8)));
            Assert.False(s.Due(grown, T0.AddSeconds(12)));
            Assert.True(s.Due(grown, T0.AddSeconds(18)));
        }

        [Fact]
        public void TheNextSaveIsReadToo()
        {
            var s = new AutoSaveSchedule(TimeSpan.FromSeconds(10));
            var a = AutoSaveSchedule.Key("a.fm", T0, 100);
            s.Due(a, T0); Assert.True(s.Due(a, T0.AddSeconds(10))); s.Done(a);
            var b = AutoSaveSchedule.Key("a.fm", T0.AddMinutes(20), 120);
            Assert.False(s.Due(b, T0.AddMinutes(20)));
            Assert.True(s.Due(b, T0.AddMinutes(20).AddSeconds(10)));
        }

        [Fact]
        public void ASaveNotYetDoneIsAskedAgain()
        {
            // The game date wasn't known: the watcher doesn't call Done, so the same save stays due.
            var s = new AutoSaveSchedule(TimeSpan.FromSeconds(10));
            var k = AutoSaveSchedule.Key("a.fm", T0, 100);
            s.Due(k, T0);
            Assert.True(s.Due(k, T0.AddSeconds(10)));
            Assert.True(s.Due(k, T0.AddSeconds(15)));
        }
    }
}
