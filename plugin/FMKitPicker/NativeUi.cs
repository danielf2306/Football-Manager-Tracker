using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;

namespace FMKitPicker
{
    /// <summary>
    /// 0.6: the Kit Picker inside FM's own UI (Unity UI Toolkit), as
    /// FMKitSwitcher did on FM26 — no window of its own:
    ///  • a "Kit Picker" button in the Team Selection title bar's RightCorner,
    ///    beside Instant Result, built from the same FM classes
    ///    (sibutton buttons-button-base-default button-size-medium);
    ///  • the picker as an overlay on FM's root element: both clubs' real kit
    ///    pictures (KitImages, loaded as Texture2D), Auto / Home / Away /
    ///    Third, Cancel and Ready — FM's text and layout classes throughout.
    /// Everything runs on the game's thread (ScreenWatch's UI frame, button
    /// callbacks). The plugin compiles without Unity, so every element is
    /// made and styled by name (Ui below).
    /// </summary>
    internal static class NativeUi
    {
        private const string ButtonName = "fmkitpicker-button", OverlayName = "fmkitpicker-overlay";
        private static readonly string[] Labels = { "Auto", "Home", "Away", "Third" };
        private static readonly string[] GkLabels = { "Auto", "Home", "Away", "Third" };

        /// <summary>A goalkeeper tile's name: "Club" for the club's own keeper kit from FM27_HEB\kits3d, else Home / Away / Third / Alt n.</summary>
        private static string GkLabel(int sel, KitLook?[] kits)
        {
            if (sel < 4) return GkLabels[Math.Max(0, sel)];
            var club = sel - 1 < kits.Length && kits[sel - 1]?.Source == "k3d";
            var n = 1;
            for (var i = 3; i < sel - 1 && i < kits.Length; i++) if (kits[i] != null && (kits[i]!.Source == "k3d") == club) n++;
            return club ? (n == 1 ? "Club" : $"Club {n}") : $"Alt {n}";
        }
        private static readonly uint Accent = Native.Rgb(214, 25, 104);

        public static volatile bool ToggleRequested;
        private static object? _root, _button, _buttonLabel, _overlay, _panel;
        private static bool _buttonChosen, _failedLogged;
        private static DateTime _nextSearch = DateTime.MinValue;
        private static PickerSnapshot _shown = new();
        private static int _my, _opp, _myGk, _oppGk;
        /// <summary>The Goalkeepers tab (FMKitSwitcher's "Outfield players / Goalkeepers").</summary>
        private static bool _gk;
        private static string _myName = "Your team", _oppName = "Opponent", _competition = "", _when = "";

