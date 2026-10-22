/* ──────────────────────────────────────────────────────────────────────────
   Shared types for v2 — mirror the server's REST responses so the views
   can stay typed without importing from App.tsx (the monolith we're
   migrating away from).

   These types are deliberately narrow: only the fields v2 actually reads
   are listed. Extend them as the redesign grows.
   ────────────────────────────────────────────────────────────────────── */

export type Save = {
  id: number;
  name: string;
  team_name: string | null;
  team_color: string | null;
  /** Secondary club colour — drives the adaptive top-scorer medallion. */
  team_color_2?: string | null;
  season_count: number;
  current_tenure_id: number | null;
  is_archived: 0 | 1;
  created_at: string;
  last_match_at: string | null;
  /** League of the save's latest season — drives the auto match-ball. */
  league_name?: string | null;
  /** FM edition the save is played in ('FM26' | 'FM27'); legacy rows read as FM26. See src/gameVersion.ts. */
  game_version?: string | null;
};

/** Broadcast summary of a save's latest season (Save Landing + Saves Home cards).
 *  Built by the server's computeSaveLanding(). Everything is nullable so a
 *  fresh save or one without a league table degrades gracefully. */
export type SaveLandingSummary = {
  season_name: string | null;
  league_name: string | null;
  position: number | null;
  points: number | null;
  goals_for: number;
  win_rate: number;
  played: number;
  total: number | null;
  form: Array<'W' | 'D' | 'L'>;
  last_result: {
    opponent: string;
    goals_for: number;
    goals_against: number;
    result: 'W' | 'D' | 'L';
    venue: 'home' | 'away' | 'neutral';
    stadium: string | null;
    competition: string | null;
    match_date: string | null;
  } | null;
  top_scorer: { name: string; goals: number; shirt: number | null } | null;
};

export type Season = {
  id: number;
  name: string;
  team_name: string | null;
  team_color: string | null;
  league_name: string | null;
  tenure_id: number | null;
  created_at: string;
};

export type MatchResult = 'W' | 'D' | 'L';

export type Match = {
  id: number;
  season_id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  possession: number;
  xg: number;
  oppda: number;
  shot_conversion: number;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  created_at: string;
};
