import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';

/* ──────────────────────────────────────────────────────────────────────────
   StreakMatchesSheet — lists the matches that compose a streak (current
   or best, for any streak type). The server's career-records endpoint
   ships these arrays inline, so the sheet is purely presentational.
   ────────────────────────────────────────────────────────────────────── */

export type StreakMatch = {
  id: number;
  season_id: number;
  season_name: string;
  match_date: string | null;
  competition: string;
  opponent: string;
  venue: 'home' | 'away';
  goals_for: number;
  goals_against: number;
};

export type StreakMatchesSheetProps = {
  open: boolean;
  title: string;
  description?: string;
  matches: StreakMatch[];
  onClose: () => void;
  onSelectMatch?: (id: number) => void;
};

export function StreakMatchesSheet({
  open,
  title,
  description,
  matches,
  onClose,
  onSelectMatch,
}: StreakMatchesSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel={`${title} matches`}
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>
              {description ?? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-3">
        {matches.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No matches in this streak yet.
          </p>
        ) : (
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {matches.map((m) => {
                const result =
                  m.goals_for > m.goals_against
                    ? 'W'
                    : m.goals_for === m.goals_against
                      ? 'D'
                      : 'L';
                const onClick = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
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
                        {` · ${m.season_name}`}
                      </p>
                    </div>
                  </>
                );
                return onClick ? (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={onClick}
                      className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
                    >
                      {inner}
                    </button>
                  </li>
                ) : (
                  <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                    {inner}
                  </li>
                );
              })}
            </ul>
          </KpiTile>
        )}
      </div>
    </Sheet>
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
