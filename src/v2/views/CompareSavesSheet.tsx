import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import type { Save } from '../types/api';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   CompareSavesSheet — pick 2+ saves (careers) and compare them side-by-side
   in the Broadcast grid, with the best value in each row highlighted. Mirrors
   CompareSeasonsSheet, but each column is a whole save's career: it fetches
   /api/saves/:id/stats for every selected save in parallel and compares the
   results client-side (no dedicated compare endpoint needed).
   ────────────────────────────────────────────────────────────────────── */

type CareerStats = {
  total_matches?: number;
  wins?: number;
  draws?: number;
  losses?: number;
  goals_for?: number;
  goals_against?: number;
  clean_sheets?: number;
  season_count?: number;
  trophies?: number;
  advanced?: {
    avg_possession?: number | null;
    avg_xg?: number | null;
    avg_pass_accuracy?: number | null;
    shots_on_target_pct?: number | null;
  } | null;
};

export type CompareSavesSheetProps = {
  open: boolean;
  saves: Save[];
  defaultSelectedId?: number | null;
  onClose: () => void;
};

export function CompareSavesSheet({
  open,
  saves,
  defaultSelectedId,
  onClose,
}: CompareSavesSheetProps) {
  const [selectedIds, setSelectedIds] = React.useState<number[]>([]);
  const [data, setData] = React.useState<Record<number, CareerStats | null>>({});
  const [loading, setLoading] = React.useState(false);
  const prevOpen = React.useRef(false);

  React.useEffect(() => {
    if (open && !prevOpen.current) setSelectedIds(defaultSelectedId ? [defaultSelectedId] : []);
    prevOpen.current = open;
  }, [open, defaultSelectedId]);

  // Fetch each selected save's career stats in parallel; compare client-side.
  const idsKey = selectedIds.join(',');
  React.useEffect(() => {
    if (!open || selectedIds.length < 2) {
      setData({});
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all(
      selectedIds.map((id) =>
        fetch(`/api/saves/${id}/stats`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
          .then((d) => [id, d] as const),
      ),
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<number, CareerStats | null> = {};
        for (const [id, d] of entries) next[id] = d;
        setData(next);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // idsKey captures the selection contents; selectedIds ref alone would miss order/content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, idsKey]);

  const toggle = (id: number) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const ready =
    selectedIds.length >= 2 && selectedIds.every((id) => data[id] !== undefined);
  const columns = selectedIds
    .map((id) => ({ save: saves.find((s) => s.id === id) ?? null, stats: data[id] ?? null }))
    .filter((c): c is { save: Save; stats: CareerStats | null } => c.save != null);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={760}
      ariaLabel="Compare saves"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Compare saves</SheetTitle>
              <SheetDescription className="bc-desc">
                {selectedIds.length < 2 ? 'Pick 2+ saves' : `${selectedIds.length} selected`}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        <div className="grp">
          <div className="lab">Saves{selectedIds.length > 0 && (
            <button type="button" className="r" style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setSelectedIds([])}>Clear</button>
          )}</div>
          <div className="chip-row">
            {saves.map((s) => (
              <button key={s.id} type="button" className={'cmchip' + (selectedIds.includes(s.id) ? '' : ' off')} onClick={() => toggle(s.id)}>
                {s.team_name ?? s.name}
              </button>
            ))}
          </div>
        </div>

        {selectedIds.length < 2 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 16 }}>Tap two or more saves above to compare their careers.</div>
        ) : loading && !ready ? (
          <div className="hint" style={{ textAlign: 'center', padding: 16 }}>Crunching the numbers…</div>
        ) : ready && columns.length >= 2 ? (
          <ComparisonGrid columns={columns} />
        ) : null}
      </div>
    </Sheet>
  );
}

type Column = { save: Save; stats: CareerStats | null };

function ComparisonGrid({ columns }: { columns: Column[] }) {
  const rows: ComparisonRow[] = [
    { label: 'Matches', value: (s) => s.total_matches ?? 0, format: fmtInt, prefer: 'high' },
    { label: 'Seasons', value: (s) => s.season_count ?? 0, format: fmtInt, prefer: 'high' },
    { label: 'W-D-L', value: (s) => `${s.wins ?? 0}-${s.draws ?? 0}-${s.losses ?? 0}`, format: fmtStr, prefer: 'none' },
    { label: 'Win rate', value: winRate, format: fmtPct, prefer: 'high' },
    { label: 'Goals for', value: (s) => s.goals_for ?? 0, format: fmtInt, prefer: 'high' },
    { label: 'Goals against', value: (s) => s.goals_against ?? 0, format: fmtInt, prefer: 'low' },
    { label: 'Clean sheets', value: (s) => s.clean_sheets ?? 0, format: fmtInt, prefer: 'high' },
    { label: 'Trophies', value: (s) => s.trophies ?? 0, format: fmtInt, prefer: 'high' },
    { label: 'Avg possession', value: (s) => s.advanced?.avg_possession ?? null, format: fmtPct, prefer: 'high' },
    { label: 'Avg xG', value: (s) => s.advanced?.avg_xg ?? null, format: (v) => (typeof v === 'number' ? v.toFixed(2) : '—'), prefer: 'high' },
    { label: 'Pass accuracy', value: (s) => s.advanced?.avg_pass_accuracy ?? null, format: fmtPct, prefer: 'high' },
  ];

  return (
    <div className="cmgrid" style={{ gridTemplateColumns: `96px repeat(${columns.length}, minmax(0, 1fr))` }}>
      <div />
      {columns.map(({ save }) => (
        <div className="cmh" key={save.id} style={save.team_color ? { background: `${save.team_color}1f`, border: `1px solid ${save.team_color}66` } : undefined}>
          <div className="cn">{save.team_name ?? save.name}</div>
          {save.league_name && <div className="ct">{save.league_name}</div>}
        </div>
      ))}

      {rows.map((row) => {
        const values = columns.map((c) => (c.stats ? row.value(c.stats) : null));
        const best = row.prefer === 'none' ? null : bestOf(values, row.prefer);
        return (
          <React.Fragment key={row.label}>
            <div className="cmrl">{row.label}</div>
            {columns.map((c, i) => {
              const v = values[i];
              const isBest = best != null && typeof v === 'number' && v === best && columns.length > 1;
              return <div key={c.save.id} className={'cmcell' + (isBest ? ' best' : '')}>{v == null ? '—' : row.format(v)}</div>;
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}

type ComparisonRow = {
  label: string;
  value: (s: CareerStats) => string | number | null;
  format: (v: string | number) => string;
  prefer: 'high' | 'low' | 'none';
};

function winRate(s: CareerStats): number {
  const t = s.total_matches ?? 0;
  return t > 0 ? ((s.wins ?? 0) / t) * 100 : 0;
}

function bestOf(values: Array<string | number | null>, prefer: 'high' | 'low'): number | null {
  const nums = values.filter((v): v is number => typeof v === 'number');
  if (nums.length === 0) return null;
  return prefer === 'high' ? Math.max(...nums) : Math.min(...nums);
}

function fmtInt(v: string | number): string { return String(v); }
function fmtStr(v: string | number): string { return String(v); }
function fmtPct(v: string | number): string { return typeof v === 'number' ? `${v.toFixed(1)}%` : `${v}%`; }
