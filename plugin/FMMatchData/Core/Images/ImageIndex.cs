using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace FMMatchData.Core.Images
{
    /// <summary>
    /// The pictures already on the PC, in FM's graphics folder (Documents\Sports Interactive\
    /// Football Manager 27\graphics): club crests and competition logos from the logo packs
    /// (folders with "logo" in the name — FMKitPicker's rule), player faces from the facepacks.
    /// Built once, in the background; lookups are cheap.
    ///
    ///  • Crests / logos by FM id (&lt;id&gt;.png, or a config.xml record
    ///    &lt;record from="…" to="graphics/pictures/club/&lt;id&gt;/logo"/&gt;) and by club name
    ///    (a file named after the club, or a record's "from" name) — the history keeps opponents
    ///    by name, so the name is what finds most crests.
    ///  • Faces by FM person id: &lt;id&gt;.png, face_&lt;id&gt;, a club pack's mhfc_face_&lt;id&gt;
    ///    (the app's facepackFileId rule), or a record to graphics/pictures/person/&lt;id&gt;/portrait.
    ///    A facepack can hold 300k files, so only its folders are kept and a face is looked up
    ///    with File.Exists (then cached).
    /// </summary>
    public sealed class ImageIndex
    {
        public readonly Dictionary<long, string> Crests = new();
        public readonly Dictionary<string, string> CrestsByName = new();
        public readonly Dictionary<string, long> ClubIds = new();
        public readonly Dictionary<long, string> CompLogos = new();
        public readonly Dictionary<string, string> CompLogosByName = new();
        public readonly Dictionary<long, string> MappedFaces = new();
        /// <summary>Facepack folders and the file-name prefix their faces carry ("" or "mhfc_face_").</summary>
        public readonly List<(string Dir, string Prefix)> FaceFolders = new();
        private readonly Dictionary<long, string?> _faceCache = new();
        /// <summary>
        /// Pictures the user dropped on players with the FaceDrop mod — the "facedrop" folder beside
        /// "graphics" — by FM person id. They win over a facepack: they are the user's own choice,
        /// and the only picture a player missing from the packs has.
        /// </summary>
        public readonly Dictionary<long, string> DroppedFaces = new();

        /// <summary>
        /// Where FM's own pictures are kept once copied (FaceCapture): &lt;id&gt;.png — looked at after
        /// FaceDrop and before the packs' loose files, and on every index (it isn't part of one).
        /// </summary>
        public static string? CapturedFolder;

        /// <summary>A picture was just written for this player: look for it again.</summary>
        public void ForgetFace(long id) { lock (_gate) _faceCache.Remove(id); }

        private static readonly Regex DroppedId = new(@"(?<!\d)(\d{4,10})(?!\d)", RegexOptions.Compiled);

        /// <summary>Indexes a FaceDrop folder: any png / jpg whose name carries a person id (the last number in it).</summary>
        public static void IndexDropped(ImageIndex ix, string folder)
        {
            if (!Directory.Exists(folder)) return;
            foreach (var f in SafeFiles(folder, "*.*"))
            {
                var ext = Path.GetExtension(f).ToLowerInvariant();
                if (ext != ".png" && ext != ".jpg" && ext != ".jpeg") continue;
                var ids = DroppedId.Matches(Path.GetFileNameWithoutExtension(f));
                if (ids.Count == 0 || !long.TryParse(ids[ids.Count - 1].Value, out var id) || id <= 0) continue;
                ix.DroppedFaces[id] = f;
            }
        }
        private readonly object _gate = new();
        public string Folder = "";

        private static readonly Regex Record = new(
            @"<record\s+from=""(?<from>[^""]+)""\s+to=""graphics/pictures/(?<what>club|team|comp|competition|person)/(?<id>\d+)/(?<kind>[a-z]+)[^""]*""",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The app's facepackFileId: the FM person id a face's file name carries, or null.</summary>
        public static long? FaceFileId(string fileName)
        {
            var stem = Regex.Replace(Path.GetFileNameWithoutExtension(fileName), @"\s*\(\d+\)$", "").Trim();
            var m = Regex.Match(stem, @"^(\d+)$");
            if (!m.Success) m = Regex.Match(stem, @"(?:^|[_\-\s])(?:face|player)[_\-](\d+)$", RegexOptions.IgnoreCase);
            return m.Success && long.TryParse(m.Groups[1].Value, out var id) && id > 0 ? id : null;
        }

        private static bool IsPng(string f) => f.EndsWith(".png", StringComparison.OrdinalIgnoreCase);

        /// <summary>Normal / large wins over small / tiny when a pack has several sizes.</summary>
        private static int SizeRank(string path)
        {
            var lower = path.ToLowerInvariant();
            return lower.Contains("normal") ? 3 : lower.Contains("large") || lower.Contains("big") ? 2 : lower.Contains("small") || lower.Contains("tiny") ? 0 : 1;
        }

        private static void Keep<TKey>(Dictionary<TKey, string> into, Dictionary<TKey, int> ranks, TKey key, string path, int rank) where TKey : notnull
        {
            if (ranks.TryGetValue(key, out var had) && had >= rank) return;
            into[key] = path;
            ranks[key] = rank;
        }

        public static ImageIndex Build(string graphics)
        {
            var ix = new ImageIndex { Folder = graphics };
            try { if (Path.GetDirectoryName(graphics.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)) is { } parent) IndexDropped(ix, Path.Combine(parent, "facedrop")); } catch { }
            if (!Directory.Exists(graphics)) return ix;
            var crestRank = new Dictionary<long, int>();
            var crestNameRank = new Dictionary<string, int>();
            var compRank = new Dictionary<long, int>();
            var compNameRank = new Dictionary<string, int>();
            foreach (var pack in Directory.EnumerateDirectories(graphics))
            {
                var packName = Path.GetFileName(pack);
                if (packName.IndexOf("logo", StringComparison.OrdinalIgnoreCase) >= 0) IndexLogos(ix, pack, crestRank, crestNameRank, compRank, compNameRank);
                else if (!Regex.IsMatch(packName, "kit|iconface|stadium|background|skin", RegexOptions.IgnoreCase)) IndexFaces(ix, pack);
            }
            return ix;
        }

        private static void IndexLogos(ImageIndex ix, string pack, Dictionary<long, int> crestRank, Dictionary<string, int> crestNameRank,
            Dictionary<long, int> compRank, Dictionary<string, int> compNameRank)
        {
            foreach (var f in SafeFiles(pack, "*.png"))
            {
                var rel = f.Substring(pack.Length).ToLowerInvariant();
                if (rel.Contains("nation") || rel.Contains("flag")) continue;
                var comp = rel.Contains("comp");
                var stem = Path.GetFileNameWithoutExtension(f);
                if (long.TryParse(stem, out var id))
                {
                    if (comp) Keep(ix.CompLogos, compRank, id, f, SizeRank(f));
                    else Keep(ix.Crests, crestRank, id, f, SizeRank(f));
                }
                else
                {
                    var key = ClubKey.Of(stem);
                    if (key.Length == 0) continue;
                    if (comp) Keep(ix.CompLogosByName, compNameRank, key, f, SizeRank(f));
                    else Keep(ix.CrestsByName, crestNameRank, key, f, SizeRank(f));
                }
            }
            foreach (var cfg in SafeFiles(pack, "config.xml"))
            {
                string xml;
                try { xml = File.ReadAllText(cfg); } catch { continue; }
                var dir = Path.GetDirectoryName(cfg)!;
                foreach (Match m in Record.Matches(xml))
                {
                    if (!long.TryParse(m.Groups["id"].Value, out var id)) continue;
                    var what = m.Groups["what"].Value.ToLowerInvariant();
                    if (what == "person") continue;
                    var from = m.Groups["from"].Value.Replace('/', Path.DirectorySeparatorChar);
                    var file = Path.Combine(dir, IsPng(from) ? from : from + ".png");
                    var rank = m.Groups["kind"].Value.Equals("logo", StringComparison.OrdinalIgnoreCase) ? 4 : 1;
                    var comp = what.StartsWith("comp");
                    // A record's "from" is often the club's own name ("Maccabi Haifa") — that's how a name finds its id.
                    var nameKey = ClubKey.Of(Path.GetFileNameWithoutExtension(from));
                    if (!comp && nameKey.Length > 0 && !long.TryParse(Path.GetFileNameWithoutExtension(from), out _)) ix.ClubIds.TryAdd(nameKey, id);
                    if (!File.Exists(file)) continue;
                    if (comp)
                    {
                        Keep(ix.CompLogos, compRank, id, file, rank);
                        if (nameKey.Length > 0) Keep(ix.CompLogosByName, compNameRank, nameKey, file, rank);
                    }
                    else
                    {
                        Keep(ix.Crests, crestRank, id, file, rank);
                        if (nameKey.Length > 0) Keep(ix.CrestsByName, crestNameRank, nameKey, file, rank);
                    }
                }
            }
        }

        private static void IndexFaces(ImageIndex ix, string pack)
        {
            foreach (var dir in new[] { pack }.Concat(SafeDirs(pack)))
            {
                // A sample of the folder's pictures tells whether it holds faces, and their name prefix.
                string? prefix = null;
                foreach (var f in SafeFiles(dir, "*.png", top: true).Take(25))
                {
                    if (FaceFileId(f) is not long id) continue;
                    var stem = Path.GetFileNameWithoutExtension(f);
                    prefix = stem.Substring(0, stem.Length - id.ToString().Length);
                    break;
                }
                if (prefix != null) ix.FaceFolders.Add((dir, prefix));
                foreach (var cfg in SafeFiles(dir, "config.xml", top: true))
                {
                    string xml;
                    try { xml = File.ReadAllText(cfg); } catch { continue; }
                    foreach (Match m in Record.Matches(xml))
                    {
                        if (!m.Groups["what"].Value.Equals("person", StringComparison.OrdinalIgnoreCase)) continue;
                        if (!m.Groups["kind"].Value.Equals("portrait", StringComparison.OrdinalIgnoreCase)) continue;
                        if (!long.TryParse(m.Groups["id"].Value, out var id)) continue;
                        var from = m.Groups["from"].Value.Replace('/', Path.DirectorySeparatorChar);
                        ix.MappedFaces.TryAdd(id, Path.Combine(dir, IsPng(from) ? from : from + ".png"));
                    }
                }
            }
        }

        private static IEnumerable<string> SafeFiles(string dir, string pattern, bool top = false)
        {
            try { return Directory.EnumerateFiles(dir, pattern, top ? SearchOption.TopDirectoryOnly : SearchOption.AllDirectories); }
            catch { return Array.Empty<string>(); }
        }

        private static IEnumerable<string> SafeDirs(string dir)
        {
            try { return Directory.EnumerateDirectories(dir, "*", SearchOption.AllDirectories); }
            catch { return Array.Empty<string>(); }
        }

        /// <summary>A club's crest: by its FM id when known, else by name; null when no pack has it.</summary>
        public string? Crest(string? club, long? id = null)
        {
            if (id is long i && Crests.TryGetValue(i, out var p)) return p;
            var key = ClubKey.Of(club);
            if (key.Length == 0) return null;
            if (CrestsByName.TryGetValue(key, out p)) return p;
            return ClubIds.TryGetValue(key, out var known) && Crests.TryGetValue(known, out p) ? p : null;
        }

        /// <summary>A competition's logo, by FM id or by name.</summary>
        public string? CompLogo(string? competition, long? id = null)
        {
            if (id is long i && CompLogos.TryGetValue(i, out var p)) return p;
            var key = ClubKey.Of(competition);
            return key.Length > 0 && CompLogosByName.TryGetValue(key, out p) ? p : null;
        }

        /// <summary>A player's face from the facepacks, by FM person id.</summary>
        public string? Face(long? fmId)
        {
            if (fmId is not long id || id <= 0) return null;
            lock (_gate)
            {
                if (_faceCache.TryGetValue(id, out var cached)) return cached;
                string? found = DroppedFaces.TryGetValue(id, out var dropped) && File.Exists(dropped) ? dropped : null;
                if (found == null && CapturedFolder != null && Path.Combine(CapturedFolder, id + ".png") is { } kept && File.Exists(kept)) found = kept;
                found ??= MappedFaces.TryGetValue(id, out var mapped) && File.Exists(mapped) ? mapped : null;
                if (found == null)
                    foreach (var (dir, prefix) in FaceFolders)
                    {
                        var f = Path.Combine(dir, prefix + id + ".png");
                        if (File.Exists(f)) { found = f; break; }
                    }
                _faceCache[id] = found;
                return found;
            }
        }
    }
}
