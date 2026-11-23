using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using static FMKitPicker.Native;

namespace FMKitPicker
{
    /// <summary>
    /// The picker's UI, on a thread of its own with its own Win32 windows (so
    /// nothing here can stall FM's frame):
    ///  • a "Kit Picker" button laid over FM's top bar, beside Instant Result
    ///    / Go To Match, shown only while ScreenWatch sees the pre-match Team
    ///    Selection screen and FM is the active window;
    ///  • the picker: each team's kits drawn as shirts (FM's kit colours),
    ///    Auto / Home / Away / Third, and Ready — which stores the choice
    ///    (ScreenWatch.Choice) for KitOverride to apply when the match loads.
    /// The windows are top-most and unowned (an owner on FM's thread would tie
    /// their input to FM's), and hide whenever FM isn't in front.
    /// </summary>
    internal static class PickerWindow
    {
        private const uint WM_OPEN = WM_APP + 1;
        private static readonly string[] Labels = { "Auto", "Home", "Away", "Third" };

        // Colours of the window itself (FM's dark-green match-day look).
        private static readonly uint Bg = Rgb(16, 28, 26), Panel = Rgb(26, 44, 40), PanelEdge = Rgb(44, 70, 62),
            Header = Rgb(24, 84, 44), Ink = Rgb(240, 244, 242), Muted = Rgb(150, 170, 164), Accent = Rgb(214, 25, 104),
            ButtonBg = Rgb(30, 70, 46), ButtonEdge = Rgb(92, 150, 112), Unknown = Rgb(72, 84, 80);

        private static WndProc? _buttonProc, _pickerProc; // kept alive: Windows calls them
        private static IntPtr _button, _picker, _fm;
        private static int _offsetX, _offsetY, _openKey;
        private static bool _showButton;
        private static double _scale = 1;
        private static bool _buttonHot, _buttonChosen;
        private static int _buttonW, _buttonH;

        // picker state (this thread only)
        private static PickerSnapshot _shown = new();
        private static int _my, _opp; // 0 Auto, 1 Home, 2 Away, 3 Third
        private static readonly List<(RECT r, string action)> Hits = new();

        public static void Start(bool showButton, int offsetX, int offsetY, int openKey)
        {
            _showButton = showButton; _offsetX = offsetX; _offsetY = offsetY; _openKey = openKey;
            new Thread(Run) { IsBackground = true, Name = "FMKitPicker window" }.Start();
            if (openKey > 0) new Thread(WatchKey) { IsBackground = true, Name = "FMKitPicker key" }.Start();
        }

