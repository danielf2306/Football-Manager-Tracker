using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using FMMatchData.Core;
using FMMatchData.Core.Screens;
using FMTrackerBridge;
using HarmonyLib;

namespace FMMatchData
{
    /// <summary>
    /// Reads FM's screens into the local history — what FMTrackerBridge sends to the app,
    /// done here on the PC (Core/Screens, a tested port of the app's src/pluginScreens.ts):
    ///
    ///  • After each match: the match recorded at the final whistle waits until its
    ///    Full-Time Report is on screen (that's when FM loads ratings and team stats), then
    ///    the report completes it — ratings, both teams' stats, player numbers, the
    ///    opponent's manager, stadium, weather, player of the match. Fill-only.
    ///  • By itself (0.4.0, [Screens] AutoRead): whatever FM shows is read 0.3 s after the
    ///    screen changes (and again at 0.8, 2 and 5 s), else every 20 s or so, never during a
    ///    match (Core.AutoReadSchedule) — the same screens as the key below, saved silently
    ///    unless something new came in; a table or a cup round once two reads agree.
    ///  • The key (INS by default — the same as FMTrackerBridge, so one press feeds both) — a fallback:
    ///    a Full-Time Report (also an old match's — it completes it, or adds it when the
    ///    history doesn't have it and the report's goals add up), its Advanced Stats tab,
    ///    FM27's Player Stats screen (numbers, minutes, missing ratings), a league table
    ///    (also a UEFA league phase or a cup's groups) and a knockout round (UEFA, or a
    ///    domestic cup from its 32-team round — merged into the competition's tree),
    ///    the squad (Squad → First Team, your club only: shirt numbers, positions, FM ids,
    ///    who joined / left) and a season's Transfer History (0.5.0, Core.Squads);
    ///    and on most screens the schedule tile — the next matches (0.6.0, Core.Fixtures).
    ///
    /// Everything runs on the game's thread inside SI.Bindable.Bindings.Update; the key is
    /// polled on a background thread.
    /// </summary>
    internal static class ScreenWatcher
    {
        private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(30);
        private static readonly TimeSpan CheckEvery = TimeSpan.FromSeconds(2);
        // FM26: …/MatchResult<n>/0/Fixture/Result; FM27: the report card's own ./<id>/Fixture/Result.
        // FM 27.2.1: under the card's variables, ./<id>/2/SpeakToVariables7/BindingVariables5/8/Fixture/Result.
        private static readonly Regex ReportResult = new(@"(/MatchResult\d+/0|^\./[0-9a-f]{32}[0-9A-F]+(?:/[0-9A-F]+/SpeakToVariables\d+/BindingVariables\d+/[0-9A-F]+)?)/Fixture/Result = \D{0,12}?(\d+)\s*[-–]\s*(\d+)(?!\d)", RegexOptions.Compiled);

        private sealed class Pending
        {
            public string MatchId = "";
            public int HomeGoals, AwayGoals;
            public bool Seen;
            public DateTime Since;
        }

        internal static bool AfterMatch = true;
        /// <summary>Read every screen by itself (Core.AutoReadSchedule) — the key is then only a fallback.</summary>
        internal static bool Auto = true;
        internal static AutoReadSchedule Schedule = new(TimeSpan.FromSeconds(20));
        private static bool _walkLogged;
        private static Pending? _pending;
        private static volatile bool _keyRequested;
        private static readonly Dictionary<IntPtr, DateTime> NextCheck = new();
        private static bool _failedLogged;

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        public static void Install(Harmony harmony, int key)
        {
            var update = Refl.Method("SI.Bindable.Bindings:Update");
            if (update == null)
            {
                Plugin.Log.LogWarning("Screens: SI.Bindable.Bindings.Update not found — matches are stored without ratings, and the key does nothing");
                return;
            }
            harmony.Patch(update, postfix: new HarmonyMethod(typeof(ScreenWatcher).GetMethod(nameof(OnUpdate), BindingFlags.Static | BindingFlags.NonPublic)));
            if (key > 0)
            {
                new Thread(() =>
                {
                    var was = false;
                    // FMTrackerBridge polls the same key. A remote-desktop tap is seen only through
                    // "pressed since the last call", which the FIRST caller clears — so one press
                    // reached one plugin. Whoever sees the press says so here, for the other one.
                    var shared = $"FMPlugins.KeyPress.{key}";
                    long seen = AppDomain.CurrentDomain.GetData(shared) is long s0 ? s0 : 0, mine = 0;
                    GetAsyncKeyState(key); // clears a stale "pressed since last call" bit
                    while (true)
                    {
                        var s = GetAsyncKeyState(key);
                        var down = (s & 0x8000) != 0;
                        // A remote-desktop tap goes down and up within one poll; the low bit still sees it.
                        var local = (down && !was) || (!down && (s & 1) != 0);
                        var now = Environment.TickCount64;
                        var told = AppDomain.CurrentDomain.GetData(shared) is long t ? t : 0;
                        var remote = told != seen;
                        seen = told;
                        if ((local || remote) && now - mine > 500)
                        {
                            mine = now;
                            if (local && !remote) { seen = now; AppDomain.CurrentDomain.SetData(shared, now); }
                            _keyRequested = true;
                        }
                        was = down;
                        Thread.Sleep(50);
                    }
                }) { IsBackground = true, Name = "FMMatchData screen key" }.Start();
            }
            Plugin.Log.LogInfo($"Screens armed ({(Auto ? $"every screen read by itself — on each screen change and every {Schedule.Interval.TotalSeconds:0} s" : "reports after each match")}{(key > 0 ? $"; key 0x{key:X2} reads the screen on show" : "")})");
        }

