import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useFetch } from '../hooks/useFetch';
import {
  CollapsibleSection,
  CollapseControls,
} from '../components/CollapsibleSection';
import { useCollapseGroup } from '../hooks/useCollapseGroup';
import { HofManagerSheet } from './HofManagerSheet';
import { PlayerProfileSheet } from './PlayerProfileSheet';

/* ──────────────────────────────────────────────────────────────────────────
   Records — the all-time view of a save. Career hero, trophy cabinet,
   signature players, playing style, and league records — pulled from
   /api/saves/:id/stats and /api/saves/:id/compare-summary so we don't
   have to roll our own aggregations.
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
};

type Trophy = { kind: string; competition: string; count: number };

type CompareSummary = {
  summary: {
    seasons: number;
    total_matches: number;
    main_league: string | null;
    status: string;
  };
  achievements: {
    trophies: Trophy[];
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
    most_expensive: { name: string; fee: string; from_club: string | null } | null;
    youth_promoted: number;
  };
  league_perf: {
    overall_ppm: number;
    longest_win_streak: number;
  };
};

type AgeRecord = {
  label: string;
  value: number;
  detail: string;
  player: string | null;
};

type ClubRecord = {
  label: string;
  value: number | null;
  detail: string | null;
  player: string | null;
  isFromFm?: boolean;
};

type LegendItem = {
  name: string;
  detail: string | null;
  shirtNumber: number | null;
  goals: number;
  assists: number;
  apps: number;
};

type HofResponse = {
  ageRecords?: AgeRecord[];
  records?: ClubRecord[];
  legends?: LegendItem[];
  topScorers?: { name: string; goals: number; realWorldGoals: number; fmGoals: number; shirtNumber: number | null }[];
  topAssisters?: { name: string; assists: number; realWorldAssists: number; fmAssists: number; shirtNumber: number | null }[];
  mostAppearances?: { name: string; apps: number; realWorldApps: number; fmApps: number; shirtNumber: number | null }[];
  playerBirthDateMap?: Record<string, string>;
};

// A leaderboard row normalised across the three categories (combined total
// plus the real-world / FM split that drives the ★ + colour rules).
type LbItem = { name: string; total: number; realWorld: number; fm: number; shirt: number | null };
function normLeaderboards(hof: HofResponse | null | undefined): {
  scorers: LbItem[];
  assisters: LbItem[];
  apps: LbItem[];
} {
  const shirt = (s: number | null) => (s != null ? Number(s) : null);
  return {
    scorers: (hof?.topScorers ?? []).map((s) => ({
      name: s.name, total: Number(s.goals) || 0, realWorld: Number(s.realWorldGoals) || 0, fm: Number(s.fmGoals) || 0, shirt: shirt(s.shirtNumber),
    })),
    assisters: (hof?.topAssisters ?? []).map((s) => ({
      name: s.name, total: Number(s.assists) || 0, realWorld: Number(s.realWorldAssists) || 0, fm: Number(s.fmAssists) || 0, shirt: shirt(s.shirtNumber),
    })),
    apps: (hof?.mostAppearances ?? []).map((s) => ({
      name: s.name, total: Number(s.apps) || 0, realWorld: Number(s.realWorldApps) || 0, fm: Number(s.fmApps) || 0, shirt: shirt(s.shirtNumber),
    })),
  };
}

// Per-player stat totals used by the Milestones + Golden-generation sections.
type StatTotals = { goals: number; assists: number; apps: number; shirt: number | null };
function buildTotals(hof: HofResponse | null | undefined): Map<string, StatTotals> {
  const map = new Map<string, StatTotals>();
  const get = (name: string) =>
    map.get(name) ?? { goals: 0, assists: 0, apps: 0, shirt: null as number | null };
  for (const s of hof?.topScorers ?? []) {
    const r = get(s.name); r.goals = Number(s.goals) || 0; if (s.shirtNumber != null) r.shirt = Number(s.shirtNumber); map.set(s.name, r);
  }
  for (const s of hof?.topAssisters ?? []) {
    const r = get(s.name); r.assists = Number(s.assists) || 0; if (s.shirtNumber != null) r.shirt = Number(s.shirtNumber); map.set(s.name, r);
  }
  for (const s of hof?.mostAppearances ?? []) {
    const r = get(s.name); r.apps = Number(s.apps) || 0; if (s.shirtNumber != null) r.shirt = Number(s.shirtNumber); map.set(s.name, r);
  }
  return map;
}

export type RecordsProps = {
  saveId: number;
  teamName: string | null;
};

export function Records({ saveId, teamName }: RecordsProps) {
  const { data: career } = useFetch<CareerStats>(`/api/saves/${saveId}/stats`);
  const { data: comparison, loading } = useFetch<CompareSummary>(
    `/api/saves/${saveId}/compare-summary`
  );
  // HoF gives us the youngest / oldest scorer + assister tiles. Optional —
  // not every save has birth_dates populated.
  const hofUrl = teamName
    ? `/api/hall-of-fame/${encodeURIComponent(teamName)}?saveId=${saveId}`
    : null;
  const { data: hof, refetch: refetchHof } = useFetch<HofResponse>(hofUrl, {
    persistKey: hofUrl ?? undefined,
  });

  if (loading && !comparison) {
    return (
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6">
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-4">Crunching the all-time numbers…</p>
        </KpiTile>
      </div>
    );
  }

  if (!comparison) {
    return (
      <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6">
        <KpiTile>
          <EmptyState
            icon={<span>🏆</span>}
            title="No records yet"
            description="Upload a match in the legacy app to start building this save's all-time picture."
          />
        </KpiTile>
      </div>
    );
  }

  const totalMatches = career?.total_matches ?? comparison.summary.total_matches;
  const wins = career?.wins ?? 0;
  const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;

  return (
    <RecordsBody
      teamName={teamName}
      saveId={saveId}
      career={career ?? null}
      comparison={comparison}
      totalMatches={totalMatches}
      winRate={winRate}
      ageRecords={hof?.ageRecords ?? null}
      clubRecords={(hof?.records ?? []).filter((r) => !r.isFromFm)}
      legends={(hof?.legends ?? []).map((l) => ({
        ...l,
        goals: Number(l.goals) || 0,
        assists: Number(l.assists) || 0,
        apps: Number(l.apps) || 0,
        shirtNumber: l.shirtNumber != null ? Number(l.shirtNumber) : null,
      }))}
      totals={buildTotals(hof)}
      leaderboards={normLeaderboards(hof)}
      birthDates={hof?.playerBirthDateMap ?? {}}
      onHofChanged={refetchHof}
    />
  );
}

const RECORDS_SECTION_IDS = [
  'trophies',
  'players',
  'topScorers',
  'topAssisters',
  'mostApps',
  'legends',
  'milestones',
  'goldenGen',
  'records',
  'ageRecords',
  'style',
] as const;

function RecordsBody({
  teamName,
  saveId,
  career,
  comparison,
  totalMatches,
  winRate,
  ageRecords,
  clubRecords,
  legends,
  totals,
  leaderboards,
  birthDates,
  onHofChanged,
}: {
  teamName: string | null;
  saveId: number;
  career: CareerStats | null;
  comparison: CompareSummary;
  totalMatches: number;
  winRate: number;
  ageRecords: AgeRecord[] | null;
  clubRecords: ClubRecord[];
  legends: LegendItem[];
  totals: Map<string, StatTotals>;
  leaderboards: { scorers: LbItem[]; assisters: LbItem[]; apps: LbItem[] };
  birthDates: Record<string, string>;
  onHofChanged: () => void;
}) {
  const group = useCollapseGroup('records', RECORDS_SECTION_IDS);
  const [hofOpen, setHofOpen] = React.useState(false);
  const [profileName, setProfileName] = React.useState<string | null>(null);
  const openProfile = (name: string | null) => {
    if (name) setProfileName(name);
  };

  return (
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 space-y-4 md:space-y-5">
      <div className="flex items-center justify-end gap-1.5">
        {teamName && (
          <button
            type="button"
            onClick={() => setHofOpen(true)}
            className="px-2 py-1 rounded-md bg-[#0a0a15] border border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] text-[10px] uppercase tracking-widest font-semibold"
          >
            Hall of Fame
          </button>
        )}
        <CollapseControls
          onExpandAll={group.expandAll}
          onCollapseAll={group.collapseAll}
        />
      </div>

      {/* Career hero stays uncollapsed — it's the summary every other
          section drills into. */}
      <CareerHero
        teamName={teamName}
        seasons={career?.season_count ?? comparison.summary.seasons}
        matches={totalMatches}
        winRate={winRate}
        goals={career?.goals_for ?? 0}
        trophies={career?.trophies ?? comparison.achievements.trophies.reduce((s, t) => s + t.count, 0)}
      />

      <CollapsibleSection
        title="Trophy cabinet"
        meta={`${comparison.achievements.trophies.reduce((s, t) => s + t.count, 0)} wins`}
        open={group.isOpen('trophies')}
        onToggle={() => group.toggle('trophies')}
      >
        <TrophyCabinet trophies={comparison.achievements.trophies} />
      </CollapsibleSection>

      <CollapsibleSection
        title="Signature players"
        open={group.isOpen('players')}
        onToggle={() => group.toggle('players')}
      >
        <SignaturePlayers players={comparison.players} />
      </CollapsibleSection>

      {leaderboards.scorers.length > 0 && (
        <CollapsibleSection
          title="Top scorers"
          meta="all-time"
          open={group.isOpen('topScorers')}
          onToggle={() => group.toggle('topScorers')}
        >
          <LeaderboardSection items={leaderboards.scorers} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      {leaderboards.assisters.length > 0 && (
        <CollapsibleSection
          title="Top assisters"
          meta="all-time"
          open={group.isOpen('topAssisters')}
          onToggle={() => group.toggle('topAssisters')}
        >
          <LeaderboardSection items={leaderboards.assisters} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      {leaderboards.apps.length > 0 && (
        <CollapsibleSection
          title="Most appearances"
          meta="all-time"
          open={group.isOpen('mostApps')}
          onToggle={() => group.toggle('mostApps')}
        >
          <LeaderboardSection items={leaderboards.apps} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      {legends.length > 0 && (
        <CollapsibleSection
          title="Club legends"
          meta={`${legends.length}`}
          open={group.isOpen('legends')}
          onToggle={() => group.toggle('legends')}
        >
          <LegendsShowcase legends={legends} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      {totals.size > 0 && (
        <CollapsibleSection
          title="Milestones"
          meta="club thresholds"
          open={group.isOpen('milestones')}
          onToggle={() => group.toggle('milestones')}
        >
          <MilestonesSection totals={totals} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      {(() => {
        const cohorts = buildGoldenGen(totals, birthDates);
        if (cohorts.length === 0) return null;
        return (
          <CollapsibleSection
            title="Golden generation"
            meta="by birth year"
            open={group.isOpen('goldenGen')}
            onToggle={() => group.toggle('goldenGen')}
          >
            <GoldenGenSection cohorts={cohorts} onSelect={openProfile} />
          </CollapsibleSection>
        );
      })()}

      <CollapsibleSection
        title="Records"
        meta={clubRecords.length > 0 ? `${clubRecords.length} added` : undefined}
        open={group.isOpen('records')}
        onToggle={() => group.toggle('records')}
      >
        <div className="space-y-2">
          <RecordsList comparison={comparison} winRate={winRate} totalMatches={totalMatches} />
          {clubRecords.length > 0 && (
            <ClubRecordsList records={clubRecords} onSelect={openProfile} />
          )}
        </div>
      </CollapsibleSection>

      {ageRecords && ageRecords.length > 0 && (
        <CollapsibleSection
          title="Age records"
          meta={`${ageRecords.length} entries`}
          open={group.isOpen('ageRecords')}
          onToggle={() => group.toggle('ageRecords')}
        >
          <AgeRecordsList records={ageRecords} onSelect={openProfile} />
        </CollapsibleSection>
      )}

      <CollapsibleSection
        title="All-time playing style"
        open={group.isOpen('style')}
        onToggle={() => group.toggle('style')}
      >
        <PlayingStyle style={comparison.style} />
      </CollapsibleSection>

      {teamName && (
        <HofManagerSheet
          open={hofOpen}
          teamName={teamName}
          saveId={saveId}
          onClose={() => setHofOpen(false)}
          onChanged={onHofChanged}
        />
      )}

      <PlayerProfileSheet
        player={profileName ? { name: profileName, position: null } : null}
        saveId={saveId}
        onClose={() => setProfileName(null)}
        onPlayerUpdated={onHofChanged}
      />
    </div>
  );
}

/* ─── Career hero ─────────────────────────────────────────────────────── */

function CareerHero({
  teamName,
  seasons,
  matches,
  winRate,
  goals,
  trophies,
}: {
  teamName: string | null;
  seasons: number;
  matches: number;
  winRate: number;
  goals: number;
  trophies: number;
}) {
  return (
    <section>
      <div
        className="rounded-2xl border p-4 md:p-5"
        style={{
          background:
            'linear-gradient(135deg, rgba(251,191,36,0.12), rgba(37,99,235,0.06))',
          borderColor: 'rgba(251,191,36,0.25)',
        }}
      >
        <div className="flex items-center gap-3 mb-3 md:mb-4">
          <div
            className="w-10 h-10 md:w-12 md:h-12 rounded-xl flex items-center justify-center text-xl"
            style={{
              background: 'rgba(251,191,36,0.12)',
              border: '1px solid rgba(251,191,36,0.35)',
            }}
          >
            🏆
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest font-bold" style={{ color: '#fbbf24' }}>
              All-time records
            </p>
            <p className="text-sm md:text-base text-[color:var(--ink-2)] truncate">
              {teamName ?? 'This save'} · {seasons} {seasons === 1 ? 'season' : 'seasons'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <HeroStat value={trophies} label="Trophies" tone="gold" />
          <HeroStat value={matches} label="Matches" sub={`${winRate}% win rate`} />
          <HeroStat value={goals} label="Goals" tone="team" />
          <HeroStat value={seasons} label="Seasons" />
        </div>
      </div>
    </section>
  );
}

function HeroStat({
  value,
  label,
  sub,
  tone = 'default',
}: {
  value: React.ReactNode;
  label: string;
  sub?: string;
  tone?: 'default' | 'team' | 'gold';
}) {
  const cls =
    tone === 'gold' ? 'text-[#fbbf24]' : tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]';
  return (
    <div className="text-center">
      <p className={`text-xl md:text-2xl font-bold tabular-nums ${cls}`}>{value}</p>
      <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] mt-0.5">{label}</p>
      {sub && <p className="text-[9px] text-[color:var(--ink-3)] mt-0.5">{sub}</p>}
    </div>
  );
}

/* ─── Trophy cabinet ──────────────────────────────────────────────────── */

function TrophyCabinet({ trophies }: { trophies: Trophy[] }) {
  if (trophies.length === 0) {
    return (
      <KpiTile>
        <p className="text-xs text-[color:var(--ink-3)] text-center py-3">No trophies yet.</p>
      </KpiTile>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
      {trophies.map((t) => (
        <div
          key={`${t.kind}-${t.competition}`}
          className="rounded-xl border p-3 text-center"
          style={{
            background: 'rgba(251,191,36,0.08)',
            borderColor: 'rgba(251,191,36,0.25)',
          }}
        >
          <p className="text-lg">{trophyEmoji(t.kind)}</p>
          <p className="text-xs font-semibold text-[color:var(--ink)] mt-1 leading-tight">
            {t.competition}
          </p>
          <p
            className="text-[10px] mt-0.5 font-bold tabular-nums"
            style={{ color: '#fbbf24' }}
          >
            ×{t.count}
          </p>
        </div>
      ))}
    </div>
  );
}

function trophyEmoji(kind: string): string {
  switch (kind) {
    case 'league':
      return '🏆';
    case 'european':
      return '🌍';
    case 'super_cup':
      return '🥇';
    case 'cup':
    default:
      return '🏅';
  }
}

/* ─── Signature players ───────────────────────────────────────────────── */

function SignaturePlayers({
  players,
}: {
  players: CompareSummary['players'];
}) {
  const items: Array<{ label: string; icon: string; value: React.ReactNode; sub?: string }> = [];

  if (players.top_scorer) {
    items.push({
      label: 'Top scorer',
      icon: '⚽',
      value: players.top_scorer.name,
      sub: `${players.top_scorer.goals} goals · ${players.top_scorer.apps} apps`,
    });
  }
  if (players.most_apps) {
    items.push({
      label: 'Most appearances',
      icon: '🎽',
      value: players.most_apps.name,
      sub: `${players.most_apps.apps} matches`,
    });
  }
  if (players.most_expensive) {
    items.push({
      label: 'Record signing',
      icon: '💸',
      value: players.most_expensive.name,
      sub: `${players.most_expensive.fee}${
        players.most_expensive.from_club ? ` · from ${players.most_expensive.from_club}` : ''
      }`,
    });
  }
  if (players.youth_promoted > 0) {
    items.push({
      label: 'Youth promoted',
      icon: '🌱',
      value: `${players.youth_promoted} ${players.youth_promoted === 1 ? 'player' : 'players'}`,
      sub: 'Came through the system',
    });
  }

  if (items.length === 0) {
    return (
      <KpiTile>
        <p className="text-xs text-[color:var(--ink-3)] text-center py-3">No signatures yet.</p>
      </KpiTile>
    );
  }

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-3 px-3 py-3">
            <span className="text-xl">{i.icon}</span>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)]">{i.label}</p>
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{i.value}</p>
              {i.sub && <p className="text-[10px] text-[color:var(--ink-3)] truncate">{i.sub}</p>}
            </div>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

/* ─── Records list ────────────────────────────────────────────────────── */

function RecordsList({
  comparison,
  winRate,
  totalMatches,
}: {
  comparison: CompareSummary;
  winRate: number;
  totalMatches: number;
}) {
  const items: Array<{ icon: string; label: string; value: React.ReactNode; sub?: string }> = [
    {
      icon: '🔥',
      label: 'Longest win streak',
      value: comparison.league_perf.longest_win_streak,
      sub: 'League matches',
    },
    {
      icon: '📈',
      label: 'Points per match',
      value: comparison.league_perf.overall_ppm.toFixed(2),
      sub: 'League average',
    },
    {
      icon: '🥇',
      label: 'Win rate',
      value: `${winRate}%`,
      sub: `${totalMatches} matches across all comps`,
    },
  ];

  if (comparison.achievements.best_finish) {
    items.push({
      icon: '🏁',
      label: 'Best league finish',
      value: ordinalize(comparison.achievements.best_finish.position),
      sub: comparison.achievements.best_finish.competition || undefined,
    });
  }
  if (comparison.achievements.seasons_to_first_title) {
    items.push({
      icon: '🎯',
      label: 'Seasons to first title',
      value: comparison.achievements.seasons_to_first_title,
    });
  }
  if (comparison.achievements.best_european_run) {
    items.push({
      icon: '🌍',
      label: 'Best European run',
      value: comparison.achievements.best_european_run,
    });
  }

  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-3 px-3 py-3">
            <span className="text-xl">{i.icon}</span>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)]">
                {i.label} <span className="team-text" title="From the save">★</span>
              </p>
              <p className="text-sm team-text font-semibold truncate">{i.value}</p>
              {i.sub && <p className="text-[10px] text-[color:var(--ink-3)] truncate">{i.sub}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">
        <span className="team-text">★</span> derived from your save. Manually-added records appear plain below.
      </p>
    </KpiTile>
  );
}

function ordinalize(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/* ─── Age records ─────────────────────────────────────────────────────── */

function AgeRecordsList({
  records,
  onSelect,
}: {
  records: AgeRecord[];
  onSelect: (name: string | null) => void;
}) {
  const iconFor = (label: string): string => {
    const l = label.toLowerCase();
    if (l.includes('youngest scorer')) return '👶';
    if (l.includes('oldest scorer')) return '🦅';
    if (l.includes('youngest assister')) return '🍼';
    if (l.includes('oldest assister')) return '🎖️';
    return '🏷️';
  };
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {records.map((r) => {
          const inner = (
            <>
              <span className="text-xl">{iconFor(r.label)}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)]">
                  {r.label} <span className="team-text" title="From the save">★</span>
                </p>
                <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.detail}</p>
              </div>
              <span className="text-sm font-bold tabular-nums team-text shrink-0">
                {Number(r.value).toFixed(1)} yrs
              </span>
            </>
          );
          return r.player ? (
            <li key={r.label}>
              <button
                type="button"
                onClick={() => onSelect(r.player)}
                className="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-white/[0.02] transition-colors"
              >
                {inner}
              </button>
            </li>
          ) : (
            <li key={r.label} className="flex items-center gap-3 px-3 py-3">{inner}</li>
          );
        })}
      </ul>
      <p className="px-3 py-2 text-[10px] text-[color:var(--ink-3)] border-t border-[#1f2030]">
        <span className="team-text">★</span> derived from your save.
      </p>
    </KpiTile>
  );
}

function ClubRecordsList({
  records,
  onSelect,
}: {
  records: ClubRecord[];
  onSelect: (name: string | null) => void;
}) {
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {records.map((r, i) => {
          const inner = (
            <>
              <span className="text-xl">🏅</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.label}</p>
                {(r.detail || r.player) && (
                  <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] truncate">
                    {[r.player, r.detail].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              {r.value != null && Number(r.value) !== 0 && (
                <span className="text-base font-bold tabular-nums text-[color:var(--ink)] shrink-0">{Number(r.value)}</span>
              )}
            </>
          );
          return r.player ? (
            <li key={`${r.label}-${i}`}>
              <button
                type="button"
                onClick={() => onSelect(r.player)}
                className="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-white/[0.02] transition-colors"
              >
                {inner}
              </button>
            </li>
          ) : (
            <li key={`${r.label}-${i}`} className="flex items-center gap-3 px-3 py-3">{inner}</li>
          );
        })}
      </ul>
    </KpiTile>
  );
}

/* ─── Top scorers / assisters / appearances ───────────────────────────── */

function LeaderboardSection({
  items,
  onSelect,
}: {
  items: LbItem[];
  onSelect: (name: string | null) => void;
}) {
  const top = items.slice(0, 10);
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {top.map((item, i) => {
          const hasFm = item.fm > 0;
          const hasRw = item.realWorld > 0;
          const split = [
            hasFm ? `${item.fm} save` : null,
            hasRw ? `${item.realWorld} real-world` : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={`${item.name}-${i}`}>
              <button
                type="button"
                onClick={() => onSelect(item.name)}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
              >
                <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] w-5 text-right">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className={'text-sm font-semibold truncate ' + (hasFm ? 'team-text' : 'text-[color:var(--ink)]')}>
                    {item.name}
                    {hasFm && <span className="team-text" title="Includes stats from the save"> ★</span>}
                    {item.shirt != null && (
                      <span className="ml-1.5 text-[10px] text-[color:var(--ink-3)] font-normal">#{item.shirt}</span>
                    )}
                  </p>
                  {split && <p className="text-[10px] text-[color:var(--ink-3)] truncate tabular-nums">{split}</p>}
                </div>
                <span className={'text-sm font-bold tabular-nums shrink-0 ' + (hasFm ? 'team-text' : 'text-[color:var(--ink)]')}>
                  {item.total}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </KpiTile>
  );
}

/* ─── Club legends ────────────────────────────────────────────────────── */

function LegendsShowcase({
  legends,
  onSelect,
}: {
  legends: LegendItem[];
  onSelect: (name: string | null) => void;
}) {
  const sorted = [...legends].sort((a, b) => b.goals + b.assists - (a.goals + a.assists));
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {sorted.map((l) => (
        <button
          key={l.name}
          type="button"
          onClick={() => onSelect(l.name)}
          className="text-left rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 hover:border-amber-500/50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <span className="shrink-0 w-7 h-7 rounded-md bg-amber-500/15 text-amber-300 text-xs font-bold flex items-center justify-center tabular-nums">
              {l.shirtNumber != null ? l.shirtNumber : '★'}
            </span>
            <p className="text-sm font-semibold text-[color:var(--ink)] truncate">{l.name}</p>
          </div>
          <p className="text-[11px] text-[color:var(--ink-2)] mt-2 tabular-nums">
            {l.goals > 0 && <span className="team-text font-bold">{l.goals}G </span>}
            {l.assists > 0 && <span>{l.assists}A </span>}
            {l.apps > 0 && <span className="text-[color:var(--ink-3)]">{l.apps} apps</span>}
          </p>
          {l.detail && <p className="text-[10px] text-[color:var(--ink-3)] mt-1 line-clamp-2">{l.detail}</p>}
        </button>
      ))}
    </div>
  );
}

/* ─── Milestones ──────────────────────────────────────────────────────── */

const MILESTONE_DEFS = [
  { id: 'goals' as const, label: 'Goals', thresholds: [25, 50, 100, 150, 200, 300, 400, 500] },
  { id: 'assists' as const, label: 'Assists', thresholds: [25, 50, 75, 100, 150, 200, 300] },
  { id: 'apps' as const, label: 'Apps', thresholds: [50, 100, 150, 200, 250, 300, 400, 500] },
  { id: 'contributions' as const, label: 'G+A', thresholds: [50, 100, 150, 200, 300, 400, 500] },
];
type MilestoneCat = (typeof MILESTONE_DEFS)[number]['id'];

function MilestonesSection({
  totals,
  onSelect,
}: {
  totals: Map<string, StatTotals>;
  onSelect: (name: string | null) => void;
}) {
  const [cat, setCat] = React.useState<MilestoneCat>('goals');
  const def = MILESTONE_DEFS.find((d) => d.id === cat)!;
  const valueOf = (t: StatTotals) =>
    cat === 'goals' ? t.goals : cat === 'assists' ? t.assists : cat === 'apps' ? t.apps : t.goals + t.assists;
  const min = def.thresholds[0];
  const rows = [...totals.entries()]
    .map(([name, t]) => ({ name, value: valueOf(t) }))
    .filter((r) => r.value >= min)
    .sort((a, b) => b.value - a.value);
  const clubOf = (v: number) => {
    let c = 0;
    for (const th of def.thresholds) if (v >= th) c = th;
    return c;
  };
  const medals = ['🥇', '🥈', '🥉'];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {MILESTONE_DEFS.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setCat(d.id)}
            className={
              'px-2.5 py-1 rounded-md text-[10px] uppercase tracking-widest font-semibold border ' +
              (cat === d.id
                ? 'team-bg-soft team-text team-border'
                : 'bg-[#0a0a15] border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)]')
            }
          >
            {d.label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
            No-one in the {min}+ {def.label.toLowerCase()} club yet.
          </p>
        </KpiTile>
      ) : (
        <KpiTile noPadding className="overflow-hidden">
          <ul className="divide-y divide-[#1f2030]">
            {rows.slice(0, 12).map((r, i) => (
              <li key={r.name}>
                <button
                  type="button"
                  onClick={() => onSelect(r.name)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
                >
                  <span className="w-6 text-center text-sm">
                    {i < 3 ? medals[i] : <span className="text-[11px] text-[color:var(--ink-3)] tabular-nums">{i + 1}</span>}
                  </span>
                  <p className="flex-1 min-w-0 text-sm text-[color:var(--ink)] font-semibold truncate">{r.name}</p>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 font-bold tabular-nums shrink-0">
                    {clubOf(r.value)}+ club
                  </span>
                  <span className="text-sm font-bold tabular-nums team-text w-10 text-right shrink-0">{r.value}</span>
                </button>
              </li>
            ))}
          </ul>
        </KpiTile>
      )}
    </div>
  );
}

/* ─── Golden generation ───────────────────────────────────────────────── */

type Cohort = {
  year: number;
  players: { name: string; goals: number; assists: number }[];
  contributions: number;
  best: boolean;
};

function buildGoldenGen(
  totals: Map<string, StatTotals>,
  birthDates: Record<string, string>,
): Cohort[] {
  const byYear = new Map<number, { name: string; goals: number; assists: number }[]>();
  for (const [name, bd] of Object.entries(birthDates)) {
    const year = parseInt(String(bd).slice(0, 4), 10);
    if (!year || Number.isNaN(year)) continue;
    const t = totals.get(name);
    if (!t || t.goals + t.assists + t.apps === 0) continue;
    const arr = byYear.get(year) ?? [];
    arr.push({ name, goals: t.goals, assists: t.assists });
    byYear.set(year, arr);
  }
  const cohorts: Cohort[] = [...byYear.entries()]
    .filter(([, players]) => players.length >= 2)
    .map(([year, players]) => ({
      year,
      players: players.sort((a, b) => b.goals + b.assists - (a.goals + a.assists)),
      contributions: players.reduce((s, p) => s + p.goals + p.assists, 0),
      best: false,
    }))
    .sort((a, b) => a.year - b.year);
  if (cohorts.length > 0) {
    const top = cohorts.reduce((m, c) => (c.contributions > m.contributions ? c : m), cohorts[0]);
    top.best = true;
  }
  return cohorts;
}

function GoldenGenSection({
  cohorts,
  onSelect,
}: {
  cohorts: Cohort[];
  onSelect: (name: string | null) => void;
}) {
  return (
    <div className="space-y-2">
      {cohorts.map((c) => (
        <KpiTile key={c.year}>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-sm font-bold text-[color:var(--ink)]">
              {c.best && '👑 '}Class of {c.year}
            </p>
            <span className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
              {c.players.length} players · {c.contributions} G+A
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {c.players.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => onSelect(p.name)}
                className="text-[11px] px-2 py-0.5 rounded-full bg-[#12121c] border border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] transition-colors"
              >
                {p.name} <span className="team-text font-bold tabular-nums">{p.goals}G</span> {p.assists}A
              </button>
            ))}
          </div>
        </KpiTile>
      ))}
    </div>
  );
}

/* ─── Playing style ───────────────────────────────────────────────────── */

function PlayingStyle({ style }: { style: CompareSummary['style'] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <StyleTile label="Goals / match" value={style.goals_per_match.toFixed(2)} tone="team" />
      <StyleTile label="Conceded / match" value={style.ga_per_match.toFixed(2)} />
      <StyleTile label="Avg xG" value={style.avg_xg.toFixed(2)} tone="team" />
      <StyleTile label="Avg possession" value={`${style.avg_possession.toFixed(1)}%`} />
      <StyleTile label="Avg pass acc." value={`${style.avg_pass_accuracy.toFixed(1)}%`} />
      <StyleTile label="Home win rate" value={`${style.home_win_pct.toFixed(0)}%`} tone="team" />
      <StyleTile label="Away win rate" value={`${style.away_win_pct.toFixed(0)}%`} />
    </div>
  );
}

function StyleTile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'team';
}) {
  return (
    <KpiTile>
      <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)]">{label}</p>
      <p
        className={
          'text-base md:text-lg font-bold tabular-nums mt-1 ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
    </KpiTile>
  );
}
