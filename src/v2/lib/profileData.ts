/* ──────────────────────────────────────────────────────────────────────────
   profileData — pure accessors that turn a player's per-match list (from
   /api/players/:name/matches) into the series the Player Profile dashboard
   renders: the season-form rating array, the last-10 ratings, goals/assists by
   month, and recent matches. All functions degrade gracefully on empty or
   low-data players (return [] / null, never NaN).
   ────────────────────────────────────────────────────────────────────── */

export type PlayerMatch = {
  match_id: number;
  match_date: string | null; // ISO 'YYYY-MM-DD'
  opponent: string;
  competition: string;
  season_name: string;
  venue: string | null; // 'home' | 'away' | null
  goals_for: number | null;
  goals_against: number | null;
  goals: number;
  assists: number;
  rating: number | null;
  save_id?: number | null;
  save_name?: string | null;
};

export type RecentMatch = {
  match_id: number;
  match_date: string | null;
  opponent: string;
  ha: 'H' | 'A' | null;
  result: 'W' | 'D' | 'L' | null;
  score: string | null;
  rating: number | null;
  goals: number;
  assists: number;
  save_id?: number | null;
  save_name?: string | null;
};

export type MonthBucket = { month: string; goals: number; assists: number };

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Whole years between an ISO birth date and `asOf` (defaults to today). */
export function ageFromBirth(birth: string | null | undefined, asOf: Date = new Date()): number | null {
  if (!birth) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  let age = asOf.getFullYear() - y;
  const beforeBirthday = asOf.getMonth() < mo || (asOf.getMonth() === mo && asOf.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

/** The season the player most recently featured in (the API returns DESC). */
export function mostRecentSeason(matches: PlayerMatch[]): string | null {
  return matches.length ? matches[0].season_name : null;
}

/** Matches from one season, oldest → newest (chronological, left-to-right). */
export function seasonMatches(matches: PlayerMatch[], season: string | null): PlayerMatch[] {
  if (!season) return [];
  return matches
    .filter((m) => m.season_name === season)
    .slice()
    .sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? '') || a.match_id - b.match_id);
}

/** Rated values across a season, chronological — the season-form area chart. */
export function formArray(matches: PlayerMatch[], season: string | null): number[] {
  return seasonMatches(matches, season)
    .map((m) => m.rating)
    .filter((r): r is number => r != null && r > 0);
}

/** The last N rated matches across season boundaries, chronological. */
export function lastRatings(matches: PlayerMatch[], n = 10): number[] {
  const rated = matches.filter((m) => m.rating != null && (m.rating as number) > 0); // already DESC
  return rated
    .slice(0, n)
    .reverse()
    .map((m) => m.rating as number);
}

/** Goals/assists bucketed by calendar month for a season, chronological. */
export function monthBuckets(matches: PlayerMatch[], season: string | null): MonthBucket[] {
  const rows = seasonMatches(matches, season);
  const order: string[] = [];
  const acc: Record<string, MonthBucket> = {};
  for (const m of rows) {
    const mm = m.match_date ? /^(\d{4})-(\d{2})/.exec(m.match_date) : null;
    if (!mm) continue;
    const key = `${mm[1]}-${mm[2]}`;
    if (!acc[key]) {
      acc[key] = { month: MONTHS_SHORT[Number(mm[2]) - 1] ?? mm[2], goals: 0, assists: 0 };
      order.push(key);
    }
    acc[key].goals += m.goals;
    acc[key].assists += m.assists;
  }
  return order.map((k) => acc[k]);
}

/** Result of a match from the player's team perspective. */
function resultOf(gf: number | null, ga: number | null): 'W' | 'D' | 'L' | null {
  if (gf == null || ga == null) return null;
  return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
}

/** The N most-recent matches, shaped for the Recent-matches list. */
export function recentMatches(matches: PlayerMatch[], n = 5): RecentMatch[] {
  return matches.slice(0, n).map((m) => ({
    match_id: m.match_id,
    match_date: m.match_date,
    opponent: m.opponent,
    ha: m.venue === 'home' ? 'H' : m.venue === 'away' ? 'A' : null,
    result: resultOf(m.goals_for, m.goals_against),
    score: m.goals_for != null && m.goals_against != null ? `${m.goals_for}–${m.goals_against}` : null,
    rating: m.rating,
    goals: m.goals,
    assists: m.assists,
    save_id: m.save_id ?? null,
    save_name: m.save_name ?? null,
  }));
}

/** Mean of a numeric series to 2 dp, or null when empty. */
export function meanTo2(values: number[]): number | null {
  if (!values.length) return null;
  return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2));
}
