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

        /// <summary>The season's matches that still lack in-game data, and the FM screens to open for each.</summary>
        private static void MissingView(TrackerPage page, Ctx c)
        {
            if (c.Ms.Count == 0) { page.Blocks.Add(Block.Note_("Missing data", "No matches in this season yet.")); return; }
            var inUse = c.Ms.Any(Coverage.HasPlayerStats);
            var rows = c.Ms.Select(m => (m, gaps: Coverage.Of(m, inUse))).ToList();
            var open = rows.Where(r => r.gaps.Count > 0).ToList();
            var tiles = new Block { Kind = "tiles" };
            tiles.Tiles.Add(new Tile { Label = "Matches", Value = rows.Count.ToString(Inv) });
            tiles.Tiles.Add(new Tile { Label = "Complete", Value = (rows.Count - open.Count).ToString(Inv), Tone = "pos" });
            foreach (var g in Coverage.Gaps)
            {
                var n = rows.Count(r => r.gaps.Contains(g.Id));
                if (n > 0) tiles.Tiles.Add(new Tile { Label = "No " + g.Label.ToLowerInvariant(), Value = n.ToString(Inv), Tone = "neg" });
            }
            page.Blocks.Add(tiles);
            if (open.Count == 0) { page.Blocks.Add(Block.Note_("", "Every match of the season has its ratings, minutes, team stats and advanced stats.")); return; }
            page.Blocks.Add(Block.Note_("", "Open the match in FM and then the screens named on its row — each is read by itself (never while a match is being played)."));
            page.Blocks.Add(Block.Lines_($"{open.Count} matches to complete", open.AsEnumerable().Reverse().Select(r =>
            {
                var l = MatchLine(r.m);
                l.Sub = string.Join(" · ", new[] { l.Sub, "missing " + string.Join(", ", r.gaps.Select(g => Coverage.Label(g).ToLowerInvariant())) }.Where(x => !string.IsNullOrEmpty(x)));
                l.Value = string.Join(" → ", Coverage.Screens(r.gaps));
                l.Tone = "muted";
                return l;
            })));
        }

        /// <summary>What the plugin saved lately, newest first — this save's entries and the ones tied to no save.</summary>
        private static void ActivityView(TrackerPage page, Ctx c)
        {
            var mine = c.H.Activity.Where(a => a.SaveKey == null || a.SaveKey == c.SaveKey).Reverse().Take(80).ToList();
            if (mine.Count == 0) { page.Blocks.Add(Block.Note_("Activity", "Nothing saved yet in this save. Every screen FM shows is read by itself; what it saves is listed here.")); return; }
            foreach (var day in mine.GroupBy(a => a.Day ?? "").Select(g => g.ToList()))
                page.Blocks.Add(Block.Lines_(day[0].Day != null ? DayDate(day[0].Day) : "Before a date was known", day.Select(a => new Line
                {
                    Text = a.Title, Sub = a.Detail,
                    Value = a.How switch { "key" => "INS", "whistle" => "final whistle", "save" => "from the save", "sync" => "synced with the app", _ => "by itself" },
                    Tone = a.Tone is "pos" or "neg" or "gold" ? a.Tone : "muted",
                })));
        }

        private static void DataView(TrackerPage page, Ctx c, string view)
        {
            switch (view)
            {
                case "fromsave": FromSaveView(page, c); return;
                case "syncapp": SyncView(page, c); return;
                case "missing": MissingView(page, c); return;
                case "activity": ActivityView(page, c); return;
                case "merge":
                    var players = Totals(c.All).OrderBy(t => t.Name, StringComparer.Ordinal).ToList();
                    if (players.Count == 0) { page.Blocks.Add(Block.Note_("Merge players", "No players in this save yet.")); return; }
                    page.Blocks.Add(Block.Note_("", "Pick the player saved under a wrong name, then the one he really is."));
                    page.Blocks.Add(Block.Lines_($"{players.Count} players in this save", players.Select(t => new Line
                    {
                        Text = t.Name, Sub = $"{t.Apps} apps{(t.FmId != null ? " · FM id " + t.FmId : "")}", Value = "Merge into…", Tone = "muted", Open = "mergeinto:" + t.Name,
                    })));
                    return;
                case "deleted":
                    var gone = c.H.Deleted.Where(m => m.SaveKey == c.SaveKey).ToList();
                    if (gone.Count == 0) { page.Blocks.Add(Block.Note_("Deleted matches", "Nothing deleted. A match is deleted from its own page (open it, then Delete).")); return; }
                    page.Blocks.Add(Block.Lines_("Deleted matches", gone.Select(m =>
                    {
                        var l = MatchLine(m);
                        l.Open = null;
                        l.Actions.Add(Act("Restore", "match.restore:" + m.Id, "pos"));
                        return l;
                    })));
                    return;
                case "saves":
                    SavesView(page, c);
                    return;
                case "aliases":
                    if (c.H.NameAliases.Count == 0) { page.Blocks.Add(Block.Note_("Remembered names", "None yet — every merge is remembered here, so a later match under the old name lands on the right player.")); return; }
                    page.Blocks.Add(Block.Lines_("A match under the name on the left is saved under the one on the right", c.H.NameAliases.OrderBy(kv => kv.Key, StringComparer.Ordinal)
                        .Select(kv => new Line { Text = kv.Key, Value = kv.Value })));
                    return;
                default:
                    var pairs = DataFixes.SuspectedDuplicates(c.H, c.SaveKey);
                    if (pairs.Count == 0) { page.Blocks.Add(Block.Note_("Check names", "No two names in this save look like one player.")); return; }
                    page.Blocks.Add(Block.Lines_($"{pairs.Count} names that may be one player", pairs.Select(p => new Line
                    {
                        Text = $"{p.Keep}   /   {p.Merge}",
                        Sub = $"{p.Reason} · {p.KeepApps} and {p.MergeApps} apps · never played in the same match",
                        Tone = p.Sure ? "gold" : null,
                        Actions =
                        {
                            Act($"Same — keep {p.Keep}", $"merge:{p.Keep}|{p.Merge}", "pos"),
                            Act($"keep {p.Merge}", $"merge:{p.Merge}|{p.Keep}"),
                            Act("Different", $"notsame:{p.Keep}|{p.Merge}", "muted"),
                        },
                    })));
                    return;
            }
        }

        private static void MergeIntoPage(TrackerPage page, Ctx c, string name)
        {
            page.Detail = true;
            page.Title = $"Merge {name} into …";
            page.Subtitle = "His matches, goals and transfers move to the player you pick, and the name is remembered.";
            var others = Totals(c.All).Where(t => t.Name != name).OrderByDescending(t => DataFixes.SurnameMatch(t.Name, name)).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
            page.Blocks.Add(Block.Lines_("Who he really is", others.Select(t => new Line
            {
                Text = t.Name,
                Sub = $"{t.Apps} apps{(t.FmId != null ? " · FM id " + t.FmId : "")}{(DataFixes.SurnameMatch(t.Name, name) ? " · same surname" : "")}",
                Actions = { Act("Merge into this", $"merge:{t.Name}|{name}", "pos") },
            })));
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

        /// <summary>A card of the Saves / From the save / Sync pages: where it sits and what it covers.</summary>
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
            if (saves.Count == 0) { DataCard(page, Block.Note_("Saves", "No saves yet — the first recorded match makes one."), "datamain", "none yet"); return; }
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
            if (s == null) { page.Title = "Save"; page.Blocks.Add(Block.Note_("", "That save is no longer there.")); return; }
            page.Title = s.Name.Length > 0 ? s.Name : s.Club;
            page.Subtitle = SaveSummary(c.H, s);
            page.Blocks.Add(new Block
            {
                Kind = "edit",
                Title = "Rename",
                Fields = { new Field { Key = "name", Label = "Save name", Value = s.Name } },
                Actions =
                {
                    Act("Save name", "save.rename:" + s.Key, "pos"),
                    s.Closed ? Act("Reopen this save", "save.reopen:" + s.Key, "pos") : Act("Close this save", "save.close:" + s.Key, "neg"),
                },
            });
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
            if (entries.Count == 0) { RecordCard(page, Block.Note_($"{c.Club} Hall of Fame", "Empty — the app's Hall of Fame comes across with import.json, or add entries here."), "recordwide", "no entries"); return; }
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
            var categories = c.H.HallOfFame.Where(x => ClubKey.Same(x.Club, c.Club)).Select(x => x.Category).Distinct().ToList();
            page.Blocks.Add(new Block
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
            });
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
