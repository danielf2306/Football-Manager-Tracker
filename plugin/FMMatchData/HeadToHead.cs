using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FMTrackerBridge;
using HarmonyLib;

namespace FMMatchData
{
    /// <summary>
    /// The "Head to Head" panel on FM's pre-match Team Selection screen — the same panel as
    /// FMTrackerBridge's "Match Data", built here on the PC from the plugin's own history
    /// (Data / Core.PanelBuilder): the forecast, head-to-head this save and across every save,
    /// their scorers, your best against them, milestones within reach and the real-world
    /// record. No app, no internet. This file is the button, the screen checks and open / close;
    /// HeadToHeadView draws.
    /// </summary>
    internal static class HeadToHead
    {
        private const string ButtonName = "fmmatchdata-h2h-button", OverlayName = "fmmatchdata-h2h-overlay";

        internal static bool AutoOpen;
        internal static bool Enabled = true;

        private static volatile bool _toggleRequested;
        private static volatile bool _matchRunning;
        private static IntPtr _tree;
        private static DateTime _lastCheck = DateTime.MinValue, _lastRead = DateTime.MinValue, _nextSearch = DateTime.MinValue;
        private static bool _onScreen, _failedLogged, _autoOpenedFor;
        /// <summary>Is the element part of this window? (ListSweep leaves our own scroll bars alone.)</summary>
        internal static bool Owns(object e) => _overlay != null && GameUi.Inside(e, _overlay);

        // What's on screen, and what was fetched for it (written by the fetch task, read on the game thread).
        private static string _opponent = "", _venue = "", _shownKey = "";
        private static string _club = "", _competition = "";
        /// <summary>The opponent _competition was read for: the header never shows the last match's competition for the next one.</summary>
        private static string _competitionOf = "";
        private static string? _gameDate;
        private static Core.PanelPair? _pair;
        private static volatile string? _error;
        /// <summary>The fixture Team Selection showed last — the recorder names the match's competition from it.</summary>
        internal static (string Opponent, string Competition) LastFixture => (_opponent, _competition);
        /// <summary>Team Selection's match is a friendly (FM's `NextMatchCompetition/IsFriendly`).</summary>
        internal static bool NextIsFriendly => _friendly;
        private static volatile bool _friendly;
        /// <summary>The club you manage, as Team Selection last showed it.</summary>
        internal static string LastClub => _club;
        /// <summary>A match is being played (its 3D started and FM hasn't shown another screen yet).</summary>
        internal static bool MatchRunning => _matchRunning;
        /// <summary>0.10.2: false = this save's view, true = "All saves" — the club you manage
        /// against this opponent in every save (allSavesPanel, src/crossSaveHistory.ts).</summary>
        private static bool _allSaves;
        private static volatile bool _loading, _dirty;

        private static object? _button, _overlay, _panel;
        private static float _width = 760;

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        public static void Install(Harmony harmony, int key)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Head to Head panel: SI.Bindable.Bindings.Update not found — no in-game panel");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(HeadToHead).GetMethod(nameof(OnUiFrame), BindingFlags.Static | BindingFlags.NonPublic)));

