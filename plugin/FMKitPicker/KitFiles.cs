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
    
        /// <summary>
        /// The per-club packs' 3D textures, one per club and kind, and the files that sit in another
        /// club's folder. A club's folder is the club most of its 3d folder's textures are named for
        /// (Hapoel Petach Tikva\3d holds 1089_home_kit … — and, by mistake, 1093_gk_home_kit, Maccabi
        /// Haifa's id); a texture in its own club's folder beats one found in another club's, whatever
        /// order the folders are read in. Strays are still used when the club has nothing better.
        /// </summary>
        public static (Dictionary<(long Team, string Kind), string> Textures, List<(string Path, long Team, long FolderTeam)> Strays) PickPackTextures(IEnumerable<string> paths)
        {
            var found = paths.Select(p => (Path: p, Dir: Path.GetDirectoryName(p) ?? "", Tex: PackTextureOf(Path.GetFileName(p))))
                .Where(x => x.Tex != null)
                .Select(x => (x.Path, x.Dir, Team: x.Tex!.Value.Team, Kind: x.Tex!.Value.Kind))
                .ToList();
            var owners = new Dictionary<string, long?>(StringComparer.OrdinalIgnoreCase);
            foreach (var g in found.GroupBy(x => x.Dir, StringComparer.OrdinalIgnoreCase))
            {
                var counts = g.GroupBy(x => x.Team).Select(t => (Team: t.Key, Count: t.Count())).OrderByDescending(t => t.Count).ToList();
                owners[g.Key] = counts.Count == 1 || counts[0].Count > counts[1].Count ? counts[0].Team : null;
            }
            var textures = new Dictionary<(long, string), string>();
            var own = new HashSet<(long, string)>();
            var strays = new List<(string, long, long)>();
            foreach (var x in found)
            {
                var owner = owners[x.Dir];
                var isOwn = owner == null || owner == x.Team;
                if (!isOwn) strays.Add((x.Path, x.Team, owner!.Value));
                var key = (x.Team, x.Kind);
                if (!textures.ContainsKey(key) || (isOwn && !own.Contains(key)))
                {
                    textures[key] = x.Path;
                    if (isOwn) own.Add(key);
                }
            }
            return (textures, strays);
        }
    
        /// <summary>
        /// Where a point of the drawn shirt (ShirtArt: 0..1, y down, the viewer's view) is on a 3D kit
        /// texture (FM's layout, as the user's packs show it: the front of the body is the lower
        /// middle column — collar ring at the top, crest and sponsor below it, the image as seen from
        /// the front — and the sleeves the top left / right blocks). The front starts just below the
        /// collar ring, which the drawing's own collar replaces. (u, v) in 0..1.
        /// </summary>
        public static (double U, double V) FabricUv(double x, double y)
        {
            static double Clamp(double v) => v < 0 ? 0 : v > 1 ? 1 : v;
            const double SleeveTop = 0.085, SleeveBottom = 0.47;
            if (y < SleeveBottom && (x < 0.25 || x > 0.75))
            {
                // A sleeve: its box on the shirt onto the sleeve block (left x 0.03–0.33, right 0.67–0.97, v 0–0.29).
                var along = Clamp((y - SleeveTop) / (SleeveBottom - SleeveTop));
                var across = x < 0.5 ? Clamp((x - 0.04) / 0.21) : Clamp((x - 0.75) / 0.21);
                return (x < 0.5 ? 0.03 + across * 0.30 : 0.67 + across * 0.30, along * 0.29);
            }
            // The body: x 0.22–0.78 → u 0.355–0.645, y 0.085–0.93 → v 0.575–0.995.
            return (Clamp(0.355 + (x - 0.22) / 0.56 * 0.29), Clamp(0.575 + (y - 0.085) / 0.845 * 0.42));
        }
    }
}
