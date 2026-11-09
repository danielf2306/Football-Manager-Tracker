using System;
using System.Linq;
using System.Reflection;
using HarmonyLib;

namespace FMKitPicker
{
    /// <summary>
    /// The 3D goalkeeper in his club's real kit texture. FM builds each match character's kit
    /// in MatchCharacterFactory.CreateKitAndCopyToTextureArray from its MatchCharacterSetup: a
    /// licensed texture when licensedTextureResourceID names one (outfield players:
    /// 'kit3d_1093_third'), else a kit generated from colours — always so for keepers
    /// (licensedTextureResourceID ''). FM27_HEB's kits3d config.xml registers each club's
    /// keeper texture (k3d_&lt;id&gt;_goalkeeper → pictures/club/&lt;id&gt;/kit_textures/goalkeeper), so
    /// when the keeper kit chosen in the picker is the club's own ("Club"), the keeper's setup
    /// gets that resource before the routine runs — FM then loads it like an outfield kit,
    /// number included. Only a resource FM's ResourcesSubsystem says exists is used; otherwise
    /// the keeper keeps his colour kit. The first characters of a match are also logged.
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
        public static void Reset() { _logged = 0; Known.Clear(); }

        private static readonly System.Collections.Generic.Dictionary<string, bool> Known = new();

        /// <summary>A keeper whose chosen kit is his club's own texture gets it as his licensed kit.</summary>
        private static void DressKeeper(object routine, object setup)
        {
            if (!true.Equals(Refl.Get(setup, "IsGoalkeeper"))) return;
            if (Refl.Get(setup, "licensedTextureResourceID") is string already && already.Length > 0) return;
            var homeSide = Convert.ToInt32(Refl.Get(setup, "teamID") ?? -1) == 0;
            var number = Refl.Get(setup, "shirtNumber");
            var side = MatchKits.Mine is { } m && m.Home == homeSide ? m : MatchKits.Theirs is { } t && t.Home == homeSide ? t : null;
            long team;
            KitLook? keeperKit;
            if (side != null) { team = side.Team; keeperKit = side.Gk; }
            else if (ScreenWatch.Choice is { } c && (KitSwap.MatchMyTeam > 0 || KitSwap.MatchOpponent > 0))
            {
                // The match kits aren't recorded yet: the picker's choice, by the clubs the kit override saw.
                var mine = (KitSwap.MatchMyHome == homeSide);
                team = mine ? KitSwap.MatchMyTeam : KitSwap.MatchOpponent;
                var chosen = mine ? c.MyGk : c.OppGk;
                keeperKit = chosen >= 0 ? KitCache.Get(team, KitCache.GkOffset + chosen) : null;
            }
            else
            {
                Plugin.Log.LogInfo($"[keeper] {(homeSide ? "home" : "away")} keeper (no.{number}): the match's kits aren't known yet — his kit stays FM's");
                return;
            }
            if (keeperKit is not { Source: "k3d" })
            {
                Plugin.Log.LogInfo($"[keeper] team {team}'s keeper (no.{number}): the chosen keeper kit is {(keeperKit == null ? "FM's (Auto)" : "'" + keeperKit.Source + "' colours")}, not the club's own — FM builds it from colours");
                return;
            }
            var resource = Candidates(team).FirstOrDefault(Exists);
            if (resource == null)
            {
                Plugin.Log.LogInfo($"[keeper] team {team}: no goalkeeper texture registered with FM (kit3d_{team}_goalkeeper …) — his colour kit stays");
                return;
            }
            var prop = setup.GetType().GetProperty("licensedTextureResourceID");
            var back = routine.GetType().GetProperty("characterSetup");
            if (prop == null || back == null || !prop.CanWrite || !back.CanWrite)
            {
                Plugin.Log.LogInfo("[keeper] the keeper's setup can't be written — his colour kit stays");
                return;
            }
            prop.SetValue(setup, resource);
            back.SetValue(routine, setup); // the setup is a copy: write it back into the routine
            var check = Refl.Get(Refl.Get(routine, "characterSetup"), "licensedTextureResourceID") as string;
            Plugin.Log.LogInfo($"[keeper] team {team}'s keeper (no.{number}) in his club texture '{resource}'" +
                               (check == resource ? "" : $" — but the setup still reads '{check}'"));
        }

        private static string[] Candidates(long team) =>
            new[] { $"kit3d_{team}_goalkeeper", $"kit3d_{team}_goalkeeper home", $"kit3d_{team}_gk_home", $"kit3d_{team}_gk" };

        /// <summary>SI.Core.ResourcesSubsystem.ResourceExists(key, null) — false when it can't be asked.</summary>
        private static bool Exists(string key)
        {
            if (Known.TryGetValue(key, out var known)) return known;
            var found = false;
            try
            {
                var type = Refl.FindType("SI.Core.ResourcesSubsystem");
                var subsystem = type == null ? null : Ui.FindObjects(type).FirstOrDefault();
                var method = type?.GetMethods(BindingFlags.Public | BindingFlags.Instance)
                    .FirstOrDefault(x => x.Name == "ResourceExists" && x.GetParameters().Length == 2);
                var objType = Refl.FindType("Il2CppSystem.Object");
                if (subsystem != null && method != null && objType != null)
                {
                    var boxed = Activator.CreateInstance(objType, Il2CppInterop.Runtime.IL2CPP.ManagedStringToIl2Cpp(key));
                    found = true.Equals(method.Invoke(subsystem, new[] { boxed, null }));
                }
                else Plugin.Log.LogInfo("[keeper] FM's resource registry not found — keepers keep their colour kits");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[keeper] asking FM for " + key + ": " + (e.InnerException ?? e).Message); }
            Known[key] = found;
            return found;
        }

        private static void Step(object __instance)
        {
            if (_failed) return;
            try
            {
                if (Convert.ToInt32(Refl.Get(__instance, "__1__state") ?? -1) != 0) return;
                var setup = Refl.Get(__instance, "characterSetup");
                if (setup == null) return;
                DressKeeper(__instance, setup);
                _logged++;
                if (_logged > 30) return;
                string V(string name) => Refl.Get(setup, name)?.ToString() ?? "?";
                Plugin.Log.LogInfo($"[gk-probe] slot {Refl.Get(__instance, "kitTextureIndex")}: side {V("teamID")} kit {V("kitType")} keeper={V("IsGoalkeeper")} " +
                                   $"kind={V("EntityKind")} no.{V("shirtNumber")} licensed='{V("licensedTextureResourceID")}'");
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }
    }
}
