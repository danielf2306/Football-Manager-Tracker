using System;
using System.IO;
using System.Linq;
using FMMatchData.Core.Images;
using Xunit;

/// <summary>Core.Images.ImageIndex on a made-up graphics folder laid out like the real packs.</summary>
public class ImageIndexTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "fmmd-images-" + Guid.NewGuid().ToString("N"));

    private string Touch(params string[] parts)
    {
        var f = Path.Combine(new[] { _root }.Concat(parts).ToArray());
        Directory.CreateDirectory(Path.GetDirectoryName(f)!);
        File.WriteAllBytes(f, new byte[] { 1 });
        return f;
    }

    public void Dispose() { try { Directory.Delete(_root, true); } catch { } }

    [Fact]
    public void CrestsByIdByNameAndByConfigRecord()
    {
        var byId = Touch("Logos TCM", "Clubs", "Normal", "1087.png");
        Touch("Logos TCM", "Clubs", "Small", "1087.png");
        var named = Touch("Logos TCM", "Clubs", "Hapoel Haifa.png");
        var mapped = Touch("Logos TCM", "Clubs", "mta.png");
        File.WriteAllText(Path.Combine(_root, "Logos TCM", "Clubs", "config.xml"),
            "<record from=\"mta\" to=\"graphics/pictures/club/1090/logo\"/>\n<record from=\"Maccabi Haifa\" to=\"graphics/pictures/club/1087/logo\"/>");
        var comp = Touch("Logos TCM", "Competitions", "7860000.png");
        Touch("Logos TCM", "Nations", "1.png");

        var ix = ImageIndex.Build(_root);
        Assert.Equal(byId, ix.Crest(null, 1087));           // normal size wins
        Assert.Equal(byId, ix.Crest("Maccabi Haifa"));      // a record's name → its id → the crest
        Assert.Equal(named, ix.Crest("Hapoel Haifa"));      // a file named after the club
        Assert.Equal(mapped, ix.Crest(null, 1090));         // a record's file
        Assert.Null(ix.Crest("Nowhere FC"));
        Assert.Equal(comp, ix.CompLogo(null, 7860000));
        Assert.False(ix.Crests.ContainsKey(1));             // nation flags aren't crests
    }

    [Fact]
    public void FacesByIdPrefixAndRecord()
    {
        var plain = Touch("Sortitout", "faces", "12093350.png");
        var club = Touch("MHFC_FM27", "mhfc_face_2000350338.png");
        var odd = Touch("Cutout", "john smith.png");
        File.WriteAllText(Path.Combine(_root, "Cutout", "config.xml"),
            "<record from=\"john smith\" to=\"graphics/pictures/person/555/portrait\"/>");
        Touch("Logos TCM", "Clubs", "12093350.png"); // a crest named like a face id isn't a face

        var ix = ImageIndex.Build(_root);
        Assert.Equal(plain, ix.Face(12093350));
        Assert.Equal(club, ix.Face(2000350338));
        Assert.Equal(odd, ix.Face(555));
        Assert.Null(ix.Face(42));
    }

    [Fact]
    public void APictureDroppedWithFaceDropWinsOverThePacks()
    {
        // FM's documents folder: graphics\ and, beside it, the FaceDrop mod's facedrop\.
        var graphics = Path.Combine(_root, "graphics");
        var packed = Touch("graphics", "Sortitout", "faces", "12093350.png");
        var dropped = Touch("facedrop", "My career", "person_12093350.jpg");
        var only = Touch("facedrop", "43001122.png");
        Touch("facedrop", "notes.txt");
        Touch("facedrop", "person_default.png");   // no id in the name: nobody's picture

        var ix = ImageIndex.Build(graphics);
        Assert.Equal(dropped, ix.Face(12093350));   // the user's own choice
        Assert.Equal(only, ix.Face(43001122));      // a player the packs don't have
        Assert.Equal(2, ix.DroppedFaces.Count);
        File.Delete(dropped);
        Assert.Equal(packed, ImageIndex.Build(graphics).Face(12093350));
    }

    [Fact]
    public void APictureKeptFromFmIsFoundOnceItIsWritten()
    {
        var graphics = Path.Combine(_root, "graphics");
        Touch("graphics", "Sortitout", "faces", "111.png");
        ImageIndex.CapturedFolder = Path.Combine(_root, "faces");
        try
        {
            var ix = ImageIndex.Build(graphics);
            Assert.Null(ix.Face(43001122));               // no file for him yet (and that answer is remembered)
            var kept = Touch("faces", "43001122.png");    // FaceCapture just wrote it
            Assert.Null(ix.Face(43001122));
            ix.ForgetFace(43001122);
            Assert.Equal(kept, ix.Face(43001122));
        }
        finally { ImageIndex.CapturedFolder = null; }
    }

    [Theory]
    [InlineData("12093350.png", 12093350L)]
    [InlineData("mhfc_face_2000350338.png", 2000350338L)]
    [InlineData("2000350338 (1).png", 2000350338L)]
    [InlineData("face_77.png", 77L)]
    [InlineData("kit_77.png", null)]
    public void FaceFileIdAsTheApp(string file, long? id) => Assert.Equal(id, ImageIndex.FaceFileId(file));
}
