import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   TransfersSection — arrivals / departures for the active season.

   Sources from /api/seasons/:id/transfers which already returns
   arrivals[], departures[], and aggregate finances. Rendered as a
   collapsible block above the SquadList so the user gets the squad
   movement context in the same place as the squad itself.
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

type TransfersResponse = {
  arrivals: Transfer[];
  departures: Transfer[];
  finances: Finances | null;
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

  const [open, setOpen] = React.useState(false);

  if (loading && !data) return null;
  if (!data) return null;

  const { arrivals = [], departures = [], finances } = data;
  if (arrivals.length === 0 && departures.length === 0) return null;

  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2 mb-2 w-full text-left group select-none"
      >
        <LabelTiny className="group-hover:text-gray-300 transition-colors">
          Transfers
        </LabelTiny>
        <span className="text-[10px] text-gray-500 ml-1">
          {arrivals.length} in · {departures.length} out
        </span>
        <span
          aria-hidden="true"
          className={
            'ml-auto text-gray-500 text-[10px] transition-transform duration-150 ' +
            (open ? 'rotate-180' : '')
          }
        >
          ▾
        </span>
      </button>

      {open && (
        <div className="space-y-3">
          {finances && <FinancesStrip finances={finances} />}
          {arrivals.length > 0 && (
            <TransfersList
              title="Arrivals"
              rows={arrivals}
              shirtByName={shirtByName}
              direction="in"
            />
          )}
          {departures.length > 0 && (
            <TransfersList
              title="Departures"
              rows={departures}
              shirtByName={shirtByName}
              direction="out"
            />
          )}
        </div>
      )}
    </section>
  );
}

function FinancesStrip({ finances }: { finances: Finances }) {
  const netClass = finances.net > 0 ? 'text-rose-400' : 'text-emerald-400';
  const netPrefix = finances.net > 0 ? '−' : '+';
  // "net" in the API is `spent - received`. Positive = we spent more than
  // we earned → loss. Negative = profit.
  const netAbs = Math.abs(finances.net);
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

function TransfersList({
  title,
  rows,
  shirtByName,
  direction,
}: {
  title: string;
  rows: Transfer[];
  shirtByName: Record<string, number>;
  direction: 'in' | 'out';
}) {
  return (
    <div>
      <LabelTiny className="mb-1.5">
        {title} · {rows.length}
      </LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {rows.map((t) => (
            <TransferRow
              key={t.id}
              transfer={t}
              shirt={shirtByName[t.name] ?? null}
              direction={direction}
            />
          ))}
        </ul>
      </KpiTile>
    </div>
  );
}

function TransferRow({
  transfer,
  shirt,
  direction,
}: {
  transfer: Transfer;
  shirt: number | null;
  direction: 'in' | 'out';
  key?: React.Key;
}) {
  const typeTone = transferTypeTone(transfer.transfer_type);
  return (
    <li className="grid grid-cols-[auto_1fr_auto] gap-3 px-3 py-2.5 items-center">
      <ShirtNumber number={shirt} size="sm" tone={direction === 'in' ? 'team' : 'muted'} />

      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-sm text-white truncate font-medium">{transfer.name}</p>
          {transfer.position && (
            <span className="text-[10px] text-gray-500 shrink-0">
              {transfer.position}
            </span>
          )}
        </div>
        <p className="text-[10px] text-gray-500 truncate mt-0.5">
          <span
            className={
              'inline-block px-1.5 py-px rounded mr-1.5 text-[9px] uppercase tracking-wider font-semibold border ' +
              typeTone
            }
          >
            {transfer.transfer_type}
          </span>
          {transfer.club &&
            (direction === 'in'
              ? `from ${transfer.club}`
              : `to ${transfer.club}`)}
        </p>
      </div>

      <span
        className={
          'text-right text-sm font-bold tabular-nums shrink-0 ' +
          feeTone(transfer.fee, direction)
        }
      >
        {transfer.fee || '—'}
      </span>
    </li>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

function transferTypeTone(type: string): string {
  switch (type) {
    case 'Bought':
      return 'bg-team-soft text-gray-200 border-team-border';
    case 'Free':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'Loan':
    case 'Returned':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'Sold':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'Released':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
    case 'Loan Out':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'Retired':
      return 'bg-gray-500/10 text-gray-300 border-gray-500/30';
    default:
      return 'bg-gray-500/10 text-gray-300 border-gray-500/30';
  }
}

function feeTone(fee: string | null, direction: 'in' | 'out'): string {
  if (!fee) return 'text-gray-500';
  if (/free/i.test(fee)) return 'text-emerald-400';
  return direction === 'in' ? 'text-rose-300' : 'text-emerald-300';
}

function formatMoney(amount: number): string {
  if (!amount || amount <= 0) return '€0';
  if (amount >= 1_000_000)
    return `€${(amount / 1_000_000).toFixed(amount >= 10_000_000 ? 0 : 1)}M`;
  if (amount >= 1_000) return `€${Math.round(amount / 1_000)}K`;
  return `€${amount}`;
}
