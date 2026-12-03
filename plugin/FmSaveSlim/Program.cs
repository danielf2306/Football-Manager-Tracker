// FmSaveSlim — copies the blocks the research needs of a Football Manager save (.fm) into a zip
// that is small enough to send: every block except the world database (game_db)
// and anything else over the size limit. The blocks are copied as they are in the
// save (zstd frames) — nothing is changed, the save itself is only read.
using System.IO.Compression;
using System.Text;
using ZstdSharp;

const long HeaderLen = 26;
long limitMb = 40;
string? path = args.FirstOrDefault(a => !a.StartsWith("--"));
foreach (var a in args) if (a.StartsWith("--limit=") && long.TryParse(a[8..], out var l)) limitMb = l;
bool all = args.Contains("--all");

if (path == null)
{
    var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
    var dirs = new[] { "Football Manager 27", "Football Manager 26" }
        .Select(n => Path.Combine(docs, "Sports Interactive", n, "games")).Where(Directory.Exists).ToList();
    path = dirs.SelectMany(d => Directory.GetFiles(d, "*.fm")).OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
    if (path == null) { Console.WriteLine("No .fm save found. Drag the save file onto FmSaveSlim.exe."); Pause(); return; }
}
Console.WriteLine($"Save: {path} ({new FileInfo(path).Length / 1048576.0:0.0} MB)");

using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
var tailLen = (int)Math.Min(fs.Length, 8L << 20);
var tail = new byte[tailLen];
fs.Seek(fs.Length - tailLen, SeekOrigin.Begin);
fs.ReadExactly(tail);
var fmf = LastIndexOf(tail, "fmf."u8.ToArray());
var magic = fmf < 0 ? -1 : tail.AsSpan(fmf).IndexOf(new byte[] { 0x28, 0xB5, 0x2F, 0xFD });
if (magic < 0) { Console.WriteLine("This doesn't look like an FM save (no directory found)."); Pause(); return; }
var dir = DecompressStream(tail, fmf + magic);

var blocks = new List<(string Name, long Off, long Comp, long Decomp)>();
var sig = new byte[] { 4, 0, 0, 0, 46, 100, 97, 116 };
for (int i = 0; i < dir.Length - 4;)
{
    uint n = BitConverter.ToUInt32(dir, i);
    if (n >= 3 && n <= 64 && i + 4 + n + sig.Length + 24 <= dir.Length
        && dir.AsSpan(i + 4, (int)n).ToArray().All(b => (b >= 97 && b <= 122) || b == 95)
        && dir.AsSpan(i + 4 + (int)n, sig.Length).SequenceEqual(sig))
    {
        int p = i + 4 + (int)n + sig.Length;
        blocks.Add((Encoding.ASCII.GetString(dir, i + 4, (int)n), (long)BitConverter.ToUInt64(dir, p), (long)BitConverter.ToUInt64(dir, p + 8), (long)BitConverter.ToUInt64(dir, p + 16)));
        i = p + 24;
    }
    else i++;
}
Console.WriteLine($"{blocks.Count} blocks in the save.");

// What goes: the blocks the research needs (each up to 25 MB) and any other block under 2 MB;
// the world database never. The output is split into zips of at most PartMb each, so every
// part can be sent on its own (a block bigger than a part is cut into pieces .000, .001 …).
// First round: the matches. player_stats (~30 MB in the user's save) waits for a second round (--stats).
var wanted = new HashSet<string> { "save_game_summary", "fix_man", "injury_manager", "match_stats_cfg", "play_fixture_manager", "humans", "sim_stats" };
if (args.Contains("--stats")) wanted = new HashSet<string> { "player_stats" };
long partBytes = (long)(args.Select(a => a.StartsWith("--part=") && long.TryParse(a[7..], out var pm) ? pm : 0).FirstOrDefault(x => x > 0) is var pmb && pmb > 0 ? pmb : 9) << 20;
bool Take((string Name, long Off, long Comp, long Decomp) b) =>
    all || (b.Name != "game_db" && ((wanted.Contains(b.Name) && b.Comp <= 60L << 20) || (!args.Contains("--stats") && b.Comp <= 2L << 20) || b.Comp <= limitMb << 20 && args.Any(a => a.StartsWith("--limit="))));

