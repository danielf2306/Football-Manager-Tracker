using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using HarmonyLib;

namespace FMKitPicker
{
    /// <summary>
    /// 0.3: change a team's kit DURING the match — on the line-up screen —
    /// and see it at once on the 3D players and the dressing-room kit behind
    /// the line-up.
    ///
    /// F9 cycles your club's kit, F10 the opponent's (Home → Away → Third,
    /// skipping kits the club has no texture for). On the next UI frame (main
    /// thread) it:
    ///   1. rewrites kitType in the match's MatchEnvironmentSetup — in
    ///      Setup.Environment and in the character factory's own copy, so a
    ///      player built later (substitute, re-render) gets the new kit too;
    ///   2. for every outfield player of that team (Match3DBuilder
    ///      .m_playersById → Player.Visuals3D.m_characterSetup) sets kitType and
    ///      the licensed texture id (kit3d_&lt;team&gt;_&lt;kit&gt;) and calls
    ///      MatchCharacterFactory.RerenderPlayerKit;
    ///   3. the dressing-room kits (EnvironmentRecolouring, met when they first
    ///      set their kit) of that club get the new KitType and SetKitTexture
    ///      again.
    /// Every step is logged as [live] with what it managed.
    /// </summary>
    internal static class LiveKits
    {
        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vKey);

        private static readonly string[] KitNames = { "Home", "Away", "Third" };
        /// <summary>CreateKit (FM's own first-build path, loads the texture) or Rerender (0.3 — left the kits blank white).</summary>
        internal static string Method = "CreateKit";
        internal static object? Builder;                       // FM.Match.Match3DBuilder of the running match
        private static readonly List<object> Lockers = new();  // FM.Graphics.Environment.EnvironmentRecolouring
        private static volatile int _pending;                 // 1 = my team, 2 = opponent

        public static void Install(Harmony harmony, int myKey, int oppKey)
        {
            Patch(harmony, "FM.Match.Match3DBuilder:Initialise", nameof(OnBuilderInitialise), postfix: true);
            Patch(harmony, "FM.Match.Match3DBuilder:OnDestroy", nameof(OnBuilderDestroyed), postfix: true);
            Patch(harmony, "FM.Graphics.Environment.EnvironmentRecolouring:SetKitTexture", nameof(OnLockerKit), postfix: false);
            Patch(harmony, "SI.Bindable.Bindings:Update", nameof(OnUiFrame), postfix: true);

            new Thread(() =>
            {
                GetAsyncKeyState(myKey); GetAsyncKeyState(oppKey);
                bool myWas = false, oppWas = false;
                while (true)
                {
                    var my = Down(myKey, ref myWas); var opp = Down(oppKey, ref oppWas);
                    if (my) _pending = 1; else if (opp) _pending = 2;
                    Thread.Sleep(40);
                }
            }) { IsBackground = true, Name = "FMKitPicker keys" }.Start();
            Plugin.Log.LogInfo($"[live] kit keys armed: my team 0x{myKey:X2}, opponent 0x{oppKey:X2} (line-up screen / during a match)");
        }

        private static bool Down(int key, ref bool was)
        {
            var s = GetAsyncKeyState(key);
            var down = (s & 0x8000) != 0;
            var hit = (down && !was) || (!down && (s & 1) != 0);
            was = down;
            return hit;
        }

        private static void Patch(Harmony h, string target, string hook, bool postfix)
        {
            var m = Refl.Method(target);
            if (m == null) { Plugin.Log.LogWarning($"[live] {target} not found"); return; }
            var hm = new HarmonyMethod(typeof(LiveKits).GetMethod(hook, BindingFlags.Static | BindingFlags.NonPublic));
            try { if (postfix) h.Patch(m, postfix: hm); else h.Patch(m, prefix: hm); }
            catch (Exception e) { Plugin.Log.LogWarning($"[live] could not hook {target}: {e.Message}"); }
        }