        /// <summary>From the recorder at the final whistle: wait for this match's report.</summary>
        public static void MatchRecorded(string matchId, int homeGoals, int awayGoals)
        {
            if (!AfterMatch) return;
            _pending = new Pending { MatchId = matchId, HomeGoals = homeGoals, AwayGoals = awayGoals, Since = DateTime.UtcNow };
            Plugin.Log.LogInfo("The match is recorded — its report is read as soon as FM shows it");
        }

        private static void OnUpdate(object __instance)
        {
            Toasts.Tick();
            if (_keyRequested)
            {
                _keyRequested = false;
                Safe(() => Read(__instance, "key"), "reading the screen");
                return;
            }
            // A list being read whole (ListSweep) has the screen to itself until it is done.
            if (ListSweep.Active)
            {
                if (ListSweep.ActiveOn(TreeKey(__instance))) ListSweep.Tick(__instance, Keep);
                else ListSweep.ExpireIfStale();
                return;
            }
            if (ScreenClicks.Active)
            {
                if (ScreenClicks.ActiveOn(TreeKey(__instance))) ScreenClicks.Tick(__instance, Keep);
                else ScreenClicks.ExpireIfStale();
                return;
            }
            // After the whistle: this match's report is read as soon as FM shows it, and again whenever
            // it shows more — also on the post-match screens, which still count as "the match" for
            // AutoRead. 0.20.3: it used to wait for the players' rated table, which FM27 shows only in
            // another view of the report, so nothing was read by itself (not even the team stats in
            // front of it) and every other screen went unread for half an hour.
            var p = _pending;
            if (p != null)
            {
                var now = DateTime.UtcNow;
                if (now - p.Since > Timeout) _pending = null;
                else
                {
                    var ptr = Refl.Get(__instance, "Pointer") is IntPtr x ? x : IntPtr.Zero;
                    if (!NextCheck.TryGetValue(ptr, out var next) || now >= next)
                    {
                        NextCheck[ptr] = now + CheckEvery;
                        Safe(() =>
                        {
                            var lines = BindPath.Collect(__instance, Keep);
                            if (!IsReportFor(lines, p) || !Schedule.Changed(ptr.ToInt64(), lines)) return;
                            if (!p.Seen) { p.Seen = true; Plugin.Log.LogInfo("The match's report is on screen — reading what it shows (and again as it shows more)"); }
                            Read(__instance, "auto", lines);
                        }, "watching for the report");
                    }
                }
            }
            AutoRead(__instance);
        }

