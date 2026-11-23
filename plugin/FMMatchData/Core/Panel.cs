using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace FMMatchData.Core
{
    public sealed class PanelRow
    {
        public string Text = "";
        public string? Value;
        /// <summary>"pos" / "neg" / "muted" / "gold" or null.</summary>
        public string? Tone;
    }

    public sealed class PanelSection
    {
        public string Title = "";
        public List<PanelRow> Rows = new();
    }

    public sealed class PanelModel
    {
        public string Title = "", Subtitle = "";
        public Prediction? Forecast;
        public RealCard? Real;
        public List<PanelSection> Sections = new();
    }

    /// <summary>What the line-up screen shows: this save's view and the "All saves" view.</summary>
    public sealed class PanelPair
    {
        public PanelModel ThisSave = new();
        public PanelModel AllSaves = new();
    }

    /// <summary>
    /// Builds the panel from the local history — the same sections, wording and numbers as
    /// the app's src/gamePanel.ts (preMatchPanel / crossSavePanel), minus what only the app
    /// knows (the league table, formations, managers).
    /// </summary>
    public static class PanelBuilder
    {
        private static string VenueWord(string? v) => v == "home" ? "Home" : v == "away" ? "Away" : v == "neutral" ? "Neutral" : "";
        private static string Result(StoredMatch m) => m.GoalsFor > m.GoalsAgainst ? "W" : m.GoalsFor < m.GoalsAgainst ? "L" : "D";
        private static string ToneOf(string r) => r == "W" ? "pos" : r == "L" ? "neg" : "muted";
        private static string RecText(Rec r) => $"Played {r.Played} · W{r.Wins} D{r.Draws} L{r.Losses}";
        private static string F1(double x) => x.ToString("0.0", CultureInfo.InvariantCulture);
        private const string Brand = "FM Match Data";

        /// <summary>From the in-game date first ("2026/27"), so the app's "26/27 Season" and a match
        /// recorded here land in one season; the stored label only when there's no date.</summary>
        public static string? SeasonOf(StoredMatch m) => Store.SeasonOf(m.Date) ?? m.Season;

        public static PanelPair Build(History h, IEnumerable<RealRecord> real, string saveKey, string club, string opponent, string? venue, string? gameDate)
        {
            var clubKey = ClubKey.Of(club);
            var oppKey = ClubKey.Of(opponent);
            bool Ours(StoredMatch m) => ClubKey.Of(m.Club) == clubKey;

            var saveMatches = h.Matches.Where(m => m.SaveKey == saveKey && Ours(m)).ToList();
            var meetings = saveMatches.Where(m => ClubKey.Of(m.Opponent) == oppKey).ToList();
            var season = Store.SeasonOf(gameDate)
                ?? saveMatches.Select(SeasonOf).Where(s => s != null).OrderByDescending(s => s, StringComparer.Ordinal).FirstOrDefault();
            var thisSeason = saveMatches.Where(m => SeasonOf(m) == season)
                .OrderBy(m => m.Date ?? "", StringComparer.Ordinal).ThenBy(m => m.RecordedAt ?? "", StringComparer.Ordinal).ToList();

            // Every save of this club (FM26 and FM27 alike).
            var clubSaves = h.Saves.Where(s => ClubKey.Of(s.Club) == clubKey || s.Key == saveKey).Select(s => s.Key).ToHashSet();
            var allMeetings = h.Matches.Where(m => clubSaves.Contains(m.SaveKey) && Ours(m) && ClubKey.Of(m.Opponent) == oppKey).ToList();
            var allRec = Rec.Of(allMeetings);

            var realRow = real.FirstOrDefault(r => ClubKey.Of(r.TeamName) == clubKey && ClubKey.Of(r.Opponent) == oppKey);
            var card = RealWorld.Card(realRow, allRec);

            var report = PreMatch.Build(meetings, venue);
            // No forecast from nothing: with fewer than 3 matches this season and no meeting it would only be
            // the home / away baseline (an away trip to a lower-league side came out "45% loss").
            var prediction = thisSeason.Count < 3 && meetings.Count == 0
                ? null
                : Forecast.Predict(thisSeason, null, Array.Empty<TableRow>(), meetings, venue);
            var milestones = Milestones.Near(Milestones.Totals(saveMatches, thisSeason));

            return new PanelPair
            {
                ThisSave = ThisSave(club, opponent, venue, report, prediction, milestones, card),
                AllSaves = AllSaves(club, opponent, h, clubSaves, allMeetings, card),
            };
        }

        private static PanelModel ThisSave(string club, string opponent, string? venue, PreMatchReport r, Prediction? p, List<NearMilestone> milestones, RealCard? card)
        {
            var model = new PanelModel
            {
                Title = $"{club} vs {opponent}",
                Subtitle = string.Join(" · ", new[] { VenueWord(venue), Brand }.Where(x => x.Length > 0)),
                Forecast = p,
                Real = card,
            };
            if (r.Record.Played > 0)
            {
                var rows = new List<PanelRow> { new() { Text = RecText(r.Record), Value = $"{r.Record.GoalsFor}-{r.Record.GoalsAgainst}" } };
                if (r.AtVenue != null)
                    rows.Add(new() { Text = $"{VenueWord(r.AtVenueName)} · W{r.AtVenue.Wins} D{r.AtVenue.Draws} L{r.AtVenue.Losses}", Value = $"{r.AtVenue.GoalsFor}-{r.AtVenue.GoalsAgainst}", Tone = "muted" });
                foreach (var m in r.LastMeetings)
                {
                    var res = Result(m);
                    var text = string.Join(" · ", new[] { SeasonOf(m), m.Competition, VenueWord(m.Venue) }.Where(x => !string.IsNullOrEmpty(x)));
                    rows.Add(new() { Text = text.Length > 0 ? text : "Meeting", Value = $"{res} {m.GoalsFor}-{m.GoalsAgainst}", Tone = ToneOf(res) });
                }
                model.Sections.Add(new PanelSection { Title = "Head to head", Rows = rows });
            }
            else
            {
                model.Sections.Add(new PanelSection { Title = "Head to head", Rows = { new() { Text = $"First meeting with {opponent} in this save", Tone = "muted" } } });
            }
            if (r.DangerMen.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = "Their scorers vs you",
                    Rows = r.DangerMen.Select(d => new PanelRow { Text = d.Repeat ? $"{d.Scorer.Name} · more than once" : d.Scorer.Name, Value = d.Scorer.Goals.ToString(), Tone = "neg" }).ToList(),
                });
            if (r.OurBest.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = $"Your best vs {opponent}",
                    Rows = r.OurBest.Select(b => new PanelRow
                    {
                        Text = $"{b.Name} · {b.Apps} {(b.Apps == 1 ? "game" : "games")}" + (b.AvgRating is double a ? $" · avg {a.ToString("0.00", CultureInfo.InvariantCulture)}" : ""),
                        Value = $"{b.Goals}G {b.Assists}A",
                        Tone = "pos",
                    }).ToList(),
                });
            if (milestones.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = "Milestones within reach",
                    Rows = milestones.Select(m => new PanelRow { Text = m.Name, Value = Milestones.Describe(m), Tone = "gold" }).ToList(),
                });
            return model;
        }

        private static PanelModel AllSaves(string club, string opponent, History h, HashSet<string> clubSaves, List<StoredMatch> meetings, RealCard? card)
        {
            var saveOf = h.Saves.Where(s => clubSaves.Contains(s.Key)).ToDictionary(s => s.Key);
            var met = meetings.Select(m => m.SaveKey).Distinct().Where(saveOf.ContainsKey).ToList();
            var model = new PanelModel
            {
                Title = $"{club} vs {opponent} · all saves",
                Subtitle = $"{club} across {met.Count} {(met.Count == 1 ? "save" : "saves")} · {Brand}",
                Real = card,
            };
            if (meetings.Count == 0)
            {
                model.Sections.Add(new PanelSection { Title = "All saves", Rows = { new() { Text = $"{club} has never played {opponent} in any save", Tone = "muted" } } });
                return model;
            }
            var all = Rec.Of(meetings);
            var overall = new List<PanelRow>
            {
                new() { Text = RecText(all), Value = $"{all.GoalsFor}-{all.GoalsAgainst}" },
                new() { Text = $"{(int)Math.Floor((double)all.Wins / all.Played * 100 + 0.5)}% won", Tone = "muted" },
            };
            var versions = met.Select(k => saveOf[k].GameVersion).Distinct().OrderBy(v => v, StringComparer.Ordinal).ToList();
            if (versions.Count > 1)
                foreach (var v in versions)
                {
                    var vr = Rec.Of(meetings.Where(m => saveOf.TryGetValue(m.SaveKey, out var s) && s.GameVersion == v));
                    overall.Add(new() { Text = $"{v} · {RecText(vr)}", Value = $"{vr.GoalsFor}-{vr.GoalsAgainst}", Tone = "muted" });
                }
            model.Sections.Add(new PanelSection { Title = "All saves", Rows = overall });

            model.Sections.Add(new PanelSection
            {
                Title = "Save by save",
                Rows = met.Select(k => (s: saveOf[k], r: Rec.Of(meetings.Where(m => m.SaveKey == k))))
                    .OrderByDescending(x => x.r.Played).ThenBy(x => x.s.Name, StringComparer.Ordinal)
                    .Select(x => new PanelRow
                    {
                        Text = $"{x.s.Name} ({x.s.GameVersion}) · W{x.r.Wins} D{x.r.Draws} L{x.r.Losses}",
                        Value = $"{x.r.GoalsFor}-{x.r.GoalsAgainst}",
                        Tone = x.r.Wins > x.r.Losses ? "pos" : x.r.Wins < x.r.Losses ? "neg" : "muted",
                    }).ToList(),
            });

            string Where(StoredMatch m) => string.Join(" · ", new[] { saveOf.TryGetValue(m.SaveKey, out var s) ? s.Name : null, SeasonOf(m), m.Competition }.Where(x => !string.IsNullOrEmpty(x)));
            var extremes = new List<PanelRow>();
            var best = meetings.Where(m => m.GoalsFor > m.GoalsAgainst).OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).FirstOrDefault();
            var worst = meetings.Where(m => m.GoalsFor < m.GoalsAgainst).OrderBy(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsAgainst).FirstOrDefault();
            if (best != null) extremes.Add(new() { Text = $"Biggest win · {Where(best)}", Value = $"{best.GoalsFor}-{best.GoalsAgainst}", Tone = "pos" });
            if (worst != null) extremes.Add(new() { Text = $"Heaviest defeat · {Where(worst)}", Value = $"{worst.GoalsFor}-{worst.GoalsAgainst}", Tone = "neg" });
            if (extremes.Count > 0) model.Sections.Add(new PanelSection { Title = "Best and worst", Rows = extremes });

            var scorers = meetings.SelectMany(m => m.Players.Select(p => (m.SaveKey, p)))
                .GroupBy(x => x.p.Name)
                .Select(g => (Name: g.Key, Goals: g.Sum(x => x.p.Goals), Assists: g.Sum(x => x.p.Assists), Saves: g.Select(x => x.SaveKey).Distinct().Count()))
                .Where(x => x.Goals + x.Assists > 0)
                .OrderByDescending(x => x.Goals).ThenByDescending(x => x.Assists).ThenBy(x => x.Name, StringComparer.Ordinal).Take(6).ToList();
            if (scorers.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = $"Your scorers vs {opponent}",
                    Rows = scorers.Select(x => new PanelRow { Text = x.Saves > 1 ? $"{x.Name} · in {x.Saves} saves" : x.Name, Value = $"{x.Goals}G {x.Assists}A", Tone = "pos" }).ToList(),
                });
            var theirs = Scorers.Against(meetings).Take(5).ToList();
            if (theirs.Count > 0)
                model.Sections.Add(new PanelSection { Title = "Their scorers vs you", Rows = theirs.Select(t => new PanelRow { Text = t.Name, Value = t.Goals.ToString(), Tone = "neg" }).ToList() });

            model.Sections.Add(new PanelSection
            {
                Title = "Latest meetings",
                Rows = meetings.OrderByDescending(m => m.RecordedAt ?? "", StringComparer.Ordinal).ThenByDescending(m => m.Date ?? "", StringComparer.Ordinal).Take(6)
                    .Select(m =>
                    {
                        var res = Result(m);
                        var s = saveOf.TryGetValue(m.SaveKey, out var si) ? $"{si.Name} ({si.GameVersion})" : null;
                        return new PanelRow { Text = string.Join(" · ", new[] { s, SeasonOf(m), m.Competition }.Where(x => !string.IsNullOrEmpty(x))), Value = $"{res} {m.GoalsFor}-{m.GoalsAgainst}", Tone = ToneOf(res) };
                    }).ToList(),
            });
            return model;
        }
    }
}
