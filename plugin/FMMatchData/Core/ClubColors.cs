using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace FMMatchData.Core
{
    /// <summary>
    /// Each club's real colours — a C# port of the app's clubBrandColors / clubAccent
    /// (src/v2/lib/clubColor.ts) over Data/clubcolors.json, which src/clubColorsPluginData.test.ts
    /// generates from the app's registries. A club the registries don't know gets a stable
    /// colour hashed from its name, as in the app.
    /// </summary>
    public static class ClubColors
    {
        private static Dictionary<string, string> _colors = new();
        private static Dictionary<string, string> _aliases = new();
        private static Dictionary<string, string> _secondaries = new();
        private static string[] _keys = Array.Empty<string>();

        public static void Load(string json)
        {
            using var doc = JsonDocument.Parse(json);
            Dictionary<string, string> Read(string prop) =>
                doc.RootElement.TryGetProperty(prop, out var o) && o.ValueKind == JsonValueKind.Object
                    ? o.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString() ?? "")
                    : new Dictionary<string, string>();
            _colors = Read("colors");
            _aliases = Read("aliases");
            _secondaries = Read("secondaries");
            _keys = _colors.Keys.ToArray();
        }

        public static int Count => _colors.Count;

        /// <summary>The app's normalize(): accents, case, punctuation (to spaces), fc / afc dropped.</summary>
        public static string Normalize(string s)
        {
            var d = s.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(d.Length);
            foreach (var c in d) if (c < '̀' || c > 'ͯ') sb.Append(c);
            var t = sb.ToString().ToLowerInvariant().Replace("&", " and ");
            t = Regex.Replace(t, @"[._/'’\-]", " ");
            t = Regex.Replace(t, @"\b(fc|afc)\b", " ");
            return Regex.Replace(t, @"\s+", " ").Trim();
        }

        private static bool WordSubsequence(string needle, string haystack)
        {
            var n = needle.Split(' ');
            var i = 0;
            foreach (var w in haystack.Split(' '))
            {
                if (w == n[i]) i++;
                if (i == n.Length) return true;
            }
            return false;
        }

        private static string? Lookup(string norm)
        {
            if (norm.Length == 0) return null;
            if (_colors.TryGetValue(norm, out var hex)) return hex;
            if (_aliases.TryGetValue(norm, out var a) && _colors.TryGetValue(a, out hex)) return hex;
            string? hit = null;
            foreach (var key in _keys)
            {
                if (!WordSubsequence(key, norm)) continue;
                if (hit != null) return null; // ambiguous
                hit = key;
            }
            return hit != null ? _colors[hit] : null;
        }

        /// <summary>The club's brand colour ("#179244"), or null when the registries don't know it.</summary>
        public static string? Primary(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            var norm = Normalize(name!);
            // FM's "Be'er-Sheva" reads "be er sheva"; the registries key it "beer sheva".
            return Lookup(norm) ?? Lookup(Normalize(Regex.Replace(name!, "['’]", "")));
        }

        /// <summary>The second colour: the registry's, else white on a dark primary and near-black on a light one.</summary>
        public static string? Secondary(string? name)
        {
            var primary = Primary(name);
            if (primary == null) return null;
            if (_secondaries.TryGetValue(Normalize(name!), out var s)) return s;
            var (r, g, b) = Rgb(primary);
            return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55 ? "#FFFFFF" : "#0a0a0a";
        }

        /// <summary>A colour for any club: its brand colour, else a stable one from its name (the app's hashed hue).</summary>
        public static string Of(string? name)
        {
            var p = Primary(name);
            if (p != null) return p;
            var hue = Hash32(string.IsNullOrEmpty(name) ? "Unknown" : name!) % 360;
            return Hsl(hue, 0.58, 0.45);
        }

        /// <summary>The app's hash32: FNV-1a over the trimmed, lower-cased name.</summary>
        public static uint Hash32(string input)
        {
            uint h = 0x811c9dc5;
            foreach (var c in input.Trim().ToLowerInvariant()) { h ^= c; h *= 0x01000193; }
            return h;
        }

        public static (int R, int G, int B) Rgb(string hex)
        {
            var v = hex.TrimStart('#');
            if (v.Length == 3) v = string.Concat(v.Select(c => $"{c}{c}"));
            if (v.Length != 6) return (128, 128, 128);
            return (int.Parse(v.Substring(0, 2), NumberStyles.HexNumber), int.Parse(v.Substring(2, 2), NumberStyles.HexNumber), int.Parse(v.Substring(4, 2), NumberStyles.HexNumber));
        }

        public static string Hsl(double h, double s, double l)
        {
            double C(double n)
            {
                var k = (n + h / 30) % 12;
                var a = s * Math.Min(l, 1 - l);
                return l - a * Math.Max(-1, Math.Min(Math.Min(k - 3, 9 - k), 1));
            }
            int B(double x) => (int)Math.Round(x * 255);
            return $"#{B(C(0)):X2}{B(C(8)):X2}{B(C(4)):X2}";
        }
    }
}
