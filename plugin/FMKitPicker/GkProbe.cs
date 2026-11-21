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

        /// <summary>Each hooked routine type → the property that holds its MatchCharacterSetup.</summary>
        private static readonly System.Collections.Generic.Dictionary<Type, PropertyInfo> SetupOf = new();
        private static readonly System.Collections.Generic.Dictionary<string, int> Calls = new();

        /// <summary>
        /// 0.12.8: in the user's FM27 the one routine hooked until 0.12.7 never ran (no keeper was ever
        /// dressed, no slot ever logged). Now every coroutine of MatchCharacterFactory that carries a
        /// MatchCharacterSetup is hooked, and every factory method taking one; what FM really calls is
        /// logged, and the factory's API is written to gk-probe-api.txt.
        /// </summary>
        public static void Install(Harmony harmony)
        {
            var factory = Refl.FindType("FM.Match.MatchCharacterFactory");
            if (factory == null) { Plugin.Log.LogInfo("[gk-probe] MatchCharacterFactory not found"); return; }
            var all = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly;
            var api = new System.Text.StringBuilder();
            api.AppendLine($"# FM Kit Picker {PluginInfo.Version} — {factory.FullName}, {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            var step = new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(Step), BindingFlags.Static | BindingFlags.NonPublic));
            var call = new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(Call), BindingFlags.Static | BindingFlags.NonPublic));
            var hooked = new System.Collections.Generic.List<string>();

            api.AppendLine("## methods");
            foreach (var m in factory.GetMethods(all))
            {
                var ps = m.GetParameters();
                api.AppendLine($"  {m.ReturnType.Name} {m.Name}({string.Join(", ", ps.Select(x => x.ParameterType.Name + " " + x.Name))})");
                if (m.IsAbstract || m.ContainsGenericParameters || m.Name.StartsWith("get_") || m.Name.StartsWith("set_")) continue;
                if (!ps.Any(x => IsSetup(x.ParameterType))) continue;
                try { harmony.Patch(m, prefix: call); hooked.Add(m.Name); }
                catch (Exception e) { Plugin.Log.LogWarning($"[gk-probe] could not hook {m.Name}: {e.Message}"); }
            }
            api.AppendLine("## nested types");
            foreach (var t in factory.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic))
            {
                var props = t.GetProperties(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                api.AppendLine($"  {t.Name}: {string.Join(", ", props.Select(x => x.PropertyType.Name + " " + x.Name))}");
                var moveNext = t.GetMethod("MoveNext", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                var setup = props.FirstOrDefault(x => IsSetup(x.PropertyType));
                if (moveNext == null || setup == null) continue;
                try { harmony.Patch(moveNext, prefix: step); SetupOf[t] = setup; hooked.Add($"{t.Name}.{setup.Name}"); }
                catch (Exception e) { Plugin.Log.LogWarning($"[gk-probe] could not hook {t.Name}: {e.Message}"); }
            }
            try { System.IO.File.WriteAllText(System.IO.Path.Combine(Plugin.OutDir, "gk-probe-api.txt"), api.ToString()); } catch { }
            Plugin.Log.LogInfo(hooked.Count == 0
                ? "[gk-probe] no factory routine carries a character setup — keepers keep FM's kit (see gk-probe-api.txt)"
                : $"[gk-probe] watching the match kits being built: {string.Join(", ", hooked)} (FM's API → gk-probe-api.txt)");
        }

        /// <summary>FM's per-character setup (MatchCharacterSetup): the type with licensedTextureResourceID.</summary>
        private static bool IsSetup(Type t)
        {
            if (t.IsByRef) t = t.GetElementType()!;
            return t.GetProperty("licensedTextureResourceID") != null || t.GetField("licensedTextureResourceID") != null;
        }

        /// <summary>A factory method handed a character setup: logged, and a keeper's setup dressed in place.</summary>
        private static void Call(MethodBase __originalMethod, object[] __args)
        {
            if (_failed) return;
            try
            {
                var name = __originalMethod.Name;
                int n;
                lock (Calls) { Calls.TryGetValue(name, out n); Calls[name] = ++n; }
                if (n == 1) Plugin.Log.LogInfo($"[gk-probe] FM builds a character through {name}");
                for (var i = 0; i < __args.Length; i++)
                {
                    var setup = __args[i];
                    if (setup == null || !IsSetup(setup.GetType())) continue;
                    if (Dress(setup, name)) __args[i] = setup;
                    LogSlot(name, setup);
                }
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }

        /// <summary>A new match: log again.</summary>
        public static void Reset() { _logged = 0; lock (Calls) Calls.Clear(); FmResources.Forget(); }

        
        /// <summary>A keeper whose chosen kit is his club's own texture gets it as his licensed kit.</summary>
        private static bool Dress(object setup, string via)
        {
            if (!true.Equals(Refl.Get(setup, "IsGoalkeeper"))) return false;
            if (Refl.Get(setup, "licensedTextureResourceID") is string already && already.Length > 0) return false;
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
                return false;
            }
            var kind = TextureFor(team, keeperKit);
            if (kind == null)
            {
                Plugin.Log.LogInfo($"[keeper] team {team}'s keeper (no.{number}): the chosen keeper kit is {(keeperKit == null ? "FM's (Auto)" : "'" + keeperKit.Source + "' colours")}" +
                                   " and the club has no 3D keeper texture in those colours — FM builds it from colours");
                return false;
            }
            var tried = KitImages.PackResources(team, kind).Concat(KitFiles.KeeperResources(team, kind)).Distinct().ToList();
            var resource = tried.FirstOrDefault(Exists);
            if (resource == null)
            {
                Plugin.Log.LogInfo($"[keeper] team {team}: FM has no keeper texture '{kind}' registered (tried {string.Join(", ", tried)}) — his colour kit stays." +
                                   $" Texture file: {KitImages.Texture3dOf(team, kind) ?? "none"}");
                return false;
            }
            var prop = setup.GetType().GetProperty("licensedTextureResourceID");
            if (prop != null && prop.CanWrite) prop.SetValue(setup, resource);
            else if (setup.GetType().GetField("licensedTextureResourceID") is { } field) field.SetValue(setup, resource);
            else
            {
                Plugin.Log.LogInfo("[keeper] the keeper's setup can't be written — his colour kit stays");
                return false;
            }
            Plugin.Log.LogInfo($"[keeper] team {team}'s keeper (no.{number}) in his club texture '{resource}' ({via})");
            return true;
        }

        /// <summary>
        /// The registered keeper texture a club's keeper wears in this match (the picker's choice, else
        /// FM's keeper kit when the club has a texture in its colours), or null — for a lookup that
        /// names the club and asks for its keeper kit (KitSwap).
        /// </summary>
        public static string? KeeperResource(long team)
        {
            KitLook? keeperKit = null;
            if (MatchKits.Mine is { } m && m.Team == team) keeperKit = m.Gk;
            else if (MatchKits.Theirs is { } t && t.Team == team) keeperKit = t.Gk;
            else if (ScreenWatch.Choice is { } c && (team == KitSwap.MatchMyTeam || team == KitSwap.MatchOpponent))
            {
                var chosen = team == KitSwap.MatchMyTeam ? c.MyGk : c.OppGk;
                keeperKit = chosen >= 0 ? KitCache.Get(team, KitCache.GkOffset + chosen) : null;
            }
            else if (team != KitSwap.MatchMyTeam && team != KitSwap.MatchOpponent) return null;
            var kind = TextureFor(team, keeperKit);
            return kind == null ? null : KitImages.PackResources(team, kind).Concat(KitFiles.KeeperResources(team, kind)).Distinct().FirstOrDefault(Exists);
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

        private static bool Exists(string key) => FmResources.Exists(key) == true;

        private static void Step(object __instance)
        {
            if (_failed) return;
            try
            {
                if (Convert.ToInt32(Refl.Get(__instance, "__1__state") ?? -1) != 0) return;
                if (!SetupOf.TryGetValue(__instance.GetType(), out var prop)) return;
                var setup = prop.GetValue(__instance);
                if (setup == null) return;
                var name = __instance.GetType().Name;
                int n;
                lock (Calls) { Calls.TryGetValue(name, out n); Calls[name] = ++n; }
                if (n == 1) Plugin.Log.LogInfo($"[gk-probe] FM builds a character through {name}");
                if (Dress(setup, name))
                {
                    if (prop.CanWrite) prop.SetValue(__instance, setup); // the setup is a copy: write it back into the routine
                    var check = Refl.Get(prop.GetValue(__instance), "licensedTextureResourceID") as string;
                    if (string.IsNullOrEmpty(check)) Plugin.Log.LogInfo($"[keeper] … but {name}'s setup still reads '{check}'");
                }
                LogSlot(name, setup);
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }

        private static void LogSlot(string via, object setup)
        {
            if (++_logged > 30) return;
            string V(string name) => Refl.Get(setup, name)?.ToString() ?? "?";
            Plugin.Log.LogInfo($"[gk-probe] {via}: side {V("teamID")} kit {V("kitType")} keeper={V("IsGoalkeeper")} " +
                               $"kind={V("EntityKind")} no.{V("shirtNumber")} licensed='{V("licensedTextureResourceID")}'");
        }
    }
}
