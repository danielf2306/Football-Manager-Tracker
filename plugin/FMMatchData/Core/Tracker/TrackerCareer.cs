using System;
using System.Collections.Generic;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// 0.19.0: the "All saves" tab — the app's three cross-save pages, over every save in the
    /// history (FM26 and FM27, open and closed):
    ///  • Career (Career Universe): the totals, each save's record (the one being played and the closed
    ///    ones marked), the biggest wins, the opponents met most, the top scorers;
    ///  • Players (Player Universe): a search box, the leaderboards with every player merged across
    ///    saves, everyone who played in any save; a row opens him across saves
    ///    ("allplayer:&lt;name&gt;", his line in each save);
    ///  • Nations (Career Atlas): the players by country, each once — bars, the world map and a list.
    /// Every card says "every save" (or its own scope): nothing here is the season on screen.
    /// A player is one person across saves by FM id, else by name — as TrackerBuilder.Totals merges.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static string SaveLabel(SaveInfo s) => s.Name.Length > 0 ? s.Name : s.Club;


        /// <summary>The saves that have a match — what "every save" counts.</summary>
        private static List<SaveInfo> PlayedSaves(Ctx c)
        {
            var keys = new HashSet<string>(c.H.Matches.Select(m => m.SaveKey));
            return c.H.Saves.Where(s => keys.Contains(s.Key)).ToList();
        }

        private static string EverySave(Ctx c) =>
            "Every save · " + (PlayedSaves(c).Count is var n && n == 0 ? "no matches yet" : n == 1 ? "1 save" : $"{n} saves");

        /// <summary>A card of the All saves tab. Its head says "every save" unless it has a scope of its own.</summary>
        private static void CareerCard(TrackerPage page, Block b, string slot, string source = "every save", string note = "") => RecordCard(page, b, slot, source, note);

        private static void AllSavesView(TrackerPage page, Ctx c, string view)
        {
            page.Scope = EverySave(c);
            var all = Chrono(c.H.Matches);
            if (all.Count == 0) { CareerCard(page, Block.Empty_("All saves", "No matches in any save yet.", "Play one: it's recorded at the final whistle. Your history from the app comes in once from import.json (see the plugin's README)."), "careerwide"); return; }
            switch (view)
            {
                case "players": AllPlayersView(page, c, all, null); break;
                case "nations": AllNationsView(page, c, all); break;
                default: UniverseView(page, c, all); break;
            }
        }

        // ── Career (Career Universe) ───────────────────────────────────

        private static void UniverseView(TrackerPage page, Ctx c, List<StoredMatch> all)
        {
            var saves = PlayedSaves(c);
            var seasons = all.Select(m => (m.SaveKey, Season: SeasonOf(m))).Where(x => x.Season != null).Distinct().ToList();
            var names = seasons.Select(x => x.Season!).Distinct().OrderBy(x => x, StringComparer.Ordinal).ToList();
            var span = names.Count == 0 ? "no dated match" : names.Count == 1 ? names[0] : $"{names[0]} – {names[^1]}";
            // Each save's titles and cups by the rule its own Career page counts them with; the season FM is playing isn't won yet.
            var won = saves.Select(s =>
            {
                var ms = all.Where(m => m.SaveKey == s.Key).ToList();
                var today = s.Key == c.Playing ? c.PlayingDay : s.Key == c.SaveKey ? c.Today : null;
                return Trophies(new Ctx { H = c.H, SaveKey = s.Key, Club = s.Club, All = ms, Ms = ms, Today = today });
            }).ToList();
            var trophies = won.SelectMany(x => x.Won).ToList();
            int titles = trophies.Count(t => t.Value == "1st"), cups = trophies.Count - titles, unread = won.Count(x => !x.Read);
            var clubs = all.Select(m => ClubKey.Of(m.Club)).Where(k => k.Length > 0).Distinct().Count();
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "careertiles",
                Tiles =
                {
                    new Tile { Label = "Matches", Value = all.Count.ToString(Inv), Sub = $"{all.Sum(m => m.GoalsFor)}–{all.Sum(m => m.GoalsAgainst)} goals" },
                    new Tile { Label = "Win rate", Value = Pct(all.Count(m => ResultOf(m) == "W"), all.Count), Sub = Record(all), Tone = "pos" },
                    new Tile { Label = "Seasons", Value = seasons.Count.ToString(Inv), Sub = span + (seasons.Count > names.Count ? " · counted in each save" : "") },
                    unread == won.Count
                        ? new Tile { Label = "Trophies", Value = "—", Tone = "muted", Sub = "no table or cup read yet" }
                        : new Tile
                        {
                            Label = "Trophies", Value = trophies.Count.ToString(Inv), Tone = "gold",
                            Sub = $"{titles} league · {cups} cup{(cups == 1 ? "" : "s")}" + (unread > 0 ? $" · not known in {unread} save{(unread == 1 ? "" : "s")}" : ""),
                        },
                    new Tile { Label = "Clubs", Value = clubs.ToString(Inv), Sub = $"in {saves.Count} save{(saves.Count == 1 ? "" : "s")}" },
                },
            });

            var perSave = saves.Select(s => (s, ms: all.Where(m => m.SaveKey == s.Key).ToList()))
                .OrderByDescending(x => x.ms.Last().Date ?? "", StringComparer.Ordinal).ToList();
            var idle = c.H.Saves.Count - saves.Count;
            CareerCard(page, Block.Lines_("Your saves", perSave.Select(x =>
            {
                var n = x.ms.Select(SeasonOf).Where(s => s != null).Distinct().Count();
                var last = x.ms.LastOrDefault(m => m.Date != null)?.Date;
                return SaveLine(c, x.s, new[]
                {
                    x.s.Club == SaveLabel(x.s) ? null : x.s.Club, x.s.GameVersion, $"{n} season{(n == 1 ? "" : "s")}", $"{x.ms.Count} match{(x.ms.Count == 1 ? "" : "es")}",
                    last != null ? "last " + ShortDate(last) : null,
                }, $"{Record(x.ms)} · {Pct(x.ms.Count(m => ResultOf(m) == "W"), x.ms.Count)}", "club:" + x.s.Club);
            })), "careermain", "each save · newest first", Sentences(
                perSave.Any(x => x.s.Closed) ? "A closed save stays in every All saves total; it is marked, never hidden." : "",
                idle > 0 ? $"{idle} save{(idle == 1 ? "" : "s")} with no match yet {(idle == 1 ? "isn't" : "aren't")} listed." : ""));

            Leaders(page, all, Totals(all), scorersOnly: true);
            if (perSave.Count > 1)
                CareerCard(page, Block.Bars_("Win % by save", perSave.Select(x =>
                {
                    var sw = x.ms.Count(m => ResultOf(m) == "W");
                    return new Bar { Label = SaveLabel(x.s), Club = x.s.Club, Value = Pct(sw, x.ms.Count), Fraction = x.ms.Count > 0 ? sw / (double)x.ms.Count : 0 };
                })), "careerside", $"{perSave.Count} saves");
            CareerCard(page, Block.Lines_("Met most often", all.GroupBy(m => ClubKey.Of(m.Opponent)).Where(g => g.Key.Length > 0).OrderByDescending(g => g.Count()).Take(8)
                .Select(g =>
                {
                    var club = g.Last().Opponent;
                    return new Line { Text = club, Clubs = OneClub(club), Sub = $"{Record(g)} · {InSaves(g.Select(m => m.SaveKey).Distinct().Count())}", Value = g.Count().ToString(Inv), Open = "club:" + club };
                })), "careerside", "meetings · every save");
            var wins = all.Where(m => ResultOf(m) == "W").OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).Take(5).ToList();
            CareerCard(page, wins.Count > 0
                ? Block.Lines_("Biggest wins", wins.Select(m => AcrossMatch(m, new[] { SaveName(c, m.SaveKey), m.Competition, ShortDate(m.Date) }, "+" + (m.GoalsFor - m.GoalsAgainst), "pos")))
                : Block.Empty_("Biggest wins", "No win in any save yet.", "The first recorded win is listed here."), "careerside");
        }

        private static string InSaves(int n) => $"in {n} save{(n == 1 ? "" : "s")}";
        private static string SaveName(Ctx c, string key) => c.H.Saves.FirstOrDefault(s => s.Key == key) is { } s ? SaveLabel(s) : "";
        private static List<Named> OneClub(string club) => new() { new Named { Name = club, Text = club } };

        /// <summary>A save's row: its club's crest, the save's name, "now playing" / "closed" beside it.</summary>
        private static Line SaveLine(Ctx c, SaveInfo s, IEnumerable<string?> facts, string value, string? open) => new()
        {
            Text = SaveLabel(s), Clubs = OneClub(s.Club), Value = value, Open = open,
            Badge = s.Key == c.Playing ? "now playing" : s.Closed ? "closed" : null, BadgeTone = s.Key == c.Playing ? "gold" : null,
            Sub = string.Join(" · ", facts.Append(s.Closed && s.ClosedOn != null ? "closed " + ShortDate(s.ClosedOn) : null).Where(v => !string.IsNullOrEmpty(v))),
        };

        /// <summary>A match of any save: both clubs, each beside its crest, our score between them (it opens nothing — reports open in their own save).</summary>
        private static Line AcrossMatch(StoredMatch m, IEnumerable<string?> facts, string value, string tone) => new()
        {
            Text = $"{m.Club} {m.GoalsFor}–{m.GoalsAgainst} {m.Opponent}",
            Clubs = new List<Named> { new() { Name = m.Club, Text = $"{m.Club} {m.GoalsFor}–{m.GoalsAgainst}" }, new() { Name = m.Opponent, Text = m.Opponent } },
            Sub = string.Join(" · ", facts.Where(v => !string.IsNullOrEmpty(v) && v != "—")),
            Value = value, Tone = tone,
        };

        /// <summary>The leaderboards over every save (Career shows the scorers alone), each player one person (Totals), each row saying how many saves he appears in.</summary>
        private static void Leaders(TrackerPage page, List<StoredMatch> all, List<PlayerTotals> totals, bool scorersOnly)
        {
            void Board(string title, IEnumerable<PlayerTotals> rows, Func<PlayerTotals, string> value, Func<PlayerTotals, string> sub, string empty, string source = "every save")
            {
                var lines = rows.Take(10).Select(t => new Line { Text = t.Name, Sub = $"{sub(t)} · {InSaves(SavesOf(all, t).Count)}", Value = value(t), Open = "allplayer:" + t.Name }).ToList();
                CareerCard(page, lines.Count > 0 ? Block.Lines_(title, lines) : Block.Empty_(title, totals.Count == 0 ? "No match in any save has its players yet. They come with the match report." : empty), scorersOnly ? "careermain" : "careerlist", source);
            }
            Board("Top scorers — every save", totals.Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).ThenBy(t => t.Apps), t => t.Goals.ToString(Inv), t => $"{t.Apps} apps · {t.Assists} assists",
                "No player has a goal in any save yet.", "one player across saves");
            if (scorersOnly) return;
            Board("Most assists — every save", totals.Where(t => t.Assists > 0).OrderByDescending(t => t.Assists).ThenBy(t => t.Apps), t => t.Assists.ToString(Inv), t => $"{t.Apps} apps · {t.Goals} goals",
                "No player has an assist in any save yet.", "one player across saves");
            Board("Most appearances — every save", totals.OrderByDescending(t => t.Apps).ThenByDescending(t => t.Goals), t => t.Apps.ToString(Inv), t => $"{t.Goals} goals · {t.Assists} assists", "", "one player across saves");
            Board("Best average rating — 10+ rated matches", totals.Where(t => t.Avg != null && t.Rated >= 10).OrderByDescending(t => t.Avg), t => F2(t.Avg!.Value), t => $"{t.Rated} rated matches",
                "Nobody has 10 rated matches yet. A match's ratings come with its report in FM.");
        }

        /// <summary>The saves a merged player appeared in.</summary>
        private static List<string> SavesOf(List<StoredMatch> all, PlayerTotals t) =>
            all.Where(m => m.Players.Any(p => Same(p, t))).Select(m => m.SaveKey).Distinct().ToList();

        private static bool Same(StoredPlayer p, PlayerTotals t) =>
            (t.FmId != null && p.FmId == t.FmId) || NormName(p.Name) == NormName(t.Name);

        // ── Players (Player Universe) ──────────────────────────────────

        private static void AllPlayersView(TrackerPage page, Ctx c, List<StoredMatch> all, string? query)
        {
            page.Blocks.Add(new Block
            {
                Kind = "edit",
                Slot = "careersearch",
                Title = "Find a player",
                Fields = { new Field { Key = "q", Label = "Name (or part of it)", Value = query ?? "" } },
                Actions = { Act("Search", "career.search:", "pos") },
            });
            var totals = Totals(all);
            var q = NormName(query ?? "");
            var found = (q.Length == 0 ? totals : totals.Where(t => NormName(t.Name).Contains(q) || (Profiles.Find(c.H, t.Name, t.FmId)?.FullName is { } full && NormName(full).Contains(q))))
                .OrderByDescending(t => t.Apps).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
            if (q.Length == 0) Leaders(page, all, totals, scorersOnly: false);
            if (found.Count == 0)
            {
                // With no players at all the leaderboards already say so.
                if (q.Length > 0) CareerCard(page, Block.Filtered_("No player found", $"Nobody called \"{query}\" played in any save.", $"{totals.Count} player{(totals.Count == 1 ? "" : "s")} did. Search another name, or an empty box for everyone."), "careerwide");
                return;
            }
            const int Max = 200;
            CareerCard(page, Block.Lines_(q.Length > 0 ? $"{found.Count} found" : $"{found.Count} player{(found.Count == 1 ? "" : "s")}", found.Take(Max).Select(t =>
            {
                var profile = Profiles.Find(c.H, t.Name, t.FmId);
                return new Line
                {
                    Text = t.Name,
                    Sub = string.Join(" · ", new[] { profile?.Position, profile?.Nation, InSaves(SavesOf(all, t).Count) }.Where(v => !string.IsNullOrEmpty(v))),
                    Value = $"{t.Apps} apps · {t.Goals} G · {t.Assists} A",
                    Open = "allplayer:" + t.Name,
                };
            })), "careerwide", found.Count > Max ? $"every save · the {Max} with most appearances" : "every save · most appearances first");
        }

        /// <summary>One player across every save: his totals, then his line in each save.</summary>
        private static void AllPlayerPage(TrackerPage page, Ctx c, string name)
        {
            var all = Chrono(c.H.Matches);
            var t = Totals(all).FirstOrDefault(x => NormName(x.Name) == NormName(name));
            page.Title = name;
            page.Subtitle = "Every save";
            page.Scope = EverySave(c);
            if (t == null) { CareerCard(page, Block.Empty_(name, "No recorded match for him in any save.", "His numbers come in with the first recorded match he plays in."), "careerwide"); return; }
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "careertiles",
                Tiles =
                {
                    new Tile { Label = "Appearances", Value = t.Apps.ToString(Inv) },
                    new Tile { Label = "Goals", Value = t.Goals.ToString(Inv), Tone = "pos" },
                    new Tile { Label = "Assists", Value = t.Assists.ToString(Inv), Tone = "pos" },
                    new Tile { Label = "Avg rating", Value = t.Avg is double a ? F2(a) : "—", Tone = t.Avg >= 7.2 ? "gold" : null },
                    new Tile { Label = "Minutes", Value = t.Minutes > 0 ? t.Minutes.ToString("N0", Inv) : "—" },
                },
            });
            var profile = Profiles.Find(c.H, t.Name, t.FmId);
            var facts = new List<Line>();
            void Fact(string label, string? value, string? flag = null) { if (!string.IsNullOrEmpty(value)) facts.Add(new Line { Text = label, Value = value, Flag = flag }); }
            Fact("Full name", profile?.FullName);
            Fact("Position", profile?.Position);
            Fact("Nation", profile?.Nation, profile?.Nation);
            Fact("Second nation", profile?.SecondNation, profile?.SecondNation);
            if (DateTime.TryParse(profile?.BirthDate, Inv, System.Globalization.DateTimeStyles.None, out var born))
                Fact("Born", born.ToString("d MMM yyyy", Inv) + (Profiles.Age(profile!.BirthDate, c.AgeDay) is int age ? $" · age {age}" : ""));
            if (facts.Count > 0) CareerCard(page, Block.Lines_("About him", facts), "careerabout", "his FM profile");
            var mine = all.Where(m => m.Players.Any(p => Same(p, t))).ToList();
            var each = c.H.Saves.Select(s => (s, ms: mine.Where(m => m.SaveKey == s.Key).ToList())).Where(x => x.ms.Count > 0).ToList();
            CareerCard(page, Block.Lines_("In each save", each
                .OrderByDescending(x => x.ms.Last().Date ?? "", StringComparer.Ordinal).Select(x =>
                {
                    var st = Totals(x.ms).First(p => (t.FmId != null && p.FmId == t.FmId) || NormName(p.Name) == NormName(t.Name));
                    return SaveLine(c, x.s, new[] { x.s.Club == SaveLabel(x.s) ? null : x.s.Club, x.s.GameVersion, $"{ShortDate(x.ms.First().Date)} – {ShortDate(x.ms.Last().Date)}" },
                        $"{st.Apps} apps · {st.Goals} G · {st.Assists} A{(st.Avg is double av ? " · " + F2(av) : "")}", null);
                })), "careermain", each.Count == 1 ? "1 save" : $"{each.Count} saves");
            var best = mine.Select(m => (m, p: m.Players.First(p => Same(p, t)))).Where(x => x.p.Rating is > 0).OrderByDescending(x => x.p.Rating).Take(5).ToList();
            if (best.Count > 0)
                CareerCard(page, Block.Lines_("His best matches", best.Select(x => AcrossMatch(x.m,
                    new[] { SaveName(c, x.m.SaveKey), x.m.Competition, ShortDate(x.m.Date), x.p.Goals > 0 ? $"{x.p.Goals} G" : null, x.p.Assists > 0 ? $"{x.p.Assists} A" : null },
                    F1(x.p.Rating!.Value), "gold"))), "careermain", "by rating · every save");
        }

        // ── Nations (Career Atlas) ─────────────────────────────────────

        private static List<(PlayerTotals t, PlayerProfile? profile)> EveryPlayer(Ctx c, List<StoredMatch> all)
        {
            var totals = Totals(all);
            foreach (var sq in c.H.Squads)
                foreach (var p in sq.Players)
                    if (!totals.Any(t => (t.FmId != null && t.FmId == p.FmId) || NormName(t.Name) == NormName(p.Name)))
                        totals.Add(new PlayerTotals { Name = p.Name, FmId = p.FmId > 0 && p.FmId <= int.MaxValue ? (int)p.FmId : null });
            return totals.Select(t => (t, Profiles.Find(c.H, t.Name, t.FmId))).ToList();
        }

        private static void AllNationsView(TrackerPage page, Ctx c, List<StoredMatch> all)
        {
            var people = EveryPlayer(c, all);
            var groups = people.Where(x => !string.IsNullOrWhiteSpace(x.profile?.Nation)).GroupBy(x => x.profile!.Nation!.Trim(), StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).ToList();
            var unknown = people.Count(x => string.IsNullOrWhiteSpace(x.profile?.Nation));
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "careertiles",
                Tiles =
                {
                    new Tile { Label = "Players", Value = people.Count.ToString(Inv) },
                    new Tile { Label = "Countries", Value = groups.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Country not known", Value = unknown.ToString(Inv), Tone = unknown > 0 ? "muted" : "pos" },
                },
            });
            if (groups.Count == 0)
            {
                CareerCard(page, Block.Empty_("Nations", "No player has a country yet. It is read from a player's profile in FM — open it once — or typed on his page here."), "careerwide");
                return;
            }
            AtlasMap(page, people);
            CareerCard(page, Block.Bars_("Players per country", groups.Take(15).Select(g => new Bar { Label = g.Key, Flag = g.Key, Value = g.Count().ToString(Inv), Fraction = g.Count() / (double)groups[0].Count(), Open = "nation:" + g.Key })), "careerbars", groups.Count > 15 ? $"every save · the top 15 of {groups.Count}" : "every save");
            CareerCard(page, Block.Lines_("Every country", groups.Select(g =>
            {
                var stars = g.OrderByDescending(x => x.t.Apps).Take(3).Select(x => x.t.Name).ToList();
                var second = people.Count(x => string.Equals(x.profile?.SecondNation?.Trim(), g.Key, StringComparison.OrdinalIgnoreCase));
                return new Line
                {
                    Text = g.Key, Flag = g.Key, SubPlayers = stars.Select(n => new Named { Name = n, Text = n, Flag = g.Key }).ToList(),
                    Sub = second > 0 ? $"+{second} with a second passport" : null,
                    Value = $"{g.Count()} · {g.Sum(x => x.t.Apps)} apps · {g.Sum(x => x.t.Goals)} G", Open = "nation:" + g.Key,
                };
            })), "careerwide");
            if (unknown > 0) CareerCard(page, Block.Empty_("Country not known", $"{unknown} player(s) have no country yet — Squad → By nation lists them for the save on screen."), "careerwide");
        }

        /// <summary>
        /// The world map: each country with players painted, stronger with more of them (a small
        /// state the outlines don't draw gets a dot) — a player counts
        /// once per shape, by his first or second passport (England + Wales → the UK once), as the
        /// app's countPlayersByMapIso. A click opens the country most of them are from.
        /// </summary>
        private static void AtlasMap(TrackerPage page, List<(PlayerTotals t, PlayerProfile? profile)> people)
        {
            var count = new Dictionary<string, int>();
            var names = new Dictionary<string, Dictionary<string, int>>();
            var off = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (_, profile) in people)
            {
                var seen = new HashSet<string>();
                foreach (var nation in new[] { profile?.Nation, profile?.SecondNation })
                {
                    if (string.IsNullOrWhiteSpace(nation)) continue;
                    var iso = WorldMap.Iso(nation);
                    if (iso == null || WorldMap.Place(iso) == null) { off.Add(nation.Trim()); continue; }
                    if (seen.Add(iso)) count[iso] = count.GetValueOrDefault(iso) + 1;
                    if (!names.TryGetValue(iso, out var by)) names[iso] = by = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
                    by[nation.Trim()] = by.GetValueOrDefault(nation.Trim()) + 1;
                }
            }
            if (count.Count == 0) return;
            var block = new Block
            {
                Kind = "map", Slot = "careermap", Title = "Where your players come from", Source = "every save",
                Note = $"{count.Count} countr{(count.Count == 1 ? "y" : "ies")} painted — the more players, the stronger the colour; click a number to open its country."
                    + (off.Count > 0 ? $" Not on the map: {string.Join(", ", off)}." : "")
                    + " The map counts a second passport too, so a player with two is in both countries; the lists count each player's first passport only.",
            };
            foreach (var (iso, n) in count.OrderByDescending(x => x.Value).ThenBy(x => x.Key, StringComparer.Ordinal))
            {
                var (x, y) = WorldMap.Place(iso)!.Value;
                var name = names[iso].OrderByDescending(v => v.Value).ThenBy(v => v.Key, StringComparer.Ordinal).First().Key;
                var shape = WorldMap.Shape(iso);
                block.Dots.Add(new MapDot { X = x, Y = y, Shade = WorldMap.Shade(n), Iso = shape != null ? iso : null, Box = shape ?? default, Label = name, Value = n.ToString(Inv), Open = "nation:" + name });
            }
            page.Blocks.Add(block);
        }

        /// <summary>The players from one country, across every save — first passport, then second.</summary>
        private static void NationPage(TrackerPage page, Ctx c, string nation)
        {
            var all = Chrono(c.H.Matches);
            var people = EveryPlayer(c, all);
            bool Is(string? x) => string.Equals(x?.Trim(), nation, StringComparison.OrdinalIgnoreCase);
            var first = people.Where(x => Is(x.profile?.Nation)).OrderByDescending(x => x.t.Apps).ToList();
            var second = people.Where(x => !Is(x.profile?.Nation) && Is(x.profile?.SecondNation)).OrderByDescending(x => x.t.Apps).ToList();
            page.Title = nation;
            page.Subtitle = "Every save";
            page.Scope = EverySave(c);
            Line Row((PlayerTotals t, PlayerProfile? profile) x) => new Line
            {
                Text = x.t.Name,
                Sub = string.Join(" · ", new[] { x.profile?.Position, SavesOf(all, x.t).Count is > 0 and var n ? InSaves(n) : null }.Where(v => !string.IsNullOrEmpty(v))),
                Value = x.t.Apps > 0 ? $"{x.t.Apps} apps · {x.t.Goals} G · {x.t.Assists} A" : "not played", Tone = x.t.Apps > 0 ? null : "muted",
                Open = "allplayer:" + x.t.Name,
            };
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Slot = "careertiles",
                Tiles =
                {
                    new Tile { Label = "Players", Value = first.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Appearances", Value = first.Sum(x => x.t.Apps).ToString(Inv) },
                    new Tile { Label = "Goals", Value = first.Sum(x => x.t.Goals).ToString(Inv), Tone = "pos" },
                },
            });
            if (first.Count > 0) CareerCard(page, Block.Lines_($"{first.Count} player{(first.Count == 1 ? "" : "s")}", first.Select(Row)), "careermain", "first passport · every save");
            if (second.Count > 0) CareerCard(page, Block.Lines_($"Second passport · {second.Count}", second.Select(Row)), first.Count > 0 ? "careerside" : "careermain", "every save");
            if (first.Count + second.Count == 0) CareerCard(page, Block.Empty_(nation, "No player of any save is known to come from there.", "A player's country is read from his profile in FM: open it once."), "careerwide");
        }
    }
}
