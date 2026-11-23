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
        /// MatchCharacterSetup is hooked (_CreateMatchCharacter, _RenderPendingKits …); what FM really
        /// runs is logged, and the factory's API is written to gk-probe-api.txt.
        /// </summary>
        public static void Install(Harmony harmony)
        {
            var factory = Refl.FindType("FM.Match.MatchCharacterFactory");
            if (factory == null) { Plugin.Log.LogInfo("[gk-probe] MatchCharacterFactory not found"); return; }
            var all = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly;
            var api = new System.Text.StringBuilder();
            api.AppendLine($"# FM Kit Picker {PluginInfo.Version} — {factory.FullName}, {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            var step = new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(Step), BindingFlags.Static | BindingFlags.NonPublic));
            var hooked = new System.Collections.Generic.List<string>();

            // 0.12.9: methods are only LISTED, never hooked — 0.12.8's prefix on the factory's methods
            // crashed FM (RandomiseCharacter takes the setup by reference; Il2CppInterop's
            // trampoline read it as an object → AccessViolation). Only coroutines (objects) are hooked.
            api.AppendLine("## methods");
            foreach (var m in factory.GetMethods(all))
                api.AppendLine($"  {m.ReturnType.Name} {m.Name}({string.Join(", ", m.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name))})");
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
            // 0.12.11: FM27 builds a match's players in bulk — CreateMatchCharacters keeps every prepared
            // character (PreparedCharacter.Setup) in _prepared_5__3, then CreateKits gets the built
            // players (characters) and loads their licensed kits. Both lists hold OBJECTS, so a keeper's
            // setup is dressed on the object itself before the kits are loaded.
            var list = new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(ListStep), BindingFlags.Static | BindingFlags.NonPublic));
            foreach (var t in factory.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic))
            {
                if (SetupOf.ContainsKey(t)) continue;
                var moveNext = t.GetMethod("MoveNext", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                if (moveNext == null) continue;
                var lists = t.GetProperties(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance)
                    .Where(x => x.PropertyType.IsGenericType && x.PropertyType.Name.StartsWith("Il2CppReferenceArray")
                                && x.PropertyType.GetGenericArguments()[0] is { } e && (e.Name == "Player" || SetupProp(e) != null))
                    .ToList();
                if (lists.Count == 0) continue;
                foreach (var l in lists)
                {
                    var e = l.PropertyType.GetGenericArguments()[0];
                    api.AppendLine($"## {t.Name}.{l.Name}: {e.FullName} — {string.Join(", ", e.GetProperties(BindingFlags.Public | BindingFlags.Instance).Select(x => x.PropertyType.Name + " " + x.Name))}");
                }
                try { harmony.Patch(moveNext, prefix: list); ListsOf[t] = lists; hooked.Add($"{t.Name}[{string.Join(", ", lists.Select(x => x.Name))}]"); }
                catch (Exception e) { Plugin.Log.LogWarning($"[gk-probe] could not hook {t.Name}: {e.Message}"); }
            }
            // 0.12.13: FM ignores a keeper's licensed texture (0.12.11 set it on both keepers and they
            // still wore colours), so once CreateKits is done the keeper's texture is put on his kit
            // slot with FM's own ApplyLicensedKit — the call FM makes for an outfield licensed kit.
            var kits = factory.GetNestedTypes(BindingFlags.Public | BindingFlags.NonPublic).FirstOrDefault(t => t.Name.Contains("_CreateKits_d__"));
            var kitsMove = kits?.GetMethod("MoveNext", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            _apply = factory.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance).FirstOrDefault(m => m.Name == "ApplyLicensedKit" && m.GetParameters().Length == 4);
            _getTexture = factory.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance).FirstOrDefault(m => m.Name == "GetLicensedKitTexture" && m.GetParameters().Length == 1);
            if (kitsMove != null && _apply != null)
            {
                try
                {
                    // 0.12.20: a prefix too — FM renders the numbers between frames (OnRenderKitNumberCompleted),
                    // so the copy taken after the last step but one could still be empty.
                    harmony.Patch(kitsMove,
                        prefix: new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(KitsStepping), BindingFlags.Static | BindingFlags.NonPublic)),
                        postfix: new HarmonyMethod(typeof(GkProbe).GetMethod(nameof(KitsStepped), BindingFlags.Static | BindingFlags.NonPublic)));
                    hooked.Add($"{kits!.Name} (keeper kits put on with ApplyLicensedKit)");
                }
                catch (Exception e) { Plugin.Log.LogWarning($"[gk-probe] could not hook the end of {kits!.Name}: {e.Message}"); }
            }
            else Plugin.Log.LogInfo("[gk-probe] CreateKits / ApplyLicensedKit not found — keepers keep FM's kit");
            try { System.IO.File.WriteAllText(System.IO.Path.Combine(Plugin.OutDir, "gk-probe-api.txt"), api.ToString()); } catch { }
            Plugin.Log.LogInfo(hooked.Count == 0
                ? "[gk-probe] no factory routine carries a character setup — keepers keep FM's kit (see gk-probe-api.txt)"
                : $"[gk-probe] watching the match kits being built: {string.Join(", ", hooked)} (FM's API → gk-probe-api.txt)");
        }

        private static readonly System.Collections.Generic.Dictionary<Type, System.Collections.Generic.List<PropertyInfo>> ListsOf = new();
        private static readonly System.Collections.Generic.Dictionary<Type, PropertyInfo?> ItemSetup = new();

        /// <summary>A type's own writable MatchCharacterSetup property (PreparedCharacter.Setup), or null.</summary>
        private static PropertyInfo? SetupProp(Type t) =>
            t.GetProperties(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance)
             .FirstOrDefault(x => IsSetup(x.PropertyType) && x.CanRead && x.CanWrite);

        /// <summary>
        /// Each step of a routine holding a list of characters: every keeper's setup on those objects
        /// gets his club's texture (Dress skips anyone already dressed or not a keeper).
        /// </summary>
        private static void ListStep(object __instance)
        {
            if (_failed) return;
            try
            {
                if (!ListsOf.TryGetValue(__instance.GetType(), out var lists)) return;
                var routine = __instance.GetType().Name;
                foreach (var l in lists)
                {
                    foreach (var item in Refl.Items(l.GetValue(__instance)))
                    {
                        if (item == null) continue;
                        var t = item.GetType();
                        PropertyInfo? prop;
                        lock (ItemSetup)
                            if (!ItemSetup.TryGetValue(t, out prop))
                            {
                                ItemSetup[t] = prop = SetupProp(t);
                                Plugin.Log.LogInfo(prop != null
                                    ? $"[gk-probe] {routine}.{l.Name}: each {t.Name} holds its setup in .{prop.Name}"
                                    : $"[gk-probe] {routine}.{l.Name}: {t.Name} has no setup of its own — props: " +
                                      string.Join(", ", t.GetProperties(BindingFlags.Public | BindingFlags.Instance).Select(x => x.PropertyType.Name + " " + x.Name).Take(40)));
                            }
                        if (prop == null) continue;
                        var setup = prop.GetValue(item);
                        if (setup == null) continue;
                        var via = $"{routine}.{l.Name}";
                        int n;
                        lock (Calls) { Calls.TryGetValue(via, out n); Calls[via] = ++n; }
                        if (n == 1) Plugin.Log.LogInfo($"[gk-probe] FM builds the characters through {via}");
                        if (Dress(setup, via))
                        {
                            prop.SetValue(item, setup); // the setup is a copy: put it back on the object
                            var back = Refl.Get(prop.GetValue(item), "licensedTextureResourceID") as string;
                            Once($"[keeper] {via}: the {t.Name} now reads '{back ?? "?"}'");
                        }
                        LogSlot(via, setup);
                    }
                }
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }

        private static MethodInfo? _apply, _getTexture;
        /// <summary>The keeper resources set this match → the texture file each one names.</summary>
        private static readonly System.Collections.Generic.Dictionary<string, string?> Dressed = new();
        private static readonly System.Collections.Generic.Dictionary<(bool home, int number), (string resource, string? file)> ByKeeper = new();

        /// <summary>
        /// After a CreateKits step: once it has finished (MoveNext false), every keeper whose setup
        /// carries one of our keeper resources gets that texture on his kit slot (ApplyLicensedKit:
        /// FM's texture if it loaded it, else the PNG read from disk; his own number texture).
        /// </summary>
        private static void KitsStepping(object __instance) => KeepNumbers(__instance);

        private static void KitsStepped(object __instance, bool __result)
        {
            // 0.12.15: in the user's 0.12.14 game this never put a kit on and never said why —
            // so every step is noted (once per state), the routine is kept for a late try from the
            // line-up screen, and a finished one is tried at once.
            try
            {
                _lastKits = __instance;
                var state = Refl.Get(__instance, "__1__state");
                Once($"[gk-probe] CreateKits step: state {state}, {(__result ? "goes on" : "finished")}");
            }
            catch { }
            if (__result) { KeepNumbers(__instance); return; }
            PutOnKeeperKits(__instance, "CreateKits finished");
        }

        /// <summary>
        /// 0.12.18: by the time CreateKits finishes, FM has released its number textures (the user's
        /// 0.12.17 log: every keeper "can't put on … number texture" — destroyed). Each step, while
        /// they live, a keeper's number is copied into a render texture of our own.
        /// </summary>
        private static readonly System.Collections.Generic.Dictionary<int, object> NumberCopies = new();
        private static bool _copyFailed;

        private static void KeepNumbers(object routine)
        {
            if (_copyFailed) return;
            try
            {
                var chars = Refl.Items(Refl.Get(routine, "characters")).ToList();
                var numbers = Refl.Items(Refl.Get(routine, "_numberTextures_5__5")).ToList();
                if (numbers.Count == 0) return;
                for (var i = 0; i < chars.Count; i++)
                {
                    var setup = chars[i] == null ? null : Refl.Get(chars[i]!, "Setup");
                    if (setup == null || !true.Equals(Refl.Get(setup, "IsGoalkeeper"))) continue;
                    var slot = Convert.ToInt32(Refl.Get(chars[i]!, "KitTextureIndex") ?? -1);
                    // 0.12.20: which list index is a keeper's number isn't known (the list is as long as the
                    // characters, its index may be the character's or his kit slot's) — both are kept, and
                    // the one with a number drawn in it is used.
                    foreach (var (key, at) in new[] { (i, i), (1000 + slot, slot) })
                    {
                        var num = at >= 0 && at < numbers.Count ? numbers[at] : null;
                        if (num == null || !Ui.Alive(num)) continue;
                        int w = Convert.ToInt32(Refl.Get(num, "width") ?? 0), h = Convert.ToInt32(Refl.Get(num, "height") ?? 0);
                        if (w <= 0 || h <= 0) continue;
                        if (!NumberCopies.TryGetValue(key, out var copy) || !Ui.Alive(copy))
                        {
                            copy = Activator.CreateInstance(Ui.T("UnityEngine.RenderTexture"), w, h, 0)!;
                            Ui.Set(copy, "hideFlags", Enum.ToObject(Ui.T("UnityEngine.HideFlags"), 32)); // DontUnloadUnusedAsset
                            NumberCopies[key] = copy;
                        }
                        Blit(num, copy);
                    }
                }
            }
            catch (Exception e) { _copyFailed = true; Plugin.Log.LogWarning("[keeper] copying the keepers' numbers: " + (e.InnerException ?? e).Message); }
        }

        private static void Blit(object from, object to) =>
            Ui.T("UnityEngine.Graphics").GetMethod("Blit", new[] { Ui.T("UnityEngine.Texture"), Ui.T("UnityEngine.RenderTexture") })?.Invoke(null, new[] { from, to });

        /// <summary>
        /// How much is drawn in a texture: the share of its pixels (read at 64×64) that differ from
        /// its corner. A number texture with nothing in it reads 0. Null when it can't be read.
        /// </summary>
        private static double? Ink(object tex)
        {
            object? small = null, cpu = null;
            var rtType = Ui.T("UnityEngine.RenderTexture");
            var active = rtType.GetProperty("active", BindingFlags.Public | BindingFlags.Static);
            var prev = active?.GetValue(null);
            try
            {
                small = Activator.CreateInstance(rtType, 64, 64, 0)!;
                Blit(tex, small);
                active!.SetValue(null, small);
                cpu = Activator.CreateInstance(Ui.T("UnityEngine.Texture2D"), 64, 64)!;
                var rect = Activator.CreateInstance(Ui.T("UnityEngine.Rect"), 0f, 0f, 64f, 64f)!;
                cpu.GetType().GetMethod("ReadPixels", new[] { Ui.T("UnityEngine.Rect"), typeof(int), typeof(int) })!.Invoke(cpu, new object[] { rect, 0, 0 });
                var px = Refl.Items(cpu.GetType().GetMethod("GetPixels32", Type.EmptyTypes)!.Invoke(cpu, null)).ToList();
                if (px.Count == 0) return null;
                int C(object? p, string f) => Convert.ToInt32(Refl.Get(p, f) ?? 0);
                int r0 = C(px[0], "r"), g0 = C(px[0], "g"), b0 = C(px[0], "b"), a0 = C(px[0], "a");
                var drawn = px.Count(p => Math.Abs(C(p, "r") - r0) + Math.Abs(C(p, "g") - g0) + Math.Abs(C(p, "b") - b0) + Math.Abs(C(p, "a") - a0) > 60);
                return drawn / (double)px.Count;
            }
            catch (Exception e) { Once("[keeper] reading a number texture back: " + (e.InnerException ?? e).Message); return null; }
            finally
            {
                try { active?.SetValue(null, prev); } catch { }
                try { if (small != null) rtType.GetMethod("Release", Type.EmptyTypes)?.Invoke(small, null); } catch { }
                try { if (cpu != null) Ui.T("UnityEngine.Object").GetMethod("Destroy", new[] { Ui.T("UnityEngine.Object") })?.Invoke(null, new[] { cpu }); } catch { }
            }
        }

        /// <summary>A keeper's number texture: of FM's live ones and our copies, the first with a number drawn in it.</summary>
        private static (object? tex, string from) KeeperNumber(System.Collections.Generic.List<object?> numbers, int i, int slot, object? number)
        {
            var found = new System.Collections.Generic.List<(object tex, string from)>();
            void Add(object? t, string from) { if (t != null && Ui.Alive(t)) found.Add((t, from)); }
            Add(i < numbers.Count ? numbers[i] : null, $"FM's no.{i}");
            Add(slot >= 0 && slot < numbers.Count ? numbers[slot] : null, $"FM's no.{slot}");
            Add(NumberCopies.TryGetValue(i, out var a) ? a : null, $"copy of no.{i}");
            Add(NumberCopies.TryGetValue(1000 + slot, out var b) ? b : null, $"copy of no.{slot}");
            if (found.Count == 0) return (null, "none");
            var inks = found.Select(f => (f.tex, f.from, ink: Ink(f.tex))).ToList();
            Once($"[keeper] no.{number}: number textures — " + string.Join(", ", inks.Select(x => $"{x.from} {(x.ink is { } v ? $"{v:P1} drawn" : "unread")}")));
            var best = inks.Where(x => x.ink > 0.005).OrderByDescending(x => x.ink).FirstOrDefault();
            return best.tex != null ? (best.tex, best.from) : (found[0].tex, found[0].from + ", nothing drawn");
        }

        private static object? _lastKits;
        private static bool _putOn;

        /// <summary>The line-up screen: the kits are built by now — the keepers' textures go on if they haven't.</summary>
        public static void PutOnLate()
        {
            if (_putOn) return;
            if (_lastKits == null) { Once("[keeper] line-up screen: no CreateKits routine was seen this match — keepers keep FM's kit"); return; }
            PutOnKeeperKits(_lastKits, "line-up screen");
        }

        private static void PutOnKeeperKits(object __instance, string when)
        {
            try
            {
                var factory = Refl.Get(__instance, "__4__this");
                var desc = Refl.Get(__instance, "_renderTextureDescriptor_5__3");
                var chars = Refl.Items(Refl.Get(__instance, "characters")).ToList();
                var numbers = Refl.Items(Refl.Get(__instance, "_numberTextures_5__5")).ToList();
                if (factory == null || desc == null || _apply == null) { Once($"[keeper] {when}: CreateKits' factory {(factory == null ? "missing" : "ok")}, texture layout {(desc == null ? "missing" : "ok")} — keepers keep FM's kit"); return; }
                for (var i = 0; i < chars.Count; i++)
                {
                    var item = chars[i];
                    if (item == null) continue;
                    var setup = Refl.Get(item, "Setup");
                    if (setup == null || !true.Equals(Refl.Get(setup, "IsGoalkeeper"))) continue;
                    var resource = Refl.Get(setup, "licensedTextureResourceID") as string;
                    string? file;
                    bool ours;
                    lock (Dressed) { file = null; ours = !string.IsNullOrEmpty(resource) && Dressed.TryGetValue(resource!, out file); }
                    if (!ours)
                    {
                        var home = Convert.ToInt32(Refl.Get(setup, "teamID") ?? -1) == 0;
                        var no = Convert.ToInt32(Refl.Get(setup, "shirtNumber") ?? -1);
                        (string resource, string? file) known;
                        lock (Dressed) ours = ByKeeper.TryGetValue((home, no), out known);
                        if (!ours) { Once($"[keeper] {when}: keeper no.{no} reads '{resource ?? "?"}' and wasn't dressed by the plugin — FM's kit stays"); continue; }
                        resource = known.resource;
                        file = known.file;
                    }
                    var slot = Convert.ToInt32(Refl.Get(item, "KitTextureIndex") ?? -1);
                    var number = Refl.Get(setup, "shirtNumber");
                    object? tex = null;
                    try { tex = _getTexture?.Invoke(factory, new object[] { resource }); } catch { tex = null; }
                    var from = "FM's";
                    if (tex == null || !Ui.Alive(tex)) { tex = Ui.Texture(file); from = "the file"; }
                    var (num, numFrom) = KeeperNumber(numbers, i, slot, number);
                    if (tex == null || slot < 0 || num == null || !Ui.Alive(num))
                    {
                        Once($"[keeper] no.{number}: can't put on {resource} — texture {(tex == null ? "missing" : "ok")}, slot {slot}, number texture {(num == null ? "missing" : Ui.Alive(num) ? "ok" : "released")} ({numbers.Count} for {chars.Count} characters)");
                        continue;
                    }
                    _apply.Invoke(factory, new[] { tex, slot, desc, num });
                    _putOn = true;
                    Once($"[keeper] no.{number}: {resource} put on kit slot {slot} with ApplyLicensedKit ({from} texture, number: {numFrom}, {when})");
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[keeper] putting the keeper kits on (FM's stay): " + (e.InnerException ?? e).Message); }
        }

        /// <summary>FM's per-character setup (MatchCharacterSetup): the type with licensedTextureResourceID.</summary>
        private static bool IsSetup(Type t)
        {
            if (t.IsByRef) t = t.GetElementType()!;
            return t.GetProperty("licensedTextureResourceID") != null || t.GetField("licensedTextureResourceID") != null;
        }

        /// <summary>A new match: log again.</summary>
        public static void Reset() { _logged = 0; lock (Calls) Calls.Clear(); lock (Said) Said.Clear(); lock (Dressed) { Dressed.Clear(); ByKeeper.Clear(); } _lastKits = null; _putOn = false; NumberCopies.Clear(); FmResources.Forget(); }

        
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
                Once($"[keeper] {(homeSide ? "home" : "away")} keeper (no.{number}): the match's kits aren't known yet — his kit stays FM's");
                return false;
            }
            var kind = TextureFor(team, keeperKit);
            if (kind == null)
            {
                Once($"[keeper] team {team}'s keeper (no.{number}): the chosen keeper kit is {(keeperKit == null ? "FM's (Auto)" : "'" + keeperKit.Source + "' colours")}" +
                                   " and the club has no 3D keeper texture in those colours — FM builds it from colours");
                return false;
            }
            var tried = KitImages.PackResources(team, kind).Concat(KitFiles.KeeperResources(team, kind)).Distinct().ToList();
            var resource = tried.FirstOrDefault(Exists);
            if (resource == null)
            {
                Once($"[keeper] team {team}: FM has no keeper texture '{kind}' registered (tried {string.Join(", ", tried)}) — his colour kit stays." +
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
            lock (Dressed)
            {
                Dressed[resource] = KitImages.Texture3dOf(team, kind);
                // 0.12.17: FM empties a keeper's licensedTextureResourceID inside CreateKits (the user's
                // log: "reads ''" once it finished), so he is found again by side + shirt number.
                ByKeeper[(homeSide, Convert.ToInt32(number ?? -1))] = (resource, KitImages.Texture3dOf(team, kind));
            }
            Once($"[keeper] team {team}'s keeper (no.{number}) in his club texture '{resource}' ({via})");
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
                if (!SetupOf.TryGetValue(__instance.GetType(), out var prop)) return;
                // A routine's own setup (characterSetup) is dressed as it starts; a setup it holds in a
                // local (_RenderPendingKits' _characterSetup_5__2, one per pending kit) at every step.
                if (prop.Name == "characterSetup" && Convert.ToInt32(Refl.Get(__instance, "__1__state") ?? -1) != 0) return;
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
                    if (string.IsNullOrEmpty(check)) Once($"[keeper] … but {name}'s setup still reads '{check}'");
                }
                LogSlot(name, setup);
            }
            catch (Exception e) { _failed = true; Plugin.Log.LogWarning("[gk-probe] " + (e.InnerException ?? e).Message); }
        }

        private static readonly System.Collections.Generic.HashSet<string> Said = new();

        /// <summary>A keeper line once per match — a routine can run its step many times.</summary>
        private static void Once(string line)
        {
            lock (Said) if (!Said.Add(line)) return;
            Plugin.Log.LogInfo(line);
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
