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
        // The window's chrome and the Dashboard: near-black plum, slightly lighter cards, one accent.
        private static readonly uint Plum = GameUi.Rgb(20, 13, 26), PlumCard = GameUi.Rgb(38, 26, 48), ChipMid = GameUi.Rgb(184, 192, 212), ChipLow = GameUi.Rgb(146, 131, 158), PlumLine = GameUi.Rgb(70, 52, 84),
            PlumUs = GameUi.Rgb(60, 40, 76), PlumAccent = GameUi.Rgb(204, 128, 216);
        /// <summary>The page being drawn is Home → Dashboard: its blocks take the plum look (other pages keep theirs).</summary>
        private static bool _dash;
        /// <summary>The header's open list: "save" / "season", or null. Closed by any navigation.</summary>
        private static string? _picker;
        /// <summary>The last-match card's "More details" (substitutions, team stats) is open.</summary>
        private static bool _details;
        /// <summary>Matches → All matches: the competition / venue shown (null = all). Kept while the window is open.</summary>
        private static string? _listCompetition, _listVenue;
        /// <summary>The All matches list is on screen: it and its chrome are drawn in Home's plum.</summary>
        private static bool _matchList;
        /// <summary>Squad → Players: the roster page (plum, like Home and the match list).</summary>
        private static bool _roster;
        /// <summary>The window's width as it was opened — what a layout that must drop something on a narrow window goes by.</summary>
        private static float _panelWidth = 1040;
        /// <summary>A player's page ("player:…"): its own layout, in the same plum.</summary>
        private static bool _profile;
        /// <summary>The Tables tab (League / Cup groups / Europe / Knockouts): cards on the same plum.</summary>
        private static bool _tables;
        /// <summary>Stats → Match analysis / Playing style: cards on the same plum (the tab's other sections keep their look).</summary>
        private static bool _stats;
        /// <summary>The Records tab, every section: cards on the same plum, the whole save's.</summary>
        private static bool _records;
        /// <summary>The All saves tab, and what it opens across saves (a player, a nation, a search).</summary>
        private static bool _career;
        /// <summary>Data → Saves, From the save and Sync with the app.</summary>
        private static bool _data;
        /// <summary>Is the page one of the remaining views — By month, By nation, Transfers, Season review, Achievements — or only a state?</summary>
        private static bool _second;
        /// <summary>An opened club, manager, stadium, save or match of the save file — drawn on the cards too (OpenedPage).</summary>
        private static bool _page;
        /// <summary>
        /// Back to the same place in All matches (in memory only). _origin: the list a report was opened
        /// from, while that report (or a page opened on top of it) is shown. _restore: the same, once
        /// Back has returned to the list — applied after the list is laid out, then dropped.
        /// _returned: the row to mark on that one drawing.
        /// </summary>
        private static ListOrigin? _origin, _restore;
        /// <summary>The same for a run's list (View = the run's route): it is itself an opened page, so it lies deeper in the stack.</summary>
        private static ListOrigin? _runOrigin;
        private static string? _returned;
        private static int _restoreFrames;
        /// <summary>The page's ScrollView, the list's rows by match id, and the scope the page was built for.</summary>
        private static object? _scroll;
        private static readonly Dictionary<string, object> _listRows = new();
        private static string? _shownSave, _shownView;
        /// <summary>A match report's section shown ("overview", "players", …), by the report's route — kept so Back from a player returns to it.</summary>
        private static readonly Dictionary<string, string> _sections = new();
        private static uint CardBg => _dash ? PlumCard : TileBg;
        private static uint Divider => _dash ? PlumLine : Line;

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
                if (_overlay != null && _restore != null) RestoreList();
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
            // As wide as FM's window allows, up to 1040.
            float w;
            try { w = Convert.ToSingle(Refl.Get(Refl.Get(root, "layout"), "width") ?? 0f); } catch { w = 0; }
            _panelWidth = w > 400 ? Math.Min(1040, w - 40) : 1040;
            GameUi.Px(_panel, "width", _panelWidth);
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
            _overlay = null; _panel = null; _picker = null; _details = false; _origin = null; _runOrigin = null; _restore = null; _returned = null; _scroll = null; _listRows.Clear(); _listCompetition = null; _listVenue = null; _sections.Clear();
        }

        private static void Go(Action change) { _picker = null; _details = false; _restore = null; _returned = null; change(); _dirty = true; }

        /// <summary>
        /// Back: the opened page comes off the stack. When that returns to the All matches list a report
        /// was opened from, the list is asked to show the same place again (see RestoreList).
        /// </summary>
        private static void Pop()
        {
            if (_opened.Count == 0) return;
            _opened.RemoveAt(_opened.Count - 1);
            if (_runOrigin != null && _opened.Count > 0 && _opened[^1] == _runOrigin.View)
            {
                _restore = _runOrigin; _returned = _runOrigin.MatchId; _restoreFrames = 60;
                _runOrigin = null;
                return;
            }
            if (_opened.Count > 0 || _origin == null) return;
            _restore = _origin; _returned = _origin.MatchId; _restoreFrames = 60;
            _origin = null;
        }

        /// <summary>
        /// After Back, once the rebuilt list has a layout: scroll so the opened row stands where it did
        /// (the row gone or filtered out: the old scroll, clamped). Gives up after a second without a layout.
        /// </summary>
        private static void RestoreList()
        {
            var o = _restore;
            if (o == null) return;
            if (_scroll == null) { _restore = null; return; }
            float viewport = GameUi.Height(_scroll), content = GameUi.ScrollContentHeight(_scroll);
            if (!(viewport > 0) || !(content > 0))
            {
                if (--_restoreFrames <= 0) _restore = null;
                return;
            }
            float? rowInView = null;
            if (_listRows.TryGetValue(o.MatchId, out var row))
            {
                var y = GameUi.Top(row) - GameUi.Top(_scroll);
                if (!float.IsNaN(y)) rowInView = y;
            }
            GameUi.SetScrollY(_scroll, ListReturn.Target(o, GameUi.ScrollY(_scroll), rowInView, content - viewport));
            _restore = null;
        }

        /// <summary>"view:&lt;tab&gt;/&lt;section&gt;" — a link to another section of the window.</summary>
        private static void GoView(string target)
        {
            var parts = target.Split('/');
            if (!Tabs.Views.TryGetValue(parts[0], out var views)) return;
            _tab = parts[0];
            if (parts.Length > 1 && views.Any(v => v.Id == parts[1])) _views[_tab] = parts[1];
            _opened.Clear();
        }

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
                page = new TrackerPage { Title = "FM Match Data", Tab = _tab, Blocks = { Block.Failed_("This page couldn't be built", e.Message.TrimEnd('.') + ".", "Nothing stored was changed, and the other tabs still open. The details are in BepInEx's log.") } };
            }
            _season = page.Season;
            _shownSave = page.SaveKey; _shownView = page.View;
            _listRows.Clear(); _scroll = null;
            // An origin lives only while its report (or a page on top of it) is open.
            if (_opened.Count == 0) _origin = null;
            if (_runOrigin != null && !_opened.Contains(_runOrigin.View!)) _runOrigin = null;

            _matchList = !page.Detail && page.Blocks.Any(b => b.Kind == "matchlist");
            var report = page.Blocks.Any(b => b.Kind == "reporthead");
            _roster = !page.Detail && page.Blocks.Any(b => b.Slot == "roster");
            _profile = page.Detail && !report && open != null && open.StartsWith("player:", StringComparison.Ordinal);
            _tables = !page.Detail && page.Tab == "tables";
            _stats = !page.Detail && page.Tab == "stats";
            _records = !page.Detail && page.Tab == "records";
            _career = page.Blocks.Any(b => b.Slot?.StartsWith("career", StringComparison.Ordinal) == true);
            _data = page.Blocks.Any(b => b.Slot?.StartsWith("data", StringComparison.Ordinal) == true);
            // The remaining views (By month, By nation, Transfers, Season review, Achievements), and any page of a tab that is only a state.
            _second = !page.Detail && !(_matchList || _roster || _tables || _stats || _records || _career || _data)
                && (page.Blocks.Any(b => b.Slot?.StartsWith("second", StringComparison.Ordinal) == true) || page.Blocks.Count > 0 && page.Blocks.All(b => b.State != null));
            var run = page.Blocks.FirstOrDefault(b => b.Kind == "runlist");
            _page = page.Detail && page.Blocks.Any(b => b.Slot?.StartsWith("open", StringComparison.Ordinal) == true);
            _dash = _page || _matchList || report || run != null || _roster || _profile || _tables || _stats || _records || _career || _data || _second || (!page.Detail && page.Tab == "home" && page.View == Tabs.Views["home"][0].Id);
            if (page.Detail) _picker = null;

            // Header: the club's crest and name (or what the page opened), the Save and Season selectors, Back / Close.
            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Pad(head, 14, 22);
            GameUi.Shrink(head, 0);
            GameUi.Bg(head, Plum);
            GameUi.Px(head, "borderTopLeftRadius", 13); GameUi.Px(head, "borderTopRightRadius", 13);
            // The save's club colours: a band under the header, and its crest (or what the page opened: a club's crest, a player's face).
            if (page.Club != null) GameUi.BorderBottom(head, 3, GameUi.Hex(ClubColors.Of(page.Club)));
            else GameUi.BorderBottom(head, 1, PlumLine);
            // A match report carries its own score header, so the window's header stays the club's.
            var headVisual = !string.IsNullOrEmpty(page.HeadClub) ? Data.Visual(null, page.HeadClub) : open != null && !report ? Data.Visual(open) : default;
            if (!headVisual.Any && page.Club != null) headVisual = Data.Visual(null, page.Club);
            var lead = GameUi.El();
            GameUi.Row(lead); GameUi.Center(lead);
            GameUi.Grow(lead, 1); GameUi.Shrink(lead, 1);
            GameUi.Px(lead, "flexBasis", 200);
            // A player's page: a narrow window puts Save / Back / Close on a line of their own under his name.
            if (_profile || _page || _career && open != null || page.HeadClub != null || report && _panelWidth < 700) { GameUi.Enum(head, "flexWrap", "Wrap", 1); GameUi.Px(lead, "flexBasis", 260); GameUi.Px(lead, "minWidth", 0); }
            var nation = open != null && open.StartsWith("nation:", StringComparison.Ordinal) ? open.Substring(7) : null;
            if (nation != null)
            {
                // A country's page carries its flag — never the club's crest beside a country's name.
                if (FlagEl(nation, 30) is { } headFlag) { GameUi.Px(headFlag, "marginRight", 14); GameUi.Add(lead, headFlag); }
            }
            else if (_profile || open?.StartsWith("allplayer:", StringComparison.Ordinal) == true)
            {
                // His picture when the PC has one, else his initials — never the club's crest in his place.
                var who = Avatar(open, page.Title, 52);
                GameUi.Px(who, "marginRight", 14);
                GameUi.Add(lead, who);
            }
            else if (page.HeadPlayer != null)
            {
                var who = PlayerMark("player:" + page.HeadPlayer.Name, page.HeadPlayer.Text, page.HeadPlayer.Flag, 52);
                GameUi.Px(who, "marginRight", 6);
                GameUi.Add(lead, who);
            }
            else if ((Badge(headVisual, 52) ?? (page.HeadClub != null ? Dot(headVisual.Color) : null)) is { } headBadge) { GameUi.Px(headBadge, "marginRight", 14); GameUi.Shrink(headBadge, 0); GameUi.Add(lead, headBadge); }
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            // A long club name wraps instead of pushing Back / Close out of the window.
            var title = Text(report && page.Club != null ? page.Club : page.Title, 22, Tones.Ink, true, "sitext thematic-lg");
            GameUi.Wrap(title);
            GameUi.Add(titles, title);
            if (_profile)
            {
                var under = Text(page.Subtitle.Length > 0 ? "Player profile · " + page.Subtitle : "Player profile", 12, Tones.Muted);
                GameUi.Wrap(under);
                GameUi.Add(titles, under);
            }
            else GameUi.Add(titles, Text(page.Detail && !report && page.Subtitle.Length > 0 ? page.Subtitle : "FMMatchData Tracker", 12, Tones.Muted));
            if (page.SubClubs?.Count > 0) GameUi.Add(titles, NamedRow(page.SubClubs, false, 14, 12, Tones.Muted, false));
            GameUi.Add(lead, titles);
            GameUi.Add(head, lead);

            var controls = GameUi.El();
            GameUi.Row(controls); GameUi.Center(controls);
            GameUi.Enum(controls, "flexWrap", "Wrap", 1);           // Wrap: the selectors drop to a second line when it's narrow
            GameUi.Enum(controls, "justifyContent", "Justify", 2);  // FlexEnd
            GameUi.Shrink(controls, 1);
            GameUi.Px(controls, "marginLeft", 16);
            var saveLabel = page.Saves.Where(x => x.Key == page.SaveKey).Select(x => x.Label).FirstOrDefault();
            if (Selector("Save", saveLabel, page.Saves.Count, "save", page.Detail) is { } saveBox) GameUi.Add(controls, saveBox);
            if (Selector("Season", page.Season, page.Seasons.Count, "season", page.Detail) is { } seasonBox) GameUi.Add(controls, seasonBox);
            var buttons = GameUi.El();
            GameUi.Row(buttons); GameUi.Center(buttons);
            GameUi.Shrink(buttons, 0);
            if (_opened.Count > 0)
            {
                // Says where Back leads when that is the list this report was opened from.
                var back = GameUi.FmButton(_origin != null && _opened.Count == 1 ? (_origin.Tab == "squad" ? "Back to Squad" : _origin.View == "months" ? "Back to By month" : "Back to All matches")
                    : run != null && _opened.Count == 1 ? (_tab == "records" ? "Back to Records" : _tab == "stats" ? "Back to Streaks" : "Back") : _runOrigin != null && _opened.Count > 1 && _opened[^2] == _runOrigin.View ? "Back to the run" : "Back", () => Go(Pop), out _);
                GameUi.Px(back, "marginRight", 8);
                GameUi.Add(buttons, back);
            }
            GameUi.Add(buttons, GameUi.FmButton("Close", Close, out _));
            GameUi.Add(controls, buttons);
            GameUi.Add(head, controls);
            GameUi.Add(_panel, head);

            // The open selector's list: every save (FM26 and FM27, the one FM is playing first) or every season, newest first.
            if (_picker == "save" && page.Saves.Count > 1)
                PickerList("Choose a save", page.Saves.Select(x => (x.Label, x.Key == page.SaveKey, (Action)(() => Go(() => { _saveKey = x.Key; _season = null; _opened.Clear(); })))));
            else if (_picker == "season" && page.Seasons.Count > 1)
                PickerList("Choose a season", page.Seasons.Select(x => (x, x == page.Season, (Action)(() => Go(() => _season = x)))));

            // Tabs: the season's six pages first, then All saves and Data apart from them.
            var bar = GameUi.El();
            GameUi.Row(bar); GameUi.Center(bar); GameUi.SpaceBetween(bar);
            GameUi.Enum(bar, "flexWrap", "Wrap", 1); // Wrap: every tab stays reachable when it's narrow
            GameUi.Pad(bar, 6, 18);
            GameUi.Shrink(bar, 0);
            GameUi.Bg(bar, Plum);
            GameUi.BorderBottom(bar, 1, PlumLine);
            object TabGroup(IEnumerable<(string Id, string Label)> group, bool primary)
            {
                var tabs = GameUi.El();
                GameUi.Row(tabs); GameUi.Center(tabs);
                GameUi.Enum(tabs, "flexWrap", "Wrap", 1);
                foreach (var (id, label) in group)
                {
                    var active = id == _tab && _opened.Count == 0;
                    var t = Clickable(() => Go(() => { _tab = id; _opened.Clear(); }));
                    GameUi.Pad(t, primary ? 6 : 5, primary ? 14 : 11);
                    GameUi.Radius(t, 8);
                    GameUi.Px(t, "marginRight", 4);
                    GameUi.Px(t, "marginTop", 2); GameUi.Px(t, "marginBottom", 2);
                    // Selected: filled, underlined and bold — not by colour alone.
                    if (active) GameUi.Bg(t, PlumAccent, 0.22f);
                    GameUi.BorderBottom(t, 2, active ? PlumAccent : Plum);
                    GameUi.Add(t, Text(label, primary ? 14 : 12, active ? Tones.Ink : Tones.Muted, active, "sitext label-md content-no-wrap"));
                    GameUi.Add(tabs, t);
                }
                return tabs;
            }
            bool Secondary((string Id, string Label) t) => t.Id is "allsaves" or "data";
            GameUi.Add(bar, TabGroup(Tabs.All.Where(t => !Secondary(t)), true));
            var more = TabGroup(Tabs.All.Where(Secondary), false);
            GameUi.BorderLeft(more, 1, PlumLine);
            GameUi.Px(more, "paddingLeft", 10);
            GameUi.Add(bar, more);
            GameUi.Add(_panel, bar);

            // Home: the section shown is the heading — Dashboard first, the other two a click away and a clear way back.
            if (!page.Detail && page.Tab == "home" && page.Views.Count > 1)
            {
                var views = GameUi.El();
                GameUi.Row(views); GameUi.Center(views); GameUi.SpaceBetween(views);
                GameUi.Enum(views, "flexWrap", "Wrap", 1);
                GameUi.Pad(views, 10, 22);
                GameUi.Shrink(views, 0);
                GameUi.Bg(views, Plum);
                var first = page.Views[0];
                var left = GameUi.El();
                GameUi.Row(left); GameUi.Center(left);
                if (page.View != first.Id)
                {
                    var home = SectionLink("Back to " + first.Label, first.Id, true);
                    GameUi.Px(home, "marginRight", 12);
                    GameUi.Add(left, home);
                }
                // Season review and Achievements carry their name in the page's own head, under this row.
                if (!_second || page.View == first.Id) GameUi.Add(left, Text(page.Views.FirstOrDefault(v => v.Id == page.View).Label ?? first.Label, 20, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                GameUi.Add(views, left);
                var others = GameUi.El();
                GameUi.Row(others); GameUi.Center(others);
                GameUi.Enum(others, "flexWrap", "Wrap", 1);
                foreach (var (id, label) in page.Views.Skip(1).Where(v => v.Id != page.View))
                    GameUi.Add(others, SectionLink(label + " →", id, false));
                GameUi.Add(views, others);
                GameUi.Add(_panel, views);
            }
            // Every other tab's sections (sub-tabs), wrapping onto a second line when they don't fit.
            else if (!page.Detail && page.Views.Count > 1)
            {
                var views = GameUi.El();
                GameUi.Row(views);
                GameUi.Enum(views, "flexWrap", "Wrap", 1); // Wrap
                GameUi.Pad(views, 6, 18);
                GameUi.Shrink(views, 0);
                var plum = _matchList || _roster || _tables || _stats || _records || _career || _data || _second;
                if (plum) GameUi.Bg(views, Plum);
                GameUi.BorderBottom(views, 1, plum ? PlumLine : Panel);
                foreach (var (id, label) in page.Views)
                {
                    var active = id == page.View;
                    var chip = Clickable(() => Go(() => _views[_tab] = id));
                    GameUi.Pad(chip, 4, 10);
                    GameUi.Radius(chip, 10);
                    GameUi.Px(chip, "marginRight", 6);
                    GameUi.Px(chip, "marginTop", 2);
                    GameUi.Px(chip, "marginBottom", 2);
                    GameUi.Border(chip, 1, plum ? (active ? PlumAccent : PlumLine) : active ? Tones.Accent : Panel);
                    if (active) GameUi.Bg(chip, plum ? PlumAccent : Tones.Accent, plum ? 0.22f : 0.18f);
                    GameUi.Add(chip, Text(label, 12, active ? Tones.Ink : Tones.Muted, active, "sitext label-sm content-no-wrap"));
                    GameUi.Add(views, chip);
                }
                GameUi.Add(_panel, views);
            }

            var scroll = GameUi.El("UnityEngine.UIElements.ScrollView");
            GameUi.Grow(scroll, 1);
            GameUi.Shrink(scroll, 1);
            if (_dash)
            {
                GameUi.Bg(scroll, Plum);
                GameUi.Px(scroll, "borderBottomLeftRadius", 13); GameUi.Px(scroll, "borderBottomRightRadius", 13);
            }
            GameUi.Add(_panel, scroll);
            _scroll = scroll;
            var body = GameUi.El();
            GameUi.Pad(body, 12, 22);
            GameUi.Add(scroll, body);
            if (report && open != null) Report(body, page, open);
            else if (run != null && open != null) RunListPage(body, page, run, open);
            else if (_roster) Roster(body, page);
            else if (_profile) Profile(body, page);
            else if (_tables) TablesPage(body, page);
            else if (_stats) StatsPage(body, page);
            else if (_records) RecordsPage(body, page);
            else if (_career) CareerPage(body, page, open);
            else if (_data) DataPage(body, page);
            else if (_second) SecondPage(body, page);
            else if (_page) OpenedPage(body, page);
            else foreach (var b in page.Blocks) DrawBlock(body, b);
            // A return meant for another list (or a page without one) is dropped, never applied elsewhere.
            if (_restore != null && !_matchList && !_roster && !_second && run == null) { _restore = null; _returned = null; }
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
            var label = Text(title.ToUpperInvariant(), 11, _dash ? Tones.Muted : Tones.Accent, true, "sitext label-sm content-no-wrap");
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
            click = open == null ? null : open.StartsWith("view:") ? () => Go(() => GoView(open.Substring(5))) : () => Go(() => _opened.Add(open));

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
                case "matchcards": MatchCards(body, b); break;
                case "snapshot": Snapshot(body, b); break;
                case "link": LinkBlock(body, b); break;
                case "matchlist": MatchListBlock(body, b); break;
                case "edit": Edit(body, b); break;
                case "note" when b.State != null: GameUi.Add(body, MissingCard(b)); break;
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

        /// <summary>
        /// A header selector: its label, the current value, and — with more than one option — a
        /// click that opens the list under the header. One option (or an opened page): the value
        /// alone. No value: nothing, never a made-up selection.
        /// </summary>
        private static object? Selector(string label, string? value, int options, string key, bool fixedValue)
        {
            if (string.IsNullOrEmpty(value)) return null;
            var canPick = options > 1 && !fixedValue;
            var isOpen = canPick && _picker == key;
            var box = canPick ? Clickable(() => Go(() => _picker = isOpen ? null : key)) : GameUi.El();
            GameUi.Row(box); GameUi.Center(box);
            GameUi.Pad(box, 5, 10);
            GameUi.Radius(box, 8);
            GameUi.Px(box, "marginRight", 8);
            GameUi.Px(box, "marginTop", 2); GameUi.Px(box, "marginBottom", 2);
            GameUi.Px(box, "maxWidth", 300);
            GameUi.Shrink(box, 1);
            GameUi.Enum(box, "overflow", "Overflow", 1); // Hidden: a long save name is cut here, shown whole in the list
            GameUi.Border(box, 1, isOpen ? PlumAccent : PlumLine);
            if (canPick) GameUi.Bg(box, PlumCard);
            var texts = GameUi.El();
            GameUi.Shrink(texts, 1);
            GameUi.Enum(texts, "overflow", "Overflow", 1);
            GameUi.Add(texts, Text(label.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            GameUi.Add(texts, Text(value!, 13, Tones.Ink, true, "sitext label-md content-no-wrap"));
            GameUi.Add(box, texts);
            if (canPick)
            {
                var hint = Text(isOpen ? "Hide" : "Change", 11, isOpen ? PlumAccent : Tones.Muted, false, "sitext label-sm content-no-wrap");
                GameUi.Px(hint, "marginLeft", 10);
                GameUi.Shrink(hint, 0);
                GameUi.Add(box, hint);
            }
            return box;
        }

        /// <summary>The open selector's options, one per row under the header (scrolls when there are many); the current one is marked.</summary>
        private static void PickerList(string title, IEnumerable<(string Label, bool Current, Action Pick)> options)
        {
            var list = GameUi.El();
            GameUi.Pad(list, 8, 22);
            GameUi.Bg(list, PlumCard);
            GameUi.BorderBottom(list, 1, PlumLine);
            GameUi.Shrink(list, 0);
            GameUi.Add(list, Text(title.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            var scroll = GameUi.El("UnityEngine.UIElements.ScrollView");
            GameUi.Px(scroll, "maxHeight", 240);
            GameUi.Px(scroll, "marginTop", 4);
            foreach (var (label, current, pick) in options)
            {
                var row = Clickable(pick);
                GameUi.Row(row); GameUi.Center(row); GameUi.SpaceBetween(row);
                GameUi.Pad(row, 6, 10);
                GameUi.Radius(row, 6);
                if (current) GameUi.Bg(row, PlumAccent, 0.2f);
                var text = Text(label, 13, current ? Tones.Ink : Tones.Muted, current);
                GameUi.Wrap(text);
                GameUi.Shrink(text, 1);
                GameUi.Add(row, text);
                if (current)
                {
                    var mark = Text("Current", 11, PlumAccent, true, "sitext label-sm content-no-wrap");
                    GameUi.Px(mark, "marginLeft", 12);
                    GameUi.Add(row, mark);
                }
                GameUi.Add(scroll, row);
            }
            GameUi.Add(list, scroll);
            GameUi.Add(_panel!, list);
        }

        /// <summary>A link to one of the tab's sections (Home's heading row).</summary>
        private static object SectionLink(string label, string viewId, bool back)
        {
            var link = Clickable(() => Go(() => _views[_tab] = viewId));
            GameUi.Pad(link, 5, 12);
            GameUi.Radius(link, 8);
            GameUi.Px(link, "marginLeft", back ? 0 : 6);
            GameUi.Px(link, "marginTop", 2); GameUi.Px(link, "marginBottom", 2);
            GameUi.Border(link, 1, back ? PlumAccent : PlumLine);
            GameUi.Add(link, Text(label, 12, back ? Tones.Ink : Tones.Muted, back, "sitext label-sm content-no-wrap"));
            return link;
        }

        // ── Home → Dashboard's own blocks ────────────────────────────────

        private static object WdlChip(char c, float size)
        {
            var chip = GameUi.El();
            GameUi.Center(chip); GameUi.JustifyCenter(chip);
            GameUi.Px(chip, "width", size); GameUi.Px(chip, "height", size);
            GameUi.Px(chip, "marginRight", 4);
            GameUi.Radius(chip, 6);
            GameUi.Shrink(chip, 0);
            GameUi.Bg(chip, c == 'W' ? Tones.Pos : c == 'L' ? Tones.Neg : Tones.Muted, 0.85f);
            GameUi.Add(chip, Text(c.ToString(), size >= 28 ? 13 : 12, GameUi.Rgb(16, 20, 32), true, "sitext label-md content-no-wrap"));
            return chip;
        }

        private static object Pill(string text, uint colour)
        {
            var pill = GameUi.El();
            GameUi.Pad(pill, 2, 8);
            GameUi.Radius(pill, 8);
            GameUi.Border(pill, 1, PlumLine);
            GameUi.Shrink(pill, 0);
            GameUi.Add(pill, Text(text.ToUpperInvariant(), 10, colour, true, "sitext label-sm content-no-wrap"));
            return pill;
        }

        /// <summary>
        /// The last match and the next one as two equal cards, side by side; under about 850 px of
        /// room they stack, last match first. Each club is a column (crest over a wrapping name) so a
        /// long name never squeezes the score, which keeps its own width in the middle.
        /// </summary>
        private static void MatchCards(object body, Block b)
        {
            var row = GameUi.El();
            GameUi.Row(row);
            GameUi.Enum(row, "flexWrap", "Wrap", 1);
            GameUi.Px(row, "marginRight", -12);
            foreach (var c in b.Cards)
            {
                var card = GameUi.El();
                GameUi.Grow(card, 1); GameUi.Shrink(card, 1);
                GameUi.Px(card, "flexBasis", 400);
                GameUi.Px(card, "minWidth", 260);
                GameUi.Px(card, "marginRight", 12); GameUi.Px(card, "marginTop", 10);
                // Each card as tall as its own content: the last match's can be long, the next one's is short.
                GameUi.Enum(card, "alignSelf", "Align", 1); // FlexStart
                GameUi.Pad(card, 14, 16);
                GameUi.Radius(card, 12);
                GameUi.Bg(card, PlumCard);
                GameUi.Border(card, 1, PlumLine);
                GameUi.Enum(card, "overflow", "Overflow", 1); // Hidden

                // A faint pitch behind the next match: the halfway line and the centre circle — faint by
                // colour (alpha), never by element opacity: in FM's UI an opacity layer inside this clipped,
                // rounded card hid everything drawn after it (0.37.4, the user's screenshot: an empty card).
                if (c.Empty == null && c.Score == null)
                {
                    foreach (var circle in new[] { false, true })
                    {
                        var layer = GameUi.El();
                        GameUi.Absolute(layer);
                        foreach (var side in new[] { "left", "top", "right", "bottom" }) GameUi.Px(layer, side, 0);
                        GameUi.Row(layer); GameUi.JustifyCenter(layer);
                        GameUi.ClickThrough(layer);
                        var mark = GameUi.El();
                        if (circle)
                        {
                            GameUi.Center(layer);
                            GameUi.Px(mark, "width", 150); GameUi.Px(mark, "height", 150);
                            GameUi.Radius(mark, 75);
                            GameUi.Border(mark, 2, Tones.Ink, 0.07f);
                        }
                        else { GameUi.Px(mark, "width", 2); GameUi.Bg(mark, Tones.Ink, 0.07f); }
                        GameUi.ClickThrough(mark);
                        GameUi.Add(layer, mark);
                        GameUi.Add(card, layer);
                    }
                }

                var top = GameUi.El();
                GameUi.Row(top); GameUi.Center(top); GameUi.SpaceBetween(top);
                GameUi.Add(top, Text(c.Heading.ToUpperInvariant(), 11, Tones.Muted, true, "sitext label-sm content-no-wrap"));
                if (c.Status != null) GameUi.Add(top, Pill(c.Status, Tones.Muted));
                else if (c.Venue != null) GameUi.Add(top, Pill(c.Venue, Tones.Ink));
                GameUi.Add(card, top);

                if (c.Empty != null)
                {
                    var none = GameUi.El();
                    GameUi.Grow(none, 1); GameUi.Center(none); GameUi.JustifyCenter(none);
                    GameUi.Px(none, "minHeight", 110);
                    var msg = Text(c.Empty, 14, Tones.Muted);
                    GameUi.Wrap(msg);
                    GameUi.Add(none, msg);
                    GameUi.Add(card, none);
                    GameUi.Add(row, card);
                    continue;
                }

                // The scoreboard — a click on it opens the match, as the old scorecard did.
                Opener(c.Open, out var click);
                var board = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(board); GameUi.Center(board); GameUi.JustifyCenter(board);
                GameUi.Grow(board, 1);
                GameUi.Px(board, "marginTop", 12);
                object Side(string club)
                {
                    var side = GameUi.El();
                    GameUi.Center(side);
                    GameUi.Grow(side, 1); GameUi.Shrink(side, 1);
                    GameUi.Px(side, "flexBasis", 0);
                    if (club.Length == 0) return side;
                    var visual = Data.Visual(null, club);
                    if ((Badge(visual, 48) ?? Dot(visual.Color)) is { } crest) GameUi.Add(side, crest);
                    var name = Text(club, 15, Tones.Ink, true);
                    GameUi.Wrap(name);
                    GameUi.Enum(name, "unityTextAlign", "UnityEngine.TextAnchor", 1); // UpperCenter
                    GameUi.Px(name, "marginTop", 6);
                    GameUi.Add(side, name);
                    return side;
                }
                GameUi.Add(board, Side(c.Home));
                var middle = GameUi.El();
                GameUi.Center(middle);
                GameUi.Shrink(middle, 0);
                GameUi.Px(middle, "marginLeft", 14); GameUi.Px(middle, "marginRight", 14);
                if (c.Score != null)
                {
                    GameUi.Add(middle, Text(c.Score, 36, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                    // Our result in words as well as colour; how it was settled beyond 90' under it.
                    if (c.Result != null) GameUi.Add(middle, Text(c.Result.ToUpperInvariant(), 11, Tones.Of(c.Tone), true, "sitext label-sm content-no-wrap"));
                    if (c.Decided != null) GameUi.Add(middle, Text(c.Decided, 11, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                }
                else GameUi.Add(middle, Text("vs", 18, Tones.Muted, true, "sitext label-md content-no-wrap"));
                GameUi.Add(board, middle);
                GameUi.Add(board, Side(c.Away));
                GameUi.Add(card, board);

                // Each side's scorers under its own club; ours with a picture, a click opening his page.
                if (c.HomeScorers.Count > 0 || c.AwayScorers.Count > 0)
                {
                    var scorers = GameUi.El();
                    GameUi.Row(scorers);
                    GameUi.Px(scorers, "marginTop", 8);
                    object Column(List<CardScorer> list)
                    {
                        var col = GameUi.El();
                        GameUi.Center(col);
                        GameUi.Grow(col, 1); GameUi.Shrink(col, 1);
                        GameUi.Px(col, "flexBasis", 0);
                        foreach (var sc in list)
                        {
                            Opener(sc.Open, out var open);
                            var chip = open != null ? Clickable(open) : GameUi.El();
                            GameUi.Row(chip); GameUi.Center(chip); GameUi.JustifyCenter(chip);
                            GameUi.Enum(chip, "flexWrap", "Wrap", 1);
                            GameUi.Px(chip, "marginTop", 4);
                            if (sc.Open != null && Data.Visual(sc.Open).Face is { } face)
                            {
                                var img = GameUi.Image(face, 28);
                                if (img != null) { GameUi.Radius(img, 14); GameUi.Px(img, "marginRight", 6); GameUi.Add(chip, img); }
                            }
                            GameUi.Add(chip, Text(sc.Name, 13, sc.Open != null ? Tones.Ink : Tones.Muted, true, "sitext label-md content-no-wrap"));
                            if (sc.Detail != null)
                            {
                                var detail = Text(sc.Detail, 12, Tones.Muted, false, "sitext label-sm content-no-wrap");
                                GameUi.Px(detail, "marginLeft", 5);
                                GameUi.Add(chip, detail);
                            }
                            GameUi.Add(col, chip);
                            // Who set his goals up — smaller, under his name.
                            if (sc.Assists.Count > 0)
                            {
                                var assists = GameUi.El();
                                GameUi.Row(assists); GameUi.Center(assists); GameUi.JustifyCenter(assists);
                                GameUi.Enum(assists, "flexWrap", "Wrap", 1);
                                GameUi.Px(assists, "marginTop", 2);
                                GameUi.Add(assists, Text(sc.Assists.Count > 1 || sc.Assists[0].Detail != null ? "Assists" : "Assist", 11, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                                foreach (var a in sc.Assists)
                                {
                                    Opener(a.Open, out var openAssist);
                                    var who = openAssist != null ? Clickable(openAssist) : GameUi.El();
                                    GameUi.Row(who); GameUi.Center(who);
                                    GameUi.Px(who, "marginLeft", 6);
                                    if (a.Open != null && Data.Visual(a.Open).Face is { } assistFace)
                                    {
                                        var small = GameUi.Image(assistFace, 18);
                                        if (small != null) { GameUi.Radius(small, 9); GameUi.Px(small, "marginRight", 4); GameUi.Add(who, small); }
                                    }
                                    GameUi.Add(who, Text(a.Detail != null ? a.Name + " " + a.Detail : a.Name, 11, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                                    GameUi.Add(assists, who);
                                }
                                GameUi.Add(col, assists);
                            }
                        }
                        return col;
                    }
                    GameUi.Add(scorers, Column(c.HomeScorers));
                    var gap = GameUi.El();
                    GameUi.Px(gap, "width", 28); GameUi.Shrink(gap, 0);
                    GameUi.Add(scorers, gap);
                    GameUi.Add(scorers, Column(c.AwayScorers));
                    GameUi.Add(card, scorers);
                }

                // Bookings under the scorers, each side under its own club: a small card, the name, the minute.
                if (c.HomeBookings.Count > 0 || c.AwayBookings.Count > 0)
                {
                    var bookings = GameUi.El();
                    GameUi.Row(bookings);
                    GameUi.Px(bookings, "marginTop", 8);
                    object Booked(List<CardBooking> list)
                    {
                        var col = GameUi.El();
                        GameUi.Center(col);
                        GameUi.Grow(col, 1); GameUi.Shrink(col, 1);
                        GameUi.Px(col, "flexBasis", 0);
                        foreach (var bk in list)
                        {
                            Opener(bk.Open, out var open);
                            var line = open != null ? Clickable(open) : GameUi.El();
                            GameUi.Row(line); GameUi.Center(line); GameUi.JustifyCenter(line);
                            GameUi.Px(line, "marginTop", 3);
                            foreach (var mark in bk.Marks)
                            {
                                var slip = GameUi.El();
                                GameUi.Px(slip, "width", 8); GameUi.Px(slip, "height", 11);
                                GameUi.Radius(slip, 2);
                                GameUi.Px(slip, "marginRight", 3);
                                GameUi.Shrink(slip, 0);
                                GameUi.Bg(slip, mark == 'r' ? Tones.Neg : Tones.Gold);
                                GameUi.Add(line, slip);
                            }
                            var name = Text(bk.Detail != null ? bk.Name + " " + bk.Detail : bk.Name, 11, Tones.Muted, false, "sitext label-sm content-no-wrap");
                            GameUi.Px(name, "marginLeft", 3);
                            GameUi.Add(line, name);
                            GameUi.Add(col, line);
                        }
                        return col;
                    }
                    GameUi.Add(bookings, Booked(c.HomeBookings));
                    var between = GameUi.El();
                    GameUi.Px(between, "width", 28); GameUi.Shrink(between, 0);
                    GameUi.Add(bookings, between);
                    GameUi.Add(bookings, Booked(c.AwayBookings));
                    GameUi.Add(card, bookings);
                }

                // Substitutions and team stats sit behind "More details" (closed by default, so the card
                // stays short); they are built here and added under the star only while it is open.
                var details = GameUi.El();

                // Our changes under the bookings: the minute, who came on (green) and who went off (red).
                if (c.HomeSubs.Count > 0 || c.AwaySubs.Count > 0)
                {
                    var subs = GameUi.El();
                    GameUi.Row(subs);
                    GameUi.Px(subs, "marginTop", 8);
                    object Changes(List<CardSub> list)
                    {
                        var col = GameUi.El();
                        GameUi.Center(col);
                        GameUi.Grow(col, 1); GameUi.Shrink(col, 1);
                        GameUi.Px(col, "flexBasis", 0);
                        foreach (var sub in list)
                        {
                            var line = GameUi.El();
                            GameUi.Row(line); GameUi.Center(line); GameUi.JustifyCenter(line);
                            GameUi.Enum(line, "flexWrap", "Wrap", 1);
                            GameUi.Px(line, "marginTop", 3);
                            GameUi.Add(line, Text(sub.Minute, 11, Tones.Muted, true, "sitext label-sm content-no-wrap"));
                            void Part(List<string> names, uint colour, string word)
                            {
                                if (names.Count == 0) return;
                                var dot = GameUi.El();
                                GameUi.Px(dot, "width", 7); GameUi.Px(dot, "height", 7);
                                GameUi.Radius(dot, 4);
                                GameUi.Px(dot, "marginLeft", 7); GameUi.Px(dot, "marginRight", 4);
                                GameUi.Shrink(dot, 0);
                                GameUi.Bg(dot, colour);
                                GameUi.Add(line, dot);
                                // The word as well as the colour says which way he went.
                                GameUi.Add(line, Text(word + " " + string.Join(", ", names), 11, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                            }
                            Part(sub.On, Tones.Pos, "On");
                            Part(sub.Off, Tones.Neg, "Off");
                            GameUi.Add(col, line);
                        }
                        return col;
                    }
                    GameUi.Add(subs, Changes(c.HomeSubs));
                    var spacer = GameUi.El();
                    GameUi.Px(spacer, "width", 28); GameUi.Shrink(spacer, 0);
                    GameUi.Add(subs, spacer);
                    GameUi.Add(subs, Changes(c.AwaySubs));
                    GameUi.Add(details, subs);
                }

                // Team stats, home value left and away value right of a thin split bar.
                if (c.Stats.Count > 0)
                {
                    var stats = GameUi.El();
                    GameUi.Px(stats, "marginTop", 12);
                    foreach (var st in c.Stats) GameUi.Add(stats, StatLine(st));
                    GameUi.Add(details, stats);
                }

                // Facts under the board: label left, value right; a row with a link opens it.
                if (c.Facts.Count > 0)
                {
                    var facts = GameUi.El();
                    GameUi.Px(facts, "marginTop", 12);
                    foreach (var fact in c.Facts)
                    {
                        Opener(fact.Open, out var openFact);
                        var line = openFact != null ? Clickable(openFact) : GameUi.El();
                        GameUi.Row(line); GameUi.Center(line); GameUi.SpaceBetween(line);
                        GameUi.Enum(line, "flexWrap", "Wrap", 1);
                        GameUi.Px(line, "marginTop", 5);
                        GameUi.Add(line, Text(fact.Sub != null ? fact.Text + " · " + fact.Sub : fact.Text, 12, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                        GameUi.Add(line, Text(fact.Value ?? "", 13, fact.Tone != null ? Tones.Of(fact.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap"));
                        GameUi.Add(facts, line);
                    }
                    GameUi.Add(card, facts);
                }

                // The match's star, centred under everything else: label, picture, name, rating.
                if (c.Star is { } star)
                {
                    Opener(star.Open, out var openStar);
                    var line = openStar != null ? Clickable(openStar) : GameUi.El();
                    GameUi.Row(line); GameUi.Center(line); GameUi.JustifyCenter(line);
                    GameUi.Enum(line, "flexWrap", "Wrap", 1);
                    GameUi.Px(line, "marginTop", 12);
                    var label = Text((c.StarLabel ?? "").ToUpperInvariant(), 10, Tones.Gold, true, "sitext label-sm content-no-wrap");
                    GameUi.Px(label, "marginRight", 8);
                    GameUi.Add(line, label);
                    if (star.Open != null && Data.Visual(star.Open).Face is { } starFace)
                    {
                        var img = GameUi.Image(starFace, 28);
                        if (img != null) { GameUi.Radius(img, 14); GameUi.Px(img, "marginRight", 6); GameUi.Add(line, img); }
                    }
                    GameUi.Add(line, Text(star.Name, 13, Tones.Ink, true, "sitext label-md content-no-wrap"));
                    if (star.Detail != null)
                    {
                        var rating = Text(star.Detail, 13, Tones.Gold, true, "sitext label-md content-no-wrap");
                        GameUi.Px(rating, "marginLeft", 8);
                        GameUi.Add(line, rating);
                    }
                    GameUi.Add(card, line);
                }

                if (c.HomeSubs.Count > 0 || c.AwaySubs.Count > 0 || c.Stats.Count > 0)
                {
                    var toggle = Clickable(() => { _details = !_details; _dirty = true; });
                    GameUi.Enum(toggle, "alignSelf", "Align", 2); // Center
                    GameUi.Px(toggle, "marginTop", 10);
                    GameUi.Pad(toggle, 4, 12);
                    GameUi.Radius(toggle, 12);
                    GameUi.Border(toggle, 1, PlumLine);
                    GameUi.Add(toggle, Text(_details ? "Hide details" : "More details", 12, Tones.Muted, false, "sitext label-sm content-no-wrap"));
                    GameUi.Add(card, toggle);
                    if (_details) GameUi.Add(card, details);
                }

                // Footer, the same in both cards: a divider, what is known about the match, the action.
                var rule = GameUi.El();
                GameUi.Px(rule, "height", 1);
                GameUi.Px(rule, "marginTop", 12); GameUi.Px(rule, "marginBottom", 10);
                GameUi.Bg(rule, PlumLine);
                GameUi.Add(card, rule);
                var foot = GameUi.El();
                GameUi.Row(foot); GameUi.Center(foot); GameUi.SpaceBetween(foot);
                GameUi.Px(foot, "minHeight", 32);
                var meta = Text(string.Join(" · ", c.Meta), 12, Tones.Muted);
                GameUi.Wrap(meta);
                GameUi.Shrink(meta, 1);
                GameUi.Add(foot, meta);
                if (c.Button != null && click != null)
                {
                    var button = Clickable(click);
                    GameUi.Pad(button, 7, 14);
                    GameUi.Radius(button, 8);
                    GameUi.Px(button, "marginLeft", 12);
                    GameUi.Shrink(button, 0);
                    GameUi.Border(button, 1, PlumAccent);
                    GameUi.Bg(button, PlumAccent, 0.24f);
                    GameUi.Add(button, Text(c.Button, 13, Tones.Ink, true, "sitext label-md content-no-wrap"));
                    GameUi.Add(foot, button);
                }
                GameUi.Add(card, foot);
                GameUi.Add(row, card);
            }
            GameUi.Add(body, row);
        }

        /// <summary>The league in one strip: the competition, our place and points, the last results (newest on the right) — it wraps when narrow.</summary>
        private static void Snapshot(object body, Block b)
        {
            var strip = GameUi.El();
            GameUi.Row(strip); GameUi.Center(strip);
            GameUi.Enum(strip, "flexWrap", "Wrap", 1);
            GameUi.Px(strip, "marginTop", 12);
            GameUi.Pad(strip, 8, 16);
            GameUi.Radius(strip, 12);
            GameUi.Bg(strip, PlumCard);
            GameUi.Border(strip, 1, PlumLine);
            void Item(string label, object value)
            {
                var item = GameUi.El();
                GameUi.Row(item); GameUi.Center(item);
                GameUi.Px(item, "marginRight", 24);
                GameUi.Px(item, "marginTop", 4); GameUi.Px(item, "marginBottom", 4);
                if (label.Length > 0)
                {
                    var l = Text(label.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap");
                    GameUi.Px(l, "marginRight", 8);
                    GameUi.Add(item, l);
                }
                GameUi.Add(item, value);
                GameUi.Add(strip, item);
            }
            if (b.Title.Length > 0)
            {
                Item("", Text(b.Title, 15, Tones.Ink, true, "sitext label-md content-no-wrap"));
            }
            foreach (var t in b.Tiles) Item(t.Label, Text(t.Value, 16, Tones.Ink, true, "sitext label-md content-no-wrap"));
            if (b.Form.Length > 0)
            {
                var chips = GameUi.El();
                GameUi.Row(chips); GameUi.Center(chips);
                foreach (var c in b.Form) GameUi.Add(chips, WdlChip(c, 24));
                Item("Form", chips);
            }
            GameUi.Add(body, strip);
        }

        /// <summary>One team stat: the home value, the label over a thin split bar, the away value.</summary>
        private static object StatLine(CardStat st)
        {
            var line = GameUi.El();
            GameUi.Row(line); GameUi.Center(line);
            GameUi.Px(line, "marginTop", 4);
            object Value(string v, bool right)
            {
                var t = Text(v, 12, Tones.Ink, true, "sitext label-sm content-no-wrap");
                GameUi.Px(t, "width", 48); GameUi.Shrink(t, 0);
                GameUi.Enum(t, "unityTextAlign", "UnityEngine.TextAnchor", right ? 5 : 3); // MiddleRight / MiddleLeft
                return t;
            }
            GameUi.Add(line, Value(st.Home, true));
            var mid = GameUi.El();
            GameUi.Grow(mid, 1); GameUi.Shrink(mid, 1);
            GameUi.Px(mid, "marginLeft", 10); GameUi.Px(mid, "marginRight", 10);
            var label = Text(st.Label, 11, Tones.Muted, false, "sitext label-sm content-no-wrap");
            GameUi.Enum(label, "alignSelf", "Align", 2); // Center
            GameUi.Add(mid, label);
            if (st.HomeShare is double share)
            {
                var bar = GameUi.El();
                GameUi.Row(bar);
                GameUi.Px(bar, "height", 3); GameUi.Px(bar, "marginTop", 2);
                GameUi.Radius(bar, 2);
                GameUi.Enum(bar, "overflow", "Overflow", 1); // Hidden
                var left = GameUi.El(); var right = GameUi.El();
                // Two shades, no club colours: the numbers beside the bar say whose is whose.
                GameUi.Grow(left, (float)Math.Max(share, 0.02)); GameUi.Bg(left, Tones.Ink, 0.75f);
                GameUi.Px(left, "marginRight", 2);
                GameUi.Grow(right, (float)Math.Max(1 - share, 0.02)); GameUi.Bg(right, PlumLine);
                GameUi.Add(bar, left); GameUi.Add(bar, right);
                GameUi.Add(mid, bar);
            }
            GameUi.Add(line, mid);
            GameUi.Add(line, Value(st.Away, false));
            return line;
        }

        // ── The match report ─────────────────────────────────────────────

        private static readonly (string Id, string Label)[] ReportSections =
        {
            ("overview", "Overview"), ("players", "Players"), ("advanced", "Advanced stats"), ("facts", "Match facts"),
        };

        private static object PlumCardEl()
        {
            var card = GameUi.El();
            GameUi.Radius(card, 12);
            GameUi.Bg(card, PlumCard);
            GameUi.Border(card, 1, PlumLine);
            return card;
        }

        /// <summary>A club of the report's header: its crest (else its colour dot) over its name, which wraps.</summary>
        private static object ReportClub(string club)
        {
            var col = GameUi.El();
            GameUi.Center(col);
            GameUi.Grow(col, 1); GameUi.Shrink(col, 1);
            GameUi.Px(col, "flexBasis", 0);
            var visual = club.Length > 0 ? Data.Visual(null, club) : default;
            if ((Badge(visual, 48) ?? Dot(visual.Color)) is { } badge) { GameUi.Px(badge, "marginBottom", 6); GameUi.Add(col, badge); }
            var name = Text(club.Length > 0 ? club : "Unknown club", 16, Tones.Ink, true, "sitext label-md");
            GameUi.Wrap(name);
            GameUi.Enum(name, "unityTextAlign", "UnityEngine.TextAnchor", 4); // MiddleCenter
            GameUi.Add(col, name);
            return col;
        }

        /// <summary>A match's score as the report heads it: what and when, then the home club, the score and the away club, each under its crest.</summary>
        private static void ScoreBoard(object body, MatchCard head)
        {
            var board = PlumCardEl();
            GameUi.Pad(board, 12, 16);
            GameUi.Px(board, "marginTop", 4);
            if (head.Meta.Count > 0)
            {
                var meta = Text(string.Join(" · ", head.Meta).ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm");
                GameUi.Wrap(meta);
                GameUi.Enum(meta, "unityTextAlign", "UnityEngine.TextAnchor", 4);
                GameUi.Enum(meta, "alignSelf", "Align", 2);
                GameUi.Px(meta, "marginBottom", 8);
                GameUi.Add(board, meta);
            }
            var line = GameUi.El();
            GameUi.Row(line); GameUi.Center(line);
            GameUi.Add(line, ReportClub(head.Home));
            var middle = GameUi.El();
            GameUi.Center(middle);
            GameUi.Shrink(middle, 0);
            GameUi.Px(middle, "marginLeft", 12); GameUi.Px(middle, "marginRight", 12);
            GameUi.Px(middle, "maxWidth", 240);
            GameUi.Add(middle, Text(head.Score, 36, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
            if (!string.IsNullOrEmpty(head.Decided))
            {
                var decided = Text(head.Decided!, 11, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(decided);
                GameUi.Enum(decided, "unityTextAlign", "UnityEngine.TextAnchor", 4);
                GameUi.Add(middle, decided);
            }
            GameUi.Add(line, middle);
            GameUi.Add(line, ReportClub(head.Away));
            GameUi.Add(board, line);
            GameUi.Add(body, board);
        }

        /// <summary>Both teams' numbers, each club's name and crest over its own column, home side first like the score.</summary>
        private static void TeamNumbers(object card, MatchCard c)
        {
            // Whose numbers are whose: each club's name over its own column, home side first like the score.
            var names = GameUi.El();
            GameUi.Row(names); GameUi.SpaceBetween(names);
            GameUi.Px(names, "marginTop", 6); GameUi.Px(names, "marginBottom", 2);
            object Name(string club, bool right)
            {
                var t = Text(club, 12, Tones.Muted, true, "sitext label-sm");
                GameUi.Wrap(t);
                GameUi.Shrink(t, 1);
                GameUi.Px(t, "maxWidth", 180);
                if (right) GameUi.Enum(t, "unityTextAlign", "UnityEngine.TextAnchor", 5);
                if (club.Length == 0 || ClubMark(club, 18) is not { } crest) return t;
                // The crest keeps to the card's edge, over its own column.
                var named = GameUi.El();
                GameUi.Row(named); GameUi.Center(named);
                GameUi.Shrink(named, 1);
                GameUi.Px(crest, right ? "marginLeft" : "marginRight", 6);
                if (right) { GameUi.Add(named, t); GameUi.Add(named, crest); } else { GameUi.Add(named, crest); GameUi.Add(named, t); }
                return named;
            }
            GameUi.Add(names, Name(c.Home, false));
            GameUi.Add(names, Name(c.Away, true));
            GameUi.Add(card, names);
            foreach (var st in c.Stats) GameUi.Add(card, StatLine(st));
        }

        /// <summary>
        /// A match report: its score header, then one section at a time — Overview (key moments and
        /// the team stats side by side, stacking when narrow, and the player of the match strip),
        /// Players, Advanced stats, Match facts — and the edit form behind a quieter button.
        /// </summary>
        private static void Report(object body, TrackerPage page, string open)
        {
            var head = page.Blocks.First(b => b.Kind == "reporthead").Cards[0];
            ScoreBoard(body, head);

            // The sections that have something, and the one shown (a section that went away falls back to the first).
            var groups = page.Blocks.Where(b => b.Group != null).Select(b => b.Group!).Distinct().ToList();
            var sections = ReportSections.Where(x => groups.Contains(x.Id)).ToList();
            var canEdit = groups.Contains("edit");
            var current = _sections.GetValueOrDefault(open) ?? "";
            if (!(current == "edit" && canEdit) && !sections.Any(x => x.Id == current)) current = sections.Count > 0 ? sections[0].Id : "";

            var bar = GameUi.El();
            GameUi.Row(bar); GameUi.Center(bar); GameUi.SpaceBetween(bar);
            GameUi.Enum(bar, "flexWrap", "Wrap", 1);
            GameUi.Px(bar, "marginTop", 10);
            var chips = GameUi.El();
            GameUi.Row(chips); GameUi.Center(chips);
            GameUi.Enum(chips, "flexWrap", "Wrap", 1);
            object Chip(string label, bool active, bool quiet, Action pick)
            {
                var chip = Clickable(() => Go(pick));
                GameUi.Pad(chip, 5, 12);
                GameUi.Radius(chip, 8);
                GameUi.Px(chip, "marginRight", 6); GameUi.Px(chip, "marginTop", 2); GameUi.Px(chip, "marginBottom", 2);
                GameUi.Border(chip, 1, active ? PlumAccent : PlumLine);
                if (active) GameUi.Bg(chip, PlumAccent, 0.22f); else if (!quiet) GameUi.Bg(chip, PlumCard);
                GameUi.Add(chip, Text(label, 12, active ? Tones.Ink : Tones.Muted, active, "sitext label-sm content-no-wrap"));
                return chip;
            }
            foreach (var (id, label) in sections) GameUi.Add(chips, Chip(label, id == current, false, () => _sections[open] = id));
            GameUi.Add(bar, chips);
            if (canEdit)
            {
                var back = sections.Count > 0 ? sections[0].Id : "";
                var edit = Chip(current == "edit" ? "Close edit" : "Edit match…", current == "edit", true, () => _sections[open] = current == "edit" ? back : "edit");
                GameUi.Px(edit, "marginRight", 0);
                GameUi.Add(bar, edit);
            }
            GameUi.Add(body, bar);

            var shown = page.Blocks.Where(b => b.Group == current).ToList();
            if (current != "overview") { foreach (var b in shown) DrawBlock(body, b); return; }

            // Overview: the moments and the team stats as two cards in a wrapping row.
            var pair = GameUi.El();
            GameUi.Row(pair);
            GameUi.Enum(pair, "flexWrap", "Wrap", 1);
            GameUi.Enum(pair, "alignItems", "Align", 1); // FlexStart
            GameUi.Px(pair, "marginLeft", -5); GameUi.Px(pair, "marginRight", -5);
            var cards = 0;
            foreach (var b in shown.Where(b => b.Kind != "reportstrip"))
            {
                var card = PlumCardEl();
                GameUi.Px(card, "flexBasis", 380);
                GameUi.Grow(card, 1); GameUi.Shrink(card, 1);
                GameUi.Px(card, "marginLeft", 5); GameUi.Px(card, "marginRight", 5); GameUi.Px(card, "marginTop", 10);
                GameUi.Pad(card, 12, 16);
                GameUi.Add(card, Text(b.Title, 16, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                if (b.Kind == "teamstats")
                {
                    TeamNumbers(card, b.Cards[0]);
                }
                else
                {
                    var title = b.Title; b.Title = "";
                    try { DrawBlock(card, b); } finally { b.Title = title; }
                }
                GameUi.Add(pair, card);
                cards++;
            }
            if (cards > 0) GameUi.Add(body, pair);

            foreach (var b in shown.Where(b => b.Kind == "reportstrip"))
            {
                var c = b.Cards[0];
                var strip = PlumCardEl();
                GameUi.Row(strip); GameUi.Center(strip); GameUi.SpaceBetween(strip);
                GameUi.Enum(strip, "flexWrap", "Wrap", 1);
                GameUi.Px(strip, "marginTop", 10);
                GameUi.Pad(strip, 8, 16);
                if (c.Star is { } star)
                {
                    Opener(star.Open, out var openStar);
                    var who = openStar != null ? Clickable(openStar) : GameUi.El();
                    GameUi.Row(who); GameUi.Center(who);
                    GameUi.Px(who, "marginRight", 16); GameUi.Px(who, "marginTop", 2); GameUi.Px(who, "marginBottom", 2);
                    var label = Text((c.StarLabel ?? "").ToUpperInvariant(), 10, Tones.Gold, true, "sitext label-sm content-no-wrap");
                    GameUi.Px(label, "marginRight", 8);
                    GameUi.Add(who, label);
                    if (star.Open != null && Data.Visual(star.Open).Face is { } face && GameUi.Image(face, 26) is { } img)
                    {
                        GameUi.Radius(img, 13); GameUi.Px(img, "marginRight", 6);
                        GameUi.Add(who, img);
                    }
                    GameUi.Add(who, Text(star.Name, 13, Tones.Ink, true, "sitext label-md content-no-wrap"));
                    if (star.Detail != null)
                    {
                        var rating = Text(star.Detail, 13, Tones.Gold, true, "sitext label-md content-no-wrap");
                        GameUi.Px(rating, "marginLeft", 8);
                        GameUi.Add(who, rating);
                    }
                    GameUi.Add(strip, who);
                }
                if (c.Meta.Count > 0)
                {
                    var facts = Text(string.Join(" · ", c.Meta), 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(facts);
                    GameUi.Shrink(facts, 1);
                    GameUi.Add(strip, facts);
                }
                GameUi.Add(body, strip);
            }
        }

        // ── Matches → All matches ────────────────────────────────────────

        /// <summary>A filter's button: what is shown now and a click that opens its options under the row.</summary>
        private static object FilterButton(string label, string key, bool set)
        {
            var isOpen = _picker == key;
            var box = Clickable(() => Go(() => _picker = isOpen ? null : key));
            GameUi.Row(box); GameUi.Center(box);
            GameUi.Pad(box, 5, 12);
            GameUi.Radius(box, 8);
            GameUi.Px(box, "marginLeft", 8);
            GameUi.Px(box, "marginTop", 2); GameUi.Px(box, "marginBottom", 2);
            GameUi.Px(box, "maxWidth", 260);
            GameUi.Shrink(box, 1);
            GameUi.Enum(box, "overflow", "Overflow", 1);
            GameUi.Bg(box, PlumCard);
            GameUi.Border(box, 1, isOpen || set ? PlumAccent : PlumLine);
            GameUi.Add(box, Text(label, 12, Tones.Ink, true, "sitext label-sm content-no-wrap"));
            var hint = Text(isOpen ? "Hide" : "Change", 11, isOpen ? PlumAccent : Tones.Muted, false, "sitext label-sm content-no-wrap");
            GameUi.Px(hint, "marginLeft", 10);
            GameUi.Shrink(hint, 0);
            GameUi.Add(box, hint);
            return box;
        }

        /// <summary>
        /// The season's matches as one compact plum table: date, opponent (crest, else its colour dot),
        /// competition, venue, the score in its own column and a W / D / L chip with how a level match
        /// was settled beside it. Competition and venue sit in a wrapping group, so when it's narrow
        /// they drop under the opponent while the score, the result and the row's arrow keep their place.
        /// </summary>
        // ── Squad → Players: the season's table beside who is out and who hasn't played ──

        private static string Initials(string name)
        {
            var words = name.Split(new[] { ' ', '.', '-' }, StringSplitOptions.RemoveEmptyEntries).Where(w => char.IsLetter(w[0])).ToArray();
            if (words.Length == 0) return "?";
            var s = words.Length == 1 ? words[0].Substring(0, Math.Min(2, words[0].Length)) : $"{words[0][0]}{words[words.Length - 1][0]}";
            return s.ToUpperInvariant();
        }

        /// <summary>A player's picture when the PC has one, else his initials in a ring.</summary>
        private static object Avatar(string? open, string name, float size) => FaceOr(Data.Visual(open).Face, name, size);

        private static object FaceOr(string? file, string name, float size)
        {
            if (file != null && GameUi.Image(file, size) is { } face) { GameUi.Shrink(face, 0); return face; }
            var ring = GameUi.El();
            GameUi.Row(ring); GameUi.Center(ring);
            GameUi.Enum(ring, "justifyContent", "Justify", 1); // Center
            GameUi.Px(ring, "width", size); GameUi.Px(ring, "height", size);
            GameUi.Radius(ring, size / 2);
            GameUi.Bg(ring, PlumAccent, 0.14f);
            GameUi.Border(ring, 1, PlumLine);
            GameUi.Shrink(ring, 0);
            GameUi.Add(ring, Text(Initials(name), size * 0.36f, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            return ring;
        }

        /// <summary>What stands before a player's name in the cards: his picture (his initials when the PC has none), then his flag when his nation is known.</summary>
        private static object PlayerMark(string? open, string name, string? nation, float size)
        {
            var mark = GameUi.El();
            GameUi.Row(mark); GameUi.Center(mark);
            GameUi.Shrink(mark, 0);
            var face = Avatar(open, name, size);
            GameUi.Px(face, "marginRight", 8);
            GameUi.Add(mark, face);
            if (FlagEl(nation, 12) is { } flag) GameUi.Add(mark, flag);
            return mark;
        }

        /// <summary>What stands before a club's name in the cards: its crest, else a dot of its colour.</summary>
        private static object? ClubMark(string club, float size)
        {
            var visual = Data.Visual(null, club);
            var mark = Badge(visual, size) ?? Dot(visual.Color);
            if (mark != null) GameUi.Shrink(mark, 0);
            return mark;
        }

        /// <summary>
        /// Names in one line, each beside its own picture (players: with the flag; clubs: the crest, else the
        /// club's colour) — a name keeps its picture when the line wraps. between: the word between two of them.
        /// scope: "player:" (the save on screen) or "allplayer:" (across saves) — where a player's picture is looked up.
        /// </summary>
        private static object NamedRow(List<Named> names, bool players, float size, float font, uint colour, bool bold, string? between = null, string scope = "player:")
        {
            var row = GameUi.El();
            GameUi.Row(row); GameUi.Center(row);
            GameUi.Enum(row, "flexWrap", "Wrap", 1);
            for (var n = 0; n < names.Count; n++)
            {
                var who = names[n];
                if (n > 0 && between != null)
                {
                    var word = Text(between, font, Tones.Muted, false, "sitext label-md content-no-wrap");
                    GameUi.Px(word, "marginRight", 8);
                    GameUi.Add(row, word);
                }
                var one = GameUi.El();
                GameUi.Row(one); GameUi.Center(one);
                GameUi.Shrink(one, 1);
                GameUi.Px(one, "minWidth", 0); GameUi.Px(one, "marginRight", 8);
                GameUi.Px(one, "marginTop", 1); GameUi.Px(one, "marginBottom", 1);
                if (players) GameUi.Add(one, PlayerMark(who.NotOurs ? null : scope + who.Name, who.Name, who.Flag, size));
                else
                {
                    if (ClubMark(who.Name, size) is { } crest) { GameUi.Px(crest, "marginRight", 6); GameUi.Add(one, crest); }
                }
                var name = Text(who.Text, font, colour, bold, "sitext label-md");
                GameUi.Wrap(name);
                GameUi.Shrink(name, 1);
                GameUi.Add(one, name);
                GameUi.Add(row, one);
            }
            return row;
        }

        /// <summary>A roster card's head: its name on the left, where its rows come from on the right (wrapping under).</summary>
        /// <remarks>flag: a nation's, before the name. state: why the card has no rows (Block.State) — a mark at the right end.</remarks>
        private static object CardHead(string title, string? source, bool wrap = false, string? flag = null, string? state = null)
        {
            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Enum(head, "flexWrap", "Wrap", 1);
            GameUi.Pad(head, 10, 14);
            GameUi.BorderBottom(head, 1, PlumLine);
            var name = Text(title, 16, Tones.Ink, true, wrap ? "sitext thematic-md" : "sitext thematic-md content-no-wrap");
            GameUi.Px(name, "marginRight", 12);
            if (wrap) { GameUi.Wrap(name); GameUi.Shrink(name, 1); }
            if (FlagEl(flag, 14) is { } country)
            {
                var named = GameUi.El();
                GameUi.Row(named); GameUi.Center(named);
                GameUi.Shrink(named, 1);
                GameUi.Add(named, country);
                GameUi.Add(named, name);
                GameUi.Add(head, named);
            }
            else GameUi.Add(head, name);
            object? from = null;
            if (!string.IsNullOrEmpty(source))
            {
                from = Text(source!, 11, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(from);
                GameUi.Shrink(from, 1);
            }
            if (state == null) { if (from != null) GameUi.Add(head, from); return head; }
            var end = GameUi.El();
            GameUi.Row(end); GameUi.Center(end);
            GameUi.Shrink(end, 1);
            if (from != null) { GameUi.Px(from, "marginRight", 8); GameUi.Add(end, from); }
            GameUi.Add(end, StateMark(state));
            GameUi.Add(head, end);
            return head;
        }

        /// <summary>A state's cause in one word. Four causes, four words: nothing yet, nothing that fits, waiting on the app, a failed read or write.</summary>
        private static object StateMark(string state) => state switch
        {
            "filter" => Mark("No match", PlumAccent),
            "waiting" => Mark("Waiting", Tones.Of("gold")),
            "failed" => Mark("Failed", Tones.Of("neg")),
            _ => Mark("Empty", Tones.Muted),
        };

        /// <summary>A note's words in its card: the cause, what fills it on a line of its own, then the one action that settles it — under the words.</summary>
        private static void StateBody(object card, Block b, float font = 13)
        {
            var words = GameUi.El();
            GameUi.Pad(words, font < 13 ? 12 : 16, 14);
            var note = Text(b.Note, font, Tones.Muted, false, font < 13 ? "sitext label-sm" : "sitext label-md");
            GameUi.Wrap(note);
            GameUi.Add(words, note);
            if (b.Fill.Length > 0)
            {
                var fill = Text(b.Fill, font, Tones.Muted, false, font < 13 ? "sitext label-sm" : "sitext label-md");
                GameUi.Wrap(fill);
                GameUi.Px(fill, "marginTop", 6);
                GameUi.Add(words, fill);
            }
            if (b.Actions.Count > 0)
            {
                var buttons = GameUi.El();
                GameUi.Row(buttons); GameUi.Center(buttons);
                GameUi.Enum(buttons, "flexWrap", "Wrap", 1);
                GameUi.Px(buttons, "marginLeft", -6); GameUi.Px(buttons, "marginTop", 12);
                foreach (var a in b.Actions) GameUi.Add(buttons, ActionButtonEl(a));
                GameUi.Add(words, buttons);
            }
            GameUi.Add(card, words);
        }

        /// <summary>A small mark beside a name ("now playing", "closed").</summary>
        private static object Mark(string text, uint colour)
        {
            var mark = GameUi.El();
            GameUi.Pad(mark, 1, 7);
            GameUi.Radius(mark, 7);
            GameUi.Border(mark, 1, colour);
            GameUi.Shrink(mark, 0);
            GameUi.Add(mark, Text(text, 10, colour, true, "sitext label-sm content-no-wrap"));
            return mark;
        }

        private static object Chevron() => Text("›", 16, PlumAccent, true, "sitext label-md content-no-wrap");

        private static void Roster(object body, TrackerPage page)
        {
            var roster = page.Blocks.First(b => b.Slot == "roster");
            var injured = page.Blocks.FirstOrDefault(b => b.Slot == "injured");
            var idle = page.Blocks.FirstOrDefault(b => b.Slot == "idle");
            // Coming back from a player: only to the roster he was opened from (same save, season, section).
            if (_restore != null && !ListReturn.Applies(_restore, _shownSave, _season, _tab, _shownView, null, null)) { _restore = null; _returned = null; }
            var keys = new[] { roster, injured, idle }.Where(b => b != null).SelectMany(b => b!.Rows.Select(r => RosterKey(b, r.Open)).Concat(b.Lines.Select(l => RosterKey(b, l.Open))));
            if (_returned != null && !keys.Contains(_returned)) _returned = null;

            // The page's name; which season the table is of, said once on the right.
            var top = GameUi.El();
            GameUi.Row(top); GameUi.SpaceBetween(top);
            GameUi.Enum(top, "alignItems", "Align", 3); // FlexEnd
            GameUi.Enum(top, "flexWrap", "Wrap", 1);
            GameUi.Px(top, "marginTop", 4);
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            GameUi.Px(titles, "marginBottom", 4);
            GameUi.Add(titles, Text("SQUAD / SEASON", 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            GameUi.Add(titles, Text("Squad", 20, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
            var lede = Text("Players used in the season's recorded matches. Injuries are the save's, as FM's Medical Centre last showed them.", 12, Tones.Muted, false, "sitext label-sm");
            GameUi.Wrap(lede);
            GameUi.Add(titles, lede);
            GameUi.Add(top, titles);
            var scope = GameUi.El();
            GameUi.Pad(scope, 4, 10);
            GameUi.Radius(scope, 8);
            GameUi.Border(scope, 1, PlumLine);
            GameUi.Bg(scope, PlumCard);
            GameUi.Px(scope, "marginBottom", 4);
            GameUi.Shrink(scope, 0);
            GameUi.Add(scope, Text(page.Season != null ? "Season " + page.Season : "Selected season", 11, Tones.Ink, false, "sitext label-sm content-no-wrap"));
            GameUi.Add(top, scope);
            GameUi.Add(body, top);

            // Wide: the table with the availability cards to its right. Narrow: the cards wrap ABOVE the
            // table (wrap-reverse — the cross axis is flipped, so FlexEnd is the top of a shared line).
            const float Gap = 14;
            var cols = GameUi.El();
            GameUi.Row(cols);
            GameUi.Enum(cols, "flexWrap", "Wrap", 2);
            GameUi.Enum(cols, "alignItems", "Align", 3);
            GameUi.Px(cols, "marginRight", -Gap);

            // In a column of its own, as Columns does: a wrapping row can drop the top margin of what sits right in it.
            var column = GameUi.El();
            GameUi.Px(column, "flexBasis", 500);
            GameUi.Grow(column, 3); GameUi.Shrink(column, 1);
            GameUi.Px(column, "minWidth", 0);
            GameUi.Px(column, "marginRight", Gap);
            var main = PlumCardEl();
            GameUi.Px(main, "marginTop", 10);
            GameUi.Enum(main, "overflow", "Overflow", 1);
            GameUi.Add(column, main);
            if (roster.Kind == "table") RosterTable(main, roster);
            else
            {
                // Nobody has a recorded appearance: say so; the squad cards beside it stay.
                GameUi.Add(main, CardHead("Players used", page.Season != null ? "Season " + page.Season : null, false, null, roster.State));
                StateBody(main, roster);
            }
            GameUi.Add(cols, column);

            var rail = GameUi.El();
            GameUi.Px(rail, "flexBasis", 290);
            GameUi.Grow(rail, 1); GameUi.Shrink(rail, 1);
            GameUi.Px(rail, "minWidth", 0);
            GameUi.Px(rail, "marginRight", Gap);
            if (injured != null) GameUi.Add(rail, RailCard(injured, true));
            if (idle != null) GameUi.Add(rail, RailCard(idle, false));
            if (injured != null || idle != null) GameUi.Add(cols, rail);
            GameUi.Add(body, cols);
        }

        private static string RosterKey(Block b, string? open) => b.Slot + "|" + open;

        /// <summary>
        /// A roster row that opens a player: the click remembers the roster (save, season, section), the
        /// row and where it stands — the Matches list's return, with the row's key as the anchor — so Back
        /// from his page (and from a report opened there) shows the same place. Marked on the return.
        /// </summary>
        private static object RosterRow(Block b, string? open)
        {
            if (open == null || !open.StartsWith("player:", StringComparison.Ordinal))
            {
                Opener(open, out var plain);
                return plain != null ? Clickable(plain) : GameUi.El();
            }
            var key = RosterKey(b, open);
            object? rowEl = null;
            var row = Clickable(() =>
            {
                var origin = new ListOrigin
                {
                    SaveKey = _shownSave, Season = _season, Tab = _tab, View = _shownView, MatchId = key,
                    Scroll = _scroll != null ? GameUi.ScrollY(_scroll) : 0,
                };
                origin.Offset = _scroll != null && rowEl != null ? GameUi.Top(rowEl) - GameUi.Top(_scroll) : float.NaN;
                Go(() => { _opened.Add(open); _origin = origin; });
            });
            rowEl = row;
            _listRows[key] = row;
            if (key == _returned) { GameUi.Bg(row, PlumAccent, 0.14f); GameUi.BorderLeft(row, 3, PlumAccent); }
            return row;
        }

        /// <summary>The season's players: name (picture or initials) that gives way, numbers that keep their width.</summary>
        private static void RosterTable(object card, Block b)
        {
            GameUi.Add(card, CardHead("Players used", $"{b.Rows.Count} shown · {b.Source}"));
            const float ArrowW = 18, NameMin = 150;
            // A window too narrow for every column: Min goes first (the name keeps its width). The card is
            // the body's full width when the cards have wrapped above it, else its share beside them.
            var inner = _panelWidth - 44;
            var cardW = inner + 14 >= 500 + 290 + 28 ? 500 + (inner + 14 - 818) * 0.75f : inner;
            var needed = NameMin + 8 + b.Columns.Sum(c => c.Width) + ArrowW + 30;
            var dropped = needed > cardW ? b.Columns.FindIndex(c => c.Title == "Min") : -1;
            object Line_(object row, Func<int, object> cell, object arrow)
            {
                GameUi.Row(row); GameUi.Center(row);
                for (var i = 0; i < b.Columns.Count; i++)
                {
                    if (i == dropped) continue;
                    var c = b.Columns[i];
                    var el = GameUi.El();
                    GameUi.Row(el); GameUi.Center(el);
                    if (c.Width > 0) { GameUi.Px(el, "width", c.Width); GameUi.Shrink(el, 0); GameUi.Enum(el, "justifyContent", "Justify", 2); }
                    // The name takes what is left but never less than a readable width: past that the
                    // last columns run off the card's edge (clipped) rather than squeeze the name away.
                    else { GameUi.Grow(el, 1); GameUi.Shrink(el, 1); GameUi.Px(el, "flexBasis", NameMin); GameUi.Px(el, "minWidth", NameMin); GameUi.Px(el, "marginRight", 8); }
                    GameUi.Add(el, cell(i));
                    GameUi.Add(row, el);
                }
                var a = GameUi.El();
                GameUi.Row(a); GameUi.Center(a);
                GameUi.Enum(a, "justifyContent", "Justify", 2);
                GameUi.Px(a, "width", ArrowW); GameUi.Shrink(a, 0);
                GameUi.Add(a, arrow);
                GameUi.Add(row, a);
                return row;
            }
            var header = GameUi.El();
            GameUi.Pad(header, 8, 14);
            GameUi.BorderBottom(header, 1, PlumLine);
            Line_(header, i => Text(b.Columns[i].Title.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"), GameUi.El());
            GameUi.Add(card, header);
            for (var n = 0; n < b.Rows.Count; n++)
            {
                var r = b.Rows[n];
                var click = r.Open;
                var row = RosterRow(b, r.Open);
                GameUi.Pad(row, 7, 14);
                if (n < b.Rows.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                Line_(row, i =>
                {
                    var text = i < r.Cells.Count ? r.Cells[i] : "";
                    var tone = i < r.Tones.Count ? r.Tones[i] : null;
                    if (b.Columns[i].Width > 0)
                        return Text(text, 13, tone != null ? Tones.Of(tone) : Tones.Ink, tone is "pos" or "gold", "sitext label-md content-no-wrap");
                    var who = GameUi.El();
                    GameUi.Row(who); GameUi.Center(who);
                    GameUi.Shrink(who, 1);
                    var avatar = Avatar(r.Open, text, 24);
                    GameUi.Px(avatar, "marginRight", 10);
                    GameUi.Add(who, avatar);
                    if (FlagEl(r.Flag, 12) is { } flag) GameUi.Add(who, flag);
                    var name = Text(text, 14, Tones.Ink, true, "sitext label-md");
                    GameUi.Wrap(name);
                    GameUi.Shrink(name, 1);
                    GameUi.Add(who, name);
                    return who;
                }, click != null ? Chevron() : GameUi.El());
                GameUi.Add(card, row);
            }
        }

        /// <summary>Out injured / Not played yet: a card of its own, labelled with where its rows come from.</summary>
        private static object RailCard(Block b, bool injury)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, b.Source, false, null, b.State));
            if (b.Kind == "note") { StateBody(card, b, 12); return card; }
            for (var n = 0; n < b.Lines.Count; n++)
            {
                var l = b.Lines[n];
                var click = l.Open;
                var row = RosterRow(b, l.Open);
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, 8, 14);
                if (n < b.Lines.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                // His picture and flag before his name, as everywhere a player is named.
                if (click?.StartsWith("player:", StringComparison.Ordinal) == true) GameUi.Add(row, PlayerMark(click, click.Substring(7), l.Flag, 24));
                var left = GameUi.El();
                GameUi.Grow(left, 1); GameUi.Shrink(left, 1);
                GameUi.Px(left, "flexBasis", 0);
                var name = Text(l.Text, 13, Tones.Ink, true, "sitext label-md");
                GameUi.Wrap(name);
                GameUi.Add(left, name);
                // An injury's line is what it is; a squad player's, his positions.
                var under = injury ? l.Sub : l.Value;
                if (!string.IsNullOrEmpty(under))
                {
                    var sub = Text(under!, 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(sub);
                    GameUi.Add(left, sub);
                }
                GameUi.Add(row, left);
                if (injury && !string.IsNullOrEmpty(l.Value))
                {
                    var chip = GameUi.El();
                    GameUi.Pad(chip, 3, 8);
                    GameUi.Radius(chip, 6);
                    GameUi.Border(chip, 1, Tones.Of("gold"));
                    GameUi.Bg(chip, Tones.Of("gold"), 0.12f);
                    GameUi.Px(chip, "marginLeft", 10);
                    GameUi.Shrink(chip, 0);
                    GameUi.Add(chip, Text(l.Value!, 11, Tones.Of("gold"), true, "sitext label-sm content-no-wrap"));
                    GameUi.Add(row, chip);
                }
                if (click != null)
                {
                    var arrow = Chevron();
                    GameUi.Px(arrow, "marginLeft", 10);
                    GameUi.Add(row, arrow);
                }
                GameUi.Add(card, row);
            }
            return card;
        }

        // ── a player's page ──────────────────────────────────────────────

        /// <summary>A section's name with a small badge beside it saying what its numbers cover or where they come from.</summary>
        private static void SectionHead(object body, string title, string? badge, float top = 14)
        {
            var row = GameUi.El();
            GameUi.Row(row); GameUi.Center(row);
            GameUi.Enum(row, "flexWrap", "Wrap", 1);
            GameUi.Px(row, "marginTop", top);
            var name = Text(title, 18, Tones.Ink, true, "sitext thematic-md content-no-wrap");
            GameUi.Px(name, "marginRight", 12);
            GameUi.Add(row, name);
            if (!string.IsNullOrEmpty(badge))
            {
                var chip = GameUi.El();
                GameUi.Pad(chip, 3, 10);
                GameUi.Radius(chip, 8);
                GameUi.Border(chip, 1, PlumLine);
                GameUi.Bg(chip, PlumCard);
                GameUi.Shrink(chip, 1);
                var text = Text(badge!, 11, Tones.Ink, false, "sitext label-sm");
                GameUi.Wrap(text);
                GameUi.Add(chip, text);
                GameUi.Add(row, chip);
            }
            GameUi.Add(body, row);
        }

        /// <summary>
        /// A card of lines. Facts: a label and its value (About him). Otherwise: a line's text over its
        /// sub, its value on the right in its tone, an arrow when it opens something.
        /// </summary>
        private static object LinesCard(Block b, string title, string? source, bool facts, bool wrapTitle = false, bool faces = false)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            if (title.Length > 0) GameUi.Add(card, CardHead(title, source, wrapTitle, b.Flag));
            for (var n = 0; n < b.Lines.Count; n++)
            {
                var l = b.Lines[n];
                Opener(l.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, 8, 14);
                if (n < b.Lines.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                if (l.Us) { GameUi.Bg(row, PlumUs); GameUi.BorderLeft(row, 3, PlumAccent); GameUi.Px(row, "paddingLeft", 11); }
                var tone = l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink;
                var into = row;
                // Two names and three buttons that carry them: the buttons always take their own line.
                var under = _panelWidth < 640 || l.Players != null;
                if (_data && !facts && l.Actions.Count > 0)
                {
                    // Words first, buttons after them — on a line of their own under them when the window is narrow.
                    into = GameUi.El();
                    GameUi.Row(into); GameUi.Center(into);
                    if (under)
                    {
                        GameUi.Enum(row, "flexDirection", "FlexDirection", 0); // Column
                        GameUi.Enum(row, "alignItems", "Align", 4);            // Stretch
                    }
                    else { GameUi.Px(into, "flexBasis", 0); GameUi.Px(into, "minWidth", 0); GameUi.Grow(into, 1); GameUi.Shrink(into, 1); }
                    GameUi.Add(row, into);
                }
                if (facts)
                {
                    var label = Text(l.Text, 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(label);
                    GameUi.Px(label, "width", 104); GameUi.Shrink(label, 0);
                    GameUi.Px(label, "marginRight", 10);
                    GameUi.Add(row, label);
                    var value = GameUi.El();
                    GameUi.Row(value); GameUi.Center(value);
                    GameUi.Enum(value, "justifyContent", "Justify", 2); // FlexEnd
                    GameUi.Grow(value, 1); GameUi.Shrink(value, 1);
                    GameUi.Px(value, "flexBasis", 0);
                    if (FlagEl(l.Flag, 12) is { } flag) GameUi.Add(value, flag);
                    if (l.ValueClub != null && ClubMark(l.ValueClub, 20) is { } from) { GameUi.Px(from, "marginRight", 8); GameUi.Add(value, from); }
                    var text = Text(l.Value ?? "", 13, tone, l.Tone != "muted", "sitext label-md");
                    GameUi.Wrap(text);
                    GameUi.Shrink(text, 1);
                    GameUi.Add(value, text);
                    GameUi.Add(row, value);
                }
                else
                {
                    if (faces) GameUi.Add(into, PlayerMark(l.Open, l.Text, l.Flag, 24));
                    else if (l.Player != null) GameUi.Add(into, PlayerMark(l.Player.NotOurs ? null : "player:" + l.Player.Name, l.Player.Text, l.Player.Flag, 24));
                    else if (l.Clubs?.Count == 1 && ClubMark(l.Clubs[0].Name, 24) is { } crest) { GameUi.Px(crest, "marginRight", 10); GameUi.Add(into, crest); }
                    else if (l.SubPlayers != null && FlagEl(l.Flag, 18) is { } country) GameUi.Add(into, country);
                    var left = GameUi.El();
                    GameUi.Grow(left, 1); GameUi.Shrink(left, 1);
                    GameUi.Px(left, "flexBasis", 0);
                    // A match between two named clubs: each beside its own crest.
                    var name = l.Players != null ? NamedRow(l.Players, true, 24, 13, Tones.Ink, true, "/") : l.Clubs?.Count > 1 ? NamedRow(l.Clubs, false, 20, 13, Tones.Ink, true) : Text(l.Text, 13, Tones.Ink, true, "sitext label-md");
                    if (l.Players == null && !(l.Clubs?.Count > 1)) GameUi.Wrap(name);
                    if (l.Badge != null)
                    {
                        // The mark goes under the name when both don't fit.
                        var named = GameUi.El();
                        GameUi.Row(named); GameUi.Center(named);
                        GameUi.Enum(named, "flexWrap", "Wrap", 1);
                        GameUi.Shrink(name, 1); GameUi.Px(name, "marginRight", 8);
                        GameUi.Add(named, name);
                        GameUi.Add(named, Mark(l.Badge, l.BadgeTone != null ? Tones.Of(l.BadgeTone) : Tones.Muted));
                        name = named;
                    }
                    GameUi.Add(left, name);
                    if (l.SubPlayers?.Count > 0) GameUi.Add(left, NamedRow(l.SubPlayers, true, 18, 12, Tones.Muted, false, null, "allplayer:"));
                    if (l.SubClubs?.Count > 0) GameUi.Add(left, NamedRow(l.SubClubs, false, 14, 12, Tones.Muted, false));
                    else if (!string.IsNullOrEmpty(l.Sub))
                    {
                        // A pair FM's ids or spelling settle is gold, one to look at isn't.
                        var sub = Text(l.Sub!, 12, l.Players != null && l.Tone != null ? tone : Tones.Muted, false, "sitext label-sm");
                        GameUi.Wrap(sub);
                        GameUi.Add(left, sub);
                    }
                    GameUi.Add(into, left);
                    if (l.WrapValue && !string.IsNullOrEmpty(l.Value))
                    {
                        var screens = Text(l.Value!, 12, Tones.Ink, true, "sitext label-sm");
                        GameUi.Wrap(screens);
                        if (_panelWidth < 640) { GameUi.Px(screens, "marginTop", 3); GameUi.Add(left, screens); }
                        else
                        {
                            // Half the row at most, from its right edge.
                            GameUi.Enum(screens, "unityTextAlign", "UnityEngine.TextAnchor", 5); // MiddleRight
                            GameUi.Px(screens, "flexBasis", 0); GameUi.Grow(screens, 1); GameUi.Shrink(screens, 1);
                            GameUi.Px(screens, "marginLeft", 14);
                            GameUi.Add(into, screens);
                        }
                    }
                    else if (!string.IsNullOrEmpty(l.Value))
                    {
                        var value = Text(l.Value!, 13, tone, l.Tone is "pos" or "neg" or "gold", "sitext label-md content-no-wrap");
                        GameUi.Px(value, "marginLeft", 10);
                        GameUi.Shrink(value, 0);
                        if (l.ValueClub != null && ClubMark(l.ValueClub, 20) is { } whose)
                        {
                            GameUi.Px(whose, "marginLeft", 10);
                            GameUi.Px(value, "marginLeft", 8);
                            GameUi.Add(into, whose);
                        }
                        GameUi.Add(into, value);
                    }
                }
                if (into != row)
                {
                    var buttons = GameUi.El();
                    GameUi.Row(buttons); GameUi.Center(buttons);
                    GameUi.Shrink(buttons, 0);
                    if (under) { GameUi.Px(buttons, "marginLeft", -6); GameUi.Px(buttons, "marginTop", 8); GameUi.Px(buttons, "marginBottom", 2); }
                    else GameUi.Px(buttons, "marginLeft", 4);
                    if (l.Players != null) GameUi.Enum(buttons, "flexWrap", "Wrap", 1);
                    foreach (var a in l.Actions)
                    {
                        var button = ActionButtonEl(a, l.Players != null);
                        // Two merges and a "Different" beside each other: 10 px apart, across and down; a name longer than the row wraps in its button.
                        if (l.Players != null) { GameUi.Px(button, "marginRight", 4); GameUi.Px(button, "marginBottom", 10); GameUi.Shrink(button, 1); }
                        GameUi.Add(buttons, button);
                    }
                    GameUi.Add(row, buttons);
                }
                else foreach (var a in l.Actions) { var button = ActionButtonEl(a); GameUi.Shrink(button, 0); GameUi.Add(row, button); }
                if (click != null)
                {
                    var arrow = Chevron();
                    GameUi.Px(arrow, "marginLeft", 10);
                    GameUi.Shrink(arrow, 0);
                    GameUi.Add(_panelWidth < 640 ? into : row, arrow);
                }
                GameUi.Add(card, row);
            }
            // The Stats, Records, All saves, Data and remaining views' cards carry their own caption.
            if ((b.Slot?.StartsWith("stat", StringComparison.Ordinal) == true || b.Slot?.StartsWith("record", StringComparison.Ordinal) == true || b.Slot?.StartsWith("career", StringComparison.Ordinal) == true || b.Slot?.StartsWith("data", StringComparison.Ordinal) == true || b.Slot?.StartsWith("second", StringComparison.Ordinal) == true || b.Slot?.StartsWith("open", StringComparison.Ordinal) == true) && b.Note.Length > 0)
            {
                var gap = GameUi.El();
                GameUi.Px(gap, "height", 6);
                GameUi.Add(card, gap);
                Caption(card, b.Note);
            }
            return card;
        }

        /// <summary>By season: the season's name gives way, the numbers keep their width.</summary>
        private static object SeasonsCard(Block b)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, "Each season's recorded matches · newest first"));
            object Line_(Func<int, object> cell)
            {
                var row = GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                for (var i = 0; i < b.Columns.Count; i++)
                {
                    var c = b.Columns[i];
                    var el = GameUi.El();
                    GameUi.Row(el); GameUi.Center(el);
                    if (c.Width > 0) { GameUi.Px(el, "width", c.Width); GameUi.Shrink(el, 0); GameUi.Enum(el, "justifyContent", "Justify", 2); }
                    else { GameUi.Grow(el, 1); GameUi.Shrink(el, 1); GameUi.Px(el, "flexBasis", 80); GameUi.Px(el, "minWidth", 80); }
                    GameUi.Add(el, cell(i));
                    GameUi.Add(row, el);
                }
                return row;
            }
            var header = Line_(i => Text(b.Columns[i].Title.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            GameUi.Pad(header, 8, 14);
            GameUi.BorderBottom(header, 1, PlumLine);
            GameUi.Add(card, header);
            for (var n = 0; n < b.Rows.Count; n++)
            {
                var r = b.Rows[n];
                var row = Line_(i => Text(i < r.Cells.Count ? r.Cells[i] : "", 13, Tones.Ink, i == 0, "sitext label-md content-no-wrap"));
                GameUi.Pad(row, 8, 14);
                if (n < b.Rows.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                GameUi.Add(card, row);
            }
            return card;
        }

        /// <summary>His last matches, newest first: opponent, what he did, the result's letter and score; each opens its report.</summary>
        private static object LastMatchesCard(Block b)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, b.Source ?? "Newest first · opens the match report", b.Source != null));
            for (var n = 0; n < b.Lines.Count; n++)
            {
                var l = b.Lines[n];
                Opener(l.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, 8, 14);
                if (n < b.Lines.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                if (l.Clubs?.Count == 1 && ClubMark(l.Clubs[0].Name, 24) is { } crest) { GameUi.Px(crest, "marginRight", 10); GameUi.Add(row, crest); }
                var left = GameUi.El();
                GameUi.Grow(left, 1); GameUi.Shrink(left, 1);
                GameUi.Px(left, "flexBasis", 0);
                var name = Text(l.Text, 14, Tones.Ink, true, "sitext label-md");
                GameUi.Wrap(name);
                GameUi.Add(left, name);
                if (!string.IsNullOrEmpty(l.Sub))
                {
                    var sub = Text(l.Sub!, 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(sub);
                    GameUi.Add(left, sub);
                }
                GameUi.Add(row, left);
                var result = GameUi.El();
                GameUi.Row(result); GameUi.Center(result);
                GameUi.Shrink(result, 0);
                GameUi.Px(result, "marginLeft", 10);
                GameUi.Add(result, WdlChip(l.Tone == "pos" ? 'W' : l.Tone == "neg" ? 'L' : 'D', 22));
                GameUi.Add(result, Text(l.Value ?? "", 14, Tones.Ink, true, "sitext label-md content-no-wrap"));
                GameUi.Add(row, result);
                if (click != null)
                {
                    var arrow = Chevron();
                    GameUi.Px(arrow, "marginLeft", 10);
                    GameUi.Shrink(arrow, 0);
                    GameUi.Add(row, arrow);
                }
                GameUi.Add(card, row);
            }
            return card;
        }

        /// <summary>
        /// A player's page: his numbers over the whole save, By season and Last matches with About him
        /// beside them (wide) or under the numbers (narrow), then the detail sections — each saying
        /// which FM screen it came from — and the edit form.
        /// </summary>
        private static void Profile(object body, TrackerPage page)
        {
            Block? At(string slot) => page.Blocks.FirstOrDefault(b => b.Slot == slot);
            var tiles = At("performance"); var none = At("nomatches"); var about = At("about");
            var seasons = At("seasons"); var last = At("last");
            var stats = page.Blocks.Where(b => b.Slot == "stats").ToList();
            var transfers = At("transfers"); var injuries = At("injuries"); var edit = At("edit");
            const float Gap = 14;

            SectionHead(body, "Performance", tiles?.Source ?? "Whole save · recorded matches", 4);
            if (tiles != null)
            {
                var strip = GameUi.El();
                GameUi.Row(strip);
                GameUi.Enum(strip, "flexWrap", "Wrap", 1);
                GameUi.Px(strip, "marginRight", -10);
                foreach (var t in tiles.Tiles)
                {
                    var tile = PlumCardEl();
                    GameUi.Pad(tile, 10, 14);
                    GameUi.Px(tile, "flexBasis", 120);
                    GameUi.Grow(tile, 1); GameUi.Shrink(tile, 1);
                    GameUi.Px(tile, "marginRight", 10); GameUi.Px(tile, "marginTop", 10);
                    GameUi.Add(tile, Text(t.Label.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
                    GameUi.Add(tile, Text(t.Value, 24, t.Tone != null ? Tones.Of(t.Tone) : Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                    if (!string.IsNullOrEmpty(t.Sub))
                    {
                        var sub = Text(t.Sub!, 11, Tones.Muted, false, "sitext label-sm");
                        GameUi.Wrap(sub);
                        GameUi.Add(tile, sub);
                    }
                    GameUi.Add(strip, tile);
                }
                GameUi.Add(body, strip);
            }

            // Wide: By season and Last matches with About him to their right. Narrow: About him wraps
            // ABOVE them — right under the numbers (wrap-reverse, as on the roster).
            var cols = GameUi.El();
            GameUi.Row(cols);
            GameUi.Enum(cols, "flexWrap", "Wrap", 2);
            GameUi.Enum(cols, "alignItems", "Align", 3);
            GameUi.Px(cols, "marginRight", -Gap);
            var main = GameUi.El();
            GameUi.Px(main, "flexBasis", 460);
            GameUi.Grow(main, 3); GameUi.Shrink(main, 1);
            GameUi.Px(main, "minWidth", 0);
            GameUi.Px(main, "marginRight", Gap);
            if (none != null)
            {
                // No recorded match: said plainly, in place of the numbers — nothing reads as zero.
                var card = PlumCardEl();
                GameUi.Px(card, "marginTop", 10);
                GameUi.Add(card, CardHead(none.Title, "This save's recorded matches", false, null, none.State));
                StateBody(card, none);
                GameUi.Add(main, card);
            }
            if (seasons != null) GameUi.Add(main, SeasonsCard(seasons));
            if (last != null) GameUi.Add(main, LastMatchesCard(last));
            GameUi.Add(cols, main);
            if (about != null)
            {
                var rail = GameUi.El();
                GameUi.Px(rail, "flexBasis", 290);
                GameUi.Grow(rail, 1); GameUi.Shrink(rail, 1);
                GameUi.Px(rail, "minWidth", 0);
                GameUi.Px(rail, "marginRight", Gap);
                GameUi.Add(rail, LinesCard(about, about.Title, "FM profile · squad · your edits", true));
                GameUi.Add(cols, rail);
            }
            GameUi.Add(body, cols);

            if (stats.Count > 0)
            {
                SectionHead(body, "Detailed player stats", stats[0].Source, 20);
                if (!string.IsNullOrEmpty(stats[0].Note))
                {
                    var note = Text(stats[0].Note, 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(note);
                    GameUi.Px(note, "marginTop", 4);
                    GameUi.Add(body, note);
                }
                var grid = GameUi.El();
                GameUi.Row(grid);
                GameUi.Enum(grid, "flexWrap", "Wrap", 1);
                GameUi.Enum(grid, "alignItems", "Align", 1); // FlexStart
                GameUi.Px(grid, "marginRight", -Gap);
                foreach (var s in stats)
                {
                    var at = s.Title.IndexOf(" · ", StringComparison.Ordinal);
                    var card = LinesCard(s, at >= 0 ? s.Title.Substring(at + 3) : s.Title, null, false);
                    GameUi.Px(card, "flexBasis", 280);
                    GameUi.Grow(card, 1); GameUi.Shrink(card, 1);
                    GameUi.Px(card, "minWidth", 0);
                    GameUi.Px(card, "marginRight", Gap);
                    GameUi.Add(grid, card);
                }
                GameUi.Add(body, grid);
            }

            if (transfers != null || injuries != null)
            {
                SectionHead(body, "Transfers and injuries", "This save · as FM's screens were read", 20);
                var grid = GameUi.El();
                GameUi.Row(grid);
                GameUi.Enum(grid, "flexWrap", "Wrap", 1);
                GameUi.Enum(grid, "alignItems", "Align", 1);
                GameUi.Px(grid, "marginRight", -Gap);
                foreach (var b in new[] { transfers, injuries })
                {
                    if (b == null) continue;
                    var card = LinesCard(b, b.Title, b.Source, false);
                    GameUi.Px(card, "flexBasis", 320);
                    GameUi.Grow(card, 1); GameUi.Shrink(card, 1);
                    GameUi.Px(card, "minWidth", 0);
                    GameUi.Px(card, "marginRight", Gap);
                    GameUi.Add(grid, card);
                }
                GameUi.Add(body, grid);
            }

            // Whatever the page carries that this layout has no place for, and the form, as they always drew.
            foreach (var b in page.Blocks.Where(b => b.Slot is null))
                DrawBlock(body, b);
            if (edit != null) DrawBlock(body, edit);
        }

        // ── An opened club, manager, stadium, save, and a match of the save file ──

        /// <summary>
        /// The pages opened from a row, as the player's page and the match report are: a score board (a match), each record under its
        /// own name and scope, then the lists as cards — the side ones beside the main one, under it when the window is narrow.
        /// </summary>
        private static void OpenedPage(object body, TrackerPage page)
        {
            object Card(Block b)
            {
                if (b.Kind == "note") return MissingCard(b);
                if (b.Kind == "table") return TableCard(b, _panelWidth - 44);
                if (b.Kind is "teamstats" or "edit")
                {
                    var card = PlumCardEl();
                    GameUi.Px(card, "marginTop", 10);
                    GameUi.Add(card, CardHead(b.Title, b.Source, true));
                    if (b.Kind == "edit") { EditForm(card, b); return card; }
                    var inner = GameUi.El();
                    GameUi.Pad(inner, 6, 14);
                    GameUi.Px(inner, "paddingBottom", 12);
                    TeamNumbers(inner, b.Cards[0]);
                    GameUi.Add(card, inner);
                    return card;
                }
                return b.Lines.Count > 0 && b.Lines.All(l => l.Open?.StartsWith("match:", StringComparison.Ordinal) == true) ? LastMatchesCard(b) : LinesCard(b, b.Title, b.Source, b.Slot == "openabout", true);
            }
            List<object> At(params string[] slots) => page.Blocks.Where(b => slots.Contains(b.Slot)).Select(Card).ToList();
            foreach (var b in page.Blocks.Where(b => b.Slot == "openboard")) ScoreBoard(body, b.Cards[0]);
            foreach (var card in At("opennote")) GameUi.Add(body, card);
            var top = 4f;
            foreach (var b in page.Blocks.Where(b => b.Slot == "opentiles"))
            {
                SectionHead(body, b.Title, b.Source, top);
                TileStrip(body, b);
                top = 18;
            }
            Columns(body, At("openmain"), At("openside", "openabout"));
            foreach (var card in At("openwide")) GameUi.Add(body, card);
            foreach (var b in page.Blocks.Where(b => b.Slot == null)) DrawBlock(body, b);
        }

        // ── Tables: League / Cup groups / Europe / Knockouts ────────────

        /// <summary>
        /// A tab's page head: a small eyebrow, the tab's name, one line saying where the numbers come
        /// from, and on the right a pill with the scope shown (the selected season).
        /// </summary>
        private static void PageHead(object body, string eyebrow, string title, string lede, string scope)
        {
            var top = GameUi.El();
            GameUi.Row(top); GameUi.SpaceBetween(top);
            GameUi.Enum(top, "alignItems", "Align", 3); // FlexEnd
            GameUi.Enum(top, "flexWrap", "Wrap", 1);
            GameUi.Px(top, "marginTop", 4);
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            GameUi.Px(titles, "marginBottom", 4);
            GameUi.Add(titles, Text(eyebrow, 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
            GameUi.Add(titles, Text(title, 20, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
            var text = Text(lede, 12, Tones.Muted, false, "sitext label-sm");
            GameUi.Wrap(text);
            GameUi.Add(titles, text);
            GameUi.Add(top, titles);
            var pill = GameUi.El();
            GameUi.Pad(pill, 4, 10);
            GameUi.Radius(pill, 8);
            GameUi.Border(pill, 1, PlumLine);
            GameUi.Bg(pill, PlumCard);
            GameUi.Px(pill, "marginBottom", 4);
            GameUi.Shrink(pill, 0);
            GameUi.Add(pill, Text(scope, 11, Tones.Ink, false, "sitext label-sm content-no-wrap"));
            GameUi.Add(top, pill);
            GameUi.Add(body, top);
        }

        /// <summary>A table as a card: the competition and what was read of it, then the table as it is everywhere.</summary>
        private static object TableCard(Block b, float width = 0)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, b.Source, width > 0));
            TableRows(card, b, true, width);
            return card;
        }

        /// <summary>Nothing to draw: a card naming what would stand here, why it doesn't and what fills it — never an empty grid.</summary>
        private static object MissingCard(Block b)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            // An empty card's "not read" is the mark's own word.
            if (b.Title.Length > 0) GameUi.Add(card, CardHead(b.Title, b.State == null ? b.Source ?? "not read" : b.Source is "not read" ? null : b.Source, true, b.Flag, b.State));
            StateBody(card, b);
            return card;
        }

        /// <summary>
        /// A card of bars: a label, how full, the value (our place at each read of the league table — gold
        /// while first —, the goals by band, the common scores). A bar with no tone takes <paramref name="fill"/>.
        /// names: the labels are players — beside his picture and flag each wraps in the room it has, and a row opens its player
        /// (All saves: a save beside its club's crest, a country beside its flag).
        /// </summary>
        private static object BarsCard(Block b, uint fill, bool names = false)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Add(card, CardHead(b.Title, b.Source, true));
            var list = GameUi.El();
            GameUi.Pad(list, 8, 14);
            foreach (var bar in b.Bars)
            {
                Opener(names ? bar.Open : null, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Px(row, "marginTop", 3); GameUi.Px(row, "marginBottom", 3);
                object label;
                if (names)
                {
                    if (bar.Players?.Count > 0) label = NamedRow(bar.Players, true, 20, 13, Tones.Ink, false);
                    else
                    {
                        label = GameUi.El();
                        GameUi.Row(label); GameUi.Center(label);
                        if (bar.Club != null) { if (ClubMark(bar.Club, 20) is { } crest) { GameUi.Px(crest, "marginRight", 8); GameUi.Add(label, crest); } }
                        else if (bar.Open == null && bar.Flag != null || bar.Open?.StartsWith("nation:", StringComparison.Ordinal) == true) { if (FlagEl(bar.Flag, 14) is { } country) GameUi.Add(label, country); }
                        else GameUi.Add(label, PlayerMark(bar.Open, bar.Label, bar.Flag, 20));
                        var name = Text(bar.Label, 13, Tones.Ink, false, "sitext label-md");
                        GameUi.Wrap(name);
                        GameUi.Shrink(name, 1);
                        GameUi.Add(label, name);
                    }
                    GameUi.Grow(label, 2.4f); GameUi.Shrink(label, 1);
                    GameUi.Px(label, "flexBasis", 0); GameUi.Px(label, "minWidth", 0); GameUi.Px(label, "marginRight", 10);
                }
                else
                {
                    label = Text(bar.Label, 13, Tones.Ink, false, "sitext label-md content-no-wrap");
                    GameUi.Px(label, "width", 112); GameUi.Shrink(label, 0);
                }
                GameUi.Add(row, label);
                var track = GameUi.El();
                GameUi.Row(track);
                GameUi.Grow(track, 1); GameUi.Shrink(track, 1);
                GameUi.Px(track, "flexBasis", names ? 0 : 40);
                GameUi.Px(track, "height", 8);
                GameUi.Radius(track, 4);
                GameUi.Bg(track, Plum);
                var fraction = (float)Math.Max(0, Math.Min(1, bar.Fraction));
                if (fraction > 0)
                {
                    var full = GameUi.El();
                    GameUi.Grow(full, fraction);
                    GameUi.Radius(full, 4);
                    GameUi.Bg(full, bar.Tone != null ? Tones.Of(bar.Tone) : fill, 0.85f);
                    GameUi.Add(track, full);
                }
                if (fraction < 1)
                {
                    var rest = GameUi.El();
                    GameUi.Grow(rest, 1 - fraction);
                    GameUi.Add(track, rest);
                }
                GameUi.Add(row, track);
                var value = Text(bar.Value, 13, bar.Tone != null ? Tones.Of(bar.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap");
                GameUi.Px(value, "marginLeft", 12);
                // Short values share a width, so the bars end on one line.
                GameUi.Px(value, "minWidth", Math.Max(names ? 58 : 48, b.Bars.Max(x => x.Value.Length) * 6.6f));
                GameUi.Enum(value, "unityTextAlign", "UnityEngine.TextAnchor", 5); // MiddleRight
                GameUi.Shrink(value, 0);
                GameUi.Add(row, value);
                GameUi.Add(list, row);
            }
            GameUi.Add(card, list);
            Caption(card, b.Note);
            return card;
        }

        /// <summary>A card's own caption under its rows — nothing when it has none.</summary>
        private static void Caption(object card, string note)
        {
            if (note.Length == 0) return;
            var text = Text(note, 11, Tones.Muted, false, "sitext label-sm");
            GameUi.Wrap(text);
            GameUi.Px(text, "marginLeft", 14); GameUi.Px(text, "marginRight", 14);
            GameUi.Px(text, "marginTop", 2); GameUi.Px(text, "marginBottom", 12);
            GameUi.Add(card, text);
        }

        /// <summary>A knockout competition: our cup run on the opening line, then a block per round, as the builder ordered them.</summary>
        private static object TreeCard(Block tree, IEnumerable<Block> rounds)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(tree.Title, tree.Source));
            if (tree.Note.Length > 0)
            {
                var run = Text(tree.Note, 14, Tones.Ink, true);
                GameUi.Wrap(run);
                GameUi.Px(run, "marginTop", 10);
                GameUi.Px(run, "marginLeft", 14); GameUi.Px(run, "marginRight", 14);
                GameUi.Add(card, run);
            }
            foreach (var round in rounds)
            {
                var name = Text(round.Title, 12, Tones.Muted, true, "sitext label-sm");
                GameUi.Wrap(name);
                GameUi.Px(name, "marginTop", 14); GameUi.Px(name, "marginBottom", 4);
                GameUi.Px(name, "marginLeft", 14); GameUi.Px(name, "marginRight", 14);
                GameUi.Add(card, name);
                for (var n = 0; n < round.Lines.Count; n++) GameUi.Add(card, TieRow(round.Lines[n], n < round.Lines.Count - 1));
            }
            return card;
        }

        /// <summary>
        /// One tie: both clubs, each beside its crest, over the legs and who went through, the score on the right. The names wrap;
        /// the score (aggregate, penalties) keeps its full width whatever the window's. Ours has the accent rail.
        /// </summary>
        private static object TieRow(Line l, bool divider)
        {
            Opener(l.Open, out var click);
            var row = click != null ? Clickable(click) : GameUi.El();
            GameUi.Row(row); GameUi.Center(row);
            GameUi.Pad(row, 8, 14);
            if (divider) GameUi.BorderBottom(row, 1, PlumLine);
            // The rail takes its width from the padding, so every tie's names start on one line.
            if (l.Us) { GameUi.BorderLeft(row, 3, PlumAccent); GameUi.Px(row, "paddingLeft", 11); }
            var left = GameUi.El();
            GameUi.Grow(left, 1); GameUi.Shrink(left, 1);
            GameUi.Px(left, "flexBasis", 0); GameUi.Px(left, "minWidth", 0);
            var clubs = new List<Named>(l.Clubs ?? new List<Named>());
            // A side not drawn yet.
            if (clubs.Count == 1) clubs.Add(new Named { Text = "?" });
            GameUi.Add(left, NamedRow(clubs, false, 20, 13, Tones.Ink, l.Us, "v"));
            if (!string.IsNullOrEmpty(l.Sub))
            {
                var sub = Text(l.Sub!, 12, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(sub);
                GameUi.Add(left, sub);
            }
            GameUi.Add(row, left);
            var score = Text(l.Value ?? "", 14, l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap");
            GameUi.Px(score, "marginLeft", 12);
            GameUi.Shrink(score, 0);
            GameUi.Add(row, score);
            if (click != null)
            {
                var arrow = Chevron();
                GameUi.Px(arrow, "marginLeft", 10);
                GameUi.Shrink(arrow, 0);
                GameUi.Add(row, arrow);
            }
            return row;
        }

        private static void TablesPage(object body, TrackerPage page)
        {
            PageHead(body, "TABLES / SEASON", "Tables",
                page.View == "knockouts"
                    ? "Every cup and European knockout tree of the season, round by round, as FM last showed each round."
                    : "The latest table of each competition, as FM's screen showed it or as its save gives it. Zones keep FM's colours; every card says how much of the season it covers.",
                page.Season != null ? "Season " + page.Season : "Selected season");

            object? Card(Block b) => b.Slot switch
            {
                "tablecard" => TableCard(b),
                "tablemissing" => MissingCard(b),
                "path" => BarsCard(b, Tones.Accent),
                "readlist" or "treelist" => LinesCard(b, b.Title, b.Source, false, true),
                // A tree's rounds are the blocks that follow it, up to the next one that isn't a round.
                "tree" => TreeCard(b, page.Blocks.Skip(page.Blocks.IndexOf(b) + 1).TakeWhile(x => x.Slot == "treeround")),
                _ => null,
            };
            var side = page.Blocks.Where(b => b.Slot is "path" or "readlist" or "treelist").ToList();
            var main = page.Blocks.Where(b => b.Slot is "tablecard" or "tablemissing" or "tree").ToList();
            Columns(body, main.Select(b => Card(b)!), side.Select(b => Card(b)!));
            // Anything else the builder put on the page is drawn as it always was.
            foreach (var b in page.Blocks.Where(b => b.Slot is not ("tablecard" or "tablemissing" or "path" or "readlist" or "tree" or "treeround" or "treelist"))) DrawBlock(body, b);
        }

        /// <summary>
        /// A page's cards. With side cards: the main ones on the left and the side ones beside them — below
        /// them once the window is too narrow for both. Without: two side by side where there is room.
        /// </summary>
        private static void Columns(object body, IEnumerable<object> main, IEnumerable<object> side, float basis = 440)
        {
            const float Gap = 14;
            var cols = GameUi.El();
            GameUi.Row(cols);
            GameUi.Enum(cols, "flexWrap", "Wrap", 1);
            GameUi.Enum(cols, "alignItems", "Align", 1); // FlexStart
            GameUi.Px(cols, "marginRight", -Gap);
            void Cell(object el, float basis, float grow)
            {
                GameUi.Px(el, "flexBasis", basis);
                GameUi.Grow(el, grow); GameUi.Shrink(el, 1);
                GameUi.Px(el, "minWidth", 0);
                GameUi.Px(el, "marginRight", Gap);
                GameUi.Add(cols, el);
            }
            object Column(List<object> cards)
            {
                var col = GameUi.El();
                foreach (var card in cards) GameUi.Add(col, card);
                return col;
            }
            var left = main.ToList(); var right = side.ToList();
            if (right.Count > 0)
            {
                if (left.Count > 0) Cell(Column(left), 520, 3);
                Cell(Column(right), 290, 1);
            }
            // In a column of its own: a wrapping row can drop the top margin of what sits right in it.
            else foreach (var card in left) Cell(Column(new List<object> { card }), basis, 1);
            GameUi.Add(body, cols);
        }

        // ── Stats: Match analysis / Playing style ───────────────────────

        /// <summary>Is the window too narrow for a page's two columns? (Tiles go two to a row, split bars under their label.)</summary>
        private static bool Narrow => _panelWidth < 820;

        /// <summary>The page's figures in one row of cards — two to a row on a narrow window.</summary>
        private static void TileStrip(object body, Block b)
        {
            const float Gap = 10;
            var strip = GameUi.El();
            GameUi.Row(strip);
            GameUi.Enum(strip, "flexWrap", "Wrap", 1);
            GameUi.Px(strip, "marginRight", -Gap);
            foreach (var t in b.Tiles)
            {
                var tile = PlumCardEl();
                GameUi.Pad(tile, 10, 14);
                // Narrow: a little under half the page, so two fit and a third never does.
                GameUi.Px(tile, "flexBasis", Narrow ? (_panelWidth - 44) / 2 - 30 : 150);
                GameUi.Grow(tile, 1); GameUi.Shrink(tile, 1);
                GameUi.Px(tile, "minWidth", 0);
                GameUi.Px(tile, "marginRight", Gap); GameUi.Px(tile, "marginTop", Gap);
                GameUi.Add(tile, Text(t.Value, 22, t.Tone != null ? Tones.Of(t.Tone) : Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
                GameUi.Add(tile, Text(t.Label.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap"));
                if (!string.IsNullOrEmpty(t.Sub))
                {
                    var sub = Text(t.Sub!, 11, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(sub);
                    GameUi.Add(tile, sub);
                }
                GameUi.Add(strip, tile);
            }
            GameUi.Add(body, strip);
        }

        /// <summary>Us – them numbers as bars in two shades, both values printed either side; two columns of them on a wide window.</summary>
        private static object SplitCard(Block b)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, b.Source, true));
            var body = GameUi.El();
            GameUi.Row(body);
            GameUi.Pad(body, 8, 14);
            var count = _panelWidth >= 980 ? 2 : 1; // two only where each bar still has room to read
            for (var c = 0; c < count; c++)
            {
                var col = GameUi.El();
                GameUi.Px(col, "flexBasis", 0); GameUi.Px(col, "minWidth", 0);
                GameUi.Grow(col, 1); GameUi.Shrink(col, 1);
                if (c > 0) GameUi.Px(col, "marginLeft", 24);
                for (var i = c; i < b.Splits.Count; i += count) GameUi.Add(col, SplitRow(b.Splits[i]));
                GameUi.Add(body, col);
            }
            GameUi.Add(card, body);
            Caption(card, b.Note);
            return card;
        }

        /// <summary>One us – them number. With no share to draw (theirs unknown, or both zero) the track stays empty.</summary>
        private static object SplitRow(SplitBar x)
        {
            var label = Text(x.Label, 13, Tones.Ink, false, "sitext label-md");
            GameUi.Wrap(label);
            var line = GameUi.El();
            GameUi.Row(line); GameUi.Center(line);
            object Value(string v, uint colour, bool right)
            {
                var t = Text(v, 13, colour, true, "sitext label-md content-no-wrap");
                GameUi.Px(t, "width", 52); GameUi.Shrink(t, 0);
                GameUi.Enum(t, "unityTextAlign", "UnityEngine.TextAnchor", right ? 5 : 3); // MiddleRight / MiddleLeft
                return t;
            }
            var track = GameUi.El();
            GameUi.Row(track);
            GameUi.Px(track, "flexBasis", 40); GameUi.Px(track, "minWidth", 0);
            GameUi.Grow(track, 1); GameUi.Shrink(track, 1);
            GameUi.Px(track, "height", 8);
            GameUi.Px(track, "marginLeft", 8); GameUi.Px(track, "marginRight", 8);
            GameUi.Radius(track, 4);
            GameUi.Bg(track, Plum);
            GameUi.Enum(track, "overflow", "Overflow", 1);
            if (x.Share is double share)
            {
                var us = GameUi.El(); var them = GameUi.El();
                GameUi.Grow(us, (float)Math.Max(share, 0.02)); GameUi.Bg(us, PlumAccent, 0.85f);
                GameUi.Grow(them, (float)Math.Max(1 - share, 0.02)); GameUi.Bg(them, Tones.Muted, 0.45f);
                GameUi.Add(track, us); GameUi.Add(track, them);
            }
            var row = GameUi.El();
            GameUi.Px(row, "marginTop", 5); GameUi.Px(row, "marginBottom", 5);
            if (!Narrow)
            {
                // The label beside its bar.
                GameUi.Px(label, "width", 104); GameUi.Shrink(label, 0);
                GameUi.Add(line, label);
            }
            else GameUi.Add(row, label);
            GameUi.Add(line, Value(x.Us, Tones.Ink, !Narrow));
            GameUi.Add(line, track);
            GameUi.Add(line, Value(x.Them, Tones.Muted, Narrow));
            GameUi.Add(row, line);
            return row;
        }

        private static void StatsPage(object body, TrackerPage page)
        {
            PageHead(body, "STATS / SEASON", "Stats",
                page.View switch
                {
                    "style" => "How we play against how they play, from FM's team stats in each match's report. Every card says how many matches it is built from.",
                    "goals" => "Who scores and who sets up, from the season's recorded matches. Minutes come only from the matches that recorded them.",
                    "form" => "Who is in form: the ratings of the last five matches against the season's average. Ratings come only from the matches that recorded them.",
                    "partnerships" => "Who starts, who plays the most and who sets up whom. Starts and minutes come only from the matches that recorded them.",
                    "league" => "Where we stand and who is around us. Everything here comes from the league table, FM's screen or its save, not from our own matches.",
                    "streaks" => "The runs of the season: the ones still going, the longest, and the hat-tricks, from the season's recorded matches.",
                    "projections" => "Where every club ends at its current pace. It is built from FM's league table alone, and says what it doesn't model.",
                    "rivals" => "Every club and manager we met. The season's numbers come from its recorded matches; a wider scope is named where it is used.",
                    "stadiums" => "Our record at each ground, from the matches whose stadium is known.",
                    _ => "The season's recorded matches: the record, when the goals come and where the points were won. Every card says how many matches it is built from.",
                },
                page.Season != null ? "Season " + page.Season : "Selected season");
            var players = page.View is "goals" or "form" or "partnerships";
            // A table's own width: the main column's share where Columns has room for both, else the page's.
            var inner = _panelWidth - 44;
            var width = page.Blocks.Any(b => b.Slot == "statside") && inner + 14 >= 838 ? 520 + (inner + 14 - 838) * 0.75f : inner;
            object Card(Block b) => b.Kind switch
            {
                "note" => MissingCard(b),
                "bars" => BarsCard(b, PlumAccent, players),
                "split" => SplitCard(b),
                "table" => TableCard(b, width),
                _ => LinesCard(b, b.Title, b.Source, false, true, players),
            };
            foreach (var b in page.Blocks.Where(b => b.Slot == "keytiles")) TileStrip(body, b);
            Columns(body, page.Blocks.Where(b => b.Slot == "statmain").Select(Card), page.Blocks.Where(b => b.Slot == "statside").Select(Card));
            width = inner;
            foreach (var b in page.Blocks.Where(b => b.Slot == "statwide")) GameUi.Add(body, Card(b));
            foreach (var b in page.Blocks.Where(b => b.Slot is not ("keytiles" or "statmain" or "statside" or "statwide"))) DrawBlock(body, b);
        }

        // ── Records: Records / Compare seasons / Per season / Career / Hall of Fame ──

        /// <summary>The Records tab: the whole save (the Hall of Fame: the club's), whatever season is selected — the pill says so.</summary>
        private static void RecordsPage(object body, TrackerPage page)
        {
            PageHead(body, page.View == "hof" ? "RECORDS / HALL OF FAME" : "RECORDS / WHOLE SAVE", "Records",
                page.View switch
                {
                    "compare" => "Every season of the save side by side, from its recorded matches. The league place is from FM's table as it was last read.",
                    "trends" => "The same numbers season by season, oldest first. Each bar is measured against the save's highest.",
                    "career" => "Everything in this save together: the clubs, their spells and what was won.",
                    "hof" => "The club's own names, trophies and records. They belong to the club, not to one save.",
                    _ => "The best and worst of the save, the runs behind them, and the seasons one by one. Every record keeps the match it came from.",
                },
                page.Scope ?? "Whole save");
            var inner = _panelWidth - 44;
            object Card(Block b) => b.Kind switch
            {
                "note" => MissingCard(b),
                "bars" => BarsCard(b, PlumAccent),
                "table" => b.Rows.Any(r => r.Player != null) || b.Columns[^1].Width <= 0 ? SeasonGridCard(b, inner) : TableCard(b, inner),
                _ => LinesCard(b, b.Title, b.Source, false, true, b.Slot == "recordlist"),
            };
            IEnumerable<object> At(string slot) => page.Blocks.Where(b => b.Slot == slot).Select(Card).ToList();
            var none = Enumerable.Empty<object>();
            foreach (var b in page.Blocks.Where(b => b.Slot == "recordtiles")) TileStrip(body, b);
            foreach (var card in At("recordadd")) GameUi.Add(body, card);
            Columns(body, At("recordmain"), At("recordside"));
            Columns(body, At("recordlist"), none, 290);
            Columns(body, At("recordcard"), none);
            foreach (var card in At("recordwide")) GameUi.Add(body, card);
            // The tab before the save's first match: the same note as everywhere, as a card.
            foreach (var b in page.Blocks.Where(b => b.Slot == null))
                if (b.Kind == "note") { b.Source ??= "whole save"; GameUi.Add(body, MissingCard(b)); }
                else DrawBlock(body, b);
        }

        // ── All saves: Career / Players / Nations, and a player, a nation or a search opened from them ──

        /// <summary>The All saves tab: every save added up — the pill and each card's head say so, whatever save and season are selected.</summary>
        private static void CareerPage(object body, TrackerPage page, string? open)
        {
            var kind = open != null ? open.Substring(0, Math.Max(0, open.IndexOf(':'))) : page.View;
            PageHead(body, kind switch { "players" or "careerplayers" => "ALL SAVES / PLAYERS", "nations" => "ALL SAVES / NATIONS", "nation" => "ALL SAVES / NATION", "allplayer" => "ALL SAVES / PLAYER", _ => "ALL SAVES / EVERY SAVE" },
                open != null && kind != "careerplayers" ? page.Title : "All saves",
                kind switch
                {
                    "players" => "Everyone who played in any save. A player is one person across saves, matched by his FM id.",
                    "careerplayers" => "The players whose name fits the search, from every save.",
                    "nations" => "Where the players of every save come from, each counted once. A country is read from a player's profile in FM.",
                    "nation" => "The players from one country, by first passport and by second, from every save.",
                    "allplayer" => "One player added up across every save he played in, then save by save.",
                    _ => "Every save on this PC added up: the record, the opponents and the players who carried across. A closed career keeps counting.",
                },
                page.Scope ?? "Every save");
            var inner = _panelWidth - 44;
            object Card(Block b) => b.Kind switch
            {
                "note" => MissingCard(b),
                "bars" => BarsCard(b, PlumAccent, true),
                _ => LinesCard(b, b.Title, b.Source, b.Slot == "careerabout", true, b.Lines.Any(l => l.Open?.StartsWith("allplayer:", StringComparison.Ordinal) == true)),
            };
            List<object> At(string slot) => page.Blocks.Where(b => b.Slot == slot).Select(Card).ToList();
            foreach (var b in page.Blocks.Where(b => b.Slot == "careertiles")) TileStrip(body, b);
            foreach (var b in page.Blocks.Where(b => b.Slot == "careersearch")) Edit(body, b);
            Columns(body, At("careermain"), At("careerabout").Concat(At("careerside")));
            var lists = At("careerlist");
            Columns(body, lists, Enumerable.Empty<object>(), lists.Count == 3 ? 290 : 440);
            // The world map beside the bars; once both don't fit, the bars and then the map.
            var bars = At("careerbars");
            var map = page.Blocks.FirstOrDefault(b => b.Slot == "careermap");
            var wide = inner + 14 >= 838;
            if (map != null && wide && bars.Count > 0) Columns(body, new[] { MapCard(map, 520 + (inner + 14 - 838) * 0.75f) }, bars);
            else
            {
                foreach (var card in bars) GameUi.Add(body, card);
                if (map != null) GameUi.Add(body, MapCard(map, inner));
            }
            foreach (var card in At("careerwide")) GameUi.Add(body, card);
            foreach (var b in page.Blocks.Where(b => b.Slot == null)) DrawBlock(body, b);
        }

        // ── Data: every section, and the player a merge goes into ───────

        /// <summary>The Data tab: the state and its buttons, the figures with the read they come from, then the lists.</summary>
        private static void DataPage(object body, TrackerPage page)
        {
            PageHead(body, page.View is "saves" or "fromsave" or "syncapp" && !page.Detail ? "DATA / THIS PC AND THE APP" : "DATA / THIS PC", page.Detail ? "Merge players" : "Data",
                page.Detail ? page.Title + " Pick the player he really is." : page.View switch
                {
                    "missing" => "What this season's matches still lack, and the FM screen that fills each.",
                    "activity" => "What was saved lately, by the day in the game, and how each came: by itself, by INS, at the final whistle or from the save.",
                    "names" => "Two names that may be one player. You decide: the same man, or two.",
                    "merge" => "One player saved under two names: fold the wrong one into the right one.",
                    "deleted" => "Matches you deleted from this save. Each can come back.",
                    "aliases" => "Names a merge folded away, and the player each one means.",
                    "fromsave" => "What FM's save file says about your season beside what the screens stored, and what it would add.",
                    "syncapp" => "What the two-way sync with the web app last did, what is waiting, and what stayed here and why. Handed over is not delivered.",
                    _ => "Every save on this PC. Open one to rename it; close a career that ended, reopen it any time.",
                },
                page.Scope ?? "No save yet");
            object Card(Block b)
            {
                if (b.Kind == "note") return MissingCard(b);
                if (b.Kind != "edit") return LinesCard(b, b.Title, b.Source, false, true);
                var card = PlumCardEl();
                GameUi.Px(card, "marginTop", 10);
                GameUi.Add(card, CardHead(b.Title, b.Source, true));
                EditForm(card, b);
                return card;
            }
            foreach (var b in page.Blocks.Where(b => b.Slot is not ("datamain" or "dataside")))
                switch (b.Slot)
                {
                    case "datatiles":
                        TileStrip(body, b);
                        var from = Text(b.Note, 11, Tones.Muted, false, "sitext label-sm");
                        GameUi.Wrap(from);
                        GameUi.Px(from, "marginTop", 8);
                        GameUi.Add(body, from);
                        break;
                    case "datanote":
                        var strip = PlumCardEl();
                        GameUi.Px(strip, "marginTop", 10);
                        GameUi.Pad(strip, 9, 14);
                        var said = Text(b.Note, 12, Tones.Muted, false, "sitext label-sm");
                        GameUi.Wrap(said);
                        GameUi.Add(strip, said);
                        GameUi.Add(body, strip);
                        break;
                    default: GameUi.Add(body, Card(b)); break;
                }
            List<object> At(string slot) => page.Blocks.Where(b => b.Slot == slot).Select(Card).ToList();
            var main = At("datamain"); var side = At("dataside");
            // Only side cards: they take the page between them, instead of one narrow column.
            if (main.Count == 0) Columns(body, side, Enumerable.Empty<object>());
            else Columns(body, main, side);
        }

        // ── Matches · By month, Squad · By nation / Transfers, Home · Season review / Achievements ──

        /// <summary>The views that are left, on the same head, cards, rows and bars as the others — and any tab that only has a state to show.</summary>
        private static void SecondPage(object body, TrackerPage page)
        {
            var (eyebrow, title, lede) = (page.Tab, page.View) switch
            {
                ("matches", "months") => ("MATCHES / SEASON", "Matches", "The season month by month, from its recorded matches: each month's own record, then its matches."),
                ("matches", _) => ("MATCHES / SEASON", "Matches", "The season's recorded matches."),
                ("squad", "transfers") => ("SQUAD / SEASON", "Squad", "Who came and who left this season, and for how much, as FM's Transfer History showed it."),
                ("squad", "nations") => ("SQUAD / WHOLE SAVE", "Squad", "Where the players come from: everyone who played in this save and the latest squad read. A nation is read from a player's profile in FM."),
                ("squad", _) => ("SQUAD / SEASON", "Squad", "Players used in the season's recorded matches."),
                ("home", "review") => ("HOME / SEASON", "Season review", "The season in one page, from its recorded matches, FM's league table and its knockout screens."),
                ("home", "achievements") => ("HOME / WHOLE SAVE", "Achievements", "What this save has won and done: titles, cups, big wins, hat-tricks, long runs and milestones."),
                _ => (page.Tab.ToUpperInvariant(), Tabs.All.FirstOrDefault(t => t.Id == page.Tab).Label ?? "Tracker", "What this PC has stored for the save."),
            };
            // The Dashboard's name stands in the row above it.
            if (page.Tab != "home" || page.View != Tabs.Views["home"][0].Id)
                PageHead(body, eyebrow, title, lede, page.Scope ?? (page.View == "nations" ? "Whole save" : page.Season != null ? "Season " + page.Season : "Selected season"));
            bool People(Block b) => b.Lines.Any(l => l.Open?.StartsWith("player:", StringComparison.Ordinal) == true) && b.Lines.All(l => l.Player == null && l.Clubs == null);
            object Card(Block b) => b.Kind switch
            {
                "note" => MissingCard(b),
                "bars" => BarsCard(b, PlumAccent, b.Bars.Any(x => x.Flag != null)),
                _ => LinesCard(b, b.Title, b.Source, false, true, People(b)),
            };
            List<object> At(string slot) => page.Blocks.Where(b => b.Slot == slot).Select(Card).ToList();
            foreach (var b in page.Blocks.Where(b => b.Slot == "secondtiles")) TileStrip(body, b);
            var months = page.Blocks.Where(b => b.Kind == "month").ToList();
            Columns(body, (months.Count > 0 ? new List<object> { MonthsCard(months) } : new List<object>()).Concat(At("secondmain")), At("secondside"));
            var lists = At("secondlist");
            if (page.View == "nations") { foreach (var card in At("secondwide").Take(1)) GameUi.Add(body, card); }
            if (page.View == "nations" && lists.Count > 2 && !Narrow)
            {
                // Lists of very different lengths: two even columns, each next country under the shorter one.
                var halves = new[] { GameUi.El(), GameUi.El() };
                var rows = new[] { 0, 0 };
                foreach (var b in page.Blocks.Where(b => b.Slot == "secondlist"))
                {
                    var side = rows[0] <= rows[1] ? 0 : 1;
                    GameUi.Add(halves[side], Card(b));
                    rows[side] += b.Lines.Count + 1;
                }
                lists = halves.ToList();
            }
            Columns(body, lists, Enumerable.Empty<object>(), 400);
            foreach (var card in At("secondwide").Skip(page.View == "nations" ? 1 : 0)) GameUi.Add(body, card);
            foreach (var b in page.Blocks.Where(b => b.Slot?.StartsWith("second", StringComparison.Ordinal) != true)) DrawBlock(body, b);
            if (months.Count == 0) { _restore = null; _returned = null; }
        }

        /// <summary>
        /// The season's months in one card: the month's name with its own record beside it (under it once both don't fit), then its
        /// matches — the day, the opponent beside its crest, the competition and score, the result. A row opens its report, and Back shows the same row.
        /// </summary>
        private static object MonthsCard(List<Block> months)
        {
            if (_restore != null && !ListReturn.Applies(_restore, _shownSave, _season, _tab, _shownView, null, null)) { _restore = null; _returned = null; }
            if (_returned != null && !months.Any(b => b.Matches.Any(r => r.Id == _returned))) _returned = null;
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            foreach (var b in months)
            {
                var head = CardHead(b.Title, b.Source, true);
                GameUi.Add(card, head);
                for (var i = 0; i < b.Matches.Count; i++)
                {
                    var r = b.Matches[i];
                    object? rowEl = null;
                    var row = Clickable(() =>
                    {
                        var origin = new ListOrigin
                        {
                            SaveKey = _shownSave, Season = _season, Tab = _tab, View = _shownView, MatchId = r.Id,
                            Scroll = _scroll != null ? GameUi.ScrollY(_scroll) : 0,
                        };
                        origin.Offset = _scroll != null && rowEl != null ? GameUi.Top(rowEl) - GameUi.Top(_scroll) : float.NaN;
                        Go(() => { _opened.Add(r.Open); _origin = origin; });
                    });
                    rowEl = row;
                    _listRows[r.Id] = row;
                    GameUi.Row(row); GameUi.Center(row);
                    GameUi.Pad(row, 7, 14);
                    if (i < b.Matches.Count - 1 || b != months[^1]) GameUi.BorderBottom(row, 1, PlumLine);
                    if (r.Id == _returned) { GameUi.Bg(row, PlumAccent, 0.14f); GameUi.BorderLeft(row, 3, PlumAccent); }
                    var day = Text(r.Day, 12, Tones.Muted, false, "sitext label-sm content-no-wrap");
                    GameUi.Px(day, "width", 52); GameUi.Shrink(day, 0);
                    GameUi.Add(row, day);
                    if (ClubMark(r.Opponent, 22) is { } crest) { GameUi.Px(crest, "marginRight", 10); GameUi.Add(row, crest); }
                    var left = GameUi.El();
                    GameUi.Grow(left, 1); GameUi.Shrink(left, 1);
                    GameUi.Px(left, "flexBasis", 0); GameUi.Px(left, "minWidth", 0);
                    var name = Text($"{(r.Opponent.Length > 0 ? r.Opponent : "Unknown opponent")} ({r.VenueLetter})", 13, r.Opponent.Length > 0 ? Tones.Ink : Tones.Muted, true, "sitext label-md");
                    GameUi.Wrap(name);
                    GameUi.Add(left, name);
                    var sub = Text(string.Join(" · ", new[] { r.Competition, r.Score, r.Note }.Where(x => x.Length > 0)), 12, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(sub);
                    GameUi.Add(left, sub);
                    GameUi.Add(row, left);
                    var result = WdlChip(r.Result.Length > 0 ? r.Result[0] : 'D', 22);
                    GameUi.Px(result, "marginLeft", 10);
                    GameUi.Add(row, result);
                    var arrow = Chevron();
                    GameUi.Px(arrow, "marginLeft", 6);
                    GameUi.Shrink(arrow, 0);
                    GameUi.Add(row, arrow);
                    GameUi.Add(card, row);
                }
            }
            if (months[^1].Note.Length > 0)
            {
                var gap = GameUi.El();
                GameUi.Px(gap, "height", 6);
                GameUi.Add(card, gap);
                Caption(card, months[^1].Note);
            }
            return card;
        }

        /// <summary>The world map as a card, the map as wide as the card.</summary>
        private static object MapCard(Block b, float width)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Add(card, CardHead(b.Title, b.Source, true));
            var map = MapEl(b, width - 30);
            GameUi.Px(map, "marginLeft", 14); GameUi.Px(map, "marginTop", 12); GameUi.Px(map, "marginBottom", 10);
            GameUi.Shrink(map, 0);
            GameUi.Add(card, map);
            Caption(card, b.Note);
            return card;
        }

        /// <summary>
        /// Season against season: the season, its numbers in columns that never give way, and the top scorer
        /// beside his picture and flag. Too narrow for all three, the season and the scorer share a line
        /// over the numbers. The season still being played carries a rail.
        /// </summary>
        private static object SeasonGridCard(Block b, float width)
        {
            var card = PlumCardEl();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            GameUi.Add(card, CardHead(b.Title, b.Source, true));
            var last = b.Columns.Count - 1;
            var stacked = width - 28 - b.Columns.Skip(1).Sum(c => c.Width) < 240;
            object Number(string text, Column c, uint colour, bool bold, float size)
            {
                var t = Text(text, size, colour, bold, "sitext label-md content-no-wrap");
                // In one line they keep their widths; on a line of their own they share it.
                if (stacked) { GameUi.Px(t, "flexBasis", c.Width); GameUi.Grow(t, 1); GameUi.Shrink(t, 1); GameUi.Px(t, "minWidth", 0); }
                else { GameUi.Px(t, "width", c.Width); GameUi.Shrink(t, 0); }
                GameUi.Enum(t, "unityTextAlign", "UnityEngine.TextAnchor", 5); // MiddleRight
                return t;
            }
            object Give(object el, float basis, float grow, float left = 0)
            {
                GameUi.Px(el, "flexBasis", basis); GameUi.Grow(el, grow); GameUi.Shrink(el, 1);
                GameUi.Px(el, "minWidth", 0); GameUi.Px(el, "marginLeft", left);
                return el;
            }
            object Line_(object row, object season, Func<int, object> number, object scorer)
            {
                GameUi.Pad(row, 7, 14);
                if (!stacked)
                {
                    GameUi.Row(row); GameUi.Center(row);
                    GameUi.Add(row, Give(season, 90, 1));
                    for (var i = 1; i < last; i++) GameUi.Add(row, number(i));
                    GameUi.Add(row, Give(scorer, 130, 2, 20));
                    return row;
                }
                var top = GameUi.El(); GameUi.Row(top); GameUi.Center(top); GameUi.SpaceBetween(top);
                GameUi.Shrink(season, 0); GameUi.Shrink(scorer, 1); GameUi.Px(scorer, "marginLeft", 12);
                GameUi.Add(top, season); GameUi.Add(top, scorer);
                GameUi.Add(row, top);
                var numbers = GameUi.El(); GameUi.Row(numbers); GameUi.Center(numbers);
                GameUi.Px(numbers, "marginTop", 4);
                for (var i = 1; i < last; i++) GameUi.Add(numbers, number(i));
                GameUi.Add(row, numbers);
                return row;
            }
            object Head(string t) => Text(t, 13, Tones.Muted, true, "sitext label-md content-no-wrap");
            var header = Line_(GameUi.El(), Head(b.Columns[0].Title), i => Number(b.Columns[i].Title, b.Columns[i], Tones.Muted, true, stacked ? 12 : 13), Head(b.Columns[last].Title));
            GameUi.BorderBottom(header, 1, PlumLine);
            GameUi.Add(card, header);
            foreach (var r in b.Rows)
            {
                uint Tone(int i) => i < r.Tones.Count && r.Tones[i] != null ? Tones.Of(r.Tones[i]!) : Tones.Ink;
                var season = Text(r.Cells[0], 13, Tones.Ink, true, stacked ? "sitext label-md content-no-wrap" : "sitext label-md");
                if (!stacked) GameUi.Wrap(season);
                object scorer = r.Player != null ? NamedRow(new List<Named> { r.Player }, true, 22, 13, Tones.Ink, false) : Text(r.Cells[last], 13, Tone(last), false, "sitext label-md content-no-wrap");
                var row = Line_(GameUi.El(), season, i => Number(r.Cells[i], b.Columns[i], Tone(i), r.Us || (i < r.Tones.Count && r.Tones[i] is "pos" or "neg" or "gold"), 13), scorer);
                GameUi.BorderBottom(row, 1, PlumLine);
                if (r.Us) { GameUi.Bg(row, PlumUs); GameUi.BorderLeft(row, 3, PlumAccent); GameUi.Px(row, "paddingLeft", 11); }
                GameUi.Add(card, row);
            }
            if (b.Note.Length > 0)
            {
                var gap = GameUi.El();
                GameUi.Px(gap, "height", 6);
                GameUi.Add(card, gap);
                Caption(card, b.Note);
            }
            return card;
        }

        private static void MatchListBlock(object body, Block b)
        {
            var competition = _listCompetition; var venue = _listVenue;
            var rows = MatchList.Apply(b.Matches, ref competition, ref venue);
            _listCompetition = competition; _listVenue = venue;
            var filtered = competition != null || venue != null;
            // Coming back from a report: only to the list it was opened from (same save, season, section, filters).
            if (_restore != null && !ListReturn.Applies(_restore, _shownSave, _season, _tab, _shownView, competition, venue)) { _restore = null; _returned = null; }
            if (_returned != null && !rows.Any(r => r.Id == _returned)) _returned = null;

            // Heading: the list's name and the season's record on the left, the filters on the right (wrapping under when narrow).
            var top = GameUi.El();
            GameUi.Row(top); GameUi.SpaceBetween(top);
            GameUi.Enum(top, "alignItems", "Align", 3); // FlexEnd
            GameUi.Enum(top, "flexWrap", "Wrap", 1);
            GameUi.Px(top, "marginTop", 4);
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            GameUi.Px(titles, "marginBottom", 4);
            GameUi.Add(titles, Text(b.Title, 20, Tones.Ink, true, "sitext thematic-lg content-no-wrap"));
            var summary = Text(b.Note, 12, Tones.Muted, false, "sitext label-sm");
            GameUi.Wrap(summary);
            GameUi.Add(titles, summary);
            GameUi.Add(top, titles);
            var filters = GameUi.El();
            GameUi.Row(filters); GameUi.Center(filters);
            GameUi.Enum(filters, "flexWrap", "Wrap", 1);
            GameUi.Enum(filters, "justifyContent", "Justify", 2); // FlexEnd
            GameUi.Shrink(filters, 1);
            void Clear() => Go(() => { _listCompetition = null; _listVenue = null; });
            if (filtered)
            {
                var clear = Clickable(Clear);
                GameUi.Pad(clear, 5, 8);
                GameUi.Add(clear, Text("Clear filters", 12, PlumAccent, true, "sitext label-sm content-no-wrap"));
                GameUi.Add(filters, clear);
            }
            GameUi.Add(filters, FilterButton(competition != null ? MatchList.CompetitionLabel(competition) : "All competitions", "listCompetition", competition != null));
            GameUi.Add(filters, FilterButton(venue != null ? MatchList.VenueLabel(venue) : "All venues", "listVenue", venue != null));
            GameUi.Add(top, filters);
            GameUi.Add(body, top);

            // The open filter's options, in the page's flow (nothing is covered).
            if (_picker is "listCompetition" or "listVenue")
            {
                var isCompetition = _picker == "listCompetition";
                var options = GameUi.El();
                GameUi.Row(options); GameUi.Center(options);
                GameUi.Enum(options, "flexWrap", "Wrap", 1);
                GameUi.Px(options, "marginTop", 8);
                GameUi.Pad(options, 8, 10);
                GameUi.Radius(options, 10);
                GameUi.Bg(options, PlumCard);
                GameUi.Border(options, 1, PlumLine);
                void Option(string label, bool current, Action pick)
                {
                    var chip = Clickable(() => Go(pick));
                    GameUi.Pad(chip, 4, 10);
                    GameUi.Radius(chip, 10);
                    GameUi.Px(chip, "marginRight", 6); GameUi.Px(chip, "marginTop", 2); GameUi.Px(chip, "marginBottom", 2);
                    GameUi.Border(chip, 1, current ? PlumAccent : PlumLine);
                    if (current) GameUi.Bg(chip, PlumAccent, 0.22f);
                    GameUi.Add(chip, Text(label, 12, current ? Tones.Ink : Tones.Muted, current, "sitext label-sm content-no-wrap"));
                    GameUi.Add(options, chip);
                }
                if (isCompetition)
                {
                    Option("All competitions", competition == null, () => _listCompetition = null);
                    foreach (var c in MatchList.Competitions(b.Matches)) Option(MatchList.CompetitionLabel(c), c == competition, () => _listCompetition = c);
                }
                else
                {
                    Option("All venues", venue == null, () => _listVenue = null);
                    foreach (var v in MatchList.Venues(b.Matches)) Option(MatchList.VenueLabel(v), v == venue, () => _listVenue = v);
                }
                GameUi.Add(body, options);
            }

            if (filtered)
            {
                var shown = string.Join(" · ", new[] { competition != null ? MatchList.CompetitionLabel(competition) : null, venue != null ? MatchList.VenueLabel(venue) : null }.Where(x => x != null));
                var showing = Text($"Showing {rows.Count} of {b.Matches.Count} · {shown}", 12, Tones.Ink, false, "sitext label-sm");
                GameUi.Wrap(showing);
                GameUi.Px(showing, "marginTop", 8);
                GameUi.Add(body, showing);
            }

            if (rows.Count == 0)
            {
                // Filters that leave nothing — not the same as a season without matches.
                var none = GameUi.El();
                GameUi.Enum(none, "alignItems", "Align", 1); // FlexStart: the button stays as wide as its word, under the sentence
                GameUi.Pad(none, 16, 14);
                var named = string.Join(" · ", new[] { competition != null ? "Competition: " + MatchList.CompetitionLabel(competition) : null, venue != null ? "Venue: " + MatchList.VenueLabel(venue) : null }.Where(x => x != null));
                var msg = Text($"The filters are {named}. The season has {b.Matches.Count} {(b.Matches.Count == 1 ? "match" : "matches")} without them.", 13, Tones.Muted);
                GameUi.Wrap(msg);
                GameUi.Add(none, msg);
                var clear = Clickable(Clear);
                GameUi.Px(clear, "marginTop", 12);
                GameUi.Pad(clear, 6, 14);
                GameUi.Radius(clear, 8);
                GameUi.Border(clear, 1, PlumAccent);
                GameUi.Add(clear, Text("Clear filters", 12, Tones.Ink, true, "sitext label-sm content-no-wrap"));
                GameUi.Add(none, clear);
                var card = MatchRowsCard();
                GameUi.Add(card, CardHead("No matches fit these filters", null, true, null, "filter"));
                GameUi.Add(card, none);
                GameUi.Add(body, card);
                return;
            }
            // Opening a report from here remembers the list: its scope and filters, this row and where it stands.
            MatchRows(body, rows, r => new ListOrigin
            {
                SaveKey = _shownSave, Season = _season, Tab = _tab, View = _shownView, Competition = competition, Venue = venue, MatchId = r.Id,
            }, o => _origin = o);
        }

        private static object MatchRowsCard()
        {
            var card = GameUi.El();
            GameUi.Px(card, "marginTop", 10);
            GameUi.Radius(card, 12);
            GameUi.Bg(card, PlumCard);
            GameUi.Border(card, 1, PlumLine);
            GameUi.Enum(card, "overflow", "Overflow", 1);
            return card;
        }

        /// <summary>
        /// Matches as a card of rows — date, opponent beside its crest, competition, venue, score, result —, each
        /// opening its report. The click notes where the row stood (origin → keep), so Back shows the same place.
        /// </summary>
        private static void MatchRows(object body, List<MatchRow> rows, Func<MatchRow, ListOrigin> originOf, Action<ListOrigin> keep)
        {
            var card = MatchRowsCard();
            // One row's skeleton, shared by the header so the columns line up.
            const float ScoreW = 50, ResultW = 138, ArrowW = 16;
            var dateW = rows.Any(r => r.Date.Length > 6) ? 76 : 58; // "28 Sep 26" needs more than "28 Sep"
            object Fixed(float width, object? child, bool right = false)
            {
                var cell = GameUi.El();
                GameUi.Row(cell); GameUi.Center(cell);
                GameUi.Px(cell, "width", width);
                GameUi.Shrink(cell, 0);
                if (right) GameUi.Enum(cell, "justifyContent", "Justify", 2); // FlexEnd
                if (child != null) GameUi.Add(cell, child);
                return cell;
            }
            object Line_(object row, object date, object opponent, object competitionEl, object venueEl, object score, object result, object arrow)
            {
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Add(row, Fixed(dateW, date));
                var mid = GameUi.El();
                GameUi.Row(mid); GameUi.Center(mid);
                GameUi.Enum(mid, "flexWrap", "Wrap", 1);
                GameUi.Grow(mid, 1); GameUi.Shrink(mid, 1);
                GameUi.Px(mid, "flexBasis", 210);
                void Part(object child, float basis, float grow)
                {
                    var part = GameUi.El();
                    GameUi.Row(part); GameUi.Center(part);
                    GameUi.Px(part, "flexBasis", basis);
                    GameUi.Grow(part, grow); GameUi.Shrink(part, 1);
                    GameUi.Px(part, "marginRight", 10);
                    GameUi.Add(part, child);
                    GameUi.Add(mid, part);
                }
                Part(opponent, 190, 3);
                Part(competitionEl, 130, 2);
                Part(venueEl, 34, 0);
                GameUi.Add(row, mid);
                var scoreCell = Fixed(ScoreW, score, true);
                GameUi.Px(scoreCell, "marginRight", 14);
                GameUi.Add(row, scoreCell);
                // The result gives way together with the names when it's narrow (its note wraps); the chip always fits.
                var resultCell = Fixed(ResultW, result);
                GameUi.Shrink(resultCell, 1);
                GameUi.Px(resultCell, "minWidth", 60);
                GameUi.Add(row, resultCell);
                GameUi.Add(row, Fixed(ArrowW, arrow, true));
                return row;
            }
            object Head(string t) => Text(t.ToUpperInvariant(), 10, Tones.Muted, true, "sitext label-sm content-no-wrap");

            var header = GameUi.El();
            GameUi.Pad(header, 8, 14);
            GameUi.BorderBottom(header, 1, PlumLine);
            Line_(header, Head("Date"), Head("Opponent"), Head("Competition"), Head("Venue"), Head("Score"), Head("Result"), GameUi.El());
            GameUi.Add(card, header);

            for (var i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                object? rowEl = null;
                Action click = () =>
                {
                    var origin = originOf(r);
                    origin.Scroll = _scroll != null ? GameUi.ScrollY(_scroll) : 0;
                    var top = _scroll != null && rowEl != null ? GameUi.Top(rowEl) - GameUi.Top(_scroll) : float.NaN;
                    origin.Offset = top; // NaN when the layout can't be read: Back then falls back to the scroll
                    Go(() => { _opened.Add(r.Open); keep(origin); });
                };
                var row = Clickable(click);
                rowEl = row;
                _listRows[r.Id] = row;
                GameUi.Pad(row, 7, 14);
                if (i < rows.Count - 1) GameUi.BorderBottom(row, 1, PlumLine);
                // The row just come back from: marked on this drawing only.
                if (r.Id == _returned) { GameUi.Bg(row, PlumAccent, 0.14f); GameUi.BorderLeft(row, 3, PlumAccent); }

                var opponent = GameUi.El();
                GameUi.Row(opponent); GameUi.Center(opponent);
                GameUi.Shrink(opponent, 1);
                var visual = Data.Visual(r.Open);
                if ((Badge(visual, 22) ?? Dot(visual.Color)) is { } badge)
                {
                    GameUi.Px(badge, "marginRight", 8);
                    GameUi.Shrink(badge, 0);
                    GameUi.Add(opponent, badge);
                }
                // A long club name wraps inside its own column; the score never moves.
                var name = Text(r.Opponent.Length > 0 ? r.Opponent : "Unknown opponent", 14, r.Opponent.Length > 0 ? Tones.Ink : Tones.Muted, true, "sitext label-md");
                GameUi.Wrap(name);
                GameUi.Shrink(name, 1);
                GameUi.Add(opponent, name);

                var comp = Text(r.Competition.Length > 0 ? r.Competition : "—", 12, Tones.Muted, false, "sitext label-sm");
                GameUi.Wrap(comp);
                GameUi.Shrink(comp, 1);

                var result = GameUi.El();
                GameUi.Row(result); GameUi.Center(result);
                GameUi.Shrink(result, 1);
                GameUi.Add(result, WdlChip(r.Result.Length > 0 ? r.Result[0] : 'D', 22));
                if (r.Note.Length > 0)
                {
                    var note = Text(r.Note, 11, Tones.Muted, false, "sitext label-sm");
                    GameUi.Wrap(note);
                    GameUi.Shrink(note, 1);
                    GameUi.Px(note, "marginLeft", 2);
                    GameUi.Add(result, note);
                }

                Line_(row,
                    Text(r.Date, 12, Tones.Muted, false, "sitext label-sm content-no-wrap"),
                    opponent, comp,
                    Text(r.VenueLetter, 12, Tones.Muted, true, "sitext label-sm content-no-wrap"),
                    Text(r.Score, 15, Tones.Ink, true, "sitext label-md content-no-wrap"),
                    result,
                    Text("›", 16, PlumAccent, true, "sitext label-md content-no-wrap"));
                GameUi.Add(card, row);
            }
            GameUi.Add(body, card);

            var legend = Text("Score: your club first. H home · A away · N neutral. A row opens its match report.", 11, Tones.Muted, false, "sitext label-sm");
            GameUi.Wrap(legend);
            GameUi.Px(legend, "marginTop", 8);
            GameUi.Add(body, legend);
        }

        /// <summary>One run opened from its row in Stats → Streaks or Records: which run it is, then its matches, oldest first.</summary>
        private static void RunListPage(object body, TrackerPage page, Block b, string open)
        {
            if (page.Scope != null) PageHead(body, "RECORDS / WHOLE SAVE", b.Title, b.Note, page.Scope);
            else PageHead(body, "STATS / STREAKS & RECORDS", b.Title, b.Note, page.Season != null ? "Season " + page.Season : "Selected season");
            if (_returned != null && b.Matches.All(r => r.Id != _returned)) _returned = null;
            MatchRows(body, b.Matches, r => new ListOrigin { SaveKey = _shownSave, Season = _season, Tab = _tab, View = open, MatchId = r.Id }, o => _runOrigin = o);
        }

        /// <summary>A quiet link under the strip (Note → Open).</summary>
        private static void LinkBlock(object body, Block b)
        {
            Opener(b.Open, out var click);
            if (click == null || b.Note.Length == 0) return;
            var link = Clickable(click);
            GameUi.Enum(link, "alignSelf", "Align", 3); // FlexEnd
            GameUi.Px(link, "marginTop", 8);
            GameUi.Pad(link, 3, 4);
            GameUi.Add(link, Text(b.Note, 12, Tones.Muted, false, "sitext label-sm content-no-wrap"));
            GameUi.Add(body, link);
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
                GameUi.Bg(tile, CardBg);
                if (_dash) GameUi.Border(tile, 1, PlumLine);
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
                GameUi.BorderBottom(row, 1, Divider);
                var visual = l.Clubs?.Count == 1 ? Data.Visual(null, l.Clubs[0].Name) : Data.Visual(l.Open);
                var lead = GameUi.El();
                GameUi.Row(lead); GameUi.Center(lead);
                GameUi.Shrink(lead, 1);
                if (visual.Color != null) { GameUi.BorderLeft(row, 3, GameUi.Hex(visual.Color)); GameUi.Px(row, "paddingLeft", 8); }
                if (_dash && l.Player != null) GameUi.Add(lead, PlayerMark(l.Player.NotOurs ? null : "player:" + l.Player.Name, l.Player.Text, l.Player.Flag, 30));
                else if ((Badge(visual, visual.Face != null ? 30 : 24) ?? Dot(visual.Color)) is { } badge) { GameUi.Px(badge, "marginRight", 10); GameUi.Add(lead, badge); }
                if (!(_dash && l.Player != null) && FlagEl(l.Flag) is { } flag) GameUi.Add(lead, flag);
                var left = GameUi.El();
                GameUi.Shrink(left, 1);
                var text = Text(l.Text, 14, l.Value == null && l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink);
                GameUi.Wrap(text);
                GameUi.Add(left, text);
                if (l.SubClubs?.Count > 0) GameUi.Add(left, NamedRow(l.SubClubs, false, 16, 12, Tones.Muted, false));
                else if (l.Sub != null) GameUi.Add(left, Text(l.Sub, 12, Tones.Muted));
                GameUi.Add(lead, left);
                GameUi.Add(row, lead);
                if (l.Value != null)
                {
                    var v = Text(l.Value, 14, l.Tone != null ? Tones.Of(l.Tone) : Tones.Ink, true, "sitext label-md content-no-wrap");
                    if (l.ValueClub != null && ClubMark(l.ValueClub, 20) is { } whose)
                    {
                        var end = GameUi.El();
                        GameUi.Row(end); GameUi.Center(end);
                        GameUi.Px(end, "marginLeft", 12); GameUi.Px(v, "marginLeft", 8);
                        GameUi.Add(end, whose); GameUi.Add(end, v);
                        GameUi.Add(row, end);
                    }
                    else { GameUi.Px(v, "marginLeft", 12); GameUi.Add(row, v); }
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

        private static object ActionButtonEl(ActionButton a, bool wrap = false)
        {
            var b = Clickable(() => Run(a.Action));
            GameUi.Pad(b, 5, 12);
            GameUi.Radius(b, 8);
            GameUi.Px(b, "marginLeft", 6);
            var colour = a.Tone != null ? Tones.Of(a.Tone) : Tones.Accent;
            GameUi.Border(b, 1, colour);
            GameUi.Bg(b, colour, 0.12f);
            var label = Text(a.Label, 12, colour, true, wrap ? "sitext label-sm" : "sitext label-sm content-no-wrap");
            if (wrap) { GameUi.Wrap(label); GameUi.Shrink(label, 1); }
            GameUi.Add(b, label);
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
            if (r.Changed) Go(() => { if (r.Back) Pop(); });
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
            EditForm(body, b);
        }

        /// <summary>The form itself. In a card (Data, an opened save): each label over its box, so both have the card's width.</summary>
        private static void EditForm(object body, Block b)
        {
            var stacked = _data || _page;
            var form = GameUi.El();
            GameUi.Pad(form, 10, 14);
            GameUi.Radius(form, 10);
            GameUi.Bg(form, _career || stacked ? PlumCard : CardBg);
            if (_dash && !stacked) GameUi.Border(form, 1, PlumLine);
            foreach (var f in b.Fields)
            {
                var row = GameUi.El();
                if (!stacked) { GameUi.Row(row); GameUi.Center(row); }
                GameUi.Px(row, "marginBottom", stacked ? 10 : 6);
                var label = GameUi.El();
                if (stacked) GameUi.Px(label, "marginBottom", 4);
                else GameUi.Px(label, "width", 220);
                // A player's "Position (GK / RB / …)" is longer than its column: it takes a second line.
                if (_profile) { GameUi.Shrink(label, 0); GameUi.Px(label, "paddingRight", 10); }
                var labelText = Text(f.Label + (f.Options != null ? $" ({string.Join(" / ", f.Options)})" : ""), 13, Tones.Muted);
                if (_profile || _page) GameUi.Wrap(labelText);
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
                if (!stacked) GameUi.Grow(input, 1);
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
            GameUi.Add(body, MapEl(b, 940));
            if (b.Note.Length > 0)
            {
                var note = Text(b.Note, 12, Tones.Muted);
                GameUi.Wrap(note);
                GameUi.Px(note, "marginTop", 6);
                GameUi.Add(body, note);
            }
        }

        /// <summary>The map itself, <paramref name="W"/> wide.</summary>
        private static object MapEl(Block b, float W)
        {
            var h = (float)(W / WorldMap.Aspect);
            var map = GameUi.El();
            GameUi.Px(map, "width", W); GameUi.Px(map, "height", h);
            GameUi.Radius(map, 10);
            GameUi.Bg(map, b.Slot != null ? Plum : TileBg);
            GameUi.Enum(map, "overflow", "Overflow", 1); // Hidden
            // In a card the map takes the page's own accent, and its numbers shrink with it.
            var accent = b.Slot != null ? PlumAccent : Tones.Accent;
            var scale = Math.Max(0.76f, Math.Min(1, W / 940));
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
                    Layer($"FMMatchData.worldmap.{d.Iso}.png", (float)(d.Box.X * W), (float)(d.Box.Y * h), (float)(d.Box.W * W), (float)(d.Box.H * h), accent, (float)d.Shade);
            // The numbers go on last, over every painted country.
            foreach (var d in b.Dots)
            {
                var size = (d.Value.Length > 1 ? 22f : 18f) * scale;
                // A country smaller than its number (Israel) would hide under it — the number takes the colour.
                var painted = d.Iso != null && d.Box.W * W > size * 1.4 && d.Box.H * h > size * 1.4;
                Opener(d.Open, out var click);
                var dot = click != null ? Clickable(click) : GameUi.El();
                GameUi.Absolute(dot);
                GameUi.Px(dot, "left", (float)(d.X * W) - size / 2); GameUi.Px(dot, "top", (float)(d.Y * h) - size / 2);
                GameUi.Px(dot, "width", size); GameUi.Px(dot, "height", size);
                GameUi.Radius(dot, size / 2);
                if (painted) GameUi.Bg(dot, Panel, 0.78f);
                else { GameUi.Bg(dot, accent, (float)Math.Max(d.Shade, 0.72)); GameUi.Border(dot, 1, Tones.Ink); }
                GameUi.Center(dot); GameUi.JustifyCenter(dot);
                try { GameUi.Set(dot, "tooltip", $"{d.Label} · {d.Value}"); } catch { }
                var n = Text(d.Value, scale < 1 ? 10 : 11, Tones.Ink, true, "sitext label-sm content-no-wrap");
                GameUi.ClickThrough(n);
                GameUi.Add(dot, n);
                GameUi.Add(map, dot);
            }
            return map;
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

        private static object Cell(string text, Column c, uint colour, bool bold, object? badge = null, bool wrap = false)
        {
            var cell = GameUi.El();
            // The column that gives way takes exactly what the fixed ones leave, whatever its text — so every row's numbers line up.
            if (wrap) { GameUi.Px(cell, "minWidth", 0); GameUi.Px(cell, "flexBasis", 0); }
            // A number column right before a text one (a table's "#") keeps a gap from the name.
            if (c.Numeric && c.Width > 0 && c.Width < 40) GameUi.Px(cell, "marginRight", 10);
            if (c.Width > 0) GameUi.Px(cell, "width", c.Width); else { GameUi.Grow(cell, 1); GameUi.Shrink(cell, 1); }
            GameUi.Row(cell);
            GameUi.Center(cell);
            if (badge != null) { GameUi.Px(badge, "marginRight", 8); GameUi.Add(cell, badge); }
            if (c.Numeric) GameUi.Enum(cell, "justifyContent", "Justify", 2); // FlexEnd
            var l = Text(text, 13, colour, bold, wrap ? "sitext label-md" : "sitext label-md content-no-wrap");
            // A name that gives way: it wraps inside what the fixed columns leave it.
            if (wrap) { GameUi.Wrap(l); GameUi.Shrink(l, 1); GameUi.Px(l, "flexBasis", 0); GameUi.Grow(l, 1); }
            GameUi.Add(cell, l);
            return cell;
        }

        /// <summary>
        /// Match ratings as chips, the number printed in each (the colour only repeats it): green from 7.5 —
        /// where a match page marks a rating —, light in the middle, dull under 6.7. They wrap in a narrow column.
        /// </summary>
        private static object RatingChips(List<double> ratings, float width)
        {
            var cell = GameUi.El();
            GameUi.Row(cell); GameUi.Center(cell);
            GameUi.Enum(cell, "flexWrap", "Wrap", 1);
            GameUi.Px(cell, "width", width); GameUi.Shrink(cell, 0);
            foreach (var r in ratings)
            {
                var chip = GameUi.El();
                GameUi.Px(chip, "width", 34); GameUi.Shrink(chip, 0);
                GameUi.Px(chip, "marginRight", 4); GameUi.Px(chip, "marginTop", 2); GameUi.Px(chip, "marginBottom", 2);
                GameUi.Pad(chip, 2, 0);
                GameUi.Radius(chip, 5);
                GameUi.Center(chip); GameUi.JustifyCenter(chip);
                // By the number printed, so two chips that read the same look the same.
                var shown = TrackerBuilder.F1(r);
                var value = double.Parse(shown, System.Globalization.CultureInfo.InvariantCulture);
                GameUi.Bg(chip, value >= 7.5 ? Tones.Pos : value >= 6.7 ? ChipMid : ChipLow);
                GameUi.Add(chip, Text(shown, 12, Plum, true, "sitext label-sm content-no-wrap"));
                GameUi.Add(cell, chip);
            }
            return cell;
        }

        private static void Table(object body, Block b)
        {
            Heading(body, b.Title);
            TableRows(body, b, false);
        }

        /// <summary>
        /// A table's header, rows and legend. card: drawn inside a Tables card — the card's own lines
        /// and padding, and the name column wraps (the numeric columns keep their widths). width: that card's
        /// width, when known — too narrow for every column, Min goes first (as in the roster), then the
        /// ratings' chips take two lines.
        /// </summary>
        private static void TableRows(object body, Block b, bool card, float width = 0)
        {
            var people = card && b.Rows.Any(r => r.Open?.StartsWith("player:", StringComparison.Ordinal) == true);
            // A player's picture and flag stand before his name.
            float NameMin = people ? 200 : 150;
            const float Gap = 8, ChipsNarrow = 120;
            var chips = card && b.Rows.Any(r => r.Ratings != null) ? b.Columns.FindIndex(c => c.Title == "Ratings") : -1;
            var room = width - 30 - NameMin - (chips >= 0 ? Gap : 0) - b.Columns.Sum(c => c.Width);
            var dropped = -1;
            if (width > 0 && room < 0) dropped = b.Columns.FindIndex(c => c.Title == "Min");
            var cols = b.Columns;
            if (width > 0 && room < 0 && chips >= 0)
            {
                // The chips on two lines; still short of the name's width, the numbers beside them close up.
                var tight = room + cols[chips].Width - ChipsNarrow < -40;
                cols = cols.Select((c, i) => i == chips ? new Column { Title = c.Title, Width = ChipsNarrow }
                    : tight && c.Width > 0 ? new Column { Title = c.Title, Width = Math.Min(c.Width, 52), Numeric = c.Numeric } : c).ToList();
            }
            else if (width > 0 && room + (dropped >= 0 ? cols[dropped].Width : 0) < 0)
                // The numbers all stay: their columns close up, the name takes what they leave.
                cols = cols.Select(c => c.Width <= 0 ? c : new Column { Title = c.Title, Numeric = c.Numeric, Width = c.Width >= 100 ? c.Width - 38 : c.Width is >= 60 and < 80 ? 52 : c.Width is >= 40 and < 50 ? 30 : c.Width }).ToList();
            // A window so narrow that the picture would push the name itself off: the name alone.
            var named = b.Rows.Any(r => r.FaceId != null);
            var marks = width <= 0 || width - 30 - Gap - cols.Where((_, i) => i != dropped).Sum(c => c.Width) >= 130;
            object Shown(object cell, Column c)
            {
                // The name keeps off the chips beside it.
                if (chips >= 0 && c.Width <= 0) GameUi.Px(cell, "marginRight", Gap);
                // Nor does a long player's name run into his club's crest.
                if (named && c.Title == "Player") GameUi.Px(cell, "marginRight", Gap);
                // A column that closed up needs no gap of its own (Cell gives one to a narrow "#").
                // (A shirt number beside a name keeps it: the match of the save file.)
                if (c.Width > 0 && c.Width < 40 && !_page && !b.Columns.Contains(c)) GameUi.Px(cell, "marginRight", 0);
                return cell;
            }
            var header = GameUi.El();
            GameUi.Row(header);
            GameUi.Pad(header, card ? 6 : 4, card ? 14 : 6);
            GameUi.BorderBottom(header, 1, card ? PlumLine : Panel);
            for (var i = 0; i < cols.Count; i++)
            {
                if (i == dropped) continue;
                var c = cols[i];
                // A long number header over a column that closed up takes two lines.
                if (c.Width < b.Columns[i].Width && c.Title.Contains(' ') && c.Title.Length > 8)
                {
                    var label = Text(c.Title, 13, Tones.Muted, true, "sitext label-md");
                    GameUi.Wrap(label);
                    GameUi.Px(label, "width", c.Width); GameUi.Shrink(label, 0);
                    GameUi.Enum(label, "unityTextAlign", "UnityEngine.TextAnchor", 5); // MiddleRight
                    GameUi.Add(header, label);
                    continue;
                }
                GameUi.Add(header, Shown(Cell(c.Title, c, Tones.Muted, true, c.Club != null ? ClubMark(c.Club, 18) : null, card && c.Width <= 0), c));
            }
            GameUi.Add(body, header);
            foreach (var r in b.Rows)
            {
                Opener(r.Open, out var click);
                var row = click != null ? Clickable(click) : GameUi.El();
                GameUi.Row(row); GameUi.Center(row);
                GameUi.Pad(row, card ? 7 : 6, card ? 14 : 6);
                GameUi.BorderBottom(row, 1, card ? PlumLine : Line);
                if (r.Us) GameUi.Bg(row, _dash ? PlumUs : UsRow);
                // A league table's zones (title, Europe, relegation): a rail on the left, as FM draws them.
                if (r.Zone != null) GameUi.BorderLeft(row, 3, Tones.Of(r.Zone));
                var visual = r.Club != null ? Data.Visual(null, r.Club) : Data.Visual(r.Open);
                // No colour rail in a table: down a league table it reads as qualification / relegation zones.
                // The club's colour is a dot beside its name instead, where the PC has no crest for it.
                // The picture goes beside the name it belongs to: a club's crest in the Opponent / Club
                // column (not the date before it), else in the first text column.
                var nameCol = b.Columns.FindIndex(c => c.Title is "Opponent" or "Club" or "Team");
                if (nameCol < 0) nameCol = b.Columns.FindIndex(c => !c.Numeric);
                // A row naming a player AND his club: each beside its own picture.
                var manCol = r.FaceId != null ? b.Columns.FindIndex(c => c.Title == "Player") : -1;
                for (var i = 0; i < cols.Count; i++)
                {
                    if (i == dropped) continue;
                    if (i == chips && r.Ratings != null) { GameUi.Add(row, RatingChips(r.Ratings, cols[i].Width)); continue; }
                    var tone = i < r.Tones.Count ? r.Tones[i] : null;
                    var badge = i == manCol && marks ? FaceOr(Data.FaceFile(r.FaceId), r.Cells[i], 24) : i != nameCol ? null : !marks ? null : manCol >= 0 ? ClubMark(r.Club ?? r.Cells[i], 20) : people ? Avatar(r.Open, r.Cells[i], 24) : Badge(visual, visual.Face != null ? 24 : 20) ?? Dot(visual.Color);
                    if (i == (manCol >= 0 ? manCol : nameCol) && marks && FlagEl(r.Flag, 12) is { } flag)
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
                    GameUi.Add(row, Shown(Cell(i < r.Cells.Count ? r.Cells[i] : "", cols[i], tone != null ? Tones.Of(tone) : Tones.Ink, r.Us || (tone is "pos" or "neg" or "gold" && cols[i].Numeric), badge, card && cols[i].Width <= 0), cols[i]));
                }
                GameUi.Add(body, row);
            }
            if (b.Note.Length > 0)
            {
                var legend = Text(b.Note, card ? 12 : 13, Tones.Muted);
                GameUi.Wrap(legend);
                GameUi.Pad(legend, card ? 8 : 6, card ? 14 : 6);
                GameUi.Add(body, legend);
            }
        }
    }
}
