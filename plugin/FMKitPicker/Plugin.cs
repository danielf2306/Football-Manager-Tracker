using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using HarmonyLib;

namespace FMKitPicker
{
    public static class PluginInfo
    {
        public const string Guid = "com.fmstats.kitpicker";
        public const string Name = "FM Kit Picker";
        public const string Version = "0.1.0";
    }

    /// <summary>
    /// Choose both teams' kits on FM27's pre-match line-up screen.
    ///
    /// 0.1 is the PROBE: it changes nothing in the game. On the line-up screen
    /// (FM.Match.TeamLineupState.OnStateEnter) it writes what FM chose for this
    /// match — the MatchEnvironmentSetup the engine hands over
    /// (homeTeamKit / awayTeamKit: kitType Home/Away/Third/Generic + every
    /// colour and style) — and which licensed kit textures exist for each team
    /// (KitMaterials.TryGetLicensedKitTextureResourceID). That is what the
    /// picker itself (0.2) gets built from.
    ///
    /// Output: BepInEx/FMKitPicker/kit-probe-&lt;timestamp&gt;.txt
    /// </summary>
    [BepInPlugin(PluginInfo.Guid, PluginInfo.Name, PluginInfo.Version)]
    public class Plugin : BasePlugin
    {
        internal static new ManualLogSource Log = null!;
        internal static string OutDir = "";

        private ConfigEntry<bool> _enabled = null!;
        private ConfigEntry<bool> _hookEnvironment = null!;

        public override void Load()
        {
            Log = base.Log;
            _enabled = Config.Bind("General", "Enabled", true,
                "Master switch. false = the plugin does nothing.");
            _hookEnvironment = Config.Bind("Probe", "LogEnvironmentSetupCalls", true,
                "Log each time the match engine hands over the kits (GetEnvironmentSetup). Read-only.");
            if (!_enabled.Value) { Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} disabled in config"); return; }

            OutDir = Directory.CreateDirectory(Path.Combine(Paths.BepInExRootPath, "FMKitPicker")).FullName;
            var harmony = new Harmony(PluginInfo.Guid);
            KitProbe.Install(harmony, _hookEnvironment.Value);
            Log.LogInfo($"{PluginInfo.Name} {PluginInfo.Version} loaded (probe — reads only) → {OutDir}");
        }
    }

    internal static class KitProbe
    {
        private const string LineupState = "FM.Match.TeamLineupState";
        private const string EnvWrapper = "FM.GamePlugin.Bindings.MarshallingWrappers+SI_Match_IPluginMatchInterface_NativeWrapper";
        private const string KitMaterials = "FM.Graphics.CharacterBuilder.KitCreator.KitMaterials";
        private const string KitTypeEnum = "FM.Graphics.GraphicsUtils+KitType";
        private const string CharacterFactory = "FM.Match.MatchCharacterFactory";

        private static int _envCalls;

        public static void Install(Harmony harmony, bool hookEnvironment)
        {
            var enter = Refl.Method(LineupState + ":OnStateEnter");
            if (enter == null) Plugin.Log.LogWarning($"{LineupState}.OnStateEnter not found — an FM update changed it?");
            else harmony.Patch(enter, postfix: Hook(nameof(OnLineupEnter)));

            if (hookEnvironment)
            {
                var env = Refl.Method(EnvWrapper + ":GetEnvironmentSetup");
                if (env == null) Plugin.Log.LogWarning("GetEnvironmentSetup not found");
                else harmony.Patch(env, postfix: Hook(nameof(OnEnvironmentSetup)));
            }

            // What the picker will need later — reported now, so one run tells us.
            Report("line-up screen", enter != null);
            Report("engine kit hand-over (GetEnvironmentSetup)", Refl.Method(EnvWrapper + ":GetEnvironmentSetup") != null);
            Report("licensed kit lookup", Refl.Method(KitMaterials + ":TryGetLicensedKitTextureResourceID") != null);
            Report("kit type enum", Refl.FindType(KitTypeEnum) != null);
            Report("re-render a player's kit (MatchCharacterFactory.RerenderPlayerKit)", Refl.Method(CharacterFactory + ":RerenderPlayerKit") != null);
        }

