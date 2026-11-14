using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// A player is stored under the name FM's match screens give him ("Glazer" — the report shows
    /// "O. Glazer"), which is what later reports are matched on. On a page he is shown as FM's
    /// squad list names him ("Omri Glazer"): the squad row with his FM id, in the save on screen.
    /// Only the texts change — a row still opens "player:&lt;stored name&gt;".
    /// </summary>
    public static class DisplayNames
    {
        /// <summary>The squad's name for the player the save keeps as <paramref name="stored"/>, or null when it is the same / unknown.</summary>
        public static string? Of(History h, string? saveKey, string stored)
        {
            if (string.IsNullOrEmpty(saveKey) || FaceIds.Of(h, saveKey, stored) is not long id) return null;
            foreach (var sq in h.Squads.Where(s => s.SaveKey == saveKey))
            {
                var name = sq.Players.FirstOrDefault(p => p.FmId == id)?.Name ?? sq.Former.FirstOrDefault(p => p.FmId == id)?.Name;
                if (!string.IsNullOrWhiteSpace(name)) return string.Equals(name, stored, StringComparison.Ordinal) ? null : name;
            }
            return null;
        }

        private static string Swap(string text, string stored, string shown)
        {
            if (text.Length == 0 || text.IndexOf(shown, StringComparison.Ordinal) >= 0) return text;
            return Regex.Replace(text, $@"(?<![\p{{L}}\p{{M}}]){Regex.Escape(stored)}(?![\p{{L}}\p{{M}}])", shown.Replace("$", "$$"));
        }

        /// <summary>Rewrites the page's player rows (and a player page's title) to the squad's names.</summary>
        public static void Apply(TrackerPage page, History h, string? saveKey, string? open)
        {
            var cache = new Dictionary<string, string?>(StringComparer.Ordinal);
            string? Shown(string? rowOpen)
            {
                if (rowOpen == null || !rowOpen.StartsWith("player:", StringComparison.Ordinal)) return null;
                var stored = rowOpen.Substring(7);
                if (!cache.TryGetValue(stored, out var shown)) cache[stored] = shown = Of(h, saveKey, stored);
                return shown;
            }
            if (Shown(open) is { } title) page.Title = Swap(page.Title, open!.Substring(7), title);
            foreach (var b in page.Blocks)
            {
                foreach (var l in b.Lines)
                    if (Shown(l.Open) is { } s) l.Text = Swap(l.Text, l.Open!.Substring(7), s);
                foreach (var bar in b.Bars)
                    if (Shown(bar.Open) is { } s) bar.Label = Swap(bar.Label, bar.Open!.Substring(7), s);
                foreach (var r in b.Rows)
                    if (Shown(r.Open) is { } s)
                        for (var i = 0; i < r.Cells.Count; i++) r.Cells[i] = Swap(r.Cells[i], r.Open!.Substring(7), s);
            }
        }
    }
}
