using System;

namespace FMMatchData.Core
{
    /// <summary>
    /// A change made in a break, put right from the save. The whistle recorder
    /// (before Bridge 0.13.1 / FM Match Data 0.29.5) logged a half-time change
    /// on the first half's clock — 48' / 52' — and one before extra time 96';
    /// the save (and FM) say 45' / 90'. The save is right (the user's check on
    /// Hapoel Petah Tikva and Ratnik), so a stored change minute a few minutes
    /// past a break the save names is moved back to it, the minutes with it —
    /// the one place the save overwrites a stored value. The app's twin is
    /// `breakChangeFix` (src/breakChanges.ts) — keep them alike.
    /// </summary>
    public static class BreakChanges
    {
        private static readonly int[] Breaks = { 45, 90, 105 };

        /// <summary>How far a stored minute sits past the break the save names
        /// (1–15 = the ended period's stoppage time), else null.</summary>
        public static int? PastBreak(int? stored, int? save)
        {
            if (stored is not int s || save is not int b || Array.IndexOf(Breaks, b) < 0) return null;
            return s > b && s <= b + 15 ? s - b : null;
        }

        /// <summary>Moves the stored on / off minute back to the save's break;
        /// true when anything changed. With <paramref name="saveMinutes"/>, a
        /// player the save sees leave with nobody coming on (hurt, all changes
        /// made — Tiago Morais, Ironi Tiberias 4-2, off 77') gets that minute:
        /// the recorder counts substitutions only, so it kept him to the end.
        /// Only when the stored row has no off minute and no red, the same on
        /// minute as the save, and more minutes than the save.</summary>
        public static bool Fix(StoredPlayer sp, int? saveOn, int? saveOff, int? saveMinutes = null)
        {
            var changed = false;
            if (PastBreak(sp.SubOn, saveOn) is int on)
            {
                sp.SubOn = saveOn;
                if (sp.Minutes is int m) sp.Minutes = m + on;
                changed = true;
            }
            if (PastBreak(sp.SubOff, saveOff) is int off)
            {
                sp.SubOff = saveOff;
                if (sp.Minutes is int m) sp.Minutes = Math.Max(0, m - off);
                changed = true;
            }
            if (saveMinutes is int sm && saveOff is int so && sp.SubOff == null && !(sp.Red > 0)
                && sp.SubOn == saveOn && sp.Minutes is int had && sm < had)
            {
                sp.SubOff = so;
                sp.Minutes = sm;
                changed = true;
            }
            return changed;
        }
    }
}
