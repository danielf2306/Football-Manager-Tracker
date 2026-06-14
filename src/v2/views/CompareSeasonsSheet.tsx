import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { Chip } from '@/src/components/ui/Chip';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   CompareSeasonsSheet — pick 2+ seasons, see them side-by-side.

   Step 1: chip-style multi-select over the save's seasons. The currently
   selected list is rendered with the season's team color when known.
   Step 2: render a per-season column with record / stats / top players /
   trophies, with the best value in each row highlighted so the user
   reads the comparison at a glance.

   Sources from /api/seasons/compare?ids=… which already exists and
   returns everything we need pre-aggregated.
   ────────────────────────────────────────────────────────────────────── */

type SeasonOption = {
  id: number;
  name: string;
  team_color?: string | null;
};

type ComparedSeason = {
  id: number;
  name: string;
  teamName: string | null;
  teamColor: string | null;
  record: {
    totalMatches: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    cleanSheets: number;
    winRate: number;
  };
  stats: {
    avgPossession: number;
    avgXg: number;
    avgPassAccuracy: number;
    totalShots: number;
    totalShotsOnTarget: number;
    shotAccuracy: number;
  };
  topScorer: { name: string; goals: number } | null;
  topAssister: { name: string; assists: number } | null;
  trophies?: Array<{ competition: string; result: string }>;
};

type CompareResponse = { seasons: ComparedSeason[] };

export type CompareSeasonsSheetProps = {
  open: boolean;
  seasons: SeasonOption[];
  defaultSelectedId?: number | null;
  onClose: () => void;
};

export function CompareSeasonsSheet({
  open,
  seasons,
  defaultSelectedId,
  onClose,
}: CompareSeasonsSheetProps) {
  const [selectedIds, setSelectedIds] = React.useState<number[]>([]);

  // Pre-select the active season the first time the sheet opens so the user
  // only has to pick one more chip to land in the comparison view.
  React.useEffect(() => {
    if (open) {
      setSelectedIds(defaultSelectedId ? [defaultSelectedId] : []);
    }
  }, [open, defaultSelectedId]);

  const url =
    selectedIds.length >= 2
      ? `/api/seasons/compare?ids=${selectedIds.join(',')}`
      : null;
  const { data, loading } = useFetch<CompareResponse>(url);

  const toggle = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={760}
      ariaLabel="Compare seasons"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Compare seasons</SheetTitle>
            <SheetDescription>
              {selectedIds.length < 2
                ? 'Pick at least two seasons to see them side-by-side.'
                : `${selectedIds.length} seasons selected`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        <SeasonPicker
          seasons={seasons}
          selectedIds={selectedIds}
          onToggle={toggle}
          onClear={() => setSelectedIds([])}
        />

        {selectedIds.length < 2 && (
          <KpiTile>
            <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
              Tap two or more seasons above to compare them.
            </p>
          </KpiTile>
        )}

        {selectedIds.length >= 2 && loading && !data && (
          <KpiTile>
            <p className="text-xs text-[color:var(--ink-3)] text-center py-3 animate-pulse">
              Crunching the numbers…
            </p>
          </KpiTile>
        )}

        {data && data.seasons.length >= 2 && (
          <ComparisonGrid seasons={data.seasons} />
        )}
      </div>
    </Sheet>
  );
}

/* ─── Season picker ───────────────────────────────────────────────────── */

