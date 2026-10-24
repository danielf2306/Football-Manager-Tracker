import * as React from 'react';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/home.css';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { clubColorVars } from '@/src/lib/theme';
import { useFetch } from '../hooks/useFetch';
import { persistLocal } from '../lib/persist';
import { ClubCrest } from '../components/ClubCrest';
import { clubBrandHex } from '../lib/clubColor';
import { shortSeason } from '../lib/seasonLabel';
import {
  SectionCard,
  Ring,
  HBars,
  RankBars,
  WDLBar,
  Histogram,
  Tiles,
  Pill,
  type RankRow,
} from '../components/StatsKit';
import '../styles/saves.css';
import '../styles/stats.css';

/* ──────────────────────────────────────────────────────────────────────────
   CareerUniverse — the only screen that looks across every save at once.

   Sits at the "My Saves" level, outside any single save, and is built from
   the kits that already ship: the night-stadium stage and crest from Saves
   Home, the broadcast lower-third from Save Landing, and the section cards
   from Statistics. Data comes from GET /api/career/universe in one round
   trip.

   Two rules the screen is built around:

   · **Colour.** The screen belongs to no single club, so it adopts the
     accent of the save with the most matches (the server picks it). Each
     save still carries its own colour at row level, and a `srcdot` tags
     every merged leaderboard row back to the saves that fed it, so a
     record's origin stays readable.

   · **Players are merged.** Every leaderboard row is the player's total
     across all saves — `players` is global and keyed by a unique name, so
     the merge is just the absence of a save filter. Tapping a row that
     spans two saves breaks the total back out per save.
   ────────────────────────────────────────────────────────────────────── */

type UniverseSave = {
  id: number;
  name: string;
  team_name: string | null;
  team_color: string | null;
  team_color_2: string | null;
  league_name: string | null;
  is_archived: 0 | 1;
  seasons: number;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  clean_sheets: number;
  win_rate: number;
};

type VenueRec = {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
};

type PlayerSplit = { save_id: number; apps: number; goals: number; assists: number; minutes?: number };

type MergedPlayer = {
  id: number;
  name: string;
  apps: number;
  goals: number;
  assists: number;
  rating: number | null;
  save_ids: number[];
  splits: PlayerSplit[];
  /** Career minutes (plugin-recorded only). */
  minutes?: number;
  goals_per90?: number | null;
  assists_per90?: number | null;
  contributions_per90?: number | null;
};

type RivalRec = {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
};

type Rival = RivalRec & {
  rival: string;
  home: RivalRec;
  away: RivalRec;
  neutral: RivalRec;
  first_meeting: string | null;
  last_meeting: string | null;
  goal_difference: number;
  win_rate: number;
  /** The clubs that marked them — a rivalry can span more than one save. */
  flagged_by: string[];
};

type Ground = {
  stadium: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  win_rate: number;
};

type RecordMatch = {
  id: number;
  save_id: number;
  opponent: string;
  competition: string | null;
  season_name: string | null;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: string;
};

export type Universe = {
  totals: {
    saves: number;
    seasons: number;
    matches: number;
    wins: number;
    draws: number;
    losses: number;
    goals_for: number;
    goals_against: number;
    clean_sheets: number;
    trophies: number;
    players: number;
    grounds: number;
    points: number;
    win_rate: number;
    ppm: number;
  };
  accent: {
    save_id: number;
    team_name: string | null;
    team_color: string | null;
    team_color_2: string | null;
    matches: number;
  } | null;
  saves: UniverseSave[];
  balance: { home: VenueRec; away: VenueRec; neutral: VenueRec };
  competitions: Array<{
    competition: string;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goals_for: number;
    goals_against: number;
    points: number;
    win_rate: number;
  }>;
  players: {
    total: number;
    multi_save: number;
    with_goals: number;
    scorers: MergedPlayer[];
    appearances: MergedPlayer[];
    assists: MergedPlayer[];
    ratings: MergedPlayer[];
    rating_min_apps: number;
    goals_per90?: MergedPlayer[];
    assists_per90?: MergedPlayer[];
    contributions_per90?: MergedPlayer[];
    career_per90_min_minutes?: number;
  };
  rivals: Rival[];
  grounds: {
    total: number;
    top: Ground[];
    fortress: Ground | null;
    graveyard: Ground | null;
    never_lost: number;
    fortress_min: number;
  };
  records: {
    biggest_win: RecordMatch | null;
    heaviest_defeat: RecordMatch | null;
    highest_scoring: RecordMatch | null;
    distribution: number[];
    streaks: { win: number; unbeaten: number; clean_sheet: number; scoring: number };
  };
  trophies: Array<{ competition: string; count: number; seasons: string[]; save_ids: number[] }>;
  advanced: {
    avg_possession: number | null;
    avg_xg: number | null;
    avg_pass_accuracy: number | null;
    avg_shots: number | null;
    avg_shot_conversion: number | null;
    shots_on_target_pct: number | null;
  } | null;
  coverage: {
    matches: number;
    player_stats: number;
    advanced: number;
    stadium: number;
    missing: number;
  } | null;
};

type CatId = 'all' | 'balance' | 'players' | 'rivals' | 'grounds' | 'matches' | 'data';

