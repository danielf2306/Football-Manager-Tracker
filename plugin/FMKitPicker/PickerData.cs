using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using HarmonyLib;

namespace FMKitPicker
{
    /// <summary>How one kit looks: the colours FM draws its kit icon with (Win32 COLORREF).</summary>
    internal sealed class KitLook
    {
        public uint Shirt, Trim, Outline, Number, ShortsBg, ShortsFg, SocksBg, SocksFg;
        /// <summary>The number's outline; null in kits.txt lines from before 0.5.1.</summary>
        public uint? NumberOutline;
        public int Style;
        /// <summary>"fm" (FM's own data for this kit), "match" (learnt when a match loaded), "club" (club colours — a guess).</summary>
        public string Source = "fm";
        /// <summary>For a club's own 3D keeper texture ("k3d"): which one — "gk_home", "gk_away" or "gk_third". In memory only.</summary>
        public string? Texture;
        /// <summary>The 3D texture file of a club's keeper kit — the drawn shirt is covered with its front (ShirtArt). In memory only.</summary>
        public string? TexturePath;

        public string Line(long teamId, int kitType) =>
            string.Join("|", new object[] { teamId, kitType, Shirt, Trim, Outline, Number, ShortsBg, ShortsFg, SocksBg, SocksFg, Style, Source }
                .Concat(NumberOutline is { } o ? new object[] { o } : Array.Empty<object>()));

        public static (long team, int kit, KitLook look)? Parse(string line)
        {
            var p = line.Split('|');
            if (p.Length < 12) return null;
            try
            {
                var k = new KitLook
                {
                    Shirt = uint.Parse(p[2]), Trim = uint.Parse(p[3]), Outline = uint.Parse(p[4]), Number = uint.Parse(p[5]),
                    ShortsBg = uint.Parse(p[6]), ShortsFg = uint.Parse(p[7]), SocksBg = uint.Parse(p[8]), SocksFg = uint.Parse(p[9]),
                    Style = int.Parse(p[10]), Source = p[11],
                    NumberOutline = p.Length > 12 && uint.TryParse(p[12], out var no) ? no : null,
                };
                return (long.Parse(p[0]), int.Parse(p[1]), k);
            }
            catch { return null; }
        }
    }

    /// <summary>
    /// What the picker window shows, made on the game's thread and handed to
    /// the window's thread whole (immutable once published).
    /// </summary>
    internal sealed class PickerSnapshot
    {
        public bool OnScreen;
        public long MyTeam, Opponent;
        /// <summary>Human/Team/NextMatchLocation: 2 when we're away (seen on an away match), 1 presumably home; 0 unknown.</summary>
        public int Location;
        /// <summary>game/GameCurrentManager/Team/NextMatchCompetition/UniqueId — the competition's logo in the picker.</summary>
        public long Competition;
        /// <summary>[0] Home, [1] Away, [2] Third — null when the colours aren't known.</summary>
        public KitLook?[] MyKits = new KitLook?[3], OppKits = new KitLook?[3];
        /// <summary>Whether the club has that kit (Home always).</summary>
        public bool[] MyHas = { true, true, true }, OppHas = { true, true, true };
        /// <summary>The goalkeeper kits FM has for each club (KitHomeGK / KitAwayGK / KitThirdGK) — colours only, FM draws no picture of them.</summary>
        public KitLook?[] MyGk = new KitLook?[KitCache.GkKits], OppGk = new KitLook?[KitCache.GkKits];
        /// <summary>Which goalkeeper kits to offer: FM's own, a repeat of an earlier one left out.</summary>
        public bool[] MyGkHas = new bool[KitCache.GkKits], OppGkHas = new bool[KitCache.GkKits];
    }

