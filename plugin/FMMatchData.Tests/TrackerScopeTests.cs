using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>
/// Which save a Tracker page is about (Core/Tracker/TrackerScope) — the window's whole path from
/// "where the game is + what was picked" to the page it draws, on a plain history.
/// </summary>
public class TrackerScopeTests
{
    private static StoredMatch M(string id, string save, string club, string date, string opp, int gf, int ga) => new()
    {
        Id = id, SaveKey = save, Club = club, Date = date, Opponent = opp, GoalsFor = gf, GoalsAgainst = ga, Venue = "home", Competition = "Ligat Ha'Al",
        Players = { new StoredPlayer { Name = "Kani", FmId = 1, Goals = gf, Rating = 7.5, Minutes = 90, Started = true } },
    };

    /// <summary>Two careers: Maccabi Haifa in FM27 (being played) and Hapoel Tel Aviv in FM26 (closed), plus a save with no match.</summary>
    private static History TwoSaves()
    {
        var h = new History();
        h.Saves.Add(new SaveInfo { Key = "fm26-hapoel", Name = "Red Devils", GameVersion = "FM26", Club = "Hapoel Tel Aviv", Closed = true });
        h.Saves.Add(new SaveInfo { Key = "fm27-haifa", Name = "Maccabi Rebuild", GameVersion = "FM27", Club = "Maccabi Haifa" });
        h.Saves.Add(new SaveInfo { Key = "fm27-empty", Name = "Never played", GameVersion = "FM27", Club = "Bnei Sakhnin" });
        h.Matches.Add(M("a1", "fm27-haifa", "Maccabi Haifa", "2026-08-20", "Hapoel Haifa", 3, 0));
        h.Matches.Add(M("a2", "fm27-haifa", "Maccabi Haifa", "2026-08-27", "Beitar Jerusalem", 1, 1));
        h.Matches.Add(M("b1", "fm26-hapoel", "Hapoel Tel Aviv", "2025-09-01", "Maccabi Netanya", 2, 1));
        return h;
    }

    private static TrackerQuery Q(string? playing = "fm27-haifa", string club = "Maccabi Haifa", string? pick = null, string tab = "matches") => new()
    {
        GameVersion = "FM27", Club = club, PlayingKey = playing, Today = "2026-09-01", SaveKey = pick, Tab = tab,
    };

    /// <summary>Every text a page shows, to look for a club in.</summary>
    private static string Text(TrackerPage p) => string.Join("\n", p.Blocks.SelectMany(b =>
        new[] { b.Title }.Concat(b.Lines.Select(l => l.Text + " " + l.Sub)).Concat(b.Rows.SelectMany(r => r.Cells)).Concat(b.Matches.Select(r => r.Opponent))));

    [Fact]
    public void ThePageIsOfTheSaveBeingPlayedAndThePickerListsEverySaveWithMatches()
    {
        var p = TrackerScope.Page(TwoSaves(), Q());

        Assert.Equal("fm27-haifa", p.SaveKey);
        Assert.Equal("Maccabi Haifa", p.Club);
        Assert.Equal("Maccabi Haifa", p.Title);
        Assert.Equal("2026/27 · Maccabi Rebuild", p.Subtitle);
        // The playing save first; the closed one says so; a save with no match isn't offered.
        Assert.Equal(new[] { ("fm27-haifa", "Maccabi Rebuild · FM27 · now"), ("fm26-hapoel", "Red Devils · FM26 · closed") }, p.Saves.ToArray());
        var text = Text(p);
        Assert.Contains("Hapoel Haifa", text);
        Assert.Contains("Beitar Jerusalem", text);
        Assert.DoesNotContain("Maccabi Netanya", text); // the other save's match
    }

    [Fact]
    public void APickedSaveShowsOnlyItsOwnMatchesUnderItsOwnClub()
    {
        var p = TrackerScope.Page(TwoSaves(), Q(pick: "fm26-hapoel"));

        Assert.Equal("fm26-hapoel", p.SaveKey);
        Assert.Equal("Hapoel Tel Aviv", p.Club); // not the club FM is running
        Assert.Equal("Hapoel Tel Aviv", p.Title);
        // The running game's date says nothing about that save: no empty 2026/27 season is added to it.
        Assert.Equal(new[] { "2025/26" }, p.Seasons);
        var text = Text(p);
        Assert.Contains("Maccabi Netanya", text);
        Assert.DoesNotContain("Beitar Jerusalem", text);
        Assert.DoesNotContain("Hapoel Haifa", text);
        Assert.Equal("fm27-haifa", p.Saves[0].Key); // the picker still leads with the one being played
    }

    [Fact]
    public void APickedSaveThatIsGoneFallsBackToTheOneBeingPlayed()
    {
        var p = TrackerScope.Page(TwoSaves(), Q(pick: "no-such-save"));
        Assert.Equal("fm27-haifa", p.SaveKey);
    }

    [Fact]
    public void WithNoSaveResolvedTheLatestOpenSaveOfThisFmAndClubIsTheOnePlayed()
    {
        var h = TwoSaves();
        h.Saves.Add(new SaveInfo { Key = "fm27-haifa-old", Name = "First go", GameVersion = "FM27", Club = "Maccabi Haifa" });
        h.Matches.Add(M("c1", "fm27-haifa-old", "Maccabi Haifa", "2026-07-01", "Ironi Tiberias", 0, 1));

        // The club is known: its save played last — never the closed FM26 one, never another club's.
        Assert.Equal("fm27-haifa", TrackerScope.Page(h, Q(playing: null)).SaveKey);
        Assert.Equal("fm27-haifa", TrackerScope.Playing(h, null, "FM27", "")!.Key);
        // FM names no club (FM27 on most screens): the page takes the save's.
        var p = TrackerScope.Page(h, Q(playing: null, club: ""));
        Assert.Equal("Maccabi Haifa", p.Club);
        // Another FM version running: none of these.
        Assert.Null(TrackerScope.Playing(h, null, "FM28", ""));
        // FM26 running with its only save closed: nothing is "being played", though the picker still offers it.
        Assert.Null(TrackerScope.Playing(h, null, "FM26", "Hapoel Tel Aviv"));
    }

    [Fact]
    public void AnEmptyHistoryGivesAPageThatSaysSoAndAnEmptyPicker()
    {
        var p = TrackerScope.Page(new History(), Q(playing: null));

        Assert.Null(p.SaveKey);
        Assert.Empty(p.Saves);
        Assert.Equal("Maccabi Haifa", p.Club); // what FM names, with nothing stored yet
        var note = Assert.Single(p.Blocks);
        Assert.Equal("No matches yet", note.Title);
        Assert.Equal(0, TrackerScope.MissingCount(new History(), null, "FM27", "Maccabi Haifa"));
    }

    [Fact]
    public void TheBadgeCountsOnlyTheSaveBeingPlayed()
    {
        var h = TwoSaves();
        var mine = Coverage.OpenCount(h, "fm27-haifa");
        Assert.Equal(mine, TrackerScope.MissingCount(h, "fm27-haifa", "FM27", "Maccabi Haifa"));
        Assert.Equal(mine, TrackerScope.MissingCount(h, null, "FM27", "Maccabi Haifa"));
        // The closed FM26 save is nobody's "now": no badge from its matches.
        Assert.Equal(Coverage.OpenCount(h, null), TrackerScope.MissingCount(h, null, "FM26", "Hapoel Tel Aviv"));
        Assert.Equal(0, TrackerScope.MissingCount(h, null, "FM26", "Hapoel Tel Aviv"));
        Assert.True(mine > 0);
    }
}
