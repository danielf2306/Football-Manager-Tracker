import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { prefetchFetch, useFetch } from '../hooks/useFetch';
import { TransfersSection } from './TransfersSection';
import { useLineup } from '../hooks/useLineup';
import { avgOf } from '../lib/bestXI';
import { BestXICard } from '../components/BestXIPitch';
import { SwapCard } from '../components/BestXISwap';
import { RosterGroups, InjuryMark } from '../components/SquadRoster';
import { injuryLookup, injurySubline, returnLabel, type Injury, type InjuriesPayload } from '../lib/injuries';
import { playerDisplayName } from '../lib/playerDisplay';
import { type Line, LINE, LINE_ORDER, lineOf } from '../lib/squadPositions';

/* ──────────────────────────────────────────────────────────────────────────
   SquadList — the redesigned Squad screen: a Best XI auto-picked on a pitch
   (formation picker + tap-to-swap) above the full squad as rich cards grouped
   by position line (GK / DEF / MID / ATT), with filter-by-line, sort and the
   Transfer Window. Uses playerStats from the season-stats payload.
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
  /** Primary international nationality (see FM's Nation). Used for the
   *  flag pill next to the name in the roster. */
  nation?: string | null;
  /** Secondary nationality (dual citizenship). Smaller flag alongside
   *  the primary when it differs. */
  second_nation?: string | null;
  goals: number;
  assists: number;
  matches_played: number;
  avg_rating: number | null;
  yellow_cards?: number;
  red_cards?: number;
  /** Enrichment fields used by the "missing data" badge / banner (see
   *  src/v2/lib/playerCompleteness.ts). Emitted by /api/seasons/:id/stats;
   *  older responses may omit them, so treat as optional. */
  full_name?: string | null;
  fm_id?: number | null;
  is_regen?: number | null;
  has_photo?: boolean;
};

type SortKey = 'apps' | 'goals' | 'assists' | 'rating';
type LineFilter = 'All' | Line;

const LINE_FILTERS: ReadonlyArray<LineFilter> = ['All', ...LINE_ORDER];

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
  /** Fires when the "By nation" chip is tapped — the parent opens
   *  PlayersByNationSheet. Omitting hides the chip. */
  onOpenByNation?: () => void;
};

