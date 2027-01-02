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

// --find: look through EVERY block (the world database too), decompressed as a stream, for a
// known match's numbers — the Netanya 1-2 Maccabi Haifa match of 3 Apr 2027 by default (passes
// 519 / 589 and 379 / 455, ratings 7.51 / 8.37 / 6.89 / 7.40) or --find=a,b,c,d — in several
// encodings, all within 256 bytes. Each place is written (±4 KB) into "<save> - found.zip".
if (args.Any(a => a == "--find" || a.StartsWith("--find=")))
{
    var arg = args.First(a => a == "--find" || a.StartsWith("--find="));
    var nums = arg.Contains('=') ? arg[7..].Split(',').Select(double.Parse).ToArray() : null;
    var sets = new List<(string Name, byte[][] Probes)>();
    if (nums != null)
    {
        sets.Add(("u16", nums.Select(n => BitConverter.GetBytes((ushort)n)).ToArray()));
        sets.Add(("u32", nums.Select(n => BitConverter.GetBytes((uint)n)).ToArray()));
        sets.Add(("f32", nums.Select(n => BitConverter.GetBytes((float)n)).ToArray()));
        sets.Add(("u16x100", nums.Select(n => BitConverter.GetBytes((ushort)Math.Round(n * 100))).ToArray()));
    }
    else
    {
        ushort[] passes = { 519, 589, 379, 455 };
        double[] ratings = { 7.51, 8.37, 6.89, 7.40 };
        sets.Add(("passes u16", passes.Select(n => BitConverter.GetBytes(n)).ToArray()));
        sets.Add(("passes u32", passes.Select(n => BitConverter.GetBytes((uint)n)).ToArray()));
        sets.Add(("passes f32", passes.Select(n => BitConverter.GetBytes((float)n)).ToArray()));
        sets.Add(("ratings u16x100", ratings.Select(n => BitConverter.GetBytes((ushort)Math.Round(n * 100))).ToArray()));
        sets.Add(("ratings f32", ratings.Select(n => BitConverter.GetBytes((float)n)).ToArray()));
        sets.Add(("ratings f64", ratings.Select(n => BitConverter.GetBytes(n)).ToArray()));
    }
    var foundPath = Path.Combine(Path.GetDirectoryName(path)!, Path.GetFileNameWithoutExtension(path) + " - found.zip");
    if (File.Exists(foundPath)) File.Delete(foundPath);
    int hitsTotal = 0;
    using (var zipF = ZipFile.Open(foundPath, ZipArchiveMode.Create))
    {
        var report = new StringBuilder();
        foreach (var b in blocks.OrderBy(b => b.Off))
        {
            Console.Write($"  {b.Name,-32} {b.Decomp / 1048576.0,8:0.0} MB ... ");
            int hits = 0;
            try
            {
                fs.Seek(HeaderLen + b.Off, SeekOrigin.Begin);
                using var raw = new BoundedStream(fs, b.Comp);
                using var z = new DecompressionStream(raw);
                const int Chunk = 8 << 20, Keep = 8 << 10;
                var buf = new byte[Chunk + Keep];
                int have = 0;
                long baseOff = 0;   // offset in the block of buf[0]
                while (true)
                {
                    // Fill the buffer (a stream read may return less than asked) before scanning it.
                    int got = 0;
                    bool last = false;
                    while (have < Chunk + Keep)
                    {
                        got = z.Read(buf, have, Chunk + Keep - have);
                        if (got <= 0) { last = true; break; }
                        have += got;
                    }
                    if (have == 0) break;
                    int scanEnd = last ? have : have - Keep;
                    foreach (var (name, probes) in sets)
                    {
                        var span = buf.AsSpan(0, have);
                        int from = 0;
                        while (from < scanEnd)
                        {
                            int i = span[from..scanEnd].IndexOf(probes[0]);
                            if (i < 0) break;
                            i += from;
                            int lo = Math.Max(0, i - 256), hi = Math.Min(have, i + 256);
                            bool near = true;
                            foreach (var p in probes.Skip(1)) if (buf.AsSpan(lo, hi - lo).IndexOf(p) < 0) { near = false; break; }
                            if (near && hits < 20)
                            {
                                hits++; hitsTotal++;
                                long at = baseOff + i;
                                report.Append($"{b.Name}\t{at}\t{name}\n");
                                int s0 = Math.Max(0, i - 4096), s1 = Math.Min(have, i + 4096);
                                using var w = zipF.CreateEntry($"{b.Name}@{at - (i - s0)}.bin").Open();
                                w.Write(buf, s0, s1 - s0);
                            }
                            from = i + 1;
                        }
                    }
                    if (last) break;
                    Buffer.BlockCopy(buf, have - Keep, buf, 0, Keep);
                    baseOff += have - Keep;
                    have = Keep;
                }
                Console.WriteLine(hits > 0 ? $"{hits} place(s)" : "-");
            }
            catch (Exception e) { Console.WriteLine("couldn't read: " + e.Message); }
        }
        using (var w = new StreamWriter(zipF.CreateEntry("found.txt").Open())) w.Write(report.Length > 0 ? report.ToString() : "nothing found\n");
    }
    Console.WriteLine();
    Console.WriteLine(hitsTotal > 0 ? $"Found {hitsTotal} place(s) — send {foundPath}" : $"Nothing found. Send {foundPath} anyway (it says so).");
    Pause();
    return;
}

