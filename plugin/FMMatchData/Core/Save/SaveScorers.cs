using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core.Save
{
    /// <summary>One player's league goals of the season, from the save.</summary>
    public sealed class SaveScorer
    {
        public string Name = "";
        public int FmId;
        public int ClubRow;
        public int Goals, Penalties, Assists;
    }

    public sealed class SaveScorersResult
    {
        public string? Competition;
        public List<SaveScorer> Rows = new();
        /// <summary>League games read, goals counted, and goals whose scorer no match frame names.</summary>
        public int Games, Goals, Unnamed;
    }

    /// <summary>
    /// League top scorers from the save (FM Match Data 0.38.0). fix_man keeps every fixture's goal rows
    /// (scorer + assister drefs, side, kind — SaveFixtures); match_stats_cfg names each match's people
    /// and line-up (SaveMatchFrames). The league's fixtures: those with a frame of our league, plus the
    /// rest of their stages. A goal counts for its side's club; one whose scorer stood on the other
    /// side of the line-up is an own goal and isn't his; a missed penalty / shootout kick never counts.
    /// </summary>
    public static class SaveScorers
    {
        public static SaveScorersResult Build(IEnumerable<SaveFixture> season, IEnumerable<SaveMatchFrame> frames, string league)
        {
            var res = new SaveScorersResult { Competition = league };
            var byKey = new Dictionary<(int, int, string), SaveMatchFrame>();
            foreach (var f in frames)
                if (!f.Friendly && string.Equals(f.Competition?.Trim(), league, StringComparison.OrdinalIgnoreCase)) byKey[(f.HomeRow, f.AwayRow, f.Date)] = f;
            var list = season.ToList();
            var stages = list.Where(f => f.Stage > 0 && byKey.ContainsKey((f.HomeRow, f.AwayRow, f.Date))).Select(f => f.Stage).ToHashSet();
            var people = new Dictionary<uint, SavePerson>();
            foreach (var fr in byKey.Values) foreach (var kv in fr.People) people.TryAdd(kv.Key, kv.Value);
            var acc = new Dictionary<(uint, int), SaveScorer>();

            foreach (var fx in list.Where(f => f.Played && (byKey.ContainsKey((f.HomeRow, f.AwayRow, f.Date)) || stages.Contains(f.Stage))))
            {
                res.Games++;
                byKey.TryGetValue((fx.HomeRow, fx.AwayRow, fx.Date), out var frame);
                foreach (var g in fx.Goals.Where(g => g.Kind is 0 or 2 && g.Counts))
                {
                    res.Goals++;
                    var club = g.Side == 0 ? fx.HomeRow : fx.AwayRow;
                    var side = frame?.Lineup.FirstOrDefault(e => e.Dref == g.Scorer)?.Side;
                    if (side != null && side != g.Side) continue;   // own goal
                    var p = Person(frame, people, g.Scorer);
                    if (p == null) { res.Unnamed++; continue; }
                    var s = Row(acc, p, g.Scorer, club);
                    s.Goals++;
                    if (g.Kind == 2) s.Penalties++;
                    if (g.Assist is { } a && a != 0 && a != g.Scorer && Person(frame, people, a) is { } ap) Row(acc, ap, a, club).Assists++;
                }
            }
            res.Rows = acc.Values.OrderByDescending(s => s.Goals).ThenByDescending(s => s.Assists).ThenBy(s => s.Name, StringComparer.Ordinal).ToList();
            return res;
        }

        private static SavePerson? Person(SaveMatchFrame? frame, Dictionary<uint, SavePerson> people, uint dref) =>
            frame != null && frame.People.TryGetValue(dref, out var p) ? p : people.TryGetValue(dref, out var q) ? q : null;

        private static SaveScorer Row(Dictionary<(uint, int), SaveScorer> acc, SavePerson p, uint dref, int club)
        {
            if (!acc.TryGetValue((dref, club), out var s)) acc[(dref, club)] = s = new SaveScorer { Name = p.Name, FmId = p.FmId, ClubRow = club };
            return s;
        }
    }
}
