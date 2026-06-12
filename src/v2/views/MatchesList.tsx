import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { Chip } from '@/src/components/ui/Chip';
import { EmptyState } from '@/src/components/ui/EmptyState';

/* ──────────────────────────────────────────────────────────────────────────
   MatchesList — every match of the active season, filterable by
   competition. Tapping a match opens MatchDetailSheet via onSelect.
   ────────────────────────────────────────────────────────────────────── */

export type MatchRow = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away';
};

export type MatchesListProps = {
  matches: MatchRow[];
  onSelect: (matchId: number) => void;
  onUpload?: () => void;
};

export function MatchesList({ matches, onSelect, onUpload }: MatchesListProps) {
  const [filter, setFilter] = React.useState<string>('All');

  const competitions = React.useMemo(() => {
    const seen = new Set<string>();
    for (const m of matches) seen.add(m.competition);
    return ['All', ...Array.from(seen).sort()];
  }, [matches]);

  const sorted = React.useMemo(() => sortByDateDesc(matches), [matches]);
  const shown = React.useMemo(
    () => (filter === 'All' ? sorted : sorted.filter((m) => m.competition === filter)),
    [sorted, filter],
  );
  // Group by month for easier scanning of long lists. Must stay above the
  // early-return — React #300 if the hook count differs between renders
  // (matches → no-matches transitions hit this when stats refetches reset
  // the payload to null on a season switch).
  const groups = React.useMemo(() => groupByMonth(shown), [shown]);

  if (matches.length === 0) {
    return (
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 relative">
        {onUpload && <UploadFab onClick={onUpload} />}
        <KpiTile>
          <EmptyState
            icon={<span>⚽</span>}
            title="No matches yet"
            description="Upload a Football Manager screenshot to populate this season."
            cta={
              onUpload ? (
                <button
                  type="button"
                  onClick={onUpload}
                  className="px-4 py-2 rounded-md team-bg text-sm text-white font-semibold"
                >
                  Upload screenshots
                </button>
              ) : undefined
            }
          />
        </KpiTile>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 relative">
      {onUpload && <UploadFab onClick={onUpload} />}
      {competitions.length > 2 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-3 -mx-4 px-4 md:mx-0 md:px-0">
          {competitions.map((c) => (
            <Chip
              key={c}
              active={c === filter}
              onClick={() => setFilter(c)}
              className="whitespace-nowrap"
            >
              {c}
            </Chip>
          ))}
        </div>
      )}

      <div className="space-y-5">
        {groups.map(([monthLabel, items]) => (
          <section key={monthLabel}>
            <LabelTiny className="mb-2">
              {monthLabel} · {items.length} {items.length === 1 ? 'match' : 'matches'}
            </LabelTiny>
            <div className="space-y-2">
              {items.map((m) => (
                <MatchRowCard key={m.id} match={m} onSelect={() => onSelect(m.id)} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function MatchRowCard({ match, onSelect }: { match: MatchRow; onSelect: () => void; key?: React.Key }) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full text-left"
    >
      <KpiTile className="flex items-center gap-3 !py-3 hover:border-[#2a2a3a] transition-colors">
        <ResultPill result={result} />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-white truncate">
            <span className="tabular-nums">
              {match.goals_for}–{match.goals_against}
            </span>{' '}
            {match.venue === 'home' ? 'vs' : '@'} {match.opponent}
          </p>
          <p className="text-[10px] text-gray-500 truncate">
            {match.competition}
            {match.match_date && ` · ${formatDate(match.match_date)}`}
          </p>
        </div>
        <span className="text-gray-600 text-xs">→</span>
      </KpiTile>
    </button>
  );
}

function ResultPill({ result }: { result: 'W' | 'D' | 'L' }) {
  const styles = {
    W: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
    D: 'bg-gray-500/15 text-gray-400 border-gray-500/40',
    L: 'bg-rose-500/15 text-rose-400 border-rose-500/40',
  } as const;
  return (
    <span
      className={
        'shrink-0 w-7 h-7 rounded-md border text-xs font-bold flex items-center justify-center ' +
        styles[result]
      }
    >
      {result}
    </span>
  );
}

function sortByDateDesc(matches: MatchRow[]): MatchRow[] {
  return [...matches].sort((a, b) => {
    const ad = a.match_date ?? '';
    const bd = b.match_date ?? '';
    if (ad === bd) return b.id - a.id;
    return bd.localeCompare(ad);
  });
}

function groupByMonth(matches: MatchRow[]): Array<[string, MatchRow[]]> {
  const map = new Map<string, MatchRow[]>();
  for (const m of matches) {
    const key = monthLabel(m.match_date);
    const bucket = map.get(key);
    if (bucket) bucket.push(m);
    else map.set(key, [m]);
  }
  return Array.from(map.entries());
}

function monthLabel(iso: string | null): string {
  if (!iso) return 'Undated';
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return iso;
  return `${months[idx]} ${m[1]}`;
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

function UploadFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Upload match screenshots"
      className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-30 w-14 h-14 rounded-full team-bg text-white text-2xl font-bold shadow-lg shadow-black/40 hover:scale-105 active:scale-95 transition-transform"
    >
      +
    </button>
  );
}