    /// <summary>The kits chosen with "Ready" — for the match against Opponent only.</summary>
    internal sealed class KitChoice
    {
        public long Opponent, MyTeam;
        /// <summary>-1 Auto, 0 Home, 1 Away, 2 Third.</summary>
        public int My = -1, Opp = -1;
        /// <summary>The goalkeepers' kit: -1 Auto (FM's), 0 Home GK, 1 Away GK, 2 Third GK, 3 / 4 the alternatives.</summary>
        public int MyGk = -1, OppGk = -1;
        public bool Any => My >= 0 || Opp >= 0 || MyGk >= 0 || OppGk >= 0;
    }

    /// <summary>
    /// Kits remembered between sessions: FM shows the opponent's kits nowhere
    /// on the line-up screen, so each match that loads teaches the plugin the
    /// colours of the kit FM picked for both clubs
    /// (BepInEx/FMKitPicker/kits.txt).
    /// </summary>
    internal static class KitCache
    {
        private static readonly object Gate = new();
        private static readonly Dictionary<(long, int), KitLook> Kits = new();
        private static string _file = "";

        public static void Load(string dir)
        {
            _file = Path.Combine(dir, "kits.txt");
            try
            {
                if (!File.Exists(_file)) return;
                foreach (var line in File.ReadAllLines(_file))
                    if (KitLook.Parse(line) is { } k) Kits[(k.team, k.kit)] = k.look;
                Plugin.Log.LogInfo($"[picker] {Kits.Count} remembered kit(s) loaded");
            }
            catch (Exception e) { Plugin.Log.LogWarning("[picker] kits.txt: " + e.Message); }
        }

        /// <summary>Goalkeeper kits are kept as kit 3 (Home GK), 4 (Away GK), 5 (Third GK).</summary>
        public const int GkOffset = 3;
        /// <summary>FM's three goalkeeper kits, then the club's own from its 3D textures (up to three) and the alternatives (GoalkeeperAlternatives).</summary>
        public const int GkKits = 7;

        public static KitLook? Get(long team, int kit)
        {
            lock (Gate) return Kits.TryGetValue((team, kit), out var k) ? k : null;
        }

        public static void Remember(long team, int kit, KitLook look)
        {
            if (team <= 0 || kit < 0 || kit >= GkOffset + GkKits) return;
            lock (Gate)
            {
                if (Kits.TryGetValue((team, kit), out var had) && had.Line(team, kit) == look.Line(team, kit)) return;
                Kits[(team, kit)] = look;
                try { File.WriteAllLines(_file, Kits.Select(e => e.Value.Line(e.Key.Item1, e.Key.Item2))); }
                catch (Exception e) { Plugin.Log.LogWarning("[picker] saving kits.txt: " + e.Message); }
            }
        }

        /// <summary>A TeamKitSetup's playerKit (UnityEngine.Color fields, 0..1) as a KitLook.</summary>
        public static KitLook? FromPlayerKit(object? playerKit)
        {
            if (playerKit == null) return null;
            uint? C(string f)
            {
                var c = Refl.Get(playerKit, f);
                if (c == null) return null;
                try
                {
                    int Ch(string n) => (int)Math.Round(Convert.ToSingle(Refl.Get(c, n)) * 255f);
                    return Native.Rgb(Ch("r"), Ch("g"), Ch("b"));
                }
                catch { return null; }
            }
            var shirt = C("shirtBackgroundColor");
            if (shirt == null) return null;
            return new KitLook
            {
                Shirt = shirt.Value, Trim = C("shirtForegroundColor") ?? shirt.Value, Outline = C("shirtOutlineColor") ?? shirt.Value,
                Number = C("shirtNumberColor") ?? Native.Rgb(255, 255, 255), NumberOutline = C("shirtNumberOutlineColor"),
                ShortsBg = C("shortsBackgroundColor") ?? shirt.Value, ShortsFg = C("shortsForegroundColor") ?? shirt.Value,
                SocksBg = C("socksBackgroundColor") ?? shirt.Value, SocksFg = C("socksForegroundColor") ?? shirt.Value,
                Style = Convert.ToInt32(Refl.Get(playerKit, "shirtStyle") ?? 0), Source = "match",
            };
        }
    }

