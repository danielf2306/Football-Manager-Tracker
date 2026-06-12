import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { Chip } from '@/src/components/ui/Chip';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { prefetchFetch } from '../hooks/useFetch';
import { TransfersSection } from './TransfersSection';

/* ──────────────────────────────────────────────────────────────────────────
   SquadList — every player who appeared this season, sortable and
   filterable by position role (GK / Def / Mid / Att). Uses playerStats
   from the season-stats payload that the Dashboard already fetched.
   ────────────────────────────────────────────────────────────────────── */

export type SquadPlayer = {
  id: number;
  name: string;
  position: string | null;
  goals: number;
  assists: number;
  matches_played: number;
  avg_rating: number | null;
  yellow_cards?: number;
  red_cards?: number;
};

type SortKey = 'apps' | 'goals' | 'assists' | 'rating';

const ROLE_GROUPS: Record<string, RegExp> = {
  GK: /^(GK)$/i,
  Defence: /^(C?B|LB|RB|LWB|RWB)$/i,
  Midfield: /^(CDM|CM|CAM|LM|RM|DM|AM)$/i,
  Attack: /^(ST|LW|RW|CF|SS|RM)$/i,
};

const SORT_KEY = 'fm-v10-squad-sort';
const ROLE_KEY = 'fm-v10-squad-role';

function readStored<T extends string>(key: string, allowed: ReadonlyArray<T>, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw && (allowed as ReadonlyArray<string>).includes(raw)) return raw as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

export type SquadListProps = {
  players: SquadPlayer[];
  shirtByName: Record<string, number>;
  /** Active save — used to scope the per-player seasons prefetch. */
  saveId: number;
  /** Active season — drives the Transfers section above the table. */
  seasonId: number | null;
  onSelectPlayer?: (player: SquadPlayer) => void;
};

