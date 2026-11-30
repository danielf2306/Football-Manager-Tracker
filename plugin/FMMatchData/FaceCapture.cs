using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using FMTrackerBridge;

namespace FMMatchData
{
    /// <summary>
    /// A player's picture straight from FM (0.22.0). The Tracker drew faces from picture files only
    /// (facepacks, FaceDrop) — a player whose photo FM itself carries had none, though FM was
    /// showing it right behind the window. FM names a portrait's texture after the person
    /// ("person_&lt;FM id&gt;"; its placeholder is "person_default"), so while FM has one loaded —
    /// his profile is open, his row is on the squad list — it is copied once to
    /// Documents\FM Match Data\faces\&lt;id&gt;.png and used from then on, FM open or not.
    /// Only for players without a picture file. Everything here is best effort: a failure is logged
    /// once and the game is left alone. What FM had loaded is logged when nothing fits, so a naming
    /// difference can be read off the log.
    /// </summary>
    internal static class FaceCapture
    {
        internal static bool Enabled;
        private const int MaxTries = 4;
        private static readonly Dictionary<long, int> Tries = new();
        private static readonly Regex IdInName = new(@"(?<!\d)(\d{4,10})(?!\d)", RegexOptions.Compiled);
        private static DateTime _next = DateTime.MinValue;
        private static bool _failedLogged, _namesLogged;

        internal static string Folder => Path.Combine(Data.Folder, "faces");

        /// <summary>Tries to keep FM's own picture of each of these players (FM person ids). Main thread only.</summary>
        /// <param name="always">His own profile is open — look every time, not only the first few.</param>
        internal static void Capture(IEnumerable<long> ids, bool always = false)
        {
            if (!Enabled) return;
            // Never while a match runs: Resources.FindObjectsOfTypeAll walks every texture FM
            // holds (0.24.7 — and the whole copy is off unless switched on).
            if (HeadToHead.MatchRunning) return;
            try
            {
                var now = DateTime.UtcNow;
                if (now < _next) return;
                var wanted = new HashSet<long>(ids.Where(id => id > 0 && (always || Tries.GetValueOrDefault(id) < MaxTries) && Data.Images.Face(id) == null));
                if (wanted.Count == 0) return;
                _next = now.AddSeconds(2);
                foreach (var id in wanted) Tries[id] = Tries.GetValueOrDefault(id) + 1;

                var t2d = GameUi.T("UnityEngine.Texture2D");
                var seen = new List<string>();
                var saved = new List<long>();
                foreach (var tex in Loaded(t2d))
                {
                    var name = Refl.Get(tex, "name") as string ?? "";
                    if (name.Length == 0 || name.IndexOf("default", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                    var isPerson = name.StartsWith("person", StringComparison.OrdinalIgnoreCase);
                    if (isPerson && seen.Count < 12) seen.Add(name);
                    var m = IdInName.Matches(name);
                    if (m.Count == 0 || !long.TryParse(m[m.Count - 1].Value, out var id) || !wanted.Contains(id)) continue;
                    // A bare number is anything; a portrait says "person" (or "face" / "portrait").
                    if (!isPerson && name.IndexOf("face", StringComparison.OrdinalIgnoreCase) < 0 && name.IndexOf("portrait", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    int w = Refl.Int(tex, "width"), h = Refl.Int(tex, "height");
                    if (w < 16 || h < 16) continue;   // a 4×4 stand-in, not a photo
                    var file = Path.Combine(Folder, id + ".png");
                    Directory.CreateDirectory(Folder);
                    File.WriteAllBytes(file, Png(tex, t2d, w, h));
                    Data.Images.ForgetFace(id);
                    wanted.Remove(id);
                    saved.Add(id);
                    Plugin.Log.LogInfo($"Pictures: kept FM's own picture of player {id} (\"{name}\", {w}×{h}) → faces\\{id}.png");
                }
                if (saved.Count > 0) TrackerWindow.Redraw();
                if (wanted.Count > 0 && !_namesLogged && wanted.Any(id => Tries[id] >= MaxTries))
                {
                    _namesLogged = true;
                    Plugin.Log.LogInfo($"Pictures: FM had no picture loaded for player(s) {string.Join(", ", wanted.Take(5))}. Portrait textures it did have: {(seen.Count > 0 ? string.Join(", ", seen) : "none named \"person…\"")}");
                }
            }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogWarning("Pictures: FM's own picture couldn't be copied (game unaffected): " + (e.InnerException ?? e).Message); }
            }
        }

        /// <summary>Every Texture2D FM has in memory (Resources.FindObjectsOfTypeAll — assets too, not only the scene's).</summary>
        private static IEnumerable<object> Loaded(Type t2d)
        {
            var from = Refl.FindType("Il2CppInterop.Runtime.Il2CppType")?.GetMethod("From", new[] { typeof(Type) });
            var resources = GameUi.T("UnityEngine.Resources");
            if (from == null) yield break;
            var il2cppType = from.Invoke(null, new object[] { t2d })!;
            var find = resources.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => m.Name == "FindObjectsOfTypeAll" && !m.IsGenericMethod && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType == il2cppType.GetType());
            if (find == null) yield break;
            foreach (var o in Refl.Items(find.Invoke(null, new object[] { il2cppType })))
                if (o != null && Refl.Get(o, "Pointer") is IntPtr ptr && ptr != IntPtr.Zero)
                    yield return Activator.CreateInstance(t2d, ptr)!;
        }

