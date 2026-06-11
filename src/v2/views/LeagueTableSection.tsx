import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';

/* ──────────────────────────────────────────────────────────────────────────
   LeagueTableSection — the freshest league snapshot for the active season.

   Default view shows a "context window" around the user's team (top 3 +
   user ± 2 + bottom team) so the section stays compact in the Dashboard
   flow. A "Show full table" toggle reveals every row.

   The data already arrives via Dashboard's existing /league-tables fetch —
   this component is purely presentational.
   ────────────────────────────────────────────────────────────────────── */

export type LeagueEntry = {
  position: number;
  team_name: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  goal_difference: number;
  points: number;
  info_marker?: string | null;
  is_user_team?: number;
};

export type LeagueSnapshot = {
  id: number;
  matches_played_at_upload: number;
  uploaded_at: string;
  label?: string | null;
  entries: LeagueEntry[];
};

export type LeagueTableSectionProps = {
  snapshots: LeagueSnapshot[] | null;
  teamName: string | null;
};

export function LeagueTableSection({ snapshots, teamName }: LeagueTableSectionProps) {
  const [showAll, setShowAll] = React.useState(false);

  const latest = React.useMemo(() => pickLatest(snapshots ?? []), [snapshots]);

  if (!latest || latest.entries.length === 0) return null;

  const userIndex = latest.entries.findIndex(
    (e) => e.is_user_team === 1 || (teamName && e.team_name === teamName),
  );

  const visible = showAll
    ? latest.entries.map((entry, idx) => ({ kind: 'row' as const, entry, idx }))
    : buildContextWindow(latest.entries, userIndex);

  return (
    <section className="mt-3 md:mt-4">
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>
          Standings · MD {latest.matches_played_at_upload}
        </LabelTiny>
        {latest.entries.length > visible.filter((v) => v.kind === 'row').length && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-[10px] uppercase tracking-widest font-semibold text-gray-400 hover:text-white"
          >
            {showAll ? 'Show less' : `Show all (${latest.entries.length})`}
          </button>
        )}
      </div>

      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[28px_1fr_36px_30px_30px_30px_44px_44px_42px_44px] gap-2 px-3 py-2 text-[10px] uppercase tracking-wider text-gray-500 border-b border-[#1f2030]">
          <span className="text-right">#</span>
          <span>Team</span>
          <span className="text-right">MP</span>
          <span className="text-right">W</span>
          <span className="text-right">D</span>
          <span className="text-right">L</span>
          <span className="text-right">GF</span>
          <span className="text-right">GA</span>
          <span className="text-right">GD</span>
          <span className="text-right">Pts</span>
        </div>

        <ul className="divide-y divide-[#1f2030]">
          {visible.map((item, i) =>
            item.kind === 'gap' ? (
              <li
                key={`gap-${i}`}
                className="text-center text-[10px] text-gray-600 py-1.5 select-none"
              >
                · · ·
              </li>
            ) : (
              <TableRow
                key={item.entry.position}
                entry={item.entry}
                isUser={item.idx === userIndex}
              />
            ),
          )}
        </ul>
      </KpiTile>
    </section>
  );
}

function TableRow({ entry, isUser }: { entry: LeagueEntry; isUser: boolean; key?: React.Key }) {
  const gd = entry.goal_difference;
  const gdClass =
    gd > 0 ? 'text-emerald-400' : gd < 0 ? 'text-rose-400' : 'text-gray-500';

  return (
    <li
      className={
        'grid grid-cols-[28px_1fr_auto] md:grid-cols-[28px_1fr_36px_30px_30px_30px_44px_44px_42px_44px] gap-2 px-3 py-2 items-center ' +
        (isUser ? 'team-bg-soft' : '')
      }
    >
      <span
        className={
          'text-right text-xs tabular-nums ' +
          (isUser ? 'team-text font-bold' : 'text-gray-400')
        }
      >
        {entry.position}
      </span>

      <div className="min-w-0">
        <p
          className={
            'text-sm truncate ' + (isUser ? 'team-text font-bold' : 'text-white')
          }
        >
          {entry.team_name}
        </p>
        <p className="text-[10px] text-gray-500 md:hidden truncate">
          {entry.matches_played} MP · {entry.wins}W {entry.draws}D {entry.losses}L · GD{' '}
          <span className={gdClass}>
            {gd > 0 ? '+' : ''}
            {gd}
          </span>
        </p>
      </div>

      {/* Mobile points pill */}
      <span
        className={
          'md:hidden text-sm font-bold tabular-nums ' +
          (isUser ? 'team-text' : 'text-white')
        }
      >
        {entry.points}
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-300">
        {entry.matches_played}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-300">
        {entry.wins}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-400">
        {entry.draws}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-400">
        {entry.losses}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-300">
        {entry.goals_for}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-gray-400">
        {entry.goals_against}
      </span>
      <span
        className={
          'hidden md:block text-right text-xs tabular-nums font-semibold ' + gdClass
        }
      >
        {gd > 0 ? '+' : ''}
        {gd}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm font-bold tabular-nums ' +
          (isUser ? 'team-text' : 'text-white')
        }
      >
        {entry.points}
      </span>
    </li>
  );
}

/* ─── Selection helpers ───────────────────────────────────────────────── */

function pickLatest(snapshots: LeagueSnapshot[]): LeagueSnapshot | null {
  if (snapshots.length === 0) return null;
  return [...snapshots].sort((a, b) => {
    if (b.matches_played_at_upload !== a.matches_played_at_upload) {
      return b.matches_played_at_upload - a.matches_played_at_upload;
    }
    return b.uploaded_at.localeCompare(a.uploaded_at);
  })[0];
}

type WindowItem =
  | { kind: 'row'; entry: LeagueEntry; idx: number }
  | { kind: 'gap' };

/**
 * Build a compact view: top 3, user ± 2, bottom team. Inserts a "· · ·"
 * gap where rows are skipped so the user can tell the table is collapsed.
 * Falls back to the top 6 when the user team isn't found.
 */
function buildContextWindow(entries: LeagueEntry[], userIndex: number): WindowItem[] {
  const N = entries.length;
  const indices = new Set<number>();

  for (let i = 0; i < Math.min(3, N); i++) indices.add(i);
  if (userIndex >= 0) {
    for (let i = Math.max(0, userIndex - 2); i <= Math.min(N - 1, userIndex + 2); i++) {
      indices.add(i);
    }
  } else {
    for (let i = 0; i < Math.min(6, N); i++) indices.add(i);
  }
  indices.add(N - 1);

  const sorted = [...indices].sort((a, b) => a - b);
  const items: WindowItem[] = [];
  let prev = -1;
  for (const idx of sorted) {
    if (prev >= 0 && idx > prev + 1) items.push({ kind: 'gap' });
    items.push({ kind: 'row', entry: entries[idx], idx });
    prev = idx;
  }
  return items;
}
