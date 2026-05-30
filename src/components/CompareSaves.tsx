/* ──────────────────────────────────────────────────────────────────────────
   CompareSaves — side-by-side comparison view for 2-4 saves.

   Renders six category cards (Career, Achievements, Style, Players,
   League Performance, Management) with the leader of each row marked
   with a 👑 and gold tint. Columns collapse to stacked blocks on mobile.

   The component is purely presentational: the parent (App.tsx) owns
   fetching of summaries and selection state, and passes them in.

   Aesthetic mirrors LeagueAnalysis.tsx / SeasonStandings.tsx (inline
   styles, dark card).
   ────────────────────────────────────────────────────────────────────── */

import React, { useEffect, useState } from 'react';
import {
  X, Trophy, Activity, Users, BarChart3, Briefcase, Sparkles, RefreshCw, Crown,
} from 'lucide-react';

/* ── Public types ──────────────────────────────────────────────────────── */
export type CompareSummary = {
  save_id: number;
  save_name: string;
  team_name: string | null;
  team_color: string | null;
  is_archived: boolean;
  summary: {
    seasons: number;
    total_matches: number;
    main_league: string | null;
    status: 'active' | 'archived';
  };
  achievements: {
    trophies: Array<{ kind: 'league' | 'cup' | 'european' | 'super_cup'; competition: string; count: number }>;
    best_finish: { position: number; competition: string } | null;
    avg_finish: number | null;
    seasons_to_first_title: number | null;
    best_european_run: string | null;
  };
  style: {
    goals_per_match: number;
    ga_per_match: number;
    avg_xg: number;
    avg_possession: number;
    avg_pass_accuracy: number;
    home_win_pct: number;
    away_win_pct: number;
  };
  players: {
    top_scorer: { name: string; goals: number; apps: number } | null;
    most_apps: { name: string; apps: number } | null;
    most_expensive: { name: string; fee: string | null; from_club: string | null } | null;
    youth_promoted: number;
  };
  league_perf: {
    overall_ppm: number;
    top_zone_ppm: number;
    middle_zone_ppm: number;
    bottom_zone_ppm: number;
    longest_win_streak: number;
  };
  management: {
    avg_transfers_in_per_season: number;
    total_spend_eur: number | null;
    rival_managers_beaten: number;
    tenure_changes: number;
  };
};

export type CompareSaveLite = {
  id: number;
  name: string;
  team_name: string | null;
  team_color: string | null;
  is_archived: number;
};

export type CompareSavesProps = {
  saves: CompareSaveLite[];
  selectedIds: number[];
  summariesById: Record<number, CompareSummary | null>;
  onToggleSelect: (saveId: number) => void;
  onClose: () => void;
  getTeamTheme: (teamName: string | null | undefined, teamColor: string | null | undefined) => { primary: string };
};

/* ── Constants ─────────────────────────────────────────────────────────── */
const GOLD = '#F5B301';
const ZONE_COLOR = { top: '#F5B301', mid: '#3B82C4', bot: '#DC2626' } as const;

/* ── Responsive hook ───────────────────────────────────────────────────── */
function useStackOnMobile(threshold = 880): boolean {
  const [stack, setStack] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < threshold : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setStack(window.innerWidth < threshold);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [threshold]);
  return stack;
}

/* ── Formatters ────────────────────────────────────────────────────────── */
const fmt1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : '–');
const fmt2 = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : '–');
const fmtPct = (n: number) => (Number.isFinite(n) ? `${n.toFixed(0)}%` : '–');
function fmtMoney(eur: number | null): string {
  if (eur === null || !Number.isFinite(eur)) return '—';
  if (eur >= 1_000_000) return `€${(eur / 1_000_000).toFixed(1)}M`;
  if (eur >= 1_000) return `€${(eur / 1_000).toFixed(0)}K`;
  return `€${eur}`;
}

/* ── Row helpers ───────────────────────────────────────────────────────── */
type Direction = 'higher' | 'lower';

