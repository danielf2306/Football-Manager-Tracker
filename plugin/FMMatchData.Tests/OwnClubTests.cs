using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>What a screen gives is stored only when it is about the club being managed.</summary>
public class OwnClubTests
{
    private static History Ours()
    {
        var h = new History { Saves = { new SaveInfo { Key = "s1", GameVersion = "FM27", Club = "Maccabi Haifa" } } };
        var squad = new StoredSquad { SaveKey = "s1" };
        for (var i = 0; i < 20; i++) squad.Players.Add(new StoredSquadPlayer { Name = $"Ours {i}", FmId = 100 + i });
        h.Squads.Add(squad);
        return h;
    }

    [Fact]
    public void Injuries_of_other_clubs_players_are_left_out_and_repaired()
    {
        var h = Ours();
        var screen = new List<ScreenInjury>
        {
            new() { FmId = 105, Name = "Ours 5", Description = "A back strain" },
            new() { FmId = 9001, Name = "Theirs", Description = "A broken leg" },
        };
        Assert.Equal(new long[] { 105 }, Injuries.Ours(h, "s1", screen).Select(i => i.FmId));
        // a save that knows nobody yet can't tell: everything is kept
        Assert.Equal(2, Injuries.Ours(new History(), "s1", screen).Count);

        h.Injuries.Add(new StoredInjury { SaveKey = "s1", FmId = 105, Name = "Ours 5", Description = "x" });
        h.Injuries.Add(new StoredInjury { SaveKey = "s1", FmId = 9001, Name = "Theirs", Description = "y" });
        Assert.Equal(1, Injuries.DropForeign(h));
        Assert.Equal("Ours 5", h.Injuries.Single().Name);
    }

    [Fact]
    public void A_schedule_listing_our_club_as_the_opponent_is_another_clubs()
    {
        var h = Ours();
        var theirs = new Schedule { GameDate = "2026-09-16", Fixtures = { new ScheduleFixture { Date = "2026-09-20", Opponent = "Maccabi Haifa", Venue = "away" }, new ScheduleFixture { Date = "2026-09-27", Opponent = "Ashdod", Venue = "home" } } };
        Assert.Contains("another club", Fixtures.Apply(h, "s1", theirs).Log);
        Assert.Empty(h.Fixtures);
        var ours = new Schedule { GameDate = "2026-09-16", Fixtures = { new ScheduleFixture { Date = "2026-09-20", Opponent = "Maccabi Petach-Tikva", Venue = "home" } } };
        Assert.Equal("done", Fixtures.Apply(h, "s1", ours).Status);
    }
}
