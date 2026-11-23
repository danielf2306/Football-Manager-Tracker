using System;
using System.Reflection;
using HarmonyLib;

namespace FMStadiumCamera
{
    /// <summary>
    /// FM27 Heb Stadiums' premium crowd went missing from the second match of a session on
    /// (Sammy Ofer after Netanya: 17,952 fans built, then "[premium] draw: ArgumentNullException"
    /// and nothing drawn — the game's own crowd is hidden in its stadiums, so the stands stayed
    /// empty). Its draw buckets (PremiumCrowd.GetBucket, kept for the session) remember the fan
    /// mesh they were made with; Unity unloads unreferenced meshes between matches, the plugin
    /// makes new ones, but an old bucket keeps pointing at the destroyed one and
    /// Graphics.DrawMeshInstanced refuses it. Its clothes textures (LoadPng, loaded once a
    /// session) can be unloaded the same way.
    ///
    /// Patched from outside, the stadium plugin's DLL untouched: a bucket always draws the mesh
    /// it was just asked for, and the crowd's meshes and textures are kept loaded
    /// (HideFlags.DontUnloadUnusedAsset).
    /// </summary>
    internal static class CrowdFix
    {
        private static FieldInfo? _mesh, _next;
        private static PropertyInfo? _hideFlags;
        private static object? _dontUnload;
        private static int _repaired;

        public static void Install(Harmony harmony)
        {
            var crowd = Clip.FindType("FM27HebStadiums.PremiumCrowd");
            if (crowd == null) { Plugin.Log.LogInfo("[crowd-fix] FM27 Heb Stadiums' premium crowd not found — nothing to fix"); return; }
            var bucket = crowd.GetNestedType("Bucket", BindingFlags.NonPublic | BindingFlags.Public);
            _mesh = bucket?.GetField("mesh");
            _next = bucket?.GetField("next");
            var patched = 0;
            patched += Patch(harmony, crowd, "GetBucket", nameof(AfterGetBucket));
            patched += Patch(harmony, crowd, "MakeMesh", nameof(KeepLoaded));
            patched += Patch(harmony, crowd, "LoadPng", nameof(KeepLoaded));
            Plugin.Log.LogInfo($"[crowd-fix] premium crowd fix hooked ({patched}/3)");
        }

        private static int Patch(Harmony h, Type t, string method, string hook)
        {
            var m = AccessTools.Method(t, method);
            if (m == null) { Plugin.Log.LogWarning($"[crowd-fix] PremiumCrowd.{method} not found"); return 0; }
            try
            {
                h.Patch(m, postfix: new HarmonyMethod(typeof(CrowdFix).GetMethod(hook, BindingFlags.Static | BindingFlags.NonPublic)));
                return 1;
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[crowd-fix] could not hook PremiumCrowd.{method}: {e.Message}"); return 0; }
        }

        /// <summary>The bucket (and its overflow chain) draws the mesh it was just asked for, not one from an earlier match.</summary>
        private static void AfterGetBucket(object __result, object mesh)
        {
            if (__result == null || mesh == null || _mesh == null) return;
            try
            {
                for (var b = __result; b != null; b = _next?.GetValue(b))
                {
                    if (ReferenceEquals(_mesh.GetValue(b), mesh)) continue;
                    _mesh.SetValue(b, mesh);
                    if (++_repaired == 1) Plugin.Log.LogInfo("[crowd-fix] a crowd bucket still held a mesh from an earlier match — now drawing the current one");
                }
            }
            catch { }
        }

        /// <summary>The crowd's meshes and textures stay loaded from one match to the next.</summary>
        private static void KeepLoaded(object __result)
        {
            if (__result == null) return;
            try
            {
                if (_hideFlags == null)
                {
                    var unityObject = Clip.FindType("UnityEngine.Object");
                    _hideFlags = unityObject?.GetProperty("hideFlags");
                    var flags = Clip.FindType("UnityEngine.HideFlags");
                    _dontUnload = flags == null ? null : Enum.ToObject(flags, 32);
                }
                if (_hideFlags != null && _dontUnload != null) _hideFlags.SetValue(__result, _dontUnload);
            }
            catch { }
        }
    }
}
