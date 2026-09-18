import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useFetch } from '../hooks/useFetch';
import { countryToFlag } from '../lib/countryFlags';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { PlayerAvatar } from '../components/PlayerAvatar';

/* ──────────────────────────────────────────────────────────────────────────
   PlayersByNationSheet — every player who has appeared in this save,
   grouped by their primary nation. Flag headers with count + KPI, then a
   compact row per player (avatar, name+shirt, position, apps/G/A). Taps
   route back to the shared PlayerProfileSheet via onSelectPlayer.
   ────────────────────────────────────────────────────────────────────── */

type NationPlayer = {
  id: number;
  name: string;
  full_name: string | null;
  position: string | null;
  shirt_number: number | null;
  nation: string | null;
  second_nation: string | null;
  is_youth: number;
  retired: number;
  apps: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
};

type NationsResponse = {
  totalPlayers: number;
  distinctNations: number;
  unknownCount: number;
  nations: Array<{ nation: string | null; players: NationPlayer[] }>;
};

export function PlayersByNationSheet({
  open,
  saveId,
  onClose,
  onSelectPlayer,
}: {
  open: boolean;
  saveId: number;
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
}) {
  usePlayerFullNameVersion();
  const url = open ? `/api/saves/${saveId}/players-by-nation` : null;
  const { data, loading, error } = useFetch<NationsResponse>(url, {
    persistKey: `nations-${saveId}`,
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={720}
      ariaLabel="Players by nation"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Players by nation</SheetTitle>
            <SheetDescription>
              {data
                ? `${data.totalPlayers} player${data.totalPlayers === 1 ? '' : 's'} · ${data.distinctNations} nation${data.distinctNations === 1 ? '' : 's'}${data.unknownCount > 0 ? ` · ${data.unknownCount} unset` : ''}`
                : 'Everyone who has appeared in this save, grouped by primary nationality'}
            </SheetDescription>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      {loading && !data && (
        <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">Loading…</div>
      )}
      {error && (
        <div className="text-center text-[color:var(--neg)] py-12 text-sm">
          Failed to load: {error}
        </div>
      )}
      {data && data.nations.length === 0 && (
        <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">
          No players have appeared in this save yet.
        </div>
      )}
      {data && data.nations.length > 0 && (
        <div className="flex flex-col" style={{ gap: 16 }}>
          {data.nations.map((group) => (
            <NationGroup
              key={group.nation ?? '__unknown__'}
              nation={group.nation}
              players={group.players}
              onSelectPlayer={onSelectPlayer}
            />
          ))}
        </div>
      )}
    </Sheet>
  );
}

type NationGroupProps = {
  key?: React.Key;
  nation: string | null;
  players: NationPlayer[];
  onSelectPlayer?: (name: string) => void;
};

function NationGroup({
  nation,
  players,
  onSelectPlayer,
}: NationGroupProps) {
  const label = nation ?? 'Unknown';
  const totalApps = players.reduce((s, p) => s + p.apps, 0);
  const totalGoals = players.reduce((s, p) => s + p.goals, 0);
  // ⭐ "Star of <nation>" — the group's top scorer (with rating as
  // tiebreak, then apps). Skipped for the Unknown bucket and for any
  // group whose top player has 0 goals AND 0 rating (nothing to
  // crown).
  const starId = nation ? starOf(players) : null;
  return (
    <section>
      <div className="flex items-baseline justify-between" style={{ margin: '0 2px 8px' }}>
        <div className="flex items-baseline" style={{ gap: 9 }}>
          <span style={{ fontSize: 22, lineHeight: 1 }} aria-hidden>
            {countryToFlag(nation)}
          </span>
          <span style={{ fontWeight: 800, fontSize: 14, letterSpacing: '.02em', color: 'var(--ink)' }}>
            {label}
          </span>
          <span
            className="fmx-num"
            style={{
              fontSize: 10.5, fontWeight: 800, letterSpacing: '.04em',
              padding: '2px 7px', borderRadius: 999,
              background: 'var(--surface-3)', color: 'var(--ink-3)',
            }}
          >
            {players.length}
          </span>
        </div>
        <LabelTiny className="text-right">
          {totalApps} apps · {totalGoals}G
        </LabelTiny>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {players.map((p) => (
            <PlayerRow
              key={p.id}
              player={p}
              isStar={p.id === starId}
              onSelectPlayer={onSelectPlayer}
            />
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/** Pick the "Star of <nation>": most goals; ties broken by average rating
 *  then appearances then name for stability. Returns null if the top
 *  player has neither goals nor a rating — nothing worth crowning. */
function starOf(players: NationPlayer[]): number | null {
  if (players.length === 0) return null;
  const ranked = [...players].sort((a, b) =>
    (b.goals - a.goals) ||
    ((b.avg_rating ?? 0) - (a.avg_rating ?? 0)) ||
    (b.apps - a.apps) ||
    a.name.localeCompare(b.name)
  );
  const top = ranked[0];
  if (top.goals === 0 && (top.avg_rating ?? 0) === 0) return null;
  return top.id;
}

type PlayerRowProps = {
  key?: React.Key;
  player: NationPlayer;
  isStar?: boolean;
  onSelectPlayer?: (name: string) => void;
};

function PlayerRow({
  player,
  isStar,
  onSelectPlayer,
}: PlayerRowProps) {
  const clickable = !!onSelectPlayer;
  const displayName = player.full_name?.trim() || playerDisplayName(player.name);
  const secondFlag = player.second_nation && player.second_nation !== player.nation
    ? countryToFlag(player.second_nation)
    : null;
  return (
    <li
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => onSelectPlayer!(player.name) : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter') onSelectPlayer!(player.name); } : undefined}
      className={'flex items-center ' + (clickable ? 'fmx-press cursor-pointer touch-manipulation' : '')}
      style={{
        gap: 11, padding: '10px 13px',
        // Faint gold wash on the star row so the crown reads at a glance.
        background: isStar ? 'color-mix(in srgb, var(--gold, #f0c14b) 8%, transparent)' : undefined,
      }}
    >
      <PlayerAvatar playerId={player.id} name={player.name} size={32} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center" style={{ gap: 6 }}>
          {isStar && (
            <span
              aria-hidden
              title={`Star of ${player.nation ?? ''}`}
              style={{ fontSize: 12, lineHeight: 1 }}
            >
              ⭐
            </span>
          )}
          <span className="truncate" style={{ fontWeight: 700, fontSize: 13.5 }}>
            {displayName}
          </span>
          {secondFlag && (
            <span aria-hidden style={{ fontSize: 11, lineHeight: 1, opacity: 0.85 }} title={player.second_nation ?? ''}>
              {secondFlag}
            </span>
          )}
          {player.is_youth ? (
            <span
              style={{
                fontSize: 8.5, fontWeight: 800, padding: '1px 5px', borderRadius: 4,
                background: 'rgba(56,139,253,.16)', color: '#3b82f6',
              }}
            >
              U21
            </span>
          ) : null}
          {player.retired ? (
            <span
              style={{
                fontSize: 8.5, fontWeight: 800, padding: '1px 5px', borderRadius: 4,
                background: 'var(--surface-3)', color: 'var(--ink-3)',
              }}
            >
              retired
            </span>
          ) : null}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 600, marginTop: 2 }}>
          {player.position ?? '–'}
          {player.shirt_number != null ? ` · #${player.shirt_number}` : ''}
        </div>
      </div>
      <div className="flex items-center fmx-num shrink-0" style={{ gap: 12 }}>
        <StatCell label="APP" value={player.apps} />
        <StatCell label="G" value={player.goals} dim={!player.goals} />
        <StatCell label="A" value={player.assists} dim={!player.assists} />
      </div>
    </li>
  );
}

function StatCell({ label, value, dim }: { label: string; value: number; dim?: boolean }) {
  return (
    <div className="text-center" style={{ minWidth: 22 }}>
      <div style={{ fontWeight: 800, fontSize: 13, color: dim ? 'var(--ink-4)' : 'var(--ink)' }}>
        {value}
      </div>
      <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '.05em', color: 'var(--ink-4)', marginTop: 1 }}>
        {label}
      </div>
    </div>
  );
}
