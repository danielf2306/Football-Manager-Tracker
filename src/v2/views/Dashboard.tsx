import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ClubBadge } from '@/src/components/ui/ClubBadge';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { CountUp, Ring, GlowField, resultTint } from '../components/motion';
import { clubAccent } from '../lib/clubColor';
import type { Save } from '../types/api';
import {
  LeagueTableSection,
  type LeagueEntry,
  type LeagueSnapshot,
} from './LeagueTableSection';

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

type Standing = {
  position: number;
  points: number;
  totalTeams: number;
} | null;

/**
 * The most-played competition each season is treated as "the league" for
 * the purpose of calculating league points. Cups have far fewer matches,
 * so the simple max-count heuristic is robust enough.
 */
function detectLeagueCompetition(matches: Match[]): string | null {
  if (matches.length === 0) return null;
  const counts = new Map<string, number>();
  for (const m of matches) {
    counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
  }
  let best: string | null = null;
  let max = 0;
  for (const [c, n] of counts) {
    if (n > max) {
      max = n;
      best = c;
    }
  }
  return best;
}

/**
 * Pull the user's position from the freshest league table snapshot.
 * Prefers a `is_user_team` flag when the snapshot has one, otherwise
 * matches on the active save's team name.
 */
function deriveStanding(
  snapshots: LeagueSnapshot[],
  teamName: string | null
): Standing {
  if (snapshots.length === 0 || !teamName) return null;
  const sorted = [...snapshots].sort((a, b) => {
    if (b.matches_played_at_upload !== a.matches_played_at_upload) {
      return b.matches_played_at_upload - a.matches_played_at_upload;
    }
    return b.uploaded_at.localeCompare(a.uploaded_at);
  });
  const latest = sorted[0];
  const me =
    latest.entries.find((e) => e.is_user_team === 1) ??
    latest.entries.find((e) => e.team_name === teamName);
  if (!me) return null;
  return {
    position: me.position,
    points: me.points,
    totalTeams: latest.entries.length,
  };
}

/**
 * Human ordinal suffix — "1st", "2nd", "3rd", "4th". Used by the
 * Position KPI tile.
 */