        private static void OnBuilderInitialise(object __instance) { Builder = __instance; Lockers.Clear(); }
        private static void OnBuilderDestroyed() { Builder = null; Lockers.Clear(); }

        private static void OnLockerKit(object __instance)
        {
            if (!Lockers.Any(l => Same(l, __instance))) Lockers.Add(__instance);
        }

        private static DateTime _lastChange = DateTime.MinValue;
        private static bool _toldWait;

        private static void OnUiFrame()
        {
            var side = _pending;
            if (side == 0) return;
            _pending = 0;
            // 0.3: ~20 presses while FM was still building the players' kits left
            // everyone in blank white. Act only once the players are built, and
            // give each re-render time to finish.
            if (Builder == null || !true.Equals(Call(Builder, "HasInitialised")))
            {
                if (!_toldWait) Plugin.Log.LogInfo("[live] the players are still being built — press again on the line-up screen");
                _toldWait = true;
                return;
            }
            if ((DateTime.Now - _lastChange).TotalSeconds < 2) { Plugin.Log.LogInfo("[live] one change every 2 seconds — the last one is still rendering"); return; }
            _lastChange = DateTime.Now;
            try { Cycle(side == 1); }
            catch (Exception e) { Plugin.Log.LogError("[live] kit change failed (game unaffected): " + e); }
        }

        // ── the change ──────────────────────────────────────────────────

        private static void Cycle(bool myTeam)
        {
            var builder = Builder;
            var setup = Refl.Get(builder, "m_setup");
            if (builder == null || setup == null) { Plugin.Log.LogInfo("[live] no match loaded — the kit keys work on the line-up screen and in the match"); return; }

            var userTeam = Convert.ToInt32(Refl.Get(Refl.Get(setup, "MatchInfo"), "userTeamId") ?? 0);
            var home = myTeam ? userTeam != 1 : userTeam == 1;
            var field = home ? "homeTeamKit" : "awayTeamKit";

            var env = Refl.Get(setup, "_Environment_k__BackingField") ?? Refl.Get(setup, "Environment");
            var teamKit = env?.GetType().GetField(field)?.GetValue(env);
            var teamId = Refl.Get(teamKit, "teamID");
            var current = Convert.ToInt32(Refl.Get(teamKit, "kitType") ?? 0);

            // next kit the club actually has (Home always counts — FM's colours cover it)
            var next = current;
            for (var step = 1; step <= 3; step++)
            {
                var k = (current + step) % 3;
                if (k == 0 || KitProbe.LicensedKitId(teamId, KitNames[k]) != null) { next = k; break; }
            }
            if (next == current) { Plugin.Log.LogInfo($"[live] team {teamId} has no other kit"); return; }

            var report = new List<string>();
            // 1. the match's environment setup + the factory's copy
            if (env != null && KitOverride.Set(env, field, next))
            {
                (setup.GetType().GetProperty("_Environment_k__BackingField") ?? setup.GetType().GetProperty("Environment"))?.SetValue(setup, env);
                report.Add("setup");
            }
            var factory = Refl.Get(builder, "m_matchCharacterFactory");
            var fenv = Refl.Get(factory, "m_environmentSetup");
            if (fenv != null && KitOverride.Set(fenv, field, next))
            {
                factory!.GetType().GetProperty("m_environmentSetup")?.SetValue(factory, fenv);
                report.Add("factory");
            }

            // 2. the players
            var players = RerenderPlayers(builder, factory, setup, home ? 0 : 1, next, teamId);
            report.Add($"{players} players re-rendered");

            // 3. the dressing-room kits
            var lockers = UpdateLockers(teamId, next);
            report.Add($"{lockers} dressing-room kit(s)");

            Plugin.Log.LogInfo($"[live] {(myTeam ? "my team" : "opponent")} ({teamId}, {(home ? "home" : "away")}) → {KitNames[next]}: {string.Join(", ", report)}");
        }