function SeasonPicker({
  seasons,
  selectedIds,
  onToggle,
  onClear,
}: {
  seasons: SeasonOption[];
  selectedIds: number[];
  onToggle: (id: number) => void;
  onClear: () => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Seasons</LabelTiny>
        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
          >
            Clear
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {seasons.map((s) => (
          <Chip
            key={s.id}
            active={selectedIds.includes(s.id)}
            onClick={() => onToggle(s.id)}
          >
            {s.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}

/* ─── Comparison grid ─────────────────────────────────────────────────── */

function ComparisonGrid({ seasons }: { seasons: ComparedSeason[] }) {
  // Bests across the selected seasons — used to highlight the winner in each
  // row. We collect on a single pass to keep the render below readable.
  const bests = React.useMemo(() => collectBests(seasons), [seasons]);

  const rows: ComparisonRow[] = [
    { label: 'Matches', accessor: (s) => s.record.totalMatches, format: fmtInt, prefer: 'high' },
    { label: 'W-D-L', accessor: (s) => `${s.record.wins}-${s.record.draws}-${s.record.losses}`, format: fmtStr, prefer: 'none' },
    { label: 'Win rate', accessor: (s) => s.record.winRate, format: fmtPct, prefer: 'high' },
    { label: 'Goals for', accessor: (s) => s.record.goalsFor, format: fmtInt, prefer: 'high' },
    { label: 'Goals against', accessor: (s) => s.record.goalsAgainst, format: fmtInt, prefer: 'low' },
    { label: 'Clean sheets', accessor: (s) => s.record.cleanSheets, format: fmtInt, prefer: 'high' },
    { label: 'Avg possession', accessor: (s) => s.stats.avgPossession, format: fmtPct, prefer: 'high' },
    { label: 'Avg xG', accessor: (s) => s.stats.avgXg, format: (v) => (typeof v === 'number' ? v.toFixed(2) : String(v)), prefer: 'high' },
    { label: 'Shot accuracy', accessor: (s) => s.stats.shotAccuracy, format: fmtPct, prefer: 'high' },
    { label: 'Avg pass %', accessor: (s) => s.stats.avgPassAccuracy, format: fmtPct, prefer: 'high' },
  ];

  return (
    <div className="space-y-3">
      <div
        className="grid gap-2"
        style={{
          gridTemplateColumns: `120px repeat(${seasons.length}, minmax(0, 1fr))`,
        }}
      >
        {/* Header row */}
        <div />
        {seasons.map((s) => (
          <SeasonHeader key={s.id} season={s} />
        ))}

        {/* Data rows */}
        {rows.map((row) => (
          <React.Fragment key={row.label}>
            <div className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] self-center">
              {row.label}
            </div>
            {seasons.map((s) => {
              const value = row.accessor(s);
              const isBest =
                row.prefer !== 'none' &&
                typeof value === 'number' &&
                bests[row.label] === value &&
                seasons.length > 1;
              return (
                <Cell key={s.id} value={row.format(value)} highlight={isBest} />
              );
            })}
          </React.Fragment>
        ))}
      </div>

      {/* Top performers row */}
      <div
        className="grid gap-2"
        style={{
          gridTemplateColumns: `120px repeat(${seasons.length}, minmax(0, 1fr))`,
        }}
      >
        <div className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] self-center">
          Top scorer
        </div>
        {seasons.map((s) => (
          <TopPlayerCell
            key={s.id}
            name={s.topScorer?.name ?? null}
            value={s.topScorer ? `${s.topScorer.goals}G` : '—'}
          />
        ))}

        <div className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] self-center">
          Top assister
        </div>
        {seasons.map((s) => (
          <TopPlayerCell
            key={s.id}
            name={s.topAssister?.name ?? null}
            value={s.topAssister ? `${s.topAssister.assists}A` : '—'}
          />
        ))}
      </div>

      {/* Trophies row */}
      {seasons.some((s) => s.trophies && s.trophies.length > 0) && (
        <div
          className="grid gap-2"
          style={{
            gridTemplateColumns: `120px repeat(${seasons.length}, minmax(0, 1fr))`,
          }}
        >
          <div className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] self-center">
            Trophies
          </div>
          {seasons.map((s) => (
            <TrophiesCell key={s.id} trophies={s.trophies ?? []} />
          ))}
        </div>
      )}
    </div>
  );
}

function SeasonHeader({ season }: { season: ComparedSeason; key?: React.Key }) {
  return (
    <div
      className="rounded-md px-2 py-2 text-center border"
      style={{
        background: season.teamColor ? `${season.teamColor}1a` : 'rgba(255,255,255,0.04)',
        borderColor: season.teamColor ? `${season.teamColor}55` : '#1f2030',
      }}
    >
      <p className="text-[11px] font-bold text-[color:var(--ink)] truncate">{season.name}</p>
      {season.teamName && (
        <p className="text-[9px] text-[color:var(--ink-2)] truncate">{season.teamName}</p>
      )}
    </div>
  );
}

function Cell({ value, highlight }: { value: string; highlight: boolean; key?: React.Key }) {
  return (
    <div
      className={
        'rounded-md px-2 py-1.5 text-center text-sm font-semibold tabular-nums ' +
        (highlight
          ? 'team-bg-soft team-text border team-border'
          : 'bg-[#0a0a15] text-[color:var(--ink)] border border-[#1f2030]')
      }
    >
      {value}
    </div>
  );
}

function TopPlayerCell({
  name,
  value,
}: {
  name: string | null;
  value: string;
  key?: React.Key;
}) {
  return (
    <div className="rounded-md px-2 py-1.5 bg-[#0a0a15] border border-[#1f2030] text-center min-w-0">
      <p className="text-xs text-[color:var(--ink)] truncate font-semibold">{name ?? '—'}</p>
      <p className="text-[10px] team-text tabular-nums">{value}</p>
    </div>
  );
}

function TrophiesCell({
  trophies,
}: {
  trophies: Array<{ competition: string; result: string }>;
  key?: React.Key;
}) {
  const wins = trophies.filter(
    (t) => t.result === 'winner' || t.result === 'position-1',
  );
  if (wins.length === 0) {
    return (
      <div className="rounded-md px-2 py-1.5 bg-[#0a0a15] border border-[#1f2030] text-center text-[11px] text-[color:var(--ink-3)]">
        —
      </div>
    );
  }
  return (
    <div className="rounded-md px-2 py-1.5 bg-[#0a0a15] border border-[#1f2030] text-center">
      <p className="text-xs team-text font-semibold leading-tight">🏆 {wins.length}</p>
      <p className="text-[9px] text-[color:var(--ink-2)] truncate leading-tight">
        {wins.map((w) => w.competition).join(' · ')}
      </p>
    </div>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

type ComparisonRow = {
  label: string;
  accessor: (s: ComparedSeason) => string | number;
  format: (v: string | number) => string;
  prefer: 'high' | 'low' | 'none';
};

function collectBests(seasons: ComparedSeason[]): Record<string, number> {
  const out: Record<string, number> = {};
  const rows: Array<{ label: string; accessor: (s: ComparedSeason) => number; prefer: 'high' | 'low' }> = [
    { label: 'Matches', accessor: (s) => s.record.totalMatches, prefer: 'high' },
    { label: 'Win rate', accessor: (s) => s.record.winRate, prefer: 'high' },
    { label: 'Goals for', accessor: (s) => s.record.goalsFor, prefer: 'high' },
    { label: 'Goals against', accessor: (s) => s.record.goalsAgainst, prefer: 'low' },
    { label: 'Clean sheets', accessor: (s) => s.record.cleanSheets, prefer: 'high' },
    { label: 'Avg possession', accessor: (s) => s.stats.avgPossession, prefer: 'high' },
    { label: 'Avg xG', accessor: (s) => s.stats.avgXg, prefer: 'high' },
    { label: 'Shot accuracy', accessor: (s) => s.stats.shotAccuracy, prefer: 'high' },
    { label: 'Avg pass %', accessor: (s) => s.stats.avgPassAccuracy, prefer: 'high' },
  ];
  for (const row of rows) {
    const values = seasons.map(row.accessor);
    out[row.label] = row.prefer === 'high' ? Math.max(...values) : Math.min(...values);
  }
  return out;
}

function fmtInt(v: string | number): string {
  return String(v);
}
function fmtStr(v: string | number): string {
  return String(v);
}
function fmtPct(v: string | number): string {
  return typeof v === 'number' ? `${v.toFixed(1)}%` : `${v}%`;
}
