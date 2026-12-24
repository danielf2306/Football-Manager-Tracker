using System.Collections.Generic;
using FMMatchData.Core;
using Xunit;

/// <summary>0.34.11: Riga 1-6 played today must not take the next opponent's (Bnei Reineh's) id.</summary>
public class ClubIdLearningTests
{
    private static History Week()
    {
        var h = new History();
        h.Fixtures.Add(new StoredFixture { SaveKey = "s", Date = "2027-07-20", Opponent = "Riga FC" });
        h.Fixtures.Add(new StoredFixture { SaveKey = "s", Date = "2027-07-24", Opponent = "Maccabi Bnei Reineh" });
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-07-20", Opponent = "Riga FC" });
        return h;
    }

    [Fact]
    public void AFixturePlayedTodayIsNotTheNextOne()
    {
        Assert.Equal("Maccabi Bnei Reineh", ClubIdLearning.NextOpponent(Week(), "s", 47053664, "2027-07-20"));
    }

    [Fact]
    public void ASlippedIdIsForgotten()
    {
        var h = Week();
        h.ClubIds[ClubKey.Of("Riga FC")] = 47053664;              // Bnei Reineh's id, on Riga
        Assert.Equal(new List<string> { "Riga FC" }, ClubIdLearning.ForgetSlippedIds(h));
        Assert.False(h.ClubIds.ContainsKey(ClubKey.Of("Riga FC")));
        h.ClubIds[ClubKey.Of("Riga FC")] = 1;
        h.ClubIds[ClubKey.Of("Maccabi Bnei Reineh")] = 2;          // both known: nothing to forget
        Assert.Empty(ClubIdLearning.ForgetSlippedIds(h));
    }
}