        private static int RerenderPlayers(object builder, object? factory, object setup, int teamIndex, int kitType, object? teamId)
        {
            var rerender = factory?.GetType().GetMethod("RerenderPlayerKit");
            // 0.3's RerenderPlayerKit left every kit blank white even with the right
            // texture id: it doesn't load the licensed texture again. FM builds a
            // kit the first time with CreateKitAndCopyToTextureArray(setup, slot),
            // a coroutine that loads the texture itself — run that instead.
            var createKit = Method == "CreateKit" ? factory?.GetType().GetMethod("CreateKitAndCopyToTextureArray") : null;
            var byId = Refl.Get(builder, "m_playersById");
            var item = byId?.GetType().GetProperty("Item");
            var contains = byId?.GetType().GetMethod("ContainsKey");
            if (rerender == null || item == null || contains == null) { Plugin.Log.LogWarning("[live] players or RerenderPlayerKit not reachable"); return 0; }

            var licensed = KitProbe.LicensedKitId(teamId, KitNames[kitType]);
            var done = 0;
            var first = true;
            foreach (var entity in Refl.Items(Refl.Get(setup, "Entities")))
            {
                if (entity == null) continue;
                if (Convert.ToInt32(Refl.Get(entity, "teamIndex") ?? -1) != teamIndex) continue;
                var id = Convert.ToInt32(Refl.Get(entity, "uniqueID") ?? 0);
                try
                {
                    if (!(bool)contains.Invoke(byId, new object[] { id })!) continue;
                    var player = item.GetValue(byId, new object[] { id });
                    var visuals = Refl.Get(player, "Visuals3D");
                    if (visuals == null || true.Equals(Refl.Get(visuals, "IsGoalkeeper"))) continue;

                    var cs = Refl.Get(visuals, "m_characterSetup");
                    if (cs == null) continue;
                    var before = $"kitType {Refl.Get(cs, "kitType")}, texture '{Refl.Get(cs, "licensedTextureResourceID")}', slot {Refl.Get(visuals, "KitArrayIndex")}";
                    SetProp(cs, "kitType", kitType);
                    if (licensed != null) SetProp(cs, "licensedTextureResourceID", licensed);
                    visuals.GetType().GetProperty("m_characterSetup")?.SetValue(visuals, cs);

                    if (createKit != null)
                    {
                        var slot = Convert.ToInt32(Refl.Get(visuals, "KitArrayIndex") ?? -1);
                        if (slot < 0) continue;
                        var routine = createKit.Invoke(factory, new object[] { cs, slot });
                        if (routine == null || !StartCoroutine(builder, routine)) continue;
                    }
                    else rerender.Invoke(factory, new[] { cs, visuals, builder });
                    done++;
                    if (first)
                    {
                        first = false;
                        Plugin.Log.LogInfo($"[live]   ({(createKit != null ? "CreateKitAndCopyToTextureArray" : "RerenderPlayerKit")}) player {id}: was {before} → now kitType {Refl.Get(cs, "kitType")}, texture '{Refl.Get(cs, "licensedTextureResourceID")}'; "
                            + $"factory rendering={Refl.Get(factory, "m_isRenderingKits")}, pending={Refl.Get(Refl.Get(factory, "m_pendingKitRenders"), "Count")}");
                    }
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[live] player {id}: {(e.InnerException ?? e).Message}"); }
            }
            return done;
        }

        private const string LockerType = "FM.Graphics.Environment.EnvironmentRecolouring";

        /// <summary>
        /// Every dressing-room kit in the loaded scenes. 0.3.1 met none through
        /// the SetKitTexture hook (its coroutine never enters through the
        /// managed wrapper), so ask Unity for them: Object.FindObjectsOfType
        /// with the Il2Cpp type, each result re-wrapped as EnvironmentRecolouring.
        /// </summary>
        private static List<object> FindLockers()
        {
            var found = new List<object>();
            try
            {
                var t = Refl.FindType(LockerType);
                var from = Refl.FindType("Il2CppInterop.Runtime.Il2CppType")?.GetMethod("From", new[] { typeof(Type) });
                var unityObject = Refl.FindType("UnityEngine.Object");
                if (t == null || from == null || unityObject == null) return found;
                var il2cppType = from.Invoke(null, new object[] { t });
                var find = unityObject.GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .FirstOrDefault(m => m.Name == "FindObjectsOfType" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType == il2cppType!.GetType())
                    ?? unityObject.GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .FirstOrDefault(m => m.Name == "FindObjectsOfType" && m.GetParameters().Length == 2 && m.GetParameters()[0].ParameterType == il2cppType!.GetType() && m.GetParameters()[1].ParameterType == typeof(bool));
                if (find == null) { Plugin.Log.LogWarning("[live] Object.FindObjectsOfType(Type) not available"); return found; }
                var args = find.GetParameters().Length == 2 ? new[] { il2cppType, (object)true } : new[] { il2cppType };
                foreach (var o in Refl.Items(find.Invoke(null, args)))
                {
                    if (Refl.Get(o, "Pointer") is not IntPtr ptr || ptr == IntPtr.Zero) continue;
                    found.Add(Activator.CreateInstance(t, ptr)!);
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[live] finding dressing-room kits: " + (e.InnerException ?? e).Message); }
            return found;
        }

        private static int UpdateLockers(object? teamId, int kitType)
        {
            var done = 0;
            var all = Lockers.ToList();
            foreach (var l in FindLockers()) if (!all.Any(a => Same(a, l))) all.Add(l);
            Plugin.Log.LogInfo($"[live]   dressing-room kits in the scene: {all.Count}"
                + (all.Count == 0 ? "" : " — " + string.Join("; ", all.Select(l => $"team {Refl.Get(l, "KitTeamUniqueID")} kit {Refl.Get(l, "KitType")}"))));
            foreach (var locker in all)
            {
                try
                {
                    if (Convert.ToInt64(Refl.Get(locker, "KitTeamUniqueID") ?? -1) != Convert.ToInt64(teamId ?? -2)) continue;
                    SetProp(locker, "KitType", kitType);
                    var routine = locker.GetType().GetMethod("SetKitTexture", Type.EmptyTypes)?.Invoke(locker, null);
                    var start = locker.GetType().GetMethods().FirstOrDefault(m => m.Name == "StartCoroutine"
                        && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.Name == "IEnumerator");
                    if (routine == null || start == null) continue;
                    start.Invoke(locker, new[] { routine });
                    done++;
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[live] dressing-room kit: {(e.InnerException ?? e).Message}"); }
            }
            return done;
        }

        private static bool StartCoroutine(object runner, object routine)
        {
            var start = runner.GetType().GetMethods().FirstOrDefault(m => m.Name == "StartCoroutine"
                && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.IsInstanceOfType(routine));
            if (start == null) { Plugin.Log.LogWarning("[live] StartCoroutine(IEnumerator) not found on the builder"); return false; }
            start.Invoke(runner, new[] { routine });
            return true;
        }

        private static object? Call(object target, string method)
        {
            try { return target.GetType().GetMethod(method, Type.EmptyTypes)?.Invoke(target, null); }
            catch { return null; }
        }

        /// <summary>Sets a property (Il2Cpp wrappers expose fields as properties), converting enums / numbers.</summary>
        private static void SetProp(object target, string name, object value)
        {
            var p = target.GetType().GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            if (p == null) { target.GetType().GetField(name)?.SetValue(target, value); return; }
            var t = p.PropertyType;
            object v = t.IsEnum ? Enum.ToObject(t, value) : t == typeof(string) ? value : Convert.ChangeType(value, t);
            p.SetValue(target, v);
        }

        private static bool Same(object a, object b)
        {
            var pa = Refl.Get(a, "Pointer"); var pb = Refl.Get(b, "Pointer");
            return pa != null && pa.Equals(pb);
        }
    }
}
