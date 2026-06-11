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
   - Last-match hero card
   - Trophies-this-season strip (only when present)
   - 8-tile season summary KPI grid
   - Recent matches (top 5, most recent first)
   - Current streaks strip
   - Top scorers (top 5)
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
  position?: string | null;
  goals: number;
  assists: number;
  matches_played: number;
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
  bestUnbeatenStreak: number;
  bestScoringRunStreak: number;
  bestCleanSheetStreak: number;
};

type SeasonStats = {
  teamStats: TeamStats | null;
  playerStats: Player[];
  matches: Match[];
  streaks: Streaks;
  seasonTrophies: Array<{
    id: number;
    competition: string;
    result: string;
    details: string | null;
  }>;
};

type SeasonSummary = { id: number; name: string };

type HofEntry = {
  category?: string;
  player_name?: string;
  shirt_number?: number | null;
};

export type DashboardProps = {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
  /** Navigate back to the SavesHome opening screen. */
  onBackToHome?: () => void;
};

export function Dashboard({ saves, activeSave, onActiveSaveChange, onBackToHome }: DashboardProps) {
  const seasonsUrl = activeSave ? `/api/seasons?saveId=${activeSave.id}` : null;
  const { data: seasons } = useFetch<SeasonSummary[]>(seasonsUrl);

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

  // Shirt numbers live on hall_of_fame entries, keyed by team_name. The
  // season stats endpoint doesn't include them, so we fetch separately.
  const hofUrl =
    activeSave?.team_name
      ? `/api/hall-of-fame/${encodeURIComponent(activeSave.team_name)}?saveId=${activeSave.id}`
      : null;
  const { data: hof } = useFetch<{ historical?: HofEntry[] }>(hofUrl);

  const shirtByName = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of hof?.historical ?? []) {
      if (h.player_name && h.shirt_number != null) {
        map[h.player_name] = h.shirt_number;
      }
    }
    return map;
  }, [hof]);

  const sortedMatches = React.useMemo(
    () => sortMatchesByDateDesc(stats?.matches ?? []),
    [stats?.matches]
  );
  const lastMatch = sortedMatches[0] ?? null;

  return (
    <main className="max-w-6xl mx-auto px-4 md:px-6 py-6 pb-24">
      <DashboardHeader
        saves={saves}
        activeSave={activeSave}
        onActiveSaveChange={onActiveSaveChange}
        seasons={seasons ?? []}
        activeSeason={activeSeason}
        onActiveSeasonChange={setActiveSeasonId}
        onBackToHome={onBackToHome}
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
      ) : sortedMatches.length === 0 ? (
        <KpiTile className="mt-6">
          <EmptyState
            icon={<span>⚽</span>}
            title="No matches yet"
            description="Upload a Football Manager screenshot in the legacy app to see this season come to life."
          />
        </KpiTile>
      ) : (
        <>
          {lastMatch && <LastMatchHero match={lastMatch} clubName={activeSave.team_name} />}

          {stats?.seasonTrophies && stats.seasonTrophies.length > 0 && (
            <TrophiesStrip trophies={stats.seasonTrophies} />
          )}

          <KpiGridSection teamStats={stats?.teamStats ?? null} matches={sortedMatches} />

          <RecentMatchesSection matches={sortedMatches.slice(1, 6)} />

          <StreaksStrip streaks={stats?.streaks} />

          <TopScorersSection players={stats?.playerStats ?? []} shirtByName={shirtByName} />
        </>
      )}
    </main>
  );
}

/* ─── Sorting helper ──────────────────────────────────────────────────── */

