using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace FMMatchData.Core.Save
{
    /// <summary>The club's squad as game_db keeps it: each player's dref and FM id (0 when not found).</summary>
    public sealed class SaveSquadList
    {
        public List<(uint Dref, int FmId)> Players = new();
        /// <summary>How many of them played in the season's match frames for us (what picked this list).</summary>
        public int Known;
        /// <summary>Each player's own details from his person record (0.37.4): the list's and our match-frame players'.</summary>
        public Dictionary<uint, SavePersonDetails> Details = new();
        /// <summary>Where the list starts in game_db (research), and the bytes around it.</summary>
        public long Offset = -1;
        public byte[]? Around;
        /// <summary>Every list that qualified (game_db offset, count, players of ours) — the log names them.</summary>
        public List<(long Offset, int Count, int Known)> Candidates = new();
    }

    /// <summary>
    /// The squad in the save (FM Match Data 0.37.0, phase A — read and compared, nothing written).
    /// The club's record in game_db carries its first-team squad as a u32 count and that many person
    /// drefs (the user's 2027/28 save: 28 players, 19 of them in the season's match frames). It has no
    /// marker of its own, so it is FOUND: the list with the most players who played for us in the
    /// season's match frames (8 at least, and at least a third of the list). Each person record in
    /// game_db starts "00 02 40 xx 04 00 00 00 &lt;dref&gt; &lt;FM id&gt; &lt;FM id&gt;" — that gives the FM
    /// id of a squad player who hasn't played yet. Right after the list sit records of the club's
    /// transfers with fees (05 / 06 + the player's FM id twice + the other club's row) — not read
    /// yet: they don't hold every move, so their meaning isn't known.
    /// 0.37.1 (the user's club-record.bin): game_db also keeps a list of EVERY player under contract
    /// at the club — 100 in the user's save, the youth teams included and the loanees in left out —
    /// and it holds more of our players than the first team's, so it was taken. A first team has at
    /// most MaxCount (60) players; the most players of ours wins, a smaller list on a tie.
    /// </summary>
    public static class SaveSquad
    {
        public const int MinKnown = 8, MaxCount = 60, AroundBefore = 8 << 10, AroundAfter = 56 << 10;

        /// <summary>The best list at `i`'s neighbourhood: an anchor dref found at i, the count up to MaxCount entries before it.</summary>
        public static (int Start, int Count, int Known)? ListAround(byte[] b, int i, int limit, HashSet<uint> ours)
        {
            (int, int, int)? best = null;
            for (int k = 0; k < MaxCount; k++)
            {
                int p = i - 4 - 4 * k;
                if (p < 0) break;
                var c = BitConverter.ToUInt32(b, p);
                if (c <= k || c > MaxCount || p + 4 + 4 * (long)c > limit) continue;
                int known = 0;
                bool ok = true;
                var seen = new HashSet<uint>();
                for (int e = 0; e < c && ok; e++)
                {
                    var d = BitConverter.ToUInt32(b, p + 4 + 4 * e);
                    if (d == 0 || d > 50_000_000 || !seen.Add(d)) ok = false;
                    else if (ours.Contains(d)) known++;
                }
                if (!ok || known < MinKnown || known * 3 < c) continue;
                if (best == null || known > best.Value.Item3 || known == best.Value.Item3 && c < best.Value.Item2) best = (p, (int)c, known);
            }
            return best;
        }

        /// <summary>One pass over game_db: the squad list, then the FM ids of its players.</summary>
        public static SaveSquadList? Scan(Stream gameDb, IReadOnlyDictionary<uint, int> ours, int clubRow = 0, IReadOnlyCollection<int>? formerFmIds = null)
        {
            if (ours.Count < MinKnown) return null;
            var set = new HashSet<uint>(ours.Keys);
            // The players who played most often anchor the search (any of them is in the list).
            var anchors = ours.Keys.Take(4).Select(d => BitConverter.GetBytes(d)).ToList();
            var persons = new[] { new byte[] { 0x00, 0x02, 0x40 }, new byte[] { 0x00, 0x22, 0x40 } };
            var former = new HashSet<int>(formerFmIds ?? Array.Empty<int>());
            var retired = new Dictionary<int, SavePersonDetails>();
            SaveSquadList? best = null;
            var fmIds = new Dictionary<uint, int>();
            var candidates = new List<(long Offset, int Count, int Known)>();
            // 0.37.4: Back bytes before each scanned region stay in the buffer, so a person's details
            // (up to SavePeople.LookBack before his head) are there even when the head opens a chunk.
            const int Chunk = 16 << 20, Keep = 1024, Back = 2048;
            var buf = new byte[Chunk + Keep + Back];
            int have = 0, from0 = 0;
            long consumed = 0; // game_db offset of buf[0]
            while (true)
            {
                bool last = false;
                while (have < buf.Length)
                {
                    int got = gameDb.Read(buf, have, buf.Length - have);
                    if (got <= 0) { last = true; break; }
                    have += got;
                }
                int scanEnd = last ? have : have - Keep;
                foreach (var a in anchors)
                    for (int at = from0; at < scanEnd;)
                    {
                        int i = buf.AsSpan(at, scanEnd - at).IndexOf(a);
                        if (i < 0) break;
                        i += at;
                        var found = ListAround(buf, i, have, set);
                        if (found is { } f && !candidates.Any(x => x.Offset == consumed + f.Start))
                            candidates.Add((consumed + f.Start, f.Count, f.Known));
                        if (found is { } l && (best == null || l.Known > best.Known || l.Known == best.Known && l.Count < best.Players.Count))
                        {
                            best = new SaveSquadList { Known = l.Known, Offset = consumed + l.Start };
                            for (int e = 0; e < l.Count; e++) best.Players.Add((BitConverter.ToUInt32(buf, l.Start + 4 + 4 * e), 0));
                            int from = Math.Max(0, l.Start - AroundBefore), to = Math.Min(have, l.Start + AroundAfter);
                            best.Around = buf.AsSpan(from, to - from).ToArray();
                        }
                        at = i + 1;
                    }
                var want = best == null ? new HashSet<uint>() : new HashSet<uint>(best.Players.Select(p => p.Dref).Concat(ours.Keys).Where(d => !best.Details.ContainsKey(d)));
                if (want.Count > 0 || former.Count > 0)
                    foreach (var person in persons)
                        for (int at = from0; at < scanEnd;)
                        {
                            int i = buf.AsSpan(at, scanEnd - at).IndexOf(person);
                            if (i < 0) break;
                            i += at;
                            if (PersonAt(buf, i, have) is { } pm)
                            {
                                if (best != null && want.Contains(pm.Dref))
                                {
                                    if (!ours.ContainsKey(pm.Dref)) fmIds[pm.Dref] = pm.FmId;
                                    var det = SavePeople.DetailsBefore(buf, i, 0);
                                    if (det != null && det.FmId != pm.FmId) det = null;
                                    var contract = SaveContracts.Before(buf, i, 0, clubRow);
                                    if (det == null && contract != null) det = new SavePersonDetails { FmId = pm.FmId };
                                    if (det != null) { det.Contract = contract; best.Details[pm.Dref] = det; }
                                }
                                else if (former.Contains(pm.FmId) && !ours.ContainsKey(pm.Dref) && !retired.ContainsKey(pm.FmId)
                                    && SaveContracts.NonPlayingSince(buf, i, 0) is { } since)
                                {
                                    // 0.43.0: a former player of the save who took a non-playing contract — retired.
                                    var det = SavePeople.DetailsBefore(buf, i, 0);
                                    if (det == null || det.FmId != pm.FmId) det = new SavePersonDetails { FmId = pm.FmId };
                                    det.RetiredSince = since;
                                    retired[pm.FmId] = det;
                                }
                            }
                            at = i + 1;
                        }
                if (last) break;
                int keep = Math.Min(have, Keep + Back);
                Buffer.BlockCopy(buf, have - keep, buf, 0, keep);
                consumed += have - keep;
                from0 = keep - Keep;
                have = keep;
            }
            if (best == null) return null;
            foreach (var d in retired.Values)
                if (!best.Details.Values.Any(x => x.FmId == d.FmId)) best.Details[(uint)(0x8000_0000u | (uint)d.FmId)] = d;
            best.Candidates = candidates;
            best.Players = best.Players.Select(p => (p.Dref, ours.TryGetValue(p.Dref, out var f) ? f : fmIds.TryGetValue(p.Dref, out var g) ? g : 0)).ToList();
            return best;
        }

        /// <summary>A person record's head at `i` ("00 02 40 xx 04 00 00 00 dref fmid fmid"), or null.</summary>
        public static (uint Dref, int FmId)? PersonAt(byte[] b, int i, int limit)
        {
            // 0.43.0: the second byte can carry 0x20 (Saba, Dasa: "00 22 40 …") and the fifth be 5 (Shtaifman,
            // Faingezicht: "… 05 00 00 00") — those records were never read (details, contracts).
            if (i + 20 > limit || b[i] != 0 || (b[i + 1] & 0xDF) != 2 || b[i + 2] != 0x40 || (b[i + 4] != 4 && b[i + 4] != 5) || b[i + 5] != 0 || b[i + 6] != 0 || b[i + 7] != 0) return null;
            var dref = BitConverter.ToUInt32(b, i + 8);
            var a = BitConverter.ToInt32(b, i + 12);
            return a > 0 && a == BitConverter.ToInt32(b, i + 16) ? (dref, a) : null;
        }

        /// <summary>
        /// Fills the Tracker's squad from the save's list (0.37.2, the user's call): a player in the
        /// save's list who isn't in the stored squad is added. The list leaves the loanees in out
        /// (the user's Kumar / Scherrer / Viher), so a player is taken out (0.37.3) only when he is
        /// missing from the list AND hasn't played for us this season. Only players with an FM id and a name the history
        /// already gives that id (his matches, his profile, the former players, the save's line-ups);
        /// never one who is away (a loan out / sale of the running season — Squads.Away).
        /// </summary>
        public static StandingsResult Fill(History h, string saveKey, string club, SaveSquadList list,
            IReadOnlyDictionary<int, string> lineupNames, string? today)
        {
            var r = new StandingsResult { Status = "unchanged" };
            var stored = h.Squads.FirstOrDefault(q => q.SaveKey == saveKey);
            var have = new HashSet<long>((stored?.Players ?? new()).Select(p => p.FmId));
            var known = SaveFill.KnownNames(h.Matches.Where(m => m.SaveKey == saveKey));
            var added = new List<string>();
            int unnamed = 0, away = 0;
            foreach (var (_, fmId) in list.Players)
            {
                if (fmId <= 0 || have.Contains(fmId)) continue;
                var profile = h.Players.FirstOrDefault(p => p.FmId == fmId);
                var former = stored?.Former.FirstOrDefault(f => f.FmId == fmId);
                var name = known.TryGetValue(fmId, out var n) ? n
                    : former?.Name is { Length: > 0 } fn ? fn
                    : profile?.Name is { Length: > 0 } pn ? pn
                    : lineupNames.TryGetValue(fmId, out var ln) ? ln : null;
                if (string.IsNullOrWhiteSpace(name)) { unnamed++; continue; }
                var full = profile?.FullName ?? former?.FullName;
                if (Squads.Away(h, saveKey, name, full, today)) { away++; continue; }
                if (stored == null)
                {
                    stored = new StoredSquad { SaveKey = saveKey, Club = club, Started = today };
                    h.Squads.Add(stored);
                }
                stored.Former.RemoveAll(f => f.FmId == fmId);
                stored.Players.Add(new StoredSquadPlayer { FmId = fmId, Name = name!, FullName = full, Shirt = profile?.Shirt ?? former?.Shirt, Since = today });
                have.Add(fmId);
                added.Add(name!);
            }
            // 0.37.3 (the user: most of "Not played yet" are out on loan, Dasa retired last season):
            // a stored player who is NOT in the save's list (the club's own first team) and hasn't
            // played for us this season is gone — loaned out, sold, retired. The list also leaves out
            // this summer's signings (the user's Kumar / Scherrer / Viher), so players who played, or
            // arrived this season, stay. Only when the list is trustworthy: 15+ of its players carry an FM id.
            var removed = new List<string>();
            var inList = new HashSet<long>(list.Players.Where(p => p.FmId > 0).Select(p => (long)p.FmId));
            if (stored != null && inList.Count >= MinNamedForPrune)
            {
                var from = SeasonStart(today);
                var playedIds = new HashSet<long>();
                var playedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var m in h.Matches.Where(m => m.SaveKey == saveKey && from != null && string.CompareOrdinal(m.Date ?? "", from) >= 0))
                    foreach (var p in m.Players)
                    {
                        if (p.FmId is int id && id > 0) playedIds.Add(id);
                        playedNames.Add(p.Name);
                    }
                foreach (var p in stored.Players.ToList())
                {
                    if (p.FmId <= 0 || inList.Contains(p.FmId) || from == null) continue;
                    if (playedIds.Contains(p.FmId) || playedNames.Contains(p.Name) || (p.FullName != null && playedNames.Contains(p.FullName))) continue;
                    // 0.42.4 (the user: Kumar isn't on loan — he, Scherrer and Viher were bought this summer
                    // and the save's list leaves all three out): a player who arrived this season — a
                    // Transfer History arrival since 1 July, or one a later squad read added — stays.
                    if (h.Transfers.Any(t => t.SaveKey == saveKey && t.Direction == "in" && t.Date != null && string.CompareOrdinal(t.Date, from!) >= 0
                            && Squads.SamePlayer(t.Name, t.FullName, p.Name, p.FullName))) continue;
                    if (p.Since != null && string.CompareOrdinal(p.Since, from!) >= 0 && stored.Started != null && string.CompareOrdinal(p.Since, stored.Started) > 0) continue;
                    stored.Players.Remove(p);
                    stored.Former.RemoveAll(f => f.FmId == p.FmId);
                    stored.Former.Add(new StoredFormerPlayer { FmId = p.FmId, Name = p.Name, FullName = p.FullName, Shirt = p.Shirt, Since = p.Since, Until = today });
                    removed.Add(p.Name);
                }
            }
            var skipped = (unnamed > 0 ? $", {unnamed} with no name yet" : "") + (away > 0 ? $", {away} away on loan / sold" : "");
            if (removed.Count > 0) skipped = $", {removed.Count} out of the squad ({string.Join(", ", removed)})" + skipped;
            if (added.Count == 0 && removed.Count == 0) { r.Log = $"squad: nothing to change{skipped}"; return r; }
            if (added.Count == 0)
            {
                stored!.Date = today;
                stored.ReadAt = DateTime.UtcNow.ToString("o");
                r.Status = "done";
                r.Log = "squad: nothing added" + skipped;
                return r;
            }
            stored!.Date = today;
            stored.ReadAt = DateTime.UtcNow.ToString("o");
            r.Status = "done";
            r.Log = $"squad: {added.Count} added ({string.Join(", ", added)}){skipped}";
            r.Toasts.Add((added.Count == 1 ? $"{added[0]} added to the squad" : $"{added.Count} players added to the squad",
                added.Count <= 3 ? string.Join(", ", added) : string.Join(", ", added.Take(3)) + $" and {added.Count - 3} more", "pos"));
            return r;
        }

        public const int MinNamedForPrune = 15;

        /// <summary>1 July of the season the day falls in ("2027-09-13" → "2027-07-01"), or null.</summary>
        public static string? SeasonStart(string? day)
        {
            if (day == null || day.Length < 7 || !int.TryParse(day.Substring(0, 4), out var y) || !int.TryParse(day.Substring(5, 2), out var mo)) return null;
            return $"{(mo >= 7 ? y : y - 1):0000}-07-01";
        }

        /// <summary>The save's squad beside the Tracker's: (in the save, not stored) and (stored, not in the save), by FM id.</summary>
        public static (List<int> New, List<StoredSquadPlayer> Missing) Compare(SaveSquadList save, StoredSquad? stored)
        {
            var have = new HashSet<long>((stored?.Players ?? new()).Select(p => p.FmId));
            var inSave = new HashSet<long>(save.Players.Where(p => p.FmId > 0).Select(p => (long)p.FmId));
            return (save.Players.Where(p => p.FmId > 0 && !have.Contains(p.FmId)).Select(p => p.FmId).ToList(),
                (stored?.Players ?? new()).Where(p => p.FmId > 0 && !inSave.Contains(p.FmId)).ToList());
        }
    }
}
