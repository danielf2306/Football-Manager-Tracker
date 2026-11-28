using System.Collections.Generic;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

namespace FMMatchData.Tests
{
    /// <summary>The whistle says "Sport Club Ikhud Qalansawe", the report "Ikhud Qalansawe" (0.24.6).</summary>
    public class ReportTwinTests
    {
        private static StoredMatch Whistle() => new()
        {
            Id = "fm-1", SaveKey = "s", Club = "Maccabi Haifa", Opponent = "Sport Club Ikhud Qalansawe",
            Date = "2027-01-20", GoalsFor = 2, GoalsAgainst = 0, Venue = "away", Source = "fm",
            Players = new List<StoredPlayer> { new() { Name = "Lorenzo", Goals = 1, FmId = 7 } },
        };

        private static MatchReport Report() => new()
        {
            Date = "2027-01-20", HomeTeam = "Ikhud Qalansawe", AwayTeam = "Maccabi Haifa", HomeGoals = 0, AwayGoals = 2,
        };

        [Fact]
        public void OneNameInsideTheOther()
        {
            Assert.True(MatchMerge.LooselySameClub("Sport Club Ikhud Qalansawe", "Ikhud Qalansawe"));
            Assert.False(MatchMerge.LooselySameClub("Hapoel Tel Aviv", "Maccabi Tel Aviv"));
            Assert.False(MatchMerge.LooselySameClub("Haifa", "Maccabi Haifa"));
        }

        [Fact]
        public void TheReportFindsTheRecordedMatch()
        {
            var m = Whistle();
            Assert.Same(m, MatchMerge.FindForReport(new[] { m }, Report(), "away"));
            // Another day, or another score: not this match.
            Assert.Null(MatchMerge.FindForReport(new[] { m }, new MatchReport { Date = "2027-01-21", HomeTeam = "Ikhud Qalansawe", AwayTeam = "Maccabi Haifa", HomeGoals = 0, AwayGoals = 2 }, "away"));
            Assert.Null(MatchMerge.FindForReport(new[] { m }, new MatchReport { Date = "2027-01-20", HomeTeam = "Ikhud Qalansawe", AwayTeam = "Maccabi Haifa", HomeGoals = 1, AwayGoals = 2 }, "away"));
        }

        [Fact]
        public void TheCopyMadeFromTheReportIsFoldedIn()
        {
            var h = new History();
            var m = Whistle();
            h.Matches.Add(m);
            h.Matches.Add(new StoredMatch
            {
                Id = "report-2027-01-20-ikhud-qalansawe-2-0", SaveKey = "s", Club = "Maccabi Haifa", Opponent = "Ikhud Qalansawe",
                Date = "2027-01-20", GoalsFor = 2, GoalsAgainst = 0, Venue = "away", Source = "report",
                Players = new List<StoredPlayer> { new() { Name = "Lorenzo", Goals = 1, Rating = 7.4, Stats = new() { ["Passes"] = 30 } } },
            });
            Assert.Equal(1, MatchMerge.FoldReportTwins(h));
            Assert.Single(h.Matches);
            Assert.Equal(7.4, m.Players[0].Rating);
            Assert.Equal(30, m.Players[0].Stats!["Passes"]);
            Assert.Equal(0, MatchMerge.FoldReportTwins(h));
        }
    }
}
