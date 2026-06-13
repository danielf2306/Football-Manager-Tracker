import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useFetch } from '../hooks/useFetch';
import {
  AdvancedStatPerSeasonSheet,
  type AdvancedMetricKey,
} from './AdvancedStatPerSeasonSheet';

/* ──────────────────────────────────────────────────────────────────────────
   CareerSummaryView — the All-Stats body of the Home tab.

   Visible by default per user direction:
     • Headline KPI grid
     • Trophy cabinet
     • Search across all seasons of this save

   Collapsed behind Show-more:
     • Advanced stats — 6 marquee rows visible, 11 behind "Show more".
       Tapping a row opens AdvancedStatPerSeasonSheet for that single
       metric across every season.

   Subsequent waves add League PPM, By competition, Streaks, leaderboards,
   transfers, season-by-season, rivals, clutch, partnerships, and stadium
   records.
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
  advanced?: AdvancedSnapshot | null;
};

type AdvancedSnapshot = Partial<Record<AdvancedMetricKey, number | null>>;

type HofTrophy = { years: string[]; fmYears: string[]; name?: string };
type HofResponse = {
  totalTrophies?: number;
  trophies?: Record<string, HofTrophy>;
};

export type CareerSummaryViewProps = {
  saveId: number;
  teamName: string | null;
  /** Cached career stats already fetched by HomeView for the hero sub-line.
   *  Pass them in so we don't double-fetch the same endpoint. */
  career: CareerStats | null;
  loading?: boolean;
  /** Called when the user taps a player name (search results, future
   *  leaderboards). Mirrors the existing player-select callback wiring
   *  the rest of the home tab uses. */
  onSelectPlayer?: (name: string) => void;
};

export function CareerSummaryView({
  saveId,
  teamName,
  career,
  loading = false,
  onSelectPlayer,
}: CareerSummaryViewProps) {
  const hofUrl = teamName
    ? `/api/hall-of-fame/${encodeURIComponent(teamName)}?saveId=${saveId}`
    : null;
  const { data: hof } = useFetch<HofResponse>(hofUrl, {
    persistKey: hofUrl ?? undefined,
  });

  if (loading && !career) {
    return (
      <KpiTile>
        <EmptyState
          icon={<span>🏆</span>}
          title="Crunching the all-time numbers…"
          description="One moment while we sum every match in this save."
        />
      </KpiTile>
    );
  }

  if (!career || !career.total_matches) {
    return (
      <KpiTile>
        <EmptyState
          icon={<span>🏆</span>}
          title="No matches yet"
          description="Upload your first Football Manager screenshots to start building this save's all-time picture."
        />
      </KpiTile>
    );
  }

  const winRate =
    career.total_matches && career.total_matches > 0
      ? (((career.wins ?? 0) / career.total_matches) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="space-y-4 md:space-y-5">
      <HeadlineGrid career={career} winRate={winRate} />
      <AdvancedStatsSection
        saveId={saveId}
        advanced={career.advanced ?? null}
      />
      <TrophyCabinet
        trophies={hof?.trophies ?? null}
        totalTrophies={hof?.totalTrophies ?? null}
      />
      <PlayerSearch saveId={saveId} onSelect={onSelectPlayer} />
      {/* Wave 3+ slot in below:
          • League PPM · By competition · Streaks
          • Leaderboards · Transfers · Season-by-season
          • Rivals · Clutch · Partnerships · Stadium records */}
    </div>
  );
}

/* ─── Headline ─────────────────────────────────────────────────────────── */

function HeadlineGrid({
  career,
  winRate,
}: {
  career: CareerStats;
  winRate: string;
}) {
  return (
    <section>
      <LabelTiny className="mb-2">Headline</LabelTiny>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <BigTile label="Matches" value={career.total_matches ?? 0} />
        <BigTile label="Wins" value={career.wins ?? 0} tone="team" />
      </div>
      <div className="grid grid-cols-4 gap-2 mb-2">
        <SmallTile label="Drawn" value={career.draws ?? 0} />
        <SmallTile label="Lost" value={career.losses ?? 0} tone="loss" />
        <SmallTile label="CS" value={career.clean_sheets ?? 0} tone="team" />
        <SmallTile label="Win %" value={winRate} tone="team" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <BigTile label="Goals for" value={career.goals_for ?? 0} />
        <BigTile
          label="Goals against"
          value={career.goals_against ?? 0}
          tone="loss"
        />
      </div>
    </section>
  );
}