function ordinal(n: number): string {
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

export type DashboardProps = {
  saves: Save[];
  activeSave: Save | null;
  onActiveSaveChange: (id: number) => void;
  /** Navigate back to the SavesHome opening screen. */
  onBackToHome?: () => void;
  /**
   * When true, the Dashboard skips its own header / pickers / fetching and
   * expects everything via props. Used by SaveScope, which lifts shared
   * state for all in-save tabs. The legacy mount (no chromeless) is gone —
   * SaveScope is now the only caller, but the prop is kept explicit so any
   * future standalone usage stays type-safe.
   */
  chromeless?: boolean;
  stats?: SeasonStats | null;
  statsLoading?: boolean;
  activeSeasonId?: number | null;
  activeSeasonName?: string | null;
  shirtByName?: Record<string, number>;
  onSelectMatch?: (matchId: number) => void;
  onGoToMatches?: () => void;
  onSelectTeam?: (teamName: string) => void;
  /**
   * League table snapshots for the active season — hoisted to SaveScope so
   * the fetch starts in parallel with the stats / HoF calls. When omitted,
   * Dashboard skips the standings section (no fallback fetch, which would
   * defeat the point of hoisting).
   */
  leagueSnapshots?: LeagueSnapshot[] | null;
  leagueQualOverrides?: Record<number, string>;
  onUploadLeagueTable?: () => void;
  onEditLeagueEntry?: (entry: LeagueEntry) => void;
  onDeleteLeagueSnapshot?: (snapshotId: number) => void;
};

export function Dashboard({
  activeSave,
  stats: statsProp,
  statsLoading = false,
  activeSeasonId,
  shirtByName: shirtProp,
  onSelectMatch,
  onGoToMatches,
  onSelectTeam,
  leagueSnapshots,
  leagueQualOverrides,
  onUploadLeagueTable,
  onEditLeagueEntry,
  onDeleteLeagueSnapshot,
  chromeless = false,
}: DashboardProps) {
  const stats = statsProp ?? null;
  const shirtByName = shirtProp ?? {};
  const sortedMatches = React.useMemo(
    () => sortMatchesByDateDesc(stats?.matches ?? []),
    [stats?.matches]
  );
  const lastMatch = sortedMatches[0] ?? null;

  // League table snapshots are fetched in SaveScope so the request starts
  // in parallel with the stats / HoF calls. Position KPI uses the freshest
  // snapshot; the LeagueTableSection below renders the whole picker.
  const snapshots = leagueSnapshots ?? null;
  const standing = React.useMemo(
    () => deriveStanding(snapshots ?? [], activeSave?.team_name ?? null),
    [snapshots, activeSave?.team_name]
  );
  // Heuristic — the most-played competition each season is "the league".
  // Drives qualification colouring in the standings table.
  const leagueName = React.useMemo(
    () => detectLeagueCompetition(sortedMatches),
    [sortedMatches]
  );
  // User's last 5 league results — drives the W/D/L form pips on the
  // user's row in the standings table.
  const userForm = React.useMemo<Array<'W' | 'D' | 'L'>>(() => {
    if (!leagueName) return [];
    const league = sortedMatches.filter((m) => m.competition === leagueName);
    // sortedMatches is desc, so reverse to oldest → newest then take last 5.
    return [...league]
      .reverse()
      .slice(-5)
      .map((m) =>
        m.goals_for > m.goals_against
          ? ('W' as const)
          : m.goals_for === m.goals_against
            ? ('D' as const)
            : ('L' as const),
      );
  }, [sortedMatches, leagueName]);

  // When mounted inside HomeView the parent already provides the
  // max-w-6xl wrapper so the hero + body share padding; rendering our own
  // here would double-pad. The legacy non-chromeless mount still gets the
  // wrapper for backwards compat (no current caller, but the prop is
  // documented as type-safe for future standalone use).
  const Wrapper: React.FC<{ children: React.ReactNode }> = chromeless
    ? ({ children }) => <>{children}</>
    : ({ children }) => (
        <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">{children}</div>
      );

  return (
    <Wrapper>
      {!activeSave ? (
        <KpiTile>
          <EmptyState
            icon={<span>📁</span>}
            title="Pick a save"
            description="Choose one of your FM saves to see its season summary."
          />
        </KpiTile>
      ) : statsLoading && !stats ? (
        <DashboardSkeleton />
      ) : sortedMatches.length === 0 ? (
        <KpiTile>
          <EmptyState
            icon={<span>⚽</span>}
            title="No matches yet"
            description="Upload a Football Manager screenshot in the legacy app to see this season come to life."
          />
        </KpiTile>
      ) : (
        <>
          {lastMatch && (
            <LastMatchHero
              match={lastMatch}
              clubName={activeSave.team_name}
              onClick={onSelectMatch ? () => onSelectMatch(lastMatch.id) : undefined}
            />
          )}

          {stats?.seasonTrophies && stats.seasonTrophies.length > 0 && (
            <TrophiesStrip trophies={stats.seasonTrophies} />
          )}

          <KpiGridSection
            teamStats={stats?.teamStats ?? null}
            matches={sortedMatches}
            standing={standing}
          />

          <LeagueTableSection
            snapshots={snapshots}
            teamName={activeSave?.team_name ?? null}
            leagueName={leagueName}
            qualOverrides={leagueQualOverrides}
            userForm={userForm}
            onSelectTeam={onSelectTeam}
            onUploadSnapshot={onUploadLeagueTable}
            onEditEntry={onEditLeagueEntry}
            onDeleteSnapshot={onDeleteLeagueSnapshot}
          />

          <RecentMatchesSection
            matches={sortedMatches.slice(1, 6)}
            onSelect={onSelectMatch}
            onSeeAll={onGoToMatches}
          />

          <StreaksStrip streaks={stats?.streaks} />

          <TopScorersSection players={stats?.playerStats ?? []} shirtByName={shirtByName} />
        </>
      )}
    </Wrapper>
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

// The save / season pickers and the back-to-saves arrow now live in
// SaveScope's NavShell header. Dashboard is rendered headless inside it.

/* ─── Last match hero ─────────────────────────────────────────────────── */

function LastMatchHero({
  match,
  clubName,
  onClick,
}: {
  match: Match;
  onClick?: () => void;
  clubName: string | null;
}) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';
  const tint = resultTint(result);
  const pill = {
    W: { bg: 'var(--pos-soft)', fg: 'var(--pos)', label: 'WIN' },
    D: { bg: 'var(--surface-3)', fg: 'var(--ink-2)', label: 'DRAW' },
    L: { bg: 'var(--neg-soft)', fg: 'var(--neg)', label: 'LOSS' },
  }[result];

  const homeName = match.venue === 'home' ? clubName ?? 'You' : match.opponent;
  const awayName = match.venue === 'home' ? match.opponent : clubName ?? 'You';
  const homeScore = match.venue === 'home' ? match.goals_for : match.goals_against;
  const awayScore = match.venue === 'home' ? match.goals_against : match.goals_for;
  // Tint the opponent's name with their club colour — same identity colouring
  // as the matches list, so Home and Matches read consistently.
  const accent = clubAccent(match.opponent);
  const opponentSide: 'home' | 'away' = match.venue === 'home' ? 'away' : 'home';
  const clubNameStyle = { ['--club-h' as never]: accent.h, ['--club-s' as never]: accent.s };

  return (
    <section className="mt-6" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
          Last match
        </span>
        {match.match_date && (
          <span className="fmx-num text-[11px] font-semibold" style={{ color: 'var(--ink-3)' }}>
            {formatDate(match.match_date)}
          </span>
        )}
      </div>
      <div
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onClick={onClick}
        onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
        className={`fmx-press relative overflow-hidden rounded-2xl border ${onClick ? 'cursor-pointer' : ''}`}
        style={{
          background:
            'linear-gradient(150deg, color-mix(in srgb, ' +
            tint +
            ' 14%, var(--surface)), var(--surface) 62%)',
          borderColor: 'color-mix(in srgb, ' + tint + ' 30%, var(--line-soft))',
          padding: '18px 16px',
        }}
      >
        <GlowField tint={tint} />
        <div className="relative flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0 text-right">
            <p
              className={'text-[13px] font-bold truncate' + (opponentSide === 'home' ? ' fmx-club-name' : '')}
              style={opponentSide === 'home' ? clubNameStyle : { color: 'var(--ink)' }}
            >
              {homeName}
            </p>
            <p className="text-[10.5px] font-semibold" style={{ color: 'var(--ink-3)' }}>Home</p>
          </div>
          <div className="text-center shrink-0">
            <div
              className="fmx-exp fmx-num"
              style={{ fontSize: 40, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1, color: 'var(--ink)' }}
            >
              <CountUp value={homeScore} dur={650} />
              <span style={{ color: 'var(--ink-4)', margin: '0 5px' }}>–</span>
              <CountUp value={awayScore} dur={650} />
            </div>
            <div className="mt-2.5">
              <span
                className="inline-flex items-center h-[22px] px-2.5 rounded-full text-[11px] font-bold tracking-wide"
                style={{ background: pill.bg, color: pill.fg }}
              >
                {pill.label}
              </span>
            </div>
          </div>
          <div className="flex-1 min-w-0">
            <p
              className={'text-[13px] font-bold truncate' + (opponentSide === 'away' ? ' fmx-club-name' : '')}
              style={opponentSide === 'away' ? clubNameStyle : { color: 'var(--ink)' }}
            >
              {awayName}
            </p>
            <p className="text-[10.5px] font-semibold" style={{ color: 'var(--ink-3)' }}>Away</p>
          </div>
        </div>
        <div className="relative mt-3 pt-2 text-center" style={{ borderTop: '1px solid var(--line-soft)' }}>
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--ink-3)' }}>
            {match.competition}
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
                <p className="text-[10px] text-[color:var(--ink-2)]">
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
  standing,
}: {
  teamStats: TeamStats | null;
  matches: Match[];
  standing: Standing;
}) {
  // W-D-L counts span every competition (so "Matches" stays the season
  // total). Points + position are league-only — counting cup ties as
  // league points was the bug reported on the live site.
  const overall = React.useMemo(() => {
    let w = 0;
    let d = 0;
    let l = 0;
    for (const m of matches) {
      if (m.goals_for > m.goals_against) w++;
      else if (m.goals_for === m.goals_against) d++;
      else l++;
    }
    return { w, d, l };
  }, [matches]);

  const league = React.useMemo(() => detectLeagueCompetition(matches), [matches]);
  const leaguePoints = React.useMemo(() => {
    if (!league) return 0;
    let w = 0;
    let d = 0;
    for (const m of matches) {
      if (m.competition !== league) continue;
      if (m.goals_for > m.goals_against) w++;
      else if (m.goals_for === m.goals_against) d++;
    }
    return w * 3 + d;
  }, [matches, league]);

  // Standing.points trumps our derived figure when the user has uploaded
  // a snapshot — the table is the source of truth (handles deductions,
  // adjustments, league-played-but-not-uploaded gaps).
  const displayPoints = standing?.points ?? leaguePoints;
  const total = overall.w + overall.d + overall.l;
  const winRate = total > 0 ? Math.round((overall.w / total) * 100) : 0;

  return (
    <section className="mt-6" style={{ fontFamily: 'var(--font-sans)' }}>
      <span className="block mb-2 text-[11px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
        Season summary
      </span>

      {/* Headline card: position/points + win-rate ring + W-D-L */}
      <div
        className="relative overflow-hidden rounded-2xl border"
        style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 16 }}
      >
        <div
          className="absolute"
          style={{ right: -30, top: -30, width: 120, height: 120, borderRadius: '50%', background: 'var(--accent-soft)' }}
        />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--accent)' }}>
              {standing ? 'Position' : 'Points'}
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="fmx-exp fmx-num" style={{ fontSize: 44, fontWeight: 800, lineHeight: 0.9, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
                {standing ? (
                  <>
                    <CountUp value={standing.position} dur={700} />
                    <span style={{ fontSize: 17, color: 'var(--ink-3)' }}>{ordinalSuffix(standing.position)}</span>
                  </>
                ) : (
                  <CountUp value={displayPoints} dur={700} />
                )}
              </span>
              <span className="fmx-num text-[12px] font-semibold" style={{ color: 'var(--ink-3)' }}>
                {standing ? `of ${standing.totalTeams}` : 'pts'}
              </span>
            </div>
            <div className="fmx-num mt-2 text-[12px] font-semibold" style={{ color: 'var(--ink-3)' }}>
              {standing ? `${displayPoints} pts` : league ? `${league} only` : 'League points'}
            </div>
          </div>

          <Ring pct={winRate} size={72} sw={7} tint="var(--accent)">
            <div className="text-center">
              <div className="fmx-exp fmx-num" style={{ fontSize: 16, fontWeight: 800, lineHeight: 1, color: 'var(--ink)' }}>
                <CountUp value={winRate} suffix="%" />
              </div>
              <div className="text-[8px] font-bold tracking-[0.06em]" style={{ color: 'var(--ink-3)' }}>WINS</div>
            </div>
          </Ring>
        </div>

        <div className="relative mt-3 flex gap-2">
          {([['W', overall.w, 'var(--pos)', 'var(--pos-soft)'], ['D', overall.d, 'var(--ink-2)', 'var(--surface-3)'], ['L', overall.l, 'var(--neg)', 'var(--neg-soft)']] as const).map(
            ([k, v, fg, bg]) => (
              <div key={k} className="flex-1 rounded-xl px-3 py-2 text-center" style={{ background: bg }}>
                <div className="fmx-exp fmx-num" style={{ fontSize: 18, fontWeight: 800, color: fg }}>
                  <CountUp value={v} dur={600} />
                </div>
                <div className="text-[9px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--ink-3)' }}>
                  {k === 'W' ? 'Won' : k === 'D' ? 'Drawn' : 'Lost'}
                </div>
              </div>
            ),
          )}
        </div>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
        <KpiCard label="Matches" value={total} countUp />
        <KpiCard label="Goals" value={`${teamStats?.goals_for ?? 0}–${teamStats?.goals_against ?? 0}`} />
        <KpiCard label="Possession" value={`${teamStats?.average_possession ?? '0.0'}%`} />
        <KpiCard label="xG / match" value={teamStats?.xg ?? '0.00'} />
        <KpiCard
          label="Shot conversion"
          value={teamStats?.shot_conversion ? `${teamStats.shot_conversion}%` : '0%'}
          tooltip="Goals as a % of total shots."
        />
        {standing && <KpiCard label="League points" value={displayPoints} countUp />}
      </div>
    </section>
  );
}

