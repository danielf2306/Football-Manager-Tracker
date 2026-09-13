import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   TransferLedgerSheet — the players + fees behind Spent / Received / Net, in
   the Broadcast layout: a finances tri-tile over the Incoming / Outgoing
   lists. Purely presentational — data arrives on /api/saves/:id/career-records.
   Same props.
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
  incoming: { title: 'Spent', description: 'Incoming signings' },
  outgoing: { title: 'Received', description: 'Outgoing transfers' },
  all: { title: 'Net spend', description: 'Incoming & outgoing' },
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
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">{labels.title}</SheetTitle>
              <SheetDescription className="bc-desc">{labels.description}</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        <div className="fin">
          <div className="fintile"><div className="fl">Spent</div><div className="fv neg">{formatMoney(spent)}</div></div>
          <div className="fintile"><div className="fl">Received</div><div className="fv pos">{formatMoney(received)}</div></div>
          <div className="fintile"><div className="fl">Net</div><div className={'fv ' + (net >= 0 ? 'pos' : 'neg')}>{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net))}</div></div>
        </div>

        {(view === 'incoming' || view === 'all') && (
          <TxList label="Incoming" items={incoming} tone="neg" onSelectPlayer={onSelectPlayer} onSelectSeason={onSelectSeason} />
        )}
        {(view === 'outgoing' || view === 'all') && (
          <TxList label="Outgoing" items={outgoing} tone="pos" onSelectPlayer={onSelectPlayer} onSelectSeason={onSelectSeason} />
        )}
      </div>
    </Sheet>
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
  tone: 'pos' | 'neg';
  onSelectPlayer?: (name: string) => void;
  onSelectSeason?: (seasonId: number) => void;
}) {
  const total = items.reduce((acc, it) => acc + it.fee, 0);
  return (
    <div className="grp">
      <div className="lab">{label}<span className="r">{items.length} {items.length === 1 ? 'deal' : 'deals'} · {formatMoney(total)}</span></div>
      {items.length === 0 ? (
        <div className="panel"><div className="hint" style={{ padding: 14, textAlign: 'center' }}>No paid {label.toLowerCase()} transfers yet.</div></div>
      ) : (
        <div className="panel">
          {items.map((item, i) => {
            const tap = onSelectPlayer
              ? () => onSelectPlayer(item.player_name)
              : item.season_id != null && onSelectSeason
                ? () => onSelectSeason(item.season_id!)
                : undefined;
            const Tag: any = tap ? 'button' : 'div';
            return (
              <Tag key={`${item.player_id ?? 'np'}-${i}`} type={tap ? 'button' : undefined} className="drow" onClick={tap}>
                <div style={{ minWidth: 0 }}>
                  <div className="dn">{playerDisplayName(item.player_name)}</div>
                  <div className="ds">
                    {[item.club, item.season_name, item.transfer_type].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <span className={`dv ${tone}`}>{item.fee_str ?? formatMoney(item.fee)}</span>
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}

function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}€${(abs / 1_000).toFixed(0)}K`;
  return `${sign}€${abs}`;
}
