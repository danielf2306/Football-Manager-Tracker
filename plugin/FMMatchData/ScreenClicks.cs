using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using FMMatchData.Core.Screens;

namespace FMMatchData
{
    /// <summary>
    /// The clicks a match report needs, made by the plugin — back in 0.21.0 behind
    /// `[Screens] ClickThroughReports` (off unless switched on; 0.16.0's were taken out in 0.16.2):
    ///  • the player list's view dropdown ("Key Statistics") — every other view is picked in turn,
    ///    read (each binds more columns for the same rows), and the first one is put back;
    ///  • FM27 (0.23.2): our club's side tile ("MHFC Formation (IP)") is a dropdown too — its
    ///    "<club> Stats" view is picked (the rated player table) and left on; the other club's
    ///    tile is not touched;
    ///  • "View Stats" — opened, read (the advanced team stats), and closed with Esc;
    ///  • the "Player Stats" tab (0.21.0) — picked and read; FM stays on it (which tab was open
    ///    before isn't known, so nothing is clicked back).
    /// A click is what the mouse does: a pointer-down and a pointer-up at the element's centre, sent
    /// through FM's own UI panel, so whatever FM hung on the element runs. Nothing is known about
    /// FM's element names here — the dropdown's options are simply the texts that appear when it
    /// opens. Once per report by itself, always on the key; every step is logged ("Clicks: …"),
    /// and anything unexpected ends the run with the screen as it is.
    /// </summary>
    internal static class ScreenClicks
    {
        internal static bool Enabled;
        private const string ViewLabel = "Key Statistics", StatsButton = "View Stats", PlayerStatsTab = "Player Stats";
        private const int MaxViews = 6;

        private static readonly HashSet<string> Done = new();
        private static IEnumerator<int>? _run;
        private static DateTime _due, _started;
        private static long _tree;
        private static object? _treeNow;
        private static string _club = "", _trigger = "auto";
        private static string? _today;
        private static ScreenResult? _result;
        private static Func<string, bool> _keep = _ => true;

        internal static bool Active => _run != null;
        internal static bool ActiveOn(long tree) => _run != null && _tree == tree;

        /// <summary>Asks for the report on screen to be clicked through (after any list sweep).</summary>
        internal static void Request(long tree, string id, string trigger, string club, string? today)
        {
            if (!Enabled || _run != null || HeadToHead.MatchLive) return;
            if (trigger != "key" && !Done.Add(id)) return;
            Done.Add(id);
            _tree = tree; _club = club; _today = today; _trigger = trigger; _result = null;
            _started = DateTime.UtcNow; _due = _started;
            _run = Steps();
        }

        internal static void Tick(object tree, Func<string, bool> keep)
        {
            if (_run == null || DateTime.UtcNow < _due) return;
            _treeNow = tree; _keep = keep;
            try
            {
                if (HeadToHead.MatchLive) { Plugin.Log.LogInfo("Clicks: a match started — stopped"); End(); return; }
                if (DateTime.UtcNow - _started > TimeSpan.FromSeconds(75)) { Plugin.Log.LogWarning("Clicks: took too long — stopped"); End(); return; }
                if (_run.MoveNext()) _due = DateTime.UtcNow + TimeSpan.FromMilliseconds(_run.Current);
                else End();
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning("Clicks: stopped (game unaffected): " + (e.InnerException ?? e).Message);
                End();
            }
        }

        /// <summary>The report's screen went away: nothing more to click.</summary>
        internal static void ExpireIfStale()
        {
            if (_run != null && DateTime.UtcNow - _started > TimeSpan.FromSeconds(75)) End();
        }

        private static void End()
        {
            _run = null; _treeNow = null;
            if (_result != null && _result.Tone != "muted") ScreenWatcher.Show(_result, _trigger);
            _result = null;
        }

        /// <summary>Reads the screen as it is now; true when what it showed was the Player Stats table (not the report).</summary>
        private static bool Read(string what, bool statsOnly = false)
        {
            if (_treeNow == null) return false;
            var lines = Bindings.Parse(BindPath.Collect(_treeNow, _keep));
            // Waiting for the Player Stats tab: the report still on screen is not it — don't store it again.
            if (statsOnly && PlayerStatsParser.Parse(lines) == null) return false;
            if (ScreenWatcher.ReadMatch(lines, _club, _today) is not { } match) return false;
            Plugin.Log.LogInfo($"Clicks: {what} → {match.Result.Log}");
            if (_result == null || (_result.Tone == "muted" && match.Result.Tone != "muted")) _result = match.Result;
            return match.Id.StartsWith("stats|", StringComparison.Ordinal);
        }