        /// <summary>The game's thread, ~2.5×/s while the binding tree with the tab bar ticks.</summary>
        public static void Tick(bool showing)
        {
            try
            {
                if (!showing)
                {
                    if (_overlay != null) Close(false);
                    if (_button != null) { Ui.Detach(_button); _button = null; }
                    ToggleRequested = false;
                    return;
                }
                EnsureButton();
                Refresh();
                if (ToggleRequested) { ToggleRequested = false; if (_overlay != null) Close(false); else Open(); }
            }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError("[native] the in-game Kit Picker failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>
        /// FM hands over the kits KitBinder asked for a moment after Team Selection opens — the third kit,
        /// the goalkeepers', the opponent's. A picker opened before they arrived redraws when they do.
        /// </summary>
        private static void Refresh()
        {
            if (_overlay == null || _panel == null) return;
            var cur = ScreenWatch.Current;
            if (ReferenceEquals(cur, _shown) || !cur.OnScreen || cur.Opponent != _shown.Opponent || cur.MyTeam != _shown.MyTeam) return;
            var changed = Signature(cur) != Signature(_shown);
            _shown = cur;
            if (!changed) return;
            Build();
            Plugin.Log.LogInfo("[native] more kits arrived from FM — Kit Picker redrawn");
        }

        private static string Signature(PickerSnapshot s)
        {
            static string Of(KitLook?[] kits, bool[] has) =>
                string.Concat(kits.Select((k, i) => (k == null ? "-" : k.Shirt.ToString("X") + k.Source) + (has[i] ? "+" : "/")));
            return Of(s.MyKits, s.MyHas) + "|" + Of(s.OppKits, s.OppHas) + "|" + Of(s.MyGk, s.MyGkHas) + "|" + Of(s.OppGk, s.OppGkHas);
        }

        // ── the button in FM's title bar ────────────────────────────────

        public static object? MainRoot() => Root();

        private static object? Root()
        {
            if (_root != null && Ui.Attached(_root)) return _root;
            _root = null;
            var docType = Refl.FindType("UnityEngine.UIElements.UIDocument");
            if (docType == null) return null;
            foreach (var doc in Ui.FindObjects(docType))
            {
                if (Refl.Get(Refl.Get(doc, "gameObject"), "name") as string != "MainUIDocument") continue;
                _root = Refl.Get(doc, "rootVisualElement");
                break;
            }
            return _root;
        }

        private static void EnsureButton()
        {
            if (_button != null && Ui.Attached(_button)) { RefreshButton(); return; }
            _button = null;
            if (DateTime.Now < _nextSearch) return; // a full tree search costs; not every frame
            _nextSearch = DateTime.Now.AddSeconds(2);
            var root = Root();
            var bar = root == null ? null : Ui.Find(root, e => Ui.Name(e) == "TeamSelectionTitleBar");
            var corner = bar == null ? null : Ui.Find(bar, e => Ui.Name(e) == "RightCorner");
            if (corner == null) return;
            if (Ui.Find(corner, e => Ui.Name(e) == ButtonName) is { } stale) Ui.Detach(stale);

            // Same structure as FM's Instant Result: a centred holder, an FM button, an icon and a label.
            var holder = Ui.El(name: ButtonName, classes: "align-self-center-class");
            Ui.Px(holder, "marginRight", 8);
            var button = Ui.Button(Open, "sibutton navigatable buttons-button-base-default button-size-medium row-direction-normal align-items-center");
            var icon = Ui.El("UnityEngine.UIElements.Image", "unity-image margin-right-global-gap-regular game-concepts-squad-info_medium");
            Ui.Px(icon, "width", 16); Ui.Px(icon, "height", 17);
            _buttonLabel = Ui.Label("Kit Picker", "sitext label-md global-text-primary sitext-hover-cursor content-no-wrap");
            Ui.Add(button, icon);
            Ui.Add(button, _buttonLabel);
            Ui.Add(holder, button);
            Ui.Insert(corner, 0, holder);
            _button = holder;
            _buttonChosen = false;
            ButtonLook(button);
            _nextSearch = DateTime.MinValue;
            Plugin.Log.LogInfo("[native] Kit Picker button added to FM's title bar");
        }

        private static object? _buttonInner;
        private static void ButtonLook(object button)
        {
            _buttonInner = button;
            var chosen = Chosen();
            _buttonChosen = chosen;
            Ui.Text(_buttonLabel!, chosen ? "Kits set" : "Kit Picker");
            if (chosen) Ui.Bg(button, Accent); else Ui.ClearBg(button);
        }

        private static void RefreshButton()
        {
            if (_buttonInner != null && Chosen() != _buttonChosen) ButtonLook(_buttonInner);
        }

        private static bool Chosen() =>
            ScreenWatch.Choice is { } c && c.Opponent == ScreenWatch.Current.Opponent && c.Any;

        // ── the picker ──────────────────────────────────────────────────

        private static void Open()
        {
            try
            {
                if (!ScreenWatch.Showing()) return;
                var root = Root();
                if (root == null) return;
                _shown = ScreenWatch.Current;
                var c = ScreenWatch.Choice;
                var same = c != null && c.Opponent == _shown.Opponent;
                _my = same ? c!.My + 1 : 0;
                _opp = same ? c!.Opp + 1 : 0;
                // a keeper kit chosen before that is no longer offered (FM's / a drawn one, once the club has its own) → Auto
                _myGk = same && Offered(_shown.MyGkHas, c!.MyGk) ? c.MyGk + 1 : 0;
                _oppGk = same && Offered(_shown.OppGkHas, c!.OppGk) ? c.OppGk + 1 : 0;
                _gk = false;
                Names(root);

                if (_overlay != null) Ui.Detach(_overlay);
                _overlay = Ui.El(name: OverlayName, classes: "position-absolute justify-content-center align-items-center");
                foreach (var side in new[] { "left", "top", "right", "bottom" }) Ui.Px(_overlay, side, 0);
                Ui.Bg(_overlay, Native.Rgb(0, 0, 0), 0.62f);
                _panel = Ui.El(classes: "midnight-background-colour");
                Ui.Px(_panel, "width", 1240);
                Ui.Pad(_panel, 0);
                Ui.Radius(_panel, 14);
                Ui.Border(_panel, 1, Native.Rgb(60, 70, 96));
                Ui.Add(_overlay, _panel);
                Ui.Add(root, _overlay);
                Build();
                Plugin.Log.LogInfo("[native] Kit Picker opened");
            }
            catch (Exception e) { Plugin.Log.LogError("[native] opening the Kit Picker failed: " + (e.InnerException ?? e)); }
        }

        private static void Close(bool ready)
        {
            if (ready)
            {
                ScreenWatch.Choice = new KitChoice
                {
                    Opponent = _shown.Opponent, MyTeam = _shown.MyTeam, My = _my - 1, Opp = _opp - 1, MyGk = _myGk - 1, OppGk = _oppGk - 1,
                };
                ScreenWatch.ChoiceUsed = false;
                Plugin.Log.LogInfo($"[picker] Ready: my team {Labels[_my]} (goalkeeper {GkLabel(_myGk, _shown.MyGk)}), opponent ({_shown.Opponent}) {Labels[_opp]} (goalkeeper {GkLabel(_oppGk, _shown.OppGk)}) — applied when the match loads");
            }
            if (_overlay != null) Ui.Detach(_overlay);
            _overlay = null; _panel = null;
            if (_buttonInner != null) ButtonLook(_buttonInner);
        }

        /// <summary>
        /// From FM's title bar: both clubs' names ("Hapoel Ramat-Gan vs Maccabi Haifa",
        /// home first; NextMatchLocation 2 = we're away), the competition and the date / time.
        /// </summary>
        private static void Names(object root)
        {
            _myName = "Your team"; _oppName = "Opponent"; _competition = ""; _when = "";
            var bar = Ui.Find(root, e => Ui.Name(e) == "TeamSelectionTitleBar");
            if (bar == null) return;
            var title = Ui.Find(bar, e => Ui.HasClass(e, "thematic-lg") && (UiTree.Text(e) ?? "").Contains(" vs "));
            var parts = (title == null ? null : UiTree.Text(title))?.Split(new[] { " vs " }, StringSplitOptions.None);
            if (parts?.Length == 2 && _shown.Location is 1 or 2)
                (_myName, _oppName) = _shown.Location == 2 ? (parts[1].Trim(), parts[0].Trim()) : (parts[0].Trim(), parts[1].Trim());
            if (Ui.Find(bar, e => Ui.Name(e) == "FixtureDateTime") is { } info)
            {
                var texts = Ui.FindAll(info, e => Ui.HasClass(e, "global-text-secondary")).Select(e => Strip(UiTree.Text(e))).Where(t => t.Length > 0).ToList();
                if (texts.Count > 0) { _competition = texts[0]; _when = string.Join("  ·  ", texts.Skip(1)); }
            }
        }

        private static string Strip(string? t) => t == null ? "" : System.Text.RegularExpressions.Regex.Replace(t, "<[^>]+>", "").Trim();

        private sealed class SideInfo
        {
            public string Name = "";
            public long Team;
            public KitLook?[] Kits = null!;
            public bool[] Has = null!;
            public int Sel;
            public Action<int> Pick = null!;
            public uint Colour;
            public bool Gk;
        }

        private static (SideInfo home, SideInfo away) Sides()
        {
            SideInfo Mine() => _gk
                ? new SideInfo
                {
                    Name = _myName, Team = _shown.MyTeam, Kits = _shown.MyGk, Has = _shown.MyGkHas, Sel = _myGk, Gk = true,
                    Pick = k => { _myGk = k; Build(); }, Colour = _shown.MyKits[0]?.Shirt ?? Native.Rgb(90, 100, 120),
                }
                : new SideInfo
                {
                    Name = _myName, Team = _shown.MyTeam, Kits = _shown.MyKits, Has = _shown.MyHas, Sel = _my,
                    Pick = k => { _my = k; Build(); }, Colour = _shown.MyKits[0]?.Shirt ?? Native.Rgb(90, 100, 120),
                };
            SideInfo Theirs() => _gk
                ? new SideInfo
                {
                    Name = _oppName, Team = _shown.Opponent, Kits = _shown.OppGk, Has = _shown.OppGkHas, Sel = _oppGk, Gk = true,
                    Pick = k => { _oppGk = k; Build(); }, Colour = _shown.OppKits[0]?.Shirt ?? Native.Rgb(90, 100, 120),
                }
                : new SideInfo
                {
                    Name = _oppName, Team = _shown.Opponent, Kits = _shown.OppKits, Has = _shown.OppHas, Sel = _opp,
                    Pick = k => { _opp = k; Build(); }, Colour = _shown.OppKits[0]?.Shirt ?? Native.Rgb(90, 100, 120),
                };
            return _shown.Location == 2 ? (Theirs(), Mine()) : (Mine(), Theirs());
        }

        /// <summary>
        /// (Re)builds the window for the current selection — laid out like FMKitSwitcher's
        /// on FM26 (the user's reference): a header with the competition, a stage with each
        /// club's chosen kit big on its colours (home left, away right) and the fixture
        /// between them, each club's kits as tiles below, and Restore all / Confirm kits.
        /// </summary>
        private static void Build()
        {
            var panel = _panel!;
            Ui.Clear(panel);
            var (home, away) = Sides();

            // header
            var head = Ui.El(classes: "row-direction-normal align-items-center");
            Ui.Pad(head, 14);
            Ui.Px(head, "paddingLeft", 20);
            var title = Ui.El(classes: "row-direction-normal align-items-center");
            var icon = Ui.El("UnityEngine.UIElements.Image", "unity-image game-concepts-squad-info_medium");
            Ui.Px(icon, "width", 22); Ui.Px(icon, "height", 22); Ui.Px(icon, "marginRight", 10);
            Ui.Add(title, icon);
            Ui.Add(title, Ui.Label("KIT PICKER", "sitext global-text-primary thematic-lg"));
            Ui.Px(title, "width", 300);
            Ui.Add(head, title);
            var mid = Ui.El(classes: "flex-grow-class row-direction-normal align-items-center justify-content-center");
            if (Ui.Texture(KitImages.CompLogoOf(_shown.Competition)) is { } compTex)
            {
                var logo = Ui.El("UnityEngine.UIElements.Image");
                Ui.Set(logo, "image", compTex);
                Ui.Set(logo, "scaleMode", Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2));
                Ui.Px(logo, "width", 34); Ui.Px(logo, "height", 34); Ui.Px(logo, "marginRight", 10);
                Ui.Add(mid, logo);
            }
            Ui.Add(mid, Ui.Label(_competition.Length > 0 ? _competition.ToUpperInvariant() : " ", "sitext global-text-primary heading-small-16px"));
            Ui.Add(head, mid);
            var right = Ui.El(classes: "row-direction-normal justify-content-end");
            Ui.Px(right, "width", 300);
            var close = Ui.Button(() => Close(false), "sibutton buttons-button-base-default button-size-medium");
            Ui.Add(close, Ui.Label("X", "sitext label-md global-text-primary"));
            Ui.Add(right, close);
            Ui.Add(head, right);
            Ui.Add(panel, head);

            // Outfield players | Goalkeepers
            var tabs = Ui.El(classes: "row-direction-normal justify-content-center");
            Ui.Px(tabs, "paddingBottom", 12);
            Ui.Add(tabs, Tab("Outfield players", !_gk, () => { _gk = false; Build(); }));
            Ui.Add(tabs, Tab("Goalkeepers", _gk, () => { _gk = true; Build(); }));
            Ui.Add(panel, tabs);

            // the stage: home kit | fixture | away kit
            var stage = Ui.El(classes: "row-direction-normal");
            Ui.Px(stage, "height", 400);
            Ui.Bg(stage, Native.Rgb(0, 0, 0), 0.25f);
            Ui.Add(stage, Stage(home));
            Ui.Add(stage, Fixture(home, away));
            Ui.Add(stage, Stage(away));
            Ui.Add(panel, stage);

            // each club's kits
            var bottom = Ui.El(classes: "row-direction-normal");
            Ui.Px(bottom, "minHeight", 200);
            Ui.Add(bottom, Tiles(home));
            var divider = Ui.El();
            Ui.Px(divider, "width", 1);
            Ui.Bg(divider, Native.Rgb(70, 80, 104));
            Ui.Add(bottom, divider);
            Ui.Add(bottom, Tiles(away));
            Ui.Add(panel, bottom);

            // footer
            var foot = Ui.El(classes: "row-direction-normal align-items-center");
            Ui.Pad(foot, 16);
            Ui.Px(foot, "paddingLeft", 20);
            Ui.Bg(foot, Native.Rgb(0, 0, 0), 0.18f);
            Ui.Add(foot, Ui.Label("Applies to this match only", "sitext body-regular-14px-regular global-text-secondary"));
            Ui.Add(foot, Ui.El(classes: "flex-grow-class"));
            var restore = Ui.Button(() => { _my = 0; _opp = 0; _myGk = 0; _oppGk = 0; Build(); }, "sibutton buttons-button-base-default button-size-medium");
            Ui.Add(restore, Ui.Label("Restore all", "sitext label-md global-text-primary"));
            Ui.Px(restore, "marginRight", 10);
            Ui.Add(foot, restore);
            var confirm = Ui.Button(() => Close(true), "sibutton buttons-button-base-default button-size-medium");
            Ui.Bg(confirm, Accent);
            Ui.Add(confirm, Ui.Label("Confirm kits", "sitext label-md white"));
            Ui.Add(foot, confirm);
            Ui.Add(panel, foot);
        }

        /// <summary>One half of the Outfield players / Goalkeepers switch.</summary>
        private static object Tab(string text, bool on, Action go)
        {
            var b = Ui.Button(go, "sibutton buttons-button-base-default button-size-medium");
            Ui.Px(b, "width", 180);
            Ui.Px(b, "marginLeft", 4); Ui.Px(b, "marginRight", 4);
            if (on) Ui.Bg(b, Accent);
            Ui.Add(b, Ui.Label(text, on ? "sitext label-md white" : "sitext label-md global-text-secondary"));
            return b;
        }

        /// <summary>One club's half of the stage: its chosen kit, big, on its colour, with ‹ ›.</summary>
        private static object Stage(SideInfo side)
        {
            var col = Ui.El(classes: "flex-grow-class align-items-center justify-content-center");
            Ui.Bg(col, side.Colour, 0.30f);
            var row = Ui.El(classes: "row-direction-normal align-items-center justify-content-center");
            Ui.Add(row, Arrow("‹", () => side.Pick(Step(side.Sel, -1, side.Has))));
            var big = Ui.El(classes: "align-items-center justify-content-center");
            Ui.Px(big, "width", 300); Ui.Px(big, "height", 300);
            Ui.Px(big, "marginLeft", 18); Ui.Px(big, "marginRight", 18);
            Kit(big, side.Team, side.Sel, side.Kits, 300, side.Gk);
            Ui.Add(row, big);
            Ui.Add(row, Arrow("›", () => side.Pick(Step(side.Sel, 1, side.Has))));
            Ui.Add(col, row);
            var label = Ui.Label(side.Sel == 0 ? "Auto — FM decides"
                : side.Gk ? (side.Sel > 3 ? GkLabel(side.Sel, side.Kits) + " — goalkeeper kit" : GkLabels[side.Sel] + " goalkeeper kit")
                : Labels[side.Sel] + " kit", "sitext global-text-primary heading-small-16px");
            Ui.Px(label, "marginTop", 10);
            Ui.Add(col, label);
            return col;
        }

        /// <summary>The middle of the stage: both crests, "VS", both names, the date and time.</summary>
        private static object Fixture(SideInfo home, SideInfo away)
        {
            var col = Ui.El(classes: "align-items-center justify-content-center");
            Ui.Px(col, "width", 300);
            var crests = Ui.El(classes: "row-direction-normal align-items-center justify-content-center");
            Ui.Add(crests, Crest(home.Team));
            var vs = Ui.Label("VS", "sitext global-text-secondary thematic-lg");
            Ui.Px(vs, "marginLeft", 18); Ui.Px(vs, "marginRight", 18);
            Ui.Add(crests, vs);
            Ui.Add(crests, Crest(away.Team));
            Ui.Add(col, crests);
            var names = Ui.El(classes: "row-direction-normal justify-content-center");
            Ui.Px(names, "marginTop", 12);
            foreach (var (s, i) in new[] { (home, 0), (away, 1) })
            {
                var n = Ui.El(classes: "align-items-center");
                Ui.Px(n, "width", 140);
                Ui.Add(n, Ui.Label(s.Name.ToUpperInvariant(), "sitext global-text-primary heading-small-16px"));
                Ui.Add(names, n);
            }
            Ui.Add(col, names);
            if (_when.Length > 0)
            {
                var box = Ui.El(classes: "align-items-center");
                Ui.Px(box, "marginTop", 18);
                Ui.Pad(box, 10);
                Ui.Radius(box, 8);
                Ui.Bg(box, Native.Rgb(0, 0, 0), 0.35f);
                Ui.Border(box, 1, Native.Rgb(70, 80, 104));
                Ui.Add(box, Ui.Label(_when, "sitext body-regular-14px-regular global-text-primary"));
                Ui.Add(col, box);
            }
            return col;
        }

        /// <summary>A club's crest from the graphics folder's logo packs, or nothing.</summary>
        private static object Crest(long team)
        {
            var holder = Ui.El(classes: "align-items-center justify-content-center");
            Ui.Px(holder, "width", 72); Ui.Px(holder, "height", 72);
            var tex = Ui.Texture(KitImages.LogoOf(team));
            if (tex != null)
            {
                var img = Ui.El("UnityEngine.UIElements.Image");
                Ui.Set(img, "image", tex);
                Ui.Set(img, "scaleMode", Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2));
                Ui.Px(img, "width", 72); Ui.Px(img, "height", 72);
                Ui.Add(holder, img);
            }
            return holder;
        }

