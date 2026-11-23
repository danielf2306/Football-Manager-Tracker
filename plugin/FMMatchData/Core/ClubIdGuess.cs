using System;
using System.Collections.Generic;
using System.Linq;

namespace FMMatchData.Core
{
    /// <summary>
    /// A club's FM id when FM never showed it. FM binds a club's unique id only for the club you
    /// manage and your next opponent, but every link to a team (a league-table row) carries the
    /// team's ROW in FM's database — and the database is sorted by id, so the row number climbs with
    /// the id: Maccabi Haifa is row 893 / id 1093, Beitar Jerusalem row 885 / id 1085. From the clubs
    /// whose row AND id are known:
    ///  • a club between two known clubs with the same id − row gap has that gap too — certain;
    ///  • else the nearest known club within <see cref="Reach"/> rows lends its gap (clubs of one
    ///    country are added to the database together) — replaced by the real id once FM shows it.
    /// </summary>
    public static class ClubIdGuess
    {
        public const int Reach = 64;

        /// <param name="row">The club's database row (from its link).</param>
        /// <param name="known">(row, id) of the clubs FM named both for, same FM version.</param>
        public static long? Of(int row, IReadOnlyCollection<(int Row, long Id)> known)
        {
            if (known.Count == 0) return null;
            var same = known.FirstOrDefault(k => k.Row == row);
            if (same.Id > 0) return same.Id;
            var below = known.Where(k => k.Row < row).OrderByDescending(k => k.Row).Select(k => ((int Row, long Id)?)k).FirstOrDefault();
            var above = known.Where(k => k.Row > row).OrderBy(k => k.Row).Select(k => ((int Row, long Id)?)k).FirstOrDefault();
            if (below is { } b && above is { } a && b.Id - b.Row == a.Id - a.Row) return row + (b.Id - b.Row);
            var near = new[] { below, above }.Where(k => k != null).Select(k => k!.Value)
                .OrderBy(k => Math.Abs(k.Row - row)).FirstOrDefault();
            if (near.Id <= 0 || Math.Abs(near.Row - row) > Reach) return null;
            var id = row + (near.Id - near.Row);
            // Rows climb with ids: a guess past the known club on the other side can't be right.
            if (below is { } lo && id <= lo.Id) return null;
            if (above is { } hi && id >= hi.Id) return null;
            return id > 0 ? id : null;
        }
    }
}
