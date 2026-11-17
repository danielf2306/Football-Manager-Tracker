using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    public sealed class SquadPlayer
    {
        [JsonPropertyName("fmId")] public long FmId { get; set; }
        /// <summary>As the list shows him ("Omri Glazer", "Rayan").</summary>
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        /// <summary>From the link's tooltip.</summary>
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("shirtNumber")] public int? ShirtNumber { get; set; }
        /// <summary>The app's codes, in FM's (pitch) order.</summary>
        [JsonPropertyName("positions")] public List<string> Positions { get; set; } = new();
        /// <summary>As FM shows them: "D/WB (R), DM, M (C)".</summary>
        [JsonPropertyName("fmPositions")] public string? FmPositions { get; set; }
    }

    /// <summary>Squad → First Team, of the club you manage.</summary>
    public sealed class Squad
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "squad";
        [JsonPropertyName("players")] public List<SquadPlayer> Players { get; set; } = new();
        /// <summary>The club the list belongs to, as the screen around it names it (FM27) — null when it names none.</summary>
        [JsonPropertyName("team")] public string? Team { get; set; }
    }

    public sealed class ScreenTransfer
    {
        /// <summary>"in" or "out".</summary>
        [JsonPropertyName("direction")] public string Direction { get; set; } = "in";
        [JsonPropertyName("date")] public string? Date { get; set; }
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("fullName")] public string? FullName { get; set; }
        [JsonPropertyName("club")] public string? Club { get; set; }
        /// <summary>FM's raw amount; null = none shown.</summary>
        [JsonPropertyName("fee")] public double? Fee { get; set; }
        [JsonPropertyName("loan")] public bool Loan { get; set; }
        /// <summary>"Bought", "Free", "Loan", "Sold", "Released" or "Loan Out".</summary>
        [JsonPropertyName("type")] public string Type { get; set; } = "";
    }

    /// <summary>Transfers → Transfer History: one season's arrivals and departures.</summary>
    public sealed class TransferHistory
    {
        [JsonPropertyName("kind")] public string Kind { get; set; } = "transfers";
        /// <summary>"2026/27".</summary>
        [JsonPropertyName("season")] public string? Season { get; set; }
        [JsonPropertyName("year")] public int? Year { get; set; }
        [JsonPropertyName("transfers")] public List<ScreenTransfer> Transfers { get; set; } = new();
    }

    /// <summary>C# port of parseSquad / fmPositions / parseTransferHistory / formatScreenFee (src/pluginScreens.ts).</summary>
    public static class SquadParser
    {
        private static readonly Regex SquadRow = new(@"/playertable\d+/Items/([0-9A-F]+)/(.*)$", RegexOptions.Compiled);
        private static readonly Regex SquadKey = new(@"(?:^|/)(binding/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person/UniqueId|Team/IsHuman)$", RegexOptions.Compiled);

        /// <summary>Our squad list — only the human manager's team: another club's squad never touches ours.</summary>
        public static Squad? ParseSquad(List<BindingLine> lines)
        {
            var rows = new Dictionary<string, Dictionary<string, string>>();
            var order = new List<string>();
            var human = false;
            string? table = null;
            foreach (var l in lines)
            {
                var m = SquadRow.Match(l.Path);
                if (!m.Success) continue;
                table ??= l.Path.Substring(0, m.Index);
                var k = SquadKey.Match(m.Groups[2].Value);
                if (!k.Success) continue;
                var key = k.Groups[1].Value;
                if (key == "Team/IsHuman" && Bool(l.Value)) human = true;
                if (!rows.TryGetValue(m.Groups[1].Value, out var r)) { r = new(); rows[m.Groups[1].Value] = r; order.Add(m.Groups[1].Value); }
                if (!r.ContainsKey(key)) r[key] = l.Value;
            }
            if (!human) return null;
            var players = new List<SquadPlayer>();
            foreach (var id in order)
            {
                var r = rows[id];
                var fmId = Num(r.GetValueOrDefault("Person/UniqueId"));
                var link = r.TryGetValue("binding/Name", out var n) && n.Length > 0 ? DecodeLink(n) : null;
                if (fmId is not double f || f == 0 || link == null || link.Display.Length == 0) continue;
                var shirt = Num(r.GetValueOrDefault("SquadNumberBlankIfInvalid"));
                var pos = r.GetValueOrDefault("PositionCombinedString")?.Trim();
                if (string.IsNullOrEmpty(pos)) pos = null;
                players.Add(new SquadPlayer
                {
                    FmId = (long)f, Name = link.Display, FullName = link.Full,
                    ShirtNumber = shirt is double s && s > 0 ? (int)s : null,
                    Positions = FmPositions(pos), FmPositions = pos,
                });
            }
            return players.Count > 0 ? new Squad { Players = players, Team = ListTeam(lines, table) } : null;
        }

        /// <summary>
        /// Whose list it is: the nearest "…/Team/Name" above the table (FM27: the squad screen's
        /// frame, "…/frame-…/Team/Name" over "…/frame-…/frame-…/playertable7").
        /// </summary>
        private static string? ListTeam(List<BindingLine> lines, string? table)
        {
            if (table == null) return null;
            string? best = null; var depth = -1;
            foreach (var l in lines)
            {
                if (!l.Path.EndsWith("/Team/Name", StringComparison.Ordinal)) continue;
                var parent = l.Path.Substring(0, l.Path.Length - "/Team/Name".Length);
                if (parent.Length <= depth || !table.StartsWith(parent + "/", StringComparison.Ordinal)) continue;
                var name = DecodeLink(l.Value).Display;
                if (name.Length == 0) continue;
                best = name; depth = parent.Length;
            }
            return best;
        }

        private static readonly Dictionary<string, Dictionary<char, string>> PositionMap = new()
        {
            ["GK"] = new() { ['C'] = "GK" },
            ["D"] = new() { ['C'] = "CB", ['R'] = "RB", ['L'] = "LB" },
            ["WB"] = new() { ['R'] = "RWB", ['L'] = "LWB", ['C'] = "CDM" },
            ["DM"] = new() { ['C'] = "CDM", ['R'] = "CDM", ['L'] = "CDM" },
            ["M"] = new() { ['C'] = "CM", ['R'] = "RM", ['L'] = "LM" },
            ["AM"] = new() { ['C'] = "CAM", ['R'] = "RW", ['L'] = "LW" },
            ["ST"] = new() { ['C'] = "ST", ['R'] = "ST", ['L'] = "ST" },
        };
        private static readonly Regex PositionGroup = new(@"^([A-Z/]+)\s*(?:\(([RLC]+)\))?$", RegexOptions.Compiled);

        /// <summary>"D/WB (R), DM, M (C)" → RB, RWB, CDM, CM. FM lists positions in pitch order, not by preference.</summary>
        public static List<string> FmPositions(string? s)
        {
            var output = new List<string>();
            foreach (var group in (s ?? "").Split(','))
            {
                var m = PositionGroup.Match(group.Trim());
                if (!m.Success) continue;
                var sides = m.Groups[2].Success ? m.Groups[2].Value : "C";
                foreach (var role in m.Groups[1].Value.Split('/'))
                    foreach (var side in sides)
                        if (PositionMap.TryGetValue(role, out var bySide) && bySide.TryGetValue(side, out var code) && !output.Contains(code))
                            output.Add(code);
            }
            return output;
        }

        private static readonly Regex TransferRow = new(@"^(.*/table(\d+))/Items/([0-9A-F]+)/(.*)$", RegexOptions.Compiled);
        private static readonly Regex TransferKey = new(@"^(binding/(?:Date|Fee|IsOnLoan)|\d+/binding/Name|\w+/BindingRemapper1/Club/ShortName|\w+/1/Club/ShortName)$", RegexOptions.Compiled);
        private static readonly Regex SeasonPrefix = new(@"^Season\s+", RegexOptions.Compiled | RegexOptions.IgnoreCase);
        private static readonly Regex Fm27Direction = new(@"^(.*/table\d+)/Team/Club/DomesticDivision/SeasonTransferInfo/SeasonTransfers(In|Out)Players$", RegexOptions.Compiled);

        /// <summary>
        /// The season's arrivals and departures. FM26: the two tables under TransferHistoryTable, arrivals
        /// first. FM27 (fixture fm27-transfer-history, C# only) drops that level: each table says which it
        /// is (`table<n>/Team/…/SeasonTransfersInPlayers` / `…OutPlayers`) and the club sits at `<col>/1/Club`.
        /// </summary>
        public static TransferHistory? ParseTransferHistory(List<BindingLine> lines)
        {
            // FM27: the tables that name their direction. Other tables on the screen (a scouting tile) don't.
            var fm27 = new Dictionary<string, string>();
            foreach (var l in lines)
                if (Fm27Direction.Match(l.Path) is { Success: true } d) fm27[d.Groups[1].Value] = d.Groups[2].Value == "In" ? "in" : "out";
            var fm26 = fm27.Count == 0;

            var tables = new Dictionary<string, (int No, Dictionary<string, Dictionary<string, string>> Rows, List<string> Order)>();
            string? season = null;
            int? year = null;
            foreach (var l in lines)
            {
                if (fm26 && !l.Path.Contains("/TransferHistoryTable")) continue;
                if (l.Path.EndsWith("selectedyeartest/DisplayValue", StringComparison.Ordinal) && season == null)
                {
                    var s = SeasonPrefix.Replace(l.Value, "").Trim();
                    season = s.Length > 0 ? s : null;
                }
                if (l.Path.EndsWith("selectedyeartest/PropertyValue", StringComparison.Ordinal) && year == null && Num(l.Value) is double y) year = (int)y;
                var m = TransferRow.Match(l.Path);
                if (!m.Success) continue;
                var table = fm26 ? m.Groups[2].Value : m.Groups[1].Value;
                if (!fm26 && !fm27.ContainsKey(table)) continue;
                var k = TransferKey.Match(m.Groups[4].Value);
                if (!k.Success) continue;
                var key = k.Groups[1].Value;
                if (Regex.IsMatch(key, @"^\d+/binding/Name$")) key = "name";
                else if (key.EndsWith("/Club/ShortName", StringComparison.Ordinal)) key = "club";
                if (!tables.TryGetValue(table, out var t)) { t = (int.Parse(m.Groups[2].Value), new(), new()); tables[table] = t; }
                if (!t.Rows.TryGetValue(m.Groups[3].Value, out var r)) { r = new(); t.Rows[m.Groups[3].Value] = r; t.Order.Add(m.Groups[3].Value); }
                if (!r.ContainsKey(key)) r[key] = l.Value;
            }
            if (tables.Count == 0) return null;
            var transfers = new List<ScreenTransfer>();
            var i = 0;
            foreach (var name in fm26 ? tables.Keys.OrderBy(x => tables[x].No).Take(2) : tables.Keys.OrderBy(x => fm27[x], StringComparer.Ordinal))
            {
                var direction = fm26 ? (i++ == 0 ? "in" : "out") : fm27[name];
                var t = tables[name];
                foreach (var id in t.Order)
                {
                    var r = t.Rows[id];
                    var link = r.TryGetValue("name", out var n) && n.Length > 0 ? DecodeLink(n) : null;
                    if (link == null || link.Display.Length == 0) continue;
                    var loan = Bool(r.GetValueOrDefault("binding/IsOnLoan"));
                    var fee = Num(r.GetValueOrDefault("binding/Fee"));
                    var paid = fee is double f && f > 0;
                    var club = r.TryGetValue("club", out var c) && c.Length > 0 ? DecodeLink(c).Display : "";
                    transfers.Add(new ScreenTransfer
                    {
                        Direction = direction, Date = DecodeGameDate(r.GetValueOrDefault("binding/Date")),
                        Name = link.Display, FullName = link.Full, Club = club.Length > 0 ? club : null,
                        Fee = fee, Loan = loan,
                        Type = direction == "in" ? (loan ? "Loan" : paid ? "Bought" : "Free") : (loan ? "Loan Out" : paid ? "Sold" : "Released"),
                    });
                }
            }
            transfers = transfers.OrderBy(x => x.Date ?? "", StringComparer.Ordinal).ToList();
            return transfers.Count > 0 ? new TransferHistory { Season = season, Year = year, Transfers = transfers } : null;
        }

        /// <summary>4369499 → "€4.37M", 216992 → "€217K" — the app's fee strings.</summary>
        public static string? FormatFee(double? amount)
        {
            if (amount is not double a || a <= 0) return null;
            if (a >= 1_000_000) return "€" + (Math.Round(a / 1_000_000, 2, MidpointRounding.AwayFromZero)).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + "M";
            if (a >= 1_000) return "€" + Math.Round(a / 1_000, MidpointRounding.AwayFromZero).ToString("0", System.Globalization.CultureInfo.InvariantCulture) + "K";
            return "€" + a.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);
        }
    }
}
