import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Select } from '@/src/components/ui/Select';
import { usePreferences } from '../hooks/PreferencesProvider';
import { useOpenPlayer, useOpenTeam, useOpenStadium, useOpenStadiumList, useOpenManager } from '../hooks/PlayerNav';
import { PlayingStyleCard } from '../components/PlayingStyleCard';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import {
  StatsShell,
  VerdictHero,
  Hl4,
  Standouts,
} from '../components/StatsShell';
import { StatDrillProvider, useStatDrill, buildDrillRows, type DrillRow } from '../components/StatDrill';
import {
  Ring,
  Pill,
  FormDots,
  Spark,
  SectionCard,
  RecordSplit,
  HBars,
  WDLBar,
  Histogram,
  CompareRows,
  Tiles,
  type TileItem,
  BigStat,
  RankBars,
  Crest,
  MiniLine,
} from '../components/StatsKit';
import { ClubCrest } from '../components/ClubCrest';
import {
  seasonVerdict,
  seasonHero,
  headlineMetrics,
  summaryStandouts,
  recordOf,
  formOf,
  longestWinStreak,
  topScorer,
  resultOf,
  chronological,
} from '../lib/statsSections';
import {
  GoalPartnershipsSection,
  type PartnershipMatch,
} from './GoalPartnershipsSection';
import type { LeagueSnapshot } from './LeagueTableSection';
import { LEAGUE_FORMATS, LEAGUE_COMPETITIONS } from '@/src/leagues';
import { seasonTeamStats, comparisonRows } from '@/src/matchTeamStats';
import { LEADER_METRICS, statLeaders, compareRadar, type PlayerTotals, type RadarAxis, type TeamSeasonFmStats } from '@/src/playerMatchStats';
import { useFetch } from '../hooks/useFetch';
import { TeamComparisonCard } from '../components/TeamComparisonCard';

/* ──────────────────────────────────────────────────────────────────────────
   Statistics — the season's advanced numbers, grouped by theme.

   Every value here already lives on the season-stats payload that
   SaveScope fetches. The screen reorganises them into four panels:

   - Headline 4-up (Possession / xG / Conversion / OPPDA)
   - Goal timing histogram (8 buckets, kept-state from the API)
   - Attack panel (shot volume, accuracy, set pieces, woodwork)
   - Defence & discipline panel (cards, fouls, offsides, penalties)

   The bar chart is plain divs sized by % of the max bucket — no chart
   library needed, which keeps the screen feeling instant on mobile.
   ────────────────────────────────────────────────────────────────────── */

export type StatisticsTeam = {
  matches_played: number;
  goals_for: number;
  goals_against: number;
  average_possession: string;
  xg: string;
  oppda: string;
  shot_conversion: string;
  total_shots: number;
  total_shots_on_target: number;
  shots_on_target_pct: string | null;
  penalties_scored: number;
  penalties_won: number;
  avg_corners: string;
  avg_fouls: string;
  crossing_accuracy: string | null;
  total_crosses_completed: number;
  total_crosses_total: number;
  avg_clear_cut_chances: string;
  avg_pass_accuracy: string;
  avg_woodwork: string;
  avg_final_third_passes: string;
  avg_offsides: string;
  total_own_goals: number;
  total_yellow_cards: number;
  total_red_cards: number;
};

export type GoalTimingBuckets = Record<
  '0-15' | '15-30' | '30-45' | '45+' | '45-60' | '60-75' | '75-90' | '90+',
  number
>;

export type StadiumRow = {
  stadium: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  winRate: number;
};

export type StadiumHighlight = StadiumRow & { homeWinRate?: number };

export type MatchForRivals = {
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  venue: 'home' | 'away' | 'neutral';
  match_date: string | null;
  /** Optional fields the new analytic sections need. SaveScope already
   *  passes the full match objects, the types stay optional so anything
   *  built on a thinner projection still type-checks. */
  opponent_manager?: string | null;
  /** Both teams' FM stats (in-game plugin reports) — JSON, see src/matchTeamStats.ts. */
  fm_team_stats?: string | null;
  possession?: number;
  xg?: number;
  oppda?: number;
  pass_accuracy?: number;
  total_shots?: number;
  clear_cut_chances?: number;
  /** Further per-match build-up columns (SELECT * from matches passes them all,
   *  so they're present at runtime even on the thinner sections). */
  shots_on_target?: number;
  corners?: number;
  crosses_completed?: number;
  crosses_total?: number;
  woodwork?: number;
  final_third_passes?: number;
  offsides?: number;
  fouls?: number;
  has_advanced_stats?: number;
  player_stats?: Array<{ name: string }>;
};

export type PlayerForPosition = {
  name: string;
  position: string | null;
  goals: number;
  assists?: number;
  matches_played?: number;
  avg_rating?: number | null;
  /** Present on season playerStats — used by the academy/youth section. */
  birth_date?: string | null;
  /** Academy graduate: is_youth flag OR a 'Youth' transfer (set server-side). */
  is_youth?: number | boolean | null;
  yellow_cards?: number;
  red_cards?: number;
  /** Only set when the match came from the in-game plugin (OCR uploads
   *  leave it null). Total minutes across the season; drives per-90. */
  minutes_played?: number | null;
  starts?: number;
  sub_apps?: number;
  goals_per90?: number | null;
  assists_per90?: number | null;
  contributions_per90?: number | null;
};

export type StatisticsProps = {
  teamStats: StatisticsTeam | null;
  goalTiming?: GoalTimingBuckets;
  stadiumStats?: StadiumRow[];
  fortress?: StadiumHighlight | null;
  mostGoalsStadium?: StadiumRow | null;
  mostCSStadium?: StadiumRow | null;
  matches?: MatchForRivals[];
  /**
   * Same match list as `matches`, but with the full `goal_events` payload —
   * used by the Goal Partnerships section. SaveScope passes the same array
   * for both; the structural type difference is just for documentation.
   */
  matchesWithGoals?: PartnershipMatch[];
  /** Season player stats — drives the Goals-by-position donut. */
  players?: PlayerForPosition[];
  shirtByName?: Record<string, number>;
  /** League table snapshots — drive the new League Analysis zone breakdown. */
  leagueSnapshots?: LeagueSnapshot[] | null;
  /** Used to exclude the user's own row when defining zone membership. */
  teamName?: string | null;
  /** The season on screen — the FM stat leaders fetch its totals. */
  seasonId?: number | null;
  /** Opens a match sheet — the drill bars and rows tap through to it. */
  onSelectMatch?: (matchId: number) => void;
};

const BUCKET_ORDER: Array<keyof GoalTimingBuckets> = [
  '0-15',
  '15-30',
  '30-45',
  '45+',
  '45-60',
  '60-75',
  '75-90',
  '90+',
];

// Headline metrics are intentionally NOT collapsible — they're the
// summary the rest of the page drills into, so they stay pinned above
// the collapse controls and aren't governed by this set.
const STATS_SECTION_IDS = [
  'homeAway',
  'perfMonth',
  'perCompetition',
  'winMargin',
  'resultRates',
  'goalSource',
  'goalsByPosition',
  'timing',
  'fmMatchStats',
  'fmTeamStats',
  'attack',
  'defence',
  'fixtureCongestion',
  'redCardImpact',
  'timeline',
  'milestones',
  'halfSeason',
  'leagueProjection',
  'leagueAnalysis',
  'positionTimeline',
  'strengthOfSchedule',
  'rollingForm',
  'xgAnalysis',
  'momentum',
  'goalContributions',
  'per90Leaderboard',
  'fmLeaders',
  'decisiveness',
  'multiGoal',
  'squadReliance',
  'ratingConsistency',
  'penaltySpecialists',
  'disciplineTable',
  'youthImpact',
  'playerMilestones',
  'ratingsHistogram',
  'hotPlayers',
  'powerRankings',
  'comparePlayers',
  'fmCompare',
  'tacticalDna',
  'dominance',
  'seasonStreaks',
  'seasonHighs',
  'goalsProjection',
  'outcomeProjection',
  'topScorerPace',
  'xgProjection',
  'impact',
  'squadUsage',
  'lineupCore',
  'topCreators',
  'rivalManager',
  'partnerships',
  'rivals',
  'formationsFaced',
  'bogeyTeams',
  'stadiums',
] as const;

type StatSectionId = (typeof STATS_SECTION_IDS)[number];

/* ─── Category grouping (mirrors V9's SECTION_CATEGORIES) ──────────────
   Each Statistics section belongs to one of eight themed categories,
   matching V9's classification so the same mental model carries across
   versions. Transfers is its own sheet in V10, so it's not represented
   here; Stadiums gets its own category since the venue analytics don't
   belong with general match analysis. */
type StatCategoryId =
  | 'leagueAnalysisCat'
  | 'playersCat'
  | 'playersFormCat'
  | 'analysisCat'
  | 'playingStyleCat'
  | 'streaksCat'
  | 'projectionsCat'
  | 'lineupCat'
  | 'rivalsCat'
  | 'stadiumsCat';

const STAT_CATEGORIES: ReadonlyArray<{
  id: StatCategoryId;
  label: string;
  emoji: string;
}> = [
  { id: 'analysisCat', label: 'Match Analysis', emoji: '📊' },
  { id: 'playingStyleCat', label: 'Playing Style', emoji: '🎮' },
  { id: 'playersCat', label: 'Players · Goals', emoji: '🎯' },
  { id: 'playersFormCat', label: 'Players · Form', emoji: '⭐' },
  { id: 'leagueAnalysisCat', label: 'League Analysis', emoji: '📈' },
  { id: 'streaksCat', label: 'Streaks & Records', emoji: '🔥' },
  { id: 'projectionsCat', label: 'Projections', emoji: '📐' },
  { id: 'lineupCat', label: 'Lineup & Partnerships', emoji: '🤝' },
  { id: 'rivalsCat', label: 'Rivals', emoji: '⚔️' },
  { id: 'stadiumsCat', label: 'Stadiums', emoji: '🏟️' },
];

const SECTION_TO_CATEGORY: Record<StatSectionId, StatCategoryId> = {
  // 📊 Match Analysis — results & context
  homeAway: 'analysisCat',
  perfMonth: 'analysisCat',
  perCompetition: 'analysisCat',
  winMargin: 'analysisCat',
  resultRates: 'analysisCat',
  momentum: 'analysisCat',
  fixtureCongestion: 'analysisCat',
  // 🎮 Playing Style — attacking / defending identity
  fmMatchStats: 'playingStyleCat',
  fmTeamStats: 'playingStyleCat',
  attack: 'playingStyleCat',
  defence: 'playingStyleCat',
  timing: 'playingStyleCat',
  goalSource: 'playingStyleCat',
  tacticalDna: 'playingStyleCat',
  redCardImpact: 'playingStyleCat',
  // 🎯 Players · Goals — contribution
  goalContributions: 'playersCat',
  per90Leaderboard: 'playersCat',
  fmLeaders: 'playersCat',
  decisiveness: 'playersCat',
  multiGoal: 'playersCat',
  squadReliance: 'playersCat',
  penaltySpecialists: 'playersCat',
  youthImpact: 'playersCat',
  impact: 'playersCat',
  // ⭐ Players · Form — ratings & form
  ratingsHistogram: 'playersFormCat',
  ratingConsistency: 'playersFormCat',
  hotPlayers: 'playersFormCat',
  powerRankings: 'playersFormCat',
  comparePlayers: 'playersFormCat',
  fmCompare: 'playersFormCat',
  disciplineTable: 'playersFormCat',
  playerMilestones: 'playersFormCat',
  // 📈 League Analysis
  leagueAnalysis: 'leagueAnalysisCat',
  positionTimeline: 'leagueAnalysisCat',
  strengthOfSchedule: 'leagueAnalysisCat',
  rollingForm: 'leagueAnalysisCat',
  xgAnalysis: 'leagueAnalysisCat',
  // 🔥 Streaks & Records
  timeline: 'streaksCat',
  milestones: 'streaksCat',
  halfSeason: 'streaksCat',
  dominance: 'streaksCat',
  seasonStreaks: 'streaksCat',
  seasonHighs: 'streaksCat',
  // 📐 Projections
  leagueProjection: 'projectionsCat',
  goalsProjection: 'projectionsCat',
  outcomeProjection: 'projectionsCat',
  topScorerPace: 'projectionsCat',
  xgProjection: 'projectionsCat',
  // 🤝 Lineup & Partnerships
  goalsByPosition: 'lineupCat',
  partnerships: 'lineupCat',
  squadUsage: 'lineupCat',
  lineupCore: 'lineupCat',
  topCreators: 'lineupCat',
  // ⚔️ Rivals
  rivalManager: 'rivalsCat',
  rivals: 'rivalsCat',
  formationsFaced: 'rivalsCat',
  bogeyTeams: 'rivalsCat',
  // 🏟️ Stadiums
  stadiums: 'stadiumsCat',
};

const STATS_VIEW_KEY = 'fm-v10-stats-view';

type CatMeta = { id: StatCategoryId; label: string; emoji: string; count: number };

// Categories whose section cards have been re-skinned into the StatsKit grid.
// Re-skinned categories render in the responsive `sec-grid`; the rest keep the
// single-column stack until their turn. Grows category-by-category.
// All ten categories now render in the redesigned StatsKit grid.
const RESKINNED_CATEGORIES = new Set<StatCategoryId>([
  'analysisCat', 'playingStyleCat', 'playersCat', 'playersFormCat', 'leagueAnalysisCat',
  'streaksCat', 'projectionsCat', 'lineupCat', 'rivalsCat', 'stadiumsCat',
]);

export function Statistics({
  teamStats,
  goalTiming,
  stadiumStats,
  fortress,
  mostGoalsStadium,
  mostCSStadium,
  matches,
  matchesWithGoals,
  players,
  shirtByName,
  leagueSnapshots,
  teamName,
  seasonId,
  onSelectMatch,
}: StatisticsProps) {
  usePlayerFullNameVersion();
  const { advanced } = usePreferences();

  if (!teamStats || teamStats.matches_played === 0) {
    return (
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
        <KpiTile>
          <EmptyState
            icon={<span>📊</span>}
            title="No statistics yet"
            description="Upload a match to populate this season's advanced metrics."
          />
        </KpiTile>
      </div>
    );
  }

  const goalsTotal = goalTiming
    ? BUCKET_ORDER.reduce((sum, b) => sum + (goalTiming[b] ?? 0), 0)
    : 0;

  // Build one renderer per section. Sections inside an open category are
  // never collapsed — V9 expands the whole group at once, so the per-
  // section toggle would just be a redundant second click.
  const sectionRenderers: Record<StatSectionId, () => React.ReactNode> = {
    homeAway: () =>
      matches && matches.length > 0 ? <HomeAwaySection matches={matches} /> : null,
    perfMonth: () =>
      matches && countMonths(matches) > 0 ? <PerformanceByMonthSection matches={matches} /> : null,
    perCompetition: () =>
      matches && new Set(matches.map((m) => m.competition || 'Other')).size > 1 ? (
        <PerCompetitionSection matches={matches} />
      ) : null,
    winMargin: () =>
      matches && matches.some((m) => m.goals_for > m.goals_against) ? (
        <WinningMarginSection matches={matches} />
      ) : null,
    resultRates: () =>
      matches && matches.length > 0 ? <ResultRatesSection matches={matches} /> : null,
    goalSource: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as PartnershipMatch[] | undefined;
      return rich && rich.some((m) => (m.goal_events ?? []).length > 0) ? (
        <GoalSourceSection matches={rich} />
      ) : null;
    },
    goalsByPosition: () =>
      players && players.some((p) => p.goals > 0) ? <GoalsByPositionSection players={players} /> : null,
    timing: () =>
      goalTiming && goalsTotal > 0 ? <GoalTimingChart timing={goalTiming} /> : null,
    fmMatchStats: () => <SeasonMatchStatsSection matches={matches ?? []} teamName={teamName ?? null} />,
    fmTeamStats: () => (seasonId != null ? <FmTeamStatsSection seasonId={seasonId} /> : null),
    attack: () => <AttackPanel teamStats={teamStats} matches={matches ?? []} />,
    defence: () => <DefencePanel teamStats={teamStats} matches={matches ?? []} />,
    fixtureCongestion: () =>
      matches && matches.filter((m) => m.match_date).length >= 3 ? (
        <FixtureCongestionSection matches={matches} />
      ) : null,
    redCardImpact: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.red_cards ?? 0) > 0)) ? (
        <RedCardImpactSection matches={rich} />
      ) : null;
    },
    timeline: () =>
      matches && matches.filter((m) => m.match_date).length >= 2 ? (
        <SeasonTimelineSection matches={matches} />
      ) : null,
    milestones: () =>
      matches && matches.length > 0 ? (
        <SeasonMilestonesSection matches={matches} players={players ?? []} />
      ) : null,
    halfSeason: () =>
      matches && matches.filter((m) => m.match_date).length >= 4 ? (
        <HalfSeasonComparisonSection matches={matches} />
      ) : null,
    leagueProjection: () =>
      matches && detectLeagueName(matches) ? <LeagueProjectionSection matches={matches} leagueSnapshots={leagueSnapshots ?? null} teamName={teamName ?? null} /> : null,
    goalsProjection: () =>
      matches && detectLeagueName(matches) ? <GoalsProjectionSection matches={matches} leagueSnapshots={leagueSnapshots ?? null} teamName={teamName ?? null} /> : null,
    outcomeProjection: () =>
      matches && detectLeagueName(matches) ? <OutcomeProjectionSection matches={matches} leagueSnapshots={leagueSnapshots ?? null} teamName={teamName ?? null} /> : null,
    topScorerPace: () =>
      players && players.some((p) => (p.goals ?? 0) > 0) && matches && detectLeagueName(matches) ? (
        <TopScorerPaceSection players={players} matches={matches} leagueSnapshots={leagueSnapshots ?? null} teamName={teamName ?? null} />
      ) : null,
    xgProjection: () => {
      const league = matches ? detectLeagueName(matches) : null;
      return league && matches!.some((m) => m.competition === league && (m.xg ?? 0) > 0) ? (
        <XgProjectionSection matches={matches!} />
      ) : null;
    },
    leagueAnalysis: () =>
      matches && matches.length > 0 && leagueSnapshots && leagueSnapshots.length > 0 ? (
        // Kept as the full interactive zone breakdown; the SectionCard frame
        // gives it the redesigned outer chrome and full grid width.
        <SectionCard title="League analysis" meta="by table zone" span>
          <LeagueAnalysisSection
            matches={matches}
            snapshots={leagueSnapshots}
            teamName={teamName ?? null}
          />
        </SectionCard>
      ) : null,
    positionTimeline: () =>
      matches && leagueSnapshots && leagueSnapshots.length >= 2 ? (
        <PositionTimelineSection snapshots={leagueSnapshots} teamName={teamName ?? null} />
      ) : null,
    strengthOfSchedule: () =>
      matches && matches.length > 0 && leagueSnapshots && leagueSnapshots.length > 0 ? (
        <StrengthOfScheduleSection matches={matches} snapshots={leagueSnapshots} teamName={teamName ?? null} />
      ) : null,
    rollingForm: () =>
      matches && matches.filter((m) => m.match_date).length >= 5 ? (
        <RollingFormSection matches={matches} />
      ) : null,
    xgAnalysis: () =>
      matches && matches.some((m) => (m.xg ?? 0) > 0) ? (
        <XgAnalysisSection matches={matches} />
      ) : null,
    momentum: () =>
      matches && matches.length > 0 ? <MomentumSection matches={matches} /> : null,
    goalContributions: () =>
      players && players.some((p) => p.goals + (p.assists ?? 0) > 0) ? (
        <GoalContributionsSection players={players} matches={(matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined} />
      ) : null,
    fmLeaders: () => (seasonId != null ? <FmLeadersSection seasonId={seasonId} /> : null),
    per90Leaderboard: () =>
      players && players.some((p) => (p.minutes_played ?? 0) >= 180) ? (
        <Per90LeaderboardSection players={players} />
      ) : null,
    decisiveness: () =>
      players && players.some((p) => (p.matches_played ?? 0) >= 3 && p.goals + (p.assists ?? 0) > 0) ? (
        <DecisivenessSection players={players} />
      ) : null,
    multiGoal: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.goals ?? 0) >= 2)) ? (
        <MultiGoalGamesSection matches={rich} />
      ) : null;
    },
    squadReliance: () =>
      players && players.some((p) => (p.goals ?? 0) > 0) ? (
        <SquadRelianceSection players={players} />
      ) : null,
    ratingConsistency: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && maxRatedApps(rich) >= 4 ? <RatingConsistencySection matches={rich} /> : null;
    },
    penaltySpecialists: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as PartnershipMatch[] | undefined;
      return rich && rich.some((m) => (m.goal_events ?? []).some((g) => g.is_penalty && !g.is_own_goal)) ? (
        <PenaltySpecialistsSection matches={rich} />
      ) : null;
    },
    disciplineTable: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.yellow_cards ?? 0) + (p.red_cards ?? 0) > 0)) ? (
        <DisciplineTableSection matches={rich} />
      ) : null;
    },
    youthImpact: () => {
      const ref = matches && matches.length > 0
        ? matches.reduce((mx, m) => (m.match_date && m.match_date > mx ? m.match_date : mx), '') || null
        : null;
      return players && players.some((p) => !!p.is_youth) ? (
        <YouthImpactSection players={players} refDate={ref} />
      ) : null;
    },
    playerMilestones: () =>
      players && players.some((p) => p.goals >= 5 || (p.assists ?? 0) >= 5) ? (
        <PlayerMilestonesSection players={players} />
      ) : null,
    ratingsHistogram: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.rating ?? 0) > 0)) ? (
        <RatingsHistogramSection matches={rich} />
      ) : null;
    },
    hotPlayers: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.rating ?? 0) > 0 || (p.goals ?? 0) > 0)) ? (
        <HotPlayersSection matches={rich} />
      ) : null;
    },
    powerRankings: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && maxApps(rich) >= 2 ? <PowerRankingsSection matches={rich} /> : null;
    },
    comparePlayers: () =>
      players && players.length >= 2 ? <ComparePlayersSection players={players} /> : null,
    fmCompare: () => (seasonId != null ? <FmCompareSection seasonId={seasonId} /> : null),
    tacticalDna: () =>
      toNum(teamStats.average_possession) > 0 || toNum(teamStats.oppda) > 0 || toNum(teamStats.shot_conversion) > 0 ? (
        <TacticalDnaSection teamStats={teamStats} matches={matches ?? []} />
      ) : null,
    dominance: () =>
      matches && matches.some((m) => (m.possession ?? 0) > 0 || (m.xg ?? 0) > 0) ? (
        <DominanceIndexSection matches={matches} />
      ) : null,
    seasonStreaks: () =>
      matches && matches.length > 0 ? <SeasonStreaksSection matches={matches} /> : null,
    seasonHighs: () =>
      matches && matches.length > 0 ? <SeasonHighsSection matches={matches} /> : null,
    impact: () =>
      players && players.some((p) => (p.matches_played ?? 0) >= 5) && matches && matches.length > 0 ? (
        <ImpactScoreSection players={players} matches={matches} />
      ) : null,
    rivalManager: () =>
      matches && matches.some((m) => m.opponent_manager) ? <RivalManagerSection matches={matches} /> : null,
    partnerships: () =>
      matchesWithGoals && matchesWithGoals.some((m) => (m.goal_events ?? []).some((g) => g.assist_player_name)) ? (
        // Kept as the full partnerships component, framed in a SectionCard.
        <SectionCard title="Goal partnerships" meta="assist → goal" span>
          <GoalPartnershipsSection matches={matchesWithGoals} shirtByName={shirtByName} />
        </SectionCard>
      ) : null,
    squadUsage: () =>
      players && players.some((p) => (p.matches_played ?? 0) > 0) ? <SquadUsageSection players={players} /> : null,
    lineupCore: () =>
      players && players.some((p) => (p.matches_played ?? 0) > 0) ? <LineupCoreSection players={players} /> : null,
    topCreators: () =>
      players && players.some((p) => (p.assists ?? 0) > 0) ? <TopCreatorsSection players={players} /> : null,
    rivals: () =>
      matches && matches.length > 0 ? (
        // Kept as the full interactive rivals table, framed in a SectionCard.
        <SectionCard title="Rivals" meta={`${countOpponents(matches)} faced`} span>
          <RivalsSection matches={matches} />
        </SectionCard>
      ) : null,
    formationsFaced: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => m.opponent_formation) ? <FormationsFacedSection matches={rich} /> : null;
    },
    bogeyTeams: () =>
      matches && aggregateRivals(matches).some((r) => r.matches >= 2) ? <BogeyTeamsSection matches={matches} /> : null,
    stadiums: () =>
      stadiumStats && stadiumStats.length > 0 ? (
        // Kept as the full interactive stadiums table, framed in a SectionCard.
        <SectionCard title="Stadiums" meta={`${stadiumStats.length} visited`} span>
          <StadiumsSection
            stadiums={stadiumStats}
            fortress={fortress ?? null}
            mostGoalsStadium={mostGoalsStadium ?? null}
            mostCSStadium={mostCSStadium ?? null}
          />
        </SectionCard>
      ) : null,
  };

  // Build the node list for every category once. PlayingStyleCard isn't one of
  // the 53 sections — it's the playing-style identity card, so it now leads its
  // category instead of sitting on the always-visible top strip it used to.
  const playingStyleLead: React.ReactNode = (
    <section key="__playingStyleLead" className="span2">
      <LabelTiny className="mb-2">Playing style</LabelTiny>
      <PlayingStyleCard
        poss={toNum(teamStats.average_possession)}
        xgm={toNum(teamStats.xg)}
        conv={toNum(teamStats.shot_conversion)}
        oppda={toNum(teamStats.oppda)}
        advanced={advanced}
      />
    </section>
  );

  const categoryNodes = {} as Record<StatCategoryId, Array<{ id: string; node: React.ReactNode }>>;
  for (const cat of STAT_CATEGORIES) {
    const ids = STATS_SECTION_IDS.filter((s) => SECTION_TO_CATEGORY[s] === cat.id);
    const nodes = ids
      .map((id) => ({ id: id as string, node: sectionRenderers[id]() }))
      .filter((e): e is { id: string; node: React.ReactNode } => Boolean(e.node));
    if (cat.id === 'playingStyleCat') nodes.unshift({ id: '__playingStyleLead', node: playingStyleLead });
    categoryNodes[cat.id] = nodes;
  }

  const cats: CatMeta[] = STAT_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    emoji: c.emoji,
    count: categoryNodes[c.id].length,
  })).filter((c) => c.count > 0);
  const totalCount = cats.reduce((s, c) => s + c.count, 0);

  return (
    <PlayerClickDelegator>
      <StatDrillProvider onOpenMatch={onSelectMatch}>
        <StatsShell
          title="Statistics"
          storageKey={STATS_VIEW_KEY}
          cats={cats}
          categoryNodes={categoryNodes}
          reskinned={RESKINNED_CATEGORIES as Set<string>}
          browseLabel={`Browse all ${totalCount} stats`}
          previewFor={(id) => previewFor(id as StatCategoryId, matches ?? [], players ?? [], teamStats)}
          renderSummary={(open) => (
            <SeasonSummaryTop teamStats={teamStats} matches={matches ?? []} players={players ?? []} totalCount={totalCount} onOpen={open} leagueSnapshots={leagueSnapshots ?? null} teamName={teamName ?? null} />
          )}
        />
      </StatDrillProvider>
    </PlayerClickDelegator>
  );
}