        /// <summary>A club's kits as tiles: its name on a bar of its colour, Auto + Home / Away / Third, IN USE on the chosen one.</summary>
        private static object Tiles(SideInfo side)
        {
            var col = Ui.El(classes: "flex-grow-class");
            Ui.Pad(col, 18);
            var head = Ui.El(classes: "row-direction-normal align-items-center");
            var bar = Ui.El();
            Ui.Px(bar, "width", 4); Ui.Px(bar, "height", 18); Ui.Px(bar, "marginRight", 10);
            Ui.Bg(bar, side.Colour);
            Ui.Add(head, bar);
            Ui.Add(head, Ui.Label(side.Name.ToUpperInvariant(), "sitext global-text-primary heading-small-16px"));
            Ui.Add(head, Ui.El(classes: "flex-grow-class"));
            var count = side.Has.Count(h => h);
            var fromFm = side.Gk ? side.Has.Take(3).Count(h => h) : 0;
            var club = side.Gk ? side.Kits.Skip(3).Count(k => k?.Source == "k3d") : 0;
            var altCount = count - fromFm - club;
            var gkNote = club > 0 && fromFm == 0 && altCount <= 0 ? $"the club's {club} keeper kit{(club == 1 ? "" : "s")}"
                : $"{fromFm} from FM{(club > 0 ? " + the club's" : "")} + {altCount} alternative{(altCount == 1 ? "" : "s")}";
            Ui.Add(head, Ui.Label(side.Gk ? gkNote : $"{1 + count} kits",
                "sitext body-small-12px-regular global-text-secondary"));
            Ui.Add(col, head);

