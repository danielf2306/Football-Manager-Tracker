using System;
using System.Linq;
using System.Collections.Generic;

namespace FMMatchData.Core.Tracker
{
    /// <summary>A KPI tile: a big number with a label ("Won 12").</summary>
    public sealed class Tile
    {
        public string Label = "";
        public string Value = "";
        /// <summary>"pos" / "neg" / "muted" / "gold" or null.</summary>
        public string? Tone;
        public string? Sub;
    }

    /// <summary>A button that changes data — its Action runs through TrackerActions.Run.</summary>
    public sealed class ActionButton
    {
        public string Label = "";
        /// <summary>"merge:&lt;keep&gt;|&lt;merge&gt;", "notsame:a|b", "match.save:&lt;id&gt;", "match.delete:&lt;id&gt;", "match.restore:&lt;id&gt;", "hof.save:&lt;id|new&gt;", "hof.delete:&lt;id&gt;".</summary>
        public string Action = "";
        public string? Tone;
    }

    /// <summary>A text box of an edit form (Options = the only allowed values, shown as choices).</summary>
    public sealed class Field
    {
        public string Key = "";
        public string Label = "";
        public string Value = "";
        public List<string>? Options;
    }

    /// <summary>One line of a list: text on the left, a value on the right; Open = what a click opens.</summary>
    /// <summary>A player or club named inside a row that isn't his own: the picture (and a player's flag) goes beside this name.</summary>
    public sealed class Named
    {
        /// <summary>The name his picture is looked up by (a player's stored name, a club's name).</summary>
        public string Name = "";
        /// <summary>What the row shows for him ("Hapoel Haifa 2-1").</summary>
        public string Text = "";
        /// <summary>A player's nation — its flag is drawn before the name.</summary>
        public string? Flag;
        /// <summary>Another club's player: never looked up among ours, where a namesake would lend him his face and flag — his initials stand for his picture.</summary>
        public bool NotOurs;
    }

    public sealed class Line
    {
        public string Text = "";
        public string? Sub;
        public string? Value;
        public string? Tone;
        /// <summary>"match:&lt;id&gt;" / "player:&lt;name&gt;" / "club:&lt;name&gt;" — a click opens it; null = not clickable.</summary>
        public string? Open;
        /// <summary>A nation's name — its flag is drawn before the text.</summary>
        public string? Flag;
        /// <summary>Ours among others' (our tie of a knockout round) — drawn with an accent rail on its left.</summary>
        public bool Us;
        /// <summary>The player Text names on a line that opens something else (a hat-trick's match) — his picture and flag stand before it.</summary>
        public Named? Player;
        /// <summary>The clubs Text names (a tie's home and away, the club of a line) — each drawn beside its crest.</summary>
        public List<Named>? Clubs;
        /// <summary>The clubs Sub lists — each drawn beside its crest.</summary>
        public List<Named>? SubClubs;
        /// <summary>The club Value names ("Signed from", whose goal it was) — its crest stands before the value.</summary>
        public string? ValueClub;
        /// <summary>Players named under Text (a country's most used) — each beside his picture and flag, looked up across every save; Sub follows them.</summary>
        public List<Named>? SubPlayers;
        /// <summary>The players Text names side by side (two names that may be one man) — each drawn beside his picture and flag, the buttons on a line of their own.</summary>
        public List<Named>? Players;
        /// <summary>Value is a sentence (the FM screens to open): it wraps, and goes under the words when the window is narrow.</summary>
        public bool WrapValue;
        /// <summary>A small mark after Text ("now playing", "closed") — in BadgeTone, muted when null.</summary>
        public string? Badge, BadgeTone;
        /// <summary>Buttons at the end of the line (Same player / Different, Restore, Edit …).</summary>
        public List<ActionButton> Actions = new();
    }

    public sealed class Column
    {
        public string Title = "";
        /// <summary>Width in px; 0 = takes the rest of the row.</summary>
        public float Width;
        /// <summary>Right-aligned (numbers).</summary>
        public bool Numeric;
        /// <summary>The club Title names — its crest is drawn before it.</summary>
        public string? Club;
    }

