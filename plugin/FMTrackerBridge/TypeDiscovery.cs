using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using BepInEx;
using BepInEx.Logging;

namespace FMTrackerBridge
{
    /// <summary>
    /// Phase 1 of building the collector: we don't know yet which of FM26's
    /// classes hold a finished match, the player ratings, or the league table.
    /// This writes a map of the game's own types (everything BepInEx generated
    /// under BepInEx/interop that isn't Unity / .NET / BepInEx), with members,
    /// for the ones whose names look relevant. That file is what the capture
    /// hooks in MatchCapture.cs get written from.
    ///
    /// Assemblies listed in fullAssemblies are written out whole, keyword or
    /// not — the binding layer (SI.Bindable, SI.Core) has the plumbing types
    /// whose names match nothing (BindingSubsystem, PropertyID, TypedValue).
    ///
    /// Output: BepInEx/FMTrackerBridge/discovery/types-&lt;timestamp&gt;.txt
    /// It never touches game state — reflection over metadata only.
    /// </summary>
    public static class TypeDiscovery
    {
        private static readonly string[] SkipPrefixes =
        {
            "System", "Microsoft", "mscorlib", "netstandard", "Mono.", "BepInEx", "0Harmony", "HarmonyX",
            "Il2CppInterop", "Il2Cppmscorlib", "Il2CppSystem", "Il2CppMono", "UnityEngine", "Unity.", "Cpp2IL",
            "AsmResolver", "Iced", "SemanticVersioning", "MonoMod", "FMTrackerBridge", "__Generated",
        };

        public static string Run(string outDir, string keywordPattern, ICollection<string> fullAssemblies, ManualLogSource log)
        {
            Directory.CreateDirectory(outDir);
            var keywords = new Regex(keywordPattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            var assemblies = LoadGameAssemblies(log);

            var sb = new StringBuilder();
            sb.AppendLine($"# FMTrackerBridge type discovery — {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
            sb.AppendLine($"# keyword filter: {keywordPattern}");
            sb.AppendLine($"# written in full: {string.Join(", ", fullAssemblies)}");
            sb.AppendLine();
            sb.AppendLine("## Assemblies");

            var matched = new List<Type>();
            foreach (var asm in assemblies.OrderBy(a => a.GetName().Name))
            {
                var types = SafeTypes(asm);
                var full = fullAssemblies.Contains(asm.GetName().Name ?? "");
                var hits = types.Where(t => t.IsPublic || t.IsNestedPublic)
                                .Where(t => full || keywords.IsMatch(t.FullName ?? t.Name))
                                .ToList();
                sb.AppendLine($"- {asm.GetName().Name}: {types.Length} types, {hits.Count} keyword hits");
                matched.AddRange(hits);
            }

            sb.AppendLine();
            sb.AppendLine("## Matching types");
            foreach (var t in matched.OrderBy(t => t.FullName, StringComparer.Ordinal))
                DescribeType(sb, t);

            var path = Path.Combine(outDir, $"types-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
            File.WriteAllText(path, sb.ToString(), Encoding.UTF8);
            log.LogInfo($"Type discovery: {matched.Count} types from {assemblies.Count} game assemblies → {path}");
            return path;
        }

        private static List<Assembly> LoadGameAssemblies(ManualLogSource log)
        {
            var byName = AppDomain.CurrentDomain.GetAssemblies()
                .Where(a => !a.IsDynamic)
                .GroupBy(a => a.GetName().Name ?? "")
                .ToDictionary(g => g.Key, g => g.First());

            // Interop assemblies are loaded lazily, so a lot of the game isn't
            // in the AppDomain yet. Load the rest from disk — these are the
            // same files BepInEx would load on first use anyway.
            var interopDir = Path.Combine(Paths.BepInExRootPath, "interop");
            if (Directory.Exists(interopDir))
            {
                foreach (var file in Directory.GetFiles(interopDir, "*.dll"))
                {
                    var name = Path.GetFileNameWithoutExtension(file);
                    if (byName.ContainsKey(name) || IsSkipped(name)) continue;
                    try { byName[name] = Assembly.LoadFrom(file); }
                    catch (Exception e) { log.LogDebug($"skip {name}: {e.Message}"); }
                }
            }
            else
            {
                log.LogWarning($"No {interopDir} — is this the IL2CPP build of BepInEx 6?");
            }

            return byName.Where(kv => !IsSkipped(kv.Key)).Select(kv => kv.Value).ToList();
        }

        private static bool IsSkipped(string name) =>
            SkipPrefixes.Any(p => name.StartsWith(p, StringComparison.OrdinalIgnoreCase));

        private static Type[] SafeTypes(Assembly asm)
        {
            try { return asm.GetTypes(); }
            catch (ReflectionTypeLoadException e) { return e.Types.Where(t => t != null).ToArray()!; }
            catch { return Array.Empty<Type>(); }
        }

        private const BindingFlags Declared =
            BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly;

        private static void DescribeType(StringBuilder sb, Type t)
        {
            sb.AppendLine();
            var kind = t.IsEnum ? "enum" : t.IsValueType ? "struct" : t.IsInterface ? "interface" : "class";
            var baseName = t.BaseType != null && t.BaseType != typeof(object) ? " : " + Pretty(t.BaseType) : "";
            sb.AppendLine($"### {kind} {t.FullName}{baseName}   [{t.Assembly.GetName().Name}]");

            try
            {
                if (t.IsEnum)
                {
                    sb.AppendLine("    values: " + string.Join(", ", Enum.GetNames(t).Take(80)));
                    return;
                }

                // Il2CppInterop exposes a class's fields as properties, but a
                // blittable struct's (MatchInfo, MatchState, …) as real fields.
                foreach (var f in t.GetFields(Declared).Where(f => !f.IsLiteral).Take(150))
                    sb.AppendLine($"    field  {(f.IsStatic ? "static " : "")}{Pretty(f.FieldType)} {f.Name}");

                foreach (var p in t.GetProperties(Declared).Take(150))
                    sb.AppendLine($"    prop   {Pretty(p.PropertyType)} {p.Name}");

                foreach (var m in t.GetMethods(Declared).Where(m => !m.IsSpecialName).Take(150))
                {
                    var args = string.Join(", ", m.GetParameters().Select(a => $"{Pretty(a.ParameterType)} {a.Name}"));
                    sb.AppendLine($"    method {(m.IsStatic ? "static " : "")}{Pretty(m.ReturnType)} {m.Name}({args})");
                }
            }
            catch (Exception e)
            {
                sb.AppendLine($"    (members unavailable: {e.GetType().Name})");
            }
        }

        private static string Pretty(Type t) => ObjectDumper.Pretty(t);
    }
}
