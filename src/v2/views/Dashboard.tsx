import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ClubBadge } from '@/src/components/ui/ClubBadge';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { useFetch } from '../hooks/useFetch';
import type { Save } from '../types/api';

/* ──────────────────────────────────────────────────────────────────────────
   Dashboard — the home screen of a save.

   Layout (matching `dashboard-v1-final.html`):
   - Header with save + season pickers and the active club badge
   - 8-tile season summary KPI grid (form + xG metrics + possession metrics)
   - Streaks strip
   - Top scorers (3) and Recent matches (5), side by side on desktop
   ────────────────────────────────────────────────────────────────────── */

type Match = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away';
  created_at?: string;
};

type Player = {
  id: number;
  name: string;
  goals: number;
  assists: number;
  appearances?: number;
  apps?: number;
  shirt_number?: number | null;
};

type TeamStats = {
  matches_played: number;
  goals_for: number;
  goals_against: number;
  average_possession: string;
  xg: string;
  oppda: string;
  shot_conversion: string;
};

type Streaks = {
  overallWinStreak: number;
  cleanSheetStreak: number;
  unbeatenStreak: number;
  scoringStreak: number;
  bestOverallWinStreak: number;
};

type SeasonStats = {
  teamStats: TeamStats | null;
  playerStats: Player[];
  matches: Match[];
  streaks: Streaks;
  seasonTrophies: Array<{ id: number; trophy_name: string }>;
};

type SeasonSummary = { id: number; name: string };

export type DashboardProps = {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
};

export function Dashboard({ saves, activeSave, onActiveSaveChange }: DashboardProps) {
  const seasonsUrl = activeSave ? `/api/seasons?saveId=${activeSave.id}` : null;
  const { data: seasons } = useFetch<SeasonSummary[]>(seasonsUrl);

  // Track the active season independently of the save. When the save changes
  // (or seasons load for the first time), default to the most recent one
  // returned by the server (it sorts descending).
  const [activeSeasonId, setActiveSeasonId] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (seasons && seasons.length > 0) {
      setActiveSeasonId((current) =>
        current && seasons.some((s) => s.id === current) ? current : seasons[0].id
      );
    } else {
      setActiveSeasonId(null);
    }
  }, [seasons]);

  const activeSeason = seasons?.find((s) => s.id === activeSeasonId) ?? null;
  const statsUrl = activeSeasonId ? `/api/seasons/${activeSeasonId}/stats` : null;
  const { data: stats, loading: statsLoading } = useFetch<SeasonStats>(statsUrl);

  const sortedMatches = React.useMemo(
    () => sortMatchesByDateDesc(stats?.matches ?? []),
    [stats?.matches]
  );

  return (
    <main className="max-w-6xl mx-auto px-4 md:px-6 py-6 pb-24">
      <DashboardHeader
        saves={saves}
        activeSave={activeSave}
        onActiveSaveChange={onActiveSaveChange}
        seasons={seasons ?? []}
        activeSeason={activeSeason}
        onActiveSeasonChange={setActiveSeasonId}
      />

      {!activeSave ? (
        <KpiTile className="mt-6">
          <EmptyState
            icon={<span>📁</span>}
            title="Pick a save"
            description="Choose one of your FM saves from the selector above to see its season summary."
          />
        </KpiTile>
      ) : !activeSeason ? (
        <KpiTile className="mt-6">
          <EmptyState
            icon={<span>📅</span>}
            title="No seasons yet for this save"
            description="Create a season in the legacy app, then come back here to see it summarized."
          />
        </KpiTile>
      ) : statsLoading && !stats ? (
        <DashboardSkeleton />
      ) : (
        <>
          {stats?.seasonTrophies && stats.seasonTrophies.length > 0 && (
            <TrophiesStrip trophies={stats.seasonTrophies} />
          )}

          <KpiGridSection teamStats={stats?.teamStats ?? null} matches={sortedMatches} />

          <StreaksStrip streaks={stats?.streaks} />

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <TopScorersSection players={stats?.playerStats ?? []} />
            <RecentMatchesSection matches={sortedMatches} />
          </div>
        </>
      )}
    </main>
  );
}

/* ─── Sorting helper ──────────────────────────────────────────────────── */

function sortMatchesByDateDesc(matches: Match[]): Match[] {
  // Server returns ASC by match_date (oldest first); for "recent" sections
  // we want the newest at the top. Matches without a date fall back to id
  // (newer rows have higher ids), so date-less seasons still order sensibly.
  return [...matches].sort((a, b) => {
    const ad = a.match_date ?? '';
    const bd = b.match_date ?? '';
    if (ad === bd) return b.id - a.id;
    return bd.localeCompare(ad);
  });
}

