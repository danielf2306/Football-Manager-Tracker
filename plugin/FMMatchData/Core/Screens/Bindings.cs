using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace FMMatchData.Core.Screens
{
    /// <summary>One node of FM's UI binding tree: "path = value".</summary>
    public readonly struct BindingLine
    {
        public readonly string Path;
        public readonly string Value;
        public BindingLine(string path, string value) { Path = path; Value = value; }
    }

    /// <summary>FM's clickable name: the shown text, the full name from its tooltip and the link's object index.</summary>
    public sealed class LinkText
    {
        public string Display = "";
        public string? Full;
        public int? RefIndex;
    }

    /// <summary>
    /// C# port of the plumbing in src/pluginScreens.ts — the binding lines, FM's link
    /// blobs and packed dates. Pure; pinned to the TypeScript by plugin/FMMatchData.Tests
    /// (golden files written by scripts/pluginScreensGolden.ts).
    /// </summary>
    public static class Bindings
    {
        /// <summary>
        /// The lines worth keeping from a screen. Identical to SCREEN_LINE_FILTER in
        /// src/pluginScreens.ts and ScreenCapture.LineFilter in FMTrackerBridge
        /// (src/pluginScreensGolden.test.ts checks the first).
        /// </summary>
        public const string LineFilterPattern =
            @"(/MatchResult\d+/0/|AllPlayerStats|/tactic-positions\d+/[0-9A-F]+/2/5/(Person/UniqueId|PlayerIndex)$|(Home|Away)(Team)?Stats/|/table\d+/Items/|/Stages\d+/|StageName$|PanelTitle$|IsPanelActive$|game/CurrentGameDa(te|y)$|FixtureSchedule\d+/|/BindingVariables0/2/4/3/[0-9A-F]/0/6/3/[0-9A-F]+/6/Items/[0-9A-F]+/[0-9A-F]+/(_remap0/Fixture/FixtureDate|Team/Name|2/binding/MatchVenueShort|binding/HasResult|HasData1/binding/ResultLinkableNoSpaces|comp/ShortName)$|/playertable\d+/Items/[0-9A-F]+/(.*/)?(binding/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person/UniqueId|Team/IsHuman)$|selectedyeartest/(PropertyValue|DisplayValue)$|/PlayerStatsExpanded\d+/.*/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/binding/Name|\d+/3/Person/UniqueId)$|/TileVariables\d+/IsFixture\d+/items\d+/[0-9A-F]+/(ReportTeamSetter\d+/)?row/(TimeString|IncidentType|TeamSelectionIndex|Player/InitialSurname|Player2/InitialSurname)$|^\./[0-9a-f]{32}[0-9A-F]+/([0-9A-F]+/SpeakToVariables\d+/BindingVariables\d+/[0-9A-F]+/)?Fixture/(Result|FixtureDate)$|/Fixture/(PlayerOfTheMatch/Name|PlayerOfTheMatchRating|Stadium/NameForComp|Weather/WeatherWindDescriptionString)$|/(Home|Away)Team\d+/(Team/Name|Fixture/(Home|Away)TeamManager/Name)$|/0/comp/Name$|/(home|away)Stats/|/ishometeam$|/shotmapreference/Shots[A-Za-z]+$|/_remap\d+/(Home|Away)ShotMap$|/tactic-positions\d+/[0-9A-F]+/(Position/MatchRating|2/Position/(Player/ShirtName|SquadNumber|ScoredInMatch|RedCardedInMatch|MatchWasSubbedOn))$|/reportteamremapper[0-9A-F]+/StreamedTable[0-9A-F]+/Items/[0-9A-F]+/(binding/[A-Za-z]+|\d+/1/_remap0/InitialSurname)$|/Items/[0-9A-F]+/(binding/[A-Z][A-Za-z]+|[0-9A-F]+/binding/Name|[0-9A-F]+/2/3/1/Person/UniqueId|[0-9A-F]+/Player/SquadNumber)$|/group-table\d+/Items/[0-9A-F]+/([0-9A-F]+/)+(row/LeagueGames(Won|Drawn|Lost)|Team/LeagueTableName)$|^\./[0-9a-f]{32}[0-9A-F]+/\d+/\d+/SpeakToVariables\d+/BindingVariables\d+(?:/[0-9A-F]+){0,4}/comp/Name$|/items0/[0-9A-F]+/1/([0-9A-F]+/(Team/Name|_remap0/(Home|Away)Team)|row/(HomeScore|AwayScore|AggregateHomeScore|AggregateAwayScore|ScoreType|HomeResultType|AwayResultType)|is(Home|Away)TeamGreyedOut)$|/PlayerReportHeaderRemapper[^/]*/([0-9A-F]/Person/(Name|DateOfBirth|PositionCombinedStringLong|SquadNumber)|[0-9A-F]/[0-9A-F]+/(Nation/Name|Team/Name)|PictureTeamRemapper\d+/[0-9A-F]/1/Person/UniqueId)$|/table\d+/Team/Club/DomesticDivision/SeasonTransferInfo/SeasonTransfers(In|Out)Players$|/frame-\d+/Team/Name$|/(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day[0-9A-F]+/(EventsList\d+/(day/Date|items\d+/[0-9A-F]+/Event/(EventType|MatchVenueShort|TeamOpponent/AbbreviatedName|Competition/ShortName))|day/HasDayPassed)$)";

        public static readonly Regex LineFilter = new(LineFilterPattern, RegexOptions.Compiled | RegexOptions.CultureInvariant);

        /// <summary>"path = value" lines (a dump file, or what the plugin collected) → binding lines.</summary>
        public static List<BindingLine> Parse(IEnumerable<string> raw)
        {
            var output = new List<BindingLine>();
            foreach (var l in raw)
            {
                var line = l;
                if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                if (line.StartsWith("⚽ ")) line = line.Substring(2);
                var i = line.IndexOf(" = ", StringComparison.Ordinal);
                if (i < 0) continue;
                output.Add(new BindingLine(line.Substring(0, i), line.Substring(i + 3)));
            }
            return output;
        }

        public static List<BindingLine> Parse(string text) => Parse(Array.ConvertAll(text.Split('\n'), p => p.TrimEnd('\r')));

        // ── FM's clickable names ────────────────────────────────────────────
        // "<base64 link blob><display text>": the blob holds the link target (an object
        // index after "ferd") and the tooltip "Click to view <full name>['s profile]".

        private static readonly byte[] Click = Encoding.UTF8.GetBytes("Click to view ");
        private static readonly byte[] Ferd = Encoding.ASCII.GetBytes("ferd");
        private static readonly Regex B64Head = new(@"^[A-Za-z0-9+/]+={0,2}", RegexOptions.Compiled);
        private static readonly Regex ProfileTail = new(@"'s? profile$", RegexOptions.Compiled);

        private static readonly Regex RxScore = new(@"^(\D{0,12}?)\s*(\d+)\s*[-\u2013]\s*(\d+)(?!\d)(.*)$", RegexOptions.Compiled | RegexOptions.Singleline);
        private static readonly Regex RxTag = new(@"<[^>]*>", RegexOptions.Compiled);

        /// <summary>
        /// A report's result as FM shows it, home goals first: "2 - 1", "1 - 1 p" (a draw settled
        /// on penalties) or a match decided in extra time, which FM27 marks BEFORE the score
        /// ("e 2 - 1", seen in the user's game) — any mark before or after it is read past. A mark
        /// used to leave a report with no score. The C# side of parseReportResult.
        /// </summary>
        public static (int Home, int Away, bool Shootout)? ParseResult(string? raw)
        {
            if (string.IsNullOrEmpty(raw)) return null;
            var text = RxTag.Replace(DecodeLink(raw).Display, "").Trim();
            var m = RxScore.Match(text);
            if (!m.Success) return null;
            static bool ShootoutMark(string mark)
            {
                var letters = new string(mark.Where(char.IsLetter).ToArray()).ToLowerInvariant();
                return letters == "p" || letters == "aetp" || letters.StartsWith("pen");
            }
            return (int.Parse(m.Groups[2].Value), int.Parse(m.Groups[3].Value), ShootoutMark(m.Groups[1].Value) || ShootoutMark(m.Groups[4].Value));
        }

        /// <summary>A club / competition name as FM shows it, whatever link FM wrapped it in:
        /// "\u0001&lt;blob&gt;\u0002Maccabi Haifa\u0001", "&lt;blob&gt;Maccabi Haifa" or plain text.
        /// FM 27.2 binds Human/Team/Name in the first form, and the head-to-head panel's title
        /// showed the whole blob.</summary>
        public static string PlainName(string? value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            if (value.IndexOf('\u0001') >= 0 || value.IndexOf('\u0002') >= 0)
            {
                var parts = value.Split('\u0001', '\u0002').Select(p => p.Trim()).Where(p => p.Length > 0).ToList();
                return parts.Count == 0 ? "" : DecodeLink(parts[^1]).Display.Trim();
            }
            var shown = DecodeLink(value).Display;
            var m = Regex.Match(shown, @"^[A-Za-z0-9+/]{16,}={0,2}(?=[^A-Za-z0-9+/=])(.*)$");
            return (m.Success ? m.Groups[1].Value : shown).Trim();
        }

        public static LinkText DecodeLink(string value)
        {
            // As FM serialises it: \u0001<blob>\u0002<display>\u0001.
            if (value.Contains('\u0002'))
            {
                var parts = value.Replace("\u0001", "").Split('\u0002');
                var inner = DecodeLink(parts[0].Trim());
                return new LinkText { Display = (parts.Length > 1 ? parts[1] : "").Trim(), Full = inner.Full, RefIndex = inner.RefIndex };
            }
            value = value.Replace("\u0001", "");
            var plain = new LinkText { Display = value };
            var m = B64Head.Match(value);
            if (!m.Success || m.Value.Length < 16) return plain;
            var usable = m.Value.Length - m.Value.Length % 4;
            byte[] bytes;
            try { bytes = Convert.FromBase64String(m.Value.Substring(0, usable)); }
            catch { return plain; }
            var at = IndexOf(bytes, Click, 0);
            if (at < 4) return plain;
            var textLen = (long)BitConverter.ToUInt32(bytes, at - 4);
            var blobLen = at + textLen;
            var b64Len = (long)Math.Ceiling(blobLen / 3.0) * 4;
            if (b64Len > value.Length) return plain;
            var start = at + Click.Length;
            var end = (int)Math.Min(bytes.Length, blobLen);
            var full = end > start ? Encoding.UTF8.GetString(bytes, start, end - start) : "";
            full = ProfileTail.Replace(full, "");
            var ferd = IndexOf(bytes, Ferd, 0);
            int? refIndex = ferd >= 0 && ferd + 8 <= bytes.Length ? (int)(BitConverter.ToUInt32(bytes, ferd + 4) & 0xffffff) : null;
            return new LinkText { Display = value.Substring((int)b64Len).Trim(), Full = full.Length > 0 ? full : null, RefIndex = refIndex };
        }

        private static int IndexOf(byte[] hay, byte[] needle, int from)
        {
            for (var i = from; i <= hay.Length - needle.Length; i++)
            {
                var ok = true;
                for (var j = 0; j < needle.Length; j++) if (hay[i + j] != needle[j]) { ok = false; break; }
                if (ok) return i;
            }
            return -1;
        }

        private static readonly Regex Data1 = new(@"Data1\s*=\s*(\d+)", RegexOptions.Compiled);

        /// <summary>FM's packed date ("GameDate { Data1 = 265696317, … }") → "2027-02-21".</summary>
        public static string? DecodeGameDate(string? value)
        {
            var m = Data1.Match(value ?? "");
            if (!m.Success || !long.TryParse(m.Groups[1].Value, out var n) || n <= 0) return null;
            var year = n / 131072;
            var doy = (n / 256) & 0x1ff;
            if (year < 1900 || year > 2300 || doy < 1 || doy > 366) return null;
            return new DateTime((int)year, 1, 1).AddDays(doy - 1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        // ── small helpers shared by the screen parsers (the TypeScript's num / bool / round) ──

        /// <summary>JavaScript's Number(v) for the values FM binds; null when empty or not a number.</summary>
        public static double? Num(string? v)
        {
            if (string.IsNullOrEmpty(v)) return null;
            var s = v.Trim();
            if (s.Length == 0) return 0;
            return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && !double.IsInfinity(d) && !double.IsNaN(d) ? d : null;
        }

        public static int? Int(string? v) => Num(v) is double d ? (int)d : null;

        public static bool Bool(string? v) => v == "True";

        /// <summary>Math.round(x * 100) / 100 — JavaScript rounds .5 up, never to even.</summary>
        public static double Round2(double x) => Math.Floor(x * 100 + 0.5) / 100;

        public static bool IsPortal(string path) => path.StartsWith("./PortalScreen", StringComparison.Ordinal);

        /// <summary>parseInt(hex, 16).</summary>
        public static int Hex(string s) => int.Parse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture);

        /// <summary>The TypeScript's normName: accents, case and punctuation ignored.</summary>
        public static string NormName(string? x)
        {
            if (string.IsNullOrEmpty(x)) return "";
            var d = x.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(d.Length);
            foreach (var c in d) if (c < '̀' || c > 'ͯ') sb.Append(c);
            return Regex.Replace(sb.ToString().ToLowerInvariant(), "[^a-z0-9]+", " ").Trim();
        }

        private static readonly Regex InitialPrefix = new(@"^\p{Lu}\.\s+", RegexOptions.Compiled);

        /// <summary>"O. Glazer" → "Glazer", "Neta Lavi" → "Neta Lavi" (the name the app keys a player by).</summary>
        public static string AppName(string display) => InitialPrefix.Replace(display.Trim(), "").Trim();

        private static readonly Regex FirstAndRest = new(@"^(\p{L})\p{L}*[\s.]+(.+)$", RegexOptions.Compiled);

        /// <summary>"Daniel Fisher" → "D. Fisher"; "D. Fisher" and one-word names unchanged.</summary>
        public static string? InitialSurname(string full)
        {
            var t = full.Trim();
            if (t.Length == 0) return null;
            var m = FirstAndRest.Match(t);
            return m.Success && !Regex.IsMatch(t, @"^\p{Lu}\.\s") ? $"{m.Groups[1].Value.ToUpperInvariant()}. {m.Groups[2].Value.Trim()}" : t;
        }

        private static readonly Regex MinuteText = new(@"^(\d+)(?:\s*\+\s*(\d+))?", RegexOptions.Compiled);

        /// <summary>"10'" → 10, "45+2'" → 47.</summary>
        public static int? EventMinute(string? s)
        {
            var m = MinuteText.Match(s ?? "");
            return m.Success ? int.Parse(m.Groups[1].Value) + (m.Groups[2].Success ? int.Parse(m.Groups[2].Value) : 0) : null;
        }
    }
}
