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
  season_count: number;
  current_tenure_id: number | null;
  is_archived: 0 | 1;
  created_at: string;
  last_match_at: string | null;
  /** League of the save's latest season — drives the auto match-ball. */
  league_name?: string | null;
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
  venue: 'home' | 'away';
  created_at: string;
};
