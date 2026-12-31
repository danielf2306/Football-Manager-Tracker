import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { CountUp, Ring } from '../components/motion';
import { clubAccent } from '../lib/clubColor';
import { ClubCrest } from '../components/ClubCrest';
import { TrophyImage } from '../components/TrophyImage';
import { useOpenCompetition } from '../hooks/PlayerNav';
import { clubDisplayName, useMetaVersion } from '../lib/clubMetaOverrides';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { useOpenPlayer } from '../hooks/PlayerNav';
import type { Save } from '../types/api';
import {
  LeagueTableSection,
  type LeagueEntry,
  type LeagueSnapshot,
} from './LeagueTableSection';
import { LEAGUE_FORMATS, LEAGUE_COMPETITIONS, CUP_COMPETITIONS } from '@/src/leagues';
import { usePreferences } from '../hooks/PreferencesProvider';
import { NextMatchesCards } from '../components/UpcomingFixturesSection';
import { LeagueScorersCard } from '../components/LeagueScorersCard';
import '../styles/home.css';
import { resultLine } from '@/src/matchDecided';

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
  /** How it was settled beyond 90' (src/matchDecided.ts). */
  extra_time?: number | null;
  pens_for?: number | null;
  pens_against?: number | null;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  created_at?: string;
  stadium?: string | null;
  /** Present on the cached season payload — used for the broadcast scorers. */
  goal_events?: Array<{ player_name: string; minute: number; is_own_goal?: boolean }>;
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
 * Pick "the league" out of a season's matches.
 *
 * The naive "most-played competition is the league" heuristic breaks the
 * moment a season starts with cup / European qualifiers — the first CL
 * qualifier gets treated as "1 played in the league, 3 pts, 100% wins".
 * The registry (src/leagues.ts) knows which competition names are actual
 * leagues, so we pick the most-played of THOSE and never fall back to
 * all-comps. If nothing in the match set is a known league the season
 * genuinely has no league shape yet, and the panels that key off this
 * (Points, StatBoard, League Pulse) should read 0 / empty rather than
 * invent league numbers out of cup results.
 */
