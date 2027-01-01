using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Save;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Data → From the save (0.28.0, phase A): the club's matches as the save file tells them, each
    /// beside what the screens stored — the same, new to us, or different — and what the save would
    /// fill in. "Read the save now" reads the newest save again; 0.29.0 (phase B): "Fill in from the
    /// save" writes what the history lacks, fill-only (SaveFill), and hands it to the app.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;

        private static string StatusLabel(string s) => s switch { "same" => "✓ same", "new" => "new to us", "friendly" => "friendly · not kept", "differs" => "differs", _ => "unsure" };
        private static string? StatusTone(string s) => s switch { "same" => "pos", "new" => "gold", "differs" => "neg", _ => "muted" };

        private static void FromSaveView(TrackerPage page, Ctx c)
        {
            var read = SaveReader.Last;
            page.Scope = DataScope(c);
            var button = new Line
            {
                Text = "Read your save",
                Sub = "The newest save in FM's games folder — your matches of the season, read in the background. Reading changes nothing: this page shows what the save holds beside what the screens stored.",
                            };
            // A read that failed: the button to try again stands under that sentence instead.
            if (read == null || read.Ok) button.Actions.Add(Act(read == null ? "Read the save now" : "Read it again", "savefile.read", "pos"));
            if (SaveReader.Auto)
                button.Sub = "Read by itself every time FM saves (autosave or by hand) and filled in — nothing to press. "
                    + (SaveReader.AutoNote != null ? "Last: " + SaveReader.AutoNote.TrimEnd('.') + "." : "No save written since FM started.")
                    + " The button reads the newest save now.";
            DataCard(page, Block.Lines_("From the save", new[] { button }), "datawide", SaveReader.Auto ? "after every FM save" : "when you press");
            if (read == null) return;
            if (!read.Ok)
            {
                var failed = Block.Failed_("The last read", "The save couldn't be read: " + (read.Error ?? "no reason given").TrimEnd('.') + ".", "Nothing was changed. What earlier reads filled in is still here.");
                failed.Actions.Add(Act("Read it again", "savefile.read", "pos"));
                DataCard(page, failed, "datawide", "");
                return;
            }
            // 0.35.0 — the league table worked out from the save, no screen needed.
            if (SaveReader.LeagueNote != null || read.League != null)
                DataCard(page, Block.Note_("League table from the save", SaveReader.LeagueNote
                    ?? (read.League!.Problem ?? $"{read.League.Competition}: {read.League.Games} games, {read.League.Rows.Count} clubs")), "dataside", "the last read");

            // 0.37.0 — the squad list in the save beside the Tracker's (read only).
            if (read.Squad != null)
            {
                var sq = c.H.Squads.FirstOrDefault(q => q.SaveKey == c.SaveKey);
                var (added, missing) = SaveSquad.Compare(read.Squad, sq);
                string NameOf(int id) => c.H.Players.FirstOrDefault(p => p.FmId == id)?.Name
                    ?? c.All.SelectMany(m => m.Players).FirstOrDefault(p => p.FmId == id)?.Name
                    ?? c.H.Squads.SelectMany(q => q.Former).FirstOrDefault(p => p.FmId == id)?.Name ?? $"FM id {id}";
                var lines = new List<Line> { new Line { Text = $"{read.Squad.Players.Count} players in the save's squad", Sub = $"{read.Squad.Known} of them played this season · {read.Squad.Players.Count(p => p.FmId == 0)} without an FM id", Tone = "muted" } };
                Named? Man(string name) => name.StartsWith("FM id ", StringComparison.Ordinal) ? null : new Named { Name = name, Text = name };
                lines.AddRange(added.Select(id => new Line { Text = NameOf(id), Player = Man(NameOf(id)), Sub = "in the save's squad, not in the Tracker's", Tone = "gold" }));
                lines.AddRange(missing.Select(p => new Line { Text = p.Name, Player = Man(p.Name), Sub = "in the Tracker's squad, not in the save's", Tone = "neg" }));
                DataCard(page, Block.Lines_("Squad in the save", lines), "dataside", "the last read");
            }

            var stored = c.All;
            var rows = read.Matches.Select(m => (m, cmp: SaveCompare.Compare(m, SaveCompare.Find(stored, m)))).ToList();
            var fillable = rows.Count(r => SaveFill.Usable(r.m) && (r.cmp.Stored == null
                ? !r.m.Friendly && !string.IsNullOrWhiteSpace(r.m.Competition)
                : r.cmp.WouldFill.Count > 0 && r.cmp.Stored.GoalsFor == r.m.GoalsFor && r.cmp.Stored.GoalsAgainst == r.m.GoalsAgainst));
            DataCard(page, Block.Lines_("What the save would add", new[] { new Line
            {
                Text = fillable > 0 ? $"Fill in from the save — {fillable} match{(fillable == 1 ? "" : "es")}" : "Nothing to fill in",
                Sub = "Only what's missing is added — a stored value is never changed. A missing match is added (friendlies aren't), "
                    + "and a match whose score or own numbers don't agree is left alone. The same goes to the web app through FMTrackerBridge.",
                Tone = fillable > 0 ? "gold" : "muted",
                Actions = { Act("Fill in from the save", "savefile.fill", fillable > 0 ? "pos" : "muted") },
            } }), "datawide", "only what's missing");
            var tiles = new Block { Kind = "tiles", Slot = "datatiles" };
            tiles.Tiles.Add(new Tile { Label = "Matches", Value = rows.Count.ToString(Ci) });
            foreach (var st in new[] { "same", "new", "friendly", "differs", "unsure" })
            {
                var n = rows.Count(r => r.cmp.Status == st);
                if (n > 0 || st == "same") tiles.Tiles.Add(new Tile { Label = StatusLabel(st), Value = n.ToString(Ci), Tone = StatusTone(st) });
            }
            page.Blocks.Add(tiles);
            tiles.Note = $"{System.IO.Path.GetFileName(read.File)} · saved {read.FileTime:dd MMM HH:mm} · read {read.ReadAt:HH:mm} in {read.Millis / 1000.0:0.0} s · "
                + $"{rows.Count(r => r.m.Players.Count > 0)} with line-ups, {rows.Count(r => r.m.Stats != null)} with team numbers";
            // The read stays when another save is picked in the header: say whose it is.
            if (SaveReader.LastSaveKey != null && SaveReader.LastSaveKey != c.SaveKey && c.H.Saves.FirstOrDefault(s => s.Key == SaveReader.LastSaveKey) is { } whose)
                tiles.Note += $" · read for {(whose.Name.Length > 0 ? whose.Name : whose.Club)}, not the save on screen";
            DataCard(page, Block.Lines_("Matches", rows.AsEnumerable().Reverse().Select(r =>
            {
                var m = r.m;
                var gf = m.GoalsFor?.ToString(Ci) ?? "?"; var ga = m.GoalsAgainst?.ToString(Ci) ?? "?";
                var sub = new List<string> { DayDate(m.Date) };
                if (m.Competition != null) sub.Add(m.Competition);
                if (r.cmp.Differences.Count > 0) sub.Add(r.cmp.Differences[0] + (r.cmp.Differences.Count > 1 ? $" (+{r.cmp.Differences.Count - 1})" : ""));
                else if (r.cmp.WouldFill.Count > 0) sub.Add("would add: " + string.Join(", ", r.cmp.WouldFill.Take(2)) + (r.cmp.WouldFill.Count > 2 ? " …" : ""));
                return new Line
                {
                    Text = $"{gf}-{ga} vs {m.Opponent} ({(m.Venue == "home" ? "H" : "A")})",
                    Sub = string.Join(" · ", sub),
                    Value = StatusLabel(r.cmp.Status),
                    Tone = StatusTone(r.cmp.Status),
                    Open = "savematch:" + m.Date + "|" + m.OpponentRow.ToString(Ci),
                    Clubs = ClubOf(m.Opponent, $"{gf}-{ga} vs {m.Opponent}"),
                };
            })), "datamain", "the last read · newest first");
        }

        private static bool SaveMatchPage(TrackerPage page, Ctx c, string arg)
        {
            var read = SaveReader.Last;
            var parts = arg.Split('|');
            var m = read?.Matches.FirstOrDefault(x => x.Date == parts[0] && (parts.Length < 2 || x.OpponentRow.ToString(Ci) == parts[1]));
            if (m == null) return false;
            var cmp = SaveCompare.Compare(m, SaveCompare.Find(c.All, m));
            page.Detail = true;
            page.Title = $"{m.GoalsFor}-{m.GoalsAgainst} vs {m.Opponent}";
            page.HeadClub = m.Opponent;
            // The board under it carries the day, the competition and the ground.
            page.Subtitle = "from the save — " + StatusLabel(cmp.Status);
            var home = m.Venue != "away";
            var head = new MatchCard
            {
                Home = home ? c.Club : m.Opponent, Away = home ? m.Opponent : c.Club,
                Score = home ? $"{m.GoalsFor} – {m.GoalsAgainst}" : $"{m.GoalsAgainst} – {m.GoalsFor}",
                Decided = m.ExtraTime ? "after extra time" : null,
            };
            foreach (var x in new[] { m.Competition, DayDate(m.Date), m.Venue == "home" ? "home" : "away", m.Stadium, m.Attendance != null ? $"{m.Attendance:N0} crowd" : null })
                if (!string.IsNullOrEmpty(x)) head.Meta.Add(x!);
            page.Blocks.Add(new Block { Kind = "scoreboard", Slot = "openboard", Cards = { head } });
            if (m.Problems.Count > 0) RecordCard(page, Block.Note_("Unsure", "The save's own numbers don't add up here, so nothing of this match is filled in: " + string.Join("; ", m.Problems)), "opennote", "the save");
            if (cmp.Differences.Count > 0)
                RecordCard(page, Block.Lines_("Not like the stored match", cmp.Differences.Select(d => new Line { Text = d, Tone = "neg" })), "openmain", "the save beside what the screens stored");
            if (cmp.WouldFill.Count > 0)
                RecordCard(page, Block.Lines_("Only in the save", cmp.WouldFill.Select(d => new Line { Text = d, Tone = "gold" })), "openmain", "the stored match doesn't have it", m.Problems.Count > 0 ? "" : "Fill in from the save adds it.");
            if (m.Goals.Count > 0)
                RecordCard(page, Block.Lines_("Goals", m.Goals.Select(g => new Line
                {
                    Text = $"{g.Scorer}{(g.Penalty ? " (pen)" : "")}  {g.Minute}'",
                    Player = g.Ours ? new Named { Name = g.Scorer, Text = g.Scorer } : NotOurs(g.Scorer),
                    SubPlayers = g.Assist != null ? new List<Named> { new() { Name = g.Assist, Text = "assist " + g.Assist, NotOurs = !g.Ours } } : null,
                    Value = g.Ours ? "us" : m.Opponent,
                    ValueClub = g.Ours ? c.Club : m.Opponent,
                    Tone = g.Ours ? "pos" : "muted",
                })), "openmain", "the save · by minute");
            if (m.Stats is { } s)
            {
                CardStat Row(string label, int us, int them, string unit = "") => new()
                {
                    Label = label, Home = (home ? us : them).ToString(Ci) + unit, Away = (home ? them : us).ToString(Ci) + unit,
                    HomeShare = us + them > 0 ? (double)(home ? us : them) / (us + them) : null,
                };
                var numbers = new MatchCard { Home = head.Home, Away = head.Away };
                numbers.Stats.Add(Row("Possession", s.Possession, 100 - s.Possession, "%"));
                numbers.Stats.Add(Row("Shots", s.Shots, s.TheirShots));
                numbers.Stats.Add(Row("Passes completed", s.PassesCompleted, s.TheirPassesCompleted));
                numbers.Stats.Add(Row("Passes attempted", s.PassesAttempted, s.TheirPassesAttempted));
                RecordCard(page, new Block { Kind = "teamstats", Title = "Team numbers", Cards = { numbers } }, "openside", "the save");
            }
            if (m.Players.Count > 0)
            {
                var t = new Block { Kind = "table", Title = "Our players", Columns = { new Column { Title = "#", Width = 32, Numeric = true }, new Column { Title = "Player" }, new Column { Title = "On / off", Width = 80, Numeric = true }, new Column { Title = "Played", Width = 64, Numeric = true }, new Column { Title = "Stored", Width = 64, Numeric = true } } };
                var storedMatch = cmp.Stored;
                foreach (var p in m.Players.OrderByDescending(p => p.Started).ThenByDescending(p => p.Minutes))
                {
                    // When he came on / went off, and the minutes the screens stored — so a "minutes" difference can be judged.
                    var when = p.Red ? "sent off" : p.Started ? (p.SubOff != null ? $"off {p.SubOff}'" : "") : p.SubOn != null ? $"on {p.SubOn}'" : "sub";
                    if (p.Red && !p.Started && p.SubOn != null) when = $"on {p.SubOn}' · red";
                    var sp = storedMatch?.Players.FirstOrDefault(x => x.FmId == p.FmId && p.FmId > 0) ?? storedMatch?.Players.FirstOrDefault(x => x.FmId == null && SaveCompare.SameName(x.Name, p.Name));
                    t.Rows.Add(new TableRowView
                    {
                        Cells = { p.Shirt > 0 ? p.Shirt.ToString(Ci) : "", p.Name, when, p.Minutes.ToString(Ci), sp?.Minutes?.ToString(Ci) ?? "" },
                        FaceId = p.FmId, Flag = Profiles.View(c.H, c.SaveKey, p.Name, p.FmId)?.Nation,
                    });
                }
                RecordCard(page, t, "openwide", "minutes played in the save · minutes the screens stored");
            }
            return true;
        }
    }
}