        /// <summary>
        /// Reads whatever FM shows, by itself: soon after the screen changes and every so often
        /// (Core.AutoReadSchedule), never during a match. Silent unless it saved something new.
        /// </summary>
        private static void AutoRead(object tree)
        {
            if (!Auto || HeadToHead.MatchRunning) return;
            var now = DateTime.UtcNow;
            if (Schedule.TabCheckDue(now))
            {
                Safe(() =>
                {
                    var tab = BindPath.ValueAt(tree, "gameworldsubtabsandbookmarks/PrimaryTabString");
                    if (Schedule.SeeTab(tab, now)) Plugin.Log.LogDebug($"Screens: screen changed to \"{tab}\"");
                }, "watching the screen");
            }
            var key = Refl.Get(tree, "Pointer") is IntPtr ptr ? ptr.ToInt64() : 0;
            // A report opened from a list, or its Player Stats tab, doesn't move the tab title —
            // the tree's own shape does, and reads this tree at once instead of on the next interval.
            if (Schedule.ShapeCheckDue(key, now))
                Safe(() => { if (Schedule.SeeShape(key, BindPath.Shape(tree), now)) Plugin.Log.LogDebug("Screens: a screen's content changed — reading it"); }, "watching a screen's shape");
            if (!Schedule.Due(key, now)) return;
            Safe(() =>
            {
                var watch = System.Diagnostics.Stopwatch.StartNew();
                var lines = BindPath.Collect(tree, Keep);
                watch.Stop();
                Schedule.Read(key, now, watch.Elapsed);
                if (!_walkLogged)
                {
                    _walkLogged = true;
                    Plugin.Log.LogInfo($"Screens: reading by itself — a screen read takes {watch.ElapsedMilliseconds} ms; next every {Schedule.Interval.TotalSeconds:0} s and whenever the screen changes");
                }
                if (lines.Count == 0 || !Schedule.Changed(key, lines)) return;
                // A table or a cup round seen for the first time waits for the next read to agree;
                // forgetting this read makes the next one (even with the same lines) count.
                if (Read(tree, "auto", lines)) Schedule.Forget(key);
            }, "reading the screen by itself");
        }

        /// <summary>The lines read from a screen: the app's filter plus the player profile / Medical Centre lines (ProfileParser).</summary>
        private static bool Keep(string path) => Bindings.LineFilter.IsMatch(path) || ProfileParser.ExtraFilter.IsMatch(path) || ClubPageParser.Filter.IsMatch(path);

        private static void Safe(Action a, string what)
        {
            try { a(); }
            catch (Exception e)
            {
                if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogError($"Screens: {what} failed (game unaffected): " + (e.InnerException ?? e)); }
            }
        }

        /// <summary>The report of the waiting match (its score is on this tree) — whatever part of it FM shows.</summary>
        private static bool IsReportFor(List<string> lines, Pending p)
        {
            return lines.Any(l =>
            {
                var m = ReportResult.Match(l);
                return m.Success && int.Parse(m.Groups[2].Value) == p.HomeGoals && int.Parse(m.Groups[3].Value) == p.AwayGoals;
            });
        }

        /// <summary>Reads the screen and stores what it shows; true when a table or a cup round waits for a second read to agree.</summary>
        private static readonly Regex TeamLink = new(@"/Team/(LeagueTableName|Name)$", RegexOptions.Compiled);

        /// <summary>The match report (or FM27's Player Stats screen) in these lines, stored fill-only; null when the screen is neither.</summary>
        internal static (ScreenResult Result, string Id)? ReadMatch(List<BindingLine> lines, string club, string? today)
        {
            var report = ReportParser.Parse(lines);
            var hasReport = report != null && (report.Players.Count > 0 || report.HomeGoals != null);
            // FM 27.2.1 keeps the report's card (score and all) bound under its Player Stats
            // screen: that screen is read beside the report, not lost to it (the app's parseScreen).
            var stats = !hasReport || !report!.Players.Any(p => p.Stats.Count > 0) ? PlayerStatsParser.Parse(lines) : null;
            var statsId = stats == null ? "" : $"stats|{today}|{string.Join(",", stats.Players.Take(4).Select(p => p.Name))}";
            // 0.34.10: a friendly's report (and its Player Stats) is left alone — nothing stored.
            if (hasReport && Core.Competitions.IsFriendly(report!.Competition))
                return (new ScreenResult { Log = $"a friendly ({report.HomeTeam} {report.HomeGoals}-{report.AwayGoals} {report.AwayTeam}) — friendlies are left out", Toast = "A friendly — not kept", Detail = "Only competitive matches are recorded", Tone = "muted" }, "friendly|" + report.Date);
            if (hasReport)
            {
                var r = Data.ApplyReport(report!, club, today);
                var id = $"report|{report!.HomeTeam}|{report.AwayTeam}|{report.Date}|{report.HomeGoals}-{report.AwayGoals}";
                if (stats == null) return (r, id);
                var s = Data.ApplyPlayerStats(stats, club, today);
                return (new ScreenResult
                {
                    Log = r.Log + "; " + s.Log,
                    Toast = s.Toast ?? r.Toast,
                    Detail = s.Toast != null ? s.Detail : r.Detail,
                    Tone = s.Toast != null ? s.Tone : r.Tone,
                }, id + "|" + statsId);
            }
            if (stats != null)
                return (Data.ApplyPlayerStats(stats, club, today), statsId);
            return null;
        }

