using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using Xunit;

namespace FMMatchData.Tests
{
    public class ManagerFillTests
    {
        private static StoredMatch M(string id, string opp, string? date, string? manager, bool inferred = false, string save = "s1") =>
            new StoredMatch { Id = id, SaveKey = save, Opponent = opp, Date = date, Season = date == null ? "2026/27" : Store.SeasonOf(date), OpponentManager = manager, ManagerInferred = inferred ? true : null };

        private static History H(params StoredMatch[] ms) { var h = new History(); h.Matches.AddRange(ms); return h; }

        [Fact]
        public void AMatchWithNoManagerTakesHimFromTheOtherMeetings()
        {
            var h = H(M("a", "Hapoel Ramat Gan", "2026-09-01", "E. Tal"), M("b", "Hapoel Ramat-Gan", "2027-01-23", null), M("c", "Hapoel Ramat Gan", "2027-03-10", "E. Tal"));
            Assert.Equal(1, ManagerFill.Apply(h));
            var b = h.Matches.Single(m => m.Id == "b");
            Assert.Equal("E. Tal", b.OpponentManager);
            Assert.True(b.ManagerInferred);
            Assert.Equal(0, ManagerFill.Apply(h));
        }

        [Fact]
        public void TwoDifferentMenAroundItLeaveItEmpty()
        {
            var h = H(M("a", "X United", "2026-09-01", "A. One"), M("b", "X United", "2027-01-23", null), M("c", "X United", "2027-03-01", "B. Two"));
            Assert.Equal(0, ManagerFill.Apply(h));
            Assert.Null(h.Matches.Single(m => m.Id == "b").OpponentManager);
        }

        [Fact]
        public void NeverAcrossSavesSeasonsOrClubs()
        {
            var h = H(M("a", "X United", "2026-09-01", "A. One"), M("b", "X United", "2027-09-01", null), M("c", "X United", "2026-10-01", null, save: "s2"), M("d", "Y City", "2026-10-01", null));
            Assert.Equal(0, ManagerFill.Apply(h));
        }

        [Fact]
        public void AnInferredNameFollowsTheMeetingsAndNeverFeedsAnother()
        {
            var h = H(M("b", "X United", "2027-01-23", "A. One", inferred: true), M("c", "X United", "2027-03-01", null));
            Assert.Equal(0, ManagerFill.Apply(h));
            h.Matches.Add(M("a", "X United", "2026-09-01", "B. Two"));
            ManagerFill.Apply(h);
            Assert.Equal("B. Two", h.Matches.Single(m => m.Id == "b").OpponentManager);
        }
    }
}
