import * as React from 'react';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/home.css';
import { usePreferences } from '../hooks/PreferencesProvider';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { clubAccent } from '@/src/v2/lib/clubColor';
import { competitionAccent } from '@/src/v2/lib/competitionColor';
import { ClubCrest } from '@/src/v2/components/ClubCrest';
import { useToast } from '../hooks/ToastProvider';
import { decidedLabel } from '@/src/matchDecided';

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
  /** How it was settled beyond 90' (src/matchDecided.ts). */
  extra_time?: number | null;
  pens_for?: number | null;
  pens_against?: number | null;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  /** Best-rated player (server: only when the upload rated the whole XI). */
  motm?: { name: string; rating: number } | null;
};

export type MatchesListProps = {
  matches: MatchRow[];
  onSelect: (matchId: number) => void;
  onUpload?: () => void;
  /** Opens the manual match-entry sheet (no OCR). */
  onAddManually?: () => void;
  /** Active season id — drives the "Download CSV" link. Hidden when null. */
  seasonId?: number | null;
  /** Called after matches are bulk-deleted (or a delete is undone) so the
   *  parent can refetch the season payload. */
  onMatchesChanged?: () => void;
  /** The save's other seasons — offered by "Move" in select mode, for matches
   *  that landed in the old season before the new one was opened. */
  moveTargets?: { id: number; name: string }[];
  /** Called after matches moved season (the seasons' payloads changed). */
  onMatchesMoved?: () => void;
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
  onMatchesChanged,
  moveTargets,
  onMatchesMoved,
}: MatchesListProps) {
  const [filter, setFilter] = React.useState<string>('All');
  const { showToast } = useToast();
  const { legacy } = usePreferences();
  // Selection / bulk-delete state.
  const [selecting, setSelecting] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<number>>(() => new Set());

  // Clear selection when competition filter changes to prevent hidden matches from being bulk-deleted
  React.useEffect(() => {
    setSelected(new Set());
  }, [filter]);
  const [deleting, setDeleting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const exitSelect = React.useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);

  const toggleSelect = React.useCallback((id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Matches V9: confirm → one bulk-delete call → success toast. No undo
  // ("This cannot be undone"), matching the legacy app's flow exactly.
  const runDelete = React.useCallback(async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/matches/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchIds: ids }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onMatchesChanged?.();
      showToast({ tone: 'success', message: `Deleted ${ids.length} match${ids.length === 1 ? '' : 'es'}` });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeleting(false);
      setConfirmOpen(false);
      exitSelect();
    }
  }, [selected, onMatchesChanged, showToast, exitSelect]);

  // Move the selected matches to another season of this save.
  const [moveOpen, setMoveOpen] = React.useState(false);
  const [moveTo, setMoveTo] = React.useState<number | null>(null);
  const [moving, setMoving] = React.useState(false);
  const targets = moveTargets ?? [];
  const runMove = React.useCallback(async () => {
    const ids = Array.from(selected);
    const target = targets.find((t) => t.id === moveTo);
    if (ids.length === 0 || !target) return;
    setMoving(true);
    try {
      const res = await fetch('/api/matches/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchIds: ids, seasonId: target.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      onMatchesChanged?.();
      onMatchesMoved?.();
      showToast({ tone: 'success', message: `Moved ${ids.length} match${ids.length === 1 ? '' : 'es'} to ${target.name}` });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Move failed' });
    } finally {
      setMoving(false);
      setMoveOpen(false);
      exitSelect();
    }
  }, [selected, targets, moveTo, onMatchesChanged, onMatchesMoved, showToast, exitSelect]);

  // Per-competition counts. Broadcast orders the chips by how many matches
  // each holds (the league first); legacy keeps the alphabetical order.
  const compCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of matches) counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
    return counts;
  }, [matches]);
  const competitions = React.useMemo(() => {
    const names = Array.from(compCounts.keys());
    names.sort(legacy ? undefined : (a: string, b: string) => (compCounts.get(b)! - compCounts.get(a)!) || a.localeCompare(b));
    return ['All', ...names];
  }, [compCounts, legacy]);

  React.useEffect(() => {
    if (filter !== 'All' && !competitions.includes(filter)) setFilter('All');
  }, [competitions, filter]);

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
      {!selecting && <FabStack onUpload={onUpload} onAddManually={onAddManually} />}
      {selecting && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md">
          <div
            className="flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-lg shadow-black/40 backdrop-blur"
            style={{ background: 'color-mix(in srgb, var(--surface) 92%, transparent)', borderColor: 'var(--line)' }}
          >
            <span className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
              {selected.size} selected
            </span>
            <div className="flex-1" />
            <button
              type="button"
              onClick={exitSelect}
              className="text-[13px] font-semibold px-3 py-1.5 rounded-lg border"
              style={{ color: 'var(--ink-2)', borderColor: 'var(--line)' }}
            >
              Cancel
            </button>
            {targets.length > 0 && (
              <button
                type="button"
                onClick={() => { setMoveTo(targets[0].id); setMoveOpen(true); }}
                disabled={selected.size === 0 || moving}
                className="text-[13px] font-bold px-3.5 py-1.5 rounded-lg border disabled:opacity-50"
                style={{ color: 'var(--ink)', borderColor: 'var(--line)', background: 'var(--surface-2)' }}
              >
                {moving ? 'Moving…' : 'Move'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={selected.size === 0 || deleting}
              className="text-[13px] font-bold px-3.5 py-1.5 rounded-lg text-white disabled:opacity-50"
              style={{ background: 'var(--neg)' }}
            >
              {deleting ? 'Deleting…' : `Delete ${selected.size || ''}`.trim()}
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={runDelete}
        tone="destructive"
        icon="🗑"
        title={`Delete ${selected.size} match${selected.size === 1 ? '' : 'es'}?`}
        description="The selected matches and their player stats are permanently removed. This cannot be undone."
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
      />
      <ConfirmDialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        onConfirm={runMove}
        tone="neutral"
        icon="↪"
        title={`Move ${selected.size} match${selected.size === 1 ? '' : 'es'} to…`}
        description="The matches, with their players and goals, move to the season you pick (same save)."
        confirmLabel={moving ? 'Moving…' : 'Move'}
      >
        <div className="flex flex-col gap-1.5 my-3">
          {targets.map((t) => (
            <label
              key={t.id}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg border cursor-pointer text-sm font-semibold"
              style={{ borderColor: moveTo === t.id ? 'var(--accent)' : 'var(--line)', color: 'var(--ink)', background: moveTo === t.id ? 'var(--surface-2)' : 'transparent' }}
            >
              <input type="radio" name="move-season" checked={moveTo === t.id} onChange={() => setMoveTo(t.id)} />
              {t.name}
            </label>
          ))}
        </div>
      </ConfirmDialog>
      {/* On a phone the competition chips get a full-width row of their own
          (CSV / Select drop below, right-aligned); side by side they were
          squeezed into a sliver. Desktop keeps one row. */}
      <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 gap-y-2 pb-3">
        {competitions.length > 2 ? (
          <div className="basis-full md:basis-auto flex-1 min-w-0 flex items-center gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0" style={{ scrollbarWidth: 'none' }}>
            {competitions.map((c) => (
              <CompChip key={c} comp={c} active={c === filter} onClick={() => setFilter(c)} count={legacy ? undefined : c === 'All' ? matches.length : compCounts.get(c)}>
                {c}
              </CompChip>
            ))}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <div className="shrink-0 ml-auto flex items-center gap-2">
          {seasonId != null && !selecting && (
            <a
              href={`/api/seasons/${seasonId}/export.csv`}
              title="Download every match in this season as CSV"
              className="text-[10px] uppercase tracking-widest font-semibold rounded px-2 py-1 border"
              style={{ color: 'var(--ink-3)', borderColor: 'var(--line)' }}
            >
              ⬇ CSV
            </a>
          )}
          <button
            type="button"
            onClick={selecting ? exitSelect : () => setSelecting(true)}
            className="text-[9.5px] uppercase tracking-[0.12em] font-extrabold rounded-full px-3 py-1.5 border"
            style={
              selecting
                ? { color: 'var(--ink)', borderColor: 'var(--line)', background: 'var(--surface-2)' }
                : { color: 'var(--ink-3)', borderColor: 'var(--line)', background: 'var(--surface-2)' }
            }
          >
            {selecting ? `Done · ${selected.size}` : 'Select'}
          </button>
        </div>
      </div>

      {!legacy && <FilterKpis items={shown} />}

      {/* key={filter} remounts the list so the sweep replays on filter change. */}
      <div key={filter} className="space-y-5">
        {groups.map(([month, items]) => (
          <section key={month}>
            <MonthSummaryCard month={month} items={items} />
            <div className={legacy ? 'space-y-2 mt-2.5' : 'ml-grid'}>
              {items.map((m) => (
                <ResultRow
                  key={m.id}
                  match={m}
                  index={orderIndex.get(m.id) ?? 0}
                  selecting={selecting}
                  checked={selected.has(m.id)}
                  onSelect={() => (selecting ? toggleSelect(m.id) : onSelect(m.id))}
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
  comp,
  onClick,
  children,
  count,
}: {
  active: boolean;
  comp: string;
  onClick: () => void;
  children: React.ReactNode;
  /** Broadcast: the number of matches in this competition. */
  count?: number;
  key?: React.Key;
}) {
  // Active chip carries the competition's own colour (V9 parity); "All" keeps
  // the club accent.
  const activeBg = comp === 'All' ? 'var(--accent-strong, var(--accent))' : competitionAccent(comp);
  return (
    <button
      type="button"
      onClick={onClick}
      className="fmx-press shrink-0 h-8 px-3.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap transition-colors"
      style={
        active
          ? { background: activeBg, color: 'var(--on-accent)', border: '1px solid transparent' }
          : { background: 'var(--surface-2)', color: 'var(--ink-2)', border: '1px solid var(--line)' }
      }
    >
      {count != null && comp !== 'All' && (
        <span aria-hidden className="inline-block align-middle mr-1.5" style={{ width: 7, height: 7, borderRadius: '50%', background: active ? 'var(--on-accent)' : competitionAccent(comp) }} />
      )}
      {children}
      {count != null && (
        <span className="ml-1.5 fmx-num" style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: active ? 'color-mix(in srgb, var(--on-accent) 18%, transparent)' : 'var(--surface-3)' }}>
          {count}
        </span>
      )}
    </button>
  );
}

/* ─── Broadcast KPI tiles (follow the competition filter) ─────────────── */

function FilterKpis({ items }: { items: MatchRow[] }) {
  const w = items.filter((m) => m.goals_for > m.goals_against).length;
  const d = items.filter((m) => m.goals_for === m.goals_against).length;
  const l = items.length - w - d;
  const gf = items.reduce((a, m) => a + m.goals_for, 0);
  const ga = items.reduce((a, m) => a + m.goals_against, 0);
  const gd = gf - ga;
  const tiles: Array<[string, string, string]> = [
    [String(items.length), 'Played', 'var(--ink)'],
    [`${w}-${d}-${l}`, 'W-D-L', 'var(--ink)'],
    [`${gf}–${ga}`, 'Goals', 'var(--ink)'],
    [`${gd > 0 ? '+' : ''}${gd}`, 'Goal diff', gd > 0 ? 'var(--pos)' : gd < 0 ? 'var(--neg)' : 'var(--ink)'],
  ];
  return (
    <div className="ml-kpis">
      {tiles.map(([v, l2, c]) => (
        <div key={l2} className="ml-kpi">
          <b className="fmx-exp fmx-num" style={{ color: c }}>{v}</b>
          <span>{l2}</span>
        </div>
      ))}
    </div>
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
  selecting,
  checked,
  onSelect,
}: {
  match: MatchRow;
  index: number;
  selecting: boolean;
  checked: boolean;
  onSelect: () => void;
  key?: React.Key;
}) {
  const r = resultOf(match);
  const rc = resultColor(r);
  const accent = clubAccent(match.opponent);
  const { legacy } = usePreferences();

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selecting ? checked : undefined}
      className="fmx-arow fmx-press relative w-full text-left rounded-2xl border flex items-center gap-3 overflow-hidden"
      style={{
        background: checked ? 'var(--accent-soft)' : 'var(--surface)',
        borderColor: checked ? 'var(--accent-strong, var(--accent))' : 'var(--line-soft)',
        padding: '12px 14px',
        // Cap the cascade so long seasons still settle promptly.
        ['--i' as never]: Math.min(index, 16),
        ['--club-h' as never]: accent.h,
        ['--club-s' as never]: accent.s,
      }}
    >
      {/* Result-colour strip down the left edge. */}
      <span aria-hidden className="absolute left-0 top-0 bottom-0" style={{ width: 3, background: rc }} />
      {/* Selection corner-check disc — only on a selected row in select mode. */}
      {selecting && checked && (
        <span
          aria-hidden
          className="absolute grid place-items-center"
          style={{
            top: 8,
            right: 8,
            width: 20,
            height: 20,
            borderRadius: '50%',
            background: 'var(--accent-strong, var(--accent))',
            color: 'var(--on-accent)',
            fontSize: 11,
            fontWeight: 800,
          }}
        >
          ✓
        </span>
      )}
      {/* Opponent crest tile (uploaded logo or gradient letters). */}
      <ClubCrest
        name={match.opponent}
        size={34}
        radius={10}
        fontSize={12}
        className="fmx-exp"
        style={{ marginLeft: 4 }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={'fmx-exp shrink-0' + (legacy ? '' : ' ml-venue')}
            style={legacy ? { fontSize: 9.5, fontWeight: 800, color: rc, letterSpacing: '0.04em' } : { color: rc, background: `color-mix(in srgb, ${rc} 15%, transparent)` }}
          >
            {match.venue === 'home' ? 'H' : match.venue === 'neutral' ? 'N' : 'A'}
          </span>
          <span className={(legacy ? 'fmx-club-name ' : '') + 'truncate'} style={{ fontWeight: 700, fontSize: 14.5, color: legacy ? undefined : 'var(--ink)' }}>
            {match.opponent}
          </span>
        </div>
        <div className="truncate flex items-center gap-1.5" style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 1 }}>
          <span aria-hidden className="shrink-0" style={{ width: 6, height: 6, borderRadius: '50%', background: competitionAccent(match.competition) }} />
          <span className="truncate" style={{ color: competitionAccent(match.competition), fontWeight: 600 }}>{compShort(match.competition)}</span>
          {match.match_date && <span className="shrink-0">· {formatDate(match.match_date)}</span>}
        </div>
        {!legacy && match.motm && (
          <div className="ml-motm truncate" title="Man of the match">
            <span aria-hidden style={{ color: 'var(--gold)' }}>★</span>
            <b className="truncate">{playerDisplayName(match.motm.name)}</b>
            <span className="rt fmx-num">{match.motm.rating.toFixed(1)}</span>
          </div>
        )}
      </div>
      <span
        className="fmx-exp fmx-num shrink-0"
        style={{ fontSize: 21, fontWeight: 800, color: rc, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}
      >
        {match.goals_for}
        <span style={{ color: 'var(--ink-4)', margin: '0 3px' }}>–</span>
        {match.goals_against}
        {decidedLabel(match) && (
          <span className="block text-right" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '0.02em' }}>
            {decidedLabel(match)}
          </span>
        )}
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
  // Broadcast desktop carries Add / Upload in the title bar instead.
  const { legacy } = usePreferences();
  if (!onUpload && !onAddManually) return null;
  return (
    <div className={'fixed bottom-24 right-4 md:bottom-6 md:right-6 z-30 flex flex-col items-end gap-2.5' + (legacy ? '' : ' md:hidden')}>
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
