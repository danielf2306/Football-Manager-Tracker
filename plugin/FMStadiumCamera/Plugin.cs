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
        public const string Version = "0.3.0";
    }

    /// <summary>
    /// A custom stadium model (FM27 Heb Stadiums: one mesh for the whole ground) can stand
    /// between FM's high cameras and the pitch — the Tactical camera at Ramat Gan sat inside
    /// the near stand's roof, the truss and roof sheet filling the screen. FM places its
    /// cameras for its own, smaller stadium.
    ///
    /// Fix (0.3.0): an oblique clip plane. Each frame, after Cinemachine has placed the camera
    /// and set its lens, when the camera is high and outside the pitch, a vertical plane just
    /// short of the nearest touchline / goal line, along it, becomes the camera's near plane:
    /// what lies on the camera's side of that line (the near stand, its roof) isn't drawn,
    /// everything over the pitch and beyond it is — the end stands included, all of them.
    /// 0.2's near plane faced the way the camera looked, so when the Tactical camera turned
    /// towards one end it also cut away that end stand's near half: Sammy Ofer's away block
    /// (south stand, camera side) vanished. Mode = near keeps 0.2's behaviour.
    /// A camera low or over the pitch (tunnel, close-ups, replays) is left as FM sets it.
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
        internal static ConfigEntry<string> Mode = null!;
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
                "Mode = near: metres above the pitch kept in view near the touchline (the ball in the air, a header).");
            Margin = Config.Bind("Camera", "Margin", 3f,
                "Metres short of the pitch the clip plane / near plane stops.");
            MaxNear = Config.Bind("Camera", "MaxNear", 120f,
                "Mode = near: the near plane never goes further than this.");
            Mode = Config.Bind("Camera", "Mode", "plane",
                "plane = hide only what lies on the camera's side of the nearest touchline / goal line (a clip plane along it; the end stands and their fans stay). " +
                "near = 0.2's near clip plane (it also cuts the near half of an end stand when the camera turns towards it).");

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
        private static bool _failed, _loggedMatch, _planeFailed, _oblique;
        private static float _fmNear = -1, _setNear = -1;
        private static object? _camera;
        private static DateTime _lastLog = DateTime.MinValue;
        private static int _brainHooks;

        public static void Install(Harmony harmony)
        {
            // The stadium of the match being played: its FieldBounds is the pitch.
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:OnStadiumBuild", nameof(OnStadium));
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:OnMatchStart", nameof(OnStadium));
            Patch(harmony, "FM.Match.Stadium.StadiumAPI:Shutdown", nameof(OnShutdown));
            // Every frame, after Cinemachine has placed the camera and set its lens (Cinemachine 3
            // or 2), with FM's adboard tick as a fallback (used only without a Cinemachine hook:
            // it runs before Cinemachine, which would then set the lens over ours).
            foreach (var target in new[]
                     {
                         "Unity.Cinemachine.CinemachineBrain:LateUpdate", "Unity.Cinemachine.CinemachineBrain:ManualUpdate",
                         "Cinemachine.CinemachineBrain:LateUpdate", "Cinemachine.CinemachineBrain:ManualUpdate",
                     })
                if (Patch(harmony, target, nameof(TickBrain))) _brainHooks++;
            var fallback = 0;
            foreach (var target in new[] { "FM.Graphics.StadiumBuilder.AdboardsGenerator:Update", "FM.Match.Stadium.AdboardsGenerator:Update" })
                if (Patch(harmony, target, nameof(TickFallback))) fallback++;
            Plugin.Log.LogInfo($"[camera] per-frame hooks: {_brainHooks} Cinemachine, {fallback} fallback; mode {Plugin.Mode.Value}");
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

        private static void TickBrain() => Tick(afterLens: true);
        private static void TickFallback() { if (_brainHooks == 0) Tick(afterLens: false); }

        private static bool PlaneMode => !_planeFailed && !string.Equals((Plugin.Mode.Value ?? "").Trim(), "near", StringComparison.OrdinalIgnoreCase);

        private static void Tick(bool afterLens)
        {
            if (_failed || _stadium == null) return;
            try
            {
                var cam = MainCamera();
                if (cam == null) return;
                if (!ReferenceEquals(cam, _camera) && !SamePointer(cam, _camera)) { _camera = cam; _fmNear = -1; _setNear = -1; _oblique = false; }
                // Our oblique matrix from the last frame goes first: the lens Cinemachine has just
                // set (field of view, near, far) takes effect only on a reset projection.
                if (_oblique) { Call(cam, "ResetProjectionMatrix"); _oblique = false; }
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
                var active = Plugin.Enabled.Value && height >= Plugin.MinHeight.Value && outside >= Plugin.MinOutside.Value;
                var plane = PlaneMode && afterLens;
                var want = _fmNear;
                string what;

                if (active && plane)
                {
                    // The nearest point of the pitch seen from above, the way to it, and a vertical
                    // plane along the touchline / goal line, Margin short of it: the camera's side
                    // of it isn't drawn.
                    float qx = Math.Clamp(px, cx - ex, cx + ex), qz = Math.Clamp(pz, cz - ez, cz + ez);
                    float hx = (qx - px) / outside, hz = (qz - pz) / outside;
                    var margin = Math.Min(Plugin.Margin.Value, outside - 1f);
                    if (SetObliquePlane(cam, hx, 0f, hz, qx - hx * margin, cy, qz - hz * margin)) _oblique = true;
                    what = _oblique ? $"clip plane {outside - margin:0.0} m in front (along the {(dx >= dz ? "touchline" : "goal line")})" : "clip plane failed — near plane";
                    if (!_oblique) plane = false;
                }
                else what = active ? "near plane" : "untouched";

                if (active && !plane)
                {
                    // 0.2: the near plane moves out to just short of the pitch (HeadRoom above it).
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
                                       $"{what}, near plane {want:0.0} m (FM's {_fmNear:0.0})");
                }
            }
            catch (Exception e)
            {
                _failed = true;
                Restore();
                Plugin.Log.LogWarning("[camera] stopped (game unaffected): " + (e.InnerException ?? e));
            }
        }

        private static Type? _v4;
        private static MethodInfo? _oblique4;

        /// <summary>
        /// Makes the plane through (x, y, z) with normal (nx, ny, nz) — pointing to the side that
        /// stays — the camera's near plane (Camera.CalculateObliqueMatrix, as a water reflection
        /// does). False, and plane mode off for the session, if Unity's API can't be reached.
        /// </summary>
        private static bool SetObliquePlane(object cam, float nx, float ny, float nz, float x, float y, float z)
        {
            try
            {
                var m = Get(cam, "worldToCameraMatrix");
                if (m == null) throw new InvalidOperationException("no worldToCameraMatrix");
                float M(int r, int c) => F(m, $"m{r}{c}");
                // The plane in camera space: the normal rotated, the point moved and rotated.
                float cnx = M(0, 0) * nx + M(0, 1) * ny + M(0, 2) * nz;
                float cny = M(1, 0) * nx + M(1, 1) * ny + M(1, 2) * nz;
                float cnz = M(2, 0) * nx + M(2, 1) * ny + M(2, 2) * nz;
                var len = (float)Math.Sqrt(cnx * cnx + cny * cny + cnz * cnz);
                if (len < 1e-5f) return false;
                cnx /= len; cny /= len; cnz /= len;
                float cpx = M(0, 0) * x + M(0, 1) * y + M(0, 2) * z + M(0, 3);
                float cpy = M(1, 0) * x + M(1, 1) * y + M(1, 2) * z + M(1, 3);
                float cpz = M(2, 0) * x + M(2, 1) * y + M(2, 2) * z + M(2, 3);
                var d = -(cpx * cnx + cpy * cny + cpz * cnz);
                // The camera (the origin) must be on the hidden side, else the plane can't be a near plane.
                if (d >= 0) return false;

                _v4 ??= FindType("UnityEngine.Vector4") ?? throw new InvalidOperationException("no UnityEngine.Vector4");
                _oblique4 ??= cam.GetType().GetMethod("CalculateObliqueMatrix", new[] { _v4 }) ?? throw new InvalidOperationException("no Camera.CalculateObliqueMatrix");
                var planeV = Activator.CreateInstance(_v4, cnx, cny, cnz, d);
                var proj = _oblique4.Invoke(cam, new[] { planeV });
                var prop = cam.GetType().GetProperty("projectionMatrix", BindingFlags.Public | BindingFlags.Instance) ?? throw new InvalidOperationException("no Camera.projectionMatrix");
                prop.SetValue(cam, proj);
                return true;
            }
            catch (Exception e)
            {
                _planeFailed = true;
                Plugin.Log.LogWarning("[camera] clip plane unavailable, using the near plane instead: " + (e.InnerException ?? e).Message);
                return false;
            }
        }

        private static void Restore()
        {
            try
            {
                if (_camera != null && _oblique) Call(_camera, "ResetProjectionMatrix");
                if (_camera != null && _fmNear > 0 && _setNear > 0) Set(_camera, "nearClipPlane", _fmNear);
            }
            catch { }
            _oblique = false;
            _setNear = -1;
        }

        private static void Call(object obj, string method) =>
            obj.GetType().GetMethod(method, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null)?.Invoke(obj, null);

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
