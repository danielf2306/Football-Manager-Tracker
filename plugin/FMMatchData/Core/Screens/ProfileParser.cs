using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Screens
{
    /// <summary>A player's profile screen, as FM27 shows its header (fixture fm27-player-profile-dasa).</summary>
    public sealed class ScreenProfile
    {
        public long FmId;
        /// <summary>As FM shows him ("Eli Dasa").</summary>
        public string Name = "";
        /// <summary>From the link's tooltip ("Elazar Dasa").</summary>
        public string? FullName;
        public string? BirthDate;
        public int? Age;
        public string? Nation;
        /// <summary>As FM writes it: "Defender/Wing-Back (Right)".</summary>
        public string? PositionsText;
        /// <summary>The app's codes, FM's (pitch) order.</summary>
        public List<string> Positions = new();
        public int? Shirt;
        public int? Height;
        public string? Club;
        public string? ContractEnd;
        public string? Wage;
        public string? Value;
        public string? RightFoot, LeftFoot;
        public string? Caps;
    }

    /// <summary>One row of a Medical Centre list (FM27's "Nearing return" table, or any list carrying an injury).</summary>
    public sealed class ScreenInjury
    {
        public long FmId;
        public string Name = "";
        public string? FullName;
        public string Description = "";
        /// <summary>"5 months".</summary>
        public string? Duration;
        /// <summary>FM's estimate, "6 - 8 months".</summary>
        public string? Expected;
        public int? ReturnDays;
        public int? Severity;
        /// <summary>FM marks the time missed "(Current Injury)" — a past injury's row doesn't.</summary>
        public bool Marked;
    }

    /// <summary>
    /// The player profile and Medical Centre screens — read by FM Match Data only (the app's
    /// server never saw them), so they have their own line filter: <see cref="ExtraFilter"/>.
    /// </summary>
    public static class ProfileParser
    {
        /// <summary>The lines these parsers need, beyond Bindings.LineFilter (which must stay the app's).</summary>
        public const string ExtraFilterPattern =
            @"(/PlayerReportHeaderRemapper[^/]*/([0-9A-F]/Person/(Name|DateOfBirth|Age|PositionCombinedStringLong|SquadNumber|FullContract/EndDateDescription|FullContract/Wage/DisplayValue|InternationalSeniorCapsAndGoalsString)|[0-9A-F]/[0-9A-F]+/(Nation/Name|Team/Name|Person/TransferValueRange/TransferValueRangeString)|PictureTeamRemapper\d+/[0-9A-F]/1/Person/UniqueId)$|/Person/Height$|/(Right|Left)FootednessString$|/Items/[0-9A-F]+/(.*/)?(InjuryDescription|injurytimemissed|InjuryDurationShort|InjuryReturnDays|InjurySeverity|binding/Name|primarytext|Person/UniqueId)$|/table\d+/(Items/[0-9A-F]+/(binding/(Date|Fee|IsOnLoan)|\w+/1/Club/ShortName)|Team/Club/DomesticDivision/SeasonTransferInfo/SeasonTransfers(In|Out)Players)$|/selectedyeartest/(DisplayValue|PropertyValue)$|/Team/(LeagueTableName|Name)$|/items0/[0-9A-F]+/row/(ShortName|LeagueTableColorGroupId)$)";

        public static readonly Regex ExtraFilter = new(ExtraFilterPattern, RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex Header = new(@"^(.*/PlayerReportHeaderRemapper[^/]*)/(.*)$", RegexOptions.Compiled);
        /// <summary>The header's own level ("3/" before an FM27 update, "4/" after) and what follows it.</summary>
        private static readonly Regex LevelRx = new(@"^[0-9A-F]/(.*)$", RegexOptions.Compiled);

        public static ScreenProfile? ParseProfile(List<BindingLine> lines)
        {
            string? root = null;
            var f = new Dictionary<string, string>();
            foreach (var l in lines)
            {
                var m = Header.Match(l.Path);
                if (!m.Success) continue;
                root ??= m.Groups[1].Value;
                if (m.Groups[1].Value != root) continue;
                var rest = m.Groups[2].Value;
                // The header's own level was 3 until an FM27 update made it 4 (fixture
                // fm27-player-profile-brazao): "<L>/Person/Name" is read for any one-digit level.
                var lv = LevelRx.Match(rest);
                var own = lv.Success ? lv.Groups[1].Value : null;
                string? key = rest switch
                {
                    _ when Regex.IsMatch(rest, @"^PictureTeamRemapper\d+/[0-9A-F]/1/Person/UniqueId$") => "id",
                    _ when own == "Person/Name" => "name",
                    _ when own == "Person/DateOfBirth" => "dob",
                    _ when own == "Person/Age" => "age",
                    _ when own == "Person/PositionCombinedStringLong" => "positions",
                    _ when own == "Person/SquadNumber" => "shirt",
                    _ when own == "Person/FullContract/EndDateDescription" => "contract",
                    _ when own == "Person/FullContract/Wage/DisplayValue" => "wage",
                    _ when own == "Person/InternationalSeniorCapsAndGoalsString" => "caps",
                    _ when Regex.IsMatch(rest, @"^[0-9A-F]/[0-9A-F]+/Nation/Name$") => "nation",
                    _ when Regex.IsMatch(rest, @"^[0-9A-F]/[0-9A-F]+/Team/Name$") => "club",
                    _ when rest.EndsWith("TransferValueRange/TransferValueRangeString", StringComparison.Ordinal) => "value",
                    _ => null,
                };
                if (key != null && !f.ContainsKey(key)) f[key] = l.Value;
            }
            if (root == null || !f.TryGetValue("id", out var idText) || Num(idText) is not double id || id <= 0 || !f.TryGetValue("name", out var nameText)) return null;
            var link = DecodeLink(nameText);
            if (link.Display.Length == 0) return null;
            // The rest of the screen under the same card: height, feet (attribute tab).
            var card = root.Split('/').Take(2).Aggregate((a, b) => a + "/" + b);
            string? Under(string suffix) => lines.FirstOrDefault(l => l.Path.StartsWith(card, StringComparison.Ordinal) && !l.Path.Contains("/Items/") && l.Path.EndsWith(suffix, StringComparison.Ordinal)).Value;
            var p = new ScreenProfile
            {
                FmId = (long)id,
                Name = link.Display,
                FullName = link.Full,
                BirthDate = DecodeGameDate(f.GetValueOrDefault("dob")),
                Age = Int(f.GetValueOrDefault("age")),
                Nation = f.TryGetValue("nation", out var n) ? NonEmpty(DecodeLink(n).Display) : null,
                PositionsText = NonEmpty(f.GetValueOrDefault("positions")),
                Shirt = Int(f.GetValueOrDefault("shirt")) is int s && s > 0 ? s : null,
                Height = Int(Under("/Person/Height")) is int h && h > 100 && h < 230 ? h : null,
                Club = f.TryGetValue("club", out var c) ? NonEmpty(DecodeLink(c).Display) : null,
                ContractEnd = NonEmpty(f.GetValueOrDefault("contract")),
                Wage = NonEmpty(f.GetValueOrDefault("wage")),
                Value = NonEmpty(f.GetValueOrDefault("value")),
                Caps = NonEmpty(f.GetValueOrDefault("caps")),
                RightFoot = NonEmpty(Under("RightFootednessString")),
                LeftFoot = NonEmpty(Under("LeftFootednessString")),
            };
            p.Positions = LongPositions(p.PositionsText);
            return p;
        }

        private static string? NonEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s!.Trim();

        private static readonly (string Word, string Code)[] Roles =
        {
            ("Goalkeeper", "GK"), ("Defensive Midfielder", "DM"), ("Attacking Midfielder", "AM"), ("Wing-Back", "WB"),
            ("Defender", "D"), ("Midfielder", "M"), ("Striker", "ST"), ("Forward", "ST"),
        };

        /// <summary>
        /// FM's long position text → the app's codes, through the short form SquadParser.FmPositions reads:
        /// "Defender/Wing-Back (Right)" → "D/WB (R)" → RB, RWB; "Defender (Right, Centre), Defensive Midfielder" → RB, CB, CDM.
        /// </summary>
        public static List<string> LongPositions(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return new List<string>();
            var groups = new List<string>();
            foreach (Match g in Regex.Matches(text!, @"([^,(]+?)\s*(?:\(([^)]*)\))?\s*(?:,|$)"))
            {
                var roles = g.Groups[1].Value.Trim();
                if (roles.Length == 0) continue;
                var codes = roles.Split('/').Select(r => Roles.FirstOrDefault(x => x.Word.Equals(r.Trim(), StringComparison.OrdinalIgnoreCase)).Code).Where(c => c != null).ToList();
                if (codes.Count == 0) continue;
                var sides = string.Concat(Regex.Split(g.Groups[2].Value, @"[,/\s]+").Select(s => s.ToLowerInvariant() switch
                {
                    "right" => "R", "left" => "L", "centre" or "center" or "central" => "C", _ => "",
                }));
                groups.Add(string.Join("/", codes) + (sides.Length > 0 ? $" ({sides})" : ""));
            }
            return SquadParser.FmPositions(string.Join(", ", groups));
        }

        private static readonly Regex Row = new(@"^(.*?/Items/[0-9A-F]+)/(.*)$", RegexOptions.Compiled);

        /// <summary>Every list row that carries an injury: who, what, how long, FM's expected return.</summary>
        public static List<ScreenInjury> ParseInjuries(List<BindingLine> lines)
        {
            var rows = new Dictionary<string, List<BindingLine>>();
            var order = new List<string>();
            foreach (var l in lines)
            {
                var m = Row.Match(l.Path);
                if (!m.Success) continue;
                if (!rows.TryGetValue(m.Groups[1].Value, out var r)) { r = new(); rows[m.Groups[1].Value] = r; order.Add(m.Groups[1].Value); }
                r.Add(new BindingLine(m.Groups[2].Value, l.Value));
            }
            var output = new List<ScreenInjury>();
            foreach (var key in order)
            {
                var r = rows[key];
                string? V(Func<string, bool> pick) => r.FirstOrDefault(x => pick(x.Path)).Value;
                var description = V(p => p.EndsWith("/InjuryDescription", StringComparison.Ordinal) && !p.Contains("_remap"))
                    ?? V(p => p.EndsWith("/InjuryDescription", StringComparison.Ordinal));
                if (string.IsNullOrWhiteSpace(description)) continue;
                var id = Num(V(p => p.EndsWith("Person/UniqueId", StringComparison.Ordinal)));
                var nameRaw = V(p => p.EndsWith("binding/Name", StringComparison.Ordinal)) ?? V(p => p.EndsWith("primarytext", StringComparison.Ordinal));
                var link = nameRaw != null ? DecodeLink(nameRaw) : null;
                if (id is not double fm || fm <= 0 || link == null || link.Display.Length == 0) continue;
                var duration = V(p => p.EndsWith("/injurytimemissed", StringComparison.Ordinal)) ?? V(p => p.EndsWith("CurrentInjury/InjuryDuration", StringComparison.Ordinal));
                output.Add(new ScreenInjury
                {
                    FmId = (long)fm,
                    Name = link.Display,
                    FullName = link.Full,
                    Description = description!.Trim(),
                    Duration = duration != null ? Regex.Replace(duration, @"\s*\(Current Injury\)\s*$", "").Trim() : null,
                    Expected = NonEmpty(V(p => p.EndsWith("/InjuryDurationShort", StringComparison.Ordinal))),
                    ReturnDays = Int(V(p => p.EndsWith("/InjuryReturnDays", StringComparison.Ordinal))),
                    Severity = Int(V(p => p.EndsWith("/InjurySeverity", StringComparison.Ordinal) && !p.Contains("_remap"))),
                    Marked = duration != null && duration.IndexOf("(Current Injury)", StringComparison.OrdinalIgnoreCase) >= 0,
                });
            }
            return output;
        }
    }
}
