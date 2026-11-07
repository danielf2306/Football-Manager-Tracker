using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace FMKitPicker
{
    /// <summary>
    /// The kits chosen for the match being played (set when it loads,
    /// cleared when it ends) — for the parts of FM's UI that keep FM's own
    /// pick (MatchPainter) and for other mods: the scoreboard of FM27 Heb
    /// Broadcast reads FM's colours, which still name FM's kit.
    ///
    /// Other mods can read BepInEx/FMKitPicker/match-kits.json, or call
    /// FMKitPicker.Api.TryGetMatchKit by reflection.
    /// </summary>
    internal static class MatchKits
    {
        internal sealed class Side
        {
            public long Team;
            public bool Home;
            public int Kit; // 0 home, 1 away, 2 third
            public KitLook Look = null!;
        }

        private static readonly string[] KitNames = { "Home", "Away", "Third" };
        public static volatile Side? Mine, Theirs;

        public static void Set(Side? mine, Side? theirs)
        {
            Mine = mine;
            Theirs = theirs;
            try
            {
                var file = Path.Combine(Plugin.OutDir, "match-kits.json");
                if (mine == null && theirs == null) { if (File.Exists(file)) File.Delete(file); return; }
                string Hex(uint c) => $"\"#{Native.R(c):X2}{Native.G(c):X2}{Native.B(c):X2}\"";
                string One(Side s) =>
                    $"{{\"team\": {s.Team}, \"side\": \"{(s.Home ? "home" : "away")}\", \"kit\": \"{KitNames[s.Kit]}\", " +
                    $"\"shirt\": {Hex(s.Look.Shirt)}, \"trim\": {Hex(s.Look.Trim)}, \"number\": {Hex(s.Look.Number)}, " +
                    $"\"shorts\": {Hex(s.Look.ShortsBg)}, \"socks\": {Hex(s.Look.SocksBg)}, \"source\": \"{s.Look.Source}\"}}";
                var sides = new[] { mine, theirs }.Where(s => s != null).Select(s => "    " + One(s!));
                File.WriteAllText(file, "{\n  \"written\": \"" + DateTime.Now.ToString("s") + "\",\n  \"kits\": [\n" + string.Join(",\n", sides) + "\n  ]\n}\n", Encoding.UTF8);
            }
            catch (Exception e) { Plugin.Log.LogWarning("[kits] match-kits.json: " + e.Message); }
        }

        public static void Clear() => Set(null, null);

        public static Side? Of(long team) =>
            Mine is { } m && m.Team == team ? m : Theirs is { } t && t.Team == team ? t : null;
    }

    /// <summary>For other plugins (by reflection): the kit chosen for a club in the match being played.</summary>
    public static class Api
    {
        /// <summary>True when the Kit Picker changed this club's kit for the current match; colours are 0xRRGGBB.</summary>
        public static bool TryGetMatchKit(long teamId, out string kit, out int shirtRgb, out int trimRgb, out int numberRgb)
        {
            kit = ""; shirtRgb = trimRgb = numberRgb = 0;
            var s = MatchKits.Of(teamId);
            if (s == null) return false;
            int Rgb(uint c) => Native.R(c) << 16 | Native.G(c) << 8 | Native.B(c);
            kit = new[] { "Home", "Away", "Third" }[s.Kit];
            shirtRgb = Rgb(s.Look.Shirt); trimRgb = Rgb(s.Look.Trim); numberRgb = Rgb(s.Look.Number);
            return true;
        }
    }

    /// <summary>
    /// Repaints, during the match, the parts of FM's own UI that draw FM's
    /// kit pick rather than the 3D setup (0.6.3's UI probe):
    ///  • the scorebug's colour chips — SIStyleSetter_{H|A}Colour{Primary|Secondary}
    ///    under .fm-scoreboard (MHFC showed #F8F8F8 / #207830, its away kit);
    ///  • the line-up shirts (FMTacticsShirt, bound to match.tactic.CurrentKit):
    ///    the chosen kit's picture replaces the shirt icon. Ours are the squad
    ///    bar's (the bottom of the screen) and every shirt showing the same kit
    ///    object; goalkeepers keep theirs.
    /// Game thread, about once a second; the element search runs every few seconds.
    /// </summary>
    internal static class MatchPainter
    {
        private static DateTime _next = DateTime.MinValue, _nextSearch = DateTime.MinValue;
        private static object? _scoreboard;
        private static readonly List<object> Shirts = new();
        private static bool _loggedShirts, _failed;

        public static void Tick()
        {
            if (DateTime.Now < _next) return;
            _next = DateTime.Now.AddSeconds(1);
            var mine = MatchKits.Mine; var theirs = MatchKits.Theirs;
            if (!ScreenWatch.MatchRunning || (mine == null && theirs == null)) { _scoreboard = null; Shirts.Clear(); return; }
            try
            {
                var root = NativeUi.MainRoot();
                if (root == null) return;
                if (DateTime.Now >= _nextSearch)
                {
                    _nextSearch = DateTime.Now.AddSeconds(6);
                    if (_scoreboard == null || !Ui.Attached(_scoreboard)) _scoreboard = Ui.Find(root, e => Ui.HasClass(e, "fm-scoreboard"));
                    Shirts.Clear();
                    Shirts.AddRange(Ui.FindAll(root, e => Refl.Il2CppClassName(e) == "FM.UI.FMTacticsShirt"));
                }
                if (_scoreboard != null) PaintScoreboard(_scoreboard, mine, theirs);
                if (Shirts.Count > 0) PaintShirts(root, mine, theirs);
            }
            catch (Exception e)
            {
                if (!_failed) { _failed = true; Plugin.Log.LogWarning("[paint] repainting FM's match UI failed (game unaffected): " + (e.InnerException ?? e).Message); }
            }
        }

        private static void PaintScoreboard(object board, MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            foreach (var s in new[] { mine, theirs })
            {
                if (s == null) continue;
                var letter = s.Home ? "H" : "A";
                foreach (var (part, colour) in new[] { ("Primary", s.Look.Shirt), ("Secondary", s.Look.Trim) })
                {
                    var setter = Ui.Find(board, e => Ui.Name(e) == $"SIStyleSetter_{letter}Colour{part}");
                    var chip = setter == null ? null : Ui.First(setter);
                    if (chip != null) Ui.Bg(chip, colour);
                }
            }
        }

        private static void PaintShirts(object root, MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            var rootHeight = Convert.ToSingle(Refl.Get(Refl.Get(root, "layout"), "height") ?? 0f);
            var shirtType = Ui.T("FM.UI.FMTacticsShirt");
            var infos = new List<(object shirt, IntPtr kitRef, bool bottom)>();
            foreach (var el in Shirts)
            {
                if (!Ui.Attached(el) || Refl.Get(el, "Pointer") is not IntPtr ptr) continue;
                var shirt = Activator.CreateInstance(shirtType, ptr)!;
                if (true.Equals(Refl.Get(shirt, "m_isGoalkeeper"))) continue;
                var data = Refl.Get(shirt, "m_outfieldData");
                var target = data?.GetType().GetMethods().FirstOrDefault(m => m.Name == "Get" && !m.IsGenericMethodDefinition && m.GetParameters().Length == 0)?.Invoke(data, null);
                var kitRef = Refl.Get(target, "Pointer") is IntPtr k ? k : IntPtr.Zero;
                var y = Convert.ToSingle(Refl.Get(Refl.Get(el, "worldBound"), "y") ?? 0f);
                infos.Add((shirt, kitRef, rootHeight > 0 && y > rootHeight * 0.75f));
            }
            if (infos.Count == 0) return;
            // Ours: the squad bar at the bottom, and every shirt showing the same kit object.
            var ourRefs = new HashSet<IntPtr>(infos.Where(i => i.bottom && i.kitRef != IntPtr.Zero).Select(i => i.kitRef));
            if (!_loggedShirts)
            {
                _loggedShirts = true;
                Plugin.Log.LogInfo($"[paint] line-up shirts: {infos.Count} outfield, {infos.Count(i => i.bottom)} in the squad bar, {infos.Select(i => i.kitRef).Distinct().Count()} kit object(s)");
            }
            foreach (var (shirt, kitRef, bottom) in infos)
            {
                var ours = bottom || (kitRef != IntPtr.Zero && ourRefs.Contains(kitRef));
                var side = ours ? mine : (ourRefs.Count > 0 && kitRef != IntPtr.Zero ? theirs : null);
                if (side == null) continue;
                var tex = Ui.Texture(KitImages.PathOf(side.Team, side.Kit));
                var img = Refl.Get(shirt, "m_kitImage");
                if (tex == null || img == null) continue;
                var current = Refl.Get(img, "image");
                if (current != null && Refl.Get(current, "Pointer") is IntPtr c && Refl.Get(tex, "Pointer") is IntPtr t && c == t) continue;
                Ui.Set(img, "image", tex);
                try { Ui.Set(img, "scaleMode", Enum.ToObject(Ui.T("UnityEngine.ScaleMode"), 2)); } catch { }
            }
        }
    }
}
