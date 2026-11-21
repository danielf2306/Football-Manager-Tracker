using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Reflection;
using HarmonyLib;

namespace FMKitPicker
{
    /// <summary>
    /// 0.5: the chosen kit is swapped in where FM looks up a club's licensed
    /// kit texture — KitMaterials.TryGetLicensedKitTextureResourceID(teamID,
    /// kitType, out resourceID). When FM asks for the kit of a club the picker
    /// chose for, the answer is that kit's texture (kit3d_1093_home →
    /// kit3d_1093_away); FM then loads and paints it through its own paths.
    ///
    /// 0.2–0.4 changed the match's kitType instead, too late: FM had already
    /// laid out its kit slots for the original kits, so the 3D players came
    /// out blank white and the dressing room showed the other club's kit.
    /// Here FM's kit type, slots and colours stay as FM chose them — only the
    /// texture differs.
    /// </summary>
    internal static class KitSwap
    {
        private static readonly string[] KitNames = { "Home", "Away", "Third" };
        private static MethodInfo? _lookup;
        private static Type? _kitEnum;
        [ThreadStatic] private static bool _inside;
        private static readonly Dictionary<(long, int), string?> Ids = new();
        private static readonly HashSet<(long, string)> Logged = new();

        /// <summary>Teams of the match being set up (KitOverride) — the config's kits apply to them.</summary>
        public static long MatchMyTeam, MatchOpponent;
        /// <summary>Whether our club is the home side of the match being played.</summary>
        public static bool MatchMyHome = true;

        public static void Install(Harmony harmony)
        {
            _lookup = Refl.Method("FM.Graphics.CharacterBuilder.KitCreator.KitMaterials:TryGetLicensedKitTextureResourceID");
            _kitEnum = Refl.FindType("FM.Graphics.GraphicsUtils+KitType");
            if (_lookup == null || _kitEnum == null) { Plugin.Log.LogWarning("[swap] kit texture lookup not found — kits can't be changed"); return; }
            try
            {
                harmony.Patch(_lookup, postfix: new HarmonyMethod(typeof(KitSwap).GetMethod(nameof(After), BindingFlags.Static | BindingFlags.NonPublic)));
                Plugin.Log.LogInfo($"[swap] kit texture lookup hooked (FM's kit types: {string.Join(", ", Enum.GetNames(_kitEnum))})");
            }
            catch (Exception e) { Plugin.Log.LogError("[swap] could not hook the kit texture lookup: " + e.Message); }
            HookLocker(harmony);
            HookKit2D(harmony);
        }

        // ── the dressing room ───────────────────────────────────────────
        // 0.6 test: the dressing-room shirts stayed in the away kit. The locker
        // (EnvironmentRecolouring) has its own KitType (Away when we're away)
        // and never asks the hooked lookup. Its SetKitTexture coroutine now
        // gets the chosen kit type as it starts.

