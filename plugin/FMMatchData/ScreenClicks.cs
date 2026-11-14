using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using FMMatchData.Core.Screens;

namespace FMMatchData
{
    /// <summary>
    /// The clicks a match report needs, made by the plugin (0.16.0, `[Screens] ClickThrough`):
    ///  • the player list's view dropdown ("Key Statistics") — every other view is picked in turn,
    ///    read (each binds more columns for the same rows), and the first one is put back;
    ///  • "View Stats" — opened, read (the advanced team stats), and closed with Esc.
    /// A click is what the mouse does: a pointer-down and a pointer-up at the element's centre, sent
    /// through FM's own UI panel, so whatever FM hung on the element runs. Nothing is known about
    /// FM's element names here — the dropdown's options are simply the texts that appear when it
    /// opens. Once per report by itself, always on the key; every step is logged ("Clicks: …"),
    /// and anything unexpected ends the run with the screen as it is.
    /// </summary>
    internal static class ScreenClicks
    {
        internal static bool Enabled = true;
        private const string ViewLabel = "Key Statistics", StatsButton = "View Stats";
        private const int MaxViews = 10;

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
                if (DateTime.UtcNow - _started > TimeSpan.FromSeconds(30)) { Plugin.Log.LogWarning("Clicks: took too long — stopped"); End(); return; }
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
            if (_run != null && DateTime.UtcNow - _started > TimeSpan.FromSeconds(30)) End();
        }

        private static void End()
        {
            _run = null; _treeNow = null;
            if (_result != null && _result.Tone != "muted") ScreenWatcher.Show(_result, _trigger);
            _result = null;
        }

        private static void Read(string what)
        {
            if (_treeNow == null) return;
            var lines = Bindings.Parse(BindPath.Collect(_treeNow, _keep));
            if (ScreenWatcher.ReadMatch(lines, _club, _today) is not { } match) return;
            Plugin.Log.LogInfo($"Clicks: {what} → {match.Result.Log}");
            if (_result == null || (_result.Tone == "muted" && match.Result.Tone != "muted")) _result = match.Result;
        }

        private static bool HasAdvancedStats()
        {
            if (_treeNow == null) return false;
            return BindPath.Collect(_treeNow, p => p.Contains("HomeTeamStats")).Count > 0;
        }

        private static IEnumerator<int> Steps()
        {
            yield return 150;
            var root = GameUi.Root();
            if (root == null) yield break;

            // ── the player list's views ──
            var label = Texts(root).FirstOrDefault(t => t.Text == ViewLabel).El;
            if (label == null) Plugin.Log.LogInfo($"Clicks: no \"{ViewLabel}\" dropdown on this report");
            else
            {
                var current = ViewLabel;
                List<string>? views = null;
                for (var i = 0; i <= MaxViews; i++)
                {
                    // Open the dropdown: its options are the texts that weren't there before.
                    var shown = Texts(root);
                    var before = new HashSet<IntPtr>(shown.Select(t => t.Ptr));
                    var anchor = shown.FirstOrDefault(t => t.Text == current).El;
                    if (anchor == null) { Plugin.Log.LogInfo($"Clicks: the dropdown showing \"{current}\" is gone — stopped"); break; }
                    GameUi.PointerDown(anchor); yield return 40;
                    GameUi.PointerUp(anchor); yield return 220;
                    var options = Texts(root).Where(t => !before.Contains(t.Ptr) && t.Text.Length is > 1 and < 40).ToList();
                    if (views == null)
                    {
                        views = options.Select(o => o.Text).Distinct().Where(t => t != ViewLabel).Take(MaxViews).ToList();
                        Plugin.Log.LogInfo(options.Count == 0
                            ? "Clicks: the dropdown didn't open (no new texts after the click)"
                            : $"Clicks: views — {string.Join(", ", options.Select(o => o.Text).Distinct())}");
                        if (options.Count == 0) break;
                    }
                    // The next view to read; after the last one, the first view goes back.
                    var done = i >= views.Count;
                    var want = done ? ViewLabel : views[i];
                    var option = options.FirstOrDefault(o => o.Text == want).El;
                    if (option == null)
                    {
                        Plugin.Log.LogInfo($"Clicks: \"{want}\" isn't in the open list — closing it");
                        GameUi.PointerDown(anchor); yield return 40;
                        GameUi.PointerUp(anchor); yield return 150;
                        break;
                    }
                    GameUi.PointerDown(option); yield return 40;
                    GameUi.PointerUp(option); yield return 330;
                    current = want;
                    if (done) break;
                    Read($"view \"{want}\"");
                }
            }

            // ── View Stats: the advanced team stats ──
            var button = Texts(root).FirstOrDefault(t => t.Text == StatsButton).El;
            if (button == null) { Plugin.Log.LogInfo($"Clicks: no \"{StatsButton}\" button on this report"); yield break; }
            if (HasAdvancedStats()) { Plugin.Log.LogInfo("Clicks: the advanced stats are on screen already"); yield break; }
            GameUi.PointerDown(button); yield return 40;
            GameUi.PointerUp(button); yield return 450;
            if (!HasAdvancedStats()) { yield return 500; }
            if (!HasAdvancedStats()) { Plugin.Log.LogInfo($"Clicks: \"{StatsButton}\" didn't open (no advanced stats after the click)"); yield break; }
            Read("View Stats");
            // Closed the way the keyboard closes it — only when FM is the window in front.
            if (GetForegroundWindow() == System.Diagnostics.Process.GetCurrentProcess().MainWindowHandle)
            {
                keybd_event(0x1B, 0, 0, UIntPtr.Zero);
                yield return 30;
                keybd_event(0x1B, 0, 2, UIntPtr.Zero);
                Plugin.Log.LogInfo("Clicks: View Stats read and closed (Esc)");
            }
            else Plugin.Log.LogInfo("Clicks: View Stats read — left open (FM isn't the window in front, so no Esc was sent)");
            yield return 200;
        }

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
