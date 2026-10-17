using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;

namespace FMTrackerBridge
{
    /// <summary>
    /// Writes a live object graph as indented text: every readable property
    /// and public field, recursing into game objects up to a depth limit.
    /// Used by the probes to show what values FM26 actually holds at a given
    /// moment (e.g. full time), which the type map alone can't tell us.
    ///
    /// Read-only, but property getters do run game code, so anything that
    /// talks to the native engine or Unity's scene graph is skipped.
    /// </summary>
    public sealed class ObjectDumper
    {
        // Il2CppInterop plumbing and members that are noise or unsafe to touch.
        private static readonly HashSet<string> SkipMembers = new()
        {
            "Pointer", "ObjectClass", "WasCollected", "isWrapped", "pooledPtr", "gameObject", "transform",
            "hideFlags", "name", "tag", "enabled", "isActiveAndEnabled", "runInEditMode", "useGUILayout",
            "destroyCancellationToken", "didStart", "didAwake",
        };

        private static readonly Regex SkipTypes = new(
            @"^(UnityEngine\.|Unity\.|System\.Threading|System\.Reflection|Il2CppSystem\.Threading|Il2CppSystem\.Reflection)" +
            @"|IPluginMatch|IMatches|Coroutine|Delegate|Action|Func|Subsystem|GameModules|Camera|Audio|Animator|Renderer|Material|Texture|Mesh|Shader",
            RegexOptions.CultureInvariant);

        private readonly StringBuilder _sb = new();
        private readonly int _maxDepth;
        private readonly int _maxItems;
        private readonly int _maxChars;
        private readonly HashSet<IntPtr> _seen = new();

        public ObjectDumper(int maxDepth = 3, int maxItems = 40, int maxChars = 3_000_000)
        {
            _maxDepth = maxDepth;
            _maxItems = maxItems;
            _maxChars = maxChars;
        }

        public override string ToString() => _sb.ToString();

        public void Line(string text) => _sb.AppendLine(text);

        public void Dump(string label, object? value) => Write(label, value, 0);

        private void Write(string label, object? value, int depth)
        {
            if (_sb.Length > _maxChars) return;
            var pad = new string(' ', depth * 2);

            if (value == null) { _sb.AppendLine($"{pad}{label} = null"); return; }
            var t = value.GetType();

            if (IsScalar(t)) { _sb.AppendLine($"{pad}{label} = {Scalar(value)}"); return; }

            var typeName = t.FullName ?? t.Name;
            if (depth >= _maxDepth || SkipTypes.IsMatch(typeName))
            {
                _sb.AppendLine($"{pad}{label} : {Pretty(t)} = {SafeToString(value)}");
                return;
            }

            // Don't loop through cycles (controller → state machine → controller).
            if (value is Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase o && !t.IsValueType)
            {
                IntPtr ptr;
                try { ptr = o.Pointer; } catch { ptr = IntPtr.Zero; }
                if (ptr != IntPtr.Zero && !_seen.Add(ptr)) { _sb.AppendLine($"{pad}{label} : {Pretty(t)} (seen)"); return; }
            }

            if (TryEnumerate(value, out var items, out var count))
            {
                _sb.AppendLine($"{pad}{label} : {Pretty(t)} [{count}]");
                var i = 0;
                foreach (var item in items)
                {
                    if (i >= _maxItems) { _sb.AppendLine($"{pad}  … {count - i} more"); break; }
                    Write($"[{i}]", item, depth + 1);
                    i++;
                }
                return;
            }

            _sb.AppendLine($"{pad}{label} : {Pretty(t)}");
            foreach (var (name, read) in Members(t))
            {
                object? v;
                try { v = read(value); }
                catch (Exception e) { _sb.AppendLine($"{pad}  {name} ! {Unwrap(e).GetType().Name}"); continue; }
                Write(name, v, depth + 1);
            }
        }

        private static IEnumerable<(string, Func<object, object?>)> Members(Type t)
        {
            var seen = new HashSet<string>();
            for (var cur = t; cur != null && cur != typeof(object) && cur.Namespace?.StartsWith("Il2CppInterop") != true; cur = cur.BaseType)
            {
                const BindingFlags F = BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly;
                foreach (var f in cur.GetFields(F))
                    if (!SkipMembers.Contains(f.Name) && seen.Add(f.Name))
                        yield return (f.Name, f.GetValue);
                foreach (var p in cur.GetProperties(F))
                {
                    if (SkipMembers.Contains(p.Name) || !p.CanRead || p.GetIndexParameters().Length > 0) continue;
                    // ValueWithChangeNotify`1& and other by-ref returns can't be boxed.
                    if (p.PropertyType.IsByRef || p.PropertyType.IsPointer) continue;
                    if (seen.Add(p.Name)) yield return (p.Name, o => p.GetValue(o));
                }
            }
        }

        /// <summary>Managed IEnumerable, or an Il2Cpp collection exposing Count + an int indexer.</summary>
        private bool TryEnumerate(object value, out IEnumerable<object?> items, out int count)
        {
            items = Array.Empty<object?>();
            count = 0;
            if (value is string) return false;

            var t = value.GetType();
            var countProp = t.GetProperty("Count") ?? t.GetProperty("Length");
            var indexer = t.GetProperties().FirstOrDefault(p => p.GetIndexParameters() is { Length: 1 } ps && ps[0].ParameterType == typeof(int));
            if (countProp != null && indexer != null && countProp.PropertyType == typeof(int))
            {
                try { count = (int)countProp.GetValue(value)!; } catch { return false; }
                var n = Math.Min(count, _maxItems);
                var list = new List<object?>(n);
                for (var i = 0; i < n; i++)
                {
                    try { list.Add(indexer.GetValue(value, new object[] { i })); }
                    catch { list.Add("<unreadable>"); }
                }
                items = list;
                return true;
            }

            if (value is IEnumerable e && !(value is Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase))
            {
                var list = new List<object?>();
                foreach (var x in e) { if (list.Count >= _maxItems) break; list.Add(x); }
                items = list;
                count = list.Count;
                return true;
            }
            return false;
        }

        private static bool IsScalar(Type t) =>
            t.IsPrimitive || t.IsEnum || t == typeof(string) || t == typeof(decimal) || t == typeof(DateTime) || t == typeof(Guid) || t == typeof(IntPtr);

        private static string Scalar(object v) => v switch
        {
            string s => "\"" + (s.Length > 300 ? s.Substring(0, 300) + "…" : s).Replace("\n", "\\n") + "\"",
            float f => f.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture),
            double d => d.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture),
            _ => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) ?? "",
        };

        private static string SafeToString(object v)
        {
            try
            {
                var s = v.ToString() ?? "";
                return s.Length > 200 ? s.Substring(0, 200) + "…" : s;
            }
            catch { return "?"; }
        }

        private static Exception Unwrap(Exception e) => e is TargetInvocationException { InnerException: { } inner } ? inner : e;

        public static string Pretty(Type t)
        {
            if (!t.IsGenericType) return t.Name;
            var name = t.Name;
            var tick = name.IndexOf('`');
            if (tick > 0) name = name.Substring(0, tick);
            return $"{name}<{string.Join(", ", t.GetGenericArguments().Select(Pretty))}>";
        }
    }
}