    /// <summary>One bar of a bar list: a label, its value as text, and how full (0–1).</summary>
    public sealed class Bar
    {
        public string Label = "";
        public string Value = "";
        public double Fraction;
        public string? Tone;
        public string? Open;
        /// <summary>A nation's name — its flag is drawn before the label.</summary>
        public string? Flag;
        /// <summary>The players Label names (assister, scorer) — each drawn beside his picture and flag.</summary>
        public List<Named>? Players;
        /// <summary>The club the bar is about (a save's) — its crest is drawn before the label.</summary>
        public string? Club;
    }

    /// <summary>
    /// One two-sided number of a "split" block: ours and theirs as text ("—" when unknown) and, when both
    /// are known and not both zero, our share of the two (0–1) for the bar.
    /// </summary>
    public sealed class SplitBar
    {
        public string Label = "";
        public string Us = "—", Them = "—";
        public double? Share;
    }

    /// <summary>
    /// One country on the world map: its marker's place (0–1 of the map) and what a click opens.
    /// With an Iso the country itself is painted — its picture laid over Box, Shade strong;
    /// without one (a small state the outlines don't draw) it is a dot.
    /// </summary>
    public sealed class MapDot
    {
        public double X, Y, Shade;
        public string? Iso;
        public (double X, double Y, double W, double H) Box;
        public string Label = "";
        public string Value = "";
        public string? Open;
    }

    /// <summary>
    /// One card of the Dashboard's "matchcards" block: the last match (Score set) or the next one
    /// (no Score). Home / Away are in the match's own order. Empty = the plain message drawn
    /// instead when there is no such match — then nothing else is set and nothing is clickable.
    /// </summary>
    /// <summary>A scorer on the last-match card: his name, his minutes ("23' 67' (pen)", or "×2"
    /// when no minute is known) and the page a click opens — null for one of theirs.</summary>
    public sealed class CardScorer
    {
        public string Name { get; set; } = "";
        public string? Detail { get; set; }
        public string? Open { get; set; }
        /// <summary>Who set up his goals, in goal order, each once ("×2" in Detail for two) — ours only,
        /// and only from a goal list that names the assister.</summary>
        public List<CardScorer> Assists { get; } = new();
    }

    /// <summary>A booked or sent-off player on the last-match card.</summary>
    public sealed class CardBooking
    {
        public string Name { get; set; } = "";
        public string Marks { get; set; } = "";
        public string? Detail { get; set; }
        public string? Open { get; set; }
    }

    /// <summary>The changes of one minute on the last-match card.</summary>
    public sealed class CardSub
    {
        public string Minute { get; set; } = "";
        public List<string> On { get; } = new();
        public List<string> Off { get; } = new();
    }

    /// <summary>One team stat on the last-match card: each side's value as text ("—" when unknown) and,
    /// when both are known and not both zero, the home side's share of the two (0–1) for the bar.</summary>
    public sealed class CardStat
    {
        public string Label { get; set; } = "";
        public string Home { get; set; } = "—";
        public string Away { get; set; } = "—";
        public double? HomeShare { get; set; }
    }