        private static string? _friendlyLogged, _notUpLogged;

        private static long TreeKey(object tree) => Refl.Get(tree, "Pointer") is IntPtr ptr ? ptr.ToInt64() : 0;

        /// <summary>How many reads have stored something new (Show) — AppHandoff passes those screens on.</summary>
        private static int _savedNew;

        private static bool Read(object tree, string trigger, List<string>? collected = null)
        {
            var waiting = false;
            var savedBefore = _savedNew;
            // The kinds of screen the app reads too (injuries and club pages are FM Match Data's own).
            var kinds = new List<string>();
            var raw = collected ?? BindPath.Collect(tree, Keep);
            var lines = Bindings.Parse(raw);
            var clubRaw = BindPath.ValueAt(tree, "Human/Team/Name");
            if (long.TryParse(BindPath.ValueAt(tree, "Human/Team/UniqueId"), out var clubId) && clubId > 0) Data.CurrentClubId = clubId;
            var club = clubRaw != null ? Bindings.DecodeLink(clubRaw).Display : "";
            if (string.IsNullOrEmpty(club)) club = HeadToHead.LastClub;
            if (string.IsNullOrEmpty(club)) club = Data.KnownClub;
            var today = Bindings.DecodeGameDate(BindPath.ValueAt(tree, "game/CurrentGameDate") ?? BindPath.ValueAt(tree, "game/CurrentGameDay"));
            if (today != null) Data.LastGameDay = today;

            // Every link to a team carries its database row — with the ids FM does name, that finds
            // the other clubs' crests (Core.ClubIdGuess).
            foreach (var l in lines)
                if (TeamLink.IsMatch(l.Path) && Bindings.DecodeLink(l.Value) is { RefIndex: int row } link && link.Display.Length > 0)
                    Data.LearnClubRow(link.Display, row);

            // Crests: a club's own page names it together with its id (any club in the game), and
            // every tree names the next opponent's id — paired with the save's next fixture.
            if (ClubPageParser.Parse(lines) is { } page && Data.LearnClubNamed(page.Club, page.Id))
            {
                Plugin.Log.LogInfo($"Crests: {page.Club} is FM id {page.Id} (its club page)");
                Toasts.Show($"Crest: {page.Club}", "Its crest is now shown in the Tracker", "pos");
            }
            if (long.TryParse(BindPath.ValueAt(tree, "Human/Team/NextMatchOpponent/UniqueId"), out var nextId) && nextId > 0
                && Data.LearnNextOpponent(nextId, club ?? "", today) is { } nextClub)
                Plugin.Log.LogInfo($"Crests: {nextClub} is FM id {nextId} (the next opponent)");

            var found = false;
            // A match report or its Player Stats: stored at once (fill-only), then its lists are
            // scrolled through so the rows FM hadn't loaded — the substitutes — are added too.
            (ScreenResult Result, string Id)? matchRead = null;
            if (HeadToHead.MatchLive)
            {
                // Half-time shows a report with half a match's numbers, and what is stored is never
                // overwritten: a report is read — and scrolled, and clicked through — after the whistle only.
                var report = ReportParser.Parse(lines);
                if (report != null && (report.Players.Count > 0 || report.HomeGoals != null) || PlayerStatsParser.Parse(lines) != null)
                {
                    found = true;
                    if (trigger == "key") Toasts.Show("The match is still being played", "Its report is read after the final whistle", "muted");
                }
            }
            else if ((matchRead = ReadMatch(lines, club ?? "", today)) != null && matchRead.Value.Id.StartsWith("friendly|", StringComparison.Ordinal))
            {
                found = true;
                var friendly = matchRead.Value;
                if (trigger == "key") Show(friendly.Result, trigger);
                else if (_friendlyLogged != friendly.Id) { _friendlyLogged = friendly.Id; Plugin.Log.LogInfo("Screens: " + friendly.Result.Log); }
            }
            else if (matchRead is { } match)
            {
                found = true;
                kinds.Add(match.Id);
                // 0.34.10: after the whistle FM's team talk shows the score before the report itself is
                // up. What it shows is stored (fill-only), but the scroll and the clicks wait for the
                // report's own screen — they used to be spent (once per report) on the team talk, so
                // the report had to be opened a second time.
                var reportUp = trigger == "key" || !match.Id.StartsWith("report|", StringComparison.Ordinal) || ScreenClicks.ReportOnScreen();
                // (and the tree is read again even if its lines don't change when the report opens)
                if (!reportUp) Schedule.Forget(TreeKey(tree));
                if (!reportUp && _notUpLogged != match.Id) { _notUpLogged = match.Id; Plugin.Log.LogInfo("Screens: the match's score is on screen but not its report yet — the report is scrolled and clicked through once it opens"); }
                if (reportUp && ListSweep.Begin(TreeKey(tree), match.Id, trigger, club ?? "", today)) ListSweep.Offer(match.Result);
                else Show(match.Result, trigger);
                // With [Screens] ClickThroughReports: the report's other views, View Stats and the
                // Player Stats tab are clicked through, after the lists were read.
                if (reportUp && match.Id.StartsWith("report|", StringComparison.Ordinal)) ScreenClicks.Request(TreeKey(tree), match.Id, trigger, club ?? "", today);
            }
            // The report screen carries no table; on any other screen a table and a knockout round
            // are read too (the server's parseScreen does the same).
            var tables = TableParser.ParseLeagueTables(lines);
            if (tables.Count > 0)
            {
                // FM's own zones (title, relegation …) belong to the one league table on the screen.
                if (tables.Count(t => !t.IsGroup) == 1) tables.First(t => !t.IsGroup).Zones = LeagueZones.Parse(lines);
                found = true;
                kinds.AddRange(tables.Select(t => $"table:{t.Competition}|{t.Group}"));
                // Read by itself the first read can come before FM filled the table: stored once two reads agree.
                var ready = trigger == "key" ? tables
                    : tables.Where(t => Schedule.Stable($"table:{t.Competition}|{t.Group}", System.Text.Json.JsonSerializer.Serialize(t.Rows))).ToList();
                waiting |= ready.Count < tables.Count;
                if (ready.Count > 0) foreach (var r in Data.ApplyTables(ready, club ?? "", today)) Show(r, trigger);
            }
            if (TableParser.ParseKnockoutRound(lines) is { } round)
            {
                found = true;
                kinds.Add($"ko:{round.Competition}|{round.Stage}");
                // A round's tie count decides which round it is — never stored from a half-filled list.
                if (trigger == "key" || Schedule.Stable($"ko:{round.Competition}|{round.Stage}", System.Text.Json.JsonSerializer.Serialize(round.Ties)))
                    Show(Data.ApplyKnockout(round, club ?? "", today), trigger);
                else waiting = true;
            }
            // The schedule tile rides along on most screens: the next matches. Not a reason to say
            // "saved" on the key unless it changed, and never "nothing to save" because of it.
            if (ScheduleParser.Parse(lines) is { } schedule)
            {
                kinds.Add("schedule");
                if (trigger == "key" || Schedule.Stable("schedule", System.Text.Json.JsonSerializer.Serialize(schedule.Fixtures)))
                {
                    var r = Data.ApplySchedule(schedule, club ?? "", today);
                    if (r.Status == "done") Show(r, trigger);
                }
                else waiting = true;
            }
            // Squad → First Team (the club you manage only) and Transfers → Transfer History.
            // Read by themselves they wait for a second read to agree, so a list FM is still
            // filling never drops players from the squad.
            if (SquadParser.ParseSquad(lines) is { } squad)
            {
                found = true;
                kinds.Add("squad");
                // The rows on screen show their faces: FM's own pictures are kept for players without a file.
                FaceCapture.Capture(squad.Players.Select(p => p.FmId));
                // FM binds only the rows on screen: the list is scrolled through once and stored whole.
                if (ListSweep.Begin(TreeKey(tree), $"squad|{today}", trigger, club ?? "", today)) ListSweep.Offer(squad);
                else if (trigger == "key" || Schedule.Stable("squad", System.Text.Json.JsonSerializer.Serialize(squad.Players)))
                    Show(Data.ApplySquad(squad, club ?? "", today), trigger);
                else waiting = true;
            }
            if (SquadParser.ParseTransferHistory(lines) is { } transfers)
            {
                found = true;
                kinds.Add($"transfers:{transfers.Season}");
                if (ListSweep.Begin(TreeKey(tree), $"transfers|{transfers.Season}|{today}", trigger, club ?? "", today)) ListSweep.Offer(transfers);
                else if (trigger == "key" || Schedule.Stable($"transfers:{transfers.Season}", System.Text.Json.JsonSerializer.Serialize(transfers.Transfers)))
                    Show(Data.ApplyTransfers(transfers, club ?? "", today), trigger);
                else waiting = true;
            }
            // A player's profile (his details) and the Medical Centre (injuries) — 0.12.0. Profiles of
            // other clubs' players are skipped (Data.ApplyProfile), injuries are the club's own lists.
            if (ProfileParser.ParseProfile(lines) is { } profile)
            {
                found = true;
                kinds.Add($"profile:{profile.FmId}");
                // His profile is on screen, so FM has his picture loaded: kept if no file has one.
                FaceCapture.Capture(new[] { profile.FmId }, always: true);
                if (trigger == "key" || Schedule.Stable($"profile:{profile.FmId}", $"{profile.BirthDate}|{profile.Nation}|{profile.Shirt}|{profile.PositionsText}|{profile.Height}"))
                    Show(Data.ApplyProfile(profile, club ?? "", today), trigger);
                else waiting = true;
            }
            var injuries = ProfileParser.ParseInjuries(lines);
            if (injuries.Count > 0)
            {
                found = true;
                if (trigger == "key" || Schedule.Stable("injuries", string.Join("|", injuries.Select(i => $"{i.FmId}:{i.Description}:{i.ReturnDays}"))))
                {
                    Show(Data.ApplyInjuries(injuries, club ?? "", today), trigger);
                    // The app's Injuries screen (0.27.0): the rows go to FMTrackerBridge, INS included.
                    if (!HeadToHead.MatchLive) AppHandoff.PublishInjuries(raw, trigger);
                }
                else waiting = true;
            }
            // 0.25.0: what was read by itself goes on to the app as well (FMTrackerBridge sends it) —
            // when it stored something new, or is the first such screen this session. On the key
            // FMTrackerBridge sends the screen itself; a list still filling (waiting) goes next read.
            if (trigger != "key" && !waiting && !HeadToHead.MatchLive && kinds.Count > 0
                && (_savedNew > savedBefore || AppHandoff.FirstSight(kinds)))
                AppHandoff.Publish(raw, trigger);
            if (!found && trigger == "key")
            {
                Plugin.Log.LogInfo($"Screens (key): nothing to store on this screen ({raw.Count} lines read) — open a match report, its Player Stats, a league table, a knockout round, the squad, the Transfer History, a player's profile or the Medical Centre");
                Toasts.Show("Nothing to save here", "Open a match report, a table, a cup round, the squad or the Transfer History and press the key again", "muted");
            }
            return waiting;
        }

