using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace FMMatchData.Core.Save
{
    /// <summary>A player's own details as the save keeps them (FM Match Data 0.37.4).</summary>
    public sealed class SavePersonDetails
    {
        public int FmId;
        public string? FullName;
        /// <summary>"1996-03-11".</summary>
        public string? BirthDate;
        /// <summary>The nation's database row (every Israeli 149 in the user's save), named from the profiles read on screen.</summary>
        public int Nation;
        /// <summary>The contract (0.40.0, SaveContracts), when the record carries one.</summary>
        public SaveContract? Contract;
        /// <summary>0.43.0: no longer a player since this day (SaveContracts.NonPlayingSince) — read for the save's former players only.</summary>
        public string? RetiredSince;
    }

    /// <summary>
    /// Players' details from game_db (0.37.4, learnt on the user's 2027/28 save — 16 players, every birth
    /// date and nation agreeing with the app). A person's record carries, before its player part
    /// ("00 02 40 xx 04 00 00 00 &lt;dref&gt; &lt;FM id&gt; &lt;FM id&gt;", SaveSquad.PersonAt):
    /// "&lt;u32&gt; 00 &lt;u32 n&gt; &lt;n bytes: the full name, UTF-8&gt; &lt;u16 day word&gt; &lt;u16 year&gt; &lt;5 bytes&gt;
    /// 00 00 00 03 01 &lt;u16 nation row&gt; 00 00 00 00 00 00" — 350–620 bytes before the player part.
    /// The nearest such block before the head is taken; positions aren't read (no fixed place found).
    /// </summary>
    public static class SavePeople
    {
        public const int LookBack = 1500;

        public static SavePersonDetails? DetailsBefore(byte[] b, int head, int floor)
        {
            if (head < 0 || head + 20 > b.Length) return null;
            var fmId = BitConverter.ToInt32(b, head + 12);
            for (int d = head - 22; d >= Math.Max(floor, head - LookBack); d--)
            {
                if (b[d + 9] != 0 || b[d + 10] != 0 || b[d + 11] != 0 || b[d + 12] != 3 || b[d + 13] != 1) continue;
                bool zeros = true;
                for (int z = 16; z < 22; z++) if (b[d + z] != 0) { zeros = false; break; }
                if (!zeros) continue;
                var year = BitConverter.ToUInt16(b, d + 2);
                var doy = BitConverter.ToUInt16(b, d) & 0x1FF;
                // A birth year (SaveFixtures.Ymd only takes a fixture's, 2000 on).
                if (year < 1940 || year > 2030 || doy < 1 || doy > (DateTime.IsLeapYear(year) ? 366 : 365)) continue;
                var date = new DateTime(year, 1, 1).AddDays(doy - 1).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
                // The full name before it: "<u32: ffffffff, or a number> 00 <u32 n> <n bytes>".
                string? full = null;
                bool framed = false;
                for (int n = 0; n <= 120 && d - n - 5 >= floor; n++)
                {
                    int s = d - n;
                    if (BitConverter.ToUInt32(b, s - 4) != (uint)n || b[s - 5] != 0) continue;
                    framed = true;
                    if (n > 0) { try { full = new UTF8Encoding(false, true).GetString(b, s, n).Trim(); } catch (ArgumentException) { full = null; } }
                    break;
                }
                if (!framed) continue;
                return new SavePersonDetails { FmId = fmId, FullName = string.IsNullOrWhiteSpace(full) ? null : full, BirthDate = date, Nation = BitConverter.ToUInt16(b, d + 14) };
            }
            return null;
        }

        /// <summary>
        /// Nation rows named from the profiles read on FM's screens (`history.players`): a row takes the
        /// name most of its players carry, and only when they agree (two names → none).
        /// </summary>
        public static Dictionary<int, string> NationNames(History h, IEnumerable<SavePersonDetails> people)
        {
            var votes = new Dictionary<int, Dictionary<string, int>>();
            foreach (var p in people)
            {
                if (p.Nation <= 0 || p.FmId <= 0) continue;
                var prof = h.Players.FirstOrDefault(x => x.FmId == p.FmId);
                if (string.IsNullOrWhiteSpace(prof?.Nation)) continue;
                if (!votes.TryGetValue(p.Nation, out var v)) votes[p.Nation] = v = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                v[prof!.Nation!] = (v.TryGetValue(prof.Nation!, out var c) ? c : 0) + 1;
            }
            return votes.Where(kv => kv.Value.Count == 1).ToDictionary(kv => kv.Key, kv => kv.Value.Keys.First());
        }

        /// <summary>
        /// Fills players' profiles FILL-ONLY from the save: birth date, full name, nation (when its row is
        /// named), FM id. Only players the history names by that FM id (their matches, squad, profile or the
        /// save's line-ups) — a profile is added for one who has none. Returns the profiles that changed.
        /// </summary>
        public static (StandingsResult Result, List<PlayerProfile> Changed) Fill(History h, string saveKey,
            IEnumerable<SavePersonDetails> people, IReadOnlyDictionary<int, string> lineupNames)
        {
            var list = people.Where(p => p.FmId > 0).GroupBy(p => p.FmId).Select(g => g.First()).ToList();
            var r = new StandingsResult { Status = "unchanged" };
            var nations = NationNames(h, list);
            var known = SaveFill.KnownNames(h.Matches.Where(m => m.SaveKey == saveKey));
            var squad = h.Squads.FirstOrDefault(q => q.SaveKey == saveKey);
            var changed = new List<PlayerProfile>();
            int dates = 0, names = 0, nats = 0, contracts = 0, unnamed = 0;
            var retiredNow = new List<string>();
            foreach (var p in list)
            {
                var prof = h.Players.FirstOrDefault(x => x.FmId == p.FmId);
                if (prof == null)
                {
                    var sq = squad?.Players.FirstOrDefault(x => x.FmId == p.FmId);
                    var name = known.TryGetValue(p.FmId, out var n) ? n : sq?.Name ?? (lineupNames.TryGetValue(p.FmId, out var ln) ? ln : null);
                    if (string.IsNullOrWhiteSpace(name)) { unnamed++; continue; }
                    prof = Profiles.Find(h, name!);
                    if (prof != null && prof.FmId != null && prof.FmId != p.FmId) { unnamed++; continue; }
                    if (prof == null) { prof = new PlayerProfile { Name = name!, FmId = p.FmId }; h.Players.Add(prof); }
                }
                bool any = false;
                if (prof.FmId == null) { prof.FmId = p.FmId; any = true; }
                if (string.IsNullOrEmpty(prof.BirthDate) && p.BirthDate != null) { prof.BirthDate = p.BirthDate; dates++; any = true; }
                if (string.IsNullOrEmpty(prof.FullName) && p.FullName != null) { prof.FullName = p.FullName; names++; any = true; }
                if (string.IsNullOrEmpty(prof.Nation) && nations.TryGetValue(p.Nation, out var nat)) { prof.Nation = nat; nats++; any = true; }
                // The contract is the game's own, current state: the save's is written over an older one.
                if (p.Contract != null)
                {
                    var end = SaveContracts.Shown(p.Contract.End);
                    var wage = SaveContracts.WageText(p.Contract.WeeklyPounds, Squads.FeeRate);
                    if (end != null && prof.ContractEnd != end) { prof.ContractEnd = end; contracts++; any = true; }
                    if (wage != null && prof.Wage != wage) { prof.Wage = wage; any = true; }
                    if (p.Contract.Start != null && prof.ContractStart != p.Contract.Start) { prof.ContractStart = p.Contract.Start; any = true; }
                }
                if (p.RetiredSince != null && prof.Retired != p.RetiredSince)
                {
                    if (prof.Retired == null) retiredNow.Add(prof.Name);
                    prof.Retired = p.RetiredSince; any = true;
                }
                if (any) changed.Add(prof);
            }
            var tail = unnamed > 0 ? $", {unnamed} with no name yet" : "";
            if (changed.Count == 0) { r.Log = $"players: {list.Count} read from the save, nothing to fill{tail}"; return (r, changed); }
            r.Status = "done";
            r.Log = $"players: {changed.Count} filled from the save ({dates} birth dates, {names} full names, {nats} nations, {contracts} contracts{(retiredNow.Count > 0 ? ", retired: " + string.Join(", ", retiredNow) : "")}){tail}";
            if (retiredNow.Count > 0)
                r.Toasts.Add((retiredNow.Count == 1 ? $"{retiredNow[0]} has retired" : $"{retiredNow.Count} former players have retired", retiredNow.Count == 1 ? "from the save" : string.Join(", ", retiredNow.Take(4)), "muted"));
            if (dates > 0)
            {
                var title = dates == 1 ? "1 birth date from the save" : $"{dates} birth dates from the save";
                r.Toasts.Add((title, string.Join(", ", changed.Where(c => c.BirthDate != null).Take(4).Select(c => c.Name)), "pos"));
            }
            return (r, changed);
        }
    }
}
