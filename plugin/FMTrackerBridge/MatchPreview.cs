using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// 0.10: the app inside FM's line-up screen. On the pre-match Team
    /// Selection screen a "Match Data" button sits in FM's title bar (beside
    /// Instant Result, and beside FMKitPicker's "Kit Picker" when that is
    /// installed); it opens a panel over FM with what the app knows about
    /// the next opponent — the forecast, head-to-head, their scorers against
    /// you, the table, how they line up, your best players against them,
    /// milestones within reach — and the scouting report's points, with a
    /// button to have Claude write one (GET /api/plugin/pre-match,
    /// POST /api/plugin/scouting-report; the rows come ready-made from
    /// src/gamePanel.ts). The data is fetched as soon as the screen opens,
    /// so the panel is usually ready by the time it's clicked.
    ///
    /// Read-only: nothing in the game changes. The screen is recognised the
    /// way FMKitPicker does it (PrimaryTabString "Team Selection" with the
    /// continue button in SubmitTeam), the opponent from FM's bindings
    /// (Human/Team/NextMatchOpponent), or else the title bar's "A vs B".
    /// </summary>
    internal static class MatchPreview
    {
        private const string ButtonName = "fmtracker-matchdata-button", OverlayName = "fmtracker-matchdata-overlay";

        internal static TrackerClient? Client;
        internal static string SaveName = "";
        internal static bool AutoOpen;
        /// <summary>false = only the pop-ups (GameToasts) run on this hook, no button.</summary>
        internal static bool Enabled = true;

        private static volatile bool _toggleRequested;
        private static volatile bool _matchRunning;
        private static IntPtr _tree;
        private static DateTime _lastCheck = DateTime.MinValue, _lastRead = DateTime.MinValue, _nextSearch = DateTime.MinValue;
        private static bool _onScreen, _failedLogged, _autoOpenedFor;

        // What's on screen, and what was fetched for it (written by the fetch task, read on the game thread).
        private static string _opponent = "", _venue = "", _shownKey = "";
        private static volatile string? _panelJson, _error;
        private static volatile bool _loading, _writing, _dirty;

        private static object? _button, _overlay, _panel;

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        public static void Install(Harmony harmony, int key)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Match Data panel: SI.Bindable.Bindings.Update not found — no in-game panel");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(MatchPreview).GetMethod(nameof(OnUiFrame), BindingFlags.Static | BindingFlags.NonPublic)));

            // While a match plays, the game-world tree behind it still says Team Selection
            // (FMKitPicker found this) — the 3D match starting hides the button until FM
            // shows another screen.
            var builder = Refl.FindType("FM.Match.Match3DBuilder")?
                .GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.DeclaredOnly)
                .FirstOrDefault(m => m.Name == "Initialise" && m.GetParameters().Length == 1);
            if (builder != null)
            {
                try { harmony.Patch(builder, postfix: new HarmonyMethod(typeof(MatchPreview).GetMethod(nameof(OnMatchStarts), BindingFlags.Static | BindingFlags.NonPublic))); }
                catch (Exception e) { Plugin.Log.LogWarning("Match Data panel: couldn't hook the match start: " + e.Message); }
            }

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
                }) { IsBackground = true, Name = "FMTrackerBridge match-data key" }.Start();
            }
            Plugin.Log.LogInfo(Enabled
                ? $"Match Data panel armed (Team Selection button{(key > 0 ? $", key 0x{key:X2}" : "")}{(AutoOpen ? ", opens by itself" : "")}; in-game pop-ups {(GameToasts.Enabled ? "on" : "off")})"
                : "In-game pop-ups armed (Match Data button off)");
        }

        private static void OnMatchStarts() => _matchRunning = true;

        private static void OnUiFrame(object __instance)
        {
            GameToasts.Tick();
            if (!Enabled || !Check(__instance)) return;
            try { Tick(_onScreen && !_matchRunning); }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError("[match data] the in-game panel failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>Reads the screen state (throttled); true when this frame was the check of the tab tree.</summary>
        private static bool Check(object tree)
        {
            try
            {
                var now = DateTime.Now;
                if ((now - _lastCheck).TotalMilliseconds < 400) return false;
                var ptr = Refl.Get(tree, "Pointer") is IntPtr p ? p : IntPtr.Zero;
                if (_tree != IntPtr.Zero && ptr != _tree) return false;
                var tab = BindPath.ValueAt(tree, "gameworldsubtabsandbookmarks/PrimaryTabString");
                if (tab == null) return false;
                _tree = ptr;
                _lastCheck = now;

                var on = tab == "Team Selection" && BindPath.ValueAt(tree, "continue/State") == "SubmitTeam";
                if (!on)
                {
                    _matchRunning = false;
                    _onScreen = false;
                    return true;
                }
                _onScreen = true;
                if ((now - _lastRead).TotalSeconds < 3) return true;
                _lastRead = now;
                ReadFixture(tree);
                return true;
            }
            catch (Exception e)
            {
                _lastCheck = DateTime.Now.AddSeconds(5);
                Plugin.Log.LogWarning("[match data] reading the screen failed (game unaffected): " + e.Message);
                return false;
            }
        }

        /// <summary>The next opponent and where we play; starts the fetch when it changes.</summary>
        private static void ReadFixture(object tree)
        {
            var loc = BindPath.ValueAt(tree, "Human/Team/NextMatchLocation");
            var venue = loc == "1" ? "home" : loc == "2" ? "away" : "";
            string? name = null;
            foreach (var path in new[] { "Human/Team/NextMatchOpponent/Name", "Human/Team/NextMatchOpponent/LeagueTableName", "Human/Team/NextMatchOpponent/ShortName" })
            {
                name = BindPath.ValueAt(tree, path)?.Trim();
                if (!string.IsNullOrEmpty(name)) break;
            }
            if (string.IsNullOrEmpty(name)) name = FromTitleBar(venue);
            if (string.IsNullOrEmpty(name)) return;

            var key = name + "|" + venue;
            if (key == _shownKey) return;
            _shownKey = key;
            _opponent = name!;
            _venue = venue;
            _autoOpenedFor = false;
            Plugin.Log.LogInfo($"[match data] Team Selection before {(venue == "away" ? "away at" : "a match against")} {name} — fetching the app's data");
            Fetch(false);
        }

        /// <summary>FM's title bar reads "Home Club vs Away Club"; NextMatchLocation says which side is ours.</summary>
        private static string? FromTitleBar(string venue)
        {
            var root = GameUi.Root();
            var bar = root == null ? null : GameUi.Find(root, e => GameUi.Name(e) == "TeamSelectionTitleBar");
            if (bar == null) return null;
            var title = GameUi.Find(bar, e => GameUi.HasClass(e, "thematic-lg") && (GameUi.TextOf(e) ?? "").Contains(" vs "));
            var parts = (title == null ? null : GameUi.TextOf(title))?.Split(new[] { " vs " }, StringSplitOptions.None);
            if (parts?.Length != 2) return null;
            return venue == "away" ? parts[0].Trim() : venue == "home" ? parts[1].Trim() : null;
        }

        private static void Fetch(bool writeScouting)
        {
            var client = Client;
            if (client == null) { _error = "Server.Token isn't set in the plugin's config"; _dirty = true; return; }
            var opponent = _opponent;
            var venue = _venue;
            var key = opponent + "|" + venue;
            if (writeScouting) _writing = true; else { _loading = true; _panelJson = null; _error = null; }
            _dirty = true;
            Task.Run(async () =>
            {
                var (ok, body) = writeScouting
                    ? await client.PostScoutingAsync(opponent, venue, SaveName).ConfigureAwait(false)
                    : await client.GetPreMatchAsync(opponent, venue, SaveName).ConfigureAwait(false);
                if (key != _opponent + "|" + _venue) return; // the screen moved on to another fixture
                if (ok) { _panelJson = body; _error = null; }
                else if (writeScouting) Plugin.Log.LogWarning("[match data] scouting report: " + body);
                else _error = body;
                if (writeScouting) _writing = false; else _loading = false;
                _dirty = true;
            });
        }

        // ── on the game's thread ─────────────────────────────────────────

        private static void Tick(bool showing)
        {
            if (!showing)
            {
                if (_overlay != null) Close();
                if (_button != null) { GameUi.Detach(_button); _button = null; }
                _toggleRequested = false;
                return;
            }
            EnsureButton();
            if (_toggleRequested) { _toggleRequested = false; if (_overlay != null) Close(); else Open(); }
            if (AutoOpen && !_autoOpenedFor && _panelJson != null && _overlay == null) { _autoOpenedFor = true; Open(); }
            if (_overlay != null && _dirty) Build();
        }

        private static void EnsureButton()
        {
            if (_button != null && GameUi.Attached(_button)) return;
            _button = null;
            if (DateTime.Now < _nextSearch) return;
            _nextSearch = DateTime.Now.AddSeconds(2);
            var root = GameUi.Root();
            var bar = root == null ? null : GameUi.Find(root, e => GameUi.Name(e) == "TeamSelectionTitleBar");
            var corner = bar == null ? null : GameUi.Find(bar, e => GameUi.Name(e) == "RightCorner");
            if (corner == null) return;
            if (GameUi.Find(corner, e => GameUi.Name(e) == ButtonName) is { } stale) GameUi.Detach(stale);

            var holder = GameUi.El(name: ButtonName, classes: "align-self-center-class");
            GameUi.Px(holder, "marginRight", 8);
            var button = GameUi.FmButton("Match Data", Open, out _);
            GameUi.Add(holder, button);
            GameUi.Insert(corner, 0, holder);
            _button = holder;
            _nextSearch = DateTime.MinValue;
            Plugin.Log.LogInfo("[match data] Match Data button added to FM's title bar");
        }

        private static void Open()
        {
            var root = GameUi.Root();
            if (root == null) return;
            if (_overlay != null) GameUi.Detach(_overlay);
            if (_panelJson == null && !_loading) Fetch(false); // an earlier fetch failed — try again

            _overlay = GameUi.El(name: OverlayName, classes: "position-absolute justify-content-center align-items-center");
            GameUi.Absolute(_overlay);
            foreach (var side in new[] { "left", "top", "right", "bottom" }) GameUi.Px(_overlay, side, 0);
            GameUi.JustifyCenter(_overlay);
            GameUi.Center(_overlay);
            GameUi.Bg(_overlay, GameUi.Rgb(0, 0, 0), 0.62f);

            _panel = GameUi.El(classes: "midnight-background-colour");
            GameUi.Px(_panel, "width", 760);
            var h = GameUi.Height(root);
            GameUi.Px(_panel, "maxHeight", h > 300 ? Math.Min(900, h - 120) : 800);
            GameUi.Radius(_panel, 14);
            GameUi.Border(_panel, 1, GameUi.Rgb(60, 70, 96));
            GameUi.Add(_overlay, _panel);
            GameUi.Add(root, _overlay);
            Build();
            Plugin.Log.LogInfo("[match data] panel opened");
        }

        private static void Close()
        {
            if (_overlay != null) GameUi.Detach(_overlay);
            _overlay = null; _panel = null;
        }

        private static void Build()
        {
            _dirty = false;
            if (_panel == null) return;
            GameUi.Clear(_panel);
            var model = Parse(_panelJson);

            // Header: the fixture and a close button.
            var head = GameUi.El();
            GameUi.Row(head); GameUi.Center(head); GameUi.SpaceBetween(head);
            GameUi.Pad(head, 16, 22);
            GameUi.BorderBottom(head, 1, GameUi.Rgb(60, 70, 96));
            var titles = GameUi.El();
            GameUi.Shrink(titles, 1);
            var eyebrow = GameUi.Label("MATCH DATA · FM STATS TRACKER", "sitext label-sm global-text-secondary content-no-wrap");
            GameUi.Color(eyebrow, Tones.Accent);
            GameUi.Px(eyebrow, "fontSize", 11);
            GameUi.Add(titles, eyebrow);
            var title = GameUi.Label(model?.Title ?? (_venue == "away" ? $"Away at {_opponent}" : $"vs {_opponent}"), "sitext thematic-lg global-text-primary");
            GameUi.Px(title, "fontSize", 22);
            GameUi.Bold(title);
            GameUi.Add(titles, title);
            if (!string.IsNullOrEmpty(model?.Subtitle))
            {
                var sub = GameUi.Label(model!.Subtitle, "sitext label-md global-text-secondary");
                GameUi.Add(titles, sub);
            }
            GameUi.Add(head, titles);
            GameUi.Add(head, GameUi.FmButton("Close", Close, out _));
            GameUi.Add(_panel, head);

            var scroll = GameUi.El("UnityEngine.UIElements.ScrollView");
            GameUi.Grow(scroll, 1);
            GameUi.Shrink(scroll, 1);
            GameUi.Add(_panel, scroll);
            var body = GameUi.El();
            GameUi.Pad(body, 14, 22);
            GameUi.Add(scroll, body);

            if (model == null)
            {
                var msg = _loading ? "Loading from FM Stats Tracker… (the first request after a quiet spell can take up to a minute)"
                    : _error != null ? "Couldn't load the app's data: " + _error
                    : "No data yet.";
                var l = GameUi.Label(msg, "sitext label-md global-text-secondary");
                GameUi.Wrap(l);
                GameUi.Add(body, l);
                if (!_loading)
                {
                    var retry = GameUi.FmButton("Try again", () => Fetch(false), out _);
                    GameUi.Px(retry, "marginTop", 12);
                    GameUi.Add(body, retry);
                }
                return;
            }

            Forecast(body, model);
            if (!model.HasScouting)
            {
                var box = GameUi.El();
                GameUi.Row(box); GameUi.Center(box); GameUi.SpaceBetween(box);
                GameUi.Px(box, "marginTop", 14);
                var note = GameUi.Label(_writing ? "Claude is writing the scouting report… (up to a minute)" : "No scouting report on this opponent yet.", "sitext label-md global-text-secondary");
                GameUi.Wrap(note);
                GameUi.Shrink(note, 1);
                GameUi.Add(box, note);
                if (!_writing) GameUi.Add(box, GameUi.FmButton("Write scouting report", () => Fetch(true), out _));
                GameUi.Add(body, box);
            }
            foreach (var s in model.Sections) Section(body, s);
        }

        private static void Forecast(object body, PanelModel m)
        {
            var label = GameUi.Label("FORECAST", "sitext label-sm global-text-secondary content-no-wrap");
            GameUi.Px(label, "fontSize", 11);
            GameUi.Px(label, "marginBottom", 6);
            GameUi.Add(body, label);
            var tiles = GameUi.El();
            GameUi.Row(tiles);
            foreach (var (name, pct, tone) in new[] { ("Win", m.Win, Tones.Pos), ("Draw", m.Draw, Tones.Muted), ("Loss", m.Loss, Tones.Neg) })
            {
                var tile = GameUi.El();
                GameUi.Grow(tile, 1);
                GameUi.Center(tile);
                GameUi.Pad(tile, 10, 8);
                GameUi.Px(tile, "marginRight", 8);
                GameUi.Radius(tile, 10);
                GameUi.Bg(tile, GameUi.Rgb(255, 255, 255), 0.05f);
                var v = GameUi.Label($"{pct}%", "sitext thematic-lg global-text-primary content-no-wrap");
                GameUi.Px(v, "fontSize", 26);
                GameUi.Bold(v);
                GameUi.Color(v, tone);
                GameUi.Add(tile, v);
                GameUi.Add(tile, GameUi.Label(name, "sitext label-sm global-text-secondary content-no-wrap"));
                GameUi.Add(tiles, tile);
            }
            GameUi.Add(body, tiles);
            var conf = m.Confidence == "high" ? "plenty of data" : m.Confidence == "medium" ? "some data" : "little data — a rough guess";
            var line = GameUi.Label($"Most likely {m.Score}  ·  expected goals {m.Xg}  ·  {conf}", "sitext label-md global-text-secondary");
            GameUi.Wrap(line);
            GameUi.Px(line, "marginTop", 8);
            GameUi.Add(body, line);
        }

        private static void Section(object body, PanelSection s)
        {
            var label = GameUi.Label(s.Title.ToUpperInvariant(), "sitext label-sm global-text-secondary content-no-wrap");
            GameUi.Px(label, "fontSize", 11);
            GameUi.Px(label, "marginTop", 18);
            GameUi.Px(label, "marginBottom", 4);
            GameUi.Color(label, Tones.Accent);
            GameUi.Add(body, label);
            foreach (var r in s.Rows)
            {
                var row = GameUi.El();
                GameUi.Row(row); GameUi.Center(row); GameUi.SpaceBetween(row);
                GameUi.Pad(row, 7, 0);
                GameUi.BorderBottom(row, 1, GameUi.Rgb(44, 52, 72));
                var text = GameUi.Label(r.Text, "sitext label-md global-text-primary");
                GameUi.Wrap(text);
                GameUi.Shrink(text, 1);
                if (r.Value == null && r.Tone != null) GameUi.Color(text, Tones.Of(r.Tone));
                GameUi.Add(row, text);
                if (r.Value != null)
                {
                    var v = GameUi.Label(r.Value, "sitext label-md global-text-primary content-no-wrap");
                    GameUi.Bold(v);
                    GameUi.Px(v, "marginLeft", 12);
                    if (r.Tone != null) GameUi.Color(v, Tones.Of(r.Tone));
                    GameUi.Add(row, v);
                }
                GameUi.Add(body, row);
            }
        }

        // ── the server's panel (src/gamePanel.ts GamePanel) ──────────────

        private sealed class PanelRow { public string Text = ""; public string? Value; public string? Tone; }
        private sealed class PanelSection { public string Title = ""; public List<PanelRow> Rows = new(); }
        private sealed class PanelModel
        {
            public string Title = "", Subtitle = "", Score = "", Xg = "", Confidence = "";
            public int Win, Draw, Loss;
            public bool HasScouting;
            public List<PanelSection> Sections = new();
        }

        private static PanelModel? Parse(string? json)
        {
            if (json == null) return null;
            try
            {
                using var doc = JsonDocument.Parse(json);
                if (!doc.RootElement.TryGetProperty("panel", out var p)) return null;
                static string Str(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                var m = new PanelModel { Title = Str(p, "title"), Subtitle = Str(p, "subtitle") };
                m.HasScouting = p.TryGetProperty("hasScouting", out var hs) && hs.ValueKind == JsonValueKind.True;
                if (p.TryGetProperty("forecast", out var f))
                {
                    m.Win = f.TryGetProperty("win", out var w) ? w.GetInt32() : 0;
                    m.Draw = f.TryGetProperty("draw", out var d) ? d.GetInt32() : 0;
                    m.Loss = f.TryGetProperty("loss", out var l) ? l.GetInt32() : 0;
                    m.Score = Str(f, "score"); m.Xg = Str(f, "xg"); m.Confidence = Str(f, "confidence");
                }
                if (p.TryGetProperty("sections", out var secs) && secs.ValueKind == JsonValueKind.Array)
                    foreach (var s in secs.EnumerateArray())
                    {
                        var sec = new PanelSection { Title = Str(s, "title") };
                        if (s.TryGetProperty("rows", out var rows) && rows.ValueKind == JsonValueKind.Array)
                            foreach (var r in rows.EnumerateArray())
                                sec.Rows.Add(new PanelRow
                                {
                                    Text = Str(r, "text"),
                                    Value = r.TryGetProperty("value", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null,
                                    Tone = r.TryGetProperty("tone", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() : null,
                                });
                        m.Sections.Add(sec);
                    }
                return m;
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning("[match data] couldn't read the app's answer: " + e.Message);
                return null;
            }
        }
    }
}