    public sealed class MatchCard
    {
        /// <summary>Each side's scorers, first goal first, under its own club (the last-match card only).
        /// Ours open their pages; theirs — and an own goal, listed on the side it counted for — don't.</summary>
        public List<CardScorer> HomeScorers { get; } = new();
        public List<CardScorer> AwayScorers { get; } = new();
        /// <summary>Each side's bookings under its scorers: Name, Detail = the minute when known, Open for
        /// one of ours, and Marks — "y" yellow, "yy" two yellows, "r" red, "yr" / "yyr" both. Of theirs
        /// only reds are known.</summary>
        public List<CardBooking> HomeBookings { get; } = new();
        public List<CardBooking> AwayBookings { get; } = new();
        /// <summary>Our changes by minute, under our club (the other side's aren't stored): who came on
        /// and who went off at that minute — several names when more than one change was made then.</summary>
        /// <summary>The match's star: FM's Player of the Match when the match keeps one (he may be theirs —
        /// then no link), else our best-rated player. Detail = his rating; StarLabel says which.</summary>
        public CardScorer? Star { get; set; }
        public string? StarLabel { get; set; }
        /// <summary>Both teams' numbers, home first, only those the match keeps for at least one side.</summary>
        public List<CardStat> Stats { get; } = new();
        /// <summary>Label / value rows under the board (the next-match card: this save's record against
        /// the opponent, the last meeting, their league place). Open makes a row a link.</summary>
        public List<Line> Facts { get; } = new();
        public List<CardSub> HomeSubs { get; } = new();
        public List<CardSub> AwaySubs { get; } = new();
        public string Heading = "";
        public string? Empty;
        public string Home = "", Away = "";
        /// <summary>"2 – 1", home first; null for a fixture.</summary>
        public string? Score;
        /// <summary>"Full time" — only on a match that was played.</summary>
        public string? Status;
        /// <summary>Our result in words ("Win" / "Draw" / "Defeat"), coloured by Tone.</summary>
        public string? Result;
        public string? Tone;
        /// <summary>"AET", "pens 4–3" (home first, as the score) — null for a match settled in 90'.</summary>
        public string? Decided;
        /// <summary>A fixture's venue in words ("Home" / "Away"); null when it isn't known.</summary>
        public string? Venue;
        /// <summary>Date, kick-off, competition, ground — only what is known.</summary>
        public List<string> Meta = new();
        /// <summary>What the score and the button open; Button = the button's text (null = no button).</summary>
        public string? Open, Button;
    }

    public sealed class TableRowView
    {
        public List<string> Cells = new();
        /// <summary>A tone per cell (null = default).</summary>
        public List<string?> Tones = new();
        public string? Open;
        /// <summary>Highlighted (our club in a league table).</summary>
        public bool Us;
        /// <summary>The club the row is about (a league table's row) — its crest and colour are drawn beside it.</summary>
        public string? Club;
        /// <summary>A nation's name — its flag is drawn in the name column (a player's row).</summary>
        public string? Flag;
        /// <summary>A league table's zone for this place (LeagueZones.Tone) — drawn as a rail on the row's left edge.</summary>
        public string? Zone;
        /// <summary>The match ratings behind the row (Players · Form), oldest first — drawn as chips in the "Ratings" column instead of its text.</summary>
        public List<double>? Ratings;
        /// <summary>The player the row's last cell names (a season's top scorer) — drawn beside his picture and flag.</summary>
        public Named? Player;
        /// <summary>The FM id of the man in the "Player" column of a table that also names a club (the league's scorers,
        /// any club's) — his picture stands beside his name, the crest beside the club's.</summary>
        public long? FaceId;
    }

    /// <summary>
    /// One block of a page. Kind: "tiles" (KPI tiles), "lines" (a titled list),
    /// "table" (columns + rows), "form" (a W/D/L strip, Form = "WWDLW…"), "note" (a sentence),
    /// "bars" (a list of horizontal bars), "split" (us – them bars), "edit" (a form: Fields + Actions, which send the fields).
    /// The Dashboard's own: "matchcards" (Cards, side by side), "snapshot" (Title = the competition,
    /// Tiles = position / points, Form = the last results, newest last) and "link" (Note = the
    /// text, Open = "view:&lt;tab&gt;/&lt;section&gt;" — a quiet link to another section).
    /// </summary>
    /// <summary>
    /// One match of the Matches → All matches list, as fields (never text to parse back): the list's
    /// filters work on Competition and Venue, the score is ours first, and how a level match was
    /// settled (Note) stays apart from Result — the W / D / L the season's record counts.
    /// </summary>
    public sealed class MatchRow
    {
        public string Id = "", Date = "", Opponent = "", Competition = "";
        /// <summary>"Sat 28" — the date inside its month's own list (By month).</summary>
        public string Day = "";
        /// <summary>"home", "away" or "neutral" — the stored venue (anything else is neutral, as VenueLetter reads it).</summary>
        public string Venue = "neutral";
        public string VenueLetter = "N";
        /// <summary>Tracked club first: "2–1".</summary>
        public string Score = "";
        /// <summary>"W", "D" or "L" from the goals alone.</summary>
        public string Result = "D";
        /// <summary>"AET", "Won on pens 4–3", "AET · Lost on pens 3–5", "pens 3–3" (no winner known) — or empty.</summary>
        public string Note = "";
        public string Open = "";
    }