    /// <summary>
    /// Watches FM's UI binding tree (SI.Bindable.Bindings.Update — the game's
    /// thread) for the pre-match Team Selection screen — PrimaryTabString
    /// "Team Selection" with the continue button on "SubmitTeam" and no match
    /// loaded — and reads both clubs' kits from it for the picker:
    /// Human/Team/Kit{Home,Away,Third}/… for ours (FM binds them there),
    /// Human/Team/NextMatchOpponent/… for theirs (only club colours are bound,
    /// so remembered kits — KitCache — fill in).
    /// </summary>
    internal static class ScreenWatch
    {
        private static readonly string[] KitNodes = { "KitHome", "KitAway", "KitThird" };
        private static string _gkLogged = "", _gkRawLogged = "";
        private static readonly string[] GkNodes = { "KitHomeGK", "KitAwayGK", "KitThirdGK" };
        private static readonly string[] KitNames = { "Home", "Away", "Third" };

        public static volatile PickerSnapshot Current = new();
        public static volatile KitChoice? Choice;
        /// <summary>Set by KitOverride once a match loaded with the choice: the next pre-match screen starts from Auto again.</summary>
        public static volatile bool ChoiceUsed;
        /// <summary>
        /// Set when a match starts loading (KitOverride). 0.4.0 left the button
        /// up through the whole match: the game-world UI behind the match keeps
        /// "Team Selection" / "SubmitTeam". Cleared once that tree shows any
        /// other screen.
        /// </summary>
        public static volatile bool MatchRunning;
        private static long _lastCheckTicks;

        /// <summary>The pre-match Team Selection screen is up right now: seen within 2 s, no match loading or running.</summary>
        public static bool Showing() =>
            Current.OnScreen && !MatchRunning
            && DateTime.UtcNow.Ticks - System.Threading.Interlocked.Read(ref _lastCheckTicks) < TimeSpan.TicksPerSecond * 2;

        private static IntPtr _tree;
        private static DateTime _lastCheck = DateTime.MinValue, _lastRead = DateTime.MinValue;
        private static readonly Dictionary<(long, int), bool> Licensed = new();
        private static bool _probed;

        public static void Install(Harmony harmony)
        {
            Patch(harmony, "SI.Bindable.Bindings:Update", nameof(OnUiFrame));
            Patch(harmony, "FM.Match.Match3DBuilder:OnDestroy", nameof(OnMatchGone));
        }

        private static void Patch(Harmony h, string target, string hook)
        {
            var m = Refl.Method(target);
            if (m == null) { Plugin.Log.LogWarning($"[picker] {target} not found"); return; }
            try { h.Patch(m, postfix: new HarmonyMethod(typeof(ScreenWatch).GetMethod(hook, BindingFlags.Static | BindingFlags.NonPublic))); }
            catch (Exception e) { Plugin.Log.LogWarning($"[picker] could not hook {target}: {e.Message}"); }
        }

        private static void OnMatchGone()
        {
            GkProbe.Reset();
            KitSwap.Reset();
            MatchKits.Clear();
            if (Choice != null && ChoiceUsed) { Choice = null; ChoiceUsed = false; Plugin.Log.LogInfo("[picker] match over — the kit choice is back to Auto"); }
        }

        private static void OnUiFrame(object __instance)
        {
            if (UiTree.Requested) UiTree.Tick(false); // F10 on any screen, the match too
            if (MatchRunning && Plugin.NativeMode) MatchPainter.Tick();
            if (!Check(__instance) || !Plugin.NativeMode) return;
            NativeUi.Tick(Showing());
        }