function sortMatchesByDateDesc(matches: Match[]): Match[] {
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
  onBackToHome,
}: {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
  seasons: SeasonSummary[];
  activeSeason: SeasonSummary | null;
  onActiveSeasonChange: (id: number) => void;
  onBackToHome?: () => void;
}) {
  return (
    <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        {onBackToHome && (
          <button
            type="button"
            onClick={onBackToHome}
            aria-label="Back to saves"
            className="shrink-0 w-9 h-9 rounded-lg bg-[#0a0a15] border border-[#1f2030] text-gray-400 hover:text-white hover:border-[#2a2a3a] flex items-center justify-center"
          >
            ←
          </button>
        )}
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

/* ─── Last match hero ─────────────────────────────────────────────────── */

function LastMatchHero({
  match,
  clubName,
}: {
  match: Match;
  clubName: string | null;
}) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';
  const resultStyles = {
    W: 'from-emerald-500/15 to-transparent border-emerald-500/30',
    D: 'from-gray-500/10 to-transparent border-gray-500/30',
    L: 'from-rose-500/15 to-transparent border-rose-500/30',
  } as const;
  const resultText = {
    W: 'text-emerald-400',
    D: 'text-gray-400',
    L: 'text-rose-400',
  } as const;
  const resultLabel = { W: 'Win', D: 'Draw', L: 'Loss' } as const;

  const homeName = match.venue === 'home' ? clubName ?? 'You' : match.opponent;
  const awayName = match.venue === 'home' ? match.opponent : clubName ?? 'You';
  const homeScore = match.venue === 'home' ? match.goals_for : match.goals_against;
  const awayScore = match.venue === 'home' ? match.goals_against : match.goals_for;

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Last match</LabelTiny>
      <div
        className={`bg-gradient-to-br border rounded-2xl p-4 md:p-5 ${resultStyles[result]}`}
      >
        <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-gray-500 mb-3">
          <span>{match.competition}</span>
          {match.match_date && <span>{formatDate(match.match_date)}</span>}
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0 text-right">
            <p className="text-sm md:text-base font-semibold text-white truncate">{homeName}</p>
            <p className="text-[10px] text-gray-500">Home</p>
          </div>
          <div className="flex items-center gap-2 md:gap-3 tabular-nums">
            <span className="text-3xl md:text-4xl font-bold text-white">{homeScore}</span>
            <span className="text-gray-600">–</span>
            <span className="text-3xl md:text-4xl font-bold text-white">{awayScore}</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm md:text-base font-semibold text-white truncate">{awayName}</p>
            <p className="text-[10px] text-gray-500">Away</p>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-center">
          <span className={`text-xs font-bold uppercase tracking-widest ${resultText[result]}`}>
            {resultLabel[result]}
          </span>
        </div>
      </div>
    </section>
  );
}

/* ─── Trophies strip ──────────────────────────────────────────────────── */

/**
 * Classify a season_trophies row as a championship win, a runner-up
 * finish, or a neutral result (qualified, semi-final, etc). We can't
 * inspect the competition because the schema is one row per result —
 * so we look at both the result string and the details for the
 * winning-keyword signals.
 */
function trophyTone(result: string, details: string | null): 'gold' | 'silver' | 'neutral' {
  const text = `${result ?? ''} ${details ?? ''}`.toLowerCase();
  // Champions / winners / position-1 / 1st / "promoted as champions" — all gold.
  if (/champion|winner|promoted|gold/.test(text)) return 'gold';
  if (/\bposition[- ]?0*1\b/.test(text)) return 'gold';
  if (/\b1(st)?\b/.test(text) && !/\b1(st)?[- ](leg|half|round)\b/.test(text)) return 'gold';
  if (/runner[- ]?up|silver|2nd|second/.test(text)) return 'silver';
  return 'neutral';
}