/* ─── Header ──────────────────────────────────────────────────────────── */

function DashboardHeader({
  saves,
  activeSave,
  onActiveSaveChange,
  seasons,
  activeSeason,
  onActiveSeasonChange,
}: {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
  seasons: SeasonSummary[];
  activeSeason: SeasonSummary | null;
  onActiveSeasonChange: (id: number) => void;
}) {
  return (
    <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <ClubBadge size="lg" />
        <div className="min-w-0">
          <LabelTiny>FM Tracker</LabelTiny>
          <h1 className="text-xl font-bold text-white truncate">
            {activeSave?.team_name ?? activeSave?.name ?? 'Pick a save'}
          </h1>
          {activeSeason && (
            <p className="text-[11px] text-gray-500 truncate">{activeSeason.name}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {saves.length > 1 && (
          <PickerSelect
            label="Save"
            value={activeSave?.id ?? ''}
            onChange={(v) => onActiveSaveChange(Number(v))}
            options={saves.map((s) => ({
              value: s.id,
              label: s.team_name ? `${s.team_name} — ${s.name}` : s.name,
            }))}
          />
        )}
        {seasons.length > 0 && (
          <PickerSelect
            label="Season"
            value={activeSeason?.id ?? ''}
            onChange={(v) => onActiveSeasonChange(Number(v))}
            options={seasons.map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
      </div>
    </header>
  );
}

function PickerSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: number | string;
  onChange: (v: string) => void;
  options: Array<{ value: number | string; label: string }>;
}) {
  return (
    <label className="flex items-center gap-2 bg-[#0a0a15] border border-[#1f2030] rounded-lg pl-3 pr-1 py-1">
      <span className="text-[9px] uppercase tracking-widest text-gray-500 font-semibold">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent text-sm text-white py-1 focus:outline-none cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-[#0a0a15]">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ─── Trophies strip ──────────────────────────────────────────────────── */

function TrophiesStrip({ trophies }: { trophies: Array<{ id: number; trophy_name: string }> }) {
  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Trophies this season</LabelTiny>
      <div className="flex flex-wrap gap-2">
        {trophies.map((t) => (
          <span
            key={t.id}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold"
            style={{
              background: 'rgba(251,191,36,0.10)',
              borderColor: 'rgba(251,191,36,0.35)',
              color: '#fbbf24',
            }}
          >
            <span>🏆</span> {t.trophy_name}
          </span>
        ))}
      </div>
    </section>
  );
}

/* ─── KPI grid ────────────────────────────────────────────────────────── */

function KpiGridSection({
  teamStats,
  matches,
}: {
  teamStats: TeamStats | null;
  matches: Match[];
}) {
  // Wins/draws/losses come from the matches list (the server doesn't pre-roll
  // them on this endpoint). Falls through to a friendlier empty state when
  // the season has no matches yet.
  const form = React.useMemo(() => {
    let w = 0;
    let d = 0;
    let l = 0;
    for (const m of matches) {
      if (m.goals_for > m.goals_against) w++;
      else if (m.goals_for === m.goals_against) d++;
      else l++;
    }
    return { w, d, l, points: w * 3 + d };
  }, [matches]);

  if (matches.length === 0) {
    return (
      <KpiTile className="mt-6">
        <EmptyState
          icon={<span>⚽</span>}
          title="No matches yet"
          description="Upload a Football Manager screenshot in the legacy app to see this season come to life."
        />
      </KpiTile>
    );
  }

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Season summary</LabelTiny>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <KpiCard label="Matches" value={form.w + form.d + form.l} />
        <KpiCard label="Wins" value={form.w} tone="team" />
        <KpiCard label="W–D–L" value={`${form.w}-${form.d}-${form.l}`} small />
        <KpiCard label="Points" value={form.points} tone="team" />
        <KpiCard
          label="Goals"
          value={`${teamStats?.goals_for ?? form.w * 0}–${teamStats?.goals_against ?? form.l * 0}`}
          small
        />
        <KpiCard label="Possession" value={`${teamStats?.average_possession ?? '0.0'}%`} small />
        <KpiCard label="xG / match" value={teamStats?.xg ?? '0.00'} small />
        <KpiCard
          label="Conversion"
          value={teamStats?.shot_conversion ? `${teamStats.shot_conversion}%` : '0%'}
          small
        />
      </div>
    </section>
  );
}

function KpiCard({
  label,
  value,
  tone = 'default',
  small = false,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  small?: boolean;
}) {
  return (
    <KpiTile>
      <p className="text-[10px] text-gray-500 uppercase tracking-wider">{label}</p>
      <p
        className={
          (small ? 'text-base' : 'text-2xl') +
          ' font-bold tabular-nums mt-1 ' +
          (tone === 'team' ? 'team-text' : 'text-white')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}

/* ─── Streaks ─────────────────────────────────────────────────────────── */

function StreaksStrip({ streaks }: { streaks?: Streaks }) {
  if (!streaks) return null;

  const items: Array<{ label: string; value: number; emoji: string }> = [
    { label: 'Win streak', value: streaks.overallWinStreak, emoji: '🔥' },
    { label: 'Unbeaten', value: streaks.unbeatenStreak, emoji: '🛡️' },
    { label: 'Scoring', value: streaks.scoringStreak, emoji: '⚽' },
    { label: 'Clean sheets', value: streaks.cleanSheetStreak, emoji: '🧤' },
  ];

  // Hide the section when nothing's running yet (avoids a row of zeros).
  if (items.every((i) => !i.value)) return null;

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Current streaks</LabelTiny>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {items.map((i) => (
          <KpiTile key={i.label} className="flex items-center gap-3">
            <span className="text-xl">{i.emoji}</span>
            <div className="flex-1">
              <p className="text-[10px] text-gray-500 uppercase tracking-wider">{i.label}</p>
              <p
                className={
                  'text-xl font-bold tabular-nums ' +
                  (i.value > 0 ? 'team-text' : 'text-gray-500')
                }
              >
                {i.value}
              </p>
            </div>
          </KpiTile>
        ))}
      </div>
    </section>
  );
}

/* ─── Top scorers ─────────────────────────────────────────────────────── */

function TopScorersSection({ players }: { players: Player[] }) {
  const top = React.useMemo(
    () =>
      [...players]
        .filter((p) => (p.goals ?? 0) > 0)
        .sort((a, b) => b.goals - a.goals || b.assists - a.assists)
        .slice(0, 5),
    [players]
  );

  if (top.length === 0) {
    return (
      <section>
        <LabelTiny className="mb-2">Top scorers</LabelTiny>
        <KpiTile>
          <p className="text-xs text-gray-500 text-center py-3">No goals yet this season.</p>
        </KpiTile>
      </section>
    );
  }

  return (
    <section>
      <LabelTiny className="mb-2">Top scorers</LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {top.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-4 text-center text-xs font-bold text-gray-500">{i + 1}</span>
              <ShirtNumber number={p.shirt_number ?? '–'} size="sm" tone={i === 0 ? 'team' : 'muted'} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white truncate">{p.name}</p>
                <p className="text-[10px] text-gray-500">
                  {p.appearances ?? p.apps ?? '–'} apps · {p.assists} assists
                </p>
              </div>
              <p className="text-base font-bold team-text tabular-nums">{p.goals}</p>
            </li>
          ))}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Recent matches ──────────────────────────────────────────────────── */

function RecentMatchesSection({ matches }: { matches: Match[] }) {
  const recent = matches.slice(0, 5);

  if (recent.length === 0) {
    return (
      <section>
        <LabelTiny className="mb-2">Recent matches</LabelTiny>
        <KpiTile>
          <p className="text-xs text-gray-500 text-center py-3">No matches yet.</p>
        </KpiTile>
      </section>
    );
  }

  return (
    <section>
      <LabelTiny className="mb-2">Recent matches</LabelTiny>
      <div className="space-y-2">
        {recent.map((m) => {
          const result =
            m.goals_for > m.goals_against ? 'W' : m.goals_for === m.goals_against ? 'D' : 'L';
          return (
            <KpiTile
              key={m.id}
              className="flex items-center gap-3 !py-3 cursor-pointer hover:border-[#2a2a3a] transition-colors"
              title="Match details coming soon"
            >
              <ResultPill result={result} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white truncate">
                  <span className="tabular-nums">
                    {m.goals_for}–{m.goals_against}
                  </span>{' '}
                  {m.venue === 'home' ? 'vs' : '@'} {m.opponent}
                </p>
                <p className="text-[10px] text-gray-500 truncate">
                  {m.competition}
                  {m.match_date && ` · ${formatDate(m.match_date)}`}
                </p>
              </div>
            </KpiTile>
          );
        })}
      </div>
    </section>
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

function formatDate(iso: string): string {
  // Accepts YYYY-MM-DD or full ISO; falls back to the input on bad data.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

/* ─── Loading skeleton ────────────────────────────────────────────────── */

function DashboardSkeleton() {
  return (
    <div className="mt-6 space-y-4 animate-pulse">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <KpiTile key={i}>
            <div className="h-3 w-16 bg-gray-800 rounded mb-2" />
            <div className="h-7 w-12 bg-gray-800 rounded" />
          </KpiTile>
        ))}
      </div>
    </div>
  );
}