/* Delegated click handler — any descendant with data-player-open,
   data-team-open, data-stadium-open or data-manager-open opens the
   matching profile sheet via context, without every rank-row needing its
   own hook/button restructuring. Skips clicks that already targeted a
   button or link so nested taps still work. */
const OPEN_ATTRS: Array<[string, 'player' | 'team' | 'stadium' | 'manager']> = [
  ['data-player-open', 'player'],
  ['data-team-open', 'team'],
  ['data-stadium-open', 'stadium'],
  ['data-manager-open', 'manager'],
];

function PlayerClickDelegator({ children }: { children: React.ReactNode }) {
  const openPlayer = useOpenPlayer();
  const openTeam = useOpenTeam();
  const openStadium = useOpenStadium();
  const openManager = useOpenManager();
  const handle = React.useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Don't hijack clicks that landed on an interactive descendant.
      if (target.closest('button, a, input, select, textarea, [role="button"]')) return;
      for (const [attr, kind] of OPEN_ATTRS) {
        const host = target.closest(`[${attr}]`) as HTMLElement | null;
        if (!host) continue;
        const name = host.getAttribute(attr);
        if (!name) continue;
        const fn =
          kind === 'player' ? openPlayer :
          kind === 'team' ? openTeam :
          kind === 'stadium' ? openStadium :
          openManager;
        if (fn) {
          e.preventDefault();
          fn(name);
        }
        return;
      }
    },
    [openPlayer, openTeam, openStadium, openManager],
  );
  return (
    <div onClick={handle} className="contents">
      {children}
    </div>
  );
}

/* ── per-match drill helpers (Statistics) ───────────────────────────────────
   Build the modal rows for a single match-level metric: every match that
   recorded it, sorted, with opponent + competition/date as the label. */
function matchLabel(m: MatchForRivals): React.ReactNode {
  return `${m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} ${m.opponent}`;
}
function matchSub(m: MatchForRivals): React.ReactNode {
  const date = m.match_date ? new Date(m.match_date).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : null;
  return [m.competition, date].filter(Boolean).join(' · ') || '—';
}
/** 3-letter tag under a drill bar — initials of a multi-word club, else its first letters. */
function clubTag(name: string): string {
  const w = name.replace(/[^A-Za-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  return (w.length >= 2 ? w.map((x) => x[0]).join('') : (w[0] ?? name)).slice(0, 3).toUpperCase();
}
/** Shared per-match extras for a drill: chronological order, bar tag, open-the-match tap. */
function matchDrillExtras(openMatch?: (id: number) => void) {
  return {
    seq: (m: MatchForRivals) => `${m.match_date ?? ''}#${String((m as { id?: number }).id ?? 0).padStart(8, '0')}`,
    tag: (m: MatchForRivals) => clubTag(m.opponent),
    onClick: openMatch ? (m: MatchForRivals) => { const id = (m as { id?: number }).id; if (id != null) openMatch(id); } : undefined,
  };
}
/** A list of matches as a results breakdown — bar = goal difference, value =
 *  the score, coloured by result. Used by the record splits and rows. */
function useResultDrill() {
  const { open, openMatch } = useStatDrill();
  return React.useCallback(
    (title: React.ReactNode, list: MatchForRivals[]) => {
      const rows = buildDrillRows(list, {
        get: (m) => m.goals_for - m.goals_against,
        label: matchLabel,
        sub: matchSub,
        key: (m, i) => `${m.opponent}-${m.match_date ?? i}-${i}`,
        display: (_v, m) => `${m.goals_for}–${m.goals_against}`,
        tone: (v) => (v > 0 ? 'var(--pos)' : v < 0 ? 'var(--neg)' : 'var(--ink-3)'),
        higherIsBetter: true,
        ...matchDrillExtras(openMatch),
      }).map((r) => (r.bar === 0 ? { ...r, bar: 0.04 } : r));
      open({ title, note: `${list.length} ${list.length === 1 ? 'match' : 'matches'}`, rows });
    },
    [open, openMatch],
  );
}
function useMatchDrill(matches: MatchForRivals[]) {
  const { open, openMatch } = useStatDrill();
  return React.useCallback(
    (cfg: {
      title: React.ReactNode;
      get: (m: MatchForRivals) => number | null | undefined;
      display: (v: number, m: MatchForRivals) => React.ReactNode;
      tone?: string | ((v: number, m: MatchForRivals) => string | undefined);
      higherIsBetter?: boolean;
    }) => {
      const rows: DrillRow[] = buildDrillRows(matches, {
        get: cfg.get,
        label: matchLabel,
        sub: matchSub,
        key: (m, i) => `${m.opponent}-${m.match_date ?? i}-${i}`,
        display: cfg.display,
        tone: cfg.tone,
        higherIsBetter: cfg.higherIsBetter,
        ...matchDrillExtras(openMatch),
      });
      open({ title: cfg.title, note: `per match · ${rows.length} games`, rows });
    },
    [matches, open, openMatch],
  );
}

/* ── season Summary header: verdict + headline + standouts ── */
function SeasonSummaryTop({
  teamStats,
  matches,
  players,
  totalCount,
  onOpen,
  leagueSnapshots,
  teamName,
}: {
  teamStats: StatisticsTeam;
  matches: MatchForRivals[];
  players: PlayerForPosition[];
  totalCount: number;
  onOpen: (id: string) => void;
  leagueSnapshots?: LeagueSnapshot[] | null;
  teamName?: string | null;
}) {
  const { leagueName, lm } = leagueSlice(matches);
  const fromMatches = seasonVerdict(leagueName ? lm : matches);
  // Prefer the freshest league-table row when we have one — it already
  // accounts for any point deduction (e.g. financial penalty).
  const tableRow = pickUserLeagueRow(leagueSnapshots ?? null, teamName ?? null);
  const league = tableRow
    ? {
        ...fromMatches,
        p: tableRow.matches_played,
        w: tableRow.wins,
        d: tableRow.draws,
        l: tableRow.losses,
        gf: tableRow.goals_for,
        ga: tableRow.goals_against,
        gd: tableRow.goal_difference,
        pts: tableRow.points,
        ppg: tableRow.matches_played > 0 ? +(tableRow.points / tableRow.matches_played).toFixed(2) : 0,
        winPct: tableRow.matches_played > 0 ? Math.round((tableRow.wins / tableRow.matches_played) * 100) : 0,
      }
    : fromMatches;
  // Every competitive match in the record; the league's and Europe's points apart.
  const hero = seasonHero(league, matches);
  const verdict = { ...league, ...hero };
  const deduction = Number(tableRow?.points_deduction ?? 0);
  const reason = tableRow?.deduction_reason ?? null;
  const deductionTitle =
    deduction !== 0
      ? `−${Math.abs(deduction)} pts deducted${reason ? ` · ${reason}` : ''}`
      : undefined;
  const headline = headlineMetrics({
    average_possession: teamStats.average_possession,
    xg: teamStats.xg,
    shot_conversion: teamStats.shot_conversion,
    oppda: teamStats.oppda,
  });
  const standouts = summaryStandouts(matches, players);
  return (
    <>
      <VerdictHero
        winPct={verdict.winPct}
        record={`${verdict.w}–${verdict.d}–${verdict.l}`}
        label="Season so far"
        pills={
          <>
            <Pill tone="w" title={deductionTitle ?? 'League points'}>{hero.leaguePts} PTS{deduction !== 0 ? '*' : ''}</Pill>
            {hero.euroPts != null && (
              <Pill tone="accent" title="European league phase points — 3 a win, 1 a draw">{hero.euroPts} {hero.euroLabel} PTS</Pill>
            )}
            <Pill tone={verdict.gd >= 0 ? 'gold' : 'l'}>{verdict.gd >= 0 ? '+' : ''}{verdict.gd} GD</Pill>
            <Pill tone="accent">{verdict.ppg.toFixed(2)} PPG</Pill>
          </>
        }
      />
      <Hl4 items={headline.map((m) => ({ key: m.key, label: m.label, value: m.value, accent: m.accent }))} />
      <Standouts
        title="Standouts this season"
        note={`from ${totalCount} stats →`}
        items={standouts}
        onOpen={onOpen}
      />
    </>
  );
}

/* ═══════════ Redesigned shell: Summary · category grid · sidebar ═══════════
   The 53 section components are unchanged — this layer reorganises navigation
   around them (a Summary screen + tappable category cards + a desktop sidebar),
   per the design handoff. Category interiors stay single-column for now; their
   cards get re-skinned into the StatsKit grid category-by-category. */

const TINY = 18;


function previewFor(
  id: StatCategoryId,
  matches: MatchForRivals[],
  players: PlayerForPosition[],
  teamStats: StatisticsTeam,
): { el: React.ReactNode; note: string } {
  const statEl = (value: React.ReactNode) => (
    <div className="exp fmx-num" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.01em' }}>{value}</div>
  );
  switch (id) {
    case 'analysisCat': {
      const home = recordOf(matches.filter((m) => m.venue === 'home'));
      return { el: statEl(`${home.winPct}%`), note: 'home win rate' };
    }
    case 'playingStyleCat': {
      const poss = Math.round(toNum(teamStats.average_possession));
      return {
        el: <div className="catcard-minibar"><i style={{ width: `${Math.max(2, poss)}%` }} /></div>,
        note: `${poss}% avg possession`,
      };
    }
    case 'playersCat': {
      const sc = topScorer(players);
      const total = players.reduce((s, p) => s + (p.goals ?? 0), 0);
      return {
        el: sc ? <Pill tone="gold">⚽ {playerDisplayName(sc.name)} {sc.goals}</Pill> : statEl(total),
        note: `${total} scored total`,
      };
    }
    case 'playersFormCat': {
      const form = formOf(matches, 5);
      return { el: <FormDots form={form} size={TINY} />, note: 'recent form' };
    }
    case 'leagueAnalysisCat': {
      // Cumulative points trend across the season — always derivable.
      let acc = 0;
      const data = [...matches]
        .sort((a, b) => {
          const da = a.match_date ?? '', db = b.match_date ?? '';
          if (!da && !db) return 0;
          if (!da) return 1;
          if (!db) return -1;
          return da.localeCompare(db);
        })
        .map((m) => (acc += m.goals_for > m.goals_against ? 3 : m.goals_for === m.goals_against ? 1 : 0));
      return { el: <Spark data={data.length ? data : [0]} height={30} />, note: 'points trend' };
    }
    case 'streaksCat': {
      const run = longestWinStreak(matches);
      return { el: <Pill tone="w">{run} win run</Pill>, note: 'longest win streak' };
    }
    case 'projectionsCat': {
      const rec = recordOf(matches);
      return { el: statEl(rec.pts), note: `${rec.ppg.toFixed(2)} ppg pace` };
    }
    case 'lineupCat': {
      const top = [...players].sort((a, b) => (b.matches_played ?? 0) - (a.matches_played ?? 0))[0];
      return {
        el: top && (top.matches_played ?? 0) > 0 ? <Pill tone="accent">{playerDisplayName(top.name)} {top.matches_played}</Pill> : statEl(players.length),
        note: 'most appearances',
      };
    }
    case 'rivalsCat': {
      const opps = new Set(matches.map((m) => m.opponent)).size;
      return { el: statEl(opps), note: 'opponents faced' };
    }
    case 'stadiumsCat': {
      const grounds = new Set(matches.map((m) => m.opponent + (m.venue === 'home' ? '·H' : '·A'))).size;
      return { el: statEl(grounds), note: 'grounds visited' };
    }
    default:
      return { el: null, note: '' };
  }
}

/* ─── Section block — title + meta + body, always open ────────────────── */

/* ─── Ported V10 analytic sections (were built in V9 by mistake) ──────── */

type RichPlayerStat = {
  name: string;
  goals?: number;
  assists?: number;
  rating?: number;
  yellow_cards?: number;
  red_cards?: number;
};
type RichMatch = {
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  opponent?: string;
  goals_for: number;
  goals_against: number;
  competition: string;
  possession?: number;
  opponent_formation?: string | null;
  player_stats?: RichPlayerStat[];
};

/** Most appearances any single player has across these matches — gates the
 *  power-rankings card (needs a player with ≥2 apps). */
function maxApps(matches: RichMatch[]): number {
  const c = new Map<string, number>();
  for (const m of matches) for (const p of m.player_stats ?? []) c.set(p.name, (c.get(p.name) ?? 0) + 1);
  return c.size ? Math.max(...c.values()) : 0;
}

/** Most rated appearances any single player has — gates rating-consistency
 *  (needs a player with ≥4 rated games). */
function maxRatedApps(matches: RichMatch[]): number {
  const c = new Map<string, number>();
  for (const m of matches) for (const p of m.player_stats ?? []) if ((p.rating ?? 0) > 0) c.set(p.name, (c.get(p.name) ?? 0) + 1);
  return c.size ? Math.max(...c.values()) : 0;
}

function RatingsHistogramSection({ matches }: { matches: RichMatch[] }) {
  const ratings: number[] = [];
  matches.forEach((m) =>
    (m.player_stats ?? []).forEach((p) => {
      if ((p.rating ?? 0) > 0) ratings.push(p.rating as number);
    })
  );
  if (ratings.length === 0) return null;
  const buckets = [
    { label: '<6', min: -Infinity, max: 6 },
    { label: '6.0', min: 6, max: 6.5 },
    { label: '6.5', min: 6.5, max: 7 },
    { label: '7.0', min: 7, max: 7.5 },
    { label: '7.5', min: 7.5, max: 8 },
    { label: '8.0', min: 8, max: 8.5 },
    { label: '8.5+', min: 8.5, max: Infinity },
  ];
  const counts = buckets.map((b) => ratings.filter((r) => r >= b.min && r < b.max).length);
  const avg = ratings.reduce((s, r) => s + r, 0) / ratings.length;
  const pct7 = Math.round((ratings.filter((r) => r >= 7).length / ratings.length) * 100);
  return (
    <SectionCard title="Ratings distribution" meta={`avg ${avg.toFixed(2)}`} span>
      <Histogram values={counts} labels={buckets.map((b) => b.label)} highlight={counts.indexOf(Math.max(...counts))} height={80} />
      <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 8, fontWeight: 600 }}>
        {pct7}% of ratings were 7.0+ across {ratings.length} performances
      </div>
    </SectionCard>
  );
}

function HotPlayersSection({ matches }: { matches: RichMatch[] }) {
  const openPlayer = useOpenPlayer();
  const last5 = [...matches]
    .sort((a, b) => new Date(b.match_date ?? '1900-01-01').getTime() - new Date(a.match_date ?? '1900-01-01').getTime())
    .slice(0, 5);
  const map: Record<string, { name: string; ratings: number[]; goals: number; assists: number; contrib: number }> = {};
  last5.forEach((m) =>
    (m.player_stats ?? []).forEach((p) => {
      if (!map[p.name]) map[p.name] = { name: p.name, ratings: [], goals: 0, assists: 0, contrib: 0 };
      const e = map[p.name];
      if ((p.rating ?? 0) > 0) e.ratings.push(p.rating as number);
      e.goals += p.goals ?? 0;
      e.assists += p.assists ?? 0;
      if ((p.goals ?? 0) > 0 || (p.assists ?? 0) > 0) e.contrib++;
    })
  );
  const rows = Object.values(map)
    .map((p) => {
      const avg = p.ratings.length ? p.ratings.reduce((s, r) => s + r, 0) / p.ratings.length : 0;
      return { ...p, avg, heat: avg * 10 + p.goals * 5 + p.assists * 3 };
    })
    .filter((p) => p.avg >= 7 || p.contrib >= 3)
    .sort((a, b) => b.heat - a.heat)
    .slice(0, 5);
  if (rows.length === 0) return null;
  const max = rows[0].heat || 1;
  return (
    <SectionCard title="Hot players" meta="last 5">
      <div className="rank">
        {rows.map((p, i) => {
          const tap = openPlayer ? () => openPlayer(p.name) : undefined;
          const Tag: any = tap ? 'button' : 'div';
          return (
          <Tag className={'rank-row' + (tap ? ' rank-tap fmx-press' : '')} key={p.name} type={tap ? 'button' : undefined} onClick={tap}>
            <span className="rank-rk">{i + 1}</span>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{playerDisplayName(p.name)}</span>
                <b className="fmx-num" style={{ color: 'var(--pos)' }}>{p.avg.toFixed(1)}</b>
              </div>
              <div className="rank-bar">
                <i style={{ width: `${(p.heat / max) * 100}%`, background: 'linear-gradient(90deg,var(--gold),var(--pos))', ['--bi' as never]: i }} />
              </div>
              <div className="rank-sub">{p.goals}G · {p.assists}A</div>
            </div>
          </Tag>
          );
        })}
      </div>
    </SectionCard>
  );
}