        /// <summary>Reads the screen state; true when this frame was the (throttled) check of the tab tree.</summary>
        private static bool Check(object __instance)
        {
            try
            {
                var now = DateTime.Now;
                if ((now - _lastCheck).TotalMilliseconds < 400) return false;
                // Several binding trees tick; the one with the tab bar is ours.
                var ptr = Refl.Get(__instance, "Pointer") is IntPtr p ? p : IntPtr.Zero;
                if (_tree != IntPtr.Zero && ptr != _tree) return false;
                var tab = Tree.ValueAt(__instance, "gameworldsubtabsandbookmarks/PrimaryTabString");
                if (tab == null) return false;
                _tree = ptr;
                _lastCheck = now;
                System.Threading.Interlocked.Exchange(ref _lastCheckTicks, DateTime.UtcNow.Ticks);

                var on = tab == "Team Selection" && Tree.ValueAt(__instance, "continue/State") == "SubmitTeam";
                UiTree.Tick(on && !MatchRunning);
                var was = Current.OnScreen;
                if (!on)
                {
                    if (MatchRunning) Plugin.Log.LogInfo("[picker] left the match screens — the button comes back on the next Team Selection");
                    MatchRunning = false;
                    if (was) Current = new PickerSnapshot();
                    return true;
                }
                if (!was && ChoiceUsed) { Choice = null; ChoiceUsed = false; }
                if (was && (now - _lastRead).TotalSeconds < 3) return true;
                _lastRead = now;
                Current = Read(__instance);
                if (!was) Plugin.Log.LogInfo($"[picker] Team Selection before a match: my team {Current.MyTeam}, opponent {Current.Opponent} — Kit Picker button shown");
                return true;
            }
            catch (Exception e)
            {
                _lastCheck = DateTime.Now.AddSeconds(5);
                Plugin.Log.LogWarning("[picker] reading the screen failed (game unaffected): " + e.Message);
                return false;
            }
        }