function pickWinnerIndices(values: Array<number | null>, dir: Direction): Set<number> {
  const valid = values
    .map((v, i) => ({ v, i }))
    .filter(x => x.v !== null && Number.isFinite(x.v));
  if (valid.length === 0) return new Set();
  const target = dir === 'higher'
    ? Math.max(...valid.map(x => x.v as number))
    : Math.min(...valid.map(x => x.v as number));
  // Don't crown zeros for "higher is better" — nothing to celebrate.
  if (dir === 'higher' && target === 0) return new Set();
  const winners = new Set<number>();
  for (const x of valid) if (x.v === target) winners.add(x.i);
  // If every save tied, no crown.
  if (winners.size === valid.length && valid.length > 1) return new Set();
  return winners;
}

/* ── Row type ──────────────────────────────────────────────────────────── */
type CompareRow = {
  label: string;
  /** display values per selected save (in selection order) */
  display: Array<React.ReactNode>;
  /** raw numeric values for winner calculation; null = ignore that save */
  numeric: Array<number | null>;
  direction: Direction;
};

/* ── A single category card ────────────────────────────────────────────── */
type CategoryCardProps = {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  rows: CompareRow[];
  selectedSaves: Array<{ id: number; label: string; primary: string }>;
  stack: boolean;
};