function PowerRankingsSection({ matches }: { matches: RichMatch[] }) {
  const ordered = [...matches].sort(
    (a, b) => new Date(a.match_date ?? '9999-12-31').getTime() - new Date(b.match_date ?? '9999-12-31').getTime()
  );
  const map: Record<string, { name: string; stats: { g: number; a: number; r: number }[] }> = {};
  ordered.forEach((m) =>
    (m.player_stats ?? []).forEach((p) => {
      if (!map[p.name]) map[p.name] = { name: p.name, stats: [] };
      map[p.name].stats.push({ g: p.goals ?? 0, a: p.assists ?? 0, r: p.rating ?? 0 });
    })
  );
  const rows = Object.values(map)
    .filter((p) => p.stats.length >= 2)
    .map((p) => {
      const rated = p.stats.filter((s) => s.r > 0);
      const seasonAvg = rated.length ? rated.reduce((s, x) => s + x.r, 0) / rated.length : 0;
      const recent = p.stats.slice(-5);
      const recentRated = recent.filter((s) => s.r > 0);
      const recentAvg = recentRated.length ? recentRated.reduce((s, x) => s + x.r, 0) / recentRated.length : 0;
      const rg = recent.reduce((s, x) => s + x.g, 0);
      const ra = recent.reduce((s, x) => s + x.a, 0);
      const power =
        recentAvg * 10 + (recent.length ? rg / recent.length : 0) * 15 + (recent.length ? ra / recent.length : 0) * 10;
      const diff = recentAvg - seasonAvg;
      const trend = diff > 0.3 ? 'up' : diff < -0.3 ? 'down' : 'flat';
      return { name: p.name, power, recentAvg, seasonAvg, rg, ra, trend };
    })
    .sort((a, b) => b.power - a.power)
    .slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Power rankings" meta="form vs season">
      <div className="rank">
        {rows.map((p, i) => {
          const delta = p.recentAvg - p.seasonAvg;
          return (
            <div className="rank-row" key={p.name} data-player-open={p.name} style={{ alignItems: 'center' }}>
              <span className="rank-rk">{i + 1}</span>
              <div className="rank-mid">
                <div className="rank-top">
                  <span className="rank-name">{playerDisplayName(p.name)}</span>
                  <span style={{ display: 'flex', gap: 7, alignItems: 'baseline' }}>
                    <b className="fmx-num">{p.recentAvg.toFixed(2)}</b>
                    <span className="fmx-num" style={{ fontSize: 10.5, color: delta >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                      {delta >= 0 ? '▲' : '▼'}{Math.abs(delta).toFixed(2)}
                    </span>
                  </span>
                </div>
                <div className="rank-sub">{p.rg}G · {p.ra}A in last 5</div>
              </div>
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}

function CmpRow({ k, va, vb }: { k: string; va: number; vb: number }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, padding: '7px 0' }}>
      <b className="fmx-num" style={{ textAlign: 'right', fontSize: 15, color: va >= vb ? 'var(--accent-strong, var(--accent))' : 'var(--ink-3)' }}>{va}</b>
      <span style={{ fontSize: 9, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '.06em', textAlign: 'center', minWidth: 48 }}>{k}</span>
      <b className="fmx-num" style={{ fontSize: 15, color: vb >= va ? 'var(--accent-strong, var(--accent))' : 'var(--ink-3)' }}>{vb}</b>
    </div>
  );
}

function ComparePlayersSection({ players }: { players: PlayerForPosition[] }) {
  const sorted = React.useMemo(() => [...players].sort((a, b) => a.name.localeCompare(b.name)), [players]);
  const namesKey = React.useMemo(() => sorted.map(p => p.name).join('\0'), [sorted]);
  const [a, setA] = React.useState(sorted[0]?.name ?? '');
  const [b, setB] = React.useState(sorted[1]?.name ?? sorted[0]?.name ?? '');
  React.useEffect(() => {
    setA(prev => sorted.some(p => p.name === prev) ? prev : (sorted[0]?.name ?? ''));
    setB(prev => sorted.some(p => p.name === prev) ? prev : (sorted[1]?.name ?? sorted[0]?.name ?? ''));
  }, [namesKey, sorted]);
  const pa = players.find((p) => p.name === a) ?? sorted[0];
  const pb = players.find((p) => p.name === b) ?? sorted[1] ?? sorted[0];
  const selStyle = 'h-9 text-xs px-2.5 rounded-lg bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]';
  return (
    <SectionCard title="Compare players" meta="head to head" span>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 }}>
        {[[a, setA] as const, [b, setB] as const].map(([val, set], i) => (
          <React.Fragment key={i}>
            <Select
              value={val}
              onChange={set}
              className={`${selStyle} w-full`}
              options={sorted.map((p) => ({ value: p.name, label: p.name }))}
            />
          </React.Fragment>
        ))}
      </div>
      {pa && pb && (
        <>
          <CmpRow k="Goals" va={pa.goals} vb={pb.goals} />
          <CmpRow k="Assists" va={pa.assists ?? 0} vb={pb.assists ?? 0} />
          <CmpRow k="Rating" va={+(pa.avg_rating ?? 0).toFixed(2)} vb={+(pb.avg_rating ?? 0).toFixed(2)} />
          <CmpRow k="Apps" va={pa.matches_played ?? 0} vb={pb.matches_played ?? 0} />
        </>
      )}
    </SectionCard>
  );
}

// Tactical DNA — the team's playing identity from MEASURED signals only.
// Possession + press (from OPPDA) + finishing (shot conversion). Untracked
// dimensions like width / directness are deliberately omitted rather than
// faked, so every bar reflects data the user actually recorded.
// Press intensity from FM's OPPDA scale (~10 elite … ~40 deep block), shared by
// the bar and its per-match drill so they always agree.
function pressFromOppda(oppda: number): number | null {
  return oppda > 0 ? Math.round(Math.max(5, Math.min(100, ((40 - oppda) / 30) * 100))) : null;
}
function TacticalDnaSection({ teamStats, matches }: { teamStats: StatisticsTeam; matches: MatchForRivals[] }) {
  const poss = toNum(teamStats.average_possession);
  const oppda = toNum(teamStats.oppda);
  const conv = toNum(teamStats.shot_conversion);
  const press = pressFromOppda(oppda) ?? 0;
  const drill = useMatchDrill(matches);
  const hasPoss = matches.some((m) => (m.possession ?? 0) > 0);
  const hasOppda = matches.some((m) => (m.oppda ?? 0) > 0);
  const hasConv = matches.some((m) => (m.total_shots ?? 0) > 0);
  const tags: string[] = [];
  if (poss > 0) tags.push(poss > 55 ? 'Dominant' : poss >= 45 ? 'Balanced' : 'Counter-attack');
  if (oppda > 0 && oppda <= 18) tags.push('High press');
  else if (oppda > 26) tags.push('Low block');
  if (conv >= 15) tags.push('Clinical');
  const bars: Array<{ label: string; pct: number; value: React.ReactNode; color?: string; onClick?: () => void }> = [];
  if (poss > 0) bars.push({
    label: 'Poss', pct: poss, value: `${poss}%`, color: 'var(--accent-strong, var(--accent))',
    onClick: hasPoss ? () => drill({ title: 'Possession', get: (m) => m.possession, display: (v) => `${v}%` }) : undefined,
  });
  if (press > 0) bars.push({
    label: 'Press', pct: press, value: `${press}%`, color: 'var(--accent-strong, var(--accent))',
    onClick: hasOppda ? () => drill({ title: 'Press intensity', get: (m) => pressFromOppda(m.oppda ?? 0), display: (v) => `${v}%` }) : undefined,
  });
  if (conv > 0) bars.push({
    label: 'Finish', pct: Math.min(100, conv * 5), value: `${conv}%`, color: 'var(--gold)',
    onClick: hasConv ? () => drill({ title: 'Shot conversion', get: (m) => ((m.total_shots ?? 0) > 0 ? (m.goals_for / (m.total_shots as number)) * 100 : null), display: (v) => `${v.toFixed(0)}%` }) : undefined,
  });
  if (bars.length === 0) return null;
  return (
    <SectionCard title="Tactical DNA" meta="playing identity">
      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 11 }}>
          {tags.map((t, i) => (
            <React.Fragment key={t}>
              <Pill tone={(['accent', 'sky', 'gold', 'pos'] as const)[i % 4]}>{t}</Pill>
            </React.Fragment>
          ))}
        </div>
      )}
      <HBars rows={bars} />
    </SectionCard>
  );
}

function countOpponents(matches: MatchForRivals[]): number {
  const seen = new Set<string>();
  for (const m of matches) seen.add(m.opponent);
  return seen.size;
}

/* ─── Headline ────────────────────────────────────────────────────────── */

/** Coerce the string-typed team stats ("53", "1.85", "14.2") to numbers for
 *  the Playing-Style maths. Empty / non-numeric values fall back to 0. */
