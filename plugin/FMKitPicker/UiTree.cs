using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;

namespace FMKitPicker
{
    /// <summary>
    /// Read-only probe for 0.6: writes FM's own UI (Unity UI Toolkit) as a
    /// tree — each element's name, USS classes, text and size — so the Kit
    /// Picker button can be built INSIDE FM's top bar with FM's own button
    /// classes (as FMKitSwitcher did on FM26), instead of a window laid over it.
    ///
    /// Written once per session when the pre-match Team Selection screen is
    /// first seen, and whenever the dump key (F10) is pressed on any screen.
    /// Output: BepInEx/FMKitPicker/ui-tree-&lt;timestamp&gt;.txt
    /// </summary>
    internal static class UiTree
    {
        private const int MaxNodes = 30_000, MaxDepth = 80;
        private static Type? _ve, _textElement;
        private static IntPtr _textClass;
        private static bool _autoDone;
        public static volatile bool Requested;

        /// <summary>Called on the game's thread (a binding-tree frame).</summary>
        public static void Tick(bool onTeamSelection)
        {
            if (onTeamSelection && !_autoDone) { _autoDone = true; Write("team-selection"); }
            if (Requested) { Requested = false; Write("key"); }
        }

        private static void Write(string why)
        {
            try
            {
                Init();
                var docType = Refl.FindType("UnityEngine.UIElements.UIDocument");
                if (_ve == null || docType == null) { Plugin.Log.LogWarning("[ui] UI Toolkit types not found"); return; }

                var sb = new StringBuilder();
                sb.AppendLine($"# FM Kit Picker — FM's UI tree ({why}), {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                sb.AppendLine("# indent = depth · name [classes] | text='…' | WxH @x,y");
                var nodes = 0;
                var docs = FindAll(docType);
                sb.AppendLine($"# {docs.Count} UIDocument(s)");
                foreach (var doc in docs)
                {
                    var go = Refl.Get(doc, "gameObject");
                    var root = Refl.Get(doc, "rootVisualElement");
                    sb.AppendLine($"\n## UIDocument on '{Refl.Get(go, "name")}' (active {Refl.Get(go, "activeInHierarchy")}, sort {Refl.Get(doc, "sortingOrder")})");
                    Walk(sb, root, 0, ref nodes);
                    if (nodes >= MaxNodes) { sb.AppendLine("# node cap hit"); break; }
                }
                var file = Path.Combine(Plugin.OutDir, $"ui-tree-{DateTime.Now:yyyyMMdd-HHmmss}.txt");
                File.WriteAllText(file, sb.ToString(), Encoding.UTF8);
                Plugin.Log.LogInfo($"[ui] FM's UI tree ({nodes} elements) → {Path.GetFileName(file)}");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[ui] UI tree dump failed (game unaffected): " + (e.InnerException ?? e).Message); }
        }

        private static void Init()
        {
            _ve ??= Refl.FindType("UnityEngine.UIElements.VisualElement");
            _textElement ??= Refl.FindType("UnityEngine.UIElements.TextElement");
            if (_textElement != null && _textClass == IntPtr.Zero)
            {
                var store = Refl.FindType("Il2CppInterop.Runtime.Il2CppClassPointerStore`1")?.MakeGenericType(_textElement);
                _textClass = store?.GetField("NativeClassPtr", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is IntPtr p ? p : IntPtr.Zero;
            }
        }

        private static void Walk(StringBuilder sb, object? el, int depth, ref int nodes)
        {
            if (el == null || nodes >= MaxNodes) return;
            nodes++;
            var name = Refl.Get(el, "name") as string ?? "";
            var classes = string.Join(" ", Refl.Items(Refl.Get(el, "m_ClassList")).Select(c => c?.ToString()));
            var layout = Refl.Get(el, "layout");
            string Num(string f) { try { return Convert.ToSingle(Refl.Get(layout, f)).ToString("0"); } catch { return "?"; } }
            var text = Text(el);
            var visible = Refl.Get(Refl.Get(el, "resolvedStyle"), "display")?.ToString();
            sb.Append(new string(' ', depth * 2)).Append(name.Length > 0 ? name : "·");
            if (classes.Length > 0) sb.Append(" [").Append(classes).Append(']');
            if (text != null) sb.Append(" | text='").Append(text.Replace("\n", " ")).Append('\'');
            sb.Append(" | ").Append(Num("width")).Append('x').Append(Num("height")).Append(" @").Append(Num("x")).Append(',').Append(Num("y"));
            if (visible == "None") sb.Append(" (hidden)");
            // What it looks like where: its resolved background colour and its place on screen.
            try
            {
                var bg = Refl.Get(Refl.Get(el, "resolvedStyle"), "backgroundColor");
                if (bg != null && Convert.ToSingle(Refl.Get(bg, "a")) > 0.05f)
                {
                    int C(string ch) => (int)Math.Round(Convert.ToSingle(Refl.Get(bg, ch)) * 255);
                    sb.Append($" bg=#{C("r"):X2}{C("g"):X2}{C("b"):X2}");
                }
                var wb = Refl.Get(el, "worldBound");
                if (wb != null && depth > 0 && Convert.ToSingle(Refl.Get(wb, "width")) > 0)
                    sb.Append($" screen@{Convert.ToSingle(Refl.Get(wb, "x")):0},{Convert.ToSingle(Refl.Get(wb, "y")):0}");
            }
            catch { }
            var cls = Refl.Il2CppClassName(el);
            if (cls != null && cls != "UnityEngine.UIElements.VisualElement") sb.Append(" <").Append(cls).Append('>');
            if (cls != null && (cls.StartsWith("SI.") || cls.StartsWith("FM."))) BindingPaths(sb, el, cls);
            sb.AppendLine();

            if (depth >= MaxDepth) return;
            var hierarchy = Refl.Get(el, "hierarchy");
            int count;
            try { count = Convert.ToInt32(Refl.Get(hierarchy, "childCount") ?? 0); } catch { return; }
            var at = hierarchy?.GetType().GetMethod("ElementAt", new[] { typeof(int) });
            for (var i = 0; i < count && nodes < MaxNodes; i++)
            {
                object? child;
                try { child = at?.Invoke(hierarchy, new object[] { i }); } catch { child = null; }
                Walk(sb, child, depth + 1, ref nodes);
            }
        }

        private static readonly System.Collections.Generic.Dictionary<string, (Type? t, PropertyInfo[] props)> BindingProps = new();

        /// <summary>
        /// The data an FM element binds to — its BindingPath properties
        /// (FMTacticsShirt.OutfieldKitDataBinding …) and colour data links
        /// (SIStyleSetter.PrimaryColorDataLink …): which kit / colour the
        /// line-up shirts and the scoreboard read.
        /// </summary>
        private static void BindingPaths(StringBuilder sb, object el, string cls)
        {
            try
            {
                if (!BindingProps.TryGetValue(cls, out var entry))
                {
                    var t = Refl.FindType(cls);
                    var props = t?.GetProperties(BindingFlags.Public | BindingFlags.Instance)
                        .Where(p => p.GetIndexParameters().Length == 0 && (p.PropertyType.Name == "BindingPath" || p.Name.EndsWith("DataLink")) && !p.Name.StartsWith("_"))
                        .ToArray() ?? Array.Empty<PropertyInfo>();
                    BindingProps[cls] = entry = (t, props);
                }
                if (entry.t == null || entry.props.Length == 0 || Refl.Get(el, "Pointer") is not IntPtr ptr) return;
                var wrapped = Activator.CreateInstance(entry.t, ptr);
                var parts = entry.props.Select(p =>
                {
                    object? v; try { v = p.GetValue(wrapped); } catch { v = null; }
                    if (v == null) return null;
                    var path = Refl.Get(v, "Path") ?? Refl.Get(v, "m_path");
                    var text = path?.ToString() ?? v.ToString();
                    return string.IsNullOrEmpty(text) || text.StartsWith("Il2Cpp") || text.StartsWith("SI.") ? null : $"{p.Name}={text}";
                }).Where(x => x != null).ToArray();
                if (parts.Length > 0) sb.Append(" {").Append(string.Join(", ", parts)).Append('}');
                if (cls == "FM.UI.FMTacticsShirt")
                {
                    // Which kit object the shirt shows (match.tactic.CurrentKit) and how it is drawn.
                    var data = Refl.Get(wrapped, "m_outfieldData");
                    var asString = data?.GetType().GetMethod("AsString", Type.EmptyTypes)?.Invoke(data, null) as string;
                    var img = Refl.Get(wrapped, "m_kitImage");
                    sb.Append($" [kit data: {asString ?? "?"} · image class {(img == null ? "-" : Refl.Il2CppClassName(img))}]");
                }
            }
            catch { }
        }

        /// <summary>The text of a Label / Button / TextElement, else null.</summary>
        internal static string? Text(object el)
        {
            Init();
            if (_textElement == null || _textClass == IntPtr.Zero) return null;
            try
            {
                if (Refl.Get(el, "Pointer") is not IntPtr ptr || ptr == IntPtr.Zero) return null;
                var cls = Il2CppInterop.Runtime.IL2CPP.il2cpp_object_get_class(ptr);
                if (!Il2CppInterop.Runtime.IL2CPP.il2cpp_class_is_assignable_from(_textClass, cls)) return null;
                var te = Activator.CreateInstance(_textElement, ptr);
                var t = Refl.Get(te, "text") as string;
                return string.IsNullOrEmpty(t) ? null : t.Length > 120 ? t.Substring(0, 120) + "…" : t;
            }
            catch { return null; }
        }

        /// <summary>Every live instance of a Unity component type (Object.FindObjectsOfType), re-wrapped as that type.</summary>
        private static System.Collections.Generic.List<object> FindAll(Type t)
        {
            var found = new System.Collections.Generic.List<object>();
            var from = Refl.FindType("Il2CppInterop.Runtime.Il2CppType")?.GetMethod("From", new[] { typeof(Type) });
            var unityObject = Refl.FindType("UnityEngine.Object");
            if (from == null || unityObject == null) return found;
            var il2cppType = from.Invoke(null, new object[] { t });
            var find = unityObject.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => m.Name == "FindObjectsOfType" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType == il2cppType!.GetType());
            if (find == null) { Plugin.Log.LogWarning("[ui] Object.FindObjectsOfType(Type) not available"); return found; }
            foreach (var o in Refl.Items(find.Invoke(null, new[] { il2cppType })))
                if (Refl.Get(o, "Pointer") is IntPtr ptr && ptr != IntPtr.Zero) found.Add(Activator.CreateInstance(t, ptr)!);
            return found;
        }
    }
}
