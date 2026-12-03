// A substitution made in a break, put right from the save.
//
// The whistle recorder (before FMTrackerBridge 0.13.1) logged a half-time
// change on the first half's clock — 48' / 52' — and one before extra time
// 96'; FM and the save say 45' / 90'. The save is right (the user checked
// Hapoel Petah Tikva and Ratnik), so a stored change minute a few minutes
// past a break the save names is moved back to it, the minutes with it —
// the one value a save match overwrites. C# twin: FMMatchData
// Core/BreakChanges.cs — keep them alike.

const BREAKS = [45, 90, 105];

/** How far a stored minute sits past the break the save names (1–15 — the
 *  ended period's stoppage time), else null. */
export function pastBreak(stored: number | null | undefined, save: number | null | undefined): number | null {
  if (stored == null || save == null || !BREAKS.includes(save)) return null;
  return stored > save && stored <= save + 15 ? stored - save : null;
}

export interface MinutesRow {
  minutes_played: number | null;
  sub_on_minute: number | null;
  sub_off_minute: number | null;
}

/** The corrected columns, or null when the stored row needs nothing. */
export function breakChangeFix(stored: MinutesRow, save: { sub_on_minute: number | null; sub_off_minute: number | null }): Partial<MinutesRow> | null {
  const fix: Partial<MinutesRow> = {};
  let minutes = stored.minutes_played;
  const on = pastBreak(stored.sub_on_minute, save.sub_on_minute);
  if (on != null) {
    fix.sub_on_minute = save.sub_on_minute;
    if (minutes != null) minutes += on;
  }
  const off = pastBreak(stored.sub_off_minute, save.sub_off_minute);
  if (off != null) {
    fix.sub_off_minute = save.sub_off_minute;
    if (minutes != null) minutes = Math.max(0, minutes - off);
  }
  if (on == null && off == null) return null;
  if (minutes != null) fix.minutes_played = minutes;
  return fix;
}
