import * as React from 'react';
import { type Line, LINE, LINE_ORDER, lineOf } from '../lib/squadPositions';
import { ShirtBadge, RatingChip, U21Badge } from './SquadBits';
import type { SquadPlayer } from '../views/SquadList';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { countryToFlag } from '../lib/countryFlags';
import { playerMissingFields } from '../lib/playerCompleteness';

/* ──────────────────────────────────────────────────────────────────────────
   SquadRoster — the position-line roster below the Best XI: rich player cards
   grouped under colour-coded line headers (Goalkeepers / Defence / Midfield /
   Attack). The line filter chooses which groups show; ordering within a group
   follows the caller's sort.
   ────────────────────────────────────────────────────────────────────── */

function MissingDataBadge({ p, shirt }: { p: SquadPlayer; shirt: number | null }) {
  // Bake the resolved shirt (either the players.shirt_number column or
  // the Hall-of-Fame-derived fallback the caller passes) into the
  // completeness check so we don't nag about a shirt the caller has
  // already resolved through another source.
  const missing = React.useMemo(
    () => playerMissingFields({
      is_regen: p.is_regen ?? null,
      full_name: p.full_name ?? null,
      fm_id: p.fm_id ?? null,
      nation: p.nation ?? null,
      shirt_number: shirt,
      position: p.position ?? null,
      hasPhoto: p.has_photo,
    }),
    [p, shirt],
  );
  if (missing.length === 0) return null;
  const title = `Missing data: ${missing.map((m) => m.label).join(', ')}`;
  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      className="shrink-0 inline-flex items-center justify-center"
      style={{
        width: 18, height: 18, borderRadius: 999,
        background: 'var(--warn-soft, rgba(245, 158, 11, 0.18))',
        color: 'var(--warn, #f59e0b)',
        fontSize: 11, lineHeight: 1, fontWeight: 800,
        border: '1px solid rgba(245, 158, 11, 0.4)',
      }}
    >!</span>
  );
}

function StatCol({ label, value, dim }: { label: string; value: number; dim?: boolean }) {
  return (
    <div className="text-center" style={{ minWidth: 20 }}>
      <div className="fmx-num" style={{ fontWeight: 800, fontSize: 13.5, color: dim ? 'var(--ink-4)' : 'var(--ink)' }}>
        {value}
      </div>
      <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ink-4)', marginTop: 1 }}>{label}</div>
    </div>
  );
}

function CardA({
  p,
  line,
  shirt,
  onSelect,
  onPrefetch,
}: {
  p: SquadPlayer;
  line: Line;
  shirt: number | null;
  onSelect?: () => void;
  onPrefetch?: () => void;
  key?: React.Key;
}) {
  const l = LINE[line];
  return (
    <div
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      onKeyDown={onSelect ? (e) => (e.key === 'Enter' ? onSelect() : undefined) : undefined}
      className={'relative overflow-hidden flex items-center rounded-2xl border ' + (onSelect ? 'fmx-press cursor-pointer touch-manipulation' : '')}
      style={{ gap: 10, padding: '11px 12px 11px 13px', background: 'var(--surface)', borderColor: 'var(--line-soft)' }}
    >
      <i className="absolute left-0 top-0 bottom-0" style={{ width: 3, background: l.c }} />
      <ShirtBadge shirt={shirt} line={line} size={36} playerId={p.id} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center min-w-0" style={{ gap: 6 }}>
          {p.nation ? (
            <span
              aria-hidden
              title={p.second_nation && p.second_nation !== p.nation
                ? `${p.nation} · ${p.second_nation}`
                : p.nation}
              style={{ fontSize: 15, lineHeight: 1, flexShrink: 0 }}
            >
              {countryToFlag(p.nation)}
            </span>
          ) : null}
          {p.nation && p.second_nation && p.second_nation !== p.nation ? (
            <span
              aria-hidden
              title={p.second_nation}
              style={{ fontSize: 10.5, lineHeight: 1, flexShrink: 0, opacity: 0.85, marginLeft: -2 }}
            >
              {countryToFlag(p.second_nation)}
            </span>
          ) : null}
          <span className="truncate" style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink)' }}>{playerDisplayName(p.name)}</span>
          {p.is_youth ? <U21Badge /> : null}
          <MissingDataBadge p={p} shirt={shirt} />
        </div>
        <div style={{ fontSize: 10.5, color: l.c, fontWeight: 700, letterSpacing: '0.04em', marginTop: 2 }}>{p.position ?? '–'}</div>
      </div>
      <div className="flex items-center shrink-0" style={{ gap: 9 }}>
        <StatCol label="APP" value={p.matches_played} />
        <StatCol label="G" value={p.goals} dim={!p.goals} />
        <StatCol label="A" value={p.assists} dim={!p.assists} />
        <RatingChip r={p.avg_rating} />
      </div>
    </div>
  );
}

