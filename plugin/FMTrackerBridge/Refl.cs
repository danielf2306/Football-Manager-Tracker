using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Cached by-name member access on game objects. The plugin compiles
    /// without the game's interop assemblies, so every game member is reached by
    /// name at runtime; caching keeps walking thousands of objects cheap.
    /// </summary>
    internal static class Refl
    {
        private static readonly ConcurrentDictionary<(Type, string), Func<object, object?>?> Cache = new();

        public static object? Get(object? obj, string name)
        {
            if (obj == null) return null;
            var getter = Cache.GetOrAdd((obj.GetType(), name), k => Build(k.Item1, k.Item2));
            if (getter == null) return null;
            try { return getter(obj); }
            catch { return null; }
        }

        public static T? Get<T>(object? obj, string name) where T : struct
        {
            var v = Get(obj, name);
            if (v == null) return null;
            try { return v is T t ? t : (T)Convert.ChangeType(v, typeof(T)); }
            catch { return null; }
        }

        public static int Int(object? obj, string name, int fallback = 0) => Get<int>(obj, name) ?? fallback;

        public static string Str(object? obj, string name) => Get(obj, name)?.ToString() ?? "";

        private static Func<object, object?>? Build(Type t, string name)
        {
            const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            for (var cur = t; cur != null; cur = cur.BaseType)
            {
                var p = cur.GetProperty(name, F | BindingFlags.DeclaredOnly);
                if (p != null && p.GetIndexParameters().Length == 0 && !p.PropertyType.IsByRef) return o => p.GetValue(o);
                var f = cur.GetField(name, F | BindingFlags.DeclaredOnly);
                if (f != null) return f.GetValue;
            }
            return null;
        }

        /// <summary>Items of a managed or Il2Cpp collection (Count/Length + int indexer).</summary>
        public static IEnumerable<object?> Items(object? coll, int max = int.MaxValue)
        {
            if (coll == null) yield break;
            var t = coll.GetType();
            var countProp = t.GetProperty("Count") ?? t.GetProperty("Length");
            var indexer = t.GetProperties().FirstOrDefault(p => p.GetIndexParameters() is { Length: 1 } ps && ps[0].ParameterType == typeof(int));
            if (countProp == null || indexer == null) yield break;
            int count;
            try { count = Convert.ToInt32(countProp.GetValue(coll)); } catch { yield break; }
            for (var i = 0; i < Math.Min(count, max); i++)
            {
                object? item;
                try { item = indexer.GetValue(coll, new object[] { i }); } catch { item = null; }
                yield return item;
            }
        }

        /// <summary>A game type by full name ("FM.Match.FullTimeState"), asked
        /// of each loaded assembly directly. AccessTools.TypeByName lists every
        /// type of every assembly instead, and under Unity 6 (FM27)
        /// UnityEngine.CoreModule's interop can't list them all — a HarmonyX
        /// warning per lookup.</summary>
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

        /// <summary>"Type.Full.Name:Method" → the method — AccessTools.Method
        /// without the assembly-wide type scan (see FindType).</summary>
        public static MethodInfo? Method(string typeColonMethod)
        {
            var i = typeColonMethod.LastIndexOf(':');
            var t = i > 0 ? FindType(typeColonMethod.Substring(0, i)) : null;
            return t == null ? null : AccessTools.Method(t, typeColonMethod.Substring(i + 1));
        }

        /// <summary>Calls a parameterless instance method by name (e.g. TypedValue.AsString).</summary>
        public static object? Call(object? obj, string method)
        {
            if (obj == null) return null;
            try { return obj.GetType().GetMethod(method, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null)?.Invoke(obj, null); }
            catch { return null; }
        }
    }
}
