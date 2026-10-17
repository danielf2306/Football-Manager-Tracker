using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using BepInEx.Logging;

namespace FMTrackerBridge
{
    /// <summary>
    /// Discovery step 2b: FM26's UI reads game data through "*Reference"
    /// classes (FM.UI.MatchStatsReference, MatchRatingsReference,
    /// LeagueTableRowReference, …). Each one describes itself through static
    /// methods — GetPropertiesInternal(list) fills the property ids, and
    /// GetPropertyDescriptionInternal / GetPropertyTypeInternal name them.
    /// This writes that schema out, i.e. which stats exist and what they're
    /// called, which is what the collector will bind to.
    ///
    /// Output: discovery/references-&lt;timestamp&gt;.txt — written as it goes,
    /// so if a call ever takes the game down, the last line shows which.
    /// </summary>
    public static class ReferenceSchemaDump
    {
        public static void Run(string outDir, IEnumerable<string> typeNames, ManualLogSource log)
        {
            // Background thread: it must be known to the IL2CPP runtime before
            // calling any game code, or the call can crash the process.
            Il2CppInterop.Runtime.IL2CPP.il2cpp_thread_attach(Il2CppInterop.Runtime.IL2CPP.il2cpp_domain_get());

            Directory.CreateDirectory(outDir);
            var path = Path.Combine(outDir, $"references-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
            using var w = new StreamWriter(path, false, Encoding.UTF8) { AutoFlush = true };
            w.WriteLine($"# FMTrackerBridge reference schemas — {DateTime.Now:yyyy-MM-dd HH:mm:ss}");

            var done = 0;
            foreach (var name in typeNames.Select(n => n.Trim()).Where(n => n.Length > 0))
            {
                w.WriteLine();
                var type = FindType(name);
                if (type == null) { w.WriteLine($"## {name} — type not found"); continue; }
                w.WriteLine($"## {type.FullName}");
                try { DumpOne(type, w); done++; }
                catch (Exception e) { w.WriteLine($"  ! {(e.InnerException ?? e).GetType().Name}: {(e.InnerException ?? e).Message}"); }
            }
            log.LogInfo($"Reference schemas: {done} written → {path}");
        }

        private static void DumpOne(Type type, StreamWriter w)
        {
            const BindingFlags S = BindingFlags.Public | BindingFlags.Static;
            var getProps = type.GetMethod("GetPropertiesInternal", S);
            var describe = type.GetMethod("GetPropertyDescriptionInternal", S);
            var kindOf = type.GetMethod("GetPropertyTypeInternal", S);
            var countOf = type.GetMethod("GetPropertyCountInternal", S);
            if (getProps == null) { w.WriteLine("  (no GetPropertiesInternal)"); return; }

            if (countOf != null) w.WriteLine($"  count: {countOf.Invoke(null, null)}");

            var listType = getProps.GetParameters()[0].ParameterType;
            var list = Activator.CreateInstance(listType)!;
            getProps.Invoke(null, new[] { list });

            var count = (int)listType.GetProperty("Count")!.GetValue(list)!;
            var item = listType.GetProperties().First(p => p.GetIndexParameters().Length == 1);
            for (var i = 0; i < count; i++)
            {
                var pid = item.GetValue(list, new object[] { i });
                var id = ToUInt(pid);
                string desc = "", kind = "";
                if (id.HasValue)
                {
                    try { desc = describe?.Invoke(null, new object[] { id.Value }) as string ?? ""; } catch { desc = "!"; }
                    try { kind = kindOf?.Invoke(null, new object[] { id.Value })?.ToString() ?? ""; } catch { kind = "!"; }
                }
                w.WriteLine($"  {(id.HasValue ? id.Value.ToString() : "?"),-12} {kind,-14} {desc}   [{Describe(pid)}]");
            }
        }

        /// <summary>PropertyID → its numeric id: an implicit/explicit conversion, else its first UInt32 member.</summary>
        private static uint? ToUInt(object? pid)
        {
            if (pid == null) return null;
            if (pid is uint u) return u;
            var t = pid.GetType();
            var op = t.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => (m.Name == "op_Implicit" || m.Name == "op_Explicit") && m.ReturnType == typeof(uint));
            if (op != null) { try { return (uint)op.Invoke(null, new[] { pid })!; } catch { } }
            foreach (var f in t.GetFields(BindingFlags.Public | BindingFlags.Instance))
                if (f.FieldType == typeof(uint)) return (uint)f.GetValue(pid)!;
            foreach (var p in t.GetProperties(BindingFlags.Public | BindingFlags.Instance))
                if (p.PropertyType == typeof(uint) && p.GetIndexParameters().Length == 0) { try { return (uint)p.GetValue(pid)!; } catch { } }
            return null;
        }

        private static string Describe(object? v)
        {
            if (v == null) return "null";
            try
            {
                var t = v.GetType();
                var parts = t.GetFields(BindingFlags.Public | BindingFlags.Instance).Select(f => $"{f.Name}={f.GetValue(v)}")
                    .Concat(t.GetProperties(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
                        .Where(p => p.GetIndexParameters().Length == 0 && !p.PropertyType.IsByRef)
                        .Select(p => { try { return $"{p.Name}={p.GetValue(v)}"; } catch { return $"{p.Name}=!"; } }));
                var s = string.Join(", ", parts);
                return s.Length > 0 ? s : v.ToString() ?? "";
            }
            catch { return "?"; }
        }

        private static Type? FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type? t = null;
                try { t = asm.GetType(fullName, false); } catch { }
                if (t != null) return t;
            }
            return null;
        }
    }
}