        private static HarmonyMethod Hook(string name) =>
            new(typeof(KitProbe).GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic));

        private static void Report(string what, bool found) =>
            Plugin.Log.LogInfo($"[probe] {(found ? "found" : "MISSING")}: {what}");

        private static void OnEnvironmentSetup()
        {
            _envCalls++;
            Plugin.Log.LogInfo($"[probe] engine handed over the match kits (GetEnvironmentSetup call #{_envCalls}) at {DateTime.Now:HH:mm:ss}");
        }

        private static void OnLineupEnter(object __instance)
        {
            try
            {
                var isHome = Refl.Get(__instance, "m_isHomeTeam");
                var controller = Refl.Get(__instance, "Controller");
                var setup = Refl.Get(controller, "Setup");
                var env = Refl.Get(setup, "Environment");
                var home = Refl.Get(env, "homeTeamKit");
                var away = Refl.Get(env, "awayTeamKit");

                var sb = new StringBuilder();
                sb.AppendLine($"# FM Kit Picker probe — line-up screen, {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                sb.AppendLine($"# state m_isHomeTeam = {isHome}");
                sb.AppendLine($"# GetEnvironmentSetup calls so far: {_envCalls}");
                sb.AppendLine();
                Dumper.Write(sb, "Setup.UniqueIds", Refl.Get(setup, "UniqueIds"), 2);
                Dumper.Write(sb, "Setup.MatchInfo", Refl.Get(setup, "MatchInfo"), 2);
                sb.AppendLine();
                Dumper.Write(sb, "homeTeamKit", home, 4);
                sb.AppendLine();
                Dumper.Write(sb, "awayTeamKit", away, 4);
                sb.AppendLine();
                sb.AppendLine("## Licensed kit textures (KitMaterials.TryGetLicensedKitTextureResourceID)");
                foreach (var (label, kit) in new[] { ("home team", home), ("away team", away) })
                {
                    var teamId = Refl.Get(kit, "teamID");
                    sb.AppendLine($"  {label} (teamID {teamId}):");
                    foreach (var kt in new[] { "Home", "Away", "Third", "Generic" })
                        sb.AppendLine($"    {kt,-8} → {LicensedKit(teamId, kt)}");
                }
                sb.AppendLine();
                sb.AppendLine("## Member names (where the players' kits live — for 0.2)");
                Dumper.Names(sb, "Controller", controller);
                Dumper.Names(sb, "Controller.Match", Refl.Get(controller, "Match"));
                Dumper.Names(sb, "Setup", setup);

                var file = Path.Combine(Plugin.OutDir, $"kit-probe-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
                File.WriteAllText(file, sb.ToString(), Encoding.UTF8);
                Plugin.Log.LogInfo($"[probe] line-up screen: home kit {KitSummary(home)}, away kit {KitSummary(away)} → {Path.GetFileName(file)}");
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("[probe] line-up read failed (game unaffected): " + e);
            }
        }

        private static string KitSummary(object? teamKit) =>
            teamKit == null ? "?" : $"team {Refl.Get(teamKit, "teamID")} kitType {Refl.Get(teamKit, "kitType")} shirt {Refl.Get(Refl.Get(teamKit, "playerKit"), "shirtBackgroundColor")}";

        private static string LicensedKit(object? teamId, string kitType)
        {
            try
            {
                var m = Refl.Method(KitMaterials + ":TryGetLicensedKitTextureResourceID");
                var et = Refl.FindType(KitTypeEnum);
                if (m == null || et == null || teamId == null) return "(lookup unavailable)";
                var args = new object?[] { Convert.ToInt64(teamId), Enum.Parse(et, kitType), null };
                var ok = (bool)m.Invoke(null, args)!;
                return ok ? $"yes: {args[2]}" : "none";
            }
            catch (Exception e) { return "error: " + (e.InnerException ?? e).Message; }
        }
    }

    /// <summary>Writes fields / properties of game objects (Il2Cpp structs and objects) as text.</summary>
    internal static class Dumper
    {
        private static readonly HashSet<string> Skip = new(StringComparer.Ordinal)
        {
            "Pointer", "ObjectClass", "WasCollected", "isWrapped", "pooledPtr", "gcHandle",
        };

        public static void Write(StringBuilder sb, string name, object? o, int depth, int indent = 0)
        {
            var pad = new string(' ', indent * 2);
            if (o == null) { sb.AppendLine($"{pad}{name} = null"); return; }
            var t = o.GetType();
            if (IsLeaf(t) || depth <= 0) { sb.AppendLine($"{pad}{name} = {Text(o)}"); return; }
            sb.AppendLine($"{pad}{name}  [{t.Name}]");
            foreach (var (member, value) in Members(o))
                Write(sb, member, value, depth - 1, indent + 1);
        }

        public static void Names(StringBuilder sb, string name, object? o)
        {
            if (o == null) { sb.AppendLine($"  {name}: null"); return; }
            var members = Members(o).Select(m => m.Name).Distinct().OrderBy(n => n);
            sb.AppendLine($"  {name} [{o.GetType().FullName}]: {string.Join(", ", members)}");
        }

        private static IEnumerable<(string Name, object? Value)> Members(object o)
        {
            const BindingFlags F = BindingFlags.Public | BindingFlags.Instance;
            var t = o.GetType();
            foreach (var f in t.GetFields(F))
            {
                if (Skip.Contains(f.Name)) continue;
                object? v; try { v = f.GetValue(o); } catch { v = "!"; }
                yield return (f.Name, v);
            }
            foreach (var p in t.GetProperties(F))
            {
                if (Skip.Contains(p.Name) || p.GetIndexParameters().Length > 0 || p.PropertyType.IsByRef) continue;
                if (typeof(Delegate).IsAssignableFrom(p.PropertyType)) continue;
                object? v; try { v = p.GetValue(o); } catch { v = "!"; }
                yield return (p.Name, v);
            }
        }

        private static bool IsLeaf(Type t) =>
            t.IsPrimitive || t.IsEnum || t == typeof(string) || t == typeof(decimal)
            || t.Name is "Color" or "Color32" or "Vector2" or "Vector3" or "String" or "BlittableBool" or "BlittableString";

        private static string Text(object o)
        {
            try { return o.ToString() ?? ""; } catch { return "!"; }
        }
    }

    /// <summary>By-name access to game members (the plugin compiles without the game's interop assemblies).</summary>
    internal static class Refl
    {
        public static object? Get(object? obj, string name)
        {
            if (obj == null) return null;
            const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            for (var cur = obj.GetType(); cur != null; cur = cur.BaseType)
            {
                try
                {
                    var p = cur.GetProperty(name, F | BindingFlags.DeclaredOnly);
                    if (p != null && p.GetIndexParameters().Length == 0 && !p.PropertyType.IsByRef) return p.GetValue(obj);
                    var f = cur.GetField(name, F | BindingFlags.DeclaredOnly);
                    if (f != null) return f.GetValue(obj);
                }
                catch { return null; }
            }
            return null;
        }

        /// <summary>A game type by full name, asked of each loaded assembly directly (no assembly-wide scan).</summary>
        public static Type? FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type? t = null;
                try { t = asm.GetType(fullName, false); } catch { }
                if (t != null) return t;
            }
            return null;
        }

        public static MethodInfo? Method(string typeColonMethod)
        {
            var i = typeColonMethod.LastIndexOf(':');
            var t = i > 0 ? FindType(typeColonMethod.Substring(0, i)) : null;
            return t == null ? null : AccessTools.Method(t, typeColonMethod.Substring(i + 1));
        }
    }
}