        private static PickerSnapshot Read(object tree)
        {
            var s = new PickerSnapshot { OnScreen = true };
            long.TryParse(Tree.ValueAt(tree, "Human/Team/UniqueId"), out s.MyTeam);
            long.TryParse(Tree.ValueAt(tree, "Human/Team/NextMatchOpponent/UniqueId"), out s.Opponent);
            int.TryParse(Tree.ValueAt(tree, "Human/Team/NextMatchLocation"), out s.Location);
            long.TryParse(Tree.ValueAt(tree, "game/GameCurrentManager/Team/NextMatchCompetition/UniqueId"), out s.Competition);
            KitBinder.RequestOnce(tree);

            for (var k = 0; k < 3; k++)
            {
                var mine = FromTree(tree, "Human/Team/" + KitNodes[k]);
                if (mine != null) KitCache.Remember(s.MyTeam, k, mine);
                s.MyKits[k] = mine ?? KitCache.Get(s.MyTeam, k);

                var theirs = FromTree(tree, "Human/Team/NextMatchOpponent/" + KitNodes[k]);
                if (theirs != null) KitCache.Remember(s.Opponent, k, theirs);
                s.OppKits[k] = theirs ?? KitCache.Get(s.Opponent, k);
            }
            s.MyKits[0] ??= ClubColours(tree, "Human/Team/TeamContainer");
            s.OppKits[0] ??= ClubColours(tree, "Human/Team/NextMatchOpponent/TeamContainer");

            for (var k = 1; k < 3; k++)
            {
                var kind = k == 1 ? "away" : "third";
                s.MyHas[k] = s.MyKits[k] != null || KitImages.PathOf(s.MyTeam, k) != null || KitImages.Texture3dOf(s.MyTeam, kind) != null || HasKit(s.MyTeam, k);
                s.OppHas[k] = s.OppKits[k] != null || KitImages.PathOf(s.Opponent, k) != null || KitImages.Texture3dOf(s.Opponent, kind) != null || HasKit(s.Opponent, k);
            }

            // The goalkeeper kits — only what FM has (KitBinder asks for them), nothing added.
            for (var k = 0; k < 3; k++)
            {
                var mine = FromTree(tree, "Human/Team/" + GkNodes[k]);
                if (mine != null) KitCache.Remember(s.MyTeam, KitCache.GkOffset + k, mine);
                s.MyGk[k] = mine ?? KitCache.Get(s.MyTeam, KitCache.GkOffset + k);
                var theirs = FromTree(tree, "Human/Team/NextMatchOpponent/" + GkNodes[k]);
                if (theirs != null) KitCache.Remember(s.Opponent, KitCache.GkOffset + k, theirs);
                s.OppGk[k] = theirs ?? KitCache.Get(s.Opponent, KitCache.GkOffset + k);
            }
            GkOffered(s.MyGk, s.MyGkHas);
            GkOffered(s.OppGk, s.OppGkHas);
            // FM keeps one goalkeeper kit per club (its away / third are the same colours), so two
            // alternatives are offered too — goalkeeper colours that clash with neither team.
            // Every colour on the pitch: both clubs' outfield kits — shirt and trim, and the colours of
            // their pictures (FM's data can differ: HRG's home is black with red trim in FM, red in the
            // picture) — and both FM keepers.
            foreach (var (team, gk, has) in new[] { (s.MyTeam, s.MyGk, s.MyGkHas), (s.Opponent, s.OppGk, s.OppGkHas) })
            {
                // The club's own colours: its kits (FM's shirt and trim, and their pictures' — FM's data
                // can differ) and its FM keeper. The opponent's don't change what the club is offered.
                var outfield = team == s.MyTeam ? s.MyKits : s.OppKits;
                var taken = new List<uint>();
                for (var k = 0; k < 3; k++)
                {
                    if (outfield[k] is { } look) { taken.Add(look.Shirt); taken.Add(look.Trim); }
                    if (KitImages.PathOf(team, k) != null && KitImages.Sample(team, k) is { } pic) { taken.Add(pic.Shirt); taken.Add(pic.Trim); }
                }
                taken.AddRange(gk.Take(3).Where(k => k != null).Select(k => k!.Shirt));
                var home = team == s.MyTeam ? s.MyKits[0] : s.OppKits[0];
                var clubColours = new List<uint>();
                if (KitImages.PathOf(team, 0) != null && KitImages.Sample(team, 0) is { } homePic) clubColours.Add(homePic.Shirt);
                if (home != null) { clubColours.Add(home.Shirt); clubColours.Add(home.Trim); }
                // The club's own goalkeeper kit from its 3D texture (FM27_HEB\kits3d\…\k3d_<id>_goalkeeper.png)
                // comes first — FM's data has only one keeper kit; then the colours that go with the club.
                var first = 3;
                var fmKeeper = gk.Take(3).FirstOrDefault(k => k != null);
                for (var j = first; j < KitCache.GkKits; j++) { gk[j] = null; has[j] = false; }
                var offered = gk.Take(3).Where(k => k != null).Select(k => k!.Shirt).ToList();
                var textured = new List<uint>();
                foreach (var kind in new[] { "gk_home", "gk_away", "gk_third" })
                {
                    if (first >= KitCache.GkKits - 1) break; // keep a place for one alternative
                    if (KitImages.Texture3dOf(team, kind) is not { } gkTexture || KitImages.SampleTexture(gkTexture) is not { } clubKeeper) continue;
                    // The club's real keeper textures are always offered — even in FM's keeper colours (they
                    // usually are: it's the same kit, drawn for real) — but one of them only once.
                    if (textured.Any(c => GoalkeeperAlternatives.Distance(c, clubKeeper.Shirt) <= 20)) continue;
                    var look = new KitLook
                    {
                        Shirt = clubKeeper.Shirt, Trim = clubKeeper.Trim, Outline = clubKeeper.Outline, Number = clubKeeper.Number,
                        NumberOutline = clubKeeper.NumberOutline, ShortsBg = clubKeeper.ShortsBg, ShortsFg = clubKeeper.ShortsFg,
                        SocksBg = clubKeeper.SocksBg, SocksFg = clubKeeper.SocksFg, Style = fmKeeper?.Style ?? 0, Source = "k3d", Texture = kind, TexturePath = gkTexture,
                    };
                    textured.Add(look.Shirt);
                    gk[first] = look;
                    has[first] = true;
                    offered.Add(look.Shirt);
                    taken.Add(look.Shirt);
                    KitCache.Remember(team, KitCache.GkOffset + first, look);
                    first++;
                }
                // A club with its own 3D keeper kits is offered those alone (0.12.6): FM's colour kits
                // and the drawn alternatives are left out — the user's choice.
                if (first > 3)
                {
                    for (var k = 0; k < 3; k++) has[k] = false;
                    continue;
                }
                // two alternatives when the club has no keeper kits of its own
                var alts = GoalkeeperAlternatives.For(team, clubColours, taken, fmKeeper, 2);
                for (var j = 0; j < alts.Count && first + j < KitCache.GkKits; j++)
                {
                    gk[first + j] = alts[j];
                    has[first + j] = true;
                    KitCache.Remember(team, KitCache.GkOffset + first + j, alts[j]);
                }
            }
            ShirtArt.Warm(s.MyGk.Concat(s.OppGk)
                .Concat(Enumerable.Range(0, 3).Where(k => KitImages.PathOf(s.MyTeam, k) == null).Select(k => s.MyKits[k]))
                .Concat(Enumerable.Range(0, 3).Where(k => KitImages.PathOf(s.Opponent, k) == null).Select(k => s.OppKits[k])));
            var gkKey = $"{s.MyTeam}:{s.MyGkHas.Count(h => h)}/{s.Opponent}:{s.OppGkHas.Count(h => h)}";
            string Raw(KitLook? k) => k == null ? "none" : $"#{Native.R(k.Shirt):X2}{Native.G(k.Shirt):X2}{Native.B(k.Shirt):X2}/#{Native.R(k.Trim):X2}{Native.G(k.Trim):X2}{Native.B(k.Trim):X2} style {k.Style}";
            var rawKey = $"{s.MyTeam}/{s.Opponent}:" + string.Join(",", s.MyGk.Take(3).Concat(s.OppGk.Take(3)).Select(Raw));
            if (rawKey != _gkRawLogged && s.MyGk.Take(3).Concat(s.OppGk.Take(3)).Any(k => k != null))
            {
                _gkRawLogged = rawKey;
                foreach (var (team, gk) in new[] { (s.MyTeam, s.MyGk), (s.Opponent, s.OppGk) })
                    Plugin.Log.LogInfo($"[picker] FM's goalkeeper kits for {team}: Home GK {Raw(gk[0])} | Away GK {Raw(gk[1])} | Third GK {Raw(gk[2])}" +
                                       $" | pictures: {string.Join(", ", Enumerable.Range(0, 3).Select(k => KitImages.GkPathOf(team, k) != null ? "yes" : "no"))}");
            }
            if (gkKey != _gkLogged)
            {
                _gkLogged = gkKey;
                Plugin.Log.LogInfo($"[picker] goalkeeper kits from FM — my team {s.MyGkHas.Count(h => h)}, opponent {s.OppGkHas.Count(h => h)}");
            }

            if (!_probed) { _probed = true; BindingsProbe.WriteOnce(); }
            return s;
        }