function detectLeagueCompetition(matches: Match[]): string | null {
  if (matches.length === 0) return null;
  const leagueCounts = new Map<string, number>();
  for (const m of matches) {
    if (LEAGUE_COMPETITIONS.has(m.competition)) {
      leagueCounts.set(m.competition, (leagueCounts.get(m.competition) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let max = 0;
  for (const [c, n] of leagueCounts) {
    if (n > max) { max = n; best = c; }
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
  /** Snapshots keyed by UEFA competition name (Champions League / Europa
   *  League / Conference League). Powers the LeagueTableSection toggle;
   *  omit when there are no UEFA uploads and the section renders as-was. */
  leagueSnapshotsByCompetition?: Record<string, LeagueSnapshot[]>;
  /** Knockout bracket per competition — used by LeagueTableSection to
   *  render the BracketTree inline after the UEFA group stage ends, and
   *  as the only view for domestic cup competitions. */
  bracketsByCompetition?: Record<string, import('./KnockoutBracketSheet').KnockoutBracket>;
  /** Currently-shown competition in the table toggle. null = domestic. */
  activeTableCompetition?: string | null;
  /** Fired when the user picks a chip in the table toggle. */
  onSelectTableCompetition?: (competition: string | null) => void;
  leagueQualOverrides?: Record<number, string>;
  onUploadLeagueTable?: () => void;
  onEditLeagueEntry?: (entry: LeagueEntry) => void;
  onDeleteLeagueSnapshot?: (snapshotId: number) => void;
  /** Open the knockout-bracket sheet from the LeagueTableSection UEFA chip. */
  onOpenKnockoutBracket?: () => void;
  /** Broadcast layout only: the season whose "Next matches" cards render
   *  under the top row (null hides them — e.g. the season has ended). */
  fixturesSeasonId?: number | null;
  /** A "Next matches" card → the pre-match report (PreMatchSheet). */
  onOpenPreMatch?: (fixture: import('./PreMatchSheet').PreMatchFixture) => void;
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
  leagueSnapshotsByCompetition,
  bracketsByCompetition,
  activeTableCompetition = null,
  onSelectTableCompetition,
  leagueQualOverrides,
  onUploadLeagueTable,
  onEditLeagueEntry,
  onDeleteLeagueSnapshot,
  onOpenKnockoutBracket,
  chromeless = false,
  fixturesSeasonId = null,
  onOpenPreMatch,
}: DashboardProps) {
  const { legacy } = usePreferences();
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
  // Which UEFA competitions the user is in the LEAGUE / GROUP STAGE of
  // this season. Qualifier matches don't light up the chip: the standings
  // table is a main-stage-only concept, so the toggle entry point stays
  // silent until the user actually reaches it. A season with only CL
  // Qualifier matches still won't show a CL chip here.
  const participatingUefaCompetitions = React.useMemo(() => {
    const MAIN_STAGE = new Set(['Champions League', 'Europa League', 'Conference League']);
    const found = new Set<string>();
    for (const m of sortedMatches) {
      if (MAIN_STAGE.has(m.competition)) found.add(m.competition);
    }
    return Array.from(found);
  }, [sortedMatches]);

  // Domestic cups the user has played in this season. Picked up from the
  // match ledger — one appearance in the competition is enough to light up
  // its chip in the LeagueTableSection.
  const participatingCups = React.useMemo(() => {
    const found = new Set<string>();
    for (const m of sortedMatches) {
      if (CUP_COMPETITIONS.has(m.competition)) found.add(m.competition);
    }
    return Array.from(found);
  }, [sortedMatches]);

  // Per-UEFA-competition count of main-stage matches the user has played.
  // Drives the "bracket is unlocked" moment in LeagueTableSection — the
  // table flips to a BracketTree once the user hits the group-stage
  // length for the competition (CL/EL=8, ECL=6).
  const uefaMainStageMatchesPlayed = React.useMemo(() => {
    const map: Record<string, number> = {};
    const MAIN_STAGE = new Set(['Champions League', 'Europa League', 'Conference League']);
    for (const m of sortedMatches) {
      if (MAIN_STAGE.has(m.competition)) map[m.competition] = (map[m.competition] ?? 0) + 1;
    }
    return map;
  }, [sortedMatches]);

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

  // The Season Summary splits into two readouts:
  //  - `agg` is cross-comp (played, W/D/L, scored, conceded, win rate) —
  //    that's what the user wants to see even before the league fixture
  //    schedule has kicked off, because cup and European results are still
  //    real matches with real outcomes.
  //  - `leaguePoints` and the derived PPG are LEAGUE-only, because points
  //    and PPG only make sense inside the standings. When no league match
  //    has been uploaded yet those two are null and the Points/PPG cells
  //    render a dash — the panel stops inventing league shape out of CL
  //    qualifier wins.
  const rollup = (src: typeof sortedMatches) => {
    let won = 0, drawn = 0, lost = 0, gf = 0, ga = 0;
    for (const m of src) {
      gf += m.goals_for;
      ga += m.goals_against;
      if (m.goals_for > m.goals_against) won++;
      else if (m.goals_for === m.goals_against) drawn++;
      else lost++;
    }
    const played = won + drawn + lost;
    return { played, won, drawn, lost, gf, ga, gd: gf - ga, points: won * 3 + drawn };
  };
  const agg = React.useMemo(() => rollup(sortedMatches), [sortedMatches]);
  const leaguePoints = React.useMemo(() => {
    if (!leagueName) return null;
    const league = sortedMatches.filter((m) => m.competition === leagueName);
    if (league.length === 0) return null;
    const r = rollup(league);
    return { played: r.played, points: r.points };
  }, [sortedMatches, leagueName]);

  // Freshest snapshot's full table — drives the League Pulse mini-ladder.
  const ladder = React.useMemo(() => {
    const snaps = snapshots ?? [];
    if (snaps.length === 0) return [];
    const sorted = [...snaps].sort((a, b) => {
      if (b.matches_played_at_upload !== a.matches_played_at_upload) {
        return b.matches_played_at_upload - a.matches_played_at_upload;
      }
      return b.uploaded_at.localeCompare(a.uploaded_at);
    });
    return [...sorted[0].entries].sort((x, y) => x.position - y.position);
  }, [snapshots]);

  // Team → "1st · 29 pts" from the freshest snapshot. Feeds the chips
  // under each side of the last match and on the next-matches cards.
  const positions = React.useMemo(() => {
    const out: Record<string, { position: number; points: number }> = {};
    for (const r of ladder) out[r.team_name.toLowerCase()] = { position: r.position, points: r.points ?? 0 };
    return out;
  }, [ladder]);

  // displayPoints prefers the uploaded snapshot (authoritative on real
  // standings) and falls back to the match-derived LEAGUE points. It is
  // null when neither source has anything — the Points cells then render
  // a dash instead of a zero that would read like "0 pts, I lost every
  // league match". winRate stays cross-comp because the user explicitly
  // wants that readout even without the league running yet.
  const displayPoints = standing?.points ?? leaguePoints?.points ?? null;
  const winRate = agg.played > 0 ? Math.round((agg.won / agg.played) * 100) : 0;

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
            description="Upload a Football Manager screenshot to see this season come to life."
          />
        </KpiTile>
      ) : !legacy ? (
        <div className="hb">
          <div className="hb-top">
            {lastMatch && (
              <LastMatchBroadcast
                match={lastMatch}
                clubName={activeSave.team_name}
                onClick={onSelectMatch ? () => onSelectMatch(lastMatch.id) : undefined}
                matchday={matchdayOf(lastMatch, sortedMatches, leagueName)}
                positions={positions}
              />
            )}
            <LeaguePulse
              standing={standing}
              displayPoints={displayPoints}
              winRate={winRate}
              played={agg.played}
              leaguePlayed={leaguePoints?.played ?? 0}
              leagueAggPoints={leaguePoints?.points ?? null}
              ladder={ladder}
              leagueName={leagueName}
            />
          </div>

          {fixturesSeasonId != null && (
            <NextMatchesCards seasonId={fixturesSeasonId} saveId={activeSave.id} positions={positions} refDate={lastMatch?.match_date ?? null} onSelectTeam={onSelectTeam} onSelectFixture={onOpenPreMatch} />
          )}

          {stats?.seasonTrophies && stats.seasonTrophies.length > 0 && (
            <TrophiesStrip trophies={stats.seasonTrophies} />
          )}

          <StatBoard agg={agg} displayPoints={displayPoints} leaguePlayed={leaguePoints?.played ?? 0} leagueAggPoints={leaguePoints?.points ?? null} />

          <div className="hb-mid">
            <div className="hb-main">
              <LeagueTableSection
                framed
                snapshots={snapshots}
                teamName={activeSave?.team_name ?? null}
                leagueName={leagueName}
                qualOverrides={leagueQualOverrides}
                userForm={userForm}
                otherCompetitionSnapshots={leagueSnapshotsByCompetition}
                bracketsByCompetition={bracketsByCompetition}
                participatingCompetitions={participatingUefaCompetitions}
                participatingCups={participatingCups}
                uefaMainStageMatchesPlayed={uefaMainStageMatchesPlayed}
                activeCompetition={activeTableCompetition}
                onSelectCompetition={onSelectTableCompetition}
                onSelectTeam={onSelectTeam}
                onUploadSnapshot={onUploadLeagueTable}
                onEditEntry={onEditLeagueEntry}
                onDeleteSnapshot={onDeleteLeagueSnapshot}
                onOpenKnockoutBracket={onOpenKnockoutBracket}
              />
              <LeagueScorersCard seasonId={activeSeasonId} teamName={activeSave?.team_name ?? null} />
            </div>
            <aside className="hb-side">
              <StreaksGrid streaks={stats?.streaks} />
              <TopScorersBoard players={stats?.playerStats ?? []} shirtByName={shirtByName} />
            </aside>
          </div>
        </div>
      ) : (
        <>
          {lastMatch && (
            <LastMatchBroadcast
              match={lastMatch}
              clubName={activeSave.team_name}
              onClick={onSelectMatch ? () => onSelectMatch(lastMatch.id) : undefined}
            />
          )}

          {stats?.seasonTrophies && stats.seasonTrophies.length > 0 && (
            <TrophiesStrip trophies={stats.seasonTrophies} />
          )}

          <LeaguePulse
            standing={standing}
            displayPoints={displayPoints}
            winRate={winRate}
            played={agg.played}
            leaguePlayed={leaguePoints?.played ?? 0}
            leagueAggPoints={leaguePoints?.points ?? null}
            ladder={ladder}
            leagueName={leagueName}
          />

          <StatBoard agg={agg} displayPoints={displayPoints} leaguePlayed={leaguePoints?.played ?? 0} leagueAggPoints={leaguePoints?.points ?? null} />

          <LeagueTableSection
            snapshots={snapshots}
            teamName={activeSave?.team_name ?? null}
            leagueName={leagueName}
            qualOverrides={leagueQualOverrides}
            userForm={userForm}
            otherCompetitionSnapshots={leagueSnapshotsByCompetition}
            bracketsByCompetition={bracketsByCompetition}
            participatingCompetitions={participatingUefaCompetitions}
            participatingCups={participatingCups}
            uefaMainStageMatchesPlayed={uefaMainStageMatchesPlayed}
            activeCompetition={activeTableCompetition}
            onSelectCompetition={onSelectTableCompetition}
            onSelectTeam={onSelectTeam}
            onUploadSnapshot={onUploadLeagueTable}
            onEditEntry={onEditLeagueEntry}
            onDeleteSnapshot={onDeleteLeagueSnapshot}
            onOpenKnockoutBracket={onOpenKnockoutBracket}
          />

          <LeagueScorersCard seasonId={activeSeasonId} teamName={activeSave?.team_name ?? null} />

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

/* ─── Last match — broadcast scoreboard ───────────────────────────────── */

/**
 * Broadcast-style 3-char club abbreviation for the crest tile.
 * - Single-word names → first 3 chars ("Juventus" → "JUV", "Napoli" → "NAP")
 * - Multi-word names with 3+ initials → those initials, capped at 3
 *   ("Paris Saint Germain" → "PSG", "New York City" → "NYC")
 * - Multi-word names with only 1–2 initials → first 3 chars of the name
 *   with spaces stripped ("Real Madrid" → "REA", "Manchester United" →
 *   "MAN", "AC Milan" → "ACM", "Bayern Munich" → "BAY")
 */

function LastMatchBroadcast({
  match,
  clubName,
  onClick,
  matchday,
  positions,
}: {
  match: Match;
  clubName: string | null;
  onClick?: () => void;
  /** League matchday number ("Matchday 12" in the header) — broadcast only. */
  matchday?: number | null;
  /** Team (lower-case) → table position, for the chips under each side. */
  positions?: Record<string, { position: number; points: number }>;
}) {
  const openPlayer = useOpenPlayer();
  useMetaVersion(); // re-render when short-name overrides change
  usePlayerFullNameVersion(); // re-render when a player's full_name is saved
  const result = resultLine(match);
  const resCls = result.tone === 'W' ? 'bc-win' : result.tone === 'L' ? 'bc-loss' : 'bc-draw';
  const club = clubName ?? 'You';
  const accent = clubAccent(match.opponent);

  // Group our scorers (skip own goals) → "Name 12', 45'".
  const byScorer: Array<{ name: string; mins: string[] }> = [];
  for (const g of match.goal_events ?? []) {
    if (g.is_own_goal) continue;
    let e = byScorer.find((x) => x.name === g.player_name);
    if (!e) {
      e = { name: g.player_name, mins: [] };
      byScorer.push(e);
    }
    e.mins.push(`${g.minute}'`);
  }

  return (
    <section className="mt-6" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>Last Match</span>
        {match.match_date && (
          <span className="fmx-num text-[11px] font-semibold" style={{ color: 'var(--ink-3)' }}>{formatDate(match.match_date)}</span>
        )}
      </div>
      <div
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onClick={onClick}
        onKeyDown={onClick ? (e) => (e.key === 'Enter' ? onClick() : undefined) : undefined}
        className={'fmx-press bc rounded-2xl border ' + (onClick ? 'cursor-pointer' : '')}
        style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}
      >
        <div className="bc-top">
          <span className="comp">{match.competition}{matchday ? ` · Matchday ${matchday}` : ''}</span>
          <span className="vn">{match.venue === 'home' ? 'Home' : match.venue === 'neutral' ? 'Neutral' : 'Away'}{positions && match.stadium ? ` · ${shortStadium(match.stadium)}` : ''}</span>
        </div>
        <div className="bc-main">
          <div className="bc-team">
            <ClubCrest name={club} size={46} radius={14} fontSize={15} className="fmx-exp" />
            <div className="bc-tn" style={{ color: 'var(--ink)' }}>{clubDisplayName(club)}</div>
            {positions && <PosChip p={positions[club.toLowerCase()]} me />}
          </div>
          <div className="bc-score">
            {match.goals_for}
            <span className="bc-dash">–</span>
            {match.goals_against}
          </div>
          <div className="bc-team">
            <ClubCrest name={match.opponent} size={46} radius={14} fontSize={15} className="fmx-exp" />
            <div className="bc-tn fmx-club-name" style={{ ['--club-h' as never]: accent.h, ['--club-s' as never]: accent.s }}>{clubDisplayName(match.opponent)}</div>
            {positions && <PosChip p={positions[match.opponent.toLowerCase()]} />}
          </div>
        </div>
        <div className={'bc-result ' + resCls}>{result.text}</div>
        {byScorer.length > 0 && (
          <div className="bc-scorers">
            {byScorer.map((s, i) => {
              const tap = openPlayer ? () => openPlayer(s.name) : undefined;
              const Tag: any = tap ? 'button' : 'span';
              return (
                <Tag key={i} type={tap ? 'button' : undefined} onClick={tap} className={'bc-chip' + (tap ? ' fmx-press' : '')}>
                  <b>{playerDisplayName(s.name)}</b> {s.mins.join(', ')}
                </Tag>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function PosChip({ p, me }: { p?: { position: number; points: number }; me?: boolean }) {
  if (!p) return null;
  return (
    <span className={'hb-pos' + (me ? ' me' : '')}>
      {p.position}{ordinalSuffix(p.position)} · {p.points} pts
    </span>
  );
}

/** "Sammy Ofer Stadium" → "Sammy Ofer" for the compact header line. */
function shortStadium(name: string): string {
  return name.replace(/\s+(Stadium|Arena|Stadion|Estadio)$/i, '').trim() || name;
}

/** League matchday of `m` — its 1-based index among the season's league
 *  matches in date order. Null for cup / European matches. */
export function matchdayOf(m: Match, all: Match[], leagueName: string | null): number | null {
  if (!leagueName || m.competition !== leagueName) return null;
  const league = all
    .filter((x) => x.competition === leagueName)
    .sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? '') || a.id - b.id);
  const i = league.findIndex((x) => x.id === m.id);
  return i >= 0 ? i + 1 : null;
}

/* ─── Season Summary — League Pulse ───────────────────────────────────── */

function LeaguePulse({
  standing,
  displayPoints,
  winRate,
  played,
  leaguePlayed,
  leagueAggPoints,
  ladder,
  leagueName,
}: {
  standing: Standing;
  /** League points (snapshot headline, or match-derived league total).
   *  Null when neither source has any — the headline then renders as a
   *  dash so the panel doesn't invent a "0 pts" that reads like a losing
   *  streak. */
  displayPoints: number | null;
  /** Cross-comp win rate. Shown always, so the user sees how they've
   *  been doing even before the league fixtures kick off. */
  winRate: number;
  /** Cross-comp matches played — drives the "Played N" meta line. */
  played: number;
  /** League-only matches played — drives the progress bar and PPG, both
   *  of which only make sense inside the standings. */
  leaguePlayed: number;
  /** League-only points earned, used solely for the PPG ratio so it stays
   *  consistent with `leaguePlayed`. Null when no league match has been
   *  uploaded; PPG then renders as a dash. */
  leagueAggPoints: number | null;
  ladder: LeagueEntry[];
  leagueName: string | null;
}) {
  const totalMd = standing
    ? (leagueName && LEAGUE_FORMATS[leagueName]?.totalMatches) || (standing.totalTeams - 1) * 2
    : null;
  const ppg = leagueAggPoints != null && leaguePlayed > 0
    ? (leagueAggPoints / leaguePlayed).toFixed(2)
    : null;
  const clear =
    standing && standing.position === 1 && ladder.length >= 2
      ? (ladder[0].points ?? 0) - (ladder[1].points ?? 0)
      : null;
  const headlinePoints = displayPoints;

  return (
    <section className="mt-6" style={{ fontFamily: 'var(--font-sans)' }}>
      <span className="block mb-2 text-[11px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>Season Summary</span>
      <div className="lp rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
        <div className="lp-top">
          <div>
            <div className="lp-lab">{standing ? 'League Position' : 'Points'}</div>
            <div className="lp-pos">
              {standing ? (
                <>
                  <CountUp value={standing.position} />
                  <span>{ordinalSuffix(standing.position)}</span> <span className="lp-of">/ {standing.totalTeams}</span>
                </>
              ) : headlinePoints != null ? (
                <>
                  <CountUp value={headlinePoints} />
                  <span className="lp-of"> pts</span>
                </>
              ) : (
                <>
                  <span>—</span>
                  <span className="lp-of"> pts</span>
                </>
              )}
            </div>
            {clear != null && clear > 0 && (
              <span style={{ display: 'inline-block', marginTop: 6, fontSize: 9.5, fontWeight: 800, letterSpacing: '0.05em', color: 'var(--pos)', background: 'var(--pos-soft)', padding: '3px 8px', borderRadius: 999 }}>
                +{clear} PTS CLEAR · TOP
              </span>
            )}
          </div>
          <Ring pct={winRate} size={64} sw={7} tint="var(--pos)">
            <div style={{ textAlign: 'center' }}>
              <div className="fmx-exp fmx-num" style={{ fontSize: 15, fontWeight: 800, lineHeight: 1, color: 'var(--ink)' }}>
                <CountUp value={winRate} suffix="%" />
              </div>
              <div style={{ fontSize: 8, color: 'var(--ink-3)', fontWeight: 700, letterSpacing: '0.05em' }}>WINS</div>
            </div>
          </Ring>
        </div>
        {ladder.length > 0 && (
          <div className="lp-ladder">
            {ladder.slice(0, 3).map((r, i) => (
              <div key={i} className={'lp-rung' + (r.is_user_team ? ' me' : '')}>
                <span className="rk">{r.position}</span>
                <span>{r.team_name}</span>
                <b>{r.points}</b>
              </div>
            ))}
          </div>
        )}
        {totalMd ? (
          <>
            <div className="lp-prog">
              <div className="lp-prog-f" style={{ width: Math.min(100, (leaguePlayed / totalMd) * 100) + '%' }} />
            </div>
            <div className="lp-meta">
              <span>Matchday {leaguePlayed} / {totalMd}</span>
              {ppg != null && <span>{ppg} PPG</span>}
            </div>
          </>
        ) : played > 0 ? (
          <div className="lp-meta" style={{ marginTop: 12 }}>
            <span>Played {played}</span>
            {ppg != null && <span>{ppg} PPG</span>}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ─── Stat Board (KPIs + W/D/L) ───────────────────────────────────────── */

type Agg = { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; gd: number; points: number };

function StatBoard({
  agg,
  displayPoints,
  leaguePlayed,
  leagueAggPoints,
}: {
  agg: Agg;
  displayPoints: number | null;
  leaguePlayed: number;
  leagueAggPoints: number | null;
}) {
  const ppg = leagueAggPoints != null && leaguePlayed > 0
    ? (leagueAggPoints / leaguePlayed).toFixed(2)
    : null;
  return (
    <section className="mt-3" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="sb rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
        <div className="sb-grid">
          <div className="sb-cell"><div className="sb-v"><CountUp value={agg.played} /></div><div className="sb-l">Played</div></div>
          <div className="sb-cell">
            <div className="sb-v accent">
              {displayPoints != null ? <CountUp value={displayPoints} /> : '—'}
            </div>
            <div className="sb-l">Points</div>
          </div>
          <div className="sb-cell"><div className="sb-v gold"><CountUp value={agg.gf} /></div><div className="sb-l">Scored</div></div>
          <div className="sb-cell"><div className="sb-v sky"><CountUp value={agg.ga} /></div><div className="sb-l">Conceded</div></div>
          <div className="sb-cell"><div className={'sb-v ' + (agg.gd >= 0 ? 'pos' : 'neg')}>{agg.gd >= 0 ? '+' : ''}<CountUp value={agg.gd} /></div><div className="sb-l">Goal diff</div></div>
          <div className="sb-cell"><div className="sb-v">{ppg ?? '—'}</div><div className="sb-l">PPG</div></div>
        </div>
        {agg.played > 0 && (
          <div className="sb-results">
            <div className="sb-rbar">
              <span className="w" style={{ width: (agg.won / agg.played * 100) + '%' }}>{agg.won} W</span>
              <span className="d" style={{ width: (agg.drawn / agg.played * 100) + '%' }}>{agg.drawn}</span>
              <span className="l" style={{ width: (agg.lost / agg.played * 100) + '%' }}>{agg.lost}</span>
            </div>
            <div className="sb-rcap"><span>Won {agg.won}</span><span>Drawn {agg.drawn}</span><span>Lost {agg.lost}</span></div>
          </div>
        )}
      </div>
    </section>
  );
}

// The save / season pickers and the back-to-saves arrow now live in
// SaveScope's NavShell header. Dashboard is rendered headless inside it.

/* ─── Last match hero ─────────────────────────────────────────────────── */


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
  if (/\b1st\b/.test(text) && !/\b1st[- ](leg|half|round)\b/.test(text)) return 'gold';
  if (/runner[- ]?up|silver|2nd|second/.test(text)) return 'silver';
  return 'neutral';
}

function TrophiesStrip({
  trophies,
}: {
  trophies: SeasonStats['seasonTrophies'];
}) {
  const openCompetition = useOpenCompetition();
  return (
    <section className="mt-6">
      <LabelTiny className="mb-2">Trophies this season</LabelTiny>
      <div className="flex flex-wrap gap-2">
        {trophies.map((t) => {
          const tone = trophyTone(t.result, t.details);
          const tap = openCompetition ? () => openCompetition(t.competition) : undefined;
          const Tag: any = tap ? 'button' : 'div';
          return (
            <Tag
              key={t.id}
              type={tap ? 'button' : undefined}
              onClick={tap}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border"
              style={{
                background: 'rgba(251,191,36,0.10)',
                borderColor: 'rgba(251,191,36,0.35)',
                cursor: tap ? 'pointer' : undefined,
                textAlign: 'left',
                color: 'inherit',
                font: 'inherit',
              }}
            >
              {tone === 'gold' ? (
                <TrophyImage competition={t.competition} size={20} />
              ) : (
                <span className="text-base">{tone === 'silver' ? '🥈' : '🎖️'}</span>
              )}
              <div className="leading-tight">
                <p className="text-xs font-semibold" style={{ color: '#fbbf24' }}>
                  {t.competition}
                </p>
                <p className="text-[10px] text-[color:var(--ink-2)]">
                  {prettyResult(t.result)}
                  {t.details ? ` · ${t.details}` : ''}
                </p>
              </div>
            </Tag>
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
  usePlayerFullNameVersion();
  const openPlayer = useOpenPlayer();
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
            const tap = openPlayer ? () => openPlayer(p.name) : undefined;
            const Tag: any = tap ? 'button' : 'li';
            const commonProps: any = tap
              ? { type: 'button', onClick: tap, className: 'w-full text-left flex items-center gap-3 px-3 py-2.5 hover:bg-white/[0.03] transition-colors' }
              : { className: 'flex items-center gap-3 px-3 py-2.5' };
            return (
              <li key={p.id} className={tap ? 'contents' : undefined}>
                <Tag {...commonProps}>
                <span className="w-4 text-center text-xs font-bold text-[color:var(--ink-3)]">{i + 1}</span>
                {shirt != null ? (
                  <ShirtNumber number={shirt} size="sm" tone={i === 0 ? 'team' : 'muted'} />
                ) : p.position ? (
                  <span className="shrink-0 w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-[9px] font-bold bg-[color:var(--surface-3)] text-[color:var(--ink-2)]">
                    {p.position}
                  </span>
                ) : null}
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[color:var(--ink)] truncate">{playerDisplayName(p.name)}</p>
                  <p className="text-[10px] text-[color:var(--ink-3)]">
                    {p.matches_played} {p.matches_played === 1 ? 'app' : 'apps'} · {p.assists}{' '}
                    {p.assists === 1 ? 'assist' : 'assists'}
                  </p>
                </div>
                <p className="text-base font-bold team-text tabular-nums">{p.goals}</p>
                </Tag>
              </li>
            );
          })}
        </ul>
      </KpiTile>
    </section>
  );
}

/* ─── Broadcast: streaks 2×2 + top scorers board ──────────────────────── */

function StreaksGrid({ streaks }: { streaks?: Streaks }) {
  if (!streaks) return null;
  const items: Array<{ label: string; value: number; best: number; tone: string }> = [
    { label: 'Win streak', value: streaks.overallWinStreak, best: streaks.bestOverallWinStreak ?? 0, tone: 'pos' },
    { label: 'Unbeaten', value: streaks.unbeatenStreak, best: streaks.bestUnbeatenStreak ?? 0, tone: 'team' },
    { label: 'Scoring', value: streaks.scoringStreak, best: streaks.bestScoringRunStreak ?? 0, tone: 'gold' },
    { label: 'Clean sheets', value: streaks.cleanSheetStreak, best: streaks.bestCleanSheetStreak ?? 0, tone: 'sky' },
  ];
  return (
    <section>
      <LabelTiny className="mb-2">Current streaks</LabelTiny>
      <div className="hb-streaks">
        {items.map((i) => (
          <div key={i.label} className="hb-streak">
            <span className={'hb-streak-v ' + i.tone}>{i.value}</span>
            <span className="hb-streak-t">
              <b>{i.label}</b>
              <span>Best {Math.max(i.best, i.value)}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopScorersBoard({
  players,
  shirtByName,
}: {
  players: Player[];
  shirtByName: Record<string, number>;
}) {
  usePlayerFullNameVersion();
  const openPlayer = useOpenPlayer();
  const top = React.useMemo(
    () =>
      [...players]
        .filter((p) => (p.goals ?? 0) > 0)
        .sort((a, b) => b.goals - a.goals || b.assists - a.assists)
        .slice(0, 5),
    [players]
  );
  if (top.length === 0) return null;
  const lead = top[0].goals;
  return (
    <section className="hb-scorers">
      <div className="hb-scorers-h">
        <span>Top scorers</span>
      </div>
      <ol>
        {top.map((p, i) => {
          const shirt = shirtByName[p.name];
          const tap = openPlayer ? () => openPlayer(p.name) : undefined;
          return (
            <li key={p.id}>
              <button type="button" onClick={tap} disabled={!tap} className="hb-scorer">
                <span className={'rk' + (i === 0 ? ' first' : '')}>{i + 1}</span>
                <span className="no">{shirt != null ? `#${shirt}` : ''}</span>
                <span className="who">
                  <b>{playerDisplayName(p.name)}</b>
                  <span>{[p.position, `${p.matches_played} ${p.matches_played === 1 ? 'app' : 'apps'}`, `${p.assists} ast`].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="gap">{i === 0 ? 'Leader' : `−${lead - p.goals}`}</span>
                <span className="v">{p.goals}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ─── Recent matches ──────────────────────────────────────────────────── */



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
