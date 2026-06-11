import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';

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

export type StatisticsProps = {
  teamStats: StatisticsTeam | null;
  goalTiming?: GoalTimingBuckets;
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

export function Statistics({ teamStats, goalTiming }: StatisticsProps) {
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

  return (
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-5 md:space-y-6">
      <HeadlineRow teamStats={teamStats} />
      {goalTiming && <GoalTimingChart timing={goalTiming} />}
      <div className="grid md:grid-cols-2 gap-3 md:gap-4">
        <AttackPanel teamStats={teamStats} />
        <DefencePanel teamStats={teamStats} />
      </div>
    </div>
  );
}

/* ─── Headline ────────────────────────────────────────────────────────── */

function HeadlineRow({ teamStats }: { teamStats: StatisticsTeam }) {
  return (
    <section>
      <LabelTiny className="mb-2">Headline metrics</LabelTiny>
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
    </section>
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
  const total = BUCKET_ORDER.reduce((sum, b) => sum + (timing[b] ?? 0), 0);

  if (total === 0) return null;

  return (
    <section>
      <LabelTiny className="mb-2">Goal timing · {total} goals</LabelTiny>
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
    </section>
  );
}

/* ─── Attack panel ────────────────────────────────────────────────────── */

function AttackPanel({ teamStats }: { teamStats: StatisticsTeam }) {
  const perMatch = (n: number) =>
    teamStats.matches_played > 0
      ? (n / teamStats.matches_played).toFixed(1)
      : '0.0';

  return (
    <section>
      <LabelTiny className="mb-2">Attack &amp; build-up</LabelTiny>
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
    </section>
  );
}

/* ─── Defence / discipline panel ──────────────────────────────────────── */

function DefencePanel({ teamStats }: { teamStats: StatisticsTeam }) {
  const goalDiff = teamStats.goals_for - teamStats.goals_against;

  return (
    <section>
      <LabelTiny className="mb-2">Defence &amp; discipline</LabelTiny>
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
    </section>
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
