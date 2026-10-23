import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useFetch } from '../hooks/useFetch';
import { CountUp, Ring } from '../components/motion';
import { CollapseControls } from '../components/CollapsibleSection';
import { useCollapseGroup } from '../hooks/useCollapseGroup';
import { usePreferences } from '../hooks/PreferencesProvider';
import { PlayingStyleCard } from '../components/PlayingStyleCard';
import { HofManagerSheet } from './HofManagerSheet';
import { PlayerProfileSheet } from './PlayerProfileSheet';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { TrophyImage } from '../components/TrophyImage';
import { useOpenCompetition } from '../hooks/PlayerNav';
import '../styles/home.css';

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

type Trophy = { kind: string; competition: string; count: number; seasons?: string[] };

const TROPHY_KIND_LABEL: Record<string, string> = {
  league: 'League title', cup: 'Cup', european: 'European', super_cup: 'Super Cup',
};
/** "2025/26 Season" → "2025/26"; lists the latest two, then "+N". */
function trophySeasons(seasons: string[] | undefined): string | null {
  if (!seasons || seasons.length === 0) return null;
  const short = seasons.map((s) => s.replace(/\s*season\s*/i, '').trim()).reverse();
  return short.length > 2 ? `${short.slice(0, 2).join(' · ')} +${short.length - 2}` : short.join(' · ');
}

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
    avg_oppda: number;
    avg_shot_conversion: number;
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
  topScorers?: { name: string; goals: number; shirtNumber: number | null }[];
  topAssisters?: { name: string; assists: number; shirtNumber: number | null }[];
  mostAppearances?: { name: string; apps: number; shirtNumber: number | null }[];
  playerBirthDateMap?: Record<string, string>;
};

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

/* ─── Luxe trophy-room sections (records.css) ─────────────────────────── */

function rclubInitials(name: string | null): string {
  return (name ?? '').trim().split(/\s+/).map((w) => w[0]).slice(0, 3).join('').toUpperCase() || '—';
}
const TONES = ['gold', 'silver', 'bronze'] as const;
const toneFor = (i: number) => TONES[i % 3];

function TrHead({ title, meta }: { title: string; meta?: React.ReactNode }) {
  return (
    <div className="tr-head">
      <h2>{title}</h2>
      {meta != null && meta !== '' && <span className="meta">{meta}</span>}
    </div>
  );
}

/* Gold twinkles over a luxe hero — CSS animates them under .scr-enter. */
function Sparkles() {
  const pts: Array<[number, number]> = [[11, 24], [27, 66], [49, 16], [67, 50], [85, 28], [38, 42], [92, 70]];
  return (
    <>
      {pts.map(([l, t], i) => (
        <span key={i} className="spk" style={{ left: `${l}%`, top: `${t}%`, animationDelay: `${i * 0.22}s` }} />
      ))}
    </>
  );
}

