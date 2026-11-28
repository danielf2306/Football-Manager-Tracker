using FMMatchData.Core;
using Xunit;

namespace FMMatchData.Tests
{
    public class ReportTileTests
    {
        [Fact]
        public void ShortNameOfATitle()
        {
            Assert.Equal("MHFC", ReportTiles.Abbr("MHFC Player Stats", " Player Stats"));
            Assert.Equal("HJFC", ReportTiles.Abbr(" HJFC Formation (IP)", " Formation (IP)"));
            Assert.Equal("", ReportTiles.Abbr("Player Stats", " Player Stats"));
        }

        [Fact]
        public void TheTileWeSwitchedDecides()
        {
            // Hapoel Jerusalem (A): their tile, on the left, still on the stats from earlier.
            Assert.Equal(1, ReportTiles.PickOurs(new[] { "HJFC", "MHFC" }, "MHFC", new string[0], "Maccabi Haifa"));
            Assert.Equal(-1, ReportTiles.PickOurs(new[] { "HJFC" }, "MHFC", new string[0], "Maccabi Haifa"));
        }

        [Fact]
        public void OurTileAlreadyOnTheStats()
        {
            // Only their tile offered a dropdown (theirs); ours already shows its Player Stats.
            Assert.Equal(1, ReportTiles.PickOurs(new[] { "HJFC", "MHFC" }, null, new[] { "HJFC" }, "Maccabi Haifa"));
            Assert.Equal(0, ReportTiles.PickOurs(new[] { "MHFC" }, null, new[] { "HJFC" }, "Maccabi Haifa"));
            // By name alone: our initials.
            Assert.Equal(0, ReportTiles.PickOurs(new[] { "MHFC", "HJFC" }, null, new string[0], "Maccabi Haifa"));
            // Nothing to tell them apart: no click.
            Assert.Equal(-1, ReportTiles.PickOurs(new[] { "HJFC" }, null, new string[0], "Maccabi Haifa"));
            Assert.Equal(-1, ReportTiles.PickOurs(new[] { "HJFC" }, null, new[] { "HJFC" }, "Maccabi Haifa"));
        }
    }
}
