import * as React from 'react';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { useFetch } from '../hooks/useFetch';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   TransfersSection — arrivals / departures for the active season, in the
   Broadcast layout: a finances tri-tile (Spent / Received / Net) that toggles
   the Arrivals & Departures columns. Per-player career P/L pill on each row.
   Same /api/seasons/:id/transfers fetch + props.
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

type Finances = { spent: number; received: number; net: number };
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
  const { data, loading } = useFetch<TransfersResponse>(url, { persistKey: url ?? undefined });

  const [showArrivals, setShowArrivals] = React.useState(false);
  const [showDepartures, setShowDepartures] = React.useState(false);

  if (loading && !data) return null;
  if (!data) return null;

  const { arrivals = [], departures = [], finances, playerFinances = {} } = data;
  if (arrivals.length === 0 && departures.length === 0) return null;

  const arrivalsAvailable = arrivals.length > 0;
  const departuresAvailable = departures.length > 0;
  const bothActive =
    (!arrivalsAvailable || showArrivals) && (!departuresAvailable || showDepartures) && (showArrivals || showDepartures);
  const toggleBoth = () => {
    const anyOpen = showArrivals || showDepartures;
    setShowArrivals(anyOpen ? false : arrivalsAvailable);
    setShowDepartures(anyOpen ? false : departuresAvailable);
  };

  const netProfit = finances ? finances.net > 0 : false;
  const netZero = finances ? finances.net === 0 : false;

  return (
    <section className="bcast" style={{ padding: 0, gap: 12 }}>
      <div className="lab">Transfer window<span className="r">{arrivals.length} in · {departures.length} out</span></div>

      {finances && (
        <div className="fin">
          <FinTile label="Spent" value={formatMoney(finances.spent)} tone="neg" enabled={arrivalsAvailable} active={showArrivals} onClick={() => setShowArrivals((v) => !v)} />
          <FinTile label="Received" value={formatMoney(finances.received)} tone="pos" enabled={departuresAvailable} active={showDepartures} onClick={() => setShowDepartures((v) => !v)} />
          <FinTile label="Net" value={netZero ? '€0' : `${netProfit ? '+' : '−'}${formatMoney(Math.abs(finances.net))}`} tone={netZero ? undefined : netProfit ? 'pos' : 'neg'} enabled={arrivalsAvailable || departuresAvailable} active={bothActive} onClick={toggleBoth} />
        </div>
      )}

      {(showArrivals || showDepartures) && (
        <div className="tx-cols">
          {showArrivals && arrivalsAvailable && (
            <TransferColumn title="Arrivals" rows={arrivals} direction="in" shirtByName={shirtByName} playerFinances={playerFinances} />
          )}
          {showDepartures && departuresAvailable && (
            <TransferColumn title="Departures" rows={departures} direction="out" shirtByName={shirtByName} playerFinances={playerFinances} />
          )}
        </div>
      )}
    </section>
  );
}

function FinTile({
  label,
  value,
  tone,
  enabled,
  active,
  onClick,
}: {
  label: string;
  value: string;
  tone?: 'pos' | 'neg';
  enabled: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const Tag: any = enabled ? 'button' : 'div';
  return (
    <Tag type={enabled ? 'button' : undefined} className={'fintile' + (active ? ' on' : '')} onClick={enabled ? onClick : undefined} aria-pressed={enabled ? active : undefined} style={enabled ? undefined : { cursor: 'default' }}>
      <div className="fl">{label}{enabled && <span style={{ color: 'var(--ink-4)' }}>{active ? '▴' : '▾'}</span>}</div>
      <div className={`fv${tone ? ` ${tone}` : ''}`}>{value}</div>
    </Tag>
  );
}

function TransferColumn({
  title,
  rows,
  direction,
  shirtByName,
  playerFinances,
}: {
  title: string;
  rows: Transfer[];
  direction: 'in' | 'out';
  shirtByName: Record<string, number>;
  playerFinances: Record<number, PlayerFinance>;
}) {
  const connector = direction === 'in' ? 'from' : '→';
  return (
    <div className="panel">
      <div className="ph"><span className="pt" style={{ color: direction === 'in' ? 'var(--pos)' : 'var(--neg)' }}>{direction === 'in' ? '↓' : '↑'} {title}<span className="ct">{rows.length}</span></span></div>
      {rows.map((t) => {
        const finance = playerFinances[t.player_id];
        const hasPL = finance && (finance.spent > 0 || finance.received > 0);
        const plPositive = hasPL && finance.net >= 0;
        return (
          <div className="rrow" key={t.id}>
            <ShirtNumber number={shirtByName[t.name] ?? null} size="sm" tone={direction === 'in' ? 'team' : 'muted'} />
            <div className="rmain">
              <div className="a">{t.name}{t.position ? <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> · {t.position}</span> : null}</div>
              <div className="b">{t.transfer_type}{t.club ? ` ${connector} ${t.club}` : ''}{t.fee ? ` · ${t.fee}` : ''}</div>
            </div>
            {hasPL && (
              <span className={`score-pill ${plPositive ? 'w' : 'l'}`} title={`Career P/L vs this club: spent ${formatMoney(finance.spent)}, received ${formatMoney(finance.received)}`}>
                {plPositive ? '+' : '−'}{formatMoney(Math.abs(finance.net))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatMoney(amount: number): string {
  const abs = Math.abs(amount);
  if (!abs) return '€0';
  if (abs >= 1_000_000) return `€${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `€${Math.round(abs / 1_000)}K`;
  return `€${abs}`;
}
