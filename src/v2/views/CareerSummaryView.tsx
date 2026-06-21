import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { clubAccent } from '../lib/clubColor';
import { useFetch } from '../hooks/useFetch';
import {
  AdvancedStatPerSeasonSheet,
  type AdvancedMetricKey,
} from './AdvancedStatPerSeasonSheet';
import {
  StatPerSeasonSheet,
  type StatPerSeasonRow,
} from './StatPerSeasonSheet';
import { StreakMatchesSheet, type StreakMatch } from './StreakMatchesSheet';
import { TrophyDetailSheet } from './TrophyDetailSheet';
import { StadiumDetailSheet } from './StadiumDetailSheet';
import {
  TransferLedgerSheet,
  type TransferLedgerItem,
  type TransferLedgerView,
} from './TransferLedgerSheet';
import { useCollapseGroup } from '../hooks/useCollapseGroup';
import { usePreferences } from '../hooks/PreferencesProvider';
import { CollapseControls } from '../components/CollapsibleSection';
import { PlayingStyleCard } from '../components/PlayingStyleCard';
import { LEAGUE_FORMATS } from '@/src/leagues';

/* ──────────────────────────────────────────────────────────────────────────
   CareerSummaryView — the All-Stats body of the Home tab.

   Visible by default per user direction:
     • Headline KPI grid
     • Trophy cabinet
     • Search across all seasons of this save

   Collapsed behind Show-more:
     • Advanced stats — 6 marquee rows visible, 11 behind "Show more".
       Tapping a row opens AdvancedStatPerSeasonSheet for that single
       metric across every season.

   Subsequent waves add League PPM, By competition, Streaks, leaderboards,
   transfers, season-by-season, rivals, clutch, partnerships, and stadium
   records.
   ────────────────────────────────────────────────────────────────────── */

type CareerStats = {
  total_matches?: number;
  wins?: number;
  draws?: number;
  losses?: number;
  goals_for?: number;
  goals_against?: number;
  clean_sheets?: number;
  season_count?: number;
  trophies?: number;
  advanced?: AdvancedSnapshot | null;
};

type AdvancedSnapshot = Partial<Record<AdvancedMetricKey, number | null>>;

type HofTrophy = { years: string[]; fmYears: string[]; name?: string };
type HofResponse = {
  totalTrophies?: number;
  trophies?: Record<string, HofTrophy>;
};

type ByCompetitionRow = {
  competition: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  points: number;
};

type PpmRow = {
  season_id: number;
  season_name: string;
  league_name: string | null;
  league_matches: number;
  league_points: number;
  league_ppm: number;
};

type SeasonCardRow = {
  season_id: number;
  season_name: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  clean_sheets: number;
  league_points: number;
  league_name: string | null;
  trophies: Array<{ competition: string; result: string }>;
  net_spend: number | null;
};

type StreakMatchesBlock = {
  current_win?: StreakMatch[];
  current_league_win?: StreakMatch[];
  current_unbeaten?: StreakMatch[];
  current_scoring?: StreakMatch[];
  current_clean_sheet?: StreakMatch[];
  best_win?: StreakMatch[];
  best_league_win?: StreakMatch[];
  best_unbeaten?: StreakMatch[];
  best_scoring?: StreakMatch[];
  best_clean_sheet?: StreakMatch[];
};

type LeaderboardPlayer = {
  id: number;
  name: string;
  apps: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
  rated?: number;
};

type RivalRow = {
  opponent: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  points: number;
  seasons: number;
  win_rate: number;
  current_win_streak: number;
};

type ClutchRow = {
  player_id: number;
  name: string;
  late: number;
  winners: number;
  big_games: number;
  score: number;
};

type PartnershipRow = {
  assister: string;
  scorer: string;
  goals: number;
};

type StadiumRow = {
  stadium: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  win_rate: number;
  first_match: string | null;
};

type CareerRecordsResponse = {
  byCompetition?: ByCompetitionRow[];
  streaks?: {
    current?: { win?: number; league_win?: number; unbeaten?: number; scoring?: number; clean_sheet?: number };
    best?: { win?: number; league_win?: number; unbeaten?: number; scoring?: number; clean_sheet?: number };
    matches?: StreakMatchesBlock;
    best_player_scoring?: { player_name: string; matches: number; goals: number } | null;
  };
  leaguePpm?: {
    career_ppm: number;
    best: PpmRow | null;
    worst: PpmRow | null;
    seasons: PpmRow[];
  };
  seasons?: SeasonCardRow[];
  transfers?: {
    spent: number;
    received: number;
    net: number;
    incoming?: TransferLedgerItem[];
    outgoing?: TransferLedgerItem[];
  } | null;
  leaderboards?: {
    total_players: number;
    goals: LeaderboardPlayer[];
    assists: LeaderboardPlayer[];
    apps: LeaderboardPlayer[];
    rating: LeaderboardPlayer[];
  } | null;
  rivals?: RivalRow[];
  total_rivals?: number;
  clutch?: ClutchRow[];
  partnerships?: PartnershipRow[];
  stadiums?: {
    featured: StadiumRow | null;
    all: StadiumRow[];
  } | null;
};

export type CareerSummaryViewProps = {
  saveId: number;
  teamName: string | null;
  /** Cached career stats already fetched by HomeView for the hero sub-line.
   *  Pass them in so we don't double-fetch the same endpoint. */
  career: CareerStats | null;
  loading?: boolean;
  /** Tap a player name (search, leaderboard, clutch, partnership) → open
   *  PlayerProfileSheet. */
  onSelectPlayer?: (name: string) => void;
  /** Tap a Season card / League PPM row → jump to that season's
   *  Dashboard (HomeView flips to Season mode). */
  onSelectSeason?: (seasonId: number) => void;
  /** Tap a Rival row → open TeamProfileSheet (handler lives in SaveScope). */
  onSelectTeam?: (teamName: string) => void;
  /** Tap a By-competition row → switch to the Matches tab. */
  onGoToMatches?: () => void;
  /** Tap a match in a streak/headline drill-down → open MatchDetailSheet. */
  onSelectMatch?: (matchId: number) => void;
};

type HeadlineKey =
  | 'matches'
  | 'wins'
  | 'draws'
  | 'losses'
  | 'goals_for'
  | 'goals_against'
  | 'clean_sheets'
  | 'win_rate';

type StreakKey =
  | 'current_win'
  | 'current_league_win'
  | 'current_unbeaten'
  | 'current_scoring'
  | 'current_clean_sheet'
  | 'best_win'
  | 'best_league_win'
  | 'best_unbeaten'
  | 'best_scoring'
  | 'best_clean_sheet';

/* ─── Career stat categories (mirrors the single-season Stats view) ───── */

type CareerCatId =
  | 'trajectoryCat'
  | 'styleCat'
  | 'legendsCat'
  | 'honoursCat'
  | 'streaksCat'
  | 'rivalsCat'
  | 'recruitmentCat';

const CAREER_CATEGORIES: ReadonlyArray<{ id: CareerCatId; label: string; emoji: string }> = [
  { id: 'trajectoryCat', label: 'Trajectory', emoji: '📈' },
  { id: 'styleCat', label: 'Playing Style', emoji: '🎮' },
  { id: 'legendsCat', label: 'Legends', emoji: '🎯' },
  { id: 'honoursCat', label: 'Honours', emoji: '🏆' },
  { id: 'streaksCat', label: 'Streaks & Records', emoji: '🔥' },
  { id: 'rivalsCat', label: 'Rivals & Venues', emoji: '⚔️' },
  { id: 'recruitmentCat', label: 'Recruitment', emoji: '💰' },
];
const CAREER_CAT_IDS = CAREER_CATEGORIES.map((c) => c.id);

