using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>Fixing the data in FM: names, merges, aliases, match edits, the foreign-match check, the Hall of Fame.</summary>
public class DataFixTests
{
    private const string Save = "s1", Club = "Maccabi Haifa";

    private static StoredMatch M(string id, string date, params StoredPlayer[] ps) => new()
    {
        Id = id, SaveKey = Save, Club = Club, Opponent = "Hapoel Haifa", Date = date, GoalsFor = 1, GoalsAgainst = 0, Players = ps.ToList(),
    };

    private static StoredPlayer P(string name, int? fmId = null, int g = 0) => new() { Name = name, FmId = fmId, Goals = g, Rating = 7 };

    [Theory]
    [InlineData("Pedro Brazão", "Brazão", true)]
    [InlineData("O. Glazer", "Omri Glazer", true)]
    [InlineData("A. Glazer", "Omri Glazer", false)]
    [InlineData("Neta Lavi", "Lior Lavi", false)]
    [InlineData("Kani", "Silva Kani", true)]
    public void Surnames(string a, string b, bool same) => Assert.Equal(same, DataFixes.SurnameMatch(a, b));

    [Fact]
    public void FindsNamesThatMayBeOnePlayer()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", P("Pedro Brazão", 83261936, 1), P("Omri Glazer"), P("Neta Lavi", 5)));
        h.Matches.Add(M("2", "2026-08-08", P("Brazão"), P("Glazer"), P("Lior Lavi", 6)));
        h.Matches.Add(M("3", "2026-08-15", P("Pedro Brazao", 83261936), P("Glazzer")));
        var pairs = DataFixes.SuspectedDuplicates(h, Save);
        // Same FM id first (sure), then the rest.
        Assert.Equal(("Pedro Brazão", "Pedro Brazao", true), (pairs[0].Keep, pairs[0].Merge, pairs[0].Sure));
        Assert.Contains(pairs, p => p.Keep == "Pedro Brazão" && p.Merge == "Brazão" && p.Reason == "same surname");
        Assert.Contains(pairs, p => p.Keep == "Omri Glazer" && p.Merge == "Glazer");
        Assert.Contains(pairs, p => (p.Keep, p.Merge) == ("Glazer", "Glazzer") || (p.Keep, p.Merge) == ("Glazzer", "Glazer"));
        // Two FM ids are two people; two names in one match are two people.
        Assert.DoesNotContain(pairs, p => p.Keep.Contains("Lavi"));
        Assert.DoesNotContain(pairs, p => new[] { p.Keep, p.Merge }.OrderBy(x => x).SequenceEqual(new[] { "Brazão", "Glazer" }));