        private static bool HasAdvancedStats()
        {
            if (_treeNow == null) return false;
            return BindPath.Collect(_treeNow, p => p.Contains("HomeTeamStats")).Count > 0;
        }

        private static readonly System.Text.RegularExpressions.Regex TileLabel = new(@"^\S+ Formation \((IP|OOP)\)$", System.Text.RegularExpressions.RegexOptions.Compiled);

        /// <summary>
        /// One dropdown, all its views: opened by clicking the text it shows (<paramref name="first"/>),
        /// each other option picked and read in turn, then the first one put back.
        /// </summary>
        private static IEnumerable<int> Views(object root, string first)
        {
            var current = first;
            List<string>? views = null;
            for (var i = 0; i <= MaxViews; i++)
            {
                // Open the dropdown: its options are the texts that weren't there before.
                var shown = Texts(root);
                var before = new HashSet<IntPtr>(shown.Select(t => t.Ptr));
                var anchor = shown.FirstOrDefault(t => t.Text == current).El;
                if (anchor == null) { Plugin.Log.LogInfo($"Clicks: the dropdown showing \"{current}\" is gone — stopped"); yield break; }
                GameUi.PointerDown(anchor); yield return 40;
                GameUi.PointerUp(anchor); yield return 220;
                var options = Texts(root).Where(t => !before.Contains(t.Ptr) && t.Text.Length is > 1 and < 40).ToList();
                if (views == null)
                {
                    views = options.Select(o => o.Text).Distinct().Where(t => t != first).Take(MaxViews).ToList();
                    Plugin.Log.LogInfo(options.Count == 0
                        ? $"Clicks: \"{first}\" didn't open a list (no new texts after the click)"
                        : $"Clicks: \"{first}\" views — {string.Join(", ", options.Select(o => o.Text).Distinct())}");
                    if (options.Count == 0) yield break;
                }
                // The next view to read; after the last one, the first view goes back.
                var done = i >= views.Count;
                var want = done ? first : views[i];
                var option = options.FirstOrDefault(o => o.Text == want).El;
                if (option == null)
                {
                    Plugin.Log.LogInfo($"Clicks: \"{want}\" isn't in the open list — closing it");
                    GameUi.PointerDown(anchor); yield return 40;
                    GameUi.PointerUp(anchor); yield return 150;
                    yield break;
                }
                GameUi.PointerDown(option); yield return 40;
                GameUi.PointerUp(option); yield return 330;
                current = want;
                if (done) yield break;
                Read($"view \"{want}\"");
            }
        }

