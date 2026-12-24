import * as React from 'react';
import { NavShell, type NavTab } from '../components/NavShell';
import { MissingDataBadge } from '../components/MissingDataBadge';
import { PushBell } from '../components/PushBell';
import { MatchCountAnomalyBadge } from '../components/MatchCountAnomalyBadge';
import { useFetch } from '../hooks/useFetch';
import { clearCollapseState } from '../hooks/useCollapseGroup';
import { PlayerNavProvider } from '../hooks/PlayerNav';
import type { Save } from '../types/api';
import { HomeView } from './HomeView';
import type { LeagueSnapshot, LeagueEntry } from './LeagueTableSection';
import { MatchesList } from './MatchesList';
import { MatchDetailSheet, type FullMatch, type MatchPlayerStat } from './MatchDetailSheet';
import { PlayerProfileSheet } from './PlayerProfileSheet';
import { SquadList } from './SquadList';
import { PlayersByNationSheet } from './PlayersByNationSheet';
import { Statistics } from './Statistics';
import { Records } from './Records';
import { TeamProfileSheet, ShortNamePanel, DisplayNamePanel, LogoPanel } from './TeamProfileSheet';
import { Sheet } from '@/src/components/ui/Sheet';
import { ClubCrest } from '../components/ClubCrest';
import { LEAGUE_COMPETITIONS } from '@/src/leagues';
import { StadiumDetailSheet } from './StadiumDetailSheet';
import { StadiumsListSheet } from './StadiumsListSheet';
import { ManagerProfileSheet } from './ManagerProfileSheet';
import { RivalStatsSheet } from './RivalStatsSheet';
import { UploadStatsSheet } from './UploadStatsSheet';
import { AddMatchSheet } from './AddMatchSheet';
import { UploadLeagueTableSheet } from './UploadLeagueTableSheet';
import { KnockoutBracketSheet, type KnockoutBracket } from './KnockoutBracketSheet';
import { PreMatchSheet, type PreMatchFixture } from './PreMatchSheet';
import { EditLeagueRowSheet } from './EditLeagueRowSheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Select } from '@/src/components/ui/Select';
import { useOverrideVersion } from '../lib/clubColorOverrides';
import { SeasonManagerSheet } from './SeasonManagerSheet';
import { SeasonReviewPage } from './SeasonReviewPage';
import { CompetitionDetailPage } from './CompetitionDetailPage';
import { AchievementsSheet } from './AchievementsSheet';
import { CompareSeasonsSheet } from './CompareSeasonsSheet';
import { WhatIfSheet } from './WhatIfSheet';
import { MonthlySummarySheet } from './MonthlySummarySheet';
import { SeasonArticleSheet } from './SeasonArticleSheet';
import { ClutchSheet } from './ClutchSheet';
import { downloadSeasonCard } from '../lib/seasonCard';
import { useToast } from '../hooks/ToastProvider';
import { HeaderTools } from '../components/HeaderTools';
import { usePreferences } from '../hooks/PreferencesProvider';
import { matchdayOf } from './Dashboard';
import { competitionAccent } from '../lib/competitionColor';
import { csvErrorList } from '../lib/csvErrorList';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   SaveScope — the in-save shell. Owns:
   - the active tab (persisted in localStorage)
   - the season + stats fetches (one season at a time)
   - the season picker (rendered in the header via NavShell pickers slot)
   - the open Match Detail sheet

   Each tab gets the slice of data it needs as props, so the views stay
   purely presentational.
   ────────────────────────────────────────────────────────────────────── */

const TAB_KEY = 'fm-v10-active-tab';
const SEASON_KEY = (saveId: number) => `fm-v10-active-season-${saveId}`;

