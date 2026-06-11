import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';

/* ──────────────────────────────────────────────────────────────────────────
   GoalPartnershipsSection — assister → scorer pairings for the season.

   Iterates every goal_event in the season, ignores own goals, then groups
   on the (scorer, assister) pair. Default view shows pairs that have
   combined for ≥ 2 goals so one-offs don't crowd out the real chemistry.
   ────────────────────────────────────────────────────────────────────── */

export type PartnershipMatch = {
  goal_events?: Array<{
    player_name?: string | null;
    assist_player_name?: string | null;
    is_own_goal?: boolean | number | null;
  }>;
};

export type GoalPartnershipsSectionProps = {
  matches: PartnershipMatch[];
  shirtByName?: Record<string, number>;
};

type Pair = {
  scorer: string;
  assister: string;
  goals: number;
};

const MIN_GOALS_DEFAULT = 2;

export function GoalPartnershipsSection({
  matches,
  shirtByName = {},
}: GoalPartnershipsSectionProps) {
  const [showAll, setShowAll] = React.useState(false);

  const pairs = React.useMemo(() => aggregate(matches), [matches]);

  if (pairs.length === 0) {
    return (
      <KpiTile>
        <p className="text-xs text-gray-500 text-center py-3">
          No assisted goals recorded yet.
        </p>
      </KpiTile>
    );
  }

  const filtered = showAll ? pairs : pairs.filter((p) => p.goals >= MIN_GOALS_DEFAULT);
  const hiddenCount = pairs.length - filtered.length;

  // Edge case: every pair is a one-off → showing nothing would feel broken,
  // so fall back to the top 5 even though they're below the threshold.
  const visible = filtered.length === 0 ? pairs.slice(0, 5) : filtered;

  const totalAssistedGoals = pairs.reduce((sum, p) => sum + p.goals, 0);

  return (
    <div className="space-y-2">
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_auto_1fr_60px] gap-3 px-3 py-2 text-[10px] uppercase tracking-wider text-gray-500 border-b border-[#1f2030]">
          <span>Assist</span>
          <span aria-hidden="true" />
          <span>Goal</span>
          <span className="text-right">Together</span>
        </div>
        <ul className="divide-y divide-[#1f2030]">
          {visible.map((p) => (
            <PartnershipRow
              key={`${p.assister}|${p.scorer}`}
              pair={p}
              shirtByName={shirtByName}
            />
          ))}
        </ul>
      </KpiTile>

      <div className="flex items-center justify-between text-[10px] text-gray-500">
        <span>
          {totalAssistedGoals} assisted {totalAssistedGoals === 1 ? 'goal' : 'goals'} · {pairs.length}{' '}
          {pairs.length === 1 ? 'pair' : 'pairs'}
        </span>
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="text-gray-400 hover:text-white"
          >
            Show all (+{hiddenCount})
          </button>
        )}
        {showAll && pairs.some((p) => p.goals < MIN_GOALS_DEFAULT) && (
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="text-gray-400 hover:text-white"
          >
            Hide one-off
          </button>
        )}
      </div>
    </div>
  );
}

function PartnershipRow({
  pair,
  shirtByName,
}: {
  pair: Pair;
  shirtByName: Record<string, number>;
  key?: React.Key;
}) {
  const assisterShirt = shirtByName[pair.assister];
  const scorerShirt = shirtByName[pair.scorer];

  return (
    <li className="grid grid-cols-[1fr_auto_1fr_auto] md:grid-cols-[1fr_auto_1fr_60px] gap-3 px-3 py-2.5 items-center">
      <div className="flex items-center gap-2 min-w-0">
        {assisterShirt != null ? (
          <ShirtNumber number={assisterShirt} size="sm" />
        ) : (
          <span className="w-[26px] h-[26px] rounded-md bg-[#1f2030] shrink-0" />
        )}
        <span className="text-sm text-white truncate">{pair.assister}</span>
      </div>

      <span aria-hidden="true" className="text-gray-600 text-sm">
        →
      </span>

      <div className="flex items-center gap-2 min-w-0">
        {scorerShirt != null ? (
          <ShirtNumber number={scorerShirt} size="sm" tone="team" />
        ) : (
          <span className="w-[26px] h-[26px] rounded-md bg-[#1f2030] shrink-0" />
        )}
        <span className="text-sm text-white truncate">{pair.scorer}</span>
      </div>

      <span className="text-right text-sm font-bold tabular-nums team-text shrink-0">
        {pair.goals}
      </span>
    </li>
  );
}

function aggregate(matches: PartnershipMatch[]): Pair[] {
  const counts = new Map<string, Pair>();
  for (const m of matches) {
    for (const g of m.goal_events ?? []) {
      if (g.is_own_goal) continue;
      const scorer = (g.player_name ?? '').trim();
      const assister = (g.assist_player_name ?? '').trim();
      if (!scorer || !assister) continue;
      if (scorer === assister) continue;
      const key = `${assister}|${scorer}`;
      const existing = counts.get(key);
      if (existing) {
        existing.goals += 1;
      } else {
        counts.set(key, { scorer, assister, goals: 1 });
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.goals - a.goals);
}
