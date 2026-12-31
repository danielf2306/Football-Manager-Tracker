using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using FMTrackerBridge;

namespace FMMatchData
{
    /// <summary>
    /// Builds elements inside FM's own UI (Unity UI Toolkit) by name — the
    /// plugin compiles without Unity, so every type, style and enum is reached
    /// through reflection. Copied from FMTrackerBridge (GameUi.cs), itself ported from FMKitPicker, where
    /// this approach was proven on FM27: a button in the Team Selection title
    /// bar and an overlay on FM's root element. Game thread only.
    /// </summary>
    internal static class GameUi
    {
        private static readonly Dictionary<string, Type> Types = new();
        private static readonly List<object> KeepAlive = new();
        private static object? _root;

        public static uint Rgb(int r, int g, int b) => (uint)((r << 16) | (g << 8) | b);

        public static Type T(string name)
        {
            if (Types.TryGetValue(name, out var t)) return t;
            t = Refl.FindType(name) ?? throw new InvalidOperationException("type not found: " + name);
            return Types[name] = t;
        }

        private static Type VE => T("UnityEngine.UIElements.VisualElement");

        /// <summary>FM's main UI document's root element (MainUIDocument), cached while attached.</summary>
        public static object? Root()
        {
            if (_root != null && Attached(_root)) return _root;
            _root = null;
            var docType = Refl.FindType("UnityEngine.UIElements.UIDocument");
            if (docType == null) return null;
            foreach (var doc in FindObjects(docType))
            {
                if (Refl.Get(Refl.Get(doc, "gameObject"), "name") as string != "MainUIDocument") continue;
                _root = Refl.Get(doc, "rootVisualElement");
                break;
            }
            return _root;
        }

        /// <summary>Every UI document's root (FM's main one first) — another mod's bar can live in any of them.</summary>
        public static List<object> Roots()
        {
            var roots = new List<object>();
            if (Root() is { } main) roots.Add(main);
            var docType = Refl.FindType("UnityEngine.UIElements.UIDocument");
            if (docType == null) return roots;
            foreach (var doc in FindObjects(docType))
            {
                try
                {
                    if (Refl.Get(doc, "rootVisualElement") is { } r && !roots.Any(x => Refl.Get(x, "Pointer") is IntPtr a && Refl.Get(r, "Pointer") is IntPtr b && a == b))
                        roots.Add(r);
                }
                catch { }
            }
            return roots;
        }

        public static object? Parent(object e) { try { return Refl.Get(e, "parent"); } catch { return null; } }
        public static int ChildCount(object e) { try { return Convert.ToInt32(Refl.Get(e, "childCount") ?? 0); } catch { return 0; } }
        public static int IndexOf(object parent, object child)
        {
            try { return Convert.ToInt32(VE.GetMethod("IndexOf", new[] { VE })!.Invoke(parent, new[] { child }) ?? -1); } catch { return -1; }
        }

        /// <summary>Where the element is drawn on screen (its top edge, in UI pixels); NaN when unknown.</summary>
        public static float Top(object e)
        {
            try { return Convert.ToSingle(Refl.Get(Refl.Get(e, "worldBound"), "y") ?? float.NaN); } catch { return float.NaN; }
        }

        private static readonly Dictionary<string, object?> Textures = new();

        /// <summary>A PNG as a Texture2D (cached, kept from Unity's asset unloading), or null. As FMKitPicker's Ui.Texture.</summary>
        public static object? Texture(string? path)
        {
            if (path == null) return null;
            // A cached texture can be gone: Unity unloads unreferenced assets when a scene loads.
            if (Textures.TryGetValue(path, out var cached) && (cached == null || Alive(cached))) return cached;
            var tex = Decode(path, () => System.IO.File.ReadAllBytes(path));
            Textures[path] = tex;
            return tex;
        }

        /// <summary>A PNG built into the DLL (an embedded resource) as a Texture2D, or null.</summary>
        public static object? EmbeddedTexture(string resource)
        {
            var key = "res:" + resource;
            if (Textures.TryGetValue(key, out var cached) && (cached == null || Alive(cached))) return cached;
            var tex = Decode(resource, () =>
            {
                using var s = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream(resource) ?? throw new Exception("not built in");
                using var m = new System.IO.MemoryStream();
                s.CopyTo(m);
                return m.ToArray();
            });
            Textures[key] = tex;
            return tex;
        }

