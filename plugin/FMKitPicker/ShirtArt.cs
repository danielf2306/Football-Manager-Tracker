using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;

namespace FMKitPicker
{
    /// <summary>
    /// A shirt drawn from a kit's colours, for the kits FM keeps no picture of (the
    /// goalkeepers', a kit missing from the kits folder), made to look like cloth:
    /// a V-neck, a curved cut with set-in sleeves (seams), soft folds from the armpits and
    /// at the hem, light from the upper left with the sides rounding away, a ribbed
    /// collar and cuffs in the trim, the inside of the back above the neckline, a
    /// faint knit, the outline colour as piping, and a soft shadow underneath. A club's keeper kit
    /// from a 3D texture (KitLook.TexturePath, 0.12.4) is covered with the texture's own front and
    /// sleeves (KitFiles.FabricUv), so the real design shows. Written once per look as a PNG under
    /// BepInEx/FMKitPicker/drawn/ and shown like a kit picture; the number goes on
    /// top as a label.
    /// </summary>
    internal static class ShirtArt
    {
        private const int N = 320, SS = 3, M = N * SS;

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

        /// <summary>A drawn shirt covered with its 3D texture's front (a club's keeper kit): the real design shows, crest and sponsor included.</summary>
        public static bool Textured(KitLook look) => look.TexturePath != null && File.Exists(look.TexturePath);

        /// <summary>FNV-1a — the same every run (string.GetHashCode isn't), so a drawn shirt is found again next start.</summary>
        private static uint StableHash(string text)
        {
            var h = 2166136261u;
            foreach (var c in text) { h ^= c; h *= 16777619u; }
            return h;
        }