        // Read by itself, a screen says something only when it saved something new; on the key
        // it also says "already saved" / "not saved", so a press always gets an answer.
        internal static void Show(ScreenResult r, string trigger)
        {
            if (r.Tone != "muted") _savedNew++;
            var quiet = trigger != "key" && r.Tone == "muted";
            if (!(quiet && trigger == "auto" && r.Toast == "Already saved")) Plugin.Log.LogInfo($"Screens ({trigger}): {r.Log}");
            if (r.Toast != null && !quiet) Toasts.Show(r.Toast, r.Detail, r.Tone);
            if (r.Toast != null && r.Tone != "muted") Data.NoteActivity(r.Toast, r.Detail, r.Tone, trigger == "key" ? "key" : "auto");
        }

        internal static void Show(StandingsResult r, string trigger)
        {
            if (r.Status == "done") _savedNew++;
            if (trigger == "key" || r.Status == "done") Plugin.Log.LogInfo($"Screens ({trigger}): {r.Log}");
            if (r.Status == "unchanged") { if (trigger == "key") Toasts.Show("Already saved", r.Log, "muted"); return; }
            if (r.Status == "skipped") { if (trigger == "key") Toasts.Show("Not saved", r.Log, "muted"); return; }
            foreach (var (title, body, tone) in r.Toasts)
            {
                Toasts.Show(title, body, tone);
                Data.NoteActivity(title, body, tone, trigger == "key" ? "key" : "auto");
            }
        }
    }

    /// <summary>What a screen read did, for the log and the pop-up.</summary>
    internal sealed class ScreenResult
    {
        public string Log = "";
        public string? Toast;
        public string Detail = "";
        public string Tone = "pos";
    }
}