export const SquadList = React.memo(function SquadList({
  players,
  shirtByName,
  saveId,
  seasonId,
  onSelectPlayer,
  onOpenByNation,
}: SquadListProps) {
  // Best XI state. Formation and manual picks both persist; the picks are
  // scoped to this save + season so switching either doesn't carry them over.
  const xi = useLineup(players, shirtByName, saveId, seasonId);
  const xiAvg = React.useMemo(() => avgOf(xi.lineup), [xi.lineup]);
  const activeSlot = xi.picking != null ? xi.lineup.find((s) => s.idx === xi.picking) ?? null : null;

  // Sort + role filter persist across sessions — see #373 feedback.
  const [sort, setSort] = React.useState<SortKey>(() =>
    readStored<SortKey>(SORT_KEY, ['apps', 'goals', 'assists', 'rating'] as const, 'apps')
  );
  const [role, setRole] = React.useState<LineFilter>(() =>
    readStored<LineFilter>(ROLE_KEY, LINE_FILTERS, 'All')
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
  }, [players, saveId]);

  // Sort the whole squad once; the roster groups it by line and the active
  // line filter decides which groups show.
  const sorted = React.useMemo(() => [...players].sort((a, b) => sortBy(a, b, sort)), [players, sort]);
  const visibleCount = React.useMemo(
    () => (role === 'All' ? sorted.length : sorted.filter((p) => lineOf(p.position) === role).length),
    [sorted, role]
  );

  // Who is out injured (FM's Medical Centre, read by the in-game plugins).
  const { data: injuries } = useFetch<InjuriesPayload>(`/api/saves/${saveId}/injuries`);
  const current = injuries?.current ?? [];
  const injuryOf = React.useMemo(() => injuryLookup(current), [current]);

  const prefetchPlayer = React.useCallback(
    (p: SquadPlayer) => prefetchFetch(`/api/players/${encodeURIComponent(p.name)}/seasons?saveId=${saveId}`),
    [saveId]
  );

  if (players.length === 0) {
    // Before the first match the squad FM lists (the plugin's read) is all there is.
    return (
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
        <OutInjured injuries={current} onSelectPlayer={onSelectPlayer} />
        <NotPlayedYet
          saveId={saveId}
          players={players}
          injuryOf={injuryOf}
          onSelectPlayer={onSelectPlayer}
          empty={
            <KpiTile>
              <EmptyState
                icon={<span>👥</span>}
                title="No players yet"
                description="Upload a match to populate the squad."
              />
            </KpiTile>
          }
        />
      </div>
    );
  }

  const sortSeg = (
    <div className="flex gap-0.5 p-[3px] rounded-[11px] w-full md:w-[260px]" style={{ background: 'var(--surface-2)', border: '1px solid var(--line-soft)' }}>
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
  );

  return (
    <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6" style={{ fontFamily: 'var(--font-sans)' }}>
      {/* Two-column on desktop: Best XI (sticky) left · roster right. Stacks
          vertically on mobile, preserving the original reading order. */}
      <div className="md:grid md:grid-cols-[404px_minmax(0,1fr)] md:gap-[22px] md:items-start">
        {/* Left — Best XI hero + the Change-Player sheet for the selected slot. */}
        <div className="space-y-3.5 md:sticky md:top-2">
          <BestXICard {...xi} avg={xiAvg} />
          {activeSlot && (
            <SwapCard
              slot={activeSlot}
              squad={xi.squad}
              lineup={xi.lineup}
              onChoose={xi.choose}
              onClose={() => xi.setPicking(null)}
            />
          )}
        </div>

        {/* Right — who is out injured, line filter + sort, then the grouped roster. */}
        <div className="min-w-0 mt-3.5 md:mt-0">
          <OutInjured injuries={current} onSelectPlayer={onSelectPlayer} />
          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0 md:flex-1" style={{ scrollbarWidth: 'none' }}>
              {LINE_FILTERS.map((r) => (
                <RoleChip key={r} active={r === role} color={r === 'All' ? 'var(--accent-strong, var(--accent))' : LINE[r].c} onClick={() => setRole(r)}>
                  {r}
                </RoleChip>
              ))}
            </div>
            {sortSeg}
          </div>

          <div className="flex items-center justify-between mt-3.5" style={{ gap: 8 }}>
            <span className="block text-[12px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
              {visibleCount} {visibleCount === 1 ? 'player' : 'players'}
            </span>
            {onOpenByNation && (
              <button
                type="button"
                onClick={onOpenByNation}
                className="text-[10.5px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] px-2 py-1 rounded-md border border-[color:var(--line-soft)] hover:border-[color:var(--line)]"
                aria-label="View players grouped by nation"
              >
                🌐 By nation
              </button>
            )}
          </div>

          {/* Position-line roster — rich cards grouped under line headers. */}
          <RosterGroups
            players={sorted}
            lineFilter={role}
            shirtByName={shirtByName}
            onSelectPlayer={onSelectPlayer}
            onPrefetchPlayer={prefetchPlayer}
            injuryOf={injuryOf}
          />

          <NotPlayedYet saveId={saveId} players={players} injuryOf={injuryOf} onSelectPlayer={onSelectPlayer} />
        </div>
      </div>

      {/* Transfer Window — full width beneath the grid. */}
      <div className="mt-4 md:mt-6">
        <TransfersSection seasonId={seasonId} shirtByName={shirtByName} />
      </div>
    </div>
  );
});

/** "Out injured" — the save's players out now, soonest back first (as FM
 *  Match Data's Tracker Squad tab). Tapping one opens his card. */