function KpiCard({
  label,
  value,
  tooltip,
  countUp = false,
}: {
  label: string;
  value: React.ReactNode;
  tooltip?: string;
  countUp?: boolean;
}) {
  return (
    <div
      className="rounded-2xl border"
      style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 14 }}
    >
      <div className="text-[10.5px] font-bold uppercase tracking-[0.08em]" style={{ color: 'var(--ink-3)' }} title={tooltip}>
        {label}
      </div>
      <div className="fmx-exp fmx-num mt-1.5" style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink)' }}>
        {countUp && typeof value === 'number' ? <CountUp value={value} dur={800} /> : value}
      </div>
    </div>
  );
}

/** Bare ordinal suffix ("st" / "nd" / "rd" / "th") for a position number. */
function ordinalSuffix(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] ?? s[v] ?? s[0];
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
              <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-wider">{i.label}</p>
              <p
                className={
                  'text-xl font-bold tabular-nums ' +
                  (i.value > 0 ? 'team-text' : 'text-[color:var(--ink-3)]')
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
        <ul className="divide-y divide-[color:var(--line)]">
          {top.map((p, i) => {
            const shirt = shirtByName[p.name];
            return (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="w-4 text-center text-xs font-bold text-[color:var(--ink-3)]">{i + 1}</span>
                {shirt != null ? (
                  <ShirtNumber number={shirt} size="sm" tone={i === 0 ? 'team' : 'muted'} />
                ) : p.position ? (
                  <span className="shrink-0 w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-[9px] font-bold bg-[color:var(--surface-3)] text-[color:var(--ink-2)]">
                    {p.position}
                  </span>
                ) : null}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[color:var(--ink)] truncate">{p.name}</p>
                  <p className="text-[10px] text-[color:var(--ink-3)]">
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

function RecentMatchesSection({
  matches,
  onSelect,
  onSeeAll,
}: {
  matches: Match[];
  onSelect?: (matchId: number) => void;
  onSeeAll?: () => void;
}) {
  if (matches.length === 0) return null;

  return (
    <section className="mt-6">
      <div className="flex items-center justify-between mb-2">
        <LabelTiny>Recent matches</LabelTiny>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-[11px] team-text font-semibold hover:opacity-80"
          >
            See all →
          </button>
        )}
      </div>
      <div className="space-y-2">
        {matches.map((m) => {
          const result =
            m.goals_for > m.goals_against ? 'W' : m.goals_for === m.goals_against ? 'D' : 'L';
          const handleClick = onSelect ? () => onSelect(m.id) : undefined;
          const a = clubAccent(m.opponent);
          return (
            <KpiTile
              key={m.id}
              role={handleClick ? 'button' : undefined}
              tabIndex={handleClick ? 0 : undefined}
              onClick={handleClick}
              onKeyDown={
                handleClick ? (e) => (e.key === 'Enter' ? handleClick() : undefined) : undefined
              }
              className={
                'flex items-center gap-3 !py-3 transition-colors ' +
                (handleClick ? 'cursor-pointer hover:border-[color:var(--accent)]' : '')
              }
            >
              <ResultPill result={result} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[color:var(--ink)] truncate">
                  <span className="tabular-nums">
                    {m.goals_for}–{m.goals_against}
                  </span>{' '}
                  {m.venue === 'home' ? 'vs' : '@'}{' '}
                  <span className="fmx-club-name font-semibold" style={{ ['--club-h' as never]: a.h, ['--club-s' as never]: a.s }}>
                    {m.opponent}
                  </span>
                </p>
                <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                  {m.competition}
                  {m.match_date && ` · ${formatDate(m.match_date)}`}
                </p>
              </div>
              {handleClick && <span className="text-[color:var(--ink-4)] text-xs">→</span>}
            </KpiTile>
          );
        })}
      </div>
    </section>
  );
}

function ResultPill({ result }: { result: 'W' | 'D' | 'L' }) {
  const styles = {
    W: 'bg-emerald-500/15 text-[color:var(--pos)] border-emerald-500/40',
    D: 'bg-gray-500/15 text-[color:var(--ink-2)] border-gray-500/40',
    L: 'bg-rose-500/15 text-[color:var(--neg)] border-rose-500/40',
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
            <div className="h-3 w-16 bg-[color:var(--surface-3)] rounded mb-2" />
            <div className="h-7 w-12 bg-[color:var(--surface-3)] rounded" />
          </KpiTile>
        ))}
      </div>
    </div>
  );
}
