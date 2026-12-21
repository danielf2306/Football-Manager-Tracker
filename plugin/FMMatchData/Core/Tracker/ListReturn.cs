using System;

namespace FMMatchData.Core.Tracker
{
    /// <summary>
    /// Where a match report was opened from in Matches → All matches: the list's scope and filters,
    /// the row, and where it stood. In memory only — it is what Back uses to show the same place again.
    /// </summary>
    public sealed class ListOrigin
    {
        public string? SaveKey, Season, View, Competition, Venue;
        public string Tab = "matches";
        /// <summary>The opened row's match id — the anchor.</summary>
        public string MatchId = "";
        /// <summary>The row's top below the list's viewport top when it was opened, and the list's scroll then.</summary>
        public float Offset, Scroll;
    }

    /// <summary>The return's rules. Pure — the window supplies what it measured.</summary>
    public static class ListReturn
    {
        /// <summary>
        /// The origin is only for the list it was taken from: the same save, season, tab, section and
        /// filters. Anything else (another save or season, By month, a filter that changed) gets nothing.
        /// </summary>
        public static bool Applies(ListOrigin? o, string? saveKey, string? season, string tab, string? view, string? competition, string? venue) =>
            o != null && o.SaveKey == saveKey && o.Season == season && o.Tab == tab && o.View == view && o.Competition == competition && o.Venue == venue;

        /// <summary>
        /// The scroll to set once the list is laid out. With the row still in the list: the scroll that
        /// puts it back at the offset it had (rowInView = its top below the viewport top now, at
        /// scrollNow). Without it, or with nothing measured: the old scroll. Either way inside what
        /// the list can scroll.
        /// </summary>
        public static float Target(ListOrigin o, float scrollNow, float? rowInView, float maxScroll)
        {
            var want = rowInView is float y && !float.IsNaN(y) && !float.IsNaN(scrollNow) && !float.IsNaN(o.Offset) ? scrollNow + y - o.Offset : o.Scroll;
            if (float.IsNaN(want)) want = 0;
            return Math.Max(0, Math.Min(want, Math.Max(0, maxScroll)));
        }
    }
}
