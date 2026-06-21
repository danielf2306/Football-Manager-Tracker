import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { clubAccent } from '@/src/v2/lib/clubColor';

/* ──────────────────────────────────────────────────────────────────────────
   MatchesList — every match of the active season, grouped by month and
   filterable by competition. Each month is a summary card (record + form-meter
   dots) stacked over broadcast-style result rows (result colour strip,
   opponent initials, H/A tag, club-tinted name, big result-coloured score).

   Entrance: the "Form-meter sweep" — summary card lands → form dots pop in
   left-to-right → result rows cascade up (CSS in index.css, fmx-msum / fmx-fdot
   / fmx-arow). Re-runs on competition-filter change via the `key`, and degrades
   to the static end-state under prefers-reduced-motion.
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

type Result = 'W' | 'D' | 'L';

function resultOf(m: MatchRow): Result {
  return m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
}
function resultColor(r: Result): string {
  return r === 'W' ? 'var(--pos)' : r === 'L' ? 'var(--neg)' : 'var(--ink-2)';
}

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
  // early-return — React #300 if the hook count differs between renders.
  const groups = React.useMemo(() => groupByMonth(shown), [shown]);
  // Running position of each match in the flat (cross-month) order — drives the
  // result rows' staggered cascade.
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
          <div className="flex-1 flex items-center gap-2 overflow-x-auto -ml-4 pl-4 pr-1 md:ml-0 md:pl-0 md:pr-0" style={{ scrollbarWidth: 'none' }}>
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

      {/* key={filter} remounts the list so the sweep replays on filter change. */}
      <div key={filter} className="space-y-5">
        {groups.map(([month, items]) => (
          <section key={month}>
            <MonthSummaryCard month={month} items={items} />
            <div className="space-y-2 mt-2.5">
              {items.map((m) => (
                <ResultRow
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

/* ─── Month summary card (record + form-meter) ────────────────────────── */

function MonthSummaryCard({ month, items }: { month: string; items: MatchRow[]; key?: React.Key }) {
  const rec = React.useMemo(() => monthRecord(items), [items]);
  // Form meter reads chronologically left→right (oldest → newest); the group
  // arrives newest-first, so reverse it for the dots.
  const chrono = React.useMemo(() => [...items].reverse(), [items]);

  return (
    <div
      className="fmx-msum rounded-2xl border"
      style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '13px 15px' }}
    >
      <div className="flex items-center justify-between">
        <span style={{ fontWeight: 800, fontSize: 14.5, color: 'var(--ink)' }}>{month}</span>
        <span className="fmx-num" style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-3)' }}>
          <b style={{ color: 'var(--pos)' }}>{rec.w}W</b> {rec.d}D <b style={{ color: 'var(--neg)' }}>{rec.l}L</b>
          <span style={{ color: 'var(--ink-4)' }}> · </span>
          <span style={{ color: rec.gd >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
            {rec.gd >= 0 ? '+' : ''}
            {rec.gd}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" style={{ marginTop: 10 }}>
        {chrono.map((m, j) => {
          const r = resultOf(m);
          const c = dotColors(r);
          return (
            <span
              key={m.id}
              className="fmx-fdot fmx-exp grid place-items-center"
              style={{
                ['--j' as never]: j,
                width: 22,
                height: 22,
                borderRadius: 7,
                fontSize: 10.5,
                fontWeight: 800,
                background: c.bg,
                color: c.fg,
              }}
            >
              {r}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function dotColors(r: Result): { bg: string; fg: string } {
  return r === 'W'
    ? { bg: 'var(--pos-soft)', fg: 'var(--pos)' }
    : r === 'L'
      ? { bg: 'var(--neg-soft)', fg: 'var(--neg)' }
      : { bg: 'var(--surface-3)', fg: 'var(--ink-2)' };
}

/* ─── Broadcast result row ────────────────────────────────────────────── */

function ResultRow({
  match,
  index,
  onSelect,
}: {
  match: MatchRow;
  index: number;
  onSelect: () => void;
  key?: React.Key;
}) {
  const r = resultOf(match);
  const rc = resultColor(r);
  const accent = clubAccent(match.opponent);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="fmx-arow fmx-press relative w-full text-left rounded-2xl border flex items-center gap-3 overflow-hidden"
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--line-soft)',
        padding: '12px 14px',
        // Cap the cascade so long seasons still settle promptly.
        ['--i' as never]: Math.min(index, 16),
        ['--club-h' as never]: accent.h,
        ['--club-s' as never]: accent.s,
      }}
    >
      {/* Result-colour strip down the left edge. */}
      <span aria-hidden className="absolute left-0 top-0 bottom-0" style={{ width: 3, background: rc }} />
      {/* Opponent initials badge (margin clears the strip). */}
      <span
        aria-hidden
        className="fmx-exp shrink-0 grid place-items-center"
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          marginLeft: 4,
          background: 'var(--surface-3)',
          color: 'var(--ink-2)',
          fontWeight: 800,
          fontSize: 12,
        }}
      >
        {initials(match.opponent)}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="fmx-exp shrink-0" style={{ fontSize: 9.5, fontWeight: 800, color: rc, letterSpacing: '0.04em' }}>
            {match.venue === 'home' ? 'H' : 'A'}
          </span>
          <span className="fmx-club-name truncate" style={{ fontWeight: 700, fontSize: 14.5 }}>
            {match.opponent}
          </span>
        </div>
        <div className="truncate" style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 1 }}>
          {compShort(match.competition)}
          {match.match_date && ` · ${formatDate(match.match_date)}`}
        </div>
      </div>
      <span
        className="fmx-exp fmx-num shrink-0"
        style={{ fontSize: 21, fontWeight: 800, color: rc, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}
      >
        {match.goals_for}
        <span style={{ color: 'var(--ink-4)', margin: '0 3px' }}>–</span>
        {match.goals_against}
      </span>
    </button>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

function monthRecord(items: MatchRow[]): { w: number; d: number; l: number; gd: number } {
  let w = 0;
  let d = 0;
  let l = 0;
  let gd = 0;
  for (const m of items) {
    const r = resultOf(m);
    if (r === 'W') w++;
    else if (r === 'L') l++;
    else d++;
    gd += m.goals_for - m.goals_against;
  }
  return { w, d, l, gd };
}

/** First letters of the first two words, e.g. "Charlton Athletic" → "CA". */
function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((wd) => wd[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Shorten the English second tier; everything else shows in full. */
function compShort(c: string): string {
  return c === 'EFL Championship' ? 'Championship' : c;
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
