using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;

namespace FMKitPicker
{
    /// <summary>
    /// A shirt drawn from a kit's colours, for the kits FM keeps no picture of (the
    /// goalkeepers', a kit missing from the kits folder): FM's own 2D shirt look —
    /// body and sleeves in the shirt colour with soft shading, collar and cuffs in
    /// the trim, the outline colour round the edge, the inside of the back showing
    /// above the neckline. Written once per look as a PNG under
    /// BepInEx/FMKitPicker/drawn/ and shown like a kit picture; the number goes on
    /// top as a label.
    /// </summary>
    internal static class ShirtArt
    {
        private const int N = 256, SS = 3, M = N * SS;

        private static readonly Dictionary<string, string?> Made = new();

        private static readonly object Gate = new();

        /// <summary>Draws the shirts on a worker thread ahead of the picker opening (a drawing takes ~0.1 s).</summary>
        public static void Warm(IEnumerable<KitLook?> looks)
        {
            var list = new List<KitLook>();
            foreach (var l in looks) if (l != null) list.Add(l);
            if (list.Count == 0) return;
            System.Threading.ThreadPool.QueueUserWorkItem(_ => { foreach (var l in list) PathFor(l); });
        }

        public static string? PathFor(KitLook look)
        {
            lock (Gate) return Make(look);
        }

        private static string? Make(KitLook look)
        {
            var key = $"{look.Shirt:X6}_{look.Trim:X6}_{look.Outline:X6}";
            if (Made.TryGetValue(key, out var known)) return known;
            string? path = null;
            try
            {
                var dir = Path.Combine(Plugin.OutDir, "drawn");
                Directory.CreateDirectory(dir);
                path = Path.Combine(dir, "shirt_" + key + ".png");
                if (!File.Exists(path)) File.WriteAllBytes(path, Png(Draw(look)));
            }
            catch (Exception e) { Plugin.Log.LogWarning("[art] drawing a shirt: " + e.Message); path = null; }
            Made[key] = path;
            return path;
        }

        // ── the shape (0..1, y down) ───────────────────────────────────

        private struct P { public double X, Y; public P(double x, double y) { X = x; Y = y; } }

        private static P Lerp(P a, P b, double t) => new(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t);

        /// <summary>Points on an ellipse from angle a0 to a1 (radians, y down).</summary>
        private static List<P> Arc(double cx, double cy, double rx, double ry, double a0, double a1, int k = 14)
        {
            var l = new List<P>();
            for (var i = 0; i <= k; i++)
            {
                var a = a0 + (a1 - a0) * i / k;
                l.Add(new P(cx + rx * Math.Cos(a), cy + ry * Math.Sin(a)));
            }
            return l;
        }

        private static readonly P NeckL = new(0.385, 0.075), NeckR = new(0.615, 0.075);
        private static readonly P ShL = new(0.235, 0.115), ShR = new(0.765, 0.115);
        private static readonly P TipLo = new(0.045, 0.335), TipLi = new(0.150, 0.455);
        private static readonly P TipRo = new(0.955, 0.335), TipRi = new(0.850, 0.455);
        private static readonly P ArmL = new(0.245, 0.365), ArmR = new(0.755, 0.365);

        private static P[]? _body, _cuffL, _cuffR, _collar, _back, _sleeveL, _sleeveR;

        private static void Shapes()
        {
            if (_body != null) return;
            var neck = Arc(0.5, 0.055, 0.115, 0.10, 0, Math.PI); // right → left, below the collar line
            var body = new List<P> { NeckL, ShL, TipLo, TipLi, ArmL };
            for (var i = 0; i <= 10; i++) // a slightly rounded hem
                body.Add(new P(0.5 - 0.25 * Math.Cos(Math.PI * i / 10), 0.93 + 0.012 * Math.Sin(Math.PI * i / 10)));
            body.AddRange(new[] { ArmR, TipRi, TipRo, ShR, NeckR });
            body.AddRange(neck.GetRange(1, neck.Count - 2));
            _body = body.ToArray();

            _cuffL = new[] { TipLo, TipLi, Lerp(TipLi, ArmL, 0.2), Lerp(TipLo, ShL, 0.2) };
            _cuffR = new[] { TipRo, TipRi, Lerp(TipRi, ArmR, 0.2), Lerp(TipRo, ShR, 0.2) };
            var collar = Arc(0.5, 0.055, 0.155, 0.145, 0, Math.PI);
            var inner = new List<P>(neck);
            inner.Reverse();
            collar.AddRange(inner);
            _collar = collar.ToArray();
            var back = Arc(0.5, 0.075, 0.115, 0.08, 0, Math.PI);
            back.Add(NeckL);
            _back = back.ToArray();
            _sleeveL = new[] { ShL, TipLo, TipLi, ArmL };
            _sleeveR = new[] { ShR, TipRo, TipRi, ArmR };
        }

        private static bool Inside(P[] poly, double x, double y)
        {
            var c = false;
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
            {
                var a = poly[i];
                var b = poly[j];
                if ((a.Y > y) != (b.Y > y) && x < (b.X - a.X) * (y - a.Y) / (b.Y - a.Y) + a.X) c = !c;
            }
            return c;
        }

        // ── drawing ────────────────────────────────────────────────────