        private static string? Make(KitLook look)
        {
            var key = $"{look.Shirt:X6}_{look.Trim:X6}_{look.Outline:X6}";
            var textured = Textured(look);
            if (textured)
            {
                var info = new FileInfo(look.TexturePath!);
                key += "_t2" + StableHash($"{look.TexturePath!.ToLowerInvariant()}|{info.Length}|{info.LastWriteTimeUtc.Ticks}").ToString("X8");
            }
            if (Made.TryGetValue(key, out var known)) return known;
            string? path = null;
            try
            {
                var dir = Path.Combine(Plugin.OutDir, "drawn");
                Directory.CreateDirectory(dir);
                path = Path.Combine(dir, "shirt3_" + key + ".png");
                if (!File.Exists(path))
                {
                    // The front is ~29% of the texture's width: at 1536 a side it is ~450 pixels across,
                    // more than the drawn shirt's 180, so it is shrunk (sharp) rather than blown up.
                    var fabric = textured ? KitImages.ReadPixels(look.TexturePath!, 1536) : null;
                    if (textured && fabric == null) Plugin.Log.LogInfo($"[art] {look.TexturePath} can't be read — the keeper shirt is drawn in its colours");
                    File.WriteAllBytes(path, Png(Draw(look, fabric)));
                    if (fabric != null) Plugin.Log.LogInfo($"[art] keeper shirt drawn from {Path.GetFileName(look.TexturePath)}");
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[art] drawing a shirt: " + e.Message); path = null; }
            Made[key] = path;
            return path;
        }

        // ── the shape (0..1, y down) ───────────────────────────────────

        private struct P { public double X, Y; public P(double x, double y) { X = x; Y = y; } }

        /// <summary>A polygon from cubic Bézier pieces: Move, then Cubic / Line, flattened.</summary>
        private sealed class PathBuilder
        {
            private readonly List<P> _pts = new();
            public PathBuilder Move(double x, double y) { _pts.Add(new P(x, y)); return this; }
            public PathBuilder Line(double x, double y) { _pts.Add(new P(x, y)); return this; }
            public PathBuilder Cubic(double x1, double y1, double x2, double y2, double x, double y, int k = 16)
            {
                var p0 = _pts[_pts.Count - 1];
                for (var i = 1; i <= k; i++)
                {
                    double t = (double)i / k, u = 1 - t;
                    _pts.Add(new P(u * u * u * p0.X + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
                                   u * u * u * p0.Y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y));
                }
                return this;
            }
            public P[] Done() => _pts.ToArray();
        }

        private static P[]? _collarEdge, _vOverlap;
        private static P[]? _body, _backCollar, _inside, _frontCollar, _cuffL, _cuffR, _seamL, _seamR;

        private static void Shapes()
        {
            if (_body != null) return;
            // The outline, clockwise from the left of the collar: shoulder, sleeve, cuff, under
            // the sleeve, the side (a slight waist), the hem, and back up the right; then the
            // front neckline from right to left.
            _body = new PathBuilder()
                .Move(0.385, 0.085)
                .Cubic(0.33, 0.098, 0.27, 0.108, 0.222, 0.128)
                .Cubic(0.16, 0.16, 0.085, 0.245, 0.042, 0.335)
                .Cubic(0.075, 0.385, 0.115, 0.43, 0.158, 0.462)
                .Cubic(0.19, 0.43, 0.22, 0.395, 0.248, 0.372)
                .Cubic(0.258, 0.55, 0.242, 0.76, 0.252, 0.928)
                .Cubic(0.42, 0.95, 0.58, 0.95, 0.748, 0.928)
                .Cubic(0.758, 0.76, 0.742, 0.55, 0.752, 0.372)
                .Cubic(0.78, 0.395, 0.81, 0.43, 0.842, 0.462)
                .Cubic(0.885, 0.43, 0.925, 0.385, 0.958, 0.335)
                .Cubic(0.915, 0.245, 0.84, 0.16, 0.778, 0.128)
                .Cubic(0.73, 0.108, 0.67, 0.098, 0.615, 0.085)
                .Cubic(0.592, 0.125, 0.54, 0.165, 0.5, 0.19)
                .Cubic(0.46, 0.165, 0.408, 0.125, 0.385, 0.085)
                .Done();
            // The back of the collar, seen over the neckline, and the inside of the shirt below it.
            _backCollar = new PathBuilder()
                .Move(0.37, 0.088)
                .Cubic(0.43, 0.052, 0.57, 0.052, 0.63, 0.088)
                .Line(0.615, 0.098)
                .Cubic(0.56, 0.078, 0.44, 0.078, 0.385, 0.098)
                .Done();
            _inside = new PathBuilder()
                .Move(0.385, 0.096)
                .Cubic(0.44, 0.076, 0.56, 0.076, 0.615, 0.096)
                .Cubic(0.592, 0.125, 0.54, 0.165, 0.5, 0.19)
                .Cubic(0.46, 0.165, 0.408, 0.125, 0.385, 0.096)
                .Done();
            // The front of the collar: a ribbed band along the neckline.
            // A V-neck: the band runs down to a point on the chest.
            _frontCollar = new PathBuilder()
                .Move(0.368, 0.083)
                .Cubic(0.392, 0.135, 0.455, 0.19, 0.5, 0.228)
                .Cubic(0.545, 0.19, 0.608, 0.135, 0.632, 0.083)
                .Line(0.615, 0.085)
                .Cubic(0.592, 0.125, 0.54, 0.165, 0.5, 0.19)
                .Cubic(0.46, 0.165, 0.408, 0.125, 0.385, 0.085)
                .Done();
            _collarEdge = new PathBuilder().Move(0.368, 0.083).Cubic(0.392, 0.135, 0.455, 0.19, 0.5, 0.228)
                .Cubic(0.545, 0.19, 0.608, 0.135, 0.632, 0.083).Done();
            _vOverlap = new PathBuilder().Move(0.5, 0.19).Line(0.5, 0.228).Done();
            // The cuffs: a band at the end of each sleeve.
            _cuffL = new PathBuilder()
                .Move(0.042, 0.335).Cubic(0.075, 0.385, 0.115, 0.43, 0.158, 0.462)
                .Line(0.172, 0.44).Cubic(0.13, 0.41, 0.095, 0.37, 0.068, 0.322).Done();
            _cuffR = new PathBuilder()
                .Move(0.958, 0.335).Cubic(0.925, 0.385, 0.885, 0.43, 0.842, 0.462)
                .Line(0.828, 0.44).Cubic(0.87, 0.41, 0.905, 0.37, 0.932, 0.322).Done();
            // Where the sleeves are sewn on: shoulder point to armpit.
            _seamL = new PathBuilder().Move(0.232, 0.125).Cubic(0.272, 0.2, 0.27, 0.31, 0.248, 0.372).Done();
            _seamR = new PathBuilder().Move(0.768, 0.125).Cubic(0.728, 0.2, 0.73, 0.31, 0.752, 0.372).Done();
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

        /// <summary>Distance from a point to a polyline, and which side of it the point is (the sign of the cross product).</summary>
        private static double LineDistance(P[] line, double x, double y, out double side)
        {
            var best = double.MaxValue;
            side = 0;
            for (var i = 1; i < line.Length; i++)
            {
                var d = SegDist(line[i - 1], line[i], x, y, out var cross);
                if (d < best) { best = d; side = cross; }
            }
            return best;
        }

        private static double SegDist(P a, P b, double x, double y, out double cross)
        {
            double dx = b.X - a.X, dy = b.Y - a.Y;
            var t = Math.Max(0, Math.Min(1, ((x - a.X) * dx + (y - a.Y) * dy) / (dx * dx + dy * dy)));
            double px = a.X + t * dx - x, py = a.Y + t * dy - y;
            cross = dx * (y - a.Y) - dy * (x - a.X);
            return Math.Sqrt(px * px + py * py);
        }

        /// <summary>Soft creases: (from, to, width, strength) — negative a fold's shadow, positive its lit side.</summary>
        private static readonly (P a, P b, double w, double s)[] Folds =
        {
            (new P(0.27, 0.40), new P(0.40, 0.60), 0.030, -0.10),
            (new P(0.285, 0.385), new P(0.42, 0.575), 0.018, 0.06),
            (new P(0.73, 0.40), new P(0.61, 0.61), 0.030, -0.09),
            (new P(0.715, 0.385), new P(0.59, 0.585), 0.018, 0.05),
            (new P(0.36, 0.70), new P(0.34, 0.93), 0.035, -0.06),
            (new P(0.64, 0.68), new P(0.67, 0.93), 0.035, -0.06),
            (new P(0.50, 0.62), new P(0.51, 0.90), 0.05, 0.03),
            (new P(0.15, 0.20), new P(0.08, 0.32), 0.03, 0.07),
            (new P(0.85, 0.20), new P(0.92, 0.32), 0.03, 0.05),
            (new P(0.20, 0.33), new P(0.13, 0.41), 0.025, -0.08),
            (new P(0.80, 0.33), new P(0.87, 0.41), 0.025, -0.08),
            (new P(0.42, 0.20), new P(0.46, 0.30), 0.03, -0.035),
        };

        // ── drawing ────────────────────────────────────────────────────

        /// <summary>RGBA, N×N, SS×SS samples a pixel.</summary>
        private static byte[] Draw(KitLook look, (int W, int H, byte[] Rgba)? fabric = null)
        {
            Shapes();
            // The texture's colour at a point of the drawing (KitFiles.FabricUv), or null for the flat shirt colour.
            double[]? Fabric(double x, double y)
            {
                if (fabric is not { } f) return null;
                var (u, v) = KitFiles.FabricUv(x, y);
                // Bilinear: between the four texture pixels around the point, so edges stay smooth.
                double fx = Math.Max(0, Math.Min(f.W - 1.001, u * f.W - 0.5)), fy = Math.Max(0, Math.Min(f.H - 1.001, v * f.H - 0.5));
                int x0 = (int)fx, y0 = (int)fy;
                double tx = fx - x0, ty = fy - y0;
                double r = 0, g = 0, b = 0, a = 0;
                foreach (var (dx, dy, w) in new[] { (0, 0, (1 - tx) * (1 - ty)), (1, 0, tx * (1 - ty)), (0, 1, (1 - tx) * ty), (1, 1, tx * ty) })
                {
                    var o = ((y0 + dy) * f.W + x0 + dx) * 4;
                    r += f.Rgba[o] * w; g += f.Rgba[o + 1] * w; b += f.Rgba[o + 2] * w; a += f.Rgba[o + 3] * w;
                }
                return a < 128 ? null : new double[] { r, g, b };
            }
            var shirt = Rgb(look.Shirt);
            var trim = Rgb(look.Trim);
            var piping = look.Outline != look.Shirt ? Rgb(look.Outline) : null;

            // Which samples are cloth, and how far each is from the edge (for the shading near the edge).
            var mask = new bool[M * M];
            for (var sy = 0; sy < M; sy++)
            {
                var y = (sy + 0.5) / M;
                for (var sx = 0; sx < M; sx++)
                {
                    var x = (sx + 0.5) / M;
                    mask[sy * M + sx] = Inside(_body!, x, y) || Inside(_backCollar!, x, y) || Inside(_inside!, x, y);
                }
            }
            var inDist = Distance(mask, true);   // inside: samples to the edge
            var shadowMask = new bool[M * M];   // the shirt moved down-right, for its shadow
            int ox = (int)(0.012 * M), oy = (int)(0.02 * M);
            for (var y = oy; y < M; y++)
                for (var x = ox; x < M; x++)
                    shadowMask[y * M + x] = mask[(y - oy) * M + x - ox];
            var outDist = Distance(shadowMask, false); // outside: samples to the shadow

            var cr = new float[M * M];
            var cg = new float[M * M];
            var cb = new float[M * M];
            var ca = new float[M * M];
            for (var sy = 0; sy < M; sy++)
            {
                var y = (sy + 0.5) / M;
                for (var sx = 0; sx < M; sx++)
                {
                    var x = (sx + 0.5) / M;
                    var i = sy * M + sx;
                    if (!mask[i])
                    {
                        // the soft shadow it casts
                        var d = outDist[i] / (double)M;
                        var a = 0.32 * Math.Exp(-d / 0.014);
                        if (a > 0.01) { ca[i] = (float)a; }
                        continue;
                    }
                    double[] baseCol;
                    double light;
                    var edge = inDist[i] / (double)M; // 0..1 units from the edge

                    if (Inside(_inside!, x, y) && !Inside(_frontCollar!, x, y))
                    {
                        // the inside of the back: in shadow, darker towards the top
                        baseCol = shirt;
                        light = 0.55 + 0.25 * Math.Min(1, (y - 0.08) / 0.09);
                    }
                    else if (Inside(_backCollar!, x, y) && !Inside(_body!, x, y))
                    {
                        baseCol = trim;
                        light = 0.72;
                    }
                    else
                    {
                        var collar = Inside(_frontCollar!, x, y);
                        var cuff = Inside(_cuffL!, x, y) || Inside(_cuffR!, x, y);
                        baseCol = collar || cuff ? trim : Fabric(x, y) ?? shirt;

                        // light from the upper left; the body rounds away at the sides
                        light = 1.0 + 0.08 * (0.45 - y);
                        light *= 0.84 + 0.16 * Math.Cos(Math.Min(1.4, Math.Abs(x - 0.46) / 0.30 * 1.2));
                        foreach (var f in Folds)
                        {
                            var d = SegDist(f.a, f.b, x, y, out _);
                            light += f.s * Math.Exp(-(d * d) / (f.w * f.w));
                        }
                        // the sleeves, and the seams that join them
                        var dl = LineDistance(_seamL!, x, y, out _);
                        var dr = LineDistance(_seamR!, x, y, out _);
                        var sleeve = (x < 0.5 && x < 0.25 && y < 0.47 && !Inside(_seamPolyL, x, y)) ||
                                     (x > 0.5 && x > 0.75 && y < 0.47 && !Inside(_seamPolyR, x, y));
                        if (sleeve) light *= 0.94;
                        var ds = Math.Min(dl, dr);
                        if (ds < 0.0035) light *= 0.80;
                        else if (ds < 0.008) light *= 1.04;
                        // the ribbed collar: fine ribs, lighter at its top edge
                        if (collar)
                        {
                            // ribs running along the band, the left side folded over the right at the point
                            light *= 0.95 + 0.05 * Math.Sin((x < 0.5 ? x + y * 0.55 : -x + y * 0.55) * 420);
                            if (LineDistance(_vOverlap!, x, y, out _) < 0.004 && y > 0.194) light *= 0.72;
                        }
                        if (cuff) light *= 0.97 + 0.03 * Math.Sin((x + y) * 260);
                        // a shadow under the collar
                        if (!collar && y < 0.34)
                            light -= 0.12 * Math.Exp(-LineDistance(_collarEdge!, x, y, out _) / 0.010);
                        // a knit: barely visible
                        light *= 1 + 0.018 * Math.Sin(x * M * 0.55) * Math.Sin(y * M * 0.55);
                    }
                    // darker right at the edge (the cloth turns away)
                    light *= 1 - 0.28 * Math.Exp(-edge / 0.010);

                    // dark kits need their folds visible too: part additive
                    var shade = light - 1;
                    double r0 = baseCol[0] * light + shade * 38, g0 = baseCol[1] * light + shade * 38, b0 = baseCol[2] * light + shade * 38;
                    // a soft sheen on the chest
                    var sheen = 0.07 * Math.Exp(-((x - 0.40) * (x - 0.40) + (y - 0.30) * (y - 0.30)) / 0.02);
                    r0 += (255 - r0) * sheen; g0 += (255 - g0) * sheen; b0 += (255 - b0) * sheen;
                    // the piping round the edge, when the kit has an outline colour of its own
                    if (piping != null && edge < 0.006)
                    {
                        const double k = 0.8;
                        r0 = r0 * (1 - k) + piping[0] * light * k; g0 = g0 * (1 - k) + piping[1] * light * k; b0 = b0 * (1 - k) + piping[2] * light * k;
                    }
                    cr[i] = (float)r0; cg[i] = (float)g0; cb[i] = (float)b0; ca[i] = 1;
                }
            }

            // Down to N×N: shirt colour averaged over its samples, shadow (black) under it.
            var px = new byte[N * N * 4];
            for (var y = 0; y < N; y++)
                for (var x = 0; x < N; x++)
                {
                    double r0 = 0, g0 = 0, b0 = 0, cloth = 0, shadow = 0;
                    for (var dy = 0; dy < SS; dy++)
                        for (var dx = 0; dx < SS; dx++)
                        {
                            var i = (y * SS + dy) * M + x * SS + dx;
                            if (mask[i]) { r0 += cr[i]; g0 += cg[i]; b0 += cb[i]; cloth++; }
                            else shadow += ca[i];
                        }
                    var o = (y * N + x) * 4;
                    var n = SS * SS;
                    var aCloth = cloth / n;
                    var aShadow = shadow / n;
                    var alpha = aCloth + aShadow * (1 - aCloth);
                    if (alpha <= 0) continue;
                    // colour = cloth over black shadow, un-premultiplied
                    var k = cloth > 0 ? aCloth / alpha : 0;
                    px[o] = Clamp(cloth > 0 ? r0 / cloth * k : 0);
                    px[o + 1] = Clamp(cloth > 0 ? g0 / cloth * k : 0);
                    px[o + 2] = Clamp(cloth > 0 ? b0 / cloth * k : 0);
                    px[o + 3] = Clamp(alpha * 255);
                }
            return px;
        }

        private static P[]? _seamPolyLCache, _seamPolyRCache;

        /// <summary>The body side of each seam: inside these the cloth is the body, outside it the sleeve.</summary>
        private static P[] _seamPolyL => _seamPolyLCache ??= Closed(_seamL!, new P(0.6, 0.372), new P(0.6, 0.0));
        private static P[] _seamPolyR => _seamPolyRCache ??= Closed(_seamR!, new P(0.4, 0.372), new P(0.4, 0.0));

        private static P[] Closed(P[] line, P c1, P c2)
        {
            var l = new List<P>(line) { c1, c2, new P(line[0].X, 0.0) };
            return l.ToArray();
        }

        /// <summary>
        /// Chamfer distance (in samples): for each sample inside (inside = true) the distance to the
        /// nearest sample outside, or for each sample outside the distance to the nearest sample in.
        /// </summary>
        private static int[] Distance(bool[] mask, bool inside)
        {
            const int Big = 1 << 28;
            var d = new int[M * M];
            for (var i = 0; i < d.Length; i++) d[i] = mask[i] == inside ? Big : 0;
            for (var y = 0; y < M; y++)
                for (var x = 0; x < M; x++)
                {
                    var i = y * M + x;
                    if (d[i] == 0) continue;
                    var v = d[i];
                    if (x > 0) v = Math.Min(v, d[i - 1] + 3);
                    if (y > 0)
                    {
                        v = Math.Min(v, d[i - M] + 3);
                        if (x > 0) v = Math.Min(v, d[i - M - 1] + 4);
                        if (x < M - 1) v = Math.Min(v, d[i - M + 1] + 4);
                    }
                    d[i] = v;
                }
            for (var y = M - 1; y >= 0; y--)
                for (var x = M - 1; x >= 0; x--)
                {
                    var i = y * M + x;
                    if (d[i] == 0) continue;
                    var v = d[i];
                    if (x < M - 1) v = Math.Min(v, d[i + 1] + 3);
                    if (y < M - 1)
                    {
                        v = Math.Min(v, d[i + M] + 3);
                        if (x < M - 1) v = Math.Min(v, d[i + M + 1] + 4);
                        if (x > 0) v = Math.Min(v, d[i + M - 1] + 4);
                    }
                    d[i] = v;
                }
            for (var i = 0; i < d.Length; i++) d[i] = Math.Min(d[i], Big) / 3;
            return d;
        }

        private static double[] Rgb(uint c) => new double[] { Native.R(c), Native.G(c), Native.B(c) };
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