        private static object? Decode(string name, Func<byte[]> read)
        {
            object? tex = null;
            try
            {
                var bytes = read();
                tex = Activator.CreateInstance(T("UnityEngine.Texture2D"), 2, 2)!;
                var arrType = T("Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray`1").MakeGenericType(typeof(byte));
                var arr = Activator.CreateInstance(arrType, bytes)!;
                var load = T("UnityEngine.ImageConversion").GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .First(m => m.Name == "LoadImage" && m.GetParameters().Length == 2);
                if (!(bool)load.Invoke(null, new[] { tex, arr })!) tex = null;
                else Set(tex, "hideFlags", System.Enum.ToObject(T("UnityEngine.HideFlags"), 32)); // DontUnloadUnusedAsset
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[ui] picture {System.IO.Path.GetFileName(name)}: {(e.InnerException ?? e).Message}"); tex = null; }
            return tex;
        }

        /// <summary>A Unity object that hasn't been destroyed (UnityEngine.Object's bool operator).</summary>
        public static bool Alive(object o)
        {
            try
            {
                var op = T("UnityEngine.Object").GetMethod("op_Implicit", new[] { T("UnityEngine.Object") });
                return op == null || (bool)op.Invoke(null, new[] { o })!;
            }
            catch { return false; }
        }

        /// <summary>A square picture (scaled to fit, aspect kept), or null when the file can't be loaded.</summary>
        public static object? Image(string? path, float size)
        {
            var tex = Texture(path);
            if (tex == null) return null;
            var img = El("UnityEngine.UIElements.Image");
            Set(img, "image", tex);
            Set(img, "scaleMode", System.Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2)); // ScaleToFit
            Px(img, "width", size); Px(img, "height", size);
            Shrink(img, 0);
            return img;
        }

        /// <summary>"#179244" → 0x179244.</summary>
        public static uint Hex(string hex)
        {
            var v = hex.TrimStart('#');
            return v.Length == 6 && uint.TryParse(v, System.Globalization.NumberStyles.HexNumber, null, out var x) ? x : 0x808080;
        }

        public static object El(string type = "UnityEngine.UIElements.VisualElement", string? classes = null, string? name = null)
        {
            var e = Activator.CreateInstance(T(type))!;
            Prepare(e, classes, name);
            return e;
        }

        private static void Prepare(object e, string? classes, string? name)
        {
            // Unity's default look would fight FM's classes.
            foreach (var c in new[] { "unity-button", "unity-label", "unity-text-element" }) Call(e, "RemoveFromClassList", c);
            if (name != null) Set(e, "name", name);
            if (classes != null) foreach (var c in classes.Split(' ', StringSplitOptions.RemoveEmptyEntries)) Call(e, "AddToClassList", c);
        }

        public static object Label(string text, string classes = "sitext label-md global-text-primary")
        {
            var l = Activator.CreateInstance(T("UnityEngine.UIElements.Label"), text)!;
            Prepare(l, classes, null);
            return l;
        }

        public static void Text(object label, string text) => Set(label, "text", text);

        private static Type? _textElement;
        private static IntPtr _textClass;

