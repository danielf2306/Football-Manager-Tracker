using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace FMKitPicker
{
    /// <summary>
    /// The real kits, as pictures: FM's graphics\kits folder (a kit pack)
    /// holds a front image per club and kit — &lt;teamId&gt;_home.png,
    /// _away.png, _third.png (the _3d.png files beside them are the textures
    /// painted on the 3D players, not pictures). The folder is indexed once
    /// in the background; the picker draws an image with GDI+ when a club has
    /// one, else its colours.
    /// </summary>
    internal static class KitImages
    {
        private static readonly string[] KitFiles = { "home", "away", "third" };
        private static volatile Dictionary<string, string>? _index;
        private static readonly Dictionary<string, IntPtr> Bitmaps = new();
        private static IntPtr _gdiToken;
        public static string Folder = "";

        public static void Start(string configured)
        {
            Folder = configured.Length > 0 ? configured
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Sports Interactive", "Football Manager 27", "graphics", "kits");
            new Thread(() =>
            {
                var index = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                try
                {
                    if (!Directory.Exists(Folder)) { Plugin.Log.LogInfo($"[images] no kits folder at {Folder} — kits are drawn from their colours"); _index = index; return; }
                    // The folder's own files first, then the packs in its subfolders (a file the root has wins).
                    foreach (var f in Directory.EnumerateFiles(Folder, "*.png", SearchOption.TopDirectoryOnly)) index.TryAdd(Path.GetFileName(f), f);
                    foreach (var f in Directory.EnumerateFiles(Folder, "*.png", SearchOption.AllDirectories)) index.TryAdd(Path.GetFileName(f), f);
                    Plugin.Log.LogInfo($"[images] {index.Count} kit images indexed in {Folder}");
                }
                catch (Exception e) { Plugin.Log.LogWarning("[images] reading the kits folder: " + e.Message); }
                _index = index;
            }) { IsBackground = true, Name = "FMKitPicker kit images" }.Start();
        }

        /// <summary>The picture of a club's kit (0 home, 1 away, 2 third), or null.</summary>
        public static string? PathOf(long team, int kit)
        {
            var index = _index;
            if (index == null || team <= 0 || kit < 0 || kit > 2) return null;
            return index.TryGetValue($"{team}_{KitFiles[kit]}.png", out var p) ? p : null;
        }

        /// <summary>Draws the image fitted (aspect kept) and centred in the rectangle. False when there is none or it can't be read. Window thread only.</summary>
        public static bool Draw(IntPtr hdc, Native.RECT r, long team, int kit)
        {
            var path = PathOf(team, kit);
            if (path == null) return false;
            try
            {
                if (_gdiToken == IntPtr.Zero)
                {
                    var input = new StartupInput { Version = 1 };
                    if (GdiplusStartup(out _gdiToken, ref input, IntPtr.Zero) != 0) return false;
                }
                if (!Bitmaps.TryGetValue(path, out var bmp))
                {
                    if (GdipCreateBitmapFromFile(path, out bmp) != 0) bmp = IntPtr.Zero;
                    Bitmaps[path] = bmp;
                }
                if (bmp == IntPtr.Zero) return false;
                GdipGetImageWidth(bmp, out var iw);
                GdipGetImageHeight(bmp, out var ih);
                if (iw == 0 || ih == 0) return false;
                var scale = Math.Min(r.Width / (double)iw, r.Height / (double)ih);
                int w = (int)(iw * scale), h = (int)(ih * scale);
                if (GdipCreateFromHDC(hdc, out var g) != 0) return false;
                GdipSetInterpolationMode(g, 7); // high-quality bicubic
                GdipSetSmoothingMode(g, 4);     // anti-alias
                GdipDrawImageRectI(g, bmp, r.Left + (r.Width - w) / 2, r.Top + (r.Height - h) / 2, w, h);
                GdipDeleteGraphics(g);
                return true;
            }
            catch { return false; }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct StartupInput { public uint Version; public IntPtr DebugEventCallback; public int SuppressBackgroundThread, SuppressExternalCodecs; }

        [DllImport("gdiplus.dll")] private static extern int GdiplusStartup(out IntPtr token, ref StartupInput input, IntPtr output);
        [DllImport("gdiplus.dll", CharSet = CharSet.Unicode)] private static extern int GdipCreateBitmapFromFile(string filename, out IntPtr bitmap);
        [DllImport("gdiplus.dll")] private static extern int GdipGetImageWidth(IntPtr image, out uint width);
        [DllImport("gdiplus.dll")] private static extern int GdipGetImageHeight(IntPtr image, out uint height);
        [DllImport("gdiplus.dll")] private static extern int GdipCreateFromHDC(IntPtr hdc, out IntPtr graphics);
        [DllImport("gdiplus.dll")] private static extern int GdipSetInterpolationMode(IntPtr graphics, int mode);
        [DllImport("gdiplus.dll")] private static extern int GdipSetSmoothingMode(IntPtr graphics, int mode);
        [DllImport("gdiplus.dll")] private static extern int GdipDrawImageRectI(IntPtr graphics, IntPtr image, int x, int y, int w, int h);
        [DllImport("gdiplus.dll")] private static extern int GdipDeleteGraphics(IntPtr graphics);
    }
}
