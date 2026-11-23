using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace FMMatchData.Core.Screens
{
    /// <summary>
    /// A club's own page in FM — the one screen that binds a club's name AND its id together, for
    /// any club in the game (fixture fm27-club-page-hapoel-haifa): the title bar names the club
    /// ("./OverviewTitleBar…/Club…/Club/Name"), the page's card carries its id
    /// ("…/BindingVariables&lt;n&gt;/Team/UniqueId") and names the same club underneath
    /// ("…/BindingVariables&lt;n&gt;/…/Team/Name"). All three must agree — an id is never guessed:
    /// a wrong one draws another club's crest.
    /// </summary>
    public static class ClubPageParser
    {
        /// <summary>The lines this needs beyond the other filters (FM Match Data only).</summary>
        public const string FilterPattern = @"(^\./OverviewTitleBar[0-9A-F]*/.*/Club/Name$|/BindingVariables\d+/Team/UniqueId$)";
        public static readonly Regex Filter = new(FilterPattern, RegexOptions.Compiled | RegexOptions.CultureInvariant);

        private static readonly Regex Title = new(@"^\./OverviewTitleBar[0-9A-F]*/.*/Club/Name$", RegexOptions.Compiled);
        private static readonly Regex CardId = new(@"^(.*/BindingVariables\d+)/Team/UniqueId$", RegexOptions.Compiled);

        public static (string Club, long Id)? Parse(List<BindingLine> lines)
        {
            var titles = lines.Where(l => Title.IsMatch(l.Path)).Select(l => Bindings.DecodeLink(l.Value).Display).Where(n => n.Length > 0).Distinct().ToList();
            if (titles.Count != 1) return null;
            var title = titles[0];
            var found = new HashSet<long>();
            foreach (var l in lines)
            {
                var m = CardId.Match(l.Path);
                if (!m.Success || !long.TryParse(l.Value.Trim(), out var id) || id <= 0) continue;
                var card = m.Groups[1].Value + "/";
                var named = lines.Any(x => x.Path.StartsWith(card, StringComparison.Ordinal) && x.Path.EndsWith("/Team/Name", StringComparison.Ordinal)
                    && ClubKey.Same(Bindings.DecodeLink(x.Value).Display, title));
                if (named) found.Add(id);
            }
            return found.Count == 1 ? (title, found.First()) : null;
        }
    }
}
