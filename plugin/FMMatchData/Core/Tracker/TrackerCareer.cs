using System;
using System.Collections.Generic;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// 0.19.0: the "All saves" tab — the app's three cross-save pages, over every save in the
    /// history (FM26 and FM27, open and closed):
    ///  • Career (Career Universe): the totals, each save's record, leaderboards with every player
    ///    merged across saves, the biggest wins, the opponents met most;
    ///  • Players (Player Universe): everyone who played in any save, with a search box; a row opens
    ///    him across saves ("allplayer:&lt;name&gt;", his line in each save);
    ///  • Nations (Career Atlas): the players by country, each once — as a list and bars; the app's
    ///    world map isn't drawn (the window has no map).
    /// A player is one person across saves by FM id, else by name — as TrackerBuilder.Totals merges.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static string SaveLabel(SaveInfo s) => s.Name.Length > 0 ? s.Name : s.Club;


        private static void AllSavesView(TrackerPage page, Ctx c, string view)
        {
            var all = Chrono(c.H.Matches);
            if (all.Count == 0) { page.Blocks.Add(Block.Note_("All saves", "No matches in any save yet.")); return; }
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
            int w = all.Count(m => ResultOf(m) == "W"), d = all.Count(m => ResultOf(m) == "D"), l = all.Count(m => ResultOf(m) == "L");
            var saves = c.H.Saves.Where(s => all.Any(m => m.SaveKey == s.Key)).ToList();
            var seasons = all.Select(m => (m.SaveKey, SeasonOf(m))).Where(x => x.Item2 != null).Distinct().Count();
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Tiles =
                {
                    new Tile { Label = "Saves", Value = saves.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Seasons", Value = seasons.ToString(Inv) },
                    new Tile { Label = "Matches", Value = all.Count.ToString(Inv) },
                    new Tile { Label = "Won", Value = w.ToString(Inv), Sub = Pct(w, all.Count), Tone = "pos" },
                    new Tile { Label = "Drawn", Value = d.ToString(Inv), Tone = "muted" },
                    new Tile { Label = "Lost", Value = l.ToString(Inv), Tone = "neg" },
                    new Tile { Label = "Goals", Value = $"{all.Sum(m => m.GoalsFor)}–{all.Sum(m => m.GoalsAgainst)}" },
                },
            });

            var perSave = saves.Select(s => (s, ms: all.Where(m => m.SaveKey == s.Key).ToList()))
                .OrderByDescending(x => x.ms.Last().Date ?? "", StringComparer.Ordinal).ToList();
            page.Blocks.Add(Block.Lines_("Your saves", perSave.Select(x =>
            {
                var sw = x.ms.Count(m => ResultOf(m) == "W");
                var n = x.ms.Select(SeasonOf).Where(s => s != null).Distinct().Count();
                return new Line
                {
                    Text = SaveLabel(x.s),
                    Sub = string.Join(" · ", new[] { x.s.Club, x.s.GameVersion, $"{n} season{(n == 1 ? "" : "s")}", x.s.Closed ? "closed" : null }.Where(v => !string.IsNullOrEmpty(v))),
                    Value = $"{x.ms.Count} · {Record(x.ms)} · {Pct(sw, x.ms.Count)}",
                    Open = "club:" + x.s.Club,
                };
            })));
            if (perSave.Count > 1)
                page.Blocks.Add(Block.Bars_("Win % by save", perSave.Select(x =>
                {
                    var sw = x.ms.Count(m => ResultOf(m) == "W");
                    return new Bar { Label = SaveLabel(x.s), Value = Pct(sw, x.ms.Count), Fraction = x.ms.Count > 0 ? sw / (double)x.ms.Count : 0, Tone = "pos" };
                })));

            var totals = Totals(all);
            Line Row(PlayerTotals t, string value, string sub) => new Line { Text = t.Name, Sub = sub, Value = value, Open = "allplayer:" + t.Name };
            string InSaves(PlayerTotals t)
            {
                var n = SavesOf(all, t).Count;
                return n > 1 ? $" · {n} saves" : "";
            }
            var scorers = totals.Where(t => t.Goals > 0).OrderByDescending(t => t.Goals).ThenBy(t => t.Apps).Take(10).ToList();
            if (scorers.Count > 0) page.Blocks.Add(Block.Lines_("Top scorers — every save", scorers.Select(t => Row(t, t.Goals.ToString(Inv), $"{t.Apps} apps · {t.Assists} assists{InSaves(t)}"))));
            var makers = totals.Where(t => t.Assists > 0).OrderByDescending(t => t.Assists).ThenBy(t => t.Apps).Take(10).ToList();
            if (makers.Count > 0) page.Blocks.Add(Block.Lines_("Most assists — every save", makers.Select(t => Row(t, t.Assists.ToString(Inv), $"{t.Apps} apps · {t.Goals} goals{InSaves(t)}"))));
            page.Blocks.Add(Block.Lines_("Most appearances — every save", totals.OrderByDescending(t => t.Apps).ThenByDescending(t => t.Goals).Take(10)
                .Select(t => Row(t, t.Apps.ToString(Inv), $"{t.Goals} goals · {t.Assists} assists{InSaves(t)}"))));
            var rated = totals.Where(t => t.Avg != null && t.Rated >= 10).OrderByDescending(t => t.Avg).Take(10).ToList();
            if (rated.Count > 0) page.Blocks.Add(Block.Lines_("Best average rating — 10+ rated matches", rated.Select(t => Row(t, F2(t.Avg!.Value), $"{t.Rated} rated matches{InSaves(t)}"))));

            var names = c.H.Saves.ToDictionary(s => s.Key, SaveLabel);
            page.Blocks.Add(Block.Lines_("Biggest wins", all.Where(m => ResultOf(m) == "W").OrderByDescending(m => m.GoalsFor - m.GoalsAgainst).ThenByDescending(m => m.GoalsFor).Take(5)
                .Select(m => new Line
                {
                    Text = $"{m.Club} {m.GoalsFor}–{m.GoalsAgainst} {m.Opponent}",
                    Sub = string.Join(" · ", new[] { names.GetValueOrDefault(m.SaveKey), m.Competition, ShortDate(m.Date) }.Where(v => !string.IsNullOrEmpty(v))),
                    Value = "+" + (m.GoalsFor - m.GoalsAgainst), Tone = "pos",
                })));
            page.Blocks.Add(Block.Lines_("Met most often", all.GroupBy(m => ClubKey.Of(m.Opponent)).Where(g => g.Key.Length > 0).OrderByDescending(g => g.Count()).Take(8)
                .Select(g => new Line { Text = g.Last().Opponent, Sub = $"{g.Select(m => m.SaveKey).Distinct().Count()} save(s)", Value = $"{g.Count()} · {Record(g)}", Open = "club:" + g.Last().Opponent })));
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
                Title = "Find a player",
                Fields = { new Field { Key = "q", Label = "Name (or part of it)", Value = query ?? "" } },
                Actions = { Act("Search", "career.search:", "pos") },
            });
            var totals = Totals(all);
            var q = NormName(query ?? "");
            var found = (q.Length == 0 ? totals : totals.Where(t => NormName(t.Name).Contains(q) || (Profiles.Find(c.H, t.Name, t.FmId)?.FullName is { } full && NormName(full).Contains(q))))
                .OrderByDescending(t => t.Apps).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
            if (found.Count == 0) { page.Blocks.Add(Block.Note_("", $"Nobody called \"{query}\" played in any save.")); return; }
            const int Max = 200;
            page.Blocks.Add(Block.Lines_(q.Length > 0 ? $"{found.Count} found" : $"{found.Count} players in every save{(found.Count > Max ? $" — the {Max} with most appearances" : "")}", found.Take(Max).Select(t =>
            {
                var profile = Profiles.Find(c.H, t.Name, t.FmId);
                var saves = SavesOf(all, t).Count;
                return new Line
                {
                    Text = t.Name,
                    Sub = string.Join(" · ", new[] { profile?.Position, profile?.Nation, saves > 1 ? $"{saves} saves" : null }.Where(v => !string.IsNullOrEmpty(v))),
                    Value = $"{t.Apps} apps · {t.Goals} G · {t.Assists} A",
                    Open = "allplayer:" + t.Name,
                };
            })));
        }

        /// <summary>One player across every save: his totals, then his line in each save.</summary>
        private static void AllPlayerPage(TrackerPage page, Ctx c, string name)
        {
            var all = Chrono(c.H.Matches);
            var t = Totals(all).FirstOrDefault(x => NormName(x.Name) == NormName(name));
            page.Title = name;
            page.Subtitle = "Every save";
            if (t == null) { page.Blocks.Add(Block.Note_(name, "No matches for him in any save.")); return; }
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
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
            var facts = new[] { profile?.FullName, profile?.Position, profile?.Nation, profile?.BirthDate != null ? "born " + DayDate(profile.BirthDate) + (Profiles.Age(profile.BirthDate, c.AgeDay) is int age ? $" · age {age}" : "") : null }.Where(v => !string.IsNullOrEmpty(v)).ToList();
            if (facts.Count > 0) page.Blocks.Add(new Block { Kind = "note", Flag = profile?.Nation, Note = string.Join(" · ", facts) });
            var mine = all.Where(m => m.Players.Any(p => Same(p, t))).ToList();
            page.Blocks.Add(Block.Lines_("In each save", c.H.Saves.Select(s => (s, ms: mine.Where(m => m.SaveKey == s.Key).ToList())).Where(x => x.ms.Count > 0)
                .OrderByDescending(x => x.ms.Last().Date ?? "", StringComparer.Ordinal).Select(x =>
                {
                    var st = Totals(x.ms).First(p => (t.FmId != null && p.FmId == t.FmId) || NormName(p.Name) == NormName(t.Name));
                    return new Line
                    {
                        Text = SaveLabel(x.s),
                        Sub = string.Join(" · ", new[] { x.s.Club, x.s.GameVersion, $"{ShortDate(x.ms.First().Date)} – {ShortDate(x.ms.Last().Date)}" }.Where(v => !string.IsNullOrEmpty(v))),
                        Value = $"{st.Apps} apps · {st.Goals} G · {st.Assists} A{(st.Avg is double av ? " · " + F2(av) : "")}",
                    };
                })));
            var best = mine.Select(m => (m, p: m.Players.First(p => Same(p, t)))).Where(x => x.p.Rating is > 0).OrderByDescending(x => x.p.Rating).Take(5).ToList();
            if (best.Count > 0)
                page.Blocks.Add(Block.Lines_("His best matches", best.Select(x => new Line
                {
                    Text = $"{x.m.Club} {x.m.GoalsFor}–{x.m.GoalsAgainst} {x.m.Opponent}",
                    Sub = string.Join(" · ", new[] { x.m.Competition, ShortDate(x.m.Date), x.p.Goals > 0 ? $"{x.p.Goals} G" : null, x.p.Assists > 0 ? $"{x.p.Assists} A" : null }.Where(v => !string.IsNullOrEmpty(v))),
                    Value = F1(x.p.Rating!.Value), Tone = "gold",
                })));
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
                Tiles =
                {
                    new Tile { Label = "Players", Value = people.Count.ToString(Inv) },
                    new Tile { Label = "Countries", Value = groups.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Country not known", Value = unknown.ToString(Inv), Tone = unknown > 0 ? "muted" : "pos" },
                },
            });
            if (groups.Count == 0)
            {
                page.Blocks.Add(Block.Note_("Nations", "No player has a country yet. It is read from a player's profile in FM — open it once — or typed on his page here."));
                return;
            }
            AtlasMap(page, people);
            page.Blocks.Add(Block.Bars_("Players per country", groups.Take(15).Select(g => new Bar { Label = g.Key, Flag = g.Key, Value = g.Count().ToString(Inv), Fraction = g.Count() / (double)groups[0].Count(), Open = "nation:" + g.Key })));
            page.Blocks.Add(Block.Lines_("Every country", groups.Select(g =>
            {
                var stars = g.OrderByDescending(x => x.t.Apps).Take(3).Select(x => x.t.Name).ToList();
                var second = people.Count(x => string.Equals(x.profile?.SecondNation?.Trim(), g.Key, StringComparison.OrdinalIgnoreCase));
                return new Line
                {
                    Text = g.Key, Flag = g.Key, Sub = string.Join(", ", stars) + (second > 0 ? $" · +{second} with a second passport" : ""),
                    Value = $"{g.Count()} · {g.Sum(x => x.t.Apps)} apps · {g.Sum(x => x.t.Goals)} G", Open = "nation:" + g.Key,
                };
            })));
            if (unknown > 0) page.Blocks.Add(Block.Note_("", $"{unknown} player(s) have no country yet — Squad → By nation lists them for the save on screen."));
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
                Kind = "map", Title = "Where your players come from",
                Note = $"{count.Count} countr{(count.Count == 1 ? "y" : "ies")} painted — the more players, the stronger the colour; click a number to open its country."
                    + (off.Count > 0 ? $" Not on the map: {string.Join(", ", off)}." : ""),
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
            Line Row((PlayerTotals t, PlayerProfile? profile) x) => new Line
            {
                Text = x.t.Name,
                Sub = string.Join(" · ", new[] { x.profile?.Position, SavesOf(all, x.t).Count is > 1 and var n ? $"{n} saves" : null }.Where(v => !string.IsNullOrEmpty(v))),
                Value = x.t.Apps > 0 ? $"{x.t.Apps} apps · {x.t.Goals} G · {x.t.Assists} A" : "not played", Tone = x.t.Apps > 0 ? null : "muted",
                Open = "allplayer:" + x.t.Name,
            };
            page.Blocks.Add(new Block
            {
                Kind = "tiles",
                Tiles =
                {
                    new Tile { Label = "Players", Value = first.Count.ToString(Inv), Tone = "gold" },
                    new Tile { Label = "Appearances", Value = first.Sum(x => x.t.Apps).ToString(Inv) },
                    new Tile { Label = "Goals", Value = first.Sum(x => x.t.Goals).ToString(Inv), Tone = "pos" },
                },
            });
            if (first.Count > 0) page.Blocks.Add(new Block { Title = $"{first.Count} players", Flag = nation, Lines = first.Select(Row).ToList() });
            if (second.Count > 0) page.Blocks.Add(Block.Lines_($"Second passport · {second.Count}", second.Select(Row)));
            if (first.Count + second.Count == 0) page.Blocks.Add(Block.Note_(nation, "No players from there."));
        }
    }
}
