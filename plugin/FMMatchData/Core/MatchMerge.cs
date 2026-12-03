using System;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;
using FMTrackerBridge;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core
{
    /// <summary>
    /// Builds and completes the stored matches from what FM shows — no server. The
    /// app's rules (src/pluginScreens.ts mergeReportIntoMatch, server.ts
    /// importPlayerStatsScreen, src/pluginEnrich.ts): everything is FILL-ONLY — a value
    /// already stored is never overwritten, so the whistle recording stays authoritative
    /// for the score, scorers and minutes and each screen only adds what's missing.
    /// </summary>
    public static class MatchMerge
    {
        /// <summary>The match as FMTrackerBridge's parser reads it at the final whistle.</summary>
        public static StoredMatch FromWhistle(MatchDto dto, string club, string? competition, string? date)
        {
            var goals = dto.GoalEvents.Select(g => new StoredGoal
            {
                Scorer = g.PlayerName, Assist = g.AssistPlayerName, Minute = g.Minute, OwnGoal = g.IsOwnGoal, Penalty = g.IsPenalty, Missed = g.IsPenaltyMissed,
            }).ToList();
            var theirs = dto.OppositionGoalEvents.Select(g => new StoredTheirGoal { Scorer = g.ScorerName, Minute = g.Minute, Penalty = g.IsPenalty }).ToList();
            return new StoredMatch
            {
                Id = !string.IsNullOrEmpty(dto.FmMatchId) ? "fm-" + dto.FmMatchId : "fm-" + Guid.NewGuid().ToString("N"),
                Club = club,
                Opponent = dto.Opponent,
                // FM's name ("Ligat TOTO Winner") filed as the app's ("Ligat Ha'Al").
                Competition = Competitions.NormalizeOrNull(competition, date),
                CompetitionId = dto.CompetitionId,
                Date = date,
                Season = Store.SeasonOf(date),
                Venue = dto.Venue,
                GoalsFor = dto.GoalsFor,
                GoalsAgainst = dto.GoalsAgainst,
                Stadium = dto.Stadium,
                OpponentManager = dto.OpponentManager,
                Attendance = dto.Attendance,
                Players = dto.Players.Select(p => new StoredPlayer
                {
                    Name = p.Name,
                    Goals = p.Goals,
                    Assists = p.Assists,
                    // The whistle has no ratings (0) — the report brings them.
                    Rating = p.Rating > 0 ? p.Rating : null,
                    FmId = p.FmId,
                    Position = p.Position,
                    Started = p.Started,
                    Minutes = p.MinutesPlayed,
                    SubOn = p.SubOnMinute,
                    SubOff = p.SubOffMinute,
                    Yellow = p.YellowCards,
                    Red = p.RedCards,
                }).ToList(),
                Goals = goals,
                TheirGoals = theirs,
                TheirScorers = theirs.Select(g => g.Scorer).Where(n => !string.IsNullOrWhiteSpace(n)).ToList(),
                Source = "fm",
                RecordedAt = DateTime.UtcNow.ToString("o"),
                Reads = new List<string> { "whistle" },
                // The recorder plays a match of more than two periods as 120' (MatchParser).
                ExtraTime = Decided.FromMinutes(dto.Players.Select(p => p.MinutesPlayed)) ? true : null,
            };
        }

        /// <summary>Which side of the report is the club you manage; null when neither (another clubs' match).</summary>
        public static string? OurSide(MatchReport r, string club)
        {
            if (string.IsNullOrWhiteSpace(club)) return null;
            var home = r.HomeTeam != null && ClubKey.Same(r.HomeTeam, club);
            var away = r.AwayTeam != null && ClubKey.Same(r.AwayTeam, club);
            return home == away ? null : home ? "home" : "away";
        }

        /// <summary>
        /// The stored match a report is about: same opponent and score, and the same date —
        /// or, for a match stored without a date, the only one with that opponent and score.
        /// </summary>
        public static StoredMatch? FindForReport(IEnumerable<StoredMatch> matches, MatchReport r, string side)
        {
            var opponent = side == "home" ? r.AwayTeam : r.HomeTeam;
            var gf = r.Goals(side);
            var ga = r.Goals(side == "home" ? "away" : "home");
            if (opponent == null || gf == null || ga == null) return null;
            var same = matches.Where(m => m.GoalsFor == gf && m.GoalsAgainst == ga && ClubKey.Same(m.Opponent, opponent)).ToList();
            if (r.Date != null)
            {
                var dated = same.FirstOrDefault(m => m.Date != null && m.Date.StartsWith(r.Date, StringComparison.Ordinal));
                if (dated != null) return dated;
            }
            var undated = same.Where(m => string.IsNullOrEmpty(m.Date)).ToList();
            if (undated.Count == 1) return undated[0];
            // 0.24.6: one club, two spellings — the whistle names FM's full name ("Sport Club
            // Ikhud Qalansawe"), the report the short one ("Ikhud Qalansawe"). Same day, same
            // score and one name inside the other is the same match (a club plays once a day).
            if (r.Date == null) return null;
            var loose = matches.Where(m => m.GoalsFor == gf && m.GoalsAgainst == ga && m.Date != null
                && m.Date.StartsWith(r.Date, StringComparison.Ordinal) && LooselySameClub(m.Opponent, opponent)).ToList();
            return loose.Count == 1 ? loose[0] : null;
        }

        /// <summary>
        /// "Ikhud Qalansawe" / "Sport Club Ikhud Qalansawe": every word of the shorter name is in
        /// the longer (two words at least, or one of 6+ letters). The app's sameClubLoosely.
        /// </summary>
        public static bool LooselySameClub(string? a, string? b)
        {
            var x = ClubKey.Of(a).Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var y = ClubKey.Of(b).Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var (shortW, longW) = x.Length <= y.Length ? (x, y) : (y, x);
            if (shortW.Length == 0 || (shortW.Length == 1 && shortW[0].Length < 6)) return false;
            return shortW.All(w => longW.Contains(w));
        }

        /// <summary>
        /// Before 0.24.6 a report naming the opponent shorter than the whistle did made a second
        /// copy of the match ("added from its report"), and the screens after it filled that one.
        /// Each such copy (source "report") is folded into the recorded match of the same save,
        /// day and score whose opponent it names loosely, and taken out. How many were folded.
        /// </summary>
        public static int FoldReportTwins(History h)
        {
            var folded = 0;
            foreach (var twin in h.Matches.Where(m => m.Source == "report" && m.Date != null).ToList())
            {
                var keep = h.Matches.Where(m => m != twin && m.Source != "report" && m.SaveKey == twin.SaveKey
                    && m.Date != null && m.Date.StartsWith(twin.Date!.Substring(0, Math.Min(10, twin.Date!.Length)), StringComparison.Ordinal)
                    && m.GoalsFor == twin.GoalsFor && m.GoalsAgainst == twin.GoalsAgainst
                    && LooselySameClub(m.Opponent, twin.Opponent)).ToList();
                if (keep.Count != 1) continue;
                FillFrom(keep[0], twin);
                foreach (var read in twin.Reads ?? new List<string>())
                    if (!(keep[0].Reads ??= new List<string>()).Contains(read)) keep[0].Reads!.Add(read);
                h.Matches.Remove(twin);
                folded++;
            }
            return folded;
        }

        /// <summary>
        /// A match the history doesn't have, from its report alone — only when the report's
        /// Match Events tile accounts for the whole score (ReportParser.Goals), so a partial
        /// read never makes a match.
        /// </summary>
        public static StoredMatch? FromReport(MatchReport r, string side, string club)
        {
            if (ReportParser.Goals(r, side) == null || r.Date == null) return null;
            var opponent = (side == "home" ? r.AwayTeam : r.HomeTeam) ?? "";
            if (opponent.Length == 0) return null;
            var m = new StoredMatch
            {
                Id = $"report-{r.Date}-{ClubKey.Of(opponent).Replace(' ', '-')}-{r.Goals(side)}-{r.Goals(side == "home" ? "away" : "home")}",
                Club = club,
                Opponent = opponent,
                Date = r.Date,
                Season = Store.SeasonOf(r.Date),
                Venue = side,
                GoalsFor = r.Goals(side) ?? 0,
                GoalsAgainst = r.Goals(side == "home" ? "away" : "home") ?? 0,
                Source = "report",
                RecordedAt = DateTime.UtcNow.ToString("o"),
            };
            ApplyReport(m, r, side);
            return m;
        }

        private static bool Empty<T>(List<T>? l) => l == null || l.Count == 0;

        private static void Read(StoredMatch m, string what)
        {
            m.Reads ??= new List<string>();
            if (!m.Reads.Contains(what)) m.Reads.Add(what);
        }

        /// <summary>The report's ratings, stats, goals and the rest folded into a stored match; how many values it added.</summary>
        public static int ApplyReport(StoredMatch m, MatchReport r, string side)
        {
            var added = 0;
            var x = ReportParser.ToMatch(r, side);
            void Fill<T>(Func<T?> get, Action<T> set, T? value) where T : class
            {
                if (value == null || (value is string s && s.Length == 0)) return;
                var cur = get();
                if (cur != null && !(cur is string cs && cs.Length == 0)) return;
                set(value);
                added++;
            }
            Fill(() => m.Competition, v => m.Competition = v, Competitions.NormalizeOrNull(x.Competition, x.MatchDate ?? m.Date));
            Fill(() => m.Stadium, v => m.Stadium = v, x.Stadium);
            // A manager taken from the other meetings gives way to the one this report names.
            if (m.ManagerInferred == true && !string.IsNullOrEmpty(x.OpponentManager)) { m.OpponentManager = null; m.ManagerInferred = null; }
            Fill(() => m.OpponentManager, v => m.OpponentManager = v, x.OpponentManager);
            Fill(() => m.Weather, v => m.Weather = v, x.Info.Weather);
            Fill(() => m.Potm, v => m.Potm = v, x.Info.Potm);
            if (m.PotmRating == null && x.Info.PotmRating != null) { m.PotmRating = x.Info.PotmRating; added++; }
            if (m.Date == null && x.MatchDate != null) { m.Date = x.MatchDate; m.Season ??= Store.SeasonOf(x.MatchDate); added++; }
            if (m.PensFor == null && m.PensAgainst == null && x.PensFor != null && x.PensAgainst != null)
            {
                m.PensFor = x.PensFor; m.PensAgainst = x.PensAgainst; added++;
            }

            // Both teams' stats — the Full-Time Report has the basics, its Advanced Stats tab the rest.
            m.TeamStats ??= new TeamStatLines();
            added += FillStats(m.TeamStats.Us, x.TeamStats.Us);
            added += FillStats(m.TeamStats.Them, x.TeamStats.Them);

            if (Empty(m.TheirPlayers) && x.OppositionPlayers.Count > 0)
            {
                m.TheirPlayers = x.OppositionPlayers.Select(p => new StoredTheirPlayer
                {
                    Name = p.Name, FullName = p.FullName, Shirt = p.Shirt, Rating = p.Rating, Goals = p.Goals, Assists = p.Assists, Red = p.Red, Sub = p.Sub,
                }).ToList();
                added += m.TheirPlayers.Count;
            }

            // Our players: matched by FM id, else by name; a played player the match lacks is added.
            foreach (var p in x.Players)
            {
                var s = FindPlayer(m.Players, p.FmId, p.Name, p.FullName);
                if (s == null)
                {
                    if (p.Rating == null && p.Goals == 0 && p.Assists == 0) continue;
                    s = new StoredPlayer { Name = p.Name, Goals = p.Goals, Assists = p.Assists };
                    m.Players.Add(s);
                    added++;
                }
                if (s.FmId == null && p.FmId != null) { s.FmId = p.FmId; added++; }
                if (s.FullName == null && p.FullName != null) { s.FullName = p.FullName; added++; }
                if (!(s.Rating > 0) && p.Rating != null) { s.Rating = p.Rating; added++; }
                if (s.Minutes == null && p.MinutesPlayed != null)
                {
                    s.Minutes = p.MinutesPlayed;
                    s.Started ??= p.Started;
                    s.SubOn ??= p.SubOnMinute;
                    s.SubOff ??= p.SubOffMinute;
                    added++;
                }
                if (s.Yellow == null && p.YellowCards != null) { s.Yellow = p.YellowCards; added++; }
                if (s.Red == null && p.RedCards != null) { s.Red = p.RedCards; added++; }
                if (s.YellowMinute == null && p.YellowCardMinute != null) { s.YellowMinute = p.YellowCardMinute; added++; }
                if (s.RedMinute == null && p.RedCardMinute != null) { s.RedMinute = p.RedCardMinute; added++; }
                if (p.FmStats != null)
                {
                    s.Stats ??= new Dictionary<string, double>();
                    added += FillStats(s.Stats, p.FmStats);
                }
            }

            // Goals only from a tile that accounts for the whole score.
            if (x.GoalEvents != null && x.GoalEvents.Count == m.GoalsFor)
            {
                if (Empty(m.Goals))
                {
                    m.Goals = x.GoalEvents.Select(g => new StoredGoal
                    {
                        Scorer = g.PlayerName, Assist = g.AssistPlayerName, Minute = g.Minute, OwnGoal = g.IsOwnGoal, Penalty = g.IsPenalty,
                    }).ToList();
                    added += m.Goals.Count;
                }
                else
                {
                    // A missing assister on a goal the match has (same minute and scorer).
                    foreach (var g in m.Goals!.Where(g => g.Assist == null && !g.OwnGoal && !g.Missed))
                    {
                        var e = x.GoalEvents.FirstOrDefault(e => e.Minute == g.Minute && NormName(e.PlayerName) == NormName(g.Scorer) && e.AssistPlayerName != null);
                        if (e != null) { g.Assist = e.AssistPlayerName; added++; }
                    }
                }
            }
            if (Empty(m.TheirGoals) && x.OppositionGoalEvents != null && x.OppositionGoalEvents.Count > 0)
            {
                m.TheirGoals = x.OppositionGoalEvents.Select(g => new StoredTheirGoal { Scorer = g.ScorerName, Minute = g.Minute, Penalty = g.IsPenalty }).ToList();
                added += m.TheirGoals.Count;
                if (m.TheirScorers.Count == 0) m.TheirScorers = m.TheirGoals.Select(g => g.Scorer).ToList();
            }
            if (added > 0) Read(m, "report");
            return added;
        }

        private static int FillStats(Dictionary<string, double> into, Dictionary<string, double> from)
        {
            var n = 0;
            foreach (var (k, v) in from)
                if (!into.ContainsKey(k)) { into[k] = v; n++; }
            return n;
        }

        /// <summary>A stored player by FM id, else by name (accents / case / an initial ignored), else by full name.</summary>
        public static StoredPlayer? FindPlayer(List<StoredPlayer> players, int? fmId, string name, string? fullName)
        {
            if (fmId != null)
            {
                var byId = players.FirstOrDefault(p => p.FmId == fmId);
                if (byId != null) return byId;
            }
            var keys = new HashSet<string>(new[] { NormName(name), NormName(AppName(name)), NormName(fullName) }.Where(k => k.Length > 0));
            bool Free(StoredPlayer p) => p.FmId == null || fmId == null || p.FmId == fmId;
            var hit = players.FirstOrDefault(p => Free(p)
                && (keys.Contains(NormName(p.Name)) || keys.Contains(NormName(AppName(p.Name))) || (p.FullName != null && keys.Contains(NormName(p.FullName)))));
            if (hit != null) return hit;
            // FM27's Player Stats names him as the squad does ("Sagiv Jehezkel"); a match made from a
            // report stores the report's surname ("Jehezkel") — taken only when one player has it.
            var surname = NormName(AppName(InitialSurname(name) ?? ""));
            if (surname.Length == 0 || surname == NormName(name)) return null;
            var same = players.Where(p => Free(p) && NormName(AppName(p.Name)) == surname).Take(2).ToList();
            return same.Count == 1 ? same[0] : null;
        }

        /// <summary>A stored match completed from another copy of it (an app import) — fill-only; how many values it added.</summary>
        public static int FillFrom(StoredMatch m, StoredMatch from)
        {
            var added = 0;
            T? Pick<T>(T? cur, T? other) where T : class { if (cur == null && other != null) { added++; return other; } return cur; }
            T? PickV<T>(T? cur, T? other) where T : struct { if (cur == null && other != null) { added++; return other; } return cur; }
            m.Competition = Pick(m.Competition, from.Competition);
            m.Date = Pick(m.Date, from.Date);
            m.Season = Pick(m.Season, from.Season);
            m.Stadium = Pick(m.Stadium, from.Stadium);
            if (m.ManagerInferred == true && !string.IsNullOrEmpty(from.OpponentManager) && from.ManagerInferred != true) { m.OpponentManager = null; m.ManagerInferred = null; }
            m.OpponentManager = Pick(m.OpponentManager, from.OpponentManager);
            m.Weather = Pick(m.Weather, from.Weather);
            m.Potm = Pick(m.Potm, from.Potm);
            m.CompetitionId = PickV(m.CompetitionId, from.CompetitionId);
            m.Attendance = PickV(m.Attendance, from.Attendance);
            m.PotmRating = PickV(m.PotmRating, from.PotmRating);
            m.ExtraTime = PickV(m.ExtraTime, from.ExtraTime);
            if (m.PensFor == null && m.PensAgainst == null && from.PensFor != null && from.PensAgainst != null)
            {
                m.PensFor = from.PensFor; m.PensAgainst = from.PensAgainst; added++;
            }
            if (from.TeamStats != null)
            {
                m.TeamStats ??= new TeamStatLines();
                added += FillStats(m.TeamStats.Us, from.TeamStats.Us) + FillStats(m.TeamStats.Them, from.TeamStats.Them);
            }
            if (Empty(m.Goals) && !Empty(from.Goals)) { m.Goals = from.Goals; added += from.Goals!.Count; }
            if (Empty(m.TheirGoals) && !Empty(from.TheirGoals)) { m.TheirGoals = from.TheirGoals; added += from.TheirGoals!.Count; }
            if (m.TheirScorers.Count == 0 && from.TheirScorers.Count > 0) { m.TheirScorers = from.TheirScorers; added++; }
            if (Empty(m.TheirPlayers) && !Empty(from.TheirPlayers)) { m.TheirPlayers = from.TheirPlayers; added += from.TheirPlayers!.Count; }
            foreach (var p in from.Players)
            {
                var s = FindPlayer(m.Players, p.FmId, p.Name, p.FullName);
                if (s == null) { m.Players.Add(p); added++; continue; }
                if (!(s.Rating > 0) && p.Rating > 0) { s.Rating = p.Rating; added++; }
                s.FmId = PickV(s.FmId, p.FmId);
                s.FullName = Pick(s.FullName, p.FullName);
                s.Position = Pick(s.Position, p.Position);
                s.Started = PickV(s.Started, p.Started);
                s.Minutes = PickV(s.Minutes, p.Minutes);
                s.SubOn = PickV(s.SubOn, p.SubOn);
                s.SubOff = PickV(s.SubOff, p.SubOff);
                s.Yellow = PickV(s.Yellow, p.Yellow);
                s.Red = PickV(s.Red, p.Red);
                s.YellowMinute = PickV(s.YellowMinute, p.YellowMinute);
                s.RedMinute = PickV(s.RedMinute, p.RedMinute);
                if (p.Stats != null) { s.Stats ??= new Dictionary<string, double>(); added += FillStats(s.Stats, p.Stats); }
            }
            return added;
        }

        /// <summary>Every player row of these matches, for PlayerStatsParser.PickMatch.</summary>
        public static IEnumerable<StatsMatchRow> StatsRows(IEnumerable<StoredMatch> matches) =>
            matches.SelectMany(m => m.Players.Select(p => new StatsMatchRow
            {
                MatchId = m.Id, FmId = p.FmId, Name = p.Name, Rating = p.Rating, Goals = p.Goals, Assists = p.Assists,
            }));

        /// <summary>FM27's Player Stats screen folded into its match: numbers, missing ratings, minutes, FM ids, card minutes.</summary>
        public static int ApplyPlayerStats(StoredMatch m, PlayerStatsScreen screen)
        {
            var added = 0;
            var minutes = PlayerStatsParser.PlayerMinutes(screen);
            foreach (var p in screen.Players)
            {
                var s = FindPlayer(m.Players, p.FmId, p.Name, p.FullName);
                if (s == null) continue;
                if (s.FmId == null) { s.FmId = p.FmId; added++; }
                if (s.FullName == null && p.FullName != null) { s.FullName = p.FullName; added++; }
                s.Stats ??= new Dictionary<string, double>();
                added += FillStats(s.Stats, p.Stats);
                if (!(s.Rating > 0) && p.Rating != null) { s.Rating = p.Rating; added++; }
                // A report row can count a scorer short (the user's Mordechai: 2 goals in the
                // match's goal list, 1 on his row). When the screen agrees with the goal list,
                // the row is put right — two sources against one.
                if (m.Goals is { Count: > 0 } goals)
                {
                    bool His(string? who) => who != null && NormName(AppName(who)) == NormName(AppName(s.Name));
                    var scored = goals.Count(g => !g.Missed && !g.OwnGoal && His(g.Scorer));
                    var set = goals.Count(g => !g.Missed && His(g.Assist));
                    if (s.Goals != p.Goals && scored == p.Goals) { s.Goals = p.Goals; added++; }
                    if (s.Assists != p.Assists && set == p.Assists) { s.Assists = p.Assists; added++; }
                }
                if (s.Minutes == null && minutes.TryGetValue(p.FmId, out var mins) && mins.MinutesPlayed != null)
                {
                    s.Minutes = mins.MinutesPlayed;
                    s.Started ??= mins.Started;
                    s.SubOn ??= mins.SubOnMinute;
                    s.SubOff ??= mins.SubOffMinute;
                    added++;
                }
                // The Time column: 4 sent off, 3 booked (shown only when he wasn't also substituted).
                if (p.MatchTime != null && p.Incident == 4 && s.RedMinute == null) { s.RedMinute = p.MatchTime; added++; }
                if (p.MatchTime != null && p.Incident == 3 && s.Yellow > 0 && s.YellowMinute == null) { s.YellowMinute = p.MatchTime; added++; }
            }
            if (added > 0) Read(m, "player_stats");
            return added;
        }
    }
}
