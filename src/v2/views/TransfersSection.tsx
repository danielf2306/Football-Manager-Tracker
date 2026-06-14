import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   TransfersSection — arrivals / departures for the active season.

   Layout follows the V9 Transfer Window section: arrivals card on the left
   (emerald-tinted), departures card on the right (rose-tinted), and a
   Finances strip on top. Per-player net P/L pill on each row when the
   player has accumulated transfer history across the save.

   Sources from /api/seasons/:id/transfers which already returns
   arrivals[], departures[], aggregate finances, and per-player finances.
   ────────────────────────────────────────────────────────────────────── */

type Transfer = {
  id: number;
  player_id: number;
  name: string;
  position: string | null;
  transfer_type: string;
  club: string | null;
  fee: string | null;
};

type Finances = {
  spent: number;
  received: number;
  net: number;
};

type PlayerFinance = { spent: number; received: number; net: number };

type TransfersResponse = {
  arrivals: Transfer[];
  departures: Transfer[];
  finances: Finances | null;
  playerFinances?: Record<number, PlayerFinance>;
};

export type TransfersSectionProps = {
  seasonId: number | null;
  shirtByName?: Record<string, number>;
};

export function TransfersSection({ seasonId, shirtByName = {} }: TransfersSectionProps) {
  const url = seasonId ? `/api/seasons/${seasonId}/transfers` : null;
  const { data, loading } = useFetch<TransfersResponse>(url, {
    persistKey: url ?? undefined,
  });

  // Both lists collapsed by default — the user opens Arrivals by tapping the
  // Spent tile and Departures by tapping Received. Net is display-only.
  const [showArrivals, setShowArrivals] = React.useState(false);
  const [showDepartures, setShowDepartures] = React.useState(false);

  if (loading && !data) return null;
  if (!data) return null;

  const { arrivals = [], departures = [], finances, playerFinances = {} } = data;
  if (arrivals.length === 0 && departures.length === 0) return null;

  const arrivalsAvailable = arrivals.length > 0;
  const departuresAvailable = departures.length > 0;

  return (
    <section className="space-y-3">
      <LabelTiny>
        Transfer window · {arrivals.length} in · {departures.length} out
      </LabelTiny>

      {finances && (
        <FinancesStrip
          finances={finances}
          arrivalsAvailable={arrivalsAvailable}
          departuresAvailable={departuresAvailable}
          showArrivals={showArrivals}
          showDepartures={showDepartures}
          onToggleArrivals={() => setShowArrivals((v) => !v)}
          onToggleDepartures={() => setShowDepartures((v) => !v)}
          onToggleBoth={() => {
            // Net tile reveals (or hides) both lists in sync. If either is
            // currently open we collapse both; otherwise we open whichever
            // direction the season actually has activity in.
            const anyOpen = showArrivals || showDepartures;
            setShowArrivals(anyOpen ? false : arrivalsAvailable);
            setShowDepartures(anyOpen ? false : departuresAvailable);
          }}
          bothActive={
            (!arrivalsAvailable || showArrivals) &&
            (!departuresAvailable || showDepartures) &&
            (showArrivals || showDepartures)
          }
        />
      )}

      {(showArrivals || showDepartures) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {showArrivals && arrivalsAvailable && (
            <TransferColumn
              title="Arrivals"
              count={arrivals.length}
              rows={arrivals}
              direction="in"
              shirtByName={shirtByName}
              playerFinances={playerFinances}
            />
          )}
          {showDepartures && departuresAvailable && (
            <TransferColumn
              title="Departures"
              count={departures.length}
              rows={departures}
              direction="out"
              shirtByName={shirtByName}
              playerFinances={playerFinances}
            />
          )}
        </div>
      )}
    </section>
  );
}

