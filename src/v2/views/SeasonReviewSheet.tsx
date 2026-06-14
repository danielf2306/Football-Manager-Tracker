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

/* ──────────────────────────────────────────────────────────────────────────
   SeasonReviewSheet — V9's "Season Review" recap.

   Opens from the season picker ⋯ menu inside SeasonManagerSheet, and
   summarises a single season:
     • W/D/L · goals · clean sheets · possession · xG · win rate
     • Top scorer / assister / rated player (each opens PlayerProfileSheet)
     • Per-competition leaders (top scorer / assister / rated per comp)
     • Trophies + competitions roll-up
     • Side-by-side delta vs the previous season for the same team

   /api/seasons/:id/summary is the server endpoint and already returns
   everything this sheet needs — V9 used the same handler.
   ────────────────────────────────────────────────────────────────────── */

type SeasonAggregate = {
  totalMatches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  avgPossession: number;
  avgXg: number;
  winRate: number;
  topScorer: { name: string; goals: number } | null;
  topAssister: { name: string; assists: number } | null;
  topRated: { name: string; avgRating: number } | null;
};

type SummaryResponse = {
  current?: SeasonAggregate;
  previous?: {
    season: { id: number; name: string };
    data: SeasonAggregate;
  };
  trophies?: Array<{
    id: number;
    competition: string;
    result: string;
    details: string | null;
  }>;
  competitions?: Array<{ id: number; competition: string }>;
  competitionLeaders?: Record<
    string,
    {
      matches: number;
      topScorer: { name: string; goals: number } | null;
      topAssister: { name: string; assists: number } | null;
      topRated: { name: string; avgRating: number } | null;
    }
  >;
};

export type SeasonReviewSheetProps = {
  open: boolean;
  seasonId: number | null;
  seasonName: string | null;
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
};

