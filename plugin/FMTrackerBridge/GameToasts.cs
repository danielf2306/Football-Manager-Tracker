using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Text.Json;

namespace FMTrackerBridge
{
    /// <summary>
    /// 0.10: pop-ups inside FM for what the app just detected. Each plugin
    /// POST's answer carries `toasts` — the milestones, records and streaks
    /// that request pushed to the phone (src/gamePanel.ts gameToasts on the
    /// server) — and they appear top-right over FM's UI for a few seconds,
    /// one under another. Clicks pass through them; nothing in FM changes.
    ///
    /// The sender (a background thread) only queues; Tick, on the game's
    /// thread, draws and removes them.
    /// </summary>
    internal static class GameToasts
    {
        private const string HostName = "fmtracker-toasts";
        private static readonly ConcurrentQueue<(string Title, string Body, string Tone)> Pending = new();
        private static readonly List<(object El, DateTime Until)> Shown = new();
        private static object? _host;
        private static DateTime _nextTick = DateTime.MinValue;
        private static bool _failedLogged;

        internal static bool Enabled = true;
        internal static int Seconds = 8;
        private const int MaxOnScreen = 4;

        /// <summary>From the sender: the `toasts` of a server answer, if any.</summary>
        public static void FromResponse(string body)
        {
            if (!Enabled || body.IndexOf("\"toasts\"", StringComparison.Ordinal) < 0) return;
            try
            {
                using var doc = JsonDocument.Parse(body);
                if (!doc.RootElement.TryGetProperty("toasts", out var list) || list.ValueKind != JsonValueKind.Array) return;
                foreach (var t in list.EnumerateArray())
                {
                    var title = t.TryGetProperty("title", out var a) ? a.GetString() ?? "" : "";
                    var text = t.TryGetProperty("body", out var b) ? b.GetString() ?? "" : "";
                    var tone = t.TryGetProperty("tone", out var c) ? c.GetString() ?? "pos" : "pos";
                    if (title.Length + text.Length == 0) continue;
                    Pending.Enqueue((title, text, tone));
                    Plugin.Log.LogInfo($"[toast] {title}{(text.Length > 0 ? " — " + text : "")}");
                }
            }
            catch (Exception e) { Plugin.Log.LogWarning("[toast] couldn't read the answer's toasts: " + e.Message); }
        }

        /// <summary>The game's thread, from any UI frame; cheap when idle.</summary>
        public static void Tick()
        {
            if (!Enabled || (Pending.IsEmpty && Shown.Count == 0)) return;
            var now = DateTime.UtcNow;
            if (now < _nextTick) return;
            _nextTick = now.AddMilliseconds(250);
            try
            {
                for (var i = Shown.Count - 1; i >= 0; i--)
                {
                    if (now < Shown[i].Until && GameUi.Attached(Shown[i].El)) continue;
                    GameUi.Detach(Shown[i].El);
                    Shown.RemoveAt(i);
                }
                if (Pending.IsEmpty || Shown.Count >= MaxOnScreen) return;
                var host = Host();
                if (host == null) return; // FM's UI not up yet — keep them queued
                while (Shown.Count < MaxOnScreen && Pending.TryDequeue(out var t))
                {
                    var el = Build(t.Title, t.Body, t.Tone);
                    GameUi.Add(host, el);
                    Shown.Add((el, now.AddSeconds(Math.Max(3, Seconds))));
                }
            }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError("[toast] in-game pop-ups failed (game unaffected): " + (e.InnerException ?? e)); }
                _nextTick = now.AddSeconds(10);
            }
        }

        private static object? Host()
        {
            if (_host != null && GameUi.Attached(_host)) return _host;
            var root = GameUi.Root();
            if (root == null) return null;
            if (GameUi.Find(root, e => GameUi.Name(e) == HostName) is { } stale) GameUi.Detach(stale);
            var host = GameUi.El(name: HostName);
            GameUi.Absolute(host);
            GameUi.Px(host, "top", 84);
            GameUi.Px(host, "right", 24);
            GameUi.Px(host, "width", 400);
            GameUi.ClickThrough(host);
            GameUi.Add(root, host);
            _host = host;
            return host;
        }

        private static object Build(string title, string body, string tone)
        {
            var accent = Tones.Of(tone);
            var card = GameUi.El(classes: "midnight-background-colour");
            GameUi.ClickThrough(card);
            GameUi.Pad(card, 12, 16);
            GameUi.Px(card, "marginBottom", 10);
            GameUi.Radius(card, 10);
            GameUi.Border(card, 1, GameUi.Rgb(60, 70, 96));
            GameUi.BorderLeft(card, 5, accent);

            var eyebrow = GameUi.Label("FM STATS TRACKER", "sitext label-sm global-text-secondary content-no-wrap");
            GameUi.Color(eyebrow, accent);
            GameUi.Px(eyebrow, "fontSize", 10);
            GameUi.ClickThrough(eyebrow);
            GameUi.Add(card, eyebrow);

            var head = GameUi.Label(title, "sitext label-md global-text-primary");
            GameUi.Bold(head);
            GameUi.Wrap(head);
            GameUi.Px(head, "fontSize", 15);
            GameUi.ClickThrough(head);
            GameUi.Add(card, head);
            if (body.Length > 0)
            {
                var text = GameUi.Label(body, "sitext label-md global-text-secondary");
                GameUi.Wrap(text);
                GameUi.Px(text, "fontSize", 13);
                GameUi.Px(text, "marginTop", 2);
                GameUi.ClickThrough(text);
                GameUi.Add(card, text);
            }
            return card;
        }
    }

    /// <summary>The server's tones (src/gamePanel.ts Tone) as colours.</summary>
    internal static class Tones
    {
        public static readonly uint Pos = GameUi.Rgb(62, 207, 142);
        public static readonly uint Neg = GameUi.Rgb(240, 96, 93);
        public static readonly uint Muted = GameUi.Rgb(154, 163, 181);
        public static readonly uint Gold = GameUi.Rgb(245, 196, 81);
        public static readonly uint Ink = GameUi.Rgb(236, 239, 245);
        public static readonly uint Accent = GameUi.Rgb(94, 162, 255);

        public static uint Of(string? tone) => tone switch
        {
            "pos" => Pos,
            "neg" => Neg,
            "muted" => Muted,
            "gold" => Gold,
            _ => Ink,
        };
    }
}
