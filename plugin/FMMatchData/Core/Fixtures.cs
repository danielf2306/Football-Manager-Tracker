using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json.Serialization;
using FMMatchData.Core.Screens;

namespace FMMatchData.Core
{
    /// <summary>One of the next matches of the club you manage, as FM's schedule tile lists it.</summary>
    public sealed class StoredFixture
    {
        [JsonPropertyName("saveKey")] public string SaveKey { get; set; } = "";
        [JsonPropertyName("date")] public string Date { get; set; } = "";
        [JsonPropertyName("opponent")] public string Opponent { get; set; } = "";
        [JsonPropertyName("venue")] public string Venue { get; set; } = "home";
        /// <summary>The app's name ("Ligat Ha'Al", "State Cup").</summary>
        [JsonPropertyName("competition")] public string? Competition { get; set; }
        [JsonPropertyName("kickoff")] public string? Kickoff { get; set; }
    }

    /// <summary>
    /// The next matches, kept from FM's schedule tile (on most screens) — server.ts
    /// importScheduleScreen's rules: the tile shows a window (a few results, the next few
    /// matches), so the stored list is replaced inside that window and anything before the
    /// game date goes. A new next match is a pop-up (the app's upcoming_fixtures push).
    /// </summary>
    public static class Fixtures
    {
        public static StandingsResult Apply(History h, string saveKey, Schedule schedule)
        {
            // 0.23.15: a schedule that lists OUR club as the opponent is another club's fixture list.
            var club = h.Saves.FirstOrDefault(x => x.Key == saveKey)?.Club;
            if (!string.IsNullOrEmpty(club) && schedule.Fixtures.Any(f => ClubKey.Same(f.Opponent, club!)))
                return new StandingsResult { Log = $"schedule: another club's fixtures ({club} is listed as the opponent) — not stored" };
            var upcoming = schedule.Fixtures.Where(f => !f.Played && (schedule.GameDate == null || string.CompareOrdinal(f.Date, schedule.GameDate) >= 0)).ToList();
            if (upcoming.Count == 0) return new StandingsResult { Log = "schedule: no upcoming fixtures" };
            var from = upcoming[0].Date;
            var to = upcoming[^1].Date;
            var mine = h.Fixtures.Where(f => f.SaveKey == saveKey).OrderBy(f => f.Date, StringComparer.Ordinal).ToList();
            var before = mine.FirstOrDefault();
            var incoming = upcoming.Select(f => new StoredFixture
            {
                SaveKey = saveKey,
                Date = f.Date,
                Opponent = f.Opponent,
                Venue = f.Venue,
                Competition = Competitions.NormalizeOrNull(f.Competition, f.Date),
                Kickoff = f.Kickoff,
            }).ToList();
            var cut = schedule.GameDate ?? from;
            var keep = mine.Where(f => string.CompareOrdinal(f.Date, cut) >= 0 && string.CompareOrdinal(f.Date, to) > 0).ToList();
            var after = keep.Concat(incoming).OrderBy(f => f.Date, StringComparer.Ordinal).ToList();
            if (Same(mine, after)) return new StandingsResult { Status = "unchanged", Log = "schedule: unchanged" };

            h.Fixtures.RemoveAll(f => f.SaveKey == saveKey);
            h.Fixtures.AddRange(after);
            var next = incoming[0];
            var res = new StandingsResult { Status = "done", Log = $"schedule: {upcoming.Count} upcoming, next {next.Date} vs {next.Opponent} ({next.Venue})" };
            if (before == null || before.Date != next.Date || !ClubKey.Same(before.Opponent, next.Opponent))
                res.Toasts.Add(NextUp(next));
            return res;
        }

        private static bool Same(List<StoredFixture> a, List<StoredFixture> b) =>
            a.Count == b.Count && a.Zip(b).All(p => p.First.Date == p.Second.Date && p.First.Opponent == p.Second.Opponent
                && p.First.Venue == p.Second.Venue && p.First.Competition == p.Second.Competition && p.First.Kickoff == p.Second.Kickoff);

        /// <summary>nextFixtureMessage, minus the emoji: "Next up: Roma (A)" · "Champions League · Wed 3 Mar".</summary>
        public static (string Title, string Body, string Tone) NextUp(StoredFixture f)
        {
            var where = f.Venue == "home" ? "H" : f.Venue == "away" ? "A" : "N";
            var when = DateTime.TryParseExact(f.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
                ? d.ToString("ddd d MMM", CultureInfo.InvariantCulture) + (f.Kickoff != null ? $", {f.Kickoff}" : "")
                : f.Date;
            return ($"Next up: {f.Opponent} ({where})", string.Join(" · ", new[] { f.Competition, when }.Where(x => !string.IsNullOrEmpty(x))), "pos");
        }

        /// <summary>
        /// 0.33.2: the competition of the stored fixture played on <paramref name="date"/> against
        /// <paramref name="opponent"/> (any save; the whistle's full club name matches loosely) — FM
        /// 27.2.1 binds no next opponent on Team Selection, so the recorder can't name it from there,
        /// and a match with no competition is never sent to the app. Null when none, or two disagree.
        /// </summary>
        public static string? CompetitionOn(IEnumerable<StoredFixture> fixtures, string? date, string? opponent)
        {
            if (string.IsNullOrEmpty(date) || string.IsNullOrEmpty(opponent)) return null;
            var comps = fixtures.Where(f => f.Date == date && !string.IsNullOrEmpty(f.Competition)
                    && (ClubKey.Same(f.Opponent, opponent) || MatchMerge.LooselySameClub(f.Opponent, opponent)))
                .Select(f => f.Competition!).Distinct().ToList();
            return comps.Count == 1 ? comps[0] : null;
        }

        /// <summary>The save's next match on or after the game date, if the schedule tile has been read.</summary>
        public static StoredFixture? Next(History h, string saveKey, string? today) =>
            h.Fixtures.Where(f => f.SaveKey == saveKey && (today == null || string.CompareOrdinal(f.Date, today) >= 0))
                .OrderBy(f => f.Date, StringComparer.Ordinal).FirstOrDefault();
    }
}
