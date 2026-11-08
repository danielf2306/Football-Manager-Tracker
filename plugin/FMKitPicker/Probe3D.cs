using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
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
        private static int _attempt;
        private static readonly int[] AttemptAt = { 25, 45, 70, 120 };

        /// <summary>
        /// Up to four tries per match (25 / 45 / 70 / 120 s after it starts
        /// loading): 0.6.9's single try at 25 s came before FM had loaded any
        /// kit, so it found nothing. Stops once the shirt mesh is saved.
        /// </summary>
        public static void Tick()
        {
            if (!ScreenWatch.MatchRunning) { _matchSeen = DateTime.MinValue; _attempt = 0; return; }
            if (_matchSeen == DateTime.MinValue) _matchSeen = DateTime.Now;
            if (_attempt >= AttemptAt.Length || (DateTime.Now - _matchSeen).TotalSeconds < AttemptAt[_attempt]) return;
            var when = $"try{_attempt + 1}";
            _attempt++;
            if (HaveShirt()) { _attempt = AttemptAt.Length; return; }
            Run(when);
        }

        private static bool HaveShirt()
        {
            try
            {
                var dir = Path.Combine(Plugin.OutDir, "meshes");
                return Directory.Exists(dir) && Directory.EnumerateFiles(dir, "Shirt*_LOD0_*.obj").Any();
            }
            catch { return false; }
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
                        // The meshes worth keeping for the preview: the most detailed shirt / shorts / socks.
                        var wanted = meshName.EndsWith("_LOD0") && (meshName.StartsWith("Shirt") || meshName.StartsWith("KitShorts") || meshName.StartsWith("KitSocks"));
                        if (verts > 0 && exported < 12 && (readable || wanted))
                        {
                            var file = Path.Combine(dir, $"{Safe(meshName)}_{verts}.obj");
                            if (!File.Exists(file))
                            {
                                var ok = readable ? Export(mesh!, file) : ExportGpu(mesh!, file, sb);
                                if (ok) { exported++; sb.AppendLine($"    → {Path.GetFileName(file)}{(readable ? "" : " (read from the GPU)")}"); }
                            }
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

        /// <summary>
        /// FM's kit meshes aren't readable (no CPU copy). Their vertex and index
        /// buffers are still on the graphics card: Mesh.GetVertexBuffer /
        /// GetIndexBuffer → GraphicsBuffer.GetData, decoded by the mesh's own
        /// vertex layout (position, normal, UV0 in whatever format FM packed).
        /// </summary>
        private static bool ExportGpu(object mesh, string file, StringBuilder log)
        {
            var disposables = new List<object>();
            try
            {
                var meshType = mesh.GetType();
                var attrs = Refl.Items(meshType.GetMethod("GetVertexAttributes", Type.EmptyTypes)?.Invoke(mesh, null)).Where(a => a != null).ToList();
                var vcount = Convert.ToInt32(Refl.Get(mesh, "vertexCount") ?? 0);
                var layout = attrs.Select(a => (attr: Refl.Get(a, "attribute")?.ToString() ?? "", format: Refl.Get(a, "format")?.ToString() ?? "",
                    dim: Convert.ToInt32(Refl.Get(a, "dimension") ?? 0), stream: Convert.ToInt32(Refl.Get(a, "stream") ?? 0))).ToList();
                log.AppendLine("    layout: " + string.Join(", ", layout.Select(l => $"{l.attr} {l.format}x{l.dim} s{l.stream}")));

                var streams = new Dictionary<int, (byte[] data, int stride)>();
                foreach (var stream in layout.Select(l => l.stream).Distinct())
                {
                    var buf = meshType.GetMethod("GetVertexBuffer", new[] { typeof(int) })?.Invoke(mesh, new object[] { stream });
                    if (buf == null) { log.AppendLine($"    stream {stream}: no buffer"); return false; }
                    disposables.Add(buf);
                    var stride = Convert.ToInt32(Refl.Get(buf, "stride") ?? 0);
                    var count = Convert.ToInt32(Refl.Get(buf, "count") ?? 0);
                    streams[stream] = (Read(buf, stride * count, log), stride);
                }
                var ibuf = meshType.GetMethod("GetIndexBuffer", Type.EmptyTypes)?.Invoke(mesh, null);
                if (ibuf == null) { log.AppendLine("    no index buffer"); return false; }
                disposables.Add(ibuf);
                var istride = Convert.ToInt32(Refl.Get(ibuf, "stride") ?? 2);
                var icount = Convert.ToInt32(Refl.Get(ibuf, "count") ?? 0);
                var ibytes = Read(ibuf, istride * icount, log);

                float[]? Attr(string name, int want)
                {
                    var l = layout.FirstOrDefault(x => x.attr == name);
                    if (l.attr == null || !streams.ContainsKey(l.stream)) return null;
                    var offset = Convert.ToInt32(meshType.GetMethods().First(m => m.Name == "GetVertexAttributeOffset").Invoke(mesh, new[] { Refl.Get(attrs[layout.IndexOf(l)], "attribute") }) ?? 0);
                    var (data, stride) = streams[l.stream];
                    var outp = new float[vcount * want];
                    for (var v = 0; v < vcount; v++)
                        for (var c = 0; c < Math.Min(want, l.dim); c++)
                            outp[v * want + c] = Decode(data, v * stride + offset, c, l.format);
                    return outp;
                }
                var pos = Attr("Position", 3);
                if (pos == null) { log.AppendLine("    no positions"); return false; }
                var uv = Attr("TexCoord0", 2);
                var nrm = Attr("Normal", 3);

                var ci = CultureInfo.InvariantCulture;
                var sb = new StringBuilder();
                sb.AppendLine("# exported by FM Kit Picker from FM's GPU buffers — UVs match the kit's _3d.png");
                for (var v = 0; v < vcount; v++) sb.AppendLine(string.Format(ci, "v {0} {1} {2}", pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]));
                if (uv != null) for (var v = 0; v < vcount; v++) sb.AppendLine(string.Format(ci, "vt {0} {1}", uv[v * 2], uv[v * 2 + 1]));
                if (nrm != null) for (var v = 0; v < vcount; v++) sb.AppendLine(string.Format(ci, "vn {0} {1} {2}", nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]));
                int Index(int i) => istride == 2 ? BitConverter.ToUInt16(ibytes, i * 2) : (int)BitConverter.ToUInt32(ibytes, i * 4);
                var faces = 0;
                for (var i = 0; i + 2 < icount; i += 3)
                {
                    string V(int k) { var x = Index(i + k) + 1; return uv != null && nrm != null ? $"{x}/{x}/{x}" : uv != null ? $"{x}/{x}" : $"{x}"; }
                    sb.AppendLine($"f {V(0)} {V(1)} {V(2)}");
                    faces++;
                }
                File.WriteAllText(file, sb.ToString());
                log.AppendLine($"    GPU read: {vcount} vertices, {faces} triangles, index {istride * 8}-bit");
                return faces > 0;
            }
            catch (Exception e) { log.AppendLine($"    GPU read failed: {(e.InnerException ?? e).Message}"); return false; }
            finally
            {
                foreach (var d in disposables) { try { d.GetType().GetMethod("Dispose", Type.EmptyTypes)?.Invoke(d, null); } catch { } }
            }
        }

        /// <summary>
        /// A GraphicsBuffer's bytes. 0.6.8's GetData(Array) failed in FM27
        /// (its wrapper needs Il2CppSystem.Object.GetType, which FM27 lacks);
        /// the generic GetData&lt;T&gt; overloads take an Il2Cpp byte array directly.
        /// </summary>
        private static byte[] Read(object buffer, int bytes, StringBuilder log)
        {
            var arrType = Ui.T("Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray`1").MakeGenericType(typeof(byte));
            var arr = Activator.CreateInstance(arrType, (long)bytes)!;
            var methods = buffer.GetType().GetMethods().Where(m => m.Name == "GetData").ToList();
            if (!_loggedGetData)
            {
                _loggedGetData = true;
                log.AppendLine("    GetData overloads: " + string.Join("; ", methods.Select(m =>
                    (m.IsGenericMethodDefinition ? "<T>" : "") + "(" + string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name)) + ")")));
            }
            // 0.6.10: FM27 has only GetData(Array) and GetData(Array, int, int, int), and both
            // wrappers fail. Call the game's own GetData(System.Array) straight through IL2CPP.
            try { return ReadNative(buffer, arr, bytes, log); }
            catch (Exception e) { log.AppendLine("    native GetData: " + (e.InnerException ?? e).Message); }
            Exception? last = null;
            foreach (var m in methods.OrderBy(m => m.IsGenericMethodDefinition ? 0 : 1).ThenBy(m => m.GetParameters().Length))
            {
                try
                {
                    var call = m.IsGenericMethodDefinition ? m.MakeGenericMethod(typeof(byte)) : m;
                    var ps = call.GetParameters();
                    object?[] args;
                    if (ps.Length == 1 && ps[0].ParameterType.IsInstanceOfType(arr)) args = new[] { arr };
                    else if (ps.Length == 4 && ps[0].ParameterType.IsInstanceOfType(arr)) args = new object?[] { arr, 0, 0, bytes };
                    else continue;
                    call.Invoke(buffer, args);
                    var result = new byte[bytes];
                    var items = Refl.Items(arr).ToList();
                    for (var i = 0; i < bytes && i < items.Count; i++) result[i] = Convert.ToByte(items[i]);
                    return result;
                }
                catch (Exception e) { last = e.InnerException ?? e; }
            }
            throw new InvalidOperationException("no GetData overload worked" + (last == null ? "" : ": " + last.Message));
        }

        private static bool _loggedGetData, _loggedNative;

        /// <summary>
        /// GraphicsBuffer.GetData(System.Array) invoked through il2cpp_runtime_invoke on
        /// the game's own method (the non-generic one taking one System.Array), then the
        /// Il2Cpp byte array's data copied out (it starts after the 4-pointer array header).
        /// </summary>
        private static unsafe byte[] ReadNative(object buffer, object il2cppArray, int bytes, StringBuilder log)
        {
            if (Refl.Get(buffer, "Pointer") is not IntPtr bufPtr || bufPtr == IntPtr.Zero) throw new InvalidOperationException("no buffer pointer");
            if (Refl.Get(il2cppArray, "Pointer") is not IntPtr arrPtr || arrPtr == IntPtr.Zero) throw new InvalidOperationException("no array pointer");
            IntPtr method = IntPtr.Zero;
            for (var cls = Il2CppInterop.Runtime.IL2CPP.il2cpp_object_get_class(bufPtr); cls != IntPtr.Zero && method == IntPtr.Zero;
                 cls = Il2CppInterop.Runtime.IL2CPP.il2cpp_class_get_parent(cls))
            {
                var iter = IntPtr.Zero;
                IntPtr m;
                while ((m = Il2CppInterop.Runtime.IL2CPP.il2cpp_class_get_methods(cls, ref iter)) != IntPtr.Zero)
                {
                    if (Marshal.PtrToStringAnsi(Il2CppInterop.Runtime.IL2CPP.il2cpp_method_get_name(m)) != "GetData") continue;
                    if (Il2CppInterop.Runtime.IL2CPP.il2cpp_method_get_param_count(m) != 1) continue;
                    if (Il2CppInterop.Runtime.IL2CPP.il2cpp_method_is_generic(m)) continue;
                    var paramType = Marshal.PtrToStringAnsi(Il2CppInterop.Runtime.IL2CPP.il2cpp_type_get_name(Il2CppInterop.Runtime.IL2CPP.il2cpp_method_get_param(m, 0)));
                    if (!_loggedNative) { _loggedNative = true; log.AppendLine($"    native GetData({paramType})"); }
                    if (paramType == "System.Array") { method = m; break; }
                }
            }
            if (method == IntPtr.Zero) throw new InvalidOperationException("GetData(System.Array) not found natively");
            var args = stackalloc IntPtr[1];
            args[0] = arrPtr;
            var exc = IntPtr.Zero;
            Il2CppInterop.Runtime.IL2CPP.il2cpp_runtime_invoke(method, bufPtr, (void**)args, ref exc);
            if (exc != IntPtr.Zero) Il2CppInterop.Runtime.Il2CppException.RaiseExceptionIfNecessary(exc);
            var result = new byte[bytes];
            Marshal.Copy(arrPtr + 4 * IntPtr.Size, result, 0, bytes);
            return result;
        }

        /// <summary>One component of a vertex attribute in Unity's VertexAttributeFormat.</summary>
        private static float Decode(byte[] d, int at, int c, string format)
        {
            switch (format)
            {
                case "Float32": return BitConverter.ToSingle(d, at + c * 4);
                case "Float16": return (float)BitConverter.ToHalf(d, at + c * 2);
                case "UNorm8": return d[at + c] / 255f;
                case "SNorm8": return Math.Max(-1f, (sbyte)d[at + c] / 127f);
                case "UNorm16": return BitConverter.ToUInt16(d, at + c * 2) / 65535f;
                case "SNorm16": return Math.Max(-1f, BitConverter.ToInt16(d, at + c * 2) / 32767f);
                case "UInt8": return d[at + c];
                case "SInt8": return (sbyte)d[at + c];
                case "UInt16": return BitConverter.ToUInt16(d, at + c * 2);
                case "SInt16": return BitConverter.ToInt16(d, at + c * 2);
                case "UInt32": return BitConverter.ToUInt32(d, at + c * 4);
                case "SInt32": return BitConverter.ToInt32(d, at + c * 4);
                default: return 0;
            }
        }

        private static float F(object? v, string f) { try { return Convert.ToSingle(Refl.Get(v, f)); } catch { return 0; } }
    }
}