        private static void Run()
        {
            try
            {
                var inst = GetModuleHandleW(null);
                _buttonProc = ButtonProc; _pickerProc = PickerProc;
                Register("FMKitPickerButton", _buttonProc, inst, IDC_HAND);
                Register("FMKitPickerWindow", _pickerProc, inst, IDC_ARROW);
                _button = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE, "FMKitPickerButton", "Kit Picker",
                    WS_POPUP, 0, 0, 120, 34, IntPtr.Zero, IntPtr.Zero, inst, IntPtr.Zero);
                _picker = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_TOPMOST, "FMKitPickerWindow", "Kit Picker",
                    WS_POPUP, 0, 0, 720, 500, IntPtr.Zero, IntPtr.Zero, inst, IntPtr.Zero);
                if (_button == IntPtr.Zero || _picker == IntPtr.Zero)
                {
                    Plugin.Log.LogError($"[picker] could not create the picker window (error {Marshal.GetLastWin32Error()}) — use the config file's [Kits] instead");
                    return;
                }
                SetTimer(_button, (UIntPtr)1, 250, IntPtr.Zero);
                Plugin.Log.LogInfo("[picker] window ready");
                while (GetMessageW(out var msg, IntPtr.Zero, 0, 0) > 0)
                {
                    TranslateMessage(ref msg);
                    DispatchMessageW(ref msg);
                }
            }
            catch (Exception e) { Plugin.Log.LogError("[picker] window thread stopped (game unaffected): " + e); }
        }

        private static void Register(string name, WndProc proc, IntPtr inst, int cursor)
        {
            var wc = new WNDCLASSEX
            {
                cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
                lpfnWndProc = Marshal.GetFunctionPointerForDelegate(proc),
                hInstance = inst,
                hCursor = LoadCursorW(IntPtr.Zero, (IntPtr)cursor),
                lpszClassName = name,
            };
            if (RegisterClassExW(ref wc) == 0) Plugin.Log.LogWarning($"[picker] RegisterClassEx {name}: error {Marshal.GetLastWin32Error()}");
        }

        private static void WatchKey()
        {
            GetAsyncKeyState(_openKey);
            var was = false;
            while (true)
            {
                var s = GetAsyncKeyState(_openKey);
                var down = (s & 0x8000) != 0;
                if ((down && !was) || (!down && (s & 1) != 0)) PostMessageW(_button, WM_OPEN, IntPtr.Zero, IntPtr.Zero);
                was = down;
                Thread.Sleep(40);
            }
        }

        // ── keeping the windows on FM ───────────────────────────────────

        private static IntPtr FindFm()
        {
            var pid = (uint)Environment.ProcessId;
            IntPtr found = IntPtr.Zero;
            EnumWindows((h, _) =>
            {
                GetWindowThreadProcessId(h, out var p);
                if (p != pid || !IsWindowVisible(h)) return true;
                var cls = new StringBuilder(64);
                GetClassNameW(h, cls, cls.Capacity);
                if (cls.ToString() != "UnityWndClass") return true;
                found = h;
                return false;
            }, IntPtr.Zero);
            return found;
        }

        /// <summary>FM's client area on screen, and the scale its UI is drawn at (1 = 1917 px wide, the screenshot it was laid out from).</summary>
        private static bool FmArea(out RECT area)
        {
            area = default;
            if (_fm == IntPtr.Zero || !IsWindow(_fm)) _fm = FindFm();
            if (_fm == IntPtr.Zero || IsIconic(_fm) || !GetClientRect(_fm, out var c) || c.Width < 200) return false;
            var o = new POINT(0, 0);
            ClientToScreen(_fm, ref o);
            area = new RECT(o.X, o.Y, o.X + c.Width, o.Y + c.Height);
            _scale = Math.Clamp(c.Width / 1917.0, 0.5, 3.0);
            return true;
        }

        private static int S(double v) => (int)Math.Round(v * _scale);

        private static void Sync()
        {
            var fg = GetForegroundWindow();
            var haveFm = FmArea(out var fm);
            var fmInFront = haveFm && (fg == _fm || fg == _button || fg == _picker);

            // The picker closes itself when the screen goes (Go To Match, another screen).
            var showing = ScreenWatch.Showing();
            if (IsWindowVisible(_picker) && (!showing || !haveFm)) ShowWindow(_picker, SW_HIDE);

            var wantButton = _showButton && showing && fmInFront && !IsWindowVisible(_picker);
            if (wantButton)
            {
                // Laid out from the 1917-px-wide screenshot: Instant Result starts at x 1493,
                // the top bar's buttons sit at y 14–48 of FM's client area.
                int w = S(132), h = S(34);
                int x = fm.Right - S(1917 - 1485) - w + _offsetX, y = fm.Top + S(14) + _offsetY;
                SetWindowPos(_button, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                if (w != _buttonW || h != _buttonH)
                {
                    _buttonW = w; _buttonH = h;
                    SetWindowRgn(_button, CreateRoundRectRgn(0, 0, w + 1, h + 1, S(8), S(8)), true);
                }
                var chosen = Chosen();
                if (chosen != _buttonChosen) { _buttonChosen = chosen; InvalidateRect(_button, IntPtr.Zero, false); }
            }
            else if (IsWindowVisible(_button)) ShowWindow(_button, SW_HIDE);

            if (IsWindowVisible(_picker) && !fmInFront) ShowWindow(_picker, SW_HIDE);
        }

        /// <summary>A kit (not Auto) chosen for the match on screen — the button turns pink and says so.</summary>
        private static bool Chosen() =>
            ScreenWatch.Choice is { } c && c.Opponent == ScreenWatch.Current.Opponent && (c.My >= 0 || c.Opp >= 0);

        private static void Open()
        {
            var snap = ScreenWatch.Current;
            if (!ScreenWatch.Showing()) { Plugin.Log.LogInfo("[picker] the Kit Picker opens on the Team Selection screen before a match"); return; }
            if (!FmArea(out var fm)) return;
            _shown = snap;
            var c = ScreenWatch.Choice;
            var same = c != null && c.Opponent == snap.Opponent;
            _my = same ? c!.My + 1 : 0;
            _opp = same ? c!.Opp + 1 : 0;
            int w = S(720), h = S(500);
            SetWindowPos(_picker, HWND_TOPMOST, fm.Left + (fm.Width - w) / 2, fm.Top + (fm.Height - h) / 2, w, h, SWP_SHOWWINDOW);
            SetWindowRgn(_picker, CreateRoundRectRgn(0, 0, w + 1, h + 1, S(14), S(14)), true);
            ShowWindow(_button, SW_HIDE);
            SetForegroundWindow(_picker);
            InvalidateRect(_picker, IntPtr.Zero, false);
        }

        private static void Close(bool ready)
        {
            if (ready)
            {
                // Auto / Auto is a choice too: it beats a kit set in the config file for this match.
                ScreenWatch.Choice = new KitChoice { Opponent = _shown.Opponent, MyTeam = _shown.MyTeam, My = _my - 1, Opp = _opp - 1 };
                ScreenWatch.ChoiceUsed = false;
                Plugin.Log.LogInfo($"[picker] Ready: my team {Labels[_my]}, opponent ({_shown.Opponent}) {Labels[_opp]} — applied when the match loads");
            }
            ShowWindow(_picker, SW_HIDE);
            if (_fm != IntPtr.Zero) SetForegroundWindow(_fm);
            Sync();
        }

        // ── window procedures ───────────────────────────────────────────

        private static IntPtr ButtonProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
        {
            try
            {
                switch (msg)
                {
                    case WM_TIMER:
                        Sync();
                        if (IsWindowVisible(_picker) && !ReferenceEquals(_shown, ScreenWatch.Current) && ScreenWatch.Current.OnScreen)
                        {
                            _shown = ScreenWatch.Current; // newer read of the same screen (colours learnt meanwhile)
                            InvalidateRect(_picker, IntPtr.Zero, false);
                        }
                        return IntPtr.Zero;
                    case WM_OPEN:
                        if (IsWindowVisible(_picker)) Close(false); else Open();
                        return IntPtr.Zero;
                    case WM_MOUSEACTIVATE:
                        return (IntPtr)MA_NOACTIVATE;
                    case WM_MOUSEMOVE:
                        if (!_buttonHot)
                        {
                            _buttonHot = true;
                            var tme = new TRACKMOUSEEVENT { cbSize = (uint)Marshal.SizeOf<TRACKMOUSEEVENT>(), dwFlags = TME_LEAVE, hwndTrack = hWnd };
                            TrackMouseEvent(ref tme);
                            InvalidateRect(hWnd, IntPtr.Zero, false);
                        }
                        return IntPtr.Zero;
                    case WM_MOUSELEAVE:
                        _buttonHot = false;
                        InvalidateRect(hWnd, IntPtr.Zero, false);
                        return IntPtr.Zero;
                    case WM_LBUTTONUP:
                        Open();
                        return IntPtr.Zero;
                    case WM_ERASEBKGND:
                        return (IntPtr)1;
                    case WM_PAINT:
                        Paint(hWnd, PaintButton);
                        return IntPtr.Zero;
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[picker] button: " + e.Message); }
            return DefWindowProcW(hWnd, msg, wParam, lParam);
        }

        private static IntPtr PickerProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
        {
            try
            {
                switch (msg)
                {
                    case WM_LBUTTONUP:
                        Click(LoWord(lParam), HiWord(lParam));
                        return IntPtr.Zero;
                    case WM_KEYDOWN:
                        var key = (int)wParam;
                        if (key == VK_ESCAPE) Close(false);
                        else if (key == VK_RETURN) Close(true);
                        else if (key == VK_LEFT) Step(ref _my, -1, true);
                        else if (key == VK_RIGHT) Step(ref _my, 1, true);
                        return IntPtr.Zero;
                    case WM_CLOSE:
                        Close(false);
                        return IntPtr.Zero;
                    case WM_ERASEBKGND:
                        return (IntPtr)1;
                    case WM_PAINT:
                        Paint(hWnd, PaintPicker);
                        return IntPtr.Zero;
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[picker] window: " + e.Message); }
            return DefWindowProcW(hWnd, msg, wParam, lParam);
        }

        private static void Click(int x, int y)
        {
            foreach (var (r, action) in Hits)
            {
                if (!r.Contains(x, y)) continue;
                var mine = action.StartsWith("my");
                switch (action)
                {
                    case "ready": Close(true); return;
                    case "cancel": Close(false); return;
                    case "myprev": case "oppprev":
                    case "mynext": case "oppnext":
                        var dir = action.EndsWith("prev") ? -1 : 1;
                        if (mine) Step(ref _my, dir, true); else Step(ref _opp, dir, false);
                        return;
                }
                if (action.StartsWith("my:")) _my = action[3] - '0';
                else if (action.StartsWith("opp:")) _opp = action[4] - '0';
                InvalidateRect(_picker, IntPtr.Zero, false);
                return;
            }
        }

        /// <summary>Next / previous of Auto, Home, Away, Third — skipping kits the club hasn't got.</summary>
        private static void Step(ref int sel, int dir, bool mine)
        {
            var has = mine ? _shown.MyHas : _shown.OppHas;
            for (var i = 1; i <= 4; i++)
            {
                var k = ((sel + dir * i) % 4 + 4) % 4;
                if (k == 0 || has[k - 1]) { sel = k; break; }
            }
            InvalidateRect(_picker, IntPtr.Zero, false);
        }

        // ── painting ────────────────────────────────────────────────────

        private static void Paint(IntPtr hWnd, Action<IntPtr, RECT> draw)
        {
            var hdc = BeginPaint(hWnd, out var ps);
            try
            {
                GetClientRect(hWnd, out var rc);
                var mem = CreateCompatibleDC(hdc);
                var bmp = CreateCompatibleBitmap(hdc, Math.Max(1, rc.Width), Math.Max(1, rc.Height));
                var oldBmp = SelectObject(mem, bmp);
                SetBkMode(mem, TRANSPARENT);
                try { draw(mem, rc); }
                finally
                {
                    BitBlt(hdc, 0, 0, rc.Width, rc.Height, mem, 0, 0, SRCCOPY);
                    SelectObject(mem, oldBmp);
                    DeleteObject(bmp);
                    DeleteDC(mem);
                }
            }
            finally { EndPaint(hWnd, ref ps); }
        }

        private static void PaintButton(IntPtr dc, RECT rc)
        {
            var chosen = Chosen();
            Box(dc, rc, chosen ? Accent : _buttonHot ? Rgb(40, 92, 60) : ButtonBg, chosen ? Accent : ButtonEdge, S(8));
            var shirt = new RECT(rc.Left + S(12), rc.Top + S(7), rc.Left + S(32), rc.Bottom - S(7));
            ShirtIcon(dc, shirt, Ink);
            Text(dc, chosen ? "Kits set" : "Kit Picker", new RECT(rc.Left + S(38), rc.Top, rc.Right - S(6), rc.Bottom), Ink, 15, 600, DT_LEFT);
        }

        private static void PaintPicker(IntPtr dc, RECT rc)
        {
            Hits.Clear();
            Fill(dc, rc, Bg);

            // header
            Fill(dc, new RECT(0, 0, rc.Right, S(56)), Header);
            Text(dc, "Kit Picker", new RECT(S(24), 0, rc.Right - S(80), S(56)), Ink, 22, 700, DT_LEFT);
            var close = new RECT(rc.Right - S(52), S(8), rc.Right - S(12), S(48));
            Text(dc, "✕", close, Ink, 18, 400, DT_CENTER);
            Hits.Add((close, "cancel"));
            Text(dc, "Choose each team's kit for this match. It's used when the match loads — press Go To Match as usual.",
                new RECT(S(24), S(64), rc.Right - S(24), S(92)), Muted, 14, 400, DT_LEFT);

            var pw = (rc.Width - S(72)) / 2;
            TeamPanel(dc, new RECT(S(24), S(102), S(24) + pw, S(432)), "YOUR TEAM", "my", _shown.MyTeam, _shown.MyKits, _shown.MyHas, _my);
            TeamPanel(dc, new RECT(S(48) + pw, S(102), S(48) + 2 * pw, S(432)), "OPPONENT", "opp", _shown.Opponent, _shown.OppKits, _shown.OppHas, _opp);

            // footer
            Text(dc, "← → change your kit · Enter ready · Esc cancel", new RECT(S(24), S(448), rc.Right - S(280), S(484)), Muted, 13, 400, DT_LEFT);
            var cancel = new RECT(rc.Right - S(268), S(446), rc.Right - S(148), S(486));
            Box(dc, cancel, Panel, PanelEdge, S(8));
            Text(dc, "Cancel", cancel, Ink, 15, 600, DT_CENTER);
            Hits.Add((cancel, "cancel"));
            var ready = new RECT(rc.Right - S(136), S(446), rc.Right - S(24), S(486));
            Box(dc, ready, Accent, Accent, S(8));
            Text(dc, "Ready", ready, Ink, 15, 700, DT_CENTER);
            Hits.Add((ready, "ready"));
        }

        private static void TeamPanel(IntPtr dc, RECT r, string title, string key, long team, KitLook?[] kits, bool[] has, int sel)
        {
            Box(dc, r, Panel, PanelEdge, S(10));
            Text(dc, title, new RECT(r.Left + S(16), r.Top + S(8), r.Right - S(16), r.Top + S(32)), Muted, 13, 700, DT_LEFT);

            // the chosen kit, big, with arrows
            var cx = (r.Left + r.Right) / 2;
            var big = new RECT(cx - S(62), r.Top + S(38), cx + S(62), r.Top + S(178));
            if (sel == 0) AutoArt(dc, big, true);
            else if (!KitImages.Draw(dc, big, team, sel - 1)) KitArt(dc, big, kits[sel - 1]);
            var prev = new RECT(r.Left + S(12), r.Top + S(84), r.Left + S(52), r.Top + S(132));
            var next = new RECT(r.Right - S(52), r.Top + S(84), r.Right - S(12), r.Top + S(132));
            Text(dc, "‹", prev, Ink, 34, 400, DT_CENTER);
            Text(dc, "›", next, Ink, 34, 400, DT_CENTER);
            Hits.Add((prev, key + "prev"));
            Hits.Add((next, key + "next"));

            Text(dc, sel == 0 ? "Auto — FM decides" : Labels[sel] + " kit", new RECT(r.Left + S(12), r.Top + S(184), r.Right - S(12), r.Top + S(208)), Ink, 16, 700, DT_CENTER);
            Text(dc, sel == 0 ? "the kit FM would pick" : KitImages.PathOf(team, sel - 1) != null ? "" : Note(kits[sel - 1]), new RECT(r.Left + S(12), r.Top + S(208), r.Right - S(12), r.Top + S(228)), Muted, 12, 400, DT_CENTER);

            // the four options
            int gap = S(8), tw = (r.Width - S(24) - 3 * gap) / 4;
            for (var i = 0; i < 4; i++)
            {
                var t = new RECT(r.Left + S(12) + i * (tw + gap), r.Top + S(240), r.Left + S(12) + i * (tw + gap) + tw, r.Top + S(318));
                var available = i == 0 || has[i - 1];
                Box(dc, t, i == sel ? Rgb(40, 64, 58) : Bg, i == sel ? Accent : PanelEdge, S(8), i == sel ? S(2) : 1);
                var art = new RECT(t.Left + S(10), t.Top + S(6), t.Right - S(10), t.Bottom - S(24));
                if (i == 0) AutoArt(dc, art, false);
                else if (available && !KitImages.Draw(dc, art, team, i - 1)) KitArt(dc, art, kits[i - 1]);
                Text(dc, available ? Labels[i] : Labels[i] + " —", new RECT(t.Left, t.Bottom - S(24), t.Right, t.Bottom - S(4)),
                    available ? Ink : Muted, 13, i == sel ? 700 : 400, DT_CENTER);
                if (available) Hits.Add((t, $"{key}:{i}"));
            }
        }

        private static string Note(KitLook? k) => k == null ? "colours not known yet — learnt after a match in it" : k.Source switch
        {
            "club" => "club colours (the real kit is learnt after a match)",
            "match" => "colours from a match in this kit",
            _ => "",
        };

        // ── kit drawing ─────────────────────────────────────────────────

        /// <summary>A shirt and shorts in the kit's colours (FM's kit-icon colours); grey with "?" when unknown.</summary>
        private static void KitArt(IntPtr dc, RECT r, KitLook? k)
        {
            var shirtH = r.Height * 0.70;
            var shirtW = Math.Min(r.Width, shirtH * 1.05);
            var left = r.Left + (r.Width - shirtW) / 2;
            POINT P(double x, double y, double top, double h) => new((int)Math.Round(left + x * shirtW), (int)Math.Round(top + y * h));

            var bg = k?.Shirt ?? Unknown;
            var trim = k?.Trim ?? Unknown;
            var edge = k == null ? Rgb(110, 124, 120) : Distinct(k.Outline, bg) ? k.Outline : Shade(bg);

            var shirt = new[]
            {
                P(0.36, 0.00, r.Top, shirtH), P(0.16, 0.06, r.Top, shirtH), P(0.00, 0.30, r.Top, shirtH), P(0.13, 0.43, r.Top, shirtH),
                P(0.24, 0.34, r.Top, shirtH), P(0.24, 1.00, r.Top, shirtH), P(0.76, 1.00, r.Top, shirtH), P(0.76, 0.34, r.Top, shirtH),
                P(0.87, 0.43, r.Top, shirtH), P(1.00, 0.30, r.Top, shirtH), P(0.84, 0.06, r.Top, shirtH), P(0.64, 0.00, r.Top, shirtH),
                P(0.50, 0.11, r.Top, shirtH),
            };
            Poly(dc, shirt, bg, edge, Math.Max(1, S(2)));

            if (k != null && Distinct(trim, bg))
            {
                var pen = Math.Max(2, (int)(shirtW * 0.06));
                Line(dc, new[] { P(0.36, 0.00, r.Top, shirtH), P(0.50, 0.11, r.Top, shirtH), P(0.64, 0.00, r.Top, shirtH) }, trim, pen);
                Line(dc, new[] { P(0.02, 0.32, r.Top, shirtH), P(0.13, 0.42, r.Top, shirtH) }, trim, pen);
                Line(dc, new[] { P(0.98, 0.32, r.Top, shirtH), P(0.87, 0.42, r.Top, shirtH) }, trim, pen);
            }

            var num = new RECT((int)left, (int)(r.Top + shirtH * 0.30), (int)(left + shirtW), (int)(r.Top + shirtH * 0.92));
            Text(dc, k == null ? "?" : "10", num, k?.Number ?? Ink, Math.Max(9, (int)(shirtH * 0.36 / _scale)), 700, DT_CENTER);

            // shorts
            var sTop = r.Top + shirtH + r.Height * 0.04;
            var sH = r.Height - shirtH - r.Height * 0.04;
            var shorts = new[]
            {
                P(0.26, 0.0, sTop, sH), P(0.74, 0.0, sTop, sH), P(0.78, 1.0, sTop, sH), P(0.54, 1.0, sTop, sH),
                P(0.50, 0.55, sTop, sH), P(0.46, 1.0, sTop, sH), P(0.22, 1.0, sTop, sH),
            };
            var sb = k?.ShortsBg ?? Unknown;
            Poly(dc, shorts, sb, k != null && Distinct(k.ShortsFg, sb) ? k.ShortsFg : Shade(sb), Math.Max(1, S(2)));
        }

        private static void AutoArt(IntPtr dc, RECT r, bool big)
        {
            Box(dc, new RECT(r.Left + r.Width / 8, r.Top + r.Height / 8, r.Right - r.Width / 8, r.Bottom - r.Height / 8), Bg, PanelEdge, S(10));
            Text(dc, "AUTO", r, Muted, big ? 22 : 11, 700, DT_CENTER);
        }

        /// <summary>The little shirt on the "Kit Picker" button.</summary>
        private static void ShirtIcon(IntPtr dc, RECT r, uint colour)
        {
            POINT P(double x, double y) => new(r.Left + (int)(x * r.Width), r.Top + (int)(y * r.Height));
            Poly(dc, new[] { P(0.32, 0), P(0, 0.22), P(0.12, 0.42), P(0.22, 0.36), P(0.22, 1), P(0.78, 1), P(0.78, 0.36), P(0.88, 0.42), P(1, 0.22), P(0.68, 0), P(0.5, 0.14) },
                colour, colour, 1);
        }

        private static bool Distinct(uint a, uint b) => Math.Abs(R(a) - R(b)) + Math.Abs(G(a) - G(b)) + Math.Abs(B(a) - B(b)) > 60;

        /// <summary>An edge that shows against the colour: darker for light colours, lighter for dark ones.</summary>
        private static uint Shade(uint c)
        {
            var light = R(c) * 299 + G(c) * 587 + B(c) * 114 > 128_000;
            int F(int v) => light ? v * 6 / 10 : Math.Min(255, v + 70);
            return Rgb(F(R(c)), F(G(c)), F(B(c)));
        }

        // ── GDI helpers ─────────────────────────────────────────────────

        private static void Fill(IntPtr dc, RECT r, uint colour)
        {
            var b = CreateSolidBrush(colour);
            FillRect(dc, ref r, b);
            DeleteObject(b);
        }

        private static void Box(IntPtr dc, RECT r, uint fill, uint edge, int radius, int width = 1)
        {
            var b = CreateSolidBrush(fill);
            var p = CreatePen(PS_SOLID, width, edge);
            var ob = SelectObject(dc, b); var op = SelectObject(dc, p);
            RoundRect(dc, r.Left, r.Top, r.Right, r.Bottom, radius, radius);
            SelectObject(dc, ob); SelectObject(dc, op);
            DeleteObject(b); DeleteObject(p);
        }

        private static void Poly(IntPtr dc, POINT[] pts, uint fill, uint edge, int width)
        {
            var b = CreateSolidBrush(fill);
            var p = CreatePen(PS_SOLID, width, edge);
            var ob = SelectObject(dc, b); var op = SelectObject(dc, p);
            Polygon(dc, pts, pts.Length);
            SelectObject(dc, ob); SelectObject(dc, op);
            DeleteObject(b); DeleteObject(p);
        }

        private static void Line(IntPtr dc, POINT[] pts, uint colour, int width)
        {
            var p = CreatePen(PS_SOLID, width, colour);
            var op = SelectObject(dc, p);
            Polyline(dc, pts, pts.Length);
            SelectObject(dc, op);
            DeleteObject(p);
        }

        private static void Text(IntPtr dc, string text, RECT r, uint colour, int size, int weight, uint align)
        {
            var font = CreateFontW(-S(size), 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5 /* CLEARTYPE */, 0, "Segoe UI");
            var of = SelectObject(dc, font);
            SetTextColor(dc, colour);
            DrawTextW(dc, text, text.Length, ref r, align | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
            SelectObject(dc, of);
            DeleteObject(font);
        }
    }
}