function FinancesStrip({
  finances,
  arrivalsAvailable,
  departuresAvailable,
  showArrivals,
  showDepartures,
  onToggleArrivals,
  onToggleDepartures,
  onToggleBoth,
  bothActive,
}: {
  finances: Finances;
  arrivalsAvailable: boolean;
  departuresAvailable: boolean;
  showArrivals: boolean;
  showDepartures: boolean;
  onToggleArrivals: () => void;
  onToggleDepartures: () => void;
  onToggleBoth: () => void;
  bothActive: boolean;
}) {
  // finances.net = spent - received (positive = window cost us money).
  const profit = finances.net < 0;
  const netAbs = Math.abs(finances.net);
  const netClass = profit ? 'text-[color:var(--pos)]' : 'text-[color:var(--neg)]';
  const netPrefix = profit ? '+' : '−';
  const netClickable = arrivalsAvailable || departuresAvailable;
  return (
    <div className="grid grid-cols-3 gap-2">
      <ToggleTile
        label="Spent"
        value={formatMoney(finances.spent)}
        tone="loss"
        enabled={arrivalsAvailable}
        active={showArrivals}
        onClick={onToggleArrivals}
        hint="arrivals"
      />
      <ToggleTile
        label="Received"
        value={formatMoney(finances.received)}
        tone="win"
        enabled={departuresAvailable}
        active={showDepartures}
        onClick={onToggleDepartures}
        hint="departures"
      />
      <NetTile
        value={`${netPrefix}${formatMoney(netAbs)}`}
        valueClass={netClass}
        enabled={netClickable}
        active={bothActive}
        onClick={onToggleBoth}
      />
    </div>
  );
}

