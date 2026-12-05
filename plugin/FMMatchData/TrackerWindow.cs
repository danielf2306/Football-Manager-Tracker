using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMMatchData.Core.Tracker;
using FMTrackerBridge;
using HarmonyLib;

namespace FMMatchData
{
    /// <summary>
    /// The app inside FM (phase 3, SCOPE.md): a "Tracker" window over FM's UI with the app's
    /// tabs — Home, Matches, Squad, Stats, Records — a season picker, and a match, a player or a
    /// club opened from any row. Opened by a "TRACKER" tab in FM's top bar (beside the DoF button,
    /// else Search; only once a save is loaded) or by a key (F9). Everything on it is built by Core.Tracker.TrackerBuilder from
    /// the local history; this file only draws it (FM's UI Toolkit, by reflection — GameUi).
    /// Hidden while a match is played. Game thread only.
    /// </summary>
    internal static class TrackerWindow
    {
        private const string OverlayName = "fmmatchdata-tracker", ButtonName = "fmmatchdata-tracker-button";
        internal static bool ShowButton = true;

        private static object? _overlay, _panel, _button;
        private static volatile bool _toggleRequested;
        private static bool _failedLogged;
        /// <summary>Is the element part of this window? (ListSweep leaves our own scroll bars alone.)</summary>
        /// <summary>The Tracker window is over FM's screen.</summary>
        internal static bool IsOpen => _overlay != null;
        internal static bool Owns(object e) => _overlay != null && GameUi.Inside(e, _overlay);
        private static DateTime _nextButtonCheck = DateTime.MinValue, _nextContextRead = DateTime.MinValue;

        private static string _tab = "home";
        private static string? _season;
        /// <summary>The save picked in the window; null = the one FM is playing.</summary>
        private static string? _saveKey;
        /// <summary>The section shown in each tab (Tabs.Views), remembered while FM runs.</summary>
        private static readonly Dictionary<string, string> _views = new();
        /// <summary>The edit form's text boxes on the page shown (key → TextField), read when a button sends them.</summary>
        private static readonly Dictionary<string, object> _inputs = new();
        /// <summary>A label of the form, drawn with FM's font — the text boxes take its font once laid out (0.33.1).</summary>
        private static object? _fontLabel;
        private static int _restyleFrames;
        private static bool _textBoxLogged;
        /// <summary>A merge / delete waits for a second click (within a few seconds) before it runs.</summary>
        private static string? _armed;
        private static DateTime _armedUntil;
        private static readonly List<string> _opened = new();
        private static string _club = "";
        private static string? _today;
        private static bool _dirty;

        private static readonly uint Line = GameUi.Rgb(44, 52, 72), Panel = GameUi.Rgb(60, 70, 96), UsRow = GameUi.Rgb(40, 58, 96), TileBg = GameUi.Rgb(34, 40, 66);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        public static void Install(Harmony harmony, int key)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Tracker: SI.Bindable.Bindings.Update not found — no Tracker window");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(TrackerWindow).GetMethod(nameof(OnUiFrame), BindingFlags.Static | BindingFlags.NonPublic)));
            if (key > 0)
            {
                new Thread(() =>
                {
                    var was = false;
                    GetAsyncKeyState(key);
                    while (true)
                    {
                        var s = GetAsyncKeyState(key);
                        var down = (s & 0x8000) != 0;
                        if ((down && !was) || (!down && (s & 1) != 0)) _toggleRequested = true;
                        was = down;
                        Thread.Sleep(50);
                    }
                }) { IsBackground = true, Name = "FMMatchData tracker key" }.Start();
            }
            Plugin.Log.LogInfo($"Tracker window armed ({(ShowButton ? "a Tracker tab in FM's top bar" : "no on-screen tab")}{(key > 0 ? $", key 0x{key:X2}" : "")})");
        }

