using System;
using System.Linq;
using System.Reflection;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;

namespace FMStadiumCamera
{
    public static class PluginInfo
    {
        public const string Guid = "com.fmstats.stadiumcamera";
        public const string Name = "FM Stadium Camera";
        public const string Version = "0.2.0";
    }

    /// <summary>
    /// A custom stadium model (FM27 Heb Stadiums: one mesh for the whole ground) can stand
    /// between FM's high cameras and the pitch — the Tactical camera at Ramat Gan sat inside
    /// the near stand's roof, the truss and roof sheet filling the screen. FM places its
    /// cameras for its own, smaller stadium.
    ///
    /// Fix: the camera's near clip plane. Each frame, after Cinemachine has placed the camera
    /// (it rewrites the lens every frame), when the camera is high and outside the pitch, the
    /// near plane moves out to just short of the pitch: nothing between the camera and the
    /// pitch is drawn — the near stand's roof, its seats — while the pitch, the players
    /// (with room for the ball in the air) and the far stands stay. A camera low or over
    /// the pitch (tunnel, close-ups, replays) is left as FM sets it.
    ///
    /// The pitch is FM's own: StadiumAPI.FieldBounds. Read-only otherwise; nothing in the
    /// stadium or the stadium plugin changes.
    /// </summary>
    [BepInPlugin(PluginInfo.Guid, PluginInfo.Name, PluginInfo.Version)]
    [BepInDependency("il.heb.fm27.stadiums", BepInDependency.DependencyFlags.SoftDependency)]
    public class Plugin : BasePlugin
    {
        internal static new ManualLogSource Log = null!;
        internal static ConfigEntry<bool> Enabled = null!;
        internal static ConfigEntry<float> MinHeight = null!;
        internal static ConfigEntry<float> MinOutside = null!;
        internal static ConfigEntry<float> HeadRoom = null!;
        internal static ConfigEntry<float> Margin = null!;
        internal static ConfigEntry<float> MaxNear = null!;
        internal static ConfigEntry<bool> CrowdFixEnabled = null!;

        public override void Load()
        {
            Log = base.Log;
            Enabled = Config.Bind("Camera", "Enabled", true,
                "Don't draw what stands between a high camera and the pitch (the near stand's roof of a custom stadium).");
            MinHeight = Config.Bind("Camera", "MinHeightAbovePitch", 12f,
                "Only a camera at least this many metres above the pitch is changed (the Tactical / high cameras; not the tunnel or pitch-side ones).");
            MinOutside = Config.Bind("Camera", "MinDistanceOutsidePitch", 5f,
                "Only a camera at least this many metres outside the touchlines / goal lines (seen from above) is changed.");
            HeadRoom = Config.Bind("Camera", "HeadRoom", 8f,
                "Metres above the pitch kept in view near the touchline (the ball in the air, a header).");
            Margin = Config.Bind("Camera", "Margin", 3f,
                "Metres short of the pitch the near plane stops.");
            MaxNear = Config.Bind("Camera", "MaxNear", 120f,
                "The near plane never goes further than this.");

            CrowdFixEnabled = Config.Bind("CrowdFix", "Enabled", true,
                "Fix FM27 Heb Stadiums' premium crowd vanishing from the second match of a session (stale fan meshes in its draw buckets).");

            var harmony = new Harmony(PluginInfo.Guid);
            if (CrowdFixEnabled.Value) CrowdFix.Install(harmony);
            if (!Enabled.Value) { Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version}: camera clipping disabled in config"); return; }
            Clip.Install(harmony);
            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded");
        }
    }

    internal static class Clip
    {
        private static object? _stadium;
        private static bool _failed, _loggedMatch;
        private static float _fmNear = -1, _setNear = -1;
        private static object? _camera;
        private static DateTime _lastLog = DateTime.MinValue;

        public static void Install(Harmony harmony)
        {
            // The stadium of the match being played: its FieldBounds is the pitch.
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:OnStadiumBuild", nameof(OnStadium));
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:OnMatchStart", nameof(OnStadium));
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:Shutdown", nameof(OnShutdown));
            // Every frame, after Cinemachine has placed the camera and set its lens (Cinemachine 3
            // or 2), with FM's adboard tick as a fallback.
            var tick = 0;
            foreach (var target in new[]
                     {
                         "Unity.Cinemachine.CinemachineBrain:LateUpdate", "Unity.Cinemachine.CinemachineBrain:ManualUpdate",
                         "Cinemachine.CinemachineBrain:LateUpdate", "Cinemachine.CinemachineBrain:ManualUpdate",
                         "FM.Graphics.StadiumBuilder.AdboardsGenerator:Update", "FM.Match.Stadium.AdboardsGenerator:Update",
                     })
                if (Patch(harmony, target, nameof(Tick))) tick++;
            Plugin.Log.LogInfo($"[camera] per-frame hooks: {tick}");
        }

