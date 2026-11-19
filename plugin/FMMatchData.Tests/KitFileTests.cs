using System.Collections.Generic;
using FMKitPicker;
using Xunit;

/// <summary>FM Kit Picker's kit packs: the classic one and the per-club one (league\club\, a 3d folder beside).</summary>
public class KitFileTests
{
    private const string Kits = @"C:\Users\me\Documents\Sports Interactive\Football Manager 27\graphics\kits";

    [Fact]
    public void FrontPicturesUnderEitherName()
    {
        Assert.Equal(new[] { "1093_home.png", "1093_home_kit.png" }, KitFiles.FrontNames(1093, 0));
        Assert.Equal(new[] { "1093_third.png", "1093_third_kit.png" }, KitFiles.FrontNames(1093, 2));
        Assert.Empty(KitFiles.FrontNames(1093, 3));
    }

    [Theory]
    [InlineData(Kits + @"\Ligat Ha'al\Maccabi Haifa\3d\1093_home_kit.png", true)]
    [InlineData(Kits + @"\Ligat Ha'al\Maccabi Haifa\1093_home_kit.png", false)]
    [InlineData(Kits + @"\3D\Israel\1093_home_3d.png", true)]
    [InlineData(Kits + @"\1093_home.png", false)]
    [InlineData(Kits + @"\3dkits pack\1093_home.png", false)]
    public void ThreeDFoldersHoldTextures(string path, bool in3d) =>
        Assert.Equal(in3d, KitFiles.InFolder3d(Kits, path.Replace('\\', System.IO.Path.DirectorySeparatorChar)));

    [Theory]
    [InlineData("1093_home_kit.png", 1093L, "home")]
    [InlineData("1093_third_kit.png", 1093L, "third")]
    [InlineData("1093_gk_away_kit.png", 1093L, "gk_away")]
    [InlineData("1093_GK_Home_Kit.PNG", 1093L, "gk_home")]
    public void PackTextures(string file, long team, string kind) => Assert.Equal((team, kind), KitFiles.PackTextureOf(file));

    [Theory]
    [InlineData("1093_home.png")]
    [InlineData("1093_home_3d.png")]
    [InlineData("k3d_1093_home.png")]
    [InlineData("config.xml")]
    public void NotAPackTexture(string file) => Assert.Null(KitFiles.PackTextureOf(file));

    [Fact]
    public void AClubWithAPackLooksForItsNameFirst()
    {
        Assert.Equal(new[] { "1093_away_kit.png", "1093_away.png" }, KitFiles.FrontNames(1093, 1, packFirst: true));
        Assert.Equal(KitFiles.FrontNames(1093, 1), KitFiles.FrontNames(1093, 1, packFirst: false));
    }

    [Theory]
    [InlineData("1093_home_3d.png", 1093L)]
    [InlineData("1093_gk_third_3d.png", 1093L)]
    [InlineData("k3d_1093_goalkeeper.png", 1093L)]
    [InlineData("K3D_885_Away.png", 885L)]
    [InlineData("1093_home_kit.png", null)]
    [InlineData("1093_home.png", null)]
    public void OlderLayoutTextures(string file, long? team) => Assert.Equal(team, KitFiles.OldTextureTeam(file));

    [Fact]
    public void AnOlderFolderGivesWayOnlyWhenAllItsClubsHaveAPack()
    {
        var packs = new HashSet<long> { 1093, 885 };
        // kits\3D\Man\Israel\Maccabi Haifa — the user's folder.
        Assert.True(KitFiles.ShadowedByPacks(new[] { "1093_away_3d.png", "1093_home_3d.png", "1093_third_3d.png" }, packs));
        // A club without a pack in the same folder: left alone.
        Assert.False(KitFiles.ShadowedByPacks(new[] { "1093_home_3d.png", "777_home_3d.png" }, packs));
        // A picture of unknown name: left alone.
        Assert.False(KitFiles.ShadowedByPacks(new[] { "1093_home_3d.png", "shirt.png" }, packs));
        // Nothing in it: nothing to set aside.
        Assert.False(KitFiles.ShadowedByPacks(System.Array.Empty<string>(), packs));
        Assert.True(KitFiles.ShadowedByPacks(new[] { "k3d_885_home.png", "k3d_885_goalkeeper.png" }, packs));
    }

    [Fact]
    public void APacksConfigNamesItsKeeperTextures()
    {
        var xml = @"<record>
  <list id=""maps"">
    <record from=""1093_gk_home_kit"" to=""graphics/pictures/club/1093/kit_textures/goalkeeper""/>
    <record to=""graphics/pictures/club/1093/kit_textures/goalkeeper_away"" from=""1093_gk_away_kit""/>
    <record from=""1093_home_kit"" to=""graphics/pictures/club/1093/kit_textures/home""/>
  </list>
</record>";
        var records = KitFiles.ConfigRecords(xml);
        Assert.Equal(3, records.Length);
        Assert.Equal(("1093_gk_away_kit", "graphics/pictures/club/1093/kit_textures/goalkeeper_away"), records[1]);
        Assert.Equal((1093L, "gk_away"), KitFiles.PackTextureOfRecord(records[1].From));
        Assert.Equal((1093L, "gk_home"), KitFiles.PackTextureOfRecord("3d/1093_gk_home_kit.png"));
        Assert.Equal(new[] { "kit3d_1093_goalkeeper", "pictures/club/1093/kit_textures/goalkeeper" }, KitFiles.ResourceNames(records[0].To));
        Assert.Empty(KitFiles.ResourceNames("graphics/pictures/club/1093/logo"));
    }

    [Fact]
    public void AKeeperNeverBorrowsAnotherKitsTexture()
    {
        Assert.Contains("kit3d_1093_goalkeeper", KitFiles.KeeperResources(1093, "gk_home"));
        Assert.Contains("kit3d_1093_gk_away", KitFiles.KeeperResources(1093, "gk_away"));
        Assert.DoesNotContain("kit3d_1093_goalkeeper", KitFiles.KeeperResources(1093, "gk_away"));
    }
}
