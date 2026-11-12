using System;
using System.Collections.Concurrent;
using System.Collections.Generic;

namespace FMMatchData
{
    /// <summary>
    /// Pop-ups inside FM (top right, a few seconds, clicks pass through) that say what a
    /// screen read just saved — FMTrackerBridge's GameToasts, fed locally instead of by the
    /// app's answers. Show() may be called from any thread; Tick, on the game's thread,
    /// draws and removes them.
    /// </summary>
    internal static class Toasts
    {
        private const string HostName = "fmmatchdata-toasts";
        private static readonly ConcurrentQueue<(string Title, string Body, string Tone)> Pending = new();
        private static readonly List<(object El, DateTime Until)> Shown = new();
        private static object? _host;
        private static DateTime _nextTick = DateTime.MinValue;
        private static bool _failedLogged;

        internal static bool Enabled = true;
        internal static int Seconds = 6;
        private const int MaxOnScreen = 4;

        public static void Show(string title, string body = "", string tone = "pos")
        {
            if (!Enabled || title.Length + body.Length == 0) return;
            Pending.Enqueue((title, body, tone));
        }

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
            GameUi.Px(host, "width", 380);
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

            var eyebrow = GameUi.Label("FM MATCH DATA", "sitext label-sm global-text-secondary content-no-wrap");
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
}
