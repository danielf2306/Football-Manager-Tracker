using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace FMMatchData.Core.Save
{
    /// <summary>A goal of the match as the save tells it, named.</summary>
    public sealed class SaveMatchGoal
    {
        public bool Ours;
        public string Scorer = "";
        public int? ScorerFmId;
        public string? Assist;
        public int? AssistFmId;
        public int Minute;
        public bool Penalty;
    }

    /// <summary>One of our players in the match as the save tells it.</summary>
    public sealed class SaveMatchPlayer
    {
        public string Name = "";
        public int FmId;
        public int Shirt;
        public bool Started;
        public int Minutes;
        public bool Red;
        /// <summary>When he came on / went off (null = started / finished); the red card's minute.</summary>
        public int? SubOn, SubOff, RedMinute;
    }

    /// <summary>One match of the club, everything the save gave for it.</summary>
    public sealed class SaveMatch
    {
        public string Date = "";
        public string Opponent = "";
        public int OpponentRow;
        public string Venue = "home";
        public int? GoalsFor, GoalsAgainst;
        public bool ExtraTime;
        public int? PensFor, PensAgainst;
        public int? Attendance;
        public string? Competition, Stadium;
        public bool Friendly;
        /// <summary>The other side's manager as FM's reports write him ("R. Levy"), or null (0.38.0).</summary>
        public string? OpponentManager;
        public List<SaveMatchGoal> Goals = new();
        public List<SaveMatchPlayer> Players = new();
        public SaveTeamStatLine? Stats;
        /// <summary>What didn't add up (then nothing of it is trusted).</summary>
        public List<string> Problems = new();
    }

    /// <summary>A read of the save: when, which file, the club's matches, and how long it took.</summary>
    public sealed class SaveReadResult
    {
        public string File = "";
        public DateTime FileTime;
        public DateTime ReadAt;
        public int ClubRow;
        public List<SaveMatch> Matches = new();
        /// <summary>Our league's table worked out from the save (0.35.0), or null.</summary>
        public SaveLeagueTable? League;
        /// <summary>Our players out injured now (0.36.0), or null when the save has no readable injury list.</summary>
        public List<SaveInjury>? Injuries;
        /// <summary>The FM ids of the club's people the save could name — one of them not in Injuries is fit.</summary>
        public HashSet<int> InjuryKnown = new();
        /// <summary>The club's squad list in game_db (0.37.0), or null when it wasn't found.</summary>
        public SaveSquadList? Squad;
        /// <summary>The club's next matches from fix_man (0.37.3), or null; UpcomingNote says why it stopped / is empty.</summary>
        public Screens.Schedule? Upcoming;
        public string UpcomingNote = "";
        /// <summary>Our matchday players' own details (0.38.0): birth date, nations, height.</summary>
        public List<SavePlayerDetail> Details = new();
        /// <summary>Every fixture of the game world this season, with its stage (0.38.0, the cups), and the match frames' heads.</summary>
        public List<SaveFixture> SeasonFixtures = new();
        public List<SaveFrameHead> Heads = new();
        /// <summary>Our league's top scorers this season (0.38.0), or null.</summary>
        public SaveScorersResult? Scorers;
        /// <summary>Every club's FM id by its database row (0.41.0, SaveClubIds), or empty.</summary>
        public Dictionary<int, long> ClubIds = new();
        /// <summary>Every club's name by its database row (0.42.0, SaveClubIds.ScanGameDb), or empty.</summary>
        public Dictionary<int, string> ClubNames = new();
        public string? Error;
        public long Millis;
        public bool Ok => Error == null;
    }

    /// <summary>
    /// Phase A of reading the save (FM Match Data 0.28.0): the club's matches of the season from
    /// fix_man (score, goals), match_stats_cfg (line-up, minutes, names, ground) and game_db (team
    /// numbers) — read only, compared with what the screens stored (SaveCompare). Nothing is written.
    /// </summary>
    public static class SaveReader
    {
        /// <summary>The latest read (Data → From the save) and the save it was read for.</summary>
        public static volatile SaveReadResult? Last;
        public static volatile string? LastSaveKey;
        /// <summary>Saves are read and filled in by themselves after every FM save (0.31.0, [Save] ReadByItself).</summary>
        public static volatile bool Auto;
        /// <summary>What the last read by itself did ("12:04 — 2 completed"), or null.</summary>
        public static volatile string? AutoNote;
        /// <summary>What the last league table from the save came to (0.35.0), or null.</summary>
        public static volatile string? LeagueNote;

        public static SaveReadResult Read(string path, int clubRow, string since, Func<int, string?> clubName, bool teamStats = true, string? today = null)
        {
            var r = new SaveReadResult { File = path, ClubRow = clubRow, ReadAt = DateTime.Now };
            var watch = System.Diagnostics.Stopwatch.StartNew();
            try
            {
                r.FileTime = File.GetLastWriteTime(path);
                using var save = new SaveFile(path);
                if (!save.Has("fix_man")) { r.Error = "no fix_man block — not an FM save, or a format this version doesn't know"; return r; }
                var fixMan = save.Read("fix_man");
                try
                {
                    // 0.41.1: every team of the world database (the ground list holds only the clubs of fixtures
                    // FM has set up); 0.42.0: and every club's name, so no club stays "club #N". Read first —
                    // everything below names clubs.
                    if (teamStats && save.Has("game_db"))
                    {
                        using var g = save.Open("game_db");
                        var table = SaveClubIds.ScanGameDb(g);
                        foreach (var (row, id) in table.Rows)
                        {
                            r.ClubIds[row] = id;
                            var n = table.NameOf(row);
                            if (n != null) r.ClubNames[row] = n;
                        }
                    }
                }
                catch (Exception) { }
                var known = clubName;
                clubName = x => known(x) ?? (r.ClubNames.TryGetValue(x, out var nm) ? nm : null);
                var fixtures = SaveFixtures.Of(fixMan, clubRow).Where(f => string.CompareOrdinal(f.Date, since) >= 0 && f.Played).ToList();
                var cfg = save.Has("match_stats_cfg") ? save.Read("match_stats_cfg") : null;
                var frames = cfg != null ? SaveMatchFrames.Of(cfg, clubRow) : new List<SaveMatchFrame>();
                if (cfg != null) r.League = LeagueOf(cfg, fixMan, clubRow, since, clubName);
                var heads = new List<SaveFrameHead>();
                try
                {
                    if (cfg != null) r.Heads = heads = SaveLeague.Heads(cfg);
                    var until = DateTime.TryParseExact(since, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var s0) ? s0.AddYears(1).ToString("yyyy-MM-dd") : "2100-01-01";
                    try { r.SeasonFixtures = SaveFixtures.Between(fixMan, since, until); } catch (Exception) { }
                    r.Upcoming = SaveSchedule.Upcoming(SaveFixtures.Of(fixMan, clubRow), heads, clubRow, today, clubName, out r.UpcomingNote);
                }
                catch (Exception e) { r.UpcomingNote = "couldn't be read: " + (e.InnerException ?? e).Message; }
                try
                {
                    var league = cfg != null ? SaveLeague.OurLeague(r.Heads, clubRow, since) : null;
                    if (league != null && r.SeasonFixtures.Count > 0) r.Scorers = SaveScorers.Build(r.SeasonFixtures, SaveMatchFrames.OfCompetition(cfg!, league), league);
                }
                catch (Exception) { }
                try
                {
                    if (save.Has(SaveClubIds.Block))
                        foreach (var (row, id) in SaveClubIds.Of(save.Read(SaveClubIds.Block)))
                            if (!r.ClubIds.ContainsKey(row)) r.ClubIds[row] = id;
                }
                catch (Exception) { }
                if (save.Has("injury_manager")) InjuriesOf(r, save.Read("injury_manager"), frames, clubRow, today);
                List<SaveTeamStatLine> stats = new();
                if (teamStats && save.Has("game_db")) { using var s = save.Open("game_db"); stats = SaveTeamStats.Scan(s, clubRow, since); }
                if (teamStats && save.Has("game_db")) r.Squad = SquadOf(save, frames, clubRow);
                r.Details = SaveDetails.Of(frames, clubRow, r.Squad);
                foreach (var f in fixtures)
                {
                    var frame = frames.FirstOrDefault(x => x.Date == f.Date && (x.HomeRow == f.HomeRow || x.AwayRow == f.AwayRow));
                    r.Matches.Add(Build(f, frame, stats, clubRow, clubName));
                }
            }
            catch (Exception e) { r.Error = (e.InnerException ?? e).Message; }
            r.Millis = watch.ElapsedMilliseconds;
            return r;
        }

        /// <summary>Our league's table from every frame of it (0.35.0); a failure is a Problem, never a throw.</summary>
        public static SaveLeagueTable? LeagueOf(byte[] cfg, byte[] fixMan, int clubRow, string since, Func<int, string?> clubName)
        {
            try
            {
                var heads = SaveLeague.Heads(cfg);
                var league = SaveLeague.OurLeague(heads, clubRow, since);
                if (league == null) return new SaveLeagueTable { Problem = "no league match of ours in the save's match frames" };
                var wanted = new HashSet<(int, int, string)>(heads.Where(h => h.Competition == league && !h.Friendly && string.CompareOrdinal(h.Date, since) >= 0)
                    .Select(h => (h.HomeRow, h.AwayRow, h.Date)));
                return SaveLeague.Build(heads, SaveFixtures.Index(fixMan, wanted), league, since, clubName);
            }
            catch (Exception e) { return new SaveLeagueTable { Problem = "couldn't be worked out: " + (e.InnerException ?? e).Message }; }
        }

        /// <summary>The squad list (0.37.0): our players of the season's frames, most appearances first, find it.</summary>
        public static SaveSquadList? SquadOf(SaveFile save, List<SaveMatchFrame> frames, int clubRow)
        {
            try
            {
                var count = new Dictionary<uint, (int FmId, int N)>();
                foreach (var f in frames)
                {
                    var side = f.HomeRow == clubRow ? 0 : 1;
                    foreach (var e in f.Lineup.Where(e => e.Side == side && e.Played))
                        if (f.People.TryGetValue(e.Dref, out var p) && p.FmId > 0)
                            count[e.Dref] = (p.FmId, (count.TryGetValue(e.Dref, out var c) ? c.N : 0) + 1);
                }
                var ours = new Dictionary<uint, int>();
                foreach (var kv in count.OrderByDescending(kv => kv.Value.N)) ours[kv.Key] = kv.Value.FmId;
                using var s = save.Open("game_db");
                return SaveSquad.Scan(s, ours, clubRow, SaveDetails.Births(frames));
            }
            catch { return null; }
        }

        /// <summary>Who of ours is out injured (0.36.0); a failure leaves Injuries null, never throws.</summary>
        public static void InjuriesOf(SaveReadResult r, byte[] block, List<SaveMatchFrame> frames, int clubRow, string? today)
        {
            try
            {
                var now = SaveInjuries.Current(block);
                if (now.Count == 0) return;
                var ours = new Dictionary<uint, (int FmId, string Name)>();
                foreach (var f in frames)
                {
                    var side = f.HomeRow == clubRow ? 0 : 1;
                    foreach (var e in f.Lineup.Where(e => e.Side == side))
                        if (f.People.TryGetValue(e.Dref, out var p) && p.FmId > 0) ours[e.Dref] = (p.FmId, p.Name);
                }
                r.InjuryKnown = new HashSet<int>(ours.Values.Select(v => v.FmId));
                r.Injuries = SaveInjuries.Ours(now, SaveInjuries.Log(block), ours, clubRow, today);
            }
            catch { r.Injuries = null; }
        }

        public static SaveMatch Build(SaveFixture f, SaveMatchFrame? frame, List<SaveTeamStatLine> stats, int clubRow, Func<int, string?> clubName)
        {
            bool home = f.HomeRow == clubRow;
            int ourSide = home ? 0 : 1;
            var m = new SaveMatch
            {
                Date = f.Date, Venue = home ? "home" : "away", OpponentRow = home ? f.AwayRow : f.HomeRow,
                GoalsFor = home ? f.HomeGoals : f.AwayGoals, GoalsAgainst = home ? f.AwayGoals : f.HomeGoals,
                ExtraTime = f.ExtraTime, PensFor = home ? f.HomePens : f.AwayPens, PensAgainst = home ? f.AwayPens : f.HomePens,
                Attendance = f.Attendance, Competition = frame?.Competition, Stadium = frame?.Stadium, Friendly = frame?.Friendly ?? false,
            };
            m.Opponent = clubName(m.OpponentRow) ?? $"club #{m.OpponentRow}";
            SavePerson? P(uint d) => frame != null && frame.People.TryGetValue(d, out var p) ? p : null;
            foreach (var g in f.Goals.Where(g => g.Counts))
            {
                var s = P(g.Scorer);
                var a2 = g.Assist is uint ad ? P(ad) : null;
                m.Goals.Add(new SaveMatchGoal
                {
                    Ours = g.Side == ourSide, Scorer = s?.Name ?? $"#{g.Scorer}", ScorerFmId = s?.FmId,
                    Assist = g.Assist is uint a ? a2?.Name ?? $"#{a}" : null, AssistFmId = a2?.FmId, Minute = g.Minute, Penalty = g.Kind == 2,
                });
            }
            int ours = m.Goals.Count(g => g.Ours), theirs = m.Goals.Count(g => !g.Ours);
            if (m.GoalsFor != ours || m.GoalsAgainst != theirs) m.Problems.Add($"goals {ours}-{theirs} don't add up to the score {m.GoalsFor}-{m.GoalsAgainst}");
            if (m.Goals.Any(g => g.Scorer.StartsWith("#", StringComparison.Ordinal) && g.Ours)) m.Problems.Add("a scorer of ours isn't named in the match");
            if (frame != null)
            {
                var full = f.ExtraTime ? 120 : 90;
                foreach (var e in frame.Lineup.Where(e => e.Side == ourSide && e.Played))
                {
                    var p = P(e.Dref);
                    m.Players.Add(new SaveMatchPlayer { Name = p?.Name ?? $"#{e.Dref}", FmId = p?.FmId ?? 0, Shirt = e.Shirt, Started = e.Started, Minutes = e.Minutes(full), Red = e.Red != 0,
                        SubOn = e.Started || e.On == 0 ? null : e.On, SubOff = e.Red == 0 && e.Off != 0 ? e.Off : null, RedMinute = e.Red != 0 ? e.Red : null });
                }
            }
            if ((home ? frame?.AwayManager : frame?.HomeManager) is uint boss && P(boss) is { } b) m.OpponentManager = SaveManagers.Display(b);
            m.Stats = stats.FirstOrDefault(s => s.Date == f.Date && s.OpponentRow == m.OpponentRow);
            return m;
        }

        /// <summary>The newest save of this FM in its games folder (FM writes the one being played).</summary>
        public static string? NewestSave(string gamesFolder)
        {
            if (!Directory.Exists(gamesFolder)) return null;
            return Directory.GetFiles(gamesFolder, "*.fm").OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
        }

        /// <summary>1 July of the season `date` falls in ("2027-04-03" → "2026-07-01").</summary>
        public static string SeasonStart(string date)
        {
            var d = DateTime.ParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            var y = d.Month >= 7 ? d.Year : d.Year - 1;
            return $"{y:0000}-07-01";
        }
    }
}
