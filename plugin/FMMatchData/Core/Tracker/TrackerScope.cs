using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core.Tracker
{
    /// <summary>What the window asks for: where the game is (the host reads that from FM) and what the user picked.</summary>
    public sealed class TrackerQuery
    {
        /// <summary>"FM26" / "FM27" — the FM that is running.</summary>
        public string GameVersion = "FM";
        /// <summary>The club FM's tree names as yours; empty when it names none.</summary>
        public string Club = "";
        /// <summary>The save the game was resolved to (SaveResolver / a pinned save), or null.</summary>
        public string? PlayingKey;
        /// <summary>The in-game date on screen, and the date of the last screen read (used when the first is unknown).</summary>
        public string? Today, LastGameDay;
        /// <summary>The save picked in the window's save picker; null = the one being played.</summary>
        public string? SaveKey;
        public string? Season, Open, View;
        public string Tab = "home";
    }

    /// <summary>
    /// Which save a Tracker page is about — the rules the window's host used to hold (Data.BuildTracker):
    /// the save picked, else the one FM is playing, else this FM version's latest open save of the club.
    /// A save other than the one being played is shown as it was left: its own club, and no "today"
    /// (the running game's date says nothing about it). Every save with matches is offered in the
    /// picker, FM26 and FM27 alike — the playing one first, then the most recently played. Pure.
    /// </summary>
    public static class TrackerScope
    {
        /// <summary>The save being played: the one the game resolved to, else this FM version's open save of the club played last.</summary>
        public static SaveInfo? Playing(History h, string? resolvedKey, string gameVersion, string club) =>
            (resolvedKey != null ? h.Saves.FirstOrDefault(x => x.Key == resolvedKey) : null)
            ?? h.Saves.Where(x => !x.Closed && x.GameVersion == gameVersion && (club.Length == 0 || ClubKey.Same(x.Club, club)))
                .OrderByDescending(x => SaveResolver.LastDate(h, x.Key)).FirstOrDefault();

        /// <summary>The page the window draws: built for its save, players named and flagged as that save knows them, the picker filled.</summary>
        public static TrackerPage Page(History h, TrackerQuery q, IEnumerable<RealRecord>? real = null)
        {
            var playing = Playing(h, q.PlayingKey, q.GameVersion, q.Club);
            var save = q.SaveKey != null ? h.Saves.FirstOrDefault(x => x.Key == q.SaveKey) ?? playing : playing;
            var other = save != null && playing != null && save.Key != playing.Key;
            var club = other || q.Club.Length == 0 ? save?.Club ?? q.Club : q.Club;
            var page = TrackerBuilder.Build(h, save?.Key ?? "", club, q.Season, q.Tab, q.Open, other ? null : q.Today ?? q.LastGameDay, q.View, real, playing?.Key, q.Today ?? q.LastGameDay);
            page.SaveKey = save?.Key;
            // Players are shown as FM's squad list names them ("Omri Glazer"), not as a report does ("Glazer").
            DisplayNames.Apply(page, h, save?.Key, q.Open);
            // …and with the flag of the nation his FM profile gave.
            Flags.Apply(page, h, save?.Key);
            page.Club = club;
            var counts = h.Matches.GroupBy(m => m.SaveKey).ToDictionary(g => g.Key, g => g.Count());
            foreach (var s in h.Saves
                .Where(x => counts.ContainsKey(x.Key) || x.Key == playing?.Key)
                .OrderByDescending(x => x.Key == playing?.Key)
                .ThenByDescending(x => SaveResolver.LastDate(h, x.Key) ?? DateTime.MinValue))
            {
                var name = s.Name.Length > 0 ? s.Name : s.Club;
                var label = $"{name} · {(s.GameVersion.Length > 0 ? s.GameVersion : "FM")}{(s.Key == playing?.Key ? " · now" : s.Closed ? " · closed" : "")}";
                page.Saves.Add((s.Key, label));
            }
            return page;
        }

        /// <summary>Matches of the save being played (its latest season) that still miss data — the Tracker tab's badge.</summary>
        public static int MissingCount(History h, string? resolvedKey, string gameVersion, string club) =>
            Coverage.OpenCount(h, Playing(h, resolvedKey, gameVersion, club)?.Key);
    }
}