function BigTile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
}) {
  return (
    <KpiTile>
      <p className="text-[10px] text-gray-500 uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-2xl font-bold tabular-nums mt-1 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-rose-400'
              : 'text-white')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

function SmallTile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team' | 'loss';
}) {
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] text-gray-500 uppercase tracking-widest">
        {label}
      </p>
      <p
        className={
          'text-base md:text-lg font-bold tabular-nums mt-0.5 ' +
          (tone === 'team'
            ? 'team-text'
            : tone === 'loss'
              ? 'text-rose-400'
              : 'text-white')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

/* ─── Advanced stats ──────────────────────────────────────────────────── */

type AdvancedRow = {
  key: AdvancedMetricKey;
  label: string;
  /** unit appended to the value when present. */
  unit?: string;
  /** Highlight the value with the team accent (marquee metrics). */
  team?: boolean;
  /** Hidden behind Show-more by default — false = visible. */
  hidden?: boolean;
};

// Order matches the visible/hidden split documented in the roadmap.
const ADVANCED_ROWS: AdvancedRow[] = [
  { key: 'avg_possession', label: 'Possession', unit: '%', team: true },
  { key: 'avg_xg', label: 'xG / match' },
  { key: 'avg_shot_conversion', label: 'Shot conversion', unit: '%', team: true },
  { key: 'avg_pass_accuracy', label: 'Pass accuracy', unit: '%', team: true },
  { key: 'avg_shots_on_target', label: 'On target / match' },
  { key: 'penalties_scored', label: 'Penalties scored', team: true },
  // Hidden by default — flipped on with Show more.
  { key: 'avg_oppda', label: 'OPPDA', hidden: true },
  { key: 'shots_on_target_pct', label: 'Shots on target', unit: '%', hidden: true, team: true },
  { key: 'crossing_accuracy', label: 'Crossing accuracy', unit: '%', hidden: true },
  { key: 'avg_shots', label: 'Shots / match', hidden: true },
  { key: 'avg_corners', label: 'Corners / match', hidden: true },
  { key: 'avg_ccc', label: 'Clear-cut chances', hidden: true },
  { key: 'avg_final_third', label: 'Final-third passes', hidden: true },
  { key: 'avg_fouls', label: 'Fouls / match', hidden: true },
  { key: 'avg_offsides', label: 'Offsides / match', hidden: true },
  { key: 'avg_woodwork', label: 'Woodwork / match', hidden: true },
  { key: 'own_goals', label: 'Own goals', hidden: true },
];

function formatAdvanced(row: AdvancedRow, value: number | null | undefined): string {
  if (value == null) return '–';
  if (row.key === 'avg_xg' || row.key === 'avg_oppda' || row.key === 'avg_woodwork') {
    return `${value.toFixed(2)}${row.unit ?? ''}`;
  }
  if (
    row.key === 'penalties_scored' ||
    row.key === 'penalties_won' ||
    row.key === 'own_goals'
  ) {
    return String(Math.round(value));
  }
  return `${value.toFixed(1)}${row.unit ?? ''}`;
}

function AdvancedStatsSection({
  saveId,
  advanced,
}: {
  saveId: number;
  advanced: AdvancedSnapshot | null;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const [tappedKey, setTappedKey] = React.useState<AdvancedMetricKey | null>(null);

  if (!advanced) return null;

  const hiddenCount = ADVANCED_ROWS.filter((r) => r.hidden).length;
  const visibleRows = ADVANCED_ROWS.filter((r) => expanded || !r.hidden);

  const tapped = tappedKey
    ? ADVANCED_ROWS.find((r) => r.key === tappedKey)
    : null;

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Advanced stats</LabelTiny>
        <p className="text-[10px] text-gray-500">tap a row · per-season</p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {visibleRows.map((row) => (
            <li key={row.key}>
              <button
                type="button"
                onClick={() => setTappedKey(row.key)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <span className="text-xs text-gray-400 uppercase tracking-wider font-semibold">
                  {row.label}
                </span>
                <span
                  className={
                    'text-sm font-bold tabular-nums ' +
                    (row.team ? 'team-text' : 'text-white')
                  }
                >
                  {formatAdvanced(row, advanced[row.key])}
                  <span className="text-gray-600 ml-1.5 text-xs">→</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full px-3 py-2.5 border-t border-[#1f2030] text-[10px] uppercase tracking-widest font-semibold text-gray-500 hover:text-white"
        >
          {expanded ? 'Show less' : `Show ${hiddenCount} more ▾`}
        </button>
      </KpiTile>

      <AdvancedStatPerSeasonSheet
        open={tapped !== null && tapped !== undefined}
        saveId={saveId}
        metricKey={tappedKey}
        metricLabel={tapped?.label ?? ''}
        unit={tapped?.unit}
        onClose={() => setTappedKey(null)}
      />
    </section>
  );
}

/* ─── Trophy cabinet ──────────────────────────────────────────────────── */

const TROPHY_NAME_FALLBACK: Record<string, string> = {
  trophy_league: "Ligat Ha'Al",
  trophy_cup: 'State Cup',
  trophy_toto: 'Toto Cup',
  trophy_super: 'Super Cup',
};

function TrophyCabinet({
  trophies,
  totalTrophies,
}: {
  trophies: Record<string, HofTrophy> | null;
  totalTrophies: number | null;
}) {
  const rows = React.useMemo(() => {
    if (!trophies) return [] as Array<{ key: string; name: string; total: number }>;
    return Object.entries(trophies)
      .map(([key, t]) => {
        const fallback = TROPHY_NAME_FALLBACK[key] ?? key.replace(/^trophy_/, '').replace(/_/g, ' ');
        const name = t.name ?? fallback;
        const total = (t.years?.length ?? 0) + (t.fmYears?.length ?? 0);
        return { key, name, total };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [trophies]);

  if (rows.length === 0) return null;

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>Trophy cabinet</LabelTiny>
        <p className="text-[10px] text-gray-500">
          {totalTrophies ?? rows.reduce((acc, r) => acc + r.total, 0)} titles
        </p>
      </div>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {rows.map((row) => (
            <li
              key={row.key}
              className="flex items-center gap-3 px-3 py-2.5"
            >
              <span
                className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold tabular-nums"
                style={{
                  background: 'rgba(251,191,36,0.10)',
                  border: '1px solid rgba(251,191,36,0.30)',
                  color: '#fbbf24',
                }}
              >
                {row.total}
              </span>
              <p className="flex-1 text-sm text-white font-semibold truncate">
                {row.name}
              </p>
              <span className="text-[10px] text-gray-500 uppercase tracking-widest">
                {row.total === 1 ? '× 1' : `× ${row.total}`}
              </span>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Player search ───────────────────────────────────────────────────── */

type SearchPlayer = {
  id: number;
  name: string;
  position: string | null;
  apps?: number;
  goals?: number;
};

function PlayerSearch({
  saveId,
  onSelect,
}: {
  saveId: number;
  onSelect?: (name: string) => void;
}) {
  const [query, setQuery] = React.useState('');
  const trimmed = query.trim();
  const url =
    trimmed.length >= 2
      ? `/api/saves/${saveId}/players/search?q=${encodeURIComponent(trimmed)}`
      : null;
  const { data, loading } = useFetch<{ players: SearchPlayer[] }>(url);

  return (
    <section>
      <LabelTiny className="mb-2">Search players</LabelTiny>
      <div className="bg-[#0c0c14] border border-[#1f2030] rounded-xl px-3 py-2 flex items-center gap-2">
        <span className="text-gray-500 text-sm" aria-hidden="true">⌕</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search players across all seasons…"
          className="flex-1 bg-transparent border-none outline-none text-sm text-white placeholder-gray-600"
        />
      </div>
      {trimmed.length >= 2 && (
        <KpiTile noPadding className="overflow-hidden mt-2">
          {loading && !data ? (
            <p className="text-center text-[11px] text-gray-500 py-4">
              Searching…
            </p>
          ) : !data || data.players.length === 0 ? (
            <p className="text-center text-[11px] text-gray-500 py-4">
              No players match "{trimmed}".
            </p>
          ) : (
            <ul className="divide-y divide-[#1f2030]">
              {data.players.slice(0, 8).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(p.name)}
                    className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.02] transition-colors"
                  >
                    <span className="shrink-0 w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-[9px] font-bold bg-[#1f2030] text-gray-300">
                      {p.position ?? '–'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white truncate">{p.name}</p>
                      {(p.apps != null || p.goals != null) && (
                        <p className="text-[10px] text-gray-500">
                          {p.apps != null ? `${p.apps} apps` : null}
                          {p.apps != null && p.goals != null ? ' · ' : null}
                          {p.goals != null ? `${p.goals} goals` : null}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </KpiTile>
      )}
    </section>
  );
}