function OutInjured({ injuries, onSelectPlayer }: { injuries: Injury[]; onSelectPlayer?: (p: SquadPlayer) => void }) {
  if (injuries.length === 0) return null;
  return (
    <div className="mb-4">
      <span className="block text-[12px] font-bold uppercase tracking-[0.13em] mb-2" style={{ color: 'var(--ink-3)' }}>
        Out injured · {injuries.length}
      </span>
      <div className="rounded-xl border border-[color:var(--line-soft)] overflow-hidden" style={{ background: 'var(--surface)' }}>
        {injuries.map((i, n) => {
          const name = i.playerName ?? i.name;
          return (
            <button
              key={i.id}
              type="button"
              disabled={!onSelectPlayer || i.playerId == null}
              onClick={() => i.playerId != null && onSelectPlayer?.({ id: i.playerId, name, position: null, goals: 0, assists: 0, matches_played: 0, avg_rating: null })}
              className={'fmx-press relative w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02]' + (n ? ' border-t border-[color:var(--line-soft)]' : '')}
            >
              <i className="absolute left-0 top-0 bottom-0" style={{ width: 3, background: 'var(--neg)' }} />
              <InjuryMark injury={i} />
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-semibold truncate" style={{ color: 'var(--ink)' }}>{playerDisplayName(name)}</span>
                <span className="block text-[10.5px] truncate" style={{ color: 'var(--ink-3)' }}>{injurySubline(i)}</span>
              </span>
              <span className="shrink-0 text-[11.5px] font-bold tabular-nums" style={{ color: 'var(--neg)' }}>{returnLabel(i)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type SquadMember = { id: number; name: string; position: string | null; shirt_number: number | null; birth_date: string | null; fm_id?: number | null; is_regen?: number | null; retired?: number | null };

/** Squad players FM lists who haven't played this season (a reserve
 *  keeper, a new signing) — from the plugin's last squad read. Tapping one
 *  opens his card, so a missing birth date can be added. */
function NotPlayedYet({ saveId, players, onSelectPlayer, injuryOf, empty = null }: { saveId: number; players: SquadPlayer[]; onSelectPlayer?: (p: SquadPlayer) => void; injuryOf?: (p: { id?: number | null }) => Injury | null; empty?: React.ReactNode }) {
  const { data } = useFetch<{ players: SquadMember[] }>(`/api/saves/${saveId}/squad-members`);
  const played = React.useMemo(() => new Set(players.map((p) => p.name)), [players]);
  const rest = (data?.players ?? []).filter((m) => !played.has(m.name) && !m.retired);
  if (rest.length === 0) return <>{empty}</>;
  return (
    <div className="mt-4">
      <span className="block text-[12px] font-bold uppercase tracking-[0.13em] mb-2" style={{ color: 'var(--ink-3)' }}>
        Not played yet · {rest.length}
      </span>
      <div className="rounded-xl border border-[color:var(--line-soft)] overflow-hidden">
        {rest.map((m, i) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSelectPlayer?.({ id: m.id, name: m.name, position: m.position, shirt_number: m.shirt_number, goals: 0, assists: 0, matches_played: 0, avg_rating: null })}
            className={'fmx-press w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02]' + (i ? ' border-t border-[color:var(--line-soft)]' : '')}
          >
            <span className="w-7 text-center text-[12px] font-bold tabular-nums" style={{ color: 'var(--ink-3)' }}>{m.shirt_number ?? '–'}</span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="block text-[13px] font-semibold truncate" style={{ color: 'var(--ink)' }}>{m.name}</span>
                <InjuryMark injury={injuryOf?.(m)} />
              </span>
              <span className="block text-[10.5px]" style={{ color: 'var(--ink-3)' }}>{m.position ?? 'Position unknown'}</span>
            </span>
            {!m.birth_date && !m.is_regen && (
              <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ color: 'var(--warn, var(--gold))', border: '1px solid currentColor' }}>
                No birth date
              </span>
            )}
            <span className="text-[13px] shrink-0" style={{ color: 'var(--ink-4)' }}>›</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function RoleChip({
  active,
  color,
  onClick,
  children,
}: {
  active: boolean;
  color: string;
  onClick: () => void;
  children: React.ReactNode;
  key?: React.Key;
}) {
  const swatch = children !== 'All';
  return (
    <button
      type="button"
      onClick={onClick}
      className="fmx-press shrink-0 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors"
      style={
        active
          ? { background: color, color: '#fff', border: '1px solid transparent' }
          : { background: 'var(--surface-2)', color: 'var(--ink-2)', border: '1px solid var(--line)' }
      }
    >
      {swatch && <i style={{ width: 7, height: 7, borderRadius: 2, background: active ? '#fff' : color }} />}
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
