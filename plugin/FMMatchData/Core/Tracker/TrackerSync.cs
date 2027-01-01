using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FMMatchData.Core.Sync;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Data → Sync with the app (0.30.0): what the last two-way sync with the web app found — matches
    /// it took from the app, what the app lacks (handed to FMTrackerBridge, each once) and what
    /// stays here and why. "Sync now" asks the Bridge to fetch the app's history at once.
    /// </summary>
    public static partial class TrackerBuilder
    {
        private static void SyncView(TrackerPage page, Ctx c)
        {
            var rep = c.H.AppSync.Last;
            var pending = SyncPending(c.H.AppSync, DateTime.UtcNow);
            page.Scope = DataScope(c);
            var idle = rep != null && !rep.Bridge && (rep.MissingInApp.Count > 0 || c.H.AppFixes.Pending.Count > 0);
            // The state in a word beside the sentence that says it.
            var (badge, badgeTone) = pending switch
            {
                "waiting" => ("Waiting", "gold"),
                "late" => ("No answer", "gold"),
                _ => rep == null ? ("Not synced", "muted")
                    : rep.LocalSaveError != null ? ("Not saved here", "neg")
                    : idle || rep.HandoffFailed ? ("Not handed over", "gold") : ("Synced", "pos"),
            };
            DataCard(page, Block.Lines_("Sync with the app", new[] { new Line
            {
                Badge = badge, BadgeTone = badgeTone,
                Text = pending switch
                {
                    "waiting" => "Syncing… (asked at " + SyncWhen(c.H.AppSync.RequestedAt!) + ")",
                    "late" => "No answer yet (asked at " + SyncWhen(c.H.AppSync.RequestedAt!) + ")",
                    _ => rep == null ? "Not synced yet" : "Last sync " + SyncWhen(rep.At),
                },
                Sub = pending switch
                {
                    "waiting" => "FMTrackerBridge is fetching the app's history — press Refresh in a few seconds.",
                    "late" => "FMTrackerBridge hasn't brought the app's history — the app may be waking up (up to a minute), or the Bridge can't reach it: see its lines in the BepInEx log.",
                    _ => "Every few minutes FMTrackerBridge fetches the web app's history and this compares it with the Tracker's: each side gets what the other has and it lacks. "
                        + "Only what's missing is added — except the fixes you make here (merges, match edits and deletes, Hall of Fame, players' details), which the app applies too.",
                },
                Tone = pending == "late" ? "gold" : pending != null || rep == null ? "muted" : rep.LocalSaveError != null ? "neg" : "pos",
                Actions = { Act("Sync now", "appsync.now", "pos"), Act("Refresh", "appsync.refresh", "muted") },
            } }), "datawide", "every few minutes");
            if (rep == null) return;
            var mine = (Func<SyncLine, bool>)(l => l.SaveKey == c.SaveKey || c.H.Matches.Any(m => m.Id == l.MatchId && m.SaveKey == c.SaveKey));
            // The numbers carry the sync they came from, so a stale count never looks live; they are every save's, the lists this save's.
            var tiles = new Block
            {
                Kind = "tiles", Slot = "datatiles",
                Note = "These numbers are from the sync of " + SyncWhen(rep.At)
                    + (pending != null ? ", not the one asked for at " + SyncWhen(c.H.AppSync.RequestedAt!) : "") + ". They count every save"
                    + (rep.MissingInApp.Any(mine) || rep.FromApp.Any(mine) || rep.NotSent.Any(mine) ? "; the match lists below are this save's." : "."),
            };
            tiles.Tiles.Add(new Tile { Label = "Here", Value = rep.OurMatches.ToString(Ci), Sub = "every save on this PC" });
            tiles.Tiles.Add(new Tile { Label = "In the app", Value = rep.AppMatches.ToString(Ci), Sub = "every save there" });
            tiles.Tiles.Add(new Tile { Label = "Paired", Value = rep.Paired.ToString(Ci), Tone = "pos", Sub = "on both sides" });
            tiles.Tiles.Add(new Tile { Label = "App lacks", Value = rep.MissingInApp.Count.ToString(Ci), Tone = rep.MissingInApp.Count > 0 ? "gold" : "muted", Sub = $"{rep.MissingInApp.Count(mine)} in this save" });
            page.Blocks.Add(tiles);
            var notes = new List<string>();
            if (rep.FromApp.Count > 0) notes.Add($"{rep.FromApp.Count} match{(rep.FromApp.Count == 1 ? "" : "es")} taken from the app");
            if (rep.ProfilesFromApp > 0) notes.Add($"{rep.ProfilesFromApp} player detail{(rep.ProfilesFromApp == 1 ? "" : "s")} from the app");
            if (rep.TablesFromApp > 0) notes.Add($"{rep.TablesFromApp} table{(rep.TablesFromApp == 1 ? "" : "s")} from the app");
            if (rep.Handed > 0) notes.Add($"{rep.Handed} handed to FMTrackerBridge for the app");
            if (rep.SquadsHanded > 0) notes.Add($"{rep.SquadsHanded} squad{(rep.SquadsHanded == 1 ? "" : "s")} handed to FMTrackerBridge for the app");
            if (rep.SquadsFromApp > 0) notes.Add($"{rep.SquadsFromApp} squad{(rep.SquadsFromApp == 1 ? "" : "s")} taken from the app");
            if (rep.FixesHanded > 0) notes.Add($"{rep.FixesHanded} fix{(rep.FixesHanded == 1 ? "" : "es")} handed to FMTrackerBridge for the app");
            if (rep.FixesConfirmed > 0) notes.Add($"{rep.FixesConfirmed} fix{(rep.FixesConfirmed == 1 ? "" : "es")} applied in the app");
            if (idle) notes.Add("FMTrackerBridge 0.14.0+ isn't running — nothing was handed over for the app");
            if (rep.HandoffFailed) notes.Add("FMTrackerBridge didn't take what it was offered — it goes with the next sync");
            if (rep.LocalSaveError != null)
                DataCard(page, Block.Failed_("Not saved on this PC", "history.json couldn't be written (" + rep.LocalSaveError + ") — what this sync changed is in memory only until a later write works."), "datawide", "this sync");
            DataCard(page, Block.Note_("", notes.Count > 0 ? string.Join(" · ", notes) : "Nothing new either way."), "datanote");
            // Handed over is not delivered: only the app's next history shows what it took. Under the list it is about, when there is one.
            var handed = rep.Handed + rep.FixesHanded + rep.SquadsHanded > 0
                ? "Handed to FMTrackerBridge means its queue has it — whether the web app took it shows in the next sync (\"App lacks\", \"Your fixes the app took\")." : "";
            if (handed.Length > 0 && !rep.MissingInApp.Any(mine)) DataCard(page, Block.Note_("", handed), "datanote");

            SyncLines(page, "The app lacks", rep.MissingInApp.Where(mine), "gold", "datamain", "this save", handed);
            SyncLines(page, "Taken from the app", rep.FromApp.Where(mine), "pos", "dataside", "this save");
            SyncLines(page, "Stays here", rep.NotSent.Where(mine), "muted", "dataside", "this save · not sent");
            if (rep.FixesWaiting.Count > 0)
                DataCard(page, Block.Lines_($"Your fixes on the way · {rep.FixesWaiting.Count}", rep.FixesWaiting.Take(40).Select(w => new Line { Text = w, Tone = "gold" })), "datamain", "every save");
            if (c.H.AppFixes.Done.Count > 0)
                DataCard(page, Block.Lines_("Your fixes the app took", c.H.AppFixes.Done.Take(15).Select(d => new Line
                {
                    Text = d.Note.Length > 0 ? d.Note : d.Kind,
                    Sub = (d.Status == "done" ? "applied" : d.Status == "gone" ? "nothing to change there" : "not applied") + (d.At != null ? " · " + SyncWhen(d.At) : ""),
                    Tone = d.Status == "done" ? "pos" : "muted",
                })), "dataside", "every save");
        }

        private static void SyncLines(TrackerPage page, string title, IEnumerable<SyncLine> lines, string tone, string slot, string source, string note = "")
        {
            var list = lines.OrderByDescending(l => l.Date, StringComparer.Ordinal).ToList();
            if (list.Count == 0) return;
            if (list.Count > 60) source += " · the latest 60";
            var card = Block.Lines_($"{title} · {list.Count}", list.Take(60).Select(l => new Line
            {
                Text = $"{l.Score} vs {l.Opponent} ({(l.Venue == "home" ? "H" : "A")})",
                Sub = DayDate(l.Date) + " · " + l.What,
                Tone = tone,
                Open = "match:" + l.MatchId,
                Clubs = ClubOf(l.Opponent, $"{l.Score} vs {l.Opponent}"),
            }));
            card.Note = note;
            DataCard(page, card, slot, source);
        }

        private static string SyncWhen(string at) =>
            DateTime.TryParse(at, Ci, DateTimeStyles.RoundtripKind, out var t) ? t.ToLocalTime().ToString("dd MMM HH:mm:ss", Ci) : at;

        /// <summary>
        /// A "Sync now" no sync has answered yet: "waiting" for 90 s after the press, then "late"
        /// (the Bridge couldn't fetch); null when nothing is asked or a sync ran since.
        /// </summary>
        public static string? SyncPending(SyncState s, DateTime nowUtc)
        {
            if (s.RequestedAt == null || !DateTime.TryParse(s.RequestedAt, Ci, DateTimeStyles.RoundtripKind, out var asked)) return null;
            asked = asked.ToUniversalTime();
            if (s.Last != null && DateTime.TryParse(s.Last.At, Ci, DateTimeStyles.RoundtripKind, out var last) && last.ToUniversalTime() >= asked) return null;
            return nowUtc - asked < TimeSpan.FromSeconds(90) ? "waiting" : "late";
        }
    }
}
