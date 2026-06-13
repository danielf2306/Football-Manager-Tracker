import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  CollapsibleSection,
  CollapseControls,
} from '../components/CollapsibleSection';
import { useCollapseGroup } from '../hooks/useCollapseGroup';
import {
  GoalPartnershipsSection,
  type PartnershipMatch,
} from './GoalPartnershipsSection';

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
};

export type PlayerForPosition = {
  position: string | null;
  goals: number;
  assists?: number;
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
  'goalsByPosition',
  'timing',
  'attack',
  'defence',
  'partnerships',
  'rivals',
  'stadiums',
] as const;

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
}: StatisticsProps) {
  const group = useCollapseGroup('stats', STATS_SECTION_IDS);

  if (!teamStats || teamStats.matches_played === 0) {
    return (
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6">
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

  return (
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-4 md:space-y-5">
      {/* Headline metrics: always visible — never collapsible. They're
          the summary every other section drills into. */}
      <section>
        <LabelTiny className="mb-2">Headline metrics</LabelTiny>
        <HeadlineRow teamStats={teamStats} />
      </section>

      <CollapseControls
        onExpandAll={group.expandAll}
        onCollapseAll={group.collapseAll}
      />

      {matches && matches.length > 0 && (
        <CollapsibleSection
          title="Home vs Away"
          open={group.isOpen('homeAway')}
          onToggle={() => group.toggle('homeAway')}
        >
          <HomeAwaySection matches={matches} />
        </CollapsibleSection>
      )}

      {matches && matches.length > 0 && (
        <CollapsibleSection
          title="Performance by month"
          meta={`${countMonths(matches)} ${countMonths(matches) === 1 ? 'month' : 'months'}`}
          open={group.isOpen('perfMonth')}
          onToggle={() => group.toggle('perfMonth')}
        >
          <PerformanceByMonthSection matches={matches} />
        </CollapsibleSection>
      )}

      {players && players.some((p) => p.goals > 0) && (
        <CollapsibleSection
          title="Goals by position"
          meta={`${players.reduce((s, p) => s + p.goals, 0)} scored`}
          open={group.isOpen('goalsByPosition')}
          onToggle={() => group.toggle('goalsByPosition')}
        >
          <GoalsByPositionSection players={players} />
        </CollapsibleSection>
      )}

      {goalTiming && goalsTotal > 0 && (
        <CollapsibleSection
          title="Goal timing"
          meta={`${goalsTotal} goals`}
          open={group.isOpen('timing')}
          onToggle={() => group.toggle('timing')}
        >
          <GoalTimingChart timing={goalTiming} />
        </CollapsibleSection>
      )}

      <CollapsibleSection
        title="Attack & build-up"
        open={group.isOpen('attack')}
        onToggle={() => group.toggle('attack')}
      >
        <AttackPanel teamStats={teamStats} />
      </CollapsibleSection>

      <CollapsibleSection
        title="Defence & discipline"
        open={group.isOpen('defence')}
        onToggle={() => group.toggle('defence')}
      >
        <DefencePanel teamStats={teamStats} />
      </CollapsibleSection>

      {matchesWithGoals && matchesWithGoals.length > 0 && (
        <CollapsibleSection
          title="Goal partnerships"
          open={group.isOpen('partnerships')}
          onToggle={() => group.toggle('partnerships')}
        >
          <GoalPartnershipsSection
            matches={matchesWithGoals}
            shirtByName={shirtByName}
          />
        </CollapsibleSection>
      )}

      {matches && matches.length > 0 && (
        <CollapsibleSection
          title="Rivals"
          meta={`${countOpponents(matches)} faced`}
          open={group.isOpen('rivals')}
          onToggle={() => group.toggle('rivals')}
        >
          <RivalsSection matches={matches} />
        </CollapsibleSection>
      )}

      {stadiumStats && stadiumStats.length > 0 && (
        <CollapsibleSection
          title="Stadiums"
          meta={`${stadiumStats.length} visited`}
          open={group.isOpen('stadiums')}
          onToggle={() => group.toggle('stadiums')}
        >
          <StadiumsSection
            stadiums={stadiumStats}
            fortress={fortress ?? null}
            mostGoalsStadium={mostGoalsStadium ?? null}
            mostCSStadium={mostCSStadium ?? null}
          />
        </CollapsibleSection>
      )}
    </div>
  );
}

function countOpponents(matches: MatchForRivals[]): number {
  const seen = new Set<string>();
  for (const m of matches) seen.add(m.opponent);
  return seen.size;
}

/* ─── Headline ────────────────────────────────────────────────────────── */

function HeadlineRow({ teamStats }: { teamStats: StatisticsTeam }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <HeadlineTile
        label="Possession"
        value={`${teamStats.average_possession}%`}
        tone="team"
        hint="Average ball share per match"
      />
      <HeadlineTile
        label="xG / match"
        value={teamStats.xg}
        tone="team"
        hint="Expected goals — quality of shooting chances"
      />
      <HeadlineTile
        label="Shot conversion"
        value={`${teamStats.shot_conversion}%`}
        hint="Goals scored as a % of total shots"
      />
      <HeadlineTile
        label="OPPDA"
        value={teamStats.oppda}
        hint="Opponent passes per defensive action — lower = higher press"
      />
    </div>
  );
}

function HeadlineTile({
  label,
  value,
  tone = 'default',
  hint,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  hint?: string;
}) {
  return (
    <KpiTile className="text-center" title={hint}>
      <p className="text-[10px] uppercase tracking-wider text-gray-500">{label}</p>
      <p
        className={
          'text-2xl font-bold tabular-nums mt-1 ' +
          (tone === 'team' ? 'team-text' : 'text-white')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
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
              <span className="text-[10px] text-gray-500 w-12 tabular-nums">
                {bucket}'
              </span>
              <div className="flex-1 h-5 bg-[#0a0a15] rounded overflow-hidden">
                <div
                  className="h-full team-bg transition-[width]"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
              <span className="text-xs w-6 text-right tabular-nums font-bold text-white">
                {value}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-gray-500 mt-3">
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
        ? 'text-rose-400'
        : 'text-white';
  return (
    <li className="flex items-center justify-between px-3 py-2.5 gap-3">
      <div className="min-w-0">
        <p className="text-xs text-gray-300 truncate">{label}</p>
        {sub && <p className="text-[10px] text-gray-500 truncate">{sub}</p>}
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
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-gray-500 mb-2 flex-wrap">
        <span>Sort by</span>
        <StadiumSortTab label="Matches" value="matches" active={sort} onChange={setSort} />
        <StadiumSortTab label="Win %" value="winRate" active={sort} onChange={setSort} />
        <StadiumSortTab label="Goals" value="goalsFor" active={sort} onChange={setSort} />
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="ml-auto text-gray-400 hover:text-white normal-case tracking-normal text-[10px]"
          >
            Show all (+{hiddenCount})
          </button>
        )}
        {showAll && stadiums.some((s) => s.matches < 2) && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="ml-auto text-gray-400 hover:text-white normal-case tracking-normal text-[10px]"
          >
            Hide one-off
          </button>
        )}
      </div>

      {/* Stadium rows */}
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-gray-500 border-b border-[#1f2030]">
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
        <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">{label}</p>
      </div>
      <p className="text-sm font-semibold text-white truncate">{stadium}</p>
      <p
        className={
          'text-xl font-bold tabular-nums mt-1 ' +
          (tone === 'team' ? 'team-text' : 'text-white')
        }
      >
        {value}
      </p>
      {sub && <p className="text-[10px] text-gray-500 mt-0.5">{sub}</p>}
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
      className={isActive ? 'team-text font-semibold' : 'text-gray-400 hover:text-white'}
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
        ? 'text-white'
        : 'text-rose-400';

  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02]">
      {/* Stadium name */}
      <div className="min-w-0">
        <p className="text-sm text-white truncate">
          {isFortress && <span className="mr-1">🏰</span>}
          {stadium.stadium}
        </p>
        <p className="text-[10px] text-gray-500 md:hidden">
          {stadium.matches} apps · {wdl} · {goals}
        </p>
      </div>

      {/* Mobile win% */}
      <span className={`md:hidden text-sm font-bold tabular-nums ${winColor}`}>
        {stadium.winRate}%
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-white">
        {stadium.matches}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-gray-300 font-mono">
        {wdl}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-gray-300">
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
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-gray-500 mb-2 flex-wrap">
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
            className="ml-auto text-gray-400 hover:text-white normal-case tracking-normal text-[10px]"
          >
            Show all (+{hiddenCount})
          </button>
        )}
        {showAll && rows.some((r) => r.matches < 2) && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="ml-auto text-gray-400 hover:text-white normal-case tracking-normal text-[10px]"
          >
            Hide one-off
          </button>
        )}
      </div>

      {/* Table */}
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-gray-500 border-b border-[#1f2030]">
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
    tone === 'team' ? 'team-text' : tone === 'rose' ? 'text-rose-400' : 'text-white';
  return (
    <KpiTile>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-lg">{icon}</span>
        <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">{label}</p>
      </div>
      <p className="text-sm font-semibold text-white truncate">{opponent}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 ${valueClass}`}>{value}</p>
      {sub && <p className="text-[10px] text-gray-500 mt-0.5 truncate">{sub}</p>}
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
      className={isActive ? 'team-text font-semibold' : 'text-gray-400 hover:text-white'}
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
        ? 'text-white'
        : 'text-rose-400';

  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_60px_80px_80px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02]">
      <div className="min-w-0">
        <p className="text-sm text-white truncate">{row.opponent}</p>
        <p className="text-[10px] text-gray-500 truncate md:hidden">
          {row.matches} apps · {wdl} · {goals}
        </p>
        <p className="text-[10px] text-gray-500 truncate hidden md:block">
          {Array.from(row.competitions).join(' · ')}
        </p>
      </div>

      {/* Mobile win% */}
      <span className={`md:hidden text-sm font-bold tabular-nums ${winColor}`}>
        {row.winRate}%
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-white">
        {row.matches}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-gray-300 font-mono">
        {wdl}
      </span>
      <span className="hidden md:block text-right text-sm tabular-nums text-gray-300">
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
        <p className="text-[10px] text-gray-500 uppercase tracking-widest font-semibold">{label}</p>
        <p
          className={
            'text-lg font-bold tabular-nums ' +
            (accent === 'team' ? 'team-text' : 'text-rose-400')
          }
        >
          {stats.winRate.toFixed(1)}%
        </p>
      </div>
      <p className="text-sm text-white font-bold tabular-nums">
        {stats.played}P · <span className="team-text">{stats.wins}W</span>{' '}
        {stats.draws}D <span className="text-rose-400">{stats.losses}L</span>
      </p>
      <p className="text-[11px] text-gray-500 mt-1 tabular-nums">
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
        <p className="text-xs text-gray-500">No dated matches yet.</p>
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
              <span className="text-xs font-semibold text-white truncate">{r.label}</span>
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
        <p className="text-xs text-gray-500">No goals attributed to positions yet.</p>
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
              <span className="flex-1 text-xs text-white font-semibold truncate">
                {r.label}
              </span>
              <span className="text-xs font-bold tabular-nums team-text">
                {r.goals}
              </span>
              <span className="text-[10px] text-gray-500 tabular-nums w-10 text-right">
                {pct.toFixed(0)}%
              </span>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
}
