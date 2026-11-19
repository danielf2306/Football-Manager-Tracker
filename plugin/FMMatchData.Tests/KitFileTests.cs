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
}
