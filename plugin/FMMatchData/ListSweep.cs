using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;
using FMTrackerBridge;

namespace FMMatchData
{
    /// <summary>
    /// FM draws — and binds — only the rows of a list that are on screen (a 51-player squad binds
    /// ~30, a 34-row Transfer History ~10). To read the WHOLE list without the user scrolling, the
    /// squad, Transfer History and match report (its player list: the substitutes) screens are swept once: every vertical scroll bar on the screen is
    /// moved top to bottom in steps, the rows FM binds at each step are collected, the bars are put
    /// back, and the union is stored once (one pop-up). ~0.3 s per step. `[Screens] ReadWholeLists`.
    /// Once per screen and in-game day by itself; always on the key.
    /// </summary>
    internal static class ListSweep
    {
        internal static bool Enabled = true;
        private static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(300);
        private const int MaxBars = 6, MaxSteps = 14;

        private sealed class Bar { public object Scroller = null!; public float Original, Low, High, Step; }

        private static readonly HashSet<string> Done = new();
        private static List<Bar>? _bars;
        private static long _tree;
        private static int _bar, _steps;
        private static float _pos;
        private static bool _moved;
        private static DateTime _next, _started;
        private static string _club = "", _trigger = "auto";
        private static string? _today;
        private static Squad? _squad;
        private static TransferHistory? _transfers;
        private static ScreenResult? _match;

        internal static bool Active => _bars != null;
        internal static bool ActiveOn(long tree) => _bars != null && _tree == tree;

        /// <summary>
        /// Starts a sweep of this screen (or joins the one running on it); false = no sweep, store the
        /// read as it is. `id` names the list ("squad|2026-07-24"): by itself it is swept once.
        /// </summary>
        internal static bool Begin(long tree, string id, string trigger, string club, string? today)
        {
            if (!Enabled || HeadToHead.MatchLive) return false;
            if (_bars != null) return _tree == tree;
            if (trigger != "key" && Done.Contains(id)) return false;
            List<Bar> bars;
            try { bars = FindBars(); }
            catch (Exception e) { Plugin.Log.LogWarning("Whole list: looking for FM's scroll bars failed — reading what's on screen: " + (e.InnerException ?? e).Message); Done.Add(id); return false; }
            Done.Add(id);
            if (bars.Count == 0)
            {
                Plugin.Log.LogInfo("Whole list: nothing to scroll on this screen — everything is on it");
                return false;
            }
            _bars = bars; _tree = tree; _bar = 0; _steps = 0; _pos = bars[0].Low; _moved = false;
            _next = DateTime.UtcNow; _started = _next;
            _club = club; _today = today; _trigger = trigger; _squad = null; _transfers = null; _match = null;
            Plugin.Log.LogInfo($"Whole list: scrolling {bars.Count} list(s) to read every row — " + string.Join(", ", bars.Select(b => $"{b.High - b.Low:0} px in steps of {b.Step:0}")));
            return true;
        }

        /// <summary>A match report read at one step: the first read that saved something is the one told.</summary>
        internal static void Offer(ScreenResult match)
        {
            if (_match == null || (_match.Tone == "muted" && match.Tone != "muted")) _match = match;
            else if (match.Tone != "muted") Plugin.Log.LogInfo("Screens (scrolling): " + match.Log);
        }

        internal static void Offer(Squad squad)
        {
            if (_squad == null) { _squad = squad; return; }
            foreach (var p in squad.Players)
                if (!_squad.Players.Any(x => x.FmId == p.FmId)) _squad.Players.Add(p);
        }

        internal static void Offer(TransferHistory t)
        {
            if (_transfers == null) { _transfers = t; return; }
            _transfers.Season ??= t.Season;
            _transfers.Year ??= t.Year;
            foreach (var x in t.Transfers)
                if (!_transfers.Transfers.Any(y => y.Direction == x.Direction && y.Name == x.Name && y.Club == x.Club && y.Date == x.Date)) _transfers.Transfers.Add(x);
        }