// --people: where a save keeps the squad, transfers and injuries (FM Match Data's next step). Every
// block (the world database too) is searched for known players' FM ids as 4-byte numbers; each place
// (±2 KB, at most 12 per player per block) goes into "<save> - people.zip" with people.txt listing
// them, plus the small blocks whole (injury_manager, humans …). Default ids: the user's Maccabi Haifa
// 2027/28 squad, sold / loaned players and the injured ones; --people=id,id,… for others.
if (args.Any(a => a == "--people" || a.StartsWith("--people=")))
{
    var arg = args.First(a => a == "--people" || a.StartsWith("--people="));
    uint[] ids = arg.Contains('=') ? arg[9..].Split(',').Select(uint.Parse).ToArray() : new uint[]
    {
        42058059, 2000248062, 83261936, 42058467, 2000130356, 42082430, 19338024, 2000339863, 48038601, 42052885,
        42094193, 2000109819, 2000158496, 29164969, 16337125, 2000051881, 53181718, 2000410646, 2000414314, 62248917,
        2000365946, 42029692, 42051397, 2000515602, 2000188095, 42074305, 2000231529,
        42103931, 2000520154, 19249709, 2000015129, 2000512640, 2000360197, 2000308968, 2000347640, 2000574623, 2000332868,
    };
    var probes = ids.Select(BitConverter.GetBytes).ToArray();
    // --name=clubs → "<save> - clubs.zip" (clubs-research.bat: the same search for clubs' FM ids).
    var zipName = args.FirstOrDefault(a => a.StartsWith("--name="))?[7..] is { Length: > 0 } nm ? nm : "people";
    var outPath = Path.Combine(Path.GetDirectoryName(path)!, Path.GetFileNameWithoutExtension(path) + " - " + zipName + ".zip");
    if (File.Exists(outPath)) File.Delete(outPath);
    var report = new StringBuilder("block\toffset\tfm_id\n");
    var perId = new Dictionary<(string, uint), int>();
    int found = 0;
    using (var zipP = ZipFile.Open(outPath, ZipArchiveMode.Create))
    {
        using (var w = zipP.CreateEntry("directory.bin").Open()) w.Write(dir);
        foreach (var b in blocks.OrderBy(b => b.Off))
        {
            Console.Write($"  {b.Name,-32} {b.Decomp / 1048576.0,8:0.0} MB ... ");
            int hits = 0;
            try
            {
                if (b.Name != "game_db" && b.Comp <= 2L << 20)
                {
                    fs.Seek(HeaderLen + b.Off, SeekOrigin.Begin);
                    var whole = new byte[b.Comp];
                    fs.ReadExactly(whole);
                    using var w = zipP.CreateEntry(b.Name + ".zst", CompressionLevel.NoCompression).Open();
                    w.Write(whole);
                }
                fs.Seek(HeaderLen + b.Off, SeekOrigin.Begin);
                using var raw = new BoundedStream(fs, b.Comp);
                using var z = new DecompressionStream(raw);
                const int Chunk = 8 << 20, Keep = 4 << 10;
                var buf = new byte[Chunk + Keep];
                int have = 0;
                long baseOff = 0;
                while (true)
                {
                    bool last = false;
                    while (have < Chunk + Keep)
                    {
                        int got = z.Read(buf, have, Chunk + Keep - have);
                        if (got <= 0) { last = true; break; }
                        have += got;
                    }
                    if (have == 0) break;
                    int scanEnd = last ? have : have - Keep;
                    for (int k = 0; k < probes.Length; k++)
                    {
                        var span = buf.AsSpan(0, have);
                        for (int from = 0; from < scanEnd;)
                        {
                            int i = span[from..scanEnd].IndexOf(probes[k]);
                            if (i < 0) break;
                            i += from;
                            from = i + 1;
                            var key = (b.Name, ids[k]);
                            perId.TryGetValue(key, out var n);
                            perId[key] = n + 1;
                            long at = baseOff + i;
                            report.Append($"{b.Name}\t{at}\t{ids[k]}\n");
                            if (n >= 12) continue;
                            hits++; found++;
                            int s0 = Math.Max(0, i - 2048), s1 = Math.Min(have, i + 2048);
                            using var w = zipP.CreateEntry($"hits/{b.Name}@{at - (i - s0)}-{ids[k]}.bin").Open();
                            w.Write(buf, s0, s1 - s0);
                        }
                    }
                    if (last) break;
                    Buffer.BlockCopy(buf, have - Keep, buf, 0, Keep);
                    baseOff += have - Keep;
                    have = Keep;
                }
                Console.WriteLine(hits > 0 ? $"{hits} place(s)" : "-");
            }
            catch (Exception e) { Console.WriteLine("couldn't read: " + e.Message); }
        }
        using (var w = new StreamWriter(zipP.CreateEntry("people.txt").Open())) w.Write(report.ToString());
    }
    Console.WriteLine();
    Console.WriteLine($"Found {found} place(s) — send {outPath} ({new FileInfo(outPath).Length / 1048576.0:0.0} MB)");
    Pause();
    return;
}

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

/// <summary>A read-only window of `length` bytes from the stream's current position.</summary>
sealed class BoundedStream : Stream
{
    private readonly Stream _s; private long _left;
    public BoundedStream(Stream s, long length) { _s = s; _left = length; }
    public override int Read(byte[] buffer, int offset, int count)
    {
        if (_left <= 0) return 0;
        int n = _s.Read(buffer, offset, (int)Math.Min(count, _left));
        _left -= n;
        return n;
    }
    public override bool CanRead => true; public override bool CanSeek => false; public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override void Flush() { }
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}