        /// <summary>
        /// Whether a club has an away / third kit: its licensed kit texture
        /// (kit3d_&lt;id&gt;_away). When the lookup knows no kit of the club at
        /// all (no licensed kits, or the lookup isn't loaded yet) every kit is
        /// offered — FM has colours for them.
        /// </summary>
        private static bool HasKit(long team, int kit)
        {
            if (team <= 0) return true;
            bool Lic(int k)
            {
                if (Licensed.TryGetValue((team, k), out var v)) return v;
                v = KitSwap.LicensedId(team, k) != null;
                Licensed[(team, k)] = v;
                return v;
            }
            return Lic(kit) || !(Lic(0) || Lic(1) || Lic(2));
        }

        /// <summary>A goalkeeper kit is offered when FM has it and it isn't the same as one before it.</summary>
        private static void GkOffered(KitLook?[] kits, bool[] has)
        {
            for (var k = 0; k < 3; k++)
            {
                has[k] = kits[k] != null;
                for (var j = 0; j < k && has[k]; j++)
                    if (kits[j] != null && Same(kits[j]!, kits[k]!)) has[k] = false;
            }
        }

        private static bool Same(KitLook a, KitLook b) =>
            a.Shirt == b.Shirt && a.Trim == b.Trim && a.ShortsBg == b.ShortsBg && a.SocksBg == b.SocksBg && a.Style == b.Style;