            // While a match plays, the game-world tree behind it still says Team Selection
            // (FMKitPicker found this) — the 3D match starting hides the button until FM
            // shows another screen.
            var builder = Refl.FindType("FM.Match.Match3DBuilder")?
                .GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.DeclaredOnly)
                .FirstOrDefault(m => m.Name == "Initialise" && m.GetParameters().Length == 1);
            if (builder != null)
            {
                try { harmony.Patch(builder, postfix: new HarmonyMethod(typeof(HeadToHead).GetMethod(nameof(OnMatchStarts), BindingFlags.Static | BindingFlags.NonPublic))); }
                catch (Exception e) { Plugin.Log.LogWarning("Head to Head panel: couldn't hook the match start: " + e.Message); }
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
                }) { IsBackground = true, Name = "FMMatchData key" }.Start();
            }
            Plugin.Log.LogInfo($"Head to Head panel armed (Team Selection button{(key > 0 ? $", key 0x{key:X2}" : "")}{(AutoOpen ? ", opens by itself" : "")})");
        }

        /// <summary>
        /// A match is being played: from its 3D start to the final whistle (Recorder). The half-time
        /// screens show a report too — with half a match's numbers — so nothing reads, scrolls or
        /// clicks a report while this is set.
        /// </summary>
        internal static volatile bool MatchLive;

        private static void OnMatchStarts() { _matchRunning = true; MatchLive = true; }

        /// <summary>
        /// The final whistle: the match is over for the readers too. FM's tab strip may not update
        /// until the next screen change, and until then the post-match screens (the report, Player
        /// Stats) counted as "a match being played" and were never read by themselves.
        /// </summary>
        internal static void MatchOver() { _matchRunning = false; MatchLive = false; }

        private static void OnUiFrame(object __instance)
        {
            if (!Enabled || !Check(__instance)) return;
            try { Tick(_onScreen && !_matchRunning); }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError("[h2h] the in-game panel failed (game unaffected): " + (e.InnerException ?? e)); }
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
                    MatchLive = false;
                    _onScreen = false;
                    return true;
                }
                _onScreen = true;
                _friendly = BindPath.ValueAt(tree, "game/GameCurrentManagerClubTeam/NextMatchCompetition/IsFriendly") == "True";
                if ((now - _lastRead).TotalSeconds < 3) return true;
                _lastRead = now;
                ReadFixture(tree);
                return true;
            }
            catch (Exception e)
            {
                _lastCheck = DateTime.Now.AddSeconds(5);
                Plugin.Log.LogWarning("[h2h] reading the screen failed (game unaffected): " + e.Message);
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
            // 0.33.2: FM 27.2.1 no longer binds them at the tree's root — look anywhere in the tree.
            if (string.IsNullOrEmpty(name) || venue.Length == 0)
            {
                var (n, v) = SearchFixture(tree);
                if (string.IsNullOrEmpty(name)) name = n;
                if (venue.Length == 0) venue = v;
            }
            var (ours, theirs) = FromTitleBar(venue);
            if (string.IsNullOrEmpty(name)) name = theirs;
            string? fixtureComp = null;
            if (string.IsNullOrEmpty(name))
            {
                // Still none: the next fixture read from FM's schedule tile.
                var dateNow = BindPath.ValueAt(tree, "game/CurrentGameDate") ?? BindPath.ValueAt(tree, "game/CurrentGameDay");
                var dn = dateNow == null ? null : System.Text.RegularExpressions.Regex.Match(dateNow, @"Data1\s*=\s*(\d+)");
                var today = dn != null && dn.Success ? MatchParser.DecodeGameDate(long.Parse(dn.Groups[1].Value)) : _gameDate;
                var clubNow = BindPath.ValueAt(tree, "Human/Team/Name")?.Trim();
                var next = Data.NextFixture(!string.IsNullOrEmpty(clubNow) ? StripLink(clubNow!) : _club, today);
                if (next == null)
                {
                    if (!_noNameLogged) { _noNameLogged = true; Plugin.Log.LogInfo("[h2h] FM names no opponent on this Team Selection and no next fixture is stored yet — open your Schedule once"); }
                    return;
                }
                if (!_noNameLogged) { _noNameLogged = true; Plugin.Log.LogInfo($"[h2h] FM names no opponent on this Team Selection — using the next fixture from the schedule ({next.Opponent}, {next.Date})"); }
                name = next.Opponent;
                if (venue.Length == 0) venue = next.Venue;
                fixtureComp = next.Competition;
            }
            var club = BindPath.ValueAt(tree, "Human/Team/Name")?.Trim();
            if (string.IsNullOrEmpty(club)) club = ours;
            if (!string.IsNullOrEmpty(club)) _club = StripLink(club!);
            // FM's ids of both clubs, for their crests.
            if (long.TryParse(BindPath.ValueAt(tree, "Human/Team/NextMatchOpponent/UniqueId"), out var oppId)) Data.LearnClub(StripLink(name!), oppId);
            Data.LearnClubRow(StripLink(name!), FMMatchData.Core.Screens.Bindings.DecodeLink(name!).RefIndex);
            if (_club.Length > 0 && long.TryParse(BindPath.ValueAt(tree, "Human/Team/UniqueId"), out var ourId)) Data.LearnClub(_club, ourId);
            var comp = BindPath.ValueAt(tree, "Human/Team/NextMatchCompetition/Name")
                ?? BindPath.ValueAt(tree, "game/GameCurrentManager/Team/NextMatchCompetition/Name");
            if (!string.IsNullOrEmpty(comp)) _competition = StripLink(comp!);
            else if (!string.IsNullOrEmpty(fixtureComp)) _competition = fixtureComp!;
            var date = BindPath.ValueAt(tree, "game/CurrentGameDate") ?? BindPath.ValueAt(tree, "game/CurrentGameDay");
            var dm = date == null ? null : System.Text.RegularExpressions.Regex.Match(date, @"Data1\s*=\s*(\d+)");
            if (dm != null && dm.Success) _gameDate = MatchParser.DecodeGameDate(long.Parse(dm.Groups[1].Value));
            name = StripLink(name!);
            if (!string.IsNullOrEmpty(comp) || !string.IsNullOrEmpty(fixtureComp)) _competitionOf = name;

            var key = name + "|" + venue;
            if (key == _shownKey) return;
            _shownKey = key;
            _opponent = name!;
            _venue = venue;
            _autoOpenedFor = false;
            Plugin.Log.LogInfo($"[h2h] Team Selection: {(_club.Length > 0 ? _club : "your club")} {(venue == "away" ? "away at" : "vs")} {name}{(_competition.Length > 0 ? $" ({_competition})" : "")}");
            Fetch();
        }

        private static bool _noNameLogged, _foundLogged;
        private static DateTime _nextTreeSearch = DateTime.MinValue;

        /// <summary>Any path in the tree naming the next opponent / venue (every 10 s at most).</summary>
        private static (string? Name, string Venue) SearchFixture(object tree)
        {
            var now = DateTime.Now;
            if (now < _nextTreeSearch) return (null, "");
            _nextTreeSearch = now.AddSeconds(10);
            try
            {
                var lines = BindPath.Collect(tree, p => p.EndsWith("NextMatchOpponent/Name", StringComparison.Ordinal)
                    || p.EndsWith("NextMatchOpponent/LeagueTableName", StringComparison.Ordinal)
                    || p.EndsWith("/NextMatchLocation", StringComparison.Ordinal));
                string? name = null, path = null; var venue = "";
                foreach (var l in lines)
                {
                    var i = l.IndexOf(" = ", StringComparison.Ordinal);
                    if (i < 0) continue;
                    var (p, v) = (l.Substring(0, i), l.Substring(i + 3).Trim());
                    if (p.EndsWith("NextMatchLocation", StringComparison.Ordinal)) { if (venue.Length == 0) venue = v == "1" ? "home" : v == "2" ? "away" : ""; }
                    else if (name == null && v.Length > 0) { name = v; path = p; }
                }
                if (name != null && !_foundLogged) { _foundLogged = true; Plugin.Log.LogInfo($"[h2h] FM names the next opponent at {path}"); }
                return (name, venue);
            }
            catch { return (null, ""); }
        }

        /// <summary>FM's title bar reads "Home Club vs Away Club"; NextMatchLocation says which side is ours.</summary>
        private static (string? Ours, string? Theirs) FromTitleBar(string venue)
        {
            var root = GameUi.Root();
            var bar = root == null ? null : GameUi.Find(root, e => GameUi.Name(e) == "TeamSelectionTitleBar");
            if (bar == null) return (null, null);
            var title = GameUi.Find(bar, e => GameUi.HasClass(e, "thematic-lg") && (GameUi.TextOf(e) ?? "").Contains(" vs "));
            var parts = (title == null ? null : GameUi.TextOf(title))?.Split(new[] { " vs " }, StringSplitOptions.None);
            if (parts?.Length != 2) return (null, null);
            return venue == "away" ? (parts[1].Trim(), parts[0].Trim()) : venue == "home" ? (parts[0].Trim(), parts[1].Trim()) : (null, null);
        }

        /// <summary>FM's linkable text ("AwAAACAx…==Hapoel Haifa") → the visible text.</summary>
        internal static string StripLink(string s)
        {
            return FMMatchData.Core.Screens.Bindings.PlainName(s);
        }

        /// <summary>Builds both views from the local history — cheap, so on every open too.</summary>
        private static void Fetch()
        {
            try { _pair = Data.BuildPanel(_club, _opponent, _venue, _gameDate, _friendly ? "Friendly" : _competitionOf == _opponent ? _competition : null); _error = null; }
            catch (Exception e) { _pair = null; _error = e.Message; Plugin.Log.LogError("[h2h] building the panel failed: " + e); }
            _loading = false;
            _dirty = true;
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
            if (AutoOpen && !_autoOpenedFor && _pair != null && _overlay == null) { _autoOpenedFor = true; Open(); }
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
            var button = GameUi.FmButton("Head to Head", Open, out _);
            GameUi.Add(holder, button);
            GameUi.Insert(corner, 0, holder);
            _button = holder;
            _nextSearch = DateTime.MinValue;
            Plugin.Log.LogInfo("[h2h] Head to Head button added to FM's title bar");
        }

        private static void Open()
        {
            var root = GameUi.Root();
            if (root == null) return;
            if (_overlay != null) GameUi.Detach(_overlay);
            Fetch(); // fresh: a match recorded since the screen opened counts

            _overlay = GameUi.El(name: OverlayName, classes: "position-absolute justify-content-center align-items-center");
            GameUi.Absolute(_overlay);
            foreach (var side in new[] { "left", "top", "right", "bottom" }) GameUi.Px(_overlay, side, 0);
            GameUi.JustifyCenter(_overlay);
            GameUi.Center(_overlay);
            GameUi.Bg(_overlay, GameUi.Rgb(0, 0, 0), 0.62f);

            _panel = GameUi.El(classes: "midnight-background-colour");
            // 760 wide, or what FM's window leaves.
            float w;
            try { w = Convert.ToSingle(Refl.Get(Refl.Get(root, "layout"), "width") ?? 0f); } catch { w = 0; }
            _width = w > 400 ? Math.Min(760, w - 40) : 760;
            GameUi.Px(_panel, "width", _width);
            var h = GameUi.Height(root);
            GameUi.Px(_panel, "maxHeight", h > 300 ? Math.Min(900, h - 120) : 800);
            GameUi.Radius(_panel, 14);
            GameUi.Bg(_panel, HeadToHeadView.Plum);
            GameUi.Border(_panel, 1, HeadToHeadView.PlumLine);
            GameUi.Add(_overlay, _panel);
            GameUi.Add(root, _overlay);
            Build();
            Plugin.Log.LogInfo("[h2h] panel opened");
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
            HeadToHeadView.Draw(_panel, _allSaves ? _pair?.AllSaves : _pair?.ThisSave, _width, _club, _opponent, _allSaves,
                _pair != null ? () => { _allSaves = !_allSaves; _dirty = true; } : null, Close,
                _error != null ? "Couldn't build the panel: " + _error : "No data yet.", _loading ? null : Fetch);
        }
    }
}
