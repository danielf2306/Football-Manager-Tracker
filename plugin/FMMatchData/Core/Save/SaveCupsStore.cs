using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core.Save
{
    /// <summary>
    /// Storing what SaveCups worked out (0.39.0). A save can be older than the last screen read, and it
    /// knows neither FM's tie-breaks nor the spelling a screen gave, so before Standings stores a round or
    /// a table as a screen read: one that says less than the stored one is left alone, a stored order and
    /// spelling stay, and a group's guessed letter never lands on another group's table.
    /// </summary>
    public static class SaveCupsStore
    {
        /// <summary>The stored one says more than the save: nothing is stored, and nothing goes to the app.</summary>
        public const string Kept = "the stored one is newer, it stays";

        private static StandingsResult Older(string what) => new() { Status = "older", Log = $"{what}: {Kept}" };

        public static StandingsResult Round(History h, string saveKey, string club, string? season, KnockoutRound round)
        {
            var screen = Brackets.ScreenRound(round);
            if (screen.Skip == null)
            {
                var tree = h.Brackets.FirstOrDefault(b => b.SaveKey == saveKey && b.Season == season && b.Competition == screen.Competition)?.Ties ?? new List<BracketTie>();
                var spelt = tree.SelectMany(t => new[] { t.HomeTeam, t.AwayTeam }).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).Distinct().ToList();
                string As(string name) => spelt.FirstOrDefault(n => ClubKey.Same(n, name)) ?? name;
                foreach (var t in round.Ties) { t.Home = As(t.Home); t.Away = As(t.Away); }
                var had = tree.Where(t => t.RoundKey == screen.Key).OrderBy(t => t.Slot ?? 0).ToList();
                int Slot(KnockoutTie t)
                {
                    var i = had.FindIndex(x => x.HomeTeam == t.Home && x.AwayTeam == t.Away || x.HomeTeam == t.Away && x.AwayTeam == t.Home);
                    return i < 0 ? int.MaxValue : i;
                }
                round.Ties = round.Ties.OrderBy(Slot).ToList();
                if (had.Count(t => t.WinnerTeam != null) > round.Ties.Count(t => t.Winner != null))
                    return Older($"{screen.Competition} {Brackets.RoundLabel(screen.Key!)}");
                // The same ties with the same totals and winners: the stored copy may hold more (each leg), so it stays.
                if (had.Count > 0 && had.Count == round.Ties.Count && round.Ties.All(t => had.Any(x => x.HomeTeam == t.Home && x.AwayTeam == t.Away
                    && x.WinnerTeam == (t.Winner == "home" ? t.Home : t.Winner == "away" ? t.Away : null)
                    && x.AggHome == (t.AggregateHome ?? t.HomeScore) && x.AggAway == (t.AggregateAway ?? t.AwayScore))))
                    return new StandingsResult { Status = "unchanged", Log = $"{screen.Competition} {Brackets.RoundLabel(screen.Key!)}: unchanged" };
            }
            return Standings.ApplyKnockout(h, saveKey, club, season, round);
        }

        public static StandingsResult Table(History h, string saveKey, string club, string? season, LeagueTable t, string? today)
        {
            var competition = Competitions.Uefa(t.Competition) ?? Competitions.Normalize((t.Competition ?? "").Trim());
            var what = t.IsGroup ? $"{competition} · {t.Group}" : $"{competition} table";
            var tables = h.Tables.Where(x => x.SaveKey == saveKey && x.Season == season && x.Competition == competition && (x.Group != null) == t.IsGroup).ToList();
            bool SameClubs(StoredTable x) => x.Rows.Count == t.Rows.Count && x.Rows.All(r => t.Rows.Any(o => ClubKey.Same(o.Team, r.Team)));
            var stored = tables.Where(SameClubs).OrderBy(x => x.Rows.Sum(r => r.Played)).LastOrDefault();
            if (stored != null)
            {
                if (t.IsGroup) t.Group = stored.Group;
                foreach (var r in t.Rows) r.Team = stored.Rows.First(o => ClubKey.Same(o.Team, r.Team)).Team;
                int had = stored.Rows.Sum(r => r.Played), now = t.Rows.Sum(r => r.Played);
                if (had > now) return Older(what);
                if (had == now && t.Rows.All(r => stored.Rows.Any(o => o.Team == r.Team && o.Played == r.Played && o.Points == r.Points && o.GoalsFor == r.GoalsFor && o.GoalsAgainst == r.GoalsAgainst)))
                {
                    // Level clubs in the order FM's own tie-breaks gave on screen — for the app too.
                    foreach (var r in t.Rows) r.Position = stored.Rows.First(o => o.Team == r.Team).Position;
                    t.Rows = t.Rows.OrderBy(r => r.Position).ToList();
                    return new StandingsResult { Status = "unchanged", Log = $"{what}: unchanged" };
                }
            }
            else if (t.IsGroup && tables.Any(x => x.Group == t.Group))
            {
                // The letter was only a guess and another group already goes by it: the next free one.
                for (var c = 'A'; c <= 'Z'; c++)
                    if (tables.All(x => x.Group != "Group " + c)) { t.Group = "Group " + c; break; }
            }
            return Standings.ApplyTable(h, saveKey, club, season, t, today);
        }
    }
}
