using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>
    /// Players' own details (history.players): what the app knew (import.json), what the squad
    /// screen gave (shirt, positions, full name, FM id — read from history.squads), and what you
    /// type on his Tracker page. One profile per player, found by FM id, else by name.
    /// </summary>
    public static class Profiles
    {
        /// <summary>The app's position codes (EditPlayerSheet's POSITIONS), for the edit form's choices.</summary>
        public static readonly string[] Positions = { "GK", "RB", "CB", "LB", "RWB", "LWB", "CDM", "CM", "RM", "LM", "CAM", "RW", "LW", "ST" };

        private static string Key(string? name) => Bindings.NormName(name);

        public static PlayerProfile? Find(History h, string name, long? fmId = null)
        {
            if (fmId is long id && h.Players.FirstOrDefault(p => p.FmId == id) is { } byId) return byId;
            var k = Key(name);
            return k.Length == 0 ? null : h.Players.FirstOrDefault(p => Key(p.Name) == k || (p.FullName != null && Key(p.FullName) == k));
        }

        /// <summary>An imported profile: added when new, else only its empty fields are filled (what you typed wins).</summary>
        public static void FillFrom(History h, PlayerProfile incoming)
        {
            if (string.IsNullOrWhiteSpace(incoming.Name)) return;
            var p = Find(h, incoming.Name, incoming.FmId);
            if (p == null) { h.Players.Add(incoming); return; }
            p.FullName ??= incoming.FullName;
            p.FmId ??= incoming.FmId;
            p.BirthDate ??= incoming.BirthDate;
            p.Position ??= incoming.Position;
            p.SecondaryPositions ??= incoming.SecondaryPositions;
            p.Shirt ??= incoming.Shirt;
            p.Nation ??= incoming.Nation;
            p.SecondNation ??= incoming.SecondNation;
        }

        /// <summary>His age on <paramref name="today"/> (an in-game date), or null.</summary>
        public static int? Age(string? birthDate, string? today)
        {
            if (!DateTime.TryParseExact(birthDate ?? "", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var b)) return null;
            if (!DateTime.TryParseExact(today ?? "", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t)) return null;
            var age = t.Year - b.Year - (t.Month < b.Month || (t.Month == b.Month && t.Day < b.Day) ? 1 : 0);
            return age >= 0 && age < 80 ? age : null;
        }

        /// <summary>
        /// Saves the edit form of a player page; null when saved, else what's wrong. An empty box
        /// clears that field. "birthDate" accepts 1996-03-11 or 11/03/1996.
        /// </summary>
        public static string? Save(History h, string name, long? fmId, IDictionary<string, string> fields)
        {
            string? F(string k) => fields.TryGetValue(k, out var v) && v.Trim().Length > 0 ? v.Trim() : null;
            string? birth = null;
            if (F("birthDate") is { } b)
            {
                if (DateTime.TryParseExact(b, new[] { "yyyy-MM-dd", "d/M/yyyy", "d.M.yyyy" }, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && d.Year > 1900 && d.Year < 2100)
                    birth = d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                else return $"\"{b}\" isn't a date — write it as 1996-03-11 or 11/03/1996.";
            }
            string? pos = null;
            if (F("position") is { } ps)
            {
                pos = ps.ToUpperInvariant();
                if (!Positions.Contains(pos)) return $"\"{ps}\" isn't a position — one of {string.Join(", ", Positions)}.";
            }
            int? shirt = null;
            if (F("shirt") is { } sh)
            {
                if (!int.TryParse(sh.TrimStart('#'), NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) || n < 1 || n > 99) return $"\"{sh}\" isn't a shirt number (1–99).";
                shirt = n;
            }
            var p = Find(h, name, fmId);
            if (p == null) { p = new PlayerProfile { Name = name, FmId = fmId }; h.Players.Add(p); }
            p.FmId ??= fmId;
            p.BirthDate = birth;
            p.Position = pos;
            p.Shirt = shirt;
            p.Nation = F("nation");
            return null;
        }

        /// <summary>What his page shows: the profile, filled from the save's squad read where it says nothing.</summary>
        public static PlayerProfile View(History h, string saveKey, string name, long? fmId)
        {
            var p = Find(h, name, fmId);
            var v = new PlayerProfile
            {
                Name = name, FullName = p?.FullName, FmId = p?.FmId ?? fmId, BirthDate = p?.BirthDate, Position = p?.Position,
                SecondaryPositions = p?.SecondaryPositions, Shirt = p?.Shirt, Nation = p?.Nation, SecondNation = p?.SecondNation,
            };
            var squad = h.Squads.FirstOrDefault(s => s.SaveKey == saveKey);
            var sp = squad?.Players.FirstOrDefault(x => (v.FmId != null && x.FmId == v.FmId) || Key(x.Name) == Key(name) || (x.FullName != null && Key(x.FullName) == Key(name)));
            if (sp != null)
            {
                v.FmId ??= sp.FmId;
                v.FullName ??= sp.FullName;
                v.Shirt ??= sp.Shirt;
                if (v.Position == null && sp.Positions.Count > 0) { v.Position = sp.Positions[0]; v.SecondaryPositions ??= string.Join(",", sp.Positions.Skip(1)); }
            }
            return v;
        }
    }
}