function toNum(v: string | number | null | undefined): number {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

/* ─── Goal timing histogram ───────────────────────────────────────────── */

function GoalTimingChart({ timing }: { timing: GoalTimingBuckets }) {
  const values = BUCKET_ORDER.map((b) => timing[b] ?? 0);
  const labels = BUCKET_ORDER.map((b) => b);
  const total = values.reduce((s, v) => s + v, 0);
  const peak = values.indexOf(Math.max(...values));
  // First/second-half splits: 0-15 … 45+ vs 45-60 … 90+.
  const firstHalf = values[0] + values[1] + values[2] + values[3];
  const secondHalf = values[4] + values[5] + values[6] + values[7];
  return (
    <SectionCard title="Goal timing" meta={`${total} goals`} span>
      <Histogram values={values} labels={labels} highlight={peak} />
      <div style={{ display: 'flex', marginTop: 9 }}>
        <div style={{ flex: 1, textAlign: 'center', borderRight: '1px solid var(--line-soft)' }}>
          <div style={{ fontSize: 9, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em' }}>1st half</div>
          <div className="fmx-num" style={{ fontWeight: 800, fontSize: 15 }}>{firstHalf}</div>
        </div>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div style={{ fontSize: 9, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em' }}>2nd half</div>
          <div className="fmx-num" style={{ fontWeight: 800, fontSize: 15, color: 'var(--pos)' }}>{secondHalf}</div>
        </div>
      </div>
    </SectionCard>
  );
}

/* ─── Attack panel ────────────────────────────────────────────────────── */

function AttackPanel({ teamStats, matches }: { teamStats: StatisticsTeam; matches: MatchForRivals[] }) {
  const mp = teamStats.matches_played || 1;
  const poss = toNum(teamStats.average_possession);
  const xg = toNum(teamStats.xg);
  const conv = toNum(teamStats.shot_conversion);
  const shotsPg = teamStats.total_shots / mp;
  const perGame = teamStats.goals_for / mp;
  const vsXg = teamStats.goals_for - xg * mp; // finishing vs expected
  const drill = useMatchDrill(matches);

  // Which match-level series have recorded data (only those become tappable).
  // Every match carries the build-up columns, so a stat is tappable whenever
  // its season figure exists; the per-match getter returns each match's value.
  const hasMatches = matches.length > 0;
  const hasXg = matches.some((m) => m.xg != null);
  const hasShots = matches.some((m) => m.total_shots != null);
  const hasConv = matches.some((m) => (m.total_shots ?? 0) > 0);
  const hasPass = matches.some((m) => (m.pass_accuracy ?? 0) > 0);
  const hasOnTarget = matches.some((m) => (m.total_shots ?? 0) > 0 && m.shots_on_target != null);
  const hasCross = matches.some((m) => (m.crosses_total ?? 0) > 0);

  // Extra build-up metrics, only the ones that were actually recorded. Per-game
  // averages carry a "/m" suffix so they read distinctly from the season totals
  // (Scored, Pens) and the accuracy percentages. Each opens its per-match
  // breakdown — the data lives on every match row.
  const extras: TileItem[] = [];
  const push = (v: string | number | null | undefined, label: string, suffix = '', onClick?: () => void) => {
    if (v == null || v === '' || toNum(v) === 0) return;
    extras.push({ value: `${v}${suffix}`, label, onClick });
  };
  push(teamStats.shots_on_target_pct, 'On-target', '%', hasOnTarget
    ? () => drill({ title: 'Shots on target', get: (m) => ((m.total_shots ?? 0) > 0 && m.shots_on_target != null ? (m.shots_on_target / (m.total_shots as number)) * 100 : null), display: (v) => `${v.toFixed(0)}%` })
    : undefined);
  push(teamStats.avg_pass_accuracy, 'Pass', '%', hasPass
    ? () => drill({ title: 'Pass accuracy', get: (m) => ((m.pass_accuracy ?? 0) > 0 ? m.pass_accuracy : null), display: (v) => `${v.toFixed(1)}%` })
    : undefined);
  push(teamStats.avg_clear_cut_chances, 'CCC/m', '', hasMatches
    ? () => drill({ title: 'Clear-cut chances', get: (m) => m.clear_cut_chances ?? 0, display: (v) => `${v}` })
    : undefined);
  push(teamStats.avg_final_third_passes, 'Final ⅓/m', '', hasMatches
    ? () => drill({ title: 'Final-third passes', get: (m) => m.final_third_passes ?? 0, display: (v) => `${v}` })
    : undefined);
  push(teamStats.crossing_accuracy, 'Cross', '%', hasCross
    ? () => drill({ title: 'Crossing accuracy', get: (m) => ((m.crosses_total ?? 0) > 0 ? ((m.crosses_completed ?? 0) / (m.crosses_total as number)) * 100 : null), display: (v) => `${v.toFixed(0)}%` })
    : undefined);
  push(teamStats.avg_corners, 'Corners/m', '', hasMatches
    ? () => drill({ title: 'Corners', get: (m) => m.corners ?? 0, display: (v) => `${v}` })
    : undefined);
  push(teamStats.avg_woodwork, 'Woodwork/m', '', hasMatches
    ? () => drill({ title: 'Woodwork hit', get: (m) => m.woodwork ?? 0, display: (v) => `${v}` })
    : undefined);
  push(teamStats.avg_offsides, 'Offside/m', '', hasMatches
    ? () => drill({ title: 'Offsides', get: (m) => m.offsides ?? 0, display: (v) => `${v}` })
    : undefined);
  if (teamStats.penalties_scored > 0) extras.push({ value: teamStats.penalties_scored, label: 'Pens' });
  return (
    <SectionCard title="Attack & build-up" span>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 12 }}>
        <Ring pct={poss} big={`${Math.round(poss)}%`} sub="POSS" size={66} />
        <div style={{ flex: 1 }}>
          <HBars
            rows={[
              {
                label: 'xG/m', pct: Math.min(100, (xg / 3) * 100), value: xg.toFixed(2), color: 'var(--accent-strong, var(--accent))',
                onClick: hasXg ? () => drill({ title: 'xG', get: (m) => m.xg, display: (v) => v.toFixed(2) }) : undefined,
              },
              {
                label: 'Shots', pct: Math.min(100, (shotsPg / 20) * 100), value: shotsPg.toFixed(1), color: 'var(--accent-strong, var(--accent))',
                onClick: hasShots ? () => drill({ title: 'Shots', get: (m) => m.total_shots, display: (v) => `${v}` }) : undefined,
              },
              {
                label: 'Conv', pct: Math.min(100, conv), value: `${conv}%`, color: 'var(--gold)',
                onClick: hasConv
                  ? () => drill({ title: 'Shot conversion', get: (m) => ((m.total_shots ?? 0) > 0 ? (m.goals_for / (m.total_shots as number)) * 100 : null), display: (v) => `${v.toFixed(0)}%` })
                  : undefined,
              },
            ]}
          />
        </div>
      </div>
      <Tiles
        cols={3}
        tiles={[
          {
            value: teamStats.goals_for, label: 'Scored',
            onClick: hasMatches ? () => drill({ title: 'Goals scored', get: (m) => m.goals_for, display: (v) => `${v}` }) : undefined,
          },
          {
            value: perGame.toFixed(2), label: 'Per game', tone: 'pos',
            onClick: hasMatches ? () => drill({ title: 'Goals scored', get: (m) => m.goals_for, display: (v) => `${v}` }) : undefined,
          },
          {
            value: `${vsXg >= 0 ? '+' : ''}${vsXg.toFixed(1)}`, label: 'vs xG', tone: vsXg >= 0 ? 'pos' : 'neg',
            onClick: hasXg
              ? () => drill({
                  title: 'Goals vs xG',
                  get: (m) => (m.xg != null ? m.goals_for - (m.xg as number) : null),
                  display: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`,
                  tone: (v) => (v >= 0 ? 'var(--pos)' : 'var(--neg)'),
                })
              : undefined,
          },
        ]}
      />
      {extras.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <Tiles cols={3} tiles={extras} />
        </div>
      )}
    </SectionCard>
  );
}

/* ─── Season match stats (both teams, from FM's reports) ─────────────── */

/** Per-game averages for us and our opponents over the matches whose report
 *  the in-game plugin read (matches.fm_team_stats) — the season version of
 *  the match sheet's "Match stats". Hidden until one such match exists. */
function SeasonMatchStatsSection({ matches, teamName }: { matches: MatchForRivals[]; teamName: string | null }) {
  const season = React.useMemo(() => seasonTeamStats(matches), [matches]);
  if (!season) return null;
  const rows = comparisonRows(season);
  return (
    <SectionCard
      title="Match stats · us vs them"
      meta={`per game · ${season.matches} of ${matches.length} matches`}
      span
    >
      <TeamComparisonCard rows={rows} us={teamName ?? 'Us'} them="Opponents" themIsClub={false} />
      {season.matches < matches.length && (
        <p style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 8 }}>
          Only matches the in-game plugin sent a report for. Older ones join when you open their report in FM and press the dump key.
        </p>
      )}
    </SectionCard>
  );
}

/* ─── Defence / discipline panel ──────────────────────────────────────── */

function DefencePanel({ teamStats, matches }: { teamStats: StatisticsTeam; matches: MatchForRivals[] }) {
  const mp = teamStats.matches_played || 1;
  const cs = matches.filter((m) => m.goals_against === 0).length;
  const gaPg = teamStats.goals_against / mp;
  const goalDiff = teamStats.goals_for - teamStats.goals_against;
  const drill = useMatchDrill(matches);
  const hasMatches = matches.length > 0;
  const concededDrill = hasMatches
    ? () => drill({ title: 'Goals conceded', get: (m) => m.goals_against, display: (v) => `${v}`, higherIsBetter: false, tone: (v) => (v === 0 ? 'var(--pos)' : undefined) })
    : undefined;

  const extras: TileItem[] = [
    {
      value: `${goalDiff >= 0 ? '+' : ''}${goalDiff}`, label: 'GD', tone: goalDiff >= 0 ? 'pos' : 'neg',
      onClick: hasMatches
        ? () => drill({
            title: 'Goal difference',
            get: (m) => m.goals_for - m.goals_against,
            display: (v) => `${v >= 0 ? '+' : ''}${v}`,
            tone: (v) => (v > 0 ? 'var(--pos)' : v < 0 ? 'var(--neg)' : undefined),
          })
        : undefined,
    },
  ];
  if (toNum(teamStats.avg_fouls) > 0) extras.push({ value: teamStats.avg_fouls, label: 'Fouls/m' });
  extras.push({ value: teamStats.total_yellow_cards, label: 'Yellow' });
  if (teamStats.total_red_cards > 0) extras.push({ value: teamStats.total_red_cards, label: 'Red', tone: 'neg' });
  return (
    <SectionCard title="Defence & discipline">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <BigStat value={cs} caption="clean sheets" tone="pos" />
        <div style={{ flex: 1 }}>
          <Tiles
            cols={3}
            tiles={[
              { value: teamStats.goals_against, label: 'Conceded', onClick: concededDrill },
              { value: gaPg.toFixed(2), label: 'GA/game', onClick: concededDrill },
              { value: teamStats.oppda, label: 'OPPDA' },
            ]}
          />
        </div>
      </div>
      <div style={{ marginTop: 8 }}>
        <Tiles cols={extras.length} tiles={extras} />
      </div>
    </SectionCard>
  );
}

/* ─── Stadiums ────────────────────────────────────────────────────────── */

function StadiumsSection({
  stadiums,
  fortress,
  mostGoalsStadium,
  mostCSStadium,
}: {
  stadiums: StadiumRow[];
  fortress: StadiumHighlight | null;
  mostGoalsStadium: StadiumRow | null;
  mostCSStadium: StadiumRow | null;
}) {
  const [sort, setSort] = React.useState<'matches' | 'winRate' | 'goalsFor'>('matches');
  const [showAll, setShowAll] = React.useState(false);
  const openStadiumList = useOpenStadiumList();

  // Default: only stadiums visited ≥ 2 times (drops one-off cup ties).
  // The "Show all" toggle brings the long tail back. Skipped automatically
  // when the user has so few stadiums that filtering would empty the list.
  const filtered = React.useMemo(
    () => (showAll ? stadiums : stadiums.filter((s) => s.matches >= 2)),
    [stadiums, showAll]
  );
  const effective = filtered.length > 0 ? filtered : stadiums;
  const hiddenCount = stadiums.length - effective.length;

  const sorted = React.useMemo(() => {
    return [...effective].sort((a, b) => {
      switch (sort) {
        case 'winRate':
          return b.winRate - a.winRate || b.matches - a.matches;
        case 'goalsFor':
          return b.goalsFor - a.goalsFor || b.matches - a.matches;
        default:
          return b.matches - a.matches || b.winRate - a.winRate;
      }
    });
  }, [effective, sort]);

  return (
    <>
      {/* Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mb-3">
        {fortress && (
          <HighlightCard
            label="Fortress"
            icon="🏰"
            stadium={fortress.stadium}
            value={`${fortress.winRate}%`}
            sub={`${fortress.wins}-${fortress.draws}-${fortress.losses} in ${fortress.matches}`}
            tone="team"
          />
        )}
        {mostGoalsStadium && (
          <HighlightCard
            label="Most goals scored"
            icon="⚽"
            stadium={mostGoalsStadium.stadium}
            value={mostGoalsStadium.goalsFor}
            sub={`across ${mostGoalsStadium.matches} matches`}
          />
        )}
        {mostCSStadium && (
          <HighlightCard
            label="Most clean sheets"
            icon="🧤"
            stadium={mostCSStadium.stadium}
            value={mostCSStadium.cleanSheets}
            sub={`across ${mostCSStadium.matches} matches`}
          />
        )}
      </div>

      {/* Sort + show-all toggle */}
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[color:var(--ink-3)] mb-2 flex-wrap">
        <span>Sort by</span>
        <StadiumSortTab label="Matches" value="matches" active={sort} onChange={setSort} />
        <StadiumSortTab label="Win %" value="winRate" active={sort} onChange={setSort} />
        <StadiumSortTab label="Goals" value="goalsFor" active={sort} onChange={setSort} />
        {openStadiumList && (
          <button
            type="button"
            onClick={openStadiumList}
            className="ml-auto team-text hover:opacity-80 normal-case tracking-normal text-[10px]"
          >
            Browse grounds →
          </button>
        )}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="ml-auto text-[color:var(--ink-2)] hover:text-[color:var(--ink)] normal-case tracking-normal text-[10px]"
          >
            Show all (+{hiddenCount})
          </button>
        )}
        {showAll && stadiums.some((s) => s.matches < 2) && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="ml-auto text-[color:var(--ink-2)] hover:text-[color:var(--ink)] normal-case tracking-normal text-[10px]"
          >
            Hide one-off
          </button>
        )}
      </div>

      {/* Stadium rows */}
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[#1f2030]">
          <span>Stadium</span>
          <span className="text-right">Apps</span>
          <span className="text-right">W-D-L</span>
          <span className="text-right">Goals</span>
          <span className="text-right">Win %</span>
        </div>
        <ul className="divide-y divide-[#1f2030]">
          {sorted.map((s) => (
            <StadiumRowItem key={s.stadium} stadium={s} isFortress={s.stadium === fortress?.stadium} />
          ))}
        </ul>
      </KpiTile>
    </>
  );
}

function HighlightCard({
  label,
  icon,
  stadium,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  icon: string;
  stadium: string;
  value: React.ReactNode;
  sub?: string;
  tone?: 'default' | 'team';
}) {
  return (
    <KpiTile className={tone === 'team' ? 'team-bg-soft team-border' : ''}>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-lg">{icon}</span>
        <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{label}</p>
      </div>
      <p className="text-sm font-semibold text-[color:var(--ink)] truncate" data-stadium-open={stadium}>{stadium}</p>
      <p
        className={
          'text-xl font-bold tabular-nums mt-1 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
      {sub && <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5">{sub}</p>}
    </KpiTile>
  );
}

function StadiumSortTab({
  label,
  value,
  active,
  onChange,
}: {
  label: string;
  value: 'matches' | 'winRate' | 'goalsFor';
  active: 'matches' | 'winRate' | 'goalsFor';
  onChange: (k: 'matches' | 'winRate' | 'goalsFor') => void;
}) {
  const isActive = value === active;
  return (
    <button
      type="button"
      onClick={() => onChange(value)}
      className={isActive ? 'team-text font-semibold' : 'text-[color:var(--ink-2)] hover:text-[color:var(--ink)]'}
    >
      {label}
    </button>
  );
}

function StadiumRowItem({
  stadium,
  isFortress,
}: {
  stadium: StadiumRow;
  isFortress: boolean;
  key?: React.Key;
}) {
  const wdl = `${stadium.wins}-${stadium.draws}-${stadium.losses}`;
  const goals = `${stadium.goalsFor}–${stadium.goalsAgainst}`;
  const winColor =
    stadium.winRate >= 60
      ? 'team-text'
      : stadium.winRate >= 40
        ? 'text-[color:var(--ink)]'
        : 'text-[color:var(--neg)]';

  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02]">
      {/* Stadium name — taps through to StadiumDetailSheet via the delegator. */}
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] truncate" data-stadium-open={stadium.stadium}>
          {isFortress && <span className="mr-1">🏰</span>}
          {stadium.stadium}
        </p>
        <p className="text-[10px] text-[color:var(--ink-3)] md:hidden">
          {stadium.matches} apps · {wdl} · {goals}
        </p>
      </div>

      {/* Mobile win% */}
      <span className={`md:hidden text-sm font-bold tabular-nums ${winColor}`}>
        {stadium.winRate}%
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink)]">
        {stadium.matches}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink-2)] font-mono">
        {wdl}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink-2)]">
        {goals}
      </span>
      <span className={`hidden md:block text-right text-sm font-bold tabular-nums ${winColor}`}>
        {stadium.winRate}%
      </span>
    </li>
  );
}

/* ─── Rivals / head-to-head ───────────────────────────────────────────── */

type RivalRow = {
  opponent: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  winRate: number;
  competitions: Set<string>;
  biggestWin: { gf: number; ga: number; date: string | null } | null;
  worstLoss: { gf: number; ga: number; date: string | null } | null;
};

type RivalsFilter = 'matches' | 'wins' | 'losses' | 'goals' | 'winRate';

function RivalsSection({ matches }: { matches: MatchForRivals[] }) {
  const [sort, setSort] = React.useState<RivalsFilter>('matches');
  const [showAll, setShowAll] = React.useState(false);
  const rows = React.useMemo(() => aggregateRivals(matches), [matches]);
  const { open } = useStatDrill();
  const openRival = React.useCallback(
    (opponent: string) => {
      const vs = matches.filter((m) => m.opponent === opponent);
      const drillRows = buildDrillRows(vs, {
        get: (m) => m.goals_for - m.goals_against,
        label: (m) => m.competition || '—',
        sub: (m) => (m.match_date ? new Date(m.match_date).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: '2-digit' }) : (m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away')),
        key: (m, i) => `${m.match_date ?? i}-${i}`,
        display: (_v, m) => `${m.goals_for}–${m.goals_against}`,
        tone: (v) => (v > 0 ? 'var(--pos)' : v < 0 ? 'var(--neg)' : 'var(--ink-2)'),
        higherIsBetter: true,
      });
      open({ title: `vs ${opponent}`, note: `${vs.length} ${vs.length === 1 ? 'meeting' : 'meetings'}`, rows: drillRows });
    },
    [matches, open],
  );

  // Default: only opponents faced ≥ 2 times. The "Show all" toggle brings
  // one-off opponents back. Skipped automatically when filtering would
  // empty the list (very early in a save).
  const filtered = React.useMemo(
    () => (showAll ? rows : rows.filter((r) => r.matches >= 2)),
    [rows, showAll]
  );
  const effective = filtered.length > 0 ? filtered : rows;
  const hiddenCount = rows.length - effective.length;

  const sorted = React.useMemo(() => {
    return [...effective].sort((a, b) => {
      switch (sort) {
        case 'wins':
          return b.wins - a.wins || b.matches - a.matches;
        case 'losses':
          return b.losses - a.losses || b.matches - a.matches;
        case 'goals':
          return b.goalsFor - a.goalsFor || b.matches - a.matches;
        case 'winRate':
          // Tie-break by matches so a 100% record across 8 games beats a
          // 100% record from a single game.
          return b.winRate - a.winRate || b.matches - a.matches;
        default:
          return b.matches - a.matches || b.winRate - a.winRate;
      }
    });
  }, [effective, sort]);

  const toughest = React.useMemo(
    () => [...rows].filter((r) => r.matches >= 2).sort((a, b) => a.winRate - b.winRate)[0] ?? null,
    [rows]
  );
  const favourite = React.useMemo(
    () => [...rows].filter((r) => r.matches >= 2).sort((a, b) => b.winRate - a.winRate)[0] ?? null,
    [rows]
  );
  const biggestWin = React.useMemo(() => {
    let best: { row: RivalRow; gf: number; ga: number } | null = null;
    for (const r of rows) {
      if (!r.biggestWin) continue;
      const diff = r.biggestWin.gf - r.biggestWin.ga;
      if (!best || diff > best.gf - best.ga) {
        best = { row: r, gf: r.biggestWin.gf, ga: r.biggestWin.ga };
      }
    }
    return best;
  }, [rows]);

  return (
    <>
      {/* Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mb-3">
        {favourite && (
          <RivalHighlight
            label="Favourite opponent"
            icon="🍰"
            opponent={favourite.opponent}
            value={`${favourite.winRate}%`}
            sub={`${favourite.wins}-${favourite.draws}-${favourite.losses} in ${favourite.matches}`}
            tone="team"
          />
        )}
        {toughest && (
          <RivalHighlight
            label="Toughest opponent"
            icon="😤"
            opponent={toughest.opponent}
            value={`${toughest.winRate}%`}
            sub={`${toughest.wins}-${toughest.draws}-${toughest.losses} in ${toughest.matches}`}
            tone="rose"
          />
        )}
        {biggestWin && (
          <RivalHighlight
            label="Biggest win"
            icon="💥"
            opponent={biggestWin.row.opponent}
            value={`${biggestWin.gf}–${biggestWin.ga}`}
            sub={biggestWin.row.biggestWin?.date ?? undefined}
            tone="team"
          />
        )}
      </div>

      {/* Sort + show-all toggle */}
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[color:var(--ink-3)] mb-2 flex-wrap">
        <span>Sort by</span>
        <RivalSortTab label="Matches" value="matches" active={sort} onChange={setSort} />
        <RivalSortTab label="Wins" value="wins" active={sort} onChange={setSort} />
        <RivalSortTab label="Losses" value="losses" active={sort} onChange={setSort} />
        <RivalSortTab label="Goals" value="goals" active={sort} onChange={setSort} />
        <RivalSortTab label="Win %" value="winRate" active={sort} onChange={setSort} />
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="ml-auto text-[color:var(--ink-2)] hover:text-[color:var(--ink)] normal-case tracking-normal text-[10px]"
          >
            Show all (+{hiddenCount})
          </button>
        )}
        {showAll && rows.some((r) => r.matches < 2) && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="ml-auto text-[color:var(--ink-2)] hover:text-[color:var(--ink)] normal-case tracking-normal text-[10px]"
          >
            Hide one-off
          </button>
        )}
      </div>

      {/* Table */}
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[#1f2030]">
          <span>Opponent</span>
          <span className="text-right">Apps</span>
          <span className="text-right">W-D-L</span>
          <span className="text-right">Goals</span>
          <span className="text-right">Win %</span>
        </div>
        <ul className="divide-y divide-[#1f2030]">
          {sorted.map((r) => (
            <RivalRowItem key={r.opponent} row={r} onClick={() => openRival(r.opponent)} />
          ))}
        </ul>
      </KpiTile>
    </>
  );
}

function aggregateRivals(matches: MatchForRivals[]): RivalRow[] {
  const byOpp = new Map<string, RivalRow>();

  for (const m of matches) {
    const key = m.opponent;
    let row = byOpp.get(key);
    if (!row) {
      row = {
        opponent: key,
        matches: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        winRate: 0,
        competitions: new Set<string>(),
        biggestWin: null,
        worstLoss: null,
      };
      byOpp.set(key, row);
    }
    row.matches++;
    row.goalsFor += m.goals_for;
    row.goalsAgainst += m.goals_against;
    row.competitions.add(m.competition);

    if (m.goals_for > m.goals_against) {
      row.wins++;
      const diff = m.goals_for - m.goals_against;
      const prevDiff = row.biggestWin ? row.biggestWin.gf - row.biggestWin.ga : -Infinity;
      if (diff > prevDiff) {
        row.biggestWin = { gf: m.goals_for, ga: m.goals_against, date: m.match_date };
      }
    } else if (m.goals_for === m.goals_against) {
      row.draws++;
    } else {
      row.losses++;
      const diff = m.goals_against - m.goals_for;
      const prevDiff = row.worstLoss ? row.worstLoss.ga - row.worstLoss.gf : -Infinity;
      if (diff > prevDiff) {
        row.worstLoss = { gf: m.goals_for, ga: m.goals_against, date: m.match_date };
      }
    }
  }

  for (const r of byOpp.values()) {
    r.winRate = r.matches > 0 ? Math.round((r.wins / r.matches) * 100) : 0;
  }
  return Array.from(byOpp.values());
}

function RivalHighlight({
  label,
  icon,
  opponent,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  icon: string;
  opponent: string;
  value: React.ReactNode;
  sub?: string;
  tone?: 'default' | 'team' | 'rose';
}) {
  const valueClass =
    tone === 'team' ? 'team-text' : tone === 'rose' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]';
  return (
    <KpiTile>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-lg">{icon}</span>
        <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{label}</p>
      </div>
      <p className="text-sm font-semibold text-[color:var(--ink)] truncate">{opponent}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 ${valueClass}`}>{value}</p>
      {sub && <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 truncate">{sub}</p>}
    </KpiTile>
  );
}

function RivalSortTab({
  label,
  value,
  active,
  onChange,
}: {
  label: string;
  value: RivalsFilter;
  active: RivalsFilter;
  onChange: (k: RivalsFilter) => void;
}) {
  const isActive = value === active;
  return (
    <button
      type="button"
      onClick={() => onChange(value)}
      className={isActive ? 'team-text font-semibold' : 'text-[color:var(--ink-2)] hover:text-[color:var(--ink)]'}
    >
      {label}
    </button>
  );
}

function RivalRowItem({ row, onClick }: { row: RivalRow; onClick?: () => void; key?: React.Key }) {
  const wdl = `${row.wins}-${row.draws}-${row.losses}`;
  const goals = `${row.goalsFor}–${row.goalsAgainst}`;
  const winColor =
    row.winRate >= 60
      ? 'team-text'
      : row.winRate >= 40
        ? 'text-[color:var(--ink)]'
        : 'text-[color:var(--neg)]';

  return (
    <li
      className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02] cursor-pointer"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } }}
    >
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] truncate">{row.opponent}</p>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate md:hidden">
          {row.matches} apps · {wdl} · {goals}
        </p>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate hidden md:block">
          {Array.from(row.competitions).join(' · ')}
        </p>
      </div>

      {/* Mobile win% */}
      <span className={`md:hidden text-sm font-bold tabular-nums ${winColor}`}>
        {row.winRate}%
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink)]">
        {row.matches}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink-2)] font-mono">
        {wdl}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink-2)]">
        {goals}
      </span>
      <span className={`hidden md:block text-right text-sm font-bold tabular-nums ${winColor}`}>
        {row.winRate}%
      </span>
    </li>
  );
}

/* ─── Home vs Away (#21) ──────────────────────────────────────────────── */

function HomeAwaySection({ matches }: { matches: MatchForRivals[] }) {
  const homeM = matches.filter((m) => m.venue === 'home');
  const awayM = matches.filter((m) => m.venue === 'away');
  const home = recordOf(homeM);
  const away = recordOf(awayM);
  const drill = useResultDrill();
  const { legacy } = usePreferences();
  return (
    <SectionCard title="Home vs Away">
      <RecordSplit cols={[
        { label: 'Home', rec: home, onClick: !legacy && homeM.length ? () => drill('Home matches', homeM) : undefined },
        { label: 'Away', rec: away, onClick: !legacy && awayM.length ? () => drill('Away matches', awayM) : undefined },
      ]} />
    </SectionCard>
  );
}

/* ─── Performance by month (#22) ──────────────────────────────────────── */

