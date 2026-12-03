using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using ZstdSharp;

namespace FMMatchData.Core.Save
{
    /// <summary>
    /// An FM save (.fm), read-only: a 26-byte header, blocks of zstd frames, and near the end
    /// "fmf." + a zstd frame holding the directory — per block "u32 len, name [a-z_], 04 00 00 00
    /// '.dat', u64 offset, u64 compressed, u64 decompressed" (the block starts at 26 + offset).
    /// Learnt from The Director's SaveFile (ImmersiveFM — its licence allows use in other projects).
    /// The file is opened shared, so FM can keep writing it.
    /// </summary>
    public sealed class SaveFile : IDisposable
    {
        public readonly struct Entry
        {
            public readonly long Offset, Comp, Decomp;
            public Entry(long o, long c, long d) { Offset = o; Comp = c; Decomp = d; }
        }

        public const int HeaderLen = 26;
        private static readonly byte[] Fmf = { 0x66, 0x6D, 0x66, 0x2E };
        private static readonly byte[] Magic = { 0x28, 0xB5, 0x2F, 0xFD };
        private static readonly byte[] Sig = { 4, 0, 0, 0, 46, 100, 97, 116 };
        private readonly FileStream _fs;

        public string Path { get; }
        public Dictionary<string, Entry> Blocks { get; }

        public SaveFile(string path)
        {
            Path = path;
            _fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var tailLen = (int)Math.Min(_fs.Length, 8L << 20);
            var tail = new byte[tailLen];
            _fs.Seek(_fs.Length - tailLen, SeekOrigin.Begin);
            ReadFully(_fs, tail, tailLen);
            var fmf = LastIndexOf(tail, Fmf);
            var magic = fmf < 0 ? -1 : tail.AsSpan(fmf).IndexOf(Magic);
            Blocks = magic < 0 ? new Dictionary<string, Entry>() : ParseDirectory(Decompress(tail, fmf + magic));
        }

        public void Dispose() => _fs.Dispose();

        public bool Has(string block) => Blocks.ContainsKey(block);

        /// <summary>The directory's entries (the decompressed directory frame).</summary>
        public static Dictionary<string, Entry> ParseDirectory(byte[] dir)
        {
            var d = new Dictionary<string, Entry>();
            for (int i = 0; i < dir.Length - 4;)
            {
                uint n = BitConverter.ToUInt32(dir, i);
                if (n >= 3 && n <= 64 && i + 4 + n + Sig.Length + 24 <= dir.Length && AllLetters(dir, i + 4, (int)n)
                    && dir.AsSpan(i + 4 + (int)n, Sig.Length).SequenceEqual(Sig))
                {
                    int p = i + 4 + (int)n + Sig.Length;
                    d[Encoding.ASCII.GetString(dir, i + 4, (int)n)] = new Entry((long)BitConverter.ToUInt64(dir, p), (long)BitConverter.ToUInt64(dir, p + 8), (long)BitConverter.ToUInt64(dir, p + 16));
                    i = p + 24;
                }
                else i++;
            }
            return d;
        }

        /// <summary>A whole block, decompressed (for the small ones).</summary>
        public byte[] Read(string name)
        {
            using var s = Open(name);
            using var ms = new MemoryStream(Blocks.TryGetValue(name, out var e) && e.Decomp > 0 && e.Decomp < int.MaxValue ? (int)e.Decomp : 0);
            s.CopyTo(ms);
            return ms.ToArray();
        }

        /// <summary>A block as a decompressing stream — the big ones are read a piece at a time.</summary>
        public Stream Open(string name)
        {
            if (!Blocks.TryGetValue(name, out var e)) throw new KeyNotFoundException("no block " + name);
            _fs.Seek(HeaderLen + e.Offset, SeekOrigin.Begin);
            return new DecompressionStream(new Window(_fs, e.Comp), leaveOpen: false);
        }

        /// <summary>The first zstd frame at `start` (and whatever follows it is ignored).</summary>
        public static byte[] Decompress(byte[] data, int start)
        {
            using var ms = new MemoryStream(data, start, data.Length - start, false);
            using var z = new DecompressionStream(ms);
            using var outMs = new MemoryStream();
            var buf = new byte[65536];
            try { int n; while ((n = z.Read(buf, 0, buf.Length)) > 0) outMs.Write(buf, 0, n); }
            catch (Exception) when (outMs.Length > 0) { }
            return outMs.ToArray();
        }

        private static bool AllLetters(byte[] b, int at, int n)
        {
            for (int i = at; i < at + n; i++) if (!((b[i] >= 97 && b[i] <= 122) || b[i] == 95)) return false;
            return true;
        }

        private static int LastIndexOf(byte[] hay, byte[] needle)
        {
            for (int i = hay.Length - needle.Length; i >= 0; i--)
                if (hay.AsSpan(i, needle.Length).SequenceEqual(needle)) return i;
            return -1;
        }

        private static void ReadFully(Stream s, byte[] buf, int n)
        {
            for (int got = 0; got < n;) { int r = s.Read(buf, got, n - got); if (r <= 0) break; got += r; }
        }

        /// <summary>`length` bytes of the file from where it stands (the block's compressed frames).</summary>
        private sealed class Window : Stream
        {
            private readonly Stream _s; private long _left;
            public Window(Stream s, long length) { _s = s; _left = length; }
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
    }
}