export function CareerSummaryView({
  saveId,
  teamName,
  career,
  loading = false,
  onSelectPlayer,
  onSelectSeason,
  onSelectTeam,
  onGoToMatches,
  onSelectMatch,
}: CareerSummaryViewProps) {
  const [headlineKey, setHeadlineKey] = React.useState<HeadlineKey | null>(null);
  const [streakKey, setStreakKey] = React.useState<StreakKey | null>(null);
  const [trophyKey, setTrophyKey] = React.useState<string | null>(null);
  const [stadiumName, setStadiumName] = React.useState<string | null>(null);
  const [transferView, setTransferView] = React.useState<TransferLedgerView | null>(null);
  const [ppmSheetOpen, setPpmSheetOpen] = React.useState(false);
  const [advKey, setAdvKey] = React.useState<AdvancedMetricKey | null>(null);
  const { advanced } = usePreferences();
  const cats = useCollapseGroup('career-categories', CAREER_CAT_IDS);
  const hofUrl = teamName
    ? `/api/hall-of-fame/${encodeURIComponent(teamName)}?saveId=${saveId}`
    : null;
  const { data: hof } = useFetch<HofResponse>(hofUrl, {
    persistKey: hofUrl ?? undefined,
  });
  const recordsUrl = `/api/saves/${saveId}/career-records`;
  const { data: records } = useFetch<CareerRecordsResponse>(recordsUrl, {
    persistKey: recordsUrl,
  });

  // FM season name → id lookup so trophy years (which arrive as season
  // names from /api/hall-of-fame) can be tapped to jump into the
  // matching season's Dashboard. Computed once per records snapshot.
  const fmSeasonByName = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of records?.seasons ?? []) map[s.season_name] = s.season_id;
    return map;
  }, [records?.seasons]);

  if (loading && !career) {
    return (
      <KpiTile>
        <EmptyState
          icon={<span>🏆</span>}
          title="Crunching the all-time numbers…"
          description="One moment while we sum every match in this save."
        />
      </KpiTile>
    );
  }

  if (!career || !career.total_matches) {
    return (
      <KpiTile>
        <EmptyState
          icon={<span>🏆</span>}
          title="No matches yet"
          description="Upload your first Football Manager screenshots to start building this save's all-time picture."
        />
      </KpiTile>
    );
  }

  const winRate =
    career.total_matches && career.total_matches > 0
      ? (((career.wins ?? 0) / career.total_matches) * 100).toFixed(1)
      : '0.0';

  const adv = career.advanced ?? null;
  const seasons = records?.seasons ?? [];
  const lb = records?.leaderboards ?? null;

  // A season counts as "finished" once its recognised league is fully played
  // out (league matches >= the format's full schedule). Seasons whose league
  // isn't recognised are treated as finished so we never hide real history.
  const completedSeasonIds = new Set<number>();
  for (const p of records?.leaguePpm?.seasons ?? []) {
    const fmt = p.league_name ? (LEAGUE_FORMATS as any)[p.league_name] : null;
    if (!fmt || p.league_matches >= fmt.totalMatches) completedSeasonIds.add(p.season_id);
  }
  const completedSeasons = seasons.filter((s) => completedSeasonIds.has(s.season_id));

  // Bucket every section into its category. Each push is gated by the same
  // condition the section uses internally, so a category only appears when it
  // has real content and its count stays accurate.
  const catNodes: Record<CareerCatId, React.ReactNode[]> = {
    trajectoryCat: [],
    styleCat: [],
    legendsCat: [],
    honoursCat: [],
    streaksCat: [],
    rivalsCat: [],
    recruitmentCat: [],
  };

  // 📈 Trajectory
  if (seasons.length > 0) {
    catNodes.trajectoryCat.push(
      <SeasonTrendChart
        seasons={seasons}
        label="League points by season"
        valueOf={(s) => s.league_points}
        format={(v) => String(v)}
      />,
      <SeasonTrendChart
        seasons={seasons}
        label="Goal difference by season"
        valueOf={(s) => s.goals_for - s.goals_against}
        format={(v) => `${v >= 0 ? '+' : ''}${v}`}
      />,
      <SeasonTrendChart
        seasons={seasons}
        label="Win % by season"
        valueOf={(s) => (s.played > 0 ? (s.wins / s.played) * 100 : 0)}
        format={(v) => `${v.toFixed(0)}%`}
      />,
    );
  }
  if (records?.leaguePpm) {
    catNodes.trajectoryCat.push(
      <LeaguePpmSection
        data={records.leaguePpm}
        onSelectSeason={onSelectSeason}
        onOpenSheet={() => setPpmSheetOpen(true)}
      />,
    );
  }
  if (seasons.length > 0) {
    catNodes.trajectoryCat.push(
      <SeasonsListSection rows={seasons} onSelectSeason={onSelectSeason} />,
    );
  }

  // 🎮 Playing Style — the tactical-identity banner + bars lead the section,
  // followed by the themed advanced-metric groups.
  if (adv) {
    catNodes.styleCat.push(
      <PlayingStyleCard
        poss={Math.round(adv.avg_possession ?? 0)}
        xgm={adv.avg_xg ?? 0}
        conv={Math.round(adv.avg_shot_conversion ?? 0)}
        oppda={Math.round((adv.avg_oppda ?? 0) * 10) / 10}
        advanced={advanced}
      />,
    );
    for (const g of STYLE_GROUPS) {
      if (!g.keys.some((k) => adv[k] != null)) continue;
      catNodes.styleCat.push(
        <AdvancedGroup title={g.title} keys={g.keys} advanced={adv} onTap={setAdvKey} />,
      );
    }
  }

  // 🎯 Legends
  if (lb && lb.total_players > 0) {
    catNodes.legendsCat.push(
      <LeaderboardsSection data={lb} onSelectPlayer={onSelectPlayer} />,
      <GoalInvolvementSection goals={lb.goals} assists={lb.assists} onSelectPlayer={onSelectPlayer} />,
    );
  }
  if (records?.clutch && records.clutch.length > 0) {
    catNodes.legendsCat.push(
      <ClutchSection rows={records.clutch} onSelectPlayer={onSelectPlayer} />,
    );
  }
  if (records?.partnerships && records.partnerships.length > 0) {
    catNodes.legendsCat.push(
      <PartnershipsSection rows={records.partnerships} onSelectPlayer={onSelectPlayer} />,
    );
  }

  // 🏆 Honours
  if (hof?.trophies && Object.keys(hof.trophies).length > 0) {
    catNodes.honoursCat.push(
      <TrophyCabinet
        trophies={hof.trophies}
        totalTrophies={hof.totalTrophies ?? null}
        onSelectTrophy={setTrophyKey}
      />,
    );
  }
  if (seasons.some((s) => s.trophies.length > 0)) {
    catNodes.honoursCat.push(
      <TrophyTimelineSection seasons={seasons} onSelectSeason={onSelectSeason} />,
    );
  }
  if (records?.byCompetition && records.byCompetition.length > 0) {
    catNodes.honoursCat.push(
      <ByCompetitionSection rows={records.byCompetition} onTap={onGoToMatches} />,
    );
  }

  // 🔥 Streaks & Records
  if (records?.streaks) {
    catNodes.streaksCat.push(
      <StreaksSection data={records.streaks} onSelect={setStreakKey} />,
    );
  }
  if (completedSeasons.length > 0) {
    catNodes.streaksCat.push(
      <BestWorstSeasonsSection seasons={completedSeasons} onSelectSeason={onSelectSeason} />,
    );
  }

  // ⚔️ Rivals & Venues
  if (records?.rivals && records.rivals.length > 0) {
    catNodes.rivalsCat.push(
      <RivalsSection
        rows={records.rivals}
        total={records.total_rivals ?? records.rivals.length}
        onSelectTeam={onSelectTeam}
      />,
      <CareerBogeyTeamsSection rows={records.rivals} onSelectTeam={onSelectTeam} />,
    );
  }
  if (records?.stadiums && records.stadiums.all.length > 0) {
    catNodes.rivalsCat.push(
      <StadiumsSection data={records.stadiums} onSelectStadium={setStadiumName} />,
    );
  }

  // 💰 Recruitment
  if (records?.transfers) {
    catNodes.recruitmentCat.push(
      <TransfersSection data={records.transfers} onSelect={setTransferView} />,
    );
  }

  return (
    <div className="space-y-4 md:space-y-5">
      <HeadlineGrid
        career={career}
        winRate={winRate}
        onSelect={setHeadlineKey}
      />
      <PlayerSearch saveId={saveId} onSelect={onSelectPlayer} />
      <CollapseControls onExpandAll={cats.expandAll} onCollapseAll={cats.collapseAll} />
      {CAREER_CATEGORIES.map((cat) => {
        const list = catNodes[cat.id];
        if (list.length === 0) return null;
        const open = cats.isOpen(cat.id);
        return (
          <section key={cat.id}>
            <CareerCategoryHeader
              emoji={cat.emoji}
              label={cat.label}
              count={list.length}
              open={open}
              onToggle={() => cats.toggle(cat.id)}
            />
            {open && (
              <div className="mt-3 space-y-4 md:space-y-5">
                {list.map((node, i) => (
                  <React.Fragment key={i}>{node}</React.Fragment>
                ))}
                <button
                  type="button"
                  onClick={() => cats.toggle(cat.id)}
                  className="w-full px-3 py-2 rounded-xl border border-[color:var(--line)] bg-[var(--surface-2)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)] transition-colors"
                >
                  Collapse {cat.label} ▴
                </button>
              </div>
            )}
          </section>
        );
      })}

      <HeadlineDetailSheet
        statKey={headlineKey}
        seasons={records?.seasons ?? []}
        onClose={() => setHeadlineKey(null)}
        onSelectSeason={onSelectSeason}
      />
      <StreakDetailSheet
        streakKey={streakKey}
        matches={records?.streaks?.matches ?? null}
        onClose={() => setStreakKey(null)}
        onSelectMatch={onSelectMatch}
      />
      <TrophyDetailSheet
        open={trophyKey !== null}
        title={
          (trophyKey && hof?.trophies?.[trophyKey]?.name) ??
          trophyKey?.replace(/^trophy_/, '').replace(/_/g, ' ') ??
          ''
        }
        historicalYears={
          (trophyKey && hof?.trophies?.[trophyKey]?.years) ?? []
        }
        fmYears={(trophyKey && hof?.trophies?.[trophyKey]?.fmYears) ?? []}
        fmSeasonByName={fmSeasonByName}
        onClose={() => setTrophyKey(null)}
        onSelectSeason={onSelectSeason}
      />
      <StadiumDetailSheet
        open={stadiumName !== null}
        stadiumName={stadiumName}
        teamName={teamName}
        onClose={() => setStadiumName(null)}
        onSelectMatch={onSelectMatch}
      />
      <TransferLedgerSheet
        open={transferView !== null}
        view={transferView ?? 'all'}
        spent={records?.transfers?.spent ?? 0}
        received={records?.transfers?.received ?? 0}
        net={records?.transfers?.net ?? 0}
        incoming={records?.transfers?.incoming ?? []}
        outgoing={records?.transfers?.outgoing ?? []}
        onClose={() => setTransferView(null)}
        onSelectPlayer={onSelectPlayer}
        onSelectSeason={onSelectSeason}
      />
      <StatPerSeasonSheet
        open={ppmSheetOpen}
        title="League PPM"
        description={
          records?.leaguePpm
            ? `Career · ${records.leaguePpm.career_ppm.toFixed(2)}`
            : 'Per-season values'
        }
        rows={(records?.leaguePpm?.seasons ?? [])
          .filter((s) => s.league_matches > 0)
          .sort((a, b) => b.league_ppm - a.league_ppm)
          .map((s) => ({
            key: s.season_id,
            label: s.season_name,
            sub: `${s.league_points} pts · ${s.league_matches} matches${s.league_name ? ` · ${s.league_name}` : ''}`,
            value: s.league_ppm.toFixed(2),
            highlight: true,
            onSelect: onSelectSeason
              ? () => onSelectSeason(s.season_id)
              : undefined,
          }))}
        onClose={() => setPpmSheetOpen(false)}
      />
      <AdvancedStatPerSeasonSheet
        open={advKey !== null}
        saveId={saveId}
        metricKey={advKey}
        metricLabel={advKey ? METRIC_META[advKey].label : ''}
        unit={advKey ? METRIC_META[advKey].unit : undefined}
        onClose={() => setAdvKey(null)}
      />
    </div>
  );
}

