using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core;
using FMMatchData.Core.Tracker;
using Xunit;

/// <summary>The numbers of FM's Player Stats screen, as the Tracker's match and player pages show them.</summary>
public class PlayerStatCatalogTests
{
    private static StoredPlayer P(string name, int min, bool started, Dictionary<string, double>? stats) =>
        new() { Name = name, Minutes = min, Started = started, Stats = stats };

    [Fact]
    public void A_match_gets_a_table_per_group_with_only_the_numbers_somebody_has()
    {
        var m = new StoredMatch
        {
            Players =
            {
                P("Kani", 90, true, new() { ["ExpectedGoals"] = 0.456, ["ShotsOnTarget"] = 2, ["TotalShots"] = 5, ["PassCompleted"] = 20, ["PassAttempts"] = 25, ["TotalSaves"] = 0 }),
                P("Glazer", 90, true, new() { ["TotalSaves"] = 4, ["PassCompleted"] = 10, ["PassAttempts"] = 20, ["ExpectedGoals"] = 0 }),
                P("No Stats", 90, true, null),
            },
        };
        var blocks = PlayerStatCatalog.MatchBlocks(m);
        Assert.Equal(new[] { "Player stats · Attacking", "Player stats · Passing", "Player stats · Goalkeeping" }, blocks.Select(b => b.Title));
        var att = blocks[0];
        Assert.Equal(new[] { "Player", "xG", "Shots on target" }, att.Columns.Select(c => c.Title));
        Assert.Equal(new[] { "Kani", "0.46", "2/5" }, att.Rows[0].Cells);
        Assert.Equal(new[] { "Glazer", "0.00", "—" }, att.Rows[1].Cells);
        Assert.Equal("player:Kani", att.Rows[0].Open);
        // only the keeper in the keepers' table
        Assert.Equal(new[] { "Glazer" }, blocks[2].Rows.Select(r => r.Cells[0]));
        Assert.Empty(PlayerStatCatalog.MatchBlocks(new StoredMatch { Players = { P("X", 90, true, null) } }));
    }

    [Fact]
    public void A_player_gets_totals_with_per_90_over_the_matches_that_carry_each_number()
    {
        var rows = new[]
        {
            P("Kani", 90, true, new() { ["KeyPasses"] = 3, ["PassCompleted"] = 30, ["PassAttempts"] = 40, ["Zebras"] = 2 }),
            P("Kani", 90, true, new() { ["KeyPasses"] = 1, ["PassCompleted"] = 30, ["PassAttempts"] = 40 }),
            P("Kani", 90, true, new() { ["KeyPasses"] = 2 }),
            P("Kani", 90, true, null),
        };
        var blocks = PlayerStatCatalog.TotalsBlocks(rows);
        Assert.Equal(new[] { "FM match stats · Attacking", "FM match stats · Passing", "FM match stats · Other" }, blocks.Select(b => b.Title));
        var key = blocks[0].Lines.Single();
        Assert.Equal(("Key passes", "6", "2.00 per 90"), (key.Text, key.Value, key.Sub));
        var passes = blocks[1].Lines.Single();
        Assert.Equal(("60/80 · 75%", (string?)null), (passes.Value, passes.Sub));   // 180 minutes carry it: no per 90 yet
        Assert.Equal("Zebras", blocks[2].Lines.Single().Text);
        Assert.Equal("Passes completed", PlayerStatCatalog.Label("PassesCompleted"));
        Assert.Empty(PlayerStatCatalog.TotalsBlocks(new[] { P("X", 90, true, null) }));
    }
}