        private static void HookLocker(Harmony harmony)
        {
            var locker = Refl.FindType("FM.Graphics.Environment.EnvironmentRecolouring");
            var routine = locker?.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic).FirstOrDefault(t => t.Name.Contains("SetKitTexture"));
            var moveNext = routine?.GetMethod("MoveNext", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            if (moveNext == null) { Plugin.Log.LogWarning("[swap] dressing-room kit routine not found"); return; }
            try
            {
                harmony.Patch(moveNext, prefix: new HarmonyMethod(typeof(KitSwap).GetMethod(nameof(LockerStep), BindingFlags.Static | BindingFlags.NonPublic)));
                Plugin.Log.LogInfo($"[swap] dressing-room kits hooked ({routine!.Name})");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[swap] could not hook the dressing-room kits: " + e.Message); }
        }

        private static void LockerStep(object __instance)
        {
            try
            {
                if (Convert.ToInt32(Refl.Get(__instance, "__1__state") ?? -1) != 0) return;
                var locker = Refl.Get(__instance, "__4__this");
                if (locker == null) return;
                var team = Convert.ToInt64(Refl.Get(locker, "KitTeamUniqueID") ?? 0);
                var want = Wanted(team);
                var current = Convert.ToInt32(Refl.Get(locker, "KitType") ?? -1);
                bool first;
                lock (Logged) first = Logged.Add((team, $"locker{current}/{want}"));
                if (first)
                    Plugin.Log.LogInfo($"[swap] dressing room: team {team}, FM's kit {(current is >= 0 and <= 2 ? KitNames[current] : current.ToString())}, " +
                                       (want < 0 ? "no kit chosen for this club" : "chosen " + KitNames[want]) +
                                       (want >= 0 ? $" (texture {LicensedId(team, want) ?? "none"})" : ""));
                if (want < 0 || current == want) return;
                var p = locker.GetType().GetProperty("_KitType_k__BackingField") ?? locker.GetType().GetProperty("KitType");
                if (p == null) return;
                p.SetValue(locker, Enum.ToObject(p.PropertyType, want));
                Plugin.Log.LogInfo($"[swap] dressing room: team {team} kit {KitNames[Math.Clamp(current, 0, 2)]} → {KitNames[want]}");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[swap] dressing room (FM's kit stays): " + e.Message); }
        }

        // ── 2D kit pictures (FM's UI) ───────────────────────────────────
        // FMKitSwitcher (FM26) swaps these too: DatabaseObjectImageHelpers
        // .GetKit2DResourceID / GetLicensedKit2DResourceID name the 2D kit
        // image the UI shows (kit2d_<team>_<kit>). A string answer for a chosen
        // club gets the chosen kit; every overload's signature is logged.

        private static readonly Regex Kit2D = new(@"^(.*?kit2d_)(\d+)_(home|away|third)(.*)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);
        private static readonly string[] KitFiles = { "home", "away", "third" };

        private static void HookKit2D(Harmony harmony)
        {
            var helpers = Refl.FindType("FM.UI.DatabaseObjectImageHelpers");
            if (helpers == null) { Plugin.Log.LogInfo("[swap] 2D kit helpers not found"); return; }
            var post = new HarmonyMethod(typeof(KitSwap).GetMethod(nameof(After2D), BindingFlags.Static | BindingFlags.NonPublic));
            foreach (var m in helpers.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance))
            {
                if (!m.Name.Contains("Kit2D")) continue;
                var sig = $"{m.ReturnType.Name} {m.Name}({string.Join(", ", m.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name))})";
                if (m.ReturnType != typeof(string)) { Plugin.Log.LogInfo($"[swap] 2D kit helper (not hooked): {sig}"); continue; }
                try { harmony.Patch(m, postfix: post); Plugin.Log.LogInfo($"[swap] 2D kit helper hooked: {sig}"); }
                catch (Exception e) { Plugin.Log.LogWarning($"[swap] could not hook {sig}: {e.Message}"); }
            }
        }

        private static void After2D(ref string __result)
        {
            try
            {
                if (string.IsNullOrEmpty(__result)) return;
                var m = Kit2D.Match(__result);
                if (!m.Success || !long.TryParse(m.Groups[2].Value, out var team)) return;
                var want = Wanted(team);
                if (want < 0 || string.Equals(m.Groups[3].Value, KitFiles[want], StringComparison.OrdinalIgnoreCase)) return;
                var was = __result;
                __result = m.Groups[1].Value + m.Groups[2].Value + "_" + KitFiles[want] + m.Groups[4].Value;
                lock (Logged) if (Logged.Add((team, was))) Plugin.Log.LogInfo($"[swap] 2D kit: {was} → {__result}");
            }
            catch { }
        }

        /// <summary>The kit wanted for a club in the coming / current match: -1 = FM's own.</summary>
        private static int Wanted(long team)
        {
            var c = ScreenWatch.Choice;
            if (c != null && team > 0)
            {
                if (team == c.MyTeam) return c.My;
                if (team == c.Opponent) return c.Opp;
            }
            if (team > 0 && team == MatchMyTeam) return KitOverride.Wanted(Plugin.MyTeamKit.Value);
            if (team > 0 && team == MatchOpponent) return KitOverride.Wanted(Plugin.OpponentKit.Value);
            return -1;
        }

        // 0.12.9 → 0.12.10: no __args here. With it (0.12.8) the plugin's own call of the lookup
        // (LicensedId) came back empty — "no licensed texture" for kits FM itself found a moment later.
        private static void After(long teamID, ref string resourceID, ref bool __result)
        {
            if (_inside) return;
            try
            {
                var asked = __result ? resourceID : "none";
                lock (Logged)
                    if (Logged.Add((teamID, "asked" + asked)))
                        Plugin.Log.LogInfo($"[swap] FM looked up team {teamID}'s kit texture → {asked}");
                var want = Wanted(teamID);
                if (want < 0 || want > 2) return;
                var was = __result ? resourceID : "(none)";
                // FM's own answer names the club's textures (kit3d_1093_home): the wanted kit is the
                // same name with its kit, when FM's registry has it.
                var id = LicensedId(teamID, want) ?? Sibling(__result ? resourceID : null, want);
                if (id == null)
                {
                    lock (Logged)
                        if (Logged.Add((teamID, "none" + want)))
                            Plugin.Log.LogInfo($"[swap] team {teamID}: FM has no {KitNames[want]} kit texture — FM's {was} stays");
                    return;
                }
                if (id == resourceID) return;
                // 0.12.7: a texture id FM's registry doesn't know would load as a blank kit (only the
                // name and number drawn) — FM's own kit stays instead.
                if (FmResources.Exists(id) == false)
                {
                    lock (Logged)
                        if (Logged.Add((teamID, "missing" + id)))
                            Plugin.Log.LogWarning($"[swap] team {teamID}: {id} isn't registered with FM (no config.xml maps it) — FM's {was} stays" +
                                                  $" (FM's own exists: {FmResources.Exists(resourceID ?? "")?.ToString() ?? "?"})");
                    return;
                }
                resourceID = id;
                __result = true;
                lock (Logged)
                    if (Logged.Add((teamID, was + id)))
                        Plugin.Log.LogInfo($"[swap] team {teamID}: FM asked for {was} → {id} ({KitNames[want]})");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[swap] (FM's own kit stays): " + e.Message); }
        }

        private static readonly Regex KitSuffix = new(@"_(home|away|third)$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

        /// <summary>kit3d_1093_home → kit3d_1093_third for kit 2, if FM's registry knows it; else null.</summary>
        internal static string? Sibling(string? fmId, int kit)
        {
            if (string.IsNullOrEmpty(fmId) || kit < 0 || kit > 2 || !KitSuffix.IsMatch(fmId)) return null;
            var id = KitSuffix.Replace(fmId, "_" + KitFiles[kit]);
            return id == fmId || FmResources.Exists(id) == true ? id : null;
        }

        /// <summary>A new match: FM is asked again and every swap logged again.</summary>
        public static void Reset()
        {
            lock (Ids) Ids.Clear();
            lock (Logged) Logged.Clear();
        }

        /// <summary>The club's kit3d texture id for a kit (kit3d_1093_away), null when it has none — asked of FM itself, unswapped.</summary>
        public static string? LicensedId(long team, int kit)
        {
            lock (Ids)
            {
                if (Ids.TryGetValue((team, kit), out var cached)) return cached;
                string? id = null;
                if (_lookup != null && _kitEnum != null)
                {
                    var args = new object?[] { team, Enum.Parse(_kitEnum, KitNames[kit]), null };
                    _inside = true;
                    try { if ((bool)_lookup.Invoke(null, args)!) id = args[2]?.ToString(); }
                    catch (Exception e)
                    {
                        id = null;
                        lock (Logged)
                            if (Logged.Add((team, "invoke")))
                                Plugin.Log.LogWarning($"[swap] asking FM for team {team}'s kit textures failed: {(e.InnerException ?? e).Message}");
                    }
                    finally { _inside = false; }
                }
                // The name FM gives a club's kits (kit3d_<id>_<kit>), when its registry has it.
                if (id == null && FmResources.Exists($"kit3d_{team}_{KitFiles[kit]}") == true) id = $"kit3d_{team}_{KitFiles[kit]}";
                Ids[(team, kit)] = id;
                return id;
            }
        }
    }
}
