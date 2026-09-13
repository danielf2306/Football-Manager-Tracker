import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { playerDisplayName } from '../lib/playerDisplay';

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
    is_penalty?: boolean | number | null;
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

const MIN_GOALS_DEFAULT = 4;

export function GoalPartnershipsSection({
  matches,
  shirtByName = {},
}: GoalPartnershipsSectionProps) {
  const [showAll, setShowAll] = React.useState(false);

  const pairs = React.useMemo(() => aggregate(matches), [matches]);

  if (pairs.length === 0) {
    return (
      <KpiTile>
        <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
          No assisted goals recorded yet.
        </p>
      </KpiTile>
    );
  }

  const filtered = showAll ? pairs : pairs.filter((p) => p.goals >= MIN_GOALS_DEFAULT);
  // belowThresholdCount is computed from the raw pairs — independent of the
  // current showAll state — so the "Show less" path stays visible once
  // the user has expanded the list.
  const belowThresholdCount = pairs.filter((p) => p.goals < MIN_GOALS_DEFAULT).length;
  const canExpand = belowThresholdCount > 0;

  // Edge case: every pair is below the threshold → showing nothing would
  // feel broken, so fall back to the top 5 and let the user open "Show all".
  const visible = filtered.length === 0 ? pairs.slice(0, 5) : filtered;

  const totalAssistedGoals = pairs.reduce((sum, p) => sum + p.goals, 0);

  return (
    <div className="space-y-2">
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[1fr_auto_1fr_60px] gap-3 px-3 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[color:var(--line-soft)]">
          <span>Assist</span>
          <span aria-hidden="true" />
          <span>Goal</span>
          <span className="text-right">Together</span>
        </div>
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {visible.map((p) => (
            <PartnershipRow
              key={`${p.assister}|${p.scorer}`}
              pair={p}
              shirtByName={shirtByName}
            />
          ))}
        </ul>
      </KpiTile>

      <div className="flex items-center justify-between text-[10px] text-[color:var(--ink-3)]">
        <span>
          {totalAssistedGoals} assisted {totalAssistedGoals === 1 ? 'goal' : 'goals'} · {pairs.length}{' '}
          {pairs.length === 1 ? 'pair' : 'pairs'}
        </span>
        {canExpand && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
          >
            {showAll ? 'Show less' : `Show all (+${belowThresholdCount})`}
          </button>
        )}
      </div>

      {/* Bottom collapse button so the close path is reachable after the
          list has scrolled past the top control. */}
      {canExpand && showAll && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] px-3 py-1.5 rounded-md bg-[color:var(--surface)] border border-[color:var(--line-soft)]"
          >
            Show less
          </button>
        </div>
      )}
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
  // Always render ShirtNumber — falls back to "·" when the squad number
  // isn't on file, so the row layout stays consistent and any HoF-known
  // number shows up automatically.
  const assisterShirt = shirtByName[pair.assister] ?? null;
  const scorerShirt = shirtByName[pair.scorer] ?? null;

  return (
    <li className="grid grid-cols-[1fr_auto_1fr_auto] md:grid-cols-[1fr_auto_1fr_60px] gap-3 px-3 py-2.5 items-center">
      <div className="flex items-center gap-2 min-w-0">
        <ShirtNumber number={assisterShirt} size="sm" tone="muted" />
        <span className="text-sm text-[color:var(--ink)] truncate">{playerDisplayName(pair.assister)}</span>
      </div>

      <span aria-hidden="true" className="text-[color:var(--ink-4)] text-sm">
        →
      </span>

      <div className="flex items-center gap-2 min-w-0">
        <ShirtNumber number={scorerShirt} size="sm" tone="team" />
        <span className="text-sm text-[color:var(--ink)] truncate">{playerDisplayName(pair.scorer)}</span>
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