        private static void OnUiFrame(object __instance)
        {
            try
            {
                ReadContext(__instance);
                if (HeadToHead.MatchRunning)
                {
                    if (_overlay != null) Close();
                    if (_button != null) { GameUi.Detach(_button); _button = null; }
                    _toggleRequested = false;
                    return;
                }
                EnsureButton();
                if (_toggleRequested) { _toggleRequested = false; if (_overlay != null) Close(); else Open(); }
                if (_overlay != null && !GameUi.Attached(_overlay)) { _overlay = null; _panel = null; }
                // Redrawn on a click (tab, season, row, back) — never under the reader's scroll.
                if (_overlay != null && _dirty) Build();
                if (_overlay != null && _restyleFrames > 0 && _inputs.Count > 0) RestyleInputs();
            }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError("Tracker window failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>The club you manage and the game date, from FM's tree (a few nodes; twice a second).</summary>
        private static void ReadContext(object tree)
        {
            var now = DateTime.UtcNow;
            if (now < _nextContextRead) return;
            // A save is open once FM's in-game tab strip is bound (FM27 doesn't bind Human/Team/Name at
            // the root of most trees, so the club alone can't tell — 0.9.2 waited for it and never placed the tab).
            if (!_inSave && BindPath.ValueAt(tree, "gameworldsubtabsandbookmarks/PrimaryTabString") != null) _inSave = true;
            var clubRaw = BindPath.ValueAt(tree, "Human/Team/Name");
            if (long.TryParse(BindPath.ValueAt(tree, "Human/Team/UniqueId"), out var clubId) && clubId > 0) Data.CurrentClubId = clubId;
            var date = BindPath.ValueAt(tree, "game/CurrentGameDate") ?? BindPath.ValueAt(tree, "game/CurrentGameDay");
            // 0.20.1: the tab strip's tree may not update again until the screen changes, so the tab
            // waited for the first click. The club's id or the game date — bound on every in-save
            // tree — say a save is open just as well.
            if (!_inSave && (clubId > 0 || date != null)) _inSave = true;
            if (clubRaw == null && date == null) return; // another tree
            _nextContextRead = now.AddMilliseconds(500);
            if (clubRaw != null) { var c = Bindings.DecodeLink(clubRaw).Display; if (c.Length > 0) Data.CurrentClub = _club = c; }
            if (date != null && Bindings.DecodeGameDate(date) is { } d) _today = d;
            Data.FlushLearnt();
        }

        private static bool _placeLogged;
        /// <summary>Set once FM's in-save screens are up (the tab strip is bound) — the top bar exists from then on.</summary>
        private static bool _inSave;

        /// <summary>
        /// The "TRACKER" tab, only ever in FM's top bar: beside the DoF button (The Director), else
        /// the Search button. Looked for only once a save is loaded (the club you manage is known),
        /// never on the start screens or while a save loads; re-added whenever FM rebuilds the bar.
        /// </summary>
        private static void EnsureButton()
        {
            if (!ShowButton) return;
            if (_button != null && GameUi.Attached(_button)) { RefreshBadge(); return; }
            _button = null; _badge = null; _badgeShown = -1;
            if (!_inSave && _club.Length == 0 && HeadToHead.LastClub.Length == 0 && Data.LastGameDay == null) return; // no save loaded yet: no bar to put it in
            var now = DateTime.UtcNow;
            if (now < _nextButtonCheck) return;
            _nextButtonCheck = now.AddSeconds(1);
            if (TopBarSpot() is not { } spot) return;
            foreach (var r in GameUi.Roots())
                if (GameUi.Find(r, e => GameUi.Name(e) == ButtonName, 30000) is { } stale) GameUi.Detach(stale);
            PlaceInBar(spot);
        }

        private static object? _badge;
        private static int _badgeShown = -1;
        private static DateTime _nextBadge = DateTime.MinValue;

        /// <summary>
        /// The mark on the tab: how many matches of the season still miss data (Data → Missing data),
        /// a small red count on its top-right corner — gone when nothing is missing. Counted every 3 s.
        /// </summary>
        private static void RefreshBadge()
        {
            var now = DateTime.UtcNow;
            if (_button == null || now < _nextBadge) return;
            _nextBadge = now.AddSeconds(3);
            int n;
            try { n = Data.MissingCount(_club, _today); } catch { return; }
            if (n == _badgeShown) return;
            _badgeShown = n;
            if (_badge != null) { GameUi.Detach(_badge); _badge = null; }
            if (n <= 0) return;
            var dot = GameUi.El();
            GameUi.Absolute(dot);
            GameUi.Px(dot, "top", -7); GameUi.Px(dot, "right", -7);
            GameUi.Px(dot, "minWidth", 16); GameUi.Px(dot, "height", 16);
            GameUi.Radius(dot, 8);
            GameUi.Bg(dot, Tones.Neg);
            GameUi.Center(dot); GameUi.JustifyCenter(dot);
            GameUi.Pad(dot, 0, 3);
            GameUi.ClickThrough(dot);
            try { GameUi.Set(_button, "tooltip", $"{n} match{(n == 1 ? "" : "es")} missing data — Data → Missing data"); } catch { }
            var t = GameUi.Label(n > 9 ? "9+" : n.ToString(), "sitext label-sm content-no-wrap");
            GameUi.Px(t, "fontSize", 10);
            GameUi.Bold(t);
            GameUi.Color(t, GameUi.Rgb(255, 255, 255));
            GameUi.Add(dot, t);
            GameUi.Add(_button, dot);
            _badge = dot;
        }

        private static object NewButton()
        {
            var b = GameUi.Button(() => _toggleRequested = true, "");
            GameUi.Set(b, "name", ButtonName);
            GameUi.Pad(b, 4, 12);
            GameUi.Radius(b, 12);
            GameUi.Border(b, 1, GameUi.Rgb(94, 162, 255));
            GameUi.Bg(b, GameUi.Rgb(24, 30, 50), 0.92f);
            var l = GameUi.Label("TRACKER", "sitext label-sm content-no-wrap");
            GameUi.Px(l, "fontSize", 12);
            GameUi.Bold(l);
            GameUi.Color(l, Tones.Accent);
            GameUi.Add(b, l);
            return b;
        }

        private static void PlaceInBar((object Parent, int Index, string Beside) spot)
        {
            var b = NewButton();
            GameUi.Enum(b, "alignSelf", "Align", 2); // Center
            GameUi.Px(b, "marginLeft", 6);
            GameUi.Px(b, "marginRight", 6);
            GameUi.Shrink(b, 0);
            GameUi.Insert(spot.Parent, Math.Max(0, Math.Min(spot.Index, GameUi.ChildCount(spot.Parent))), b);
            _button = b;
            _nextBadge = DateTime.MinValue;
            if (!_placeLogged) { _placeLogged = true; Plugin.Log.LogInfo($"Tracker tab placed in FM's top bar, beside {spot.Beside}"); }
        }

        /// <summary>A text shown in the top strip of the screen ("DoF", "Search").</summary>
        private static object? BarText(object root, string text) =>
            GameUi.Find(root, e =>
            {
                if (GameUi.TextOf(e)?.Trim() != text) return false;
                var y = GameUi.Top(e);
                return float.IsNaN(y) || y < 160;
            }, 30000);

        private static List<object> Chain(object e)
        {
            var chain = new List<object>();
            for (var x = e; x != null && chain.Count < 40; x = GameUi.Parent(x)) chain.Add(x);
            return chain;
        }

        private static bool Same(object a, object b) =>
            Refl.Get(a, "Pointer") is IntPtr x && Refl.Get(b, "Pointer") is IntPtr y && x == y;

        /// <summary>
        /// Where the tab goes: right after the DoF button — the child of the row that holds both
        /// DoF and Search — else just before Search's button; null when the bar isn't on screen.
        /// </summary>
        private static (object Parent, int Index, string Beside)? TopBarSpot()
        {
            foreach (var root in GameUi.Roots())
            {
                var search = BarText(root, "Search");
                var dof = BarText(root, "DoF");
                if (dof != null && search != null)
                {
                    var dofChain = Chain(dof);
                    var searchChain = Chain(search);
                    for (var i = 1; i < dofChain.Count; i++)
                    {
                        if (!searchChain.Any(x => Same(x, dofChain[i]))) continue;
                        var row = dofChain[i];
                        var item = dofChain[i - 1];
                        var at = GameUi.IndexOf(row, item);
                        if (at >= 0) return (row, at + 1, "DoF");
                        break;
                    }
                }
                var anchor = search ?? dof;
                if (anchor == null) continue;
                // No pair to compare: climb from the text to the button sitting in a row of several.
                var it = anchor;
                for (var up = 0; up < 6; up++)
                {
                    var p = GameUi.Parent(it);
                    if (p == null) break;
                    if (GameUi.ChildCount(p) >= 4)
                    {
                        var at = GameUi.IndexOf(p, it);
                        if (at >= 0) return (p, ReferenceEquals(anchor, dof) ? at + 1 : at, ReferenceEquals(anchor, dof) ? "DoF" : "Search");
                        break;
                    }
                    it = p;
                }
            }
            return null;
        }

        private static void Open()
        {
            var root = GameUi.Root();
            if (root == null) return;
            if (_overlay != null) GameUi.Detach(_overlay);
            _overlay = GameUi.El(name: OverlayName);
            GameUi.Absolute(_overlay);
            foreach (var side in new[] { "left", "top", "right", "bottom" }) GameUi.Px(_overlay, side, 0);
            GameUi.JustifyCenter(_overlay);
            GameUi.Center(_overlay);
            GameUi.Bg(_overlay, GameUi.Rgb(0, 0, 0), 0.62f);

            _panel = GameUi.El(classes: "midnight-background-colour");
            GameUi.Px(_panel, "width", 1040);
            var h = GameUi.Height(root);
            GameUi.Px(_panel, "height", h > 300 ? Math.Min(940, h - 80) : 820);
            GameUi.Radius(_panel, 14);
            GameUi.Border(_panel, 1, Panel);
            GameUi.Add(_overlay, _panel);
            GameUi.Add(root, _overlay);
            _dirty = true;
            Build();
            Plugin.Log.LogInfo("[tracker] window opened");
        }

        private static void Close()
        {
            if (_overlay != null) GameUi.Detach(_overlay);
            _overlay = null; _panel = null;
        }

        private static void Go(Action change) { change(); _dirty = true; }

        /// <summary>Something the window shows changed outside it (a picture was just kept): draw it again.</summary>
        internal static void Redraw() => _dirty = true;

        // ── drawing ──────────────────────────────────────────────────────

        private static object Text(string text, float size, uint? colour = null, bool bold = false, string classes = "sitext label-md global-text-primary")
        {
            var l = GameUi.Label(text, classes);
            GameUi.Px(l, "fontSize", size);
            if (colour != null) GameUi.Color(l, colour.Value);
            if (bold) GameUi.Bold(l);
            return l;
        }

        /// <summary>A clickable area without FM's or Unity's button look.</summary>
        private static object Clickable(Action onClick)
        {
            var b = GameUi.Button(onClick, "");
            GameUi.Bg(b, 0, 0);
            GameUi.Border(b, 0, 0);
            foreach (var m in new[] { "marginLeft", "marginRight", "marginTop", "marginBottom" }) GameUi.Px(b, m, 0);
            GameUi.Pad(b, 0, 0);
            return b;
        }

        private static void Build()
        {
            _dirty = false;
            if (_panel == null) return;
            GameUi.Clear(_panel);
            _inputs.Clear();
            var open = _opened.Count > 0 ? _opened[^1] : null;
            TrackerPage page;
            try { page = Data.BuildTracker(_club, _today, _saveKey, _season, _tab, open, _views.GetValueOrDefault(_tab)); }
            catch (Exception e)
            {
                Plugin.Log.LogError("[tracker] building the page failed: " + e);
                page = new TrackerPage { Title = "FM Match Data", Blocks = { Block.Note_("Something went wrong", e.Message) } };
            }
            _season = page.Season;

            // Header: title, season, back / close.
            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Pad(head, 14, 22);
            GameUi.BorderBottom(head, 1, Panel);
            // The save's club colours: a band under the header, and its crest (or what the page opened: a club's crest, a player's face).
            if (page.Club != null) GameUi.BorderBottom(head, 3, GameUi.Hex(ClubColors.Of(page.Club)));
            var headVisual = open != null ? Data.Visual(open) : default;
            if (!headVisual.Any && page.Club != null) headVisual = Data.Visual(null, page.Club);
            var lead = GameUi.El();
            GameUi.Row(lead); GameUi.Center(lead);
            GameUi.Shrink(lead, 1);
            if (Badge(headVisual, 52) is { } headBadge) { GameUi.Px(headBadge, "marginRight", 14); GameUi.Add(lead, headBadge); }
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            GameUi.Add(titles, Text("FM MATCH DATA · TRACKER", 11, page.Club != null ? GameUi.Hex(ClubColors.Of(page.Club)) : Tones.Accent, true, "sitext label-sm content-no-wrap"));
            GameUi.Add(titles, Text(page.Title, 22, Tones.Ink, true, "sitext thematic-lg"));
            if (page.Subtitle.Length > 0) GameUi.Add(titles, Text(page.Subtitle, 13, Tones.Muted));
            GameUi.Add(lead, titles);
            GameUi.Add(head, lead);
            var buttons = GameUi.El();
            GameUi.Row(buttons); GameUi.Center(buttons);
            if (_opened.Count > 0)
            {
                var back = GameUi.FmButton("Back", () => Go(() => _opened.RemoveAt(_opened.Count - 1)), out _);
                GameUi.Px(back, "marginRight", 8);
                GameUi.Add(buttons, back);
            }
            GameUi.Add(buttons, GameUi.FmButton("Close", Close, out _));
            GameUi.Add(head, buttons);
            GameUi.Add(_panel, head);

            // Saves: every save in the history (FM26 and FM27), the one FM is playing first.
            if (page.Saves.Count > 1 && !page.Detail)
            {
                var saves = GameUi.El();
                GameUi.Row(saves);
                GameUi.Enum(saves, "flexWrap", "Wrap", 1); // Wrap
                GameUi.Pad(saves, 6, 18);
                GameUi.BorderBottom(saves, 1, Panel);
                foreach (var (key, label) in page.Saves)
                {
                    var active = key == page.SaveKey;
                    var chip = Clickable(() => Go(() => { _saveKey = key; _season = null; _opened.Clear(); }));
                    GameUi.Pad(chip, 4, 10);
                    GameUi.Radius(chip, 10);
                    GameUi.Px(chip, "marginRight", 6);
                    GameUi.Px(chip, "marginTop", 2);
                    GameUi.Px(chip, "marginBottom", 2);
                    GameUi.Border(chip, 1, active ? Tones.Gold : Panel);
                    if (active) GameUi.Bg(chip, Tones.Gold, 0.16f);
                    GameUi.Add(chip, Text(label, 12, active ? Tones.Ink : Tones.Muted, active, "sitext label-sm content-no-wrap"));
                    GameUi.Add(saves, chip);
                }
                GameUi.Add(_panel, saves);
            }

            // Tabs and seasons.
            var bar = GameUi.El();
            GameUi.Row(bar); GameUi.Center(bar); GameUi.SpaceBetween(bar);
            GameUi.Pad(bar, 8, 18);
            GameUi.BorderBottom(bar, 1, Panel);
            var tabs = GameUi.El();
            GameUi.Row(tabs);
            foreach (var (id, label) in Tabs.All)
            {
                var active = id == _tab && _opened.Count == 0;
                var t = Clickable(() => Go(() => { _tab = id; _opened.Clear(); }));
                GameUi.Pad(t, 6, 14);
                GameUi.Radius(t, 8);
                GameUi.Px(t, "marginRight", 4);
                if (active) GameUi.Bg(t, Tones.Accent, 0.22f);
                GameUi.Add(t, Text(label, 14, active ? Tones.Ink : Tones.Muted, active, "sitext label-md content-no-wrap"));
                GameUi.Add(tabs, t);
            }
            GameUi.Add(bar, tabs);
            if (page.Seasons.Count > 1 && !page.Detail)
            {
                var seasons = GameUi.El();
                GameUi.Row(seasons); GameUi.Center(seasons);
                foreach (var s in page.Seasons.Take(6))
                {
                    var active = s == page.Season;
                    var chip = Clickable(() => Go(() => _season = s));
                    GameUi.Pad(chip, 4, 10);
                    GameUi.Radius(chip, 10);
                    GameUi.Px(chip, "marginLeft", 4);
                    GameUi.Border(chip, 1, active ? Tones.Accent : Panel);
                    if (active) GameUi.Bg(chip, Tones.Accent, 0.18f);
                    GameUi.Add(chip, Text(s, 12, active ? Tones.Ink : Tones.Muted, false, "sitext label-sm content-no-wrap"));
                    GameUi.Add(seasons, chip);
                }
                GameUi.Add(bar, seasons);
            }
            GameUi.Add(_panel, bar);

            // The tab's sections (sub-tabs), wrapping onto a second line when they don't fit.
            if (!page.Detail && page.Views.Count > 1)
            {
                var views = GameUi.El();
                GameUi.Row(views);
                GameUi.Enum(views, "flexWrap", "Wrap", 1); // Wrap
                GameUi.Pad(views, 6, 18);
                GameUi.BorderBottom(views, 1, Panel);
                foreach (var (id, label) in page.Views)
                {
                    var active = id == page.View;
                    var chip = Clickable(() => Go(() => _views[_tab] = id));
                    GameUi.Pad(chip, 4, 10);
                    GameUi.Radius(chip, 10);
                    GameUi.Px(chip, "marginRight", 6);
                    GameUi.Px(chip, "marginTop", 2);
                    GameUi.Px(chip, "marginBottom", 2);
                    GameUi.Border(chip, 1, active ? Tones.Accent : Panel);
                    if (active) GameUi.Bg(chip, Tones.Accent, 0.18f);
                    GameUi.Add(chip, Text(label, 12, active ? Tones.Ink : Tones.Muted, active, "sitext label-sm content-no-wrap"));
                    GameUi.Add(views, chip);
                }
                GameUi.Add(_panel, views);
            }

            var scroll = GameUi.El("UnityEngine.UIElements.ScrollView");
            GameUi.Grow(scroll, 1);
            GameUi.Shrink(scroll, 1);
            GameUi.Add(_panel, scroll);
            var body = GameUi.El();
            GameUi.Pad(body, 12, 22);
            GameUi.Add(scroll, body);
            foreach (var b in page.Blocks) DrawBlock(body, b);
        }

        /// <summary>A nation's flag (Data/flags/&lt;ISO&gt;.png, built in), or null when it has none.</summary>
        private static object? FlagEl(string? nation, float height = 14)
        {
            if (WorldMap.FlagIso(nation) is not { } iso || GameUi.EmbeddedTexture($"FMMatchData.flag.{iso}.png") is not { } tex) return null;
            var img = GameUi.El("UnityEngine.UIElements.Image");
            GameUi.Set(img, "image", tex);
            GameUi.Set(img, "scaleMode", System.Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 0)); // StretchToFill
            GameUi.Px(img, "width", height * 4 / 3); GameUi.Px(img, "height", height);
            GameUi.Px(img, "marginRight", 8);
            GameUi.Radius(img, 2);
            GameUi.Shrink(img, 0);
            return img;
        }

        private static void Heading(object body, string title, string? flag = null)
        {
            if (title.Length == 0) return;
            var label = Text(title.ToUpperInvariant(), 11, Tones.Accent, true, "sitext label-sm content-no-wrap");
            if (FlagEl(flag, 12) is { } f)
            {
                var row = GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Px(row, "marginTop", 16);
                GameUi.Px(row, "marginBottom", 4);
                GameUi.Add(row, f);
                GameUi.Add(row, label);
                GameUi.Add(body, row);
                return;
            }
            GameUi.Px(label, "marginTop", 16);
            GameUi.Px(label, "marginBottom", 4);
            GameUi.Add(body, label);
        }

        private static void Opener(string? open, out Action? click) =>
            click = open == null ? null : () => Go(() => _opened.Add(open));

        private static void DrawBlock(object body, Block b)
        {
            switch (b.Kind)
            {
                case "tiles": Tiles(body, b); break;
                case "form": Form(body, b); break;
                case "table": Table(body, b); break;
                case "bars": Bars(body, b); break;
                case "map": Map(body, b); break;
                case "scoreline": Scoreline(body, b); break;
                case "edit": Edit(body, b); break;
                case "note":
                    Heading(body, b.Title, b.Title.Length > 0 ? b.Flag : null);
                    var n = Text(b.Note, 14, Tones.Muted);
                    GameUi.Wrap(n);
                    if (b.Title.Length == 0 && FlagEl(b.Flag) is { } noteFlag)
                    {
                        var noteRow = GameUi.El();
                        GameUi.Row(noteRow); GameUi.Center(noteRow);
                        GameUi.Px(noteRow, "marginTop", 8);
                        GameUi.Add(noteRow, noteFlag);
                        GameUi.Add(noteRow, n);
                        GameUi.Add(body, noteRow);
                    }
                    else GameUi.Add(body, n);
                    break;
                default: Lines(body, b); break;
            }
        }

        private static void Tiles(object body, Block b)
        {
            Heading(body, b.Title);
            var row = GameUi.El();
            GameUi.Row(row);
            GameUi.Px(row, "marginTop", 6);
            foreach (var t in b.Tiles)
            {
                var tile = GameUi.El();
                GameUi.Grow(tile, 1);
                GameUi.Center(tile);
                GameUi.Pad(tile, 10, 8);
                GameUi.Px(tile, "marginRight", 8);
                GameUi.Radius(tile, 10);
                GameUi.Bg(tile, TileBg);
                GameUi.Add(tile, Text(t.Value, 24, t.Tone != null ? Tones.Of(t.Tone) : Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                GameUi.Add(tile, Text(t.Label, 12, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                if (t.Sub != null) GameUi.Add(tile, Text(t.Sub, 11, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                GameUi.Add(row, tile);
            }
            GameUi.Add(body, row);
        }

        private static void Form(object body, Block b)
        {
            Heading(body, b.Title);
            var row = GameUi.El();
            GameUi.Row(row);
            foreach (var c in b.Form)
            {
                var chip = GameUi.El();
                GameUi.Center(chip); GameUi.JustifyCenter(chip);
                GameUi.Px(chip, "width", 28); GameUi.Px(chip, "height", 28);
                GameUi.Px(chip, "marginRight", 4);
                GameUi.Radius(chip, 6);
                GameUi.Bg(chip, c == 'W' ? Tones.Pos : c == 'L' ? Tones.Neg : Tones.Muted, 0.85f);
                GameUi.Add(chip, Text(c.ToString(), 13, GameUi.Rgb(16, 20, 32), true, "sitext label-md content-no-wrap"));
                GameUi.Add(row, chip);
            }
            GameUi.Add(body, row);
        }

        private static void Lines(object body, Block b)
        {
            Heading(body, b.Title, b.Flag);
            foreach (var l in b.Lines)
            {
                Opener(l.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row); GameUi.SpaceBetween(row);
                GameUi.Pad(row, 7, 4);
                GameUi.BorderBottom(row, 1, Line);
                var visual = Data.Visual(l.Open);
                var lead = GameUi.El();
                GameUi.Row(lead); GameUi.Center(lead);
                GameUi.Shrink(lead, 1);
                if (visual.Color != null) { GameUi.BorderLeft(row, 3, GameUi.Hex(visual.Color)); GameUi.Px(row, "paddingLeft", 8); }
                if (Badge(visual, visual.Face != null ? 30 : 24) is { } badge) { GameUi.Px(badge, "marginRight", 10); GameUi.Add(lead, badge); }
                if (FlagEl(l.Flag) is { } flag) GameUi.Add(lead, flag);
                var left = GameUi.El();
                GameUi.Shrink(left, 1);
                var text = Text(l.Text, 14, l.Value == null && l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink);
                GameUi.Wrap(text);
                GameUi.Add(left, text);
                if (l.Sub != null) GameUi.Add(left, Text(l.Sub, 12, Tones.Muted));
                GameUi.Add(lead, left);
                GameUi.Add(row, lead);
                if (l.Value != null)
                {
                    var v = Text(l.Value, 14, l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap");
                    GameUi.Px(v, "marginLeft", 12);
                    GameUi.Add(row, v);
                }
                if (l.Actions.Count > 0)
                {
                    var buttons = GameUi.El();
                    GameUi.Row(buttons); GameUi.Center(buttons);
                    GameUi.Px(buttons, "marginLeft", 12);
                    foreach (var a in l.Actions) GameUi.Add(buttons, ActionButtonEl(a));
                    GameUi.Add(row, buttons);
                }
                GameUi.Add(body, row);
            }
        }

        private static object ActionButtonEl(ActionButton a)
        {
            var b = Clickable(() => Run(a.Action));
            GameUi.Pad(b, 5, 12);
            GameUi.Radius(b, 8);
            GameUi.Px(b, "marginLeft", 6);
            var colour = a.Tone != null ? Tones.Of(a.Tone) : Tones.Accent;
            GameUi.Border(b, 1, colour);
            GameUi.Bg(b, colour, 0.12f);
            GameUi.Add(b, Text(a.Label, 12, colour, true, "sitext label-sm content-no-wrap"));
            return b;
        }

        private static bool NeedsConfirm(string action) =>
            action.StartsWith("merge:") || action.StartsWith("match.delete:") || action.StartsWith("hof.delete:") || action.StartsWith("save.close:");

        /// <summary>A button was clicked: the form's text boxes go with it; a merge / delete asks for a second click.</summary>
        private static void Run(string action)
        {
            if (NeedsConfirm(action) && (_armed != action || DateTime.UtcNow > _armedUntil))
            {
                _armed = action;
                _armedUntil = DateTime.UtcNow.AddSeconds(5);
                Toasts.Show("Click again to confirm", action.StartsWith("merge:") ? "Merging moves every match of one name to the other" : "It can be undone from the Data tab", "gold");
                return;
            }
            _armed = null;
            var fields = new Dictionary<string, string>();
            foreach (var (key, input) in _inputs)
                fields[key] = Refl.Get(input, "value") as string ?? "";
            var r = Data.RunAction(_club, _today, action, fields);
            if (r.Message.Length > 0) Toasts.Show(r.Message, "", r.Tone);
            if (r.Open != null) { var page = r.Open; Go(() => { if (_opened.Count > 0 && _opened[^1].StartsWith("careerplayers:")) _opened.RemoveAt(_opened.Count - 1); _opened.Add(page); }); }
            if (r.Changed && (action.StartsWith("save.new") || action.StartsWith("save.play"))) { _saveKey = null; _season = null; } // show the new save
            if (r.Changed) Go(() => { if (r.Back && _opened.Count > 0) _opened.RemoveAt(_opened.Count - 1); });
        }

        /// <summary>
        /// The text boxes again, a few frames after they were attached: a TextField builds its inner
        /// text element as it joins the panel, and only a laid-out label has a font to copy (0.33.1).
        /// The parts are logged once, so a box that still shows nothing can be read off the log.
        /// </summary>
        private static void RestyleInputs()
        {
            _restyleFrames--;
            foreach (var input in _inputs.Values)
                GameUi.DarkTextField(input, GameUi.Rgb(18, 22, 38), Tones.Ink, Panel, _fontLabel);
            if (_restyleFrames == 0 && !_textBoxLogged)
            {
                _textBoxLogged = true;
                var first = _inputs.Values.First();
                Plugin.Log.LogInfo("[tracker] text box parts:" + GameUi.Describe(first) + (_fontLabel != null ? "\n label:" + GameUi.Describe(_fontLabel) : ""));
            }
        }

        /// <summary>An edit form: a label and a text box per field, then its buttons.</summary>
        private static void Edit(object body, Block b)
        {
            Heading(body, b.Title);
            var form = GameUi.El();
            GameUi.Pad(form, 10, 14);
            GameUi.Radius(form, 10);
            GameUi.Bg(form, TileBg);
            foreach (var f in b.Fields)
            {
                var row = GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Px(row, "marginBottom", 6);
                var label = GameUi.El();
                GameUi.Px(label, "width", 220);
                var labelText = Text(f.Label + (f.Options != null ? $" ({string.Join(" / ", f.Options)})" : ""), 13, Tones.Muted);
                _fontLabel = labelText;
                GameUi.Add(label, labelText);
                GameUi.Add(row, label);
                object input;
                try
                {
                    input = GameUi.El("UnityEngine.UIElements.TextField");
                    GameUi.Set(input, "value", f.Value);
                    GameUi.DarkTextField(input, GameUi.Rgb(18, 22, 38), Tones.Ink, Panel);
                }
                catch (Exception e)
                {
                    Plugin.Log.LogWarning("[tracker] a text box couldn't be made: " + (e.InnerException ?? e).Message);
                    GameUi.Add(row, Text(f.Value, 13, Tones.Ink));
                    GameUi.Add(form, row);
                    continue;
                }
                GameUi.Grow(input, 1);
                GameUi.Add(row, input);
                _inputs[f.Key] = input;
                _restyleFrames = 4;
                GameUi.Add(form, row);
            }
            var buttons = GameUi.El();
            GameUi.Row(buttons);
            GameUi.Px(buttons, "marginTop", 6);
            foreach (var a in b.Actions) GameUi.Add(buttons, ActionButtonEl(a));
            GameUi.Add(form, buttons);
            GameUi.Add(body, form);
        }

        /// <summary>
        /// One match as a scoreboard: the home club's crest and name, the score, the away club's
        /// name and crest — each crest beside its own club — and a line under it.
        /// </summary>
        private static void Scoreline(object body, Block b)
        {
            Heading(body, b.Title);
            Opener(b.Open, out var click);
            var card = click != null ? Clickable(click) : GameUi.El();
            GameUi.Pad(card, 12, 14);
            GameUi.Radius(card, 10);
            GameUi.Bg(card, TileBg);
            var row = GameUi.El();
            GameUi.Row(row); GameUi.Center(row); GameUi.JustifyCenter(row);
            object Side(string club, bool crestFirst)
            {
                var side = GameUi.El();
                GameUi.Row(side); GameUi.Center(side);
                GameUi.Grow(side, 1); GameUi.Shrink(side, 1);
                GameUi.Px(side, "flexBasis", 0);
                GameUi.Enum(side, "justifyContent", "Justify", crestFirst ? 2 : 0); // the home side hugs the score from the left
                var visual = Data.Visual(null, club);
                var crest = Badge(visual, 34) ?? Dot(visual.Color);
                var name = Text(club, 17, Tones.Ink, true, "sitext label-md content-no-wrap");
                if (crestFirst)
                {
                    if (crest != null) { GameUi.Px(crest, "marginRight", 10); GameUi.Add(side, crest); }
                    GameUi.Add(side, name);
                }
                else
                {
                    GameUi.Add(side, name);
                    if (crest != null) { GameUi.Px(crest, "marginLeft", 10); GameUi.Add(side, crest); }
                }
                return side;
            }
            GameUi.Add(row, Side(b.Home, true));
            var score = Text(b.Score, 24, b.Tone != null ? Tones.Of(b.Tone) : Tones.Ink, true, "sitext thematic-lg content-no-wrap");
            GameUi.Px(score, "marginLeft", 18); GameUi.Px(score, "marginRight", 18);
            GameUi.Add(row, score);
            GameUi.Add(row, Side(b.Away, false));
            GameUi.Add(card, row);
            if (b.Note.Length > 0)
            {
                var note = Text(b.Note, 12, Tones.Muted);
                GameUi.Enum(note, "alignSelf", "Align", 2); // Center
                GameUi.Px(note, "marginTop", 6);
                GameUi.Add(card, note);
            }
            GameUi.Add(body, card);
        }

        /// <summary>
        /// The world map as the app paints it: all the land faint (Data/worldmap.png, white, tinted
        /// down), each country with players laid over it in the accent colour — its own picture
        /// (Data/worldmap/&lt;ISO&gt;.png), stronger with more players — and its number on it, which
        /// opens the country. A small state without an outline is a dot.
        /// </summary>
        private static void Map(object body, Block b)
        {
            Heading(body, b.Title);
            const float W = 940;
            var h = (float)(W / WorldMap.Aspect);
            var map = GameUi.El();
            GameUi.Px(map, "width", W); GameUi.Px(map, "height", h);
            GameUi.Radius(map, 10);
            GameUi.Bg(map, TileBg);
            GameUi.Enum(map, "overflow", "Overflow", 1); // Hidden
            void Layer(string resource, float x, float y, float w, float tall, uint? tint, float opacity)
            {
                var tex = GameUi.EmbeddedTexture(resource);
                if (tex == null) return;
                var img = GameUi.El("UnityEngine.UIElements.Image");
                GameUi.Set(img, "image", tex);
                GameUi.Set(img, "scaleMode", System.Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 0)); // StretchToFill
                if (tint is uint colour) { try { GameUi.Tint(img, colour); } catch { } }
                GameUi.Absolute(img);
                GameUi.Px(img, "left", x); GameUi.Px(img, "top", y);
                GameUi.Px(img, "width", w); GameUi.Px(img, "height", tall);
                GameUi.Opacity(img, opacity);
                GameUi.ClickThrough(img);
                GameUi.Add(map, img);
            }
            Layer("FMMatchData.worldmap.png", 0, 0, W, h, null, 0.2f);
            foreach (var d in b.Dots)
                if (d.Iso != null)
                    Layer($"FMMatchData.worldmap.{d.Iso}.png", (float)(d.Box.X * W), (float)(d.Box.Y * h), (float)(d.Box.W * W), (float)(d.Box.H * h), Tones.Accent, (float)d.Shade);
            // The numbers go on last, over every painted country.
            foreach (var d in b.Dots)
            {
                var size = d.Value.Length > 1 ? 22f : 18f;
                // A country smaller than its number (Israel) would hide under it — the number takes the colour.
                var painted = d.Iso != null && d.Box.W * W > size * 1.4 && d.Box.H * h > size * 1.4;
                Opener(d.Open, out var click);
                var dot = click != null ? Clickable(click) : GameUi.El();
                GameUi.Absolute(dot);
                GameUi.Px(dot, "left", (float)(d.X * W) - size / 2); GameUi.Px(dot, "top", (float)(d.Y * h) - size / 2);
                GameUi.Px(dot, "width", size); GameUi.Px(dot, "height", size);
                GameUi.Radius(dot, size / 2);
                if (painted) GameUi.Bg(dot, Panel, 0.78f);
                else { GameUi.Bg(dot, Tones.Accent, (float)Math.Max(d.Shade, 0.72)); GameUi.Border(dot, 1, Tones.Ink); }
                GameUi.Center(dot); GameUi.JustifyCenter(dot);
                try { GameUi.Set(dot, "tooltip", $"{d.Label} · {d.Value}"); } catch { }
                var n = Text(d.Value, 11, Tones.Ink, true, "sitext label-sm content-no-wrap");
                GameUi.ClickThrough(n);
                GameUi.Add(dot, n);
                GameUi.Add(map, dot);
            }
            GameUi.Add(body, map);
            if (b.Note.Length > 0)
            {
                var note = Text(b.Note, 12, Tones.Muted);
                GameUi.Wrap(note);
                GameUi.Px(note, "marginTop", 6);
                GameUi.Add(body, note);
            }
        }

        private static void Bars(object body, Block b)
        {
            Heading(body, b.Title);
            foreach (var bar in b.Bars)
            {
                Opener(bar.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, 4, 4);
                var label = GameUi.El();
                GameUi.Px(label, "width", 260);
                GameUi.Row(label); GameUi.Center(label);
                if (FlagEl(bar.Flag, 12) is { } flag) GameUi.Add(label, flag);
                GameUi.Add(label, Text(bar.Label, 13, Tones.Ink, false, "sitext label-md content-no-wrap"));
                GameUi.Add(row, label);
                var track = GameUi.El();
                GameUi.Row(track);
                GameUi.Grow(track, 1);
                GameUi.Px(track, "height", 12);
                GameUi.Radius(track, 6);
                GameUi.Bg(track, TileBg);
                var fraction = (float)Math.Max(0, Math.Min(1, bar.Fraction));
                if (fraction > 0)
                {
                    var fill = GameUi.El();
                    GameUi.Grow(fill, fraction);
                    GameUi.Radius(fill, 6);
                    GameUi.Bg(fill, bar.Tone != null ? Tones.Of(bar.Tone) : Tones.Accent, 0.85f);
                    GameUi.Add(track, fill);
                }
                if (fraction < 1)
                {
                    var rest = GameUi.El();
                    GameUi.Grow(rest, 1 - fraction);
                    GameUi.Add(track, rest);
                }
                GameUi.Add(row, track);
                var value = GameUi.El();
                GameUi.Px(value, "width", 120);
                GameUi.Row(value);
                GameUi.Enum(value, "justifyContent", "Justify", 2); // FlexEnd
                GameUi.Add(value, Text(bar.Value, 13, bar.Tone != null ? Tones.Of(bar.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap"));
                GameUi.Add(row, value);
                GameUi.Add(body, row);
            }
        }

        /// <summary>A row's picture: a player's face, else a club's crest; null when the PC has neither.</summary>
        private static object? Badge(Data.RowVisual v, float size) =>
            v.Face != null ? GameUi.Image(v.Face, size) : v.Crest != null ? GameUi.Image(v.Crest, size) : null;

        /// <summary>A club's colour as a small round dot (a table row without a crest).</summary>
        private static object? Dot(string? colour)
        {
            if (colour == null) return null;
            var dot = GameUi.El();
            GameUi.Px(dot, "width", 12); GameUi.Px(dot, "height", 12);
            GameUi.Px(dot, "marginLeft", 4); GameUi.Px(dot, "marginRight", 4);
            GameUi.Radius(dot, 6);
            GameUi.Bg(dot, GameUi.Hex(colour));
            GameUi.Shrink(dot, 0);
            return dot;
        }

        private static object Cell(string text, Column c, uint colour, bool bold, object? badge = null)
        {
            var cell = GameUi.El();
            // A number column right before a text one (a table's "#") keeps a gap from the name.
            if (c.Numeric && c.Width > 0 && c.Width < 40) GameUi.Px(cell, "marginRight", 10);
            if (c.Width > 0) GameUi.Px(cell, "width", c.Width); else { GameUi.Grow(cell, 1); GameUi.Shrink(cell, 1); }
            GameUi.Row(cell);
            GameUi.Center(cell);
            if (badge != null) { GameUi.Px(badge, "marginRight", 8); GameUi.Add(cell, badge); }
            if (c.Numeric) GameUi.Enum(cell, "justifyContent", "Justify", 2); // FlexEnd
            var l = Text(text, 13, colour, bold, "sitext label-md content-no-wrap");
            GameUi.Add(cell, l);
            return cell;
        }

        private static void Table(object body, Block b)
        {
            Heading(body, b.Title);
            var header = GameUi.El();
            GameUi.Row(header);
            GameUi.Pad(header, 4, 6);
            GameUi.BorderBottom(header, 1, Panel);
            foreach (var c in b.Columns) GameUi.Add(header, Cell(c.Title, c, Tones.Muted, true));
            GameUi.Add(body, header);
            foreach (var r in b.Rows)
            {
                Opener(r.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, 6, 6);
                GameUi.BorderBottom(row, 1, Line);
                if (r.Us) GameUi.Bg(row, UsRow);
                // A league table's zones (title, Europe, relegation): a rail on the left, as FM draws them.
                if (r.Zone != null) GameUi.BorderLeft(row, 3, Tones.Of(r.Zone));
                var visual = r.Club != null ? Data.Visual(null, r.Club) : Data.Visual(r.Open);
                // No colour rail in a table: down a league table it reads as qualification / relegation zones.
                // The club's colour is a dot beside its name instead, where the PC has no crest for it.
                // The picture goes beside the name it belongs to: a club's crest in the Opponent / Club
                // column (not the date before it), else in the first text column.
                var nameCol = b.Columns.FindIndex(c => c.Title is "Opponent" or "Club" or "Team");
                if (nameCol < 0) nameCol = b.Columns.FindIndex(c => !c.Numeric);
                for (var i = 0; i < b.Columns.Count; i++)
                {
                    var tone = i < r.Tones.Count ? r.Tones[i] : null;
                    var badge = i == nameCol ? Badge(visual, visual.Face != null ? 24 : 20) ?? Dot(visual.Color) : null;
                    if (i == nameCol && FlagEl(r.Flag, 12) is { } flag)
                    {
                        // Face, then flag, then the name.
                        var both = GameUi.El();
                        GameUi.Row(both); GameUi.Center(both);
                        GameUi.Shrink(both, 0);
                        if (badge != null) { GameUi.Px(badge, "marginRight", 6); GameUi.Add(both, badge); }
                        GameUi.Px(flag, "marginRight", 0);
                        GameUi.Add(both, flag);
                        badge = both;
                    }
                    GameUi.Add(row, Cell(i < r.Cells.Count ? r.Cells[i] : "", b.Columns[i], tone != null ? Tones.Of(tone) : Tones.Ink, r.Us || (tone is "pos" or "neg" or "gold" && b.Columns[i].Numeric), badge));
                }
                GameUi.Add(body, row);
            }
            if (b.Note.Length > 0)
            {
                var legend = Text(b.Note, 13, Tones.Muted);
                GameUi.Wrap(legend);
                GameUi.Pad(legend, 6, 6);
                GameUi.Add(body, legend);
            }
        }
    }
}