const CATS: Array<{ id: CatId; label: string; emoji: string }> = [
  { id: 'all', label: 'Overview', emoji: '🌍' },
  { id: 'balance', label: 'Balance', emoji: '⚖' },
  { id: 'players', label: 'Players', emoji: '👤' },
  { id: 'rivals', label: 'Rivals', emoji: '⚔️' },
  { id: 'grounds', label: 'Grounds', emoji: '🏟' },
  { id: 'matches', label: 'Matches', emoji: '⚽' },
  { id: 'data', label: 'Data', emoji: '📊' },
];

const VIEW_KEY = 'fm-v10-universe-cat';

/** Hero, chip index and feed all share one measure so the screen reads as a
 *  single column on a wide monitor instead of stretching to the viewport. */
const FEED_MAX = 1180;

function readView(): CatId {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    return CATS.some((c) => c.id === raw) ? (raw as CatId) : 'all';
  } catch {
    return 'all';
  }
}

export type CareerUniverseProps = {
  onBack: () => void;
  /** Tapping a save in the ladder opens it. */
  onOpenSave?: (id: number) => void;
};

export function CareerUniverse({ onBack, onOpenSave }: CareerUniverseProps) {
  const { data, loading, error } = useFetch<Universe>('/api/career/universe', {
    persistKey: 'career:universe',
  });
  const [view, setViewRaw] = React.useState<CatId>(readView);
  const setView = React.useCallback((v: CatId) => {
    setViewRaw(v);
    persistLocal(VIEW_KEY, v);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // The screen adopts the accent of the save with the most matches. --team is
  // set here and .fmx-club-accent re-derives the rest of the ramp from it
  // (a custom property resolves where it's declared, so overriding --team
  // alone would leave --accent pointing at the active save's colour).
  const accentHex = data?.accent?.team_color ?? clubBrandHex(data?.accent?.team_name) ?? null;
  const rootStyle = accentHex
    ? ({
        ...clubColorVars(accentHex, data?.accent?.team_color_2 ?? null),
        ['--team' as any]: accentHex,
      } as React.CSSProperties)
    : undefined;

  const t = data?.totals;
  const saveById = React.useMemo(() => {
    const m = new Map<number, UniverseSave>();
    for (const s of data?.saves ?? []) m.set(s.id, s);
    return m;
  }, [data?.saves]);

  const body = (() => {
    if (error && !data) {
      return (
        <div className="px-5 py-10">
          <EmptyState
            icon={<span>⚠️</span>}
            title="Couldn't load your career"
            description={error}
          />
        </div>
      );
    }
    if (!data) {
      return (
        <div className="px-5 py-16 text-center text-[13px] font-semibold text-[color:var(--ink-3)]">
          {loading ? 'Crunching every save…' : null}
        </div>
      );
    }
    if ((t?.matches ?? 0) === 0) {
      return (
        <div className="px-5 py-10">
          <EmptyState
            icon={<span>🌍</span>}
            title="Nothing to summarise yet"
            description="Add matches to a save and this screen fills in with your all-time players, grounds, balances and records."
          />
        </div>
      );
    }
    return (
      <>
        <CatIndex view={view} onView={setView} />
        <div className="fmx-gutter pb-7" style={{ maxWidth: FEED_MAX, margin: '0 auto', width: '100%' }}>
          <div className="st-masonry">
            <Sections data={data} view={view} saveById={saveById} onOpenSave={onOpenSave} />
          </div>
        </div>
      </>
    );
  })();

  const legacyUi = usePreferences().legacy;
  return (
    <div className="fmsaves fmx-club-accent" style={rootStyle}>
      <div className="stage" aria-hidden />
      <div className="scr">
        <div className={'sv-top' + (legacyUi ? '' : ' uv-top')} style={legacyUi ? undefined : { maxWidth: FEED_MAX }}>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="eyebrow"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginBottom: 6 }}
            >
              ← My Saves
            </button>
            <div className="ttl">Career Universe</div>
            <div className="sub">
              {t
                ? `${t.saves} ${t.saves === 1 ? 'save' : 'saves'} · ${t.seasons} ${t.seasons === 1 ? 'season' : 'seasons'} · all-time`
                : 'Everything you’ve ever managed'}
            </div>
          </div>
        </div>

        {t && t.matches > 0 && <Hero totals={t} />}

        <div className="fmstats">{body}</div>
      </div>
    </div>
  );
}

/* ── the broadcast lower-third, with career totals instead of a season's ── */
function Hero({ totals }: { totals: NonNullable<Universe['totals']> }) {
  return (
    <div style={{ padding: '14px 20px 0', maxWidth: FEED_MAX, width: '100%', margin: '0 auto' }} className="rise">
      <div className="lower">
        <div className="accentbar" />
        <div className="bar">
          <Seg k="Saves" v={totals.saves} />
          <Seg k="Seasons" v={totals.seasons} />
          <Seg k="Matches" v={totals.matches} />
          <Seg k="Goals" v={totals.goals_for} className="hidden md:block" />
          <Seg k="Players" v={totals.players} className="hidden md:block" />
          <Seg k="Trophies" v={totals.trophies} tone="var(--gold)" />
        </div>
        <div className="lower-sub">
          <span>
            <b className="num">{totals.wins}</b>W · <b className="num">{totals.draws}</b>D ·{' '}
            <b className="num">{totals.losses}</b>L
          </span>
          <span>
            GD{' '}
            <b
              className="num"
              style={{ color: totals.goals_for - totals.goals_against >= 0 ? 'var(--pos)' : 'var(--neg)' }}
            >
              {totals.goals_for - totals.goals_against >= 0 ? '+' : ''}
              {totals.goals_for - totals.goals_against}
            </b>
          </span>
          <span>
            <b className="num">{totals.ppm.toFixed(2)}</b> PPM
          </span>
          <span className="hidden md:inline">
            <b className="num">{totals.clean_sheets}</b> clean sheets
          </span>
          <span className="hidden md:inline">
            <b className="num">{totals.grounds}</b> grounds visited
          </span>
        </div>
      </div>
    </div>
  );
}