    /// <summary>The All matches filters: pure, over the rows the page already carries (one save, one season).</summary>
    public static class MatchList
    {
        public static readonly (string Id, string Label)[] VenueNames = { ("home", "Home"), ("away", "Away"), ("neutral", "Neutral") };

        /// <summary>The competitions these rows name, by name; a match naming none is offered as "No competition".</summary>
        public static List<string> Competitions(IEnumerable<MatchRow> rows) =>
            rows.Select(r => r.Competition).Distinct().OrderBy(c => c.Length == 0).ThenBy(c => c, StringComparer.OrdinalIgnoreCase).ToList();

        /// <summary>The venues these rows have, home / away / neutral order.</summary>
        public static List<string> Venues(IEnumerable<MatchRow> rows)
        {
            var have = new HashSet<string>(rows.Select(r => r.Venue));
            return VenueNames.Select(v => v.Id).Where(have.Contains).ToList();
        }

        public static string CompetitionLabel(string c) => c.Length == 0 ? "No competition" : c;
        public static string VenueLabel(string v) => VenueNames.FirstOrDefault(x => x.Id == v).Label ?? v;

        /// <summary>
        /// The rows a filter leaves, in their order. null = all. A filter naming something these rows
        /// don't have (left over from another season or save) counts as all and is cleared.
        /// </summary>
        public static List<MatchRow> Apply(IReadOnlyList<MatchRow> rows, ref string? competition, ref string? venue)
        {
            var c = competition; var v = venue;
            if (c != null && !rows.Any(r => r.Competition == c)) c = null;
            if (v != null && !rows.Any(r => r.Venue == v)) v = null;
            competition = c; venue = v;
            return rows.Where(r => (c == null || r.Competition == c) && (v == null || r.Venue == v)).ToList();
        }
    }

