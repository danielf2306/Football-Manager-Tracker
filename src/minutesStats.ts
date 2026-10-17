/**
 * Minutes played and per-90 rates. Minutes only exist for matches the
 * in-game plugin recorded (match_player_stats.minutes_played is NULL for
 * screenshot uploads), so every rate here is computed over just those
 * matches — goals from an OCR match must not be divided by minutes that
 * were never counted.
 */

export interface MinutesRow {
  minutes_played?: number | null;
  started?: number | boolean | null;
  goals?: number | null;
  assists?: number | null;
}

export interface MinutesSummary {
  /** Total minutes across the matches that have them. */
  minutes: number;
  /** How many matches carried a minutes figure. */
  matchesWithMinutes: number;
  starts: number;
  subApps: number;
  goalsPer90: number | null;
  assistsPer90: number | null;
  contributionsPer90: number | null;
  minutesPerGoal: number | null;
}

/** Below this, a rate is noise (one 10-minute cameo goal = 9 per 90). */
export const MIN_MINUTES_FOR_RATE = 90;

export function per90(count: number, minutes: number): number | null {
  if (!(minutes >= MIN_MINUTES_FOR_RATE)) return null;
  return Math.round((count / minutes) * 90 * 100) / 100;
}

/** null when none of the rows has minutes — the UI hides the panel then. */
export function summarizeMinutes(rows: MinutesRow[]): MinutesSummary | null {
  let minutes = 0, matches = 0, starts = 0, subApps = 0, goals = 0, assists = 0;
  for (const r of rows) {
    if (r.minutes_played == null || !Number.isFinite(Number(r.minutes_played))) continue;
    const m = Math.max(0, Number(r.minutes_played));
    minutes += m;
    matches++;
    goals += Number(r.goals) || 0;
    assists += Number(r.assists) || 0;
    if (r.started === true || r.started === 1) starts++;
    else if (r.started === false || r.started === 0) subApps++;
  }
  if (matches === 0) return null;
  return {
    minutes,
    matchesWithMinutes: matches,
    starts,
    subApps,
    goalsPer90: per90(goals, minutes),
    assistsPer90: per90(assists, minutes),
    contributionsPer90: per90(goals + assists, minutes),
    minutesPerGoal: goals > 0 && minutes >= MIN_MINUTES_FOR_RATE ? Math.round(minutes / goals) : null,
  };
}
