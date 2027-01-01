using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using FMMatchData.Core.Screens;

namespace FMMatchData
{
    /// <summary>
    /// What FM Match Data reads by itself reaches the web app too (0.25.0). FM Match Data reads every
    /// screen on its own; FMTrackerBridge sends a screen to the app only after a match or on INS. So
    /// whenever a read by itself stored something new — or showed a kind of screen for the first
    /// time this session (so the app catches up) — its lines, cut down to the app's own filter
    /// (Bindings.LineFilter = SCREEN_LINE_FILTER, exactly what INS would send), are handed to the
    /// Bridge through AppDomain data, and the Bridge sends them as if INS had been pressed.
    /// Nothing is sent from here: without the Bridge the queue just stays short.
    /// The slot's name and shape are shared with FMTrackerBridge/ScreenCapture.cs (TakeHandoffs).
    /// </summary>
    internal static class AppHandoff
    {
        internal const string Slot = "FMPlugins.AppScreens.v1";
        private const int MaxQueued = 20, Remember = 64;
        private static readonly Queue<ulong> Recent = new();
        private static readonly HashSet<ulong> RecentSet = new();
        private static readonly HashSet<string> Seen = new();
        private static bool _failedLogged;

        /// <summary>True for the first read this session of any of these kinds of screen ("schedule", "squad" …).</summary>
        internal static bool FirstSight(IEnumerable<string> kinds)
        {
            var any = false;
            foreach (var k in kinds) any |= Seen.Add(k);
            return any;
        }

        /// <summary>Hands the screen's lines to FMTrackerBridge for the app; the same lines are handed once.</summary>
        internal static void Publish(IEnumerable<string> raw, string why)
        {
            try
            {
                Enqueue(raw.Where(l => PathOf(l) is { } p && Bindings.LineFilter.IsMatch(p)).ToList(), why);
            }
            catch (Exception e) { Failed(e); }
        }

        private static readonly System.Text.RegularExpressions.Regex InjuryRow = new(@"^(.*?/Items/[0-9A-F]+)/", System.Text.RegularExpressions.RegexOptions.Compiled);

        /// <summary>
        /// The Medical Centre's injured rows for the app (0.27.0) — the app's line filter carries no
        /// injury lines (they would widen it to every list's names), so only the rows with an
        /// InjuryDescription go, with their names / FM ids, and the game date. Read by itself or on INS.
        /// </summary>
        internal static void PublishInjuries(IEnumerable<string> raw, string why)
        {
            try
            {
                var list = raw.ToList();
                var rows = new HashSet<string>();
                foreach (var l in list)
                    if (PathOf(l) is { } p && p.EndsWith("/InjuryDescription", StringComparison.Ordinal) && InjuryRow.Match(p) is { Success: true } m)
                        rows.Add(m.Groups[1].Value);
                if (rows.Count == 0) return;
                Enqueue(list.Where(l => PathOf(l) is { } p && (
                    p.EndsWith("game/CurrentGameDate", StringComparison.Ordinal) || p.EndsWith("game/CurrentGameDay", StringComparison.Ordinal)
                    || (ProfileParser.ExtraFilter.IsMatch(p) && InjuryRow.Match(p) is { Success: true } m && rows.Contains(m.Groups[1].Value)))).ToList(), "injuries-" + why);
            }
            catch (Exception e) { Failed(e); }
        }

        private static string? PathOf(string line)
        {
            var eq = line.IndexOf(" = ", StringComparison.Ordinal);
            return eq > 0 ? line.Substring(0, eq) : null;
        }

        private static void Enqueue(List<string> lines, string why)
        {
            if (lines.Count == 0) return;
            var h = Hash(lines);
            if (!RecentSet.Add(h)) return;
            Recent.Enqueue(h);
            while (Recent.Count > Remember) RecentSet.Remove(Recent.Dequeue());
            var q = Queue();
            q.Enqueue(new[] { why }.Concat(lines).ToArray());
            while (q.Count > MaxQueued && q.TryDequeue(out _)) { }
        }

        private static void Failed(Exception e)
        {
            if (!_failedLogged) { _failedLogged = true; Plugin.Log.LogWarning("Handing a screen to FMTrackerBridge failed (game unaffected): " + (e.InnerException ?? e).Message); }
        }