    public sealed class Block
    {
        public string Kind = "lines";
        public string Title = "";
        /// <summary>A nation's name — its flag is drawn beside the title.</summary>
        public string? Flag;
        public List<Tile> Tiles = new();
        public List<Line> Lines = new();
        public List<Column> Columns = new();
        public List<TableRowView> Rows = new();
        public List<Bar> Bars = new();
        /// <summary>Kind "split": us – them numbers, each drawn as a bar in two shades between its two values.</summary>
        public List<SplitBar> Splits = new();
        /// <summary>
        /// The match report's section a block belongs to — "overview", "players", "advanced", "facts",
        /// "edit" — or null for a block that is always drawn. Only the report page sets it.
        /// Report-only kinds, each carrying one MatchCard in Cards: "reporthead" (Home, Away, Score home
        /// first, Decided, Meta), "teamstats" (Home / Away names over Stats, home first) and
        /// "reportstrip" (Star + StarLabel, Meta = the facts beside it).
        /// </summary>
        public string? Group;
        /// <summary>
        /// Squad → Players only: where the block sits on the roster page — "roster" (the season's
        /// players used: a table, or a note when nobody has a recorded appearance), "injured" (Out
        /// injured — the current save's Medical Centre reads; a note when none is open) and "idle"
        /// (Not played yet — the latest squad read). Source = the small label saying where it comes from.
        /// A player's page ("player:"): "performance" (his tiles — the whole save), "nomatches",
        /// "about", "seasons", "last", "stats" (FM's Player Stats numbers), "transfers", "injuries", "edit".
        /// Tables → League / Cup groups / Europe: "tablecard" (a table; Title = the competition and group,
        /// Source = what it covers — "after 9 games · read 12 Nov 14:22"), "path" (our place at each read;
        /// Source = how many reads), "tablemissing" (a note: no table of that competition this season, and
        /// the FM screen to open) and "readlist" (what was read this season, and what is known to be missing).
        /// Tables → Knockouts: "tree" (a competition: Note = our cup run or empty, Source = "4 rounds read ·
        /// 1 to play"), followed by its "treeround" blocks (one per round, drawn inside its card), and
        /// "treelist" (every tree of the season: the rounds read, and the competitions with none).
        /// Stats: "keytiles" (the season's figures in one row), then cards — "statmain" and "statside" (beside
        /// it on a wide window) and "statwide" (under them, the page's full width); Source = the matches behind the card, Note = its caption.
        /// Records: "recordtiles" (Career's figures), "recordadd" (the Hall of Fame's Add line), then cards — "recordmain" and
        /// "recordside" beside it, "recordlist" (three to a row), "recordcard" (two to a row) and "recordwide" (the page's width).
        /// All saves: "careertiles" (the figures), "careersearch" (the search form), "careerabout" (a player's facts), then cards — "careermain" and "careerside"
        /// beside it, "careerlist" (side by side), "careermap" (the world map, beside "careerbars" — under them when narrow)
        /// and "careerwide" (the page's width). Source = "every save", or the scope the card has instead.
        /// Data → Saves / From the save / Sync with the app: "datawide" (a card across the page — the state and its buttons, a failure),
        /// The remaining views — Matches → By month, Squad → By nation / Transfers, Home → Season review / Achievements: "secondtiles" (the
        /// figures), "secondmonth" (Kind "month": Title = the month, Source = its own record, Matches = its matches — all months share one card),
        /// then cards — "secondmain" with "secondside" beside it, "secondlist" (two to a row) and "secondwide" (the page's width).
        /// An opened club, manager, stadium, save or match of the save file: "openboard" (the score), "opennote" (why nothing of it is used),
        /// "opentiles" (a record: Title = whose, Source = what it counts), then cards — "openmain" with "openside" / "openabout" (facts) beside it and "openwide".
        /// "datatiles" (the figures; Note = the read or sync they come from), "datanote" (a sentence), then "datamain" and "dataside" beside it.
        /// </summary>
        public string? Slot;
        public string? Source;
        public List<MatchCard> Cards = new();
        /// <summary>
        /// Kind "matchlist": the season's matches, newest first; Note = the season's record (the whole season, whatever is filtered).
        /// Kind "runlist": the matches of one run, oldest first; Note = which run it is and how long.
        /// </summary>
        public List<MatchRow> Matches = new();
        /// <summary>
        /// Kind "scoreline": one match as a scoreboard — Home's crest and name, Score, Away's name
        /// and crest; Note = the line under it (competition · date · ground · crowd); Tone colours
        /// the score (our result); Open = what a click opens.
        /// </summary>
        public string Home = "", Away = "", Score = "";
        public string? Tone, Open;
        /// <summary>Kind "map": the world map with a circle per country; Note = the line under it.</summary>
        public List<MapDot> Dots = new();
        public List<Field> Fields = new();
        public List<ActionButton> Actions = new();
        public string Form = "";
        public string Note = "";

        public static Block Lines_(string title, IEnumerable<Line> lines) => new() { Kind = "lines", Title = title, Lines = new List<Line>(lines) };
        /// <summary>
        /// A note standing in for something that isn't there — why: "empty" (nothing recorded or read yet), "filter" (nothing
        /// fits the filter or the search), "waiting" (on the app) or "failed" (a read or a write). Drawn as a card with the
        /// cause as a mark beside its title. null = a note that says something else.
        /// </summary>
        public string? State;
        /// <summary>A state's second sentence: what fills it. An FM screen is named here in words — never something to press.</summary>
        public string Fill = "";

        /// <summary>Nothing recorded (or read) yet: the cause and, where the cause doesn't say it, what fills it.</summary>
        public static Block Empty_(string title, string note, string fill = "") => new() { Kind = "note", State = "empty", Title = title, Note = note, Fill = fill };
        /// <summary>Nothing that fits the filter or the search — other rows exist.</summary>
        public static Block Filtered_(string title, string note, string fill = "") => new() { Kind = "note", State = "filter", Title = title, Note = note, Fill = fill };
        /// <summary>A read or a write that failed; the one action that tries again, where the plugin has it.</summary>
        public static Block Failed_(string title, string note, string fill = "") => new() { Kind = "note", State = "failed", Title = title, Note = note, Fill = fill };
        public static Block Note_(string title, string note) => new() { Kind = "note", Title = title, Note = note };
        public static Block Bars_(string title, IEnumerable<Bar> bars) => new() { Kind = "bars", Title = title, Bars = new List<Bar>(bars) };
    }