export function RosterGroups({
  players,
  lineFilter,
  shirtByName,
  onSelectPlayer,
  onPrefetchPlayer,
}: {
  /** Already sorted by the caller; grouping preserves order within each line. */
  players: SquadPlayer[];
  lineFilter: 'All' | Line;
  shirtByName: Record<string, number>;
  onSelectPlayer?: (p: SquadPlayer) => void;
  onPrefetchPlayer?: (p: SquadPlayer) => void;
}) {
  usePlayerFullNameVersion();
  const lines: Line[] = lineFilter === 'All' ? LINE_ORDER : [lineFilter];
  const unassigned = lineFilter === 'All'
    ? players.filter((p) => lineOf(p.position) === undefined)
    : [];
  return (
    <>
      {lines.map((L) => {
        const members = players.filter((p) => lineOf(p.position) === L);
        if (!members.length) return null;
        const l = LINE[L];
        return (
          <div key={L} style={{ marginTop: 16 }}>
            <div className="flex items-center" style={{ gap: 9, margin: '0 2px 10px' }}>
              <i style={{ width: 9, height: 9, borderRadius: 3, background: l.c }} />
              <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '0.04em', color: 'var(--ink)' }}>{l.full}</span>
              <span className="fmx-num" style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-4)', background: 'var(--surface-3)', padding: '1px 7px', borderRadius: 999 }}>
                {members.length}
              </span>
              <div className="flex-1" style={{ height: 1, background: 'var(--line-soft)' }} />
            </div>
            <div className="flex flex-col" style={{ gap: 8 }}>
              {members.map((p) => (
                <CardA
                  key={p.id}
                  p={p}
                  line={L}
                  shirt={p.shirt_number ?? shirtByName[p.name] ?? null}
                  onSelect={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
                  onPrefetch={onPrefetchPlayer ? () => onPrefetchPlayer(p) : undefined}
                />
              ))}
            </div>
          </div>
        );
      })}
      {unassigned.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="flex items-center" style={{ gap: 9, margin: '0 2px 10px' }}>
            <i style={{ width: 9, height: 9, borderRadius: 3, background: 'var(--ink-4)' }} />
            <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '0.04em', color: 'var(--ink)' }}>Unassigned</span>
            <span className="fmx-num" style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-4)', background: 'var(--surface-3)', padding: '1px 7px', borderRadius: 999 }}>
              {unassigned.length}
            </span>
            <div className="flex-1" style={{ height: 1, background: 'var(--line-soft)' }} />
          </div>
          <div className="flex flex-col" style={{ gap: 8 }}>
            {unassigned.map((p) => (
              <CardA
                key={p.id}
                p={p}
                line={'MID'}
                shirt={p.shirt_number ?? shirtByName[p.name] ?? null}
                onSelect={onSelectPlayer ? () => onSelectPlayer(p) : undefined}
                onPrefetch={onPrefetchPlayer ? () => onPrefetchPlayer(p) : undefined}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}
