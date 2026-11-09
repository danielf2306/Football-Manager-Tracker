using System;
using System.Linq;
using System.Reflection;
using HarmonyLib;

namespace FMKitPicker
{
    /// <summary>
    /// Read-only, for dressing the 3D goalkeeper in his real texture (the next step): FM builds
    /// each match character's kit in MatchCharacterFactory.CreateKitAndCopyToTextureArray, from
    /// its MatchCharacterSetup — a licensed texture when licensedTextureResourceID names one,
    /// else a kit generated from the colours. This logs, for the first characters of a match,
    /// what FM hands that routine: slot, side, kit type, keeper or not, the licensed resource.
    /// </summary>
    internal static class GkProbe
    {
        private static int _logged;
        private static bool _failed;

        public static void Install(Harmony harmony)
        {
            var factory = Refl.FindType("FM.Match.MatchCharacterFactory");
            var routine = factory?.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic).FirstOrDefault(t => t.Name.Contains("CreateKitAndCopyToTextureArray"));
            var moveNext = routine?.GetMethod("MoveNext", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            if (moveNext == null) { Plugin.Log.LogInfo("[gk-probe] CreateKitAndCopyToTextureArray not found"); return; }
            try
            {
                harmony.Patch(moveNext, prefix: new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(Step), BindingFlags.Static | BindingFlags.NonPublic)));
                Plugin.Log.LogInfo($"[gk-probe] watching the match kits being built ({routine!.Name})");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[gk-probe] could not hook: " + e.Message); }
        }

        /// <summary>A new match: log again.</summary>
        public static void Reset() => _logged = 0;

        private static void Step(object __instance)
        {
            if (_logged >= 30 || _failed) return;
            try
            {
                if (Convert.ToInt32(Refl.Get(__instance, "__1__state") ?? -1) != 0) return;
                var setup = Refl.Get(__instance, "characterSetup");
                if (setup == null) return;
                _logged++;
                string V(string name) => Refl.Get(setup, name)?.ToString() ?? "?";
                Plugin.Log.LogInfo($"[gk-probe] slot {Refl.Get(__instance, "kitTextureIndex")}: side {V("teamID")} kit {V("kitType")} keeper={V("IsGoalkeeper")} " +
                                   $"kind={V("EntityKind")} no.{V("shirtNumber")} licensed='{V("licensedTextureResourceID")}'");
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }
    }
}