export function SeasonReviewSheet({
  open,
  seasonId,
  seasonName,
  onClose,
  onSelectPlayer,
}: SeasonReviewSheetProps) {
  const url = open && seasonId != null ? `/api/seasons/${seasonId}/summary` : null;
  const { data, loading } = useFetch<SummaryResponse>(url, {
    persistKey: url ?? undefined,
  });

  const current = data?.current ?? null;
  const previous = data?.previous ?? null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Season review"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Season review</SheetTitle>
            <SheetDescription>
              {seasonName ?? 'Recap'}
              {previous?.season && ` · vs ${previous.season.name}`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {loading && !data ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            Crunching the season…
          </p>
        ) : !current ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No matches recorded for this season yet.
          </p>
        ) : (
          <>
            <Trophies trophies={data?.trophies ?? []} />
            <Awards current={current} onSelectPlayer={onSelectPlayer} />
            <Overview current={current} />
            <Comparison current={current} previous={previous} />
            <CompetitionLeaders
              leaders={data?.competitionLeaders ?? null}
              onSelectPlayer={onSelectPlayer}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ─── Trophies strip ──────────────────────────────────────────────────── */

const TROPHY_RESULT_LABEL: Record<string, string> = {
  winner: 'Winner',
  'position-1': 'Champions',
  'position-2': 'Runner-up',
  'position-3': '3rd place',
  'runner-up': 'Runner-up',
  qualified: 'Qualified',
  'not-qualified': 'Not qualified',
};

function Trophies({
  trophies,
}: {
  trophies: Array<{
    id: number;
    competition: string;
    result: string;
    details: string | null;
  }>;
}) {
  if (trophies.length === 0) return null;
  return (
    <section>
      <LabelTiny className="mb-2">Trophies &amp; results</LabelTiny>
      <div className="flex flex-wrap gap-2">
        {trophies.map((t) => {
          const isWinner = t.result === 'winner' || t.result === 'position-1';
          const isRunnerUp =
            t.result === 'runner-up' || t.result === 'position-2';
          const icon = isWinner ? '🏆' : isRunnerUp ? '🥈' : '🏅';
          const label =
            TROPHY_RESULT_LABEL[t.result] ?? t.result.replace(/-/g, ' ');
          return (
            <div
              key={t.id}
              className={
                'flex items-center gap-2 px-3 py-2 rounded-lg border ' +
                (isWinner
                  ? 'bg-amber-500/10 border-amber-500/30'
                  : isRunnerUp
                    ? 'bg-slate-300/10 border-slate-300/30'
                    : 'bg-[#0a0a15] border-[#1f2030]')
              }
            >
              <span className="text-base">{icon}</span>
              <div className="leading-tight">
                <p
                  className={
                    'text-xs font-bold ' +
                    (isWinner
                      ? 'text-amber-300'
                      : isRunnerUp
                        ? 'text-slate-200'
                        : 'text-[color:var(--ink)]')
                  }
                >
                  {t.competition}
                </p>
                <p className="text-[10px] text-[color:var(--ink-2)]">
                  {label}
                  {t.details ? ` · ${t.details}` : ''}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ─── Season awards ───────────────────────────────────────────────────── */

function Awards({
  current,
  onSelectPlayer,
}: {
  current: SeasonAggregate;
  onSelectPlayer?: (name: string) => void;
}) {
  if (!current.topScorer && !current.topAssister && !current.topRated) return null;
  return (
    <section>
      <LabelTiny className="mb-2">Season awards</LabelTiny>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {current.topScorer && (
          <AwardTile
            role="Top scorer"
            name={current.topScorer.name}
            value={current.topScorer.goals}
            unit="goals"
            tint="amber"
            onClick={
              onSelectPlayer ? () => onSelectPlayer(current.topScorer!.name) : undefined
            }
          />
        )}
        {current.topAssister && (
          <AwardTile
            role="Top assister"
            name={current.topAssister.name}
            value={current.topAssister.assists}
            unit="assists"
            tint="blue"
            onClick={
              onSelectPlayer
                ? () => onSelectPlayer(current.topAssister!.name)
                : undefined
            }
          />
        )}
        {current.topRated && (
          <AwardTile
            role="Top rated"
            name={current.topRated.name}
            value={current.topRated.avgRating.toFixed(2)}
            unit="avg"
            tint="purple"
            onClick={
              onSelectPlayer
                ? () => onSelectPlayer(current.topRated!.name)
                : undefined
            }
          />
        )}
      </div>
    </section>
  );
}

function AwardTile({
  role,
  name,
  value,
  unit,
  tint,
  onClick,
}: {
  role: string;
  name: string;
  value: React.ReactNode;
  unit: string;
  tint: 'amber' | 'blue' | 'purple';
  onClick?: () => void;
}) {
  const tintCls =
    tint === 'amber'
      ? 'text-amber-300'
      : tint === 'blue'
        ? 'text-[color:var(--sky)]'
        : 'text-purple-300';
  const inner = (
    <>
      <p className={'text-[9px] uppercase tracking-widest font-bold ' + tintCls}>
        {role}
      </p>
      <p className="text-sm text-[color:var(--ink)] font-bold truncate mt-1">{name}</p>
      <p className={'text-lg font-extrabold tabular-nums mt-0.5 ' + tintCls}>
        {value}
        <span className="text-[10px] text-[color:var(--ink-3)] font-normal ml-1">{unit}</span>
      </p>
    </>
  );
  return (
    <KpiTile
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
      className={
        'text-center ' +
        (onClick ? 'cursor-pointer hover:border-[#2a2a3a] transition-colors' : '')
      }
    >
      {inner}
    </KpiTile>
  );
}

/* ─── Season overview tiles ───────────────────────────────────────────── */

function Overview({ current }: { current: SeasonAggregate }) {
  return (
    <section>
      <LabelTiny className="mb-2">Season overview</LabelTiny>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Tile label="Matches" value={current.totalMatches} />
        <Tile label="Wins" value={current.wins} tone="team" />
        <Tile label="Draws" value={current.draws} />
        <Tile label="Losses" value={current.losses} tone="loss" />
        <Tile label="Goals for" value={current.goalsFor} />
        <Tile label="Goals against" value={current.goalsAgainst} tone="loss" />
        <Tile label="Clean sheets" value={current.cleanSheets} tone="team" />
        <Tile label="Win rate" value={`${current.winRate.toFixed(1)}%`} tone="team" />
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
}) {
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-base font-bold tabular-nums mt-0.5 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-[color:var(--neg)]'
              : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

/* ─── vs previous season ──────────────────────────────────────────────── */

function Comparison({
  current,
  previous,
}: {
  current: SeasonAggregate;
  previous: { season: { id: number; name: string }; data: SeasonAggregate } | null;
}) {
  if (!previous) {
    return (
      <section>
        <LabelTiny className="mb-2">vs previous season</LabelTiny>
        <KpiTile className="text-center">
          <p className="text-xs text-[color:var(--ink-3)]">
            No earlier season recorded for this team.
          </p>
        </KpiTile>
      </section>
    );
  }
  const prev = previous.data;
  const rows: Array<{
    label: string;
    curr: string;
    prev: string;
    delta: number;
    /** Lower is better (goals/match conceded) — invert the sign for tinting. */
    invert?: boolean;
    suffix?: string;
  }> = [
    {
      label: 'Win rate',
      curr: `${current.winRate.toFixed(1)}%`,
      prev: `${prev.winRate.toFixed(1)}%`,
      delta: current.winRate - prev.winRate,
    },
    {
      label: 'Goals / match',
      curr: gpm(current),
      prev: gpm(prev),
      delta: numGpm(current) - numGpm(prev),
    },
    {
      label: 'Conceded / match',
      curr: cpm(current),
      prev: cpm(prev),
      delta: numCpm(current) - numCpm(prev),
      invert: true,
    },
    {
      label: 'Avg possession',
      curr: `${current.avgPossession.toFixed(1)}%`,
      prev: `${prev.avgPossession.toFixed(1)}%`,
      delta: current.avgPossession - prev.avgPossession,
    },
    {
      label: 'Avg xG',
      curr: current.avgXg.toFixed(2),
      prev: prev.avgXg.toFixed(2),
      delta: current.avgXg - prev.avgXg,
    },
    {
      label: 'Clean sheets',
      curr: String(current.cleanSheets),
      prev: String(prev.cleanSheets),
      delta: current.cleanSheets - prev.cleanSheets,
    },
  ];

  return (
    <section>
      <LabelTiny className="mb-2">vs {previous.season.name}</LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {rows.map((r) => {
            const trend = r.delta === 0 ? 'flat' : r.delta > 0 ? 'up' : 'down';
            const positive = r.invert ? r.delta < 0 : r.delta > 0;
            const negative = r.invert ? r.delta > 0 : r.delta < 0;
            return (
              <li
                key={r.label}
                className="flex items-baseline justify-between gap-3 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest">
                    {r.label}
                  </p>
                  <p className="text-sm font-bold text-[color:var(--ink)] tabular-nums mt-0.5">
                    {r.curr}
                  </p>
                  <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
                    prev: {r.prev}
                  </p>
                </div>
                <span
                  className={
                    'text-xs font-bold tabular-nums shrink-0 ' +
                    (positive
                      ? 'team-text'
                      : negative
                        ? 'text-[color:var(--neg)]'
                        : 'text-[color:var(--ink-3)]')
                  }
                >
                  {trend === 'up' ? '▲' : trend === 'down' ? '▼' : '—'}{' '}
                  {Math.abs(r.delta).toFixed(r.delta % 1 === 0 ? 0 : 2)}
                </span>
              </li>
            );
          })}
        </ul>
      </KpiTile>
    </section>
  );
}

function gpm(s: SeasonAggregate): string {
  return numGpm(s).toFixed(2);
}
function cpm(s: SeasonAggregate): string {
  return numCpm(s).toFixed(2);
}
function numGpm(s: SeasonAggregate): number {
  return s.totalMatches > 0 ? s.goalsFor / s.totalMatches : 0;
}
function numCpm(s: SeasonAggregate): number {
  return s.totalMatches > 0 ? s.goalsAgainst / s.totalMatches : 0;
}

/* ─── Per-competition leaders ─────────────────────────────────────────── */

function CompetitionLeaders({
  leaders,
  onSelectPlayer,
}: {
  leaders: SummaryResponse['competitionLeaders'] | null | undefined;
  onSelectPlayer?: (name: string) => void;
}) {
  if (!leaders) return null;
  const entries = Object.entries(leaders);
  if (entries.length === 0) return null;
  return (
    <section>
      <LabelTiny className="mb-2">Competition leaders</LabelTiny>
      <div className="space-y-2">
        {entries.map(([comp, cl]) => (
          <KpiTile key={comp}>
            <div className="flex items-baseline justify-between mb-2">
              <p className="text-sm font-bold text-[color:var(--ink)] truncate">{comp}</p>
              <p className="text-[10px] text-[color:var(--ink-3)]">{cl.matches} matches</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <LeaderCell
                label="Top scorer"
                tint="text-amber-300"
                name={cl.topScorer?.name}
                value={cl.topScorer ? `${cl.topScorer.goals} G` : '—'}
                onClick={
                  cl.topScorer && onSelectPlayer
                    ? () => onSelectPlayer(cl.topScorer!.name)
                    : undefined
                }
              />
              <LeaderCell
                label="Top assister"
                tint="text-[color:var(--sky)]"
                name={cl.topAssister?.name}
                value={cl.topAssister ? `${cl.topAssister.assists} A` : '—'}
                onClick={
                  cl.topAssister && onSelectPlayer
                    ? () => onSelectPlayer(cl.topAssister!.name)
                    : undefined
                }
              />
              <LeaderCell
                label="Top rated"
                tint="text-purple-300"
                name={cl.topRated?.name}
                value={cl.topRated ? cl.topRated.avgRating.toFixed(2) : '—'}
                onClick={
                  cl.topRated && onSelectPlayer
                    ? () => onSelectPlayer(cl.topRated!.name)
                    : undefined
                }
              />
            </div>
          </KpiTile>
        ))}
      </div>
    </section>
  );
}

function LeaderCell({
  label,
  tint,
  name,
  value,
  onClick,
}: {
  label: string;
  tint: string;
  name: string | undefined;
  value: React.ReactNode;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <p className={'text-[9px] uppercase tracking-widest font-bold ' + tint}>
        {label}
      </p>
      <p className="text-xs text-[color:var(--ink)] font-bold truncate mt-0.5">
        {name ?? '—'}
      </p>
      <p className={'text-[10px] font-bold tabular-nums mt-0.5 ' + tint}>
        {value}
      </p>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="text-center bg-[#0a0a15] border border-[#1f2030] rounded-lg p-2 hover:border-[#2a2a3a] transition-colors"
      >
        {inner}
      </button>
    );
  }
  return (
    <div className="text-center bg-[#0a0a15] border border-[#1f2030] rounded-lg p-2">
      {inner}
    </div>
  );
}
