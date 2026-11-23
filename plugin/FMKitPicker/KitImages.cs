using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

namespace FMKitPicker
{
    /// <summary>
    /// The real kits, as pictures: FM's graphics\kits folder (a kit pack)
    /// holds a front image per club and kit — &lt;teamId&gt;_home.png,
    /// _away.png, _third.png, or in a per-club pack &lt;league&gt;\&lt;club&gt;\&lt;teamId&gt;_home_kit.png
    /// (KitFiles; the _3d.png files and a club's 3d folder are the textures
    /// painted on the 3D players, not pictures). The folder is indexed once
    /// in the background; the picker draws an image with GDI+ when a club has
    /// one, else its colours.
    /// </summary>
    internal static class KitImages
    {
        private static readonly string[] KitKinds = { "home", "away", "third" };
        private static volatile Dictionary<string, string>? _index;
        private static readonly Dictionary<string, IntPtr> Bitmaps = new();
        private static IntPtr _gdiToken;
        public static string Folder = "";

        /// <summary>Clubs with textures in a per-club pack's 3d folder → those textures (kits\&lt;league&gt;\&lt;club&gt;\3d\…).</summary>
        private static Dictionary<(long team, string kind), string> _packTextures = new();
        private static HashSet<long> _packTeams = new();

        private static readonly HashSet<string> Reported = new();

