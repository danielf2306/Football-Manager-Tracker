using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMTrackerBridge;
using Xunit;

/// <summary>Extra time and penalties — the app's src/matchDecided.ts and reportShootout.</summary>
public class DecidedTests
{
    public DecidedTests() => ScreenGoldenTests.LoadCompetitions();

    private static MatchReport Shootout() => ReportParser.Parse(ScreenGoldenTests.Fixture("report-toto-shootout"))!;
    private static ReportEvent Kick(string side, bool scored) => new() { Minute = 120, Side = side, Incident = scored ? 4 : 5 };
    private static MatchReport WithKicks(MatchReport r, IEnumerable<ReportEvent> kicks)
    {
        var goals = r.Events.Where(e => e.Incident == 0).ToList();
        r.Events = goals.Concat(kicks).ToList();
        return r;
    }

    [Fact]
    public void ATileThatStopsShortGivesNoScore()
    {
        // The real Toto Cup tile stops at 10–10 after 11 rounds.
        Assert.Null(ReportParser.Shootout(Shootout(), "home"));
        Assert.Null(ReportParser.ToMatch(Shootout(), "home").PensFor);
    }

    [Fact]
    public void AShootoutEndingOnItsLastKickIsScoredOursFirst()
    {
        bool[] home = { true, true, true, false, true }, away = { true, true, false, true, false };
        var r = WithKicks(Shootout(), Enumerable.Range(0, 5).SelectMany(i => new[] { Kick("home", home[i]), Kick("away", away[i]) }));
        Assert.Equal((4, 3), ReportParser.Shootout(r, "home"));
        Assert.Equal((3, 4), ReportParser.Shootout(r, "away"));
        var x = ReportParser.ToMatch(r, "away");
        Assert.Equal((3, 4), (x.PensFor!.Value, x.PensAgainst!.Value));

        // Over early (3–0 after three each), and sudden death (6–5).
        var early = WithKicks(Shootout(), Enumerable.Range(0, 3).SelectMany(_ => new[] { Kick("home", true), Kick("away", false) }));
        Assert.Equal((3, 0), ReportParser.Shootout(early, "home"));
        var sd = WithKicks(Shootout(), Enumerable.Range(0, 5).SelectMany(_ => new[] { Kick("home", true), Kick("away", true) }).Concat(new[] { Kick("home", true), Kick("away", false) }));
        Assert.Equal((6, 5), ReportParser.Shootout(sd, "home"));
    }

    [Fact]
    public void KicksPastTheEndGiveNothing()
    {
        var over = WithKicks(Shootout(), Enumerable.Range(0, 3).SelectMany(_ => new[] { Kick("home", true), Kick("away", false) }).Append(Kick("home", true)));
        Assert.Null(ReportParser.Shootout(over, "home"));
    }

    [Fact]
    public void TheReportFillsAStoredMatchItsShootoutNeverOverOne()
    {
        var r = WithKicks(Shootout(), Enumerable.Range(0, 3).SelectMany(_ => new[] { Kick("home", true), Kick("away", false) }));
        var m = new StoredMatch { Opponent = "Maccabi Tel-Aviv", GoalsFor = 1, GoalsAgainst = 1, Venue = "home" };
        MatchMerge.ApplyReport(m, r, "home");
        Assert.Equal((3, 0), (m.PensFor!.Value, m.PensAgainst!.Value));
        var kept = new StoredMatch { Opponent = "Maccabi Tel-Aviv", GoalsFor = 1, GoalsAgainst = 1, Venue = "home", PensFor = 5, PensAgainst = 4 };
        MatchMerge.ApplyReport(kept, r, "home");
        Assert.Equal((5, 4), (kept.PensFor!.Value, kept.PensAgainst!.Value));
    }

    [Fact]
    public void ExtraTimeComesFromTheMinutes()
    {
        var whistle = new MatchDto
        {
            Opponent = "Hapoel Muawiyah", GoalsFor = 3, GoalsAgainst = 2, Venue = "away",
            Players = new List<PlayerLineDto> { new() { Name = "Glazer", MinutesPlayed = 120 }, new() { Name = "Bruninho", MinutesPlayed = 75 } },
        };
        var m = MatchMerge.FromWhistle(whistle, "Maccabi Haifa", "State Cup", "2026-10-14");
        Assert.True(m.ExtraTime);
        Assert.Equal("AET", Decided.Label(m));
        Assert.Equal(" (AET)", Decided.Suffix(m));

        var ninety = MatchMerge.FromWhistle(new MatchDto { Opponent = "X", Players = new List<PlayerLineDto> { new() { Name = "A", MinutesPlayed = 90 } } }, "Maccabi Haifa", null, "2026-10-14");
        Assert.Null(ninety.ExtraTime);
        Assert.Null(Decided.Label(ninety));

        // A match stored before 0.24.0: no flag, but a player with 120 minutes.
        var old = new StoredMatch { Players = new List<StoredPlayer> { new() { Name = "Glazer", Minutes = 120 } }, PensFor = 4, PensAgainst = 3 };
        Assert.Equal("AET · pens 4–3", Decided.Label(old));
        Assert.Equal("pens 4–3", Decided.Label(new StoredMatch { PensFor = 4, PensAgainst = 3 }));
        Assert.Null(Decided.Label(new StoredMatch { PensFor = 4 }));
    }

    [Fact]
    public void TheShootoutReadsHomeFirstBesideAHomeFirstScore()
    {
        var away = new StoredMatch { Venue = "away", PensFor = 4, PensAgainst = 3 };
        Assert.Equal("pens 4–3", Decided.Label(away));
        Assert.Equal("pens 3–4", Decided.Label(away, homeFirst: true));
        Assert.Equal("p 4-3", Decided.Short(away));
        Assert.Equal("", Decided.Short(new StoredMatch()));
    }
}
