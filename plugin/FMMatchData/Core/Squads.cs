using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    public sealed class StoredSquadPlayer
    {
        [JsonPropertyName("fmId")] public long FmId { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        /// <summary>The app's codes, FM's order ("RB", "CDM" …).</summary>
        [JsonPropertyName("positions")] public List<string> Positions { get; set; } = new();
        /// <summary>As FM shows them: "D/WB (R), DM, M (C)".</summary>
        [JsonPropertyName("fmPositions")] public string? FmPositions { get; set; }
        /// <summary>The in-game date he was first seen in the squad.</summary>
        [JsonPropertyName("since")] public string? Since { get; set; }
    }

    /// <summary>A player who was in a squad read and is gone from a later one.</summary>
    public sealed class StoredFormerPlayer
    {
        [JsonPropertyName("fmId")] public long FmId { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("shirt")] public int? Shirt { get; set; }
        [JsonPropertyName("since")] public string? Since { get; set; }
        /// <summary>The in-game date of the first read he was missing from.</summary>
        [JsonPropertyName("until")] public string? Until { get; set; }
    }

    /// <summary>The club's first team as the last Squad screen showed it — one per save.</summary>
    public sealed class StoredSquad
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("club")] public string Club { get; set; } = "";
        /// <summary>The in-game date of the last read.</summary>
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("readAt")] public string? ReadAt { get; set; }
        /// <summary>The in-game date of the first read — the list fills up as you scroll that day, without pop-ups.</summary>
        [JsonPropertyName("started")] public string? Started { get; set; }
        [JsonPropertyName("players")] public List<StoredSquadPlayer> Players { get; set; } = new();
        /// <summary>Who left the squad since the first read (sold, loaned out, released, moved to the reserves).</summary>
        [JsonPropertyName("former")] public List<StoredFormerPlayer> Former { get; set; } = new();
    }

    /// <summary>One arrival or departure from FM's Transfer History.</summary>
    public sealed class StoredTransfer
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        /// <summary>"2026/27".</summary>
        [JsonPropertyName("season")] public string? Season { get; set; }
        /// <summary>"in" or "out".</summary>
        [JsonPropertyName("direction")] public string Direction { get; set; } = "in";
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("club")] public string? Club { get; set; }
        [JsonPropertyName("fee")] public double? Fee { get; set; }
        /// <summary>"€4.37M" — the app's fee string.</summary>
        [JsonPropertyName("feeText")] public string? FeeText { get; set; }
        [JsonPropertyName("loan")] public bool Loan { get; set; }
        /// <summary>"Bought", "Free", "Loan", "Sold", "Released" or "Loan Out".</summary>
        [JsonPropertyName("type")] public string Type { get; set; } = "";
        [JsonPropertyName("readAt")] public string? ReadAt { get; set; }
    }

    /// <summary>
    /// The squad and Transfer History screens in the local history — what the server's
    /// importSquadScreen / importTransferScreen do with them (server.ts), on the PC:
    ///  • squad: one current list per save; new players, shirt-number changes and players
    ///    gone from the list become pop-ups (the app's squad_update push, minus emoji);
    ///  • transfers: kept once per player / type / club / season; up to 3 new ones get a
    ///    pop-up each, more (a first read of a season) one summary — as the app's pushes.
    /// </summary>
    public static class Squads
    {
        private static string List(IReadOnlyList<string> xs) => xs.Count > 3 ? $"{string.Join(", ", xs.Take(3))} +{xs.Count - 3}" : string.Join(", ", xs);

        private static bool SamePlayer(string name, string? full, string otherName, string? otherFull) =>
            Norm(name) == Norm(otherName) || (full != null && otherFull != null && Norm(full) == Norm(otherFull));

        /// <summary>
        /// Away from the club on that day: his latest move in the Transfer History is a departure — a loan
        /// out, a sale, a release — of the season still running (until the 30 June after it). FM's squad
        /// list still shows a player out on loan; he isn't in the squad until the loan's season is over.
        /// </summary>
        public static bool Away(History h, string saveKey, string name, string? fullName, string? today)
        {
            var last = h.Transfers.Where(t => t.SaveKey == saveKey && t.Date != null && SamePlayer(t.Name, t.FullName, name, fullName))
                .OrderBy(t => t.Date, StringComparer.Ordinal).LastOrDefault();
            if (last == null || last.Direction != "out" || last.Date!.Length < 10) return false;
            if (today == null || today.Length < 10) return true;
            if (string.CompareOrdinal(today, last.Date) < 0) return false;
            if (!int.TryParse(last.Date.Substring(0, 4), out var year) || !int.TryParse(last.Date.Substring(5, 2), out var month)) return false;
            var until = $"{(month >= 7 ? year + 1 : year):0000}-06-30";
            return string.CompareOrdinal(today, until) <= 0;
        }

        /// <summary>Stored squad players who are away (see Away) move to the former players.</summary>
        private static bool DropAway(History h, StoredSquad stored, string? today)
        {
            var gone = stored.Players.Where(p => Away(h, stored.SaveKey, p.Name, p.FullName, today)).ToList();
            foreach (var p in gone)
            {
                stored.Players.Remove(p);
                var move = h.Transfers.Where(t => t.SaveKey == stored.SaveKey && t.Direction == "out" && SamePlayer(t.Name, t.FullName, p.Name, p.FullName))
                    .OrderBy(t => t.Date, StringComparer.Ordinal).LastOrDefault();
                stored.Former.RemoveAll(f => f.FmId == p.FmId);
                stored.Former.Add(new StoredFormerPlayer { FmId = p.FmId, Name = p.Name, FullName = p.FullName, Shirt = p.Shirt, Since = p.Since, Until = move?.Date ?? today });
            }
            return gone.Count > 0;
        }

        /// <summary>
        /// squadLooksOurs (src/pluginSquad.ts). FM27 binds "Team/IsHuman = True" on every squad list —
        /// it is the tactic's team, not the list's — so another club's squad looked like ours and
        /// every squad opened in FM was added. The players decide instead: once 11+ FM ids are known
        /// to be ours, a list is ours only when a quarter of it (3 at least) is among them.
        /// </summary>
        public static bool LooksOurs(IEnumerable<long> read, ICollection<long> trusted)
        {
            var ids = read.Where(i => i > 0).Distinct().ToList();
            if (trusted.Count < 11 || ids.Count == 0) return true;
            var known = ids.Count(trusted.Contains);
            return known >= 3 && known * 4 >= ids.Count;
        }

        /// <summary>FM ids known to be the save's own: who played its matches — else, before 11 of those, its stored squad.</summary>
        public static HashSet<long> Trusted(History h, string saveKey)
        {
            var played = new HashSet<long>(h.Matches.Where(m => m.SaveKey == saveKey).SelectMany(m => m.Players).Where(p => p.FmId > 0).Select(p => (long)p.FmId!.Value));
            if (played.Count >= 11) return played;
            var squad = h.Squads.FirstOrDefault(s => s.SaveKey == saveKey);
            return squad == null ? played : new HashSet<long>(played.Concat(squad.Players.Select(p => p.FmId)));
        }

        /// <summary>
        /// One-off repair of squads that took in other clubs' lists: with 11+ players known from the
        /// save's matches, a squad player stays only if he played in the save or its Transfer History
        /// brought him in. Our own reserves come back with the next read of Squad → First Team.
        /// How many were taken out.
        /// </summary>
        public static int DropForeign(History h)
        {
            var n = 0;
            foreach (var squad in h.Squads)
            {
                var rows = h.Matches.Where(m => m.SaveKey == squad.SaveKey).SelectMany(m => m.Players).ToList();
                var ids = new HashSet<long>(rows.Where(p => p.FmId > 0).Select(p => (long)p.FmId!.Value));
                if (ids.Count < 11) continue;
                var names = new HashSet<string>(rows.Select(p => Norm(p.Name)));
                var surnames = squad.Players.GroupBy(p => Norm(p.Name.Split(' ').Last())).ToDictionary(g => g.Key, g => g.Count());
                bool Ours(StoredSquadPlayer p) =>
                    ids.Contains(p.FmId) || names.Contains(Norm(p.Name)) || (p.FullName != null && names.Contains(Norm(p.FullName)))
                    || (names.Contains(Norm(p.Name.Split(' ').Last())) && surnames[Norm(p.Name.Split(' ').Last())] == 1)
                    || h.Transfers.Any(t => t.SaveKey == squad.SaveKey && t.Direction == "in" && SamePlayer(t.Name, t.FullName, p.Name, p.FullName));
                n += squad.Players.RemoveAll(p => !Ours(p));
            }
            return n;
        }

        public static StandingsResult ApplySquad(History h, string saveKey, string club, Squad squad, string? today)
        {
            var r = new StandingsResult();
            // The list names its club (FM27): another club's is never ours, whoever is in it.
            if (squad.Team != null && club.Length > 0 && !ClubKey.Same(squad.Team, club))
                return new StandingsResult { Status = "skipped", Log = $"squad: the list is {squad.Team}'s, not {club}'s — not kept" };
            if (!LooksOurs(squad.Players.Select(p => p.FmId), Trusted(h, saveKey)))
                return new StandingsResult { Status = "skipped", Log = $"squad: {squad.Players.Count} players, hardly any of them yours — another club's list, not kept" };
            var stored = h.Squads.FirstOrDefault(s => s.SaveKey == saveKey);
            var first = stored == null;
            if (stored == null) { stored = new StoredSquad { SaveKey = saveKey, Club = club }; h.Squads.Add(stored); }

            // Before 0.13.5 a read that showed part of the list moved the others to "former": anyone
            // there without a departure in the Transfer History is put back.
            foreach (var f in stored.Former.Where(f => !h.Transfers.Any(t => t.SaveKey == saveKey && t.Direction == "out"
                         && (Norm(t.Name) == Norm(f.Name) || (t.FullName != null && f.FullName != null && Norm(t.FullName) == Norm(f.FullName))))).ToList())
            {
                stored.Former.Remove(f);
                if (stored.Players.All(p => p.FmId != f.FmId))
                    stored.Players.Add(new StoredSquadPlayer { FmId = f.FmId, Name = f.Name, FullName = f.FullName, Shirt = f.Shirt, Since = f.Since });
            }
            // FM's list still shows the players out on loan: they aren't in the squad.
            var changed = DropAway(h, stored, today);
            var before = stored.Players.ToDictionary(p => p.FmId);
            var added = new List<string>();
            var shirts = new List<string>();
            var players = new List<StoredSquadPlayer>();
            foreach (var p in squad.Players)
            {
                if (Away(h, saveKey, p.Name, p.FullName, today))
                {
                    // Not in the squad — but FM's list just named his id: kept among the former
                    // players, so his face and his page are found (0.21.4: a player signed and
                    // loaned straight out had no picture anywhere).
                    if (p.FmId > 0 && stored.Former.All(f => f.FmId != p.FmId))
                    {
                        var move = h.Transfers.LastOrDefault(t => t.SaveKey == saveKey && t.Direction == "out" && SamePlayer(t.Name, t.FullName, p.Name, p.FullName));
                        stored.Former.Add(new StoredFormerPlayer { FmId = p.FmId, Name = p.Name, FullName = p.FullName, Shirt = p.ShirtNumber, Since = today, Until = move?.Date ?? today });
                    }
                    continue;
                }
                before.TryGetValue(p.FmId, out var was);
                var now = new StoredSquadPlayer
                {
                    FmId = p.FmId, Name = p.Name, FullName = p.FullName ?? was?.FullName,
                    Shirt = p.ShirtNumber ?? was?.Shirt, Positions = p.Positions.Count > 0 ? p.Positions : was?.Positions ?? new(),
                    FmPositions = p.FmPositions ?? was?.FmPositions, Since = was?.Since ?? today,
                };
                if (was == null)
                {
                    changed = true;
                    if (!first) added.Add(p.Name);
                    // Back in the squad (from a loan, the reserves): no longer a former player.
                    stored.Former.RemoveAll(f => f.FmId == p.FmId);
                }
                else
                {
                    if (p.ShirtNumber != null && p.ShirtNumber != was.Shirt)
                        shirts.Add($"{p.Name} #{p.ShirtNumber}{(was.Shirt != null ? $" (was #{was.Shirt})" : "")}");
                    if (now.Name != was.Name || now.FullName != was.FullName || now.Shirt != was.Shirt
                        || now.FmPositions != was.FmPositions || !now.Positions.SequenceEqual(was.Positions)) changed = true;
                }
                players.Add(now);
            }
            // FM draws only the rows on screen (a 51-player list binds ~30), so a read is never the
            // whole squad: players it doesn't show stay. A player leaves through the Transfer History
            // (ApplyTransfers), never because a read left him out.
            var incoming = new HashSet<long>(squad.Players.Select(p => p.FmId));
            players.AddRange(stored.Players.Where(p => !incoming.Contains(p.FmId)));

            stored.Players = players;
            if (club.Length > 0) stored.Club = club;
            if (!changed)
            {
                r.Status = "unchanged";
                r.Log = $"squad: {players.Count} players, nothing new";
                return r;
            }
            var firstDay = stored.Started == null || stored.Started == today;
            stored.Started ??= today;
            stored.Date = today;
            stored.ReadAt = DateTime.UtcNow.ToString("o");
            r.Status = "done";
            if (first)
            {
                r.Log = $"squad: {players.Count} players saved";
                r.Toasts.Add(("Squad saved", $"{players.Count} players · shirt numbers and positions", "pos"));
                return r;
            }
            var parts = new List<string>();
            if (added.Count > 0) parts.Add($"New in the squad: {List(added)}");
            if (shirts.Count > 0) parts.Add($"Shirt numbers: {List(shirts)}");
            r.Log = parts.Count > 0 ? $"squad ({players.Count}): {string.Join(" · ", parts)}" : $"squad: {players.Count} players, positions updated";
            // The rest of the list coming in as you scroll isn't news: only a few new faces on a later day are.
            var news = new List<string>();
            if (added.Count is > 0 and <= 3 && !firstDay) news.Add($"New in the squad: {List(added)}");
            if (shirts.Count > 0) news.Add($"Shirt numbers: {List(shirts)}");
            if (news.Count > 0)
            {
                var title = news.Count == 1 && added.Count == 1 && shirts.Count == 0 ? $"{added[0]} joins the squad" : "Squad updated";
                r.Toasts.Add((title, string.Join(" · ", news) + ".", "pos"));
            }
            return r;
        }

        private static string Norm(string? s) => Bindings.NormName(s);

        /// <summary>The same move already kept: the player (shown or full name), the type, the club and the season.</summary>
        private static bool Known(History h, string saveKey, string? season, ScreenTransfer t) =>
            h.Transfers.Any(x => x.SaveKey == saveKey && x.Season == season
                && string.Equals(x.Type, t.Type, StringComparison.OrdinalIgnoreCase)
                && Norm(x.Club) == Norm(t.Club)
                && (Norm(x.Name) == Norm(t.Name) || (x.FullName != null && t.FullName != null && Norm(x.FullName) == Norm(t.FullName))));

        /// <summary>
        /// FM holds every fee in £ and shows it in the currency chosen in its preferences; this is that
        /// currency's rate (€: 1.1641 — 429,516 is FM's "€500K"). 1 = written as FM holds it.
        /// </summary>
        public static double FeeRate = 1;

        /// <summary>
        /// The fee as FM shows it: converted, then rounded in FM's own steps — 5K below 250K ("€245K"),
        /// 25K below 1M ("€725K"), 0.1M below 10M ("€1.6M"), 0.5M above. shownScreenFee in the app.
        /// </summary>
        public static string? FeeText(double? fee)
        {
            if (fee is not double f || f <= 0) return null;
            var shown = f * FeeRate;
            if (FeeRate != 1 && shown >= 1000)
            {
                var unit = shown < 100_000 ? Math.Pow(10, Math.Floor(Math.Log10(shown)) - 2)
                    : shown < 250_000 ? 5_000 : shown < 1_000_000 ? 25_000 : shown < 10_000_000 ? 100_000 : 500_000;
                shown = Math.Round(shown / unit, MidpointRounding.AwayFromZero) * unit;
            }
            return SquadParser.FormatFee(shown);
        }

        /// <summary>
        /// The amount a move's row shows ("€2.3M" → 2,300,000), so a total adds up to the rows under it
        /// whatever rate or rounding they were written with. 0 for a loan or a free move.
        /// </summary>
        public static double ShownFee(StoredTransfer t)
        {
            if (t.Loan) return 0;
            var m = System.Text.RegularExpressions.Regex.Match(t.FeeText ?? FeeText(t.Fee) ?? "", @"^€([\d.]+)([KM]?)$");
            if (!m.Success || !double.TryParse(m.Groups[1].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v)) return 0;
            return v * (m.Groups[2].Value switch { "M" => 1_000_000, "K" => 1_000, _ => 1 });
        }

        /// <summary>
        /// Every kept fee written again from the amount FM holds — after the currency rate or the
        /// rounding changed, the stored texts would otherwise stay as they were first written.
        /// True when a text changed.
        /// </summary>
        public static bool RefreshFeeTexts(History h, string gameVersion)
        {
            // Only the saves of the FM that is running: the rate is that game's currency.
            var saves = new HashSet<string>(h.Saves.Where(s => s.GameVersion == gameVersion).Select(s => s.Key));
            var changed = false;
            foreach (var t in h.Transfers)
            {
                if (!saves.Contains(t.SaveKey) || t.Fee is not double f || f <= 0) continue;
                var text = FeeText(f);
                if (text == t.FeeText) continue;
                t.FeeText = text;
                changed = true;
            }
            return changed;
        }

        /// <summary>
        /// Whose Transfer History this is (0.23.14). FM27's screen names no club — any club's list read
        /// like ours, and the user's Tracker filled with other clubs' signings. The rows decide: a list
        /// with a move from / to OUR club is another club's (ours never names us), and once the save
        /// knows 11 players (its squad, former players, who played) a quarter of the list — one at
        /// least — must be among them. A save that knows fewer can't tell and keeps the list.
        /// </summary>
        public static bool TransfersLookOurs(History h, string saveKey, IEnumerable<(string Name, string? FullName, string? Club)> rows)
        {
            var list = rows.ToList();
            if (list.Count == 0) return true;
            var club = h.Saves.FirstOrDefault(x => x.Key == saveKey)?.Club;
            if (!string.IsNullOrEmpty(club) && list.Any(t => !string.IsNullOrEmpty(t.Club) && ClubKey.Same(t.Club!, club!))) return false;
            var names = new HashSet<string>();
            foreach (var sq in h.Squads.Where(x => x.SaveKey == saveKey))
                foreach (var p in sq.Players.Select(x => (x.Name, x.FullName)).Concat(sq.Former.Select(x => (x.Name, x.FullName))))
                {
                    if (Norm(p.Name).Length > 0) names.Add(Norm(p.Name));
                    if (p.FullName != null && Norm(p.FullName).Length > 0) names.Add(Norm(p.FullName));
                }
            // match rows carry a report's name — often the surname alone
            var played = new HashSet<string>();
            foreach (var p in h.Matches.Where(m => m.SaveKey == saveKey).SelectMany(m => m.Players))
            {
                if (Norm(p.Name).Length > 0) played.Add(Norm(p.Name));
                if (p.FullName != null && Norm(p.FullName).Length > 0) names.Add(Norm(p.FullName));
            }
            if (names.Count + played.Count < 11) return true;
            bool Hit(string? n)
            {
                var k = Norm(n);
                if (k.Length == 0) return false;
                if (names.Contains(k) || played.Contains(k)) return true;
                var last = k.Split(' ').Last();
                return last != k && played.Contains(last);
            }
            var hits = list.Count(t => Hit(t.Name) || Hit(t.FullName));
            return hits >= 1 && hits * 4 >= list.Count;
        }

        /// <summary>
        /// Takes out the transfers of other clubs' lists stored before 0.23.14: each read (rows
        /// stored in the same few seconds) is judged as a whole by <see cref="TransfersLookOurs"/>.
        /// Rows without a read time (an import) stay.
        /// </summary>
        public static int DropForeignTransfers(History h)
        {
            var gone = 0;
            foreach (var batch in h.Transfers.Where(t => t.ReadAt is { Length: >= 18 }).GroupBy(t => (t.SaveKey, t.ReadAt![..18])).ToList())
            {
                // judged without the squad's former list being fed by these very rows: names only
                if (TransfersLookOurs(h, batch.Key.SaveKey, batch.Select(t => (t.Name, t.FullName, t.Club)))) continue;
                foreach (var t in batch.ToList()) { h.Transfers.Remove(t); gone++; }
            }
            return gone;
        }

        public static StandingsResult ApplyTransfers(History h, string saveKey, TransferHistory screen, string? today)
        {
            var r = new StandingsResult();
            if (!TransfersLookOurs(h, saveKey, screen.Transfers.Select(t => (t.Name, t.FullName, t.Club))))
            {
                r.Status = "unchanged";
                r.Log = $"transfers: another club's list ({screen.Transfers.Count} moves, e.g. {screen.Transfers[0].Name}) — not stored";
                return r;
            }
            var season = screen.Season ?? Store.SeasonOf(today);
            var added = new List<StoredTransfer>();
            foreach (var t in screen.Transfers)
            {
                if (Known(h, saveKey, season, t))
                {
                    // Kept before the fee was converted: shown as FM shows it from now on.
                    foreach (var k in h.Transfers.Where(x => x.SaveKey == saveKey && x.Season == season && x.Fee == t.Fee && SamePlayer(x.Name, x.FullName, t.Name, t.FullName)))
                        k.FeeText = FeeText(k.Fee);
                    continue;
                }
                var s = new StoredTransfer
                {
                    SaveKey = saveKey, Season = season, Direction = t.Direction, Date = t.Date, Name = t.Name, FullName = t.FullName,
                    Club = t.Club, Fee = t.Fee, FeeText = FeeText(t.Fee), Loan = t.Loan, Type = t.Type,
                    ReadAt = DateTime.UtcNow.ToString("o"),
                };
                h.Transfers.Add(s);
                added.Add(s);
            }
            if (h.Squads.FirstOrDefault(x => x.SaveKey == saveKey) is { } squad) DropAway(h, squad, today);
            if (added.Count == 0)
            {
                r.Status = "unchanged";
                r.Log = $"transfers {season ?? "?"}: {screen.Transfers.Count} on screen, all kept already";
                return r;
            }
            r.Status = "done";
            r.Log = $"transfers {season ?? "?"}: {added.Count} new — " + string.Join(", ", added.Select(a => $"{a.Name} ({a.Type}{(a.Club != null ? $", {a.Club}" : "")})"));
            if (added.Count <= 3)
                foreach (var a in added) r.Toasts.Add(TransferToast(a));
            else
            {
                var ins = added.Where(a => a.Direction == "in").Select(a => a.Name).ToList();
                var outs = added.Where(a => a.Direction == "out").Select(a => a.Name).ToList();
                var parts = new List<string>();
                if (ins.Count > 0) parts.Add($"In ({ins.Count}): {List(ins)}");
                if (outs.Count > 0) parts.Add($"Out ({outs.Count}): {List(outs)}");
                r.Toasts.Add(($"{(season != null ? $"{season} t" : "T")}ransfers saved", string.Join(" · ", parts) + ".", "pos"));
            }
            return r;
        }

        /// <summary>"Signed: Gilberto Mora" / "From Tijuana · €7.92M".</summary>
        public static (string, string, string) TransferToast(StoredTransfer t)
        {
            var verb = t.Type switch
            {
                "Bought" => "Signed", "Free" => "Signed on a free", "Loan" => "Loaned in",
                "Sold" => "Sold", "Released" => "Released", "Loan Out" => "Loaned out", _ => t.Type,
            };
            var body = new List<string>();
            if (t.Club != null) body.Add((t.Direction == "in" ? "From " : "To ") + t.Club);
            if (t.FeeText != null) body.Add(t.FeeText);
            return ($"{verb}: {t.Name}", string.Join(" · ", body), t.Direction == "in" ? "pos" : "muted");
        }
    }
}