/* ─── Headline drill-down ─────────────────────────────────────────────── */

const HEADLINE_LABELS: Record<HeadlineKey, string> = {
  matches: 'Matches',
  wins: 'Wins',
  draws: 'Drawn',
  losses: 'Lost',
  goals_for: 'Goals for',
  goals_against: 'Goals against',
  clean_sheets: 'Clean sheets',
  win_rate: 'Win rate',
};

function headlineValueForSeason(key: HeadlineKey, s: SeasonCardRow): React.ReactNode {
  switch (key) {
    case 'matches':
      return s.played;
    case 'wins':
      return s.wins;
    case 'draws':
      return s.draws;
    case 'losses':
      return s.losses;
    case 'goals_for':
      return s.goals_for;
    case 'goals_against':
      return s.goals_against;
    case 'clean_sheets':
      return s.clean_sheets;
    case 'win_rate':
      return s.played > 0 ? `${((s.wins / s.played) * 100).toFixed(1)}%` : '0.0%';
  }
}

function HeadlineDetailSheet({
  statKey,
  seasons,
  onClose,
  onSelectSeason,
}: {
  statKey: HeadlineKey | null;
  seasons: SeasonCardRow[];
  onClose: () => void;
  onSelectSeason?: (seasonId: number) => void;
}) {
  const rows: StatPerSeasonRow[] = React.useMemo(() => {
    if (!statKey) return [];
    return seasons.map((s) => ({
      key: s.season_id,
      label: s.season_name,
      sub: `${s.played} ${s.played === 1 ? 'match' : 'matches'}`,
      value: headlineValueForSeason(statKey, s),
      highlight:
        statKey === 'wins' ||
        statKey === 'clean_sheets' ||
        statKey === 'win_rate' ||
        statKey === 'goals_for',
      onSelect: onSelectSeason ? () => onSelectSeason(s.season_id) : undefined,
    }));
  }, [statKey, seasons, onSelectSeason]);
  return (
    <StatPerSeasonSheet
      open={statKey !== null}
      title={statKey ? HEADLINE_LABELS[statKey] : ''}
      rows={rows}
      onClose={onClose}
    />
  );
}

/* ─── Streak drill-down ───────────────────────────────────────────────── */

const STREAK_LABELS: Record<StreakKey, { title: string; description: string }> = {
  current_win: { title: 'Current win streak', description: 'Most recent consecutive wins' },
  current_league_win: { title: 'Current league win streak', description: 'Most recent league-only wins' },
  current_unbeaten: { title: 'Current unbeaten streak', description: 'Most recent wins + draws' },
  current_scoring: { title: 'Current scoring run', description: 'Most recent matches where we scored' },
  current_clean_sheet: { title: 'Current clean-sheet streak', description: 'Most recent matches without conceding' },
  best_win: { title: 'Best win streak', description: 'Longest run of consecutive wins' },
  best_league_win: { title: 'Best league win streak', description: 'Longest league-only winning run' },
  best_unbeaten: { title: 'Best unbeaten streak', description: 'Longest run without a loss' },
  best_scoring: { title: 'Best scoring run', description: 'Longest run scoring in every match' },
  best_clean_sheet: { title: 'Best clean-sheet streak', description: 'Longest run without conceding' },
};

function StreakDetailSheet({
  streakKey,
  matches,
  onClose,
  onSelectMatch,
}: {
  streakKey: StreakKey | null;
  matches: StreakMatchesBlock | null;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
}) {
  const open = streakKey !== null;
  const label = streakKey ? STREAK_LABELS[streakKey] : null;
  const list = streakKey && matches ? (matches[streakKey] ?? []) : [];
  return (
    <StreakMatchesSheet
      open={open}
      title={label?.title ?? ''}
      description={label?.description}
      matches={list}
      onClose={onClose}
      onSelectMatch={onSelectMatch}
    />
  );
}

/* ─── Headline ─────────────────────────────────────────────────────────── */

function HeadlineGrid({
  career,
  winRate,
  onSelect,
}: {
  career: CareerStats;
  winRate: string;
  onSelect?: (key: HeadlineKey) => void;
}) {
  return (
    <section>
      <LabelTiny className="mb-2">Headline</LabelTiny>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <BigTile
          label="Matches"
          value={career.total_matches ?? 0}
          onClick={onSelect ? () => onSelect('matches') : undefined}
        />
        <BigTile
          label="Wins"
          value={career.wins ?? 0}
          tone="team"
          onClick={onSelect ? () => onSelect('wins') : undefined}
        />
      </div>
      <div className="grid grid-cols-4 gap-2 mb-2">
        <SmallTile
          label="Drawn"
          value={career.draws ?? 0}
          onClick={onSelect ? () => onSelect('draws') : undefined}
        />
        <SmallTile
          label="Lost"
          value={career.losses ?? 0}
          tone="loss"
          onClick={onSelect ? () => onSelect('losses') : undefined}
        />
        <SmallTile
          label="CS"
          value={career.clean_sheets ?? 0}
          tone="team"
          onClick={onSelect ? () => onSelect('clean_sheets') : undefined}
        />
        <SmallTile
          label="Win %"
          value={winRate}
          tone="team"
          onClick={onSelect ? () => onSelect('win_rate') : undefined}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <BigTile
          label="Goals for"
          value={career.goals_for ?? 0}
          onClick={onSelect ? () => onSelect('goals_for') : undefined}
        />
        <BigTile
          label="Goals against"
          value={career.goals_against ?? 0}
          tone="loss"
          onClick={onSelect ? () => onSelect('goals_against') : undefined}
        />
      </div>
    </section>
  );
}

function BigTile({
  label,
  value,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
  onClick?: () => void;
}) {
  const inner = (
    <>
      <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-2xl font-bold tabular-nums mt-1 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-[color:var(--neg)]'
              : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </>
  );
  return (
    <KpiTile
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      className={onClick ? 'cursor-pointer hover:border-[color:var(--accent)] transition-colors' : ''}
    >
      {inner}
    </KpiTile>
  );
}

function SmallTile({
  label,
  value,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
  onClick?: () => void;
}) {
  const inner = (
    <>
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-base md:text-lg font-bold tabular-nums mt-0.5 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-[color:var(--neg)]'
              : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </>
  );
  return (
    <KpiTile
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      className={
        'text-center !p-2 ' +
        (onClick ? 'cursor-pointer hover:border-[color:var(--accent)] transition-colors' : '')
      }
    >
      {inner}
    </KpiTile>
  );
}

/* ─── Advanced stats ──────────────────────────────────────────────────── */

type AdvancedRow = {
  key: AdvancedMetricKey;
  label: string;
  /** unit appended to the value when present. */
  unit?: string;
  /** Highlight the value with the team accent (marquee metrics). */
  team?: boolean;
  /** Hidden behind Show-more by default — false = visible. */
  hidden?: boolean;
};

const METRIC_META: Record<AdvancedMetricKey, { label: string; unit?: string; team?: boolean }> = {
  avg_possession: { label: 'Possession', unit: '%', team: true },
  avg_xg: { label: 'xG / match' },
  avg_oppda: { label: 'OPPDA' },
  avg_shot_conversion: { label: 'Shot conversion', unit: '%', team: true },
  avg_pass_accuracy: { label: 'Pass accuracy', unit: '%', team: true },
  shots_on_target_pct: { label: 'Shots on target', unit: '%', team: true },
  crossing_accuracy: { label: 'Crossing accuracy', unit: '%' },
  avg_shots: { label: 'Shots / match' },
  avg_shots_on_target: { label: 'On target / match' },
  avg_corners: { label: 'Corners / match' },
  avg_ccc: { label: 'Clear-cut chances' },
  avg_final_third: { label: 'Final-third passes' },
  avg_fouls: { label: 'Fouls / match' },
  avg_offsides: { label: 'Offsides / match' },
  avg_woodwork: { label: 'Woodwork / match' },
  penalties_scored: { label: 'Penalties scored', team: true },
  penalties_won: { label: 'Penalties won', team: true },
  own_goals: { label: 'Own goals' },
};