        private static KitLook? FromTree(object tree, string at)
        {
            var shirt = Colour(Tree.ValueAt(tree, at + "/BackgroundColour"));
            if (shirt == null) return null;
            uint Or(string f, uint d) => Colour(Tree.ValueAt(tree, at + "/" + f)) ?? d;
            int.TryParse(Tree.ValueAt(tree, at + "/KitShirtStyle"), out var style);
            return new KitLook
            {
                Shirt = shirt.Value, Trim = Or("ForegroundColour", shirt.Value), Outline = Or("OutlineColour", shirt.Value),
                Number = Or("NumberColour", Native.Rgb(255, 255, 255)), NumberOutline = Colour(Tree.ValueAt(tree, at + "/NumberOutlineColour")),
                ShortsBg = Or("ShortsBackgroundColour", shirt.Value), ShortsFg = Or("ShortsForegroundColour", shirt.Value),
                SocksBg = Or("SocksBackgroundColour", shirt.Value), SocksFg = Or("SocksForegroundColour", shirt.Value),
                Style = style, Source = "fm",
            };
        }

        private static KitLook? ClubColours(object tree, string at)
        {
            var primary = Colour(Tree.ValueAt(tree, at + "/PrimaryColor"));
            if (primary == null) return null;
            var secondary = Colour(Tree.ValueAt(tree, at + "/SecondaryColor")) ?? primary.Value;
            return new KitLook
            {
                Shirt = primary.Value, Trim = secondary, Outline = secondary, Number = secondary,
                ShortsBg = primary.Value, ShortsFg = secondary, SocksBg = primary.Value, SocksFg = secondary, Source = "club",
            };
        }

        private static readonly Regex Rgba = new(@"RGBA\(\s*(\d+),\s*(\d+),\s*(\d+)", RegexOptions.Compiled);

        /// <summary>"RGBA(32, 120, 48, 255)" → COLORREF.</summary>
        internal static uint? Colour(string? text)
        {
            if (text == null) return null;
            var m = Rgba.Match(text);
            if (!m.Success) return null;
            int N(int i) => int.Parse(m.Groups[i].Value, CultureInfo.InvariantCulture);
            return Native.Rgb(N(1), N(2), N(3));
        }
    }

    /// <summary>Reads FM's UI binding tree by path (m_root → FirstChild / NextSibling by Name).</summary>
    internal static class Tree
    {
        private static PropertyInfo? _name, _firstChild, _nextSibling, _value;
        private static PropertyInfo? _isNull;
        private static MethodInfo? _asString;

        public static object? NodeAt(object? bindings, string path)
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
            return node;
        }

        public static string? ValueAt(object? bindings, string path)
        {
            var node = NodeAt(bindings, path);
            return node == null ? null : Text(Get(_value, node));
        }

        public static object? RawValueAt(object? bindings, string path)
        {
            var node = NodeAt(bindings, path);
            return node == null ? null : Get(_value, node);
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

