using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>One of our players' own details as the save tells them (0.38.0).</summary>
    public sealed class SavePlayerDetail
    {
        public int FmId;
        public string Name = "";
        /// <summary>"1996-03-11".</summary>
        public string? BirthDate;
        public int NationId, SecondNationId;
        /// <summary>cm.</summary>
        public int? Height;
    }

    /// <summary>A stored detail the save tells differently — shown, never changed.</summary>
    public sealed class SaveDetailDifference
    {
        public string Player = "", Field = "", Stored = "", InSave = "";
        public override string ToString() => $"{Player}: {Field} {Stored} here, {InSave} in the save";
    }

    /// <summary>What filling the players' details from the save did.</summary>
    public sealed class SaveDetailsResult
    {
        /// <summary>Player → what was added ("born 1996-03-11", "Israel", "192 cm").</summary>
        public List<(string Player, List<string> Added)> Filled = new();
        public List<SaveDetailDifference> Differences = new();
    }

    /// <summary>
    /// The names of FM's nation ids (0.38.0). The save holds only the id. Known: the ones checked
    /// against the nations of the user's own players; the rest are learnt from the profiles read in FM
    /// (two players of that id at least, all of one nation). An id with no name stays unnamed.
    /// </summary>
    public static class SaveNations
    {
        public static readonly IReadOnlyDictionary<int, string> Known = new Dictionary<int, string>
        {
            [7] = "Benin", [24] = "Ivory Coast", [387] = "Suriname", [769] = "France", [775] = "Israel", [784] = "Netherlands",
            [788] = "Portugal", [794] = "Slovakia", [795] = "Slovenia", [796] = "Spain", [800] = "Ukraine", [802] = "Serbia", [1651] = "Brazil",
        };

        public static Dictionary<int, string> Names(History h, IEnumerable<SavePlayerDetail> details)
        {
            var names = Known.ToDictionary(kv => kv.Key, kv => kv.Value);
            var nationOf = new Dictionary<long, string>();
            foreach (var p in h.Players) if (p.FmId is long id && !string.IsNullOrWhiteSpace(p.Nation)) nationOf[id] = p.Nation!.Trim();
            foreach (var g in details.Where(d => d.NationId > 0 && nationOf.ContainsKey(d.FmId)).GroupBy(d => d.NationId))
            {
                if (names.ContainsKey(g.Key)) continue;
                var said = g.Select(d => nationOf[d.FmId]).ToList();
                if (said.Count >= 2 && said.Distinct(StringComparer.OrdinalIgnoreCase).Count() == 1) names[g.Key] = said[0];
            }
            return names;
        }
    }

    /// <summary>
    /// Players' own details from the save (FM Match Data 0.38.0): birth date, nation(s) and height of
    /// everyone in a matchday squad of ours this season (the match frames), and the birth date of the
    /// rest of the squad where game_db proves itself (SaveSquad.Births). FILL-ONLY: what a profile
    /// screen, the app or you gave stays; a birth date or nation that differs is listed.
    /// </summary>
    public static class SaveDetails
    {
        /// <summary>Every birth date the frames name, by dref — what game_db's records are checked against.</summary>
        public static Dictionary<uint, string> Births(IEnumerable<SaveMatchFrame> frames)
        {
            var born = new Dictionary<uint, string>();
            foreach (var f in frames)
                foreach (var p in f.People.Values)
                    if (p.BirthDate != null) born[p.Dref] = p.BirthDate;
            return born;
        }

        public static List<SavePlayerDetail> Of(IEnumerable<SaveMatchFrame> frames, int clubRow, SaveSquadList? squad = null)
        {
            var by = new Dictionary<int, SavePlayerDetail>();
            foreach (var f in frames.OrderBy(f => f.Date, StringComparer.Ordinal))
            {
                var side = f.HomeRow == clubRow ? 0 : 1;
                foreach (var e in f.Lineup.Where(e => e.Side == side))
                {
                    if (!f.People.TryGetValue(e.Dref, out var p) || p.FmId <= 0) continue;
                    if (!by.TryGetValue(p.FmId, out var d)) by[p.FmId] = d = new SavePlayerDetail { FmId = p.FmId };
                    d.Name = p.Name;
                    d.BirthDate = p.BirthDate ?? d.BirthDate;
                    if (!p.Full) continue;
                    d.NationId = p.NationId;
                    d.SecondNationId = p.SecondNationId;
                    d.Height = p.Height ?? d.Height;
                }
            }
            if (squad != null)
                foreach (var (_, id) in squad.Players)
                    if (id > 0 && !by.ContainsKey(id) && squad.Births.TryGetValue(id, out var born))
                        by[id] = new SavePlayerDetail { FmId = id, BirthDate = born };
            return by.Values.Where(d => d.BirthDate != null || d.NationId > 0 || d.Height != null).ToList();
        }

        /// <summary>Fills the profiles, fill-only. A player with no profile gets one when the save's matches name him.</summary>
        public static SaveDetailsResult Apply(History h, string saveKey, IReadOnlyList<SavePlayerDetail> details)
        {
            var res = new SaveDetailsResult();
            var nations = SaveNations.Names(h, details);
            var known = SaveFill.KnownNames(h.Matches.Where(m => m.SaveKey == saveKey));
            var squad = h.Squads.FirstOrDefault(s => s.SaveKey == saveKey);
            foreach (var d in details)
            {
                var name = known.TryGetValue(d.FmId, out var n) ? n : squad?.Players.FirstOrDefault(p => p.FmId == d.FmId)?.Name ?? d.Name;
                var p = h.Players.FirstOrDefault(x => x.FmId == d.FmId);
                if (p == null)
                {
                    // Only a player of the save's matches or squad — never a trialist of a friendly.
                    if (name.Length == 0 || !known.ContainsKey(d.FmId) && squad?.Players.Any(x => x.FmId == d.FmId) != true) continue;
                    p = Profiles.Find(h, name);
                    // Another man of that name (his own FM id): never his card.
                    if (p?.FmId != null) continue;
                    if (p == null) h.Players.Add(p = new PlayerProfile { Name = name, FullName = d.Name.Length > 0 && d.Name != name ? d.Name : null });
                    p.FmId = d.FmId;
                }
                var added = new List<string>();
                if (d.BirthDate != null)
                {
                    if (string.IsNullOrWhiteSpace(p.BirthDate)) { p.BirthDate = d.BirthDate; added.Add("born " + d.BirthDate); }
                    else if (p.BirthDate != d.BirthDate) res.Differences.Add(new SaveDetailDifference { Player = p.Name, Field = "born", Stored = p.BirthDate!, InSave = d.BirthDate });
                }
                var first = nations.GetValueOrDefault(d.NationId);
                var second = nations.GetValueOrDefault(d.SecondNationId);
                if (first != null)
                {
                    if (string.IsNullOrWhiteSpace(p.Nation)) { p.Nation = first; added.Add(first); }
                    // The save's two nations the other way round are the same two nations.
                    if (!Same(p.Nation, first) && !Same(p.Nation, second)) res.Differences.Add(new SaveDetailDifference { Player = p.Name, Field = "nation", Stored = p.Nation!, InSave = first });
                    else if (string.IsNullOrWhiteSpace(p.SecondNation))
                    {
                        var other = Same(p.Nation, second) ? first : second;
                        if (other != null && !Same(p.Nation, other)) { p.SecondNation = other; added.Add(other); }
                    }
                }
                if (p.Height == null && d.Height != null) { p.Height = d.Height; added.Add(d.Height + " cm"); }
                if (added.Count > 0) res.Filled.Add((p.Name, added));
            }
            return res;

            static bool Same(string? a, string? b) => a != null && b != null && string.Equals(a.Trim(), b.Trim(), StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>The same details for the app (/api/plugin/matches, `players`), named as the history names him.</summary>
        public static List<Dictionary<string, object?>> Wire(History h, IReadOnlyList<SavePlayerDetail> details)
        {
            var nations = SaveNations.Names(h, details);
            return details.OrderBy(d => d.FmId).Select(d => new Dictionary<string, object?>
            {
                ["fm_id"] = d.FmId,
                ["name"] = h.Players.FirstOrDefault(p => p.FmId == d.FmId)?.Name ?? d.Name,
                ["birth_date"] = d.BirthDate,
                ["nation"] = nations.GetValueOrDefault(d.NationId),
                ["second_nation"] = nations.GetValueOrDefault(d.SecondNationId),
            }).ToList();
        }
    }

    /// <summary>
    /// The opposing managers the frames name (0.38.0), used only once the rule that finds them has
    /// proved itself on this save: compared with every manager FM's reports gave for the same matches,
    /// at least 3 of them and 9 in 10 the same man. Else none is used.
    /// </summary>
    public static class SaveManagers
    {
        /// <summary>As a report writes him: "Ronny Levy" → "R. Levy"; the name FM shows when he has one.</summary>
        public static string Display(SavePerson p) => p.Common ?? Bindings.InitialSurname(p.Name) ?? p.Name;

        /// <summary>Clears every manager when the rule isn't proved; says what was found.</summary>
        public static string Check(IReadOnlyList<SaveMatch> matches, IReadOnlyList<StoredMatch> stored)
        {
            int same = 0;
            var off = new List<string>();
            foreach (var m in matches.Where(m => m.OpponentManager != null))
            {
                var s = SaveCompare.Find(stored, m);
                if (s == null || string.IsNullOrWhiteSpace(s.OpponentManager) || s.ManagerInferred == true) continue;
                if (SaveCompare.SameName(s.OpponentManager!, m.OpponentManager!)) same++;
                else off.Add($"{m.Date} {m.Opponent}: {s.OpponentManager} here, {m.OpponentManager} in the save");
            }
            var total = same + off.Count;
            if (same < 3 || same * 10 < total * 9)
            {
                foreach (var m in matches) m.OpponentManager = null;
                return $"not used — {same} of {total} like the reports" + (off.Count > 0 ? $" ({string.Join("; ", off.Take(4))})" : "");
            }
            return $"{same} of {total} like the reports" + (off.Count > 0 ? $" ({string.Join("; ", off.Take(4))})" : "");
        }
    }
}