// Playing-style groupings — every advanced metric lands in exactly one group.
const STYLE_GROUPS: ReadonlyArray<{ id: string; title: string; keys: AdvancedMetricKey[] }> = [
  { id: 'attacking', title: 'Attacking', keys: ['avg_possession', 'avg_final_third', 'avg_shots', 'avg_ccc', 'avg_corners'] },
  { id: 'finishing', title: 'Finishing', keys: ['avg_xg', 'avg_shot_conversion', 'avg_shots_on_target', 'shots_on_target_pct', 'avg_woodwork', 'penalties_scored', 'penalties_won'] },
  { id: 'buildup', title: 'Possession & build-up', keys: ['avg_pass_accuracy', 'crossing_accuracy', 'avg_oppda'] },
  { id: 'discipline', title: 'Discipline & errors', keys: ['avg_fouls', 'avg_offsides', 'own_goals'] },
];

function formatAdvanced(row: AdvancedRow, value: number | null | undefined): string {
  if (value == null) return '–';
  if (row.key === 'avg_xg' || row.key === 'avg_oppda' || row.key === 'avg_woodwork') {
    return `${value.toFixed(2)}${row.unit ?? ''}`;
  }
  if (
    row.key === 'penalties_scored' ||
    row.key === 'penalties_won' ||
    row.key === 'own_goals'
  ) {
    return String(Math.round(value));
  }
  return `${value.toFixed(1)}${row.unit ?? ''}`;
}

/* ─── Playing-style metric group (tap a row → per-season drill-down) ───── */