            var row = Ui.El(classes: "row-direction-normal");
            Ui.Px(row, "marginTop", 14);
            // as many tiles as fit the half (the goalkeepers can have seven)
            var shown = 1 + side.Has.Count(h => h);
            var tileW = Math.Min(104f, 560f / shown - 10f);
            var artSize = Math.Min(76f, tileW - 20f);
            for (var i = 0; i <= side.Has.Length; i++)
            {
                var k = i;
                if (i > 0 && !side.Has[i - 1]) continue;
                var selected = i == side.Sel;
                var tile = Ui.Button(() => side.Pick(k), "sibutton align-items-center");
                Ui.Px(tile, "width", tileW); Ui.Px(tile, "height", 112); Ui.Px(tile, "marginRight", 10);
                Ui.Pad(tile, 6);
                Ui.Radius(tile, 10);
                Ui.Bg(tile, Native.Rgb(255, 255, 255), selected ? 0.10f : 0.04f);
                Ui.Border(tile, selected ? 2 : 1, selected ? side.Colour == 0 ? Accent : Brighten(side.Colour) : Native.Rgb(70, 80, 104));
                var art = Ui.El(classes: "align-items-center justify-content-center");
                Ui.Px(art, "width", artSize); Ui.Px(art, "height", artSize);
                Kit(art, side.Team, i, side.Kits, artSize, side.Gk);
                Ui.Add(tile, art);
                Ui.Add(tile, Ui.Label(side.Gk ? GkLabel(i, side.Kits) : Labels[i], selected ? "sitext label-md global-text-primary" : "sitext body-small-12px-regular global-text-secondary"));
                if (selected)
                {
                    var badge = Ui.Label("IN USE", "sitext body-small-12px-regular white");
                    Ui.Absolute(badge);
                    Ui.Px(badge, "left", 6); Ui.Px(badge, "top", 6);
                    Ui.Px(badge, "paddingLeft", 5); Ui.Px(badge, "paddingRight", 5);
                    Ui.Radius(badge, 4);
                    Ui.Bg(badge, Native.Rgb(40, 150, 80));
                    Ui.Add(tile, badge);
                }
                Ui.Add(row, tile);
            }
            Ui.Add(col, row);
            if (side.Gk && count == 0)
            {
                var wait = Ui.Label("Waiting for FM's goalkeeper kits…", "sitext body-small-12px-regular global-text-secondary");
                Ui.Px(wait, "marginTop", 8);
                Ui.Add(col, wait);
            }
            return col;
        }

