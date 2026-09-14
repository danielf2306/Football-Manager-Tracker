import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { StadiumDuplicatesSheet } from './StadiumDuplicatesSheet';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   StadiumsListSheet — every ground played at in the current scope, as a
   browsable list: search by name / city / country / home club, sort by
   visits, win rate, goals or capacity, and tap a row to open the ground's
   own page (StadiumDetailSheet).

   Backed by /api/stadiums/overview, which aggregates in one query and
   takes the same saveId / team scoping as the stadium card.
   ────────────────────────────────────────────────────────────────────── */

type StadiumRow = {
  stadium: string;
  city: string | null;
  country: string | null;
  capacity: number | null;
  teamName: string | null;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  homeMatches: number;
  firstVisit: string | null;
  lastVisit: string | null;
  winRate: number;
  hasImage: boolean;
};

type Response = { count: number; stadiums: StadiumRow[] };

type Sort = 'matches' | 'winRate' | 'goalsFor' | 'capacity';

const SORTS: { id: Sort; label: string }[] = [
  { id: 'matches', label: 'Visits' },
  { id: 'winRate', label: 'Win %' },
  { id: 'goalsFor', label: 'Goals' },
  { id: 'capacity', label: 'Capacity' },
];

export type StadiumsListSheetProps = {
  open: boolean;
  saveId?: number | null;
  teamName?: string | null;
  onClose: () => void;
  onSelectStadium: (name: string) => void;
};

export function StadiumsListSheet({
  open,
  saveId,
  teamName,
  onClose,
  onSelectStadium,
}: StadiumsListSheetProps) {
  const url = React.useMemo(() => {
    if (!open) return null;
    const qs = new URLSearchParams();
    if (saveId !== null && saveId !== undefined) qs.set('saveId', String(saveId));
    else if (teamName) qs.set('team', teamName);
    const suffix = qs.toString();
    return `/api/stadiums/overview${suffix ? `?${suffix}` : ''}`;
  }, [open, saveId, teamName]);

  const { data, loading, refetch } = useFetch<Response>(url, { persistKey: url ?? undefined });
  const [query, setQuery] = React.useState('');
  const [sort, setSort] = React.useState<Sort>('matches');
  const [dupesOpen, setDupesOpen] = React.useState(false);

  React.useEffect(() => { if (open) { setQuery(''); setSort('matches'); setDupesOpen(false); } }, [open]);

  const rows = data?.stadiums ?? [];
  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) =>
          [r.stadium, r.city, r.country, r.teamName]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q)))
      : rows;
    return [...filtered].sort((a, b) => {
      switch (sort) {
        case 'winRate':
          return b.winRate - a.winRate || b.matches - a.matches;
        case 'goalsFor':
          return b.goalsFor - a.goalsFor || b.matches - a.matches;
        case 'capacity':
          // Grounds with no recorded capacity sink to the bottom either way.
          return (b.capacity ?? -1) - (a.capacity ?? -1) || b.matches - a.matches;
        default:
          return b.matches - a.matches || b.winRate - a.winRate;
      }
    });
  }, [rows, query, sort]);

  const totalMatches = rows.reduce((s, r) => s + r.matches, 0);

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={520} ariaLabel="Stadiums">
      <div className="bcast">
        <div className="rhero blue">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>🏟️</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">Stadiums</div>
            <div className="rs">
              {rows.length > 0 ? `${rows.length} ${rows.length === 1 ? 'ground' : 'grounds'} · ${totalMatches} matches` : 'Grounds you have played at'}
            </div>
          </div>
        </div>

        <div className="grp">
          <input
            className="field"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ground, city, country or club"
            aria-label="Search stadiums"
          />
        </div>

        <div className="chips" style={{ alignItems: 'center' }}>
          {SORTS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`chip${sort === s.id ? ' on' : ''}`}
              onClick={() => setSort(s.id)}
            >
              {s.label}
            </button>
          ))}
          {/* The same ground drifts into several spellings because
              matches.stadium is free OCR text. This opens the review. */}
          <button
            type="button"
            className="chip gold"
            style={{ marginLeft: 'auto' }}
            onClick={() => setDupesOpen(true)}
            title="Find grounds recorded under more than one name"
          >
            🔎 Duplicates
          </button>
        </div>

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
            No grounds recorded yet — stadiums appear here once matches carry one.
          </div>
        ) : visible.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Nothing matches “{query.trim()}”.</div>
        ) : (
          <div className="panel">
            <div className="ph"><span className="pt">Grounds<span className="ct">{visible.length}</span></span></div>
            {visible.map((r) => (
              <button key={r.stadium} type="button" className="rrow" onClick={() => onSelectStadium(r.stadium)}>
                <Thumb row={r} />
                <div className="rmain">
                  <div className="a">{r.stadium}</div>
                  <div className="b">{subtitle(r)}</div>
                </div>
                <span className="score-pill" style={{ background: 'transparent', color: 'var(--ink-2)', fontVariantNumeric: 'tabular-nums' }}>
                  {r.matches} · {r.winRate}%
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <StadiumDuplicatesSheet
        open={dupesOpen}
        onClose={() => setDupesOpen(false)}
        onChanged={refetch}
      />
    </Sheet>
  );
}

/** Photo thumbnail when the ground has one, a neutral tile otherwise. */
function Thumb({ row }: { row: StadiumRow }) {
  const [failed, setFailed] = React.useState(false);
  const box: React.CSSProperties = {
    width: 44,
    height: 44,
    flex: 'none',
    borderRadius: 9,
    overflow: 'hidden',
    background: 'var(--surface-2)',
    border: '1px solid var(--line-soft)',
    display: 'grid',
    placeItems: 'center',
    fontSize: 18,
  };
  if (!row.hasImage || failed) return <div style={box} aria-hidden>🏟️</div>;
  return (
    <div style={box}>
      <img
        src={`/api/stadiums/by-name/${encodeURIComponent(row.stadium)}/image`}
        alt=""
        onError={() => setFailed(true)}
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
    </div>
  );
}

function subtitle(r: StadiumRow): string {
  const place = [r.city, r.country].filter(Boolean).join(', ');
  const cap = r.capacity ? `${r.capacity.toLocaleString()} cap` : null;
  const record = `${r.wins}-${r.draws}-${r.losses}`;
  return [place || null, cap, record].filter(Boolean).join(' · ');
}
