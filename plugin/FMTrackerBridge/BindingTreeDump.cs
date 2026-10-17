using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;

namespace FMTrackerBridge
{
    /// <summary>
    /// FM26's UI pulls game data into a tree of named binding nodes
    /// (SI.Bindable.Bindings: m_root → FirstChild / NextSibling, each with a
    /// Name and a TypedValue). Whatever the match screens show — ratings,
    /// possession, xG, team and competition names — has to be in that tree
    /// while they're on screen. This writes every node that holds a value as
    /// "path = value", and marks the match's own subtree
    /// (MatchPlaybackController.MatchReferenceKey).
    ///
    /// It runs on the main thread inside a game hook, so it is capped.
    /// </summary>
    public static class BindingTreeDump
    {
        private const int MaxNodes = 400_000;
        private const int MaxDepth = 40;

        private static PropertyInfo? _name, _firstChild, _nextSibling, _value, _key, _isNull;
        private static MethodInfo? _asString;
        private static FieldInfo? _keyValue;

        public static void Run(object? controller, string path) =>
            RunBindings(Refl.Get(controller, "m_bindingSubsystem"), KeyValue(Refl.Get(controller, "MatchReferenceKey")), path);

        /// <summary>Dumps any Bindings instance; matchKey 0 = no subtree marking.</summary>
        public static void RunBindings(object? bindings, ulong matchKey, string path)
        {
            var started = DateTime.Now;
            if (Refl.Get(bindings, "m_root") == null) { Plugin.Log.LogWarning("Binding dump: no binding root found"); return; }

            using var w = new StreamWriter(path, false, new UTF8Encoding(false), 1 << 16);
            w.WriteLine($"# FMTrackerBridge binding tree — {DateTime.Now:yyyy-MM-dd HH:mm:ss}  (match key {matchKey})");
            w.WriteLine("# path = value      (⚽ marks the match reference subtree)");
            var (visited, written) = Walk(bindings, matchKey, (p, value, inMatch) => w.WriteLine($"{(inMatch ? "⚽ " : "")}{p} = {value}"));
            w.WriteLine($"# visited {visited} nodes, wrote {written}{(visited >= MaxNodes ? " (node cap hit)" : "")}");
            Plugin.Log.LogInfo($"Binding tree: {written} values from {visited} nodes in {(DateTime.Now - started).TotalSeconds:0.0}s → {Path.GetFileName(path)}");
        }

        /// <summary>The tree as "path = value" lines (the dump's format),
        /// keeping only paths the filter accepts.</summary>
        public static List<string> Collect(object? bindings, Func<string, bool> keepPath)
        {
            var lines = new List<string>();
            Walk(bindings, 0, (p, value, _) => { if (keepPath(p)) lines.Add($"{p} = {value}"); });
            return lines;
        }

        /// <summary>Iterative DFS over the tree, calling onValue for every node that holds a value.</summary>
        private static (int visited, int written) Walk(object? bindings, ulong matchKey, Action<string, string, bool> onValue)
        {
            var root = Refl.Get(bindings, "m_root");
            if (root == null) return (0, 0);
            int visited = 0, written = 0;
            var stack = new Stack<(object node, string path, int depth, bool inMatch)>();
            stack.Push((root, "", 0, false));
            while (stack.Count > 0 && visited < MaxNodes)
            {
                var (node, parentPath, depth, inMatch) = stack.Pop();
                visited++;
                Bind(node.GetType());

                var name = SafeGet(_name, node) as string ?? "?";
                var p = parentPath.Length == 0 ? name : parentPath + "/" + name;
                var here = inMatch || (matchKey != 0 && KeyValue(SafeGet(_key, node)) == matchKey);

                var value = ValueText(SafeGet(_value, node));
                if (value != null) { onValue(p, value, here); written++; }

                if (depth >= MaxDepth) continue;
                // Push siblings first so children are visited next (keeps output grouped).
                var sibling = SafeGet(_nextSibling, node);
                if (sibling != null) stack.Push((sibling, parentPath, depth, inMatch));
                var child = SafeGet(_firstChild, node);
                if (child != null) stack.Push((child, p, depth + 1, here));
            }
            return (visited, written);
        }

        /// <summary>Text value of one node by path ("game/CurrentGameDate"),
        /// walking children by name from the root; null if absent or unset.</summary>
        public static string? ValueAt(object? bindings, string path)
        {
            var node = Refl.Get(bindings, "m_root");
            foreach (var part in path.Split('/'))
            {
                if (node == null) return null;
                Bind(node.GetType());
                var child = SafeGet(_firstChild, node);
                while (child != null && (SafeGet(_name, child) as string) != part) child = SafeGet(_nextSibling, child);
                node = child;
            }
            return node == null ? null : ValueText(SafeGet(_value, node));
        }

        private static void Bind(Type t)
        {
            if (_name != null && _name.DeclaringType!.IsAssignableFrom(t)) return;
            const BindingFlags F = BindingFlags.Public | BindingFlags.Instance;
            _name = t.GetProperty("Name", F);
            _firstChild = t.GetProperty("FirstChild", F);
            _nextSibling = t.GetProperty("NextSibling", F);
            _value = t.GetProperty("Value", F);
            _key = t.GetProperty("Key", F);
        }

        private static object? SafeGet(PropertyInfo? p, object o)
        {
            if (p == null) return null;
            try { return p.GetValue(o); } catch { return null; }
        }

        private static ulong KeyValue(object? key)
        {
            if (key == null) return 0;
            _keyValue ??= key.GetType().GetField("m_key", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            try { return _keyValue?.GetValue(key) is ulong u ? u : 0; } catch { return 0; }
        }

        /// <summary>TypedValue → text via its own AsString(); null when unset.</summary>
        private static string? ValueText(object? typed)
        {
            if (typed == null) return null;
            var t = typed.GetType();
            _isNull ??= t.GetProperty("IsNull", BindingFlags.Public | BindingFlags.Instance);
            _asString ??= t.GetMethod("AsString", BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            try
            {
                if (_isNull?.GetValue(typed) is true) return null;
                var s = _asString?.Invoke(typed, null) as string ?? typed.ToString();
                if (s == null) return null;
                s = s.Replace("\r", " ").Replace("\n", " ");
                return s.Length > 300 ? s.Substring(0, 300) + "…" : s;
            }
            catch { return null; }
        }
    }
}