function Seg({ k, v, tone, className }: { k: string; v: number; tone?: string; className?: string }) {
  return (
    <div className={'seg' + (className ? ' ' + className : '')}>
      <div className="k">{k}</div>
      <div className="big num" style={tone ? { color: tone } : undefined}>
        {v.toLocaleString()}
      </div>
    </div>
  );
}

/* ── category navigation: chips on mobile, sidebar on desktop ── */
function CatIndex({ view, onView }: { view: CatId; onView: (v: CatId) => void }) {
  return (
    <div className="fmx-gutter" style={{ maxWidth: FEED_MAX, margin: '0 auto', width: '100%' }}>
      <div className="st-index">
        {CATS.map((c) => (
          <button
            key={c.id}
            type="button"
            className={'chip' + (view === c.id ? ' on' : '')}
            onClick={() => onView(c.id)}
          >
            <span aria-hidden>{c.emoji}</span>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── the section feed ───────────────────────────────────────────────────── */
function Sections({
  data,
  view,
  saveById,
  onOpenSave,
}: {
  data: Universe;
  view: CatId;
  saveById: Map<number, UniverseSave>;
  onOpenSave?: (id: number) => void;
}) {
  const show = (cat: CatId) => view === 'all' || view === cat;
  return (
    <>
      {show('balance') && <SavesLadder saves={data.saves} onOpenSave={onOpenSave} />}
      {show('balance') && <BalanceCard totals={data.totals} balance={data.balance} />}
      {show('balance') && <CompetitionsCard rows={data.competitions} />}
      {show('players') && <ScorersCard players={data.players} saveById={saveById} />}
      {show('players') && <RegularsCard players={data.players} saveById={saveById} />}
      {show('players') && <Per90CareerCard players={data.players} saveById={saveById} />}
      {show('rivals') && <RivalsCard rivals={data.rivals ?? []} />}
      {show('grounds') && <GroundsCard grounds={data.grounds} />}
      {show('matches') && <RecordsCard records={data.records} saveById={saveById} />}
      {show('matches') && <TrophyCard trophies={data.trophies} saveById={saveById} />}
      {show('data') && <DataCard advanced={data.advanced} coverage={data.coverage} />}
    </>
  );
}

/* ── 1 · the saves ── */
function SavesLadder({ saves, onOpenSave }: { saves: UniverseSave[]; onOpenSave?: (id: number) => void }) {
  const ranked = React.useMemo(
    () => saves.slice().sort((a, b) => b.win_rate - a.win_rate || b.matches - a.matches),
    [saves],
  );
  return (
    <SectionCard title="The saves" meta="by win rate">
      {ranked.map((s) => {
        const name = s.team_name ?? s.name;
        const meta = [s.league_name, `${s.seasons} ${s.seasons === 1 ? 'season' : 'seasons'}`,
          s.is_archived ? 'Archived' : `${s.matches} matches`]
          .filter(Boolean)
          .join(' · ');
        return (
          <button
            key={s.id}
            type="button"
            className={'saveline fmx-press' + (s.is_archived ? ' arch' : '')}
            style={clubColorVars(s.team_color ?? clubBrandHex(name), s.team_color_2)}
            onClick={onOpenSave ? () => onOpenSave(s.id) : undefined}
            disabled={!onOpenSave}
          >
            <ClubCrest name={name} size={34} radius={10} />
            <span className="sl-mid">
              <span className="sl-n" style={{ display: 'block' }}>{name}</span>
              <span className="sl-s" style={{ display: 'block' }}>{meta}</span>
            </span>
            <span className="sl-r">
              <span className="v" style={{ display: 'block' }}>{s.win_rate}%</span>
              <span className="l" style={{ display: 'block' }}>
                {s.wins}-{s.draws}-{s.losses}
              </span>
            </span>
          </button>
        );
      })}
    </SectionCard>
  );
}

/* ── 2 · all-time balance ── */
function BalanceCard({
  totals,
  balance,
}: {
  totals: Universe['totals'];
  balance: Universe['balance'];
}) {
  const gd = totals.goals_for - totals.goals_against;
  const cols: Array<{ label: string; rec: VenueRec }> = [
    { label: 'Home', rec: balance.home },
    { label: 'Away', rec: balance.away },
  ];
  if (balance.neutral.played > 0) cols.push({ label: 'Neutral', rec: balance.neutral });
  return (
    <SectionCard title="All-time balance" meta={`${totals.matches.toLocaleString()} matches`}>
      <div className="verdict" style={{ marginBottom: 13 }}>
        <Ring
          pct={totals.win_rate}
          color="var(--pos)"
          size={84}
          big={`${totals.win_rate}%`}
          sub="WIN"
        />
        <div className="verdict-r">
          <div className="st-lab">Career record</div>
          <div className="exp verdict-rec fmx-num">
            {totals.wins}-{totals.draws}-{totals.losses}
          </div>
          <div className="verdict-pills">
            <Pill tone={gd >= 0 ? 'pos' : 'neg'}>
              {gd >= 0 ? '+' : ''}
              {gd} GD
            </Pill>
            <Pill tone="accent">{totals.ppm.toFixed(2)} PPM</Pill>
            {totals.trophies > 0 && <Pill tone="gold">{totals.trophies} trophies</Pill>}
          </div>
        </div>
      </div>

      <div style={{ marginBottom: 13 }}>
        <WDLBar w={totals.wins} d={totals.draws} l={totals.losses} />
      </div>

      <div className="rsplit" style={cols.length === 3 ? { gridTemplateColumns: '1fr 1fr 1fr' } : undefined}>
        {cols.map((c) => {
          const rate = c.rec.played > 0 ? Math.round((c.rec.wins / c.rec.played) * 1000) / 10 : 0;
          return (
            <div className="rsplit-c" key={c.label}>
              <div className="rsplit-l">{c.label}</div>
              <div className="exp rsplit-v fmx-num">{rate}%</div>
              <div className="rsplit-meta">
                <span className="fmx-num">
                  {c.rec.wins}-{c.rec.draws}-{c.rec.losses}
                </span>
                <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>
                  {c.rec.played}
                </span>
              </div>
              <div className="bar">
                <i style={{ width: `${Math.max(2, rate)}%`, background: c.label === 'Home' ? 'var(--pos)' : 'var(--sky)' }} />
              </div>
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}

/* ── 3 · by competition ── */
function CompetitionsCard({ rows }: { rows: Universe['competitions'] }) {
  if (rows.length === 0) return null;
  // Ranked by win rate, but only competitions with enough matches to mean
  // something — a single cup tie at 100% shouldn't top the chart.
  const MIN = rows.length > 6 ? 3 : 1;
  const ranked = rows
    .filter((r) => r.played >= MIN)
    .sort((a, b) => b.win_rate - a.win_rate)
    .slice(0, 8);
  if (ranked.length === 0) return null;
  return (
    <SectionCard title="By competition" meta={`win % · ${rows.length} competitions`}>
      <HBars
        lw={118}
        rows={ranked.map((r) => ({
          label: <bdi title={`${r.competition} · ${r.played} played`}>{r.competition}</bdi>,
          pct: r.win_rate,
          value: `${Math.round(r.win_rate)}%`,
          color:
            r.win_rate >= 60 ? 'var(--pos)' : r.win_rate >= 45 ? 'var(--accent-strong)' : 'var(--warn)',
        }))}
      />
    </SectionCard>
  );
}

/* ── 4 · all-time scorers (merged) ── */
function ScorersCard({
  players,
  saveById,
}: {
  players: Universe['players'];
  saveById: Map<number, UniverseSave>;
}) {
  if (players.scorers.length === 0) return null;
  return (
    <SectionCard title="All-time scorers" meta="merged across saves">
      <MergedRanks
        rows={players.scorers}
        saveById={saveById}
        value={(p) => p.goals}
        detail={(p) => `${p.apps} apps · ${(p.goals / Math.max(1, p.apps)).toFixed(2)}/game`}
      />
      {players.multi_save > 0 && (
        <div className="kv" style={{ marginTop: 11 }}>
          <span className="k">Played for more than one save</span>
          <span className="v" style={{ color: 'var(--gold)' }}>
            {players.multi_save}
            <small>tap a row to split it per save</small>
          </span>
        </div>
      )}
    </SectionCard>
  );
}

/* ── 5 · the regulars ── */
function RegularsCard({
  players,
  saveById,
}: {
  players: Universe['players'];
  saveById: Map<number, UniverseSave>;
}) {
  return (
    <SectionCard title="The regulars" meta={`${players.total.toLocaleString()} players tracked`}>
      <div style={{ marginBottom: 13 }}>
        <Tiles
          cols={3}
          tiles={[
            { value: players.total.toLocaleString(), label: 'Players' },
            { value: players.with_goals.toLocaleString(), label: 'Goalscorers' },
            { value: players.multi_save, label: 'In 2+ saves', tone: players.multi_save > 0 ? 'gold' : undefined },
          ]}
        />
      </div>

      {players.appearances.length > 0 && (
        <>
          <div className="st-lab" style={{ marginBottom: 9 }}>
            Most appearances
          </div>
          <MergedRanks
            rows={players.appearances}
            saveById={saveById}
            value={(p) => p.apps}
            color="var(--sky)"
            detail={(p) => `${p.goals} goals · ${p.assists} assists`}
          />
        </>
      )}

      {players.ratings.length > 0 && (
        <>
          <div className="st-lab" style={{ margin: '15px 0 9px' }}>
            Best average rating{' '}
            <span style={{ color: 'var(--ink-4)', letterSpacing: 0, textTransform: 'none' }}>
              · min {players.rating_min_apps} apps, weighted
            </span>
          </div>
          <HBars
            lw={132}
            rows={players.ratings.slice(0, 5).map((p) => ({
              label: (
                <>
                  <SrcDots player={p} saveById={saveById} />
                  {p.name}
                </>
              ),
              // Ratings live in a narrow band, so scale 5.0–9.0 across the bar
              // instead of 0–10 where every row would look identical.
              pct: Math.max(4, Math.min(100, (((p.rating as number) - 5) / 4) * 100)),
              value: (p.rating as number).toFixed(2),
              color: 'var(--gold)',
            }))}
          />
        </>
      )}

      {players.assists.length > 0 && (
        <>
          <div className="st-lab" style={{ margin: '15px 0 9px' }}>
            Most assists
          </div>
          <HBars
            lw={132}
            rows={players.assists.slice(0, 5).map((p) => ({
              label: (
                <>
                  <SrcDots player={p} saveById={saveById} />
                  {p.name}
                </>
              ),
              pct: (p.assists / Math.max(1, players.assists[0].assists)) * 100,
              value: p.assists,
              color: 'var(--sky)',
            }))}
          />
        </>
      )}
    </SectionCard>
  );
}

/* ── Per-90 across the whole career ─────────────────────────────────────
   Three leaderboards (G/90, A/90, G+A/90) switchable by chip, built from
   merged minutes across every save. Hidden entirely when no career row
   has any recorded minutes (OCR-only saves). */
function Per90CareerCard({
  players,
  saveById,
}: {
  players: Universe['players'];
  saveById: Map<number, UniverseSave>;
}) {
  const [metric, setMetric] = React.useState<'contrib' | 'goals' | 'assists'>('contrib');
  const g90 = players.goals_per90 ?? [];
  const a90 = players.assists_per90 ?? [];
  const c90 = players.contributions_per90 ?? [];
  const anyData = g90.length + a90.length + c90.length > 0;
  if (!anyData) return null;

  const metricMeta = {
    goals: { label: 'G/90', color: 'var(--pos)', rows: g90, key: 'goals_per90' as const, raw: (p: MergedPlayer) => p.goals, letter: 'G' },
    assists: { label: 'A/90', color: 'var(--sky, #38bdf8)', rows: a90, key: 'assists_per90' as const, raw: (p: MergedPlayer) => p.assists, letter: 'A' },
    contrib: { label: 'G+A/90', color: 'var(--gold)', rows: c90, key: 'contributions_per90' as const, raw: (p: MergedPlayer) => p.goals + p.assists, letter: 'G+A' },
  };
  const chosen = metricMeta[metric];
  const minMinutes = players.career_per90_min_minutes ?? 450;

  return (
    <SectionCard
      title="Per-90 leaderboard"
      meta={`min ${minMinutes} min · plugin matches only`}
    >
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 11 }}>
        {(['contrib', 'goals', 'assists'] as const).map((m) => {
          const active = m === metric;
          const meta = metricMeta[m];
          return (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              aria-pressed={active}
              style={{
                padding: '5px 11px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                border: active ? `1px solid ${meta.color}` : '1px solid var(--line)',
                background: active
                  ? `color-mix(in srgb, ${meta.color} 15%, var(--surface))`
                  : 'var(--surface-2)',
                color: active ? meta.color : 'var(--ink-2)',
              }}
            >
              {meta.label}
            </button>
          );
        })}
      </div>
      {chosen.rows.length === 0 ? (
        <div className="hint" style={{ padding: '10px 0', textAlign: 'center' }}>
          No eligible players for {chosen.label}.
        </div>
      ) : (
        <MergedRanks
          rows={chosen.rows}
          saveById={saveById}
          // Per-90 is a float — RankBars renders r.value verbatim, and the
          // server already rounds to 2 dp (round(_, 2) in careerUniverse.ts),
          // so no extra formatting needed here.
          value={(p) => (p[chosen.key] as number | null) ?? 0}
          detail={(p) => `${chosen.raw(p)} ${chosen.letter} · ${p.minutes ?? 0} min · ${p.apps} apps`}
          color={chosen.color}
        />
      )}
    </SectionCard>
  );
}

/* Ranked leaderboard whose rows are merged player totals. A row spanning more
   than one save is tappable and expands into its per-save split. */
function MergedRanks({
  rows,
  saveById,
  value,
  detail,
  color,
}: {
  rows: MergedPlayer[];
  saveById: Map<number, UniverseSave>;
  value: (p: MergedPlayer) => number;
  detail: (p: MergedPlayer) => string;
  color?: string;
}) {
  const [open, setOpen] = React.useState<number | null>(null);
  const hasMulti = rows.some((p) => p.save_ids.length > 1);

  const rankRows: RankRow[] = rows.slice(0, 6).map((p) => {
    const multi = p.save_ids.length > 1;
    const expanded = open === p.id;
    return {
      name: (
        <>
          {p.name}
          {multi && (
            <span
              className="pill pill-gold"
              style={{ height: 16, fontSize: 9, padding: '0 6px', marginLeft: 4 }}
            >
              {p.save_ids.length} saves
            </span>
          )}
        </>
      ),
      value: value(p),
      onClick: multi ? () => setOpen((cur) => (cur === p.id ? null : p.id)) : undefined,
      sub:
        multi && expanded ? (
          <span style={{ display: 'block' }}>
            {p.splits.map((sp) => {
              const s = saveById.get(sp.save_id);
              const nm = s?.team_name ?? s?.name ?? 'Unknown save';
              return (
                <span key={sp.save_id} style={{ display: 'block' }}>
                  <SrcDot save={s} />
                  {nm} — {sp.goals} goals · {sp.apps} apps · {sp.assists} assists
                </span>
              );
            })}
          </span>
        ) : (
          <>
            <SrcDots player={p} saveById={saveById} />
            {multi
              ? p.splits
                  .map((sp) => saveById.get(sp.save_id)?.team_name ?? saveById.get(sp.save_id)?.name ?? '—')
                  .join(' + ')
              : saveById.get(p.save_ids[0])?.team_name ?? saveById.get(p.save_ids[0])?.name ?? '—'}
            {' · '}
            {detail(p)}
          </>
        ),
    };
  });

  return (
    <>
      <RankBars rows={rankRows} color={color} />
      {hasMulti && (
        <div className="rank-sub" style={{ marginTop: 9 }}>
          Totals merge every save a player appeared in.
        </div>
      )}
    </>
  );
}

function SrcDot({ save }: { save: UniverseSave | undefined; key?: React.Key }) {
  const hex = save?.team_color ?? clubBrandHex(save?.team_name ?? save?.name) ?? null;
  return <i className="srcdot" style={hex ? ({ ['--c' as any]: hex } as React.CSSProperties) : undefined} />;
}

function SrcDots({ player, saveById }: { player: MergedPlayer; saveById: Map<number, UniverseSave> }) {
  return (
    <>
      {player.save_ids.map((id) => (
        <SrcDot key={id} save={saveById.get(id)} />
      ))}
    </>
  );
}

/* ── 5b · rivals ── */
function RivalsCard({ rivals }: { rivals: Rival[] }) {
  const [open, setOpen] = React.useState<string | null>(null);
  if (rivals.length === 0) return null;

  const played = rivals.filter((r) => r.played > 0);
  const unplayed = rivals.length - played.length;
  const totals = played.reduce(
    (a, r) => ({
      played: a.played + r.played,
      wins: a.wins + r.wins,
      draws: a.draws + r.draws,
      losses: a.losses + r.losses,
      goals_for: a.goals_for + r.goals_for,
      goals_against: a.goals_against + r.goals_against,
    }),
    { played: 0, wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 },
  );
  const gd = totals.goals_for - totals.goals_against;
  const rate = totals.played > 0 ? Math.round((totals.wins / totals.played) * 1000) / 10 : 0;

  return (
    <SectionCard
      title="Rivals"
      meta={`${rivals.length} marked · every save`}
    >
      {totals.played > 0 && (
        <>
          <div className="verdict" style={{ marginBottom: 13 }}>
            <Ring pct={rate} color={rate >= 50 ? 'var(--pos)' : 'var(--neg)'} size={72} big={`${rate}%`} sub="WIN" />
            <div className="verdict-r">
              <div className="st-lab">Against the rivals</div>
              <div className="exp verdict-rec fmx-num">
                {totals.wins}-{totals.draws}-{totals.losses}
              </div>
              <div className="verdict-pills">
                <Pill tone={gd >= 0 ? 'pos' : 'neg'}>
                  {gd >= 0 ? '+' : ''}
                  {gd} GD
                </Pill>
                <Pill tone="accent">{totals.played} played</Pill>
              </div>
            </div>
          </div>
          <div style={{ marginBottom: 13 }}>
            <WDLBar w={totals.wins} d={totals.draws} l={totals.losses} />
          </div>
        </>
      )}

      <div className="rank">
        {played.map((r, i) => {
          const expanded = open === r.rival;
          const rGd = r.goal_difference;
          return (
            <button
              key={r.rival}
              type="button"
              className="rank-row rank-tap fmx-press"
              onClick={() => setOpen((cur) => (cur === r.rival ? null : r.rival))}
            >
              <span className="rank-rk">{i + 1}</span>
              <div className="rank-mid">
                <div className="rank-top">
                  <span className="rank-name">
                    <bdi>{r.rival}</bdi>
                    {r.flagged_by.length > 1 && (
                      <span className="pill pill-gold" style={{ height: 16, fontSize: 9, padding: '0 6px', marginLeft: 4 }}>
                        {r.flagged_by.length} clubs
                      </span>
                    )}
                  </span>
                  <b className="fmx-num" style={{ color: r.wins > r.losses ? 'var(--pos)' : r.losses > r.wins ? 'var(--neg)' : undefined }}>
                    {r.wins}-{r.draws}-{r.losses}
                  </b>
                </div>
                <div className="rank-bar">
                  <WDLBar w={r.wins} d={r.draws} l={r.losses} height={7} />
                </div>
                {expanded ? (
                  <span className="rank-sub" style={{ display: 'block' }}>
                    <span style={{ display: 'block' }}>
                      Goals {r.goals_for}–{r.goals_against} ({rGd >= 0 ? '+' : ''}{rGd}) · {r.played} played
                    </span>
                    <span style={{ display: 'block' }}>{venueLine('Home', r.home)}</span>
                    <span style={{ display: 'block' }}>{venueLine('Away', r.away)}</span>
                    {r.neutral.played > 0 && <span style={{ display: 'block' }}>{venueLine('Neutral', r.neutral)}</span>}
                  </span>
                ) : (
                  <div className="rank-sub">
                    {r.goals_for}–{r.goals_against} goals ({rGd >= 0 ? '+' : ''}{rGd}) ·{' '}
                    {venueShort('H', r.home)} · {venueShort('A', r.away)}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {unplayed > 0 && (
        <div className="kv" style={{ marginTop: 11 }}>
          <span className="k">Marked but never met</span>
          <span className="v" style={{ color: 'var(--ink-3)' }}>{unplayed}</span>
        </div>
      )}
    </SectionCard>
  );
}

/** "Home 8-2-1 · 24–9" — the record and the goals for one venue. */
function venueLine(label: string, r: RivalRec): string {
  if (r.played === 0) return `${label} — never played`;
  const gd = r.goals_for - r.goals_against;
  return `${label} ${r.wins}-${r.draws}-${r.losses} · ${r.goals_for}–${r.goals_against} (${gd >= 0 ? '+' : ''}${gd})`;
}

/** Compact one-line form for the collapsed row. */
function venueShort(label: string, r: RivalRec): string {
  if (r.played === 0) return `${label} —`;
  return `${label} ${r.wins}-${r.draws}-${r.losses}`;
}

/* ── 6 · grounds ── */
function GroundsCard({ grounds }: { grounds: Universe['grounds'] }) {
  if (grounds.total === 0) return null;
  return (
    <SectionCard title="Grounds" meta={`${grounds.total} visited`}>
      {grounds.top.length > 0 && (
        <div style={{ marginBottom: grounds.fortress || grounds.graveyard ? 13 : 0 }}>
          <RankBars
            rows={grounds.top.slice(0, 5).map((g) => ({
              name: g.stadium,
              value: g.matches,
              sub: `${g.wins}-${g.draws}-${g.losses} · ${g.win_rate}% win`,
            }))}
          />
        </div>
      )}

      {(grounds.fortress || grounds.graveyard) && (
        <div className="rsplit">
          {grounds.fortress && (
            <div
              className="rsplit-c"
              style={{ border: '1px solid color-mix(in srgb, var(--pos) 26%, transparent)' }}
            >
              <div className="rsplit-l" style={{ color: 'var(--pos)' }}>
                Fortress
              </div>
              <div className="exp rsplit-v" title={grounds.fortress.stadium}>
                {shortGround(grounds.fortress.stadium)}
              </div>
              <div className="rsplit-meta">
                <span className="fmx-num">
                  {grounds.fortress.wins}-{grounds.fortress.draws}-{grounds.fortress.losses}
                </span>
                <span className="fmx-num" style={{ color: 'var(--pos)' }}>
                  {grounds.fortress.win_rate}%
                </span>
              </div>
              <div className="bar">
                <i style={{ width: `${Math.max(2, grounds.fortress.win_rate)}%`, background: 'var(--pos)' }} />
              </div>
            </div>
          )}
          {grounds.graveyard && (
            <div
              className="rsplit-c"
              style={{ border: '1px solid color-mix(in srgb, var(--neg) 26%, transparent)' }}
            >
              <div className="rsplit-l" style={{ color: 'var(--neg)' }}>
                Graveyard
              </div>
              <div className="exp rsplit-v" title={grounds.graveyard.stadium}>
                {shortGround(grounds.graveyard.stadium)}
              </div>
              <div className="rsplit-meta">
                <span className="fmx-num">
                  {grounds.graveyard.wins}-{grounds.graveyard.draws}-{grounds.graveyard.losses}
                </span>
                <span className="fmx-num" style={{ color: 'var(--neg)' }}>
                  {grounds.graveyard.win_rate}%
                </span>
              </div>
              <div className="bar">
                <i style={{ width: `${Math.max(2, grounds.graveyard.win_rate)}%`, background: 'var(--neg)' }} />
              </div>
            </div>
          )}
        </div>
      )}

      {grounds.never_lost > 0 && (
        <div className="kv" style={{ marginTop: 11 }}>
          <span className="k">Never lost at</span>
          <span className="v">
            {grounds.never_lost} {grounds.never_lost === 1 ? 'ground' : 'grounds'}
            <small>min 3 visits</small>
          </span>
        </div>
      )}
    </SectionCard>
  );
}

/** Stadium names run long ("Estadio Santiago Bernabéu"); the record cards have
 *  room for about two words, and the full name stays in the title attribute. */
function shortGround(name: string): string {
  const drop = /^(estadio|stadio|stade|estádio|staden)\s+/i;
  const trimmed = name.replace(drop, '');
  const words = trimmed.split(/\s+/);
  return words.length <= 2 ? trimmed : words.slice(0, 2).join(' ');
}

/* ── 7 · match records ── */
function RecordsCard({
  records,
  saveById,
}: {
  records: Universe['records'];
  saveById: Map<number, UniverseSave>;
}) {
  const { biggest_win: win, heaviest_defeat: loss, streaks, distribution } = records;
  const mode = distribution.indexOf(Math.max(...distribution));
  const peak = mode > 0 ? mode : -1;
  return (
    <SectionCard title="Match records" meta="all-time">
      {(win || loss) && (
        <div className="rsplit" style={{ marginBottom: 13 }}>
          {win && <RecordCell m={win} tone="pos" label="Biggest win" saveById={saveById} />}
          {loss && <RecordCell m={loss} tone="neg" label="Heaviest defeat" saveById={saveById} />}
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <Tiles
          cols={4}
          tiles={[
            { value: streaks.win, label: 'Win streak', tone: 'pos' },
            { value: streaks.unbeaten, label: 'Unbeaten' },
            { value: streaks.clean_sheet, label: 'CS streak' },
            { value: streaks.scoring, label: 'Scoring run' },
          ]}
        />
      </div>

      <div className="st-lab" style={{ marginBottom: 20 }}>
        Goals scored per match
      </div>
      <Histogram
        values={distribution}
        highlight={peak}
        height={74}
        labels={['0', '1', '2', '3', '4', '5', '6+']}
      />
    </SectionCard>
  );
}

function RecordCell({
  m,
  tone,
  label,
  saveById,
}: {
  m: RecordMatch;
  tone: 'pos' | 'neg';
  label: string;
  saveById: Map<number, UniverseSave>;
}) {
  const save = saveById.get(m.save_id);
  return (
    <div className="rsplit-c">
      <div className="rsplit-l" style={{ color: `var(--${tone})` }}>
        {label}
      </div>
      <div className="exp rsplit-v fmx-num">
        {m.goals_for}–{m.goals_against}
      </div>
      <div className="rsplit-meta">
        <span style={{ color: 'var(--ink-2)', fontWeight: 600 }}>
          <bdi>{m.opponent}</bdi>
        </span>
      </div>
      <div className="rank-sub" style={{ margin: 0 }}>
        <SrcDot save={save} />
        {m.competition ? <bdi>{m.competition}</bdi> : null}
        {m.season_name ? ` · ${m.season_name}` : ''}
      </div>
    </div>
  );
}

/* ── 8 · trophy cabinet ── */
function TrophyCard({
  trophies,
  saveById,
}: {
  trophies: Universe['trophies'];
  saveById: Map<number, UniverseSave>;
}) {
  if (trophies.length === 0) return null;
  const total = trophies.reduce((a, t) => a + t.count, 0);
  const clubs = new Set(trophies.flatMap((t) => t.save_ids)).size;
  const shown = trophies.slice(0, 6);
  const rest = trophies.slice(6);
  const restCount = rest.reduce((a, t) => a + t.count, 0);
  return (
    <SectionCard
      title="Trophy cabinet"
      meta={`${total} across ${clubs} ${clubs === 1 ? 'save' : 'saves'}`}
    >
      {shown.map((t) => {
        // Oldest first, so a cabinet reads chronologically however the
        // seasons happen to have been created.
        const labels = t.seasons.map(shortSeason).sort((a, b) => a.localeCompare(b));
        const listed = labels.slice(0, SEASONS_PER_TROPHY);
        const hidden = labels.length - listed.length;
        return (
          <div className="kv stack" key={t.competition}>
            <span className="k">
              <SrcDot save={saveById.get(t.save_ids[0])} />
              <bdi>{t.competition}</bdi>
            </span>
            <span className="v" style={{ color: 'var(--gold)' }}>×{t.count}</span>
            {listed.length > 0 && (
              <span className="kv-sub">
                {listed.join(', ')}
                {hidden > 0 ? ` +${hidden}` : ''}
              </span>
            )}
          </div>
        );
      })}
      {rest.length > 0 && (
        <div className="kv">
          <span className="k" style={{ color: 'var(--ink-4)' }}>
            + {rest.length} more
          </span>
          <span className="v" style={{ color: 'var(--ink-3)' }}>
            {restCount} {restCount === 1 ? 'trophy' : 'trophies'}
          </span>
        </div>
      )}
    </SectionCard>
  );
}

/** How many season labels a trophy row lists before collapsing to "+N".
 *  Enough to read the run at a glance without the line taking over the card. */
const SEASONS_PER_TROPHY = 6;

/* ── 9 · the data ── */
function DataCard({
  advanced,
  coverage,
}: {
  advanced: Universe['advanced'];
  coverage: Universe['coverage'];
}) {
  if (!advanced && !coverage) return null;
  const tiles = advanced
    ? [
        { value: fmtPct(advanced.avg_possession), label: 'Possession' },
        { value: advanced.avg_xg != null ? advanced.avg_xg.toFixed(2) : '—', label: 'xG' },
        { value: fmtPct(advanced.avg_pass_accuracy), label: 'Pass acc.' },
        { value: advanced.avg_shots != null ? advanced.avg_shots.toFixed(1) : '—', label: 'Shots' },
        { value: fmtPct(advanced.shots_on_target_pct), label: 'On target' },
        { value: fmtPct(advanced.avg_shot_conversion), label: 'Conversion' },
      ]
    : [];
  return (
    <SectionCard title="The data" meta="career averages">
      {tiles.length > 0 && (
        <div style={{ marginBottom: coverage ? 14 : 0 }}>
          <Tiles cols={3} tiles={tiles} />
        </div>
      )}

      {coverage && (
        <>
          <div className="st-lab" style={{ marginBottom: 9 }}>
            Coverage{' '}
            <span style={{ color: 'var(--ink-4)', letterSpacing: 0, textTransform: 'none' }}>
              · how complete the tracking is
            </span>
          </div>
          <HBars
            lw={104}
            rows={[
              { label: 'Player stats', pct: coverage.player_stats, value: `${Math.round(coverage.player_stats)}%`, color: coverageTone(coverage.player_stats) },
              { label: 'Advanced', pct: coverage.advanced, value: `${Math.round(coverage.advanced)}%`, color: coverageTone(coverage.advanced) },
              { label: 'Stadium', pct: coverage.stadium, value: `${Math.round(coverage.stadium)}%`, color: coverageTone(coverage.stadium) },
            ]}
          />
          {coverage.missing > 0 && (
            <div className="kv" style={{ marginTop: 10 }}>
              <span className="k">Matches without advanced stats</span>
              <span className="v" style={{ color: 'var(--warn)' }}>
                {coverage.missing.toLocaleString()}
                <small>of {coverage.matches.toLocaleString()}</small>
              </span>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}

function coverageTone(pct: number): string {
  return pct >= 85 ? 'var(--pos)' : pct >= 55 ? 'var(--warn)' : 'var(--neg)';
}

function fmtPct(v: number | null): string {
  return v != null ? `${v}%` : '—';
}