        /// <summary>The text of a Label / Button / TextElement found in FM's tree (wrapped as a
        /// plain VisualElement, so it is re-wrapped first), else null. As FMKitPicker's UiTree.Text.</summary>
        public static string? TextOf(object el)
        {
            _textElement ??= Refl.FindType("UnityEngine.UIElements.TextElement");
            if (_textElement != null && _textClass == IntPtr.Zero)
            {
                var store = Refl.FindType("Il2CppInterop.Runtime.Il2CppClassPointerStore`1")?.MakeGenericType(_textElement);
                _textClass = store?.GetField("NativeClassPtr", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is IntPtr p ? p : IntPtr.Zero;
            }
            if (_textElement == null || _textClass == IntPtr.Zero) return null;
            try
            {
                if (Refl.Get(el, "Pointer") is not IntPtr ptr || ptr == IntPtr.Zero) return null;
                var cls = Il2CppInterop.Runtime.IL2CPP.il2cpp_object_get_class(ptr);
                if (!Il2CppInterop.Runtime.IL2CPP.il2cpp_class_is_assignable_from(_textClass, cls)) return null;
                var te = Activator.CreateInstance(_textElement, ptr);
                var t = Refl.Get(te, "text") as string;
                return string.IsNullOrEmpty(t) ? null : t;
            }
            catch { return null; }
        }

        /// <summary>A UI Toolkit Button running the action when clicked.</summary>
        public static object Button(Action onClick, string classes)
        {
            Action safe = () =>
            {
                try { onClick(); }
                catch (Exception e) { Plugin.Log.LogError("[ui] click failed (game unaffected): " + (e.InnerException ?? e)); }
            };
            KeepAlive.Add(safe);
            var conv = T("Il2CppSystem.Action").GetMethod("op_Implicit", new[] { typeof(Action) })!;
            var il2cppAction = conv.Invoke(null, new object[] { safe });
            var b = Activator.CreateInstance(T("UnityEngine.UIElements.Button"), il2cppAction)!;
            Prepare(b, classes, null);
            return b;
        }

        /// <summary>FM's own medium button with a text label.</summary>
        public static object FmButton(string text, Action onClick, out object label)
        {
            var b = Button(onClick, "sibutton navigatable buttons-button-base-default button-size-medium row-direction-normal align-items-center");
            label = Label(text, "sitext label-md global-text-primary sitext-hover-cursor content-no-wrap");
            Add(b, label);
            return b;
        }

        public static void Add(object parent, object child) => VE.GetMethod("Add", new[] { VE })!.Invoke(parent, new[] { child });
        public static void Insert(object parent, int i, object child) => VE.GetMethod("Insert", new[] { typeof(int), VE })!.Invoke(parent, new[] { i, child });
        public static void Clear(object e) => VE.GetMethod("Clear", Type.EmptyTypes)!.Invoke(e, null);
        public static void Detach(object e) { try { VE.GetMethod("RemoveFromHierarchy", Type.EmptyTypes)!.Invoke(e, null); } catch { } }
        public static bool Attached(object e) { try { return Refl.Get(e, "panel") != null; } catch { return false; } }
        public static string Name(object e) => Refl.Get(e, "name") as string ?? "";
        public static bool HasClass(object e, string c) => (bool)(Call(e, "ClassListContains", c) ?? false);

        private static object? Call(object o, string method, string arg)
        {
            try { return o.GetType().GetMethod(method, new[] { typeof(string) })?.Invoke(o, new object[] { arg }); }
            catch { return null; }
        }

        public static void Set(object o, string prop, object? v) => o.GetType().GetProperty(prop)!.SetValue(o, v);
        public static object Style(object e) => Refl.Get(e, "style")!;

        private static object StyleFloat(float v) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleFloat"), v)!;
        private static object StyleLength(float v) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleLength"), v)!;
        private static object UColor(uint rgb, float a) =>
            Activator.CreateInstance(T("UnityEngine.Color"), ((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, a)!;
        private static object StyleColor(uint rgb, float a) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleColor"), UColor(rgb, a))!;

        public static void Px(object e, string prop, float v) => Set(Style(e), prop, StyleLength(v));
        /// <summary>An Image's tint: a white picture drawn in this colour.</summary>
        public static void Tint(object image, uint rgb) => Set(image, "tintColor", UColor(rgb, 1));
        public static void Opacity(object e, float v) => Set(Style(e), "opacity", StyleFloat(v));
        public static void Grow(object e, float v) => Set(Style(e), "flexGrow", StyleFloat(v));
        public static void Shrink(object e, float v) => Set(Style(e), "flexShrink", StyleFloat(v));
        public static void Bg(object e, uint rgb, float a = 1) => Set(Style(e), "backgroundColor", StyleColor(rgb, a));
        public static void Color(object e, uint rgb) => Set(Style(e), "color", StyleColor(rgb, 1));

        /// <summary>A StyleEnum&lt;T&gt; property inline (flexDirection, justifyContent, alignItems, position, whiteSpace …);
        /// a bare enum name is looked up in UnityEngine.UIElements.</summary>
        public static void Enum(object e, string prop, string enumType, int value)
        {
            try
            {
                var et = T(enumType.Contains('.') ? enumType : "UnityEngine.UIElements." + enumType);
                var styleEnum = T("UnityEngine.UIElements.StyleEnum`1").MakeGenericType(et);
                Set(Style(e), prop, Activator.CreateInstance(styleEnum, System.Enum.ToObject(et, value))!);
            }
            catch (Exception ex) { Plugin.Log.LogInfo($"[ui] style {prop} unavailable ({(ex.InnerException ?? ex).Message})"); }
        }

        public static void Row(object e) => Enum(e, "flexDirection", "FlexDirection", 2);           // Row
        public static void Center(object e) => Enum(e, "alignItems", "Align", 2);                   // Center
        public static void SpaceBetween(object e) => Enum(e, "justifyContent", "Justify", 3);       // SpaceBetween
        public static void JustifyCenter(object e) => Enum(e, "justifyContent", "Justify", 1);      // Center
        public static void Absolute(object e) => Enum(e, "position", "Position", 1);                // Absolute
        public static void Wrap(object e) => Enum(e, "whiteSpace", "WhiteSpace", 0);                // Normal
        public static void NoWrap(object e) => Enum(e, "whiteSpace", "WhiteSpace", 1);              // NoWrap
        public static void Bold(object e) => Enum(e, "unityFontStyleAndWeight", "UnityEngine.FontStyle", 1); // Bold

        /// <summary>Clicks pass through (PickingMode.Ignore) — for pop-ups that must never block FM.</summary>
        public static void ClickThrough(object e)
        {
            try { Set(e, "pickingMode", System.Enum.ToObject(T("UnityEngine.UIElements.PickingMode"), 1)); } catch { }
        }

        public static void Pad(object e, float v)
        {
            foreach (var s in new[] { "paddingLeft", "paddingRight", "paddingTop", "paddingBottom" }) Px(e, s, v);
        }

        public static void Pad(object e, float vertical, float horizontal)
        {
            Px(e, "paddingTop", vertical); Px(e, "paddingBottom", vertical);
            Px(e, "paddingLeft", horizontal); Px(e, "paddingRight", horizontal);
        }

        public static void Radius(object e, float v)
        {
            foreach (var s in new[] { "borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius" }) Px(e, s, v);
        }

        /// <summary>Gives <paramref name="to"/> the font <paramref name="from"/> is drawn with (its resolved style).</summary>
        public static void CopyFont(object from, object to)
        {
            try
            {
                var rs = Refl.Get(from, "resolvedStyle");
                var st = Style(to);
                var def = Refl.Get(rs, "unityFontDefinition");
                if (def != null) try { Set(st, "unityFontDefinition", Activator.CreateInstance(T("UnityEngine.UIElements.StyleFontDefinition"), def)); } catch { }
                var font = Refl.Get(rs, "unityFont");
                if (font != null) try { Set(st, "unityFont", Activator.CreateInstance(T("UnityEngine.UIElements.StyleFont"), font)); } catch { }
            }
            catch { }
        }

        /// <summary>One line per part of an element: type, classes, resolved colour / size / font — for the log.</summary>
        public static string Describe(object root)
        {
            var sb = new System.Text.StringBuilder();
            foreach (var e in FindAll(root, _ => true, 60).Prepend(root))
            {
                string classes = "";
                try { if (Refl.Get(e, "classList") is System.Collections.IEnumerable cl) classes = string.Join(".", cl.Cast<object>()); } catch { }
                object? rs = null; try { rs = Refl.Get(e, "resolvedStyle"); } catch { }
                string R(string p) { try { return Refl.Get(rs, p)?.ToString() ?? "-"; } catch { return "?"; } }
                string text = ""; try { text = Refl.Get(e, "text") as string ?? ""; } catch { }
                sb.Append($"\n  {e.GetType().Name} .{classes} color={R("color")} size={R("fontSize")} opacity={R("opacity")} font={R("unityFont")} def={R("unityFontDefinition")} text=\"{text}\"");
            }
            return sb.ToString();
        }

        /// <summary>
        /// A TextField drawn dark with light text, like the window around it: FM's (or Unity's default)
        /// theme paints the box light grey and the text white, so typed text couldn't be seen (0.31.1).
        /// The text sits in child elements that carry their own colour, so each one is set.
        /// </summary>
        public static void DarkTextField(object field, uint bg, uint ink, uint border, object? fontFrom = null, float fontSize = 13)
        {
            try
            {
                Color(field, ink);
                var parts = FindAll(field, _ => true, 200);
                // 0.33.1: the box was dark but typed text still invisible — the text element inside a
                // TextField carries none of FM's text classes, so it had no font (a Label gets FM's
                // through "sitext label-md"). Each part gets those classes, a size and, when a drawn
                // label is at hand, that label's resolved font.
                foreach (var e in parts.Prepend(field))
                {
                    foreach (var c in new[] { "sitext", "label-md" }) Call(e, "AddToClassList", c);
                    Px(e, "fontSize", fontSize);
                    if (fontFrom != null) CopyFont(fontFrom, e);
                }
                var boxes = parts.Where(e => HasClass(e, "unity-base-text-field__input") || HasClass(e, "unity-text-field__input")).ToList();
                foreach (var e in parts) Color(e, ink);
                foreach (var e in boxes.Count > 0 ? boxes : parts.Take(1).ToList()) { Bg(e, bg); Border(e, 1, border); }
                if (boxes.Count > 0) foreach (var e in parts.Where(e => !boxes.Contains(e))) Bg(e, bg, 0);
            }
            catch (Exception e) { Plugin.Log.LogWarning("[ui] text box colours: " + (e.InnerException ?? e).Message); }
            try
            {
                var sel = Refl.Get(field, "textSelection");
                if (sel != null)
                {
                    Set(sel, "cursorColor", UColor(ink, 1));
                    Set(sel, "selectionColor", UColor(0x3D6FD9, 0.5f));
                }
            }
            catch { }
        }

        public static void Border(object e, float width, uint rgb, float a = 1)
        {
            var st = Style(e);
            foreach (var s in new[] { "Top", "Left", "Right", "Bottom" })
            {
                Set(st, $"border{s}Width", StyleFloat(width));
                Set(st, $"border{s}Color", StyleColor(rgb, a));
            }
        }

        public static void BorderLeft(object e, float width, uint rgb)
        {
            var st = Style(e);
            Set(st, "borderLeftWidth", StyleFloat(width));
            Set(st, "borderLeftColor", StyleColor(rgb, 1));
        }

        public static void BorderBottom(object e, float width, uint rgb)
        {
            var st = Style(e);
            Set(st, "borderBottomWidth", StyleFloat(width));
            Set(st, "borderBottomColor", StyleColor(rgb, 1));
        }

        /// <summary>How far a ScrollView is scrolled down, in pixels (0 when unknown).</summary>
        public static float ScrollY(object scroll)
        {
            try { return Convert.ToSingle(Refl.Get(Refl.Get(scroll, "scrollOffset"), "y") ?? 0f); } catch { return 0f; }
        }

        /// <summary>Scrolls a ScrollView to y pixels from its top; false when it couldn't be set.</summary>
        public static bool SetScrollY(object scroll, float y)
        {
            try
            {
                var p = scroll.GetType().GetProperty("scrollOffset")!;
                p.SetValue(scroll, Activator.CreateInstance(p.PropertyType, 0f, y));
                return true;
            }
            catch { return false; }
        }

        /// <summary>The height of everything inside a ScrollView (0 before the first layout).</summary>
        public static float ScrollContentHeight(object scroll)
        {
            try { return Refl.Get(scroll, "contentContainer") is { } c ? Height(c) : 0f; } catch { return 0f; }
        }

        /// <summary>The element's laid-out height in pixels (0 before the first layout).</summary>
        public static float Height(object e)
        {
            try { return Convert.ToSingle(Refl.Get(Refl.Get(e, "layout"), "height") ?? 0f); } catch { return 0f; }
        }

        private static readonly Dictionary<string, IntPtr> ClassPtrs = new();

        /// <summary>The element re-wrapped as that UI Toolkit type (elements found in FM's tree come
        /// wrapped as plain VisualElements), or null when it isn't one.</summary>
        public static object? As(object el, string typeName)
        {
            try
            {
                var type = T(typeName);
                if (!ClassPtrs.TryGetValue(typeName, out var cls))
                {
                    var store = Refl.FindType("Il2CppInterop.Runtime.Il2CppClassPointerStore`1")?.MakeGenericType(type);
                    cls = store?.GetField("NativeClassPtr", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is IntPtr p ? p : IntPtr.Zero;
                    ClassPtrs[typeName] = cls;
                }
                if (cls == IntPtr.Zero || Refl.Get(el, "Pointer") is not IntPtr ptr || ptr == IntPtr.Zero) return null;
                var own = Il2CppInterop.Runtime.IL2CPP.il2cpp_object_get_class(ptr);
                return Il2CppInterop.Runtime.IL2CPP.il2cpp_class_is_assignable_from(cls, own) ? Activator.CreateInstance(type, ptr) : null;
            }
            catch { return null; }
        }

        public static IntPtr Ptr(object e) => Refl.Get(e, "Pointer") is IntPtr p ? p : IntPtr.Zero;

        /// <summary>Laid out with a size (a hidden screen's elements have none).</summary>
        public static bool OnScreen(object e)
        {
            try
            {
                var r = Refl.Get(e, "worldBound");
                return Convert.ToSingle(Refl.Get(r, "width") ?? 0f) > 1 && Convert.ToSingle(Refl.Get(r, "height") ?? 0f) > 1 && Attached(e);
            }
            catch { return false; }
        }

        /// <summary>The mouse button going down on the element's centre, sent through FM's panel (see PointerEvent).</summary>
        public static void PointerDown(object el) => PointerEvent(TopOf(el), el, "UnityEngine.UIElements.PointerDownEvent", 0);
        public static void PointerUp(object el) => PointerEvent(TopOf(el), el, "UnityEngine.UIElements.PointerUpEvent", 1);

        /// <summary>
        /// A whole click in ONE go: the pointer moved onto the element, the button down and up, with
        /// nothing in between. While the real mouse is over FM's window, FM puts the pointer back at
        /// the real mouse's place on every frame — a press and a release sent a few frames apart
        /// then end on different elements and make no click (0.23.9: the clicks worked only with the
        /// mouse off the screen). Sent together, the frame's own pointer update can't come between.
        /// </summary>
        public static void Click(object el, float fromLeft = -1)
        {
            var root = TopOf(el);
            PointerEvent(root, el, "UnityEngine.UIElements.PointerMoveEvent", 2, fromLeft);
            PointerEvent(root, el, "UnityEngine.UIElements.PointerDownEvent", 0, fromLeft);
            PointerEvent(root, el, "UnityEngine.UIElements.PointerUpEvent", 1, fromLeft);
        }

        /// <summary>
        /// The same three mouse steps at a point <paramref name="fromLeft"/> pixels into the element
        /// (its vertical middle): moving there first, as a hand does. FM's text links only answer a
        /// click on the link under the pointer — they need the move, and a point on the text itself,
        /// which the centre of a wide label is not.
        /// </summary>
        public static void PointerMoveAt(object el, float fromLeft) => PointerEvent(TopOf(el), el, "UnityEngine.UIElements.PointerMoveEvent", 2, fromLeft);
        public static void PointerDownAt(object el, float fromLeft) => PointerEvent(TopOf(el), el, "UnityEngine.UIElements.PointerDownEvent", 0, fromLeft);
        public static void PointerUpAt(object el, float fromLeft) => PointerEvent(TopOf(el), el, "UnityEngine.UIElements.PointerUpEvent", 1, fromLeft);

        /// <summary>The root of the element's own UI document.</summary>
        public static object TopOf(object el)
        {
            var at = el;
            for (var i = 0; i < 300; i++) { var p = Parent(at); if (p == null) break; at = p; }
            return at;
        }

        /// <summary>
        /// A pointer event as UI Toolkit builds it from a mouse event: an IMGUI Event (MouseDown = 0 /
        /// MouseUp = 1, left button) at the element's centre in panel coordinates → PointerXEvent.GetPooled(Event)
        /// → VisualElement.SendEvent. No target is set: the panel picks the element under that point,
        /// exactly as it does for the real mouse.
        /// </summary>
        private static void PointerEvent(object root, object el, string eventType, int mouseType, float fromLeft = -1)
        {
            var bound = Refl.Get(el, "worldBound");
            var center = Refl.Get(bound, "center") ?? throw new InvalidOperationException("the element has no position");
            if (fromLeft >= 0)
            {
                float F(string n) => Convert.ToSingle(Refl.Get(bound, n) ?? 0f);
                var x = F("x") + Math.Min(fromLeft, Math.Max(1, F("width") - 2));
                center = Activator.CreateInstance(T("UnityEngine.Vector2"), x, F("y") + F("height") / 2)!;
            }
            var evType = T("UnityEngine.Event");
            var ev = Activator.CreateInstance(evType)!;
            Set(ev, "type", System.Enum.ToObject(T("UnityEngine.EventType"), mouseType));
            Set(ev, "mousePosition", center);
            Set(ev, "button", 0);
            Set(ev, "clickCount", 1);
            var pooled = T(eventType).GetMethods(BindingFlags.Public | BindingFlags.Static | BindingFlags.FlattenHierarchy)
                .FirstOrDefault(m => m.Name == "GetPooled" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType == evType)
                ?? throw new InvalidOperationException(eventType + ".GetPooled(Event) not found");
            var e = pooled.Invoke(null, new[] { ev })!;
            var send = VE.GetMethods(BindingFlags.Public | BindingFlags.Instance).First(m => m.Name == "SendEvent" && m.GetParameters().Length == 1);
            send.Invoke(root, new[] { e });
            try { e.GetType().GetMethod("Dispose", Type.EmptyTypes)?.Invoke(e, null); } catch { }
        }

        /// <summary>Is `e` the element `ancestor` or drawn inside it?</summary>
        public static bool Inside(object e, object? ancestor)
        {
            if (ancestor == null || Refl.Get(ancestor, "Pointer") is not IntPtr target) return false;
            object? at = e;
            for (var i = 0; at != null && i < 200; i++)
            {
                if (Refl.Get(at, "Pointer") is IntPtr p && p == target) return true;
                at = Parent(at);
            }
            return false;
        }

        /// <summary>Every element (depth-first) under root that matches.</summary>
        public static List<object> FindAll(object root, Func<object, bool> match, int max = 60000)
        {
            var found = new List<object>();
            var stack = new Stack<object>();
            stack.Push(root);
            var seen = 0;
            while (stack.Count > 0 && seen++ < max)
            {
                var e = stack.Pop();
                if (!ReferenceEquals(e, root) && match(e)) found.Add(e);
                var h = Refl.Get(e, "hierarchy");
                int count;
                try { count = Convert.ToInt32(Refl.Get(h, "childCount") ?? 0); } catch { continue; }
                var at = h?.GetType().GetMethod("ElementAt", new[] { typeof(int) });
                for (var i = count - 1; i >= 0; i--)
                {
                    object? c;
                    try { c = at?.Invoke(h, new object[] { i }); } catch { c = null; }
                    if (c != null) stack.Push(c);
                }
            }
            return found;
        }

        /// <summary>First element (depth-first) under root that matches.</summary>
        public static object? Find(object root, Func<object, bool> match, int max = 20000)
        {
            var stack = new Stack<object>();
            stack.Push(root);
            var seen = 0;
            while (stack.Count > 0 && seen++ < max)
            {
                var e = stack.Pop();
                if (!ReferenceEquals(e, root) && match(e)) return e;
                var h = Refl.Get(e, "hierarchy");
                int count;
                try { count = Convert.ToInt32(Refl.Get(h, "childCount") ?? 0); } catch { continue; }
                var at = h?.GetType().GetMethod("ElementAt", new[] { typeof(int) });
                for (var i = count - 1; i >= 0; i--)
                {
                    object? c;
                    try { c = at?.Invoke(h, new object[] { i }); } catch { c = null; }
                    if (c != null) stack.Push(c);
                }
            }
            return null;
        }

        /// <summary>Live instances of a Unity component type, re-wrapped as that type.</summary>
        public static List<object> FindObjects(Type t)
        {
            var found = new List<object>();
            var from = Refl.FindType("Il2CppInterop.Runtime.Il2CppType")?.GetMethod("From", new[] { typeof(Type) });
            var unityObject = Refl.FindType("UnityEngine.Object");
            if (from == null || unityObject == null) return found;
            var il2cppType = from.Invoke(null, new object[] { t });
            var find = unityObject.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => m.Name == "FindObjectsOfType" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType == il2cppType!.GetType());
            if (find == null) return found;
            foreach (var o in Refl.Items(find.Invoke(null, new[] { il2cppType })))
                if (Refl.Get(o, "Pointer") is IntPtr ptr && ptr != IntPtr.Zero) found.Add(Activator.CreateInstance(t, ptr)!);
            return found;
        }
    }

    /// <summary>Reads one value of FM's binding tree by path ("Human/Team/NextMatchLocation").</summary>
    internal static class BindPath
    {
        private static PropertyInfo? _name, _firstChild, _nextSibling, _value, _isNull;
        private static MethodInfo? _asString;

        public static string? ValueAt(object? bindings, string path)
        {
            var node = Refl.Get(bindings, "m_root");
            foreach (var part in path.Split('/'))
            {
                if (node == null) return null;
                Bind(node.GetType());
                var child = Get(_firstChild, node);
                while (child != null && (Get(_name, child) as string) != part) child = Get(_nextSibling, child);
                node = child;
            }
            return node == null ? null : Text(Get(_value, node));
        }

        /// <summary>
        /// A cheap fingerprint of what a tree holds: the names of its top three levels (a few
        /// hundred nodes at most, no values). It moves when FM puts another screen card in the tree
        /// or swaps a card's content — a match report opened from a list, its Player Stats tab.
        /// </summary>
        public static ulong Shape(object? bindings, int maxNodes = 400)
        {
            unchecked
            {
                ulong h = 14695981039346656037;
                var root = Refl.Get(bindings, "m_root");
                if (root == null) return h;
                var queue = new Queue<(object node, int depth)>();
                queue.Enqueue((root, 0));
                var visited = 0;
                while (queue.Count > 0 && visited < maxNodes)
                {
                    var (node, depth) = queue.Dequeue();
                    Bind(node.GetType());
                    for (var child = Get(_firstChild, node); child != null && visited < maxNodes; child = Get(_nextSibling, child))
                    {
                        visited++;
                        foreach (var ch in Get(_name, child) as string ?? "?") { h ^= ch; h *= 1099511628211; }
                        h ^= (ulong)(depth + 1); h *= 1099511628211;
                        if (depth < 2) queue.Enqueue((child, depth + 1));
                    }
                }
                return h;
            }
        }

        /// <summary>
        /// The whole tree as "path = value" lines, keeping the paths <paramref name="keep"/> accepts —
        /// the format of FMTrackerBridge's binding dumps (BindingTreeDump.Collect: same caps, a value
        /// cut at 300 characters and kept on one line), so the screen parsers read both alike.
        /// </summary>
        public static List<string> Collect(object? bindings, Func<string, bool> keep)
        {
            const int MaxNodes = 400_000, MaxDepth = 40;
            var lines = new List<string>();
            var root = Refl.Get(bindings, "m_root");
            if (root == null) return lines;
            var visited = 0;
            var stack = new Stack<(object node, string path, int depth)>();
            stack.Push((root, "", 0));
            while (stack.Count > 0 && visited < MaxNodes)
            {
                var (node, parent, depth) = stack.Pop();
                visited++;
                Bind(node.GetType());
                var p = parent.Length == 0 ? (Get(_name, node) as string ?? "?") : parent + "/" + (Get(_name, node) as string ?? "?");
                if (keep(p))
                {
                    var v = Text(Get(_value, node));
                    if (v != null)
                    {
                        v = v.Replace("\r", " ").Replace("\n", " ");
                        lines.Add($"{p} = {(v.Length > 300 ? v.Substring(0, 300) + "…" : v)}");
                    }
                }
                if (depth >= MaxDepth) continue;
                // Siblings first, so children are visited next (the dump's order).
                var sibling = Get(_nextSibling, node);
                if (sibling != null) stack.Push((sibling, parent, depth));
                var child = Get(_firstChild, node);
                if (child != null) stack.Push((child, p, depth + 1));
            }
            return lines;
        }

        private static void Bind(Type t)
        {
            if (_name != null && _name.DeclaringType!.IsAssignableFrom(t)) return;
            const BindingFlags F = BindingFlags.Public | BindingFlags.Instance;
            _name = t.GetProperty("Name", F);
            _firstChild = t.GetProperty("FirstChild", F);
            _nextSibling = t.GetProperty("NextSibling", F);
            _value = t.GetProperty("Value", F);
        }

        private static object? Get(PropertyInfo? p, object o)
        {
            if (p == null) return null;
            try { return p.GetValue(o); } catch { return null; }
        }

        private static string? Text(object? typed)
        {
            if (typed == null) return null;
            var t = typed.GetType();
            _isNull ??= t.GetProperty("IsNull", BindingFlags.Public | BindingFlags.Instance);
            _asString ??= t.GetMethod("AsString", BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            try
            {
                if (_isNull?.GetValue(typed) is true) return null;
                return _asString?.Invoke(typed, null) as string ?? typed.ToString();
            }
            catch { return null; }
        }
    }
}