        /// <summary>
        /// Matches read from the save file for the app (0.29.0): FMTrackerBridge (0.13.0+) puts a
        /// ConcurrentQueue&lt;string&gt; in this slot when it loads; each item is one batch for
        /// /api/plugin/matches as JSON — {"eventId", "source": "save", "matches": [...]} — and the Bridge
        /// adds the save's name and sends it. False when no Bridge took them (then they aren't marked sent).
        /// </summary>
        internal const string SaveSlot = "FMPlugins.SaveMatches.v1";

        internal static bool PublishSaveMatches(IReadOnlyList<(string Key, Dictionary<string, object?> Wire)> matches)
        {
            if (matches.Count == 0) return true;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                for (var i = 0; i < matches.Count; i += 10)
                {
                    var part = matches.Skip(i).Take(10).ToList();
                    var id = "save-" + Hash(part.Select(x => x.Key).ToList()).ToString("x16");
                    q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["eventId"] = id, ["source"] = "save", ["matches"] = part.Select(x => x.Wire).ToList(),
                    }));
                }
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// Our league's table worked out from the save (0.35.0) → the app, through the same queue as
        /// the save's matches: `{source: "save", matches: [], table}` (server: normalizeSaveTable →
        /// importTableScreen). The eventId is the table's content, so the same table goes once.
        /// </summary>
        internal static bool PublishSaveTable(string competition, string? date, IReadOnlyList<Core.Screens.TableRowDto> rows)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var wireRows = rows.Select(r => new Dictionary<string, object?>
                {
                    ["position"] = r.Position, ["team"] = r.Team, ["played"] = r.Played, ["won"] = r.Won, ["drawn"] = r.Drawn,
                    ["lost"] = r.Lost, ["goalsFor"] = r.GoalsFor, ["goalsAgainst"] = r.GoalsAgainst, ["points"] = r.Points,
                }).ToList();
                var id = "save-table-" + Hash(rows.Select(r => $"{r.Position}|{r.Team}|{r.Played}|{r.GoalsFor}|{r.GoalsAgainst}|{r.Points}").Prepend(competition).ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(),
                    ["table"] = new Dictionary<string, object?> { ["competition"] = competition, ["date"] = date, ["rows"] = wireRows },
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>Our players' own details, from the save (0.38.0): {source: "save", players: [{fm_id, name, birth_date, nation, second_nation}]} — the app fills what it lacks.</summary>
        internal static bool PublishSavePlayers(IReadOnlyList<Dictionary<string, object?>> players)
        {
            if (players.Count == 0) return false;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var id = "save-players-" + Hash(players.Select(p => $"{p["fm_id"]}|{p["birth_date"]}|{p["nation"]}|{p["second_nation"]}").ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(), ["players"] = players,
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>The league's top scorers from the save (0.38.0): {source: "save", scorers: {competition, date, games, rows}}.</summary>
        internal static bool PublishSaveScorers(string competition, string? date, int games, IReadOnlyList<Core.StoredScorer> rows)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var id = "save-scorers-" + Hash(rows.Select(r => $"{r.FmId}|{r.Name}|{r.Club}|{r.Goals}|{r.Assists}").Prepend(competition).ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(),
                    ["scorers"] = new Dictionary<string, object?> { ["competition"] = competition, ["date"] = date, ["games"] = games, ["rows"] = rows.Take(60).ToList() },
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>A cup from the save (0.38.0): {source: "save", cup: {round} | {group}, date} — the server stores it as a screen read.</summary>
        internal static bool PublishSaveCup(Core.Screens.KnockoutRound? round, Core.Screens.LeagueTable? group, string? date)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var body = round != null
                    ? System.Text.Json.JsonSerializer.Serialize(round)
                    : System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?> { ["competition"] = group!.Competition, ["group"] = group.Group, ["rows"] = group.Rows });
                var id = "save-cup-" + Hash(new List<string> { body }).ToString("x16");
                var cup = new Dictionary<string, object?> { ["date"] = date };
                cup[round != null ? "round" : "group"] = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(body);
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(), ["cup"] = cup,
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>Players' details, from the save (0.37.4): {source: "save", players: [{fmId, birthDate, fullName, nation}]} for the app.</summary>
        internal static bool PublishSavePlayers(IReadOnlyList<Core.Save.SavePersonDetails> people, IReadOnlyDictionary<int, string> nations)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var rows = people.Where(p => p.FmId > 0).OrderBy(p => p.FmId).Select(p => new Dictionary<string, object?>
                {
                    ["fmId"] = p.FmId, ["birthDate"] = p.BirthDate, ["fullName"] = p.FullName,
                    ["nation"] = nations.TryGetValue(p.Nation, out var n) ? n : null,
                }).ToList();
                if (rows.Count == 0) return false;
                var id = "save-players-" + Hash(rows.Select(r => $"{r["fmId"]}|{r["birthDate"]}|{r["fullName"]}|{r["nation"]}").ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(), ["players"] = rows,
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>Players' contracts from the save (0.40.0): {source: "save", contracts: {date, rows}} for the app.</summary>
        internal static bool PublishSaveContracts(IReadOnlyList<Core.Save.SavePersonDetails> people, string? date)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var rows = people.Where(p => p.FmId > 0 && p.Contract != null).GroupBy(p => p.FmId).Select(g => g.First()).OrderBy(p => p.FmId)
                    .Select(p => new Dictionary<string, object?>
                    {
                        ["fmId"] = p.FmId, ["start"] = p.Contract!.Start, ["end"] = p.Contract.End, ["weeklyPounds"] = p.Contract.WeeklyPounds,
                        ["wage"] = Core.Save.SaveContracts.WageText(p.Contract.WeeklyPounds, Core.Squads.FeeRate),
                    }).ToList();
                if (rows.Count == 0) return false;
                var id = "save-contracts-" + Hash(rows.Select(r => $"{r["fmId"]}|{r["start"]}|{r["end"]}|{r["weeklyPounds"]}").ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(),
                    ["contracts"] = new Dictionary<string, object?> { ["date"] = date, ["rows"] = rows },
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>The club's next matches, from the save (0.37.3): {source: "save", schedule: {gameDate, fixtures}} for the app.</summary>
        internal static bool PublishSaveSchedule(Core.Screens.Schedule schedule)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var rows = schedule.Fixtures.Select(f => new Dictionary<string, object?>
                {
                    ["date"] = f.Date, ["opponent"] = f.Opponent, ["venue"] = f.Venue, ["competition"] = f.Competition,
                }).ToList();
                var id = "save-schedule-" + Hash(schedule.Fixtures.Select(f => $"{f.Date}|{f.Opponent}|{f.Venue}|{f.Competition}").Prepend(schedule.GameDate ?? "").ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(),
                    ["schedule"] = new Dictionary<string, object?> { ["gameDate"] = schedule.GameDate, ["fixtures"] = rows },
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>Our players out injured, from the save (0.36.0): {source: "save", injuries: {date, rows, known}} for the app.</summary>
        internal static bool PublishSaveInjuries(string? date, IReadOnlyList<Core.Save.SaveInjury> rows, IReadOnlyCollection<int> known)
        {
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return false;
                var wire = rows.Select(i => new Dictionary<string, object?>
                {
                    ["fm_id"] = i.FmId, ["name"] = i.Name, ["since"] = i.Since, ["back_from"] = i.BackFrom, ["back_by"] = i.BackBy,
                    ["in_match"] = i.InMatch, ["severity"] = i.Severity,
                }).ToList();
                var id = "save-injuries-" + Hash(rows.Select(i => $"{i.FmId}|{i.Since}|{i.BackFrom}|{i.BackBy}").OrderBy(x => x, StringComparer.Ordinal)
                    .Prepend(date ?? "").Append(known.Count.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToList()).ToString("x16");
                q.Enqueue(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["eventId"] = id, ["source"] = "save", ["matches"] = new List<object>(),
                    ["injuries"] = new Dictionary<string, object?> { ["date"] = date, ["rows"] = wire, ["known"] = known.OrderBy(x => x).ToList() },
                }));
                return true;
            }
            catch (Exception e) { Failed(e); return false; }
        }

        /// <summary>
        /// The two-way sync with the app (0.30.0): FMTrackerBridge (0.14.0+) fetches the app's history every
        /// few minutes and enqueues it here (this plugin makes the queue at load — the Bridge fetches only
        /// when it is there); AppSyncRunner compares it with the history.
        /// </summary>
        internal const string ExportSlot = "FMPlugins.AppExport.v1";

        /// <summary>The Tracker's "Sync now": a new tick here makes the Bridge fetch at once.</summary>
        internal const string SyncNowSlot = "FMPlugins.AppSyncNow.v1";

        internal static ConcurrentQueue<string>? ExportQueue()
        {
            try
            {
                lock (typeof(AppDomain))
                {
                    if (AppDomain.CurrentDomain.GetData(ExportSlot) is ConcurrentQueue<string> q) return q;
                    var made = new ConcurrentQueue<string>();
                    AppDomain.CurrentDomain.SetData(ExportSlot, made);
                    return made;
                }
            }
            catch (Exception e) { Failed(e); return null; }
        }

        internal static void AskSyncNow()
        {
            try { AppDomain.CurrentDomain.SetData(SyncNowSlot, DateTime.UtcNow.Ticks); }
            catch (Exception e) { Failed(e); }
        }

        /// <summary>True when a Bridge (0.13.0+, which makes the matches queue) is there to take what the app lacks.</summary>
        internal static bool BridgeHere()
        {
            try { return AppDomain.CurrentDomain.GetData(SaveSlot) is ConcurrentQueue<string>; }
            catch { return false; }
        }

        /// <summary>
        /// The sync's batches for the app (Core/Sync/TrackerEnvelopes: matches the app lacks, the Tracker's
        /// fixes, squads), enqueued for the Bridge (0.13.0+ / 0.14.0+), which sends each to
        /// /api/plugin/matches. Handed = the Bridge's queue (in memory) has them — nothing more is known here.
        /// </summary>
        internal static FMMatchData.Core.Sync.BridgeHandoff HandTrackerBatches(IReadOnlyList<string> batches)
        {
            if (batches.Count == 0) return FMMatchData.Core.Sync.BridgeHandoff.Nothing;
            try
            {
                if (AppDomain.CurrentDomain.GetData(SaveSlot) is not ConcurrentQueue<string> q) return FMMatchData.Core.Sync.BridgeHandoff.NoBridge;
                foreach (var b in batches) q.Enqueue(b);
                return FMMatchData.Core.Sync.BridgeHandoff.Handed;
            }
            catch (Exception e) { Failed(e); return FMMatchData.Core.Sync.BridgeHandoff.Failed; }
        }

        /// <summary>The Bridge's outbox as Core/Sync/SyncCoordinator uses it.</summary>
        internal sealed class Outbox : FMMatchData.Core.Sync.IBridgeOutbox
        {
            public bool Here => BridgeHere();
            public FMMatchData.Core.Sync.BridgeHandoff Hand(IReadOnlyList<string> batches) => HandTrackerBatches(batches);
        }

        /// <summary>
        /// FMTrackerBridge uploads the pictures the web app lacks (0.26.0): it asks the index of FM's
        /// graphics folder through this lookup, kept in AppDomain data — ("face", "<FM id>") or
        /// ("crest", "<club name>") → the picture's file, or null; ("ready", "") → "1" once the index is built.
        /// </summary>
        internal const string ImageSlot = "FMPlugins.ImageLookup.v1";

        internal static void PublishImageLookup()
        {
            try { AppDomain.CurrentDomain.SetData(ImageSlot, new Func<string, string, string?>(LookupImage)); }
            catch (Exception e) { Plugin.Log.LogWarning("Picture lookup for FMTrackerBridge not set: " + e.Message); }
        }

        private static string? LookupImage(string kind, string key)
        {
            try
            {
                var ix = Data.Images;
                switch (kind)
                {
                    case "ready": return ix.Crests.Count + ix.CrestsByName.Count + ix.FaceFolders.Count + ix.MappedFaces.Count + ix.DroppedFaces.Count > 0 ? "1" : null;
                    case "face": return long.TryParse(key, out var id) ? ix.Face(id) : null;
                    case "crest": return Data.CrestFile(key);
                }
            }
            catch { }
            return null;
        }

        private static ConcurrentQueue<string[]> Queue()
        {
            // typeof(AppDomain) is the one object both plugins can lock on.
            lock (typeof(AppDomain))
            {
                if (AppDomain.CurrentDomain.GetData(Slot) is ConcurrentQueue<string[]> q) return q;
                var made = new ConcurrentQueue<string[]>();
                AppDomain.CurrentDomain.SetData(Slot, made);
                return made;
            }
        }

        // FNV-1a over the lines.
        private static ulong Hash(List<string> lines)
        {
            var h = 14695981039346656037UL;
            foreach (var l in lines)
            {
                foreach (var c in l) { h ^= c; h *= 1099511628211UL; }
                h ^= '\n'; h *= 1099511628211UL;
            }
            return h;
        }
    }
}
