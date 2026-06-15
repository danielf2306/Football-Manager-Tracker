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

type HofResponse = {
  ageRecords?: AgeRecord[];
  records?: ClubRecord[];
};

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
      onHofChanged={refetchHof}
    />
  );
}

const RECORDS_SECTION_IDS = [
  'trophies',
  'players',
  'records',
  'clubRecords',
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
  onHofChanged: () => void;
}) {
  const group = useCollapseGroup('records', RECORDS_SECTION_IDS);
  const [hofOpen, setHofOpen] = React.useState(false);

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

      <CollapsibleSection
        title="Records"
        open={group.isOpen('records')}
        onToggle={() => group.toggle('records')}
      >
        <RecordsList comparison={comparison} winRate={winRate} totalMatches={totalMatches} />
      </CollapsibleSection>

      {clubRecords.length > 0 && (
        <CollapsibleSection
          title="Club records"
          meta={`${clubRecords.length} ${clubRecords.length === 1 ? 'entry' : 'entries'}`}
          open={group.isOpen('clubRecords')}
          onToggle={() => group.toggle('clubRecords')}
        >
          <ClubRecordsList records={clubRecords} />
        </CollapsibleSection>
      )}

      {ageRecords && ageRecords.length > 0 && (
        <CollapsibleSection
          title="Age records"
          meta={`${ageRecords.length} entries`}
          open={group.isOpen('ageRecords')}
          onToggle={() => group.toggle('ageRecords')}
        >
          <AgeRecordsList records={ageRecords} />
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

function AgeRecordsList({ records }: { records: AgeRecord[] }) {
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
        {records.map((r) => (
          <li key={r.label} className="flex items-center gap-3 px-3 py-3">
            <span className="text-xl">{iconFor(r.label)}</span>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-[color:var(--ink-3)]">
                {r.label}
              </p>
              <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{r.detail}</p>
            </div>
            <span className="text-sm font-bold tabular-nums team-text shrink-0">
              {Number(r.value).toFixed(1)} yrs
            </span>
          </li>
        ))}
      </ul>
    </KpiTile>
  );
}

function ClubRecordsList({ records }: { records: ClubRecord[] }) {
  return (
    <KpiTile noPadding className="overflow-hidden">
      <ul className="divide-y divide-[#1f2030]">
        {records.map((r, i) => (
          <li key={`${r.label}-${i}`} className="flex items-center gap-3 px-3 py-3">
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
              <span className="text-base font-bold tabular-nums team-text shrink-0">
                {Number(r.value)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </KpiTile>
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
