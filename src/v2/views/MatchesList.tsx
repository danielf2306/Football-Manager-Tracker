import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { clubAccent } from '@/src/v2/lib/clubColor';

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
  /** Opens the manual match-entry sheet (no OCR). */
  onAddManually?: () => void;
  /** Active season id — drives the "Download CSV" link. Hidden when null. */
  seasonId?: number | null;
};

export function MatchesList({
  matches,
  onSelect,
  onUpload,
  onAddManually,
  seasonId,
}: MatchesListProps) {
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
  // Global position of each match in the flat (cross-month) order. Drives the
  // staggered form-meter sweep so a loading season reads top-to-bottom like a
  // form bar charging, independent of how rows split across month sections.
  const orderIndex = React.useMemo(() => {
    const map = new Map<number, number>();
    shown.forEach((m, i) => map.set(m.id, i));
    return map;
  }, [shown]);

  if (matches.length === 0) {
    return (
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6 relative">
        <FabStack onUpload={onUpload} onAddManually={onAddManually} />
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
    <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6 relative" style={{ fontFamily: 'var(--font-sans)' }}>
      <FabStack onUpload={onUpload} onAddManually={onAddManually} />
      <div className="flex items-center justify-between gap-3 pb-3">
        {competitions.length > 2 ? (
          <div className="flex-1 flex items-center gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0" style={{ scrollbarWidth: 'none' }}>
            {competitions.map((c) => (
              <CompChip key={c} active={c === filter} onClick={() => setFilter(c)}>
                {c}
              </CompChip>
            ))}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        {seasonId != null && (
          <a
            href={`/api/seasons/${seasonId}/export.csv`}
            title="Download every match in this season as CSV"
            className="shrink-0 text-[10px] uppercase tracking-widest font-semibold rounded px-2 py-1 border"
            style={{ color: 'var(--ink-3)', borderColor: 'var(--line)' }}
          >
            ⬇ CSV
          </a>
        )}
      </div>

      <div className="space-y-5">
        {groups.map(([monthLabel, items]) => (
          <section key={monthLabel}>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-[12px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
                {monthLabel}
              </h2>
              <span className="text-[11px] font-semibold" style={{ color: 'var(--ink-4)' }}>
                {items.length} {items.length === 1 ? 'match' : 'matches'}
              </span>
            </div>
            <div className="space-y-2.5">
              {items.map((m) => (
                <MatchRowCard
                  key={m.id}
                  match={m}
                  index={orderIndex.get(m.id) ?? 0}
                  onSelect={() => onSelect(m.id)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function CompChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="fmx-press shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors"
      style={
        active
          ? { background: 'var(--accent)', color: 'var(--on-accent)', border: '1px solid transparent' }
          : { background: 'var(--surface-2)', color: 'var(--ink-2)', border: '1px solid var(--line)' }
      }
    >
      {children}
    </button>
  );
}

function MatchRowCard({
  match,
  index,
  onSelect,
}: {
  match: MatchRow;
  index: number;
  onSelect: () => void;
  key?: React.Key;
}) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';
  const tint = result === 'W' ? 'var(--pos)' : result === 'L' ? 'var(--neg)' : 'var(--ink-2)';
  const accent = clubAccent(match.opponent);
  // Cap the cascade so long seasons still finish sweeping promptly.
  const sweepDelay = `${Math.min(index * 0.03, 0.5)}s`;

  return (
    <button
      type="button"
      onClick={onSelect}
      className="fmx-press relative w-full text-left rounded-2xl border flex items-center gap-3 pl-4 pr-4 py-3 overflow-hidden"
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--line-soft)',
        // Drive the club rail + name colour from the opponent's brand hue.
        ['--club-h' as never]: accent.h,
        ['--club-s' as never]: accent.s,
      }}
    >
      {/* Per-opponent club rail — stable colour identity down the list. */}
      <span aria-hidden className="fmx-club-rail absolute left-0 top-0 bottom-0 w-[3px]" />
      <FormDot result={result} sweepDelay={sweepDelay} />
      <div className="flex-1 min-w-0">
        <p className="fmx-club-name text-[14.5px] font-bold truncate">
          {match.venue === 'home' ? 'vs ' : '@ '}
          {match.opponent}
        </p>
        <p className="text-[11.5px] font-medium truncate mt-px" style={{ color: 'var(--ink-3)' }}>
          {match.competition}
          {match.match_date && ` · ${formatDate(match.match_date)}`}
        </p>
      </div>
      <span className="fmx-exp fmx-num text-[14px] font-extrabold shrink-0" style={{ color: tint }}>
        {match.goals_for}
        <span style={{ opacity: 0.4, margin: '0 2px' }}>–</span>
        {match.goals_against}
      </span>
      <span className="shrink-0" style={{ color: 'var(--ink-4)' }}>›</span>
    </button>
  );
}

function FormDot({ result, sweepDelay }: { result: 'W' | 'D' | 'L'; sweepDelay: string }) {
  const map = {
    W: { bg: 'var(--pos-soft)', fg: 'var(--pos)' },
    D: { bg: 'var(--surface-3)', fg: 'var(--ink-2)' },
    L: { bg: 'var(--neg-soft)', fg: 'var(--neg)' },
  }[result];
  return (
    <span
      className="fmx-formdot fmx-exp shrink-0 grid place-items-center text-[12px] font-extrabold"
      style={{
        width: 26,
        height: 26,
        borderRadius: 8,
        color: map.fg,
        ['--fill' as never]: map.bg,
        ['--sweep-delay' as never]: sweepDelay,
      }}
    >
      <span className="relative z-[1]">{result}</span>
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

export function FabStack({
  onUpload,
  onAddManually,
}: {
  onUpload?: () => void;
  onAddManually?: () => void;
}) {
  if (!onUpload && !onAddManually) return null;
  return (
    <div className="fixed bottom-24 right-4 md:bottom-6 md:right-6 z-30 flex flex-col items-end gap-2.5">
      {onAddManually && (
        <button
          type="button"
          onClick={onAddManually}
          aria-label="Add match manually"
          title="Add match manually"
          className="fmx-press w-11 h-11 rounded-2xl grid place-items-center text-lg"
          style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
        >
          ✎
        </button>
      )}
      {onUpload && (
        <button
          type="button"
          onClick={onUpload}
          aria-label="Upload match screenshots"
          className="fmx-press w-14 h-14 rounded-[18px] grid place-items-center text-2xl font-bold"
          style={{
            background: 'linear-gradient(150deg, var(--accent), var(--accent-deep))',
            color: 'var(--on-accent)',
            boxShadow: '0 10px 24px -8px var(--accent)',
          }}
        >
          +
        </button>
      )}
    </div>
  );
}
