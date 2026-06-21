import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { usePreferences } from '../hooks/PreferencesProvider';
import { PlayingStyleCard } from '../components/PlayingStyleCard';
import { persistLocal } from '../lib/persist';
import { Ring, Pill, FormDots, Spark } from '../components/StatsKit';
import {
  seasonVerdict,
  headlineMetrics,
  summaryStandouts,
  recordOf,
  formOf,
  longestWinStreak,
  topScorer,
} from '../lib/statsSections';
import {
  GoalPartnershipsSection,
  type PartnershipMatch,
} from './GoalPartnershipsSection';
import type { LeagueSnapshot } from './LeagueTableSection';
import { LEAGUE_FORMATS } from '@/src/leagues';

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
  venue: 'home' | 'away';
  match_date: string | null;
  /** Optional fields the new analytic sections need. SaveScope already
   *  passes the full match objects, the types stay optional so anything
   *  built on a thinner projection still type-checks. */
  opponent_manager?: string | null;
  possession?: number;
  xg?: number;
  pass_accuracy?: number;
  total_shots?: number;
  clear_cut_chances?: number;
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

const STAT_CATEGORY_IDS = STAT_CATEGORIES.map((c) => c.id);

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
  attack: 'playingStyleCat',
  defence: 'playingStyleCat',
  timing: 'playingStyleCat',
  goalSource: 'playingStyleCat',
  tacticalDna: 'playingStyleCat',
  redCardImpact: 'playingStyleCat',
  // 🎯 Players · Goals — contribution
  goalContributions: 'playersCat',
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
function readStatsView(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(STATS_VIEW_KEY) : null;
  } catch {
    return null;
  }
}

