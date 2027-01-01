using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Gives a page's player rows their flag: every line that opens a player ("player:" in the save
    /// on screen, "allplayer:" across saves) (or table row) and has none yet gets his nation — which the window
    /// draws as a flag picture (Data/flags/&lt;ISO&gt;.png) before his name. A block already headed by
    /// a flag (a nation's own list) keeps its rows clean. Bars of players and the players a bar names get theirs too.
    /// </summary>
    public static class Flags
    {
        public static void Apply(TrackerPage page, History h, string? saveKey)
        {
            var cache = new Dictionary<string, string?>(StringComparer.Ordinal);
            string? NationOf(string? open)
            {
                if (open == null) return null;
                var across = open.StartsWith("allplayer:", StringComparison.Ordinal);
                if (!across && !open.StartsWith("player:", StringComparison.Ordinal)) return null;
                if (cache.TryGetValue(open, out var known)) return known;
                var name = open.Substring(open.IndexOf(':') + 1);
                var id = FaceIds.Of(h, across ? null : saveKey, name);
                var nation = (across ? Profiles.Find(h, name, id) : Profiles.View(h, saveKey ?? "", name, id))?.Nation;
                return cache[open] = string.IsNullOrWhiteSpace(nation) ? null : nation!.Trim();
            }
            if (page.HeadPlayer != null) page.HeadPlayer.Flag ??= NationOf("player:" + page.HeadPlayer.Name);
            foreach (var b in page.Blocks)
            {
                if (b.Flag != null) continue;
                foreach (var l in b.Lines)
                {
                    l.Flag ??= NationOf(l.Open);
                    if (l.Player is { NotOurs: false }) l.Player.Flag ??= NationOf("player:" + l.Player.Name);
                    if (l.Players != null) foreach (var p in l.Players) p.Flag ??= NationOf("player:" + p.Name);
                    if (l.SubPlayers != null) foreach (var p in l.SubPlayers.Where(p => !p.NotOurs)) p.Flag ??= NationOf("allplayer:" + p.Name);
                }
                foreach (var r in b.Rows)
                {
                    r.Flag ??= NationOf(r.Open);
                    if (r.Player != null) r.Player.Flag ??= NationOf("player:" + r.Player.Name);
                }
                foreach (var bar in b.Bars)
                {
                    bar.Flag ??= NationOf(bar.Open);
                    if (bar.Players != null) foreach (var p in bar.Players) p.Flag ??= NationOf("player:" + p.Name);
                }
            }
        }
    }
}