        /// <summary>A colour light enough to show as a border on FM's dark panel.</summary>
        private static uint Brighten(uint c)
        {
            int r = Native.R(c), g = Native.G(c), b = Native.B(c);
            if (r * 299 + g * 587 + b * 114 > 90_000) return c;
            return Native.Rgb(Math.Min(255, r + 110), Math.Min(255, g + 110), Math.Min(255, b + 110));
        }

        private static object Arrow(string glyph, Action go)
        {
            var b = Ui.Button(go, "sibutton buttons-button-base-default button-size-medium");
            Ui.Px(b, "width", 40);
            Ui.Add(b, Ui.Label(glyph, "sitext global-text-primary thematic-lg"));
            return b;
        }

        /// <summary>
        /// A kit in a box: its picture when the kits folder has one, else a shirt drawn in its
        /// colours (ShirtArt — goalkeeper kits always: FM keeps only their colours), or AUTO.
        /// </summary>
        private static void Kit(object box, long team, int sel, KitLook?[] kits, float size, bool gk = false)
        {
            if (sel == 0)
            {
                Ui.Add(box, Ui.Label("AUTO", "sitext global-text-secondary heading-small-16px"));
                return;
            }
            var tex = Ui.Texture(gk ? KitImages.GkPathOf(team, sel - 1) : KitImages.PathOf(team, sel - 1));
            if (tex != null)
            {
                var img = Ui.El("UnityEngine.UIElements.Image");
                Ui.Set(img, "image", tex);
                Ui.Set(img, "scaleMode", Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2)); // ScaleToFit
                Ui.Px(img, "width", size); Ui.Px(img, "height", size);
                Ui.Add(box, img);
                return;
            }
            var look = kits[sel - 1];
            var art = look == null ? null : Ui.Texture(ShirtArt.PathFor(look));
            if (look == null || art == null)
            {
                Ui.Add(box, Ui.Label("?", "sitext global-text-secondary heading-small-16px"));
                return;
            }
            var holder = Ui.El();
            Ui.Px(holder, "width", size); Ui.Px(holder, "height", size);
            var shirt = Ui.El("UnityEngine.UIElements.Image");
            Ui.Set(shirt, "image", art);
            Ui.Set(shirt, "scaleMode", Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2));
            Ui.Px(shirt, "width", size); Ui.Px(shirt, "height", size);
            Ui.Add(holder, shirt);
            // A shirt from the club's texture carries its own crest and sponsor (and no front number).
            if (ShirtArt.Textured(look)) { Ui.Add(box, holder); return; }
            // FM's layout: the club's crest on the left breast (the viewer's right), the number below the collar
            if (Ui.Texture(KitImages.LogoOf(team)) is { } crestTex)
            {
                var crest = Ui.El("UnityEngine.UIElements.Image");
                Ui.Set(crest, "image", crestTex);
                Ui.Set(crest, "scaleMode", Enum.ToObject(Refl.FindType("UnityEngine.ScaleMode")!, 2));
                Ui.Absolute(crest);
                Ui.Px(crest, "left", size * 0.585f); Ui.Px(crest, "top", size * 0.235f);
                Ui.Px(crest, "width", size * 0.11f); Ui.Px(crest, "height", size * 0.11f);
                Ui.Add(holder, crest);
            }
            var num = Ui.El(classes: "align-items-center");
            Ui.Absolute(num);
            Ui.Px(num, "left", 0); Ui.Px(num, "top", size * 0.37f); Ui.Px(num, "width", size);
            var label = Ui.Label(gk ? "1" : "10", "sitext");
            Ui.Px(label, "fontSize", Math.Max(11, size * 0.2f));
            Ui.Color(label, look.Number);
            Ui.Add(num, label);
            Ui.Add(holder, num);
            Ui.Add(box, holder);
        }

        private static bool Offered(bool[] has, int kit) => kit >= 0 && kit < has.Length && has[kit];

        private static int Step(int sel, int dir, bool[] has)
        {
            var n = has.Length + 1;
            for (var i = 1; i <= n; i++)
            {
                var k = ((sel + dir * i) % n + n) % n;
                if (k == 0 || has[k - 1]) return k;
            }
            return sel;
        }
    }

    /// <summary>UI Toolkit by name: elements, FM classes, inline styles, textures and click callbacks.</summary>
    internal static class Ui
    {
        private static readonly Dictionary<string, Type> Types = new();
        private static readonly List<object> KeepAlive = new();
        private static readonly Dictionary<string, object?> Textures = new();

        public static Type T(string name)
        {
            if (Types.TryGetValue(name, out var t)) return t;
            t = Refl.FindType(name) ?? throw new InvalidOperationException("type not found: " + name);
            return Types[name] = t;
        }

        private static Type VE => T("UnityEngine.UIElements.VisualElement");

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

        public static object Label(string text, string classes)
        {
            var l = Activator.CreateInstance(T("UnityEngine.UIElements.Label"), text)!;
            Prepare(l, classes, null);
            return l;
        }

        public static void Text(object label, string text) => Set(label, "text", text);

        /// <summary>A UI Toolkit Button running the action when clicked.</summary>
        public static object Button(Action onClick, string classes)
        {
            Action safe = () =>
            {
                try { onClick(); }
                catch (Exception e) { Plugin.Log.LogError("[native] click failed: " + (e.InnerException ?? e)); }
            };
            KeepAlive.Add(safe);
            var conv = T("Il2CppSystem.Action").GetMethod("op_Implicit", new[] { typeof(Action) })!;
            var il2cppAction = conv.Invoke(null, new object[] { safe });
            var b = Activator.CreateInstance(T("UnityEngine.UIElements.Button"), il2cppAction)!;
            Prepare(b, classes, null);
            return b;
        }

        public static void Add(object parent, object child) => VE.GetMethod("Add", new[] { VE })!.Invoke(parent, new[] { child });
        public static void Insert(object parent, int i, object child) => VE.GetMethod("Insert", new[] { typeof(int), VE })!.Invoke(parent, new[] { i, child });
        public static void Clear(object e) => VE.GetMethod("Clear", Type.EmptyTypes)!.Invoke(e, null);
        public static void Detach(object e) { try { VE.GetMethod("RemoveFromHierarchy", Type.EmptyTypes)!.Invoke(e, null); } catch { } }
        public static bool Attached(object e) { try { return Refl.Get(e, "panel") != null; } catch { return false; } }

        /// <summary>The native pointer — two wrappers of one element compare equal by it.</summary>
        public static IntPtr Ptr(object? e) => e != null && Refl.Get(e, "Pointer") is IntPtr p ? p : IntPtr.Zero;

        /// <summary>
        /// On screen: neither it nor an ancestor is display:none, hidden or fully transparent.
        /// FM keeps a screen it left in the tree (the match screen under the half-time tactics),
        /// still laid out where it was.
        /// </summary>
        public static bool Shown(object e)
        {
            try
            {
                var cur = (object?)e;
                for (var up = 0; cur != null && up < 80; up++, cur = Refl.Get(cur, "parent"))
                {
                    var rs = Refl.Get(cur, "resolvedStyle");
                    if (rs == null) continue;
                    if (Convert.ToInt32(Refl.Get(rs, "display") ?? 0) == 1) return false;    // DisplayStyle.None
                    if (Convert.ToInt32(Refl.Get(rs, "visibility") ?? 0) == 1) return false; // Visibility.Hidden
                    if (Convert.ToSingle(Refl.Get(rs, "opacity") ?? 1f) <= 0.01f) return false;
                }
                return true;
            }
            catch { return true; }
        }
        public static string Name(object e) => Refl.Get(e, "name") as string ?? "";
        public static bool HasClass(object e, string c) => (bool)(Call(e, "ClassListContains", c) ?? false);

        public static object? First(object e)
        {
            var count = Convert.ToInt32(Refl.Get(e, "childCount") ?? 0);
            return count == 0 ? null : VE.GetMethod("ElementAt", new[] { typeof(int) })!.Invoke(e, new object[] { 0 });
        }

        /// <summary>Every element under root that matches (depth-first, capped).</summary>
        public static List<object> FindAll(object root, Func<object, bool> match, int max = 20000)
        {
            var found = new List<object>();
            Find(root, e => { if (match(e)) found.Add(e); return false; }, max);
            return found;
        }

        public static object? Last(object e)
        {
            var count = Convert.ToInt32(Refl.Get(e, "childCount") ?? 0);
            return count == 0 ? null : VE.GetMethod("ElementAt", new[] { typeof(int) })!.Invoke(e, new object[] { count - 1 });
        }

        private static object? Call(object o, string method, string arg)
        {
            try { return o.GetType().GetMethod(method, new[] { typeof(string) })?.Invoke(o, new object[] { arg }); }
            catch { return null; }
        }

        public static void Set(object o, string prop, object? v) => o.GetType().GetProperty(prop)!.SetValue(o, v);
        public static object Style(object e) => Refl.Get(e, "style")!;

        public static object StyleFloat(float v) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleFloat"), v)!;
        public static void Opacity(object e, float v) => Set(Style(e), "opacity", StyleFloat(v));
        private static object StyleLength(float v) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleLength"), v)!;
        private static object UColor(uint rgb, float a) => Activator.CreateInstance(T("UnityEngine.Color"), Native.R(rgb) / 255f, Native.G(rgb) / 255f, Native.B(rgb) / 255f, a)!;
        private static object StyleColor(uint rgb, float a) => Activator.CreateInstance(T("UnityEngine.UIElements.StyleColor"), UColor(rgb, a))!;

        public static void Px(object e, string prop, float v) => Set(Style(e), prop, StyleLength(v));

        /// <summary>A length in percent of the parent (Length + LengthUnit.Percent).</summary>
        public static void Pct(object e, string prop, float v)
        {
            var length = Activator.CreateInstance(T("UnityEngine.UIElements.Length"), v, Enum.ToObject(T("UnityEngine.UIElements.LengthUnit"), 1))!;
            Set(Style(e), prop, Activator.CreateInstance(T("UnityEngine.UIElements.StyleLength"), length)!);
        }

        /// <summary>Text centred in its box (unityTextAlign = MiddleCenter).</summary>
        public static void CenterText(object e)
        {
            try
            {
                var anchor = T("UnityEngine.TextAnchor");
                var styleEnum = T("UnityEngine.UIElements.StyleEnum`1").MakeGenericType(anchor);
                Set(Style(e), "unityTextAlign", Activator.CreateInstance(styleEnum, Enum.ToObject(anchor, 4))!); // MiddleCenter
            }
            catch { }
        }
        public static void Bg(object e, uint rgb, float a = 1) => Set(Style(e), "backgroundColor", StyleColor(rgb, a));
        public static void Color(object e, uint rgb) => Set(Style(e), "color", StyleColor(rgb, 1));

        public static void ClearBg(object e)
        {
            var keyword = Enum.ToObject(T("UnityEngine.UIElements.StyleKeyword"), 1); // Null — back to the stylesheet's
            Set(Style(e), "backgroundColor", Activator.CreateInstance(T("UnityEngine.UIElements.StyleColor"), keyword));
        }

        /// <summary>position: absolute, inline (StyleEnum&lt;Position&gt;) — FM's position-absolute class may not reach every panel.</summary>
        public static void Absolute(object e)
        {
            try
            {
                var posType = T("UnityEngine.UIElements.Position");
                var styleEnum = T("UnityEngine.UIElements.StyleEnum`1").MakeGenericType(posType);
                var value = Activator.CreateInstance(styleEnum, Enum.ToObject(posType, 1))!; // Absolute
                Set(Style(e), "position", value);
            }
            catch (Exception ex) { Plugin.Log.LogInfo("[native] inline position:absolute unavailable (" + (ex.InnerException ?? ex).Message + ") — FM's class only"); }
        }

        public static void Pad(object e, float v)
        {
            foreach (var s in new[] { "paddingLeft", "paddingRight", "paddingTop", "paddingBottom" }) Px(e, s, v);
        }

        public static void Radius(object e, float v)
        {
            foreach (var s in new[] { "borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius" }) Px(e, s, v);
        }

        public static void Border(object e, float width, uint rgb)
        {
            var st = Style(e);
            foreach (var s in new[] { "Top", "Left", "Right", "Bottom" })
            {
                Set(st, $"border{s}Width", StyleFloat(width));
                Set(st, $"border{s}Color", StyleColor(rgb, 1));
            }
        }

        /// <summary>A PNG as a Texture2D (cached; kept alive here), or null.</summary>
        public static object? Texture(string? path)
        {
            if (path == null) return null;
            // A cached texture can be gone: Unity unloads unreferenced assets when a scene loads
            // (0.6.6's line-up shirts showed nothing). Only a live one is reused.
            if (Textures.TryGetValue(path, out var cached) && (cached == null || Alive(cached))) return cached;
            object? tex = null;
            try
            {
                var bytes = File.ReadAllBytes(path);
                tex = Activator.CreateInstance(T("UnityEngine.Texture2D"), 2, 2)!;
                var arrType = T("Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStructArray`1").MakeGenericType(typeof(byte));
                var arr = Activator.CreateInstance(arrType, bytes)!;
                var load = T("UnityEngine.ImageConversion").GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .First(m => m.Name == "LoadImage" && m.GetParameters().Length == 2);
                if (!(bool)load.Invoke(null, new[] { tex, arr })!) tex = null;
                else Set(tex, "hideFlags", Enum.ToObject(T("UnityEngine.HideFlags"), 32)); // DontUnloadUnusedAsset
            }
            catch (Exception e) { Plugin.Log.LogWarning($"[native] kit picture {Path.GetFileName(path)}: {(e.InnerException ?? e).Message}"); tex = null; }
            Textures[path] = tex;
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
}