type CatMeta = { id: StatCategoryId; label: string; emoji: string; count: number };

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
}: StatisticsProps) {
  const { advanced } = usePreferences();
  const [view, setViewRaw] = React.useState<'summary' | StatCategoryId>(() => {
    const saved = readStatsView();
    return saved && (saved === 'summary' || STAT_CATEGORY_IDS.includes(saved as StatCategoryId))
      ? (saved as 'summary' | StatCategoryId)
      : 'summary';
  });
  const setView = React.useCallback((v: 'summary' | StatCategoryId) => {
    setViewRaw(v);
    persistLocal(STATS_VIEW_KEY, v);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (!teamStats || teamStats.matches_played === 0) {
    return (
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
        <KpiTile>
          <EmptyState
            icon={<span>📊</span>}
            title="No statistics yet"
            description="Upload a match in the legacy app to populate this season's advanced metrics."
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
      matches && matches.length > 0 ? (
        <SectionBlock title="Home vs Away">
          <HomeAwaySection matches={matches} />
        </SectionBlock>
      ) : null,
    perfMonth: () =>
      matches && matches.length > 0 ? (
        <SectionBlock
          title="Performance by month"
          meta={`${countMonths(matches)} ${countMonths(matches) === 1 ? 'month' : 'months'}`}
        >
          <PerformanceByMonthSection matches={matches} />
        </SectionBlock>
      ) : null,
    perCompetition: () =>
      matches && new Set(matches.map((m) => m.competition || 'Other')).size > 1 ? (
        <SectionBlock title="By competition" meta={`${new Set(matches.map((m) => m.competition || 'Other')).size} comps`}>
          <PerCompetitionSection matches={matches} />
        </SectionBlock>
      ) : null,
    winMargin: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Winning margins" meta="how games are decided">
          <WinningMarginSection matches={matches} />
        </SectionBlock>
      ) : null,
    resultRates: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Result rates" meta="clean sheets · BTTS">
          <ResultRatesSection matches={matches} />
        </SectionBlock>
      ) : null,
    goalSource: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as PartnershipMatch[] | undefined;
      return rich && rich.some((m) => (m.goal_events ?? []).length > 0) ? (
        <SectionBlock title="Goal source" meta="open play · penalty">
          <GoalSourceSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    goalsByPosition: () =>
      players && players.some((p) => p.goals > 0) ? (
        <SectionBlock
          title="Goals by position"
          meta={`${players.reduce((s, p) => s + p.goals, 0)} scored`}
        >
          <GoalsByPositionSection players={players} />
        </SectionBlock>
      ) : null,
    timing: () =>
      goalTiming && goalsTotal > 0 ? (
        <SectionBlock title="Goal timing" meta={`${goalsTotal} goals`}>
          <GoalTimingChart timing={goalTiming} />
        </SectionBlock>
      ) : null,
    attack: () => (
      <SectionBlock title="Attack & build-up">
        <AttackPanel teamStats={teamStats} />
      </SectionBlock>
    ),
    defence: () => (
      <SectionBlock title="Defence & discipline">
        <DefencePanel teamStats={teamStats} />
      </SectionBlock>
    ),
    fixtureCongestion: () =>
      matches && matches.filter((m) => m.match_date).length >= 3 ? (
        <SectionBlock title="Fixture congestion" meta="form by rest days">
          <FixtureCongestionSection matches={matches} />
        </SectionBlock>
      ) : null,
    redCardImpact: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.red_cards ?? 0) > 0)) ? (
        <SectionBlock title="Red-card impact" meta="results with vs without">
          <RedCardImpactSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    timeline: () =>
      matches && matches.length > 0 ? (
        <SectionBlock
          title="Season timeline"
          meta={`${matches.filter((m) => m.match_date).length} dated`}
        >
          <SeasonTimelineSection matches={matches} />
        </SectionBlock>
      ) : null,
    milestones: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Season milestones">
          <SeasonMilestonesSection matches={matches} players={players ?? []} />
        </SectionBlock>
      ) : null,
    halfSeason: () =>
      matches && matches.length >= 4 ? (
        <SectionBlock title="Half-season comparison">
          <HalfSeasonComparisonSection matches={matches} />
        </SectionBlock>
      ) : null,
    leagueProjection: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="League projection">
          <LeagueProjectionSection matches={matches} />
        </SectionBlock>
      ) : null,
    goalsProjection: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Goals projection" meta="full-season pace">
          <GoalsProjectionSection matches={matches} />
        </SectionBlock>
      ) : null,
    outcomeProjection: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Outcome projection" meta="projected W-D-L">
          <OutcomeProjectionSection matches={matches} />
        </SectionBlock>
      ) : null,
    topScorerPace: () =>
      players && players.length > 0 && matches && matches.length > 0 ? (
        <SectionBlock title="Top-scorer pace" meta="goals on pace">
          <TopScorerPaceSection players={players} matches={matches} />
        </SectionBlock>
      ) : null,
    xgProjection: () =>
      matches && matches.some((m) => (m.xg ?? 0) > 0) ? (
        <SectionBlock title="xG projection" meta="finishing sustainability">
          <XgProjectionSection matches={matches} />
        </SectionBlock>
      ) : null,
    leagueAnalysis: () =>
      matches && matches.length > 0 && leagueSnapshots && leagueSnapshots.length > 0 ? (
        <SectionBlock title="League analysis" meta="by table zone">
          <LeagueAnalysisSection
            matches={matches}
            snapshots={leagueSnapshots}
            teamName={teamName ?? null}
          />
        </SectionBlock>
      ) : null,
    positionTimeline: () =>
      matches && leagueSnapshots && leagueSnapshots.length >= 2 ? (
        <SectionBlock title="League position" meta="matchday by matchday">
          <PositionTimelineSection snapshots={leagueSnapshots} teamName={teamName ?? null} />
        </SectionBlock>
      ) : null,
    strengthOfSchedule: () =>
      matches && matches.length > 0 && leagueSnapshots && leagueSnapshots.length > 0 ? (
        <SectionBlock title="Strength of schedule" meta="form by opponent tier">
          <StrengthOfScheduleSection matches={matches} snapshots={leagueSnapshots} teamName={teamName ?? null} />
        </SectionBlock>
      ) : null,
    rollingForm: () =>
      matches && matches.filter((m) => m.match_date).length >= 5 ? (
        <SectionBlock title="Rolling form" meta="5-match PPG">
          <RollingFormSection matches={matches} />
        </SectionBlock>
      ) : null,
    xgAnalysis: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="xG analysis" meta="xG vs actual">
          <XgAnalysisSection matches={matches} />
        </SectionBlock>
      ) : null,
    momentum: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Momentum" meta="last 5 matches">
          <MomentumSection matches={matches} />
        </SectionBlock>
      ) : null,
    goalContributions: () =>
      players && players.length > 0 ? (
        <SectionBlock title="Goal contributions" meta="G + A">
          <GoalContributionsSection players={players} />
        </SectionBlock>
      ) : null,
    decisiveness: () =>
      players && players.length > 0 ? (
        <SectionBlock title="Decisiveness" meta="G+A per appearance">
          <DecisivenessSection players={players} />
        </SectionBlock>
      ) : null,
    multiGoal: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.goals ?? 0) >= 2)) ? (
        <SectionBlock title="Multi-goal games" meta="braces & hat-tricks">
          <MultiGoalGamesSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    squadReliance: () =>
      players && players.some((p) => (p.goals ?? 0) > 0) ? (
        <SectionBlock title="Squad reliance" meta="goal concentration">
          <SquadRelianceSection players={players} />
        </SectionBlock>
      ) : null,
    ratingConsistency: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.length > 0 ? (
        <SectionBlock title="Rating consistency" meta="lowest volatility">
          <RatingConsistencySection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    penaltySpecialists: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as PartnershipMatch[] | undefined;
      return rich && rich.some((m) => (m.goal_events ?? []).some((g) => g.is_penalty)) ? (
        <SectionBlock title="Penalty specialists" meta="spot-kick goals">
          <PenaltySpecialistsSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    disciplineTable: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.yellow_cards ?? 0) + (p.red_cards ?? 0) > 0)) ? (
        <SectionBlock title="Discipline" meta="cards per game">
          <DisciplineTableSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    youthImpact: () => {
      const ref = matches && matches.length > 0
        ? matches.reduce((mx, m) => (m.match_date && m.match_date > mx ? m.match_date : mx), '') || null
        : null;
      return players && players.some((p) => !!p.is_youth) ? (
        <SectionBlock title="Academy & youth" meta="graduates' impact">
          <YouthImpactSection players={players} refDate={ref} />
        </SectionBlock>
      ) : null;
    },
    playerMilestones: () =>
      players && players.length > 0 ? (
        <SectionBlock title="Player milestones" meta="this season">
          <PlayerMilestonesSection players={players} />
        </SectionBlock>
      ) : null,
    ratingsHistogram: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => (m.player_stats ?? []).some((p) => (p.rating ?? 0) > 0)) ? (
        <SectionBlock title="Ratings distribution" meta="all match ratings">
          <RatingsHistogramSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    hotPlayers: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.length > 0 ? (
        <SectionBlock title="Hot players" meta="last 5 matches">
          <HotPlayersSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    powerRankings: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.length > 0 ? (
        <SectionBlock title="Power rankings" meta="form vs season">
          <PowerRankingsSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    comparePlayers: () =>
      players && players.length >= 2 ? (
        <SectionBlock title="Compare players" meta="head to head">
          <ComparePlayersSection players={players} />
        </SectionBlock>
      ) : null,
    tacticalDna: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.length > 0 ? (
        <SectionBlock title="Tactical DNA" meta="playing identity">
          <TacticalDnaSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    dominance: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Dominance index">
          <DominanceIndexSection matches={matches} />
        </SectionBlock>
      ) : null,
    seasonStreaks: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Season streaks" meta="longest runs">
          <SeasonStreaksSection matches={matches} />
        </SectionBlock>
      ) : null,
    seasonHighs: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Season highs" meta="biggest results">
          <SeasonHighsSection matches={matches} />
        </SectionBlock>
      ) : null,
    impact: () =>
      players && players.length > 0 && matches && matches.length > 0 ? (
        <SectionBlock title="Impact score">
          <ImpactScoreSection players={players} matches={matches} />
        </SectionBlock>
      ) : null,
    rivalManager: () =>
      matches && matches.some((m) => m.opponent_manager) ? (
        <SectionBlock title="Rival managers">
          <RivalManagerSection matches={matches} />
        </SectionBlock>
      ) : null,
    partnerships: () =>
      matchesWithGoals && matchesWithGoals.length > 0 ? (
        <SectionBlock title="Goal partnerships">
          <GoalPartnershipsSection
            matches={matchesWithGoals}
            shirtByName={shirtByName}
          />
        </SectionBlock>
      ) : null,
    squadUsage: () =>
      players && players.length > 0 ? (
        <SectionBlock title="Squad usage" meta="appearances by zone">
          <SquadUsageSection players={players} />
        </SectionBlock>
      ) : null,
    lineupCore: () =>
      players && players.some((p) => (p.matches_played ?? 0) > 0) ? (
        <SectionBlock title="Lineup core" meta="the regulars">
          <LineupCoreSection players={players} />
        </SectionBlock>
      ) : null,
    topCreators: () =>
      players && players.some((p) => (p.assists ?? 0) > 0) ? (
        <SectionBlock title="Top creators" meta="assist leaders">
          <TopCreatorsSection players={players} />
        </SectionBlock>
      ) : null,
    rivals: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Rivals" meta={`${countOpponents(matches)} faced`}>
          <RivalsSection matches={matches} />
        </SectionBlock>
      ) : null,
    formationsFaced: () => {
      const rich = (matchesWithGoals ?? matches) as unknown as RichMatch[] | undefined;
      return rich && rich.some((m) => m.opponent_formation) ? (
        <SectionBlock title="Formations faced" meta="record vs shape">
          <FormationsFacedSection matches={rich} />
        </SectionBlock>
      ) : null;
    },
    bogeyTeams: () =>
      matches && matches.length > 0 ? (
        <SectionBlock title="Bogey teams" meta="toughest opponents">
          <BogeyTeamsSection matches={matches} />
        </SectionBlock>
      ) : null,
    stadiums: () =>
      stadiumStats && stadiumStats.length > 0 ? (
        <SectionBlock title="Stadiums" meta={`${stadiumStats.length} visited`}>
          <StadiumsSection
            stadiums={stadiumStats}
            fortress={fortress ?? null}
            mostGoalsStadium={mostGoalsStadium ?? null}
            mostCSStadium={mostCSStadium ?? null}
          />
        </SectionBlock>
      ) : null,
  };

  // Build the node list for every category once. PlayingStyleCard isn't one of
  // the 53 sections — it's the playing-style identity card, so it now leads its
  // category instead of sitting on the always-visible top strip it used to.
  const playingStyleLead: React.ReactNode = (
    <section key="__playingStyleLead">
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

  // A persisted category that no longer has data falls back to the summary.
  const activeCat = view !== 'summary' ? cats.find((c) => c.id === view) : undefined;
  const effectiveView: 'summary' | StatCategoryId = view === 'summary' || activeCat ? view : 'summary';

  return (
    <div className="fmstats max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
      <div className="md:grid md:grid-cols-[210px_1fr] md:gap-6">
        <StatsSidebar cats={cats} view={effectiveView} onView={setView} totalCount={totalCount} />
        <div className="min-w-0">
          {effectiveView === 'summary' ? (
            <SummaryView
              teamStats={teamStats}
              matches={matches ?? []}
              players={players ?? []}
              cats={cats}
              totalCount={totalCount}
              onView={setView}
            />
          ) : (
            <CategoryView
              cat={activeCat as CatMeta}
              cats={cats}
              nodes={categoryNodes[effectiveView as StatCategoryId]}
              onView={setView}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════ Redesigned shell: Summary · category grid · sidebar ═══════════
   The 53 section components are unchanged — this layer reorganises navigation
   around them (a Summary screen + tappable category cards + a desktop sidebar),
   per the design handoff. Category interiors stay single-column for now; their
   cards get re-skinned into the StatsKit grid category-by-category. */

const TINY = 18;

/* ── desktop sidebar (hidden on mobile) ── */
function StatsSidebar({
  cats,
  view,
  onView,
  totalCount,
}: {
  cats: CatMeta[];
  view: 'summary' | StatCategoryId;
  onView: (v: 'summary' | StatCategoryId) => void;
  totalCount: number;
}) {
  return (
    <aside className="hidden md:block">
      <div className="st-side rounded-2xl">
        <div className="px-1.5 pb-4">
          <div className="font-bold text-sm text-[color:var(--ink)]">Statistics</div>
          <div className="text-[11px] text-[color:var(--ink-3)]">{totalCount} stats</div>
        </div>
        <div className="st-sidenav">
          <button className={view === 'summary' ? 'on' : ''} onClick={() => onView('summary')}>
            <span aria-hidden>✦</span>Summary
          </button>
          <div style={{ height: 1, background: 'var(--line-soft)', margin: '8px 4px' }} />
          {cats.map((c) => (
            <button key={c.id} className={c.id === view ? 'on' : ''} onClick={() => onView(c.id)}>
              <span aria-hidden>{c.emoji}</span>
              {c.label}
              <span className="ct">{c.count}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}

/* ── summary screen ── */
function SummaryView({
  teamStats,
  matches,
  players,
  cats,
  totalCount,
  onView,
}: {
  teamStats: StatisticsTeam;
  matches: MatchForRivals[];
  players: PlayerForPosition[];
  cats: CatMeta[];
  totalCount: number;
  onView: (v: 'summary' | StatCategoryId) => void;
}) {
  const verdict = seasonVerdict(matches);
  const headline = headlineMetrics({
    average_possession: teamStats.average_possession,
    xg: teamStats.xg,
    shot_conversion: teamStats.shot_conversion,
    oppda: teamStats.oppda,
  });
  const standouts = summaryStandouts(matches, players);

  return (
    <div className="fmx-stack">
      <VerdictHero verdict={verdict} />

      <section>
        <div className="st-lab mb-2">Headline metrics</div>
        <div className="hl4">
          {headline.map((m) => (
            <div className="card hc rounded-xl border border-[color:var(--line-soft)]" key={m.key}>
              <div className="l">{m.label}</div>
              <div className="v" style={m.accent ? { color: 'var(--accent)' } : undefined}>{m.value}</div>
            </div>
          ))}
        </div>
      </section>

      {standouts.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between mb-2">
            <div className="st-lab">Standouts this season</div>
            <span className="text-[10.5px] font-bold text-[color:var(--accent)]">from {totalCount} stats →</span>
          </div>
          <div className="stand-grid">
            {standouts.map((s, i) => (
              <button
                type="button"
                className="card stand fmx-press rounded-2xl border border-[color:var(--line-soft)]"
                key={i}
                onClick={() => onView(s.to as StatCategoryId)}
              >
                <div className="pin" style={{ color: s.tint }}>{s.cat}</div>
                <div className="big">{s.big}</div>
                <div className="sub">{s.sub}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="st-lab mb-2.5 mt-1">Browse all {totalCount} stats</div>
        <CatGrid cats={cats} matches={matches} players={players} teamStats={teamStats} onView={onView} />
      </section>
    </div>
  );
}

function VerdictHero({ verdict }: { verdict: ReturnType<typeof seasonVerdict> }) {
  const winColor = verdict.winPct >= 55 ? 'var(--pos)' : verdict.winPct >= 35 ? 'var(--accent)' : 'var(--neg)';
  return (
    <section className="sc verdict card rounded-2xl border border-[color:var(--line-soft)]" style={{ background: 'var(--surface)' }}>
      <Ring pct={verdict.winPct} big={`${verdict.winPct}%`} sub="WIN RATE" color={winColor} size={84} />
      <div className="verdict-r">
        <div className="st-lab">Season so far</div>
        <div className="exp verdict-rec fmx-num">{verdict.w}–{verdict.d}–{verdict.l}</div>
        <div className="verdict-pills">
          <Pill tone="w">{verdict.pts} PTS</Pill>
          <Pill tone={verdict.gd >= 0 ? 'gold' : 'l'}>{verdict.gd >= 0 ? '+' : ''}{verdict.gd} GD</Pill>
          <Pill tone="accent">{verdict.ppg.toFixed(2)} PPG</Pill>
        </div>
      </div>
    </section>
  );
}

/* ── category cards (live preview + dynamic count) ── */
function CatGrid({
  cats,
  matches,
  players,
  teamStats,
  onView,
}: {
  cats: CatMeta[];
  matches: MatchForRivals[];
  players: PlayerForPosition[];
  teamStats: StatisticsTeam;
  onView: (v: 'summary' | StatCategoryId) => void;
}) {
  return (
    <div className="catgrid">
      {cats.map((c) => {
        const preview = previewFor(c.id, matches, players, teamStats);
        return (
          <button
            type="button"
            className="card catcard fmx-press rounded-2xl border border-[color:var(--line-soft)]"
            key={c.id}
            onClick={() => onView(c.id)}
          >
            <div className="catcard-top">
              <span className="catcard-emoji" aria-hidden>{c.emoji}</span>
              <span className="catcard-n">{c.count}</span>
            </div>
            <div className="catcard-label">{c.label}</div>
            <div className="catcard-prev">{preview.el}</div>
            <div className="catcard-note">{preview.note}</div>
          </button>
        );
      })}
    </div>
  );
}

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
        el: sc ? <Pill tone="gold">⚽ {sc.name} {sc.goals}</Pill> : statEl(total),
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
        .sort((a, b) => Date.parse(a.match_date ?? '') - Date.parse(b.match_date ?? ''))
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
        el: top && (top.matches_played ?? 0) > 0 ? <Pill tone="accent">{top.name} {top.matches_played}</Pill> : statEl(players.length),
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

/* ── category view (sticky chip index + the section nodes) ── */
function CategoryView({
  cat,
  cats,
  nodes,
  onView,
}: {
  cat: CatMeta;
  cats: CatMeta[];
  nodes: Array<{ id: string; node: React.ReactNode }>;
  onView: (v: 'summary' | StatCategoryId) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <button
          type="button"
          onClick={() => onView('summary')}
          className="st-back fmx-press"
          aria-label="Back to summary"
        >
          ‹
        </button>
        <h3 className="exp text-xl font-extrabold flex items-center gap-2">
          <span aria-hidden>{cat.emoji}</span>
          {cat.label}
        </h3>
        <span className="catcard-n ml-auto">{cat.count} stats</span>
      </div>

      <div className="st-index">
        {cats.map((c) => (
          <button
            type="button"
            key={c.id}
            className={'chip' + (c.id === cat.id ? ' on' : '')}
            onClick={() => onView(c.id)}
          >
            <span aria-hidden>{c.emoji}</span> {c.label.split(' ·')[0].split(' &')[0]}
          </button>
        ))}
      </div>

      <div className="fmx-stack">
        {nodes.map(({ id, node }) => (
          <React.Fragment key={id}>{node}</React.Fragment>
        ))}
      </div>
    </div>
  );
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
  venue: 'home' | 'away';
  goals_for: number;
  goals_against: number;
  competition: string;
  possession?: number;
  opponent_formation?: string | null;
  player_stats?: RichPlayerStat[];
};

function ratingTone(r: number): string {
  // ≥7 green, 6–6.99 grey, ≤5.99 red (mirrors ratingColor() in motion.tsx).
  return r >= 7 ? 'text-[color:var(--pos)]' : r >= 6 ? 'text-[color:var(--ink-2)]' : 'text-[color:var(--neg)]';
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
  const max = Math.max(1, ...counts);
  const avg = ratings.reduce((s, r) => s + r, 0) / ratings.length;
  const pct7 = Math.round((ratings.filter((r) => r >= 7).length / ratings.length) * 100);
  return (
    <KpiTile>
      <div className="flex items-center justify-between mb-3">
        <p className="text-[11px] text-[color:var(--ink-2)]">
          Avg <span className={'font-bold ' + ratingTone(avg)}>{avg.toFixed(2)}</span>
        </p>
        <p className="text-[11px] text-[color:var(--ink-2)]">
          ≥7.0 <span className="font-bold team-text">{pct7}%</span>
        </p>
        <p className="text-[11px] text-[color:var(--ink-3)]">{ratings.length} ratings</p>
      </div>
      <div className="flex items-end gap-1.5 h-32">
        {buckets.map((b, i) => (
          <div key={b.label} className="flex-1 flex flex-col items-center justify-end gap-1">
            <span className="text-[9px] text-[color:var(--ink-3)] tabular-nums">{counts[i]}</span>
            <div
              className="w-full team-bg rounded-t"
              style={{ height: `${(counts[i] / max) * 100}%`, minHeight: counts[i] > 0 ? 2 : 0 }}
            />
            <span className="text-[9px] text-[color:var(--ink-4)]">{b.label}</span>
          </div>
        ))}
      </div>
    </KpiTile>
  );
}

function HotPlayersSection({ matches }: { matches: RichMatch[] }) {
  const last5 = [...matches]
    .sort((a, b) => new Date(b.match_date ?? 0).getTime() - new Date(a.match_date ?? 0).getTime())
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
    .slice(0, 8);
  if (rows.length === 0)
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No standout form in the last 5.</p>
      </KpiTile>
    );
  const max = rows[0].heat;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p, i) => (
          <li key={p.name} className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5">
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name}</p>
              <div className="mt-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                <div className="h-full bg-[var(--warn)] rounded-full" style={{ width: `${(p.heat / max) * 100}%` }} />
              </div>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums mt-1">
                <span className={'font-bold ' + ratingTone(p.avg)}>{p.avg.toFixed(1)}</span> avg ·{' '}
                <span className="team-text font-bold">{p.goals}G</span> {p.assists}A · {p.contrib}/5
              </p>
            </div>
            <span className="text-sm font-bold text-[color:var(--warn)] tabular-nums">{p.heat.toFixed(0)}</span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

function PowerRankingsSection({ matches }: { matches: RichMatch[] }) {
  const ordered = [...matches].sort(
    (a, b) => new Date(a.match_date ?? 0).getTime() - new Date(b.match_date ?? 0).getTime()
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
    .slice(0, 8);
  if (rows.length === 0)
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">Need 2+ matches per player.</p>
      </KpiTile>
    );
  const max = rows[0].power;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p, i) => (
          <li key={p.name} className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5">
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                {p.name}{' '}
                <span
                  className={
                    'text-[10px] ' +
                    (p.trend === 'up' ? 'text-[color:var(--pos)]' : p.trend === 'down' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink-3)]')
                  }
                >
                  {p.trend === 'up' ? '▲' : p.trend === 'down' ? '▼' : '●'}
                </span>
              </p>
              <div className="mt-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                <div className="h-full team-bg rounded-full" style={{ width: `${(p.power / max) * 100}%` }} />
              </div>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums mt-1">
                recent <span className={'font-bold ' + ratingTone(p.recentAvg)}>{p.recentAvg.toFixed(2)}</span> ·{' '}
                <span className="team-text font-bold">{p.rg}G</span> {p.ra}A in last 5
              </p>
            </div>
            <span className="text-sm font-bold team-text tabular-nums">{p.power.toFixed(0)}</span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

function ComparePlayersSection({ players }: { players: PlayerForPosition[] }) {
  const sorted = React.useMemo(() => [...players].sort((a, b) => a.name.localeCompare(b.name)), [players]);
  const [a, setA] = React.useState('');
  const [b, setB] = React.useState('');
  const p1 = players.find((p) => p.name === a);
  const p2 = players.find((p) => p.name === b);
  const rows =
    p1 && p2
      ? [
          { label: 'Goals', v1: p1.goals, v2: p2.goals },
          { label: 'Assists', v1: p1.assists ?? 0, v2: p2.assists ?? 0 },
          { label: 'Apps', v1: p1.matches_played ?? 0, v2: p2.matches_played ?? 0 },
          { label: 'Avg rating', v1: +(p1.avg_rating ?? 0).toFixed(2), v2: +(p2.avg_rating ?? 0).toFixed(2) },
        ]
      : [];
  return (
    <KpiTile>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {[
          [a, setA] as const,
          [b, setB] as const,
        ].map(([val, set], i) => (
          <select
            key={i}
            value={val}
            onChange={(e) => set(e.target.value)}
            className="bg-[#0a0a15] border border-[#1f2030] rounded-md text-[color:var(--ink)] text-xs p-2 focus:outline-none focus:border-[#2a2a3a]"
          >
            <option value="">Player {i + 1}</option>
            {sorted.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        ))}
      </div>
      {p1 && p2 && a !== b ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold team-text truncate">{p1.name}</span>
            <span className="text-[10px] text-[color:var(--ink-3)]">vs</span>
            <span className="text-xs font-bold text-[color:var(--neg)] truncate">{p2.name}</span>
          </div>
          {rows.map((r) => {
            const m = Math.max(r.v1, r.v2, 0.01);
            return (
              <div key={r.label}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold team-text tabular-nums">{r.v1}</span>
                  <span className="text-[10px] text-[color:var(--ink-3)] uppercase">{r.label}</span>
                  <span className="text-xs font-bold text-[color:var(--neg)] tabular-nums">{r.v2}</span>
                </div>
                <div className="flex items-center gap-1 h-1.5">
                  <div className="flex-1 flex justify-end">
                    <div className="h-full team-bg rounded-full" style={{ width: `${(r.v1 / m) * 100}%` }} />
                  </div>
                  <div className="flex-1">
                    <div className="h-full bg-[var(--neg)] rounded-full" style={{ width: `${(r.v2 / m) * 100}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-[color:var(--ink-3)] text-center py-2">
          {a && a === b ? 'Pick two different players' : 'Select two players to compare'}
        </p>
      )}
    </KpiTile>
  );
}

function TacticalDnaSection({ matches }: { matches: RichMatch[] }) {
  const possMatches = matches.filter((m) => (m.possession ?? 0) > 0);
  const avgPoss = possMatches.length
    ? +(possMatches.reduce((s, m) => s + (m.possession ?? 0), 0) / possMatches.length).toFixed(1)
    : 0;
  const style = avgPoss > 55 ? 'Dominant' : avgPoss >= 45 ? 'Balanced' : 'Counter-attack';
  const rec = (ms: RichMatch[]) => ({
    w: ms.filter((m) => m.goals_for > m.goals_against).length,
    d: ms.filter((m) => m.goals_for === m.goals_against).length,
    l: ms.filter((m) => m.goals_for < m.goals_against).length,
  });
  const home = rec(matches.filter((m) => m.venue === 'home'));
  const away = rec(matches.filter((m) => m.venue === 'away'));
  const homeN = matches.filter((m) => m.venue === 'home').length;
  const awayN = matches.filter((m) => m.venue === 'away').length;
  const formMap: Record<string, { w: number; d: number; l: number; n: number }> = {};
  matches.forEach((m) => {
    const f = m.opponent_formation;
    if (!f) return;
    if (!formMap[f]) formMap[f] = { w: 0, d: 0, l: 0, n: 0 };
    formMap[f].n++;
    if (m.goals_for > m.goals_against) formMap[f].w++;
    else if (m.goals_for === m.goals_against) formMap[f].d++;
    else formMap[f].l++;
  });
  const formations = Object.entries(formMap)
    .filter(([, v]) => v.n >= 2)
    .sort((x, y) => y[1].w / y[1].n - x[1].w / x[1].n);
  return (
    <div className="space-y-2">
      {avgPoss > 0 && (
        <KpiTile>
          <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">Playing style</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-lg font-bold team-text">{style}</span>
            <span className="text-xs text-[color:var(--ink-2)]">{avgPoss}% avg possession</span>
          </div>
          <div className="mt-2 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
            <div className="h-full team-bg rounded-full" style={{ width: `${avgPoss}%` }} />
          </div>
        </KpiTile>
      )}
      {(homeN > 0 || awayN > 0) && (
        <div className="grid grid-cols-2 gap-2">
          <KpiTile className="!p-2.5">
            <p className="text-[9px] uppercase tracking-widest text-[color:var(--pos)]">Home</p>
            <p className="text-sm font-bold text-[color:var(--ink)] mt-0.5">
              {home.w}W {home.d}D {home.l}L
            </p>
            <p className="text-[10px] text-[color:var(--ink-3)]">{homeN} matches</p>
          </KpiTile>
          <KpiTile className="!p-2.5">
            <p className="text-[9px] uppercase tracking-widest text-[color:var(--sky)]">Away</p>
            <p className="text-sm font-bold text-[color:var(--ink)] mt-0.5">
              {away.w}W {away.d}D {away.l}L
            </p>
            <p className="text-[10px] text-[color:var(--ink-3)]">{awayN} matches</p>
          </KpiTile>
        </div>
      )}
      {formations.length > 0 && (
        <KpiTile noPadding className="overflow-hidden">
          <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] px-3 pt-2">Formations faced</p>
          <ul className="divide-y divide-[#1f2030] mt-1">
            {formations.map(([f, v]) => {
              const wr = Math.round((v.w / v.n) * 100);
              return (
                <li key={f} className="flex items-center justify-between px-3 py-2">
                  <span className="text-xs text-[color:var(--ink)] font-medium">{f}</span>
                  <span className="text-[10px] tabular-nums">
                    <span className="text-[color:var(--pos)] font-bold">{v.w}W</span>{' '}
                    <span className="text-[color:var(--ink-2)]">{v.d}D</span>{' '}
                    <span className="text-[color:var(--neg)] font-bold">{v.l}L</span>{' '}
                    <span className="team-text font-bold ml-1">{wr}%</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </KpiTile>
      )}
    </div>
  );
}

function SectionBlock({
  title,
  meta,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-2">
        <LabelTiny>{title}</LabelTiny>
        {meta && <span className="text-[10px] text-[color:var(--ink-3)]">{meta}</span>}
      </div>
      {children}
    </section>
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
  const max = Math.max(1, ...BUCKET_ORDER.map((b) => timing[b] ?? 0));

  return (
    <KpiTile>
      {/* Horizontal bars — easier to read on mobile than vertical */}
      <ul className="space-y-1.5">
        {BUCKET_ORDER.map((bucket) => {
          const value = timing[bucket] ?? 0;
          const widthPct = (value / max) * 100;
          return (
            <li key={bucket} className="flex items-center gap-2">
              <span className="text-[10px] text-[color:var(--ink-3)] w-12 tabular-nums">
                {bucket}'
              </span>
              <div className="flex-1 h-5 bg-[#0a0a15] rounded overflow-hidden">
                <div
                  className="h-full team-bg transition-[width]"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
              <span className="text-xs w-6 text-right tabular-nums font-bold text-[color:var(--ink)]">
                {value}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-3">
        When your goals were scored. Half-time breaks at the 45+ bucket;
        last bracket counts injury-time goals (90'+).
      </p>
    </KpiTile>
  );
}

/* ─── Attack panel ────────────────────────────────────────────────────── */

function AttackPanel({ teamStats }: { teamStats: StatisticsTeam }) {
  const perMatch = (n: number) =>
    teamStats.matches_played > 0
      ? (n / teamStats.matches_played).toFixed(1)
      : '0.0';

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        <Row label="Total shots" value={teamStats.total_shots} sub={`${perMatch(teamStats.total_shots)} / match`} />
        <Row
          label="On target"
          value={teamStats.total_shots_on_target}
          sub={teamStats.shots_on_target_pct ? `${teamStats.shots_on_target_pct}%` : undefined}
        />
        <Row label="Clear-cut chances" value={`${teamStats.avg_clear_cut_chances} / match`} />
        <Row label="Woodwork" value={`${teamStats.avg_woodwork} / match`} />
        <Row label="Pass accuracy" value={`${teamStats.avg_pass_accuracy}%`} />
        <Row label="Final-third passes" value={`${teamStats.avg_final_third_passes} / match`} />
        <Row
          label="Crosses"
          value={`${teamStats.total_crosses_completed} / ${teamStats.total_crosses_total}`}
          sub={teamStats.crossing_accuracy ? `${teamStats.crossing_accuracy}% accuracy` : undefined}
        />
        <Row label="Corners" value={`${teamStats.avg_corners} / match`} />
        <Row label="Offsides" value={`${teamStats.avg_offsides} / match`} />
        <Row label="Penalties won" value={teamStats.penalties_won} />
        <Row label="Penalties scored" value={teamStats.penalties_scored} />
        <Row label="Own goals" value={teamStats.total_own_goals} />
      </ul>
    </KpiTile>
  );
}

/* ─── Defence / discipline panel ──────────────────────────────────────── */

function DefencePanel({ teamStats }: { teamStats: StatisticsTeam }) {
  const goalDiff = teamStats.goals_for - teamStats.goals_against;

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        <Row label="Goals for" value={teamStats.goals_for} sub="across all comps" />
        <Row label="Goals against" value={teamStats.goals_against} />
        <Row
          label="Goal difference"
          value={(goalDiff > 0 ? '+' : '') + goalDiff}
          valueTone={goalDiff > 0 ? 'team' : goalDiff < 0 ? 'rose' : 'default'}
        />
        <Row label="Fouls / match" value={teamStats.avg_fouls} />
        <Row
          label="Yellow cards"
          value={teamStats.total_yellow_cards}
          sub={`${(teamStats.total_yellow_cards / teamStats.matches_played).toFixed(2)} / match`}
        />
        <Row
          label="Red cards"
          value={teamStats.total_red_cards}
          valueTone={teamStats.total_red_cards > 0 ? 'rose' : 'default'}
        />
      </ul>
    </KpiTile>
  );
}

/* ─── Generic row ─────────────────────────────────────────────────────── */

function Row({
  label,
  value,
  sub,
  valueTone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  valueTone?: 'default' | 'team' | 'rose';
}) {
  const valueClass =
    valueTone === 'team'
      ? 'team-text'
      : valueTone === 'rose'
        ? 'text-[color:var(--neg)]'
        : 'text-[color:var(--ink)]';
  return (
    <li className="flex items-center justify-between px-3 py-2.5 gap-3">
      <div className="min-w-0">
        <p className="text-xs text-[color:var(--ink-2)] truncate">{label}</p>
        {sub && <p className="text-[10px] text-[color:var(--ink-3)] truncate">{sub}</p>}
      </div>
      <p className={`text-sm font-bold tabular-nums shrink-0 ${valueClass}`}>{value}</p>
    </li>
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
      <p className="text-sm font-semibold text-[color:var(--ink)] truncate">{stadium}</p>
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
      {/* Stadium name */}
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] truncate">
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
            <RivalRowItem key={r.opponent} row={r} />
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

function RivalRowItem({ row }: { row: RivalRow; key?: React.Key }) {
  const wdl = `${row.wins}-${row.draws}-${row.losses}`;
  const goals = `${row.goalsFor}–${row.goalsAgainst}`;
  const winColor =
    row.winRate >= 60
      ? 'team-text'
      : row.winRate >= 40
        ? 'text-[color:var(--ink)]'
        : 'text-[color:var(--neg)]';

  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02]">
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
  const home = matches.filter((m) => m.venue === 'home');
  const away = matches.filter((m) => m.venue === 'away');
  const venue = (rows: MatchForRivals[]) => {
    const wins = rows.filter((m) => m.goals_for > m.goals_against).length;
    const draws = rows.filter((m) => m.goals_for === m.goals_against).length;
    const losses = rows.length - wins - draws;
    const gf = rows.reduce((s, m) => s + m.goals_for, 0);
    const ga = rows.reduce((s, m) => s + m.goals_against, 0);
    const winRate = rows.length > 0 ? (wins / rows.length) * 100 : 0;
    return { played: rows.length, wins, draws, losses, gf, ga, winRate };
  };
  const h = venue(home);
  const a = venue(away);
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <VenueCard label="Home" stats={h} accent="team" />
      <VenueCard label="Away" stats={a} accent="loss" />
    </div>
  );
}

function VenueCard({
  label,
  stats,
  accent,
}: {
  label: string;
  stats: { played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number };
  accent: 'team' | 'loss';
}) {
  return (
    <KpiTile>
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">{label}</p>
        <p
          className={
            'text-lg font-bold tabular-nums ' +
            (accent === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
          }
        >
          {stats.winRate.toFixed(1)}%
        </p>
      </div>
      <p className="text-sm text-[color:var(--ink)] font-bold tabular-nums">
        {stats.played}P · <span className="team-text">{stats.wins}W</span>{' '}
        {stats.draws}D <span className="text-[color:var(--neg)]">{stats.losses}L</span>
      </p>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-1 tabular-nums">
        Goals {stats.gf} – {stats.ga} ·{' '}
        {stats.played > 0 ? (stats.gf / stats.played).toFixed(2) : '0.00'} /m for ·{' '}
        {stats.played > 0 ? (stats.ga / stats.played).toFixed(2) : '0.00'} /m against
      </p>
    </KpiTile>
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
  const rows = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No dated matches yet.</p>
      </KpiTile>
    );
  }
  const max = Math.max(...rows.map((r) => r.played));
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => {
          const winRate = r.played > 0 ? (r.wins / r.played) * 100 : 0;
          return (
            <li
              key={r.key}
              className="grid grid-cols-[80px_1fr_56px] items-center gap-3 px-3 py-2.5"
            >
              <span className="text-xs font-semibold text-[color:var(--ink)] truncate">{r.label}</span>
              <div className="flex items-center gap-1 h-3">
                {Array.from({ length: r.played }).map((_, i) => {
                  const isWin = i < r.wins;
                  const isDraw = i >= r.wins && i < r.wins + r.draws;
                  return (
                    <span
                      key={i}
                      className={
                        'flex-1 h-full rounded-sm ' +
                        (isWin
                          ? 'bg-emerald-500/70'
                          : isDraw
                            ? 'bg-gray-500/70'
                            : 'bg-rose-500/70')
                      }
                      style={{ minWidth: 4, maxWidth: `${100 / max}%` }}
                    />
                  );
                })}
              </div>
              <span className="text-xs font-bold tabular-nums team-text text-right">
                {winRate.toFixed(0)}%
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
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

/* ─── Small shared stat tile (label over big value) ───────────────────── */

function MiniStat({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  tone?: 'default' | 'team' | 'neg';
}) {
  const color = tone === 'team' ? 'team-text' : tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]';
  return (
    <KpiTile className="text-center">
      <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">{label}</p>
      <p className={`text-xl font-bold tabular-nums mt-0.5 ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 tabular-nums">{sub}</p>}
    </KpiTile>
  );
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
  if (rows.length === 0) return null;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <div className="hidden md:grid grid-cols-[1fr_44px_72px_60px_56px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[#1f2030]">
        <span>Competition</span>
        <span className="text-right">P</span>
        <span className="text-right">W-D-L</span>
        <span className="text-right">GD</span>
        <span className="text-right">Win%</span>
      </div>
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => {
          const winColor = r.winRate >= 60 ? 'team-text' : r.winRate >= 40 ? 'text-[color:var(--ink)]' : 'text-[color:var(--neg)]';
          const gdColor = r.gd > 0 ? 'team-text' : r.gd < 0 ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink-2)]';
          return (
            <li key={r.comp} className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_44px_72px_60px_56px] gap-2 px-4 py-2.5 items-center">
              <div className="min-w-0">
                <p className="text-sm text-[color:var(--ink)] truncate">{r.comp}</p>
                <p className="text-[10px] text-[color:var(--ink-3)] md:hidden tabular-nums">
                  {r.p}P · {r.w}-{r.d}-{r.l} · GD {r.gd >= 0 ? '+' : ''}{r.gd}
                </p>
              </div>
              <span className={`md:hidden text-sm font-bold tabular-nums ${winColor}`}>{r.winRate.toFixed(0)}%</span>
              <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink)]">{r.p}</span>
              <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink-2)] font-mono">{r.w}-{r.d}-{r.l}</span>
              <span className={`hidden md:block text-right text-sm tabular-nums ${gdColor}`}>{r.gd >= 0 ? '+' : ''}{r.gd}</span>
              <span className={`hidden md:block text-right text-sm font-bold tabular-nums ${winColor}`}>{r.winRate.toFixed(0)}%</span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
}

/* ─── Winning-margin distribution (new) ───────────────────────────────── */

function WinningMarginSection({ matches }: { matches: MatchForRivals[] }) {
  const winMargins = [0, 0, 0]; // by 1 / by 2 / by 3+
  const lossMargins = [0, 0, 0];
  let draws = 0;
  const scoreCount = new Map<string, number>();
  for (const m of matches) {
    const diff = m.goals_for - m.goals_against;
    const key = `${m.goals_for}–${m.goals_against}`;
    scoreCount.set(key, (scoreCount.get(key) ?? 0) + 1);
    if (diff === 0) { draws += 1; continue; }
    const idx = Math.min(Math.abs(diff), 3) - 1;
    if (diff > 0) winMargins[idx] += 1;
    else lossMargins[idx] += 1;
  }
  const totalWins = winMargins.reduce((a, b) => a + b, 0);
  const totalLosses = lossMargins.reduce((a, b) => a + b, 0);
  const commonScore = [...scoreCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const max = Math.max(1, ...winMargins, ...lossMargins);
  const labels = ['by 1', 'by 2', 'by 3+'];
  return (
    <div className="space-y-2">
      <KpiTile>
        <div className="space-y-3">
          {labels.map((lbl, i) => (
            <div key={lbl}>
              <div className="flex items-center justify-between mb-1 text-[10px] uppercase tracking-wider">
                <span className="team-text font-bold tabular-nums">{winMargins[i]}W</span>
                <span className="text-[color:var(--ink-3)]">{lbl}</span>
                <span className="text-[color:var(--neg)] font-bold tabular-nums">{lossMargins[i]}L</span>
              </div>
              <div className="flex items-center gap-1 h-2">
                <div className="flex-1 flex justify-end">
                  <div className="h-full team-bg rounded-full" style={{ width: `${(winMargins[i] / max) * 100}%` }} />
                </div>
                <div className="flex-1">
                  <div className="h-full bg-[var(--neg)] rounded-full" style={{ width: `${(lossMargins[i] / max) * 100}%` }} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </KpiTile>
      <div className="grid grid-cols-3 gap-2">
        <MiniStat label="Wins" value={totalWins} tone="team" />
        <MiniStat label="Draws" value={draws} />
        <MiniStat label="Losses" value={totalLosses} tone="neg" />
      </div>
      {commonScore && (
        <p className="text-[11px] text-[color:var(--ink-3)] text-center">
          Most common scoreline{' '}
          <span className="text-[color:var(--ink)] font-bold tabular-nums">{commonScore[0]}</span>{' '}
          ({commonScore[1]}×)
        </p>
      )}
    </div>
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
  const home = calc(matches.filter((m) => m.venue === 'home'));
  const away = calc(matches.filter((m) => m.venue === 'away'));
  const cards: Array<{ label: string; key: 'cs' | 'fts' | 'btts'; tone: 'team' | 'neg' | 'default' }> = [
    { label: 'Clean sheets', key: 'cs', tone: 'team' },
    { label: 'Failed to score', key: 'fts', tone: 'neg' },
    { label: 'Both teams scored', key: 'btts', tone: 'default' },
  ];
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
      {cards.map((c) => {
        const color = c.tone === 'team' ? 'team-text' : c.tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]';
        return (
          <KpiTile key={c.key}>
            <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{c.label}</p>
            <p className={`text-2xl font-bold tabular-nums mt-1 ${color}`}>{all[c.key].toFixed(0)}%</p>
            <p className="text-[10px] text-[color:var(--ink-3)] mt-1 tabular-nums">
              Home {home.n > 0 ? `${home[c.key].toFixed(0)}%` : '–'} · Away {away.n > 0 ? `${away[c.key].toFixed(0)}%` : '–'}
            </p>
          </KpiTile>
        );
      })}
    </div>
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
  const segs: Array<{ label: string; value: number; bar: string; text: string }> = [
    { label: 'Open play', value: open, bar: 'team-bg', text: 'team-text' },
    { label: 'Penalty', value: pen, bar: 'bg-[var(--gold)]', text: 'text-[color:var(--gold)]' },
    { label: 'Own goal (for)', value: og, bar: 'bg-[var(--sky)]', text: 'text-[color:var(--sky)]' },
  ].filter((s) => s.value > 0);
  return (
    <KpiTile>
      {/* Stacked proportion bar */}
      <div className="flex h-3 rounded-full overflow-hidden mb-3" style={{ background: 'var(--surface-3)' }}>
        {segs.map((s) => (
          <div key={s.label} className={s.bar} style={{ width: `${(s.value / total) * 100}%` }} title={`${s.label}: ${s.value}`} />
        ))}
      </div>
      <ul className="space-y-1.5">
        {segs.map((s) => (
          <li key={s.label} className="flex items-center justify-between text-xs">
            <span className="text-[color:var(--ink-2)]">{s.label}</span>
            <span className="tabular-nums">
              <span className={`font-bold ${s.text}`}>{s.value}</span>
              <span className="text-[color:var(--ink-3)]"> · {Math.round((s.value / total) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-2">{total} goals scored across all matches.</p>
    </KpiTile>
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
    .slice(0, 10);
  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No multi-goal games yet.</p>
      </KpiTile>
    );
  }
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-2 px-3 py-2.5">
            <span className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.name}</span>
            <span className="text-[11px] tabular-nums shrink-0 text-right">
              {r.hatTricks > 0 && <span className="team-text font-bold">{r.hatTricks} hat-trick{r.hatTricks > 1 ? 's' : ''}</span>}
              {r.hatTricks > 0 && r.braces > 0 && <span className="text-[color:var(--ink-3)]"> · </span>}
              {r.braces > 0 && <span className="text-[color:var(--ink-2)] font-bold">{r.braces} brace{r.braces > 1 ? 's' : ''}</span>}
              <span className="text-[color:var(--ink-3)]"> · best {r.best}</span>
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── Decisiveness: goal involvements per appearance (new) ────────────── */

function DecisivenessSection({ players }: { players: PlayerForPosition[] }) {
  const rows = players
    .map((p) => {
      const apps = p.matches_played ?? 0;
      const ga = (p.goals ?? 0) + (p.assists ?? 0);
      return { name: p.name, apps, ga, per: apps > 0 ? ga / apps : 0 };
    })
    .filter((p) => p.apps >= 3 && p.ga > 0)
    .sort((a, b) => b.per - a.per || b.ga - a.ga)
    .slice(0, 10);
  if (rows.length === 0) return null;
  const max = rows[0].per;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p, i) => (
          <li key={p.name} className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5">
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name}</p>
              <div className="mt-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                <div className="h-full team-bg rounded-full" style={{ width: `${(p.per / max) * 100}%` }} />
              </div>
            </div>
            <span className="text-right tabular-nums shrink-0">
              <span className="text-sm font-bold team-text">{p.per.toFixed(2)}</span>
              <span className="block text-[10px] text-[color:var(--ink-3)]">{p.ga} in {p.apps}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">Goal involvements (G+A) per appearance. Min 3 apps.</p>
    </KpiTile>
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
    <KpiTile noPadding className="overflow-hidden">
      <p className="px-3 pt-2 pb-1 text-[10px] text-[color:var(--ink-3)]">Lower σ = steadier. Min 4 rated games.</p>
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.name}</p>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
                avg <span className={'font-bold ' + ratingTone(r.avg)}>{r.avg.toFixed(2)}</span> · floor {r.floor.toFixed(1)} · {r.n} games
              </p>
            </div>
            <span className="text-sm font-bold tabular-nums text-[color:var(--ink)] shrink-0">σ {r.sd.toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── Penalty specialists (new) ───────────────────────────────────────── */

function PenaltySpecialistsSection({ matches }: { matches: PartnershipMatch[] }) {
  const map = new Map<string, number>();
  for (const m of matches) {
    for (const g of m.goal_events ?? []) {
      if (g.is_penalty && !g.is_own_goal && g.player_name) {
        map.set(g.player_name, (map.get(g.player_name) ?? 0) + 1);
      }
    }
  }
  const rows = [...map.entries()].map(([name, pens]) => ({ name, pens })).sort((a, b) => b.pens - a.pens).slice(0, 10);
  if (rows.length === 0) return null;
  const total = rows.reduce((s, r) => s + r.pens, 0);
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between px-3 py-2.5">
            <span className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.name}</span>
            <span className="text-sm font-bold tabular-nums text-[color:var(--gold)] shrink-0">{r.pens} pen{r.pens > 1 ? 's' : ''}</span>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">{total} penalties scored in total.</p>
    </KpiTile>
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
    .slice(0, 10);
  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No cards recorded.</p>
      </KpiTile>
    );
  }
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p) => (
          <li key={p.name} className="flex items-center justify-between px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name}</p>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">{p.perGame.toFixed(2)} / game · {p.apps} apps</p>
            </div>
            <span className="text-[11px] tabular-nums shrink-0">
              <span className="text-[color:var(--gold)] font-bold">{p.y} YC</span>
              {p.r > 0 && <span className="text-[color:var(--neg)] font-bold ml-1.5">{p.r} RC</span>}
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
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
      ga: (p.goals ?? 0) + (p.assists ?? 0),
    }))
    .sort((a, b) => b.ga - a.ga || b.apps - a.apps);
  if (academy.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No academy graduates featured yet.</p>
      </KpiTile>
    );
  }
  const totalGA = academy.reduce((s, p) => s + p.ga, 0);
  const totalApps = academy.reduce((s, p) => s + p.apps, 0);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <MiniStat label="Academy G+A" value={totalGA} tone="team" sub={`${academy.length} graduate${academy.length === 1 ? '' : 's'}`} />
        <MiniStat label="Academy apps" value={totalApps} sub="this season" />
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {academy.slice(0, 10).map((p) => (
            <li key={p.name} className="flex items-center justify-between px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                  {p.name}
                  {p.age != null && <span className="text-[10px] text-[color:var(--ink-3)]"> · age {p.age}</span>}
                </p>
                <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">{p.apps} apps</p>
              </div>
              <span className="text-[11px] tabular-nums shrink-0">
                <span className="team-text font-bold">{p.goals}G</span> <span className="text-[color:var(--ink-2)] font-bold">{p.assists}A</span>
              </span>
            </li>
          ))}
        </ul>
      </KpiTile>
    </div>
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
  const top1 = scorers[0];
  const top3 = scorers.slice(0, 3).reduce((s, p) => s + p.goals, 0);
  const top1Pct = (top1.goals / total) * 100;
  const top3Pct = (top3 / total) * 100;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <MiniStat label="Top scorer share" value={`${top1Pct.toFixed(0)}%`} tone={top1Pct >= 40 ? 'neg' : 'team'} sub={`${top1.name} · ${top1.goals}G`} />
        <MiniStat label="Top 3 share" value={`${top3Pct.toFixed(0)}%`} sub={`${scorers.length} scorers`} />
      </div>
      <KpiTile>
        <div className="flex h-3 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
          {scorers.slice(0, 8).map((p, i) => (
            <div
              key={p.name}
              style={{
                width: `${(p.goals / total) * 100}%`,
                background: i === 0 ? 'var(--accent)' : `color-mix(in srgb, var(--accent) ${Math.max(20, 90 - i * 12)}%, var(--surface-3))`,
              }}
              title={`${p.name}: ${p.goals}`}
            />
          ))}
        </div>
        <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
          {top1Pct >= 40 ? 'High reliance on the top scorer.' : 'Goals are spread well across the squad.'}
        </p>
      </KpiTile>
    </div>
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
  const totalTeams = Math.max(...pts.map((p) => p.total));
  const best = Math.min(...pts.map((p) => p.pos));
  const worst = Math.max(...pts.map((p) => p.pos));
  const cur = pts[pts.length - 1];
  const W = 300, H = 88, pad = 8;
  const xs = (i: number) => pad + (pts.length === 1 ? 0 : (i / (pts.length - 1)) * (W - 2 * pad));
  const ys = (pos: number) => pad + ((pos - 1) / Math.max(1, totalTeams - 1)) * (H - 2 * pad);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xs(i).toFixed(1)},${ys(p.pos).toFixed(1)}`).join(' ');
  return (
    <KpiTile>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] text-[color:var(--ink-3)]">Current <span className="team-text font-bold">#{cur.pos}</span> of {cur.total}</p>
        <p className="text-[11px] text-[color:var(--ink-3)] tabular-nums">Best #{best} · Worst #{worst}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 88 }} preserveAspectRatio="none">
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => <circle key={i} cx={xs(i)} cy={ys(p.pos)} r={2.2} fill="var(--accent)" />)}
      </svg>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-1">Higher on the chart = better league position, across matchdays.</p>
    </KpiTile>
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
  const median = latest.entries.length / 2;
  type Agg = { p: number; w: number; d: number; l: number; pts: number };
  const blank = (): Agg => ({ p: 0, w: 0, d: 0, l: 0, pts: 0 });
  const top = blank(), bottom = blank();
  for (const m of matches) {
    const pos = posByTeam.get(m.opponent);
    if (pos == null) continue; // not a current league opponent (cup ties etc.)
    const b = pos <= median ? top : bottom;
    b.p += 1;
    if (m.goals_for > m.goals_against) { b.w += 1; b.pts += 3; }
    else if (m.goals_for === m.goals_against) { b.d += 1; b.pts += 1; }
    else b.l += 1;
  }
  if (top.p + bottom.p === 0) return null;
  const Card = ({ label, a, tone }: { label: string; a: Agg; tone: 'team' | 'default' }) => (
    <KpiTile>
      <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{label}</p>
      {a.p > 0 ? (
        <>
          <p className={`text-2xl font-bold tabular-nums mt-1 ${tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]'}`}>{(a.pts / a.p).toFixed(2)}</p>
          <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 tabular-nums">PPG · {a.w}-{a.d}-{a.l} in {a.p}</p>
        </>
      ) : (
        <p className="text-sm text-[color:var(--ink-3)] mt-2">No matches</p>
      )}
    </KpiTile>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      <Card label="vs Top half" a={top} tone="default" />
      <Card label="vs Bottom half" a={bottom} tone="team" />
    </div>
  );
}

/* ─── Rolling form (new) ──────────────────────────────────────────────── */

function RollingFormSection({ matches }: { matches: MatchForRivals[] }) {
  const dated = matches.filter((m) => m.match_date);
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
  const trough = Math.min(...series);
  const W = 300, H = 80, pad = 8;
  const xs = (i: number) => pad + (series.length === 1 ? 0 : (i / (series.length - 1)) * (W - 2 * pad));
  const ys = (v: number) => pad + (1 - v / 3) * (H - 2 * pad); // 0..3 PPG, 3 at top
  const d = series.map((v, i) => `${i === 0 ? 'M' : 'L'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`).join(' ');
  const tone = cur >= 2 ? 'team-text' : cur >= 1 ? 'text-[color:var(--ink)]' : 'text-[color:var(--neg)]';
  return (
    <KpiTile>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] text-[color:var(--ink-3)]">Now <span className={`font-bold ${tone}`}>{cur.toFixed(2)} PPG</span></p>
        <p className="text-[11px] text-[color:var(--ink-3)] tabular-nums">Peak {peak.toFixed(2)} · Low {trough.toFixed(2)}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 80 }} preserveAspectRatio="none">
        <line x1={pad} y1={ys(2)} x2={W - pad} y2={ys(2)} stroke="var(--line-soft)" strokeWidth={1} strokeDasharray="3 3" />
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-1">Rolling 5-match points-per-game (dashed = 2.0 PPG).</p>
    </KpiTile>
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
function RecordCard({ label, agg, tone = 'default' }: { label: string; agg: RecordAgg; tone?: 'team' | 'default' | 'neg' }) {
  const color = tone === 'team' ? 'team-text' : tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]';
  return (
    <KpiTile>
      <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{label}</p>
      {agg.p > 0 ? (
        <>
          <p className={`text-2xl font-bold tabular-nums mt-1 ${color}`}>{(agg.pts / agg.p).toFixed(2)}</p>
          <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 tabular-nums">PPG · {agg.w}-{agg.d}-{agg.l} in {agg.p}</p>
        </>
      ) : (
        <p className="text-sm text-[color:var(--ink-3)] mt-2">–</p>
      )}
    </KpiTile>
  );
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
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <RecordCard label="Congested ≤3d" agg={congested} tone="neg" />
        <RecordCard label="Normal 4–5d" agg={normal} />
        <RecordCard label="Rested ≥6d" agg={rested} tone="team" />
      </div>
      <p className="text-[10px] text-[color:var(--ink-3)] text-center">Form by rest days before each match (first match of the season excluded).</p>
    </div>
  );
}

/* ─── Red-card impact (new) ───────────────────────────────────────────── */

function RedCardImpactSection({ matches }: { matches: RichMatch[] }) {
  const withRed = emptyRecord(), without = emptyRecord();
  for (const m of matches) {
    const reds = (m.player_stats ?? []).reduce((s, p) => s + (p.red_cards ?? 0), 0);
    addResult(reds > 0 ? withRed : without, m.goals_for, m.goals_against);
  }
  if (withRed.p === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No red cards recorded.</p>
      </KpiTile>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      <RecordCard label="With a red card" agg={withRed} tone="neg" />
      <RecordCard label="No red card" agg={without} tone="team" />
    </div>
  );
}

/* ─── Season streaks (new) ────────────────────────────────────────────── */

function SeasonStreaksSection({ matches }: { matches: MatchForRivals[] }) {
  const seq = matches;
  if (seq.length === 0) return null;
  const longest = (pred: (m: MatchForRivals) => boolean) => {
    let best = 0, cur = 0;
    for (const m of seq) { if (pred(m)) { cur += 1; best = Math.max(best, cur); } else cur = 0; }
    return best;
  };
  const isWin = (m: MatchForRivals) => m.goals_for > m.goals_against;
  const rows: Array<{ label: string; value: number; tone: 'team' | 'neg' | 'default' }> = [
    { label: 'Win streak', value: longest(isWin), tone: 'team' },
    { label: 'Unbeaten', value: longest((m) => m.goals_for >= m.goals_against), tone: 'team' },
    { label: 'Clean sheets', value: longest((m) => m.goals_against === 0), tone: 'team' },
    { label: 'Scoring', value: longest((m) => m.goals_for > 0), tone: 'default' },
    { label: 'Winless', value: longest((m) => !isWin(m)), tone: 'neg' },
  ];
  return (
    <KpiTile>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between">
            <span className="text-xs text-[color:var(--ink-2)]">{r.label}</span>
            <span className={`text-sm font-bold tabular-nums ${r.tone === 'team' ? 'team-text' : r.tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]'}`}>{r.value}</span>
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-2">Longest consecutive runs this season.</p>
    </KpiTile>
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
    biggestWin && { label: 'Biggest win', m: biggestWin, tone: 'team' as const },
    heaviestLoss && { label: 'Heaviest defeat', m: heaviestLoss, tone: 'neg' as const },
    highest && { label: 'Highest scoring', m: highest, tone: 'default' as const },
  ].filter(Boolean) as Array<{ label: string; m: MatchForRivals; tone: 'team' | 'neg' | 'default' }>;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {items.map((it) => (
          <li key={it.label} className="flex items-center justify-between px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{it.label}</p>
              <p className="text-sm text-[color:var(--ink)] truncate">{it.m.venue === 'home' ? 'vs' : '@'} {it.m.opponent}</p>
            </div>
            <span className={`text-base font-bold tabular-nums shrink-0 ${it.tone === 'team' ? 'team-text' : it.tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]'}`}>{it.m.goals_for}–{it.m.goals_against}</span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── Projections (new): goals / outcome / top-scorer / xG ────────────── */

function leagueSlice(matches: MatchForRivals[]) {
  const leagueName = detectLeagueName(matches);
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : null;
  const lm = leagueName ? matches.filter((m) => m.competition === leagueName) : [];
  const total = fmt?.totalMatches ?? lm.length;
  return { leagueName, lm, total };
}

function GoalsProjectionSection({ matches }: { matches: MatchForRivals[] }) {
  const { leagueName, lm, total } = leagueSlice(matches);
  if (!leagueName || lm.length === 0) return null;
  const gf = lm.reduce((s, m) => s + m.goals_for, 0);
  const ga = lm.reduce((s, m) => s + m.goals_against, 0);
  const projGF = Math.round((gf / lm.length) * total);
  const projGA = Math.round((ga / lm.length) * total);
  return (
    <KpiTile>
      <div className="grid grid-cols-2 gap-2">
        <Mini label="Proj. scored" value={projGF} tone="team" />
        <Mini label="Proj. conceded" value={projGA} tone="loss" />
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-2 tabular-nums">
        {lm.length}/{total} league games · {gf}–{ga} so far · GD {projGF - projGA >= 0 ? '+' : ''}{projGF - projGA} projected.
      </p>
    </KpiTile>
  );
}

function OutcomeProjectionSection({ matches }: { matches: MatchForRivals[] }) {
  const { leagueName, lm, total } = leagueSlice(matches);
  if (!leagueName || lm.length === 0) return null;
  const w = lm.filter((m) => m.goals_for > m.goals_against).length;
  const d = lm.filter((m) => m.goals_for === m.goals_against).length;
  const l = lm.length - w - d;
  const scale = total / lm.length;
  return (
    <KpiTile>
      <div className="grid grid-cols-3 gap-2">
        <Mini label="Wins" value={Math.round(w * scale)} tone="team" />
        <Mini label="Draws" value={Math.round(d * scale)} />
        <Mini label="Losses" value={Math.round(l * scale)} tone="loss" />
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-2 tabular-nums">Projected W-D-L over {total} league games at current rate.</p>
    </KpiTile>
  );
}

function TopScorerPaceSection({ players, matches }: { players: PlayerForPosition[]; matches: MatchForRivals[] }) {
  const { leagueName, lm, total } = leagueSlice(matches);
  const top = [...players].sort((a, b) => (b.goals ?? 0) - (a.goals ?? 0))[0];
  if (!leagueName || lm.length === 0 || !top || (top.goals ?? 0) === 0) return null;
  const proj = Math.round(((top.goals ?? 0) / lm.length) * total);
  const topA = [...players].sort((a, b) => (b.assists ?? 0) - (a.assists ?? 0))[0];
  const projA = topA && (topA.assists ?? 0) > 0 ? Math.round(((topA.assists ?? 0) / lm.length) * total) : 0;
  return (
    <KpiTile>
      <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">Top scorer pace</p>
      <p className="text-sm text-[color:var(--ink)] font-bold mt-1">{top.name}</p>
      <p className="text-2xl font-bold team-text tabular-nums mt-0.5">{proj} <span className="text-sm text-[color:var(--ink-3)] font-semibold">goals projected</span></p>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-1 tabular-nums">{top.goals} in {lm.length} league games — on pace over {total}.</p>
      {topA && projA > 0 && (
        <p className="text-[11px] text-[color:var(--ink-3)] mt-1 tabular-nums">Top assists: {topA.name} — {projA} projected ({topA.assists} so far).</p>
      )}
    </KpiTile>
  );
}

function XgProjectionSection({ matches }: { matches: MatchForRivals[] }) {
  const { leagueName, lm, total } = leagueSlice(matches);
  const xgGames = lm.filter((m) => (m.xg ?? 0) > 0);
  if (!leagueName || xgGames.length === 0) return null;
  const xgSum = xgGames.reduce((s, m) => s + (m.xg ?? 0), 0);
  const gfSum = xgGames.reduce((s, m) => s + m.goals_for, 0);
  const projXg = Math.round((xgSum / xgGames.length) * total);
  const projActual = Math.round((gfSum / xgGames.length) * total);
  const diff = projActual - projXg;
  return (
    <KpiTile>
      <div className="grid grid-cols-2 gap-2">
        <Mini label="Proj. goals (xG)" value={projXg} />
        <Mini label="Proj. goals (actual)" value={projActual} tone="team" />
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-2">
        {diff > 0 ? `Out-performing xG by ~${diff} goals — finishing may regress.` : diff < 0 ? `Under-performing xG by ~${Math.abs(diff)} — more goals may come.` : 'Scoring in line with xG.'}
      </p>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-1 tabular-nums">{xgGames.length} games with xG · {xgSum.toFixed(1)} xG vs {gfSum} scored.</p>
    </KpiTile>
  );
}

/* ─── Lineup (new): squad usage / core / creators ─────────────────────── */

function zoneOf(pos: string | null | undefined): string {
  if (!pos) return 'Other';
  if (/^GK$/i.test(pos)) return 'Goalkeeper';
  if (/^(C?B|LB|RB|LWB|RWB|D)/i.test(pos)) return 'Defence';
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
  const rows = zones.map((z) => ({ z, ...agg.get(z)! })).filter((r) => r.count > 0);
  if (rows.length === 0) return null;
  const max = Math.max(1, ...rows.map((r) => r.apps));
  return (
    <KpiTile>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.z}>
            <div className="flex items-center justify-between mb-1 text-[11px]">
              <span className="text-[color:var(--ink-2)]">{r.z}</span>
              <span className="text-[color:var(--ink-3)] tabular-nums">{r.count} players · {r.apps} apps</span>
            </div>
            <div className="h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
              <div className="h-full team-bg rounded-full" style={{ width: `${(r.apps / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

function LineupCoreSection({ players }: { players: PlayerForPosition[] }) {
  const rows = [...players]
    .map((p) => ({ name: p.name, pos: p.position, apps: p.matches_played ?? 0 }))
    .filter((p) => p.apps > 0)
    .sort((a, b) => b.apps - a.apps)
    .slice(0, 11);
  if (rows.length === 0) return null;
  const max = rows[0].apps;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p) => (
          <li key={p.name} className="grid grid-cols-[1fr_auto] items-center gap-3 px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name} <span className="text-[10px] text-[color:var(--ink-3)]">{p.pos ?? ''}</span></p>
              <div className="mt-1 h-1 bg-white/[0.04] rounded-full overflow-hidden"><div className="h-full team-bg rounded-full" style={{ width: `${(p.apps / max) * 100}%` }} /></div>
            </div>
            <span className="text-sm font-bold tabular-nums text-[color:var(--ink)]">{p.apps}</span>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">The regulars — most appearances this season.</p>
    </KpiTile>
  );
}

function TopCreatorsSection({ players }: { players: PlayerForPosition[] }) {
  const rows = [...players]
    .map((p) => ({ name: p.name, assists: p.assists ?? 0, apps: p.matches_played ?? 0 }))
    .filter((p) => p.assists > 0)
    .sort((a, b) => b.assists - a.assists)
    .slice(0, 10);
  if (rows.length === 0) return null;
  const max = rows[0].assists;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p, i) => (
          <li key={p.name} className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5">
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name}</p>
              <div className="mt-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden"><div className="h-full team-bg rounded-full" style={{ width: `${(p.assists / max) * 100}%` }} /></div>
            </div>
            <span className="text-right tabular-nums shrink-0">
              <span className="text-sm font-bold team-text">{p.assists}</span>
              <span className="block text-[10px] text-[color:var(--ink-3)]">{p.apps > 0 ? (p.assists / p.apps).toFixed(2) : '0'}/app</span>
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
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
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => {
          const c = r.wr >= 60 ? 'team-text' : r.wr >= 40 ? 'text-[color:var(--ink)]' : 'text-[color:var(--neg)]';
          return (
            <li key={r.f} className="flex items-center justify-between px-3 py-2.5">
              <span className="text-sm text-[color:var(--ink)] font-medium">{r.f}</span>
              <span className="text-[11px] tabular-nums">
                <span className="team-text font-bold">{r.w}W</span> <span className="text-[color:var(--ink-2)]">{r.d}D</span> <span className="text-[color:var(--neg)] font-bold">{r.l}L</span>
                <span className={`font-bold ml-1 ${c}`}>{r.wr.toFixed(0)}%</span>
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
}

function BogeyTeamsSection({ matches }: { matches: MatchForRivals[] }) {
  const rows = aggregateRivals(matches)
    .filter((r) => r.matches >= 2)
    .sort((a, b) => a.winRate - b.winRate || b.matches - a.matches)
    .slice(0, 8);
  if (rows.length === 0) return null;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => (
          <li key={r.opponent} className="flex items-center justify-between px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] truncate">{r.opponent}</p>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">{r.wins}-{r.draws}-{r.losses} in {r.matches}</p>
            </div>
            <span className="text-sm font-bold tabular-nums text-[color:var(--neg)] shrink-0">{r.winRate.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">Lowest win rate vs opponents faced 2+ times.</p>
    </KpiTile>
  );
}

/* ─── Goals by position (#24) ─────────────────────────────────────────── */

const POSITION_GROUPS: Array<{
  key: string;
  label: string;
  test: RegExp;
  color: string;
}> = [
  { key: 'forward', label: 'Forward', test: /^(ST|CF|LW|RW|LM|RM|LWB|RWB)$/i, color: '#fb7185' },
  { key: 'midfield', label: 'Midfield', test: /^(CAM|CM|CDM)$/i, color: '#fbbf24' },
  { key: 'defence', label: 'Defence', test: /^(CB|LB|RB)$/i, color: '#60a5fa' },
  { key: 'goalkeeper', label: 'Goalkeeper', test: /^GK$/i, color: '#a78bfa' },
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
  if (total === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No goals attributed to positions yet.</p>
      </KpiTile>
    );
  }
  const rows = POSITION_GROUPS
    .map((g) => ({ ...g, goals: buckets.get(g.key) ?? 0 }))
    .filter((g) => g.goals > 0);
  if (unknown > 0) {
    rows.push({
      key: 'unknown', label: 'Unknown', test: /.*/, color: '#6b7280', goals: unknown,
    } as any);
  }
  return (
    <KpiTile>
      {/* Stacked horizontal bar — proportions instead of a real donut so it
          stays sharp on every viewport without a chart library. */}
      <div className="flex h-3 rounded-full overflow-hidden mb-3">
        {rows.map((r) => (
          <div
            key={r.key}
            style={{
              background: r.color,
              width: `${(r.goals / total) * 100}%`,
            }}
            title={`${r.label}: ${r.goals}`}
          />
        ))}
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => {
          const pct = (r.goals / total) * 100;
          return (
            <li key={r.key} className="flex items-center gap-2">
              <span
                className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: r.color }}
              />
              <span className="flex-1 text-xs text-[color:var(--ink)] font-semibold truncate">
                {r.label}
              </span>
              <span className="text-xs font-bold tabular-nums team-text">
                {r.goals}
              </span>
              <span className="text-[10px] text-[color:var(--ink-3)] tabular-nums w-10 text-right">
                {pct.toFixed(0)}%
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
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
  if (ordered.length < 2) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Add at least two dated matches to draw the timeline.
        </p>
      </KpiTile>
    );
  }
  type Point = { x: number; pts: number; gd: number };
  let pts = 0;
  let gd = 0;
  const points: Point[] = ordered.map((m, i) => {
    if (m.goals_for > m.goals_against) pts += 3;
    else if (m.goals_for === m.goals_against) pts += 1;
    gd += m.goals_for - m.goals_against;
    return { x: i, pts, gd };
  });
  const maxPts = points[points.length - 1].pts;
  const minGd = Math.min(0, ...points.map((p) => p.gd));
  const maxGd = Math.max(0, ...points.map((p) => p.gd));
  const W = 320;
  const H = 120;
  const xFor = (i: number) =>
    points.length > 1 ? (i / (points.length - 1)) * W : W / 2;
  const yForPts = (v: number) => H - (maxPts > 0 ? (v / maxPts) * H : 0);
  const gdRange = Math.max(1, maxGd - minGd);
  const yForGd = (v: number) => H - ((v - minGd) / gdRange) * H;
  const ptsPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(p.x)} ${yForPts(p.pts)}`)
    .join(' ');
  const gdPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(p.x)} ${yForGd(p.gd)}`)
    .join(' ');
  return (
    <KpiTile>
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">
          Cumulative points & goal difference
        </p>
        <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
          {points.length} matches
        </p>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-32"
        preserveAspectRatio="none"
      >
        <line
          x1={0}
          y1={H}
          x2={W}
          y2={H}
          stroke="#1f2030"
          strokeWidth={1}
        />
        <path
          d={gdPath}
          fill="none"
          stroke="rgba(96,165,250,0.65)"
          strokeWidth={1.5}
        />
        <path
          d={ptsPath}
          fill="none"
          stroke="var(--team)"
          strokeWidth={2}
        />
      </svg>
      <div className="flex items-center gap-3 mt-2 text-[10px]">
        <span className="inline-flex items-center gap-1">
          <span
            className="inline-block w-3 h-0.5 rounded"
            style={{ background: 'var(--team)' }}
          />
          <span className="text-[color:var(--ink-2)]">Points</span>{' '}
          <span className="team-text font-bold tabular-nums">{maxPts}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-0.5 rounded bg-blue-400/60" />
          <span className="text-[color:var(--ink-2)]">GD</span>{' '}
          <span className="text-[color:var(--sky)] font-bold tabular-nums">
            {gd >= 0 ? `+${gd}` : gd}
          </span>
        </span>
      </div>
    </KpiTile>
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
  let cumGf = 0;
  for (const target of [10, 25, 50, 100]) {
    const idx = ordered.findIndex((_, i) => {
      cumGf = 0;
      for (let j = 0; j <= i; j++) cumGf += ordered[j].goals_for;
      return cumGf >= target;
    });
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
        detail: `${topScorer.name} · ${topScorer.goals} goals`,
        achieved: true,
      });
    }
  }

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {items.map((m) => (
          <li
            key={m.key}
            className="flex items-center justify-between gap-3 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                {m.label}
              </p>
              <p className="text-[10px] text-[color:var(--ink-3)] truncate">{m.detail}</p>
            </div>
            <span
              className={
                'text-xs font-bold uppercase tracking-widest shrink-0 ' +
                (m.achieved ? 'team-text' : 'text-[color:var(--ink-4)]')
              }
            >
              {m.achieved ? '✓' : '—'}
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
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
    const c = (m.possession / 100) * 25;
    score += c;
    count += 1;
    breakdown.push({ label: 'Possession', pct: Math.round((c / 25) * 100) });
  }
  if (m.xg && m.xg > 0) {
    const c = Math.min(m.xg / 3, 1) * 25;
    score += c;
    count += 1;
    breakdown.push({ label: 'xG', pct: Math.round((c / 25) * 100) });
  }
  if (m.pass_accuracy && m.pass_accuracy > 0) {
    const c = (m.pass_accuracy / 100) * 20;
    score += c;
    count += 1;
    breakdown.push({ label: 'Pass accuracy', pct: Math.round((c / 20) * 100) });
  }
  if (m.total_shots && m.total_shots > 0) {
    const c = Math.min(m.total_shots / 20, 1) * 15;
    score += c;
    count += 1;
    breakdown.push({ label: 'Shots', pct: Math.round((c / 15) * 100) });
  }
  if (m.clear_cut_chances && m.clear_cut_chances > 0) {
    const c = Math.min(m.clear_cut_chances / 5, 1) * 15;
    score += c;
    count += 1;
    breakdown.push({ label: 'CCC', pct: Math.round((c / 15) * 100) });
  }
  return {
    score: count > 0 ? (score / count) * (100 / 25) : 0,
    breakdown,
  };
}

function DominanceIndexSection({ matches }: { matches: MatchForRivals[] }) {
  const withData = matches.filter(
    (m) => (m.possession ?? 0) > 0 || (m.xg ?? 0) > 0,
  );
  if (withData.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Add advanced metrics to compute the Dominance Index.
        </p>
      </KpiTile>
    );
  }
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
  const breakdown = Array.from(totals.entries()).map(([label, slot]) => ({
    label,
    avgPct: slot.count > 0 ? slot.sum / slot.count : 0,
  }));
  return (
    <KpiTile>
      <div className="flex items-baseline justify-between mb-3">
        <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">
          Dominance index
        </p>
        <p className="text-3xl font-extrabold tabular-nums team-text">
          {avg.toFixed(0)}
        </p>
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] mb-3">
        Weighted composite of possession, xG, pass accuracy, shot volume and
        clear-cut chances — averaged across {withData.length} matches.
      </p>
      <ul className="space-y-1.5">
        {breakdown.map((b) => (
          <li key={b.label} className="flex items-center gap-2">
            <span className="w-24 text-[10px] text-[color:var(--ink-2)] truncate">
              {b.label}
            </span>
            <div className="flex-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
              <div
                className="h-full team-bg rounded-full"
                style={{ width: `${b.avgPct}%` }}
              />
            </div>
            <span className="w-10 text-[10px] font-bold tabular-nums team-text text-right">
              {b.avgPct.toFixed(0)}%
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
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

  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Players need at least 5 apps before an Impact score is meaningful.
        </p>
      </KpiTile>
    );
  }

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r, i) => (
          <li
            key={r.name}
            className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5"
          >
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                {r.name}
              </p>
              <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums truncate">
                {r.apps} apps · <span className="team-text">{r.goals}G</span> {r.assists}A · {r.winRateWith}% win
              </p>
            </div>
            <span className="text-base font-bold tabular-nums team-text">
              {r.impact.toFixed(1)}
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── Rival managers (#27) ────────────────────────────────────────────── */

function RivalManagerSection({ matches }: { matches: MatchForRivals[] }) {
  const map = new Map<
    string,
    { manager: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }
  >();
  for (const m of matches) {
    const name = (m.opponent_manager ?? '').trim();
    if (!name) continue;
    const slot = map.get(name) ?? {
      manager: name,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      gf: 0,
      ga: 0,
    };
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    slot.gf += m.goals_for;
    slot.ga += m.goals_against;
    map.set(name, slot);
  }
  const rows = Array.from(map.values()).sort((a, b) => b.played - a.played);
  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          No opponent managers recorded yet.
        </p>
      </KpiTile>
    );
  }
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.slice(0, 10).map((r) => {
          const winRate = r.played > 0 ? (r.wins / r.played) * 100 : 0;
          return (
            <li
              key={r.manager}
              className="flex items-baseline justify-between gap-3 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                  {r.manager}
                </p>
                <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
                  {r.played}P · <span className="team-text">{r.wins}W</span> {r.draws}D <span className="text-[color:var(--neg)]">{r.losses}L</span> · {r.gf}–{r.ga}
                </p>
              </div>
              <span className="text-sm font-bold tabular-nums team-text shrink-0">
                {winRate.toFixed(0)}%
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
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
  if (ordered.length < 4) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          At least 4 dated matches required for the split.
        </p>
      </KpiTile>
    );
  }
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
  const rows: Array<{ label: string; a: string; b: string; delta: number; invert?: boolean }> = [
    { label: 'Win rate', a: `${a.winRate.toFixed(1)}%`, b: `${b.winRate.toFixed(1)}%`, delta: b.winRate - a.winRate },
    { label: 'PPM', a: a.ppm.toFixed(2), b: b.ppm.toFixed(2), delta: b.ppm - a.ppm },
    { label: 'Goals for', a: String(a.gf), b: String(b.gf), delta: b.gf - a.gf },
    { label: 'Goals against', a: String(a.ga), b: String(b.ga), delta: b.ga - a.ga, invert: true },
  ];
  return (
    <KpiTile noPadding className="overflow-hidden">
      <div className="grid grid-cols-3 gap-2 px-3 py-2 border-b border-[#1f2030] text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
        <span>Metric</span>
        <span className="text-center">1st half ({a.played})</span>
        <span className="text-center">2nd half ({b.played})</span>
      </div>
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((r) => {
          const trend = r.delta === 0 ? 'flat' : r.delta > 0 ? 'up' : 'down';
          const positive = r.invert ? r.delta < 0 : r.delta > 0;
          const negative = r.invert ? r.delta > 0 : r.delta < 0;
          return (
            <li
              key={r.label}
              className="grid grid-cols-3 items-center gap-2 px-3 py-2.5"
            >
              <span className="text-xs text-[color:var(--ink-2)] font-semibold">{r.label}</span>
              <span className="text-sm font-bold tabular-nums text-[color:var(--ink)] text-center">{r.a}</span>
              <span
                className={
                  'text-sm font-bold tabular-nums text-center ' +
                  (positive
                    ? 'team-text'
                    : negative
                      ? 'text-[color:var(--neg)]'
                      : 'text-[color:var(--ink)]')
                }
              >
                {r.b}
                {trend !== 'flat' && (
                  <span className="text-[10px] ml-1">
                    {trend === 'up' ? '▲' : '▼'}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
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
    for (const m of matches) counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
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

  if (!active) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Upload a league table to break the season down by zone.
        </p>
      </KpiTile>
    );
  }

  // Define zones from the active snapshot. Top 6 / bottom 6 mirrors V9 on
  // a 24-team league; we shrink to top/bottom 3 when the league is small
  // so the middle zone isn't empty.
  const { zoneByTeam, zoneSizes, zoneTeams } = React.useMemo(() => {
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

  // Roll up the user's league matches against each zone.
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
  // PTS deduction from the active snapshot (e.g. -6 in V9 example).
  const deduction = React.useMemo(() => {
    const me = active.entries.find(
      (e) => e.is_user_team === 1 || e.team_name === userTeamName,
    );
    return me?.points_deduction ?? 0;
  }, [active, userTeamName]);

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
  if (withXg.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Add xG values to compare against actual goals.
        </p>
      </KpiTile>
    );
  }
  const totalXg = withXg.reduce((s, m) => s + (m.xg ?? 0), 0);
  const totalGoals = withXg.reduce((s, m) => s + m.goals_for, 0);
  const diff = totalGoals - totalXg;
  const perMatch = diff / withXg.length;
  const tone = diff > 0 ? 'team' : 'loss';
  return (
    <KpiTile>
      <div className="grid grid-cols-3 gap-2 mb-3">
        <Mini label="Total xG" value={totalXg.toFixed(2)} />
        <Mini label="Goals" value={totalGoals} tone="team" />
        <Mini
          label="Δ vs xG"
          value={`${diff >= 0 ? '+' : ''}${diff.toFixed(2)}`}
          tone={tone}
        />
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)]">
        {diff > 0 ? (
          <>
            Outperforming xG by{' '}
            <span className="team-text font-bold">{perMatch.toFixed(2)}</span>{' '}
            per match across {withXg.length} matches.
          </>
        ) : diff < 0 ? (
          <>
            Underperforming xG by{' '}
            <span className="text-[color:var(--neg)] font-bold">{(-perMatch).toFixed(2)}</span>{' '}
            per match across {withXg.length} matches.
          </>
        ) : (
          <>Goals matching expected output exactly across {withXg.length} matches.</>
        )}
      </p>
    </KpiTile>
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
  const ordered = React.useMemo(
    () =>
      [...matches]
        .filter((m) => m.match_date)
        .sort((a, b) =>
          (b.match_date ?? '').localeCompare(a.match_date ?? ''),
        )
        .slice(0, 5)
        .reverse(),
    [matches],
  );
  if (ordered.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">No dated matches yet.</p>
      </KpiTile>
    );
  }
  const wins = ordered.filter((m) => m.goals_for > m.goals_against).length;
  const draws = ordered.filter((m) => m.goals_for === m.goals_against).length;
  const pts = wins * 3 + draws;
  return (
    <KpiTile>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">
          Last {ordered.length}
        </p>
        <p className="text-sm font-bold tabular-nums team-text">
          {pts} pts
        </p>
      </div>
      <ul className="divide-y divide-[#1f2030]">
        {ordered.map((m) => {
          const result =
            m.goals_for > m.goals_against
              ? 'W'
              : m.goals_for === m.goals_against
                ? 'D'
                : 'L';
          const tone =
            result === 'W'
              ? 'bg-emerald-500/15 text-[color:var(--pos)] border-emerald-500/40'
              : result === 'D'
                ? 'bg-gray-500/15 text-[color:var(--ink-2)] border-gray-500/40'
                : 'bg-rose-500/15 text-[color:var(--neg)] border-rose-500/40';
          return (
            <li
              key={m.opponent + (m.match_date ?? '')}
              className="flex items-center gap-3 py-2"
            >
              <span
                className={
                  'shrink-0 w-6 h-6 rounded-md border text-[11px] font-bold flex items-center justify-center ' +
                  tone
                }
              >
                {result}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[color:var(--ink)] truncate">
                  <span className="tabular-nums">
                    {m.goals_for}–{m.goals_against}
                  </span>{' '}
                  {m.venue === 'home' ? 'vs' : '@'} {m.opponent}
                </p>
                <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                  {m.competition}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
}

/* ─── Goal contributions (#38) ────────────────────────────────────────── */

function GoalContributionsSection({ players }: { players: PlayerForPosition[] }) {
  const rows = players
    .map((p) => ({
      ...p,
      contributions: p.goals + (p.assists ?? 0),
    }))
    .filter((p) => p.contributions > 0)
    .sort((a, b) => b.contributions - a.contributions || b.goals - a.goals)
    .slice(0, 10);
  if (rows.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          No goals or assists recorded yet.
        </p>
      </KpiTile>
    );
  }
  const max = rows[0].contributions;
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {rows.map((p, i) => {
          const pct = max > 0 ? (p.contributions / max) * 100 : 0;
          return (
            <li
              key={p.name}
              className="grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5"
            >
              <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                  {p.name}
                </p>
                <div className="mt-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                  <div
                    className="h-full team-bg rounded-full"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums mt-1">
                  <span className="team-text font-bold">{p.goals}G</span> +{' '}
                  {p.assists ?? 0}A
                </p>
              </div>
              <span className="text-base font-bold tabular-nums team-text">
                {p.contributions}
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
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
    for (const target of [5, 10, 20, 30, 50]) {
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
    for (const target of [5, 10, 20]) {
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
  if (items.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          No player has reached a milestone yet this season.
        </p>
      </KpiTile>
    );
  }
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {items.slice(0, 12).map((m, i) => (
          <li
            key={`${m.player}-${m.label}-${i}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                {m.player}
              </p>
              <p className="text-[10px] text-[color:var(--ink-3)] truncate">{m.detail}</p>
            </div>
            <span className="text-xs font-bold uppercase tracking-widest team-text shrink-0">
              {m.label}
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── League projection (#32) ─────────────────────────────────────────── */

function detectLeagueName(matches: MatchForRivals[]): string | null {
  if (matches.length === 0) return null;
  const counts = new Map<string, number>();
  for (const m of matches) {
    counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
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

function LeagueProjectionSection({ matches }: { matches: MatchForRivals[] }) {
  const leagueName = detectLeagueName(matches);
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : null;
  const leagueMatches = leagueName
    ? matches.filter((m) => m.competition === leagueName)
    : [];
  if (!leagueName || leagueMatches.length === 0) {
    return (
      <KpiTile className="text-center">
        <p className="text-xs text-[color:var(--ink-3)]">
          Need a recognised league with at least one match to project.
        </p>
      </KpiTile>
    );
  }
  const wins = leagueMatches.filter((m) => m.goals_for > m.goals_against).length;
  const draws = leagueMatches.filter((m) => m.goals_for === m.goals_against).length;
  const losses = leagueMatches.length - wins - draws;
  const pts = wins * 3 + draws;
  const ppm = pts / leagueMatches.length;
  const totalMatches = fmt?.totalMatches ?? leagueMatches.length;
  const remaining = Math.max(0, totalMatches - leagueMatches.length);
  const projectedPts = Math.round(pts + ppm * remaining);
  return (
    <KpiTile>
      <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold mb-2">
        {leagueName}
        {fmt && ` · ${fmt.totalMatches} matches`}
      </p>
      <div className="grid grid-cols-3 gap-2 mb-3">
        <Mini label="So far" value={`${pts} pts`} tone="team" />
        <Mini label="PPM" value={ppm.toFixed(2)} tone="team" />
        <Mini label="Projected" value={`${projectedPts} pts`} />
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] tabular-nums">
        {leagueMatches.length} played · {remaining} remaining ·{' '}
        <span className="team-text font-bold">{wins}W</span> {draws}D{' '}
        <span className="text-[color:var(--neg)]">{losses}L</span>
      </p>
      {remaining > 0 ? (
        <p className="text-[11px] text-[color:var(--ink-3)] mt-2">
          Holding {ppm.toFixed(2)} pts/match across the remaining{' '}
          {remaining} matches finishes the season on{' '}
          <span className="team-text font-bold">{projectedPts}</span> points.
        </p>
      ) : (
        <p className="text-[11px] text-[color:var(--ink-3)] mt-2">
          Season complete — final tally{' '}
          <span className="team-text font-bold">{pts}</span> points.
        </p>
      )}
    </KpiTile>
  );
}
