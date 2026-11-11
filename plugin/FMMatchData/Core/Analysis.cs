using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace FMMatchData.Core
{
    // C# ports of the app's pure logic, so the standalone panel shows the same
    // numbers as the app: src/matchPrediction.ts (forecast, milestones),
    // src/preMatchReport.ts, src/crossSaveHistory.ts, src/realH2h.ts
    // (realWorldCard). Keep them in step; FMMatchData.Tests pins the outputs.

    public sealed class Rec
    {
        public int Played, Wins, Draws, Losses, GoalsFor, GoalsAgainst;

        public static Rec Of(IEnumerable<StoredMatch> ms)
        {
            var r = new Rec();
            foreach (var m in ms)
            {
                r.Played++;
                if (m.GoalsFor > m.GoalsAgainst) r.Wins++; else if (m.GoalsFor < m.GoalsAgainst) r.Losses++; else r.Draws++;
                r.GoalsFor += m.GoalsFor;
                r.GoalsAgainst += m.GoalsAgainst;
            }
            return r;
        }
    }

    public sealed class TableRow { public double Played, GoalsFor, GoalsAgainst; }

    public sealed class Prediction
    {
        public double OurGoals, TheirGoals;
        public int Win, Draw, Loss, ScoreFor, ScoreAgainst;
        public string Confidence = "low";
        public List<string> Basis = new();
    }

    public static class Forecast
    {
        private const double DefaultGoalsPerGame = 1.35, PriorGames = 5, HomeBoost = 1.12, AwayDamp = 0.89, H2HWeight = 0.2;
        private const int Recent = 6, MaxGoals = 10;

        /// <summary>JS Math.round(x * 10) / 10 (halves round up, not to even).</summary>
        public static double Round1(double x) => Math.Floor(x * 10 + 0.5) / 10;

        private static double Shrunk(double total, double games, double avg) => (total + PriorGames * avg) / (games + PriorGames);

        private static double[] Poisson(double lambda)
        {
            var p = new double[MaxGoals + 1];
            var term = Math.Exp(-lambda);
            for (var k = 0; k <= MaxGoals; k++) { p[k] = term; term = term * lambda / (k + 1); }
            return p;
        }

        /// <summary>Three whole percentages adding up to 100 (largest remainder, ties to the earlier).</summary>
        public static int[] Pct3(double a, double b, double c)
        {
            var total = a + b + c;
            if (total <= 0) return new[] { 0, 0, 0 };
            var raw = new[] { a / total * 100, b / total * 100, c / total * 100 };
            var outp = raw.Select(x => (int)Math.Floor(x)).ToArray();
            var left = 100 - outp.Sum();
            foreach (var i in Enumerable.Range(0, 3).OrderByDescending(i => raw[i] - Math.Floor(raw[i])).ThenBy(i => i))
            {
                if (left <= 0) break;
                outp[i]++; left--;
            }
            return outp;
        }

        /// <param name="ours">Our matches this season, oldest first.</param>
        public static Prediction Predict(IList<StoredMatch> ours, TableRow? theirRow, IList<TableRow> leagueRows, IList<StoredMatch> meetings, string? venue)
        {
            var p = new Prediction();
            var played = leagueRows.Sum(r => r.Played);
            var scored = leagueRows.Sum(r => r.GoalsFor);
            var avg = played >= 10 && scored > 0 ? scored / played : DefaultGoalsPerGame;
            if (played >= 10) p.Basis.Add($"League average {Round1(avg).ToString(CultureInfo.InvariantCulture)} goals per team per game");

            double gf = 0, ga = 0, games = 0;
            for (var i = 0; i < ours.Count; i++)
            {
                var w = i >= ours.Count - Recent ? 2 : 1;
                gf += w * ours[i].GoalsFor; ga += w * ours[i].GoalsAgainst; games += w;
            }
            var ourAttack = Shrunk(gf, games, avg) / avg;
            var ourDefence = Shrunk(ga, games, avg) / avg;
            if (ours.Count > 0) p.Basis.Add($"Our {ours.Count} {(ours.Count == 1 ? "match" : "matches")} this season (the last {Math.Min(Recent, ours.Count)} count double)");

            var theirGames = theirRow?.Played ?? 0;
            var theirAttack = theirRow != null ? Shrunk(theirRow.GoalsFor, theirGames, avg) / avg : 1;
            var theirDefence = theirRow != null ? Shrunk(theirRow.GoalsAgainst, theirGames, avg) / avg : 1;
            if (theirRow != null && theirGames > 0) p.Basis.Add($"Their league record: {theirRow.GoalsFor} scored, {theirRow.GoalsAgainst} conceded in {theirGames}");

            var venueUs = venue == "home" ? HomeBoost : venue == "away" ? AwayDamp : 1;
            var venueThem = venue == "home" ? AwayDamp : venue == "away" ? HomeBoost : 1;
            if (venue == "home" || venue == "away") p.Basis.Add(venue == "home" ? "Home advantage" : "Playing away");

            var lUs = avg * ourAttack * theirDefence * venueUs;
            var lThem = avg * theirAttack * ourDefence * venueThem;
            if (meetings.Count >= 2)
            {
                var n = meetings.Count;
                lUs = (1 - H2HWeight) * lUs + H2HWeight * meetings.Sum(m => (double)m.GoalsFor) / n;
                lThem = (1 - H2HWeight) * lThem + H2HWeight * meetings.Sum(m => (double)m.GoalsAgainst) / n;
                p.Basis.Add($"{n} past meetings");
            }
            lUs = Math.Clamp(lUs, 0.2, 4.5);
            lThem = Math.Clamp(lThem, 0.2, 4.5);

            var pUs = Poisson(lUs);
            var pThem = Poisson(lThem);
            double win = 0, draw = 0, loss = 0, best = -1;
            for (var a = 0; a <= MaxGoals; a++)
                for (var b = 0; b <= MaxGoals; b++)
                {
                    var x = pUs[a] * pThem[b];
                    if (a > b) win += x; else if (a == b) draw += x; else loss += x;
                    if (x > best) { best = x; p.ScoreFor = a; p.ScoreAgainst = b; }
                }
            var pct = Pct3(win, draw, loss);
            p.Win = pct[0]; p.Draw = pct[1]; p.Loss = pct[2];
            p.OurGoals = Round1(lUs);
            p.TheirGoals = Round1(lThem);
            p.Confidence = ours.Count >= 8 && theirGames >= 5 ? "high"
                : ours.Count >= 3 && (theirGames >= 3 || meetings.Count >= 2) ? "medium"
                : "low";
            return p;
        }
    }

    public sealed class Tally { public string Name = ""; public int Goals; }

    public static class Scorers
    {
        private static string Key(string s)
        {
            var d = s.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder();
            foreach (var ch in d) if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark) sb.Append(ch);
            return string.Join(" ", sb.ToString().Trim().ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        }

        /// <summary>Their goals against us by scorer (accents / case ignored, the commonest spelling shown), most first.</summary>
        public static List<Tally> Against(IEnumerable<StoredMatch> meetings)
        {
            var by = new Dictionary<string, (int goals, Dictionary<string, int> spellings)>();
            foreach (var m in meetings)
                foreach (var name in m.TheirScorers.Where(n => !string.IsNullOrWhiteSpace(n)))
                {
                    var k = Key(name);
                    if (!by.TryGetValue(k, out var e)) e = (0, new Dictionary<string, int>());
                    e.spellings[name.Trim()] = e.spellings.TryGetValue(name.Trim(), out var c) ? c + 1 : 1;
                    by[k] = (e.goals + 1, e.spellings);
                }
            return by.Values
                .Select(v => new Tally { Name = v.spellings.OrderByDescending(s => s.Value).ThenBy(s => s.Key, StringComparer.Ordinal).First().Key, Goals = v.goals })
                .OrderByDescending(t => t.Goals).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
        }
    }

    public sealed class BestPlayer { public string Name = ""; public int Apps, Goals, Assists; public double? AvgRating; }

    public sealed class PreMatchReport
    {
        public Rec Record = new();
        public Rec? AtVenue;
        public string? AtVenueName;
        public List<StoredMatch> LastMeetings = new();
        public List<(Tally Scorer, bool Repeat)> DangerMen = new();
        public List<BestPlayer> OurBest = new();
    }

    public static class PreMatch
    {
        /// <summary>Newest first: the in-game date, then when it was recorded.</summary>
        public static IEnumerable<StoredMatch> NewestFirst(IEnumerable<StoredMatch> ms) =>
            ms.OrderByDescending(m => m.Date ?? "", StringComparer.Ordinal).ThenByDescending(m => m.RecordedAt ?? "", StringComparer.Ordinal);

        public static PreMatchReport Build(IList<StoredMatch> meetings, string? venue)
        {
            var r = new PreMatchReport { Record = Rec.Of(meetings) };
            var sorted = NewestFirst(meetings).ToList();
            if (venue == "home" || venue == "away")
            {
                var at = meetings.Where(m => m.Venue == venue).ToList();
                if (at.Count > 0) { r.AtVenue = Rec.Of(at); r.AtVenueName = venue; }
            }
            r.LastMeetings = sorted.Take(5).ToList();
            r.DangerMen = Scorers.Against(meetings).Take(5).Select(t => (t, t.Goals >= 2)).ToList();

            var ours = new Dictionary<string, (BestPlayer p, List<double> ratings)>();
            foreach (var p in meetings.SelectMany(m => m.Players))
            {
                if (!ours.TryGetValue(p.Name, out var e)) e = (new BestPlayer { Name = p.Name }, new List<double>());
                e.p.Apps++; e.p.Goals += p.Goals; e.p.Assists += p.Assists;
                if (p.Rating is double rt && rt > 0) e.ratings.Add(rt);
                ours[p.Name] = e;
            }
            r.OurBest = ours.Values
                .Select(e => { e.p.AvgRating = e.ratings.Count > 0 ? Math.Floor(e.ratings.Average() * 100 + 0.5) / 100 : null; return e.p; })
                .Where(p => p.Goals + p.Assists > 0 || p.AvgRating != null)
                .OrderByDescending(p => p.Goals + p.Assists).ThenByDescending(p => p.AvgRating ?? 0).ThenBy(p => p.Name, StringComparer.Ordinal)
                .Take(5).ToList();
            return r;
        }
    }

    public sealed class NearMilestone { public string Name = "", Type = ""; public int Target, Current, Needed; }

    public static class Milestones
    {
        public static readonly int[] Goals = { 10, 15, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500 };
        public static readonly int[] Assists = { 10, 15, 20, 25, 50, 75, 100, 150, 200 };
        public static readonly int[] Apps = { 25, 50, 100, 150, 200, 250, 300, 400, 500 };

        /// <summary>Players one step from a career milestone with the club, closest first.</summary>
        public static List<NearMilestone> Near(IEnumerable<(string Name, int Goals, int Assists, int Apps)> players, int limit = 6)
        {
            var outp = new List<NearMilestone>();
            void Check(string name, string type, int current, int[] list, int reach)
            {
                var target = list.FirstOrDefault(t => t > current);
                if (target == 0) return;
                if (target - current <= reach) outp.Add(new NearMilestone { Name = name, Type = type, Target = target, Current = current, Needed = target - current });
            }
            foreach (var p in players)
            {
                Check(p.Name, "goals", p.Goals, Goals, 2);
                Check(p.Name, "assists", p.Assists, Assists, 2);
                Check(p.Name, "apps", p.Apps, Apps, 1);
            }
            return outp.OrderBy(m => m.Needed).ThenByDescending(m => m.Target).ThenBy(m => m.Name, StringComparer.Ordinal).Take(limit).ToList();
        }

        public static string Describe(NearMilestone m)
        {
            if (m.Type == "apps") return $"next game is his {m.Target}th appearance";
            var word = m.Type == "goals" ? (m.Needed == 1 ? "goal" : "goals") : (m.Needed == 1 ? "assist" : "assists");
            return $"{m.Needed} {word} from {m.Target}";
        }

        /// <summary>Career totals with the club in one save, for everyone who has played this season.</summary>
        public static IEnumerable<(string Name, int Goals, int Assists, int Apps)> Totals(IEnumerable<StoredMatch> saveMatches, IEnumerable<StoredMatch> thisSeason)
        {
            var current = new HashSet<string>(thisSeason.SelectMany(m => m.Players).Select(p => p.Name));
            return saveMatches.SelectMany(m => m.Players)
                .Where(p => current.Contains(p.Name))
                .GroupBy(p => p.Name)
                .Select(g => (g.Key, g.Sum(p => p.Goals), g.Sum(p => p.Assists), g.Count()));
        }
    }

    public sealed class RealCard
    {
        public int Played, Wins, Draws, Losses, PctW, PctD, PctL, RealWinPct;
        public string? Goals, Scope, AsOf, Confidence, Note, Delta;
        public Rec? Fm, Combined;
        public int? FmWinPct;
        public string? CombinedGoals;
    }

    public static class RealWorld
    {
        private static readonly string[] Months = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };

        /// <summary>"2026-11-06" → "6 Nov 2026", "2026-05" → "May 2026", "2022" → "2022".</summary>
        public static string? AsOfLabel(string? asOf)
        {
            if (string.IsNullOrEmpty(asOf)) return null;
            var m = System.Text.RegularExpressions.Regex.Match(asOf, @"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$");
            if (!m.Success) return asOf;
            if (!m.Groups[2].Success) return m.Groups[1].Value;
            var mo = int.Parse(m.Groups[2].Value);
            if (mo < 1 || mo > 12) return m.Groups[1].Value;
            return m.Groups[3].Success ? $"{int.Parse(m.Groups[3].Value)} {Months[mo - 1]} {m.Groups[1].Value}" : $"{Months[mo - 1]} {m.Groups[1].Value}";
        }

        /// <summary>The "All-time · real world" card: the real record and, on top, the FM meetings.</summary>
        public static RealCard? Card(RealRecord? real, Rec? fm)
        {
            if (real?.Wins == null || real.Draws == null || real.Losses == null) return null;
            int w = real.Wins.Value, d = real.Draws.Value, l = real.Losses.Value;
            var pct = Forecast.Pct3(w, d, l);
            var c = new RealCard
            {
                Played = w + d + l, Wins = w, Draws = d, Losses = l, PctW = pct[0], PctD = pct[1], PctL = pct[2], RealWinPct = pct[0],
                Goals = real.GoalsFor != null && real.GoalsAgainst != null ? $"{real.GoalsFor}–{real.GoalsAgainst}" : null,
                Scope = string.IsNullOrEmpty(real.Scope) ? null : char.ToUpperInvariant(real.Scope[0]) + real.Scope.Substring(1),
                AsOf = AsOfLabel(real.AsOf),
                Confidence = real.IsUserEdited != 0 ? "user" : real.Confidence,
                Note = real.SourceNote,
            };
            if (fm != null && fm.Played > 0)
            {
                c.Fm = fm;
                c.Combined = new Rec { Played = c.Played + fm.Played, Wins = w + fm.Wins, Draws = d + fm.Draws, Losses = l + fm.Losses };
                if (real.GoalsFor != null && real.GoalsAgainst != null) c.CombinedGoals = $"{real.GoalsFor + fm.GoalsFor}–{real.GoalsAgainst + fm.GoalsAgainst}";
                var parts = new List<string>();
                if (fm.Wins > 0) parts.Add($"+{fm.Wins} W");
                if (fm.Draws > 0) parts.Add($"+{fm.Draws} D");
                if (fm.Losses > 0) parts.Add($"+{fm.Losses} L");
                c.Delta = parts.Count > 0 ? string.Join(" · ", parts) : null;
                c.FmWinPct = (int)Math.Floor((double)fm.Wins / fm.Played * 100 + 0.5);
            }
            return c;
        }
    }
}
