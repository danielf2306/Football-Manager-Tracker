using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace FMKitPicker
{
    /// <summary>
    /// Goalkeeper kits beyond FM's one (FM keeps one per club: its Away / Third GK repeat Home GK).
    ///
    /// By the club's colour, as clubs choose them: the colour of its home shirt (its picture
    /// when there is one — FM's data can differ) falls in a family, and each family has its
    /// keeper colours, in order — a green club (Maccabi Haifa) gets light blue and pink, a red
    /// one green, light blue, yellow … The first two that stand clear of the club's own kits and
    /// its FM keeper are offered — the same for the club every match (whether one suits this
    /// opponent is the user's pick). A club listed in
    /// BepInEx/FMKitPicker/goalkeeper-kits.txt gets the colours written there instead.
    /// </summary>
    internal static class GoalkeeperAlternatives
    {
        private static readonly Dictionary<string, (int r, int g, int b)> Colours = new()
        {
            ["black"] = (24, 24, 28), ["yellow"] = (240, 228, 40), ["lime"] = (150, 220, 60), ["green"] = (40, 168, 90),
            ["orange"] = (245, 130, 30), ["purple"] = (112, 62, 172), ["sky"] = (140, 200, 238), ["blue"] = (40, 82, 190),
            ["pink"] = (244, 170, 203), ["red"] = (200, 30, 42), ["grey"] = (128, 130, 136),
        };

        /// <summary>The club's colour family → its keeper colours, best first.</summary>
        private static readonly Dictionary<string, string[]> ByFamily = new()
        {
            ["green"] = new[] { "sky", "pink", "yellow", "purple", "orange", "black" },
            ["red"] = new[] { "green", "sky", "yellow", "black", "lime", "purple" },
            ["claret"] = new[] { "sky", "yellow", "green", "black", "lime", "orange" },
            ["orange"] = new[] { "blue", "black", "green", "purple", "sky", "grey" },
            ["yellow"] = new[] { "black", "purple", "blue", "green", "red", "grey" },
            ["sky"] = new[] { "yellow", "pink", "black", "orange", "green", "red" },
            ["blue"] = new[] { "yellow", "orange", "green", "pink", "lime", "black" },
            ["purple"] = new[] { "yellow", "lime", "orange", "sky", "green", "black" },
            ["pink"] = new[] { "green", "black", "sky", "yellow", "blue", "grey" },
            ["white"] = new[] { "black", "green", "orange", "purple", "sky", "pink" },
            ["black"] = new[] { "yellow", "lime", "orange", "pink", "sky", "green" },
            ["grey"] = new[] { "yellow", "orange", "sky", "green", "pink", "black" },
        };

        /// <summary>Closer than this (CIE ΔE) to one of the club's own colours is too close.</summary>
        private const double Clash = 25;

        private static readonly Dictionary<long, List<(uint shirt, uint? trim)>> Clubs = new();

        private const string Template =
            "# FM Kit Picker — goalkeeper kits offered besides FM's own (Alt 1, Alt 2 in the picker).\n" +
            "# Without a line here a club gets keeper colours that go with its own (a green club light blue\n" +
            "# and pink, a red one green, light blue, yellow …), clear of every kit in the match.\n" +
            "# A line overrides that: <FM club id> = <shirt>[/<trim>], <shirt>[/<trim>]   (colours as #RRGGBB;\n" +
            "# no trim = black or white, whichever stands out). The club id is in BepInEx/FMKitPicker/kits.txt.\n" +
            "\n" +
            "# e.g. Maccabi Haifa: grey (FM's), light blue, light pink\n" +
            "# 1093 = #8CC8EE, #F4AACB\n";

        public static void Load(string dir)
        {
            var file = Path.Combine(dir, "goalkeeper-kits.txt");
            try
            {
                if (!File.Exists(file)) File.WriteAllText(file, Template);
                foreach (var raw in File.ReadAllLines(file))
                {
                    var line = raw.TrimStart().StartsWith("#") ? "" : raw; // a comment line ('#' inside a line is a colour)
                    var eq = line.IndexOf('=');
                    if (eq <= 0 || !long.TryParse(line.Substring(0, eq).Trim(), out var team)) continue;
                    var kits = new List<(uint, uint?)>();
                    foreach (var part in line.Substring(eq + 1).Split(','))
                    {
                        var bits = part.Split('/');
                        if (Hex(bits[0]) is not { } shirt) continue;
                        kits.Add((shirt, bits.Length > 1 ? Hex(bits[1]) : null));
                    }
                    if (kits.Count > 0) Clubs[team] = kits;
                }
                Plugin.Log.LogInfo($"[picker] goalkeeper-kits.txt: own goalkeeper kits for {Clubs.Count} club(s)");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[picker] goalkeeper-kits.txt: " + e.Message); }
        }

        private static uint? Hex(string text)
        {
            var t = text.Trim().TrimStart('#');
            if (t.Length != 6 || !int.TryParse(t, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var v)) return null;
            return Native.Rgb((v >> 16) & 255, (v >> 8) & 255, v & 255);
        }

        private static KitLook Kit(uint shirt, uint? trimWanted, KitLook? clubKeeper)
        {
            var light = Native.R(shirt) * 299 + Native.G(shirt) * 587 + Native.B(shirt) * 114 > 140_000;
            var trim = trimWanted ?? (light ? Native.Rgb(20, 20, 24) : Native.Rgb(245, 245, 245));
            return new KitLook
            {
                Shirt = shirt, Trim = trim, Outline = trim, Number = trim, NumberOutline = shirt,
                ShortsBg = shirt, ShortsFg = trim, SocksBg = shirt, SocksFg = trim,
                Style = clubKeeper?.Style ?? 0, Source = "alt",
            };
        }

        /// <param name="clubColours">The club's colours, best first (its home kit's picture, then FM's shirt and trim).</param>
        /// <param name="taken">The club's own colours: its kits (shirt, trim, pictures) and its FM keeper.</param>
        public static List<KitLook> For(long team, IList<uint> clubColours, IList<uint> taken, KitLook? clubKeeper, int count = 2)
        {
            var picked = new List<KitLook>();
            var avoid = new List<uint>(taken);
            // goalkeeper-kits.txt first (skipping one the club already has, e.g. its own 3D keeper kit)
            if (Clubs.TryGetValue(team, out var own))
                foreach (var k in own)
                {
                    if (picked.Count == count) return picked;
                    if (avoid.Count > 0 && avoid.Min(t => Distance(k.shirt, t)) < Clash) continue;
                    avoid.Add(k.shirt);
                    picked.Add(Kit(k.shirt, k.trim, clubKeeper));
                }
            var family = Family(ClubColour(clubColours));
            // the family's colours that clear the match first, then — should two not — any that clears it best
            var order = ByFamily[family].Concat(Colours.Keys.Except(ByFamily[family])).ToList();
            foreach (var name in order)
            {
                if (picked.Count == count) break;
                var c = Colours[name];
                var shirt = Native.Rgb(c.r, c.g, c.b);
                if (avoid.Count > 0 && avoid.Min(t => Distance(shirt, t)) < Clash) continue;
                avoid.Add(shirt);
                picked.Add(Kit(shirt, null, clubKeeper));
            }
            while (picked.Count < count)
            {
                var best = Colours.Values.Select(c => Native.Rgb(c.r, c.g, c.b))
                                  .OrderByDescending(c => avoid.Count == 0 ? 0 : avoid.Min(t => Distance(c, t))).First();
                avoid.Add(best);
                picked.Add(Kit(best, null, clubKeeper));
            }
            return picked;
        }

        /// <summary>The club's colour: the first with a hue (a black shirt with red trim is a red club), else the first.</summary>
        private static uint ClubColour(IList<uint> colours)
        {
            foreach (var c in colours)
            {
                Hsv(c, out _, out var sat, out var val);
                if (sat > 0.3 && val > 0.2) return c;
            }
            return colours.Count > 0 ? colours[0] : Native.Rgb(128, 128, 128);
        }

        public static string Family(uint c)
        {
            Hsv(c, out var h, out var s, out var v);
            if (v < 0.18) return "black";
            if (s < 0.18) return v > 0.8 ? "white" : v < 0.35 ? "black" : "grey";
            if (h < 15 || h >= 345) return v < 0.55 ? "claret" : "red";
            if (h < 40) return "orange";
            if (h < 70) return "yellow";
            if (h < 170) return "green";
            if (h < 205) return "sky";
            if (h < 250) return v > 0.75 && s < 0.55 ? "sky" : "blue";
            if (h < 290) return "purple";
            return v < 0.5 ? "claret" : "pink";
        }

        private static void Hsv(uint c, out double h, out double s, out double v)
        {
            double r = Native.R(c) / 255.0, g = Native.G(c) / 255.0, b = Native.B(c) / 255.0;
            double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b)), d = max - min;
            v = max;
            s = max == 0 ? 0 : d / max;
            if (d == 0) h = 0;
            else if (max == r) h = 60 * (((g - b) / d) % 6);
            else if (max == g) h = 60 * ((b - r) / d + 2);
            else h = 60 * ((r - g) / d + 4);
            if (h < 0) h += 360;
        }

        /// <summary>How different two colours look: CIE76 ΔE in Lab (pink and grey of one lightness differ, as the eye sees).</summary>
        public static double Distance(uint a, uint b)
        {
            var (l1, a1, b1) = Lab(a);
            var (l2, a2, b2) = Lab(b);
            return Math.Sqrt((l1 - l2) * (l1 - l2) + (a1 - a2) * (a1 - a2) + (b1 - b2) * (b1 - b2));
        }

        private static (double l, double a, double b) Lab(uint c)
        {
            static double Lin(int v) { var x = v / 255.0; return x <= 0.04045 ? x / 12.92 : Math.Pow((x + 0.055) / 1.055, 2.4); }
            double r = Lin(Native.R(c)), g = Lin(Native.G(c)), bl = Lin(Native.B(c));
            double x = (0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * bl, z = (0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883;
            static double F(double t) => t > 0.008856 ? Math.Cbrt(t) : 7.787 * t + 16.0 / 116;
            double fx = F(x), fy = F(y), fz = F(z);
            return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz));
        }
    }
}