function PerformanceByMonthSection({ matches }: { matches: MatchForRivals[] }) {
  const order = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  type MonthAgg = { key: string; label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number };
  const buckets = new Map<string, MonthAgg>();
  for (const m of matches) {
    if (!m.match_date) continue;
    const mm = /^(\d{4})-(\d{2})/.exec(m.match_date);
    if (!mm) continue;
    const year = mm[1];
    const monthIdx = Number(mm[2]) - 1;
    if (monthIdx < 0 || monthIdx > 11) continue;
    const key = `${year}-${mm[2]}`;
    const label = `${order[monthIdx]} ${year.slice(2)}`;
    const slot = buckets.get(key) ?? {
      key, label,
      played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0,
    };
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    slot.gf += m.goals_for;
    slot.ga += m.goals_against;
    buckets.set(key, slot);
  }
  const drill = useResultDrill();
  const { legacy } = usePreferences();
  const rows = Array.from(buckets.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((r) => ({ key: r.key, label: r.label, ppg: r.played > 0 ? (r.wins * 3 + r.draws) / r.played : 0 }));
  if (rows.length === 0) return null;
  return (
    <SectionCard
      title="By month"
      meta={`${rows.length} ${rows.length === 1 ? 'month' : 'months'}`}
      span
    >
      <HBars
        lw={48}
        rows={rows.map((r) => ({
          label: r.label,
          pct: (r.ppg / 3) * 100,
          value: r.ppg.toFixed(2),
          color: r.ppg >= 2 ? 'var(--pos)' : r.ppg >= 1 ? 'var(--accent-strong, var(--accent))' : 'var(--neg)',
          onClick: legacy ? undefined : () => drill(r.label, matches.filter((m) => (m.match_date ?? '').startsWith(r.key))),
        }))}
      />
    </SectionCard>
  );
}

function countMonths(matches: MatchForRivals[]): number {
  const set = new Set<string>();
  for (const m of matches) {
    if (!m.match_date) continue;
    const mm = /^(\d{4})-(\d{2})/.exec(m.match_date);
    if (mm) set.add(`${mm[1]}-${mm[2]}`);
  }
  return set.size;
}

/* ─── Per-competition record (new) ────────────────────────────────────── */

function PerCompetitionSection({ matches }: { matches: MatchForRivals[] }) {
  const map = new Map<string, { comp: string; p: number; w: number; d: number; l: number; gf: number; ga: number }>();
  for (const m of matches) {
    const comp = m.competition || 'Other';
    const s = map.get(comp) ?? { comp, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    s.p += 1;
    if (m.goals_for > m.goals_against) s.w += 1;
    else if (m.goals_for === m.goals_against) s.d += 1;
    else s.l += 1;
    s.gf += m.goals_for;
    s.ga += m.goals_against;
    map.set(comp, s);
  }
  const rows = Array.from(map.values())
    .map((r) => ({ ...r, winRate: r.p > 0 ? (r.w / r.p) * 100 : 0, gd: r.gf - r.ga }))
    .sort((a, b) => b.p - a.p || b.winRate - a.winRate);
  const drill = useResultDrill();
  const { legacy } = usePreferences();
  if (rows.length === 0) return null;
  return (
    <SectionCard title="By competition" meta={`${rows.length} comps`}>
      <div className="rank">
        {rows.map((r) => (
          <div
            className={'rank-row' + (legacy ? '' : ' fmx-press')}
            key={r.comp}
            style={{ alignItems: 'center', cursor: legacy ? undefined : 'pointer' }}
            role={legacy ? undefined : 'button'}
            tabIndex={legacy ? undefined : 0}
            onClick={legacy ? undefined : () => drill(r.comp, matches.filter((m) => (m.competition || 'Other') === r.comp))}
            onKeyDown={legacy ? undefined : (e) => { if (e.key === 'Enter') drill(r.comp, matches.filter((m) => (m.competition || 'Other') === r.comp)); }}
          >
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{r.comp}</span>
                <b className="fmx-num">{r.w}-{r.d}-{r.l}</b>
              </div>
              <div style={{ marginTop: 6 }}>
                <WDLBar w={r.w} d={r.d} l={r.l} height={6} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Winning-margin distribution (new) ───────────────────────────────── */

function WinningMarginSection({ matches }: { matches: MatchForRivals[] }) {
  const winMargins = [0, 0, 0]; // by 1 / by 2 / by 3+
  for (const m of matches) {
    const diff = m.goals_for - m.goals_against;
    if (diff <= 0) continue;
    winMargins[Math.min(diff, 3) - 1] += 1;
  }
  const totalWins = winMargins.reduce((a, b) => a + b, 0);
  const drill = useResultDrill();
  const { legacy } = usePreferences();
  const MARGIN = ['Won by 1', 'Won by 2', 'Won by 3+'];
  return (
    <SectionCard title="Winning margins" meta="how games are decided">
      <Histogram
        onBarClick={legacy ? undefined : (i) => drill(MARGIN[i], matches.filter((m) => {
          const d = m.goals_for - m.goals_against;
          return d > 0 && Math.min(d, 3) - 1 === i;
        }))}
        height={64}
        values={winMargins}
        labels={['by 1', 'by 2', 'by 3+']}
        highlight={winMargins.indexOf(Math.max(...winMargins))}
      />
      <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 9, fontWeight: 600 }}>
        {totalWins} {totalWins === 1 ? 'win' : 'wins'} · {winMargins[2]} by 3+ goals
      </div>
    </SectionCard>
  );
}

/* ─── Result rates: clean sheets / failed to score / BTTS (new) ───────── */

function ResultRatesSection({ matches }: { matches: MatchForRivals[] }) {
  const calc = (rows: MatchForRivals[]) => {
    const n = rows.length;
    if (n === 0) return { n: 0, cs: 0, fts: 0, btts: 0 };
    const cs = rows.filter((m) => m.goals_against === 0).length;
    const fts = rows.filter((m) => m.goals_for === 0).length;
    const btts = rows.filter((m) => m.goals_for > 0 && m.goals_against > 0).length;
    return { n, cs: (cs / n) * 100, fts: (fts / n) * 100, btts: (btts / n) * 100 };
  };
  const all = calc(matches);
  const drill = useResultDrill();
  const { legacy } = usePreferences();
  const tap = (title: string, pick: (m: MatchForRivals) => boolean) =>
    legacy ? undefined : () => drill(title, matches.filter(pick));
  return (
    <SectionCard title="Result rates" meta="clean sheets · BTTS">
      <HBars
        rows={[
          { label: 'CS', pct: all.cs, value: `${all.cs.toFixed(0)}%`, color: 'var(--pos)', onClick: tap('Clean sheets', (m) => m.goals_against === 0) },
          { label: 'FTS', pct: all.fts, value: `${all.fts.toFixed(0)}%`, color: 'var(--neg)', onClick: tap('Failed to score', (m) => m.goals_for === 0) },
          { label: 'BTTS', pct: all.btts, value: `${all.btts.toFixed(0)}%`, color: 'var(--accent-strong, var(--accent))', onClick: tap('Both teams scored', (m) => m.goals_for > 0 && m.goals_against > 0) },
        ]}
      />
    </SectionCard>
  );
}

/* ─── Goal source: open play / penalty / own goal (new) ───────────────── */

function GoalSourceSection({ matches }: { matches: PartnershipMatch[] }) {
  let pen = 0, og = 0, open = 0;
  for (const m of matches) {
    for (const g of m.goal_events ?? []) {
      if (g.is_own_goal) og += 1;
      else if (g.is_penalty) pen += 1;
      else open += 1;
    }
  }
  const total = pen + og + open;
  if (total === 0) return null;
  const rows = [
    { label: 'Open', value: open, color: 'var(--accent-strong, var(--accent))' },
    { label: 'Pen', value: pen, color: 'var(--gold)' },
    { label: 'OG', value: og, color: 'var(--sky)' },
  ].filter((s) => s.value > 0);
  return (
    <SectionCard title="Goal source" meta="open · penalty">
      <HBars
        rows={rows.map((s) => ({ label: s.label, pct: (s.value / total) * 100, value: s.value, color: s.color }))}
      />
    </SectionCard>
  );
}

/* ─── Multi-goal games: braces / hat-tricks (new) ─────────────────────── */

function MultiGoalGamesSection({ matches }: { matches: RichMatch[] }) {
  const map = new Map<string, { name: string; braces: number; hatTricks: number; best: number }>();
  for (const m of matches) {
    for (const p of m.player_stats ?? []) {
      const g = p.goals ?? 0;
      if (g >= 2) {
        const e = map.get(p.name) ?? { name: p.name, braces: 0, hatTricks: 0, best: 0 };
        if (g >= 3) e.hatTricks += 1;
        else e.braces += 1;
        e.best = Math.max(e.best, g);
        map.set(p.name, e);
      }
    }
  }
  const rows = [...map.values()]
    .sort((a, b) => b.hatTricks - a.hatTricks || (b.hatTricks + b.braces) - (a.hatTricks + a.braces) || b.best - a.best)
    .slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Multi-goal games" meta="braces & hats">
      <div className="rank">
        {rows.map((r, i) => (
          <div className="rank-row" key={r.name} data-player-open={r.name} style={{ alignItems: 'center' }}>
            <span className="rank-rk">{i + 1}</span>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{playerDisplayName(r.name)}</span>
                <span style={{ display: 'flex', gap: 4 }}>
                  {r.hatTricks > 0 && <Pill tone="gold">{r.hatTricks} hat</Pill>}
                  {r.braces > 0 && <Pill tone="accent">{r.braces} brace</Pill>}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Decisiveness: goal involvements per appearance (new) ────────────── */

function DecisivenessSection({ players }: { players: PlayerForPosition[] }) {
  const openPlayer = useOpenPlayer();
  const rows = players
    .map((p) => {
      const apps = p.matches_played ?? 0;
      const ga = (p.goals ?? 0) + (p.assists ?? 0);
      return { name: p.name, apps, ga, per: apps > 0 ? ga / apps : 0 };
    })
    .filter((p) => p.apps >= 3 && p.ga > 0)
    .sort((a, b) => b.per - a.per || b.ga - a.ga)
    .slice(0, 5);
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((p) => p.per));
  return (
    <SectionCard title="Decisiveness" meta="G+A / app">
      <RankBars
        max={+max.toFixed(2)}
        rows={rows.map((p) => ({
          name: p.name,
          value: +p.per.toFixed(2),
          sub: `${p.ga} in ${p.apps}`,
          onClick: openPlayer ? () => openPlayer(p.name) : undefined,
        }))}
      />
    </SectionCard>
  );
}

/* ─── Rating consistency: lowest volatility (new) ─────────────────────── */

function RatingConsistencySection({ matches }: { matches: RichMatch[] }) {
  const map = new Map<string, number[]>();
  for (const m of matches) {
    for (const p of m.player_stats ?? []) {
      if ((p.rating ?? 0) > 0) {
        const a = map.get(p.name) ?? [];
        a.push(p.rating as number);
        map.set(p.name, a);
      }
    }
  }
  const rows = [...map.entries()]
    .filter(([, r]) => r.length >= 4)
    .map(([name, r]) => {
      const avg = r.reduce((s, x) => s + x, 0) / r.length;
      const sd = Math.sqrt(r.reduce((s, x) => s + (x - avg) ** 2, 0) / r.length);
      return { name, avg, sd, floor: Math.min(...r), n: r.length };
    })
    .sort((a, b) => a.sd - b.sd || b.avg - a.avg)
    .slice(0, 10);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Rating consistency" meta="lowest volatility">
      <div className="rank">
        {rows.slice(0, 5).map((r, i) => (
          <div className="rank-row" key={r.name} data-player-open={r.name} style={{ alignItems: 'center' }}>
            <span className="rank-rk">{i + 1}</span>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{playerDisplayName(r.name)}</span>
                <b className="fmx-num">±{r.sd.toFixed(2)}</b>
              </div>
              <div className="rank-sub">{r.avg.toFixed(2)} avg · {r.n} apps</div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Penalty specialists (new) ───────────────────────────────────────── */

function PenaltySpecialistsSection({ matches }: { matches: PartnershipMatch[] }) {
  const openPlayer = useOpenPlayer();
  const map = new Map<string, number>();
  for (const m of matches) {
    for (const g of m.goal_events ?? []) {
      if (g.is_penalty && !g.is_own_goal && g.player_name) {
        map.set(g.player_name, (map.get(g.player_name) ?? 0) + 1);
      }
    }
  }
  const rows = [...map.entries()].map(([name, pens]) => ({ name, pens })).sort((a, b) => b.pens - a.pens).slice(0, 8);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Penalty specialists" meta="spot-kicks">
      <RankBars color="var(--gold)" rows={rows.map((r) => ({ name: r.name, value: r.pens, onClick: openPlayer ? () => openPlayer(r.name) : undefined }))} />
    </SectionCard>
  );
}

/* ─── Discipline table (new) ──────────────────────────────────────────── */

function DisciplineTableSection({ matches }: { matches: RichMatch[] }) {
  const map = new Map<string, { name: string; y: number; r: number; apps: number }>();
  for (const m of matches) {
    for (const p of m.player_stats ?? []) {
      const e = map.get(p.name) ?? { name: p.name, y: 0, r: 0, apps: 0 };
      e.apps += 1;
      e.y += p.yellow_cards ?? 0;
      e.r += p.red_cards ?? 0;
      map.set(p.name, e);
    }
  }
  const rows = [...map.values()]
    .map((p) => ({ ...p, cards: p.y + p.r, perGame: p.apps > 0 ? (p.y + p.r) / p.apps : 0 }))
    .filter((p) => p.cards > 0)
    .sort((a, b) => b.cards - a.cards || b.r - a.r)
    .slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Discipline" meta="cards" span>
      <div className="rank">
        {rows.map((p) => (
          <div className="rank-row" key={p.name} data-player-open={p.name} style={{ alignItems: 'center' }}>
            <Crest name={p.name} size={28} />
            <div className="rank-mid" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="rank-name">{playerDisplayName(p.name)}</span>
              <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                {p.y > 0 && <span style={{ background: 'var(--gold)', color: '#1a1300', fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 5 }}>{p.y}</span>}
                {p.r > 0 && <span style={{ background: 'var(--neg)', color: '#fff', fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 5 }}>{p.r}</span>}
                <span style={{ fontSize: 10.5, color: 'var(--ink-3)' }} className="fmx-num">{p.apps} apps</span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Academy / youth impact (new) ────────────────────────────────────── */

function YouthImpactSection({ players, refDate }: { players: PlayerForPosition[]; refDate: string | null }) {
  const ref = refDate ? new Date(refDate) : new Date();
  const ageOf = (bd?: string | null): number | null => {
    if (!bd) return null;
    const d = new Date(bd);
    if (isNaN(d.getTime())) return null;
    let a = ref.getFullYear() - d.getFullYear();
    const mo = ref.getMonth() - d.getMonth();
    if (mo < 0 || (mo === 0 && ref.getDate() < d.getDate())) a -= 1;
    return a;
  };
  // Academy graduates: players the youth department produced (is_youth / 'Youth'
  // transfer), regardless of current age.
  const academy = players
    .filter((p) => !!p.is_youth)
    .map((p) => ({
      name: p.name,
      age: ageOf(p.birth_date),
      goals: p.goals ?? 0,
      assists: p.assists ?? 0,
      apps: p.matches_played ?? 0,
      rating: p.avg_rating ?? null,
      ga: (p.goals ?? 0) + (p.assists ?? 0),
    }))
    .sort((a, b) => b.ga - a.ga || b.apps - a.apps);
  if (academy.length === 0) return null;
  return (
    <SectionCard title="Academy & youth" meta="graduates">
      <div className="rank">
        {academy.slice(0, 6).map((p) => (
          <div className="rank-row" key={p.name} data-player-open={p.name} style={{ alignItems: 'center' }}>
            <Crest name={p.name} size={30} />
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{playerDisplayName(p.name)}{p.age != null ? ` · ${p.age}` : ''}</span>
                <b className="fmx-num">{p.apps} apps</b>
              </div>
              <div className="rank-sub">
                {p.goals}G · {p.assists}A{p.rating != null ? ` · ${p.rating.toFixed(2)} avg` : ''}
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Squad reliance / goal concentration (new) ───────────────────────── */

function SquadRelianceSection({ players }: { players: PlayerForPosition[] }) {
  const scorers = players
    .map((p) => ({ name: p.name, goals: p.goals ?? 0 }))
    .filter((p) => p.goals > 0)
    .sort((a, b) => b.goals - a.goals);
  const total = scorers.reduce((s, p) => s + p.goals, 0);
  if (total === 0 || scorers.length === 0) return null;
  const top3 = scorers.slice(0, 3).reduce((s, p) => s + p.goals, 0);
  const top3Pct = Math.round((top3 / total) * 100);
  return (
    <SectionCard title="Squad reliance" meta="goal concentration">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Ring pct={top3Pct} big={`${top3Pct}%`} sub="TOP 3" color="var(--gold)" size={66} />
        <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>
          Top 3 scorers make <b style={{ color: 'var(--ink)' }}>{top3Pct}%</b> of goals.{' '}
          <b style={{ color: 'var(--ink)' }}>{scorers.length}</b> different scorers.
        </div>
      </div>
    </SectionCard>
  );
}

/* ─── League position timeline (new) ─────────────────────────────────── */

function PositionTimelineSection({ snapshots, teamName }: { snapshots: LeagueSnapshot[]; teamName: string | null }) {
  const pts = [...snapshots]
    .sort((a, b) => a.matches_played_at_upload - b.matches_played_at_upload)
    .map((s) => {
      const u = s.entries.find((e) => e.is_user_team === 1 || (teamName != null && e.team_name === teamName));
      return u ? { md: s.matches_played_at_upload, pos: u.position, total: s.entries.length } : null;
    })
    .filter((x): x is { md: number; pos: number; total: number } => x != null);
  if (pts.length < 2) return null;
  const start = pts[0];
  const cur = pts[pts.length - 1];
  const ord = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  return (
    <SectionCard title="League position" meta="matchday by matchday" span>
      <div style={{ position: 'relative' }}>
        <MiniLine points={pts.map((p) => p.pos)} invert color="var(--accent)" height={64} dots />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--ink-3)', marginTop: 4, fontWeight: 700 }}>
          <span>Started {ord(start.pos)}</span>
          <span style={{ color: cur.pos <= start.pos ? 'var(--pos)' : 'var(--ink-3)' }}>Now {ord(cur.pos)}</span>
        </div>
      </div>
    </SectionCard>
  );
}

/* ─── Strength of schedule (new) ──────────────────────────────────────── */

function StrengthOfScheduleSection({ matches, snapshots, teamName }: { matches: MatchForRivals[]; snapshots: LeagueSnapshot[]; teamName: string | null }) {
  const latest = [...snapshots].sort((a, b) => b.matches_played_at_upload - a.matches_played_at_upload)[0];
  if (!latest || latest.entries.length === 0) return null;
  const posByTeam = new Map<string, number>();
  for (const e of latest.entries) {
    if (teamName != null && e.team_name === teamName) continue;
    posByTeam.set(e.team_name, e.position);
  }
  // "Top tier" = top 6 on a full-size league, scaling down for small ones.
  const cut = latest.entries.length >= 14 ? 6 : Math.max(2, Math.floor(latest.entries.length / 4));
  const top = emptyRecord(), rest = emptyRecord();
  for (const m of matches) {
    const pos = posByTeam.get(m.opponent);
    if (pos == null) continue; // not a current league opponent (cup ties etc.)
    addResult(pos <= cut ? top : rest, m.goals_for, m.goals_against);
  }
  if (top.p + rest.p === 0) return null;
  const ppg = (b: RecordAgg) => (b.p > 0 ? (b.pts / b.p).toFixed(2) : '0.00');
  const rows = [
    { label: `vs top ${cut}`, agg: top },
    { label: 'vs the rest', agg: rest },
  ].filter((r) => r.agg.p > 0);
  return (
    <SectionCard title="Strength of schedule" meta="by opponent tier">
      <CompareRows rows={rows.map((r) => ({ label: r.label, value: ppg(r.agg), sub: `${r.agg.p} games` }))} />
    </SectionCard>
  );
}

/* ─── Rolling form (new) ──────────────────────────────────────────────── */

function RollingFormSection({ matches }: { matches: MatchForRivals[] }) {
  const dated = matches.filter((m) => m.match_date).sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? ''));
  if (dated.length < 5) return null;
  const win = 5;
  const series: number[] = [];
  for (let i = 0; i < dated.length; i++) {
    const window = dated.slice(Math.max(0, i - win + 1), i + 1);
    const p = window.reduce((s, m) => s + (m.goals_for > m.goals_against ? 3 : m.goals_for === m.goals_against ? 1 : 0), 0);
    series.push(p / window.length);
  }
  const cur = series[series.length - 1];
  const peak = Math.max(...series);
  return (
    <SectionCard title="Rolling form" meta="5-match PPG" span>
      <MiniLine points={series} color="var(--pos)" height={56} />
      <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 4, fontWeight: 600 }}>
        Peak {peak.toFixed(2)} ppg · now {cur.toFixed(2)}
      </div>
    </SectionCard>
  );
}

/* ─── Shared W/D/L + PPG record card ──────────────────────────────────── */

type RecordAgg = { p: number; w: number; d: number; l: number; pts: number };
function emptyRecord(): RecordAgg { return { p: 0, w: 0, d: 0, l: 0, pts: 0 }; }
function addResult(b: RecordAgg, goalsFor: number, goalsAgainst: number) {
  b.p += 1;
  if (goalsFor > goalsAgainst) { b.w += 1; b.pts += 3; }
  else if (goalsFor === goalsAgainst) { b.d += 1; b.pts += 1; }
  else b.l += 1;
}
/* ─── Fixture congestion effect (new) ─────────────────────────────────── */

function FixtureCongestionSection({ matches }: { matches: MatchForRivals[] }) {
  const dated = matches
    .filter((m) => m.match_date)
    .slice()
    .sort((a, b) => (a.match_date! < b.match_date! ? -1 : a.match_date! > b.match_date! ? 1 : 0));
  const congested = emptyRecord(), normal = emptyRecord(), rested = emptyRecord();
  for (let i = 1; i < dated.length; i++) {
    const gap = Math.round((new Date(dated[i].match_date!).getTime() - new Date(dated[i - 1].match_date!).getTime()) / 86400000);
    const bucket = gap <= 3 ? congested : gap >= 6 ? rested : normal;
    addResult(bucket, dated[i].goals_for, dated[i].goals_against);
  }
  if (congested.p + normal.p + rested.p === 0) return null;
  const ppg = (b: RecordAgg) => (b.p > 0 ? (b.pts / b.p).toFixed(2) : '0.00');
  const rows = [
    { label: 'Rested ≥6d rest', agg: rested },
    { label: 'Normal 4–5d rest', agg: normal },
    { label: 'Congested ≤3d rest', agg: congested },
  ].filter((r) => r.agg.p > 0);
  return (
    <SectionCard title="Fixture congestion" meta="form by rest">
      <CompareRows rows={rows.map((r) => ({ label: r.label, value: ppg(r.agg), sub: `ppg · ${r.agg.p}` }))} />
    </SectionCard>
  );
}

/* ─── Red-card impact (new) ───────────────────────────────────────────── */

function RedCardImpactSection({ matches }: { matches: RichMatch[] }) {
  const withRed = emptyRecord(), without = emptyRecord();
  for (const m of matches) {
    const reds = (m.player_stats ?? []).reduce((s, p) => s + (p.red_cards ?? 0), 0);
    addResult(reds > 0 ? withRed : without, m.goals_for, m.goals_against);
  }
  if (withRed.p === 0) return null;
  const ppg = (b: RecordAgg) => (b.p > 0 ? (b.pts / b.p).toFixed(2) : '0.00');
  return (
    <SectionCard title="Red-card impact" meta="with vs without">
      <CompareRows
        rows={[
          { label: 'No red card', value: ppg(without), sub: `${without.p} games` },
          { label: 'After a red', value: ppg(withRed), sub: `${withRed.p} games` },
        ]}
      />
    </SectionCard>
  );
}

/* ─── Season streaks (new) ────────────────────────────────────────────── */

function SeasonStreaksSection({ matches }: { matches: MatchForRivals[] }) {
  const seq = [...matches].sort((a, b) => (a.match_date ?? '￿').localeCompare(b.match_date ?? '￿'));
  if (seq.length === 0) return null;
  const longest = (pred: (m: MatchForRivals) => boolean) => {
    let best = 0, cur = 0;
    for (const m of seq) { if (pred(m)) { cur += 1; best = Math.max(best, cur); } else cur = 0; }
    return best;
  };
  const isWin = (m: MatchForRivals) => m.goals_for > m.goals_against;
  return (
    <SectionCard title="Season streaks" meta="longest runs">
      <Tiles
        cols={4}
        tiles={[
          { value: longest(isWin), label: 'Win', tone: 'pos' },
          { value: longest((m) => m.goals_for >= m.goals_against), label: 'Unbeaten', tone: 'accent' },
          { value: longest((m) => m.goals_for > 0), label: 'Scoring', tone: 'gold' },
          { value: longest((m) => m.goals_against === 0), label: 'CS', tone: 'sky' },
        ]}
      />
    </SectionCard>
  );
}

/* ─── Season highs (new) ──────────────────────────────────────────────── */

function SeasonHighsSection({ matches }: { matches: MatchForRivals[] }) {
  if (matches.length === 0) return null;
  let biggestWin: MatchForRivals | null = null;
  let heaviestLoss: MatchForRivals | null = null;
  let highest: MatchForRivals | null = null;
  for (const m of matches) {
    const diff = m.goals_for - m.goals_against;
    const tot = m.goals_for + m.goals_against;
    if (diff > 0) {
      const bd = biggestWin ? biggestWin.goals_for - biggestWin.goals_against : -1;
      if (diff > bd || (diff === bd && biggestWin && m.goals_for > biggestWin.goals_for)) biggestWin = m;
    }
    if (diff < 0) {
      const hd = heaviestLoss ? heaviestLoss.goals_for - heaviestLoss.goals_against : 1;
      if (diff < hd) heaviestLoss = m;
    }
    if (!highest || tot > highest.goals_for + highest.goals_against) highest = m;
  }
  const items = [
    biggestWin && { label: 'Biggest win', m: biggestWin, tone: 'var(--pos)' },
    highest && { label: 'Highest scoring', m: highest, tone: 'var(--ink)' },
    heaviestLoss && { label: 'Worst loss', m: heaviestLoss, tone: 'var(--neg)' },
  ].filter(Boolean) as Array<{ label: string; m: MatchForRivals; tone: string }>;
  return (
    <SectionCard title="Season highs" meta="biggest results" span>
      {items.map((it, i) => (
        <div
          key={it.label}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 0', borderBottom: i < items.length - 1 ? '1px solid var(--line-soft)' : 'none' }}
        >
          <div>
            <div style={{ fontSize: 10, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 700 }}>{it.label}</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>{it.m.venue === 'home' ? 'vs ' : '@ '}{it.m.opponent}</div>
          </div>
          <span className="exp fmx-num" style={{ fontWeight: 800, fontSize: 18, color: it.tone }}>{it.m.goals_for}–{it.m.goals_against}</span>
        </div>
      ))}
    </SectionCard>
  );
}

/* ─── Projections (new): goals / outcome / top-scorer / xG ────────────── */

function leagueSlice(matches: MatchForRivals[]) {
  const leagueName = detectLeagueName(matches);
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : null;
  const lm = leagueName ? matches.filter((m) => m.competition === leagueName) : [];
  const total = fmt?.totalMatches ?? null;
  return { leagueName, lm, total };
}

/** Locate the user's row in the freshest league-table snapshot.
 *  Returns null when there are no snapshots or the team isn't on the table. */
function pickUserLeagueRow(
  snapshots: LeagueSnapshot[] | null,
  teamName: string | null,
): LeagueSnapshot['entries'][number] | null {
  if (!snapshots || snapshots.length === 0) return null;
  const sorted = [...snapshots].sort((a, b) => {
    if (b.matches_played_at_upload !== a.matches_played_at_upload) {
      return b.matches_played_at_upload - a.matches_played_at_upload;
    }
    return b.uploaded_at.localeCompare(a.uploaded_at);
  });
  const latest = sorted[0];
  return (
    latest.entries.find((e) => e.is_user_team === 1) ??
    (teamName ? latest.entries.find((e) => e.team_name === teamName) ?? null : null)
  );
}

function GoalsProjectionSection({
  matches,
  leagueSnapshots,
  teamName,
}: {
  matches: MatchForRivals[];
  leagueSnapshots?: LeagueSnapshot[] | null;
  teamName?: string | null;
}) {
  const { leagueName, lm, total } = leagueSlice(matches);
  if (!leagueName || lm.length === 0 || total === null) return null;
  // Prefer the league table when we have one — it already excludes cup
  // matches and respects any in-season point/match deductions.
  const row = pickUserLeagueRow(leagueSnapshots ?? null, teamName ?? null);
  const played = row?.matches_played ?? lm.length;
  if (played === 0) return null;
  const gf = row?.goals_for ?? lm.reduce((s, m) => s + m.goals_for, 0);
  const projGF = Math.round((gf / played) * total);
  const perGame = (gf / played).toFixed(2);
  return (
    <SectionCard title="Goals projection" meta="full-season pace">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <BigStat value={projGF} caption="projected goals" tone="gold" />
        <div style={{ fontSize: 12, color: 'var(--ink-2)' }}>
          {gf} so far at <b style={{ color: 'var(--ink)' }}>{perGame}</b>/game
        </div>
      </div>
    </SectionCard>
  );
}

function OutcomeProjectionSection({
  matches,
  leagueSnapshots,
  teamName,
}: {
  matches: MatchForRivals[];
  leagueSnapshots?: LeagueSnapshot[] | null;
  teamName?: string | null;
}) {
  const { leagueName, lm, total } = leagueSlice(matches);
  if (!leagueName || lm.length === 0 || total === null) return null;
  const row = pickUserLeagueRow(leagueSnapshots ?? null, teamName ?? null);
  const w = row?.wins ?? lm.filter((m) => m.goals_for > m.goals_against).length;
  const d = row?.draws ?? lm.filter((m) => m.goals_for === m.goals_against).length;
  const l = row?.losses ?? (lm.length - w - d);
  const played = row?.matches_played ?? lm.length;
  const scale = played > 0 ? total / played : 1;
  const pw = Math.round(w * scale), pd = Math.round(d * scale), pl = Math.round(l * scale);
  return (
    <SectionCard title="Outcome projection" meta="projected W-D-L">
      <WDLBar w={pw} d={pd} l={pl} height={26} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--ink-3)', marginTop: 7, fontWeight: 700 }}>
        <span>{pw} W</span><span>{pd} D</span><span>{pl} L</span>
      </div>
    </SectionCard>
  );
}

function TopScorerPaceSection({
  players,
  matches,
  leagueSnapshots,
  teamName,
}: {
  players: PlayerForPosition[];
  matches: MatchForRivals[];
  leagueSnapshots?: LeagueSnapshot[] | null;
  teamName?: string | null;
}) {
  const { leagueName, lm, total } = leagueSlice(matches);
  const top = [...players].sort((a, b) => (b.goals ?? 0) - (a.goals ?? 0))[0];
  if (!leagueName || lm.length === 0 || total === null || !top || (top.goals ?? 0) === 0) return null;
  // Scale by the actual league-game count from the table when we have one;
  // falling back to lm.length when no snapshot has been uploaded yet.
  const row = pickUserLeagueRow(leagueSnapshots ?? null, teamName ?? null);
  const played = row?.matches_played ?? lm.length;
  if (played === 0) return null;
  const proj = Math.round(((top.goals ?? 0) / played) * total);
  const apps = top.matches_played ?? played;
  return (
    <SectionCard title="Top-scorer pace" meta="on current rate">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Crest name={top.name} size={38} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{playerDisplayName(top.name)}</div>
          <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{top.goals}G in {apps} apps</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="exp fmx-num" style={{ fontWeight: 800, fontSize: 22, color: 'var(--gold)' }}>{proj}</div>
          <div style={{ fontSize: 9, color: 'var(--ink-3)' }}>PROJ</div>
        </div>
      </div>
    </SectionCard>
  );
}

function XgProjectionSection({ matches }: { matches: MatchForRivals[] }) {
  const { leagueName, lm, total } = leagueSlice(matches);
  const xgGames = lm.filter((m) => (m.xg ?? 0) > 0);
  if (!leagueName || total === null || xgGames.length === 0) return null;
  const xgSum = xgGames.reduce((s, m) => s + (m.xg ?? 0), 0);
  const gfSum = xgGames.reduce((s, m) => s + m.goals_for, 0);
  const projXg = Math.round((xgSum / xgGames.length) * total);
  const projActual = Math.round((gfSum / xgGames.length) * total);
  const diff = projActual - projXg;
  const note =
    diff > 0 ? `Projecting ${projActual} goals vs ${projXg} expected — finishing above xG, some regression likely.`
    : diff < 0 ? `Projecting ${projActual} goals vs ${projXg} expected — under xG, more goals may come.`
    : `Projecting ${projActual} goals, in line with xG — looks sustainable.`;
  return (
    <SectionCard title="xG projection" meta="sustainability">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Pill tone={diff > 0 ? 'gold' : 'pos'}>{diff >= 0 ? '+' : ''}{diff} vs xG</Pill>
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 10, lineHeight: 1.45 }}>{note}</div>
    </SectionCard>
  );
}

/* ─── Lineup (new): squad usage / core / creators ─────────────────────── */

function zoneOf(pos: string | null | undefined): string {
  if (!pos) return 'Other';
  if (/^GK$/i.test(pos)) return 'Goalkeeper';
  if (/^(C?B|LB|RB|LWB|RWB|DC|DL|DR|D$)/i.test(pos)) return 'Defence';
  if (/^(CDM|CM|CAM|LM|RM|DM|AM|M)/i.test(pos)) return 'Midfield';
  if (/^(ST|LW|RW|CF|SS|F|AML|AMR)/i.test(pos)) return 'Attack';
  return 'Other';
}

function SquadUsageSection({ players }: { players: PlayerForPosition[] }) {
  const zones = ['Goalkeeper', 'Defence', 'Midfield', 'Attack'];
  const agg = new Map(zones.map((z) => [z, { apps: 0, count: 0 }]));
  for (const p of players) {
    const z = zoneOf(p.position);
    const e = agg.get(z);
    if (e) { e.apps += p.matches_played ?? 0; e.count += 1; }
  }
  const zoneColor: Record<string, string> = { Defence: 'var(--sky)', Midfield: 'var(--accent-strong, var(--accent))', Attack: 'var(--gold)', Goalkeeper: 'var(--ink-3)' };
  const order = ['Defence', 'Midfield', 'Attack', 'Goalkeeper'];
  const rows = order.map((z) => ({ z, ...agg.get(z)! })).filter((r) => r.count > 0);
  if (rows.length === 0) return null;
  const total = rows.reduce((s, r) => s + r.apps, 0) || 1;
  return (
    <SectionCard title="Squad usage" meta="apps by zone">
      <HBars
        lw={64}
        rows={rows.map((r) => ({ label: r.z, pct: (r.apps / total) * 100, value: r.apps, color: zoneColor[r.z] }))}
      />
    </SectionCard>
  );
}

function LineupCoreSection({ players }: { players: PlayerForPosition[] }) {
  const openPlayer = useOpenPlayer();
  const rows = [...players]
    .map((p) => ({ name: p.name, pos: p.position, apps: p.matches_played ?? 0, rating: p.avg_rating ?? null }))
    .filter((p) => p.apps > 0)
    .sort((a, b) => b.apps - a.apps)
    .slice(0, 11);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Lineup core" meta="the regulars" span>
      <RankBars
        unit=" apps"
        rows={rows.map((p) => ({
          name: p.name,
          value: p.apps,
          sub: `${p.pos ?? ''}${p.rating != null ? `${p.pos ? ' · ' : ''}${p.rating.toFixed(2)} avg` : ''}`,
          onClick: openPlayer ? () => openPlayer(p.name) : undefined,
        }))}
      />
    </SectionCard>
  );
}

function TopCreatorsSection({ players }: { players: PlayerForPosition[] }) {
  const openPlayer = useOpenPlayer();
  const rows = [...players]
    .map((p) => ({ name: p.name, assists: p.assists ?? 0, apps: p.matches_played ?? 0 }))
    .filter((p) => p.assists > 0)
    .sort((a, b) => b.assists - a.assists)
    .slice(0, 6);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Top creators" meta="assist leaders">
      <RankBars
        color="var(--accent)"
        rows={rows.map((p) => ({
          name: p.name,
          value: p.assists,
          sub: p.apps > 0 ? `${(p.assists / p.apps).toFixed(2)}/app` : undefined,
          onClick: openPlayer ? () => openPlayer(p.name) : undefined,
        }))}
      />
    </SectionCard>
  );
}

/* ─── Rivals (new): formations faced / bogey teams ────────────────────── */

function FormationsFacedSection({ matches }: { matches: RichMatch[] }) {
  const map = new Map<string, { f: string; p: number; w: number; d: number; l: number }>();
  for (const m of matches) {
    const f = m.opponent_formation;
    if (!f) continue;
    const e = map.get(f) ?? { f, p: 0, w: 0, d: 0, l: 0 };
    e.p += 1;
    if (m.goals_for > m.goals_against) e.w += 1;
    else if (m.goals_for === m.goals_against) e.d += 1;
    else e.l += 1;
    map.set(f, e);
  }
  const rows = [...map.values()].map((r) => ({ ...r, wr: r.p > 0 ? (r.w / r.p) * 100 : 0 })).sort((a, b) => b.p - a.p || b.wr - a.wr);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Formations faced" meta="record vs shape" span>
      <div className="rank">
        {rows.map((r) => (
          <div className="rank-row" key={r.f} style={{ alignItems: 'center' }}>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{r.f}</span>
                <b className="fmx-num">
                  <span style={{ color: 'var(--pos)' }}>{r.w}</span>-{r.d}-<span style={{ color: 'var(--neg)' }}>{r.l}</span>
                  <span style={{ color: 'var(--ink-3)', fontWeight: 600 }}> · {r.wr.toFixed(0)}%</span>
                </b>
              </div>
              <div className="rank-sub">{r.p} games</div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

function BogeyTeamsSection({ matches }: { matches: MatchForRivals[] }) {
  const rows = aggregateRivals(matches)
    .filter((r) => r.matches >= 2)
    .sort((a, b) => a.winRate - b.winRate || b.matches - a.matches)
    .slice(0, 4);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Bogey teams" meta="toughest">
      <div className="rank">
        {rows.map((r) => (
          <div className="rank-row" key={r.opponent} data-team-open={r.opponent} style={{ alignItems: 'center' }}>
            <ClubCrest name={r.opponent} size={28} radius={9} />
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{r.opponent}</span>
                <b className="fmx-num" style={{ color: r.losses >= r.wins ? 'var(--neg)' : 'var(--ink-2)' }}>{r.wins}-{r.draws}-{r.losses}</b>
              </div>
              <div className="rank-sub">{r.winRate.toFixed(0)}% · {r.matches} games</div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Goals by position (#24) ─────────────────────────────────────────── */

const POSITION_GROUPS: Array<{
  key: string;
  label: string;
  test: RegExp;
  color: string;
}> = [
  { key: 'forward', label: 'Forward', test: /^(ST|CF|LW|RW|SS|F|AML|AMR)$/i, color: 'var(--neg)' },
  { key: 'midfield', label: 'Midfield', test: /^(CAM|CM|CDM|LM|RM|DM|AM|M)$/i, color: 'var(--gold)' },
  { key: 'defence', label: 'Defence', test: /^(C?B|LB|RB|LWB|RWB|D)/i, color: 'var(--sky)' },
  { key: 'goalkeeper', label: 'Goalkeeper', test: /^GK$/i, color: 'var(--ink-3)' },
];

function GoalsByPositionSection({ players }: { players: PlayerForPosition[] }) {
  const buckets = new Map<string, number>();
  let unknown = 0;
  let total = 0;
  for (const p of players) {
    const g = p.goals ?? 0;
    if (g <= 0) continue;
    total += g;
    const group = p.position
      ? POSITION_GROUPS.find((gp) => gp.test.test(p.position!))
      : null;
    if (!group) {
      unknown += g;
      continue;
    }
    buckets.set(group.key, (buckets.get(group.key) ?? 0) + g);
  }
  if (total === 0) return null;
  const rows = POSITION_GROUPS
    .map((g) => ({ key: g.key, label: g.label, color: g.color, goals: buckets.get(g.key) ?? 0 }))
    .filter((g) => g.goals > 0);
  if (unknown > 0) rows.push({ key: 'unknown', label: 'Unknown', color: 'var(--ink-4)', goals: unknown });
  rows.sort((a, b) => b.goals - a.goals);
  return (
    <SectionCard title="Goals by position" meta={`${total} scored`}>
      <HBars
        lw={64}
        rows={rows.map((r) => ({ label: r.label, pct: (r.goals / total) * 100, value: r.goals, color: r.color }))}
      />
    </SectionCard>
  );
}

/* ─── Season timeline (#23) ───────────────────────────────────────────── */

function SeasonTimelineSection({ matches }: { matches: MatchForRivals[] }) {
  // Chronological order — date primary, fall back to original index when
  // dates are missing so we stay deterministic.
  const ordered = React.useMemo(() => {
    return [...matches]
      .filter((m) => m.match_date)
      .sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? ''));
  }, [matches]);
  if (ordered.length < 2) return null;
  type Point = { x: number; pts: number; gd: number };
  let pts = 0;
  let gd = 0;
  const points: Point[] = ordered.map((m, i) => {
    if (m.goals_for > m.goals_against) pts += 3;
    else if (m.goals_for === m.goals_against) pts += 1;
    gd += m.goals_for - m.goals_against;
    return { x: i, pts, gd };
  });
  const series = points.map((p) => p.pts);
  const maxPts = series[series.length - 1];
  return (
    <SectionCard title="Season timeline" meta="cumulative points" span>
      <MiniLine points={series} color="var(--accent)" height={60} />
      <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 4, fontWeight: 600 }}>
        {maxPts} points from {series.length} games · {gd >= 0 ? '+' : ''}{gd} GD
      </div>
    </SectionCard>
  );
}

/* ─── Season milestones (#25) ─────────────────────────────────────────── */

type Milestone = {
  key: string;
  label: string;
  detail: string;
  matchIndex?: number;
  achieved: boolean;
};

function SeasonMilestonesSection({
  matches,
  players,
}: {
  matches: MatchForRivals[];
  players: PlayerForPosition[];
}) {
  const ordered = React.useMemo(() => {
    return [...matches]
      .filter((m) => m.match_date)
      .sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? ''));
  }, [matches]);

  const items: Milestone[] = [];
  // First win
  const firstWin = ordered.findIndex((m) => m.goals_for > m.goals_against);
  items.push({
    key: 'firstWin',
    label: 'First win',
    detail:
      firstWin >= 0
        ? `${ordered[firstWin].opponent} · MD ${firstWin + 1}`
        : 'Not yet',
    achieved: firstWin >= 0,
  });
  // First clean sheet
  const firstCS = ordered.findIndex((m) => m.goals_against === 0);
  items.push({
    key: 'firstCs',
    label: 'First clean sheet',
    detail:
      firstCS >= 0
        ? `${ordered[firstCS].opponent} · MD ${firstCS + 1}`
        : 'Not yet',
    achieved: firstCS >= 0,
  });
  // 10 / 25 / 50 goals scored
  const cumGoals: number[] = [];
  let cumSum = 0;
  for (const m of ordered) { cumSum += m.goals_for; cumGoals.push(cumSum); }
  for (const target of [10, 25, 50, 100]) {
    const idx = cumGoals.findIndex(c => c >= target);
    items.push({
      key: `goals_${target}`,
      label: `${target} goals scored`,
      detail: idx >= 0 ? `MD ${idx + 1}` : 'Not yet',
      achieved: idx >= 0,
    });
  }
  // Best player of the season heading
  if (players.length > 0) {
    const topScorer = players
      .filter((p) => p.goals > 0)
      .sort((a, b) => b.goals - a.goals)[0];
    if (topScorer) {
      items.push({
        key: 'leadingScorer',
        label: 'Leading scorer',
        detail: `${playerDisplayName(topScorer.name)} · ${topScorer.goals} goals`,
        achieved: true,
      });
    }
  }

  return (
    <SectionCard title="Season milestones">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {items.map((m, i) => (
          <div
            key={m.key}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: i < items.length - 1 ? '1px solid var(--line-soft)' : 'none' }}
          >
            <span style={{ fontWeight: 700, fontSize: 13, opacity: m.achieved ? 1 : 0.5 }}>{m.label}</span>
            <span style={{ fontSize: 11, color: 'var(--ink-3)', textAlign: 'right' }}>{m.detail}</span>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Dominance index (#30) ───────────────────────────────────────────── */

function calcMatchDominance(m: {
  possession?: number;
  xg?: number;
  pass_accuracy?: number;
  total_shots?: number;
  clear_cut_chances?: number;
}): { score: number; breakdown: Array<{ label: string; pct: number }> } {
  let score = 0;
  let count = 0;
  const breakdown: Array<{ label: string; pct: number }> = [];
  if (m.possession && m.possession > 0) {
    const pct = m.possession / 100;
    score += pct;
    count += 1;
    breakdown.push({ label: 'Possession', pct: Math.round(pct * 100) });
  }
  if (m.xg && m.xg > 0) {
    const pct = Math.min(m.xg / 3, 1);
    score += pct;
    count += 1;
    breakdown.push({ label: 'xG', pct: Math.round(pct * 100) });
  }
  if (m.pass_accuracy && m.pass_accuracy > 0) {
    const pct = m.pass_accuracy / 100;
    score += pct;
    count += 1;
    breakdown.push({ label: 'Pass accuracy', pct: Math.round(pct * 100) });
  }
  if (m.total_shots && m.total_shots > 0) {
    const pct = Math.min(m.total_shots / 20, 1);
    score += pct;
    count += 1;
    breakdown.push({ label: 'Shots', pct: Math.round(pct * 100) });
  }
  if (m.clear_cut_chances && m.clear_cut_chances > 0) {
    const pct = Math.min(m.clear_cut_chances / 5, 1);
    score += pct;
    count += 1;
    breakdown.push({ label: 'CCC', pct: Math.round(pct * 100) });
  }
  return {
    score: count > 0 ? (score / count) * 100 : 0,
    breakdown,
  };
}

function DominanceIndexSection({ matches }: { matches: MatchForRivals[] }) {
  const withData = matches.filter(
    (m) => (m.possession ?? 0) > 0 || (m.xg ?? 0) > 0,
  );
  if (withData.length === 0) return null;
  const totals = new Map<string, { sum: number; count: number }>();
  let scoreSum = 0;
  for (const m of withData) {
    const { score, breakdown } = calcMatchDominance(m);
    scoreSum += score;
    for (const b of breakdown) {
      const slot = totals.get(b.label) ?? { sum: 0, count: 0 };
      slot.sum += b.pct;
      slot.count += 1;
      totals.set(b.label, slot);
    }
  }
  const avg = scoreSum / withData.length;
  // Every bar is one of OUR measured metrics normalised to 0–100 — no faked
  // opponent shares (decision: only show measured signals).
  const breakdown = Array.from(totals.entries()).map(([label, slot]) => ({
    label,
    avgPct: slot.count > 0 ? slot.sum / slot.count : 0,
  }));
  return (
    <SectionCard title="Dominance index">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Ring pct={avg} big={avg.toFixed(0)} sub="INDEX" color="var(--gold)" size={66} />
        <div style={{ flex: 1 }}>
          <HBars
            lw={64}
            rows={breakdown.map((b) => ({ label: b.label, pct: b.avgPct, value: `${b.avgPct.toFixed(0)}%`, color: 'var(--accent-strong, var(--accent))' }))}
          />
        </div>
      </div>
    </SectionCard>
  );
}

/* ─── Impact score (#29) ──────────────────────────────────────────────── */

function ImpactScoreSection({
  players,
  matches,
}: {
  players: PlayerForPosition[];
  matches: MatchForRivals[];
}) {
  const openPlayer = useOpenPlayer();
  // Win rate WITH the player on the pitch — needs the per-match player
  // appearance list. We accept this is approximate when player_stats is
  // missing on the projection; in that case we fall back to season win
  // rate so the weighted score still has a sensible signal.
  const seasonWins = matches.filter((m) => m.goals_for > m.goals_against).length;
  const seasonWinRate = matches.length > 0 ? (seasonWins / matches.length) * 100 : 0;

  const rows = players
    .map((p) => {
      const playerMatches = matches.filter(
        (m) =>
          Array.isArray(m.player_stats) &&
          m.player_stats!.some((ps) => ps.name === p.name),
      );
      const wins = playerMatches.filter(
        (m) => m.goals_for > m.goals_against,
      ).length;
      const apps = playerMatches.length > 0
        ? playerMatches.length
        : (p.matches_played ?? 0);
      const winRateWith =
        playerMatches.length > 0
          ? (wins / playerMatches.length) * 100
          : seasonWinRate;
      const goalsPerMatch = apps > 0 ? p.goals / apps : 0;
      const assistsPerMatch = apps > 0 ? (p.assists ?? 0) / apps : 0;
      const rating = p.avg_rating ?? 0;
      const impact =
        winRateWith * 0.30 +
        goalsPerMatch * 25 * 0.25 +
        assistsPerMatch * 25 * 0.20 +
        rating * 3 * 0.25;
      return {
        name: p.name,
        impact: Number(impact.toFixed(1)),
        apps,
        winRateWith: Math.round(winRateWith),
        goals: p.goals,
        assists: p.assists ?? 0,
        rating,
      };
    })
    .filter((r) => r.apps >= 5)
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 8);

  if (rows.length === 0) return null;
  return (
    <SectionCard title="Impact score" meta="overall value">
      <RankBars
        color="var(--accent)"
        max={+Math.max(...rows.map((r) => r.impact)).toFixed(1)}
        rows={rows.map((r) => ({
          name: r.name,
          value: +r.impact.toFixed(1),
          sub: `${r.apps} apps · ${r.goals}G ${r.assists}A · ${r.winRateWith}% win`,
          onClick: openPlayer ? () => openPlayer(r.name) : undefined,
        }))}
      />
    </SectionCard>
  );
}

/* ─── Rival managers (#27) ────────────────────────────────────────────── */

function RivalManagerSection({ matches }: { matches: MatchForRivals[] }) {
  const map = new Map<
    string,
    { manager: string; club: string; played: number; wins: number; draws: number; losses: number }
  >();
  for (const m of matches) {
    const name = (m.opponent_manager ?? '').trim();
    if (!name) continue;
    const slot = map.get(name) ?? { manager: name, club: m.opponent, played: 0, wins: 0, draws: 0, losses: 0 };
    slot.club = m.opponent;
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    map.set(name, slot);
  }
  const rows = Array.from(map.values()).sort((a, b) => b.played - a.played).slice(0, 8);
  if (rows.length === 0) return null;
  return (
    <SectionCard title="Rival managers">
      <div className="rank">
        {rows.map((r) => (
          <div className="rank-row" key={r.manager} data-manager-open={r.manager} style={{ alignItems: 'center' }}>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">
                  {r.manager} <span style={{ color: 'var(--ink-3)', fontWeight: 500 }}>· {r.club}</span>
                </span>
                <b className="fmx-num">
                  <span style={{ color: 'var(--pos)' }}>{r.wins}</span>-{r.draws}-<span style={{ color: 'var(--neg)' }}>{r.losses}</span>
                </b>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── Half-season comparison (#31) ────────────────────────────────────── */

function HalfSeasonComparisonSection({ matches }: { matches: MatchForRivals[] }) {
  const ordered = React.useMemo(
    () =>
      [...matches]
        .filter((m) => m.match_date)
        .sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? '')),
    [matches],
  );
  if (ordered.length < 4) return null;
  const mid = Math.floor(ordered.length / 2);
  const aRows = ordered.slice(0, mid);
  const bRows = ordered.slice(mid);
  const summary = (rows: MatchForRivals[]) => {
    const wins = rows.filter((m) => m.goals_for > m.goals_against).length;
    const draws = rows.filter((m) => m.goals_for === m.goals_against).length;
    const losses = rows.length - wins - draws;
    const gf = rows.reduce((s, m) => s + m.goals_for, 0);
    const ga = rows.reduce((s, m) => s + m.goals_against, 0);
    return {
      played: rows.length,
      wins, draws, losses,
      gf, ga,
      ppm: rows.length > 0 ? (wins * 3 + draws) / rows.length : 0,
      winRate: rows.length > 0 ? (wins / rows.length) * 100 : 0,
    };
  };
  const a = summary(aRows);
  const b = summary(bRows);
  return (
    <SectionCard title="Half-season split">
      <CompareRows
        rows={[
          { label: `First half (${a.played})`, value: a.ppm.toFixed(2), sub: `${a.wins}W · ${a.winRate.toFixed(0)}%` },
          { label: `Second half (${b.played})`, value: b.ppm.toFixed(2), sub: `${b.wins}W · ${b.winRate.toFixed(0)}%` },
        ]}
      />
    </SectionCard>
  );
}

/* ─── League analysis · xG vs actual (#33) ────────────────────────────── */

/* ─── League Analysis (#39) ───────────────────────────────────────────
   Breaks the user's league campaign down by table zone (top / middle /
   bottom) using a chosen league-table snapshot as the source of truth.
   Mirrors V9's "League Analysis" screen: matchday picker → zones →
   per-zone summary + head-to-head list. */

type ZoneId = 'top' | 'middle' | 'bottom';

type ZoneAgg = {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  perOpponent: Map<
    string,
    { wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number }
  >;
};

const EMPTY_AGG = (): ZoneAgg => ({
  matches: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  perOpponent: new Map(),
});

function LeagueAnalysisSection({
  matches,
  snapshots,
  teamName,
}: {
  matches: MatchForRivals[];
  snapshots: LeagueSnapshot[];
  teamName: string | null;
}) {
  // The most-played competition is treated as "the league" — same
  // heuristic the Dashboard uses for points / position.
  const leagueName = React.useMemo(() => {
    if (matches.length === 0) return null;
    const counts = new Map<string, number>();
    for (const m of matches) {
      if (LEAGUE_COMPETITIONS.has(m.competition)) {
        counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
      }
    }
    let best: string | null = null;
    let max = 0;
    for (const [c, n] of counts)
      if (n > max) {
        max = n;
        best = c;
      }
    return best;
  }, [matches]);

  const leagueMatches = React.useMemo(
    () => matches.filter((m) => m.competition === leagueName),
    [matches, leagueName],
  );

  // Snapshots sorted by matchday (oldest → newest). Each becomes a pill.
  const sortedSnapshots = React.useMemo(
    () =>
      [...snapshots].sort((a, b) => {
        if (a.matches_played_at_upload !== b.matches_played_at_upload) {
          return a.matches_played_at_upload - b.matches_played_at_upload;
        }
        return a.uploaded_at.localeCompare(b.uploaded_at);
      }),
    [snapshots],
  );

  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const active =
    sortedSnapshots.find((s) => s.id === selectedId) ??
    sortedSnapshots[sortedSnapshots.length - 1] ??
    null;

  const { zoneByTeam, zoneSizes, zoneTeams } = React.useMemo(() => {
    if (!active) return { zoneByTeam: new Map<string, ZoneId>(), zoneSizes: { top: 0, middle: 0, bottom: 0 }, zoneTeams: { top: [], middle: [], bottom: [] } as Record<ZoneId, string[]> };
    const sorted = [...active.entries].sort((a, b) => a.position - b.position);
    const n = sorted.length;
    const cut = n >= 14 ? 6 : Math.max(2, Math.floor(n / 4));
    const zoneByTeam = new Map<string, ZoneId>();
    const zoneTeams: Record<ZoneId, string[]> = { top: [], middle: [], bottom: [] };
    sorted.forEach((entry, idx) => {
      if (entry.team_name === teamName) return;
      let zone: ZoneId;
      if (idx < cut) zone = 'top';
      else if (idx >= n - cut) zone = 'bottom';
      else zone = 'middle';
      zoneByTeam.set(entry.team_name, zone);
      zoneTeams[zone].push(entry.team_name);
    });
    return {
      zoneByTeam,
      zoneSizes: {
        top: zoneTeams.top.length,
        middle: zoneTeams.middle.length,
        bottom: zoneTeams.bottom.length,
      },
      zoneTeams,
    };
  }, [active, teamName]);

  const zones = React.useMemo(() => {
    const agg: Record<ZoneId, ZoneAgg> = {
      top: EMPTY_AGG(),
      middle: EMPTY_AGG(),
      bottom: EMPTY_AGG(),
    };
    for (const m of leagueMatches) {
      const zone = zoneByTeam.get(m.opponent);
      if (!zone) continue;
      const a = agg[zone];
      a.matches++;
      a.goalsFor += m.goals_for;
      a.goalsAgainst += m.goals_against;
      if (m.goals_for > m.goals_against) a.wins++;
      else if (m.goals_for === m.goals_against) a.draws++;
      else a.losses++;
      const cur =
        a.perOpponent.get(m.opponent) ??
        { wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 };
      cur.goalsFor += m.goals_for;
      cur.goalsAgainst += m.goals_against;
      if (m.goals_for > m.goals_against) cur.wins++;
      else if (m.goals_for === m.goals_against) cur.draws++;
      else cur.losses++;
      a.perOpponent.set(m.opponent, cur);
    }
    return agg;
  }, [leagueMatches, zoneByTeam]);

  const overall = React.useMemo(() => {
    let w = 0;
    let d = 0;
    let l = 0;
    let gf = 0;
    let ga = 0;
    for (const m of leagueMatches) {
      gf += m.goals_for;
      ga += m.goals_against;
      if (m.goals_for > m.goals_against) w++;
      else if (m.goals_for === m.goals_against) d++;
      else l++;
    }
    const pts = w * 3 + d;
    const played = w + d + l;
    return {
      wins: w,
      draws: d,
      losses: l,
      goalsFor: gf,
      goalsAgainst: ga,
      goalDifference: gf - ga,
      points: pts,
      played,
      ppm: played > 0 ? pts / played : 0,
    };
  }, [leagueMatches]);

  const userTeamName = teamName ?? null;
  const deduction = React.useMemo(() => {
    if (!active) return 0;
    const me = active.entries.find(
      (e) => e.is_user_team === 1 || e.team_name === userTeamName,
    );
    return me?.points_deduction ?? 0;
  }, [active, userTeamName]);

  if (!active) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Upload a league table to break the season down by zone.
        </p>
      </KpiTile>
    );
  }

  const totalLeagueTeams = active.entries.length;
  const sectionHeader = `${leagueName ?? 'League'} · zones defined by matchday ${active.matches_played_at_upload}`;

  return (
    <div className="space-y-3">
      {/* Snapshot picker */}
      <div className="flex flex-wrap gap-1.5">
        {sortedSnapshots.map((s) => {
          const isActive = s.id === active.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedId(s.id)}
              className={
                'px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums border transition-colors ' +
                (isActive
                  ? 'team-bg-soft team-border team-text'
                  : 'bg-[#0a0a15] border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]')
              }
            >
              {s.matches_played_at_upload}M
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {sectionHeader}
      </p>

      {/* Overall summary */}
      <div className="grid grid-cols-3 gap-2">
        <Mini label="W-D-L" value={`${overall.wins}-${overall.draws}-${overall.losses}`} />
        <Mini label="GF:GA" value={`${overall.goalsFor}:${overall.goalsAgainst}`} />
        <Mini
          label="GD"
          value={`${overall.goalDifference >= 0 ? '+' : ''}${overall.goalDifference}`}
          tone={overall.goalDifference >= 0 ? 'team' : 'loss'}
        />
        <Mini label="PTS" value={overall.points} tone="team" />
        <Mini
          label="Deduction"
          value={deduction !== 0 ? deduction : '—'}
          tone={deduction < 0 ? 'loss' : 'default'}
        />
        <Mini label="PPM" value={overall.ppm.toFixed(2)} />
      </div>

      {/* Zone PPM comparison bars */}
      <KpiTile>
        <ul className="space-y-1.5">
          <ZoneBar label="Overall" ppm={overall.ppm} max={3} tone="team" />
          <ZoneBar label="vs Top" ppm={zonePpm(zones.top)} max={3} tone="top" />
          <ZoneBar label="vs Middle" ppm={zonePpm(zones.middle)} max={3} tone="middle" />
          <ZoneBar label="vs Bottom" ppm={zonePpm(zones.bottom)} max={3} tone="bottom" />
        </ul>
      </KpiTile>

      {/* Per-zone cards */}
      <ZoneCard
        id="top"
        title="Top"
        emoji="🏆"
        accent="border-l-amber-500/60"
        range={`(1–${zoneSizes.top})`}
        zoneSize={zoneSizes.top}
        totalTeams={totalLeagueTeams}
        agg={zones.top}
        overallPpm={overall.ppm}
        teams={zoneTeams.top}
      />
      <ZoneCard
        id="middle"
        title="Middle"
        emoji="📊"
        accent="border-l-sky-500/60"
        range={`(${zoneSizes.top + 1}–${zoneSizes.top + zoneSizes.middle})`}
        zoneSize={zoneSizes.middle}
        totalTeams={totalLeagueTeams}
        agg={zones.middle}
        overallPpm={overall.ppm}
        teams={zoneTeams.middle}
      />
      <ZoneCard
        id="bottom"
        title="Bottom"
        emoji="📉"
        accent="border-l-rose-500/60"
        range={`(${zoneSizes.top + zoneSizes.middle + 1}–${totalLeagueTeams})`}
        zoneSize={zoneSizes.bottom}
        totalTeams={totalLeagueTeams}
        agg={zones.bottom}
        overallPpm={overall.ppm}
        teams={zoneTeams.bottom}
      />
    </div>
  );
}

function zonePpm(agg: ZoneAgg): number {
  if (agg.matches === 0) return 0;
  return (agg.wins * 3 + agg.draws) / agg.matches;
}

function ZoneBar({
  label,
  ppm,
  max,
  tone,
}: {
  label: string;
  ppm: number;
  max: number;
  tone: 'team' | 'top' | 'middle' | 'bottom';
}) {
  const widthPct = Math.min(100, (ppm / max) * 100);
  const toneClass =
    tone === 'team'
      ? 'team-bg'
      : tone === 'top'
        ? 'bg-[var(--gold)]'
        : tone === 'middle'
          ? 'bg-sky-500'
          : 'bg-[var(--neg)]';
  return (
    <li className="flex items-center gap-2">
      <span className="text-[10px] text-[color:var(--ink-2)] w-20">{label}</span>
      <div className="flex-1 h-5 bg-[#0a0a15] rounded overflow-hidden">
        <div
          className={`h-full ${toneClass} transition-[width]`}
          style={{ width: `${widthPct}%` }}
        />
      </div>
      <span className="text-xs w-12 text-right tabular-nums font-bold text-[color:var(--ink)]">
        {ppm.toFixed(2)}
      </span>
    </li>
  );
}

function ZoneCard({
  title,
  emoji,
  accent,
  range,
  zoneSize,
  agg,
  overallPpm,
  teams,
}: {
  id: ZoneId;
  title: string;
  emoji: string;
  accent: string;
  range: string;
  zoneSize: number;
  totalTeams: number;
  agg: ZoneAgg;
  overallPpm: number;
  teams: string[];
}) {
  if (zoneSize === 0) return null;
  const ppm = zonePpm(agg);
  const delta = ppm - overallPpm;
  return (
    <KpiTile className={`!p-0 overflow-hidden border-l-4 ${accent}`}>
      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-[color:var(--ink)] flex items-center gap-1.5">
            <span aria-hidden="true">{emoji}</span>
            {title}
            <span className="text-[10px] text-[color:var(--ink-3)] font-normal">{range}</span>
          </p>
          <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
            {zoneSize} {zoneSize === 1 ? 'club' : 'clubs'} · {agg.matches} played
          </p>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <Mini label="W-D-L" value={`${agg.wins}-${agg.draws}-${agg.losses}`} />
          <Mini label="GF:GA" value={`${agg.goalsFor}:${agg.goalsAgainst}`} />
          <Mini
            label="GD"
            value={`${agg.goalsFor - agg.goalsAgainst >= 0 ? '+' : ''}${agg.goalsFor - agg.goalsAgainst}`}
            tone={agg.goalsFor - agg.goalsAgainst >= 0 ? 'team' : 'loss'}
          />
          <Mini label="PTS" value={agg.wins * 3 + agg.draws} tone="team" />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-[color:var(--ink-2)] w-12">PPM</span>
          <div className="flex-1 h-4 bg-[#0a0a15] rounded overflow-hidden">
            <div
              className="h-full team-bg"
              style={{ width: `${Math.min(100, (ppm / 3) * 100)}%` }}
            />
          </div>
          <span className="text-xs tabular-nums font-bold text-[color:var(--ink)] w-12 text-right">
            {ppm.toFixed(2)}
          </span>
          <span
            className={
              'text-[10px] tabular-nums px-1.5 py-0.5 rounded ' +
              (delta > 0
                ? 'text-[color:var(--pos)] bg-emerald-500/10'
                : delta < 0
                  ? 'text-[color:var(--neg)] bg-rose-500/10'
                  : 'text-[color:var(--ink-3)] bg-[#0a0a15]')
            }
          >
            {delta >= 0 ? '+' : ''}
            {delta.toFixed(2)}
          </span>
        </div>

        {/* Head-to-head per opponent in this zone (only those we've played
            at least once — silent on the rest). */}
        {agg.perOpponent.size > 0 && (
          <div>
            <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] mt-2 mb-1">
              Head-to-head
            </p>
            <ul className="divide-y divide-[#1f2030]">
              {teams
                .map((t) => ({ team: t, rec: agg.perOpponent.get(t) }))
                .filter(
                  (
                    e,
                  ): e is {
                    team: string;
                    rec: {
                      wins: number;
                      draws: number;
                      losses: number;
                      goalsFor: number;
                      goalsAgainst: number;
                    };
                  } => Boolean(e.rec),
                )
                .map(({ team, rec }) => (
                  <li
                    key={team}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <span className="text-xs text-[color:var(--ink)] truncate">{team}</span>
                    <span className="text-[11px] tabular-nums font-semibold flex items-center gap-2 shrink-0">
                      <span className="text-[color:var(--pos)]">{rec.wins}</span>
                      <span className="text-[color:var(--ink-3)]">-</span>
                      <span className="text-[color:var(--ink-2)]">{rec.draws}</span>
                      <span className="text-[color:var(--ink-3)]">-</span>
                      <span className="text-[color:var(--neg)]">{rec.losses}</span>
                      <span className="text-[color:var(--ink-3)] w-12 text-right">
                        {rec.goalsFor}:{rec.goalsAgainst}
                      </span>
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
    </KpiTile>
  );
}

function XgAnalysisSection({ matches }: { matches: MatchForRivals[] }) {
  const withXg = matches.filter((m) => (m.xg ?? 0) > 0);
  if (withXg.length === 0) return null;
  const xgFor = withXg.reduce((s, m) => s + (m.xg ?? 0), 0) / withXg.length;
  const actualFor = withXg.reduce((s, m) => s + m.goals_for, 0) / withXg.length;
  const diff = actualFor - xgFor;
  const max = Math.max(xgFor, actualFor, 0.01);
  return (
    <SectionCard title="xG analysis" meta="xG vs actual">
      <HBars
        rows={[
          { label: 'xG/m', pct: (xgFor / max) * 100, value: xgFor.toFixed(2), color: 'var(--ink-3)' },
          { label: 'Actual', pct: (actualFor / max) * 100, value: actualFor.toFixed(2), color: diff >= 0 ? 'var(--pos)' : 'var(--neg)' },
        ]}
      />
      <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 9, fontWeight: 600 }}>
        {diff >= 0 ? 'Overperforming' : 'Underperforming'} xG by {Math.abs(diff).toFixed(2)} per game
      </div>
    </SectionCard>
  );
}

function Mini({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
}) {
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-base font-bold tabular-nums mt-0.5 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-[color:var(--neg)]'
              : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

/* ─── Momentum / form (#41) ───────────────────────────────────────────── */

function MomentumSection({ matches }: { matches: MatchForRivals[] }) {
  const last5 = chronological(matches).slice(-5);
  if (last5.length === 0) return null;
  const rec = recordOf(last5);
  const form = last5.map(resultOf);
  return (
    <SectionCard title="Momentum" meta={`last ${last5.length}`}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <FormDots form={form} />
        <div style={{ textAlign: 'right' }}>
          <div className="exp" style={{ fontWeight: 800, fontSize: 16 }}>{rec.w}-{rec.d}-{rec.l}</div>
          <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>
            {rec.gf}–{rec.ga} · {rec.gd >= 0 ? '+' : ''}{rec.gd} GD
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

/* ─── Goal contributions (#38) ────────────────────────────────────────── */

function GoalContributionsSection({ players, matches }: { players: PlayerForPosition[]; matches?: RichMatch[] }) {
  const { open } = useStatDrill();
  const rows = players
    .map((p) => ({ name: p.name, g: p.goals, a: p.assists ?? 0, v: p.goals + (p.assists ?? 0) }))
    .filter((p) => p.v > 0)
    .sort((a, b) => b.v - a.v || b.g - a.g)
    .slice(0, 6);
  if (rows.length === 0) return null;
  const hasPerMatch = !!matches && matches.some((m) => (m.player_stats ?? []).length > 0);
  const openPlayer = (name: string) => {
    const stat = (m: RichMatch) => (m.player_stats ?? []).find((p) => p.name === name);
    const drillRows = buildDrillRows(matches ?? [], {
      get: (m) => {
        const ps = stat(m);
        const ga = (ps?.goals ?? 0) + (ps?.assists ?? 0);
        return ga > 0 ? ga : null;
      },
      label: (m) => `${m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} ${m.opponent ?? '—'}`,
      sub: (m) => {
        const ps = stat(m);
        const parts: string[] = [];
        if ((ps?.goals ?? 0) > 0) parts.push(`${ps!.goals}G`);
        if ((ps?.assists ?? 0) > 0) parts.push(`${ps!.assists}A`);
        const date = m.match_date ? new Date(m.match_date).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }) : null;
        return [m.competition, parts.join(' · '), date].filter(Boolean).join(' · ');
      },
      key: (m, i) => `${m.match_date ?? i}-${i}`,
      display: (v) => `${v}`,
      tone: 'var(--gold)',
      higherIsBetter: true,
    });
    open({ title: name, note: 'goal involvements · per match', rows: drillRows });
  };
  return (
    <SectionCard title="Goal contributions" meta="G + A" span>
      <RankBars
        color="var(--gold)"
        rows={rows.map((p) => ({ name: p.name, value: p.v, sub: `${p.g}G · ${p.a}A` }))}
        onRowClick={hasPerMatch ? (i) => openPlayer(rows[i].name) : undefined}
      />
    </SectionCard>
  );
}

/* ─── Per-90 Leaderboard ──────────────────────────────────────────────────
   Top performers by goals / assists / goal involvements per 90 minutes,
   using minutes_played from the in-game plugin (NULL on OCR-only matches,
   so a mixed save still shows the correct rate — raw-count rows that
   don't have minutes simply don't contribute to the denominator). The
   whole section is hidden when no player on the squad has any minutes
   recorded at all (fresh save with no plugin uploads yet).

   180 min = ~2 full games is the floor. Below that one lucky cameo goal
   skews the rate so hard the ranking stops meaning anything.
   ────────────────────────────────────────────────────────────────────── */

const PER90_MIN_MINUTES = 180;

type Per90Metric = 'goals' | 'assists' | 'contrib';

function Per90LeaderboardSection({ players }: { players: PlayerForPosition[] }) {
  const [metric, setMetric] = React.useState<Per90Metric>('contrib');

  const rows = React.useMemo(() => {
    const eligible = players
      .filter((p) => (p.minutes_played ?? 0) >= PER90_MIN_MINUTES);
    const picked = eligible
      .map((p) => {
        const raw =
          metric === 'goals' ? (p.goals ?? 0)
          : metric === 'assists' ? (p.assists ?? 0)
          : (p.goals ?? 0) + (p.assists ?? 0);
        const perNinety =
          metric === 'goals' ? (p.goals_per90 ?? 0)
          : metric === 'assists' ? (p.assists_per90 ?? 0)
          : (p.contributions_per90 ?? 0);
        return {
          name: p.name,
          position: p.position,
          minutes: p.minutes_played ?? 0,
          raw,
          perNinety,
        };
      })
      .filter((r) => r.perNinety > 0)
      .sort((a, b) => b.perNinety - a.perNinety || b.raw - a.raw)
      .slice(0, 10);
    return picked;
  }, [players, metric]);

  const metricMeta: Record<Per90Metric, { label: string; short: string; unit: string; color: string }> = {
    goals: { label: 'Goals / 90', short: 'G/90', unit: '', color: 'var(--pos)' },
    assists: { label: 'Assists / 90', short: 'A/90', unit: '', color: 'var(--sky, #38bdf8)' },
    contrib: { label: 'G+A / 90', short: 'G+A/90', unit: '', color: 'var(--gold)' },
  };
  const chosen = metricMeta[metric];

  return (
    <SectionCard
      title="Per-90 leaderboard"
      meta={`min ${PER90_MIN_MINUTES} min · plugin matches only`}
      span
    >
      {/* Metric chips */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {(Object.keys(metricMeta) as Per90Metric[]).map((m) => {
          const active = m === metric;
          const meta = metricMeta[m];
          return (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              aria-pressed={active}
              style={{
                padding: '5px 10px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 0.02,
                cursor: 'pointer',
                border: active
                  ? `1px solid ${meta.color}`
                  : '1px solid var(--line)',
                background: active
                  ? `color-mix(in srgb, ${meta.color} 15%, var(--surface))`
                  : 'var(--surface-2)',
                color: active ? meta.color : 'var(--ink-2)',
              }}
            >
              {meta.label}
            </button>
          );
        })}
      </div>

      {rows.length === 0 ? (
        <div className="hint" style={{ padding: '12px 0', textAlign: 'center' }}>
          No eligible players (need at least {PER90_MIN_MINUTES} minutes with a {chosen.short} contribution).
        </div>
      ) : (
        <RankBars
          color={chosen.color}
          rows={rows.map((r) => ({
            name: r.name,
            value: r.perNinety,
            sub: `${r.raw} ${metric === 'goals' ? 'G' : metric === 'assists' ? 'A' : 'G+A'} · ${formatMinutes(r.minutes)} · ${r.position ?? '—'}`,
          }))}
        />
      )}
    </SectionCard>
  );
}

/* ─── FM stat leaders — FM's own per-player match numbers ─────────────── */

const FM_LEADER_MIN_MINUTES = 270;

type FmStatTotals = { players: Array<PlayerTotals & { matches: number; minutes: number }>; team?: TeamSeasonFmStats | null };

function useFmStatTotals(seasonId: number) {
  return useFetch<FmStatTotals>(`/api/seasons/${seasonId}/fm-stat-totals`);
}

function FmLeadersSection({ seasonId }: { seasonId: number }) {
  const { data } = useFmStatTotals(seasonId);
  const players = data?.players ?? [];
  // Only the boards some player has numbers for.
  const metrics = React.useMemo(
    () => LEADER_METRICS.filter((m) => players.some((p) => (p.totals[m.key]?.total ?? 0) > 0)),
    [players],
  );
  const [metricId, setMetricId] = React.useState<string>('kp');
  const [by, setBy] = React.useState<'total' | 'per90'>('total');
  const metric = metrics.find((m) => m.id === metricId) ?? metrics[0];
  const rows = React.useMemo(() => (metric ? statLeaders(players, metric.key, by, FM_LEADER_MIN_MINUTES) : []), [players, metric, by]);
  if (!metric) return null;
  const fmt = (v: number) => Number(v.toFixed(metric.decimals));
  const chip = (active: boolean): React.CSSProperties => ({
    padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, cursor: 'pointer',
    border: active ? '1px solid var(--accent-strong, var(--accent))' : '1px solid var(--line)',
    background: active ? 'color-mix(in srgb, var(--accent) 15%, var(--surface))' : 'var(--surface-2)',
    color: active ? 'var(--accent-strong, var(--accent))' : 'var(--ink-2)',
  });
  return (
    <SectionCard
      title="FM stat leaders"
      meta={`FM's own numbers · ${players.length} player${players.length === 1 ? '' : 's'}${by === 'per90' ? ` · per 90 needs ${FM_LEADER_MIN_MINUTES} min` : ''}`}
      span
    >
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {metrics.map((m) => (
          <button key={m.id} type="button" onClick={() => setMetricId(m.id)} aria-pressed={m.id === metric.id} style={chip(m.id === metric.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {(['total', 'per90'] as const).map((b) => (
          <button key={b} type="button" onClick={() => setBy(b)} aria-pressed={by === b} style={chip(by === b)}>
            {b === 'total' ? 'Total' : 'Per 90'}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="hint" style={{ padding: '12px 0', textAlign: 'center' }}>
          {by === 'per90' ? `No one has ${FM_LEADER_MIN_MINUTES} minutes with this number yet.` : 'No numbers yet.'}
        </div>
      ) : (
        <RankBars
          unit={metric.unit ? ` ${metric.unit}` : ''}
          rows={rows.map((r) => ({
            name: r.name,
            value: by === 'per90' ? fmt(r.per90 as number) : fmt(r.total),
            sub: `${by === 'per90' ? `${fmt(r.total)} total` : r.per90 != null ? `${fmt(r.per90)} / 90` : '—'} · ${r.matches} match${r.matches === 1 ? '' : 'es'} · ${formatMinutes(r.minutes)}`,
          }))}
        />
      )}
      <p style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 8 }}>
        From matches with FM&apos;s player numbers — the report&apos;s Player Stats screen (INS on each of its tabs).
      </p>
    </SectionCard>
  );
}

/* ─── FM per 90 · two players on a radar ─────────────────────────────── */

const RADAR_A = 'var(--accent-strong, var(--accent))';
const RADAR_B = 'var(--ink-2)';

function FmCompareSection({ seasonId }: { seasonId: number }) {
  const { data } = useFmStatTotals(seasonId);
  const players = data?.players ?? [];
  // The defaults are the two outfield regulars — a keeper's radar is mostly empty.
  const byMinutes = React.useMemo(
    () => [...players].sort((x, y) => Number((x.totals.TotalSaves?.total ?? 0) > 0) - Number((y.totals.TotalSaves?.total ?? 0) > 0) || y.minutes - x.minutes),
    [players],
  );
  const options = React.useMemo(
    () => [...players].sort((x, y) => x.name.localeCompare(y.name)).map((p) => ({ value: p.name, label: p.name })),
    [players],
  );
  const [a, setA] = React.useState('');
  const [b, setB] = React.useState('');
  const nameA = players.some((p) => p.name === a) ? a : byMinutes[0]?.name ?? '';
  const nameB = players.some((p) => p.name === b) ? b : byMinutes.find((p) => p.name !== nameA)?.name ?? '';
  const axes = React.useMemo(() => compareRadar(players, nameA, nameB, undefined, FM_LEADER_MIN_MINUTES), [players, nameA, nameB]);
  if (players.length < 2 || axes.length < 3) return null;
  const pa = players.find((p) => p.name === nameA);
  const pb = players.find((p) => p.name === nameB);
  const selStyle = 'h-9 text-xs px-2.5 rounded-lg bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]';
  const fmt = (v: number | null, d: number) => (v == null ? '—' : v.toFixed(d));
  return (
    <SectionCard title="FM per 90 · head to head" meta={`ring = squad best (${FM_LEADER_MIN_MINUTES}+ min)`} span>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 6 }}>
        <Select value={nameA} onChange={setA} className={`${selStyle} w-full`} options={options} />
        <Select value={nameB} onChange={setB} className={`${selStyle} w-full`} options={options} />
      </div>
      <div style={{ display: 'flex', gap: 14, justifyContent: 'center', fontSize: 11, color: 'var(--ink-2)', marginBottom: 2 }}>
        {[[nameA, RADAR_A, false, pa], [nameB, RADAR_B, true, pb]].map(([n, c, dashed, p]) => (
          <span key={String(dashed)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <svg width="18" height="8" aria-hidden><line x1="1" y1="4" x2="17" y2="4" stroke={c as string} strokeWidth="2" strokeDasharray={dashed ? '4 3' : undefined} /></svg>
            <b style={{ color: 'var(--ink)' }}>{n as string}</b>
            <span style={{ color: 'var(--ink-3)' }}>{formatMinutes((p as FmStatTotals['players'][number] | undefined)?.minutes ?? 0)}</span>
          </span>
        ))}
      </div>
      <FmRadar axes={axes} nameA={nameA} nameB={nameB} />
      <div style={{ marginTop: 4 }}>
        {axes.map((x) => (
          <div key={x.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, padding: '5px 0', borderTop: '1px solid var(--line-soft)' }}>
            <b className="fmx-num" style={{ textAlign: 'right', fontSize: 14, color: cmpTone(x.a, x.b) }}>{fmt(x.a, x.decimals)}</b>
            <span style={{ fontSize: 9, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '.06em', textAlign: 'center', minWidth: 110 }}>{x.label}</span>
            <b className="fmx-num" style={{ fontSize: 14, color: cmpTone(x.b, x.a) }}>{fmt(x.b, x.decimals)}</b>
          </div>
        ))}
      </div>
      <p style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 8 }}>
        Per 90 over the minutes of matches with FM&apos;s player numbers. Each spoke runs to the squad&apos;s best; — = under 90 minutes.
      </p>
    </SectionCard>
  );
}

/** The bigger of the two reads in ink, the smaller muted, a tie in between. */
function cmpTone(v: number | null, other: number | null): string {
  if (v == null) return 'var(--ink-4)';
  const o = other ?? -1;
  return v > o ? 'var(--ink)' : v < o ? 'var(--ink-3)' : 'var(--ink-2)';
}

/** A plain SVG radar: rings at 25/50/75/100% of the squad best, one
 *  spoke per axis; player A filled, player B a dashed outline. */
function FmRadar({ axes, nameA, nameB }: { axes: RadarAxis[]; nameA: string; nameB: string }) {
  const W = 440, H = 290, cx = W / 2, cy = H / 2 + 4, R = 98;
  const ang = (i: number) => -Math.PI / 2 + (i / axes.length) * Math.PI * 2;
  const pt = (i: number, pct: number) => [cx + Math.cos(ang(i)) * R * (pct / 100), cy + Math.sin(ang(i)) * R * (pct / 100)] as const;
  const poly = (pcts: number[]) => pcts.map((p, i) => pt(i, p).map((n) => n.toFixed(1)).join(',')).join(' ');
  const [hover, setHover] = React.useState<number | null>(null);
  const series = [
    { key: 'a', name: nameA, color: RADAR_A, pcts: axes.map((x) => x.aPct), vals: axes.map((x) => x.a), dashed: false },
    { key: 'b', name: nameB, color: RADAR_B, pcts: axes.map((x) => x.bPct), vals: axes.map((x) => x.b), dashed: true },
  ];
  const h = hover != null ? axes[hover] : null;
  return (
    <div style={{ maxWidth: 460, margin: '0 auto' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Per 90 radar: ${nameA} vs ${nameB}`}>
        {[25, 50, 75, 100].map((r) => (
          <polygon key={r} points={poly(axes.map(() => r))} fill="none" stroke="var(--line-soft)" strokeWidth={r === 100 ? 1.2 : 1} />
        ))}
        {axes.map((x, i) => {
          const [ex, ey] = pt(i, 100);
          const [lx, ly] = pt(i, 122);
          const c = Math.cos(ang(i));
          return (
            <g key={x.id}>
              <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--line-soft)" strokeWidth={1} />
              <text x={lx} y={ly} fontSize={10.5} fill={hover === i ? 'var(--ink)' : 'var(--ink-3)'} textAnchor={Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end'} dominantBaseline="middle">
                {x.label}
              </text>
            </g>
          );
        })}
        {series.map((s) => (
          <polygon key={s.key} points={poly(s.pcts)} fill={s.dashed ? 'none' : 'color-mix(in srgb, var(--accent) 18%, transparent)'} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />
        ))}
        {series.map((s) => s.pcts.map((p, i) => {
          if (s.vals[i] == null) return null;
          const [x, y] = pt(i, p);
          return <circle key={`${s.key}${i}`} cx={x} cy={y} r={4} fill={s.dashed ? 'var(--surface)' : s.color} stroke={s.dashed ? s.color : 'var(--surface)'} strokeWidth={2} />;
        }))}
        {/* Hit targets: a wedge-sized circle on each spoke. */}
        {axes.map((x, i) => {
          const [hx, hy] = pt(i, 70);
          return <circle key={`hit${x.id}`} cx={hx} cy={hy} r={30} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)} />;
        })}
      </svg>
      {/* The hovered spoke's numbers, on a line of its own so it never covers a label. */}
      <div style={{ minHeight: 18, textAlign: 'center', fontSize: 11, color: 'var(--ink-3)' }}>
        {h ? (
          <>
            <b style={{ color: 'var(--ink)' }}>{h.label}</b> per 90 · {nameA} <b style={{ color: 'var(--ink)' }}>{h.a == null ? '—' : h.a.toFixed(h.decimals)}</b>
            {' · '}{nameB} <b style={{ color: 'var(--ink)' }}>{h.b == null ? '—' : h.b.toFixed(h.decimals)}</b> · squad best {h.best.toFixed(h.decimals)}
          </>
        ) : 'Point at a spoke for its numbers'}
      </div>
    </div>
  );
}

/* ─── FM numbers · the whole team over the season ─────────────────────── */

function FmTeamStatsSection({ seasonId }: { seasonId: number }) {
  const { data } = useFmStatTotals(seasonId);
  const team = data?.team;
  if (!team) return null;
  return (
    <SectionCard title="FM team numbers" meta={`per game · season · ${team.matches} match${team.matches === 1 ? '' : 'es'}`} span>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
        {team.groups.map((g) => (
          <KpiTile key={g.group} noPadding className="overflow-hidden">
            <div className="flex items-center justify-between px-2.5 pt-2">
              <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{g.group}</p>
              <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-4)]">per game · season</p>
            </div>
            <ul className="divide-y divide-[color:var(--line-soft)] mt-1">
              {g.items.map((it) => (
                <li key={it.key} className="flex items-center justify-between gap-2 px-2.5 py-1">
                  <span className="text-[11.5px] text-[color:var(--ink-2)] truncate">{it.label}</span>
                  <span className="text-[11.5px] tabular-nums whitespace-nowrap">
                    <b className="text-[color:var(--ink)]">{it.perGame}</b>
                    <span className="text-[color:var(--ink-3)]"> · {it.total}</span>
                  </span>
                </li>
              ))}
            </ul>
          </KpiTile>
        ))}
      </div>
      <p style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 8 }}>
        Our players&apos; FM numbers added up — from matches whose Player Stats screen was sent (INS on each tab). A player the screen left out isn&apos;t counted.
      </p>
    </SectionCard>
  );
}

/** 1267 → "14h 7m" or "1267 min" depending on whether an hourly figure
 *  reads more naturally. For a stats panel the "min" form keeps the
 *  numbers aligned, so stick with that. */
function formatMinutes(min: number): string {
  const whole = Math.max(0, Math.round(min));
  return `${whole} min`;
}

/* ─── Player milestones (#26) ─────────────────────────────────────────── */

type PlayerMilestone = {
  player: string;
  label: string;
  detail: string;
  achieved: boolean;
};

function PlayerMilestonesSection({ players }: { players: PlayerForPosition[] }) {
  const items: PlayerMilestone[] = [];
  for (const p of players) {
    // Goals milestones
    for (const target of [50, 30, 20, 10, 5]) {
      if (p.goals >= target) {
        items.push({
          player: p.name,
          label: `${target} goals`,
          detail: `${p.goals} this season`,
          achieved: true,
        });
        break;
      }
    }
    // Assists milestones
    for (const target of [20, 10, 5]) {
      if ((p.assists ?? 0) >= target) {
        items.push({
          player: p.name,
          label: `${target} assists`,
          detail: `${p.assists ?? 0} this season`,
          achieved: true,
        });
        break;
      }
    }
  }
  // Sort by achievement size (use the numeric prefix of the label).
  items.sort((a, b) => {
    const an = parseInt(a.label, 10) || 0;
    const bn = parseInt(b.label, 10) || 0;
    return bn - an;
  });
  if (items.length === 0) return null;
  return (
    <SectionCard title="Player milestones" meta="this season" span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.slice(0, 8).map((m, i) => (
          <div
            key={`${m.player}-${m.label}-${i}`}
            style={{ display: 'flex', gap: 11, alignItems: 'center', padding: '8px 11px', background: 'var(--surface-2)', borderRadius: 11 }}
          >
            <Crest name={m.player} size={30} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{m.label}</div>
              <div style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>{m.player} · {m.detail}</div>
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

/* ─── League projection (#32) ─────────────────────────────────────────── */

function detectLeagueName(matches: MatchForRivals[]): string | null {
  if (matches.length === 0) return null;
  const counts = new Map<string, number>();
  for (const m of matches) {
    if (LEAGUE_COMPETITIONS.has(m.competition)) {
      counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let max = 0;
  for (const [c, n] of counts) {
    if (n > max) {
      max = n;
      best = c;
    }
  }
  return best;
}

function LeagueProjectionSection({
  matches,
  leagueSnapshots,
  teamName,
}: {
  matches: MatchForRivals[];
  leagueSnapshots?: LeagueSnapshot[] | null;
  teamName?: string | null;
}) {
  const leagueName = detectLeagueName(matches);
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : null;
  const leagueMatches = leagueName
    ? matches.filter((m) => m.competition === leagueName)
    : [];
  if (!leagueName || leagueMatches.length === 0) return null;
  // Source of truth for the current standing: the freshest league-table
  // row, when one has been uploaded. The matches array can drift from the
  // table if competition tags are off or a deduction has been applied —
  // the table is what FM itself ranks teams by.
  const row = pickUserLeagueRow(leagueSnapshots ?? null, teamName ?? null);
  const played = row?.matches_played ?? leagueMatches.length;
  if (played === 0) return null;
  const pts = row?.points ?? (leagueMatches.filter((m) => m.goals_for > m.goals_against).length * 3
    + leagueMatches.filter((m) => m.goals_for === m.goals_against).length);
  const ppm = played > 0 ? pts / played : 0;
  const totalMatches = fmt?.totalMatches ?? played;
  const remaining = Math.max(0, totalMatches - played);
  const projectedPts = Math.round(pts + ppm * remaining);
  return (
    <SectionCard title="League projection" meta="full season" span>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
        <BigStat value={projectedPts} caption={`projected pts · now ${pts}`} tone="accent" />
        <div style={{ textAlign: 'right' }}>
          <div className="fmx-num" style={{ fontWeight: 800, fontSize: 15 }}>{ppm.toFixed(2)}</div>
          <div style={{ fontSize: 10, color: 'var(--ink-3)' }}>ppg pace</div>
        </div>
      </div>
      <div className="bar"><i style={{ width: `${Math.min(100, (played / totalMatches) * 100)}%` }} /></div>
      <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 6, fontWeight: 600 }}>
        {played} of {totalMatches} {leagueName} games played
      </div>
    </SectionCard>
  );
}