function AdvancedGroup({
  title,
  keys,
  advanced,
  onTap,
}: {
  title: string;
  keys: AdvancedMetricKey[];
  advanced: AdvancedSnapshot;
  onTap: (key: AdvancedMetricKey) => void;
}) {
  const rows = keys.map((k) => ({ key: k, ...METRIC_META[k] }));
  if (!rows.some((r) => advanced[r.key] != null)) return null;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>{title}</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">tap a row · per-season</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {rows.map((row) => (
            <li key={row.key}>
              <button
                type="button"
                onClick={() => onTap(row.key)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <span className="text-xs text-[color:var(--ink-2)] uppercase tracking-wider font-semibold">
                  {row.label}
                </span>
                <span
                  className={
                    'text-sm font-bold tabular-nums ' +
                    (row.team ? 'team-text' : 'text-[color:var(--ink)]')
                  }
                >
                  {formatAdvanced(row, advanced[row.key])}
                  <span className="text-[color:var(--ink-4)] ml-1.5 text-xs">→</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Category header (theme-aware, mirrors the single-season Stats view) ─ */

function CareerCategoryHeader({
  emoji,
  label,
  count,
  open,
  onToggle,
}: {
  emoji: string;
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="flex items-center justify-between w-full px-4 py-3 rounded-2xl border border-[color:var(--line)] bg-[var(--surface-2)] hover:border-[color:var(--ink-4)] transition-colors select-none"
    >
      <span className="flex items-center gap-2 text-sm font-semibold text-[color:var(--ink)]">
        <span aria-hidden="true">{emoji}</span>
        {label}
        <span className="text-[10px] text-[color:var(--ink-3)] bg-[var(--surface-3)] px-2 py-0.5 rounded-full tabular-nums">
          {count}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={
          'text-[color:var(--ink-2)] text-xs transition-transform duration-150 ' +
          (open ? 'rotate-180' : '')
        }
      >
        ▾
      </span>
    </button>
  );
}

/* ─── Season trend chart (points / GD / win% by season) ───────────────── */

function SeasonTrendChart({
  seasons,
  valueOf,
  label,
  format,
}: {
  seasons: SeasonCardRow[];
  valueOf: (s: SeasonCardRow) => number;
  label: string;
  format: (v: number) => string;
}) {
  const rows = [...seasons]
    .sort((a, b) => a.season_id - b.season_id)
    .map((s) => ({ name: s.season_name, v: valueOf(s) }));
  if (rows.length === 0) return null;
  const vals = rows.map((r) => r.v);
  const max = Math.max(...vals, 0);
  const min = Math.min(...vals, 0);
  const range = max - min || 1;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>{label}</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">{rows.length} seasons</p>
      </div>
      <KpiTile>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="grid grid-cols-[3rem_1fr_2.75rem] items-center gap-2">
              <span className="text-[10px] text-[color:var(--ink-3)] tabular-nums truncate">{r.name}</span>
              <div className="h-2 bg-white/[0.05] rounded-full overflow-hidden">
                <div
                  className="h-full team-bg rounded-full"
                  style={{ width: `${Math.max(4, ((r.v - min) / range) * 100)}%` }}
                />
              </div>
              <span className="text-xs font-bold tabular-nums text-[color:var(--ink)] text-right">{format(r.v)}</span>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Best & worst seasons ────────────────────────────────────────────── */

function BestWorstSeasonsSection({
  seasons,
  onSelectSeason,
}: {
  seasons: SeasonCardRow[];
  onSelectSeason?: (id: number) => void;
}) {
  if (seasons.length === 0) return null;
  const gd = (s: SeasonCardRow) => s.goals_for - s.goals_against;
  const byPoints = [...seasons].sort((a, b) => b.league_points - a.league_points || gd(b) - gd(a));
  const best = byPoints[0];
  const worst = byPoints[byPoints.length - 1];
  const mostGoals = [...seasons].sort((a, b) => b.goals_for - a.goals_for)[0];
  const mostTrophies = [...seasons].sort((a, b) => b.trophies.length - a.trophies.length)[0];
  const items: Array<{ label: string; s: SeasonCardRow; detail: string; tone: 'team' | 'neg' | 'default' }> = [
    { label: 'Best season', s: best, detail: `${best.league_points} pts · ${best.wins}-${best.draws}-${best.losses}`, tone: 'team' },
    { label: 'Toughest season', s: worst, detail: `${worst.league_points} pts · ${worst.wins}-${worst.draws}-${worst.losses}`, tone: 'neg' },
    { label: 'Most goals', s: mostGoals, detail: `${mostGoals.goals_for} scored`, tone: 'default' },
  ];
  if (mostTrophies.trophies.length > 0) {
    items.push({
      label: 'Most silverware',
      s: mostTrophies,
      detail: `${mostTrophies.trophies.length} ${mostTrophies.trophies.length === 1 ? 'trophy' : 'trophies'}`,
      tone: 'team',
    });
  }
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Best &amp; worst seasons</LabelTiny>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {items.map((it) => (
            <li key={it.label}>
              <button
                type="button"
                disabled={!onSelectSeason}
                onClick={() => onSelectSeason?.(it.s.season_id)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors disabled:cursor-default"
              >
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] font-semibold">{it.label}</p>
                  <p className="text-sm text-[color:var(--ink)] truncate">{it.s.season_name}</p>
                </div>
                <span
                  className={
                    'text-xs font-bold tabular-nums shrink-0 text-right ' +
                    (it.tone === 'team' ? 'team-text' : it.tone === 'neg' ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]')
                  }
                >
                  {it.detail}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Goal involvement (goals + assists leaders) ──────────────────────── */

function GoalInvolvementSection({
  goals,
  assists,
  onSelectPlayer,
}: {
  goals: LeaderboardPlayer[];
  assists: LeaderboardPlayer[];
  onSelectPlayer?: (name: string) => void;
}) {
  const map = new Map<number, LeaderboardPlayer>();
  for (const p of [...goals, ...assists]) if (!map.has(p.id)) map.set(p.id, p);
  const rows = [...map.values()]
    .map((p) => ({ ...p, ga: p.goals + p.assists }))
    .filter((p) => p.ga > 0)
    .sort((a, b) => b.ga - a.ga)
    .slice(0, 10);
  if (rows.length === 0) return null;
  const max = rows[0].ga;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Goal involvement</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">goals + assists</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {rows.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={!onSelectPlayer}
                onClick={() => onSelectPlayer?.(p.name)}
                className="w-full grid grid-cols-[18px_1fr_auto] items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors disabled:cursor-default"
              >
                <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">{i + 1}</span>
                <div className="min-w-0">
                  <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{p.name}</p>
                  <div className="mt-1 h-1.5 bg-white/[0.05] rounded-full overflow-hidden">
                    <div className="h-full team-bg rounded-full" style={{ width: `${(p.ga / max) * 100}%` }} />
                  </div>
                </div>
                <span className="text-right tabular-nums shrink-0">
                  <span className="text-sm font-bold team-text">{p.ga}</span>
                  <span className="block text-[10px] text-[color:var(--ink-3)]">{p.goals}G {p.assists}A</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Trophy timeline (honours by season) ─────────────────────────────── */

function TrophyTimelineSection({
  seasons,
  onSelectSeason,
}: {
  seasons: SeasonCardRow[];
  onSelectSeason?: (id: number) => void;
}) {
  const rows = [...seasons]
    .sort((a, b) => b.season_id - a.season_id)
    .filter((s) => s.trophies.length > 0);
  if (rows.length === 0) return null;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Trophy timeline</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {rows.length} winning {rows.length === 1 ? 'season' : 'seasons'}
        </p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {rows.map((s) => (
            <li key={s.season_id}>
              <button
                type="button"
                disabled={!onSelectSeason}
                onClick={() => onSelectSeason?.(s.season_id)}
                className="w-full px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors disabled:cursor-default"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-[color:var(--ink)] font-semibold">{s.season_name}</span>
                  <span className="text-[10px] text-[color:var(--ink-3)] tabular-nums shrink-0">{s.trophies.length}×</span>
                </div>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {s.trophies.map((t, i) => (
                    <span
                      key={i}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-3)] text-[color:var(--ink-2)]"
                    >
                      🏆 {t.competition}
                    </span>
                  ))}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Bogey teams (lowest career win rate) ────────────────────────────── */

function CareerBogeyTeamsSection({
  rows,
  onSelectTeam,
}: {
  rows: RivalRow[];
  onSelectTeam?: (name: string) => void;
}) {
  const sorted = [...rows].sort((a, b) => a.win_rate - b.win_rate || b.played - a.played).slice(0, 8);
  if (sorted.length === 0) return null;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Bogey teams</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">lowest win rate</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {sorted.map((r) => (
            <li key={r.opponent}>
              <button
                type="button"
                disabled={!onSelectTeam}
                onClick={() => onSelectTeam?.(r.opponent)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors disabled:cursor-default"
              >
                <div className="min-w-0">
                  <p
                    className="fmx-club-name text-sm font-semibold truncate"
                    style={{ ['--club-h' as never]: clubAccent(r.opponent).h, ['--club-s' as never]: clubAccent(r.opponent).s }}
                  >
                    {r.opponent}
                  </p>
                  <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
                    {r.wins}-{r.draws}-{r.losses} in {r.played}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums text-[color:var(--neg)] shrink-0">{r.win_rate.toFixed(0)}%</span>
              </button>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Trophy cabinet ──────────────────────────────────────────────────── */

const TROPHY_NAME_FALLBACK: Record<string, string> = {
  trophy_league: "Ligat Ha'Al",
  trophy_cup: 'State Cup',
  trophy_toto: 'Toto Cup',
  trophy_super: 'Super Cup',
};

function TrophyCabinet({
  trophies,
  totalTrophies,
  onSelectTrophy,
}: {
  trophies: Record<string, HofTrophy> | null;
  totalTrophies: number | null;
  onSelectTrophy?: (key: string) => void;
}) {
  const rows = React.useMemo(() => {
    if (!trophies) return [] as Array<{ key: string; name: string; total: number }>;
    return Object.entries(trophies)
      .map(([key, t]) => {
        const fallback = TROPHY_NAME_FALLBACK[key] ?? key.replace(/^trophy_/, '').replace(/_/g, ' ');
        const name = t.name ?? fallback;
        const total = (t.years?.length ?? 0) + (t.fmYears?.length ?? 0);
        return { key, name, total };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [trophies]);

  if (rows.length === 0) return null;

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Trophy cabinet</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {totalTrophies ?? rows.reduce((acc, r) => acc + r.total, 0)} titles
        </p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {rows.map((row) => {
            const inner = (
              <>
                <span
                  className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold tabular-nums"
                  style={{
                    background: 'rgba(251,191,36,0.10)',
                    border: '1px solid rgba(251,191,36,0.30)',
                    color: '#fbbf24',
                  }}
                >
                  {row.total}
                </span>
                <p className="flex-1 text-sm text-[color:var(--ink)] font-semibold truncate">
                  {row.name}
                </p>
                <span className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest">
                  {row.total === 1 ? '× 1' : `× ${row.total}`}
                </span>
              </>
            );
            return onSelectTrophy ? (
              <li key={row.key}>
                <button
                  type="button"
                  onClick={() => onSelectTrophy(row.key)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
                >
                  {inner}
                </button>
              </li>
            ) : (
              <li
                key={row.key}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                {inner}
              </li>
            );
          })}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Player search ───────────────────────────────────────────────────── */

type SearchPlayer = {
  id: number;
  name: string;
  position: string | null;
  apps?: number;
  goals?: number;
};

function PlayerSearch({
  saveId,
  onSelect,
}: {
  saveId: number;
  onSelect?: (name: string) => void;
}) {
  const [query, setQuery] = React.useState('');
  const trimmed = query.trim();
  const url =
    trimmed.length >= 2
      ? `/api/saves/${saveId}/players/search?q=${encodeURIComponent(trimmed)}`
      : null;
  const { data, loading } = useFetch<{ players: SearchPlayer[] }>(url);

  return (
    <section>
      <LabelTiny className="mb-2">Search players</LabelTiny>
      <div className="bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-xl px-3 py-2 flex items-center gap-2">
        <span className="text-[color:var(--ink-3)] text-sm" aria-hidden="true">⌕</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search players across all seasons…"
          className="flex-1 bg-transparent border-none outline-none text-sm text-[color:var(--ink)] placeholder-gray-600"
        />
      </div>
      {trimmed.length >= 2 && (
        <KpiTile noPadding className="overflow-hidden mt-2">
          {loading && !data ? (
            <p className="text-center text-[11px] text-[color:var(--ink-3)] py-4">
              Searching…
            </p>
          ) : !data || data.players.length === 0 ? (
            <p className="text-center text-[11px] text-[color:var(--ink-3)] py-4">
              No players match "{trimmed}".
            </p>
          ) : (
            <ul className="divide-y divide-[color:var(--line)]">
              {data.players.slice(0, 8).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(p.name)}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.02] transition-colors"
                  >
                    <span className="shrink-0 w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-[9px] font-bold bg-[color:var(--surface-3)] text-[color:var(--ink-2)]">
                      {p.position ?? '–'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-[color:var(--ink)] truncate">{p.name}</p>
                      {(p.apps != null || p.goals != null) && (
                        <p className="text-[10px] text-[color:var(--ink-3)]">
                          {p.apps != null ? `${p.apps} apps` : null}
                          {p.apps != null && p.goals != null ? ' · ' : null}
                          {p.goals != null ? `${p.goals} goals` : null}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </KpiTile>
      )}
    </section>
  );
}

/* ─── League points per match ─────────────────────────────────────────── */

function LeaguePpmSection({
  data,
  onSelectSeason,
  onOpenSheet,
}: {
  data: NonNullable<CareerRecordsResponse['leaguePpm']>;
  onSelectSeason?: (seasonId: number) => void;
  /** Tapping Career / Best / Worst tiles opens the per-season list,
   *  consistent with how the Headline tiles behave. */
  onOpenSheet?: () => void;
}) {
  const [showAll, setShowAll] = React.useState(false);

  // Default visible set per spec: top 2 best seasons by PPM. Falls back to
  // whatever's there if the user has fewer than two recorded seasons.
  const visibleSeasons = React.useMemo(() => {
    if (showAll) return data.seasons;
    return [...data.seasons]
      .filter((s) => s.league_matches > 0)
      .sort((a, b) => b.league_ppm - a.league_ppm)
      .slice(0, 2);
  }, [data.seasons, showAll]);

  if (data.seasons.length === 0) return null;

  const leagueLabel = data.best?.league_name ?? data.worst?.league_name ?? null;

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>League points / match</LabelTiny>
        {leagueLabel && (
          <p className="text-[10px] text-[color:var(--ink-3)]">{leagueLabel}</p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 mb-2">
        <PpmStat
          label="Career"
          value={data.career_ppm.toFixed(2)}
          tone="team"
          onClick={onOpenSheet}
        />
        <PpmStat
          label="Best"
          value={data.best ? data.best.league_ppm.toFixed(2) : '–'}
          sub={data.best?.season_name}
          tone="team"
          onClick={onOpenSheet}
        />
        <PpmStat
          label="Worst"
          value={data.worst ? data.worst.league_ppm.toFixed(2) : '–'}
          sub={data.worst?.season_name}
          tone="loss"
          onClick={onOpenSheet}
        />
      </div>
      <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest mb-1.5">
        {showAll ? 'All seasons · chronological' : 'Best 2 seasons'}
      </p>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {visibleSeasons.map((s) => (
            <PpmRowItem
              key={s.season_id}
              row={s}
              maxPpm={Math.max(3, data.best?.league_ppm ?? 3)}
              onSelect={onSelectSeason}
            />
          ))}
        </ul>
        {data.seasons.length > 2 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
          >
            {showAll
              ? 'Show best 2 only'
              : `Show all ${data.seasons.length} chronologically ▾`}
          </button>
        )}
      </KpiTile>
    </section>
  );
}

function PpmStat({
  label,
  value,
  sub,
  tone = 'team',
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  tone?: 'team' | 'loss';
  onClick?: () => void;
}) {
  return (
    <KpiTile
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      className={
        'text-center !p-2 ' +
        (onClick ? 'cursor-pointer hover:border-[color:var(--accent)] transition-colors' : '')
      }
    >
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">{label}</p>
      <p
        className={
          'text-lg font-bold tabular-nums mt-0.5 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
        }
      >
        {value}
      </p>
      {sub && <p className="text-[10px] text-[color:var(--ink-3)] truncate mt-0.5">{sub}</p>}
    </KpiTile>
  );
}

function PpmRowItem({
  row,
  maxPpm,
  onSelect,
}: {
  row: PpmRow;
  maxPpm: number;
  onSelect?: (seasonId: number) => void;
  key?: React.Key;
}) {
  const pct = maxPpm > 0 ? Math.min(100, (row.league_ppm / maxPpm) * 100) : 0;
  const inner = (
    <>
      <span className="text-xs font-semibold text-[color:var(--ink)] truncate">
        {row.season_name}
      </span>
      <div className="h-2 rounded-full bg-white/[0.04] overflow-hidden">
        <div
          className="h-full rounded-full team-bg"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-sm font-bold tabular-nums team-text text-right">
        {row.league_ppm.toFixed(2)}
      </span>
    </>
  );
  if (!onSelect) {
    return (
      <li className="grid grid-cols-[60px_1fr_40px] items-center gap-3 px-3 py-2">
        {inner}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(row.season_id)}
        className="w-full grid grid-cols-[60px_1fr_40px] items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.02] transition-colors"
      >
        {inner}
      </button>
    </li>
  );
}

/* ─── By competition ──────────────────────────────────────────────────── */

function ByCompetitionSection({
  rows,
  onTap,
}: {
  rows: ByCompetitionRow[];
  onTap?: () => void;
}) {
  const renderInner = (row: ByCompetitionRow) => (
    <>
      <p className="text-sm font-semibold text-[color:var(--ink)] truncate">
        {row.competition}
      </p>
      <div className="flex items-baseline gap-2 text-[11px] tabular-nums">
        <span className="text-[color:var(--ink-2)]">{row.points}P</span>
        <span className="team-text">{row.wins}W</span>
        <span className="text-[color:var(--ink-3)]">{row.draws}D</span>
        <span className="text-[color:var(--neg)]">{row.losses}L</span>
        <span className="text-[color:var(--ink-2)] ml-1">
          {row.goals_for}–{row.goals_against}
        </span>
      </div>
    </>
  );
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>By competition</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {rows.length} {rows.length === 1 ? 'comp' : 'comps'}
        </p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {rows.map((row) =>
            onTap ? (
              <li key={row.competition}>
                <button
                  type="button"
                  onClick={onTap}
                  className="w-full grid grid-cols-[1fr_auto] gap-2 px-3 py-2.5 items-center text-left hover:bg-white/[0.02] transition-colors"
                  title="Open Matches tab"
                >
                  {renderInner(row)}
                </button>
              </li>
            ) : (
              <li
                key={row.competition}
                className="grid grid-cols-[1fr_auto] gap-2 px-3 py-2.5 items-center"
              >
                {renderInner(row)}
              </li>
            ),
          )}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Streaks ─────────────────────────────────────────────────────────── */

type StreakRow = {
  key: string;
  label: string;
  current: number;
  best: number;
  hidden?: boolean;
  sub?: string;
};

function StreaksSection({
  data,
  onSelect,
}: {
  data: NonNullable<CareerRecordsResponse['streaks']>;
  onSelect?: (key: StreakKey) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const current = data.current ?? {};
  const best = data.best ?? {};

  const rows: StreakRow[] = [
    {
      key: 'win',
      label: 'Win streak',
      current: current.win ?? 0,
      best: best.win ?? 0,
    },
    {
      key: 'league_win',
      label: 'League win streak',
      current: current.league_win ?? 0,
      best: best.league_win ?? 0,
    },
    {
      key: 'unbeaten',
      label: 'Unbeaten streak',
      current: current.unbeaten ?? 0,
      best: best.unbeaten ?? 0,
    },
    {
      key: 'scoring',
      label: 'Scoring run',
      current: current.scoring ?? 0,
      best: best.scoring ?? 0,
    },
    {
      key: 'clean_sheet',
      label: 'Clean-sheet streak',
      current: current.clean_sheet ?? 0,
      best: best.clean_sheet ?? 0,
      hidden: true,
    },
  ];
  if (data.best_player_scoring && data.best_player_scoring.matches > 0) {
    rows.push({
      key: 'player_scoring',
      label: 'Player scoring streak',
      current: 0,
      best: data.best_player_scoring.matches,
      hidden: true,
      sub: `${data.best_player_scoring.player_name} · ${data.best_player_scoring.goals} goals`,
    });
  }

  const visible = expanded ? rows : rows.filter((r) => !r.hidden);
  const hiddenCount = rows.length - rows.filter((r) => !r.hidden).length;

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Streaks</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">current · best</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {visible.map((row) => {
            // Player-scoring streak doesn't ship with a per-match list yet
            // (it's a player aggregate, not a team streak), so the row is
            // read-only. Everything else opens the matches that compose it.
            const targetKey: StreakKey | null =
              row.key === 'player_scoring'
                ? null
                : row.current > 0
                  ? (`current_${row.key}` as StreakKey)
                  : (`best_${row.key}` as StreakKey);
            const handleTap =
              targetKey && onSelect ? () => onSelect(targetKey) : undefined;
            const inner = (
              <>
                <div className="min-w-0">
                  <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                    {row.label}
                  </p>
                  <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                    {row.sub ??
                      (row.current > 0 ? 'Running' : 'No active streak')}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className={
                      'text-lg font-bold tabular-nums ' +
                      (row.current > 0 ? 'team-text' : 'text-[color:var(--ink)]')
                    }
                  >
                    {row.current}
                    <span className="text-[10px] text-[color:var(--ink-3)] font-normal ml-1">
                      / {row.best} best
                    </span>
                  </p>
                </div>
              </>
            );
            if (handleTap) {
              return (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={handleTap}
                    className="w-full flex items-center justify-between gap-3 px-3 py-3 text-left hover:bg-white/[0.02] transition-colors"
                  >
                    {inner}
                  </button>
                </li>
              );
            }
            return (
              <li
                key={row.key}
                className="flex items-center justify-between gap-3 px-3 py-3"
              >
                {inner}
              </li>
            );
          })}
        </ul>
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
          >
            {expanded ? 'Show less' : `Show ${hiddenCount} more ▾`}
          </button>
        )}
      </KpiTile>
    </section>
  );
}

/* ─── Leaderboards (Wave 4) ───────────────────────────────────────────── */

type LeaderboardKey = 'goals' | 'assists' | 'apps' | 'rating';

function LeaderboardsSection({
  data,
  onSelectPlayer,
}: {
  data: NonNullable<CareerRecordsResponse['leaderboards']>;
  onSelectPlayer?: (name: string) => void;
}) {
  const [key, setKey] = React.useState<LeaderboardKey>('goals');
  const rows = data[key];
  const valueKey: keyof LeaderboardPlayer = key === 'apps' ? 'apps' : key === 'rating' ? 'avg_rating' : key;
  const valueSuffix =
    key === 'goals' ? 'goals' : key === 'assists' ? 'assists' : key === 'apps' ? 'apps' : '';

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>All-time leaderboards</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {data.total_players} {data.total_players === 1 ? 'player' : 'players'}
        </p>
      </div>
      <div className="flex gap-1.5 mb-2 overflow-x-auto">
        {(['goals', 'assists', 'apps', 'rating'] as const).map((k) => (
          <LeaderboardTab
            key={k}
            label={k === 'apps' ? 'Apps' : k === 'rating' ? 'Rating' : k === 'goals' ? 'Goals' : 'Assists'}
            active={key === k}
            onClick={() => setKey(k)}
          />
        ))}
      </div>
      {rows.length === 0 ? (
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
            No players ranked yet for this category.
          </p>
        </KpiTile>
      ) : (
        <KpiTile noPadding className="overflow-hidden">
          <ul className="divide-y divide-[color:var(--line)]">
            {rows.slice(0, 10).map((p, i) => (
              <LeaderboardItem
                key={p.id}
                rank={i + 1}
                player={p}
                value={formatLeaderboardValue(p, valueKey)}
                valueSuffix={valueSuffix}
                onSelect={onSelectPlayer}
              />
            ))}
          </ul>
          {rows.length > 10 && (
            <p className="px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] text-center">
              + {rows.length - 10} more
            </p>
          )}
        </KpiTile>
      )}
    </section>
  );
}

function formatLeaderboardValue(p: LeaderboardPlayer, key: keyof LeaderboardPlayer): React.ReactNode {
  const raw = p[key];
  if (raw == null) return '–';
  if (key === 'avg_rating' && typeof raw === 'number') return raw.toFixed(2);
  return raw;
}

function LeaderboardTab({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'shrink-0 px-3 py-1.5 rounded-md text-xs font-bold uppercase tracking-wider border transition-colors ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--accent)]')
      }
    >
      {label}
    </button>
  );
}

function LeaderboardItem({
  rank,
  player,
  value,
  valueSuffix,
  onSelect,
}: {
  rank: number;
  player: LeaderboardPlayer;
  value: React.ReactNode;
  valueSuffix: string;
  onSelect?: (name: string) => void;
  key?: React.Key;
}) {
  const medalCls =
    rank === 1
      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
      : rank === 2
        ? 'bg-slate-300/10 border-slate-300/30 text-slate-300'
        : rank === 3
          ? 'bg-orange-500/10 border-orange-500/30 text-orange-300'
          : 'bg-[color:var(--surface-3)] border-[color:var(--line)] text-[color:var(--ink-3)]';
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect?.(player.name)}
        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
      >
        <span
          className={
            'shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold tabular-nums border ' +
            medalCls
          }
        >
          {rank}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-[color:var(--ink)] truncate">{player.name}</p>
          <p className="text-[10px] text-[color:var(--ink-3)] truncate">
            {player.apps} apps · {player.goals}G · {player.assists}A
          </p>
        </div>
        <p className="text-base font-bold team-text tabular-nums shrink-0">
          {value}
          {valueSuffix && <span className="text-[10px] text-[color:var(--ink-3)] font-normal ml-1">{valueSuffix}</span>}
        </p>
      </button>
    </li>
  );
}

/* ─── Transfers (Wave 4) ──────────────────────────────────────────────── */

function TransfersSection({
  data,
  onSelect,
}: {
  data: NonNullable<NonNullable<CareerRecordsResponse['transfers']>>;
  onSelect?: (view: TransferLedgerView) => void;
}) {
  // The tiles act as an inline filter — tapping one switches the deal list
  // below without leaving the category. "View all" still opens the full sheet.
  const [view, setView] = React.useState<TransferLedgerView>('all');
  const incoming = data.incoming ?? [];
  const outgoing = data.outgoing ?? [];
  const tagged =
    view === 'incoming'
      ? incoming.map((it) => ({ it, dir: 'in' as const }))
      : view === 'outgoing'
        ? outgoing.map((it) => ({ it, dir: 'out' as const }))
        : [
            ...incoming.map((it) => ({ it, dir: 'in' as const })),
            ...outgoing.map((it) => ({ it, dir: 'out' as const })),
          ].sort((a, b) => b.it.fee - a.it.fee);
  const shown = tagged.slice(0, 6);
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Transfer ledger</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">tap a tile to filter</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <TransferTile
          label="Spent"
          value={formatMoney(data.spent)}
          tone="loss"
          active={view === 'incoming'}
          onClick={() => setView('incoming')}
        />
        <TransferTile
          label="Received"
          value={formatMoney(data.received)}
          tone="team"
          active={view === 'outgoing'}
          onClick={() => setView('outgoing')}
        />
        <TransferTile
          label="Net"
          value={`${data.net >= 0 ? '+' : '−'}${formatMoney(Math.abs(data.net))}`}
          tone={data.net >= 0 ? 'team' : 'loss'}
          active={view === 'all'}
          onClick={() => setView('all')}
        />
      </div>
      {shown.length > 0 && (
        <KpiTile noPadding className="overflow-hidden mt-2">
          <ul className="divide-y divide-[color:var(--line-soft)]">
            {shown.map(({ it, dir }, i) => (
              <li key={`${it.player_id ?? 'np'}-${i}`} className="flex items-center px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{it.player_name}</p>
                  <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                    {it.club && <span>{it.club}</span>}
                    {it.club && it.season_name && ' · '}
                    {it.season_name}
                  </p>
                </div>
                <span
                  className={
                    'shrink-0 ml-3 text-sm font-bold tabular-nums ' +
                    (dir === 'out' ? 'team-text' : 'text-[color:var(--neg)]')
                  }
                >
                  {dir === 'out' ? '+' : '−'}
                  {it.fee_str ?? formatMoney(it.fee)}
                </span>
              </li>
            ))}
          </ul>
          {onSelect && tagged.length > shown.length && (
            <button
              type="button"
              onClick={() => onSelect(view)}
              className="w-full px-3 py-2.5 border-t border-[color:var(--line-soft)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)] transition-colors"
            >
              View all {tagged.length} deals →
            </button>
          )}
        </KpiTile>
      )}
    </section>
  );
}

function TransferTile({
  label,
  value,
  tone,
  onClick,
  active = false,
}: {
  label: string;
  value: React.ReactNode;
  tone: 'team' | 'loss';
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <KpiTile
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      className={
        'text-center !p-3 ' +
        (active ? 'team-border team-bg-soft ' : '') +
        (onClick ? 'cursor-pointer hover:border-[color:var(--ink-4)] transition-colors' : '')
      }
    >
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">{label}</p>
      <p
        className={
          'text-lg font-bold tabular-nums mt-0.5 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}€${(abs / 1_000).toFixed(0)}K`;
  return `${sign}€${abs}`;
}

/* ─── Season by season (Wave 4) ──────────────────────────────────────── */

function SeasonsListSection({
  rows,
  onSelectSeason,
}: {
  rows: SeasonCardRow[];
  onSelectSeason?: (seasonId: number) => void;
}) {
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Season by season</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {rows.length} {rows.length === 1 ? 'season' : 'seasons'}
        </p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {rows.map((s) => (
            <SeasonCard
              key={s.season_id}
              row={s}
              onSelect={onSelectSeason}
            />
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

function SeasonCard({
  row,
  onSelect,
}: {
  row: SeasonCardRow;
  onSelect?: (seasonId: number) => void;
  key?: React.Key;
}) {
  const wins = row.trophies.filter(
    (t) => t.result === 'winner' || t.result === 'position-1',
  ).length;
  const runners = row.trophies.filter(
    (t) => t.result === 'runner-up' || t.result === 'position-2',
  ).length;
  // Two render shapes — a button when we have a jump handler, a plain
  // li otherwise — so the row is keyboard-reachable when interactive.
  const innerBody = (
    <>
      <div className="flex items-baseline gap-2">
        <p className="text-sm font-bold text-[color:var(--ink)] truncate flex-1">
          {row.season_name}
        </p>
        {row.net_spend != null && (
          <p
            className={
              'text-xs font-bold tabular-nums ' +
              (row.net_spend >= 0 ? 'team-text' : 'text-[color:var(--neg)]')
            }
          >
            {row.net_spend >= 0 ? '+' : '−'}
            {formatMoney(Math.abs(row.net_spend))}
          </p>
        )}
      </div>
      <p className="text-[11px] text-[color:var(--ink-3)] truncate mt-0.5">
        <span className="text-[color:var(--ink-2)]">{row.league_points}P</span>
        {' · '}
        <span className="team-text">{row.wins}W</span> {row.draws}D{' '}
        <span className="text-[color:var(--neg)]">{row.losses}L</span>
        {' · '}
        {row.goals_for}–{row.goals_against}
        {row.league_name && <span className="text-[color:var(--ink-4)]"> · {row.league_name}</span>}
      </p>
      {row.trophies.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {wins > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300">
              🏆 × {wins}
            </span>
          )}
          {runners > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-300/10 border border-slate-300/30 text-slate-300">
              🥈 × {runners}
            </span>
          )}
          {row.trophies
            .filter(
              (t) =>
                !['winner', 'position-1', 'runner-up', 'position-2'].includes(
                  t.result,
                ),
            )
            .slice(0, 3)
            .map((t) => (
              <span
                key={`${t.competition}-${t.result}`}
                className="text-[10px] px-1.5 py-0.5 rounded bg-[color:var(--surface-2)] border border-[color:var(--line)] text-[color:var(--ink-2)]"
              >
                {t.competition}
              </span>
            ))}
        </div>
      )}
    </>
  );
  if (onSelect) {
    return (
      <li>
        <button
          type="button"
          onClick={() => onSelect(row.season_id)}
          className="w-full text-left px-3 py-2.5 hover:bg-white/[0.02] transition-colors"
          title={`Open ${row.season_name}`}
        >
          {innerBody}
        </button>
      </li>
    );
  }
  return <li className="px-3 py-2.5">{innerBody}</li>;
}

/* ─── Rivals (Wave 5) ────────────────────────────────────────────────── */

function RivalsSection({
  rows,
  total,
  onSelectTeam,
}: {
  rows: RivalRow[];
  total: number;
  onSelectTeam?: (teamName: string) => void;
}) {
  const [showAll, setShowAll] = React.useState(false);
  const visible = showAll ? rows : rows.slice(0, 5);
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Rival teams</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">min 3 matches</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {visible.map((r, i) => (
            <RivalItem
              key={r.opponent}
              rank={i + 1}
              row={r}
              onSelect={onSelectTeam}
            />
          ))}
        </ul>
        {total > 5 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
          >
            {showAll ? 'Show top 5 only' : `View all ${total} rivals ▾`}
          </button>
        )}
      </KpiTile>
    </section>
  );
}

function RivalItem({
  rank,
  row,
  onSelect,
}: {
  rank: number;
  row: RivalRow;
  onSelect?: (teamName: string) => void;
  key?: React.Key;
}) {
  const accent = clubAccent(row.opponent);
  const inner = (
    <>
      <div className="flex items-baseline gap-2">
        <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] w-5 text-right">
          {rank}.
        </span>
        <p
          className="fmx-club-name flex-1 text-sm font-bold truncate"
          style={{ ['--club-h' as never]: accent.h, ['--club-s' as never]: accent.s }}
        >
          {row.opponent}
        </p>
        <span className="text-sm font-bold tabular-nums team-text">
          {row.win_rate}%
        </span>
      </div>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 ml-7 tabular-nums">
        {row.points}P · {row.seasons} {row.seasons === 1 ? 'season' : 'seasons'} ·{' '}
        <span className="team-text">{row.wins}W</span> {row.draws}D{' '}
        <span className="text-[color:var(--neg)]">{row.losses}L</span>
      </p>
      {row.current_win_streak >= 2 && (
        <span className="ml-7 mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-300 font-bold">
          ▲ {row.current_win_streak} in a row
        </span>
      )}
    </>
  );
  if (onSelect) {
    return (
      <li>
        <button
          type="button"
          onClick={() => onSelect(row.opponent)}
          className="w-full text-left px-3 py-2.5 hover:bg-white/[0.02] transition-colors"
          title={`Open ${row.opponent}`}
        >
          {inner}
        </button>
      </li>
    );
  }
  return <li className="px-3 py-2.5">{inner}</li>;
}

/* ─── Clutch players (Wave 5) ────────────────────────────────────────── */

function ClutchSection({
  rows,
  onSelectPlayer,
}: {
  rows: ClutchRow[];
  onSelectPlayer?: (name: string) => void;
}) {
  const [showAll, setShowAll] = React.useState(false);
  const visible = showAll ? rows : rows.slice(0, 5);
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Clutch players</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">all time</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {visible.map((r, i) => (
            <li key={r.player_id}>
              <button
                type="button"
                onClick={() => onSelectPlayer?.(r.name)}
                className="w-full px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-baseline gap-2">
                  <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] w-5 text-right">
                    {i + 1}.
                  </span>
                  <p className="flex-1 text-sm font-bold text-[color:var(--ink)] truncate">
                    {r.name}
                  </p>
                  <span className="text-base font-bold tabular-nums text-[color:var(--ink)]">
                    {r.score}
                  </span>
                </div>
                <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 ml-7 tabular-nums">
                  <span className="text-amber-300">{r.late} late</span>
                  {' · '}
                  <span className="team-text">{r.winners} winners</span>
                  {' · '}
                  <span className="text-[color:var(--sky)]">{r.big_games} big games</span>
                </p>
              </button>
            </li>
          ))}
        </ul>
        {rows.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
          >
            {showAll ? 'Show top 5 only' : `View all ${rows.length} ▾`}
          </button>
        )}
      </KpiTile>
    </section>
  );
}

/* ─── Partnerships (Wave 5) ──────────────────────────────────────────── */

function PartnershipsSection({
  rows,
  onSelectPlayer,
}: {
  rows: PartnershipRow[];
  onSelectPlayer?: (name: string) => void;
}) {
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Goal partnerships</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">min 4 goals</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {rows.slice(0, 8).map((r, i) => (
            <li
              key={`${r.assister}-${r.scorer}`}
              className="grid grid-cols-[20px_1fr_auto] items-center gap-3 px-3 py-2.5"
            >
              <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] text-right">
                {i + 1}.
              </span>
              <div className="text-sm font-semibold truncate">
                <button
                  type="button"
                  onClick={() => onSelectPlayer?.(r.assister)}
                  className="text-[color:var(--sky)] hover:underline"
                >
                  {r.assister}
                </button>
                <span className="text-[color:var(--ink-3)] mx-1.5">→</span>
                <button
                  type="button"
                  onClick={() => onSelectPlayer?.(r.scorer)}
                  className="team-text hover:underline"
                >
                  {r.scorer}
                </button>
              </div>
              <span className="text-base font-bold team-text tabular-nums">
                {r.goals}
                <span className="text-[10px] text-[color:var(--ink-3)] font-normal ml-1">goals</span>
              </span>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Stadium records (Wave 5) ───────────────────────────────────────── */

type StadiumSort = 'played' | 'win_rate' | 'wins' | 'losses';

function StadiumsSection({
  data,
  onSelectStadium,
}: {
  data: NonNullable<CareerRecordsResponse['stadiums']>;
  onSelectStadium?: (name: string) => void;
}) {
  const [sort, setSort] = React.useState<StadiumSort>('played');
  const [showAll, setShowAll] = React.useState(false);

  const sorted = React.useMemo(() => {
    const arr = [...data.all];
    if (sort === 'win_rate') return arr.sort((a, b) => b.win_rate - a.win_rate);
    if (sort === 'wins') return arr.sort((a, b) => b.wins - a.wins);
    if (sort === 'losses') return arr.sort((a, b) => b.losses - a.losses);
    return arr.sort((a, b) => b.played - a.played);
  }, [data.all, sort]);

  const visible = showAll ? sorted : sorted.slice(0, 5);

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Stadium records</LabelTiny>
        <p className="text-[10px] text-[color:var(--ink-3)]">
          {data.all.length} {data.all.length === 1 ? 'stadium' : 'stadiums'}
        </p>
      </div>
      {data.featured && (
        <StadiumFeatured row={data.featured} onSelect={onSelectStadium} />
      )}
      <div className="flex gap-1.5 mt-2 mb-2 overflow-x-auto">
        {(['played', 'win_rate', 'wins', 'losses'] as const).map((s) => (
          <StadiumSortChip
            key={s}
            label={
              s === 'played'
                ? 'Played'
                : s === 'win_rate'
                  ? 'Win %'
                  : s === 'wins'
                    ? 'Wins'
                    : 'Losses'
            }
            active={sort === s}
            onClick={() => setSort(s)}
          />
        ))}
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line)]">
          {visible.map((row) => {
            const inner = (
              <>
                <div className="flex items-baseline gap-2">
                  <p className="flex-1 text-sm font-bold text-[color:var(--ink)] truncate">
                    {row.stadium}
                  </p>
                  <span className="text-sm font-bold tabular-nums team-text">
                    {row.win_rate.toFixed(1)}%
                  </span>
                </div>
                <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 tabular-nums">
                  <span className="text-[color:var(--ink-2)]">{row.played}P</span> ·{' '}
                  <span className="team-text">{row.wins}W</span> {row.draws}D{' '}
                  <span className="text-[color:var(--neg)]">{row.losses}L</span> ·{' '}
                  {row.goals_for}–{row.goals_against}
                </p>
              </>
            );
            return onSelectStadium ? (
              <li key={row.stadium}>
                <button
                  type="button"
                  onClick={() => onSelectStadium(row.stadium)}
                  className="w-full text-left px-3 py-2.5 hover:bg-white/[0.02] transition-colors"
                >
                  {inner}
                </button>
              </li>
            ) : (
              <li key={row.stadium} className="px-3 py-2.5">
                {inner}
              </li>
            );
          })}
        </ul>
        {sorted.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="w-full px-3 py-2.5 border-t border-[color:var(--line)] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
          >
            {showAll
              ? 'Show top 5 only'
              : `View all ${sorted.length} stadiums ▾`}
          </button>
        )}
      </KpiTile>
    </section>
  );
}