        /// <summary>
        /// The texture as PNG bytes. FM's textures aren't readable from script, so it is drawn into a
        /// temporary render target and read back from there.
        /// </summary>
        private static byte[] Png(object tex, Type t2d, int w, int h)
        {
            var rtType = GameUi.T("UnityEngine.RenderTexture");
            var texture = GameUi.T("UnityEngine.Texture");
            var active = rtType.GetProperty("active", BindingFlags.Public | BindingFlags.Static)!;
            var rt = rtType.GetMethod("GetTemporary", new[] { typeof(int), typeof(int), typeof(int) })!.Invoke(null, new object[] { w, h, 0 })!;
            var before = active.GetValue(null);
            object? copy = null;
            try
            {
                GameUi.T("UnityEngine.Graphics").GetMethod("Blit", new[] { texture, rtType })!.Invoke(null, new[] { tex, rt });
                active.SetValue(null, rt);
                copy = Activator.CreateInstance(t2d, w, h)!;
                var rect = Activator.CreateInstance(GameUi.T("UnityEngine.Rect"), 0f, 0f, (float)w, (float)h)!;
                t2d.GetMethod("ReadPixels", new[] { rect.GetType(), typeof(int), typeof(int) })!.Invoke(copy, new[] { rect, 0, 0 });
                t2d.GetMethod("Apply", Type.EmptyTypes)!.Invoke(copy, null);
                var encode = GameUi.T("UnityEngine.ImageConversion").GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .First(m => m.Name == "EncodeToPNG" && m.GetParameters().Length == 1);
                var encoded = encode.Invoke(null, new[] { copy }) ?? throw new InvalidOperationException("EncodeToPNG gave nothing");
                if (encoded is byte[] plain) return plain;
                if (encoded is IEnumerable<byte> bytes) return bytes.ToArray();
                return Refl.Items(encoded).Select(b => Convert.ToByte(b)).ToArray();
            }
            finally
            {
                active.SetValue(null, before);
                rtType.GetMethod("ReleaseTemporary", new[] { rtType })!.Invoke(null, new[] { rt });
                if (copy != null) { try { GameUi.T("UnityEngine.Object").GetMethod("Destroy", new[] { GameUi.T("UnityEngine.Object") })!.Invoke(null, new[] { copy }); } catch { } }
            }
        }
    }
}