function NetTile({
  value,
  valueClass,
  enabled,
  active,
  onClick,
}: {
  value: string;
  valueClass: string;
  enabled: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const Tag = enabled ? 'button' : 'div';
  return (
    <Tag
      type={enabled ? 'button' : undefined}
      onClick={enabled ? onClick : undefined}
      aria-pressed={enabled ? active : undefined}
      aria-label={enabled ? (active ? 'Hide all transfers' : 'Show all transfers') : undefined}
      className={`block w-full ${enabled ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <KpiTile
        className={
          'text-center !p-2 transition-all touch-manipulation ' +
          (active ? 'ring-2 team-border ring-team-border' : '') +
          (enabled ? ' hover:border-[#2a2a3a]' : '')
        }
        style={active ? { boxShadow: 'inset 0 0 0 1px var(--team-border)' } : undefined}
      >
        <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] flex items-center justify-center gap-1">
          Net
          {enabled && (
            <span aria-hidden="true" className="text-[color:var(--ink-4)] text-[9px]">
              {active ? '▴' : '▾'}
            </span>
          )}
        </p>
        <p className={`text-lg font-bold tabular-nums mt-0.5 ${valueClass}`}>{value}</p>
      </KpiTile>
    </Tag>
  );
}

function ToggleTile({
  label,
  value,
  tone,
  enabled,
  active,
  onClick,
  hint,
}: {
  label: string;
  value: string;
  tone: 'win' | 'loss';
  enabled: boolean;
  active: boolean;
  onClick: () => void;
  hint: string;
}) {
  const valueClass = tone === 'win' ? 'text-[color:var(--pos)]' : 'text-[color:var(--neg)]';
  // When there's nothing to reveal (e.g. a free-transfer window), the tile
  // stays passive — we don't want a clickable affordance with no payload.
  const Tag = enabled ? 'button' : 'div';
  const activeRing =
    active && tone === 'loss'
      ? 'ring-2 ring-rose-500/40'
      : active && tone === 'win'
        ? 'ring-2 ring-emerald-500/40'
        : '';
  return (
    <Tag
      type={enabled ? 'button' : undefined}
      onClick={enabled ? onClick : undefined}
      aria-pressed={enabled ? active : undefined}
      aria-label={enabled ? `${active ? 'Hide' : 'Show'} ${hint}` : undefined}
      className={`block w-full ${enabled ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <KpiTile
        className={`text-center !p-2 transition-all touch-manipulation ${activeRing} ${enabled ? 'hover:border-[#2a2a3a]' : ''}`}
      >
        <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] flex items-center justify-center gap-1">
          {label}
          {enabled && (
            <span aria-hidden="true" className="text-[color:var(--ink-4)] text-[9px]">
              {active ? '▴' : '▾'}
            </span>
          )}
        </p>
        <p className={`text-lg font-bold tabular-nums mt-0.5 ${valueClass}`}>{value}</p>
      </KpiTile>
    </Tag>
  );
}

function TransferColumn({
  title,
  count,
  rows,
  direction,
  shirtByName,
  playerFinances,
}: {
  title: string;
  count: number;
  rows: Transfer[];
  direction: 'in' | 'out';
  shirtByName: Record<string, number>;
  playerFinances: Record<number, PlayerFinance>;
}) {
  const tint =
    direction === 'in'
      ? 'bg-emerald-500/[0.04] border-emerald-500/20'
      : 'bg-rose-500/[0.04] border-rose-500/20';
  const titleClass = direction === 'in' ? 'text-[color:var(--pos)]' : 'text-[color:var(--neg)]';
  const arrow = direction === 'in' ? '↓' : '↑';

  return (
    <div className={`rounded-xl border p-3 ${tint}`}>
      <p
        className={`text-[10px] uppercase tracking-widest font-semibold mb-2 flex items-center gap-1.5 ${titleClass}`}
      >
        <span aria-hidden="true">{arrow}</span>
        {title} ({count})
      </p>
      <ul className="space-y-1.5">
        {rows.map((t) => (
          <TransferRow
            key={t.id}
            transfer={t}
            shirt={shirtByName[t.name] ?? null}
            direction={direction}
            playerFinance={playerFinances[t.player_id]}
          />
        ))}
      </ul>
    </div>
  );
}

function TransferRow({
  transfer,
  shirt,
  direction,
  playerFinance,
}: {
  transfer: Transfer;
  shirt: number | null;
  direction: 'in' | 'out';
  playerFinance: PlayerFinance | undefined;
  key?: React.Key;
}) {
  const connector = direction === 'in' ? 'from' : '→';
  const profit = playerFinance && (playerFinance.spent > 0 || playerFinance.received > 0);
  const profitPositive = profit && playerFinance.net >= 0;

  return (
    <li className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-white/[0.03] transition-colors min-w-0">
      <ShirtNumber number={shirt} size="sm" tone={direction === 'in' ? 'team' : 'muted'} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs text-[color:var(--ink)] font-medium truncate">{transfer.name}</span>
          {transfer.position && (
            <span className="text-[9px] text-[color:var(--ink-3)] shrink-0">{transfer.position}</span>
          )}
        </div>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate mt-px">
          {transfer.transfer_type}
          {transfer.club ? ` ${connector} ${transfer.club}` : ''}
          {transfer.fee ? ` · ${transfer.fee}` : ''}
        </p>
      </div>

      {profit && (
        <span
          className={
            'text-[9px] font-bold shrink-0 px-1.5 py-0.5 rounded tabular-nums ' +
            (profitPositive
              ? 'text-[color:var(--pos)] bg-emerald-500/10'
              : 'text-[color:var(--neg)] bg-rose-500/10')
          }
          title={`Career P/L vs this club: spent ${formatMoney(playerFinance.spent)}, received ${formatMoney(playerFinance.received)}`}
        >
          {profitPositive ? '+' : '−'}
          {formatMoney(Math.abs(playerFinance.net))}
        </span>
      )}
    </li>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

function formatMoney(amount: number): string {
  if (!amount || amount <= 0) return '€0';
  if (amount >= 1_000_000)
    return `€${(amount / 1_000_000).toFixed(amount >= 10_000_000 ? 0 : 1)}M`;
  if (amount >= 1_000) return `€${Math.round(amount / 1_000)}K`;
  return `€${amount}`;
}
