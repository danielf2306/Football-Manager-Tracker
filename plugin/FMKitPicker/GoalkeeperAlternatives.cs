using System;
using System.Collections.Generic;
using System.Linq;

namespace FMKitPicker
{
    /// <summary>
    /// Goalkeeper kits beyond FM's one: the usual keeper colours (black, fluorescent yellow,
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

        public static List<KitLook> For(IList<uint> taken, KitLook? clubKeeper, int count = 2)
        {
            var picked = new List<KitLook>();
            var avoid = new List<uint>(taken);
            for (var n = 0; n < count; n++)
            {
                var best = Palette.OrderByDescending(p => avoid.Count == 0 ? 0 : avoid.Min(c => Distance(Native.Rgb(p.r, p.g, p.b), c)))
                                  .ThenBy(p => Array.IndexOf(Palette, p)).First();
                var shirt = Native.Rgb(best.r, best.g, best.b);
                avoid.Add(shirt);
                var light = best.r * 299 + best.g * 587 + best.b * 114 > 140_000;
                var trim = light ? Native.Rgb(20, 20, 24) : Native.Rgb(245, 245, 245);
                picked.Add(new KitLook
                {
                    Shirt = shirt, Trim = trim, Outline = trim, Number = trim, NumberOutline = shirt,
                    ShortsBg = shirt, ShortsFg = trim, SocksBg = shirt, SocksFg = trim,
                    Style = clubKeeper?.Style ?? 0, Source = "alt",
                });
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