function StadiumFeatured({
  row,
  onSelect,
}: {
  row: StadiumRow;
  onSelect?: (name: string) => void;
}) {
  const handleTap = onSelect ? () => onSelect(row.stadium) : undefined;
  return (
    <div
      role={handleTap ? 'button' : undefined}
      tabIndex={handleTap ? 0 : undefined}
      onClick={handleTap}
      onKeyDown={
        handleTap ? (e) => (e.key === 'Enter' ? handleTap() : undefined) : undefined
      }
      className={
        'rounded-2xl border team-border p-3 md:p-4 relative overflow-hidden mb-2 ' +
        (handleTap ? 'cursor-pointer hover:brightness-110 transition' : '')
      }
      style={{
        background:
          'radial-gradient(circle at 80% 0%, var(--team-soft) 0%, transparent 60%), var(--bg-card, var(--surface))',
      }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest team-text">
          <span className="inline-block w-1.5 h-1.5 rounded-full team-bg animate-pulse"></span>
          Home ground
        </span>
        <span className="ml-auto text-[10px] team-text font-bold">
          {row.played} home matches
        </span>
      </div>
      <h3 className="text-base font-bold text-on-dark">{row.stadium}</h3>
      <div className="grid grid-cols-2 gap-1.5 mt-2">
        <StadiumCell
          label="Record"
          value={
            <span className="tabular-nums">
              <span className="team-text">{row.wins}W</span> {row.draws}D{' '}
              <span className="text-[color:var(--neg)]">{row.losses}L</span>
            </span>
          }
        />
        <StadiumCell
          label="Win rate"
          value={
            <span className="team-text">
              {row.win_rate.toFixed(1)}%
            </span>
          }
        />
        <StadiumCell
          label="Goals"
          value={`${row.goals_for} : ${row.goals_against}`}
        />
        <StadiumCell label="Played" value={row.played} />
      </div>
    </div>
  );
}

function StadiumCell({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-lg px-3 py-2">
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">
        {label}
      </p>
      <p className="text-sm font-bold mt-0.5 tabular-nums">{value}</p>
    </div>
  );
}

function StadiumSortChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'shrink-0 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-widest border ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line)] text-[color:var(--ink-3)] hover:text-[color:var(--ink)] hover:border-[color:var(--accent)]')
      }
    >
      {label}
    </button>
  );
}