        /// <summary>
        /// 0.12.20: every config.xml under graphics\ that registers a club's 3D kit texture (kit3d_&lt;id&gt;_&lt;kind&gt;),
        /// logged once per kit — when two folders register it, which picture FM shows is FM's choice
        /// (the user's Maccabi Haifa away kit came out without its sponsor). Background thread.
        /// </summary>
        public static void ReportRegistrations(long team, int kit)
        {
            if (team <= 0 || kit < 0 || kit > 2 || string.IsNullOrEmpty(Folder)) return;
            var kind = new[] { "home", "away", "third" }[kit];
            lock (Reported) if (!Reported.Add($"{team}/{kind}")) return;
            new Thread(() =>
            {
                try
                {
                    var graphics = Path.GetDirectoryName(Folder.TrimEnd('\\', '/'));
                    if (graphics == null || !Directory.Exists(graphics)) return;
                    var hits = new List<string>();
                    foreach (var cfg in Directory.EnumerateFiles(graphics, "config.xml", SearchOption.AllDirectories))
                    {
                        string text;
                        try { text = File.ReadAllText(cfg); } catch { continue; }
                        if (text.IndexOf($"/{team}/", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        foreach (var (from, to) in KitFiles.ConfigRecords(text))
                        {
                            if (!KitFiles.ResourceNames(to).Contains($"kit3d_{team}_{kind}", StringComparer.OrdinalIgnoreCase)) continue;
                            var dir = Path.GetDirectoryName(cfg)!;
                            var file = new[] { ".png", ".dds", ".jpg", "" }.Select(e => Path.Combine(dir, from + e)).FirstOrDefault(File.Exists);
                            var where = cfg.Length > graphics.Length ? cfg.Substring(graphics.Length).TrimStart('\\', '/') : cfg;
                            hits.Add($"{where}: '{from}' → '{to}'" + (file == null ? " (no such picture beside it)" : $" ({new FileInfo(file).Length / 1024} KB, {File.GetLastWriteTime(file):yyyy-MM-dd})"));
                        }
                    }
                    var line = $"[images] kit3d_{team}_{kind} is registered by {hits.Count} config.xml record(s)" + (hits.Count == 0 ? "" : ":\n    " + string.Join("\n    ", hits));
                    if (hits.Count == 1) Plugin.Log.LogInfo(line); else Plugin.Log.LogWarning(line + (hits.Count > 1 ? "\n    FM shows one of them — keep only the pack's record if the kit looks wrong" : ""));
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[images] looking up who registers kit3d_{team}_{kind}: {e.Message}"); }
            }) { IsBackground = true }.Start();
        }

        public static void Start(string configured, bool preferPacks = true)
        {
            Folder = configured.Length > 0 ? configured
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Sports Interactive", "Football Manager 27", "graphics", "kits");
            // Before FM reads the graphics' config.xml files, so the first start already counts.
            IndexPacks();
            SetAsideOlderLayouts(preferPacks);
            new Thread(() =>
            {
                var index = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                try
                {
                    if (!Directory.Exists(Folder)) { Plugin.Log.LogInfo($"[images] no kits folder at {Folder} — kits are drawn from their colours"); _index = index; return; }
                    // The folder's own files first, then the packs in its subfolders (a file the root has wins).
                    // A 3d folder holds textures, never front pictures — even under a front picture's name
                    // (kits\<league>\<club>\3d\1093_home_kit.png beside the club's 1093_home_kit.png).
                    foreach (var f in Directory.EnumerateFiles(Folder, "*.png", SearchOption.TopDirectoryOnly)) index.TryAdd(Path.GetFileName(f), f);
                    foreach (var f in Directory.EnumerateFiles(Folder, "*.png", SearchOption.AllDirectories))
                        if (!KitFiles.InFolder3d(Folder, f)) index.TryAdd(Path.GetFileName(f), f);
                    Plugin.Log.LogInfo($"[images] {index.Count} kit images indexed in {Folder}");
                    var keepers = index.Keys.Where(n => n.IndexOf("gk", StringComparison.OrdinalIgnoreCase) >= 0
                                                     || n.IndexOf("goalkeeper", StringComparison.OrdinalIgnoreCase) >= 0).ToList();
                    Plugin.Log.LogInfo($"[images] goalkeeper pictures in the kits folder: {keepers.Count}" +
                                       (keepers.Count > 0 ? " (e.g. " + string.Join(", ", keepers.Take(6)) + ")" : ""));
                }
                catch (Exception e) { Plugin.Log.LogWarning("[images] reading the kits folder: " + e.Message); }
                _index = index;
                Index3d();
                IndexLogos();
            }) { IsBackground = true, Name = "FMKitPicker kit images" }.Start();
        }

        private static volatile Dictionary<(long team, string kind), string>? _textures3d;
        private static readonly System.Text.RegularExpressions.Regex Texture3dName = new(
            @"^k3d_(?<id>\d+)_(?<kind>home|away|third|goalkeeper)\.png$",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);
        /// <summary>FMKitSwitcher's layout: kits\3D\…\&lt;id&gt;_home_3d.png, &lt;id&gt;_gk_home_3d.png (any subfolder of kits\3D or kits\GK).</summary>
        private static readonly System.Text.RegularExpressions.Regex SwitcherName = new(
            @"^(?<id>\d+)_(?<gk>gk_)?(?<kind>home|away|third)_3d\.png$",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

        /// <summary>
        /// The 3D kit textures: graphics\FM27_HEB\kits3d (and its subfolders, e.g. israel\) —
        /// k3d_&lt;teamId&gt;_home|away|third|goalkeeper.png — and FMKitSwitcher's kits\3D and kits\GK —
        /// &lt;teamId&gt;_home_3d.png, &lt;teamId&gt;_gk_away_3d.png …. Kinds: home, away, third, gk_home,
        /// gk_away, gk_third (FM27_HEB's "goalkeeper" is gk_home). The goalkeepers' are what FM's own
        /// data lacks (it keeps one keeper kit a club, the same three times).
        /// </summary>
        private static void Index3d()
        {
            var found = new Dictionary<(long, string), string>();
            try
            {
                // The per-club packs first (IndexPacks) — a club with one takes its textures from there
                // only; FMKitSwitcher's layout for every other club, then FM27_HEB's.
                foreach (var e in _packTextures) found[e.Key] = e.Value;
                foreach (var sub in new[] { "3D", "GK" })
                {
                    var dir = Path.Combine(Folder, sub);
                    if (!Directory.Exists(dir)) continue;
                    var before = found.Count;
                    foreach (var f in Directory.EnumerateFiles(dir, "*_3d.png", SearchOption.AllDirectories))
                    {
                        var m = SwitcherName.Match(Path.GetFileName(f));
                        if (!m.Success || !long.TryParse(m.Groups["id"].Value, out var id) || _packTeams.Contains(id)) continue;
                        found.TryAdd((id, (m.Groups["gk"].Success ? "gk_" : "") + m.Groups["kind"].Value.ToLowerInvariant()), f);
                    }
                    Plugin.Log.LogInfo($"[images] {found.Count - before} 3D kit textures in {dir}");
                }
                var graphics = Path.GetDirectoryName(Folder.TrimEnd('\\', '/'));
                var root = graphics == null ? null : Path.Combine(graphics, "FM27_HEB", "kits3d");
                if (root != null && Directory.Exists(root))
                {
                    var before = found.Count;
                    foreach (var f in Directory.EnumerateFiles(root, "k3d_*.png", SearchOption.AllDirectories))
                    {
                        var m = Texture3dName.Match(Path.GetFileName(f));
                        if (!m.Success || !long.TryParse(m.Groups["id"].Value, out var id) || _packTeams.Contains(id)) continue;
                        var kind = m.Groups["kind"].Value.ToLowerInvariant();
                        found.TryAdd((id, kind == "goalkeeper" ? "gk_home" : kind), f);
                    }
                    Plugin.Log.LogInfo($"[images] {found.Count - before} more 3D kit textures in {root}");
                    // How FM27_HEB's config.xml maps them (which resource a goalkeeper texture becomes) — for the 3D keeper.
                    foreach (var cfg in Directory.EnumerateFiles(root, "config.xml", SearchOption.AllDirectories).Take(1))
                        Plugin.Log.LogInfo("[images] " + cfg + ": " + string.Join(" ", File.ReadLines(cfg).Where(l => l.Contains("goalkeeper") || l.Contains("_home")).Take(4).Select(l => l.Trim())));
                }
                Plugin.Log.LogInfo($"[images] 3D kit textures: {found.Count} ({found.Keys.Count(k => k.Item2.StartsWith("gk_"))} goalkeepers')");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[images] reading FM27_HEB\\kits3d: " + e.Message); }
            _textures3d = found;
        }

        /// <summary>The per-club packs' 3D textures (kits\<league>\<club>\3d\<id>_home_kit.png …) and the clubs they cover.</summary>
        private static void IndexPacks()
        {
            var textures = new Dictionary<(long, string), string>();
            var watch = System.Diagnostics.Stopwatch.StartNew();
            try
            {
                if (Directory.Exists(Folder))
                {
                    var picked = KitFiles.PickPackTextures(Directory.EnumerateFiles(Folder, "*_kit.png", SearchOption.AllDirectories).Where(f => KitFiles.InFolder3d(Folder, f)));
                    textures = picked.Textures;
                    // A file named for another club in a club's folder: FM registers it for that other club
                    // too (the same kit3d name from two config.xml files) and keeps one of the two.
                    foreach (var (path, team, folderTeam) in picked.Strays)
                        Plugin.Log.LogWarning($"[images] {path} is named for club {team}, but its folder's textures are club {folderTeam}'s" +
                                              (textures.TryGetValue((team, KitFiles.PackTextureOf(Path.GetFileName(path))!.Value.Kind), out var used) && used != path ? $" — club {team} uses {used}" : "") +
                                              $". FM may still load it for club {team}: rename it (and its config.xml record) to {folderTeam}_… if it is club {folderTeam}'s kit.");
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[images] reading the clubs' kit packs: " + e.Message); }
            _packTextures = textures;
            _packTeams = new HashSet<long>(textures.Keys.Select(k => k.Item1));
            // The resource names the packs' config.xml files give their textures — FM loads a keeper's by that name.
            var resources = new Dictionary<(long, string), List<string>>();
            foreach (var dir in textures.Values.Select(Path.GetDirectoryName).Distinct())
            {
                if (dir == null) continue;
                foreach (var cfg in new[] { dir, Path.GetDirectoryName(dir) }.Where(d => d != null).Select(d => Path.Combine(d!, "config.xml")).Where(File.Exists))
                {
                    try
                    {
                        foreach (var (from, to) in KitFiles.ConfigRecords(File.ReadAllText(cfg)))
                        {
                            if (KitFiles.PackTextureOfRecord(from) is not { } t) continue;
                            var names = KitFiles.ResourceNames(to);
                            if (t.Kind.StartsWith("gk_")) Plugin.Log.LogInfo($"[images] {cfg}: keeper texture {from} → '{to}'" + (names.Length > 0 ? " (" + string.Join(" / ", names) + ")" : " — not a kit texture path"));
                            if (names.Length == 0) continue;
                            if (!resources.TryGetValue((t.Team, t.Kind), out var list)) resources[(t.Team, t.Kind)] = list = new List<string>();
                            foreach (var n in names) if (!list.Contains(n)) list.Add(n);
                        }
                    }
                    catch (Exception e) { Plugin.Log.LogWarning($"[images] reading {cfg}: {e.Message}"); }
                }
            }
            _packResources = resources;
            // What FM can load of each pack club: a texture no config.xml record maps is never painted by FM.
            foreach (var team in _packTeams.OrderBy(t => t))
            {
                var kinds = textures.Keys.Where(k => k.Item1 == team).Select(k => k.Item2).OrderBy(k => k).ToList();
                var unmapped = kinds.Where(k => !resources.ContainsKey((team, k))).ToList();
                if (unmapped.Count > 0)
                    Plugin.Log.LogWarning($"[images] club {team}'s pack: no config.xml record for {string.Join(", ", unmapped)} — FM can load only " +
                                          (kinds.Count > unmapped.Count ? string.Join(", ", kinds.Except(unmapped)) : "none of them") + " from the pack");
            }
            Plugin.Log.LogInfo($"[images] {textures.Count} 3D kit textures of {_packTeams.Count} clubs in the clubs' 3d folders under {Folder} ({watch.ElapsedMilliseconds} ms)" +
                               (_packTeams.Count > 0 ? " — these clubs use their own pack only: " + string.Join(", ", _packTeams.OrderBy(t => t).Take(20)) : ""));
        }

        private static Dictionary<(long team, string kind), List<string>> _packResources = new();

        /// <summary>The resource names a pack's config.xml registered a club's texture under (kind "gk_home" …), first to try first.</summary>
        public static IReadOnlyList<string> PackResources(long team, string kind) =>
            _packResources.TryGetValue((team, kind), out var list) ? list : Array.Empty<string>();

        /// <summary>
        /// An older 3D layout (FMKitSwitcher's kits\3D, kits\GK; FM27_HEB\kits3d) that holds only clubs with
        /// their own pack would register the same kit3d_<id>_home… as the pack, and FM keeps one of the two.
        /// Its config.xml is renamed config.xml.fmkitpicker-off, so FM registers the pack's alone; it is
        /// renamed back once the pack is gone or [Kits] SetAsideOlderKits is off (the default since 0.12.7). A folder with any other
        /// club in it is left as it is (logged).
        /// </summary>
        private static void SetAsideOlderLayouts(bool on)
        {
            var roots = new List<string> { Path.Combine(Folder, "3D"), Path.Combine(Folder, "GK") };
            var graphics = Path.GetDirectoryName(Folder.TrimEnd('\\', '/'));
            if (graphics != null) roots.Add(Path.Combine(graphics, "FM27_HEB", "kits3d"));
            foreach (var root in roots.Where(Directory.Exists))
            {
                try
                {
                    foreach (var cfg in Directory.EnumerateFiles(root, "config.xml", SearchOption.AllDirectories).ToList())
                    {
                        var dir = Path.GetDirectoryName(cfg)!;
                        var pictures = Directory.EnumerateFiles(dir, "*.png", SearchOption.AllDirectories).Select(Path.GetFileName).ToList();
                        if (on && KitFiles.ShadowedByPacks(pictures!, _packTeams))
                        {
                            var aside = Path.Combine(dir, KitFiles.SetAsideName);
                            if (File.Exists(aside)) File.Delete(aside);
                            File.Move(cfg, aside);
                            Plugin.Log.LogInfo($"[images] {cfg} set aside ({KitFiles.SetAsideName}) — its clubs have their own pack, so FM loads the pack's 3D kits");
                        }
                        else if (on && pictures.Any(n => KitFiles.OldTextureTeam(n!) is { } t && _packTeams.Contains(t)))
                            Plugin.Log.LogInfo($"[images] {cfg} also holds clubs without a pack, so it stays — FM may load its 3D kits for: " +
                                               string.Join(", ", pictures.Select(n => KitFiles.OldTextureTeam(n!)).OfType<long>().Where(_packTeams.Contains).Distinct().Take(10)));
                    }
                    foreach (var aside in Directory.EnumerateFiles(root, KitFiles.SetAsideName, SearchOption.AllDirectories).ToList())
                    {
                        var dir = Path.GetDirectoryName(aside)!;
                        var cfg = Path.Combine(dir, "config.xml");
                        if (File.Exists(cfg)) continue;
                        if (on && KitFiles.ShadowedByPacks(Directory.EnumerateFiles(dir, "*.png", SearchOption.AllDirectories).Select(Path.GetFileName)!, _packTeams)) continue;
                        File.Move(aside, cfg);
                        Plugin.Log.LogInfo($"[images] {cfg} restored — " + (on ? "its clubs no longer have their own pack" : "FM loads its 3D kits again ([Kits] SetAsideOlderKits is off)"));
                    }
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[images] setting aside the older 3D kits in {root}: " + e.Message); }
            }
        }

        /// <summary>A club's 3D kit texture — kind "home", "away", "third", "gk_home", "gk_away" or "gk_third" — or null.</summary>
        public static string? Texture3dOf(long team, string kind)
        {
            var t = _textures3d;
            return t != null && t.TryGetValue((team, kind), out var p) ? p : null;
        }

        /// <summary>
        /// A kit's colours from its 3D texture (a flat UV layout, not a front picture): the commonest
        /// colour of the whole texture is the shirt, the commonest clearly different one the trim.
        /// </summary>
        public static KitLook? SampleTexture(string path) => SampleFile(path, wholeImage: true, source: "k3d");

        private static volatile Dictionary<long, string>? _logos;
        private static readonly System.Text.RegularExpressions.Regex ConfigRecord = new(
            @"<record\s+from=""(?<from>[^""]+)""\s+to=""graphics/pictures/(?<what>club|team|comp|competition)/(?<id>\d+)/(?<kind>logo|icon)[^""]*""",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

        /// <summary>
        /// Club crests for the picker: the graphics folder's logo packs (its subfolders
        /// with "logo" in the name, e.g. "Logos TCM26"), each crest named &lt;teamId&gt;.png.
        /// A pack's normal / large size wins over small / tiny.
        /// </summary>
        private static void IndexLogos()
        {
            var logos = new Dictionary<long, (string path, int rank)>();
            var comps = new Dictionary<long, (string path, int rank)>();
            try
            {
                var graphics = Directory.GetParent(Folder)?.FullName;
                if (graphics == null || !Directory.Exists(graphics)) { _logos = new(); return; }
                foreach (var pack in Directory.EnumerateDirectories(graphics).Where(d => Path.GetFileName(d).IndexOf("logo", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    // Crests named by FM id (<id>.png)…
                    foreach (var f in Directory.EnumerateFiles(pack, "*.png", SearchOption.AllDirectories))
                    {
                        if (!long.TryParse(Path.GetFileNameWithoutExtension(f), out var id)) continue;
                        var lower = f.ToLowerInvariant();
                        var rank = lower.Contains("normal") ? 3 : lower.Contains("large") || lower.Contains("big") ? 2 : lower.Contains("small") || lower.Contains("tiny") ? 0 : 1;
                        if (!logos.TryGetValue(id, out var had) || rank > had.rank) logos[id] = (f, rank);
                    }
                    // …or by name, mapped in each folder's config.xml (TCM:
                    // <record from="Maccabi Haifa" to="graphics/pictures/club/1093/logo"/>).
                    foreach (var cfg in Directory.EnumerateFiles(pack, "config.xml", SearchOption.AllDirectories))
                    {
                        string xml;
                        try { xml = File.ReadAllText(cfg); } catch { continue; }
                        var dir = Path.GetDirectoryName(cfg)!;
                        foreach (System.Text.RegularExpressions.Match m in ConfigRecord.Matches(xml))
                        {
                            if (!long.TryParse(m.Groups["id"].Value, out var id)) continue;
                            var from = m.Groups["from"].Value.Replace('/', Path.DirectorySeparatorChar);
                            var file = Path.Combine(dir, from.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? from : from + ".png");
                            if (!File.Exists(file)) continue;
                            var rank = m.Groups["kind"].Value.Equals("logo", StringComparison.OrdinalIgnoreCase) ? 4 : 1;
                            var into = m.Groups["what"].Value.StartsWith("comp", StringComparison.OrdinalIgnoreCase) ? comps : logos;
                            if (!into.TryGetValue(id, out var had) || rank > had.rank) into[id] = (file, rank);
                        }
                    }
                }
                Plugin.Log.LogInfo($"[images] {logos.Count} club crests, {comps.Count} competition logos indexed in {graphics}");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[images] reading the logo packs: " + e.Message); }
            _logos = logos.ToDictionary(e => e.Key, e => e.Value.path);
            _compLogos = comps.ToDictionary(e => e.Key, e => e.Value.path);
        }

        private static volatile Dictionary<long, string>? _compLogos;

        /// <summary>A competition's logo (the packs' Competitions folders, via config.xml), or null.</summary>
        public static string? CompLogoOf(long comp)
        {
            var logos = _compLogos;
            return logos != null && logos.TryGetValue(comp, out var p) ? p : null;
        }

        /// <summary>A club's crest picture, or null.</summary>
        public static string? LogoOf(long team)
        {
            var logos = _logos;
            return logos != null && logos.TryGetValue(team, out var p) ? p : null;
        }

        /// <summary>A picture of a club's goalkeeper kit (0 home, 1 away, 2 third) from the kits folder, or null.</summary>
        public static string? GkPathOf(long team, int kit)
        {
            var index = _index;
            if (index == null || team <= 0 || kit < 0 || kit > 2) return null;
            foreach (var name in new[] { $"{team}_gk_{KitKinds[kit]}.png", $"{team}_{KitKinds[kit]}_gk.png", $"{team}_goalkeeper_{KitKinds[kit]}.png",
                                         kit == 0 ? $"{team}_gk.png" : $"{team}_gk{kit + 1}.png" })
                if (index.TryGetValue(name, out var p)) return p;
            return null;
        }

        /// <summary>The picture of a club's kit (0 home, 1 away, 2 third), or null.</summary>
        public static string? PathOf(long team, int kit)
        {
            var index = _index;
            if (index == null || team <= 0 || kit < 0 || kit > 2) return null;
            foreach (var name in KitFiles.FrontNames(team, kit, packFirst: _packTeams.Contains(team)))
                if (index.TryGetValue(name, out var p)) return p;
            return null;
        }

        /// <summary>Draws the image fitted (aspect kept) and centred in the rectangle. False when there is none or it can't be read. Window thread only.</summary>
        public static bool Draw(IntPtr hdc, Native.RECT r, long team, int kit)
        {
            var path = PathOf(team, kit);
            if (path == null) return false;
            try
            {
                if (!Gdi()) return false;
                if (!Bitmaps.TryGetValue(path, out var bmp))
                {
                    if (GdipCreateBitmapFromFile(path, out bmp) != 0) bmp = IntPtr.Zero;
                    Bitmaps[path] = bmp;
                }
                if (bmp == IntPtr.Zero) return false;
                GdipGetImageWidth(bmp, out var iw);
                GdipGetImageHeight(bmp, out var ih);
                if (iw == 0 || ih == 0) return false;
                var scale = Math.Min(r.Width / (double)iw, r.Height / (double)ih);
                int w = (int)(iw * scale), h = (int)(ih * scale);
                if (GdipCreateFromHDC(hdc, out var g) != 0) return false;
                GdipSetInterpolationMode(g, 7); // high-quality bicubic
                GdipSetSmoothingMode(g, 4);     // anti-alias
                GdipDrawImageRectI(g, bmp, r.Left + (r.Width - w) / 2, r.Top + (r.Height - h) / 2, w, h);
                GdipDeleteGraphics(g);
                return true;
            }
            catch { return false; }
        }

        private static readonly object GdiGate = new();
        private static bool Gdi()
        {
            lock (GdiGate)
            {
                if (_gdiToken != IntPtr.Zero) return true;
                var input = new StartupInput { Version = 1 };
                return GdiplusStartup(out _gdiToken, ref input, IntPtr.Zero) == 0;
            }
        }

        private static readonly Dictionary<string, KitLook?> Sampled = new();

        /// <summary>
        /// A kit's colours read from its picture, for a kit the plugin has no
        /// colours for (FM binds only the home / away kits on the line-up
        /// screen): the shirt is the commonest colour in the middle of the
        /// chest, the trim the commonest clearly different colour on the whole
        /// shirt. Numbers take the trim, else black or white for contrast.
        /// </summary>
        public static KitLook? Sample(long team, int kit)
        {
            var path = PathOf(team, kit);
            return path == null ? null : SampleFile(path, wholeImage: false, source: "image");
        }

        private static KitLook? SampleFile(string path, bool wholeImage, string source)
        {
            lock (Sampled)
            {
                if (Sampled.TryGetValue(path, out var known)) return known;
                KitLook? look = null;
                IntPtr bmp = IntPtr.Zero;
                try
                {
                    if (Gdi() && GdipCreateBitmapFromFile(path, out bmp) == 0)
                    {
                        GdipGetImageWidth(bmp, out var w);
                        GdipGetImageHeight(bmp, out var h);
                        var chest = new Dictionary<int, (long r, long g, long b, int n)>();
                        var all = new Dictionary<int, (long r, long g, long b, int n)>();
                        const int grid = 48;
                        for (var gy = 0; gy < grid; gy++)
                        for (var gx = 0; gx < grid; gx++)
                        {
                            int x = (int)((gx + 0.5) * w / grid), y = (int)((gy + 0.5) * h / grid);
                            if (GdipBitmapGetPixel(bmp, x, y, out var argb) != 0 || (argb >> 24) < 200) continue;
                            int r = (int)((argb >> 16) & 255), g = (int)((argb >> 8) & 255), b = (int)(argb & 255);
                            var key = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
                            Count(all, key, r, g, b);
                            if (wholeImage || (gx > grid * 0.35 && gx < grid * 0.65 && gy > grid * 0.35 && gy < grid * 0.70)) Count(chest, key, r, g, b);
                        }
                        if (chest.Count > 0)
                        {
                            var shirt = Avg(chest.OrderByDescending(e => e.Value.n).First().Value);
                            var trimEntry = all.Where(e => Dist(Avg(e.Value), shirt) > 90).OrderByDescending(e => e.Value.n).FirstOrDefault();
                            var light = Native.R(shirt) * 299 + Native.G(shirt) * 587 + Native.B(shirt) * 114 > 128_000;
                            var trim = trimEntry.Value.n > 0 ? Avg(trimEntry.Value) : light ? Native.Rgb(20, 20, 20) : Native.Rgb(245, 245, 245);
                            look = new KitLook
                            {
                                Shirt = shirt, Trim = trim, Outline = trim, Number = trim, NumberOutline = shirt,
                                ShortsBg = shirt, ShortsFg = trim, SocksBg = shirt, SocksFg = trim, Source = source,
                            };
                        }
                    }
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[images] reading colours from {Path.GetFileName(path)}: {e.Message}"); }
                finally { if (bmp != IntPtr.Zero) GdipDisposeImage(bmp); }
                Sampled[path] = look;
                return look;
            }
        }

        private static void Count(Dictionary<int, (long r, long g, long b, int n)> d, int key, int r, int g, int b)
        {
            d.TryGetValue(key, out var v);
            d[key] = (v.r + r, v.g + g, v.b + b, v.n + 1);
        }

        private static uint Avg((long r, long g, long b, int n) v) => Native.Rgb((int)(v.r / v.n), (int)(v.g / v.n), (int)(v.b / v.n));
        private static int Dist(uint a, uint b) => Math.Abs(Native.R(a) - Native.R(b)) + Math.Abs(Native.G(a) - Native.G(b)) + Math.Abs(Native.B(a) - Native.B(b));

        /// <summary>
        /// An image's pixels, scaled down to at most maxSide a side (box average): (width, height, RGBA rows).
        /// Null when it can't be read. Any thread.
        /// </summary>
        public static (int W, int H, byte[] Rgba)? ReadPixels(string path, int maxSide = 512)
        {
            IntPtr bmp = IntPtr.Zero;
            try
            {
                if (!Gdi() || GdipCreateBitmapFromFile(path, out bmp) != 0) return null;
                GdipGetImageWidth(bmp, out var w0);
                GdipGetImageHeight(bmp, out var h0);
                int w = (int)w0, h = (int)h0;
                if (w <= 0 || h <= 0) return null;
                var rect = new GpRect { X = 0, Y = 0, Width = w, Height = h };
                var data = new BitmapData();
                if (GdipBitmapLockBits(bmp, ref rect, 1 /* read */, 0x26200A /* 32bpp ARGB */, data) != 0) return null;
                var src = new byte[Math.Abs(data.Stride) * h];
                try { Marshal.Copy(data.Scan0, src, 0, src.Length); }
                finally { GdipBitmapUnlockBits(bmp, data); }
                var step = Math.Max(1, (int)Math.Ceiling(Math.Max(w, h) / (double)maxSide));
                int ow = w / step, oh = h / step;
                var dst = new byte[ow * oh * 4];
                for (var y = 0; y < oh; y++)
                for (var x = 0; x < ow; x++)
                {
                    long r = 0, g = 0, b = 0, a = 0;
                    for (var dy = 0; dy < step; dy++)
                    for (var dx = 0; dx < step; dx++)
                    {
                        var i = (y * step + dy) * Math.Abs(data.Stride) + (x * step + dx) * 4; // BGRA in memory
                        b += src[i]; g += src[i + 1]; r += src[i + 2]; a += src[i + 3];
                    }
                    var n = step * step;
                    var o = (y * ow + x) * 4;
                    dst[o] = (byte)(r / n); dst[o + 1] = (byte)(g / n); dst[o + 2] = (byte)(b / n); dst[o + 3] = (byte)(a / n);
                }
                return (ow, oh, dst);
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[images] reading {Path.GetFileName(path)}: {e.Message}"); return null; }
            finally { if (bmp != IntPtr.Zero) GdipDisposeImage(bmp); }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct GpRect { public int X, Y, Width, Height; }

        [StructLayout(LayoutKind.Sequential)]
        private sealed class BitmapData { public uint Width, Height; public int Stride, PixelFormat; public IntPtr Scan0; public UIntPtr Reserved; }

        [DllImport("gdiplus.dll")] private static extern int GdipBitmapLockBits(IntPtr bitmap, ref GpRect rect, uint flags, int format, [In, Out] BitmapData data);
        [DllImport("gdiplus.dll")] private static extern int GdipBitmapUnlockBits(IntPtr bitmap, BitmapData data);

        [DllImport("gdiplus.dll")] private static extern int GdipBitmapGetPixel(IntPtr bitmap, int x, int y, out uint argb);
        [DllImport("gdiplus.dll")] private static extern int GdipDisposeImage(IntPtr image);

        [StructLayout(LayoutKind.Sequential)]
        private struct StartupInput { public uint Version; public IntPtr DebugEventCallback; public int SuppressBackgroundThread, SuppressExternalCodecs; }

        [DllImport("gdiplus.dll")] private static extern int GdiplusStartup(out IntPtr token, ref StartupInput input, IntPtr output);
        [DllImport("gdiplus.dll", CharSet = CharSet.Unicode)] private static extern int GdipCreateBitmapFromFile(string filename, out IntPtr bitmap);
        [DllImport("gdiplus.dll")] private static extern int GdipGetImageWidth(IntPtr image, out uint width);
        [DllImport("gdiplus.dll")] private static extern int GdipGetImageHeight(IntPtr image, out uint height);
        [DllImport("gdiplus.dll")] private static extern int GdipCreateFromHDC(IntPtr hdc, out IntPtr graphics);
        [DllImport("gdiplus.dll")] private static extern int GdipSetInterpolationMode(IntPtr graphics, int mode);
        [DllImport("gdiplus.dll")] private static extern int GdipSetSmoothingMode(IntPtr graphics, int mode);
        [DllImport("gdiplus.dll")] private static extern int GdipDrawImageRectI(IntPtr graphics, IntPtr image, int x, int y, int w, int h);
        [DllImport("gdiplus.dll")] private static extern int GdipDeleteGraphics(IntPtr graphics);
    }
}
