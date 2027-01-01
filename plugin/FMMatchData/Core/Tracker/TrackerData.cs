using System;
using System.Collections.Generic;
using System.Linq;
using static FMMatchData.Core.Screens.Bindings;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Phase 5 — fixing the data in FM: the Data tab (names that may be one player, merging,
    /// deleted matches, remembered names), editing a match, and the club's Hall of Fame.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static ActionButton Act(string label, string action, string? tone = null) => new() { Label = label, Action = action, Tone = tone };

        // ── Data → Missing data / Activity: the app's plugin screen ──────

        /// <summary>A match as the Data lists name it — its score, the club beside its crest, competition and date; no value of its own.</summary>
        private static Line DataMatch(StoredMatch m)
        {
            var l = MatchLine(m);
            l.Text = $"{m.GoalsFor}–{m.GoalsAgainst} vs {m.Opponent} ({VenueLetter(m.Venue)})";
            l.Clubs = ClubOf(m.Opponent, l.Text);
            l.Value = null;
            l.Tone = null;
            return l;
        }

        /// <summary>The season's matches that still lack in-game data, and the FM screens to open for each.</summary>
        private static void MissingView(TrackerPage page, Ctx c)
        {
            if (c.Season != null && c.H.Saves.Any(s => s.Key == c.SaveKey)) page.Scope += " · " + c.Season;
            if (c.Ms.Count == 0) { DataCard(page, Block.Empty_("Missing data", "No matches in this season yet. Once one is stored, it is listed here for as long as one of its FM screens hasn't been read."), "datawide", ""); return; }
            var inUse = c.Ms.Any(Coverage.HasPlayerStats);
            var rows = c.Ms.Select(m => (m, gaps: Coverage.Of(m, inUse))).ToList();
            var open = rows.Where(r => r.gaps.Count > 0).ToList();
            var tiles = new Block { Kind = "tiles", Note = "This season's matches. One match can be counted under more than one thing it lacks." };
            tiles.Tiles.Add(new Tile { Label = "Matches", Value = rows.Count.ToString(Inv) });
            tiles.Tiles.Add(new Tile { Label = "Complete", Value = (rows.Count - open.Count).ToString(Inv), Tone = "pos" });
            foreach (var g in Coverage.Gaps)
            {
                var n = rows.Count(r => r.gaps.Contains(g.Id));
                if (n > 0) tiles.Tiles.Add(new Tile { Label = "No " + g.Label.ToLowerInvariant(), Value = n.ToString(Inv), Tone = "neg" });
            }
            DataCard(page, tiles, "datatiles");
            if (open.Count == 0) { DataCard(page, Block.Note_("Nothing to complete", "Every match of the season has its ratings, minutes, team stats and advanced stats. A new match is listed here until its screens are read."), "datawide", "every match complete"); return; }
            var list = Block.Lines_($"{open.Count} matches to complete", open.AsEnumerable().Reverse().Select(r =>
            {
                var l = DataMatch(r.m);
                l.Sub = string.Join(" · ", new[] { l.Sub, "missing " + string.Join(", ", r.gaps.Select(g => Coverage.Label(g).ToLowerInvariant())) }.Where(x => !string.IsNullOrEmpty(x)));
                l.Value = string.Join(" → ", Coverage.Screens(r.gaps));
                l.WrapValue = true;
                l.Tone = "muted";
                return l;
            }));
            list.Note = "Open the match in FM and then the screens named on its row — each is read by itself (never while a match is being played).";
            DataCard(page, list, "datawide", "the screens to open in FM");
        }

        /// <summary>Whether <paramref name="name"/> stands in <paramref name="text"/> as a whole name, not inside a longer word.</summary>
        private static bool Names(string text, string name)
        {
            for (var at = text.IndexOf(name, StringComparison.Ordinal); at >= 0; at = text.IndexOf(name, at + 1, StringComparison.Ordinal))
                if ((at == 0 || !char.IsLetter(text[at - 1])) && (at + name.Length == text.Length || !char.IsLetter(text[at + name.Length]))) return true;
            return false;
        }

        /// <summary>The one name of a list that a text carries (a shorter one inside it doesn't count); null when it carries none, or several.</summary>
        private static string? OnlyName(string? text, List<string> names)
        {
            if (string.IsNullOrEmpty(text)) return null;
            var found = names.Where(n => Names(text!, n)).ToList();
            var whole = found.Where(n => !found.Any(o => o.Length > n.Length && Names(o, n))).ToList();
            return whole.Count == 1 ? whole[0] : null;
        }

        /// <summary>What the plugin saved lately, newest first — this save's entries and the ones tied to no save.</summary>
        private static void ActivityView(TrackerPage page, Ctx c)
        {
            var mine = c.H.Activity.Where(a => a.SaveKey == null || a.SaveKey == c.SaveKey).Reverse().Take(80).ToList();
            if (mine.Count == 0) { DataCard(page, Block.Empty_("Activity", "Nothing saved yet in this save. Every screen FM shows is read by itself; what it saves is listed here."), "datawide", ""); return; }
            // An entry is plain text: where it names one player, or one other club, his picture / its crest stands beside it.
            var squad = c.H.Squads.FirstOrDefault(s => s.SaveKey == c.SaveKey);
            var players = c.All.SelectMany(m => m.Players).Select(p => p.Name).Concat(squad?.Players.Select(p => p.Name) ?? Enumerable.Empty<string>())
                .Concat(squad?.Former.Select(p => p.Name) ?? Enumerable.Empty<string>()).Where(n => n.Length > 2).Distinct().ToList();
            var clubs = c.All.Select(m => m.Opponent).Where(n => n.Length > 2 && n != c.Club).Distinct().ToList();
            foreach (var day in mine.GroupBy(a => a.Day ?? "").Select(g => g.ToList()))
                DataCard(page, Block.Lines_(day[0].Day != null ? DayDate(day[0].Day) : "Before a date was known", day.Select(a =>
                {
                    var who = OnlyName(a.Title, players) ?? OnlyName(a.Detail, players);
                    var club = who == null ? OnlyName(a.Title, clubs) ?? OnlyName(a.Detail, clubs) : null;
                    return new Line
                    {
                        Text = a.Title, Sub = a.Detail,
                        Player = who != null ? new Named { Name = who, Text = who } : null,
                        Clubs = club != null ? ClubOf(club, a.Title) : null,
                        Value = a.How switch { "key" => "INS", "whistle" => "final whistle", "save" => "from the save", "sync" => "synced with the app", _ => "by itself" },
                        Tone = a.Tone is "pos" or "neg" or "gold" ? a.Tone : "muted",
                    };
                })), "datawide", $"{day.Count} saved");
        }

        /// <summary>What a merge does, wherever one is offered.</summary>
        private const string MergeMoves = "His matches, goals and transfers move to the player you pick, and the name is remembered.";

        private static string AppsOf(PlayerTotals t) => $"{t.Apps} apps{(t.FmId != null ? " · FM id " + t.FmId : "")}";

        private static void DataView(TrackerPage page, Ctx c, string view)
        {
            page.Scope = DataScope(c);
            switch (view)
            {
                case "fromsave": FromSaveView(page, c); return;
                case "syncapp": SyncView(page, c); return;
                case "missing": MissingView(page, c); return;
                case "activity": ActivityView(page, c); return;
                case "merge":
                    var players = Totals(c.All).OrderBy(t => t.Name, StringComparer.Ordinal).ToList();
                    if (players.Count == 0) { DataCard(page, Block.Empty_("Merge players", "No players in this save yet. Everyone who plays in a stored match is listed here."), "datawide", ""); return; }
                    DataCard(page, Block.Note_("", "Pick the player saved under a wrong name, then the one he really is. " + MergeMoves), "datanote");
                    DataCard(page, Block.Lines_($"{players.Count} players in this save", players.Select(t => new Line
                    {
                        Text = t.Name, Sub = AppsOf(t), Value = "Merge into…", Tone = "muted", Open = "mergeinto:" + t.Name,
                        Player = new Named { Name = t.Name, Text = t.Name },
                    })), "datawide", "pick the wrong name");
                    return;
                case "deleted":
                    var gone = c.H.Deleted.Where(m => m.SaveKey == c.SaveKey).ToList();
                    if (gone.Count == 0) { DataCard(page, Block.Note_("Deleted matches", "Nothing deleted. A match is deleted from its own page (open it, then Delete), and waits here so it can come back."), "datawide", "none"); return; }
                    var bin = Block.Lines_("Deleted matches", gone.Select(m =>
                    {
                        var l = DataMatch(m);
                        l.Open = null;
                        l.Actions.Add(Act("Restore", "match.restore:" + m.Id, "pos"));
                        return l;
                    }));
                    bin.Note = "A deleted match counts nowhere. Restore puts it back as it was.";
                    DataCard(page, bin, "datawide", $"{gone.Count} in this save");
                    return;
                case "saves":
                    SavesView(page, c);
                    return;
                case "aliases":
                    if (c.H.NameAliases.Count == 0) { DataCard(page, Block.Note_("Remembered names", "None yet — every merge is remembered here, so a later match under the old name lands on the right player."), "datawide", "none"); return; }
                    DataCard(page, Block.Note_("", "A match under the name on top is saved under the one below it, in every save."), "datanote");
                    DataCard(page, Block.Lines_("Remembered names", c.H.NameAliases.OrderBy(kv => kv.Key, StringComparer.Ordinal)
                        .Select(kv => new Line { Text = kv.Key, SubPlayers = new List<Named> { new() { Name = kv.Value, Text = "saved under " + kv.Value } } })), "datawide", $"{c.H.NameAliases.Count} · every save");
                    return;
                default:
                    var pairs = DataFixes.SuspectedDuplicates(c.H, c.SaveKey);
                    if (pairs.Count == 0) { DataCard(page, Block.Note_("Check names", "No two names in this save look like one player. A pair is listed here when two names that never played in the same match share an FM id or a surname, or are spelled almost alike."), "datawide", "nothing to check"); return; }
                    var check = Block.Lines_($"{pairs.Count} names that may be one player", pairs.Select(p => new Line
                    {
                        Text = $"{p.Keep}   /   {p.Merge}",
                        Players = new List<Named> { new() { Name = p.Keep, Text = p.Keep }, new() { Name = p.Merge, Text = p.Merge } },
                        Sub = $"{p.Reason} · {p.KeepApps} and {p.MergeApps} apps · never played in the same match",
                        Tone = p.Sure ? "gold" : null,
                        Actions =
                        {
                            Act($"Same — keep {p.Keep}", $"merge:{p.Keep}|{p.Merge}", "pos"),
                            Act($"keep {p.Merge}", $"merge:{p.Merge}|{p.Keep}"),
                            Act("Different", $"notsame:{p.Keep}|{p.Merge}", "muted"),
                        },
                    }));
                    check.Note = "Merging moves his matches, goals and transfers to the name kept, and the old name is remembered for later matches. Different leaves them two players and takes the pair off this list.";
                    DataCard(page, check, "datawide", "merge, or tell them apart");
                    return;
            }
        }

        private static void MergeIntoPage(TrackerPage page, Ctx c, string name)
        {
            page.Detail = true;
            page.Title = $"Merge {name} into …";
            var totals = Totals(c.All);
            page.Subtitle = totals.FirstOrDefault(t => t.Name == name) is { } him ? AppsOf(him) : "";
            page.Scope = DataScope(c);
            DataCard(page, Block.Note_("", MergeMoves), "datanote");
            var others = totals.Where(t => t.Name != name).OrderByDescending(t => DataFixes.SurnameMatch(t.Name, name)).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
            if (others.Count == 0) { DataCard(page, Block.Note_("Who he really is", "There is no other player in this save to merge him into. Everyone who plays in a stored match is listed here."), "datawide", "nobody else"); return; }
            DataCard(page, Block.Lines_("Who he really is", others.Select(t => new Line
            {
                Text = t.Name,
                Sub = $"{AppsOf(t)}{(DataFixes.SurnameMatch(t.Name, name) ? " · same surname" : "")}",
                Player = new Named { Name = t.Name, Text = t.Name },
                Actions = { Act("Merge into this", $"merge:{t.Name}|{name}", "pos") },
            })), "datawide", $"{others.Count} others in this save");
        }

        // ── Saves: close a finished career, reopen it, rename ───────────

        private static string SaveSummary(History h, SaveInfo s)
        {
            var ms = h.Matches.Where(m => m.SaveKey == s.Key).ToList();
            var last = ms.Select(m => m.Date).Where(d => d != null).OrderByDescending(d => d, StringComparer.Ordinal).FirstOrDefault();
            return string.Join(" · ", new[]
            {
                s.GameVersion.Length > 0 ? s.GameVersion : null, s.Club.Length > 0 ? s.Club : null, $"{ms.Count} matches",
                last != null ? "last " + DayDate(last) + " " + last.Substring(0, 4) : null,
                s.Closed ? "closed" + (s.ClosedOn != null ? " " + DayDate(s.ClosedOn) : "") : null,
            }.Where(x => x != null));
        }

        /// <summary>A card of the Data pages: where it sits and what it covers.</summary>
        private static void DataCard(TrackerPage page, Block b, string slot, string? source = null) { b.Slot = slot; b.Source = source; page.Blocks.Add(b); }

        /// <summary>The save on screen, for the page's pill.</summary>
        private static string DataScope(Ctx c) =>
            c.H.Saves.FirstOrDefault(s => s.Key == c.SaveKey) is { } s ? "Save · " + (s.Name.Length > 0 ? s.Name : s.Club) : "No save yet";

        /// <summary>The club a row names, for its crest; null when the row names none.</summary>
        private static List<Named>? ClubOf(string club, string text) => club.Length > 0 ? new List<Named> { new() { Name = club, Text = text } } : null;

        private static void SavesView(TrackerPage page, Ctx c)
        {
            page.Scope = DataScope(c);
            // The save FM is playing — not the one picked in the header, which may be another.
            var now = c.Playing ?? c.SaveKey;
            DataCard(page, Block.Note_("New career, same club", "Starting a new career with a club you already have a save of? Close the old save first — the next match then starts a new one. A closed save stays here and in every \"All saves\" record; reopen it any time."), "dataside", "close the old one first");
            var saves = c.H.Saves.OrderBy(s => s.Closed).ThenByDescending(s => s.Key == now).ThenBy(s => s.Name, StringComparer.OrdinalIgnoreCase).ToList();
            // A new career by hand: for when FM hasn't told the plugin which club you manage yet.
            var lastClub = c.Club.Length > 0 ? c.Club : saves.LastOrDefault()?.Club ?? "";
            page.Blocks.Add(new Block
            {
                Kind = "edit",
                Slot = "dataside", Source = "by hand",
                Title = "Start a new save",
                Fields =
                {
                    new Field { Key = "name", Label = "Save name", Value = "" },
                    new Field { Key = "club", Label = "The club you manage", Value = lastClub },
                },
                Actions = { Act("Start new save", "save.new:", "pos") },
            });
            if (saves.Count == 0) { DataCard(page, Block.Empty_("Saves", "No saves yet — the first recorded match makes one."), "datamain", ""); return; }
            DataCard(page, Block.Lines_("Saves", saves.Select(s => new Line
            {
                Text = s.Name.Length > 0 ? s.Name : s.Club,
                Sub = SaveSummary(c.H, s),
                Clubs = ClubOf(s.Club, s.Name.Length > 0 ? s.Name : s.Club),
                Tone = s.Closed ? "muted" : s.Key == now ? "gold" : null,
                Value = s.Key == now && !s.Closed ? "now playing" : null,
                Open = "save:" + s.Key,
                Actions = s.Closed
                    ? new List<ActionButton> { Act("Reopen", "save.reopen:" + s.Key, "pos") }
                    : s.Key == now
                        ? new List<ActionButton> { Act("Close", "save.close:" + s.Key, "neg") }
                        : new List<ActionButton> { Act("Play this save", "save.play:" + s.Key, "pos"), Act("Close", "save.close:" + s.Key, "neg") },
            })), "datamain", $"{saves.Count} on this PC");
        }

        private static void SavePage(TrackerPage page, Ctx c, string key)
        {
            page.Detail = true;
            var s = c.H.Saves.FirstOrDefault(x => x.Key == key);
            if (s == null) { page.Title = "Save"; RecordCard(page, Block.Empty_("Save not found", "That save is no longer in the history.", "Data → Saves here lists the ones that are."), "openmain", "this PC"); return; }
            page.Title = s.Name.Length > 0 ? s.Name : s.Club;
            page.HeadClub = s.Club;
            var ms = c.H.Matches.Where(m => m.SaveKey == s.Key).ToList();
            var last = ms.Select(m => m.Date).Where(d => d != null).OrderByDescending(d => d, StringComparer.Ordinal).FirstOrDefault();
            string Day(string d) => DayDate(d) + " " + d.Substring(0, 4);
            page.Subtitle = string.Join(" · ", new[] { s.GameVersion, s.Club }.Where(x => x.Length > 0));
            RecordCard(page, new Block
            {
                Kind = "edit",
                Title = "Rename",
                Fields = { new Field { Key = "name", Label = "Save name", Value = s.Name } },
                Actions =
                {
                    Act("Save name", "save.rename:" + s.Key, "pos"),
                    s.Closed ? Act("Reopen this save", "save.reopen:" + s.Key, "pos") : Act("Close this save", "save.close:" + s.Key, "neg"),
                },
            }, "openmain", "on this PC");
            var facts = new List<Line>();
            if (s.GameVersion.Length > 0) facts.Add(new Line { Text = "Game", Value = s.GameVersion });
            if (s.Club.Length > 0) facts.Add(new Line { Text = "Club", Value = s.Club, ValueClub = s.Club });
            facts.Add(new Line { Text = "Matches", Value = ms.Count.ToString(Inv) });
            facts.Add(last != null ? new Line { Text = "Last match", Value = Day(last) } : new Line { Text = "Last match", Value = "none yet", Tone = "muted" });
            facts.Add(new Line { Text = "State", Value = s.Closed ? "Closed" + (s.ClosedOn != null ? " " + Day(s.ClosedOn) : "") : "Open" });
            RecordCard(page, Block.Lines_("About this save", facts), "openabout", "this save");
        }

        /// <summary>The edit form under a match.</summary>
        private static void MatchEdit(TrackerPage page, StoredMatch m)
        {
            page.Blocks.Add(new Block
            {
                Kind = "edit",
                Group = "edit",
                Title = "Edit this match",
                Fields =
                {
                    new Field { Key = "opponent", Label = "Opponent", Value = m.Opponent },
                    new Field { Key = "competition", Label = "Competition", Value = m.Competition ?? "" },
                    new Field { Key = "date", Label = "Date (YYYY-MM-DD)", Value = m.Date ?? "" },
                    new Field { Key = "venue", Label = "Venue", Value = m.Venue, Options = DataFixes.Venues.ToList() },
                    new Field { Key = "stadium", Label = "Stadium", Value = m.Stadium ?? "" },
                    new Field { Key = "goalsFor", Label = "Our goals", Value = m.GoalsFor.ToString(Inv) },
                    new Field { Key = "goalsAgainst", Label = "Their goals", Value = m.GoalsAgainst.ToString(Inv) },
                },
                Actions = { Act("Save changes", "match.save:" + m.Id, "pos"), Act("Delete match", "match.delete:" + m.Id, "neg") },
            });
        }

        // ── Hall of Fame ───────────────────────────────────────────────

        private static void HofView(TrackerPage page, Ctx c)
        {
            var entries = c.H.HallOfFame.Where(e => ClubKey.Same(e.Club, c.Club)).ToList();
            var add = Block.Lines_("", new[] { new Line { Text = "Add an entry", Sub = "a legend, a trophy, a club record …", Value = "+", Tone = "pos", Open = "hof:new" } });
            add.Slot = "recordadd";
            page.Blocks.Add(add);
            // The club's own, kept across its saves — so no card here says "whole save".
            if (entries.Count == 0) { RecordCard(page, Block.Empty_($"{c.Club} Hall of Fame", "Empty — the app's Hall of Fame comes across with import.json, or add entries here."), "recordwide", ""); return; }
            foreach (var g in entries.GroupBy(e => e.Category).OrderBy(g => g.Min(e => e.Sort)))
                RecordCard(page, Block.Lines_(g.Key, g.OrderBy(e => e.Sort).Select(e => new Line
                {
                    Player = e.Player != null ? new Named { Name = e.Player, Text = e.Player } : null,
                    Text = (e.Shirt != null ? $"#{e.Shirt}  " : "") + (e.Player ?? e.Value ?? ""),
                    Sub = string.Join(" · ", new[] { e.Player != null ? e.Value : null, e.Detail }.Where(x => !string.IsNullOrEmpty(x))),
                    Open = "hof:" + e.Id,
                    Actions = { Act("Delete", "hof.delete:" + e.Id, "neg") },
                })), "recordcard", g.Count() == 1 ? "1 entry" : $"{g.Count()} entries",
                    g.Any(e => e.Shirt != null) ? "A shirt number here is the entry's own: a later squad read never changes it." : "");
        }

        private static void HofPage(TrackerPage page, Ctx c, string id)
        {
            page.Detail = true;
            var e = id == "new" ? null : c.H.HallOfFame.FirstOrDefault(x => x.Id == id);
            page.Title = e == null ? $"New Hall of Fame entry · {c.Club}" : (e.Player ?? e.Value ?? "Entry");
            page.Subtitle = e?.Category ?? "";
            if (!string.IsNullOrEmpty(e?.Player)) page.HeadPlayer = new Named { Name = e!.Player!, Text = e.Player! };
            var categories = c.H.HallOfFame.Where(x => ClubKey.Same(x.Club, c.Club)).Select(x => x.Category).Distinct().ToList();
            RecordCard(page, new Block
            {
                Kind = "edit",
                Title = e == null ? "Add" : "Edit",
                Fields =
                {
                    new Field { Key = "category", Label = categories.Count > 0 ? $"Category ({string.Join(", ", categories.Take(5))} …)" : "Category", Value = e?.Category ?? "" },
                    new Field { Key = "player", Label = "Player / name", Value = e?.Player ?? "" },
                    new Field { Key = "value", Label = "Value (a number, a year, a title)", Value = e?.Value ?? "" },
                    new Field { Key = "detail", Label = "Detail", Value = e?.Detail ?? "" },
                    new Field { Key = "shirt", Label = "Shirt number", Value = e?.Shirt?.ToString(Inv) ?? "" },
                },
                Actions = e == null
                    ? new List<ActionButton> { Act("Add", "hof.save:new", "pos") }
                    : new List<ActionButton> { Act("Save", "hof.save:" + e.Id, "pos"), Act("Delete", "hof.delete:" + e.Id, "neg") },
            }, "openmain", "the club's own, kept across its saves");
        }
    }

    /// <summary>What a button did — said in a pop-up; Back = return from the page it was on.</summary>
    public sealed class ActionResult
    {
        public string Message = "";
        public string Tone = "pos";
        public bool Back;
        public bool Changed;
        /// <summary>A page to open next (a search's results) — nothing was changed.</summary>
        public string? Open;
    }

    /// <summary>Runs a Tracker button (ActionButton.Action) on the history. Pure; Data.cs saves when Changed.</summary>
    public static class TrackerActions
    {
        public static ActionResult Run(History h, string saveKey, string club, string action, IDictionary<string, string> fields)
        {
            var i = action.IndexOf(':');
            var kind = i < 0 ? action : action.Substring(0, i);
            var arg = i < 0 ? "" : action.Substring(i + 1);
            string[] Two() { var p = arg.Split('|'); return p.Length == 2 ? p : new[] { arg, "" }; }
            switch (kind)
            {
                case "career.search":
                {
                    var q = (fields.TryGetValue("q", out var text) ? text : "").Trim();
                    return q.Length == 0 ? new ActionResult { Message = "Type a name first", Tone = "muted" } : new ActionResult { Message = "", Open = "careerplayers:" + q };
                }
                case "merge":
                {
                    var (keep, merge) = (Two()[0], Two()[1]);
                    if (keep.Length == 0 || merge.Length == 0 || keep == merge) return new ActionResult { Message = "Pick two different players.", Tone = "neg" };
                    var n = DataFixes.MergePlayers(h, keep, merge);
                    Sync.TrackerFixes.Merged(h, keep, merge);
                    return new ActionResult { Message = $"{merge} is now {keep} ({n} rows) — remembered for later matches", Changed = true, Back = true };
                }
                case "notsame":
                {
                    var (a, b) = (Two()[0], Two()[1]);
                    DataFixes.MarkNotSame(h, a, b);
                    return new ActionResult { Message = $"{a} and {b} stay two players", Tone = "muted", Changed = true };
                }
                case "match.save":
                {
                    var edited = h.Matches.FirstOrDefault(x => x.Id == arg);
                    var before = edited != null ? Sync.TrackerFixes.BeforeEdit(edited) : default;
                    var error = DataFixes.EditMatch(h, arg, fields);
                    if (error == null && edited != null) Sync.TrackerFixes.Edited(h, edited, before);
                    return error != null ? new ActionResult { Message = error, Tone = "neg" } : new ActionResult { Message = "Match saved", Changed = true };
                }
                case "match.delete":
                    if (h.Matches.FirstOrDefault(x => x.Id == arg) is { } doomed) Sync.TrackerFixes.Deleted(h, doomed);
                    return DataFixes.DeleteMatch(h, arg)
                        ? new ActionResult { Message = "Match deleted — Data → Deleted matches brings it back", Tone = "neg", Changed = true, Back = true }
                        : new ActionResult { Message = "That match is no longer there.", Tone = "neg" };
                case "match.restore":
                    if (h.Deleted.FirstOrDefault(x => x.Id == arg) is { } back) Sync.TrackerFixes.Restored(h, back);
                    return DataFixes.RestoreMatch(h, arg)
                        ? new ActionResult { Message = "Match restored", Changed = true }
                        : new ActionResult { Message = "That match is no longer in the bin.", Tone = "neg" };
                case "hof.save":
                {
                    var error = DataFixes.SaveHof(h, club, arg, fields);
                    if (error == null && (arg == "new" ? h.HallOfFame.LastOrDefault() : h.HallOfFame.FirstOrDefault(x => x.Id == arg)) is { } entry)
                        Sync.TrackerFixes.HofSaved(h, entry);
                    return error != null ? new ActionResult { Message = error, Tone = "neg" } : new ActionResult { Message = arg == "new" ? "Added to the Hall of Fame" : "Saved", Changed = true, Back = true };
                }
                case "player.save":
                {
                    var (name, id) = (Two()[0], Two()[1]);
                    long? fmId = long.TryParse(id, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var n) ? n : null;
                    var error = Profiles.Save(h, name, fmId, fields);
                    if (error == null && Profiles.Find(h, name, fmId) is { } profile) Sync.TrackerFixes.PlayerSaved(h, profile);
                    return error != null ? new ActionResult { Message = error, Tone = "neg" } : new ActionResult { Message = $"{name}'s details saved", Changed = true };
                }
                case "save.new":
                {
                    var club2 = fields.TryGetValue("club", out var cl) ? cl.Trim() : "";
                    var name2 = fields.TryGetValue("name", out var nm) ? nm.Trim() : "";
                    var gv = fields.TryGetValue("gameVersion", out var g) && g.Length > 0 ? g : "FM";
                    if (club2.Length == 0) return new ActionResult { Message = "Write the club you manage.", Tone = "neg" };
                    if (name2.Length == 0) name2 = $"{club2} ({gv})";
                    if (h.Saves.Any(x => string.Equals(x.Name, name2, StringComparison.OrdinalIgnoreCase)))
                        return new ActionResult { Message = $"A save is already called \"{name2}\" — give this one another name.", Tone = "neg" };
                    var made = new SaveInfo { Key = "local-" + Guid.NewGuid().ToString("N").Substring(0, 12), Name = name2, GameVersion = gv, Club = club2 };
                    h.Saves.Add(made);
                    h.Playing[gv] = made.Key;
                    h.Clubs[gv] = club2;
                    return new ActionResult { Message = $"\"{name2}\" started — everything from now on is saved in it", Changed = true };
                }
                case "save.play":
                {
                    // An existing save (an imported one, say) set as the one being played — as "save.new" does for a new one.
                    var save = h.Saves.FirstOrDefault(x => x.Key == arg);
                    if (save == null) return new ActionResult { Message = "That save is no longer there.", Tone = "neg" };
                    if (save.Closed) return new ActionResult { Message = "Reopen the save first.", Tone = "neg" };
                    if (save.Club.Length == 0) return new ActionResult { Message = "That save has no club — start a new save instead.", Tone = "neg" };
                    var gv = fields.TryGetValue("gameVersion", out var g) && g.Length > 0 ? g : save.GameVersion;
                    if (save.GameVersion.Length > 0 && save.GameVersion != gv)
                        return new ActionResult { Message = $"\"{save.Name}\" is an {save.GameVersion} save — this is {gv}.", Tone = "neg" };
                    h.Playing[gv] = save.Key;
                    h.Clubs[gv] = save.Club;
                    return new ActionResult { Message = $"Now playing \"{(save.Name.Length > 0 ? save.Name : save.Club)}\" — everything from now on is saved in it", Changed = true };
                }
                case "save.close":
                case "save.reopen":
                {
                    var save = h.Saves.FirstOrDefault(x => x.Key == arg);
                    if (save == null) return new ActionResult { Message = "That save is no longer there.", Tone = "neg" };
                    var close = kind == "save.close";
                    if (save.Closed == close) return new ActionResult { Message = close ? "Already closed" : "Already open", Tone = "muted" };
                    save.Closed = close;
                    if (close) foreach (var k in h.Playing.Where(kv => kv.Value == save.Key).Select(kv => kv.Key).ToList()) h.Playing.Remove(k);
                    save.ClosedOn = close ? (fields.TryGetValue("today", out var on) ? on : save.ClosedOn) : null;
                    var name = save.Name.Length > 0 ? save.Name : save.Club;
                    return close
                        ? new ActionResult { Message = $"\"{name}\" closed — your next match with {save.Club} starts a new save", Tone = "muted", Changed = true }
                        : new ActionResult { Message = $"\"{name}\" reopened", Changed = true };
                }
                case "save.rename":
                {
                    var save = h.Saves.FirstOrDefault(x => x.Key == arg);
                    var name = fields.TryGetValue("name", out var typed) ? typed.Trim() : "";
                    if (save == null) return new ActionResult { Message = "That save is no longer there.", Tone = "neg" };
                    if (name.Length == 0) return new ActionResult { Message = "Give the save a name.", Tone = "neg" };
                    if (h.Saves.Any(x => x.Key != arg && string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase)))
                        return new ActionResult { Message = $"Another save is already called \"{name}\".", Tone = "neg" };
                    save.Name = name;
                    return new ActionResult { Message = $"Renamed to \"{name}\"", Changed = true };
                }
                case "hof.delete":
                    if (h.HallOfFame.FirstOrDefault(x => x.Id == arg) is { } gone) Sync.TrackerFixes.HofDeleted(h, gone);
                    return DataFixes.DeleteHof(h, arg)
                        ? new ActionResult { Message = "Removed from the Hall of Fame", Tone = "neg", Changed = true, Back = true }
                        : new ActionResult { Message = "That entry is no longer there.", Tone = "neg" };
            }
            return new ActionResult { Message = "Unknown action: " + action, Tone = "neg" };
        }
    }
}