        private static bool Patch(Harmony h, string target, string hook)
        {
            var i = target.LastIndexOf(':');
            var type = FindType(target.Substring(0, i));
            var m = type == null ? null : AccessTools.Method(type, target.Substring(i + 1));
            if (m == null) return false;
            try
            {
                h.Patch(m, postfix: new HarmonyMethod(typeof(Clip).GetMethod(hook, BindingFlags.Static | BindingFlags.NonPublic)));
                Plugin.Log.LogInfo("[camera] hooked " + target);
                return true;
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[camera] could not hook {target}: {e.Message}"); return false; }
        }

        private static void OnStadium(object __instance) { _stadium = __instance; _loggedMatch = false; }

        private static void OnShutdown()
        {
            Restore();
            _stadium = null;
        }

        private static void Tick()
        {
            if (_failed || _stadium == null) return;
            try
            {
                var cam = MainCamera();
                if (cam == null) return;
                if (!ReferenceEquals(cam, _camera) && !SamePointer(cam, _camera)) { _camera = cam; _fmNear = -1; _setNear = -1; }
                var near = Convert.ToSingle(Get(cam, "nearClipPlane") ?? 0.3f);
                // Whatever isn't our own value is FM's (Cinemachine sets it each frame).
                if (_setNear < 0 || Math.Abs(near - _setNear) > 0.01f) _fmNear = near;

                var bounds = Get(_stadium, "FieldBounds");
                var centre = Get(bounds, "center");
                var extents = Get(bounds, "extents");
                var pos = Get(Get(cam, "transform"), "position");
                if (centre == null || extents == null || pos == null) return;
                float cx = F(centre, "x"), cy = F(centre, "y"), cz = F(centre, "z");
                float ex = F(extents, "x"), ez = F(extents, "z");
                float px = F(pos, "x"), py = F(pos, "y"), pz = F(pos, "z");

                // How far outside the pitch the camera is, seen from above, and how high.
                var dx = Math.Max(Math.Abs(px - cx) - ex, 0f);
                var dz = Math.Max(Math.Abs(pz - cz) - ez, 0f);
                var outside = (float)Math.Sqrt(dx * dx + dz * dz);
                var height = py - cy;
                var want = _fmNear;
                if (Plugin.Enabled.Value && height >= Plugin.MinHeight.Value && outside >= Plugin.MinOutside.Value)
                {
                    // The nearest thing worth seeing: the edge of the pitch, up to HeadRoom above it.
                    var up = Math.Max(height - Plugin.HeadRoom.Value, 0f);
                    var toPitch = (float)Math.Sqrt(outside * outside + up * up) - Plugin.Margin.Value;
                    want = Math.Max(_fmNear, Math.Min(toPitch, Plugin.MaxNear.Value));
                }
                if (Math.Abs(want - near) > 0.05f)
                {
                    Set(cam, "nearClipPlane", want);
                    _setNear = want;
                }
                else if (want == _fmNear) _setNear = -1;

                if (!_loggedMatch || (DateTime.Now - _lastLog).TotalSeconds > 60)
                {
                    _loggedMatch = true;
                    _lastLog = DateTime.Now;
                    Plugin.Log.LogInfo($"[camera] camera {height:0.0} m up, {outside:0.0} m outside the pitch (pitch {ex * 2:0}×{ez * 2:0} m): " +
                                       $"near plane {want:0.0} m (FM's {_fmNear:0.0})");
                }
            }
            catch (Exception e)
            {
                _failed = true;
                Plugin.Log.LogWarning("[camera] stopped (game unaffected): " + (e.InnerException ?? e));
            }
        }

        private static void Restore()
        {
            try
            {
                if (_camera != null && _fmNear > 0 && _setNear > 0) Set(_camera, "nearClipPlane", _fmNear);
            }
            catch { }
            _setNear = -1;
        }

        // ── reflection ───────────────────────────────────────────────

        private static PropertyInfo? _main;

        private static object? MainCamera()
        {
            _main ??= FindType("UnityEngine.Camera")?.GetProperty("main", BindingFlags.Public | BindingFlags.Static);
            return _main?.GetValue(null);
        }

        private static bool SamePointer(object a, object? b) =>
            b != null && Get(a, "Pointer") is IntPtr pa && Get(b, "Pointer") is IntPtr pb && pa == pb;

        private static float F(object o, string field) => Convert.ToSingle(Get(o, field) ?? 0f);

        private static object? Get(object? obj, string name)
        {
            if (obj == null) return null;
            const BindingFlags Flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            for (var t = obj.GetType(); t != null; t = t.BaseType)
            {
                try
                {
                    var p = t.GetProperty(name, Flags | BindingFlags.DeclaredOnly);
                    if (p != null && p.GetIndexParameters().Length == 0) return p.GetValue(obj);
                    var f = t.GetField(name, Flags | BindingFlags.DeclaredOnly);
                    if (f != null) return f.GetValue(obj);
                }
                catch { return null; }
            }
            return null;
        }

        private static void Set(object obj, string name, float value)
        {
            for (var t = obj.GetType(); t != null; t = t.BaseType)
            {
                var p = t.GetProperty(name, BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly);
                if (p != null && p.CanWrite) { p.SetValue(obj, value); return; }
            }
        }

        internal static Type? FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type? t = null;
                try { t = asm.GetType(fullName, false); } catch { }
                if (t != null) return t;
            }
            return null;
        }
    }
}
