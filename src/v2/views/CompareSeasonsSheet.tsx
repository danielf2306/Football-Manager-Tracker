import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   CompareSeasonsSheet — pick 2+ seasons, compare side-by-side, in the
   Broadcast grid: a chip multi-select over a per-metric grid with the best
   value in each row highlighted. Same /api/seasons/compare fetch + props.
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
  const prevOpen = React.useRef(false);

  React.useEffect(() => {
    if (open && !prevOpen.current) setSelectedIds(defaultSelectedId ? [defaultSelectedId] : []);
    prevOpen.current = open;
  }, [open, defaultSelectedId]);

  const url = selectedIds.length >= 2 ? `/api/seasons/compare?ids=${selectedIds.join(',')}` : null;
  const { data, loading } = useFetch<CompareResponse>(url);

  const toggle = (id: number) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={760}
      ariaLabel="Compare seasons"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Compare seasons</SheetTitle>
              <SheetDescription className="bc-desc">
                {selectedIds.length < 2 ? 'Pick 2+ seasons' : `${selectedIds.length} selected`}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        <div className="grp">
          <div className="lab">Seasons{selectedIds.length > 0 && (
            <button type="button" className="r" style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setSelectedIds([])}>Clear</button>
          )}</div>
          <div className="chip-row">
            {seasons.map((s) => (
              <button key={s.id} type="button" className={'chip' + (selectedIds.includes(s.id) ? ' on' : '')} onClick={() => toggle(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        </div>

        {selectedIds.length < 2 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 16 }}>Tap two or more seasons above to compare them.</div>
        ) : loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 16 }}>Crunching the numbers…</div>
        ) : data && data.seasons.length >= 2 ? (
          <ComparisonGrid seasons={data.seasons} />
        ) : null}
      </div>
    </Sheet>
  );
}

function ComparisonGrid({ seasons }: { seasons: ComparedSeason[] }) {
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
  const hasTrophies = seasons.some((s) => s.trophies && s.trophies.some((t) => t.result === 'winner' || t.result === 'position-1'));

  return (
    <div className="cmp" style={{ gridTemplateColumns: `96px repeat(${seasons.length}, minmax(0, 1fr))` }}>
      <div />
      {seasons.map((s) => (
        <div className="ch" key={s.id} style={s.teamColor ? { background: `${s.teamColor}1f`, borderColor: `${s.teamColor}66` } : undefined}>
          <div className="cn">{s.name}</div>
          {s.teamName && <div className="ct">{s.teamName}</div>}
        </div>
      ))}

      {rows.map((row) => (
        <React.Fragment key={row.label}>
          <div className="rl">{row.label}</div>
          {seasons.map((s) => {
            const value = row.accessor(s);
            const isBest = row.prefer !== 'none' && typeof value === 'number' && bests[row.label] === value && seasons.length > 1;
            return <div key={s.id} className={'cc' + (isBest ? ' best' : '')}>{row.format(value)}</div>;
          })}
        </React.Fragment>
      ))}

      <div className="rl">Top scorer</div>
      {seasons.map((s) => (
        <div className="cc" key={s.id}>{s.topScorer ? `${playerDisplayName(s.topScorer.name)} ${s.topScorer.goals}G` : '—'}</div>
      ))}

      <div className="rl">Top assister</div>
      {seasons.map((s) => (
        <div className="cc" key={s.id}>{s.topAssister ? `${playerDisplayName(s.topAssister.name)} ${s.topAssister.assists}A` : '—'}</div>
      ))}

      {hasTrophies && (
        <>
          <div className="rl">Trophies</div>
          {seasons.map((s) => {
            const wins = (s.trophies ?? []).filter((t) => t.result === 'winner' || t.result === 'position-1');
            return <div key={s.id} className="cc">{wins.length ? `🏆 ${wins.length}` : '—'}</div>;
          })}
        </>
      )}
    </div>
  );
}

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

function fmtInt(v: string | number): string { return String(v); }
function fmtStr(v: string | number): string { return String(v); }
function fmtPct(v: string | number): string { return typeof v === 'number' ? `${v.toFixed(1)}%` : `${v}%`; }