        /// <summary>One step: read what the last move brought, then move on; the last step stores it all.</summary>
        internal static void Tick(object tree, Func<string, bool> keep)
        {
            var bars = _bars;
            if (bars == null) return;
            var now = DateTime.UtcNow;
            if (now < _next) return;
            try
            {
                if (_moved)
                {
                    Collect(tree, keep);
                    _moved = false;
                    var b = bars[_bar];
                    if (_pos >= b.High - 0.5f || ++_steps >= MaxSteps)
                    {
                        Move(b, b.Original);
                        _bar++; _steps = 0;
                        if (_bar < bars.Count) _pos = bars[_bar].Low;
                    }
                    else _pos = Math.Min(b.High, _pos + b.Step);
                }
                // A bar that left the screen (the user moved on) is skipped.
                while (_bar < bars.Count && !GameUi.Attached(bars[_bar].Scroller)) { _bar++; _steps = 0; if (_bar < bars.Count) _pos = bars[_bar].Low; }
                if (_bar >= bars.Count || now - _started > TimeSpan.FromSeconds(25)) { Finish(tree, keep); return; }
                Move(bars[_bar], _pos);
                _moved = true;
                _next = now + Settle;
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning("Whole list: scrolling failed — keeping what was read: " + (e.InnerException ?? e).Message);
                Finish(tree, keep);
            }
        }

        private static void Collect(object tree, Func<string, bool> keep)
        {
            var raw = BindPath.Collect(tree, keep);
            var lines = Bindings.Parse(raw);
            // Every step of the sweep goes to the app too (AppHandoff): FM binds only the rows on screen.
            if (!HeadToHead.MatchLive) AppHandoff.Publish(raw, "scrolling");
            if (SquadParser.ParseSquad(lines) is { } squad) Offer(squad);
            if (SquadParser.ParseTransferHistory(lines) is { } transfers) Offer(transfers);
            if (ScreenWatcher.ReadMatch(lines, _club, _today) is { } match) Offer(match.Result);
        }

        /// <summary>The screen being swept went away (its tree no longer updates): store what was read.</summary>
        internal static void ExpireIfStale()
        {
            if (_bars != null && DateTime.UtcNow - _started > TimeSpan.FromSeconds(30)) Finish(null, _ => false);
        }

        private static void Finish(object? tree, Func<string, bool> keep)
        {
            var bars = _bars;
            _bars = null;
            if (bars != null)
                foreach (var b in bars) { try { if (GameUi.Attached(b.Scroller)) Move(b, b.Original); } catch { } }
            try { if (tree != null) Collect(tree, keep); } catch { }
            Plugin.Log.LogInfo($"Whole list: read {(_squad != null ? $"{_squad.Players.Count} squad players" : "")}{(_squad != null && _transfers != null ? " and " : "")}{(_transfers != null ? $"{_transfers.Transfers.Count} transfers" : "")}{(_match != null ? " a match report" : "")}{(_squad == null && _transfers == null && _match == null ? "nothing" : "")} in {(DateTime.UtcNow - _started).TotalSeconds:0.0} s");
            if (_match != null) ScreenWatcher.Show(_match, _trigger);
            if (_squad != null) ScreenWatcher.Show(Data.ApplySquad(_squad, _club, _today), _trigger);
            if (_transfers != null) ScreenWatcher.Show(Data.ApplyTransfers(_transfers, _club, _today), _trigger);
            _squad = null; _transfers = null; _match = null;
        }

        private static void Move(Bar b, float value) => GameUi.Set(b.Scroller, "value", Math.Max(b.Low, Math.Min(b.High, value)));

        /// <summary>The vertical scroll bars drawn on FM's screen that have somewhere to go.</summary>
        private static List<Bar> FindBars()
        {
            var bars = new List<Bar>();
            var root = GameUi.Root();
            if (root == null) return bars;
            foreach (var el in GameUi.FindAll(root, e => GameUi.As(e, "UnityEngine.UIElements.Scroller") != null))
            {
                var s = GameUi.As(el, "UnityEngine.UIElements.Scroller")!;
                float low = Num(s, "lowValue"), high = Num(s, "highValue"), height = GameUi.Height(s);
                if (Convert.ToInt32(Refl.Get(s, "direction") ?? 0) != 1) continue;   // SliderDirection.Vertical
                // A list FM hasn't laid out yet reads a NaN height and a range of ~2^31 (the user's log:
                // "2147484000 px in steps of NaN" — 19 s of steps that read nothing): skipped.
                if (!float.IsFinite(height) || !float.IsFinite(low) || !float.IsFinite(high) || high - low > 1_000_000f) continue;
                if (!(high - low > 20) || height < 60 || TrackerWindow.Owns(el) || HeadToHead.Owns(el)) continue;
                var step = Math.Max(120f, height * 0.6f);
                if ((high - low) / step > MaxSteps - 1) step = (high - low) / (MaxSteps - 1);
                bars.Add(new Bar { Scroller = s, Original = Num(s, "value"), Low = low, High = high, Step = step });
                if (bars.Count >= MaxBars) break;
            }
            return bars;
        }

        private static float Num(object o, string prop) { try { return Convert.ToSingle(Refl.Get(o, prop) ?? 0f); } catch { return 0f; } }
    }
}