var baseName = Path.Combine(Path.GetDirectoryName(path)!, Path.GetFileNameWithoutExtension(path) + " - slim");
foreach (var old in Directory.GetFiles(Path.GetDirectoryName(path)!, Path.GetFileName(baseName) + "*.zip")) File.Delete(old);
var list = new StringBuilder("name\tcompressed\tdecompressed\toffset\tincluded\n");
var parts = new List<string>();
ZipArchive? zip = null;
long inPart = 0;
ZipArchive Part()
{
    if (zip != null && inPart < partBytes) return zip;
    zip?.Dispose();
    var name = $"{baseName} {parts.Count + 1}.zip";
    parts.Add(name);
    inPart = 0;
    return zip = ZipFile.Open(name, ZipArchiveMode.Create);
}

var header = new byte[HeaderLen];
fs.Seek(0, SeekOrigin.Begin);
fs.ReadExactly(header);
using (var w = Part().CreateEntry("header.bin").Open()) w.Write(header);
using (var w = Part().CreateEntry("directory.bin").Open()) w.Write(dir);
inPart += dir.Length + HeaderLen;
long total = 0;
foreach (var b in blocks.OrderBy(b => b.Off))
{
    bool take = Take(b);
    list.Append($"{b.Name}\t{b.Comp}\t{b.Decomp}\t{b.Off}\t{(take ? "yes" : "no")}\n");
    Console.WriteLine($"  {(take ? "+" : "-")} {b.Name,-32} {b.Comp / 1024.0,10:0} KB (unpacked {b.Decomp / 1024.0:0} KB)");
    if (!take) continue;
    total += b.Comp;
    fs.Seek(HeaderLen + b.Off, SeekOrigin.Begin);
    var buf = new byte[1 << 20];
    int piece = 0;
    for (long left = b.Comp; left > 0; piece++)
    {
        if (partBytes - inPart < 64 << 10) inPart = partBytes;   // too little room left: next part
        var archive = Part();
        var room = partBytes - inPart;
        var entryName = b.Comp <= room && piece == 0 ? b.Name + ".zst" : $"{b.Name}.zst.{piece:000}";
        using var w = archive.CreateEntry(entryName, CompressionLevel.NoCompression).Open();
        long chunk = Math.Min(left, room);
        for (long c = chunk; c > 0;)
        {
            int got = fs.Read(buf, 0, (int)Math.Min(buf.Length, c));
            if (got <= 0) { left = 0; break; }
            w.Write(buf, 0, got);
            c -= got; left -= got; inPart += got;
        }
    }
}
using (var w = new StreamWriter(Part().CreateEntry("blocks.txt").Open())) w.Write(list.ToString());
zip?.Dispose();
Console.WriteLine();
Console.WriteLine($"Done: {parts.Count} file(s), {total / 1048576.0:0.0} MB of blocks — send each of them:");
foreach (var p in parts) Console.WriteLine($"  {p} ({new FileInfo(p).Length / 1048576.0:0.0} MB)");
Pause();

static void Pause() { if (!Console.IsInputRedirected) { Console.WriteLine("Press Enter to close."); Console.ReadLine(); } }

static int LastIndexOf(byte[] hay, byte[] needle)
{
    for (int i = hay.Length - needle.Length; i >= 0; i--)
        if (hay.AsSpan(i, needle.Length).SequenceEqual(needle)) return i;
    return -1;
}

static byte[] DecompressStream(byte[] data, int start)
{
    using var ms = new MemoryStream(data, start, data.Length - start, false);
    using var z = new DecompressionStream(ms);
    using var outMs = new MemoryStream();
    var buf = new byte[65536];
    try { int n; while ((n = z.Read(buf, 0, buf.Length)) > 0) outMs.Write(buf, 0, n); }
    catch (Exception) when (outMs.Length > 0) { /* trailing bytes after the frame */ }
    return outMs.ToArray();
}
