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
            // 0.23.12: by itself, never under the Tracker window (it covers FM's screen: every click of
            // the user's second run landed on it), and never for a report without a date — the short
            // copy FM keeps on another tree ("Maccabi Haifa - Kiryat-Shmona"), which is no stored match.
            // (0.23.13: nor on the key — the clicks would land on the Tracker and only move the mouse)
            if (TrackerWindow.IsOpen) return;
            if (trigger != "key")
            {
                var parts = id.Split('|');
                if (parts.Length > 3 && parts[3].Length == 0) return;
            }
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
                if (TrackerWindow.IsOpen) { Plugin.Log.LogInfo("Clicks: the Tracker window was opened over the report — stopped"); End(); return; }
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
            if (_aimed) { _aimed = false; try { SetCursorPos(_cursorWas.X, _cursorWas.Y); } catch { } }
            if (_result != null && _result.Tone != "muted") ScreenWatcher.Show(_result, _trigger);
            _result = null;
        }

        /// <summary>Reads the screen as it is now; true when what it showed was the Player Stats table (not the report).</summary>
        private static bool Read(string what, bool statsOnly = false)
        {
            if (_treeNow == null) return false;
            var raw = BindPath.Collect(_treeNow, _keep);
            var lines = Bindings.Parse(raw);
            // Waiting for the Player Stats tab: the report still on screen is not it — don't store it again.
            if (statsOnly && PlayerStatsParser.Parse(lines) == null) return false;
            if (ScreenWatcher.ReadMatch(lines, _club, _today) is not { } match) return false;
            // What a click brought on goes to the app too (AppHandoff) — an old match's report included.
            if (match.Result.Tone != "muted") AppHandoff.Publish(raw, "clicks");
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
                Aim(anchor); GameUi.PointerDown(anchor); yield return 40; GameUi.PointerUp(anchor); yield return 220;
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
                    Aim(anchor); GameUi.PointerDown(anchor); yield return 40; GameUi.PointerUp(anchor); yield return 150;
                    yield break;
                }
                Aim(option); GameUi.PointerDown(option); yield return 40; GameUi.PointerUp(option); yield return 330;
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
            // 0.24.5: which tile is ours, by its short name — the title to click later must be ours.
            string? ourAbbr = null;
            var theirAbbrs = new List<string>();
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
                    Aim(anchor); GameUi.PointerDown(anchor); yield return 40; GameUi.PointerUp(anchor); yield return 280;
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
                var abbr = FMMatchData.Core.ReportTiles.Abbr(Plain(tile), " Formation (IP)");
                if (abbr.Length == 0) abbr = FMMatchData.Core.ReportTiles.Abbr(Plain(tile), " Formation (OOP)");
                if (stats.El == null)
                {
                    if (options.Any(o => Plain(o.Text).EndsWith(" Stats", StringComparison.Ordinal) && !o.Text.Contains("Formation"))) theirAbbrs.Add(abbr);
                    // The other club's tile (or no "… Stats" view): closed again, as it was.
                    Aim(anchor); GameUi.PointerDown(anchor); yield return 40; GameUi.PointerUp(anchor); yield return 200;
                    continue;
                }
                ourAbbr = abbr;
                Aim(stats.El); GameUi.PointerDown(stats.El); yield return 40; GameUi.PointerUp(stats.El); yield return 500;
                Read($"\"{stats.Text}\"");
                yield return 500;
                Read($"\"{stats.Text}\" (again)");   // FM fills the ratings a moment after the rows
                var switched = Texts(root).Any(t => Plain(t.Text).Trim() == abbr + " " + PlayerStatsTab);
                Plugin.Log.LogInfo(switched
                    ? $"Clicks: the tile now shows {Plain(stats.Text)} — left that way"
                    : $"Clicks: \"{Plain(stats.Text)}\" was clicked but the tile didn't change");
                break;
            }

            // ── View Stats: the advanced team stats ──
            var button = Texts(root).FirstOrDefault(t => t.Text == StatsButton).El;
            if (button == null) Plugin.Log.LogInfo($"Clicks: no \"{StatsButton}\" button on this report");
            else if (HasAdvancedStats()) Plugin.Log.LogInfo("Clicks: the advanced stats are on screen already");
            else
            {
                Aim(button); GameUi.PointerDown(button); yield return 40; GameUi.PointerUp(button); yield return 450;
                if (!HasAdvancedStats()) { yield return 500; }
                if (!HasAdvancedStats()) Plugin.Log.LogInfo($"Clicks: \"{StatsButton}\" didn't open (no advanced stats after the click)");
                else
                {
                    Read("View Stats");
                    // The window has two tabs: the second one is the advanced stats.
                    var advanced = Texts(root).FirstOrDefault(t => t.Text == AdvancedTab).El;
                    if (advanced != null)
                    {
                        Aim(advanced); GameUi.PointerDown(advanced); yield return 40; GameUi.PointerUp(advanced); yield return 450;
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
                        Aim(x); GameUi.PointerDown(x); yield return 40; GameUi.PointerUp(x); yield return 450;
                    }
                    var byX = !WindowOpen();
                    if (WindowOpen() && GetForegroundWindow() == GameWindow())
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
                    Plugin.Log.LogInfo($"Clicks: View Stats read and closed ({(byX ? $"its X — \"{tried.Last()}\"" : "Esc")})");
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
            // 0.23.7 (fourth run): none of that opened it — it came up only when the user clicked
            // himself. FM's text links look at where the REAL mouse is, so events sent into the
            // panel can't reach them. After one try with events, the real pointer is put on the
            // title and the real button pressed (only when FM is the window in front; the pointer
            // goes back where it was). The tile's own title — the longest text — is tried first.
            // 0.23.8 (the user watched it): the clicks were landing on a player's name — FM draws a
            // bare "Player Stats" text in every row of the table, and those came first. Only the
            // tile's title, "<club> Player Stats", is clicked; a bare "Player Stats" is tried (with
            // events alone, never the real mouse) only when there is no such title at all.
            // 0.24.5 (the user's log, Hapoel Jerusalem away): the home tile, on the left, was still
            // on the stats from an earlier match — "HJFC Player Stats" came first and was clicked,
            // and the opponent's six tabs matched no stored match. Only OUR tile's title is clicked:
            // the short name of the tile that offered "<our club> Stats", else (our tile already on
            // the stats) the title that isn't the other club's — ReportTiles.PickOurs.
            var allTitles = Texts(root).Where(t => Plain(t.Text).EndsWith(" " + PlayerStatsTab, StringComparison.Ordinal))
                .GroupBy(t => Plain(t.Text).Trim()).Select(g => g.First()).ToList();
            var abbrs = allTitles.Select(t => FMMatchData.Core.ReportTiles.Abbr(Plain(t.Text), " " + PlayerStatsTab)).ToList();
            var ours = FMMatchData.Core.ReportTiles.PickOurs(abbrs, ourAbbr, theirAbbrs, us);
            var titles = ours < 0 ? new List<(object El, string Text, IntPtr Ptr)>() : new List<(object El, string Text, IntPtr Ptr)> { allTitles[ours] };
            foreach (var other in allTitles.Where((t, i) => i != ours))
                Plugin.Log.LogInfo($"Clicks: \"{Plain(other.Text)}\" is not {(us.Length > 0 ? us : "our club")}'s tile — not clicked");
            // 0.23.10: a bare "Player Stats" is NEVER clicked. With the tile still on the formation
            // (its switch hadn't taken), the only such text was a link to the LEAGUE's player
            // stats — FM left the report altogether.
            var tableUp = false;
            if (titles.Count == 0) Plugin.Log.LogInfo(allTitles.Count == 0
                ? $"Clicks: the tile doesn't show \"… {PlayerStatsTab}\" (its switch to the stats didn't take) — the Player Stats screen isn't opened"
                : $"Clicks: none of the \"… {PlayerStatsTab}\" titles can be told to be {(us.Length > 0 ? us : "our club")}'s — the Player Stats screen isn't opened");
            foreach (var title in titles)
            {
                foreach (var how in new[] { "events", "mouse", "mouse-middle" })
                {
                    if (how == "events")
                    {
                        Aim(title.El, 12); GameUi.PointerMoveAt(title.El, 12); yield return 90;
                        GameUi.PointerDownAt(title.El, 12); yield return 40;
                        GameUi.PointerUpAt(title.El, 12);
                    }
                    else
                    {
                        if (!RealMouseDown(title.El, how == "mouse" ? 14 : -1)) { Plugin.Log.LogInfo("Clicks: FM isn't the window in front — the real mouse isn't used"); break; }
                        yield return 70;
                        RealMouseUp(); yield return 120;
                        RealMouseBack();
                    }
                    // FM takes a moment to put the table up — wait for the table itself.
                    for (var i = 0; i < 4 && !tableUp; i++)
                    {
                        yield return 500;
                        tableUp = Read("Player Stats", statsOnly: true);
                    }
                    if (tableUp) { Plugin.Log.LogInfo($"Clicks: \"{title.Text}\" opened the Player Stats screen ({how})"); break; }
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
                    Aim(el); GameUi.PointerDown(el); yield return 40; GameUi.PointerUp(el); yield return 650;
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
                if (firstTab != null) { Aim(firstTab); GameUi.PointerDown(firstTab); yield return 40; GameUi.PointerUp(firstTab); yield return 400; }
                // Out again the way the user leaves it: FM's back arrow, top left of the screen.
                var left = new List<string>();
                foreach (var arrow in BackArrows())
                {
                    if (!StatsScreenOpen()) break;
                    left.Add(GameUi.Name(arrow).Length > 0 ? GameUi.Name(arrow) : "(unnamed)");
                    Aim(arrow); GameUi.PointerDown(arrow); yield return 40; GameUi.PointerUp(arrow); yield return 800;
                }
                Plugin.Log.LogInfo(StatsScreenOpen()
                    ? $"Clicks: Player Stats — {read} tabs read; the back arrow didn't leave the screen (clicked: {(left.Count == 0 ? "nothing found top left" : string.Join(", ", left))}) — FM stays on it"
                    : $"Clicks: Player Stats — {read} tabs read, back on the report (\"{left.LastOrDefault()}\")");
                yield break;
            }

            // ── no Player Stats screen: the views of the report's own player table instead
            //    ("Key Statistics" dropdown — FM26's report, or FM27's tile once it shows the stats) ──
            // Only on a tile that did switch to the stats: with no "… Player Stats" title this may
            // not be the report at all, and nothing more is clicked (0.23.10).
            if (titles.Count == 0) yield break;
            var viewLabels = Texts(root).Count(t => t.Text == ViewLabel);
            if (viewLabels == 1) foreach (var wait in Views(root, ViewLabel)) yield return wait;
            else if (viewLabels > 1) Plugin.Log.LogInfo($"Clicks: {viewLabels} \"{ViewLabel}\" dropdowns on screen — which is yours can't be told, none is touched");
        }

        /// <summary>The Player Stats screen is the one on show: its last tab is on screen.</summary>
        private static bool StatsScreenOpen() => Texts(null!).Any(t => t.Text == StatsTabs[StatsTabs.Length - 1]);

        /// <summary>
        /// FM's back arrow: the small elements in the top left corner of the screen (the first 5% of
        /// its width, 10% of its height). One named "back" / "prev" comes first, then the leftmost.
        /// </summary>
        private static List<object> BackArrows()
        {
            var found = new List<(object El, float X, bool Named)>();
            foreach (var root in GameUi.Roots())
            {
                var r = Box(root);
                if (r.W < 400 || r.H < 300) continue;
                foreach (var e in GameUi.FindAll(root, x =>
                {
                    if (!GameUi.OnScreen(x) || GameUi.TextOf(x) != null || TrackerWindow.Owns(x) || HeadToHead.Owns(x)) return false;
                    var b = Box(x);
                    if (b.W < 16 || b.W > 80 || b.H < 16 || b.H > 80) return false;
                    var cx = b.X + b.W / 2; var cy = b.Y + b.H / 2;
                    return cx > r.X && cx < r.X + r.W * 0.05f && cy > r.Y && cy < r.Y + r.H * 0.10f;
                }, 8000))
                {
                    var n = GameUi.Name(e);
                    found.Add((e, Box(e).X, n.IndexOf("back", StringComparison.OrdinalIgnoreCase) >= 0 || n.IndexOf("prev", StringComparison.OrdinalIgnoreCase) >= 0));
                }
            }
            return found.OrderByDescending(f => f.Named).ThenBy(f => f.X).Select(f => f.El).Take(3).ToList();
        }

        // ── the real mouse (text links only answer it) ──

        [StructLayout(LayoutKind.Sequential)] private struct Pt { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] private struct Rc { public int L, T, R, B; }
        private delegate bool EnumProc(IntPtr hwnd, IntPtr l);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc f, IntPtr l);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder s, int n);
        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hwnd, out Rc r);
        [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hwnd, ref Pt p);
        [DllImport("user32.dll")] private static extern bool GetCursorPos(out Pt p);
        [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Pt p);
        [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);

        private static IntPtr _gameWindow;
        private static Pt _cursorWas;

        /// <summary>FM's own window (the process also owns BepInEx's console, which MainWindowHandle may name instead).</summary>
        private static IntPtr GameWindow()
        {
            if (_gameWindow != IntPtr.Zero) return _gameWindow;
            var me = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
            EnumWindows((h, _) =>
            {
                GetWindowThreadProcessId(h, out var pid);
                if (pid != me) return true;
                var name = new System.Text.StringBuilder(64);
                GetClassName(h, name, 64);
                if (name.ToString() != "UnityWndClass") return true;
                _gameWindow = h;
                return false;
            }, IntPtr.Zero);
            return _gameWindow;
        }

        internal static bool MoveMouse = true;
        private static bool _aimed;

        /// <summary>Where on the real screen a point of the element is; false when it can't be told.</summary>
        private static bool ScreenPoint(object el, float fromLeft, out Pt p)
        {
            p = default;
            var hwnd = GameWindow();
            if (hwnd == IntPtr.Zero || !GetClientRect(hwnd, out var client)) return false;
            var panel = Box(GameUi.TopOf(el));
            var b = Box(el);
            if (panel.W <= 0 || panel.H <= 0 || b.W <= 0) return false;
            var x = fromLeft < 0 ? b.X + b.W / 2 : b.X + Math.Min(fromLeft, Math.Max(1, b.W - 2));
            p = new Pt
            {
                X = (int)Math.Round((x - panel.X) * (client.R - client.L) / panel.W),
                Y = (int)Math.Round((b.Y + b.H / 2 - panel.Y) * (client.B - client.T) / panel.H),
            };
            return ClientToScreen(hwnd, ref p);
        }

        /// <summary>
        /// The real mouse pointer put on what is about to be clicked (0.23.10). The clicks are events
        /// sent into FM's panel, and they worked only while the real mouse was off FM's window: with
        /// it over the window FM keeps taking the pointer back to where the mouse is, between the
        /// press and the release. With the mouse ON the target, the two agree. Only while FM is the
        /// window in front AND the mouse is over it (off the window it is left alone); the pointer goes back where it was when the run ends.
        /// </summary>
        private static void Aim(object el, float fromLeft = -1)
        {
            if (!MoveMouse) return;
            try
            {
                var hwnd = GameWindow();
                if (hwnd == IntPtr.Zero || GetForegroundWindow() != hwnd || !ScreenPoint(el, fromLeft, out var p)) return;
                // A mouse that is off FM's window is left alone: that is the case that works as it is.
                if (!GetCursorPos(out var now)) return;
                if (!_aimed && WindowFromPoint(now) != hwnd) return;
                if (!_aimed) { _cursorWas = now; _aimed = true; }
                SetCursorPos(p.X, p.Y);
            }
            catch { }
        }

        /// <summary>
        /// The real pointer onto the element (<paramref name="fromLeft"/> pixels in, or its middle when
        /// negative) and the left button down. False — and nothing done — unless FM is the window in front.
        /// </summary>
        private static bool RealMouseDown(object el, float fromLeft)
        {
            var hwnd = GameWindow();
            if (hwnd == IntPtr.Zero || GetForegroundWindow() != hwnd || !GetClientRect(hwnd, out var client)) return false;
            var panel = Box(GameUi.TopOf(el));
            var b = Box(el);
            if (panel.W <= 0 || panel.H <= 0 || b.W <= 0) return false;
            var x = fromLeft < 0 ? b.X + b.W / 2 : b.X + Math.Min(fromLeft, Math.Max(1, b.W - 2));
            var p = new Pt
            {
                X = (int)Math.Round((x - panel.X) * (client.R - client.L) / panel.W),
                Y = (int)Math.Round((b.Y + b.H / 2 - panel.Y) * (client.B - client.T) / panel.H),
            };
            if (!ClientToScreen(hwnd, ref p)) return false;
            if (!_aimed) { GetCursorPos(out _cursorWas); _aimed = true; }
            SetCursorPos(p.X, p.Y);
            mouse_event(0x0001, 0, 0, 0, UIntPtr.Zero);   // a move in place, so FM sees the pointer arrive
            mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);   // left button down
            return true;
        }

        private static void RealMouseUp() => mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
        private static void RealMouseBack() => SetCursorPos(_cursorWas.X, _cursorWas.Y);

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

        /// <summary>
        /// 0.34.10: is the match report itself on screen — its side tiles, "View Stats", or the Player
        /// Stats screen's tabs? FM's post-match team talk shows the score too, and a read there used
        /// to spend the report's one scroll and click-through before the report was even open.
        /// </summary>
        internal static bool ReportOnScreen()
        {
            try
            {
                return Texts(null!).Select(t => Plain(t.Text).Trim()).Any(t =>
                    TileLabel.IsMatch(t) || t == StatsButton || t.EndsWith(" " + PlayerStatsTab, StringComparison.Ordinal) || t == StatsTabs[StatsTabs.Length - 1]);
            }
            catch { return true; }   // can't tell: read it as before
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