        // "Different" — never suggested again.
        DataFixes.MarkNotSame(h, "Glazer", "Glazzer");
        Assert.DoesNotContain(DataFixes.SuspectedDuplicates(h, Save), p => p.Merge is "Glazer" or "Glazzer" && p.Keep is "Glazer" or "Glazzer");
    }

    [Fact]
    public void AMergeMovesEverythingAndIsRemembered()
    {
        var h = new History();
        var m1 = M("1", "2026-08-01", P("Pedro Brazão", 83261936, 1));
        var m2 = M("2", "2026-08-08", P("Brazão", null, 2));
        m2.Goals = new List<StoredGoal> { new() { Scorer = "Brazão", Assist = "Kani", Minute = 10 }, new() { Scorer = "Kani", Assist = "Brazão", Minute = 20 } };
        h.Matches.AddRange(new[] { m1, m2 });
        h.Transfers.Add(new StoredTransfer { SaveKey = Save, Name = "Brazão", Direction = "in" });
        var n = DataFixes.MergePlayers(h, "Pedro Brazão", "Brazão");
        Assert.True(n >= 4);
        Assert.Equal("Pedro Brazão", m2.Players.Single().Name);
        Assert.Equal(("Pedro Brazão", "Pedro Brazão"), (m2.Goals[0].Scorer, m2.Goals[1].Assist));
        Assert.Equal("Pedro Brazão", h.Transfers[0].Name);
        Assert.Equal(3, TrackerBuilder.Totals(h.Matches).Single().Goals);

        // A later match under the old name lands on him.
        var later = M("3", "2026-08-15", P("Brazão", null, 1));
        Assert.True(DataFixes.ApplyAliases(h, later) > 0);
        Assert.Equal("Pedro Brazão", later.Players.Single().Name);
        // Both names in one match → one row, fill-only.
        var both = M("4", "2026-08-22", P("Pedro Brazão", 83261936, 0), P("Brazão", null, 1));
        DataFixes.ApplyAliases(h, both);
        Assert.Equal(1, both.Players.Single().Goals);
    }

    [Fact]
    public void NotOurMatchIsTold()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", Enumerable.Range(1, 14).Select(i => P("Ours " + i, i)).ToArray()));
        var theirs = M("x", "2026-08-02", Enumerable.Range(100, 14).Select(i => P("Them " + i, i)).ToArray());
        var ours = M("y", "2026-08-03", Enumerable.Range(1, 12).Select(i => P("Ours " + i, i)).ToArray());
        Assert.True(DataFixes.Foreign(h, Save, theirs));
        Assert.False(DataFixes.Foreign(h, Save, ours));
        // A new save knows too few players to judge.
        Assert.False(DataFixes.Foreign(new History(), Save, theirs));
    }

    [Fact]
    public void AMatchIsEditedDeletedAndRestored()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", P("Kani")));
        var bad = TrackerActions.Run(h, Save, Club, "match.save:1", new Dictionary<string, string> { ["date"] = "1/8/26" });
        Assert.Equal("neg", bad.Tone);
        Assert.Equal("2026-08-01", h.Matches[0].Date);   // nothing saved on an error
        var ok = TrackerActions.Run(h, Save, Club, "match.save:1", new Dictionary<string, string>
        {
            ["opponent"] = "Hapoel Haifa FC", ["competition"] = "State Cup", ["date"] = "2027-02-24", ["venue"] = "away", ["stadium"] = "Sammy Ofer", ["goalsFor"] = "2", ["goalsAgainst"] = "2",
        });
        Assert.True(ok.Changed);
        var m = h.Matches[0];
        Assert.Equal(("Hapoel Haifa FC", "State Cup", "2027-02-24", "2026/27", "away", 2, 2), (m.Opponent, m.Competition, m.Date, m.Season, m.Venue, m.GoalsFor, m.GoalsAgainst));

        Assert.True(TrackerActions.Run(h, Save, Club, "match.delete:1", new Dictionary<string, string>()).Back);
        Assert.Empty(h.Matches);
        var page = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2027-03-01", "deleted");
        Assert.Equal("match.restore:1", page.Blocks.Single().Lines.Single().Actions.Single().Action);
        TrackerActions.Run(h, Save, Club, "match.restore:1", new Dictionary<string, string>());
        Assert.Single(h.Matches);
        Assert.Empty(h.Deleted);
    }

    [Fact]
    public void TheDataTabOffersTheMergeButtons()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", P("Omri Glazer", 3)));
        h.Matches.Add(M("2", "2026-08-08", P("Glazer")));
        var page = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-01", "names");
        var line = page.Blocks.Single().Lines.Single();
        Assert.Equal(new[] { "merge:Omri Glazer|Glazer", "merge:Glazer|Omri Glazer", "notsame:Omri Glazer|Glazer" }, line.Actions.Select(a => a.Action));
        var r = TrackerActions.Run(h, Save, Club, line.Actions[0].Action, new Dictionary<string, string>());
        Assert.True(r.Changed);
        Assert.Equal("Omri Glazer", h.Matches[1].Players[0].Name);
        Assert.Equal("Omri Glazer", h.NameAliases["glazer"]);
        Assert.StartsWith("No two names in this save look like one player.", TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-01", "names").Blocks.Single().Note);

        var mergeInto = TrackerBuilder.Build(h, Save, Club, null, "data", "mergeinto:Omri Glazer", "2026-09-01");
        Assert.True(mergeInto.Detail);
    }

    [Fact]
    public void APairCarriesBothNamesTheReasonAndItsThreeButtons()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", P("Omri Glazer", 3)));
        h.Matches.Add(M("2", "2026-08-08", P("Glazer")));
        h.Players.Add(new PlayerProfile { Name = "Omri Glazer", FmId = 3, Nation = "Israel" });
        var page = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-01", "names");
        var card = page.Blocks.Single();
        var pair = card.Lines.Single();
        Assert.Equal(new[] { "Omri Glazer", "Glazer" }, pair.Players!.Select(p => p.Name));   // each beside his picture
        Assert.Equal("same surname · 1 and 1 apps · never played in the same match", pair.Sub);
        Assert.Equal(new[] { "Same — keep Omri Glazer", "keep Glazer", "Different" }, pair.Actions.Select(a => a.Label));
        Assert.Contains("moves his matches, goals and transfers to the name kept, and the old name is remembered", card.Note);

        Flags.Apply(page, h, Save);
        Assert.Equal("Israel", pair.Players![0].Flag);
    }

    [Fact]
    public void MergingPicksAPlayerThenWhoHeIs()
    {
        var h = new History();
        h.Matches.Add(M("1", "2026-08-01", P("Omri Glazer", 3), P("Kani", 9)));
        h.Matches.Add(M("2", "2026-08-08", P("Glazer")));
        var pick = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-01", "merge");
        Assert.Equal(new[] { "mergeinto:Glazer", "mergeinto:Kani", "mergeinto:Omri Glazer" }, pick.Blocks.Last().Lines.Select(l => l.Open));
        Assert.All(pick.Blocks.Last().Lines, l => Assert.Equal(l.Text, l.Player!.Name));

        var into = TrackerBuilder.Build(h, Save, Club, null, "data", "mergeinto:Glazer", "2026-09-01", "merge");
        var rows = into.Blocks.Last().Lines;
        Assert.Equal(("Omri Glazer", "1 apps · FM id 3 · same surname", "merge:Omri Glazer|Glazer"), (rows[0].Text, rows[0].Sub, rows[0].Actions.Single().Action));
        Assert.Equal("1 apps · FM id 9", rows[1].Sub);
        Assert.StartsWith("His matches, goals and transfers move", into.Blocks[0].Note);
        Assert.Equal("1 apps", into.Subtitle);

        // Nobody else in the save: said, not an empty card.
        var alone = new History();
        alone.Matches.Add(M("1", "2026-08-01", P("Kani", 9)));
        Assert.Contains("no other player", TrackerBuilder.Build(alone, Save, Club, null, "data", "mergeinto:Kani", "2026-09-01", "merge").Blocks.Last().Note);
    }

    [Fact]
    public void ARememberedNameNamesThePlayerItMeans()
    {
        var h = new History();
        h.NameAliases["glazer"] = "Omri Glazer";
        h.Players.Add(new PlayerProfile { Name = "Omri Glazer", Nation = "Israel" });
        var page = TrackerBuilder.Build(h, Save, Club, null, "data", null, "2026-09-01", "aliases");
        var row = page.Blocks.Last().Lines.Single();
        Assert.Equal(("glazer", "Omri Glazer", "saved under Omri Glazer"), (row.Text, row.SubPlayers!.Single().Name, row.SubPlayers!.Single().Text));
        Assert.Equal("1 · every save", page.Blocks.Last().Source);     // a merge holds in every save, not only this one
        Flags.Apply(page, h, Save);
        Assert.Equal("Israel", row.SubPlayers!.Single().Flag);
    }

    [Theory]
    [InlineData("missing"), InlineData("activity"), InlineData("names"), InlineData("merge"), InlineData("deleted"), InlineData("aliases")]
    public void ADataSectionWithNothingToDoSaysWhyAndHow(string view)
    {
        var page = TrackerBuilder.Build(new History(), Save, Club, null, "data", null, "2026-09-01", view);
        var b = page.Blocks.Single();
        Assert.Equal(("note", "datawide"), (b.Kind, b.Slot));
        Assert.True(b.Title.Length > 0 && b.Note.Length > 40, b.Note);
        Assert.Equal("No save yet", page.Scope);
    }

    [Fact]
    public void TheHallOfFameIsKeptPerClub()
    {
        var h = new History();
        var add = TrackerActions.Run(h, Save, Club, "hof.save:new", new Dictionary<string, string> { ["category"] = "Legends", ["player"] = "Zahi Armeli", ["value"] = "1980–1995", ["shirt"] = "9" });
        Assert.True(add.Changed);
        var e = h.HallOfFame.Single();
        Assert.Equal((Club, "Legends", "Zahi Armeli", 9), (e.Club, e.Category, e.Player, e.Shirt!.Value));
        Assert.Equal("neg", TrackerActions.Run(h, Save, Club, "hof.save:new", new Dictionary<string, string> { ["category"] = "", ["player"] = "x" }).Tone);
        Assert.Equal("neg", TrackerActions.Run(h, Save, Club, "hof.save:" + e.Id, new Dictionary<string, string> { ["category"] = "Legends", ["player"] = "x", ["shirt"] = "100" }).Tone);

        var view = TrackerBuilder.Build(h, Save, Club, null, "records", null, "2026-09-01", "hof");
        Assert.Contains(view.Blocks, b => b.Title == "Legends" && b.Lines.Single().Text == "#9  Zahi Armeli");
        Assert.DoesNotContain(TrackerBuilder.Build(h, Save, "Hapoel Haifa", null, "records", null, "2026-09-01", "hof").Blocks, b => b.Title == "Legends");
        TrackerActions.Run(h, Save, Club, "hof.delete:" + e.Id, new Dictionary<string, string>());
        Assert.Empty(h.HallOfFame);
    }

    [Fact]
    public void TheSameManTwiceInAMatchIsFolded()
    {
        var h = new History();
        var saba = P("Saba", 42029692); saba.FullName = "Dia'a Saba"; saba.Rating = 6.9;
        saba.Stats = new Dictionary<string, double> { ["PassAttempts"] = 41 };
        var sabia = P("Sabia"); sabia.FullName = "Dia'a Saba"; sabia.Rating = 6.9;
        var m = M("1", "2027-01-23", P("Glazer", 42058059), saba, sabia);
        var other = M("2", "2027-01-30", P("Sabia"));
        other.Goals = new List<StoredGoal> { new() { Scorer = "Sabia", Minute = 12 } };
        h.Matches.AddRange(new[] { m, other });

        Assert.Equal(new[] { ("Saba", "Sabia") }, DataFixes.ShadowRows(h));
        Assert.Equal(1, DataFixes.FoldShadowRows(h));
        Assert.Equal(new[] { "Glazer", "Saba" }, m.Players.Select(p => p.Name));
        Assert.Equal(42029692, m.Players[1].FmId);
        Assert.Equal(41, m.Players[1].Stats!["PassAttempts"]);
        Assert.Equal("Saba", other.Players[0].Name);
        Assert.Equal("Saba", other.Goals![0].Scorer);
        Assert.Equal("Saba", DataFixes.Resolve(h, "Sabia"));
        Assert.Empty(DataFixes.ShadowRows(h));
    }

    [Fact]
    public void AnotherManWithHisOwnIdOrAnotherRatingIsLeftAlone()
    {
        var h = new History();
        var a = P("Saba", 1); a.FullName = "Dia'a Saba";
        var b = P("Sabia"); b.FullName = "Dia'a Saba"; b.Rating = 8.1;
        var c = P("Levi"); c.FullName = "Yarin Levi";
        var d = P("Y. Levi", 2); d.FullName = "Yarin Levi";
        h.Matches.Add(M("1", "2027-01-23", a, b, c, d));
        h.Matches.Add(M("2", "2027-01-30", P("Levi", 3)));
        Assert.Empty(DataFixes.ShadowRows(h));
    }
}