        /// <summary>RGBA, N×N, 3×3 samples a pixel.</summary>
        private static byte[] Draw(KitLook look)
        {
            Shapes();
            var shirt = Rgb(look.Shirt);
            var trim = Rgb(look.Trim);
            var outline = look.Outline == look.Shirt ? Scale(shirt, 0.6) : Rgb(look.Outline);
            var inside = Scale(shirt, 0.55);

            var mask = new bool[M * M];
            var cr = new float[M * M];
            var cg = new float[M * M];
            var cb = new float[M * M];
            for (var sy = 0; sy < M; sy++)
            {
                var y = (sy + 0.5) / M;
                for (var sx = 0; sx < M; sx++)
                {
                    var x = (sx + 0.5) / M;
                    var i = sy * M + sx;
                    double[] col;
                    if (Inside(_body!, x, y))
                    {
                        // lighter towards the top, darker towards the sides, sleeves a touch darker
                        var f = (1.0 + 0.10 * (0.5 - y)) * (1 - 0.14 * Math.Pow(Math.Min(1, Math.Abs(x - 0.5) / 0.25), 3));
                        if (Inside(_sleeveL!, x, y) || Inside(_sleeveR!, x, y)) f *= 0.93;
                        var band = Inside(_cuffL!, x, y) || Inside(_cuffR!, x, y) || Inside(_collar!, x, y);
                        col = Scale(band ? trim : shirt, f);
                    }
                    else if (Inside(_back!, x, y)) col = inside;
                    else continue;
                    mask[i] = true;
                    cr[i] = (float)col[0]; cg[i] = (float)col[1]; cb[i] = (float)col[2];
                }
            }

            // The outline: every sample within r of the outside (a square erosion, rows then columns).
            var r = 2 * SS;
            var rows = new bool[M * M];
            for (var y = 0; y < M; y++)
                for (var x = 0; x < M; x++)
                {
                    var ok = mask[y * M + x];
                    for (var d = -r; ok && d <= r; d++)
                    {
                        var xx = x + d;
                        if (xx < 0 || xx >= M || !mask[y * M + xx]) ok = false;
                    }
                    rows[y * M + x] = ok;
                }
            for (var y = 0; y < M; y++)
                for (var x = 0; x < M; x++)
                {
                    var i = y * M + x;
                    if (!mask[i]) continue;
                    var ok = rows[i];
                    for (var d = -r; ok && d <= r; d++)
                    {
                        var yy = y + d;
                        if (yy < 0 || yy >= M || !rows[yy * M + x]) ok = false;
                    }
                    if (ok) continue;
                    cr[i] = (float)outline[0]; cg[i] = (float)outline[1]; cb[i] = (float)outline[2];
                }

            // Down to N×N: average the covered samples, alpha = coverage.
            var px = new byte[N * N * 4];
            for (var y = 0; y < N; y++)
                for (var x = 0; x < N; x++)
                {
                    double r0 = 0, g0 = 0, b0 = 0;
                    var n = 0;
                    for (var dy = 0; dy < SS; dy++)
                        for (var dx = 0; dx < SS; dx++)
                        {
                            var i = (y * SS + dy) * M + x * SS + dx;
                            if (!mask[i]) continue;
                            r0 += cr[i]; g0 += cg[i]; b0 += cb[i]; n++;
                        }
                    var o = (y * N + x) * 4;
                    if (n == 0) continue;
                    px[o] = Clamp(r0 / n); px[o + 1] = Clamp(g0 / n); px[o + 2] = Clamp(b0 / n);
                    px[o + 3] = Clamp(255.0 * n / (SS * SS));
                }
            return px;
        }

        private static double[] Rgb(uint c) => new double[] { Native.R(c), Native.G(c), Native.B(c) };
        private static double[] Scale(double[] c, double f) => new[] { c[0] * f, c[1] * f, c[2] * f };
        private static byte Clamp(double v) => (byte)Math.Max(0, Math.Min(255, Math.Round(v)));

        // ── PNG ────────────────────────────────────────────────────────

        private static byte[] Png(byte[] rgba)
        {
            using var ms = new MemoryStream();
            ms.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
            var ihdr = new byte[13];
            Be(ihdr, 0, N); Be(ihdr, 4, N);
            ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
            Chunk(ms, "IHDR", ihdr);
            using (var raw = new MemoryStream())
            {
                using (var z = new ZLibStream(raw, CompressionLevel.Optimal, true))
                    for (var y = 0; y < N; y++)
                    {
                        z.WriteByte(0); // no filter
                        z.Write(rgba, y * N * 4, N * 4);
                    }
                Chunk(ms, "IDAT", raw.ToArray());
            }
            Chunk(ms, "IEND", Array.Empty<byte>());
            return ms.ToArray();
        }

        private static void Be(byte[] b, int at, int v)
        {
            b[at] = (byte)(v >> 24); b[at + 1] = (byte)(v >> 16); b[at + 2] = (byte)(v >> 8); b[at + 3] = (byte)v;
        }

        private static void Chunk(Stream s, string type, byte[] data)
        {
            var len = new byte[4];
            Be(len, 0, data.Length);
            s.Write(len);
            var td = new byte[4 + data.Length];
            for (var i = 0; i < 4; i++) td[i] = (byte)type[i];
            Buffer.BlockCopy(data, 0, td, 4, data.Length);
            s.Write(td);
            var crc = new byte[4];
            Be(crc, 0, (int)Crc(td));
            s.Write(crc);
        }

        private static uint[]? _crcTable;

        private static uint Crc(byte[] data)
        {
            if (_crcTable == null)
            {
                _crcTable = new uint[256];
                for (uint n = 0; n < 256; n++)
                {
                    var c = n;
                    for (var k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
                    _crcTable[n] = c;
                }
            }
            var crc = 0xFFFFFFFFu;
            foreach (var b in data) crc = _crcTable[(crc ^ b) & 0xFF] ^ (crc >> 8);
            return crc ^ 0xFFFFFFFFu;
        }
    }
}
