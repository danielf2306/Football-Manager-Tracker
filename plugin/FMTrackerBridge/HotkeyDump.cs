using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Writes the UI binding tree of whatever screen is open — that's where
    /// ratings, team stats, competition trees and tables get loaded. Two
    /// triggers, both landing on the game's main thread in a postfix on
    /// SI.Bindable.Bindings.Update so the tree is never read mid-change:
    ///
    ///  • Automatic (no key — works over a phone RDP session): when the tree
    ///    grows or shrinks noticeably (a screen or tab opened) and then holds
    ///    still for a couple of seconds (its data finished loading), dump it.
    ///    Capped per session.
    ///  • A key (Scroll Lock by default), polled with GetAsyncKeyState.
    ///
    /// Files: matches/bindings-auto-…-&lt;screen&gt;.txt / bindings-hotkey-….txt
    /// </summary>
    public static class HotkeyDump
    {
        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        private static volatile bool _requested;
        private static string _outDir = "";

        private static bool _auto;
        private static int _autoLeft;
        private static volatile string _lastScreen = "";

        private const double StableSeconds = 2.0;
        private const int MinChange = 40;

        /// <summary>Per Bindings instance: node counts seen and dumped.</summary>
        private sealed class Watch
        {
            public int LastSeen = -1;
            public int LastDumped = -1;
            public DateTime StableSince;
            public DateTime NextCheck;
        }
        private static readonly Dictionary<IntPtr, Watch> Watches = new();

        public static void Install(Harmony harmony, string outDir, int virtualKey, bool auto, int autoMax)
        {
            _outDir = outDir;
            _auto = auto;
            _autoLeft = autoMax;
            var update = AccessTools.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Binding dump: SI.Bindable.Bindings.Update not found — dumps disabled");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(HotkeyDump).GetMethod(nameof(OnUpdate), BindingFlags.Static | BindingFlags.NonPublic)));

            // Remember which screen opened last, to name the auto dumps.
            var bind = AccessTools.Method("SI.Bindable.Panel:Bind");
            if (bind != null)
                harmony.Patch(bind, postfix: new HarmonyMethod(typeof(HotkeyDump).GetMethod(nameof(OnPanelBind), BindingFlags.Static | BindingFlags.NonPublic)));

            if (virtualKey > 0)
            {
                new Thread(() =>
                {
                    var wasDown = false;
                    while (true)
                    {
                        var down = (GetAsyncKeyState(virtualKey) & 0x8000) != 0;
                        if (down && !wasDown)
                        {
                            _requested = true;
                            Plugin.Log.LogInfo("Hotkey: binding dump requested — writing on the next UI update");
                        }
                        wasDown = down;
                        Thread.Sleep(50);
                    }
                }) { IsBackground = true, Name = "FMTrackerBridge hotkey" }.Start();
            }
            Plugin.Log.LogInfo($"Binding dumps armed — automatic: {(auto ? $"on (up to {autoMax})" : "off")}, key: {(virtualKey > 0 ? $"0x{virtualKey:X2}" : "off")}");
        }

        private static void OnPanelBind(object __instance)
        {
            try
            {
                var name = Refl.Str(__instance, "InstanceName");
                if (string.IsNullOrWhiteSpace(name)) name = Refl.Get(__instance, "PanelID")?.ToString() ?? "";
                if (!string.IsNullOrWhiteSpace(name)) _lastScreen = name;
            }
            catch { /* naming only */ }
        }

        private static void OnUpdate(object __instance)
        {
            try
            {
                if (_requested)
                {
                    _requested = false;
                    Dump(__instance, "hotkey");
                    return;
                }
                if (_auto && _autoLeft > 0) AutoCheck(__instance);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Binding dump failed (game unaffected): " + e);
            }
        }

        private static void AutoCheck(object bindings)
        {
            var key = (bindings as Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase)?.Pointer ?? IntPtr.Zero;
            if (!Watches.TryGetValue(key, out var w)) Watches[key] = w = new Watch();

            var now = DateTime.UtcNow;
            if (now < w.NextCheck) return;
            w.NextCheck = now.AddMilliseconds(500);

            var count = NodeCount(bindings);
            if (count < 0) return;
            if (count != w.LastSeen) { w.LastSeen = count; w.StableSince = now; return; }
            if ((now - w.StableSince).TotalSeconds < StableSeconds) return;
            if (w.LastDumped >= 0 && Math.Abs(count - w.LastDumped) < Math.Max(MinChange, w.LastDumped / 20)) return;

            w.LastDumped = count;
            _autoLeft--;
            Dump(bindings, "auto");
        }

        private static int NodeCount(object bindings)
        {
            var nodes = Refl.Get(bindings, "m_nodes");
            return nodes == null ? -1 : (Refl.Get<int>(nodes, "Count") ?? -1);
        }

        private static void Dump(object bindings, string trigger)
        {
            Directory.CreateDirectory(_outDir);
            var screen = new string((_lastScreen ?? "").Select(c => char.IsLetterOrDigit(c) ? c : '_').ToArray()).Trim('_');
            if (screen.Length > 40) screen = screen.Substring(0, 40);
            var file = $"bindings-{trigger}-{DateTime.Now:yyyyMMdd-HHmmss}{(screen.Length > 0 ? "-" + screen : "")}.txt";
            BindingTreeDump.RunBindings(bindings, 0, Path.Combine(_outDir, file));
        }
    }
}