        private static IEnumerator<int> Steps()
        {
            yield return 150;
            var root = GameUi.Root();
            if (root == null) yield break;

            // ── FM27's report: the side tile of OUR club ("MHFC Formation (IP)") is a dropdown —
            //    "Maccabi Haifa Formation (IP)", "… Formation (OOP)", "Maccabi Haifa Stats". The last
            //    one turns the tile into "MHFC Player Stats": the rated player table, with its own
            //    "Key Statistics" dropdown of views. The tile is left on it (what the user wants to
            //    see, and the table is then read by itself on the next reports).
            var us = _club.Length > 0 ? _club : Data.KnownClub;
            foreach (var tile in Texts(root).Select(t => t.Text).Where(t => TileLabel.IsMatch(t)).Distinct().Take(2).ToList())
            {
                var shown = Texts(root);
                var before = new HashSet<IntPtr>(shown.Select(t => t.Ptr));
                var label = shown.FirstOrDefault(t => t.Text == tile).El;
                if (label == null) continue;
                // 0.23.4: the title is a link to the club, not the dropdown — a click on it opened
                // nothing. The dropdown is the element beside it (FM names it "…dropdown…").
                var anchor = Near(label, e => GameUi.Name(e).IndexOf("dropdown", StringComparison.OrdinalIgnoreCase) >= 0) ?? label;
                var options = new List<(object El, string Text, IntPtr Ptr)>();
                for (var attempt = 0; attempt < 2 && options.Count == 0; attempt++)
                {
                    // (a first click may only close the other tile's list: once more)
                    GameUi.PointerDown(anchor); yield return 40;
                    GameUi.PointerUp(anchor); yield return 280;
                    options = Texts(root).Where(t => !before.Contains(t.Ptr) && t.Text.Length is > 1 and < 60).ToList();
                }
                if (options.Count == 0)
                {
                    Plugin.Log.LogInfo($"Clicks: \"{Plain(tile)}\" didn't open a list — clicked \"{GameUi.Name(anchor)}\"; elements around the title: {NamesNear(label)}");
                    continue;
                }
                Plugin.Log.LogInfo($"Clicks: \"{Plain(tile)}\" offers — {string.Join(", ", options.Select(o => Plain(o.Text)).Distinct())}");
                var stats = options.FirstOrDefault(o => Plain(o.Text).EndsWith(" Stats", StringComparison.Ordinal) && !o.Text.Contains("Formation")
                    && us.Length > 0 && FMMatchData.Core.ClubKey.Same(Plain(o.Text).Substring(0, Plain(o.Text).Length - " Stats".Length), us));
                if (stats.El == null)
                {
                    // The other club's tile (or no "… Stats" view): closed again, as it was.
                    GameUi.PointerDown(anchor); yield return 40;
                    GameUi.PointerUp(anchor); yield return 200;
                    continue;
                }
                GameUi.PointerDown(stats.El); yield return 40;
                GameUi.PointerUp(stats.El); yield return 500;
                Read($"\"{stats.Text}\"");
                yield return 500;
                Read($"\"{stats.Text}\" (again)");   // FM fills the ratings a moment after the rows
                Plugin.Log.LogInfo($"Clicks: the tile now shows {stats.Text} — left that way");
                break;
            }

            // ── View Stats: the advanced team stats ──
            var button = Texts(root).FirstOrDefault(t => t.Text == StatsButton).El;
            if (button == null) Plugin.Log.LogInfo($"Clicks: no \"{StatsButton}\" button on this report");
            else if (HasAdvancedStats()) Plugin.Log.LogInfo("Clicks: the advanced stats are on screen already");
            else
            {
                GameUi.PointerDown(button); yield return 40;
                GameUi.PointerUp(button); yield return 450;
                if (!HasAdvancedStats()) { yield return 500; }
                if (!HasAdvancedStats()) Plugin.Log.LogInfo($"Clicks: \"{StatsButton}\" didn't open (no advanced stats after the click)");
                else
                {
                    Read("View Stats");
                    // The window has two tabs: the second one is the advanced stats.
                    var advanced = Texts(root).FirstOrDefault(t => t.Text == AdvancedTab).El;
                    if (advanced != null)
                    {
                        GameUi.PointerDown(advanced); yield return 40;
                        GameUi.PointerUp(advanced); yield return 450;
                        Read("View Stats · Advanced Stats");
                    }
                    // 0.23.4: closed with its own X (Esc was sent before and FM27 stayed on the
                    // window, which then covered everything after it). Checked: the window is gone
                    // when its "Advanced Stats" tab is.
                    var mark = advanced ?? Texts(root).FirstOrDefault(t => t.Text == "Key Stats").El;
                    // 0.23.5 (the user's log): nothing in the window is named "close" — its X has no
                    // telling name. It is found by where it is: a small element in the window's top
                    // right corner. Each candidate is clicked until the window is gone.
                    var tried = new List<string>();
                    foreach (var x in mark == null ? new List<object>() : CornerButtons(mark))
                    {
                        if (!WindowOpen()) break;
                        tried.Add(GameUi.Name(x).Length > 0 ? GameUi.Name(x) : "(unnamed)");
                        GameUi.PointerDown(x); yield return 40;
                        GameUi.PointerUp(x); yield return 450;
                    }
                    var byX = !WindowOpen();
                    if (WindowOpen() && GetForegroundWindow() == System.Diagnostics.Process.GetCurrentProcess().MainWindowHandle)
                    {
                        keybd_event(0x1B, 0, 0, UIntPtr.Zero);
                        yield return 30;
                        keybd_event(0x1B, 0, 2, UIntPtr.Zero);
                        yield return 450;
                    }
                    if (WindowOpen())
                    {
                        // The window covers the report: nothing more can be clicked safely.
                        Plugin.Log.LogWarning($"Clicks: View Stats read, but it wouldn't close (clicked in its top right corner: {(tried.Count == 0 ? "nothing found there" : string.Join(", ", tried))}; then Esc) — close it yourself");
                        yield break;
                    }
                    Plugin.Log.LogInfo($"Clicks: View Stats read and closed ({(byX && tried.Count > 0 ? $"its X — \"{tried.Last()}\"" : "Esc")})");
                }
            }

