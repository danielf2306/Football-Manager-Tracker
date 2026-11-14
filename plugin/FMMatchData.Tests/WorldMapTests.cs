using System.IO;
using FMMatchData.Core;
using Xunit;

namespace FMMatchData.Tests;

public class WorldMapTests
{
    public WorldMapTests() =>
        WorldMap.Load(File.ReadAllText(Path.Combine(ScreenGoldenTests.RepoRoot(), "plugin", "FMMatchData", "Data", "worldmap.json")));

    // The same names in src/worldMapPluginData.test.ts.
    [Theory]
    [InlineData("Israel", "IL")]
    [InlineData("Côte d'Ivoire", "CI")]
    [InlineData("England", "GB")]
    [InlineData("Malta", "MT")]
    [InlineData("U.S.A.", "US")]
    [InlineData("Bosnia & Herzegovina", "BA")]
    [InlineData("Atlantis", null)]
    [InlineData("", null)]
    public void ANationIsFoundAsTheAppFindsIt(string nation, string? iso) => Assert.Equal(iso, WorldMap.Iso(nation));

    [Fact]
    public void EveryNameHasAPlaceOnTheMap()
    {
        Assert.True(WorldMap.Count > 200);
        foreach (var name in new[] { "Israel", "Brazil", "Japan", "Malta", "Scotland", "Australia" })
        {
            var p = WorldMap.Place(WorldMap.Iso(name)!);
            Assert.NotNull(p);
            Assert.InRange(p!.Value.X, 0, 1);
            Assert.InRange(p.Value.Y, 0, 1);
        }
        // West to east, north to south — the projection the app draws.
        Assert.True(WorldMap.Place("BR")!.Value.X < WorldMap.Place("IL")!.Value.X);
        Assert.True(WorldMap.Place("IL")!.Value.X < WorldMap.Place("JP")!.Value.X);
        Assert.True(WorldMap.Place("GB")!.Value.Y < WorldMap.Place("AU")!.Value.Y);
    }
}
