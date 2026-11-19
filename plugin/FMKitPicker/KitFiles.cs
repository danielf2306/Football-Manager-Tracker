using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace FMKitPicker
{
    /// <summary>
    /// How kit files are named in the packs the picker reads (pure — tested in
    /// plugin/FMMatchData.Tests/KitFileTests.cs):
    ///  • the classic pack: kits\&lt;id&gt;_home.png, _away.png, _third.png (front pictures);
    ///  • the per-club pack (0.12.0): kits\&lt;league&gt;\&lt;club&gt;\&lt;id&gt;_home_kit.png … (front
    ///    pictures) with a 3d\ folder beside them holding the 3D textures under the same names,
    ///    plus the keeper's — 3d\&lt;id&gt;_gk_home_kit.png, _gk_away_kit, _gk_third_kit.
    /// A file in a folder named 3d is a texture painted on the 3D players, never a front picture,
    /// even when its name is a front picture's.
    /// </summary>
    public static class KitFiles
    {
        private static readonly string[] Kinds = { "home", "away", "third" };

        private static readonly Regex PackTexture = new(
            @"^(?<id>\d+)_(?<gk>gk_)?(?<kind>home|away|third)_kit\.png$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The front picture's possible names for a club's kit (0 home, 1 away, 2 third), the classic first.</summary>
        public static string[] FrontNames(long team, int kit) => kit is < 0 or > 2
            ? Array.Empty<string>()
            : new[] { $"{team}_{Kinds[kit]}.png", $"{team}_{Kinds[kit]}_kit.png" };

        /// <summary>True when the file sits in a folder named 3d (any depth below the kits folder).</summary>
        public static bool InFolder3d(string kitsFolder, string path)
        {
            var dir = Path.GetDirectoryName(path) ?? "";
            var rel = dir.Length > kitsFolder.Length && dir.StartsWith(kitsFolder, StringComparison.OrdinalIgnoreCase) ? dir.Substring(kitsFolder.Length) : dir;
            return rel.Split(new[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries).Any(s => s.Equals("3d", StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>A per-club pack's 3D texture: (club id, "home" | "away" | "third" | "gk_home" | "gk_away" | "gk_third"), or null.</summary>
        public static (long Team, string Kind)? PackTextureOf(string fileName)
        {
            var m = PackTexture.Match(fileName);
            if (!m.Success || !long.TryParse(m.Groups["id"].Value, out var id)) return null;
            return (id, (m.Groups["gk"].Success ? "gk_" : "") + m.Groups["kind"].Value.ToLowerInvariant());
        }
    }
}
