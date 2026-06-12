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

  if (loading && !data) return null;
  if (!data) return null;

  const { arrivals = [], departures = [], finances, playerFinances = {} } = data;
  if (arrivals.length === 0 && departures.length === 0) return null;

  return (
    <section className="space-y-3">
      <LabelTiny>
        Transfer window · {arrivals.length} in · {departures.length} out
      </LabelTiny>

      {finances && <FinancesStrip finances={finances} />}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {arrivals.length > 0 && (
          <TransferColumn
            title="Arrivals"
            count={arrivals.length}
            rows={arrivals}
            direction="in"
            shirtByName={shirtByName}
            playerFinances={playerFinances}
          />
        )}
        {departures.length > 0 && (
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
    </section>
  );
}

function FinancesStrip({ finances }: { finances: Finances }) {
  // finances.net = spent - received (positive = window cost us money).
  const profit = finances.net < 0;
  const netAbs = Math.abs(finances.net);
  const netClass = profit ? 'text-emerald-400' : 'text-rose-400';
  const netPrefix = profit ? '+' : '−';
  return (
    <div className="grid grid-cols-3 gap-2">
      <SummaryTile label="Spent" value={formatMoney(finances.spent)} tone="loss" />
      <SummaryTile
        label="Received"
        value={formatMoney(finances.received)}
        tone="win"
      />
      <KpiTile className="text-center !p-2">
        <p className="text-[9px] uppercase tracking-widest text-gray-500">Net</p>
        <p className={`text-lg font-bold tabular-nums mt-0.5 ${netClass}`}>
          {netPrefix}
          {formatMoney(netAbs)}
        </p>
      </KpiTile>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'win' | 'loss';
}) {
  const valueClass = tone === 'win' ? 'text-emerald-400' : 'text-rose-400';
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] uppercase tracking-widest text-gray-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums mt-0.5 ${valueClass}`}>{value}</p>
    </KpiTile>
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
  const titleClass = direction === 'in' ? 'text-emerald-400' : 'text-rose-400';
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
          <span className="text-xs text-white font-medium truncate">{transfer.name}</span>
          {transfer.position && (
            <span className="text-[9px] text-gray-500 shrink-0">{transfer.position}</span>
          )}
        </div>
        <p className="text-[10px] text-gray-500 truncate mt-px">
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
              ? 'text-emerald-400 bg-emerald-500/10'
              : 'text-rose-400 bg-rose-500/10')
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
