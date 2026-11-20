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
    /// keeper texture (k3d_&lt;id&gt;_goalkeeper → pictures/club/&lt;id&gt;/kit_textures/goalkeeper), a
    /// per-club pack's 3d\config.xml its three (1093_gk_home_kit … — the names are read from the
    /// file, KitImages.PackResources). When the keeper kit chosen in the picker is the club's own
    /// ("Club"), or FM's own keeper kit (Auto included) and the club has a texture in its colours
    /// (0.12.2), the keeper's setup gets that resource before the routine runs — FM then loads it
    /// like an outfield kit, number included. Only a resource FM's ResourcesSubsystem says exists is used; otherwise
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
            var kind = TextureFor(team, keeperKit);
            if (kind == null)
            {
                Plugin.Log.LogInfo($"[keeper] team {team}'s keeper (no.{number}): the chosen keeper kit is {(keeperKit == null ? "FM's (Auto)" : "'" + keeperKit.Source + "' colours")}" +
                                   " and the club has no 3D keeper texture in those colours — FM builds it from colours");
                return;
            }
            var tried = KitImages.PackResources(team, kind).Concat(KitFiles.KeeperResources(team, kind)).Distinct().ToList();
            var resource = tried.FirstOrDefault(Exists);
            if (resource == null)
            {
                Plugin.Log.LogInfo($"[keeper] team {team}: FM has no keeper texture '{kind}' registered (tried {string.Join(", ", tried)}) — his colour kit stays." +
                                   $" Texture file: {KitImages.Texture3dOf(team, kind) ?? "none"}");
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

        /// <summary>
        /// Which of the club's 3D keeper textures he wears, or null: the one chosen in the picker; for
        /// FM's own keeper kit (Auto, or one of FM's three) the club's texture in the same colours —
        /// it's that kit, drawn for real (Auto: FM's one keeper kit, else the first texture). A colour
        /// alternative stays colours.
        /// </summary>
        private static string? TextureFor(long team, KitLook? chosen)
        {
            var kinds = new[] { "gk_home", "gk_away", "gk_third" }.Where(k => KitImages.Texture3dOf(team, k) != null).ToList();
            if (kinds.Count == 0) return null;
            if (chosen is { Source: "k3d" }) return chosen.Texture is { } t && kinds.Contains(t) ? t : kinds.Contains("gk_home") ? "gk_home" : kinds[0];
            if (chosen != null && chosen.Source != "fm" && chosen.Source != "match") return null; // a colour alternative
            var colours = chosen ?? KitCache.Get(team, KitCache.GkOffset);
            var same = colours == null ? null : kinds.FirstOrDefault(k => KitImages.SampleTexture(KitImages.Texture3dOf(team, k)!) is { } look
                                                                        && GoalkeeperAlternatives.Distance(look.Shirt, colours.Shirt) <= 20);
            // Auto, with no texture in FM's colours: the club's first keeper kit — FM's colour kits
            // aren't offered beside a club's own (0.12.6).
            return same ?? (chosen == null ? kinds[0] : null);
        }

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
