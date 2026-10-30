using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using BepInEx;
using HarmonyLib;

namespace FMTrackerBridge
{
    /// <summary>
    /// Which Football Manager the plugin is running in ("FM26", "FM27" …)
    /// and the game's own build. Read once at load, best effort: the product
    /// name Unity writes to &lt;Game&gt;_Data/app.info ("Football Manager 27"),
    /// else the install folder's name, else the build's major number.
    ///
    /// It rides on every request as a User-Agent comment —
    /// "FMTrackerBridge/0.9.0 (FM27; 27.0.1)" — so the server can pick the
    /// save of that version when Save is empty, and warn when the configured
    /// save is marked for another FM (src/pluginActivity.ts).
    /// </summary>
    public static class GameInfo
    {
        public static string? Game { get; private set; }
        public static string? Build { get; private set; }
        public static string? Product { get; private set; }

        private static readonly Regex NameYear = new(@"(?:Football\s*Manager|\bFM)\s*(?:20)?(\d{2})\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        private static readonly Regex BuildMajor = new(@"^(\d{2})\.", RegexOptions.Compiled);
        private static readonly Regex Unsafe = new(@"[^A-Za-z0-9._ -]", RegexOptions.Compiled);

        public static void Detect()
        {
            Product = Try(ReadProductName);
            Build = Try(ReadApplicationVersion);
            Game = FromName(Product)
                ?? FromName(Try(() => Path.GetFileName(Paths.GameRootPath.TrimEnd('\\', '/'))))
                ?? FromBuild(Build);
        }

        /// <summary>"FM27; 27.0.1" — the User-Agent comment, safe to send.</summary>
        public static string UserAgentComment =>
            $"{Clean(Game) ?? "unknown"}; {Clean(Build) ?? "?"}";

        public static string Describe() =>
            $"{Game ?? "unknown FM"} ({Product ?? "product name unknown"}, build {Build ?? "unknown"})";

        private static string? ReadProductName()
        {
            // app.info: line 1 the company, line 2 the product.
            var info = Path.Combine(Paths.GameRootPath, Paths.ProcessName + "_Data", "app.info");
            if (!File.Exists(info)) return null;
            return File.ReadAllLines(info).Skip(1).FirstOrDefault()?.Trim();
        }

        private static string? ReadApplicationVersion()
        {
            // By name: the plugin compiles without the game's interop assemblies.
            var t = AccessTools.TypeByName("UnityEngine.Application");
            if (t == null)
            {
                try { t = Assembly.Load("UnityEngine.CoreModule").GetType("UnityEngine.Application", false); } catch { }
            }
            return t?.GetProperty("version", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) as string;
        }

        private static string? FromName(string? name)
        {
            var m = name == null ? null : NameYear.Match(name);
            return m != null && m.Success ? "FM" + m.Groups[1].Value : null;
        }

        private static string? FromBuild(string? build)
        {
            var m = build == null ? null : BuildMajor.Match(build);
            if (m == null || !m.Success) return null;
            var n = int.Parse(m.Groups[1].Value);
            return n >= 20 ? "FM" + n : null;
        }

        private static string? Clean(string? s)
        {
            if (string.IsNullOrWhiteSpace(s)) return null;
            var c = Unsafe.Replace(s, "").Trim();
            return c.Length == 0 ? null : (c.Length > 40 ? c.Substring(0, 40) : c);
        }

        private static string? Try(Func<string?> read)
        {
            try { return read(); }
            catch (Exception e) { Plugin.Log.LogDebug("Game info: " + e.Message); return null; }
        }
    }
}
