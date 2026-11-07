using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace FMKitPicker
{
    /// <summary>
    /// Step one of the 3D kit preview (a rotating kit in the picker, as in
    /// FIFA / FMKitSwitcher's Boneco3D): which kit meshes FM has in memory
    /// while a match is loaded — the players and the dressing-room shirts —
    /// with their materials, shaders and textures, and a copy of each
    /// readable kit mesh (positions, UVs, normals) as OBJ. FM's own mesh with
    /// a kit's _3d.png (the texture FM paints on the players) is the kit in 3D.
    ///
    /// Read-only. Runs once a session, 25 s after a match starts loading
    /// (the Team News dressing room), and again 120 s in (the players on the
    /// pitch). Output: BepInEx/FMKitPicker/meshes/.
    /// </summary>
    internal static class Probe3D
    {
        private static DateTime _matchSeen = DateTime.MinValue;
        private static int _done;

        public static void Tick()
        {
            if (!ScreenWatch.MatchRunning) { _matchSeen = DateTime.MinValue; return; }
            if (_matchSeen == DateTime.MinValue) _matchSeen = DateTime.Now;
            var age = (DateTime.Now - _matchSeen).TotalSeconds;
            if (_done == 0 && age > 25) { _done = 1; Run("team-news"); }
            else if (_done == 1 && age > 120) { _done = 2; Run("match"); }
        }

        private static void Run(string when)
        {
            var started = DateTime.Now;
            var sb = new StringBuilder();
            sb.AppendLine($"# FM Kit Picker — FM's meshes in memory ({when}), {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            var dir = Directory.CreateDirectory(Path.Combine(Plugin.OutDir, "meshes")).FullName;
            int exported = 0, listed = 0;
            try
            {
                foreach (var typeName in new[] { "UnityEngine.SkinnedMeshRenderer", "UnityEngine.MeshRenderer" })
                {
                    var type = Refl.FindType(typeName);
                    if (type == null) { sb.AppendLine($"# {typeName}: type not found"); continue; }
                    var all = Ui.FindObjects(type);
                    sb.AppendLine($"\n## {typeName}: {all.Count}");
                    foreach (var r in all)
                    {
                        var go = Refl.Get(r, "gameObject");
                        var name = Refl.Get(go, "name") as string ?? "?";
                        var mats = Refl.Items(Refl.Get(r, "sharedMaterials")).Where(m => m != null).ToList();
                        var matText = string.Join("; ", mats.Select(m =>
                        {
                            var shader = Refl.Get(Refl.Get(m, "shader"), "name");
                            var tex = Refl.Get(m, "mainTexture");
                            string texName = "";
                            try { texName = tex == null ? "" : Refl.Get(tex, "name") as string ?? ""; } catch { }
                            return $"{Refl.Get(m, "name")} [{shader}]{(texName.Length > 0 ? " tex " + texName : "")}";
                        }));
                        var mesh = typeName.Contains("Skinned") ? Refl.Get(r, "sharedMesh") : MeshOf(go);
                        var meshName = mesh == null ? "-" : Refl.Get(mesh, "name") as string ?? "?";
                        var verts = mesh == null ? 0 : Convert.ToInt32(Refl.Get(mesh, "vertexCount") ?? 0);
                        var readable = mesh != null && true.Equals(Refl.Get(mesh, "isReadable"));
                        var kitLike = (name + meshName + matText).IndexOf("kit", StringComparison.OrdinalIgnoreCase) >= 0
                                      || (name + meshName).IndexOf("shirt", StringComparison.OrdinalIgnoreCase) >= 0;
                        if (!kitLike) continue;
                        listed++;
                        sb.AppendLine($"  {name} | mesh {meshName} ({verts} verts, readable {readable}) | {matText}");
                        if (readable && verts > 0 && exported < 12)
                        {
                            var file = Path.Combine(dir, $"{Safe(meshName)}_{verts}.obj");
                            if (!File.Exists(file) && Export(mesh!, file)) { exported++; sb.AppendLine($"    → {Path.GetFileName(file)}"); }
                        }
                    }
                }
            }
            catch (Exception e) { sb.AppendLine("# failed: " + (e.InnerException ?? e)); }
            try { File.WriteAllText(Path.Combine(dir, $"meshes-{when}-{DateTime.Now:yyyyMMdd-HHmmss}.txt"), sb.ToString(), Encoding.UTF8); } catch { }
            Plugin.Log.LogInfo($"[3d] {when}: {listed} kit renderer(s), {exported} mesh(es) saved in {(DateTime.Now - started).TotalSeconds:0.0}s → meshes/");
        }

        private static object? MeshOf(object? go)
        {
            var filterType = Refl.FindType("UnityEngine.MeshFilter");
            if (go == null || filterType == null) return null;
            try
            {
                var get = go.GetType().GetMethods().FirstOrDefault(m => m.Name == "GetComponent" && m.IsGenericMethodDefinition && m.GetParameters().Length == 0);
                var filter = get?.MakeGenericMethod(filterType).Invoke(go, null);
                return Refl.Get(filter, "sharedMesh");
            }
            catch { return null; }
        }

        private static string Safe(string s) => new string(s.Select(c => char.IsLetterOrDigit(c) || c == '_' || c == '-' ? c : '_').ToArray());

        /// <summary>The mesh as a Wavefront OBJ: positions, UVs, normals, triangles (submeshes merged).</summary>
        private static bool Export(object mesh, string file)
        {
            try
            {
                var ci = CultureInfo.InvariantCulture;
                var sb = new StringBuilder();
                sb.AppendLine("# exported by FM Kit Picker from FM's memory — UVs match the kit's _3d.png");
                var verts = Refl.Items(Refl.Get(mesh, "vertices")).ToList();
                var uvs = Refl.Items(Refl.Get(mesh, "uv")).ToList();
                var normals = Refl.Items(Refl.Get(mesh, "normals")).ToList();
                var tris = Refl.Items(Refl.Get(mesh, "triangles")).Select(t => Convert.ToInt32(t)).ToList();
                if (verts.Count == 0 || tris.Count == 0) return false;
                foreach (var v in verts) sb.AppendLine(string.Format(ci, "v {0} {1} {2}", F(v, "x"), F(v, "y"), F(v, "z")));
                foreach (var t in uvs) sb.AppendLine(string.Format(ci, "vt {0} {1}", F(t, "x"), F(t, "y")));
                foreach (var n in normals) sb.AppendLine(string.Format(ci, "vn {0} {1} {2}", F(n, "x"), F(n, "y"), F(n, "z")));
                bool hasUv = uvs.Count == verts.Count, hasN = normals.Count == verts.Count;
                for (var i = 0; i + 2 < tris.Count; i += 3)
                {
                    string V(int k) { var x = tris[i + k] + 1; return hasUv && hasN ? $"{x}/{x}/{x}" : hasUv ? $"{x}/{x}" : hasN ? $"{x}//{x}" : $"{x}"; }
                    sb.AppendLine($"f {V(0)} {V(1)} {V(2)}");
                }
                File.WriteAllText(file, sb.ToString());
                return true;
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[3d] exporting {Path.GetFileName(file)}: {(e.InnerException ?? e).Message}"); return false; }
        }

        private static float F(object? v, string f) { try { return Convert.ToSingle(Refl.Get(v, f)); } catch { return 0; } }
    }
}