function TrophiesStrip({
  trophies,
}: {
  trophies: SeasonStats['seasonTrophies'];
}) {
  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Trophies this season</LabelTiny>
      <div className="flex flex-wrap gap-2">
        {trophies.map((t) => {
          const tone = trophyTone(t.result, t.details);
          const icon = tone === 'gold' ? '🏆' : tone === 'silver' ? '🥈' : '🎖️';
          return (
            <div
              key={t.id}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border"
              style={{
                background: 'rgba(251,191,36,0.10)',
                borderColor: 'rgba(251,191,36,0.35)',
              }}
            >
              <span className="text-base">{icon}</span>
              <div className="leading-tight">
                <p className="text-xs font-semibold" style={{ color: '#fbbf24' }}>
                  {t.competition}
                </p>
                <p className="text-[10px] text-gray-400">
                  {prettyResult(t.result)}
                  {t.details ? ` · ${t.details}` : ''}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Cosmetic rewrite of the raw result string so the chip reads naturally
 * ("Champions" instead of "position-1"). The raw value stays in the DB.
 */
function prettyResult(result: string): string {
  if (!result) return '';
  const trimmed = result.trim();
  if (/^position[- ]?0*1$/i.test(trimmed)) return 'Champions';
  if (/^position[- ]?0*2$/i.test(trimmed)) return 'Runner-up';
  if (/^winner$/i.test(trimmed)) return 'Winner';
  if (/^qualified$/i.test(trimmed)) return 'Qualified';
  if (/^runner[- ]?up$/i.test(trimmed)) return 'Runner-up';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/* ─── KPI grid ────────────────────────────────────────────────────────── */

function KpiGridSection({
  teamStats,
  matches,
}: {
  teamStats: TeamStats | null;
  matches: Match[];
}) {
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
          value={`${teamStats?.goals_for ?? 0}–${teamStats?.goals_against ?? 0}`}
          small
        />
        <KpiCard label="Possession" value={`${teamStats?.average_possession ?? '0.0'}%`} small />
        <KpiCard label="xG / match" value={teamStats?.xg ?? '0.00'} small />
        <KpiCard
          label="Shot conversion"
          value={teamStats?.shot_conversion ? `${teamStats.shot_conversion}%` : '0%'}
          small
          tooltip="Goals as a % of total shots."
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
  tooltip,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  small?: boolean;
  tooltip?: string;
}) {
  return (
    <KpiTile>
      <p
        className="text-[10px] text-gray-500 uppercase tracking-wider"
        title={tooltip}
      >
        {label}
      </p>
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

  const current: Array<{ label: string; value: number; emoji: string }> = [
    { label: 'Win streak', value: streaks.overallWinStreak, emoji: '🔥' },
    { label: 'Unbeaten', value: streaks.unbeatenStreak, emoji: '🛡️' },
    { label: 'Scoring', value: streaks.scoringStreak, emoji: '⚽' },
    { label: 'Clean sheets', value: streaks.cleanSheetStreak, emoji: '🧤' },
  ];
  const best: Array<{ label: string; value: number; emoji: string }> = [
    { label: 'Best wins', value: streaks.bestOverallWinStreak ?? 0, emoji: '🔥' },
    { label: 'Best unbeaten', value: streaks.bestUnbeatenStreak ?? 0, emoji: '🛡️' },
    { label: 'Best scoring', value: streaks.bestScoringRunStreak ?? 0, emoji: '⚽' },
    { label: 'Best clean sheets', value: streaks.bestCleanSheetStreak ?? 0, emoji: '🧤' },
  ];

  // When no current streak is running (typical after a single bad result),
  // surface the season-best instead. Previously this section disappeared
  // entirely, which left the page looking half-empty.
  const allCurrentZero = current.every((i) => !i.value);
  const items = allCurrentZero ? best : current;
  const heading = allCurrentZero ? 'Season best streaks' : 'Current streaks';

  if (items.every((i) => !i.value)) return null;

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">{heading}</LabelTiny>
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

function TopScorersSection({
  players,
  shirtByName,
}: {
  players: Player[];
  shirtByName: Record<string, number>;
}) {
  const top = React.useMemo(
    () =>
      [...players]
        .filter((p) => (p.goals ?? 0) > 0)
        .sort((a, b) => b.goals - a.goals || b.assists - a.assists)
        .slice(0, 5),
    [players]
  );

  if (top.length === 0) return null;

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Top scorers</LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">
          {top.map((p, i) => {
            const shirt = shirtByName[p.name];
            return (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-4 text-center text-xs font-bold text-gray-500">{i + 1}</span>
                {shirt != null ? (
                  <ShirtNumber number={shirt} size="sm" tone={i === 0 ? 'team' : 'muted'} />
                ) : p.position ? (
                  <span className="shrink-0 w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-[9px] font-bold bg-[#1f2030] text-gray-300">
                    {p.position}
                  </span>
                ) : null}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white truncate">{p.name}</p>
                  <p className="text-[10px] text-gray-500">
                    {p.matches_played} {p.matches_played === 1 ? 'app' : 'apps'} · {p.assists}{' '}
                    {p.assists === 1 ? 'assist' : 'assists'}
                  </p>
                </div>
                <p className="text-base font-bold team-text tabular-nums">{p.goals}</p>
              </li>
            );
          })}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Recent matches ──────────────────────────────────────────────────── */

function RecentMatchesSection({ matches }: { matches: Match[] }) {
  if (matches.length === 0) return null;

  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Recent matches</LabelTiny>
      <div className="space-y-2">
        {matches.map((m) => {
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
