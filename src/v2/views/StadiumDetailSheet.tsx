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
   StadiumDetailSheet — opens when the user taps a row in the Career
   Summary's Stadium records (featured home card or any row in the list).
   Mirrors V9's stadium card: FM aggregate, real-world aggregate (when
   seeded), combined, plus the full match list. Each match row drills
   into the existing MatchDetailSheet via the onSelectMatch handler.
   ────────────────────────────────────────────────────────────────────── */

type Aggregate = {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets?: number;
  winRate: number;
};

type StadiumMatch = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: 'home' | 'away' | 'neutral';
  season_id: number;
  season_name: string | null;
};

type Response = {
  stadium: {
    id: number;
    name: string;
    city: string | null;
    country: string | null;
    capacity: number | null;
    team_name: string | null;
  };
  fm: { all: Aggregate; home: Aggregate; away: Aggregate; neutral: Aggregate };
  realWorld: Aggregate & { notes?: string };
  combined: Aggregate;
  matches: StadiumMatch[];
};

export type StadiumDetailSheetProps = {
  open: boolean;
  stadiumName: string | null;
  /** Optional — used to scope the request to the active team when set. */
  teamName?: string | null;
  onClose: () => void;
  onSelectMatch?: (id: number) => void;
};

export function StadiumDetailSheet({
  open,
  stadiumName,
  teamName,
  onClose,
  onSelectMatch,
}: StadiumDetailSheetProps) {
  const url =
    open && stadiumName
      ? `/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/details${teamName ? `?team=${encodeURIComponent(teamName)}` : ''}`
      : null;
  const { data, loading } = useFetch<Response>(url, {
    persistKey: url ?? undefined,
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={480}
      ariaLabel="Stadium details"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{stadiumName ?? 'Stadium'}</SheetTitle>
            <SheetDescription>
              {data?.stadium.city
                ? `${data.stadium.city}${data.stadium.country ? `, ${data.stadium.country}` : ''}`
                : `${data?.matches.length ?? 0} matches recorded`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {loading && !data ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
        ) : !data ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            Couldn't load this stadium's records.
          </p>
        ) : (
          <>
            <AggregateGrid label="FM record" data={data.fm.all} />
            {data.fm.home.matches > 0 && (
              <AggregateGrid label="Home venue" data={data.fm.home} compact />
            )}
            {data.fm.away.matches > 0 && (
              <AggregateGrid label="Away venue" data={data.fm.away} compact />
            )}
            {data.realWorld.matches > 0 && (
              <AggregateGrid label="Real world" data={data.realWorld} compact />
            )}
            {data.realWorld.matches > 0 && data.fm.all.matches > 0 && (
              <AggregateGrid label="Combined" data={data.combined} compact />
            )}

            <section>
              <LabelTiny className="mb-2">
                Matches · {data.matches.length}
              </LabelTiny>
              <KpiTile noPadding className="overflow-hidden">
                <ul className="divide-y divide-[#1f2030]">
                  {data.matches.slice(0, 50).map((m) => {
                    const result =
                      m.goals_for > m.goals_against
                        ? 'W'
                        : m.goals_for === m.goals_against
                          ? 'D'
                          : 'L';
                    const handleTap = onSelectMatch
                      ? () => onSelectMatch(m.id)
                      : undefined;
                    const inner = (
                      <>
                        <ResultPill result={result} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-[color:var(--ink)] truncate">
                            <span className="tabular-nums">
                              {m.goals_for}–{m.goals_against}
                            </span>{' '}
                            {m.venue === 'home' ? 'vs' : '@'} {m.opponent}
                          </p>
                          <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                            {m.competition}
                            {m.match_date && ` · ${formatDate(m.match_date)}`}
                            {m.season_name && ` · ${m.season_name}`}
                          </p>
                        </div>
                      </>
                    );
                    return handleTap ? (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={handleTap}
                          className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
                        >
                          {inner}
                        </button>
                      </li>
                    ) : (
                      <li
                        key={m.id}
                        className="flex items-center gap-3 px-3 py-2.5"
                      >
                        {inner}
                      </li>
                    );
                  })}
                </ul>
                {data.matches.length > 50 && (
                  <p className="px-3 py-2.5 border-t border-[#1f2030] text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] text-center font-semibold">
                    + {data.matches.length - 50} earlier matches
                  </p>
                )}
              </KpiTile>
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}

function AggregateGrid({
  label,
  data,
  compact = false,
}: {
  label: string;
  data: Aggregate;
  compact?: boolean;
}) {
  return (
    <section>
      <LabelTiny className="mb-2">{label}</LabelTiny>
      <div
        className={
          compact
            ? 'grid grid-cols-4 gap-1.5'
            : 'grid grid-cols-4 gap-2'
        }
      >
        <Tile label="Played" value={data.matches} small={compact} />
        <Tile
          label="W–D–L"
          value={`${data.wins}–${data.draws}–${data.losses}`}
          small={compact}
        />
        <Tile
          label="Goals"
          value={`${data.goalsFor}–${data.goalsAgainst}`}
          small={compact}
        />
        <Tile
          label="Win %"
          value={`${data.winRate}%`}
          tone="team"
          small={compact}
        />
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  tone = 'default',
  small = false,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  small?: boolean;
}) {
  return (
    <KpiTile className={'text-center ' + (small ? '!p-2' : '!p-2.5')}>
      <p className="text-[9px] text-[color:var(--ink-3)] uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          (small ? 'text-sm' : 'text-base') +
          ' font-bold tabular-nums mt-0.5 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

function ResultPill({ result }: { result: 'W' | 'D' | 'L' }) {
  const styles = {
    W: 'bg-emerald-500/15 text-[color:var(--pos)] border-emerald-500/40',
    D: 'bg-gray-500/15 text-[color:var(--ink-2)] border-gray-500/40',
    L: 'bg-rose-500/15 text-[color:var(--neg)] border-rose-500/40',
  } as const;
  return (
    <span
      className={
        'shrink-0 w-6 h-6 rounded-md border text-[11px] font-bold flex items-center justify-center ' +
        styles[result]
      }
    >
      {result}
    </span>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}