    /// <summary>A whole page of the Tracker window: a tab of a season, or a match / player opened from one.</summary>
    public sealed class TrackerPage
    {
        public string Title = "";
        public string Subtitle = "";
        /// <summary>Every save in the history (key, label), the one FM is playing first; and the one shown.</summary>
        public List<(string Key, string Label)> Saves = new();
        public string? SaveKey;
        /// <summary>The save's club — its crest and colours head the window.</summary>
        public string? Club;
        /// <summary>The club an opened page's title names when it isn't the page itself (a save's club, a save match's opponent) — its crest heads the window instead.</summary>
        public string? HeadClub;
        /// <summary>The player an opened page's title names when the page isn't his own (a Hall of Fame entry) — his picture heads the window instead.</summary>
        public Named? HeadPlayer;
        /// <summary>The clubs an opened page is about (a manager's) — listed under its subtitle, each beside its crest.</summary>
        public List<Named>? SubClubs;
        /// <summary>The save's seasons, newest first ("2026/27").</summary>
        public List<string> Seasons = new();
        public string? Season;
        /// <summary>What the page's numbers cover when that isn't the selected season ("Whole save · 3 seasons") — the scope pill's text.</summary>
        public string? Scope;
        /// <summary>"home", "matches", "squad", "stats", "records" — or "match" / "player" for an opened page.</summary>
        public string Tab = "home";
        /// <summary>Set on an opened page (a back button returns to Tab's list).</summary>
        public bool Detail;
        /// <summary>The tab's sections (sub-tabs) and the one shown.</summary>
        public List<(string Id, string Label)> Views = new();
        public string? View;
        public List<Block> Blocks = new();
    }

    public static class Tabs
    {
        public static readonly (string Id, string Label)[] All =
        {
            ("home", "Home"), ("matches", "Matches"), ("squad", "Squad"), ("tables", "Tables"), ("stats", "Stats"), ("records", "Records"), ("allsaves", "All saves"), ("data", "Data"),
        };

        /// <summary>Each tab's sections — the app's screens kept in SCOPE.md, the first is the default.</summary>
        public static readonly Dictionary<string, (string Id, string Label)[]> Views = new()
        {
            ["home"] = new[] { ("overview", "Dashboard"), ("review", "Season review"), ("achievements", "Achievements") },
            ["matches"] = new[] { ("list", "All matches"), ("months", "By month") },
            ["squad"] = new[] { ("players", "Players"), ("nations", "By nation"), ("transfers", "Transfers") },
            ["tables"] = new[] { ("league", "League"), ("cups", "Cup groups"), ("europe", "Europe"), ("knockouts", "Knockouts") },
            ["stats"] = new[]
            {
                ("analysis", "Match analysis"), ("style", "Playing style"), ("goals", "Players · Goals"), ("form", "Players · Form"),
                ("league", "League analysis"), ("streaks", "Streaks & records"), ("projections", "Projections"),
                ("partnerships", "Lineup & partnerships"), ("rivals", "Rivals"), ("stadiums", "Stadiums"),
            },
            ["records"] = new[] { ("records", "Records"), ("compare", "Compare seasons"), ("trends", "Per season"), ("career", "Career"), ("hof", "Hall of Fame") },
            ["allsaves"] = new[] { ("universe", "Career"), ("players", "Players"), ("nations", "Nations") },
            ["data"] = new[] { ("saves", "Saves"), ("fromsave", "From the save"), ("syncapp", "Sync with the app"), ("missing", "Missing data"), ("activity", "Activity"), ("names", "Check names"), ("merge", "Merge players"), ("deleted", "Deleted matches"), ("aliases", "Remembered names") },
        };
    }
}
