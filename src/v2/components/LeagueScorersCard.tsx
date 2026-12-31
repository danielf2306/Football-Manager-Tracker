import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { useFetch } from '../hooks/useFetch';
import { ClubCrest } from './ClubCrest';
import { cn } from '@/src/lib/utils';

type Row = { name: string; fmId: number; club: string; goals: number; penalties: number; assists: number };
type Payload = { competition: string | null; date: string | null; games: number; rows: Row[] } | null;

/** The league's top scorers, worked out by FM Match Data from the save (0.38.0). Hidden until one arrived. */
export function LeagueScorersCard({ seasonId, teamName, className }: { seasonId: number | null | undefined; teamName: string | null; className?: string }) {
  const { data } = useFetch<Payload>(seasonId ? `/api/seasons/${seasonId}/league-scorers` : null);
  const rows = (data?.rows ?? []).filter((r) => r.goals > 0).slice(0, 10);
  if (!data || rows.length === 0) return null;
  const ours = (club: string) => !!teamName && club.trim().toLowerCase() === teamName.trim().toLowerCase();
  let place = 0;
  let last = -1;
  return (
    <section className={cn('mt-4', className)}>
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)]">
          {data.competition ?? 'League'} · top scorers
        </span>
        <span className="text-[10px] text-[color:var(--ink-3)]">from the save · {data.games} games</span>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {rows.map((r, i) => {
            if (r.goals !== last) { place = i + 1; last = r.goals; }
            return (
              <li key={`${r.fmId}-${r.club}-${r.name}`} className={cn('grid grid-cols-[22px_20px_1fr_auto] items-center gap-2 px-3 py-1.5 text-sm', ours(r.club) && 'bg-[color:var(--surface-2)]')}>
                <span className="text-right text-[11px] text-[color:var(--ink-3)] tabular-nums">{place}</span>
                <ClubCrest name={r.club} size={18} radius={5} />
                <span className="min-w-0 truncate">
                  <span className={cn('font-semibold text-[color:var(--ink)]', ours(r.club) && 'team-text')}>{r.name}</span>
                  <span className="text-[11px] text-[color:var(--ink-3)]"> · {r.club}</span>
                </span>
                <span className="tabular-nums text-[color:var(--ink)] font-semibold">
                  {r.goals}
                  {(r.penalties > 0 || r.assists > 0) && (
                    <span className="ml-1 text-[10px] font-normal text-[color:var(--ink-3)]">
                      {r.penalties > 0 ? `(${r.penalties} pen)` : ''}{r.assists > 0 ? ` ${r.assists} ast` : ''}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </KpiTile>
    </section>
  );
}
