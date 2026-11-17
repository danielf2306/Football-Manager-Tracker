using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Press a key (Insert by default — Recorder.SendKey) on any screen to write the UI binding tree
    /// as it is right now — e.g. on the Full-Time Report / Match Stats, which
    /// is where ratings and team stats get loaded (they aren't there yet at
    /// the final whistle).
    ///
    /// The key is polled on a background thread (GetAsyncKeyState, no Unity
    /// references needed; a tap shorter than the poll — remote desktop — is
    /// caught by the "pressed since last call" bit); the dump itself runs on the game's main thread,
    /// in a postfix on SI.Bindable.Bindings.Update, so it never reads the
    /// tree while the UI is changing it. A screen the app understands is also
    /// sent to it (ScreenCapture.KeyPressed).
    /// </summary>
    public static class HotkeyDump
    {
        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        private static volatile bool _requested;
        private static string _outDir = "";

        public static void Install(Harmony harmony, string outDir, int virtualKey)
        {
            _outDir = outDir;
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Hotkey dump: SI.Bindable.Bindings.Update not found — hotkey disabled");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(HotkeyDump).GetMethod(nameof(OnUpdate), BindingFlags.Static | BindingFlags.NonPublic)));

            new Thread(() =>
            {
                var wasDown = false;
                // Both plugins poll the same key. A remote-desktop tap is seen only through
                // "pressed since the last call", which the FIRST caller clears — so one press
                // reached one plugin. Whoever sees the press says so here, for the other one.
                var shared = $"FMPlugins.KeyPress.{virtualKey}";
                long seen = AppDomain.CurrentDomain.GetData(shared) is long s0 ? s0 : 0, mine = 0;
                GetAsyncKeyState(virtualKey); // clears a stale "pressed since last call" bit
                while (true)
                {
                    var state = GetAsyncKeyState(virtualKey);
                    var down = (state & 0x8000) != 0;
                    // A remote-desktop key (TeamViewer) goes down and up within
                    // one poll, so "is down now" never sees it; the low bit —
                    // pressed since the last call — still does.
                    var tapped = !down && (state & 0x0001) != 0;
                    var now = Environment.TickCount64;
                    var local = (down && !wasDown) || tapped;
                    var told = AppDomain.CurrentDomain.GetData(shared) is long t ? t : 0;
                    var remote = told != seen;
                    seen = told;
                    if ((local || remote) && now - mine > 500)
                    {
                        mine = now;
                        if (local && !remote) { seen = now; AppDomain.CurrentDomain.SetData(shared, now); }
                        _requested = true;
                        Plugin.Log.LogInfo($"Hotkey: binding dump requested{(local ? "" : " (the press was seen by FM Match Data)")} — writing on the next UI update");
                    }
                    wasDown = down;
                    Thread.Sleep(50);
                }
            }) { IsBackground = true, Name = "FMTrackerBridge hotkey" }.Start();
            Plugin.Log.LogInfo($"Binding dump hotkey armed (virtual key 0x{virtualKey:X2})");
        }

        private static void OnUpdate(object __instance)
        {
            if (!_requested) return;
            _requested = false;
            try
            {
                Directory.CreateDirectory(_outDir);
                BindingTreeDump.RunBindings(__instance, 0, Path.Combine(_outDir, $"bindings-hotkey-{DateTime.Now:yyyyMMdd-HHmmss}.txt"));
                ScreenCapture.KeyPressed(__instance);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError("Hotkey binding dump failed (game unaffected): " + e);
            }
        }
    }
}