export const SquadList = React.memo(function SquadList({
  players,
  shirtByName,
  saveId,
  seasonId,
  onSelectPlayer,
}: SquadListProps) {
  // Sort + role filter persist across sessions — see #373 feedback.
  const [sort, setSort] = React.useState<SortKey>(() =>
    readStored<SortKey>(SORT_KEY, ['apps', 'goals', 'assists', 'rating'] as const, 'apps')
  );
  const [role, setRole] = React.useState<string>(() =>
    readStored<string>(ROLE_KEY, ['All', ...Object.keys(ROLE_GROUPS)], 'All')
  );

  React.useEffect(() => {
    try {
      localStorage.setItem(SORT_KEY, sort);
    } catch {
      /* ignore */
    }
  }, [sort]);
  React.useEffect(() => {
    try {
      localStorage.setItem(ROLE_KEY, role);
    } catch {
      /* ignore */
    }
  }, [role]);

  // Background-warm the seasons cache for every visible player after the list
  // mounts. We stagger requests so we don't saturate the browser's per-origin
  // connection pool, and use requestIdleCallback so the prefetch only happens
  // when the main thread is free. By the time the user actually taps a row,
  // its payload is almost always already cached → the sheet opens instantly.
  React.useEffect(() => {
    if (players.length === 0) return;
    const names = players.map((p) => p.name);
    let i = 0;
    let cancelled = false;
    const idle: (cb: () => void) => number =
      typeof (window as any).requestIdleCallback === 'function'
        ? (cb) => (window as any).requestIdleCallback(cb, { timeout: 500 })
        : (cb) => window.setTimeout(cb, 0);
    const cancelIdle: (id: number) => void =
      typeof (window as any).cancelIdleCallback === 'function'
        ? (id) => (window as any).cancelIdleCallback(id)
        : (id) => window.clearTimeout(id);
    let handle = 0;
    const tick = () => {
      if (cancelled || i >= names.length) return;
      // Two concurrent prefetches per tick keeps us well under the per-origin
      // connection cap while still finishing a 30-player squad in a second
      // or two.
      const batch = names.slice(i, i + 2);
      i += 2;
      for (const name of batch) {
        prefetchFetch(`/api/players/${encodeURIComponent(name)}/seasons?saveId=${saveId}`);
      }
      handle = idle(tick);
    };
    handle = idle(tick);
    return () => {
      cancelled = true;
      cancelIdle(handle);
    };
  }, [players]);

  const filtered = React.useMemo(() => {
    const base =
      role === 'All'
        ? players
        : players.filter((p) => {
            const matcher = ROLE_GROUPS[role];
            return matcher && p.position && matcher.test(p.position);
          });
    return [...base].sort((a, b) => sortBy(a, b, sort));
  }, [players, role, sort]);

  if (players.length === 0) {
    return (
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6">
        <KpiTile>
          <EmptyState
            icon={<span>👥</span>}
            title="No players yet"
            description="Upload a match in the legacy app to populate the squad."
          />
        </KpiTile>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-3 md:space-y-4">
      <TransfersSection seasonId={seasonId} shirtByName={shirtByName} />

      {/* Role filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
        {['All', ...Object.keys(ROLE_GROUPS)].map((r) => (
          <Chip
            key={r}
            active={r === role}
            onClick={() => setRole(r)}
            className="whitespace-nowrap"
          >
            {r}
          </Chip>
        ))}
      </div>

      {/* Sort tabs */}
      <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-gray-500">
        <span>Sort by</span>
        <SortTab label="Apps" value="apps" active={sort} onChange={setSort} />
        <SortTab label="Goals" value="goals" active={sort} onChange={setSort} />
        <SortTab label="Assists" value="assists" active={sort} onChange={setSort} />
        <SortTab label="Rating" value="rating" active={sort} onChange={setSort} />
      </div>

      {/* Player table */}
      <LabelTiny className="mb-2">
        {filtered.length} {filtered.length === 1 ? 'player' : 'players'}
      </LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[40px_44px_1fr_60px_60px_60px_60px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-gray-500 border-b border-[#1f2030]">
          <span>#</span>
          <span>Pos</span>
          <span>Player</span>
          <span className="text-right">Apps</span>
          <span className="text-right">G</span>
          <span className="text-right">A</span>
          <span className="text-right">Rating</span>
        </div>
        <ul className="divide-y divide-[#1f2030]">
          {filtered.map((p) => (
            <PlayerRow
              key={p.id}
              player={p}
              shirtByName={shirtByName}
              saveId={saveId}
              onSelect={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
            />
          ))}
        </ul>
      </KpiTile>
    </div>
  );
});

function SortTab({
  label,
  value,
  active,
  onChange,
}: {
  label: string;
  value: SortKey;
  active: SortKey;
  onChange: (k: SortKey) => void;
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

function PlayerRow({
  player,
  shirtByName,
  saveId,
  onSelect,
}: {
  player: SquadPlayer;
  shirtByName: Record<string, number>;
  saveId: number;
  onSelect?: () => void;
  key?: React.Key;
}) {
  const shirt = shirtByName[player.name];
  const rating = player.avg_rating;
  // Warm the cache when the user shows intent — hover (desktop) or keyboard
  // focus. We deliberately do NOT prefetch on touchstart: on mobile that
  // fires on every row a finger sweeps during scroll, saturating the
  // browser's per-origin connection pool and queueing the real click
  // behind a pile of stale requests.
  const prefetch = onSelect
    ? () => prefetchFetch(`/api/players/${encodeURIComponent(player.name)}/seasons?saveId=${saveId}`)
    : undefined;

  return (
    <li
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onMouseEnter={prefetch}
      onFocus={prefetch}
      onKeyDown={
        onSelect ? (e) => (e.key === 'Enter' ? onSelect() : undefined) : undefined
      }
      className={
        'grid grid-cols-[44px_1fr_auto] md:grid-cols-[40px_44px_1fr_60px_60px_60px_60px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.02] ' +
        (onSelect ? 'cursor-pointer touch-manipulation active:bg-white/[0.06] transition-colors' : '')
      }
    >
      {/* Shirt number / placeholder */}
      <div className="md:hidden">
        {shirt != null ? (
          <ShirtNumber number={shirt} size="sm" />
        ) : (
          <span className="shrink-0 w-[26px] h-[26px] rounded-md bg-[#1f2030] flex items-center justify-center text-[10px] text-gray-400 font-bold">
            {player.position ?? '–'}
          </span>
        )}
      </div>

      {/* Desktop dedicated columns */}
      <span className="hidden md:block text-center">
        {shirt != null ? <ShirtNumber number={shirt} size="sm" /> : <span className="text-gray-600">–</span>}
      </span>
      <span className="hidden md:block text-center text-[10px] text-gray-400 font-bold">
        {player.position ?? '–'}
      </span>

      <div className="min-w-0">
        <p className="text-sm text-white truncate">{player.name}</p>
        <p className="text-[10px] text-gray-500 md:hidden">
          {player.matches_played} apps · {player.goals}G · {player.assists}A
          {rating != null && ` · ${rating.toFixed(2)}`}
        </p>
      </div>

      {/* Mobile-only inline rating */}
      <span
        className={
          'md:hidden text-sm font-bold tabular-nums ' +
          (rating != null && rating >= 7.5
            ? 'team-text'
            : rating != null && rating >= 7
              ? 'text-white'
              : 'text-gray-500')
        }
      >
        {rating != null ? rating.toFixed(2) : '–'}
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-white">
        {player.matches_played}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm tabular-nums ' +
          (player.goals > 0 ? 'team-text font-semibold' : 'text-gray-500')
        }
      >
        {player.goals}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm tabular-nums ' +
          (player.assists > 0 ? 'text-white font-semibold' : 'text-gray-500')
        }
      >
        {player.assists}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm font-bold tabular-nums ' +
          (rating != null && rating >= 7.5
            ? 'team-text'
            : rating != null && rating >= 7
              ? 'text-white'
              : 'text-gray-500')
        }
      >
        {rating != null ? rating.toFixed(2) : '–'}
      </span>
    </li>
  );
}

function sortBy(a: SquadPlayer, b: SquadPlayer, key: SortKey): number {
  switch (key) {
    case 'apps':
      return b.matches_played - a.matches_played || b.goals - a.goals;
    case 'goals':
      return b.goals - a.goals || b.assists - a.assists;
    case 'assists':
      return b.assists - a.assists || b.goals - a.goals;
    case 'rating':
      return (b.avg_rating ?? 0) - (a.avg_rating ?? 0);
  }
}
