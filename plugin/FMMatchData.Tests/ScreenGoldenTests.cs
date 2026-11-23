using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using FMMatchData.Core.Screens;
using Xunit;

/// <summary>
/// The C# screen parsers against what the app's TypeScript gives for the same real FM
/// screens (golden/*.json, written by src/pluginScreensGolden.ts from
/// src/__fixtures__/plugin-screens). null and a missing key count as the same — the
/// TypeScript leaves undefined keys out.
/// </summary>
public class ScreenGoldenTests
{
    public static string RepoRoot()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !Directory.Exists(Path.Combine(d.FullName, "src", "__fixtures__", "plugin-screens"))) d = d.Parent;
        return d?.FullName ?? throw new DirectoryNotFoundException("repository root (src/__fixtures__/plugin-screens) not found");
    }

    public static List<BindingLine> Fixture(string name)
    {
        using var gz = new GZipStream(File.OpenRead(Path.Combine(RepoRoot(), "src", "__fixtures__", "plugin-screens", name + ".txt.gz")), CompressionMode.Decompress);
        using var reader = new StreamReader(gz, Encoding.UTF8);
        return Bindings.Parse(reader.ReadToEnd());
    }

    public static IEnumerable<object[]> Names() =>
        Directory.GetFiles(Path.Combine(RepoRoot(), "plugin", "FMMatchData.Tests", "golden"), "*.json")
            .Select(f => new object[] { Path.GetFileNameWithoutExtension(f) }).OrderBy(x => (string)x[0]);

    private static readonly JsonSerializerOptions Json = new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private static readonly object CompetitionsGate = new();
    private static bool _competitionsLoaded;

    /// <summary>The app's competition names (Data/competitions.json, as the DLL embeds it).</summary>
    public static void LoadCompetitions()
    {
        lock (CompetitionsGate)
        {
            if (_competitionsLoaded) return;
            FMMatchData.Core.Competitions.Load(File.ReadAllText(Path.Combine(RepoRoot(), "plugin", "FMMatchData", "Data", "competitions.json")));
            _competitionsLoaded = true;
        }
    }

    [Theory]
    [MemberData(nameof(Names))]
    public void SameAsTheApp(string name)
    {
        LoadCompetitions();
        var lines = Fixture(name);
        var knockout = TableParser.ParseKnockoutRound(lines);
        var round = knockout != null ? FMMatchData.Core.Brackets.ScreenRound(knockout) : null;
        var bracket = round?.Ties != null ? FMMatchData.Core.Brackets.Normalize(round.Ties) : null;
        var report = ReportParser.Parse(lines);
        var stats = PlayerStatsParser.Parse(lines);
        var mine = new Dictionary<string, object?>
        {
            ["report"] = report,
            ["home"] = report != null ? ReportParser.ToMatch(report, "home") : null,
            ["away"] = report != null ? ReportParser.ToMatch(report, "away") : null,
            ["minutes"] = report?.Players.Select(p => ReportParser.PlayerMinutes(p, ReportParser.MatchLength(report))).ToList(),
            ["playerStats"] = stats,
            ["playerStatsMinutes"] = stats != null ? PlayerStatsParser.PlayerMinutes(stats).ToDictionary(kv => kv.Key.ToString(), kv => kv.Value) : null,
            ["tables"] = TableParser.ParseLeagueTables(lines),
            ["knockout"] = knockout,
            ["knockoutRound"] = round,
            ["bracket"] = bracket != null ? new Dictionary<string, object?> { ["ok"] = true, ["competition"] = round!.Competition, ["ties"] = bracket } : null,
            ["squad"] = SquadParser.ParseSquad(lines),
            ["transfers"] = SquadParser.ParseTransferHistory(lines),
            ["schedule"] = ScheduleParser.Parse(lines),
        };
        var actual = JsonNode.Parse(JsonSerializer.Serialize(mine, Json));
        var expected = JsonNode.Parse(File.ReadAllText(Path.Combine(RepoRoot(), "plugin", "FMMatchData.Tests", "golden", name + ".json")));
        var diffs = new List<string>();
        Compare(expected, actual, "$", diffs);
        Assert.True(diffs.Count == 0, $"{name}: {diffs.Count} differences\n" + string.Join("\n", diffs.Take(25)));
    }

    private static bool IsNull(JsonNode? n) => n == null || (n is JsonValue v && v.GetValueKind() == JsonValueKind.Null);

    public static void Compare(JsonNode? e, JsonNode? a, string at, List<string> diffs)
    {
        if (IsNull(e) || IsNull(a))
        {
            if (!(IsNull(e) && IsNull(a))) diffs.Add($"{at}: expected {e?.ToJsonString() ?? "null"}, got {a?.ToJsonString() ?? "null"}");
            return;
        }
        switch (e)
        {
            case JsonObject eo when a is JsonObject ao:
                foreach (var k in eo.Select(kv => kv.Key).Union(ao.Select(kv => kv.Key)))
                    Compare(eo.TryGetPropertyValue(k, out var ev) ? ev : null, ao.TryGetPropertyValue(k, out var av) ? av : null, $"{at}.{k}", diffs);
                return;
            case JsonArray ea when a is JsonArray aa:
                if (ea.Count != aa.Count) { diffs.Add($"{at}: {ea.Count} items expected, got {aa.Count}"); return; }
                for (var i = 0; i < ea.Count; i++) Compare(ea[i], aa[i], $"{at}[{i}]", diffs);
                return;
            case JsonValue ev when a is JsonValue av:
                if (ev.GetValueKind() == JsonValueKind.Number && av.GetValueKind() == JsonValueKind.Number)
                {
                    if (Math.Abs(ev.GetValue<double>() - av.GetValue<double>()) > 1e-9) diffs.Add($"{at}: expected {ev}, got {av}");
                    return;
                }
                if (ev.ToJsonString() != av.ToJsonString()) diffs.Add($"{at}: expected {ev.ToJsonString()}, got {av.ToJsonString()}");
                return;
            default:
                diffs.Add($"{at}: expected {e.ToJsonString()}, got {a.ToJsonString()}");
                return;
        }
    }
}
