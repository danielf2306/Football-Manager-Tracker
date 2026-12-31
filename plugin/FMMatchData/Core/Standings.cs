using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>What storing a table or a knockout round did.</summary>
    public sealed class StandingsResult
    {
        /// <summary>"done", "unchanged" or "skipped".</summary>
        public string Status = "skipped";
        public string Log = "";
        /// <summary>The pop-ups to show (title, body, tone) — the app's push texts, minus emoji.</summary>
        public List<(string Title, string Body, string Tone)> Toasts = new();
    }

    /// <summary>
    /// League tables and knockout trees in the local history — the server's
    /// importTableScreen / importCupGroupTable / importKnockoutScreen (server.ts), same rules:
    ///  • our own league's table without our club is never kept (an incomplete read);
    ///  • one table per point of the season (our games played): the same read is
    ///    "unchanged", a different one (corrected / completed) replaces it;
    ///  • a cup's group stage: one table per group, replaced by any read that differs;
    ///  • a knockout round replaces its stored copy, the other rounds stay; the tree is
    ///    normalised (aggregates, winners, slots) and its changes become pop-ups.
    /// </summary>
    public static class Standings
    {
        private static string Key(string s) => s.Trim().ToLowerInvariant();

        /// <summary>sameTableContent: the same teams, each with the same position, games, points and goals.</summary>
        public static bool SameContent(List<TableRowDto> stored, List<TableRowDto> incoming)
        {
            if (stored.Count != incoming.Count) return false;
            var byTeam = new Dictionary<string, TableRowDto>();
            foreach (var e in stored) byTeam[Key(e.Team)] = e;
            return incoming.All(r => byTeam.TryGetValue(Key(r.Team), out var e)
                && e.Position == r.Position && e.Played == r.Played && e.Points == r.Points && e.GoalsFor == r.GoalsFor && e.GoalsAgainst == r.GoalsAgainst);
        }

        /// <summary>The stored table keeps its own rows, never the parsed screen's objects.</summary>
        private static List<TableRowDto> Copy(List<TableRowDto> rows) => rows.Select(r => new TableRowDto
        {
            Position = r.Position, Team = r.Team, Played = r.Played, Won = r.Won, Drawn = r.Drawn, Lost = r.Lost,
            GoalsFor = r.GoalsFor, GoalsAgainst = r.GoalsAgainst, GoalDifference = r.GoalDifference, Points = r.Points,
        }).ToList();

        public static string Ordinal(int n)
        {
            var t = n % 100;
            var suffix = t is >= 11 and <= 13 ? "th" : (n % 10) switch { 1 => "st", 2 => "nd", 3 => "rd", _ => "th" };
            return n + suffix;
        }

        private static (string, string, string) TableToast(string competition, TableRowDto us, int? previous)
        {
            var move = previous == null || previous == us.Position ? ""
                : us.Position < previous ? $" (up from {Ordinal(previous.Value)})" : $" (down from {Ordinal(previous.Value)})";
            return ($"{competition} — {Ordinal(us.Position)}{move}", $"{us.Points} pts after {us.Played} {(us.Played == 1 ? "game" : "games")}", "pos");
        }

        public static StandingsResult ApplyTable(History h, string saveKey, string club, string? season, LeagueTable t, string? date)
        {
            var ourRow = t.Rows.FirstOrDefault(r => club.Length > 0 && ClubKey.Same(r.Team, club));
            var now = DateTime.UtcNow.ToString("o");

            // A cup's group stage: one table per group.
            var cup = Competitions.Normalize((t.Competition ?? "").Trim());
            if (t.IsGroup && Competitions.IsCup(cup))
            {
                var group = string.IsNullOrWhiteSpace(t.Group) ? "Group" : t.Group!.Trim();
                var played = t.Rows.Max(r => r.Played);
                var stored = h.Tables.Where(x => x.SaveKey == saveKey && x.Season == season && x.Competition == cup && x.Group == group).ToList();
                var last = stored.LastOrDefault();
                if (last != null && SameContent(last.Rows, t.Rows))
                    return new StandingsResult { Status = "unchanged", Log = $"{cup} · {group}: unchanged" };
                foreach (var o in stored) h.Tables.Remove(o);
                // The same clubs under another letter: the save guessed it before FM's screen named the group (0.39.0).
                h.Tables.RemoveAll(x => x.SaveKey == saveKey && x.Season == season && x.Competition == cup && x.Group != null && x.Group != group
                    && x.Rows.Count == t.Rows.Count && x.Rows.All(r => t.Rows.Any(o => ClubKey.Same(o.Team, r.Team))));
                h.Tables.Add(new StoredTable { SaveKey = saveKey, Season = season, Competition = cup, Group = group, Played = played, Date = date, ReadAt = now, Rows = Copy(t.Rows) });
                var res = new StandingsResult { Status = "done", Log = $"{cup} · {group} saved ({t.Rows.Count} rows, {played} games)" };
                if (ourRow != null) res.Toasts.Add(TableToast($"{cup} · {group}", ourRow, null));
                return res;
            }

            var uefa = Competitions.Uefa(t.Competition);
            var competition = uefa ?? Competitions.Normalize((t.Competition ?? "").Trim());
            if (competition.Length == 0) return new StandingsResult { Log = "a table with no competition name — not saved" };
            // Our own league's table without our club is an incomplete read; another league's isn't
            // ours; a UEFA league phase without us is one we're not in (out in the qualifiers) — 0.34.14.
            if (ourRow == null)
                return new StandingsResult { Log = $"{competition}: {(club.Length > 0 ? club : "your club")} isn't in this table — not saved" };
            var at = ourRow?.Played ?? t.Rows.Max(r => r.Played);
            var mine = h.Tables.Where(x => x.SaveKey == saveKey && x.Season == season && x.Competition == competition && x.Group == null).ToList();
            var same = mine.FirstOrDefault(x => x.Played == at);
            if (same != null && SameContent(same.Rows, t.Rows))
            {
                // The zones FM marks ride along with a table already kept (read before they were).
                if (t.Zones is { Count: > 0 } && (same.Zones == null || same.Zones.Count != t.Zones.Count || same.Zones.Any(z => !t.Zones.TryGetValue(z.Key, out var v) || v != z.Value)))
                {
                    same.Zones = new Dictionary<int, string>(t.Zones);
                    return new StandingsResult { Status = "done", Log = $"{competition} after {at} games: zones saved" };
                }
                return new StandingsResult { Status = "unchanged", Log = $"{competition} after {at} games: unchanged" };
            }
            int? previous = null;
            if (ourRow != null)
            {
                var before = mine.Where(x => x.Rows.Any(r => ClubKey.Same(r.Team, club))).OrderByDescending(x => x.Played).FirstOrDefault();
                previous = before?.Rows.First(r => ClubKey.Same(r.Team, club)).Position;
            }
            if (same != null) h.Tables.Remove(same);
            h.Tables.Add(new StoredTable { SaveKey = saveKey, Season = season, Competition = competition, Played = at, Date = date, ReadAt = now, Rows = Copy(t.Rows), Zones = t.Zones is { Count: > 0 } ? new Dictionary<int, string>(t.Zones) : null });
            var done = new StandingsResult { Status = "done", Log = $"{competition} table after {at} games saved ({t.Rows.Count} rows{(same != null ? ", replaced the earlier read" : "")})" };
            if (ourRow != null) done.Toasts.Add(TableToast(competition, ourRow, previous));
            else done.Toasts.Add(($"{competition} table saved", $"After {at} games", "pos"));
            return done;
        }

        /// <summary>0.34.14 repair: UEFA league-phase tables stored without the save's club (before,
        /// one was kept whoever played in it — the Champions League after a qualifier exit).
        /// The save's clubs are its own club + the clubs of its matches that season.</summary>
        public static int DropForeignUefa(History h)
        {
            var gone = h.Tables.Where(t => t.Group == null && Competitions.Uefa(t.Competition) != null && !t.Rows.Any(r =>
            {
                var clubs = h.Matches.Where(m => m.SaveKey == t.SaveKey && m.Season == t.Season).Select(m => m.Club)
                    .Concat(h.Saves.Where(x => x.Key == t.SaveKey).Select(x => x.Club))
                    .Where(c => !string.IsNullOrWhiteSpace(c));
                return clubs.Any(c => ClubKey.Same(r.Team, c));
            })).ToList();
            foreach (var t in gone) h.Tables.Remove(t);
            return gone.Count;
        }

        public static StandingsResult ApplyKnockout(History h, string saveKey, string club, string? season, KnockoutRound round)
        {
            var screen = Brackets.ScreenRound(round);
            if (screen.Skip != null) return new StandingsResult { Log = screen.Skip };
            var competition = screen.Competition!;
            var bracket = h.Brackets.FirstOrDefault(b => b.SaveKey == saveKey && b.Season == season && b.Competition == competition);
            var before = bracket?.Ties ?? new List<BracketTie>();
            // 0.23.16 (the user's call): a tree is kept only for a competition the club plays in — it is
            // in this round, already in the stored tree, in the cup's group tables, or has a match in
            // the competition this season. Tables are still kept whoever plays in them.
            if (club.Length > 0)
            {
                bool In(IEnumerable<BracketTie> ties) => ties.Any(t => ClubKey.Same(t.HomeTeam, club) || (t.AwayTeam != null && ClubKey.Same(t.AwayTeam, club)));
                var plays = In(screen.Ties!) || In(before)
                    || h.Matches.Any(m => m.SaveKey == saveKey && Store.SeasonOf(m.Date) == season && Competitions.Normalize((m.Competition ?? "").Trim()) == competition)
                    || h.Tables.Any(t => t.SaveKey == saveKey && t.Season == season && t.Competition == competition && t.Rows.Any(r => ClubKey.Same(r.Team, club)));
                if (!plays) return new StandingsResult { Log = $"{competition} {Brackets.RoundLabel(screen.Key!)}: {club} doesn't play in it — not saved" };
            }
            var merged = Brackets.Normalize(before.Where(t => t.RoundKey != screen.Key).Concat(screen.Ties!));
            if (merged == null) return new StandingsResult { Log = $"{competition}: no usable ties" };
            if (bracket != null && JsonSerializer.Serialize(bracket.Ties) == JsonSerializer.Serialize(merged))
                return new StandingsResult { Status = "unchanged", Log = $"{competition} {Brackets.RoundLabel(screen.Key!)}: unchanged" };

            var changes = Brackets.Changes(before, merged, club.Length > 0 ? club : null);
            if (bracket == null) h.Brackets.Add(bracket = new StoredBracket { SaveKey = saveKey, Season = season, Competition = competition });
            bracket.Ties = merged;
            bracket.UpdatedAt = DateTime.UtcNow.ToString("o");
            var res = new StandingsResult { Status = "done", Log = $"{competition} {Brackets.RoundLabel(screen.Key!)} saved ({screen.Ties!.Count} ties, {merged.Count} in the tree)" };
            var us = club.Length > 0 ? club : "You";
            foreach (var c in changes)
            {
                res.Toasts.Add(c.Type switch
                {
                    "draw" => ($"{competition} draw — {c.Opponent}", $"{us} will face {c.Opponent} in {Brackets.RoundLabel(c.Round!)}", "pos"),
                    "advanced" => c.Round == "final"
                        ? ($"{us} win the {competition}!", $"Beat {c.Opponent} in the final", "gold")
                        : ($"Through in the {competition}", $"Knocked out {c.Opponent} in {Brackets.RoundLabel(c.Round!)}", "pos"),
                    "eliminated" => ($"Out of the {competition}", $"{c.Opponent} knocked {us} out in {Brackets.RoundLabel(c.Round!)}", "neg"),
                    _ => ($"{c.Winner} win the {competition}{(c.IsUs ? "!" : "")}", $"Beat {c.RunnerUp} in the final", c.IsUs ? "gold" : "muted"),
                });
            }
            if (res.Toasts.Count == 0) res.Toasts.Add(($"{competition} — {Brackets.RoundLabel(screen.Key!)} saved", $"{screen.Ties.Count} ties", "pos"));
            return res;
        }
    }
}
