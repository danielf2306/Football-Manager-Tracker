using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace FMKitPicker
{
    /// <summary>
    /// Goalkeeper kits beyond FM's one. A club listed in BepInEx/FMKitPicker/goalkeeper-kits.txt
    /// gets its own (Maccabi Haifa: light blue and light pink, with FM's grey); any other gets
    /// the usual keeper colours (black, fluorescent yellow,
    /// lime, orange, purple, sky blue, pink, red, grey, teal), the two that stand furthest from
    /// every kit in the match — both clubs' outfield kits and both keepers' — each a single
    /// colour with a contrasting trim and number, cut like the club's own goalkeeper kit.
    /// </summary>
    internal static class GoalkeeperAlternatives
    {
        private static readonly (string name, int r, int g, int b)[] Palette =
        {
            ("black", 24, 24, 28), ("yellow", 232, 240, 40), ("lime", 120, 214, 60), ("orange", 245, 128, 30),
            ("purple", 104, 58, 170), ("sky", 70, 172, 232), ("pink", 232, 82, 160), ("red", 196, 30, 42),
            ("grey", 128, 130, 136), ("teal", 0, 150, 140),
        };

        private static readonly Dictionary<long, List<(uint shirt, uint? trim)>> Clubs = new();

        private const string Template =
            "# FM Kit Picker — goalkeeper kits offered besides FM's own (Alt 1, Alt 2 in the picker).\n" +
            "# One club a line: <FM club id> = <shirt>[/<trim>], <shirt>[/<trim>]   (colours as #RRGGBB;\n" +
            "# no trim = black or white, whichever stands out). A club not listed gets two colours\n" +
            "# picked to clash with neither team. The club id is in BepInEx/FMKitPicker/kits.txt.\n" +
            "\n" +
            "# Maccabi Haifa: grey (FM's), light blue, light pink\n" +
            "1093 = #8CC8EE, #F4AACB\n";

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

        public static List<KitLook> For(long team, IList<uint> taken, KitLook? clubKeeper, int count = 2)
        {
            if (Clubs.TryGetValue(team, out var own))
                return own.Take(count).Select(k => Kit(k.shirt, k.trim, clubKeeper)).ToList();
            var picked = new List<KitLook>();
            var avoid = new List<uint>(taken);
            for (var n = 0; n < count; n++)
            {
                var best = Palette.OrderByDescending(p => avoid.Count == 0 ? 0 : avoid.Min(c => Distance(Native.Rgb(p.r, p.g, p.b), c)))
                                  .ThenBy(p => Array.IndexOf(Palette, p)).First();
                var shirt = Native.Rgb(best.r, best.g, best.b);
                avoid.Add(shirt);
                picked.Add(Kit(shirt, null, clubKeeper));
            }
            return picked;
        }

        /// <summary>Colour distance weighted for the eye (redmean).</summary>
        private static double Distance(uint a, uint b)
        {
            double rm = (Native.R(a) + Native.R(b)) / 2.0;
            double dr = Native.R(a) - Native.R(b), dg = Native.G(a) - Native.G(b), db = Native.B(a) - Native.B(b);
            return Math.Sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
        }
    }
}
