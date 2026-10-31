/* ──────────────────────────────────────────────────────────────────────────
   matchCoverage — what in-game data a match still lacks, so the plugin
   screen can list the season's matches worth opening in FM.

   Each gap names the FM screen that fills it (press the dump key there):
     ratings / team_stats            → the match's Full-Time Report
     minutes                         → FM27: the Player Stats screen (its
                                       Time column); FM26: the report
     advanced                        → the report's Advanced Stats tab
     player_stats                    → the report's player-stats tab
   player_stats only counts once some match of the season has them — until
   then that tab isn't being read at all and the gap would be on every row.
   Pure; tested in matchCoverage.test.ts.
   ────────────────────────────────────────────────────────────────────── */
import { sanitizeTeamStats } from './matchTeamStats';

export type CoverageGap = 'ratings' | 'minutes' | 'team_stats' | 'advanced' | 'player_stats';

export const GAP_LABEL: Record<CoverageGap, string> = {
  ratings: 'Ratings',
  minutes: 'Minutes',
  team_stats: 'Team stats',
  advanced: 'Advanced stats',
  player_stats: 'Player stats',
};

export const GAP_SCREEN: Record<CoverageGap, string> = {
  ratings: 'Full-Time Report',
  // FM27's report has no substitutions — its Player Stats screen does.
  minutes: 'Player Stats (FM27) / Full-Time Report (FM26)',
  team_stats: 'Full-Time Report',
  advanced: 'Advanced Stats tab',
  player_stats: 'player stats tab',
};

export interface CoverageInput {
  fm_team_stats?: unknown;
  players: number;
  rated: number;
  with_minutes: number;
  with_fm_stats: number;
}

/** Keys only the report's Advanced Stats tab carries. */
const ADVANCED_KEYS = ['passesAttempted', 'progressivePasses', 'finalThirdPasses', 'longShots'] as const;

export function matchGaps(m: CoverageInput, opts: { playerStatsInUse: boolean }): CoverageGap[] {
  const gaps: CoverageGap[] = [];
  if (Number(m.players) > 0 && Number(m.rated) === 0) gaps.push('ratings');
  if (Number(m.players) > 0 && Number(m.with_minutes) === 0) gaps.push('minutes');
  const stats = sanitizeTeamStats(m.fm_team_stats ?? null);
  if (!stats) gaps.push('team_stats');
  if (!stats || !ADVANCED_KEYS.some((k) => stats.us[k] != null)) gaps.push('advanced');
  if (opts.playerStatsInUse && Number(m.with_fm_stats) === 0) gaps.push('player_stats');
  return gaps;
}

/** The FM screens to open for a match, in the order to open them. */
export function screensFor(gaps: CoverageGap[]): string[] {
  return [...new Set(gaps.map((g) => GAP_SCREEN[g]))];
}