function LuxeHero({
  teamName,
  era,
  winRate,
  titles,
  seasons,
  matches,
  wins,
  goals,
}: {
  teamName: string | null;
  era: string;
  winRate: number;
  titles: number;
  seasons: number;
  matches: number;
  wins: number;
  goals: number;
}) {
  return (
    <div className="luxe luxe-shine hof-hero scr-enter">
      <Sparkles />
      <div style={{ display: 'flex', alignItems: 'center', gap: 13, position: 'relative' }}>
        <div className="hof-crest">{rclubInitials(teamName)}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="hof-eyebrow">All-time honours</div>
          <div style={{ fontFamily: 'var(--font-exp)', fontWeight: 800, fontSize: 17, marginTop: 2 }}>{teamName ?? 'Your club'}</div>
          <div style={{ fontSize: 11.5, color: 'var(--lx-2)', fontWeight: 600 }}>{era}</div>
        </div>
        <Ring pct={winRate} size={64} sw={7} tint="#f5c451" track="rgba(255,255,255,.12)">
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontFamily: 'var(--font-exp)', fontWeight: 800, fontSize: 14, color: '#f5c451', lineHeight: 1 }}>
              <CountUp value={winRate} />
            </div>
            <div style={{ fontSize: 7, color: 'var(--lx-2)', fontWeight: 700, letterSpacing: '.1em', marginTop: 2 }}>WIN %</div>
          </div>
        </Ring>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 15, marginTop: 16, position: 'relative' }}>
        <div className="hof-big"><CountUp value={titles} /></div>
        <div style={{ paddingBottom: 7 }}>
          <div style={{ fontFamily: 'var(--font-exp)', fontWeight: 800, fontSize: 16 }}>Major titles</div>
          <div style={{ fontSize: 11.5, color: 'var(--lx-2)', fontWeight: 600 }}>across {seasons} {seasons === 1 ? 'season' : 'seasons'}</div>
        </div>
      </div>
      <div className="hof-divider" />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginTop: 14, position: 'relative' }}>
        {([['Seasons', seasons], ['Matches', matches], ['Wins', wins], ['Goals', goals]] as Array<[string, number]>).map(([l, v]) => (
          <div key={l} className="hof-substat">
            <div className="v"><CountUp value={v} /></div>
            <div className="l">{l}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LuxeTrophyCabinet({ trophies, total }: { trophies: Trophy[]; total: number }) {
  const openCompetition = useOpenCompetition();
  if (trophies.length === 0) return null;
  return (
    <section>
      <TrHead title="Trophy Cabinet" meta={`${total} ${total === 1 ? 'honour' : 'honours'}`} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {trophies.map((c, i) => {
          const tap = openCompetition ? () => openCompetition(c.competition) : undefined;
          const Tag: any = tap ? 'button' : 'div';
          return (
            <Tag
              key={i}
              type={tap ? 'button' : undefined}
              onClick={tap}
              className="tro tone-gold"
              style={tap ? { cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit' } : undefined}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div className="tro-ic">
                  <TrophyImage competition={c.competition} size={24} />
                </div>
                <div className="tro-x">×{c.count}</div>
              </div>
              <div className="tro-name" style={{ marginTop: 11 }}>{c.competition}</div>
              {c.kind && (TROPHY_KIND_LABEL[c.kind] ?? c.kind) !== c.competition && <div className="tro-sub">{TROPHY_KIND_LABEL[c.kind] ?? c.kind}</div>}
              {trophySeasons(c.seasons) && <div className="tro-yrs">{trophySeasons(c.seasons)}</div>}
            </Tag>
          );
        })}
      </div>
    </section>
  );
}

type LuxeRec = { t: string; v: React.ReactNode; name: string; tone: (typeof TONES)[number]; icon: string; player?: string | null };

function LuxeRecordHolders({ records, onSelect }: { records: LuxeRec[]; onSelect?: (name: string) => void }) {
  if (records.length === 0) return null;
  return (
    <section>
      <TrHead title="Record Holders" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {records.map((r, i) => {
          const tap = onSelect && r.player ? () => onSelect(r.player!) : undefined;
          return (
          <div
            key={i}
            className={'rec tone-' + r.tone + (tap ? ' fmx-press' : '')}
            role={tap ? 'button' : undefined}
            tabIndex={tap ? 0 : undefined}
            onClick={tap}
            onKeyDown={tap ? (e) => { if (e.key === 'Enter') tap(); } : undefined}
            style={tap ? { cursor: 'pointer' } : undefined}
          >
            <div className="rec-ic" style={{ fontSize: 15 }}>{r.icon}</div>
            <div className="rec-v" style={{ marginTop: 10 }}>{r.v}</div>
            <div className="rec-t">{r.t}</div>
            <div className="rec-name">{typeof r.name === 'string' ? playerDisplayName(r.name) : r.name}</div>
          </div>
          );
        })}
      </div>
    </section>
  );
}

type LuxeMoment = { v: React.ReactNode; t: string; sub: string; tone: (typeof TONES)[number]; icon: string; competition?: string };

function LuxePeakMoments({ moments }: { moments: LuxeMoment[] }) {
  const openCompetition = useOpenCompetition();
  if (moments.length === 0) return null;
  return (
    <section>
      <TrHead title="Peak Moments" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {moments.map((m, i) => {
          const tap = openCompetition && m.competition ? () => openCompetition(m.competition!) : undefined;
          return (
          <div
            key={i}
            className={'mom tone-' + m.tone + (tap ? ' fmx-press' : '')}
            role={tap ? 'button' : undefined}
            tabIndex={tap ? 0 : undefined}
            onClick={tap}
            onKeyDown={tap ? (e) => { if (e.key === 'Enter') tap(); } : undefined}
            style={tap ? { cursor: 'pointer' } : undefined}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div className="mom-v">{m.v}</div>
              <div style={{ color: 'var(--tc)', fontSize: 17 }}>{m.icon}</div>
            </div>
            <div className="mom-t">{m.t}</div>
            <div className="mom-sub">{m.sub}</div>
          </div>
          );
        })}
      </div>
    </section>
  );
}

function LuxeHofCta({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button className="hof-cta fmx-press" onClick={onClick} type="button" style={{ marginTop: 6 }}>
      <span style={{ fontSize: 22 }}>👑</span>
      <div style={{ textAlign: 'left' }}>
        <div>Enter the Hall of Fame</div>
        <div style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.72 }}>
          {count} {count === 1 ? 'immortal' : 'immortals'} of the dynasty
        </div>
      </div>
      <span className="arr" style={{ marginLeft: 'auto', fontSize: 20 }}>›</span>
    </button>
  );
}

function ordinalShort(n: number): string {
  const s = n % 100;
  const suf = s >= 11 && s <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suf}`;
}

/* Build the luxe Record Holders + Peak Moments from the available data. */
function buildLuxeRecords(
  comparison: CompareSummary,
  clubRecords: ClubRecord[],
  ageRecords: AgeRecord[] | null,
): LuxeRec[] {
  const out: LuxeRec[] = [];
  const p = comparison.players;
  if (p.top_scorer) out.push({ t: 'Top scorer', v: <CountUp value={p.top_scorer.goals} />, name: p.top_scorer.name, tone: 'gold', icon: '⚽', player: p.top_scorer.name });
  if (p.most_apps) out.push({ t: 'Most appearances', v: <CountUp value={p.most_apps.apps} />, name: p.most_apps.name, tone: 'silver', icon: '🎽', player: p.most_apps.name });
  if (comparison.league_perf.longest_win_streak > 0)
    out.push({ t: 'Longest win streak', v: <CountUp value={comparison.league_perf.longest_win_streak} />, name: 'Consecutive wins', tone: 'bronze', icon: '🔥' });
  if (p.most_expensive) out.push({ t: 'Record signing', v: p.most_expensive.fee, name: p.most_expensive.name, tone: 'gold', icon: '💸', player: p.most_expensive.name });
  for (const r of clubRecords) {
    if (r.value == null) continue;
    out.push({ t: r.label, v: <CountUp value={r.value} />, name: r.player ?? r.detail ?? '—', tone: toneFor(out.length), icon: '📜', player: r.player ?? null });
  }
  for (const a of ageRecords ?? []) {
    out.push({ t: a.label, v: <CountUp value={a.value} />, name: a.player ?? a.detail ?? '—', tone: toneFor(out.length), icon: '🎂', player: a.player ?? null });
  }
  return out.slice(0, 8);
}

function buildLuxeMoments(comparison: CompareSummary): LuxeMoment[] {
  const out: LuxeMoment[] = [];
  const a = comparison.achievements;
  if (a.best_finish) out.push({ v: ordinalShort(a.best_finish.position), t: 'Best finish', sub: a.best_finish.competition, tone: 'gold', icon: '🥇', competition: a.best_finish.competition });
  if (comparison.league_perf.longest_win_streak > 0) out.push({ v: <CountUp value={comparison.league_perf.longest_win_streak} />, t: 'Win streak', sub: 'games in a row', tone: 'silver', icon: '🔥' });
  if (a.seasons_to_first_title != null) out.push({ v: <CountUp value={a.seasons_to_first_title} />, t: 'First title', sub: a.seasons_to_first_title === 1 ? 'in season 1' : `after ${a.seasons_to_first_title} seasons`, tone: 'bronze', icon: '🏆' });
  if (comparison.league_perf.overall_ppm > 0) out.push({ v: <CountUp value={comparison.league_perf.overall_ppm} decimals={2} />, t: 'Points / match', sub: 'career average', tone: 'gold', icon: '📈' });
  if (a.best_european_run) out.push({ v: '★', t: 'Best in Europe', sub: a.best_european_run, tone: 'silver', icon: '🌍' });
  return out;
}

export type RecordsProps = {
  saveId: number;
  teamName: string | null;
};

export function Records({ saveId, teamName }: RecordsProps) {
  usePlayerFullNameVersion();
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
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-4">Crunching the all-time numbers…</p>
        </KpiTile>
      </div>
    );
  }

  if (!comparison) {
    return (
      <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
        <KpiTile>
          <EmptyState
            icon={<span>🏆</span>}
            title="No records yet"
            description="Upload a match to start building this save's all-time picture."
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
      birthDates={hof?.playerBirthDateMap ?? {}}
      onHofChanged={refetchHof}
    />
  );
}

const RECORDS_SECTION_IDS = [
  'trophies',
  'players',
  'legends',
  'milestones',
  'goldenGen',
  'records',
  'ageRecords',
  'style',
] as const;

/* Category header styled like the Statistics view — emoji + label + meta chip
   in a rounded card, instead of the plain title row. */
function RecordsCategory({
  emoji,
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  emoji: string;
  title: string;
  meta?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex items-center justify-between w-full px-4 py-3 rounded-2xl border border-[color:var(--line)] bg-[var(--surface-2)] hover:border-[color:var(--ink-4)] transition-colors select-none"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-[color:var(--ink)]">
          <span aria-hidden="true">{emoji}</span>
          {title}
          {meta != null && meta !== '' && (
            <span className="text-[10px] text-[color:var(--ink-3)] bg-[var(--surface-3)] px-2 py-0.5 rounded-full">
              {meta}
            </span>
          )}
        </span>
        <span
          aria-hidden="true"
          className={
            'text-[color:var(--ink-2)] text-xs transition-transform duration-150 ' +
            (open ? 'rotate-180' : '')
          }
        >
          ▾
        </span>
      </button>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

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
  birthDates: Record<string, string>;
  onHofChanged: () => void;
}) {
  const group = useCollapseGroup('records', RECORDS_SECTION_IDS);
  const [hofOpen, setHofOpen] = React.useState(false);
  const [profileName, setProfileName] = React.useState<string | null>(null);
  const openProfile = (name: string | null) => {
    if (name) setProfileName(name);
  };

  const { legacy } = usePreferences();
  const hero = (
    <LuxeHero
      teamName={teamName}
      era={comparison.summary.main_league ? `${comparison.summary.main_league} · ${career?.season_count ?? comparison.summary.seasons} seasons` : `${career?.season_count ?? comparison.summary.seasons} seasons`}
      winRate={winRate}
      titles={career?.trophies ?? comparison.achievements.trophies.reduce((s, t) => s + t.count, 0)}
      seasons={career?.season_count ?? comparison.summary.seasons}
      matches={totalMatches}
      wins={career?.wins ?? 0}
      goals={career?.goals_for ?? 0}
    />
  );
  const cabinet = (
    <LuxeTrophyCabinet
      trophies={comparison.achievements.trophies}
      total={comparison.achievements.trophies.reduce((s, t) => s + t.count, 0)}
    />
  );
  const holders = (
    <LuxeRecordHolders
      records={buildLuxeRecords(comparison, clubRecords, ageRecords)}
      onSelect={legacy ? undefined : openProfile}
    />
  );
  const moments = <LuxePeakMoments moments={buildLuxeMoments(comparison)} />;

  return (
    <div className={'max-w-6xl mx-auto fmx-gutter py-4 md:py-6 fmx-stack' + (legacy ? '' : ' rc-bcast')}>
      <div className="flex items-center justify-end gap-1.5">
        {teamName && (
          <button
            type="button"
            onClick={() => setHofOpen(true)}
            className="px-2 py-1 rounded-md bg-[var(--surface-2)] border border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] text-[10px] uppercase tracking-widest font-semibold"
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
          section drills into. Broadcast: two columns on desktop — the
          honours (hero + cabinet) beside the records (holders + moments). */}
      {legacy ? (
        <>
          {hero}
          {cabinet}
          {holders}
          {moments}
        </>
      ) : (
        <div className="rc-top">
          <div className="rc-col">{hero}{cabinet}</div>
          <div className="rc-col">{holders}{moments}</div>
        </div>
      )}

      {teamName && <LuxeHofCta count={legends.length} onClick={() => setHofOpen(true)} />}

      <RecordsCategory
        emoji="⭐" title="Signature players"
        open={group.isOpen('players')}
        onToggle={() => group.toggle('players')}
      >
        <SignaturePlayers players={comparison.players} />
      </RecordsCategory>

      {legends.length > 0 && (
        <RecordsCategory
          emoji="👑" title="Club legends"
          meta={`${legends.length}`}
          open={group.isOpen('legends')}
          onToggle={() => group.toggle('legends')}
        >
          <LegendsShowcase legends={legends} clubName={teamName} onSelect={openProfile} />
        </RecordsCategory>
      )}

      {totals.size > 0 && (
        <RecordsCategory
          emoji="🏅" title="Milestones"
          meta="club thresholds"
          open={group.isOpen('milestones')}
          onToggle={() => group.toggle('milestones')}
        >
          <MilestonesSection totals={totals} onSelect={openProfile} />
        </RecordsCategory>
      )}

      {(() => {
        const cohorts = buildGoldenGen(totals, birthDates);
        if (cohorts.length === 0) return null;
        return (
          <RecordsCategory
            emoji="🌟" title="Golden generation"
            meta="by birth year"
            open={group.isOpen('goldenGen')}
            onToggle={() => group.toggle('goldenGen')}
          >
            <GoldenGenSection cohorts={cohorts} onSelect={openProfile} />
          </RecordsCategory>
        );
      })()}

      <RecordsCategory
        emoji="📜" title="Records"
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
      </RecordsCategory>

      {ageRecords && ageRecords.length > 0 && (
        <RecordsCategory
          emoji="🎂" title="Age records"
          meta={`${ageRecords.length} entries`}
          open={group.isOpen('ageRecords')}
          onToggle={() => group.toggle('ageRecords')}
        >
          <AgeRecordsList records={ageRecords} onSelect={openProfile} />
        </RecordsCategory>
      )}

      <RecordsCategory
        emoji="🎮" title="All-time playing style"
        open={group.isOpen('style')}
        onToggle={() => group.toggle('style')}
      >
        <PlayingStyle style={comparison.style} />
      </RecordsCategory>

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

/* ─── Club legends ────────────────────────────────────────────────────── */

function LegendsShowcase({
  legends,
  clubName,
  onSelect,
}: {
  legends: LegendItem[];
  clubName?: string | null;
  onSelect: (name: string | null) => void;
}) {
  const sorted = [...legends].sort((a, b) => b.goals + b.assists - (a.goals + a.assists));
  return (
    <div>
      {/* Band hero */}
      <div className="luxe hof-band scr-enter" style={{ marginBottom: 12 }}>
        <Sparkles />
        <div className="hof-eyebrow">The immortals</div>
        <div className="hof-title">HALL OF FAME</div>
        <div className="sub">
          {sorted.length} {sorted.length === 1 ? 'legend' : 'legends'}
          {clubName ? ` · ${clubName} dynasty` : ''}
        </div>
      </div>
      {/* Legend medal cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {sorted.map((l, i) => (
          <LuxeLegendCard key={l.name} p={l} tone={i === 0 ? 'gold' : (['silver', 'bronze'] as const)[(i - 1) % 2]} featured={i === 0} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
}

function LuxeLegendCard({
  p,
  tone,
  featured,
  onSelect,
}: {
  p: LegendItem;
  tone: 'gold' | 'silver' | 'bronze';
  featured: boolean;
  onSelect: (name: string | null) => void;
  key?: React.Key;
}) {
  const initials = p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <button type="button" onClick={() => onSelect(p.name)} className={'leg leg-shine fmx-press scr-enter tone-' + tone} style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 0 }}>
      {featured && (
        <div style={{ position: 'absolute', top: 13, right: 14, display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: '#f5c451' }}>
          👑 Club icon
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div className="leg-medal">
          {initials}
          <div className="leg-shirt">{p.shirtNumber != null ? p.shirtNumber : '★'}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="leg-name" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{playerDisplayName(p.name)}</div>
          {p.detail && <div className="leg-meta" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.detail}</div>}
        </div>
      </div>
      <div className="leg-stats">
        <div className="leg-stat"><div className="v"><CountUp value={p.apps} /></div><div className="l">Apps</div></div>
        <div className="leg-stat"><div className="v gold"><CountUp value={p.goals} /></div><div className="l">Goals</div></div>
        <div className="leg-stat"><div className="v"><CountUp value={p.assists} /></div><div className="l">Assists</div></div>
      </div>
    </button>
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
                  <p className="flex-1 min-w-0 text-sm text-[color:var(--ink)] font-semibold truncate">{playerDisplayName(r.name)}</p>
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
                {playerDisplayName(p.name)} <span className="team-text font-bold tabular-nums">{p.goals}G</span> {p.assists}A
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
  const { advanced } = usePreferences();
  return (
    <div className="space-y-2">
      <PlayingStyleCard
        poss={Math.round(style.avg_possession)}
        xgm={style.avg_xg}
        conv={Math.round(style.avg_shot_conversion)}
        oppda={Math.round(style.avg_oppda * 10) / 10}
        advanced={advanced}
      />
      {/* Records-only extras the identity card doesn't cover. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StyleTile label="Goals / match" value={style.goals_per_match.toFixed(2)} tone="team" />
        <StyleTile label="Conceded / match" value={style.ga_per_match.toFixed(2)} />
        <StyleTile label="Home win rate" value={`${style.home_win_pct.toFixed(0)}%`} tone="team" />
        <StyleTile label="Away win rate" value={`${style.away_win_pct.toFixed(0)}%`} />
      </div>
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
