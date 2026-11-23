using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// Whose face a player row shows: his FM person id, looked up in the SAVE on screen. The history
    /// holds every save — FM26 and FM27, some imported from the app, where players were kept by name
    /// alone — so one name ("Levi", "Goldberg") can carry different ids in different saves. The save's
    /// own squad (read from FM) comes first, then its matches, latest first; another save is asked
    /// only when the name means one person everywhere.
    /// </summary>
    public static class FaceIds
    {
        public static long? Of(History h, string? saveKey, string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            bool Is(string? x) => x != null && string.Equals(x, name, StringComparison.OrdinalIgnoreCase);
            if (!string.IsNullOrEmpty(saveKey))
            {
                foreach (var sq in h.Squads.Where(s => s.SaveKey == saveKey))
                {
                    var p = sq.Players.FirstOrDefault(x => x.FmId > 0 && (Is(x.Name) || Is(x.FullName)));
                    if (p != null) return p.FmId;
                    var f = sq.Former.FirstOrDefault(x => x.FmId > 0 && (Is(x.Name) || Is(x.FullName)));
                    if (f != null) return f.FmId;
                }
                foreach (var m in h.Matches.Where(m => m.SaveKey == saveKey).OrderByDescending(m => m.Date ?? "", StringComparer.Ordinal))
                    foreach (var p in m.Players)
                        if (p.FmId is int id && id > 0 && Is(p.Name)) return id;
            }
            // Elsewhere: only a name that is one person in every save.
            var ids = new HashSet<long>();
            foreach (var sq in h.Squads)
                foreach (var p in sq.Players) if (p.FmId > 0 && (Is(p.Name) || Is(p.FullName))) ids.Add(p.FmId);
            foreach (var sq in h.Squads)
                foreach (var p in sq.Former) if (p.FmId > 0 && (Is(p.Name) || Is(p.FullName))) ids.Add(p.FmId);
            foreach (var m in h.Matches)
                foreach (var p in m.Players) if (p.FmId is int id && id > 0 && Is(p.Name)) ids.Add(id);
            // …and the profiles read from FM: a player who never played and isn't in a squad list
            // (signed and loaned straight out) is known only from there.
            foreach (var p in h.Players) if (p.FmId is long pid && pid > 0 && (Is(p.Name) || Is(p.FullName))) ids.Add(pid);
            return ids.Count == 1 ? ids.First() : null;
        }
    }
}
