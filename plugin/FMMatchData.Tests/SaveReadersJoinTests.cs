using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Save;
using Xunit;

/// <summary>The two readers of players' details (match frames 0.38.0, game_db person records 0.37.4) run one after the other.</summary>
public class SaveReadersJoinTests
{
    private static SavePersonDetails Person(string file, int fmId)
    {
        var b = SaveDetailsTests.Fixture(file);
        for (int i = 0; i + 20 < b.Length; i++)
            if (SaveSquad.PersonAt(b, i, b.Length) is { } p && p.FmId == fmId) return SavePeople.DetailsBefore(b, i, 0)!;
        throw new Exception("not found");
    }

    private static List<SavePlayerDetail> Frames() => SaveDetails.Of(SaveMatchFrames.Of(SaveDetailsTests.Fixture("match_stats_cfg-netanya-hadera.zst"), 893), 893);

    private static List<SavePersonDetails> People() => new() { Person("person-glazer.bin", 42058059), Person("person-lavi.bin", 42058467), Person("person-zemura.bin", 29164969) };

    [Fact]
    public void BothReadersGiveTheSamePlayerTheSameDate()
    {
        var frames = Frames().ToDictionary(d => d.FmId);
        var both = People().Where(p => frames.ContainsKey(p.FmId)).ToList();
        Assert.NotEmpty(both);
        Assert.All(both, p => Assert.Equal(frames[p.FmId].BirthDate, p.BirthDate));
        Console.WriteLine("both readers: " + string.Join(", ", both.Select(p => $"{p.FmId} {p.BirthDate}")));
    }

    private static History H()
    {
        var h = new History();
        h.Players.Add(new PlayerProfile { Name = "Glazer", FmId = 42058059 });
        h.Players.Add(new PlayerProfile { Name = "Lavi", FmId = 42058467, BirthDate = "1996-08-26" });
        h.Matches.Add(new StoredMatch { SaveKey = "s", Date = "2027-04-07", Players = { new StoredPlayer { Name = "Zemura", FmId = 29164969 }, new StoredPlayer { Name = "Lavi", FmId = 42058467 } } });
        return h;
    }

    private static string State(History h) => string.Join("\n", h.Players.OrderBy(p => p.FmId).Select(p => $"{p.FmId}|{p.Name}|{p.BirthDate}|{p.FullName}|{p.Nation}|{p.SecondNation}|{p.Height}"));

    [Fact]
    public void EitherOrderFillsTheSameAndNeitherOverwrites()
    {
        var a = H(); SaveDetails.Apply(a, "s", Frames()); SavePeople.Fill(a, "s", People(), new Dictionary<int, string>());
        var b = H(); SavePeople.Fill(b, "s", People(), new Dictionary<int, string>()); SaveDetails.Apply(b, "s", Frames()); SavePeople.Fill(b, "s", People(), new Dictionary<int, string>());
        Assert.Equal(State(a), State(b));
        Assert.Equal("1996-08-26", a.Players.Single(p => p.FmId == 42058467).BirthDate);        // what was there stays
        var z = a.Players.Single(p => p.FmId == 29164969);
        Assert.Equal(("1999-11-14", "Jordan Bhekithemba Zemura"), (z.BirthDate, z.FullName));   // not in those frames: only the person record has him
        // A second read changes nothing: no save after save of pop-ups.
        Assert.Empty(SaveDetails.Apply(a, "s", Frames()).Filled);
        Assert.Equal("unchanged", SavePeople.Fill(a, "s", People(), new Dictionary<int, string>()).Result.Status);
    }
}
