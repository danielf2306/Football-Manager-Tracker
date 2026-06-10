import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ClubBadge } from '@/src/components/ui/ClubBadge';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useFetch } from '../hooks/useFetch';
import type { Save } from '../types/api';

/* ──────────────────────────────────────────────────────────────────────────
   Dashboard — first v2 view, the home screen of a save.

   This commit ships the skeleton: header (save picker + current club),
   recent matches placeholder, headline KPI grid placeholder. Each section
   will be filled out in follow-up commits, matching the approved mockup
   (`dashboard-v1-final.html` — Option B + Recent Matches Direction 2).
   ────────────────────────────────────────────────────────────────────── */

export type DashboardProps = {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
};

type SeasonStats = {
  matches: Array<{
    id: number;
    opponent: string;
    competition: string;
    goals_for: number;
    goals_against: number;
    match_date: string | null;
    venue: 'home' | 'away';
  }>;
  // Plenty more fields — but the Dashboard skeleton only needs match counts
  // and the most recent results. Extend as we wire each section.
};

export function Dashboard({ saves, activeSave, onActiveSaveChange }: DashboardProps) {
  // For now we ask the legacy endpoint for the *latest* season belonging to
  // the active save. Replacing this with a dedicated /api/saves/:id/dashboard
  // endpoint is a follow-up task.
  const seasonsUrl = activeSave ? `/api/seasons?saveId=${activeSave.id}` : null;
  const { data: seasons } = useFetch<Array<{ id: number; name: string }>>(seasonsUrl);
  const latestSeason = seasons && seasons.length > 0 ? seasons[0] : null;

  const statsUrl = latestSeason ? `/api/seasons/${latestSeason.id}/stats` : null;
  const { data: stats } = useFetch<SeasonStats>(statsUrl);

  return (
    <main className="max-w-6xl mx-auto px-4 md:px-6 py-6">
      <DashboardHeader
        saves={saves}
        activeSave={activeSave}
        onActiveSaveChange={onActiveSaveChange}
        seasonName={latestSeason?.name ?? null}
      />

      <div className="mt-6 grid gap-4 md:grid-cols-[2fr_1fr]">
        <RecentMatchesSection matches={stats?.matches ?? []} />
        <HeadlineKpisSection matches={stats?.matches ?? []} />
      </div>
    </main>
  );
}

/* ─── Header ──────────────────────────────────────────────────────────── */

function DashboardHeader({
  saves,
  activeSave,
  onActiveSaveChange,
  seasonName,
}: {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
  seasonName: string | null;
}) {
  return (
    <header className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <ClubBadge size="lg" />
        <div className="min-w-0">
          <LabelTiny>FM Tracker</LabelTiny>
          <h1 className="text-xl font-bold text-white truncate">
            {activeSave?.team_name ?? 'Pick a save'}
            {seasonName && (
              <span className="text-gray-500 font-normal"> · {seasonName}</span>
            )}
          </h1>
        </div>
      </div>

      {saves.length > 1 && (
        <select
          value={activeSave?.id ?? ''}
          onChange={(e) => onActiveSaveChange(Number(e.target.value))}
          className="bg-[#0a0a15] border border-[#1f2030] rounded-lg text-sm text-white py-2 px-3"
        >
          {saves.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
    </header>
  );
}

/* ─── Recent matches ──────────────────────────────────────────────────── */

function RecentMatchesSection({ matches }: { matches: SeasonStats['matches'] }) {
  const recent = matches.slice(0, 5);

  if (recent.length === 0) {
    return (
      <KpiTile>
        <EmptyState
          icon={<span>⚽</span>}
          title="No matches yet"
          description="Upload an FM screenshot to start tracking this season."
        />
      </KpiTile>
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
              className="flex items-center gap-3 !py-3"
            >
              <ResultPill result={result} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white truncate">
                  {m.goals_for}–{m.goals_against} {m.venue === 'home' ? 'vs' : '@'} {m.opponent}
                </p>
                <p className="text-[10px] text-gray-500 truncate">
                  {m.competition}
                  {m.match_date && ` · ${m.match_date}`}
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
      className={`shrink-0 w-7 h-7 rounded-md border text-xs font-bold flex items-center justify-center ${styles[result]}`}
    >
      {result}
    </span>
  );
}

/* ─── Headline KPIs ───────────────────────────────────────────────────── */

function HeadlineKpisSection({ matches }: { matches: SeasonStats['matches'] }) {
  const stats = React.useMemo(() => {
    const wins = matches.filter((m) => m.goals_for > m.goals_against).length;
    const draws = matches.filter((m) => m.goals_for === m.goals_against).length;
    const losses = matches.filter((m) => m.goals_for < m.goals_against).length;
    const goalsFor = matches.reduce((s, m) => s + m.goals_for, 0);
    const goalsAgainst = matches.reduce((s, m) => s + m.goals_against, 0);
    return { wins, draws, losses, goalsFor, goalsAgainst, total: matches.length };
  }, [matches]);

  return (
    <section>
      <LabelTiny className="mb-2">Season summary</LabelTiny>
      <div className="grid grid-cols-2 gap-2">
        <KpiTile>
          <p className="text-[10px] text-gray-500 uppercase">Matches</p>
          <p className="text-2xl font-bold text-white tabular-nums">{stats.total}</p>
        </KpiTile>
        <KpiTile>
          <p className="text-[10px] text-gray-500 uppercase">Wins</p>
          <p className="text-2xl font-bold team-text tabular-nums">{stats.wins}</p>
        </KpiTile>
        <KpiTile>
          <p className="text-[10px] text-gray-500 uppercase">W-D-L</p>
          <p className="text-base font-bold text-white tabular-nums">
            {stats.wins}-{stats.draws}-{stats.losses}
          </p>
        </KpiTile>
        <KpiTile>
          <p className="text-[10px] text-gray-500 uppercase">Goals</p>
          <p className="text-base font-bold text-white tabular-nums">
            {stats.goalsFor}-{stats.goalsAgainst}
          </p>
        </KpiTile>
      </div>
    </section>
  );
}
