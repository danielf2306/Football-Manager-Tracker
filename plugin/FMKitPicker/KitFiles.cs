using System;
using System.Collections.Generic;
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
    /// The older 3D layouts — FMKitSwitcher's kits\3D\…\&lt;id&gt;_home_3d.png and FM27_HEB's
    /// k3d_&lt;id&gt;_home.png — give way to a club's own pack (0.12.1): a club with textures in a
    /// pack's 3d folder takes them from there only, and an older folder holding nothing but such
    /// clubs has its config.xml set aside, so FM registers the pack's textures alone.
    /// </summary>
    public static class KitFiles
    {
        private static readonly string[] Kinds = { "home", "away", "third" };

        private static readonly Regex PackTexture = new(
            @"^(?<id>\d+)_(?<gk>gk_)?(?<kind>home|away|third)_kit\.png$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly Regex SwitcherTexture = new(
            @"^(?<id>\d+)_(gk_)?(home|away|third)_3d\.png$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex HebTexture = new(
            @"^k3d_(?<id>\d+)_(home|away|third|goalkeeper)\.png$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The name an older 3D layout's config.xml is set aside under (FM reads only config.xml).</summary>
        public const string SetAsideName = "config.xml.fmkitpicker-off";

        /// <summary>The front picture's possible names for a club's kit (0 home, 1 away, 2 third), the classic first.</summary>
        public static string[] FrontNames(long team, int kit) => FrontNames(team, kit, packFirst: false);

        /// <summary>The same, the per-club pack's name first for a club that has one.</summary>
        public static string[] FrontNames(long team, int kit, bool packFirst) => kit is < 0 or > 2
            ? Array.Empty<string>()
            : packFirst
                ? new[] { $"{team}_{Kinds[kit]}_kit.png", $"{team}_{Kinds[kit]}.png" }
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
    
        /// <summary>The club of an older layout's 3D texture (FMKitSwitcher's 1093_home_3d.png, FM27_HEB's k3d_1093_home.png), or null.</summary>
        public static long? OldTextureTeam(string fileName)
        {
            var m = SwitcherTexture.Match(fileName);
            if (!m.Success) m = HebTexture.Match(fileName);
            return m.Success && long.TryParse(m.Groups["id"].Value, out var id) ? id : null;
        }

        /// <summary>
        /// Whether an older layout's folder gives way to the per-club packs: every picture in it is an
        /// older-layout texture of a club that has its own pack (and there is at least one). A folder
        /// with anything else in it — another club, a file of unknown name — is left as it is.
        /// </summary>
        public static bool ShadowedByPacks(IEnumerable<string> pictureNames, ICollection<long> packTeams)
        {
            var any = false;
            foreach (var name in pictureNames)
            {
                if (OldTextureTeam(name) is not { } team || !packTeams.Contains(team)) return false;
                any = true;
            }
            return any;
        }
    
        private static readonly Regex Record = new(@"<record\b[^>]*>", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex Attr = new(@"\b(?<name>from|to)\s*=\s*""(?<value>[^""]*)""", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex KitTexturePath = new(
            @"(?:^|/)(?:graphics/)?(?:pictures/)?(?:club|team)/(?<id>\d+)/kit_textures/(?<name>[^/]+)$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>A config.xml's records: (from, to), in order.</summary>
        public static (string From, string To)[] ConfigRecords(string xml) => Record.Matches(xml).Cast<Match>()
            .Select(m =>
            {
                string from = "", to = "";
                foreach (Match a in Attr.Matches(m.Value))
                    if (a.Groups["name"].Value.Equals("from", StringComparison.OrdinalIgnoreCase)) from = a.Groups["value"].Value;
                    else to = a.Groups["value"].Value;
                return (from, to);
            })
            .Where(r => r.from.Length > 0 && r.to.Length > 0)
            .ToArray();

        /// <summary>
        /// The resource names FM may know a texture record by: graphics/pictures/club/1093/kit_textures/goalkeeper
        /// → "kit3d_1093_goalkeeper" (FM names the outfield kits kit3d_1093_home …) and the path itself
        /// ("pictures/club/1093/kit_textures/goalkeeper"). Empty when the record isn't a kit texture.
        /// </summary>
        public static string[] ResourceNames(string to)
        {
            var path = to.Replace('\\', '/').Trim().TrimStart('/');
            var m = KitTexturePath.Match(path);
            if (!m.Success) return Array.Empty<string>();
            var bare = path.StartsWith("graphics/", StringComparison.OrdinalIgnoreCase) ? path.Substring("graphics/".Length) : path;
            return new[] { $"kit3d_{m.Groups["id"].Value}_{m.Groups["name"].Value}", bare }.Distinct().ToArray();
        }

        /// <summary>The per-club pack texture a config record's "from" names (1093_gk_home_kit, 3d/1093_gk_home_kit.png), or null.</summary>
        public static (long Team, string Kind)? PackTextureOfRecord(string from)
        {
            var name = from.Replace('\\', '/').Split('/').Last();
            return PackTextureOf(name.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? name : name + ".png");
        }

        /// <summary>
        /// The names FM may register a club's keeper texture under when no config.xml said (kind "gk_home" |
        /// "gk_away" | "gk_third"): FM27_HEB's kit3d_1093_goalkeeper for the first kit, the kind's own
        /// names for each. A keeper never borrows another kit's texture.
        /// </summary>
        public static string[] KeeperResources(long team, string kind)
        {
            var k = kind.StartsWith("gk_", StringComparison.OrdinalIgnoreCase) ? kind.Substring(3) : kind;
            var names = new List<string> { $"kit3d_{team}_gk_{k}", $"kit3d_{team}_goalkeeper_{k}", $"kit3d_{team}_goalkeeper {k}" };
            if (k == "home") names.AddRange(new[] { $"kit3d_{team}_goalkeeper", $"kit3d_{team}_gk" });
            return names.ToArray();
        }
    }
}
