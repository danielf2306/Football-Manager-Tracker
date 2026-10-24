/* ──────────────────────────────────────────────────────────────────────────
   tableSnapshot — is an in-game league table read the same as the one
   already saved for that point of the season? The plugin re-sends the
   table on every INS; an identical read is "unchanged", a different one
   (a corrected or completed read) replaces the stored snapshot.
   ────────────────────────────────────────────────────────────────────── */

export interface StoredEntry {
  team_name: string;
  position: number | string;
  matches_played: number | string | null;
  points: number | string | null;
  goals_for: number | string | null;
  goals_against: number | string | null;
}

export interface IncomingRow {
  team: string;
  position: number;
  played: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
}

const key = (s: string) => s.trim().toLowerCase();
const n = (v: unknown) => (v == null ? null : Number(v));

/** Same teams, each with the same position, games, points and goals. */
export function sameTableContent(stored: StoredEntry[], incoming: IncomingRow[]): boolean {
  if (stored.length !== incoming.length) return false;
  const byTeam = new Map(stored.map((e) => [key(e.team_name), e]));
  return incoming.every((r) => {
    const e = byTeam.get(key(r.team));
    return !!e && n(e.position) === r.position && n(e.matches_played) === r.played && n(e.points) === r.points
      && n(e.goals_for) === r.goalsFor && n(e.goals_against) === r.goalsAgainst;
  });
}
