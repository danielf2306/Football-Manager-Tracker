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
  red_cards?: number | null;
}

/** The corrected columns, or null when the stored row needs nothing. With
 *  the save's minutes, a player the save sees leave with nobody coming on
 *  (hurt, all changes made — Tiago Morais, Ironi Tiberias 4-2, off 77') gets
 *  that minute: the recorder counts substitutions only, so it kept him to
 *  the end. Only when the stored row has no off minute and no red, the same
 *  on minute as the save, and more minutes than the save. */
export function breakChangeFix(
  stored: MinutesRow,
  save: { sub_on_minute: number | null; sub_off_minute: number | null; minutes_played?: number | null },
): Partial<MinutesRow> | null {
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
  const subOn = on != null ? save.sub_on_minute : stored.sub_on_minute;
  const leftEarly = save.minutes_played != null && save.sub_off_minute != null && stored.sub_off_minute == null
    && !(Number(stored.red_cards) > 0) && (subOn ?? null) === (save.sub_on_minute ?? null)
    && minutes != null && save.minutes_played < minutes;
  if (leftEarly) {
    fix.sub_off_minute = save.sub_off_minute;
    minutes = save.minutes_played!;
  }
  if (on == null && off == null && !leftEarly) return null;
  if (minutes != null) fix.minutes_played = minutes;
  return fix;
}