type SeasonSummary = {
  id: number;
  name: string;
  team_color?: string | null;
  is_ended?: number | null;
  league_position?: number | null;
  league_name?: string | null;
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

type StadiumStat = {
  stadium: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  winRate: number;
};

type SeasonStats = {
  teamStats: {
    matches_played: number;
    goals_for: number;
    goals_against: number;
    average_possession: string;
    xg: string;
    oppda: string;
    shot_conversion: string;
    total_shots: number;
    total_shots_on_target: number;
    shots_on_target_pct: string | null;
    penalties_scored: number;
    penalties_won: number;
    avg_corners: string;
    avg_fouls: string;
    crossing_accuracy: string | null;
    total_crosses_completed: number;
    total_crosses_total: number;
    avg_clear_cut_chances: string;
    avg_pass_accuracy: string;
    avg_woodwork: string;
    avg_final_third_passes: string;
    avg_offsides: string;
    total_own_goals: number;
    total_yellow_cards: number;
    total_red_cards: number;
  } | null;
  goalTiming?: Record<string, number>;
  stadiumStats?: StadiumStat[];
  fortress?: StadiumStat | null;
  mostGoalsStadium?: StadiumStat | null;
  mostCSStadium?: StadiumStat | null;
  playerStats: Array<{
    id: number;
    name: string;
    position: string | null;
    goals: number;
    assists: number;
    matches_played: number;
    avg_rating: number | null;
    yellow_cards?: number;
    red_cards?: number;
    shirt_number?: number | null;
  }>;
  matches: FullMatch[];
  streaks: Streaks;
  seasonTrophies: Array<{
    id: number;
    competition: string;
    result: string;
    details: string | null;
  }>;
};

type HofEntry = {
  category?: string;
  player_name?: string;
  shirt_number?: number | null;
};

// /api/hall-of-fame returns shirt numbers in two places: the raw DB rows
// (under `rawEntries`, snake_case) and the per-category leaderboards
// (`topScorers` / `topAssisters` / `mostAppearances` / `legends`, camelCase
// with FM-only entries merged in). We have to walk both to cover players
// who only ever appeared in FM seasons.
type HofRanked = { name?: string; shirtNumber?: number | null };
type HofResponse = {
  rawEntries?: HofEntry[];
  topScorers?: HofRanked[];
  topAssisters?: HofRanked[];
  mostAppearances?: HofRanked[];
  legends?: HofRanked[];
};

export type SaveScopeProps = {
  saves: Save[];
  activeSave: Save;
  onActiveSaveChange: (id: number) => void;
  onBackToHome: () => void;
  onOpenSettings?: (focus?: string) => void;
  /** Deep-link intent from a tapped push notification. Consumed the
   *  moment SaveScope mounts for the target save: opens the match detail
   *  sheet (matchId), or the player profile sheet (playerName), or drops
   *  the user into the tab that best fits the notification's context.
   *  onPushNavConsumed clears the parent's pending intent. */
  initialPushNav?: {
    saveId: number;
    matchId?: number;
    seasonId?: number;
    playerName?: string;
    tab?: NavTab;
  } | null;
  onPushNavConsumed?: () => void;
  /** Fired when the user taps "View across all saves" inside the
   *  PlayerProfileSheet. AppV2 flips to Player Universe with that
   *  player pre-selected. */
  onOpenPlayerUniverse?: (playerName: string) => void;
  /** Opens the in-game plugin screen (owned by AppV2) — the header chip. */
  onOpenPlugin?: () => void;
};

export function SaveScope({
  saves,
  activeSave,
  onActiveSaveChange,
  onBackToHome,
  onOpenSettings,
  initialPushNav,
  onPushNavConsumed,
  onOpenPlayerUniverse,
  onOpenPlugin,
}: SaveScopeProps) {
  // Subscribe to team-colour override changes at the root of the in-save
  // shell so every descendant (matches list, dashboard, KPIs, medallions)
  // re-renders when the user saves a new colour from Team Profile — those
  // callers read clubBrandHex/clubAccent inside render but don't take the
  // hook themselves, so the top must invalidate them.
  useOverrideVersion();
  const { legacy } = usePreferences();
  // Entering (or switching) a save always lands on Home with every category
  // folded — regardless of where the user left off last time.
  const [tab, setTab] = React.useState<NavTab>('home');
  React.useEffect(() => {
    setTab('home');
    clearCollapseState();
  }, [activeSave.id]);
  const switchTab = React.useCallback((next: NavTab) => {
    setTab(next);
    // Picking a tab leaves the Season Review page and the Competition
    // Detail page — both are whole-body swaps under the tab bar.
    setReviewOpen(false);
    setCompetitionOpen(null);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  // Season picker state — persists per save.
  const seasonsUrl = `/api/seasons?saveId=${activeSave.id}`;
  const { data: seasons, refetch: refetchSeasons } = useFetch<SeasonSummary[]>(seasonsUrl);
  // Sheet for create / end / reopen season actions.
  const [seasonManagerOpen, setSeasonManagerOpen] = React.useState(false);
  // Side-by-side season comparison sheet.
  const [compareOpen, setCompareOpen] = React.useState(false);
  // V9's Season Review recap — opened from the season picker ⋯ menu.
  const [reviewOpen, setReviewOpen] = React.useState(false);
  // Full-page Competition Detail — opened by tapping a competition name
  // anywhere in the save. Holds the competition name so it can be reloaded
  // without going back to whichever chip was tapped.
  const [competitionOpen, setCompetitionOpen] = React.useState<string | null>(null);
  const [achievementsOpen, setAchievementsOpen] = React.useState(false);
  const [whatIfOpen, setWhatIfOpen] = React.useState(false);
  const [monthlyOpen, setMonthlyOpen] = React.useState(false);
  const [articleOpen, setArticleOpen] = React.useState(false);
  const [clutchOpen, setClutchOpen] = React.useState(false);
  // Small sheet that opens when the user taps the crest lockup — same
  // three panels as SaveLanding's "Edit crest" but reachable from every
  // in-save screen via the NavShell header.
  const [editingClub, setEditingClub] = React.useState(false);
  const csvInputRef = React.useRef<HTMLInputElement>(null);
  const [activeSeasonId, setActiveSeasonId] = React.useState<number | null>(() =>
    readStoredSeason(activeSave.id)
  );

  React.useEffect(() => {
    if (!seasons || seasons.length === 0) {
      setActiveSeasonId(null);
      return;
    }
    setActiveSeasonId((current) => {
      if (current && seasons.some((s) => s.id === current)) return current;
      const stored = readStoredSeason(activeSave.id);
      if (stored && seasons.some((s) => s.id === stored)) return stored;
      return seasons[0].id;
    });
  }, [seasons, activeSave.id]);

  React.useEffect(() => {
    if (activeSeasonId === null) return;
    if (!seasons?.some((s) => s.id === activeSeasonId)) return;
    try {
      localStorage.setItem(SEASON_KEY(activeSave.id), String(activeSeasonId));
    } catch {
      /* ignore */
    }
  }, [activeSeasonId, activeSave.id, seasons]);

  const activeSeason = seasons?.find((s) => s.id === activeSeasonId) ?? null;
  // Season Review is only for an ended season — leave it if the user picks
  // an ongoing season or reopens this one.
  const activeSeasonEnded = Number(activeSeason?.is_ended) === 1;
  React.useEffect(() => {
    if (reviewOpen && seasons && !activeSeasonEnded) setReviewOpen(false);
  }, [reviewOpen, seasons, activeSeasonEnded]);
  const statsUrl = activeSeasonId != null ? `/api/seasons/${activeSeasonId}/stats` : null;
  // Persist /stats — this is the big payload that dominates Dashboard load
  // time. With stale-while-revalidate, refreshing the page paints the
  // previous session's data instantly while we revalidate in the
  // background.
  const {
    data: stats,
    loading: statsLoading,
    refetch: refetchStats,
  } = useFetch<SeasonStats>(
    statsUrl,
    { persistKey: statsUrl ?? undefined },
  );

  // League table snapshots — hoisted out of Dashboard so the fetch starts in
  // parallel with the stats and HoF calls instead of waiting for Dashboard
  // to mount. `?all=1` returns every competition's snapshots in one round-
  // trip (domestic + CL + EL + ECL) so the toggle in LeagueTableSection can
  // flip between them without a per-tab fetch.
  const leagueUrl = activeSeasonId != null
    ? `/api/seasons/${activeSeasonId}/league-tables?all=1`
    : null;
  const { data: leagueTables, refetch: refetchLeagueTables } = useFetch<{
    snapshots: Array<LeagueSnapshot & { competition?: string | null }>;
  }>(leagueUrl, { persistKey: leagueUrl ?? undefined });

  // Which competition's table the LeagueTableSection currently shows.
  // null = domestic (the default; existing callers see no behaviour change).
  // Set when the user taps a chip in the toggle or finishes uploading a UEFA
  // snapshot — the sheet calls back with the competition it just saved so
  // the view auto-flips to show the fresh table.
  const [activeTableCompetition, setActiveTableCompetition] = React.useState<string | null>(null);

  // Partition snapshots into { domestic, byCompetition } so Dashboard can
  // keep taking the plain `leagueSnapshots` prop while the new toggle picks
  // from the UEFA buckets.
  const domesticSnapshots = React.useMemo(
    () => (leagueTables?.snapshots ?? []).filter((s) => !s.competition),
    [leagueTables],
  );
  const snapshotsByCompetition = React.useMemo(() => {
    const map: Record<string, LeagueSnapshot[]> = {};
    for (const s of leagueTables?.snapshots ?? []) {
      if (s.competition) {
        (map[s.competition] ??= []).push(s);
      }
    }
    return map;
  }, [leagueTables]);

  // Knockout brackets for the active season — one per (season, competition)
  // pairing. The LeagueTableSection renders the BracketTree inline when
  // the user navigates past the group stage (UEFA) or picks a cup chip.
  const bracketsUrl = activeSeasonId != null
    ? `/api/seasons/${activeSeasonId}/knockouts`
    : null;
  const { data: bracketsData, refetch: refetchBrackets } = useFetch<{
    brackets: Array<KnockoutBracket>;
  }>(bracketsUrl, { persistKey: bracketsUrl ?? undefined });
  const bracketsByCompetition = React.useMemo(() => {
    const map: Record<string, KnockoutBracket> = {};
    for (const b of bracketsData?.brackets ?? []) {
      map[b.competition] = b;
    }
    return map;
  }, [bracketsData]);

  // Per-season qualification rule overrides. Drives the colour band on the
  // league table when the user customises the league's defaults.
  // TEMPORARILY DISABLED while we hunt down the React #300 trigger.
  const qualData: { rules: Array<{ position: number; competition: string }> } | null = null;
  const refetchQualifications = React.useCallback(() => {
    /* no-op */
  }, []);
  const qualOverrides = React.useMemo(() => {
    if (!qualData?.rules || qualData.rules.length === 0) return undefined;
    const map: Record<number, string> = {};
    for (const r of qualData.rules) map[r.position] = r.competition;
    return map;
  }, [qualData]);

  // Memoised so the SeasonManagerSheet's activeLeagueName prop stays stable
  // across renders — otherwise downstream effects that depend on it (or that
  // depend on derived values from it) would think it changed every paint.
  const activeLeagueName = React.useMemo(
    () => detectLeagueCompetition(stats?.matches ?? []),
    [stats?.matches],
  );
  // Defaulted-matches-played for the league-table upload sheet, split by
  // competition so a UEFA upload doesn't inherit the domestic match count
  // (and vice versa). The sheet reads the right number for whichever
  // competition the user has picked.
  //
  // CRUCIAL: UEFA counts cover the MAIN-STAGE league phase ONLY — qualifier
  // legs don't appear in the league-phase table and don't advance the
  // matchday marker. A user who's played 4 CL Qualifier + 2 CL main-phase
  // matches should see "2" default when uploading the Champions League
  // table, not "6".
  const teamMatchesPlayedByCompetition = React.useMemo(() => {
    const all = (stats?.matches as Array<{ competition?: string }> | undefined) ?? [];
    const counts: Record<string, number> = {
      'Champions League': 0,
      'Europa League': 0,
      'Conference League': 0,
    };
    let domestic = 0;
    for (const m of all) {
      const comp = m.competition;
      if (!comp) continue;
      if (comp === 'Champions League') counts['Champions League'] += 1;
      else if (comp === 'Europa League') counts['Europa League'] += 1;
      else if (comp === 'Conference League') counts['Conference League'] += 1;
      else if (activeLeagueName && comp === activeLeagueName) domestic += 1;
      // Qualifier matches (CL Qualifiers / EL Qualifiers / ECL Qualifiers)
      // are intentionally NOT counted — they're a separate stage before the
      // league phase and the standings table only tracks the main phase.
    }
    return {
      // null key = domestic league. Fall back to teamStats total if no
      // league is detected (cup-only / unknown-league seasons).
      domestic: activeLeagueName ? domestic : (stats?.teamStats?.matches_played ?? 0),
      byCompetition: counts,
    };
  }, [stats?.matches, stats?.teamStats?.matches_played, activeLeagueName]);
  const teamMatchesPlayed = teamMatchesPlayedByCompetition.domestic;

  // UEFA competitions the user is actually in the LEAGUE / GROUP STAGE of
  // this season. Qualifier matches don't count: the only standings table
  // UEFA publishes is for the main stage, so chips in the Upload sheet
  // and the LeagueTableSection toggle must stay silent until the user
  // actually reaches it. A season with only CL Qualifier matches on the
  // ledger returns an empty list.
  const participatingUefaCompetitions = React.useMemo(() => {
    const MAIN_STAGE = new Set(['Champions League', 'Europa League', 'Conference League']);
    const found = new Set<string>();
    for (const m of (stats?.matches as Array<{ competition?: string }> | undefined) ?? []) {
      if (m.competition && MAIN_STAGE.has(m.competition)) found.add(m.competition);
    }
    return Array.from(found);
  }, [stats?.matches]);

  // Shirt numbers live on hall_of_fame — fetched per club name.
  const hofUrl = activeSave.team_name
    ? `/api/hall-of-fame/${encodeURIComponent(activeSave.team_name)}?saveId=${activeSave.id}`
    : null;
  const { data: hof } = useFetch<HofResponse>(hofUrl, {
    persistKey: hofUrl ?? undefined,
  });
  const shirtByName = React.useMemo(() => {
    const map: Record<string, number> = {};
    // Explicit per-player shirt numbers (set via Edit Player → players.shirt_number)
    // win — otherwise a number the user just typed wouldn't show in the squad,
    // which only ever read the Hall of Fame.
    for (const p of stats?.playerStats ?? []) {
      if (p.name && p.shirt_number != null && !(p.name in map)) {
        map[p.name] = p.shirt_number;
      }
    }
    // Seeded historical rows next — these are the canonical squad numbers.
    for (const h of hof?.rawEntries ?? []) {
      if (h.player_name && h.shirt_number != null && !(h.player_name in map)) {
        map[h.player_name] = h.shirt_number;
      }
    }
    // Then merge in the FM-only entries surfaced by the per-category
    // leaderboards. They use camelCase `shirtNumber` and a `name` field.
    const ranked: HofRanked[] = [
      ...(hof?.topScorers ?? []),
      ...(hof?.topAssisters ?? []),
      ...(hof?.mostAppearances ?? []),
      ...(hof?.legends ?? []),
    ];
    for (const r of ranked) {
      if (r.name && r.shirtNumber != null && !(r.name in map)) {
        map[r.name] = r.shirtNumber;
      }
    }
    return map;
  }, [hof, stats?.playerStats]);

  // Player name → registered position, the fallback for the match sheet's
  // position tag when a match didn't record where he played.
  const positionByName = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of stats?.playerStats ?? []) {
      if (p.name && p.position && !(p.name in map)) map[p.name] = p.position;
    }
    return map;
  }, [stats?.playerStats]);

  // Team → league position + points from the newest domestic snapshot, and
  // the selected match's league matchday — both for the match sheet hero.
  const tablePositions = React.useMemo(() => {
    const latest = [...domesticSnapshots].sort((a, b) => b.matches_played_at_upload - a.matches_played_at_upload)[0];
    const out: Record<string, { position: number; points: number }> = {};
    for (const e of latest?.entries ?? []) out[e.team_name.toLowerCase()] = { position: e.position, points: (e as any).points ?? 0 };
    return out;
  }, [domesticSnapshots]);

  // Selected match for the detail sheet.
  const [selectedMatchId, setSelectedMatchId] = React.useState<number | null>(null);

  // Players-by-nation sheet toggle. Opens from the Squad tab's "By
  // nation" chip and closes back to whichever tab the user was on.
  const [byNationOpen, setByNationOpen] = React.useState(false);

  /* ── per-match lineups ───────────────────────────────────────────────
     matches[].player_stats — the full XI repeated for every match — used to
     ride along in /stats, where it outgrew everything else in the payload as
     a season filled up. It now comes from its own endpoint, so the Home
     screen paints without waiting on it.

     Three screens read it: the Stats tab, the match detail sheet and the
     Monthly Summary. Asking on open alone would make the Stats tab pop from
     empty to full, so we also prefetch once the browser goes idle after the
     dashboard has its data — by the time anyone taps Stats it's usually
     already here. Once wanted, always wanted: the flag never flips back, so
     switching tabs doesn't re-request. */
  const [lineupsWanted, setLineupsWanted] = React.useState(false);
  const needsLineupsNow = tab === 'stats' || selectedMatchId != null || monthlyOpen;

  React.useEffect(() => {
    if (needsLineupsNow) setLineupsWanted(true);
  }, [needsLineupsNow]);

  React.useEffect(() => {
    if (lineupsWanted || !stats) return;
    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const w = window as IdleWindow;
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(() => setLineupsWanted(true), { timeout: 4000 });
      return () => w.cancelIdleCallback?.(h);
    }
    // Safari has no requestIdleCallback — a short timer is close enough, and
    // it only has to beat the user reaching for the Stats tab.
    const t = window.setTimeout(() => setLineupsWanted(true), 1500);
    return () => window.clearTimeout(t);
  }, [lineupsWanted, stats]);

  const lineupsUrl =
    lineupsWanted && activeSeasonId != null ? `/api/seasons/${activeSeasonId}/lineups` : null;
  const { data: lineupsData, refetch: refetchLineups } = useFetch<{ lineups: Record<string, MatchPlayerStat[]> }>(
    lineupsUrl,
    { persistKey: lineupsUrl ?? undefined },
  );

  // Every path that mutates matches has to refresh BOTH the stats
  // payload AND the lineups map — until this was here, an upload
  // succeeded, the match landed in stats.matches, but
  // seasonMatches[matchId].player_stats stayed empty (from the
  // pre-upload lineups snapshot in the client cache) and the match
  // sheet then showed PLAYER STATS (0) despite the DB having the
  // rows. Kept together so no future call site can forget one.
  const refetchAfterMatchChange = React.useCallback(() => {
    refetchStats();
    refetchLineups();
  }, [refetchStats, refetchLineups]);

  /* The match list every screen below reads. Identical to stats.matches
     until the lineups land, then the same matches with player_stats filled
     in — so a consumer that doesn't care never notices, and one that does
     just re-renders once with the data. */
  const seasonMatches = React.useMemo(() => {
    const ms = stats?.matches;
    if (!ms) return [];
    const byId = lineupsData?.lineups;
    if (!byId) return ms;
    return ms.map((m) => (m.player_stats ? m : { ...m, player_stats: byId[String(m.id)] ?? [] }));
  }, [stats?.matches, lineupsData]);

  const selectedMatch =
    selectedMatchId != null ? seasonMatches.find((m) => m.id === selectedMatchId) ?? null : null;

  // Deep-link consumption is set up further down (after handleSelectPlayerByName
  // is declared), so this section only holds the selectedMatchId state above.

  // Selected player for the profile sheet. Stored as the squad row so the
  // sheet can render position / shirt-number / active-season fallbacks
  // without re-deriving them.
  type SelectedPlayer = {
    name: string;
    position: string | null;
    shirtNumber?: number;
    /** Optional — only the squad-list select path has the active-season
     *  numbers ready. The Career Summary search path opens the profile
     *  with the name only and lets /api/players/:name/seasons hydrate it. */
    fallback?: {
      matches_played: number;
      goals: number;
      assists: number;
      avg_rating: number | null;
    };
  };
  const [selectedPlayer, setSelectedPlayer] = React.useState<SelectedPlayer | null>(null);

  // Stable callback so SquadList / future memoized lists don't recreate every
  // render — keeps the tap-to-open path snappy.
  const handleSelectPlayer = React.useCallback(
    (p: {
      name: string;
      position: string | null;
      goals: number;
      assists: number;
      matches_played: number;
      avg_rating: number | null;
    }) => {
      setSelectedPlayer({
        name: p.name,
        position: p.position,
        shirtNumber: shirtByName[p.name],
        fallback: {
          matches_played: p.matches_played,
          goals: p.goals,
          assists: p.assists,
          avg_rating: p.avg_rating,
        },
      });
    },
    [shirtByName],
  );
  const handleClearPlayer = React.useCallback(() => setSelectedPlayer(null), []);

  // Name-only entry point — used by the Career Summary player search, which
  // only has a name to hand over. PlayerProfileSheet hydrates the rest from
  // /api/players/:name/seasons, so a minimal stub is enough to open it.
  const handleSelectPlayerByName = React.useCallback(
    (name: string) => {
      setSelectedPlayer({
        name,
        position: null,
        shirtNumber: shirtByName[name],
      });
    },
    [shirtByName],
  );

  // Consume a push-notification-tap deep-link. The parent clears
  // `initialPushNav` via onPushNavConsumed as soon as we've handled it,
  // so re-tapping the same notification (after the sheet was closed)
  // drops a fresh non-null value in and re-runs this effect.
  //
  // Routing priority — playerName BEFORE matchId is deliberate: a
  // hat-trick or a milestone push carries both fields, and the row is
  // fundamentally about the player, not the match. Match-focused pushes
  // (club_record, goal_fest_match, missing_opponent_formation,
  // match_analysis_ready) never include a playerName, so they still
  // land on the match detail sheet.
  //   1. playerName → open the player profile sheet.
  //   2. matchId → Matches tab, activate the season (if known), open
  //      the match detail sheet.
  //   3. seasonId (+ tab hint) → activate that season, land on the
  //      hinted tab (Records for streaks / trophies / club records,
  //      Stats for club-goal milestones, Matches otherwise).
  //   4. tab hint only → switch tabs.
  React.useEffect(() => {
    if (!initialPushNav) return;
    const { matchId, seasonId, playerName, tab: tabHint } = initialPushNav;

    if (playerName) {
      handleSelectPlayerByName(playerName);
    } else if (matchId && matchId > 0) {
      if (seasonId && seasonId !== activeSeasonId) setActiveSeasonId(seasonId);
      setTab('matches');
      setSelectedMatchId(matchId);
    } else if (seasonId && seasonId > 0) {
      if (seasonId !== activeSeasonId) setActiveSeasonId(seasonId);
      setTab(tabHint ?? 'matches');
    } else if (tabHint) {
      setTab(tabHint);
    }
    onPushNavConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPushNav?.matchId, initialPushNav?.seasonId, initialPushNav?.playerName, initialPushNav?.tab]);

  // Career Summary entry points — Season card / PPM row jump straight to
  // the per-season Dashboard (Season mode), and the competition row jumps
  // to the Matches tab so the user can filter from there.
  const handleJumpToSeason = React.useCallback(
    (seasonId: number) => {
      setActiveSeasonId(seasonId);
    },
    [],
  );
  const handleGoToMatchesTab = React.useCallback(() => {
    switchTab('matches');
  }, [switchTab]);

  const [selectedTeam, setSelectedTeam] = React.useState<string | null>(null);
  const [selectedStadium, setSelectedStadium] = React.useState<string | null>(null);
  const [selectedManager, setSelectedManager] = React.useState<string | null>(null);
  const [selectedRivalStatsId, setSelectedRivalStatsId] = React.useState<number | null>(null);
  const [stadiumListOpen, setStadiumListOpen] = React.useState(false);
  const handleSelectStadium = React.useCallback((name: string) => setSelectedStadium(name), []);
  const handleOpenStadiumList = React.useCallback(() => setStadiumListOpen(true), []);
  const handleSelectManager = React.useCallback((name: string) => setSelectedManager(name), []);
  const handleSelectTeam = React.useCallback(
    (name: string) => setSelectedTeam(name),
    [],
  );
  const handleClearTeam = React.useCallback(() => setSelectedTeam(null), []);

  // Upload-stats sheet — opened from the FAB on the Matches tab.
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [addMatchOpen, setAddMatchOpen] = React.useState(false);
  const [leagueUploadOpen, setLeagueUploadOpen] = React.useState(false);
  const [knockoutBracketOpen, setKnockoutBracketOpen] = React.useState(false);
  // "Next matches" card → its pre-match report (PreMatchSheet).
  const [preMatchFixture, setPreMatchFixture] = React.useState<PreMatchFixture | null>(null);
  // Row-level edit + snapshot-level delete state for the standings.
  const [editingEntry, setEditingEntry] = React.useState<LeagueEntry | null>(null);
  const [deletingSnapshotId, setDeletingSnapshotId] = React.useState<number | null>(null);
  const [deletingSnapshot, setDeletingSnapshot] = React.useState(false);

  const { showToast } = useToast();

  const handleConfirmDeleteSnapshot = async () => {
    if (deletingSnapshotId == null || deletingSnapshot || activeSeasonId == null) return;
    setDeletingSnapshot(true);
    try {
      const res = await fetch(
        `/api/seasons/${activeSeasonId}/league-tables/${deletingSnapshotId}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      refetchLeagueTables();
      showToast({ tone: 'success', message: 'Snapshot deleted' });
      setDeletingSnapshotId(null);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeletingSnapshot(false);
    }
  };

  return (
    <PlayerNavProvider
      openPlayer={handleSelectPlayerByName}
      openTeam={handleSelectTeam}
      openStadium={handleSelectStadium}
      openStadiumList={handleOpenStadiumList}
      openManager={handleSelectManager}
      openCompetition={(name) => {
        // Close every sheet the save keeps open, otherwise the newly-mounted
        // page renders under whichever sheet the user tapped from and the tap
        // looks like a no-op (a match sheet, player profile, team H2H, and so
        // on all sit in portals above the tab body).
        setSelectedMatchId(null);
        setSelectedPlayer(null);
        setSelectedTeam(null);
        setSelectedStadium(null);
        setSelectedManager(null);
        setSelectedRivalStatsId(null);
        setByNationOpen(false);
        setStadiumListOpen(false);
        setSeasonManagerOpen(false);
        setCompareOpen(false);
        setAchievementsOpen(false);
        setWhatIfOpen(false);
        setMonthlyOpen(false);
        setClutchOpen(false);
        setEditingClub(false);
        setUploadOpen(false);
        setAddMatchOpen(false);
        setLeagueUploadOpen(false);
        setEditingEntry(null);
        setDeletingSnapshotId(null);
        setReviewOpen(false);
        setCompetitionOpen(name);
      }}
    >
      <NavShell
        saveTitle={activeSave.team_name ?? activeSave.name}
        seasonName={activeSeason?.name ?? null}
        pickers={
          <>
            {saves.length > 1 && (
              <PickerSelect
                label="FM Stats"
                value={activeSave.id}
                onChange={(v) => onActiveSaveChange(Number(v))}
                options={saves.map((s) => ({
                  value: s.id,
                  label: s.team_name ? `${s.team_name}` : s.name,
                }))}
                dot={legacy ? undefined : 'var(--team)'}
              />
            )}
            {seasons && seasons.length > 0 && (
              <PickerSelect
                label="Season"
                value={activeSeasonId ?? ''}
                onChange={(v) => setActiveSeasonId(Number(v))}
                // Broadcast: "Ligat Ha'Al 2026/27" with the league's colour dot.
                options={seasons.map((s) => ({
                  value: s.id,
                  label: legacy
                    ? s.name
                    : [s.league_name ?? activeSave.league_name, s.name.replace(/\s*season\s*/i, '')].filter(Boolean).join(' '),
                }))}
                dot={legacy ? undefined : competitionAccent(activeSeason?.league_name ?? activeSave.league_name ?? null)}
              />
            )}
            <button
              type="button"
              onClick={() => setSeasonManagerOpen(true)}
              aria-label="Manage seasons"
              title="Manage seasons"
              className={legacy
                ? 'shrink-0 w-7 h-7 rounded-lg bg-[#0a0a15] border border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] flex items-center justify-center text-sm'
                : 'hdr-more'}
            >
              ⋯
            </button>
          </>
        }
        active={tab}
        onTabChange={switchTab}
        onBackToHome={onBackToHome}
        onOpenSettings={onOpenSettings}
        onEditClub={activeSave.team_name ? () => setEditingClub(true) : undefined}
        desktopTools={
          <HeaderTools
            saveId={activeSave.id}
            onOpenPlugin={onOpenPlugin}
            onAddManually={() => setAddMatchOpen(true)}
            onUpload={() => setUploadOpen(true)}
          />
        }
        headerActions={
          <>
            <MatchCountAnomalyBadge />
            <MissingDataBadge
              saveId={activeSave.id}
              onSelectPlayer={(p) =>
                setSelectedPlayer({
                  name: p.name,
                  position: p.position,
                  shirtNumber: shirtByName[p.name],
                })
              }
            />
            <PushBell />
          </>
        }
      >
        {competitionOpen && (
          <CompetitionDetailPage
            saveId={activeSave.id}
            competition={competitionOpen}
            onBack={() => setCompetitionOpen(null)}
            onSelectSeason={(sid) => {
              setActiveSeasonId(sid);
              setCompetitionOpen(null);
              switchTab('home');
            }}
          />
        )}
        {reviewOpen && !competitionOpen && (
          <SeasonReviewPage
            seasonId={activeSeasonId}
            seasonName={activeSeason?.name ?? null}
            onBack={() => setReviewOpen(false)}
            onSelectPlayer={handleSelectPlayerByName}
            onSelectMatch={setSelectedMatchId}
          />
        )}
        {!reviewOpen && !competitionOpen && tab === 'home' && (
          <HomeView
            saves={saves}
            activeSave={activeSave}
            onActiveSaveChange={onActiveSaveChange}
            chromeless
            stats={stats ?? null}
            statsLoading={statsLoading}
            activeSeasonId={activeSeasonId}
            activeSeasonName={activeSeason?.name ?? null}
            shirtByName={shirtByName}
            onSelectMatch={setSelectedMatchId}
            onGoToMatches={() => switchTab('matches')}
            onSelectTeam={handleSelectTeam}
            leagueSnapshots={domesticSnapshots}
            leagueSnapshotsByCompetition={snapshotsByCompetition}
            bracketsByCompetition={bracketsByCompetition}
            activeTableCompetition={activeTableCompetition}
            onSelectTableCompetition={setActiveTableCompetition}
            leagueQualOverrides={qualOverrides}
            onUploadLeagueTable={() => setLeagueUploadOpen(true)}
            onEditLeagueEntry={setEditingEntry}
            onDeleteLeagueSnapshot={setDeletingSnapshotId}
            onOpenKnockoutBracket={() => setKnockoutBracketOpen(true)}
            onSelectPlayerByName={handleSelectPlayerByName}
            onJumpToSeason={handleJumpToSeason}
            onGoToMatchesTab={handleGoToMatchesTab}
            onUpload={() => setUploadOpen(true)}
            onAddManually={() => setAddMatchOpen(true)}
            onSelectManager={handleSelectManager}
            onOpenSettings={onOpenSettings}
            onOpenRivalStats={(rivalId) => setSelectedRivalStatsId(rivalId)}
            onOpenPreMatch={setPreMatchFixture}
            // The review is an end-of-season screen — offered only once the
            // season has been ended.
            onOpenSeasonReview={activeSeasonId != null && Number(activeSeason?.is_ended) === 1 ? () => setReviewOpen(true) : undefined}
            seasonEnded={Number(activeSeason?.is_ended) === 1}
          />
        )}
        {!reviewOpen && !competitionOpen && tab === 'matches' && (
          <MatchesList
            matches={seasonMatches}
            onSelect={setSelectedMatchId}
            onUpload={() => setUploadOpen(true)}
            onAddManually={() => setAddMatchOpen(true)}
            seasonId={activeSeasonId}
            onMatchesChanged={refetchAfterMatchChange}
            moveTargets={(seasons ?? []).filter((s) => s.id !== activeSeasonId).map((s) => ({ id: s.id, name: s.name }))}
            onMatchesMoved={refetchSeasons}
          />
        )}
        {!reviewOpen && !competitionOpen && tab === 'squad' && (
          <SquadList
            players={stats?.playerStats ?? []}
            shirtByName={shirtByName}
            saveId={activeSave.id}
            seasonId={activeSeasonId}
            onSelectPlayer={handleSelectPlayer}
            onOpenByNation={() => setByNationOpen(true)}
          />
        )}
        {!reviewOpen && !competitionOpen && tab === 'stats' && (
          <Statistics
            teamStats={stats?.teamStats ?? null}
            goalTiming={stats?.goalTiming as never}
            stadiumStats={stats?.stadiumStats}
            fortress={stats?.fortress ?? null}
            mostGoalsStadium={stats?.mostGoalsStadium ?? null}
            mostCSStadium={stats?.mostCSStadium ?? null}
            matches={seasonMatches as never}
            matchesWithGoals={seasonMatches as never}
            players={stats?.playerStats ?? []}
            shirtByName={shirtByName}
            leagueSnapshots={domesticSnapshots}
            teamName={activeSave.team_name ?? null}
            seasonId={activeSeasonId}
            onSelectMatch={setSelectedMatchId}
          />
        )}
        {!reviewOpen && !competitionOpen && tab === 'records' && (
          <Records saveId={activeSave.id} teamName={activeSave.team_name ?? null} />
        )}
      </NavShell>

      {activeSave.team_name && (
        <Sheet
          open={editingClub}
          onClose={() => setEditingClub(false)}
          ariaLabel="Edit crest"
          header={
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <ClubCrest name={activeSave.team_name} size={32} radius={9} fontSize={12} />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontWeight: 800, fontSize: 15, lineHeight: 1.1, color: 'var(--ink)' }}>
                  Edit crest
                </span>
                <span style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.2 }}>
                  {activeSave.team_name}
                </span>
              </div>
            </div>
          }
        >
          <div className="bcast" style={{ padding: '10px 0' }}>
            <LogoPanel teamName={activeSave.team_name} />
            <DisplayNamePanel teamName={activeSave.team_name} />
            <ShortNamePanel teamName={activeSave.team_name} />
          </div>
        </Sheet>
      )}

      <MatchDetailSheet
        match={selectedMatch}
        clubName={activeSave.team_name}
        shirtByName={shirtByName}
        positionByName={positionByName}
        tablePositions={tablePositions}
        matchday={selectedMatch ? matchdayOf(selectedMatch as any, seasonMatches as any, activeSeason?.league_name ?? activeSave.league_name ?? null) : null}
        onClose={() => setSelectedMatchId(null)}
        onSelectPlayer={handleSelectPlayerByName}
        onSelectTeam={(name) => { setSelectedMatchId(null); handleSelectTeam(name); }}
        onSelectManager={(name) => { setSelectedMatchId(null); handleSelectManager(name); }}
        onMatchUpdated={() => {
          refetchAfterMatchChange();
          showToast({ tone: 'success', message: 'Match updated' });
        }}
        onMatchDeleted={() => {
          setSelectedMatchId(null);
          refetchAfterMatchChange();
        }}
      />

      <PlayerProfileSheet
        player={selectedPlayer}
        saveId={activeSave.id}
        activeSeasonId={activeSeasonId}
        activeSeasonName={activeSeason?.name ?? null}
        onClose={handleClearPlayer}
        onPlayerUpdated={() => {
          // Rename / merge / retire / reset can ripple into squad rows and
          // season aggregates — refetch the stats payload so SquadList,
          // Top Scorers, Records etc. all repaint.
          refetchStats();
        }}
        onOpenMatch={(matchId) => setSelectedMatchId(matchId)}
        onViewAcrossSaves={onOpenPlayerUniverse ?? undefined}
      />

      <PlayersByNationSheet
        open={byNationOpen}
        saveId={activeSave.id}
        onClose={() => setByNationOpen(false)}
        onSelectPlayer={handleSelectPlayerByName}
      />

      <RivalStatsSheet
        saveId={activeSave.id}
        rivalId={selectedRivalStatsId}
        onClose={() => setSelectedRivalStatsId(null)}
        onSelectMatch={(id) => {
          setSelectedRivalStatsId(null);
          setSelectedMatchId(id);
        }}
        onSelectPlayerByName={(name) => {
          setSelectedRivalStatsId(null);
          handleSelectPlayerByName(name);
        }}
      />

      <TeamProfileSheet
        teamName={selectedTeam}
        matches={seasonMatches}
        clubName={activeSave.team_name}
        saveId={activeSave.id}
        onClose={handleClearTeam}
        onSelectMatch={(id) => {
          setSelectedTeam(null);
          setSelectedMatchId(id);
        }}
      />

      <StadiumsListSheet
        open={stadiumListOpen}
        saveId={activeSave.id}
        teamName={activeSave.team_name}
        onClose={() => setStadiumListOpen(false)}
        onSelectStadium={(name) => {
          setStadiumListOpen(false);
          setSelectedStadium(name);
        }}
      />

      <StadiumDetailSheet
        open={selectedStadium !== null}
        stadiumName={selectedStadium}
        teamName={activeSave.team_name}
        saveId={activeSave.id}
        onClose={() => setSelectedStadium(null)}
        onSelectMatch={(id) => {
          setSelectedStadium(null);
          setSelectedMatchId(id);
        }}
      />

      <ManagerProfileSheet
        managerName={selectedManager}
        saveId={activeSave.id}
        onClose={() => setSelectedManager(null)}
        onSelectMatch={(id) => {
          setSelectedManager(null);
          setSelectedMatchId(id);
        }}
        onSelectTeam={(name) => {
          setSelectedManager(null);
          setSelectedTeam(name);
        }}
      />

      <UploadStatsSheet
        open={uploadOpen}
        seasonId={activeSeasonId}
        seasonLabel={activeSeason?.name ?? null}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => {
          refetchAfterMatchChange();
          showToast({ tone: 'success', message: 'Matches added' });
        }}
      />

      <AddMatchSheet
        open={addMatchOpen}
        seasonId={activeSeasonId}
        knownCompetitions={Array.from(
          new Set((seasonMatches as any[]).map((m: any) => m.competition).filter(Boolean)),
        )}
        onClose={() => setAddMatchOpen(false)}
        onAdded={refetchAfterMatchChange}
      />

      <UploadLeagueTableSheet
        open={leagueUploadOpen}
        seasonId={activeSeasonId}
        defaultMatchesPlayed={teamMatchesPlayed}
        matchesPlayedByCompetition={teamMatchesPlayedByCompetition.byCompetition}
        participatingCompetitions={participatingUefaCompetitions}
        // Pre-select whichever competition the toggle is currently on, so
        // tapping Upload while viewing the CL table opens the sheet with
        // CL already picked. The user can still change it before saving.
        defaultCompetition={activeTableCompetition}
        onClose={() => setLeagueUploadOpen(false)}
        onUploaded={(competition) => {
          void refetchLeagueTables();
          // Flip the toggle to whatever the user just uploaded so the fresh
          // snapshot is visible without an extra tap.
          setActiveTableCompetition(competition);
        }}
      />

      <EditLeagueRowSheet
        entry={editingEntry}
        onClose={() => setEditingEntry(null)}
        onUpdated={refetchLeagueTables}
      />

      <PreMatchSheet
        open={preMatchFixture != null}
        seasonId={activeSeasonId ?? null}
        fixture={preMatchFixture}
        onClose={() => setPreMatchFixture(null)}
        onOpenTeam={(name) => { setPreMatchFixture(null); handleSelectTeam(name); }}
        onSelectMatch={(id) => { setPreMatchFixture(null); setSelectedMatchId(id); }}
        onSelectPlayerByName={(name) => { setPreMatchFixture(null); handleSelectPlayerByName(name); }}
      />

      <KnockoutBracketSheet
        open={knockoutBracketOpen}
        seasonId={activeSeasonId}
        participatingCompetitions={participatingUefaCompetitions}
        defaultCompetition={activeTableCompetition}
        userTeamName={activeSave?.team_name ?? null}
        onClose={() => {
          setKnockoutBracketOpen(false);
          // Pick up the fresh bracket in the inline standings view.
          void refetchBrackets();
        }}
      />

      <ConfirmDialog
        open={deletingSnapshotId != null}
        onClose={() => setDeletingSnapshotId(null)}
        onConfirm={handleConfirmDeleteSnapshot}
        tone="destructive"
        icon="🗑"
        title="Delete snapshot?"
        description="The league-table standings for this matchday are removed. Future uploads still carry forward any points deductions from earlier snapshots."
        confirmLabel={deletingSnapshot ? 'Deleting…' : 'Delete'}
      />

      <SeasonManagerSheet
        open={seasonManagerOpen}
        activeSave={{
          id: activeSave.id,
          team_name: activeSave.team_name,
          team_color: activeSave.team_color,
          current_tenure_id: activeSave.current_tenure_id,
        }}
        activeSeason={activeSeason}
        existingSeasonNames={(seasons ?? []).map((s) => s.name)}
        totalSeasonCount={seasons?.length ?? 0}
        activeLeagueName={activeLeagueName}
        onClose={() => setSeasonManagerOpen(false)}
        onChanged={(createdId, action) => {
          refetchSeasons();
          // Competitions + trophies feed back into the season-stats payload
          // (trophy strip, season-trophies in stats), so refetch /stats too.
          refetchStats();
          refetchQualifications();
          if (createdId) setActiveSeasonId(createdId);
          if (action === 'deleted') {
            // Drop the picker selection so the effect below picks the next
            // available season for us.
            setActiveSeasonId(null);
          }
          if (action === 'created') {
            showToast({ tone: 'success', message: 'Season created' });
          } else if (action === 'ended') {
            showToast({ tone: 'success', message: 'Season ended' });
          } else if (action === 'reopened') {
            showToast({ tone: 'success', message: 'Season reopened' });
          } else if (action === 'deleted') {
            showToast({ tone: 'success', message: 'Season deleted' });
          }
        }}
        onCompare={() => setCompareOpen(true)}
        onReview={() => setReviewOpen(true)}
        onAchievements={() => setAchievementsOpen(true)}
        onWhatIf={() => setWhatIfOpen(true)}
        onShareCard={() => {
          const topScorer = (stats?.playerStats ?? [])
            .slice()
            .sort((a, b) => b.goals - a.goals)[0] ?? null;
          const ts = stats?.teamStats ?? null;
          const ok = downloadSeasonCard({
            teamName: activeSave.team_name ?? activeSave.name,
            seasonName: activeSeason?.name ?? 'Season',
            accent: activeSave.team_color,
            matches: seasonMatches,
            teamStats: ts
              ? { average_possession: ts.average_possession, xg: ts.xg, avg_pass_accuracy: ts.avg_pass_accuracy }
              : null,
            topScorer: topScorer ? { name: topScorer.name, goals: topScorer.goals } : null,
          });
          showToast(
            ok
              ? { tone: 'success', message: 'Share card downloaded' }
              : { tone: 'error', message: 'Could not generate image' },
          );
        }}
        onImportCsv={activeSeasonId != null ? () => csvInputRef.current?.click() : undefined}
        onMonthlySummary={() => setMonthlyOpen(true)}
        onSeasonArticle={() => setArticleOpen(true)}
        onClutch={() => setClutchOpen(true)}
      />

      <CompareSeasonsSheet
        open={compareOpen}
        seasons={seasons ?? []}
        defaultSelectedId={activeSeasonId}
        onClose={() => setCompareOpen(false)}
      />

      <AchievementsSheet
        open={achievementsOpen}
        seasonId={activeSeasonId}
        seasonName={activeSeason?.name ?? null}
        onClose={() => setAchievementsOpen(false)}
      />

      <WhatIfSheet
        open={whatIfOpen}
        matches={seasonMatches}
        onClose={() => setWhatIfOpen(false)}
      />

      <SeasonArticleSheet
        open={articleOpen}
        seasonId={activeSeasonId}
        seasonName={activeSeason?.name ?? null}
        onClose={() => setArticleOpen(false)}
      />

      <MonthlySummarySheet
        open={monthlyOpen}
        matches={seasonMatches}
        seasonName={activeSeason?.name ?? null}
        onClose={() => setMonthlyOpen(false)}
        onSelectPlayer={handleSelectPlayerByName}
      />

      <ClutchSheet
        open={clutchOpen}
        teamName={activeSave.team_name ?? null}
        seasonId={activeSeasonId}
        seasonName={activeSeason?.name ?? null}
        onClose={() => setClutchOpen(false)}
        onSelectPlayer={handleSelectPlayerByName}
      />

      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file || activeSeasonId == null) return;
          try {
            const csv = await file.text();
            const res = await fetch(`/api/seasons/${activeSeasonId}/import-csv`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ csv }),
            });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) {
              // Rejected rows (row number, score field, reason) are listed
              // one per line; the toast stays up until dismissed.
              if (Array.isArray(j.errors) && j.errors.length) {
                showToast({ tone: 'error', ...csvErrorList(j.errors), durationMs: 0 });
              } else {
                showToast({ tone: 'error', message: j.error || `HTTP ${res.status}` });
              }
              return;
            }
            refetchStats();
            const n = j.inserted ?? 0;
            showToast({
              tone: 'success',
              message: `Imported ${n} match${n === 1 ? '' : 'es'}${j.skipped ? ` · ${j.skipped} skipped` : ''}`,
            });
          } catch (err: any) {
            showToast({ tone: 'error', message: err.message || 'CSV import failed' });
          }
        }}
      />
    </PlayerNavProvider>
  );
}

/**
 * Pick "the league" out of a season's matches — mirrors Dashboard. We
 * only pick a competition the registry (src/leagues.ts) recognises as an
 * actual league; if the season hasn't played any league match yet the
 * return is null so panels keyed on this read 0 / empty instead of
 * synthesising league shape out of cup / European qualifier results.
 */
function detectLeagueCompetition(matches: { competition: string }[]): string | null {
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

function readStoredSeason(saveId: number): number | null {
  try {
    const raw = localStorage.getItem(SEASON_KEY(saveId));
    const n = raw ? Number(raw) : NaN;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

function PickerSelect({
  label,
  value,
  onChange,
  options,
  dot,
}: {
  label: string;
  value: number | string;
  onChange: (v: string) => void;
  options: Array<{ value: number | string; label: string }>;
  /** Broadcast: a colour dot in place of the small caps label. */
  dot?: string;
}) {
  if (dot) {
    return (
      <Select
        value={String(value)}
        onChange={onChange}
        align="right"
        aria-label={label}
        options={options.map((o) => ({ value: String(o.value), label: o.label }))}
        wrapperClassName="shrink-0 inline-block"
        className="hdr-pick"
        prefix={<span aria-hidden className="hdr-pick-dot" style={{ background: dot }} />}
      />
    );
  }
  return (
    <Select
      value={String(value)}
      onChange={onChange}
      align="right"
      aria-label={label}
      options={options.map((o) => ({ value: String(o.value), label: o.label }))}
      wrapperClassName="shrink-0 inline-block"
      className="bg-[#0a0a15] border border-[#1f2030] rounded-lg pl-2 pr-2 py-1 hover:border-[#2a2a3a] text-xs text-[color:var(--ink)] max-w-[180px] md:max-w-[220px]"
      prefix={
        <span className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
          {label}
        </span>
      }
    />
  );
}
