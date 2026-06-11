import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { LEAGUE_FORMATS } from '@/src/leagues';
import { QUAL, qualKeyFromLabel, type QualKey } from '@/src/leagueThemes';

/* ──────────────────────────────────────────────────────────────────────────
   LeagueTableSection — the freshest league snapshot for the active season.

   Default view shows the top 6 plus the bottom 2 with a "· · ·" gap for
   skipped rows. A "Show all" / "Show less" toggle reveals or collapses the
   full table. Team names are buttons when the parent passes an
   onSelectTeam handler.

   When the active competition matches a known LEAGUE_FORMATS entry, each
   position gets a qualification colour (Champion, Champions League,
   Europa League, Conference League, Relegation, etc) drawn from the QUAL
   registry, with a compact legend underneath the table.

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
  /** Active league name — used to look up per-position qualification rules. */
  leagueName?: string | null;
  onSelectTeam?: (team: string) => void;
};

export function LeagueTableSection({
  snapshots,
  teamName,
  leagueName,
  onSelectTeam,
}: LeagueTableSectionProps) {
  const [showAll, setShowAll] = React.useState(false);

  const latest = React.useMemo(() => pickLatest(snapshots ?? []), [snapshots]);

  // Position → qualification colour, derived from the league's defaultRules.
  // Empty map if the league isn't recognised; rows just render unstyled.
  const qualByPosition = React.useMemo(
    () => buildQualByPosition(leagueName ?? null),
    [leagueName],
  );

  // Qualifications actually in use among the league's rules (for the legend).
  // Must stay above the early return — React requires the same hook order on
  // every render, otherwise the component throws error #310 the first time
  // the snapshot arrives.
  const legendKeys = React.useMemo(
    () => Array.from(new Set(Object.values(qualByPosition))) as QualKey[],
    [qualByPosition],
  );

  if (!latest || latest.entries.length === 0) return null;

  const userIndex = latest.entries.findIndex(
    (e) => e.is_user_team === 1 || (teamName && e.team_name === teamName),
  );

  const defaultWindow = buildTopBottomWindow(latest.entries);
  const defaultRowCount = defaultWindow.filter((v) => v.kind === 'row').length;
  const canExpand = latest.entries.length > defaultRowCount;
  const visible = showAll
    ? latest.entries.map((entry, idx) => ({ kind: 'row' as const, entry, idx }))
    : defaultWindow;

  return (
    <section className="mt-3 md:mt-4">
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>
          Standings · MD {latest.matches_played_at_upload}
        </LabelTiny>
        {canExpand && (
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
                qualKey={qualByPosition[item.entry.position] ?? null}
                onSelect={onSelectTeam}
              />
            ),
          )}
        </ul>
      </KpiTile>

      {/* Show the second fold control at the bottom only when expanded —
          keeps the collapse path within thumb-reach after scrolling. */}
      {canExpand && showAll && (
        <div className="flex justify-center mt-2">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="text-[10px] uppercase tracking-widest font-semibold text-gray-400 hover:text-white px-3 py-1.5 rounded-md bg-[#0a0a15] border border-[#1f2030]"
          >
            Show less
          </button>
        </div>
      )}

      {legendKeys.length > 0 && (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
          {legendKeys.map((k) => (
            <li key={k} className="flex items-center gap-1.5 text-[10px] text-gray-400">
              <span
                aria-hidden="true"
                className="inline-block w-2 h-2 rounded-sm"
                style={{ backgroundColor: QUAL[k].color }}
              />
              {QUAL[k].label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TableRow({
  entry,
  isUser,
  qualKey,
  onSelect,
}: {
  entry: LeagueEntry;
  isUser: boolean;
  qualKey: QualKey | null;
  onSelect?: (team: string) => void;
  key?: React.Key;
}) {
  const gd = entry.goal_difference;
  const gdClass =
    gd > 0 ? 'text-emerald-400' : gd < 0 ? 'text-rose-400' : 'text-gray-500';
  const qualColor = qualKey ? QUAL[qualKey].color : null;
  const qualLabel = qualKey ? QUAL[qualKey].label : null;

  return (
    <li
      title={qualLabel ?? undefined}
      style={
        qualColor
          ? { boxShadow: `inset 3px 0 0 0 ${qualColor}` }
          : undefined
      }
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
        {onSelect ? (
          <button
            type="button"
            onClick={() => onSelect(entry.team_name)}
            className={
              'text-sm truncate text-left hover:underline focus:outline-none focus-visible:underline w-full ' +
              (isUser ? 'team-text font-bold' : 'text-white')
            }
          >
            {entry.team_name}
          </button>
        ) : (
          <p
            className={
              'text-sm truncate ' + (isUser ? 'team-text font-bold' : 'text-white')
            }
          >
            {entry.team_name}
          </p>
        )}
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
 * Map position → qualification key for the active league, using the
 * defaultRules from LEAGUE_FORMATS. Returns an empty object when the league
 * isn't recognised (heuristic detection from competition strings).
 */
function buildQualByPosition(leagueName: string | null): Record<number, QualKey> {
  if (!leagueName) return {};
  const fmt = LEAGUE_FORMATS[leagueName];
  if (!fmt) return {};
  const out: Record<number, QualKey> = {};
  for (const [posStr, label] of Object.entries(fmt.defaultRules)) {
    const key = qualKeyFromLabel(label);
    if (key) out[Number(posStr)] = key;
  }
  return out;
}

/**
 * Top 6 + bottom 2 with a "· · ·" gap between, collapsing into a single
 * contiguous list when the table is small enough that the two windows
 * would otherwise overlap.
 */
function buildTopBottomWindow(entries: LeagueEntry[]): WindowItem[] {
  const N = entries.length;
  const indices = new Set<number>();
  for (let i = 0; i < Math.min(6, N); i++) indices.add(i);
  for (let i = Math.max(0, N - 2); i < N; i++) indices.add(i);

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
