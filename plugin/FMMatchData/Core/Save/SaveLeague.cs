using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>The head of a match frame: both clubs, the day and the competition FM names.</summary>
    public sealed class SaveFrameHead
    {
        public int HomeRow, AwayRow;
        public string Date = "";
        public string? Competition;
        public bool Friendly;
        /// <summary>The stage FM names ("Semi Final"), or null (0.38.0).</summary>
        public string? Stage;
    }

    /// <summary>A league table worked out from the save, or why it couldn't be.</summary>
    public sealed class SaveLeagueTable
    {
        /// <summary>The competition as FM names it in the save ("Ligat Ha'Al").</summary>
        public string Competition = "";
        public int Games;
        public List<TableRowDto> Rows = new();
        /// <summary>Club rows with no name known yet (open the league table in FM once).</summary>
        public List<int> Unnamed = new();
        public string? Problem;
    }

    /// <summary>
    /// The league table from the save (FM Match Data 0.35.0) — no screen needed. match_stats_cfg
    /// holds a frame for every match FM set up, each naming both clubs (database rows), the day
    /// and the competition; fix_man holds every fixture's score. The league's games of the season
    /// (frames of that competition, friendlies out) joined to their scores give the table.
    /// It is stored only when our own row equals our stored league record and every club is named.
    /// </summary>
    public static class SaveLeague
    {
        /// <summary>Every frame's head, cheap: no people or line-ups.</summary>
        public static List<SaveFrameHead> Heads(byte[] block)
        {
            var list = new List<SaveFrameHead>();
            foreach (var f in SaveMatchFrames.Frames(block))
            {
                var clubs = SaveMatchFrames.Clubs(f);
                if (clubs.Count < 2) continue;
                var brief = SaveMatchFrames.Brief(f, clubs);
                list.Add(new SaveFrameHead { HomeRow = brief.HomeRow, AwayRow = brief.AwayRow, Date = brief.Date, Competition = brief.Competition, Friendly = brief.Friendly, Stage = brief.Stage });
            }
            return list;
        }

        /// <summary>A competition we play that is a league: no cup, UEFA round, qualifier, super cup or friendly.</summary>
        public static bool LooksLeague(string? name)
        {
            if (string.IsNullOrWhiteSpace(name)) return false;
            var app = Competitions.Normalize(name.Trim());
            if (Competitions.IsFriendly(name) || Competitions.IsCup(app) || Competitions.Uefa(name) != null) return false;
            var k = app.ToLowerInvariant();
            return !(k.Contains("cup") || k.Contains("qualif") || k.Contains("super") || k.Contains("shield") || k.Contains("trophy") || k.Contains("play-off") || k.Contains("playoff"));
        }

        /// <summary>Our league: the league-like competition most of our frames of the season name.</summary>
        public static string? OurLeague(IEnumerable<SaveFrameHead> heads, int clubRow, string since) =>
            heads.Where(h => (h.HomeRow == clubRow || h.AwayRow == clubRow) && !h.Friendly && string.CompareOrdinal(h.Date, since) >= 0 && LooksLeague(h.Competition))
                .GroupBy(h => h.Competition!).OrderByDescending(g => g.Count()).Select(g => g.Key).FirstOrDefault();

        /// <summary>The table of `competition` since `since`: each frame of it joined to its fixture's
        /// score (home row + away row + day); a game with no played fixture isn't counted.</summary>
        public static SaveLeagueTable Build(IEnumerable<SaveFrameHead> heads, IReadOnlyDictionary<(int, int, string), SaveFixture> fixtures,
            string competition, string since, Func<int, string?> clubName)
        {
            var t = new SaveLeagueTable { Competition = competition };
            var acc = new Dictionary<int, int[]>();   // P W D L GF GA
            int[] Of(int row) => acc.TryGetValue(row, out var a) ? a : acc[row] = new int[6];
            var seen = new HashSet<(int, int, string)>();
            foreach (var h in heads)
            {
                if (h.Friendly || h.Competition != competition || string.CompareOrdinal(h.Date, since) < 0) continue;
                var key = (h.HomeRow, h.AwayRow, h.Date);
                if (!seen.Add(key) || !fixtures.TryGetValue(key, out var f) || !f.Played) continue;
                int hg = f.HomeGoals!.Value, ag = f.AwayGoals!.Value;
                Count(Of(h.HomeRow), hg, ag);
                Count(Of(h.AwayRow), ag, hg);
                t.Games++;
            }
            if (acc.Count == 0) { t.Problem = $"no played {competition} games in the save since {since}"; return t; }
            foreach (var (row, a) in acc)
            {
                var name = clubName(row);
                if (string.IsNullOrWhiteSpace(name)) { t.Unnamed.Add(row); name = $"club #{row}"; }
                t.Rows.Add(new TableRowDto
                {
                    Team = name!, Played = a[0], Won = a[1], Drawn = a[2], Lost = a[3],
                    GoalsFor = a[4], GoalsAgainst = a[5], GoalDifference = a[4] - a[5], Points = a[1] * 3 + a[2],
                });
            }
            t.Rows = t.Rows.OrderByDescending(r => r.Points).ThenByDescending(r => r.GoalDifference).ThenByDescending(r => r.GoalsFor)
                .ThenBy(r => r.Team, StringComparer.Ordinal).ToList();
            for (int i = 0; i < t.Rows.Count; i++) t.Rows[i].Position = i + 1;
            if (t.Unnamed.Count > 0) t.Problem = $"{t.Unnamed.Count} club(s) not named yet";
            return t;

            static void Count(int[] a, int gf, int ga)
            {
                a[0]++; a[4] += gf; a[5] += ga;
                if (gf > ga) a[1]++; else if (gf == ga) a[2]++; else a[3]++;
            }
        }

        /// <summary>Our row against our stored league matches of the season: null when they agree,
        /// else what differs. A table that doesn't give our own record right isn't trusted.</summary>
        public static string? Check(SaveLeagueTable t, string club, IEnumerable<StoredMatch> ourLeagueMatches)
        {
            var us = t.Rows.FirstOrDefault(r => ClubKey.Same(r.Team, club));
            if (us == null) return $"{club} isn't in it";
            var ms = ourLeagueMatches.ToList();
            int w = ms.Count(m => m.GoalsFor > m.GoalsAgainst), d = ms.Count(m => m.GoalsFor == m.GoalsAgainst), l = ms.Count(m => m.GoalsFor < m.GoalsAgainst);
            int gf = ms.Sum(m => m.GoalsFor), ga = ms.Sum(m => m.GoalsAgainst);
            if (us.Played == ms.Count && us.Won == w && us.Drawn == d && us.Lost == l && us.GoalsFor == gf && us.GoalsAgainst == ga) return null;
            return $"our row {us.Won}-{us.Drawn}-{us.Lost} {us.GoalsFor}:{us.GoalsAgainst} in {us.Played}, stored {w}-{d}-{l} {gf}:{ga} in {ms.Count}";
        }
    }
}
