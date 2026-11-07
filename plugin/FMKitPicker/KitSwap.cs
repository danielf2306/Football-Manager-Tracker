using System;
using System.Collections.Generic;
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

        public static void Install(Harmony harmony)
        {
            _lookup = Refl.Method("FM.Graphics.CharacterBuilder.KitCreator.KitMaterials:TryGetLicensedKitTextureResourceID");
            _kitEnum = Refl.FindType("FM.Graphics.GraphicsUtils+KitType");
            if (_lookup == null || _kitEnum == null) { Plugin.Log.LogWarning("[swap] kit texture lookup not found — kits can't be changed"); return; }
            try
            {
                harmony.Patch(_lookup, postfix: new HarmonyMethod(typeof(KitSwap).GetMethod(nameof(After), BindingFlags.Static | BindingFlags.NonPublic)));
                Plugin.Log.LogInfo("[swap] kit texture lookup hooked");
            }
            catch (Exception e) { Plugin.Log.LogError("[swap] could not hook the kit texture lookup: " + e.Message); }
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

        private static void After(long teamID, ref string resourceID, ref bool __result)
        {
            if (_inside) return;
            try
            {
                var want = Wanted(teamID);
                if (want < 0 || want > 2) return;
                var id = LicensedId(teamID, want);
                if (id == null || id == resourceID) return;
                var was = __result ? resourceID : "(none)";
                resourceID = id;
                __result = true;
                lock (Logged)
                    if (Logged.Add((teamID, was + id)))
                        Plugin.Log.LogInfo($"[swap] team {teamID}: FM asked for {was} → {id} ({KitNames[want]})");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[swap] (FM's own kit stays): " + e.Message); }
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
                    catch { id = null; }
                    finally { _inside = false; }
                }
                Ids[(team, kit)] = id;
                return id;
            }
        }
    }
}
