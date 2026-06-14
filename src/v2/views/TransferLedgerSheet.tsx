import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';

/* ──────────────────────────────────────────────────────────────────────────
   TransferLedgerSheet — opens when the user taps Spent / Received / Net
   on the Career Summary's Transfer ledger 3-tile. Shows the actual
   players + fees that compose the total, optionally split into the two
   directions (used for the Net view).

   The data already arrives on /api/saves/:id/career-records so the
   sheet is purely presentational — no fetch of its own.
   ────────────────────────────────────────────────────────────────────── */

export type TransferLedgerItem = {
  player_id: number | null;
  player_name: string;
  fee: number;
  fee_str: string | null;
  club: string | null;
  transfer_type: string | null;
  season_id: number | null;
  season_name: string | null;
};

export type TransferLedgerView = 'incoming' | 'outgoing' | 'all';

export type TransferLedgerSheetProps = {
  open: boolean;
  view: TransferLedgerView;
  spent: number;
  received: number;
  net: number;
  incoming: TransferLedgerItem[];
  outgoing: TransferLedgerItem[];
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
  onSelectSeason?: (seasonId: number) => void;
};

const TITLES: Record<TransferLedgerView, { title: string; description: string }> = {
  incoming: { title: 'Spent', description: 'Money paid out for incoming signings' },
  outgoing: { title: 'Received', description: 'Money brought in by outgoing transfers' },
  all: { title: 'Net spend', description: 'Every paid transfer · incoming and outgoing' },
};

export function TransferLedgerSheet({
  open,
  view,
  spent,
  received,
  net,
  incoming,
  outgoing,
  onClose,
  onSelectPlayer,
  onSelectSeason,
}: TransferLedgerSheetProps) {
  const labels = TITLES[view];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={480}
      ariaLabel={labels.title}
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{labels.title}</SheetTitle>
            <SheetDescription>{labels.description}</SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {/* Always show the 3-tile header so the user keeps the totals
            in context when drilling into one direction. */}
        <div className="grid grid-cols-3 gap-2">
          <SummaryTile label="Spent" value={formatMoney(spent)} tone="loss" />
          <SummaryTile label="Received" value={formatMoney(received)} tone="team" />
          <SummaryTile
            label="Net"
            value={`${net >= 0 ? '+' : '−'}${formatMoney(Math.abs(net))}`}
            tone={net >= 0 ? 'team' : 'loss'}
          />
        </div>

        {view === 'incoming' && (
          <TxList
            label="Incoming"
            items={incoming}
            tone="loss"
            onSelectPlayer={onSelectPlayer}
            onSelectSeason={onSelectSeason}
          />
        )}
        {view === 'outgoing' && (
          <TxList
            label="Outgoing"
            items={outgoing}
            tone="team"
            onSelectPlayer={onSelectPlayer}
            onSelectSeason={onSelectSeason}
          />
        )}
        {view === 'all' && (
          <>
            <TxList
              label="Incoming"
              items={incoming}
              tone="loss"
              onSelectPlayer={onSelectPlayer}
              onSelectSeason={onSelectSeason}
            />
            <TxList
              label="Outgoing"
              items={outgoing}
              tone="team"
              onSelectPlayer={onSelectPlayer}
              onSelectSeason={onSelectSeason}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone: 'team' | 'loss';
}) {
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-base font-bold tabular-nums mt-0.5 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

function TxList({
  label,
  items,
  tone,
  onSelectPlayer,
  onSelectSeason,
}: {
  label: string;
  items: TransferLedgerItem[];
  tone: 'team' | 'loss';
  onSelectPlayer?: (name: string) => void;
  onSelectSeason?: (seasonId: number) => void;
}) {
  const total = items.reduce((acc, it) => acc + it.fee, 0);
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest font-semibold">
          {label}
        </p>
        <p
          className={
            'text-[11px] font-bold tabular-nums ' +
            (tone === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
          }
        >
          {items.length} {items.length === 1 ? 'deal' : 'deals'} ·{' '}
          {formatMoney(total)}
        </p>
      </div>
      {items.length === 0 ? (
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
            No paid {label.toLowerCase()} transfers yet.
          </p>
        </KpiTile>
      ) : (
        <KpiTile noPadding className="overflow-hidden">
          <ul className="divide-y divide-[#1f2030]">
            {items.map((item, i) => (
              <TxRow
                key={`${item.player_id ?? 'np'}-${i}`}
                item={item}
                tone={tone}
                onSelectPlayer={onSelectPlayer}
                onSelectSeason={onSelectSeason}
              />
            ))}
          </ul>
        </KpiTile>
      )}
    </section>
  );
}

function TxRow({
  item,
  tone,
  onSelectPlayer,
  onSelectSeason,
}: {
  item: TransferLedgerItem;
  tone: 'team' | 'loss';
  onSelectPlayer?: (name: string) => void;
  onSelectSeason?: (seasonId: number) => void;
  key?: React.Key;
}) {
  const inner = (
    <>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
          {item.player_name}
        </p>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate">
          {item.club && <span>{item.club}</span>}
          {item.club && item.season_name && ' · '}
          {item.season_name}
          {item.transfer_type && (
            <span className="text-[color:var(--ink-4)]"> · {item.transfer_type}</span>
          )}
        </p>
      </div>
      <span
        className={
          'shrink-0 ml-3 text-sm font-bold tabular-nums ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--neg)]')
        }
      >
        {item.fee_str ?? formatMoney(item.fee)}
      </span>
    </>
  );
  // Player jump > season jump as a fallback. Both opaque to the user
  // who only sees a single tappable row.
  const handleTap = onSelectPlayer
    ? () => onSelectPlayer(item.player_name)
    : item.season_id != null && onSelectSeason
      ? () => onSelectSeason(item.season_id!)
      : undefined;
  if (handleTap) {
    return (
      <li>
        <button
          type="button"
          onClick={handleTap}
          className="w-full flex items-center px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
        >
          {inner}
        </button>
      </li>
    );
  }
  return <li className="flex items-center px-3 py-2.5">{inner}</li>;
}

function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}€${(abs / 1_000).toFixed(0)}K`;
  return `${sign}€${abs}`;
}