            // ── the Player Stats screen: every player's numbers, the minutes, the FM ids. Its tabs
            //    (Key Statistics · Passing · Attacking · Defending · Goalkeeping · Set Pieces) each
            //    bind other columns: every one is picked and read in turn, then the first tab is put
            //    back and the screen is left again (the user's order, 0.23.3). ──
            // 0.23.6: the user opens it by clicking the tile's title, "MHFC Player Stats" — a text
            // LINK. A link answers only a click on the link under the pointer: the pointer has to
            // move onto the text first, and the middle of the label isn't on the text. So the
            // pointer is moved onto the title a little in from its left, then clicked there; a few
            // points along the text are tried until the table is up.
            var titles = Texts(root).Where(t => Plain(t.Text) == PlayerStatsTab || Plain(t.Text).EndsWith(" " + PlayerStatsTab, StringComparison.Ordinal)).ToList();
            var tableUp = false;
            if (titles.Count == 0) Plugin.Log.LogInfo($"Clicks: no \"{PlayerStatsTab}\" title to open on this report");
            foreach (var title in titles)
            {
                foreach (var at in new[] { 10f, 28f, 55f, -1f })
                {
                    if (at < 0) { GameUi.PointerDown(title.El); yield return 40; GameUi.PointerUp(title.El); }
                    else
                    {
                        GameUi.PointerMoveAt(title.El, at); yield return 90;
                        GameUi.PointerDownAt(title.El, at); yield return 40;
                        GameUi.PointerUpAt(title.El, at);
                    }
                    // FM takes a moment to put the table up — wait for the table itself.
                    for (var i = 0; i < 5 && !tableUp; i++)
                    {
                        yield return 500;
                        tableUp = Read("Player Stats", statsOnly: true);
                    }
                    if (tableUp) { Plugin.Log.LogInfo($"Clicks: \"{Plain(title.Text)}\" opened the Player Stats screen (clicked {(at < 0 ? "its middle" : at + " px in")})"); break; }
                }
                if (tableUp) break;
            }
            if (titles.Count > 0 && !tableUp)
                Plugin.Log.LogInfo($"Clicks: the Player Stats screen didn't open from {string.Join(" / ", titles.Select(t => "\"" + t.Text + "\""))} — the views of the tile are read instead");
            if (tableUp)
            {
                yield return 800;
                Read("Player Stats · Key Statistics", statsOnly: true);   // FM fills the table's columns a moment later
                var read = 1;
                foreach (var name in StatsTabs)
                {
                    var el = Texts(root).FirstOrDefault(t => t.Text == name).El;
                    if (el == null) { Plugin.Log.LogInfo($"Clicks: no \"{name}\" tab on the Player Stats screen"); continue; }
                    GameUi.PointerDown(el); yield return 40;
                    GameUi.PointerUp(el); yield return 650;
                    Read($"Player Stats · {name}", statsOnly: true);
                    yield return 450;
                    Read($"Player Stats · {name} (again)", statsOnly: true);
                    read++;
                }
                // Back: the first tab again, then out of the screen the way the keyboard leaves it.
                // (the tile underneath shows "Key Statistics" too: the tab is the one level with "Passing")
                var level = Texts(root).Where(t => t.Text == StatsTabs[0]).Select(t => GameUi.Top(t.El)).DefaultIfEmpty(float.NaN).First();
                var firstTab = Texts(root).Where(t => t.Text == ViewLabel)
                    .OrderBy(t => float.IsNaN(level) ? 0 : Math.Abs(GameUi.Top(t.El) - level)).Select(t => t.El).FirstOrDefault();
                if (firstTab != null) { GameUi.PointerDown(firstTab); yield return 40; GameUi.PointerUp(firstTab); yield return 400; }
                if (GetForegroundWindow() == System.Diagnostics.Process.GetCurrentProcess().MainWindowHandle)
                {
                    keybd_event(0x1B, 0, 0, UIntPtr.Zero);
                    yield return 30;
                    keybd_event(0x1B, 0, 2, UIntPtr.Zero);
                    yield return 600;
                    var still = _treeNow != null && PlayerStatsParser.Parse(Bindings.Parse(BindPath.Collect(_treeNow, _keep))) != null;
                    Plugin.Log.LogInfo(still
                        ? $"Clicks: Player Stats — {read} tabs read; Esc didn't leave the screen, FM stays on it"
                        : $"Clicks: Player Stats — {read} tabs read, back on the report");
                }
                else Plugin.Log.LogInfo($"Clicks: Player Stats — {read} tabs read; FM isn't the window in front, so it stays on that screen");
                yield break;
            }

            // ── no Player Stats screen: the views of the report's own player table instead
            //    ("Key Statistics" dropdown — FM26's report, or FM27's tile once it shows the stats) ──
            var viewLabels = Texts(root).Count(t => t.Text == ViewLabel);
            if (viewLabels == 1) foreach (var wait in Views(root, ViewLabel)) yield return wait;
            else if (viewLabels > 1) Plugin.Log.LogInfo($"Clicks: {viewLabels} \"{ViewLabel}\" dropdowns on screen — which is yours can't be told, none is touched");
        }

        private const string AdvancedTab = "Advanced Stats";

        private static bool WindowOpen() => Texts(null!).Any(t => t.Text == AdvancedTab);

        private static (float X, float Y, float W, float H) Box(object e)
        {
            try
            {
                var r = FMTrackerBridge.Refl.Get(e, "worldBound");
                float F(string n) => Convert.ToSingle(FMTrackerBridge.Refl.Get(r, n) ?? 0f);
                return (F("x"), F("y"), F("width"), F("height"));
            }
            catch { return (0, 0, 0, 0); }
        }

        /// <summary>
        /// The small elements in the top right corner of the window <paramref name="inside"/> belongs to —
        /// where a window's X is. The window is the widest ancestor that is still clearly narrower
        /// than the screen; the candidates come smallest-last, so the button is clicked before its icon.
        /// </summary>
        private static List<object> CornerButtons(object inside)
        {
            var screen = Box(GameUi.TopOf(inside)).W;
            if (screen <= 0) return new List<object>();
            var frame = inside;
            for (var p = GameUi.Parent(frame); p != null && Box(p).W < screen * 0.75f; p = GameUi.Parent(p)) frame = p;
            var f = Box(frame);
            // Not a window after all (a whole screen's corner holds FM's own buttons): nothing is clicked.
            if (f.W < 200 || f.W > screen * 0.6f) return new List<object>();
            var scope = GameUi.Parent(frame) ?? frame;
            return GameUi.FindAll(scope, e =>
            {
                if (!GameUi.OnScreen(e) || GameUi.TextOf(e) != null) return false;
                var b = Box(e);
                if (b.W < 14 || b.W > 64 || b.H < 14 || b.H > 64) return false;
                var cx = b.X + b.W / 2; var cy = b.Y + b.H / 2;
                return cx > f.X + f.W - 90 && cx < f.X + f.W + 10 && cy > f.Y - 10 && cy < f.Y + 70;
            }, 6000).OrderByDescending(e => Box(e).W * Box(e).H).Take(3).ToList();
        }

        /// <summary>FM's rich text without its tags: "&lt;color…&gt;MHFC&lt;/color&gt; Formation (IP)" → "MHFC Formation (IP)".</summary>
        private static string Plain(string text) => System.Text.RegularExpressions.Regex.Replace(text, "<[^>]+>", "");

        /// <summary>The first element on screen that <paramref name="match"/> accepts, under the nearest ancestor of <paramref name="from"/> that has one.</summary>
        private static object? Near(object from, Func<object, bool> match, int levels = 6)
        {
            var at = GameUi.Parent(from);
            for (var i = 0; i < levels && at != null; i++, at = GameUi.Parent(at))
            {
                var hit = GameUi.FindAll(at, e => GameUi.OnScreen(e) && match(e), 4000).FirstOrDefault();
                if (hit != null) return hit;
            }
            return null;
        }

        /// <summary>The names FM gave the elements around one — for the log, when what to click isn't found.</summary>
        private static string NamesNear(object from, int levels = 5)
        {
            var at = from;
            for (var i = 0; i < levels && GameUi.Parent(at) != null; i++) at = GameUi.Parent(at)!;
            var names = GameUi.FindAll(at, e => GameUi.OnScreen(e) && GameUi.Name(e).Length > 0, 4000).Select(GameUi.Name).Distinct().Take(40);
            return string.Join(", ", names);
        }

        private static readonly string[] StatsTabs = { "Passing", "Attacking", "Defending", "Goalkeeping", "Set Pieces" };

        /// <summary>Every text drawn by FM right now — in any UI document: a dropdown's list can open in its own.</summary>
        private static List<(object El, string Text, IntPtr Ptr)> Texts(object _)
        {
            var found = new List<(object, string, IntPtr)>();
            foreach (var root in GameUi.Roots())
            foreach (var e in GameUi.FindAll(root, x => GameUi.TextOf(x) != null))
            {
                if (TrackerWindow.Owns(e) || HeadToHead.Owns(e) || !GameUi.OnScreen(e)) continue;
                found.Add((e, GameUi.TextOf(e)!.Trim(), GameUi.Ptr(e)));
            }
            return found;
        }

        [DllImport("user32.dll")] private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    }
}
