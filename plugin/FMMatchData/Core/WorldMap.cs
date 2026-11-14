using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace FMMatchData.Core
{
    /// <summary>
    /// Where a country sits on the Career Atlas map — over Data/worldmap.json, which
    /// src/worldMapPluginData.test.ts makes from the app's own map (WorldMap.tsx: Natural Earth
    /// outlines, the same projection) and country registry (countryFlags.ts). A country is the
    /// middle of its largest piece of land, a small state its dot; England, Scotland, Wales and
    /// Northern Ireland share the one UK shape, as in the app. Data/worldmap.png is that map drawn.
    /// </summary>
    public static class WorldMap
    {
        private static Dictionary<string, string> _names = new();
        private static Dictionary<string, (double X, double Y)> _places = new();

        /// <summary>The map's width over its height.</summary>
        public static double Aspect { get; private set; } = 640.0 / 340.0;

        public static int Count => _places.Count;

        public static void Load(string json)
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            _names = root.GetProperty("names").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString() ?? "");
            _places = root.GetProperty("places").EnumerateObject().ToDictionary(p => p.Name, p => (p.Value[0].GetDouble(), p.Value[1].GetDouble()));
            if (root.TryGetProperty("width", out var w) && root.TryGetProperty("height", out var h) && h.GetDouble() > 0) Aspect = w.GetDouble() / h.GetDouble();
        }

        /// <summary>The app's normalize() for country names: accents, case, dots dropped, "&amp;" → "and".</summary>
        public static string Normalize(string s)
        {
            var d = s.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(d.Length);
            foreach (var c in d) if (c < '̀' || c > 'ͯ') sb.Append(c);
            var t = sb.ToString().ToLowerInvariant().Replace(".", "").Replace("&", " and ");
            t = Regex.Replace(t, "[^a-z' ]", " ");
            return Regex.Replace(t, @"\s+", " ").Trim();
        }

        /// <summary>The map shape a nation belongs to (ISO alpha-2), or null when the map doesn't know it.</summary>
        public static string? Iso(string? nation)
        {
            if (string.IsNullOrWhiteSpace(nation)) return null;
            var key = Normalize(nation);
            if (_names.TryGetValue(key, out var iso)) return iso;
            return key.StartsWith("st ") && _names.TryGetValue("saint " + key.Substring(3), out iso) ? iso : null;
        }

        /// <summary>Where a map shape sits: fractions of the map's width and height.</summary>
        public static (double X, double Y)? Place(string iso) => _places.TryGetValue(iso, out var p) ? p : null;
    }
}
