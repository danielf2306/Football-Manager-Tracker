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
            /// <summary>The Kit Picker / config changed this club's kit (else it's FM's own, recorded for the line-up pictures).</summary>
            public bool Changed;
            /// <summary>The goalkeeper's kit (the chosen one, else FM's) — drawn on his line-up shirt (ShirtArt).</summary>
            public KitLook? Gk;
        }

        private static readonly string[] KitNames = { "Home", "Away", "Third" };
        public static volatile Side? Mine, Theirs;

        public static void Set(Side? mine, Side? theirs)
        {
            Mine = mine;
            Theirs = theirs;
            try { MatchPainter.Warm(mine, theirs); } catch { }
            try
            {
                var file = Path.Combine(Plugin.OutDir, "match-kits.json");
                if (mine == null && theirs == null) { if (File.Exists(file)) File.Delete(file); return; }
                string Hex(uint c) => $"\"#{Native.R(c):X2}{Native.G(c):X2}{Native.B(c):X2}\"";
                string One(Side s) =>
                    $"{{\"team\": {s.Team}, \"side\": \"{(s.Home ? "home" : "away")}\", \"kit\": \"{KitNames[s.Kit]}\", " +
                    $"\"shirt\": {Hex(s.Look.Shirt)}, \"trim\": {Hex(s.Look.Trim)}, \"number\": {Hex(s.Look.Number)}, " +
                    $"\"shorts\": {Hex(s.Look.ShortsBg)}, \"socks\": {Hex(s.Look.SocksBg)}, \"source\": \"{s.Look.Source}\", \"changed\": {(s.Changed ? "true" : "false")}}}";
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
            if (s == null || !s.Changed) return false;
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
    ///    object; a goalkeeper's shirt gets his kit drawn (ShirtArt), the same in
    ///    every panel (FM drew him one way in the squad bar, another on the pitch).
    /// Game thread, about once a second; the element search runs every few seconds.
    /// </summary>
    internal static class MatchPainter
    {
        private static DateTime _next = DateTime.MinValue, _nextSearch = DateTime.MinValue;
        private static object? _scoreboard;
        private static readonly List<object> Shirts = new();
        private static bool _loggedShirts, _loggedKeepers, _loggedTalk, _loggedTactics, _talk, _tactics, _failed, _shirtFailed;

        private static bool Shown(object root, string text) =>
            Ui.Find(root, e => (UiTree.Text(e) ?? "").Trim() == text && Ui.Shown(e)) != null;

        /// <summary>Set when FM finishes a line-up shirt (FMTacticsShirt.TrySetupShirt): repaint now, not at the next sweep.</summary>
        private static volatile bool _shirtsChanged;
        private static DateTime _lastEager = DateTime.MinValue;

        public static void Install(HarmonyLib.Harmony harmony)
        {
            var setup = Refl.Method("FM.UI.FMTacticsShirt:TrySetupShirt");
            if (setup == null) { Plugin.Log.LogInfo("[paint] FMTacticsShirt.TrySetupShirt not found — shirts repaint on the sweep only"); return; }
            try
            {
                harmony.Patch(setup, postfix: new HarmonyLib.HarmonyMethod(typeof(MatchPainter).GetMethod(nameof(OnShirtSetUp), System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic)));
            }
            catch (Exception e) { Plugin.Log.LogWarning("[paint] could not hook FMTacticsShirt.TrySetupShirt: " + e.Message); }
        }

        private static void OnShirtSetUp() => _shirtsChanged = true;

        public static void Tick()
        {
            BoardTick();
            // 0.6.11 repainted on a 1 s tick with a full search every 6 s, so a panel FM
            // had just drawn showed FM's shirts for up to 6 s. A shirt FM sets up now
            // triggers a search and repaint on the next frame (at most every 0.4 s).
            var eager = _shirtsChanged && (DateTime.Now - _lastEager).TotalMilliseconds > 400;
            if (!eager && DateTime.Now < _next) return;
            if (eager) { _shirtsChanged = false; _lastEager = DateTime.Now; _nextSearch = DateTime.MinValue; }
            _next = DateTime.Now.AddSeconds(1);
            var mine = MatchKits.Mine; var theirs = MatchKits.Theirs;
            if (!ScreenWatch.MatchRunning || (mine == null && theirs == null)) { _scoreboard = null; _loggedBoard = _loggedReset = _loggedTalk = _loggedTactics = false; Shirts.Clear(); return; }
            try
            {
                var root = NativeUi.MainRoot();
                if (root == null) return;
                if (DateTime.Now >= _nextSearch)
                {
                    _nextSearch = DateTime.Now.AddSeconds(6);
                    Shirts.Clear();
                    KeeperCache.Clear(); // a substitution can move shirts between columns
                    Shirts.AddRange(Ui.FindAll(root, e => Refl.Il2CppClassName(e) == "FM.UI.FMTacticsShirt"));
                    FindPanels(root, mine);
                    // 0.12.16: a team talk ("Pep Talk", "Team Talk", half-time …) lists only our players,
                    // its shirts bound to matchplayer.CurrentKit — FM's kit, not the one chosen.
                    _talk = Ui.Find(root, e => (UiTree.Text(e) ?? "").Trim() is { Length: > 0 } t && t.Length < 40 && t.EndsWith("Talk", StringComparison.OrdinalIgnoreCase) && Ui.Shown(e)) != null;
                    // 0.12.19: the in-match tactics screen (half-time, a pause) shows our side alone —
                    // its tabs "Team Shape" and "Team Instructions" on screen.
                    _tactics = Shown(root, "Team Shape") && Shown(root, "Team Instructions");
                }
                if (Shirts.Count > 0) PaintShirts(root, mine, theirs);
            }
            catch (Exception e)
            {
                if (!_failed) { _failed = true; Plugin.Log.LogWarning("[paint] repainting FM's match UI failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        private static DateTime _nextBoard = DateTime.MinValue, _nextBoardSearch = DateTime.MinValue;

        /// <summary>
        /// The scorebug, several times a second: FM rebuilds it (a replay, the panel reopening) with
        /// its own colours, which 0.11.3 left showing until the 6 s search found the new one.
        /// </summary>
        private static void BoardTick()
        {
            if (DateTime.Now < _nextBoard) return;
            _nextBoard = DateTime.Now.AddMilliseconds(150);
            var mine = MatchKits.Mine; var theirs = MatchKits.Theirs;
            if (!ScreenWatch.MatchRunning || (mine == null && theirs == null)) { _pitch = null; _pitchPtr = IntPtr.Zero; _loggedDots = false; return; }
            try { DotsTick(mine, theirs); }
            catch (Exception e) { if (!_dotsFailed) { _dotsFailed = true; Plugin.Log.LogWarning("[paint] repainting the 2D match's dots failed (game unaffected): " + (e.InnerException ?? e).Message); } }
            try
            {
                if (_scoreboard == null || !Ui.Attached(_scoreboard))
                {
                    _scoreboard = null;
                    if (DateTime.Now < _nextBoardSearch) return;
                    _nextBoardSearch = DateTime.Now.AddSeconds(1);
                    var root = NativeUi.MainRoot();
                    if (root == null) return;
                    // A scoreboard FM has finished building: one with its colour chips. 0.11.4 took the
                    // first .fm-scoreboard at kick-off, still empty, and kept it ("chip not found").
                    _scoreboard = Ui.Find(root, e => Ui.HasClass(e, "fm-scoreboard") && Ui.Find(e, c => Ui.Name(c) == "SIStyleSetter_HColourPrimary") != null);
                    if (_scoreboard == null) return;
                }
                if (!PaintScoreboard(_scoreboard, mine, theirs)) _scoreboard = null; // no chips: look again
            }
            catch (Exception e)
            {
                if (!_failed) { _failed = true; Plugin.Log.LogWarning("[paint] repainting the scorebug failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>
        /// Whether a line-up shirt is the goalkeeper's. FM's own flag (m_isGoalkeeper) is set on the
        /// formation pitch but not in the squad bar at the bottom — there the column's header says "GK".
        /// </summary>
        private static bool IsKeeper(object el, object shirt, bool inBar)
        {
            if (true.Equals(Refl.Get(shirt, "m_isGoalkeeper"))) return true;
            if (!inBar || Refl.Get(el, "Pointer") is not IntPtr ptr) return false;
            if (KeeperCache.TryGetValue(ptr, out var known)) return known;
            var keeper = false;
            var node = Refl.Get(el, "parent");
            for (var up = 0; up < 8 && node != null; up++)
            {
                // the column: the nearest ancestor holding this one shirt and a header
                var shirts = Ui.FindAll(node, e => Refl.Il2CppClassName(e) == "FM.UI.FMTacticsShirt").Count;
                if (shirts > 1) break;
                if (Ui.Find(node, e => (UiTree.Text(e) ?? "").Trim() == "GK") != null) { keeper = true; break; }
                node = Refl.Get(node, "parent");
            }
            KeeperCache[ptr] = keeper;
            return keeper;
        }

        private static readonly Dictionary<IntPtr, bool> KeeperCache = new();

        /// <summary>
        /// The scorebug in the colours of the kits being worn — FM's own pick too, not only a kit the
        /// picker changed. FM's scorebug has no team bars, only two small chips per club
        /// (SIStyleSetter_{H|A}Colour{Primary|Secondary}, 8×14), and FM fills them from its
        /// database colours — not the 3D kit texture the players actually wear (an FMKitSwitcher /
        /// FM27_HEB kit can be another colour altogether). The chips get the worn texture's colours
        /// (the kit picture's chest, else the 3D texture's commonest colour), else the kit's colours.
        /// FM27 Heb Broadcast reads its team boxes from the primary chip, so it follows.
        /// </summary>
        private static bool PaintScoreboard(object board, MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            var log = new List<string>();
            var painted = 0;
            foreach (var s in new[] { mine, theirs })
            {
                if (s == null || s.Look.Source == "none") continue;
                var (shirt, trim, from) = WornColours(s);
                var letter = s.Home ? "H" : "A";
                foreach (var (part, colour) in new[] { ("Primary", shirt), ("Secondary", trim) })
                {
                    var setter = Ui.Find(board, e => Ui.Name(e) == $"SIStyleSetter_{letter}Colour{part}");
                    var chip = setter == null ? null : Ui.First(setter);
                    if (chip == null) { if (part == "Primary") log.Add($"{(s.Home ? "home" : "away")} chip not found"); continue; }
                    painted++;
                    var had = ChipColour(chip);
                    if (had != null && had != Hex(colour))
                    {
                        if (part == "Primary" && !_loggedBoard) log.Add($"{(s.Home ? "home" : "away")} {s.Team} {KitName(s.Kit)}: FM's {had} → {Hex(colour)} / {Hex(trim)} ({from})");
                        else if (part == "Primary" && _loggedBoard && !_loggedReset) { _loggedReset = true; Plugin.Log.LogInfo($"[paint] FM put its colour back on the {(s.Home ? "home" : "away")} chip ({had}) — repainted"); }
                    }
                    Ui.Bg(chip, colour);
                }
            }
            if (!_loggedBoard && painted > 0 && log.Count > 0)
            {
                _loggedBoard = true;
                Plugin.Log.LogInfo("[paint] scorebug chips in the worn kits' colours: " + string.Join("; ", log));
            }
            return painted > 0;
        }

        private static bool _loggedBoard, _loggedReset;

        // ── the 2D match's dots (0.12.17) ───────────────────────────────
        // FMMatchSimulationWidget draws each player as a "circle" (class player-match-simulation-circle,
        // FM's colour bound by an SIStyleSetter) with his KitNumber beside it — FM's kit colours, never
        // the chosen kit. The user's ui-tree: the home squad first (its keeper first), then the away
        // squad. Each widget is read once while still in FM's colours: where the colours change to a
        // third one the away squad starts, and a block's own first colour is its keepers'.
        private static object? _pitch;
        private static IntPtr _pitchPtr;
        private static int _split = -1;
        private static readonly List<bool> DotKeeper = new();
        private static DateTime _nextDots = DateTime.MinValue, _nextPitchSearch = DateTime.MinValue;
        private static bool _loggedDots, _dotsFailed, _loggedDotsUnread;

        private static void DotsTick(MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            if (DateTime.Now < _nextDots) return;
            _nextDots = DateTime.Now.AddMilliseconds(400);
            if (_pitch == null || !Ui.Attached(_pitch))
            {
                _pitch = null;
                if (DateTime.Now < _nextPitchSearch) return;
                _nextPitchSearch = DateTime.Now.AddSeconds(1);
                var root = NativeUi.MainRoot();
                if (root == null) return;
                _pitch = Ui.Find(root, e => Refl.Il2CppClassName(e) == "FM.UI.MatchSimulation.FMMatchSimulationWidget");
                if (_pitch == null) return;
            }
            var circles = Ui.FindAll(_pitch, e => Ui.HasClass(e, "player-match-simulation-circle"));
            if (circles.Count < 4) return;
            var ptr = Refl.Get(_pitch, "Pointer") is IntPtr p ? p : IntPtr.Zero;
            if (ptr != _pitchPtr || _split < 0 || DotKeeper.Count != circles.Count)
            {
                var colours = circles.Select(ChipColour).ToList();
                var first = colours[0];
                var k = colours.FindIndex(c => c != first);
                if (k < 0) return;
                var home = new HashSet<string?> { first, colours[k] };
                var split = colours.FindIndex(k, c => !home.Contains(c));
                if (split < 0)
                {
                    if (!_loggedDotsUnread) { _loggedDotsUnread = true; Plugin.Log.LogInfo($"[paint] 2D dots: the two squads can't be told apart ({string.Join(" ", colours.Distinct())})"); }
                    return;
                }
                DotKeeper.Clear();
                for (var i = 0; i < colours.Count; i++) DotKeeper.Add(colours[i] == colours[i < split ? 0 : split]);
                _split = split;
                _pitchPtr = ptr;
            }
            var homeSide = mine != null && mine.Home ? mine : theirs;
            var awaySide = ReferenceEquals(homeSide, mine) ? theirs : mine;
            var painted = 0;
            for (var i = 0; i < circles.Count; i++)
            {
                var side = i < _split ? homeSide : awaySide;
                if (side == null) continue;
                var keeper = DotKeeper[i];
                if (keeper && side.Gk == null) continue;
                if (!keeper && side.Look.Source == "none") continue;
                var worn = WornColours(side);
                var fill = keeper ? side.Gk!.Shirt : worn.shirt;
                var numberColour = keeper ? Readable(fill, side.Gk!.Number, side.Gk.Trim) : Readable(fill, side.Look.Number, worn.trim);
                if (ChipColour(circles[i]) != Hex(fill)) Ui.Bg(circles[i], fill);
                // 0.12.19: the number is the circle's cousin (Main → SIVisible → … → KitNumber, the circle
                // under Main → Rotation → …), so 0.12.17's look two levels up never found it.
                if (DotNumber(circles[i]) is { } num) Ui.Color(num, numberColour);
                painted++;
            }
            if (!_loggedDots && painted > 0)
            {
                _loggedDots = true;
                Plugin.Log.LogInfo($"[paint] 2D match dots in the worn kits: {painted} ({_split} home, {circles.Count - _split} away, {DotKeeper.Count(x => x)} keepers)");
            }
        }
        private static object? DotNumber(object circle)
        {
            var up = Refl.Get(circle, "parent");
            for (var level = 0; up != null && level < 5; level++, up = Refl.Get(up, "parent"))
                if (Ui.Find(up, e => Ui.Name(e) == "KitNumber", 60) is { } n) return n;
            return null;
        }

        // ── a number that reads on its shirt (0.12.19) ─────────────────
        // The kit's number colour belongs to FM's kit; the shirt can be the 3D texture's (Hapoel
        // Ramat-Gan's away: FM's red shirt, white number — the texture's shirt is white).
        private static double Lum(uint c)
        {
            static double L(int v) { var s = v / 255.0; return s <= 0.03928 ? s / 12.92 : Math.Pow((s + 0.055) / 1.055, 2.4); }
            return 0.2126 * L(Native.R(c)) + 0.7152 * L(Native.G(c)) + 0.0722 * L(Native.B(c));
        }

        internal static double Contrast(uint a, uint b)
        {
            double x = Lum(a), y = Lum(b);
            return (Math.Max(x, y) + 0.05) / (Math.Min(x, y) + 0.05);
        }

        /// <summary>The first wanted colour that reads on bg (contrast 3:1), else black or white, whichever reads better.</summary>
        internal static uint Readable(uint bg, params uint[] wanted)
        {
            foreach (var c in wanted) if (Contrast(bg, c) >= 3) return c;
            uint black = Native.Rgb(17, 17, 17), white = Native.Rgb(255, 255, 255);
            return Contrast(bg, black) >= Contrast(bg, white) ? black : white;
        }

        private static string KitName(int kit) => kit switch { 1 => "Away", 2 => "Third", _ => "Home" };
        private static string Hex(uint c) => $"#{Native.R(c):X2}{Native.G(c):X2}{Native.B(c):X2}";

        private static string? ChipColour(object chip)
        {
            try
            {
                var bg = Refl.Get(Refl.Get(chip, "resolvedStyle"), "backgroundColor");
                if (bg == null) return null;
                int C(string f) => (int)Math.Round(Math.Clamp(Convert.ToSingle(Refl.Get(bg, f) ?? 0f), 0f, 1f) * 255);
                return $"#{C("r"):X2}{C("g"):X2}{C("b"):X2}";
            }
            catch { return null; }
        }

        private static readonly System.Collections.Concurrent.ConcurrentDictionary<(long team, int kit), (uint shirt, uint trim, string from)> Worn = new();
        private static readonly System.Collections.Concurrent.ConcurrentDictionary<(long team, int kit), bool> Sampling = new();

        /// <summary>
        /// The colours a side is seen in: its 3D kit texture's when it has one (sampled off the game
        /// thread the first time — FM's colours meanwhile), else the kit's colours.
        /// </summary>
        private static (uint shirt, uint trim, string from) WornColours(MatchKits.Side s)
        {
            var key = (s.Team, s.Kit);
            if (Worn.TryGetValue(key, out var known)) return known;
            var fallback = (s.Look.Shirt, s.Look.Trim, $"kit colours, {s.Look.Source}");
            var picture = KitImages.PathOf(s.Team, s.Kit);
            var texture = KitImages.Texture3dOf(s.Team, KitName(s.Kit).ToLowerInvariant());
            if (picture == null && texture == null) { Worn[key] = fallback; return fallback; }
            if (Sampling.TryAdd(key, true))
                System.Threading.ThreadPool.QueueUserWorkItem(_ =>
                {
                    try
                    {
                        // The kit picture's chest first: a 3D texture is a UV sheet, and its commonest
                        // colour can be a dark unused area (Hapoel's red kit sampled #1A1D1A).
                        if (picture != null && KitImages.Sample(s.Team, s.Kit) is { } pic)
                            Worn[key] = (pic.Shirt, pic.Trim, "kit picture " + Path.GetFileName(picture));
                        else if (texture != null && KitImages.SampleTexture(texture) is { } look)
                            Worn[key] = (look.Shirt, look.Trim, "3D kit texture " + Path.GetFileName(texture));
                        else Worn[key] = fallback;
                    }
                    catch { Worn[key] = fallback; }
                });
            return fallback;
        }

        /// <summary>Starts sampling the match's 3D kit textures as soon as the kits are known.</summary>
        public static void Warm(MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            foreach (var s in new[] { mine, theirs }) if (s != null) WornColours(s);
        }

        private const string OverlayName = "fmkitpicker-shirt";
        private sealed class Panel { public float X, Y, W, H; public bool Ours; public IntPtr Ptr; }
        private static readonly List<Panel> Panels = new();

        /// <summary>
        /// Which line-up shirts are whose: the "MHFC Formation" / "HRG Formation"
        /// panels, found by their titles and the clubs' short names on FM's
        /// scorebug (0.6.4's kit-object match failed: every shirt holds its own
        /// reference). The squad bar at the bottom is always ours.
        /// </summary>
        private static void FindPanels(object root, MatchKits.Side? mine)
        {
            Panels.Clear();
            if (_scoreboard == null || mine == null) return;
            var homeAbbr = Ui.Find(_scoreboard, e => Ui.Name(e) == "ClubHomeTeamText") is { } h ? UiTree.Text(h) : null;
            var awayAbbr = Ui.Find(_scoreboard, e => Ui.Name(e) == "ClubAwayTeamText") is { } a ? UiTree.Text(a) : null;
            var ourAbbr = mine.Home ? homeAbbr : awayAbbr;
            var theirAbbr = mine.Home ? awayAbbr : homeAbbr;
            if (string.IsNullOrEmpty(ourAbbr) || string.IsNullOrEmpty(theirAbbr)) return;
            var rootWidth = Convert.ToSingle(Refl.Get(Refl.Get(root, "layout"), "width") ?? 0f);
            // 0.12.19: only panels on screen — the match screen's stay in the tree under the half-time
            // tactics, laid out where they were, and their area painted our shirts in the other kit.
            foreach (var title in Ui.FindAll(root, e => (UiTree.Text(e) ?? "").Contains(" Formation") && Ui.Shown(e)))
            {
                var text = UiTree.Text(title) ?? "";
                bool ours = text.Contains(ourAbbr!), theirs = text.Contains(theirAbbr!);
                if (ours == theirs) continue;
                // The panel: the nearest ancestor tall enough to hold a pitch.
                var panel = title;
                for (var up = 0; up < 14 && panel != null; up++)
                {
                    var r = Refl.Get(panel, "worldBound");
                    if (Convert.ToSingle(Refl.Get(r, "height") ?? 0f) >= 220) break;
                    panel = Refl.Get(panel, "parent");
                }
                var wb = panel == null ? null : Refl.Get(panel, "worldBound");
                if (wb == null) continue;
                // 0.6.5 took a container of both panels: a formation panel is a column, not the screen.
                if (rootWidth > 0 && Convert.ToSingle(Refl.Get(wb, "width") ?? 0f) > rootWidth * 0.4f) continue;
                Panels.Add(new Panel
                {
                    X = Convert.ToSingle(Refl.Get(wb, "x")), Y = Convert.ToSingle(Refl.Get(wb, "y")),
                    W = Convert.ToSingle(Refl.Get(wb, "width")), H = Convert.ToSingle(Refl.Get(wb, "height")), Ours = ours, Ptr = Ui.Ptr(panel),
                });
            }
        }

        /// <summary>The formation panel a shirt sits in, by its ancestors (0.12.19; the area was only a fallback).</summary>
        private static Panel? PanelOf(object shirt)
        {
            if (Panels.Count == 0) return null;
            var up = Refl.Get(shirt, "parent");
            for (var level = 0; up != null && level < 40; level++, up = Refl.Get(up, "parent"))
            {
                var ptr = Ui.Ptr(up);
                if (Panels.FirstOrDefault(p => p.Ptr == ptr && ptr != IntPtr.Zero) is { } hit) return hit;
            }
            return null;
        }

        private static void PaintShirts(object root, MatchKits.Side? mine, MatchKits.Side? theirs)
        {
            var rootHeight = Convert.ToSingle(Refl.Get(Refl.Get(root, "layout"), "height") ?? 0f);
            var shirtType = Ui.T("FM.UI.FMTacticsShirt");
            int ours = 0, others = 0, keepers = 0, talk = 0, tactics = 0;
            foreach (var el in Shirts)
            {
              try
              {
                if (!Ui.Attached(el) || Refl.Get(el, "Pointer") is not IntPtr ptr) continue;
                var shirt = Activator.CreateInstance(shirtType, ptr)!;
                var wb = Refl.Get(el, "worldBound");
                float x = Convert.ToSingle(Refl.Get(wb, "x") ?? 0f) + Convert.ToSingle(Refl.Get(wb, "width") ?? 0f) / 2,
                      y = Convert.ToSingle(Refl.Get(wb, "y") ?? 0f) + Convert.ToSingle(Refl.Get(wb, "height") ?? 0f) / 2;
                var inBar = rootHeight > 0 && y > rootHeight * 0.75f;
                var keeper = IsKeeper(el, shirt, inBar);
                bool? isOurs = inBar ? true : PanelOf(el)?.Ours
                    ?? Panels.Where(p => x >= p.X && x <= p.X + p.W && y >= p.Y && y <= p.Y + p.H).OrderBy(p => p.W * p.H).FirstOrDefault()?.Ours;
                if (isOurs == null && _talk) { isOurs = true; talk++; }
                if (isOurs == null && _tactics) { isOurs = true; tactics++; }
                if (isOurs == null) continue;
                var side = isOurs.Value ? mine : theirs;
                if (side == null) continue;
                if (keeper)
                {
                    if (side.Gk == null) continue;
                    if (Overlay(el, shirt, ShirtArt.PathFor(side.Gk), Readable(side.Gk.Shirt, side.Gk.Number, side.Gk.Trim))) keepers++;
                    continue;
                }
                if (isOurs.Value) ours++; else others++;
                var worn = WornColours(side);
                Overlay(el, shirt, KitImages.PathOf(side.Team, side.Kit), Readable(worn.shirt, side.Look.Number, worn.trim));
              }
              catch (Exception e)
              {
                  if (!_shirtFailed) { _shirtFailed = true; Plugin.Log.LogWarning("[paint] one line-up shirt couldn't be repainted (the others go on): " + (e.InnerException ?? e)); }
              }
            }
            if (!_loggedShirts && ours + others > 0)
            {
                _loggedShirts = true;
                Plugin.Log.LogInfo($"[paint] line-up shirts repainted: {ours} ours, {others} theirs ({Panels.Count} formation panel(s) found)");
            }
            if (!_loggedTactics && tactics > 0)
            {
                _loggedTactics = true;
                Plugin.Log.LogInfo($"[paint] match tactics screen shirts in our kit: {tactics}");
            }
            if (!_loggedTalk && talk > 0)
            {
                _loggedTalk = true;
                Plugin.Log.LogInfo($"[paint] team talk shirts repainted: {talk}");
            }
            if (!_loggedKeepers && keepers > 0)
            {
                _loggedKeepers = true;
                Plugin.Log.LogInfo($"[paint] goalkeepers' line-up shirts drawn in their kit: {keepers}");
            }
        }

        /// <summary>
        /// A layer on top of the shirt: the kit's picture and the shirt number
        /// in FM's own number style. 0.6.4 replaced the picture of FM's image
        /// (it vanished); 0.6.5 made FM's image transparent, which hid its
        /// number too (the number lives inside it) while the picture under it
        /// never showed. FM's shirt now stays as it is, covered.
        /// </summary>
        private static bool Overlay(object el, object shirt, string? picture, uint numberColour)
        {
            var tex = Ui.Texture(picture);
            if (tex == null) return false;
            var numberSource = Refl.Get(shirt, "m_shirtNumberText");
            var number = numberSource == null ? "" : UiTree.Text(numberSource) ?? "";
            var layer = Ui.Last(el) is { } last && Ui.Name(last) == OverlayName ? last : null;
            var created = layer == null;
            if (created)
            {
                // 0.12.17: sized in percent of FM's shirt — a shirt not laid out yet (the team talk's)
                // reads 0×0, and a layer that size showed only the number, off to the left.
                var layout = Refl.Get(el, "layout");
                float h = Convert.ToSingle(Refl.Get(layout, "height") ?? 0f);
                if (!(h > 1)) h = Convert.ToSingle(Refl.Get(Refl.Get(el, "worldBound"), "height") ?? 0f);
                layer = Ui.El(classes: "position-absolute justify-content-center align-items-center", name: OverlayName);
                Ui.Absolute(layer);
                Ui.Px(layer, "left", 0); Ui.Px(layer, "top", 0);
                Ui.Pct(layer, "width", 100); Ui.Pct(layer, "height", 100);
                Ui.Set(layer, "pickingMode", Enum.ToObject(Ui.T("UnityEngine.UIElements.PickingMode"), 1)); // clicks reach FM's shirt
                var img = Ui.El("UnityEngine.UIElements.Image", "position-absolute");
                Ui.Absolute(img);
                Ui.Px(img, "left", 0); Ui.Px(img, "top", 0);
                Ui.Pct(img, "width", 100); Ui.Pct(img, "height", 100);
                Ui.Set(img, "image", tex);
                try { Ui.Set(img, "scaleMode", Enum.ToObject(Ui.T("UnityEngine.ScaleMode"), 2)); } catch { }
                Ui.Set(img, "pickingMode", Enum.ToObject(Ui.T("UnityEngine.UIElements.PickingMode"), 1));
                Ui.Add(layer, img);
                // FM's own number classes, so it reads like the shirts around it.
                var classes = numberSource == null ? "sitext label-md" : string.Join(" ", Refl.Items(Refl.Get(numberSource, "m_ClassList")).Select(c => c?.ToString()));
                var label = Ui.Label(number, classes);
                Ui.Color(label, numberColour);
                // centred over the whole shirt, and small enough for a small one (the team talk's 24 px)
                Ui.Absolute(label);
                Ui.Px(label, "left", 0); Ui.Px(label, "top", 0);
                Ui.Pct(label, "width", 100); Ui.Pct(label, "height", 100);
                foreach (var m in new[] { "marginLeft", "marginRight", "marginTop", "marginBottom", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom" }) Ui.Px(label, m, 0);
                Ui.CenterText(label);
                if (h > 1 && h < 30) Ui.Px(label, "fontSize", Math.Max(7f, h * 0.42f));
                Ui.Set(label, "pickingMode", Enum.ToObject(Ui.T("UnityEngine.UIElements.PickingMode"), 1));
                Ui.Add(layer, label);
                Ui.Add(el, layer);
            }
            // FM's own shirt under ours: hidden, so no part of it shows round the edges
            // (its number goes with it — ours is on the layer).
            if (Ui.Find(el, e => Ui.Name(e) == "fm-tactics-shirt-kit-image") is { } own) Ui.Opacity(own, 0f);
            // 0.12.21: kept up to date on every pass. Since 0.8.6 this ran only when FM's own image was
            // NOT found (an `if` slipped in before this `else`), so a shirt FM reused for a substitute
            // kept the old player's number.
            if (!created)
            {
                // the picture can change (a keeper comes on in another kit, a texture was unloaded)
                if (Ui.First(layer!) is { } img && (Refl.Get(img, "image") is not { } current || !Ui.Alive(current) || !Equals(Refl.Get(current, "Pointer"), Refl.Get(tex, "Pointer"))))
                    Ui.Set(img, "image", tex);
                if (Ui.Last(layer!) is { } label)
                {
                    if (UiTree.Text(label) != number && number.Length > 0) Ui.Text(label, number);
                    Ui.Color(label, numberColour);
                }
            }
            return true;
        }
    }
}
