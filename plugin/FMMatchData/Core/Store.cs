using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace FMMatchData.Core
{
    /// <summary>One save (or club spell) the history belongs to.</summary>
    public sealed class SaveInfo
    {
        [JsonPropertyName("key")] public string Key { get; set; } = "";
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("gameVersion")] public string GameVersion { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        /// <summary>From 0.13.0: a finished career — kept and shown, but never picked as the save FM is playing.</summary>
        [JsonPropertyName("closed")] public bool Closed { get; set; }
        [JsonPropertyName("closedOn")] public string? ClosedOn { get; set; }
    }

    public sealed class StoredPlayer
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        // ── from 0.2.0: the whistle recording, the Full-Time Report and the Player Stats screen ──
        [JsonPropertyName("fmId")] public int? FmId { get; set; }
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("position")] public string? Position { get; set; }
        [JsonPropertyName("started")] public bool? Started { get; set; }
        [JsonPropertyName("minutes")] public int? Minutes { get; set; }
        [JsonPropertyName("subOn")] public int? SubOn { get; set; }
        [JsonPropertyName("subOff")] public int? SubOff { get; set; }
        /// <summary>null = unknown (FM27's report rows don't say), 0 = none.</summary>
        [JsonPropertyName("yellow")] public int? Yellow { get; set; }
        [JsonPropertyName("red")] public int? Red { get; set; }
        [JsonPropertyName("yellowMinute")] public int? YellowMinute { get; set; }
        [JsonPropertyName("redMinute")] public int? RedMinute { get; set; }
        /// <summary>Every other number FM gives for him in this match, by FM's key (xG, passes, tackles …).</summary>
        [JsonPropertyName("stats")] public Dictionary<string, double>? Stats { get; set; }
    }

    /// <summary>One of our goals (or a penalty we missed).</summary>
    public sealed class StoredGoal
    {
        [JsonPropertyName("scorer")] public string Scorer { get; set; } = "";
        [JsonPropertyName("assist")] public string? Assist { get; set; }
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("ownGoal")] public bool OwnGoal { get; set; }
        [JsonPropertyName("penalty")] public bool Penalty { get; set; }
        /// <summary>A penalty we missed — not a goal.</summary>
        [JsonPropertyName("missed")] public bool Missed { get; set; }
    }

    /// <summary>A goal they scored against us.</summary>
    public sealed class StoredTheirGoal
    {
        [JsonPropertyName("scorer")] public string Scorer { get; set; } = "";
        [JsonPropertyName("minute")] public int Minute { get; set; }
        [JsonPropertyName("penalty")] public bool Penalty { get; set; }
    }

    /// <summary>One of their players as the report rated him.</summary>
    public sealed class StoredTheirPlayer
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("rating")] public double? Rating { get; set; }
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
        [JsonPropertyName("red")] public bool Red { get; set; }
        [JsonPropertyName("sub")] public bool Sub { get; set; }
    }

    /// <summary>One match of the club you manage, recorded in FM or imported from the app.</summary>
    public sealed class StoredMatch
    {
        /// <summary>"fm-&lt;FM match id&gt;" or "app-&lt;app match id&gt;" — the dedupe key.</summary>
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        /// <summary>The app's own id of this match (the export's matches.id) — the sync names it back.</summary>
        [JsonPropertyName("appId")] public int? AppId { get; set; }
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        /// <summary>"2026/27".</summary>
        [JsonPropertyName("season")] public string? Season { get; set; }
        /// <summary>In-game date, "2026-09-14".</summary>
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        [JsonPropertyName("goalsFor")] public int GoalsFor { get; set; }
        [JsonPropertyName("goalsAgainst")] public int GoalsAgainst { get; set; }
        [JsonPropertyName("players")] public List<StoredPlayer> Players { get; set; } = new();
        /// <summary>One entry per goal they scored against us.</summary>
        [JsonPropertyName("theirScorers")] public List<string> TheirScorers { get; set; } = new();
        /// <summary>"fm" (recorded by this plugin), "report" (made from a Full-Time Report) or "app" (imported).</summary>
        [JsonPropertyName("source")] public string Source { get; set; } = "fm";
        [JsonPropertyName("recordedAt")] public string? RecordedAt { get; set; }

        // ── from 0.2.0 ──
        [JsonPropertyName("competitionId")] public long? CompetitionId { get; set; }
        [JsonPropertyName("stadium")] public string? Stadium { get; set; }
        /// <summary>As FM shows him: initial + surname ("R. Kozuch").</summary>
        [JsonPropertyName("opponentManager")] public string? OpponentManager { get; set; }
        /// <summary>True = taken from the season's other meetings with the club (ManagerFill), not named by FM.</summary>
        [JsonPropertyName("managerInferred")] public bool? ManagerInferred { get; set; }
        [JsonPropertyName("attendance")] public int? Attendance { get; set; }
        [JsonPropertyName("weather")] public string? Weather { get; set; }
        [JsonPropertyName("potm")] public string? Potm { get; set; }
        [JsonPropertyName("potmRating")] public double? PotmRating { get; set; }
        /// <summary>Both teams' stats, ours first (possession, xg, shots, passes … — ReportParser.TeamStatKeys).</summary>
        [JsonPropertyName("teamStats")] public TeamStatLines? TeamStats { get; set; }
        [JsonPropertyName("goals")] public List<StoredGoal>? Goals { get; set; }
        [JsonPropertyName("theirGoals")] public List<StoredTheirGoal>? TheirGoals { get; set; }
        [JsonPropertyName("theirPlayers")] public List<StoredTheirPlayer>? TheirPlayers { get; set; }
        /// <summary>Which FM screens filled this match: "whistle", "report", "player_stats".</summary>
        [JsonPropertyName("reads")] public List<string>? Reads { get; set; }

        // ── 0.24.0: how it was settled beyond 90' (Core/Decided, the app's matchDecided.ts) ──
        /// <summary>Extra time was played (null = not known — Decided falls back to the minutes).</summary>
        [JsonPropertyName("extraTime")] public bool? ExtraTime { get; set; }
        /// <summary>The penalty shootout, ours first — both or neither.</summary>
        [JsonPropertyName("pensFor")] public int? PensFor { get; set; }
        [JsonPropertyName("pensAgainst")] public int? PensAgainst { get; set; }
    }

    public sealed class TeamStatLines
    {
        [JsonPropertyName("us")] public Dictionary<string, double> Us { get; set; } = new();
        [JsonPropertyName("them")] public Dictionary<string, double> Them { get; set; } = new();
    }

    /// <summary>A real-world all-time record (the app's real_h2h row).</summary>
    public sealed class RealRecord
    {
        [JsonPropertyName("team_name")] public string TeamName { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("played")] public int? Played { get; set; }
        [JsonPropertyName("wins")] public int? Wins { get; set; }
        [JsonPropertyName("draws")] public int? Draws { get; set; }
        [JsonPropertyName("losses")] public int? Losses { get; set; }
        [JsonPropertyName("goals_for")] public int? GoalsFor { get; set; }
        [JsonPropertyName("goals_against")] public int? GoalsAgainst { get; set; }
        [JsonPropertyName("scope")] public string? Scope { get; set; }
        [JsonPropertyName("as_of")] public string? AsOf { get; set; }
        [JsonPropertyName("source_url")] public string? SourceUrl { get; set; }
        [JsonPropertyName("source_note")] public string? SourceNote { get; set; }
        [JsonPropertyName("confidence")] public string? Confidence { get; set; }
        [JsonPropertyName("is_user_edited")] public int IsUserEdited { get; set; }
    }

    /// <summary>One Hall of Fame entry of a club (the app's hall_of_fame row): a trophy, a legend, a record …</summary>
    public sealed class HofEntry
    {
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        [JsonPropertyName("category")] public string Category { get; set; } = "";
        [JsonPropertyName("player")] public string? Player { get; set; }
        [JsonPropertyName("value")] public string? Value { get; set; }
        [JsonPropertyName("detail")] public string? Detail { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("sort")] public int Sort { get; set; }
    }

    /// <summary>A player's own details (the app's players row): birth date, positions, shirt, nation — edited on his Tracker page.</summary>
    public sealed class PlayerProfile
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("fmId")] public long? FmId { get; set; }
        /// <summary>"1996-03-11".</summary>
        [JsonPropertyName("birthDate")] public string? BirthDate { get; set; }
        /// <summary>The app's code ("CB", "CAM" …).</summary>
        [JsonPropertyName("position")] public string? Position { get; set; }
        [JsonPropertyName("secondaryPositions")] public string? SecondaryPositions { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("nation")] public string? Nation { get; set; }
        [JsonPropertyName("secondNation")] public string? SecondNation { get; set; }
        // ── from 0.12.0: read from his FM profile screen ──
        /// <summary>cm.</summary>
        [JsonPropertyName("height")] public int? Height { get; set; }
        /// <summary>"Right: Very Strong · Left: Reasonable".</summary>
        [JsonPropertyName("feet")] public string? Feet { get; set; }
        [JsonPropertyName("contractEnd")] public string? ContractEnd { get; set; }
        /// <summary>"2026-06-08" — from the save (0.40.0).</summary>
        [JsonPropertyName("contractStart")] public string? ContractStart { get; set; }
        [JsonPropertyName("wage")] public string? Wage { get; set; }
        /// <summary>"2027-05-29" — retired (no longer a player) since, from the save (0.43.0).</summary>
        [JsonPropertyName("retired")] public string? Retired { get; set; }
        [JsonPropertyName("value")] public string? Value { get; set; }
        [JsonPropertyName("caps")] public string? Caps { get; set; }
        /// <summary>The in-game date FM's profile screen was last read.</summary>
        [JsonPropertyName("readOn")] public string? ReadOn { get; set; }
    }

    /// <summary>An injury, as the Medical Centre showed it.</summary>
    public sealed class StoredInjury
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("fmId")] public long FmId { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("description")] public string Description { get; set; } = "";
        /// <summary>The in-game date it was first seen.</summary>
        [JsonPropertyName("since")] public string? Since { get; set; }
        /// <summary>FM's estimate when last seen ("6 - 8 months") and the date it gives.</summary>
        [JsonPropertyName("expected")] public string? Expected { get; set; }
        [JsonPropertyName("expectedReturn")] public string? ExpectedReturn { get; set; }
        [JsonPropertyName("duration")] public string? Duration { get; set; }
        [JsonPropertyName("severity")] public int? Severity { get; set; }
        /// <summary>The in-game date he was seen fit again (played, or past the expected return); null = still out.</summary>
        [JsonPropertyName("recovered")] public string? Recovered { get; set; }
        [JsonPropertyName("lastSeen")] public string? LastSeen { get; set; }
    }

    /// <summary>A league table (or one group of a cup) as FM showed it at one point of a season.</summary>
    public sealed class StoredTable
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        /// <summary>"2026/27".</summary>
        [JsonPropertyName("season")] public string? Season { get; set; }
        /// <summary>The app's name ("Ligat Ha'Al", "Champions League", "Toto Cup").</summary>
        [JsonPropertyName("competition")] public string Competition { get; set; } = "";
        /// <summary>A cup group ("Group A"); null for a league table.</summary>
        [JsonPropertyName("group")] public string? Group { get; set; }
        /// <summary>Our games played when read (the most anyone played when we're not in it).</summary>
        [JsonPropertyName("played")] public int Played { get; set; }
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("readAt")] public string? ReadAt { get; set; }
        [JsonPropertyName("rows")] public List<Screens.TableRowDto> Rows { get; set; } = new();
        /// <summary>The zones FM draws on this table: place → FM's short name ("Ch.", "Rel.") — LeagueZones.</summary>
        [JsonPropertyName("zones")] public Dictionary<int, string>? Zones { get; set; }
    }

    /// <summary>A league's top scorers of one season, worked out from the save (0.38.0).</summary>
    public sealed class StoredScorers
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("season")] public string? Season { get; set; }
        [JsonPropertyName("competition")] public string Competition { get; set; } = "";
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("games")] public int Games { get; set; }
        [JsonPropertyName("rows")] public List<StoredScorer> Rows { get; set; } = new();
    }

    public sealed class StoredScorer
    {
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fmId")] public int FmId { get; set; }
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        [JsonPropertyName("goals")] public int Goals { get; set; }
        [JsonPropertyName("penalties")] public int Penalties { get; set; }
        [JsonPropertyName("assists")] public int Assists { get; set; }
    }

    /// <summary>A knockout tree (UEFA, or a domestic cup from its 32-team round) of one season.</summary>
    public sealed class StoredBracket
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("season")] public string? Season { get; set; }
        [JsonPropertyName("competition")] public string Competition { get; set; } = "";
        [JsonPropertyName("updatedAt")] public string? UpdatedAt { get; set; }
        [JsonPropertyName("ties")] public List<BracketTie> Ties { get; set; } = new();
    }

    /// <summary>The whole local history — history.json in the data folder.</summary>
    public sealed class History
    {
        [JsonPropertyName("version")] public int Version { get; set; } = 2;
        /// <summary>One-off repairs already run on this history (Data.Load).</summary>
        [JsonPropertyName("repairs")] public List<string> Repairs { get; set; } = new();
        [JsonPropertyName("saves")] public List<SaveInfo> Saves { get; set; } = new();
        [JsonPropertyName("matches")] public List<StoredMatch> Matches { get; set; } = new();
        [JsonPropertyName("tables")] public List<StoredTable> Tables { get; set; } = new();
        [JsonPropertyName("brackets")] public List<StoredBracket> Brackets { get; set; } = new();
        /// <summary>The league's top scorers per save and season, from the save (0.38.0).</summary>
        [JsonPropertyName("leagueScorers")] public List<StoredScorers> LeagueScorers { get; set; } = new();
        /// <summary>From 0.5.0: each save's first team (Squad screen) and its transfers (Transfer History).</summary>
        [JsonPropertyName("squads")] public List<StoredSquad> Squads { get; set; } = new();
        [JsonPropertyName("transfers")] public List<StoredTransfer> Transfers { get; set; } = new();
        [JsonPropertyName("fixtures")] public List<StoredFixture> Fixtures { get; set; } = new();
        // ── data fixes (0.9.0, Core/DataFixes) ──
        /// <summary>Names merged away → the name kept (keyed by NormName); applied to every match stored after.</summary>
        [JsonPropertyName("nameAliases")] public Dictionary<string, string> NameAliases { get; set; } = new();
        /// <summary>Pairs of names confirmed as two different players (NormName, sorted) — never suggested again.</summary>
        [JsonPropertyName("notSame")] public List<List<string>> NotSame { get; set; } = new();
        /// <summary>Deleted matches, restorable.</summary>
        [JsonPropertyName("deleted")] public List<StoredMatch> Deleted { get; set; } = new();
        [JsonPropertyName("hallOfFame")] public List<HofEntry> HallOfFame { get; set; } = new();
        /// <summary>From 0.11.0: players' own details (birth date, position, shirt, nation).</summary>
        [JsonPropertyName("players")] public List<PlayerProfile> Players { get; set; } = new();
        /// <summary>From 0.13.1: per FM version ("FM27"), the save started by hand in the Tracker (Data → Saves) —
        /// the one FM is playing until it's closed — and the club you manage, kept for the screens that don't name it.</summary>
        [JsonPropertyName("playing")] public Dictionary<string, string> Playing { get; set; } = new();
        [JsonPropertyName("clubs")] public Dictionary<string, string> Clubs { get; set; } = new();
        /// <summary>From 0.13.3: clubs' FM ids, learnt as FM shows them (ClubKey → id) — the id is what finds a crest in the logo packs.</summary>
        [JsonPropertyName("clubIds")] public Dictionary<string, long> ClubIds { get; set; } = new();
        /// <summary>What was saved and when — Data → Activity (the newest last, Activity.Keep at most).</summary>
        [JsonPropertyName("activity")] public List<ActivityEntry> Activity { get; set; } = new();
        /// <summary>0.29.0: what the save gave each match, as last handed to the app (SaveFill.Hash) — sent again only when it changes.</summary>
        [JsonPropertyName("saveSent")] public List<string> SaveSent { get; set; } = new();
        /// <summary>"FM27|maccabihaifa" → the team's row in that FM's database (from its links) — see ClubIdGuess.</summary>
        [JsonPropertyName("clubRows")] public Dictionary<string, int> ClubRows { get; set; } = new();
        /// <summary>0.41.0: "FM27|893" → that row's FM id, read from the save (Save/SaveClubIds) — a crest for every club with a learnt row.</summary>
        [JsonPropertyName("clubRowIds")] public Dictionary<string, long> ClubRowIds { get; set; } = new();
        /// <summary>Every club's name by its database row, from the save (0.42.0): "FM27|893" → "Maccabi Haifa".</summary>
        [JsonPropertyName("clubRowNames")] public Dictionary<string, string> ClubRowNames { get; set; } = new();
        /// <summary>From 0.12.0: injuries read from the Medical Centre.</summary>
        [JsonPropertyName("injuries")] public List<StoredInjury> Injuries { get; set; } = new();
        /// <summary>The two-way sync with the app (0.30.0, Sync/AppSync.cs): its last report and what went to the app.</summary>
        [JsonPropertyName("appSync")] public Sync.SyncState AppSync { get; set; } = new();
        /// <summary>Fixes made in the Tracker the app hasn't confirmed yet (0.32.0, Sync/TrackerFixes.cs).</summary>
        [JsonPropertyName("appFixes")] public Sync.FixOutbox AppFixes { get; set; } = new();
    }

    /// <summary>What the app's GET /api/offline-export hands out, once.</summary>
    public sealed class AppExport
    {
        [JsonPropertyName("exportedAt")] public string? ExportedAt { get; set; }
        [JsonPropertyName("saves")] public List<SaveInfo> Saves { get; set; } = new();
        [JsonPropertyName("matches")] public List<StoredMatch> Matches { get; set; } = new();
        [JsonPropertyName("real")] public List<RealRecord> Real { get; set; } = new();
        [JsonPropertyName("tables")] public List<StoredTable> Tables { get; set; } = new();
        [JsonPropertyName("brackets")] public List<StoredBracket> Brackets { get; set; } = new();
        [JsonPropertyName("hallOfFame")] public List<HofEntry> HallOfFame { get; set; } = new();
        [JsonPropertyName("players")] public List<PlayerProfile> Players { get; set; } = new();
        /// <summary>The Tracker's fixes the app applied (/api/plugin/export, 0.32.0).</summary>
        [JsonPropertyName("fixes")] public List<Sync.AppFixState> Fixes { get; set; } = new();
        /// <summary>Each app save's squad as the plugin last listed it (0.32.0).</summary>
        [JsonPropertyName("squads")] public List<Sync.AppSquad> Squads { get; set; } = new();
    }

    public static class Store
    {
        public static readonly JsonSerializerOptions Json = new()
        {
            WriteIndented = false,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        public static History Load(string path)
        {
            if (!File.Exists(path)) return new History();
            return JsonSerializer.Deserialize<History>(File.ReadAllText(path), Json) ?? new History();
        }

        /// <summary>Written to a temp file and moved over, so a crash never leaves half a file.</summary>
        public static void Save(History h, string path) => Write(path, Serialize(h));

        /// <summary>The history as history.json holds it.</summary>
        public static string Serialize(History h) => JsonSerializer.Serialize(h, Json);

        /// <summary>The file's write itself (temp file, then moved over) — Save's second half, for a text serialized earlier.</summary>
        public static void Write(string path, string json)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, json);
            if (File.Exists(path)) File.Replace(tmp, path, null);
            else File.Move(tmp, path);
        }

        /// <summary>Adds a match unless one with its id is stored; true when added.</summary>
        public static bool Add(History h, StoredMatch m)
        {
            if (m.Id.Length > 0 && h.Matches.Any(x => x.Id == m.Id)) return false;
            h.Matches.Add(m);
            return true;
        }

        public static SaveInfo EnsureSave(History h, string key, string name, string gameVersion, string club)
        {
            var s = h.Saves.FirstOrDefault(x => x.Key == key);
            if (s == null) { s = new SaveInfo { Key = key, Name = name, GameVersion = gameVersion, Club = club }; h.Saves.Add(s); }
            if (s.Club.Length == 0 && club.Length > 0) s.Club = club;
            return s;
        }

        /// <summary>
        /// Folds an app export in: its saves and matches (deduped by id) — a match already
        /// stored is completed fill-only (MatchMerge.FillFrom), so importing a newer, richer
        /// export over an older one adds ratings, minutes and stats; returns how many matches were new.
        /// </summary>
        public static int Import(History h, AppExport e)
        {
            foreach (var s in e.Saves) EnsureSave(h, s.Key, s.Name, s.GameVersion, s.Club);
            var added = 0;
            foreach (var m in e.Matches)
            {
                var have = m.Id.Length > 0 ? h.Matches.FirstOrDefault(x => x.Id == m.Id) : null;
                if (have != null) MatchMerge.FillFrom(have, m);
                else if (Add(h, m)) added++;
            }
            // Tables and knockout trees: added where the history has none for that point / competition.
            foreach (var t in e.Tables)
                if (!h.Tables.Any(x => x.SaveKey == t.SaveKey && x.Season == t.Season && x.Competition == t.Competition && x.Group == t.Group && (t.Group != null || x.Played == t.Played)))
                    h.Tables.Add(t);
            foreach (var b in e.Brackets)
                if (!h.Brackets.Any(x => x.SaveKey == b.SaveKey && x.Season == b.Season && x.Competition == b.Competition))
                    h.Brackets.Add(b);
            foreach (var f in e.HallOfFame)
                if (!h.HallOfFame.Any(x => x.Id == f.Id)) h.HallOfFame.Add(f);
            // Players' details: a new one is added, one already here only gets its empty fields filled.
            foreach (var p in e.Players) Profiles.FillFrom(h, p);
            return added;
        }

        /// <summary>"2026-09-14" → "2026/27" (an Israeli season runs July–June).</summary>
        public static string? SeasonOf(string? date)
        {
            if (date == null || date.Length < 7 || !int.TryParse(date.Substring(0, 4), out var y) || !int.TryParse(date.Substring(5, 2), out var mo)) return null;
            var start = mo >= 7 ? y : y - 1;
            return $"{start}/{(start + 1) % 100:00}";
        }
    }
}
