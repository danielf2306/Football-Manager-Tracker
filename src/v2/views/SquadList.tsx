import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { prefetchFetch } from '../hooks/useFetch';
import { ratingColor } from '../components/motion';
import { TransfersSection } from './TransfersSection';
import { useLineup } from '../hooks/useLineup';
import { avgOf } from '../lib/bestXI';
import { BestXICard } from '../components/BestXIPitch';
import { SwapCard } from '../components/BestXISwap';

/* ──────────────────────────────────────────────────────────────────────────
   SquadList — every player who appeared this season, sortable and
   filterable by position role (GK / Def / Mid / Att). Uses playerStats
   from the season-stats payload that the Dashboard already fetched.
   ────────────────────────────────────────────────────────────────────── */

export type SquadPlayer = {
  id: number;
  name: string;
  position: string | null;
  /** Per-player shirt number straight off the players row (set via Edit
   *  Player). Present on season-stats playerStats; prefer it over the
   *  Hall-of-Fame-derived shirtByName map so a number the user just saved
   *  shows immediately. */
  shirt_number?: number | null;
  /** Secondary positions, comma-separated FM roles (e.g. "RB,LB,CDM"), straight
   *  off the players row. Drives the Best XI auto-pick and the swap picker;
   *  parse with `parseSecondary`. */
  secondary_positions?: string | null;
  /** 1 when the player is an academy/youth product → "U21" badge. */
  is_youth?: number;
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
  // Best XI state (formation persisted, manual swaps session-only).
  const xi = useLineup(players);
  const xiAvg = React.useMemo(() => avgOf(xi.lineup), [xi.lineup]);
  const activeSlot = xi.picking != null ? xi.lineup.find((s) => s.idx === xi.picking) ?? null : null;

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
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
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
    <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6 space-y-3.5" style={{ fontFamily: 'var(--font-sans)' }}>
      {/* Best XI hero — auto-picked eleven on a pitch with a formation picker. */}
      <BestXICard {...xi} avg={xiAvg} />

      {/* Change-Player sheet for the selected slot. */}
      {activeSlot && (
        <SwapCard
          slot={activeSlot}
          squad={xi.squad}
          lineup={xi.lineup}
          onChoose={xi.choose}
          onClose={() => xi.setPicking(null)}
        />
      )}

      {/* Role filter */}
      <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0" style={{ scrollbarWidth: 'none' }}>
        {['All', ...Object.keys(ROLE_GROUPS)].map((r) => (
          <RoleChip key={r} active={r === role} onClick={() => setRole(r)}>
            {r}
          </RoleChip>
        ))}
      </div>

      {/* Sort segmented */}
      <div className="flex gap-0.5 p-[3px] rounded-[11px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line-soft)' }}>
        {(
          [
            ['apps', 'Apps'],
            ['goals', 'Goals'],
            ['assists', 'Assists'],
            ['rating', 'Rating'],
          ] as ReadonlyArray<readonly [SortKey, string]>
        ).map(([k, l]) => (
          <SegBtn key={k} active={sort === k} onClick={() => setSort(k)}>
            {l}
          </SegBtn>
        ))}
      </div>

      <span className="block text-[12px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
        {filtered.length} {filtered.length === 1 ? 'player' : 'players'}
      </span>

      {/* Player table */}
      <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
        {/* Desktop header */}
        <div
          className="hidden md:grid grid-cols-[40px_44px_1fr_60px_60px_60px_60px] gap-2 px-4 py-2.5 text-[9.5px] font-bold uppercase tracking-[0.06em]"
          style={{ color: 'var(--ink-4)', borderBottom: '1px solid var(--line-soft)' }}
        >
          <span>#</span>
          <span>Pos</span>
          <span>Player</span>
          <span className="text-right">Apps</span>
          <span className="text-right">G</span>
          <span className="text-right">A</span>
          <span className="text-right">Rating</span>
        </div>
        <ul>
          {filtered.map((p, i) => (
            <PlayerRow
              key={p.id}
              index={i}
              player={p}
              shirtByName={shirtByName}
              saveId={saveId}
              sort={sort}
              onSelect={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
            />
          ))}
        </ul>
      </div>

      <TransfersSection seasonId={seasonId} shirtByName={shirtByName} />
    </div>
  );
});

function RoleChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode; key?: React.Key }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="fmx-press shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors"
      style={
        active
          ? { background: 'var(--accent)', color: 'var(--on-accent)', border: '1px solid transparent' }
          : { background: 'var(--surface-2)', color: 'var(--ink-2)', border: '1px solid var(--line)' }
      }
    >
      {children}
    </button>
  );
}

function SegBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode; key?: React.Key }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-1 py-[7px] rounded-lg text-[12.5px] font-semibold transition-colors"
      style={
        active
          ? { background: 'var(--surface-3)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }
          : { background: 'transparent', color: 'var(--ink-3)' }
      }
    >
      {children}
    </button>
  );
}

function PlayerRow({
  player,
  shirtByName,
  saveId,
  onSelect,
  index,
  sort,
}: {
  player: SquadPlayer;
  shirtByName: Record<string, number>;
  saveId: number;
  onSelect?: () => void;
  index: number;
  sort: SortKey;
  key?: React.Key;
}) {
  // The player's own row wins (Edit Player → players.shirt_number); fall back
  // to the Hall-of-Fame-derived map for historical/seeded squad numbers.
  const shirt = player.shirt_number ?? shirtByName[player.name];
  const rating = player.avg_rating;
  const ratingTint = ratingColor(rating);
  // The selected sort stat is the prominent value on the right, shown in the
  // team accent (blue) — except Rating, which keeps its tinted-by-value concept.
  const lead =
    sort === 'apps'
      ? { val: String(player.matches_played), color: 'var(--accent)' }
      : sort === 'goals'
        ? { val: String(player.goals), color: 'var(--accent)' }
        : sort === 'assists'
          ? { val: String(player.assists), color: 'var(--accent)' }
          : { val: rating != null ? rating.toFixed(2) : '–', color: ratingTint };
  // Warm the cache when the user shows intent — hover (desktop) or keyboard
  // focus. We deliberately do NOT prefetch on touchstart: on mobile that
  // fires on every row a finger sweeps during scroll, saturating the
  // browser's per-origin connection pool and queueing the real click
  // behind a pile of stale requests.
  const prefetch = onSelect
    ? () => prefetchFetch(`/api/players/${encodeURIComponent(player.name)}/seasons?saveId=${saveId}`)
    : undefined;

  const shirtBadge =
    shirt != null ? (
      <span
        className="fmx-num inline-grid place-items-center text-[12px] font-extrabold"
        style={{ width: 22, height: 22, borderRadius: 7, background: 'var(--accent-soft)', color: 'var(--accent)' }}
      >
        {shirt}
      </span>
    ) : (
      <span className="text-[11px] font-bold" style={{ color: 'var(--ink-4)' }}>{player.position ?? '–'}</span>
    );

  return (
    <li
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onMouseEnter={prefetch}
      onFocus={prefetch}
      onKeyDown={onSelect ? (e) => (e.key === 'Enter' ? onSelect() : undefined) : undefined}
      className={
        'grid grid-cols-[36px_1fr_auto] md:grid-cols-[40px_44px_1fr_60px_60px_60px_60px] gap-2 px-4 py-2.5 items-center ' +
        (onSelect ? 'fmx-press cursor-pointer touch-manipulation' : '')
      }
      style={{ borderTop: index > 0 ? '1px solid var(--line-soft)' : 'none' }}
    >
      {/* Shirt (mobile shows shirt only) */}
      <span className="md:hidden text-center">{shirtBadge}</span>

      {/* Desktop dedicated columns */}
      <span className="hidden md:flex justify-center">{shirtBadge}</span>
      <span className="hidden md:block text-center text-[10px] font-bold" style={{ color: 'var(--ink-4)' }}>
        {player.position ?? '–'}
      </span>

      <div className="min-w-0">
        <p className="text-[13.5px] font-bold truncate" style={{ color: 'var(--ink)' }}>{player.name}</p>
        <p className="text-[10.5px] font-medium md:hidden" style={{ color: 'var(--ink-4)' }}>
          {player.position ?? '–'} · {player.matches_played} apps · {player.goals}G {player.assists}A
        </p>
      </div>

      {/* Mobile-only inline value — reflects the selected sort stat. */}
      <span className="fmx-exp fmx-num md:hidden text-[14px] font-extrabold" style={{ color: lead.color }}>
        {lead.val}
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block fmx-num text-right text-[13px] font-semibold" style={{ color: 'var(--ink-2)' }}>
        {player.matches_played}
      </span>
      <span className="hidden md:block fmx-num text-right text-[13px] font-bold" style={{ color: player.goals > 0 ? 'var(--gold)' : 'var(--ink-4)' }}>
        {player.goals}
      </span>
      <span className="hidden md:block fmx-num text-right text-[13px] font-bold" style={{ color: player.assists > 0 ? 'var(--accent)' : 'var(--ink-4)' }}>
        {player.assists}
      </span>
      <span className="hidden md:block fmx-exp fmx-num text-right text-[13.5px] font-extrabold" style={{ color: ratingTint }}>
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