    /// <summary>
    /// One-off, read-only: what the opponent's TeamReference offers — FM only
    /// binds his club colours on this screen, so the next version can ask it
    /// for his kits directly. Writes BepInEx/FMKitPicker/opponent-reference.txt.
    /// </summary>
    internal static class ReferenceProbe
    {
        public static void Write(object tree, string path)
        {
            try
            {
                var sb = new StringBuilder();
                sb.AppendLine($"# FM Kit Picker — what {path} offers ({DateTime.Now:yyyy-MM-dd HH:mm:ss})");
                var typed = Tree.RawValueAt(tree, path);
                Describe(sb, "TypedValue", typed);
                if (typed != null)
                {
                    foreach (var p in typed.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance))
                    {
                        if (p.GetIndexParameters().Length > 0 || p.PropertyType.IsValueType || p.PropertyType == typeof(string)) continue;
                        object? v; try { v = p.GetValue(typed); } catch { continue; }
                        if (v != null) Describe(sb, $"TypedValue.{p.Name}", v);
                    }
                }
                // 0.4.0's file: TypedValue (SI.Core.ReferenceTypedValue) has Get() → the game object
                // behind the binding (FM.UI.TeamReference?). What does that class offer — kits?
                var get = typed?.GetType().GetMethods(BindingFlags.Public | BindingFlags.Instance)
                    .FirstOrDefault(m => m.Name == "Get" && !m.IsGenericMethodDefinition && m.GetParameters().Length == 0);
                object? target = null;
                try { target = get?.Invoke(typed, null); } catch (Exception e) { sb.AppendLine($"\n## Get() threw: {(e.InnerException ?? e).Message}"); }
                Describe(sb, "TypedValue.Get()", target);
                var cls = target == null ? null : Refl.Il2CppClassName(target);
                var real = cls == null ? null : Refl.FindType(cls) ?? Refl.FindType("Il2Cpp" + cls);
                if (real != null && target != null && real != target.GetType())
                {
                    sb.AppendLine($"\n## the game class itself: {real.FullName}");
                    DescribeType(sb, real);
                    try
                    {
                        var cast = Activator.CreateInstance(real, (IntPtr)Refl.Get(target, "Pointer")!);
                        sb.AppendLine("\n## its kit / colour members, read:");
                        const BindingFlags I = BindingFlags.Public | BindingFlags.Instance;
                        foreach (var pr in real.GetProperties(I).Where(x => x.GetIndexParameters().Length == 0 && (x.Name.Contains("Kit") || x.Name.Contains("Colo"))))
                        {
                            object? v; try { v = pr.GetValue(cast); } catch (Exception e) { v = "threw " + (e.InnerException ?? e).Message; }
                            sb.AppendLine($"    {pr.Name} = {v}");
                        }
                    }
                    catch (Exception e) { sb.AppendLine("    (could not wrap it: " + (e.InnerException ?? e).Message + ")"); }
                }
                var node = Tree.NodeAt(tree, path);
                Describe(sb, "binding node", node);
                File.WriteAllText(Path.Combine(Plugin.OutDir, "opponent-reference.txt"), sb.ToString(), Encoding.UTF8);
            }
            catch (Exception e) { Plugin.Log.LogWarning("[picker] reference probe: " + e.Message); }
        }

        private static void Describe(StringBuilder sb, string label, object? o)
        {
            if (o == null) { sb.AppendLine($"\n## {label}: null"); return; }
            sb.AppendLine($"\n## {label}: {o.GetType().FullName} (game class {Refl.Il2CppClassName(o) ?? "?"})");
            DescribeType(sb, o.GetType());
        }

        private static void DescribeType(StringBuilder sb, Type t)
        {
            const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
            for (var cur = t; cur != null && cur != typeof(object); cur = cur.BaseType)
            {
                sb.AppendLine($"  [{cur.FullName}]");
                foreach (var m in cur.GetMethods(F | BindingFlags.DeclaredOnly).Where(m => !m.IsSpecialName).Take(150))
                    sb.AppendLine($"    method {m.ReturnType.Name} {m.Name}({string.Join(", ", m.GetParameters().Select(x => x.ParameterType.Name + " " + x.Name))})");
                foreach (var p in cur.GetProperties(F | BindingFlags.DeclaredOnly).Take(150))
                    sb.AppendLine($"    prop   {p.PropertyType.Name} {p.Name}");
            }
        }
    }
}
