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
        /// <summary>A second, quieter line under the text.</summary>
        public string? Sub;
        /// <summary>A meeting: the clubs as they were at home and away, with the score between them (Text says the same in words).</summary>
        public string? Home, Away, Score;
        /// <summary>The row is about this club — drawn beside its crest.</summary>
        public string? Club;
        /// <summary>The row is about a player — drawn beside his picture (FmId, else initials) and flag.</summary>
        public bool Player;
        public long? FmId;
        public string? Nation;
        /// <summary>His / the club's last results, oldest first ("WDWLW"); null = not a form row, "" = not known.</summary>
        public string? Form;
    }

    public sealed class PanelTile
    {
        public string Value = "", Label = "";
        public string? Sub, Tone;
    }

    /// <summary>One card of the panel: what it is, what it counts (Source), its figures, its rows, its caption.</summary>
    public sealed class PanelSection
    {
        public string Title = "";
        public string? Source, Note;
        public List<PanelTile> Tiles = new();
        public List<PanelRow> Rows = new();
    }

    /// <summary>The match the panel is about, home club first. What isn't known is said in Meta, never guessed.</summary>
    public sealed class PanelFixture
    {
        public string Home = "", Away = "";
        /// <summary>Competition, date (and kick-off), venue.</summary>
        public List<string> Meta = new();
    }

    public sealed class PanelModel
    {
        public string Title = "", Subtitle = "";
        public PanelFixture Fixture = new();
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
        private static string F2(double x) => (Math.Floor(x * 100 + 0.5) / 100).ToString("0.00", CultureInfo.InvariantCulture);
        private static string Count(int n, string one, string? many = null) => $"{n} {(n == 1 ? one : many ?? one + "s")}";
        /// <summary>"22 Nov 2026", or null when the date isn't known.</summary>
        private static string? Day(string? date) => date is { Length: >= 10 } ? RealWorld.AsOfLabel(date.Substring(0, 10)) : null;
        private static int WinPct(Rec r) => (int)Math.Floor((double)r.Wins / r.Played * 100 + 0.5);
        private static string? Join(params string?[] parts) { var x = parts.Where(p => !string.IsNullOrEmpty(p)).ToList(); return x.Count == 0 ? null : string.Join(" · ", x); }
        private const string Brand = "FM Match Data";

        /// <summary>From the in-game date first ("2026/27"), so the app's "26/27 Season" and a match
        /// recorded here land in one season; the stored label only when there's no date.</summary>
        public static string? SeasonOf(StoredMatch m) => Store.SeasonOf(m.Date) ?? m.Season;

        public static PanelPair Build(History h, IEnumerable<RealRecord> real, string saveKey, string club, string opponent, string? venue, string? gameDate, string? competition = null)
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

            var pair = new PanelPair
            {
                ThisSave = ThisSave(new View { H = h, SaveKey = saveKey, Club = club, Opponent = opponent, Venue = venue, Season = season, ThisSeason = thisSeason, AllMeetings = allRec, SavesMet = allMeetings.Select(m => m.SaveKey).Distinct().Count(), RealStored = realRow != null }, report, prediction, milestones, card),
                AllSaves = AllSaves(club, opponent, h, clubSaves, allMeetings, card, realRow != null),
            };
            pair.ThisSave.Fixture = pair.AllSaves.Fixture = FixtureOf(h, saveKey, club, opponent, oppKey, venue, gameDate, competition);
            return pair;
        }

        /// <summary>What this save's view is built from, beside the report.</summary>
        private sealed class View
        {
            public History H = null!;
            public string SaveKey = "", Club = "", Opponent = "";
            public string? Venue, Season;
            public List<StoredMatch> ThisSeason = new();
            public Rec AllMeetings = new();
            public int SavesMet;
            public bool RealStored;
        }

        /// <summary>What stands in a club's place while FM hasn't named it.</summary>
        public const string NoOpponent = "Opponent not named yet", NoClub = "Your club";

        /// <summary>
        /// The header: home club first, then competition, date and venue. The date comes from the save's
        /// stored fixture against this club at this venue (FM's schedule), never from today's date.
        /// </summary>
        private static PanelFixture FixtureOf(History h, string saveKey, string club, string opponent, string oppKey, string? venue, string? gameDate, string? competition)
        {
            var us = club.Length > 0 ? club : NoClub;
            var them = opponent.Length > 0 ? opponent : NoOpponent;
            var comp = Competitions.NormalizeOrNull(competition, gameDate);
            var f = opponent.Length == 0 ? null : h.Fixtures
                .Where(x => x.SaveKey == saveKey && ClubKey.Of(x.Opponent) == oppKey && (gameDate == null || string.CompareOrdinal(x.Date, gameDate) >= 0)
                    && (string.IsNullOrEmpty(venue) || x.Venue == venue)
                    && (comp == null || string.IsNullOrEmpty(x.Competition) || Competitions.Key(x.Competition!) == Competitions.Key(comp)))
                .OrderBy(x => x.Date, StringComparer.Ordinal).FirstOrDefault();
            comp ??= string.IsNullOrEmpty(f?.Competition) ? null : f!.Competition;
            var where = VenueWord(venue);
            var fx = new PanelFixture { Home = venue == "away" ? them : us, Away = venue == "away" ? us : them };
            fx.Meta.Add(comp ?? "Competition not read yet");
            fx.Meta.Add(Day(f?.Date) is { } day ? Join(day, f!.Kickoff)! : "Match date not read yet");
            fx.Meta.Add(where.Length > 0 ? where : "Venue not read yet");
            return fx;
        }

        /// <summary>A meeting as a scoreline, home club first, with its competition, date (else season) and ground.</summary>
        private static PanelRow Meeting(StoredMatch m, string club, string opponent, string? save = null)
        {
            var res = Result(m);
            var away = m.Venue == "away";
            return new PanelRow
            {
                Text = Join(save, SeasonOf(m), m.Competition, VenueWord(m.Venue)) ?? "Meeting",
                Home = away ? opponent : club, Away = away ? club : opponent,
                Score = away ? $"{m.GoalsAgainst}–{m.GoalsFor}" : $"{m.GoalsFor}–{m.GoalsAgainst}",
                Sub = Join(save, m.Competition, Day(m.Date) ?? SeasonOf(m) ?? "date not known", m.Venue == "neutral" ? "Neutral" : null, m.Stadium),
                Value = res, Tone = ToneOf(res),
            };
        }

        /// <summary>Won / drawn / lost / goals — only ever for meetings that were played.</summary>
        private static List<PanelTile> RecordTiles(Rec r) => new()
        {
            new() { Value = r.Wins.ToString(CultureInfo.InvariantCulture), Label = "Won", Tone = "pos" },
            new() { Value = r.Draws.ToString(CultureInfo.InvariantCulture), Label = "Drawn", Tone = "muted" },
            new() { Value = r.Losses.ToString(CultureInfo.InvariantCulture), Label = "Lost", Tone = "neg" },
            new() { Value = $"{r.GoalsFor}–{r.GoalsAgainst}", Label = "Goals" },
        };

        private static PanelSection SaveMeetings(View v, PreMatchReport r)
        {
            if (v.Opponent.Length == 0)
                return new PanelSection { Title = "This save", Rows = { new() { Text = "FM hasn't named the next opponent yet, so there are no meetings to show", Tone = "muted" } } };
            if (r.Record.Played == 0)
            {
                // No stored save is not the same as a save without a meeting.
                var known = v.H.Saves.Any(s => s.Key == v.SaveKey);
                var elsewhere = v.AllMeetings.Played > 0 ? $"{Count(v.AllMeetings.Played, "meeting")} in your other saves, under All saves" : null;
                return new PanelSection
                {
                    Title = known ? "This save · no meeting yet" : "This save",
                    Rows = { new() { Text = known ? $"First meeting with {v.Opponent} in this save" : "This save has no recorded match yet, so its meetings aren't known", Tone = "muted", Sub = elsewhere } },
                };
            }
            var last = r.LastMeetings.Select(m => Day(m.Date)).FirstOrDefault(d => d != null);
            var s = new PanelSection
            {
                Title = $"This save · {Count(r.Record.Played, "meeting")}",
                Source = Join("all competitions", last != null ? $"last on {last}" : null),
                Tiles = RecordTiles(r.Record),
                Note = r.LastMeetings.Count < r.Record.Played ? $"The figures count all {r.Record.Played}; the last {r.LastMeetings.Count} are listed." : null,
            };
            if (r.AtVenue is { } at)
                s.Rows.Add(new() { Text = $"{VenueWord(r.AtVenueName)} · {RecText(at)}", Value = $"{at.GoalsFor}–{at.GoalsAgainst}", Tone = "muted" });
            s.Rows.AddRange(r.LastMeetings.Select(m => Meeting(m, v.Club, v.Opponent)));
            return s;
        }

        /// <summary>Place and points per game as a league table read in this save holds them; null when none does.</summary>
        private static string? TableLine(StoredTable? t, string club)
        {
            var row = t?.Rows.FirstOrDefault(x => ClubKey.Same(x.Team, club));
            if (row == null) return null;
            // A table read without its points column holds 0 — that is unknown, not none.
            var points = row.Points > 0 || (row.Won == 0 && row.Drawn == 0);
            return Join($"{Standings.Ordinal(row.Position)} in {t!.Competition}",
                row.Played == 0 ? "no game played yet" : points ? $"{F2(row.Points / (double)row.Played)} points per game over {row.Played}" : $"{row.Played} played, points not read");
        }

        /// <summary>
        /// Both clubs' form. Ours is the season's last five matches. Theirs the plugin never reads — FM's
        /// screens give it only their league row — so their results are said to be missing, not left blank.
        /// </summary>
        private static PanelSection FormSection(View v)
        {
            var tables = v.H.Tables.Where(t => t.SaveKey == v.SaveKey && t.Season == v.Season && t.Group == null).OrderByDescending(t => t.Played).ToList();
            StoredTable? With(string club) => club.Length == 0 ? null : tables.OrderBy(t => Competitions.Uefa(t.Competition) == null ? 0 : 1).FirstOrDefault(t => t.Rows.Any(r => ClubKey.Same(r.Team, club)));
            var last = v.ThisSeason.TakeLast(5).ToList();
            var ours = new PanelRow
            {
                Text = v.Club.Length > 0 ? v.Club : NoClub, Club = v.Club,
                Form = string.Concat(last.Select(Result)),
                Sub = TableLine(With(v.Club), v.Club)
                    ?? (v.ThisSeason.Count > 0 ? $"{F2(v.ThisSeason.Sum(m => m.GoalsFor > m.GoalsAgainst ? 3 : m.GoalsFor == m.GoalsAgainst ? 1 : 0) / (double)v.ThisSeason.Count)} points per game over {Count(v.ThisSeason.Count, "match", "matches")}, all competitions" : null),
            };
            if (last.Count == 0) ours.Sub = Join(ours.Sub, "no match of this season recorded yet");
            var theirs = new PanelRow { Text = v.Opponent.Length > 0 ? v.Opponent : NoOpponent, Club = v.Opponent, Form = "" };
            theirs.Sub = v.Opponent.Length == 0 ? "their form can't be shown until FM names them"
                : Join(TableLine(With(v.Opponent), v.Opponent) ?? "not in a league table read this season", "their last five results aren't read");
            var to = last.Count > 0 ? Day(last[^1].Date) : null;
            return new PanelSection
            {
                Title = "Form · last five",
                Source = last.Count > 0 ? Join($"your {Count(last.Count, "match", "matches")} of {v.ThisSeason.Count} this season", to != null ? $"to {to}" : null) : null,
                Rows = v.Venue == "away" ? new() { theirs, ours } : new() { ours, theirs },
                Note = last.Count > 1 ? "All competitions, the latest result on the right." : null,
            };
        }

        /// <summary>The club's real all-time record, with what it covers, when it was read and how sure it is (RealWorld.Card's wording).</summary>
        private static PanelSection RealSection(string opponent, RealCard? c, bool stored)
        {
            if (c == null)
                return new PanelSection
                {
                    Title = "Real world · all-time",
                    Rows = { new() { Text = opponent.Length == 0 ? "No real-world record can be shown until FM names the opponent"
                        : stored ? $"The real-world record against {opponent} has no win, draw and loss figures" : $"No real-world record against {opponent} is stored", Tone = "muted" } },
                };
            var s = new PanelSection
            {
                Title = "Real world · all-time",
                Source = Join("the clubs' real matches, not FM's", c.AsOf != null ? $"as of {c.AsOf}" : null),
                Tiles =
                {
                    new() { Value = c.Played.ToString(CultureInfo.InvariantCulture), Label = "Meetings", Sub = Join(c.Scope, c.Goals != null ? $"goals {c.Goals}" : null) },
                    new() { Value = c.Wins.ToString(CultureInfo.InvariantCulture), Label = "Won", Sub = $"{c.PctW}%", Tone = "pos" },
                    new() { Value = c.Draws.ToString(CultureInfo.InvariantCulture), Label = "Drawn", Sub = $"{c.PctD}%", Tone = "muted" },
                    new() { Value = c.Losses.ToString(CultureInfo.InvariantCulture), Label = "Lost", Sub = $"{c.PctL}%", Tone = "neg" },
                },
                Note = Join(c.Confidence == "user" ? "your own figures" : !string.IsNullOrEmpty(c.Confidence) ? c.Confidence + " confidence" : null, c.Note),
            };
            if (c.Fm != null && c.Combined is { } all)
                s.Rows.Add(new()
                {
                    Text = "Real and your FM saves together", Tone = "gold", Value = c.Delta != null ? c.Delta + " from FM" : null,
                    Sub = Join($"{all.Played} games ({c.Played} real, {c.Fm.Played} in FM)", $"W{all.Wins} D{all.Draws} L{all.Losses}", c.CombinedGoals),
                });
            return s;
        }

        /// <summary>The win rates side by side, each with the matches behind it. A side with none shows a dash.</summary>
        private static PanelSection RatesSection(string opponent, Rec? save, Rec every, int savesMet, RealCard? c)
        {
            if (opponent.Length == 0)
                return new PanelSection { Title = "Your win rate and the real one", Rows = { new() { Text = "Nothing to compare until FM names the opponent", Tone = "muted" } } };
            var s = new PanelSection { Title = save != null ? "Your win rate and the real one" : "FM win rate and the real one", Source = "same opponent, counted apart" };
            if (save != null)
                s.Rows.Add(save.Played > 0
                    ? new() { Text = "Your FM win rate", Sub = $"this save, {Count(save.Played, "meeting")}", Value = WinPct(save) + "%", Tone = "pos" }
                    : new() { Text = "Your FM win rate", Sub = "no meeting in this save yet", Value = "—", Tone = "muted" });
            if (save == null || every.Played > save.Played)
                s.Rows.Add(every.Played > 0
                    ? new() { Text = "FM win rate, every save", Sub = $"{Count(every.Played, "meeting")} in {Count(savesMet, "save")}", Value = WinPct(every) + "%", Tone = "gold" }
                    : new() { Text = "FM win rate, every save", Sub = "no meeting in any save yet", Value = "—", Tone = "muted" });
            s.Rows.Add(c != null
                ? new() { Text = "Real win rate", Sub = Join("all-time record", Count(c.Played, "meeting"), c.AsOf != null ? $"as of {c.AsOf}" : null), Value = c.RealWinPct + "%" }
                : new() { Text = "Real win rate", Sub = "no real-world record", Value = "—", Tone = "muted" });
            return s;
        }

        /// <summary>The forecast the panel has always shown, now with what it was worked out from.</summary>
        private static PanelSection ForecastSection(Prediction? p)
        {
            if (p == null)
                return new PanelSection { Title = "Forecast", Rows = { new() { Text = "None yet: it needs three matches this season or a past meeting", Tone = "muted" } } };
            return new PanelSection
            {
                Title = "Forecast",
                Source = p.Confidence == "high" ? "plenty of data" : p.Confidence == "medium" ? "some data" : "little data — a rough guess",
                Tiles =
                {
                    new() { Value = $"{p.Win}%", Label = "Win", Tone = "pos" },
                    new() { Value = $"{p.Draw}%", Label = "Draw", Tone = "muted" },
                    new() { Value = $"{p.Loss}%", Label = "Loss", Tone = "neg" },
                },
                Rows = { new() { Text = $"Most likely {p.ScoreFor}-{p.ScoreAgainst} · expected goals {F1(p.OurGoals)} - {F1(p.TheirGoals)}", Tone = "muted" } },
                Note = "Based on: " + (p.Basis.Count > 0 ? string.Join(" · ", p.Basis) : "an average number of goals per game only") + ". The real-world record isn't part of it.",
            };
        }

        /// <summary>A player's row: his FM id (for the picture) and nation, looked up in the save, or across every save (saveKey null).</summary>
        private static PanelRow PlayerRow(History h, string? saveKey, string name, string? sub, string value, string tone)
        {
            var id = FaceIds.Of(h, saveKey, name);
            var nation = (saveKey == null ? Profiles.Find(h, name, id) : Profiles.View(h, saveKey, name, id))?.Nation;
            return new PanelRow { Text = name, Sub = sub, Value = value, Tone = tone, Player = true, FmId = id, Nation = string.IsNullOrWhiteSpace(nation) ? null : nation!.Trim() };
        }

        private static PanelModel ThisSave(View v, PreMatchReport r, Prediction? p, List<NearMilestone> milestones, RealCard? card)
        {
            var (club, opponent, venue) = (v.Club, v.Opponent, v.Venue);
            var model = new PanelModel
            {
                Title = $"{club} vs {opponent}",
                Subtitle = string.Join(" · ", new[] { VenueWord(venue), Brand }.Where(x => x.Length > 0)),
                Forecast = p,
                Real = card,
            };
            model.Sections.Add(SaveMeetings(v, r));
            model.Sections.Add(FormSection(v));
            model.Sections.Add(RealSection(opponent, card, v.RealStored));
            model.Sections.Add(RatesSection(opponent, r.Record, v.AllMeetings, v.SavesMet, card));
            model.Sections.Add(ForecastSection(p));
            if (r.DangerMen.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = "Their scorers vs you",
                    Source = SaveScope(r.Record),
                    // Their players carry no FM id here, so they show initials.
                    Rows = r.DangerMen.Select(d => new PanelRow { Text = d.Scorer.Name, Sub = d.Repeat ? "more than once" : null, Value = d.Scorer.Goals.ToString(), Tone = "neg", Player = true }).ToList(),
                });
            if (r.OurBest.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = $"Your best vs {opponent}",
                    Source = SaveScope(r.Record),
                    Rows = r.OurBest.Select(b => PlayerRow(v.H, v.SaveKey, b.Name,
                        Count(b.Apps, "game") + (b.AvgRating is double a ? $" · avg {a.ToString("0.00", CultureInfo.InvariantCulture)}" : ""),
                        $"{b.Goals}G {b.Assists}A", "pos")).ToList(),
                });
            if (milestones.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = "Milestones within reach",
                    Source = "career totals in this save",
                    Rows = milestones.Select(m => PlayerRow(v.H, v.SaveKey, m.Name, null, Milestones.Describe(m), "gold")).ToList(),
                });
            return model;
        }

        private static string SaveScope(Rec r) => $"this save, {Count(r.Played, "meeting")}";

        private static PanelModel AllSaves(string club, string opponent, History h, HashSet<string> clubSaves, List<StoredMatch> meetings, RealCard? card, bool realStored)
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
                model.Sections.Add(new PanelSection { Title = "All saves", Rows = { new() { Text = opponent.Length == 0 ? "FM hasn't named the next opponent yet, so there are no meetings to show" : $"{club} has never played {opponent} in any save", Tone = "muted" } } });
                model.Sections.Add(RealSection(opponent, card, realStored));
                model.Sections.Add(RatesSection(opponent, null, new Rec(), 0, card));
                return model;
            }
            var all = Rec.Of(meetings);
            var overall = new List<PanelRow>
            {
                new() { Text = RecText(all), Value = $"{all.GoalsFor}–{all.GoalsAgainst}" },
                new() { Text = $"{WinPct(all)}% won", Tone = "muted" },
            };
            var versions = met.Select(k => saveOf[k].GameVersion).Distinct().OrderBy(v => v, StringComparer.Ordinal).ToList();
            if (versions.Count > 1)
                foreach (var v in versions)
                {
                    var vr = Rec.Of(meetings.Where(m => saveOf.TryGetValue(m.SaveKey, out var s) && s.GameVersion == v));
                    overall.Add(new() { Text = $"{v} · {RecText(vr)}", Value = $"{vr.GoalsFor}–{vr.GoalsAgainst}", Tone = "muted" });
                }
            model.Sections.Add(new PanelSection { Title = "All saves", Source = $"{Count(all.Played, "meeting")} in {Count(met.Count, "save")}, all competitions", Rows = overall });

            model.Sections.Add(new PanelSection
            {
                Title = "Save by save",
                Rows = met.Select(k => (s: saveOf[k], r: Rec.Of(meetings.Where(m => m.SaveKey == k))))
                    .OrderByDescending(x => x.r.Played).ThenBy(x => x.s.Name, StringComparer.Ordinal)
                    .Select(x => new PanelRow
                    {
                        Text = $"{x.s.Name} ({x.s.GameVersion}) · W{x.r.Wins} D{x.r.Draws} L{x.r.Losses}",
                        Value = $"{x.r.GoalsFor}–{x.r.GoalsAgainst}",
                        Tone = x.r.Wins > x.r.Losses ? "pos" : x.r.Wins < x.r.Losses ? "neg" : "muted",
                    }).ToList(),
            });

            model.Sections.Add(RealSection(opponent, card, realStored));
            model.Sections.Add(RatesSection(opponent, null, all, met.Count, card));

            string Where(StoredMatch m) => string.Join(" · ", new[] { saveOf.TryGetValue(m.SaveKey, out var s) ? s.Name : null, SeasonOf(m), m.Competition }.Where(x => !string.IsNullOrEmpty(x)));
            var extremes = new List<PanelRow>();
            var best = meetings.Where(m => m.GoalsFor > m.GoalsAgainst).OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).FirstOrDefault();
            var worst = meetings.Where(m => m.GoalsFor < m.GoalsAgainst).OrderBy(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsAgainst).FirstOrDefault();
            if (best != null) extremes.Add(new() { Text = $"Biggest win · {Where(best)}", Value = $"{best.GoalsFor}–{best.GoalsAgainst}", Tone = "pos" });
            if (worst != null) extremes.Add(new() { Text = $"Heaviest defeat · {Where(worst)}", Value = $"{worst.GoalsFor}–{worst.GoalsAgainst}", Tone = "neg" });
            if (extremes.Count > 0) model.Sections.Add(new PanelSection { Title = "Best and worst", Rows = extremes });

            var scorers = meetings.SelectMany(m => m.Players.Select(p => (m.SaveKey, p)))
                .GroupBy(x => x.p.Name)
                .Select(g => (Name: g.Key, Goals: g.Sum(x => x.p.Goals), Assists: g.Sum(x => x.p.Assists), Saves: g.Select(x => x.SaveKey).Distinct().Count()))
                .Where(x => x.Goals + x.Assists > 0)
                .OrderByDescending(x => x.Goals).ThenByDescending(x => x.Assists).ThenBy(x => x.Name, StringComparer.Ordinal).Take(6).ToList();
            if (scorers.Count > 0)
                model.Sections.Add(new PanelSection
                {
                    Title = $"Your scorers vs {opponent}", Source = "every save",
                    Rows = scorers.Select(x => PlayerRow(h, null, x.Name, x.Saves > 1 ? $"in {x.Saves} saves" : null, $"{x.Goals}G {x.Assists}A", "pos")).ToList(),
                });
            var theirs = Scorers.Against(meetings).Take(5).ToList();
            if (theirs.Count > 0)
                model.Sections.Add(new PanelSection { Title = "Their scorers vs you", Source = "every save", Rows = theirs.Select(t => new PanelRow { Text = t.Name, Value = t.Goals.ToString(), Tone = "neg", Player = true }).ToList() });

            model.Sections.Add(new PanelSection
            {
                Title = "Latest meetings",
                Source = meetings.Count > 6 ? $"6 of {meetings.Count}" : null,
                Rows = meetings.OrderByDescending(m => m.RecordedAt ?? "", StringComparer.Ordinal).ThenByDescending(m => m.Date ?? "", StringComparer.Ordinal).Take(6)
                    .Select(m => Meeting(m, club, opponent, saveOf.TryGetValue(m.SaveKey, out var si) ? $"{si.Name} ({si.GameVersion})" : null)).ToList(),
            });
            return model;
        }
    }
}