function CategoryCard({ icon, title, subtitle, rows, selectedSaves, stack }: CategoryCardProps) {
  const colCount = selectedSaves.length;
  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{ background: '#12121c', borderColor: '#1f2937', boxShadow: '0 2px 8px #00000033' }}
    >
      {/* Card head */}
      <div
        className="flex items-start justify-between gap-3 px-4 py-3 border-b"
        style={{ borderColor: '#1f2937', background: '#0f0f18' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex-shrink-0">{icon}</div>
          <div className="min-w-0">
            <div className="text-white font-bold text-sm">{title}</div>
          </div>
        </div>
        <div className="text-[10px] uppercase tracking-widest text-gray-500 text-right hidden sm:block">
          {subtitle}
        </div>
      </div>

      {/* Header row with save names (only on desktop) */}
      {!stack && (
        <div
          className="grid border-b"
          style={{
            gridTemplateColumns: `1.2fr repeat(${colCount}, 1fr)`,
            borderColor: '#1f2937',
            background: 'rgba(255,255,255,0.02)',
          }}
        >
          <div className="px-4 py-2 text-[10px] uppercase tracking-widest text-gray-500 font-semibold">
            Metric
          </div>
          {selectedSaves.map(s => (
            <div key={s.id} className="px-3 py-2 flex items-center gap-2 min-w-0">
              <div
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ background: s.primary }}
              />
              <div className="truncate text-xs font-semibold text-white">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Rows */}
      <div>
        {rows.map((row, i) => {
          const winners = pickWinnerIndices(row.numeric, row.direction);
          if (stack) {
            return (
              <div
                key={i}
                className="px-4 py-3 border-b"
                style={{ borderColor: '#1f2937', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)' }}
              >
                <div className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold mb-2">
                  {row.label}
                </div>
                <div className="flex flex-col gap-1.5">
                  {selectedSaves.map((s, idx) => {
                    const isWinner = winners.has(idx);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                            style={{ background: s.primary }}
                          />
                          <span className="truncate text-xs text-gray-400">{s.label}</span>
                        </div>
                        <div
                          className="text-sm font-semibold flex items-center gap-1.5"
                          style={{ color: isWinner ? GOLD : '#e5e7eb' }}
                        >
                          {row.display[idx]}
                          {isWinner && <Crown className="w-3.5 h-3.5" style={{ color: GOLD }} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }
          return (
            <div
              key={i}
              className="grid border-b"
              style={{
                gridTemplateColumns: `1.2fr repeat(${colCount}, 1fr)`,
                borderColor: '#1f2937',
                background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)',
              }}
            >
              <div className="px-4 py-2.5 text-xs text-gray-400 font-medium flex items-center">
                {row.label}
              </div>
              {selectedSaves.map((s, idx) => {
                const isWinner = winners.has(idx);
                return (
                  <div
                    key={s.id}
                    className="px-3 py-2.5 text-sm font-semibold flex items-center gap-1.5 min-w-0"
                    style={{ color: isWinner ? GOLD : '#e5e7eb' }}
                  >
                    <span className="truncate">{row.display[idx]}</span>
                    {isWinner && <Crown className="w-3.5 h-3.5 flex-shrink-0" style={{ color: GOLD }} />}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Build category rows from summaries ────────────────────────────────── */
function buildSummaryRows(summaries: CompareSummary[]): CompareRow[] {
  return [
    {
      label: 'Seasons',
      display: summaries.map(s => String(s.summary.seasons)),
      numeric: summaries.map(s => s.summary.seasons),
      direction: 'higher',
    },
    {
      label: 'Total matches',
      display: summaries.map(s => String(s.summary.total_matches)),
      numeric: summaries.map(s => s.summary.total_matches),
      direction: 'higher',
    },
    {
      label: 'Main league',
      display: summaries.map(s => s.summary.main_league || '—'),
      numeric: summaries.map(() => null),
      direction: 'higher',
    },
    {
      label: 'Status',
      display: summaries.map(s => (
        <span
          className="inline-block px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider font-bold"
          style={{
            background: s.summary.status === 'active' ? '#10b98122' : '#f59e0b22',
            color: s.summary.status === 'active' ? '#10b981' : '#f59e0b',
          }}
        >
          {s.summary.status}
        </span>
      )),
      numeric: summaries.map(() => null),
      direction: 'higher',
    },
  ];
}

function buildAchievementsRows(summaries: CompareSummary[]): CompareRow[] {
  const trophyTotal = (s: CompareSummary, kind: 'league' | 'cup' | 'european' | 'super_cup') =>
    s.achievements.trophies.filter(t => t.kind === kind).reduce((acc, t) => acc + t.count, 0);

  const trophyPill = (count: number, label: string, color: string) => (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold"
      style={{ background: color + '22', color, border: `1px solid ${color}55` }}
    >
      <Trophy className="w-3 h-3" /> {count} <span className="opacity-70 font-normal">{label}</span>
    </span>
  );

  return [
    {
      label: 'League titles',
      display: summaries.map(s => {
        const n = trophyTotal(s, 'league');
        return n > 0 ? trophyPill(n, 'league', '#F5B301') : '—';
      }),
      numeric: summaries.map(s => trophyTotal(s, 'league')),
      direction: 'higher',
    },
    {
      label: 'Cup titles',
      display: summaries.map(s => {
        const n = trophyTotal(s, 'cup');
        return n > 0 ? trophyPill(n, 'cup', '#a855f7') : '—';
      }),
      numeric: summaries.map(s => trophyTotal(s, 'cup')),
      direction: 'higher',
    },
    {
      label: 'European',
      display: summaries.map(s => {
        const n = trophyTotal(s, 'european');
        return n > 0 ? trophyPill(n, 'european', '#3b82f6') : '—';
      }),
      numeric: summaries.map(s => trophyTotal(s, 'european')),
      direction: 'higher',
    },
    {
      label: 'Super cups',
      display: summaries.map(s => {
        const n = trophyTotal(s, 'super_cup');
        return n > 0 ? trophyPill(n, 'super cup', '#ec4899') : '—';
      }),
      numeric: summaries.map(s => trophyTotal(s, 'super_cup')),
      direction: 'higher',
    },
    {
      label: 'Best league finish',
      display: summaries.map(s => s.achievements.best_finish
        ? `${s.achievements.best_finish.position}${ordinalSuffix(s.achievements.best_finish.position)}`
        : '—'),
      numeric: summaries.map(s => s.achievements.best_finish?.position ?? null),
      direction: 'lower',
    },
    {
      label: 'Avg league finish',
      display: summaries.map(s => s.achievements.avg_finish !== null ? fmt1(s.achievements.avg_finish) : '—'),
      numeric: summaries.map(s => s.achievements.avg_finish),
      direction: 'lower',
    },
    {
      label: 'Seasons to first title',
      display: summaries.map(s => s.achievements.seasons_to_first_title !== null
        ? `S${s.achievements.seasons_to_first_title}` : '—'),
      numeric: summaries.map(s => s.achievements.seasons_to_first_title),
      direction: 'lower',
    },
    {
      label: 'Best European run',
      display: summaries.map(s => s.achievements.best_european_run || '—'),
      numeric: summaries.map(() => null),
      direction: 'higher',
    },
  ];
}

function buildStyleRows(summaries: CompareSummary[]): CompareRow[] {
  return [
    {
      label: 'Goals / match',
      display: summaries.map(s => fmt2(s.style.goals_per_match)),
      numeric: summaries.map(s => s.style.goals_per_match),
      direction: 'higher',
    },
    {
      label: 'Conceded / match',
      display: summaries.map(s => fmt2(s.style.ga_per_match)),
      numeric: summaries.map(s => s.style.ga_per_match),
      direction: 'lower',
    },
    {
      label: 'Avg xG',
      display: summaries.map(s => fmt2(s.style.avg_xg)),
      numeric: summaries.map(s => s.style.avg_xg),
      direction: 'higher',
    },
    {
      label: 'Avg possession',
      display: summaries.map(s => fmtPct(s.style.avg_possession)),
      numeric: summaries.map(s => s.style.avg_possession),
      direction: 'higher',
    },
    {
      label: 'Pass accuracy',
      display: summaries.map(s => fmtPct(s.style.avg_pass_accuracy)),
      numeric: summaries.map(s => s.style.avg_pass_accuracy),
      direction: 'higher',
    },
    {
      label: 'Home win %',
      display: summaries.map(s => fmtPct(s.style.home_win_pct)),
      numeric: summaries.map(s => s.style.home_win_pct),
      direction: 'higher',
    },
    {
      label: 'Away win %',
      display: summaries.map(s => fmtPct(s.style.away_win_pct)),
      numeric: summaries.map(s => s.style.away_win_pct),
      direction: 'higher',
    },
  ];
}

function buildPlayersRows(summaries: CompareSummary[]): CompareRow[] {
  const playerTile = (name: string, sub: string | null) => (
    <div className="flex flex-col leading-tight min-w-0">
      <span className="truncate text-sm font-bold text-white">{name}</span>
      {sub && <span className="text-[10px] text-gray-500 truncate">{sub}</span>}
    </div>
  );
  return [
    {
      label: 'Top scorer',
      display: summaries.map(s => s.players.top_scorer
        ? playerTile(s.players.top_scorer.name, `${s.players.top_scorer.goals} goals · ${s.players.top_scorer.apps} apps`)
        : '—'),
      numeric: summaries.map(s => s.players.top_scorer?.goals ?? null),
      direction: 'higher',
    },
    {
      label: 'Most apps',
      display: summaries.map(s => s.players.most_apps
        ? playerTile(s.players.most_apps.name, `${s.players.most_apps.apps} apps`)
        : '—'),
      numeric: summaries.map(s => s.players.most_apps?.apps ?? null),
      direction: 'higher',
    },
    {
      label: 'Most expensive',
      display: summaries.map(s => s.players.most_expensive
        ? playerTile(s.players.most_expensive.name, [s.players.most_expensive.fee, s.players.most_expensive.from_club].filter(Boolean).join(' · ') || null)
        : '—'),
      numeric: summaries.map(() => null),
      direction: 'higher',
    },
    {
      label: 'Youth promoted',
      display: summaries.map(s => String(s.players.youth_promoted)),
      numeric: summaries.map(s => s.players.youth_promoted),
      direction: 'higher',
    },
  ];
}

function buildLeagueRows(summaries: CompareSummary[]): CompareRow[] {
  const zonePPM = (val: number, zone: 'top' | 'mid' | 'bot') => (
    <span style={{ color: ZONE_COLOR[zone] }} className="font-bold">{fmt2(val)}</span>
  );
  return [
    {
      label: 'Overall PPM',
      display: summaries.map(s => fmt2(s.league_perf.overall_ppm)),
      numeric: summaries.map(s => s.league_perf.overall_ppm),
      direction: 'higher',
    },
    {
      label: 'PPM vs Top zone',
      display: summaries.map(s => zonePPM(s.league_perf.top_zone_ppm, 'top')),
      numeric: summaries.map(s => s.league_perf.top_zone_ppm),
      direction: 'higher',
    },
    {
      label: 'PPM vs Middle zone',
      display: summaries.map(s => zonePPM(s.league_perf.middle_zone_ppm, 'mid')),
      numeric: summaries.map(s => s.league_perf.middle_zone_ppm),
      direction: 'higher',
    },
    {
      label: 'PPM vs Bottom zone',
      display: summaries.map(s => zonePPM(s.league_perf.bottom_zone_ppm, 'bot')),
      numeric: summaries.map(s => s.league_perf.bottom_zone_ppm),
      direction: 'higher',
    },
    {
      label: 'Longest win streak',
      display: summaries.map(s => `${s.league_perf.longest_win_streak}`),
      numeric: summaries.map(s => s.league_perf.longest_win_streak),
      direction: 'higher',
    },
  ];
}

function buildManagementRows(summaries: CompareSummary[]): CompareRow[] {
  return [
    {
      label: 'Avg transfers in / season',
      display: summaries.map(s => fmt1(s.management.avg_transfers_in_per_season)),
      numeric: summaries.map(s => s.management.avg_transfers_in_per_season),
      direction: 'higher',
    },
    {
      label: 'Total spend',
      display: summaries.map(s => fmtMoney(s.management.total_spend_eur)),
      numeric: summaries.map(s => s.management.total_spend_eur),
      direction: 'higher',
    },
    {
      label: 'Rival managers beaten',
      display: summaries.map(s => String(s.management.rival_managers_beaten)),
      numeric: summaries.map(s => s.management.rival_managers_beaten),
      direction: 'higher',
    },
    {
      label: 'Club changes',
      display: summaries.map(s => String(s.management.tenure_changes)),
      numeric: summaries.map(s => s.management.tenure_changes),
      direction: 'higher',
    },
  ];
}

function ordinalSuffix(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

/* ── Main component ────────────────────────────────────────────────────── */
const CompareSaves: React.FC<CompareSavesProps> = ({
  saves, selectedIds, summariesById, onToggleSelect, onClose, getTeamTheme,
}) => {
  const stack = useStackOnMobile();

  // Order selected saves in selection order
  const orderedSelected = selectedIds
    .map(id => saves.find(s => s.id === id))
    .filter((s): s is CompareSaveLite => !!s);

  // A summary may be: undefined (still loading), an object with __error (failed),
  // or a valid CompareSummary. Separate the three.
  const erroredSaves = orderedSelected
    .map(s => ({ save: s, summary: summariesById[s.id] as any }))
    .filter(x => x.summary && x.summary.__error);
  const selectedSummaries = orderedSelected
    .map(s => summariesById[s.id])
    .filter((x): x is CompareSummary => !!x && !(x as any).__error);

  const stillFetching = orderedSelected.length - selectedSummaries.length - erroredSaves.length;
  const loading = stillFetching > 0;

  const headers = orderedSelected.map(s => ({
    id: s.id,
    label: s.team_name || s.name,
    primary: getTeamTheme(s.team_name, s.team_color).primary,
  }));

  return (
    <div className="mt-6 space-y-4">
      {/* Header */}
      <div
        className="flex items-center justify-between rounded-2xl border px-4 py-3"
        style={{ background: '#12121c', borderColor: '#1f2937' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)' }}
          >
            <BarChart3 className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-white font-bold text-base">Compare Saves</div>
            <div className="text-[11px] text-gray-500">
              {orderedSelected.length} of 4 selected · pick 2–4 saves below
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg border text-xs font-semibold text-gray-300 hover:text-white hover:bg-white/5 transition-colors flex items-center gap-1.5"
          style={{ borderColor: '#374151' }}
        >
          <X className="w-3.5 h-3.5" /> Done
        </button>
      </div>

      {/* Picker chips */}
      <div className="flex flex-wrap gap-2">
        {saves.map(save => {
          const isSelected = selectedIds.includes(save.id);
          const tp = getTeamTheme(save.team_name, save.team_color).primary;
          const disabled = !isSelected && selectedIds.length >= 4;
          return (
            <button
              key={save.id}
              onClick={() => onToggleSelect(save.id)}
              disabled={disabled}
              className="px-3 py-1.5 rounded-full border text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background: isSelected ? tp + '22' : 'transparent',
                borderColor: isSelected ? tp : '#374151',
                color: isSelected ? '#ffffff' : '#9ca3af',
              }}
              title={save.team_name ? `${save.name} · ${save.team_name}` : save.name}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: tp }}
              />
              <span className="truncate max-w-[160px]">{save.team_name || save.name}</span>
              <span className="opacity-50 text-[10px]">· {save.name}</span>
            </button>
          );
        })}
      </div>

      {/* Error state — at least one save failed to load */}
      {erroredSaves.length > 0 && (
        <div className="py-4 px-4 mb-3 text-xs rounded-2xl border" style={{ background: 'rgba(248,113,113,0.06)', borderColor: 'rgba(248,113,113,0.3)', color: '#FCA5A5' }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Couldn't load comparison data for {erroredSaves.length} save{erroredSaves.length > 1 ? 's' : ''}:</div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {erroredSaves.map(({ save, summary }) => (
              <li key={save.id}><strong>{save.team_name || save.name}</strong> — {summary.__error}</li>
            ))}
          </ul>
          <div style={{ marginTop: 6, opacity: 0.8 }}>Try reloading the page, or check the server logs for [compare-summary] errors.</div>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="flex items-center justify-center py-12 text-gray-500 text-sm rounded-2xl border" style={{ background: '#12121c', borderColor: '#1f2937' }}>
          <RefreshCw className="w-4 h-4 animate-spin mr-2" /> Loading comparison data...
        </div>
      )}

      {/* Cards */}
      {!loading && selectedSummaries.length >= 2 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <CategoryCard
            icon={<Sparkles className="w-4 h-4" style={{ color: '#3b82f6' }} />}
            title="Career summary"
            subtitle="At a glance"
            rows={buildSummaryRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
          <CategoryCard
            icon={<Trophy className="w-4 h-4" style={{ color: GOLD }} />}
            title="Achievements"
            subtitle="Silverware"
            rows={buildAchievementsRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
          <CategoryCard
            icon={<Activity className="w-4 h-4" style={{ color: '#10b981' }} />}
            title="Playing style"
            subtitle="Per-match averages"
            rows={buildStyleRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
          <CategoryCard
            icon={<Users className="w-4 h-4" style={{ color: '#a855f7' }} />}
            title="Signature players"
            subtitle="Squad headlines"
            rows={buildPlayersRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
          <CategoryCard
            icon={<BarChart3 className="w-4 h-4" style={{ color: '#3B82C4' }} />}
            title="League performance"
            subtitle="Points per match by zone"
            rows={buildLeagueRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
          <CategoryCard
            icon={<Briefcase className="w-4 h-4" style={{ color: '#ec4899' }} />}
            title="Management style"
            subtitle="Transfers & tenure"
            rows={buildManagementRows(selectedSummaries)}
            selectedSaves={headers}
            stack={stack}
          />
        </div>
      )}
    </div>
  );
};

export default CompareSaves;
