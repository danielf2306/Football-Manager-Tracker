import * as React from 'react';
import type { SeasonPlayerStats } from '@/src/playerMatchStats';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { getPlayerPhoto, usePlayerPhotoVersion } from '../lib/playerPhotos';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { useFetch } from '../hooks/useFetch';
import { contractDate } from '@/src/saveContracts';
import { CountUp } from '../components/motion';
import { EditPlayerSheet, type EditablePlayer } from './EditPlayerSheet';
import {
  ageFromBirth,
  mostRecentSeason,
  formArray,
  lastRatings,
  monthBuckets,
  recentMatches,
  meanTo2,
  type PlayerMatch,
} from '../lib/profileData';
import {
  ProfileShirtBadge,
  Card,
  StatHeroRow,
  RecentList,
  SeasonTable,
  CompetitionTable,
  ProfileTransfers,
  ProfileMilestones,
  PC,
  ratingCol,
  type MilestoneItem,
  type CompetitionRowItem,
} from '../components/ProfileBits';
import { useOpenCompetition } from '../hooks/PlayerNav';
import { FormChart, FormBars, Donut, MonthBars, FormDots } from '../components/ProfileCharts';
import { usePreferences } from '../hooks/PreferencesProvider';
import { countryToFlag, teamToFlag } from '../lib/countryFlags';
import { playerMissingFields } from '../lib/playerCompleteness';
import { Target, Sparkles, Shield } from 'lucide-react';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerProfileSheet — career profile for one player across every season
   of the active save. Sources from /api/players/:name/seasons, plus the
   season-stats payload we already cached so the squad context (position,
   recent rating) renders instantly.
   ────────────────────────────────────────────────────────────────────── */

type SeasonRow = {
  season_id: number;
  season_name: string;
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
  yellow_cards: number;
  red_cards: number;
  save_id?: number | null;
  save_name?: string | null;
  save_team_name?: string | null;
};

type CompetitionRow = {
  competition: string;
  season_id: number | null;
  season_name: string | null;
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
};

type MatchRowLite = {
  match_id: number;
  match_date: string | null;
  opponent: string;
  competition: string;
  season_name: string;
  venue?: string | null;
  goals_for?: number | null;
  goals_against?: number | null;
  goals: number;
  assists: number;
  rating: number | null;
  save_id?: number | null;
  save_name?: string | null;
};

type Discipline = { yellow: number; red: number; matches: number; yellow_per_match: number };
type HomeAwaySide = {
  apps: number; goals: number; assists: number;
  wins: number; draws: number; losses: number;
  avg_rating: number | null;
};
type HomeAway = { home: HomeAwaySide; away: HomeAwaySide };
type FavouriteOpponent = { opponent: string; apps: number; goals: number; assists: number };
type GoalMinutes = { buckets: number[]; total: number };
type Penalties = { scored: number; open_play: number };
type StreakEndpoint = {
  match_id: number; match_date: string | null; opponent: string;
  competition: string; season_name: string;
};
type ScoringStreak = { length: number; from: StreakEndpoint | null; to: StreakEndpoint | null };

type BySaveRow = {
  save_id: number;
  save_name: string;
  team_name: string | null;
  seasons: number;
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
  best_rating: number | null;
};

type MatchRef = {
  date: string | null;
  opponent: string;
  competition: string;
  venue: string;
  score: string;
  ageYears: number | null;
  /** Cross-save profile only — the save the match belongs to. Single-save
   *  callers get null because the sheet already lives inside that save. */
  save_id?: number | null;
  save_name?: string | null;
};
type Milestone = {
  type: 'goals' | 'assists' | 'apps';
  value: number;
  label: string;
  date: string | null;
  opponent: string;
  save_id?: number | null;
  save_name?: string | null;
};
type Transfer = { season: string | null; type: string; club: string | null; fee: string | null; save_id?: number | null; save_name?: string | null };
type Partner = { name: string; count: number; nation?: string | null };

type PlayerSeasonsResponse = {
  playerName: string;
  playerId: number;
  position: string | null;
  secondary_positions: string | null;
  retired: number;
  is_youth?: number;
  is_legend?: number;
  legend_entry_id?: number | null;
  team_name?: string | null;
  alerts_muted?: number;
  birth_date: string | null;
  shirt_number: number | null;
  full_name?: string | null;
  is_regen?: number;
  fm_id?: number | null;
  nation?: string | null;
  second_nation?: string | null;
  /** From the save (FM Match Data 0.40.0), this save only. */
  contract?: { start: string | null; end: string; wage: string | null; asOf: string | null; expiringSoon: boolean } | null;
  debut?: MatchRef | null;
  lastMatch?: MatchRef | null;
  milestones?: Milestone[];
  transfers?: Transfer[];
  realWorld?: { goals: number; assists: number; apps: number };
  clutch?: { lateGoals: number; penalties: number; goalsInWins: number };
  partnerships?: { assistedBy: Partner[]; scoredFor: Partner[] };
  seasons: SeasonRow[];
  byCompetition?: CompetitionRow[];
  discipline?: Discipline | null;
  homeAway?: HomeAway | null;
  favouriteOpponents?: FavouriteOpponent[];
  goalMinutes?: GoalMinutes | null;
  penalties?: Penalties | null;
  goalHauls?: MatchRowLite[];
  scoringStreak?: ScoringStreak | null;
  bestMatches?: MatchRowLite[];
  worstMatches?: MatchRowLite[];
  bySave?: BySaveRow[];
  /** From plugin-recorded matches only; null when there are none. */
  minutes?: MinutesSummary | null;
  /** FM's per-player match numbers, totalled with per-90 rates (seasonPlayerStats). */
  fmStats?: SeasonPlayerStats | null;
};

type MinutesSummary = {
  minutes: number;
  matchesWithMinutes: number;
  starts: number;
  subApps: number;
  goalsPer90: number | null;
  assistsPer90: number | null;
  contributionsPer90: number | null;
  minutesPerGoal: number | null;
};

export type PlayerSummary = {
  name: string;
  position: string | null;
  shirtNumber?: number;
  /** Per-season totals from the currently active season — used as fallback. */
  fallback?: {
    matches_played: number;
    goals: number;
    assists: number;
    avg_rating: number | null;
  };
};

export type PlayerProfileSheetProps = {
  player: PlayerSummary | null;
  /** Active save — omit (pass null) for the cross-save Player Universe
   *  view, which aggregates every save the player has ever appeared in. */
  saveId: number | null;
  /** Active season — passed through to the Edit sheet for the
   *  Reset-this-season action. */
  activeSeasonId?: number | null;
  activeSeasonName?: string | null;
  onClose: () => void;
  /** Fires when the user renames / merges / retires / resets via the
   *  Edit sheet. The parent should refetch stats + close any downstream
   *  sheets if the player was merged. */
  onPlayerUpdated?: () => void;
  /** Fires when the user taps a match row (or its rating chip) in the
   *  Recent Matches list — the parent opens the shared
   *  MatchDetailSheet. Cross-save callers pass the second arg so they
   *  know which save owns the match; single-save callers can ignore it.
   *  When omitted the rows are non-interactive. */
  onOpenMatch?: (matchId: number, saveId?: number | null) => void;
  /** Cross-save mode only: fires when the user taps a save row in the
   *  By-save panel. The parent activates that save and opens the same
   *  player's profile scoped to it. */
  onOpenInSave?: (saveId: number) => void;
  /** Single-save mode only: fires when the user taps "View across all
   *  saves" — the parent flips to Player Universe with this player
   *  pre-selected so the same face carries across. */
  onViewAcrossSaves?: (playerName: string) => void;
};

export function PlayerProfileSheet({
  player,
  saveId,
  activeSeasonId = null,
  activeSeasonName = null,
  onClose,
  onPlayerUpdated,
  onOpenMatch,
  onOpenInSave,
  onViewAcrossSaves,
}: PlayerProfileSheetProps) {
  usePlayerPhotoVersion();
  usePlayerFullNameVersion();
  const open = player !== null;
  const url = player
    ? (saveId != null
        ? `/api/players/${encodeURIComponent(player.name)}/seasons?saveId=${saveId}`
        : `/api/players/${encodeURIComponent(player.name)}/seasons`)
    : null;
  // Persist so re-opening the same profile paints instantly from the last
  // response instead of flashing a spinner while the server warms up. Same
  // key shape as the /matches fetch below.
  const { data, loading, refetch } = useFetch<PlayerSeasonsResponse>(url, {
    persistKey: url ?? undefined,
  });
  // Per-match list — drives the season-form chart, last-10, month bars and
  // recent-matches modules. Cached the same way; absent for manual-only players.
  const matchesUrl = player
    ? (saveId != null
        ? `/api/players/${encodeURIComponent(player.name)}/matches?saveId=${saveId}`
        : `/api/players/${encodeURIComponent(player.name)}/matches`)
    : null;
  const { data: matchesData } = useFetch<{ matches: PlayerMatch[] }>(matchesUrl, {
    persistKey: matchesUrl ?? undefined,
  });
  const [editOpen, setEditOpen] = React.useState(false);
  const [legendBusy, setLegendBusy] = React.useState(false);

  // Mark / unmark this player as a club legend — a hall_of_fame 'legend'
  // entry on the save's team. Mirrors V9's "Mark as Legend" toggle.
  const toggleLegend = async () => {
    if (!data || !data.team_name || legendBusy) return;
    setLegendBusy(true);
    try {
      let res: Response;
      if (data.is_legend && data.legend_entry_id != null) {
        res = await fetch(`/api/hall-of-fame/${data.legend_entry_id}`, { method: 'DELETE' });
      } else {
        res = await fetch(`/api/hall-of-fame/${encodeURIComponent(data.team_name)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'legend',
            playerName: data.playerName,
            value: 'Club Legend',
            numericValue: 0,
            detail: null,
            shirtNumber: data.shirt_number ?? null,
            isFromFm: false,
          }),
        });
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? 'Failed to update legend status');
      }
      await refetch();
      onPlayerUpdated?.();
    } catch {
      // Silently swallow — the refetch did not run so the UI stays consistent
    } finally {
      setLegendBusy(false);
    }
  };

  const editable: EditablePlayer | null = React.useMemo(
    () =>
      data && player
        ? {
            id: data.playerId,
            name: data.playerName,
            position: data.position,
            secondary_positions: data.secondary_positions,
            retired: data.retired,
            is_youth: data.is_youth ?? 0,
            birth_date: data.birth_date,
            shirt_number: data.shirt_number,
            full_name: data.full_name ?? null,
            is_regen: data.is_regen ?? 0,
            fm_id: data.fm_id ?? null,
            nation: data.nation ?? null,
            second_nation: data.second_nation ?? null,
            realWorld: data.realWorld ?? { goals: 0, assists: 0, apps: 0 },
            is_legend: data.is_legend ?? 0,
            legend_entry_id: data.legend_entry_id ?? null,
            alerts_muted: data.alerts_muted ?? 0,
          }
        : null,
    [data, player],
  );

  // The save the Edit sheet works in. Player Universe has no active save, so
  // it edits in the save of the player's latest season (with that save's club).
  const editSave = React.useMemo((): { id: number; team: string | null } | null => {
    if (saveId != null) return { id: saveId, team: data?.team_name ?? null };
    const rows = (data?.seasons ?? []).filter((s) => s.save_id != null);
    if (rows.length === 0) return null;
    const last = rows.reduce((a, b) => (b.season_id > a.season_id ? b : a));
    return { id: Number(last.save_id), team: last.save_team_name ?? null };
  }, [saveId, data]);

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        desktopWidth={900}
        ariaLabel="Player profile"
        header={
          player && (
            <>
              <div className="flex items-center gap-3 min-w-0">
                {(() => {
                  // Career-Summary search hands us name-only stubs; the
                  // fetched data.* has the canonical position + shirt
                  // number once /api/players/:name/seasons returns. Prefer
                  // the prop when it carries the value so the header
                  // doesn't flicker, but fall through to the fetched copy
                  // so "Position unknown" never appears for a player who
                  // actually has one on file.
                  const resolvedShirt =
                    player.shirtNumber ??
                    (data?.shirt_number != null ? data.shirt_number : undefined);
                  const resolvedPosition = player.position ?? data?.position ?? null;
                  const photo = data?.playerId ? getPlayerPhoto(data.playerId) : null;
                  return (
                    <>
                      {photo ? (
                        <PlayerAvatar
                          playerId={data?.playerId ?? null}
                          name={player.name}
                          shirtNumber={resolvedShirt}
                          size={44}
                          radius={22}
                        />
                      ) : resolvedShirt != null ? (
                        <ShirtNumber number={resolvedShirt} size="md" tone="team" />
                      ) : (
                        <span className="shrink-0 w-[26px] h-[26px] rounded-md bg-[color:var(--surface-3)] text-[10px] text-[color:var(--ink-2)] font-bold flex items-center justify-center">
                          {resolvedPosition ?? '–'}
                        </span>
                      )}
                      <div className="min-w-0">
                        <SheetTitle>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            {(data?.full_name && data.full_name.trim()) || playerDisplayName(player.name)}
                            {(() => {
                              // Physical flag badges next to the name.
                              // Primary flag renders bigger; when there's a
                              // second nation it sits smaller alongside.
                              const nation = data?.nation?.trim();
                              const second = data?.second_nation?.trim();
                              if (!nation && !second) return null;
                              return (
                                <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4, lineHeight: 1 }} aria-hidden>
                                  {nation && (
                                    <span
                                      title={nation}
                                      style={{ fontSize: 22, lineHeight: 1 }}
                                    >
                                      {countryToFlag(nation)}
                                    </span>
                                  )}
                                  {second && second !== nation && (
                                    <span
                                      title={second}
                                      style={{ fontSize: 13, lineHeight: 1, opacity: 0.85 }}
                                    >
                                      {countryToFlag(second)}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </span>
                        </SheetTitle>
                        <SheetDescription>
                          {resolvedPosition ?? 'Position unknown'}
                          {(() => {
                            // Text tail — spell the countries out so the
                            // flags are also legible without emoji fonts.
                            const nation = data?.nation?.trim();
                            const second = data?.second_nation?.trim();
                            if (!nation && !second) return null;
                            const parts: string[] = [];
                            if (nation) parts.push(nation);
                            if (second && second !== nation) parts.push(second);
                            return <span> · {parts.join(' / ')}</span>;
                          })()}
                        </SheetDescription>
                      </div>
                    </>
                  );
                })()}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {data?.team_name && (
                  <button
                    type="button"
                    onClick={toggleLegend}
                    disabled={legendBusy}
                    className={
                      'text-[11px] uppercase tracking-widest font-semibold px-2 py-1 rounded-md border disabled:opacity-50 ' +
                      (data.is_legend
                        ? 'team-text team-border team-bg-soft'
                        : 'text-[color:var(--ink-2)] hover:text-[color:var(--ink)] border-[color:var(--line-soft)] hover:border-[color:var(--line)]')
                    }
                    aria-label={data.is_legend ? 'Unmark club legend' : 'Mark as club legend'}
                    title={data.is_legend ? 'Marked as club legend — tap to remove' : 'Mark as club legend'}
                  >
                    {data.is_legend ? '⭐ Legend' : '☆ Legend'}
                  </button>
                )}
                {editable && editSave && (
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    className="text-[11px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] px-2 py-1 rounded-md border border-[color:var(--line-soft)] hover:border-[color:var(--line)]"
                    aria-label="Edit player"
                  >
                    Edit
                  </button>
                )}
                <SheetCloseButton>✕</SheetCloseButton>
              </div>
            </>
          )
        }
      >
        {player && (
          <Body
            player={player}
            data={data}
            matches={matchesData?.matches ?? []}
            seasons={data?.seasons ?? null}
            retired={data?.retired === 1}
            loading={loading && !data}
            onOpenMatch={onOpenMatch}
            onEdit={editable && editSave ? () => setEditOpen(true) : undefined}
            onOpenInSave={onOpenInSave}
            onViewAcrossSaves={onViewAcrossSaves && saveId != null && player
              ? () => { const n = player.name; onClose(); onViewAcrossSaves(n); }
              : undefined}
            crossSaveMode={saveId == null}
          />
        )}
      </Sheet>

      <EditPlayerSheet
        open={editOpen && editable !== null && editSave != null}
        player={editable}
        saveId={editSave?.id ?? 0}
        teamName={editSave?.team ?? null}
        activeSeasonId={activeSeasonId}
        activeSeasonName={activeSeasonName}
        onClose={() => setEditOpen(false)}
        onUpdated={(result) => {
          refetch();
          onPlayerUpdated?.();
          // If the player merged or was deleted, the underlying row in the
          // parent's stats list disappears — close the profile sheet so it
          // doesn't sit on a stale name.
          if (result.merged || result.deleted) onClose();
        }}
      />
    </>
  );
}

function Body({
  player,
  data,
  matches,
  seasons,
  retired,
  loading,
  onOpenMatch,
  onEdit,
  onOpenInSave,
  onViewAcrossSaves,
  crossSaveMode = false,
}: {
  player: PlayerSummary;
  data: PlayerSeasonsResponse | null;
  matches: PlayerMatch[];
  seasons: SeasonRow[] | null;
  retired: boolean;
  loading: boolean;
  onOpenMatch?: (matchId: number, saveId?: number | null) => void;
  onEdit?: () => void;
  onOpenInSave?: (saveId: number) => void;
  onViewAcrossSaves?: () => void;
  crossSaveMode?: boolean;
}) {
  const { legacy } = usePreferences();
  const openCompetition = useOpenCompetition();
  // Career totals — derived from per-season rows. Falls back to the
  // active-season figures while the fetch is in flight so the panel
  // never reads as empty.
  const totals = React.useMemo(() => {
    if (seasons && seasons.length > 0) {
      let m = 0;
      let g = 0;
      let a = 0;
      let r = 0;
      let rN = 0;
      let yc = 0;
      let rc = 0;
      for (const s of seasons) {
        m += s.matches;
        g += s.goals;
        a += s.assists;
        if (s.avg_rating != null && s.matches > 0) {
          r += s.avg_rating * s.matches;
          rN += s.matches;
        }
        yc += s.yellow_cards;
        rc += s.red_cards;
      }
      return {
        matches: m,
        goals: g,
        assists: a,
        avg_rating: rN > 0 ? r / rN : null,
        yellow_cards: yc,
        red_cards: rc,
        seasons: seasons.length,
      };
    }
    if (player.fallback) {
      return {
        matches: player.fallback.matches_played,
        goals: player.fallback.goals,
        assists: player.fallback.assists,
        avg_rating: player.fallback.avg_rating,
        yellow_cards: 0,
        red_cards: 0,
        seasons: 1,
      };
    }
    return null;
  }, [seasons, player.fallback]);

  const bestSeason = React.useMemo(() => {
    if (!seasons || seasons.length === 0) return null;
    return [...seasons].sort(
      (a, b) => b.goals + b.assists - (a.goals + a.assists)
    )[0];
  }, [seasons]);

  // Per-match-derived dashboard series (most-recent season for the chart /
  // months / recent; last-10 ratings span season boundaries).
  const recentSeason = React.useMemo(() => mostRecentSeason(matches), [matches]);
  const form = React.useMemo(() => formArray(matches, recentSeason), [matches, recentSeason]);
  const formAvg = React.useMemo(() => meanTo2(form), [form]);
  const last10 = React.useMemo(() => lastRatings(matches, 10), [matches]);
  const months = React.useMemo(() => monthBuckets(matches, recentSeason), [matches, recentSeason]);
  const recent = React.useMemo(() => recentMatches(matches, 5), [matches]);

  // Identity bits for the hero.
  const secondaries = (data?.secondary_positions || '').split(',').map((x) => x.trim()).filter(Boolean);
  const position = data?.position ?? player.position ?? null;
  const shirt = player.shirtNumber ?? data?.shirt_number ?? null;
  // Age is computed as of the last match played, not today. The FM save's
  // in-game clock rarely tracks real-world time, so "today's age" would drift
  // with each real day even though nothing about the save changed.
  const asOfDate = data?.lastMatch?.date ? new Date(data.lastMatch.date) : new Date();
  const age = ageFromBirth(data?.birth_date, asOfDate) ?? data?.lastMatch?.ageYears ?? null;

  // Milestones → dashboard rows (icon by type). The opponent, when we can
  // map it to a country in the leagues registry, gets its flag inlined
  // right before the club name so a scan of the list surfaces where the
  // moment happened at a glance. In cross-save mode we append the save name
  // so the user can tell which save the threshold was crossed in.
  const milestoneItems: MilestoneItem[] = (data?.milestones ?? []).map((ms) => {
    const oppFlag = ms.opponent ? teamToFlag(ms.opponent) : null;
    const oppText = ms.opponent
      ? `vs ${oppFlag ? `${oppFlag} ` : ''}${ms.opponent}`
      : null;
    const saveText = crossSaveMode && ms.save_name ? `📁 ${ms.save_name}` : null;
    return {
      title: ms.label,
      sub: [ms.date, oppText, saveText].filter(Boolean).join(' · ') || null,
      icon:
        ms.type === 'goals' ? <Target size={16} /> : ms.type === 'assists' ? <Sparkles size={16} /> : <Shield size={16} />,
    };
  });

  // Career stat-grid items (Apps / Goals / Assists / Rating). Minutes is omitted
  // — the schema has no per-player minutes (see handoff decision).
  const statItems = totals
    ? [
        { label: 'Apps', value: totals.matches, color: 'var(--ink)' },
        { label: 'Goals', value: totals.goals, color: PC.gold },
        { label: 'Assists', value: totals.assists, color: PC.acc },
        {
          label: 'Rating',
          value: totals.avg_rating != null ? totals.avg_rating.toFixed(2) : '–',
          color: totals.avg_rating != null ? ratingCol(totals.avg_rating) : 'var(--ink-4)',
        },
      ]
    : [];

  const seasonRows = React.useMemo(
    () =>
      seasons
        ? [...seasons]
            .sort((a, b) => a.season_name.localeCompare(b.season_name))
            .map((s) => ({
              name: s.season_name,
              apps: s.matches,
              goals: s.goals,
              assists: s.assists,
              rating: s.avg_rating,
              // Save context only present in cross-save mode. The
              // SeasonTable component uses it to prepend a small chip so
              // two saves sharing "25/26 Season" aren't confused.
              save: s.save_name
                ? { name: s.save_name, team: s.save_team_name ?? null }
                : null,
            }))
        : [],
    [seasons]
  );

  // "Missing data" banner — the amber alert that flags the player has
  // gaps in the enrichment layer (nation / full_name / fm_id / photo /
  // shirt / position). Same completeness rules the roster badge uses.
  // Reactively watches the photo cache so uploading a photo dismisses
  // the "Photo" pill without a refetch.
  usePlayerPhotoVersion();
  const missingFields = React.useMemo(
    () => playerMissingFields({
      is_regen: data?.is_regen ?? null,
      full_name: data?.full_name ?? null,
      fm_id: data?.fm_id ?? null,
      nation: data?.nation ?? null,
      shirt_number: shirt ?? null,
      position: position ?? null,
      hasPhoto: data?.playerId ? getPlayerPhoto(data.playerId) != null : undefined,
    }),
    [data, position, shirt],
  );
  // Missing-data alerts belong in the single-save view where the user
  // owns the data. The cross-save Player Universe profile is read-only
  // by design (edits are per-save) — nagging about gaps here just adds
  // noise, and the same warning already shows in every save-scoped
  // profile the player appears in.
  const missingDataBannerNode = (!crossSaveMode && missingFields.length > 0) ? (
    <div
      role="status"
      style={{
        borderRadius: 14,
        padding: '11px 13px',
        background: 'var(--warn-soft, rgba(245, 158, 11, 0.14))',
        border: '1px solid rgba(245, 158, 11, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div className="flex items-center" style={{ gap: 8 }}>
        <span aria-hidden style={{ fontSize: 16, lineHeight: 1 }}>⚠️</span>
        <span style={{ fontWeight: 800, fontSize: 12.5, letterSpacing: '.03em', color: 'var(--ink)' }}>
          Missing data
        </span>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="ml-auto text-[10.5px] uppercase tracking-widest font-semibold px-2 py-1 rounded-md"
            style={{ background: 'var(--warn, #f59e0b)', color: '#0b0b12', border: 'none' }}
          >
            Add now
          </button>
        )}
      </div>
      <div className="flex flex-wrap" style={{ gap: 6 }}>
        {missingFields.map((f) => (
          <span
            key={f.key}
            style={{
              fontSize: 10.5, fontWeight: 700,
              padding: '2px 8px', borderRadius: 999,
              background: 'var(--surface-2)', color: 'var(--ink-2)',
              border: '1px solid var(--line-soft)',
              letterSpacing: '.02em',
            }}
          >
            {f.label}
          </span>
        ))}
      </div>
    </div>
  ) : null;

  /* Each module is built once as a node, then placed into the mobile stack and
     the desktop two-column rail without duplicating its JSX. */
  const chipsNode = (() => {
        const rw = data?.realWorld;
        const hasRw = rw && (rw.goals > 0 || rw.assists > 0 || rw.apps > 0);
        const contract = data?.contract ?? null;
        if (!retired && !data?.is_youth && !data?.is_legend && secondaries.length === 0 && !hasRw && age == null && !contract)
          return null;
        return (
          <div className="flex flex-wrap gap-1.5">
            {data?.is_legend ? (
              <Chip className="bg-amber-500/10 border-amber-500/40 text-amber-300">⭐ Club legend</Chip>
            ) : null}
            {retired && (
              <Chip className="bg-amber-500/10 border-amber-500/30 text-amber-300">⏹ Retired</Chip>
            )}
            {data?.is_youth ? (
              <Chip className="bg-sky-500/10 border-sky-500/30 text-sky-300">Youth product</Chip>
            ) : null}
            {secondaries.map((sp) => (
              <React.Fragment key={sp}>
                <Chip className="bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)]">{sp}</Chip>
              </React.Fragment>
            ))}
            {age != null && (
              <Chip className="bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)]">Age {age}</Chip>
            )}
            {contract && (
              <Chip className={contract.expiringSoon
                ? 'bg-[color:var(--surface-2)] border-[color:var(--neg)] text-[color:var(--neg)]'
                : 'bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)]'}>
                Contract to {contractDate(contract.end)}{contract.wage ? ` · ${contract.wage}` : ''}
              </Chip>
            )}
            {hasRw && (
              <Chip className="bg-emerald-500/10 border-emerald-500/30 text-emerald-300">
                ★ RW {rw!.goals}G {rw!.assists}A {rw!.apps} Apps
              </Chip>
            )}
          </div>
        );
  })();

  /* Hero — gradient shirt badge, identity, rating. Never a photo. */
  const heroNode = (
      <Card pad={14} style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
        <ProfileShirtBadge shirt={shirt} size={54} />
        <div className="flex-1 min-w-0">
          <div className="fmx-exp truncate" style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.05 }}>{player.name}</div>
          <div className="fmx-num" style={{ fontSize: 11.5, color: 'var(--ink-3)', fontWeight: 600, marginTop: 3 }}>
            {[shirt != null ? `#${shirt}` : null, position, secondaries.join('/') || null, age != null ? `Age ${age}` : null]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        {totals?.avg_rating != null && (
          <div className="text-center shrink-0">
            <div className="fmx-exp fmx-num" style={{ fontSize: 22, fontWeight: 800, color: PC.pos, lineHeight: 1 }}>{totals.avg_rating.toFixed(2)}</div>
            <div style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.08em', color: 'var(--ink-3)', marginTop: 3 }}>RATING</div>
          </div>
        )}
      </Card>
  );

  /* Cross-save escape hatch — only in single-save mode. Tapping this
      closes the sheet and reopens the same player in Player Universe
      so every save's contribution is visible on one screen. */
  const acrossSavesNode = onViewAcrossSaves ? (
    <button
      type="button"
      onClick={onViewAcrossSaves}
      className="fmx-press w-full"
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        padding: '10px 12px',
        background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
        border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
        borderRadius: 10,
        color: 'var(--accent-strong, var(--accent))',
        fontSize: 12, fontWeight: 700, letterSpacing: '.08em',
        cursor: 'pointer',
      }}
    >
      <span aria-hidden>👥</span>
      View across all saves →
    </button>
  ) : null;

  /* Career stat grid — Apps / Goals / Assists / Rating */
  const statGridNode = statItems.length > 0 ? (
        <section>
          <Label>Career · {totals!.seasons} {totals!.seasons === 1 ? 'season' : 'seasons'}</Label>
          <Card pad={0} style={{ padding: '15px 6px' }}>
            <StatHeroRow items={statItems} />
          </Card>
          {totals && (totals.yellow_cards > 0 || totals.red_cards > 0) && (
            <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
              Discipline:
              {totals.yellow_cards > 0 && <span className="text-[color:var(--gold)] ml-1">{totals.yellow_cards}🟨</span>}
              {totals.red_cards > 0 && <span className="text-[color:var(--neg)] ml-1">{totals.red_cards}🟥</span>}
            </p>
          )}
        </section>
  ) : null;

  /* Real-world record — the central manually-added totals. Shown for
      legends / manual entries who may have no tracked-save seasons. */
  const realWorldNode = (() => {
        const rw = data?.realWorld;
        if (!rw || (rw.goals === 0 && rw.assists === 0 && rw.apps === 0)) return null;
        return (
          <section>
            <LabelTiny className="mb-2">Real-world record</LabelTiny>
            <div className="grid grid-cols-3 gap-2">
              <CareerTile label="Goals" value={rw.goals} tone="team" />
              <CareerTile label="Assists" value={rw.assists} tone="team" />
              <CareerTile label="Apps" value={rw.apps} />
            </div>
            <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
              Manually-added totals. FM stats from tracked saves are added on top.
            </p>
          </section>
        );
  })();

  /* Season form — per-match rating area chart (most-recent season). */
  const formNode = form.length >= 2 ? (
        <section>
          <Label right={formAvg != null ? <span className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 700 }}>avg {formAvg.toFixed(2)}</span> : undefined}>
            Season form
          </Label>
          <Card>{legacy ? <FormChart values={form} height={84} /> : <FormBars values={form} height={92} />}</Card>
        </section>
  ) : null;

  /* Last 10 ratings */
  const last10Node = last10.length > 0 ? (
        <section>
          <Label>Last {last10.length} ratings</Label>
          <Card><FormDots values={last10} /></Card>
        </section>
  ) : null;

  /* Goal involvement donut */
  const donutNode = totals && totals.goals + totals.assists > 0 ? (
        <section>
          <Label>Goal involvement</Label>
          <Card style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Donut goals={totals.goals} assists={totals.assists} />
            <div className="flex-1">
              {([['Goals', totals.goals, PC.gold], ['Assists', totals.assists, PC.acc]] as const).map(([l, v, c]) => (
                <div key={l} className="flex items-center" style={{ gap: 8, padding: '4px 0' }}>
                  <i style={{ width: 10, height: 10, borderRadius: 3, background: c }} />
                  <span className="flex-1" style={{ fontSize: 12.5, fontWeight: 700 }}>{l}</span>
                  <span className="fmx-exp fmx-num" style={{ fontWeight: 800, fontSize: 15 }}>{v}</span>
                </div>
              ))}
              <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-4)', fontWeight: 600, marginTop: 4 }}>
                {totals.goals + totals.assists} G+A in {totals.matches} apps
              </div>
            </div>
          </Card>
        </section>
  ) : null;

  /* Goals & assists by month (most-recent season). Hidden when every
      bucket sums to zero — a single label under an empty chart just
      looks broken. */
  const monthsHasData = months.some((m) => m.goals > 0 || m.assists > 0);
  const monthsNode = monthsHasData ? (
        <section>
          <Label>Goals &amp; assists by month</Label>
          <Card><MonthBars months={months} /></Card>
        </section>
  ) : null;

  /* Recent matches */
  const recentNode = recent.length > 0 ? (
        <section>
          <Label>Recent matches</Label>
          <RecentList matches={recent} onOpenMatch={onOpenMatch} />
        </section>
  ) : null;

  /* Best season callout */
  const bestSeasonNode = bestSeason && (bestSeason.goals + bestSeason.assists > 0) ? (
        <section>
          <LabelTiny className="mb-2">Best season</LabelTiny>
          <KpiTile className="team-bg-soft team-border">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[color:var(--ink)] truncate">
                  {bestSeason.season_name}
                </p>
                <p className="text-[10px] text-[color:var(--ink-2)] mt-0.5">
                  {bestSeason.matches} apps
                  {bestSeason.avg_rating != null &&
                    ` · ${bestSeason.avg_rating.toFixed(2)} avg`}
                </p>
              </div>
              <p className="text-base font-bold team-text tabular-nums shrink-0 ml-3">
                {bestSeason.goals}G {bestSeason.assists}A
              </p>
            </div>
          </KpiTile>
        </section>
  ) : null;

  /* Debut & last match */
  const debutNode = (data?.debut || data?.lastMatch) ? (
        <section>
          <LabelTiny className="mb-2">Debut & last match</LabelTiny>
          <div className="grid grid-cols-2 gap-2">
            {([['Debut', data?.debut], ['Last match', data?.lastMatch]] as const).map(
              ([label, m]) =>
                m ? (
                  <KpiTile key={label} className="!p-2.5">
                    <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{label}</p>
                    <p className="text-sm font-semibold text-[color:var(--ink)] truncate mt-0.5">
                      vs {m.opponent}
                    </p>
                    <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5">
                      {m.date || '—'}
                      {m.ageYears != null ? ` · age ${m.ageYears}` : ''}
                    </p>
                    <p className="text-[10px] text-[color:var(--ink-4)]">
                      {m.competition} · {m.score}
                    </p>
                    {crossSaveMode && m.save_name && (
                      <p className="text-[10px] text-[color:var(--ink-3)] truncate mt-0.5" style={{ fontWeight: 700 }}>
                        📁 {m.save_name}
                      </p>
                    )}
                  </KpiTile>
                ) : (
                  <div key={label} />
                )
            )}
          </div>
        </section>
  ) : null;

  /* Clutch */
  const clutchNode =
        data?.clutch &&
        (data.clutch.lateGoals > 0 ||
          data.clutch.penalties > 0 ||
          data.clutch.goalsInWins > 0) ? (
          <section>
            <LabelTiny className="mb-2">Clutch</LabelTiny>
            <div className="grid grid-cols-3 gap-2">
              <CareerTile label="Late goals" value={data.clutch.lateGoals} tone="team" />
              <CareerTile label="Goals in wins" value={data.clutch.goalsInWins} tone="team" />
              <CareerTile label="Penalties" value={data.clutch.penalties} />
            </div>
          </section>
  ) : null;

  /* Minutes & per-90 — only matches the in-game plugin recorded carry
     minutes, so the panel says how many matches it covers. */
  const minutesNode = data?.minutes ? (
    <section>
      <LabelTiny className="mb-2">Minutes &amp; per 90</LabelTiny>
      <div className="grid grid-cols-3 gap-2">
        <CareerTile label="Minutes" value={data.minutes.minutes} tone="team" />
        <CareerTile label="Starts" value={data.minutes.starts} />
        <CareerTile label="Off bench" value={data.minutes.subApps} />
        <CareerTile label="Goals / 90" value={data.minutes.goalsPer90 != null ? data.minutes.goalsPer90.toFixed(2) : '—'} tone="team" />
        <CareerTile label="Assists / 90" value={data.minutes.assistsPer90 != null ? data.minutes.assistsPer90.toFixed(2) : '—'} />
        <CareerTile label="Mins / goal" value={data.minutes.minutesPerGoal ?? '—'} />
      </div>
      <p className="mt-1.5 text-[10px]" style={{ color: 'var(--ink-3)' }}>
        From {data.minutes.matchesWithMinutes} match{data.minutes.matchesWithMinutes === 1 ? '' : 'es'} recorded in-game
      </p>
    </section>
  ) : null;

  /* FM's own match numbers (report / Player Stats screen) — totals and per
     90, in the match sheet's groups; per 90 counts only the minutes of the
     matches that carry each number. */
  const fmStatsNode = data?.fmStats ? (
    <section>
      <LabelTiny className="mb-2">FM match stats</LabelTiny>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
        {data.fmStats.groups.map((g) => (
          <KpiTile key={g.group} noPadding className="overflow-hidden">
            <div className="flex items-center justify-between px-2.5 pt-2">
              <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{g.group}</p>
              <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-4)]">total · /90</p>
            </div>
            <ul className="divide-y divide-[color:var(--line-soft)] mt-1">
              {g.items.map((it) => (
                <li key={it.key} className="flex items-center justify-between gap-2 px-2.5 py-1">
                  <span className="text-[11.5px] text-[color:var(--ink-2)] truncate">{it.label}</span>
                  <span className="text-[11.5px] tabular-nums whitespace-nowrap">
                    <b className="text-[color:var(--ink)]">{it.total}</b>
                    <span className="text-[color:var(--ink-3)]"> · {it.per90 ?? '—'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </KpiTile>
        ))}
      </div>
      <p className="mt-1.5 text-[10px]" style={{ color: 'var(--ink-3)' }}>
        From {data.fmStats.matches} match{data.fmStats.matches === 1 ? '' : 'es'} with FM&apos;s numbers · {data.fmStats.minutes} min
      </p>
    </section>
  ) : null;

  /* Partnerships */
  const partnershipsNode =
        data?.partnerships &&
        (data.partnerships.assistedBy.length > 0 ||
          data.partnerships.scoredFor.length > 0) ? (
          <section>
            <LabelTiny className="mb-2">Partnerships</LabelTiny>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['Set up by', data.partnerships.assistedBy],
                ['Assists for', data.partnerships.scoredFor],
              ] as const).map(([label, list]) =>
                list.length > 0 ? (
                  <KpiTile key={label} noPadding className="overflow-hidden">
                    <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] px-2.5 pt-2">
                      {label}
                    </p>
                    <ul className="divide-y divide-[color:var(--line-soft)] mt-1">
                      {list.map((p) => (
                        <li
                          key={p.name}
                          className="flex items-center justify-between px-2.5 py-1.5"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            {p.nation ? (
                              <span
                                aria-hidden
                                title={p.nation}
                                style={{ fontSize: 12, lineHeight: 1, flexShrink: 0 }}
                              >
                                {countryToFlag(p.nation)}
                              </span>
                            ) : null}
                            <span className="text-xs text-[color:var(--ink-2)] truncate">
                              {playerDisplayName(p.name)}
                            </span>
                          </span>
                          <span className="text-xs font-bold team-text tabular-nums ml-2">
                            {p.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </KpiTile>
                ) : (
                  <div key={label} />
                )
              )}
            </div>
          </section>
  ) : null;

  /* Career milestones */
  const milestonesNode = milestoneItems.length > 0 ? (
        <section>
          <Label>Career milestones</Label>
          <ProfileMilestones items={milestoneItems} />
        </section>
  ) : null;

  /* Season-by-season — hidden entirely for manual-only players (no
      tracked manager-save matches). */
  const seasonTableNode = (loading || (seasons && seasons.length > 0) || player.fallback) ? (
        <section>
          <Label>Season by season</Label>
          {loading ? (
            <KpiTile noPadding className="overflow-hidden">
              <ul className="divide-y divide-[color:var(--line-soft)]">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="flex items-center justify-between px-3 py-2.5 animate-pulse">
                    <div className="h-3 w-28 rounded bg-[color:var(--surface-3)]" />
                    <div className="h-3 w-16 rounded bg-[color:var(--surface-3)]" />
                  </li>
                ))}
              </ul>
            </KpiTile>
          ) : seasonRows.length === 0 ? (
            <KpiTile>
              <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
                Active season only — no historic stats yet.
              </p>
            </KpiTile>
          ) : (
            <SeasonTable seasons={seasonRows} />
          )}
        </section>
  ) : null;

  /* By competition — same shape as Season by season, keyed by comp,
     with a filter chip row above the table so the user can zoom in on
     one season (default: every season summed together, matching the
     career totals above). Each row taps into that competition's detail
     page via PlayerNav. */
  const [compSeasonFilter, setCompSeasonFilter] = React.useState<number | 'all'>('all');
  const compSeasonOptions = React.useMemo(() => {
    const rows = data?.byCompetition ?? [];
    const seen = new Map<number, string>();
    for (const r of rows) {
      if (r.season_id != null && r.season_name && !seen.has(r.season_id)) {
        seen.set(r.season_id, r.season_name);
      }
    }
    // Newest first — same as the seasons table below the profile.
    return Array.from(seen.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => b.name.localeCompare(a.name));
  }, [data?.byCompetition]);
  const competitionRows: CompetitionRowItem[] = React.useMemo(() => {
    const raw = data?.byCompetition ?? [];
    const filtered = compSeasonFilter === 'all'
      ? raw
      : raw.filter((r) => r.season_id === compSeasonFilter);
    // Sum across seasons when "all" — grouped by competition. When a
    // single season is picked, the SQL already returns one row per
    // (competition, season), so no summing is needed.
    const agg = new Map<string, { matches: number; goals: number; assists: number; ratingSum: number; ratingN: number }>();
    for (const r of filtered) {
      const cur = agg.get(r.competition) ?? { matches: 0, goals: 0, assists: 0, ratingSum: 0, ratingN: 0 };
      cur.matches += r.matches;
      cur.goals += r.goals;
      cur.assists += r.assists;
      if (r.avg_rating != null && r.matches > 0) {
        cur.ratingSum += r.avg_rating * r.matches;
        cur.ratingN += r.matches;
      }
      agg.set(r.competition, cur);
    }
    const out: CompetitionRowItem[] = Array.from(agg.entries()).map(([competition, v]) => ({
      competition,
      apps: v.matches,
      goals: v.goals,
      assists: v.assists,
      rating: v.ratingN > 0 ? Number((v.ratingSum / v.ratingN).toFixed(2)) : null,
    }));
    out.sort((a, b) => b.goals - a.goals || b.apps - a.apps);
    return out;
  }, [data?.byCompetition, compSeasonFilter]);
  const competitionTableNode = (data?.byCompetition ?? []).length > 0 ? (
    <section>
      <Label
        right={compSeasonOptions.length > 1 ? (
          <select
            value={compSeasonFilter === 'all' ? 'all' : String(compSeasonFilter)}
            onChange={(e) => {
              const v = e.target.value;
              setCompSeasonFilter(v === 'all' ? 'all' : Number(v));
            }}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--line-soft)',
              borderRadius: 6,
              padding: '3px 22px 3px 8px',
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--ink-2)',
              cursor: 'pointer',
              appearance: 'none',
              backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path d='M1 1l4 4 4-4' fill='none' stroke='%236b7993' stroke-width='1.5'/></svg>\")",
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 6px center',
            }}
          >
            <option value="all">All seasons</option>
            {compSeasonOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        ) : undefined}
      >
        By competition
      </Label>
      {crossSaveMode && (
        <p style={{ fontSize: 10, color: 'var(--ink-4)', fontWeight: 700, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.1em' }}>
          Aggregated across every save
        </p>
      )}
      {competitionRows.length === 0 ? (
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
            No matches in this season yet.
          </p>
        </KpiTile>
      ) : (
        <CompetitionTable rows={competitionRows} onSelectCompetition={openCompetition ?? undefined} />
      )}
    </section>
  ) : null;

  /* By save — cross-save aggregate, shown only when the profile is
     scoped across the whole account (Player Universe). Each row taps
     into that save's own PlayerProfileSheet for the drill-down. */
  const bySaveNode = data?.bySave && data.bySave.length > 0 ? (
    <section>
      <Label right={<span className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 700 }}>{data.bySave.length} {data.bySave.length === 1 ? 'save' : 'saves'}</span>}>
        By save
      </Label>
      <Card pad={0}>
        {data.bySave.map((s, i) => {
          const tap = onOpenInSave ? () => onOpenInSave(s.save_id) : undefined;
          const Tag: any = tap ? 'button' : 'div';
          return (
            <Tag
              key={s.save_id}
              type={tap ? 'button' : undefined}
              onClick={tap}
              className={'flex items-center w-full ' + (tap ? 'fmx-press cursor-pointer' : '')}
              style={{
                gap: 11, padding: '11px 14px',
                borderTop: i ? '1px solid var(--line-soft)' : 'none',
                background: 'none', border: 'none',
                color: 'inherit', textAlign: 'left',
                font: 'inherit', minWidth: 0,
              }}
            >
              <div className="flex-1 min-w-0">
                {/* Team is the primary identifier (that's what people
                    remember the save by), save name is the disambiguator
                    below. If both are the same string we collapse to one
                    line so it doesn't read as "Maccabi Haifa · Maccabi
                    Haifa". */}
                <div className="truncate" style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink)' }}>
                  {s.team_name ?? s.save_name}
                </div>
                {s.team_name && s.save_name && s.team_name !== s.save_name && (
                  <div className="truncate" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
                    Save · {s.save_name}
                  </div>
                )}
                <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 600, marginTop: 2 }}>
                  {s.seasons} season{s.seasons === 1 ? '' : 's'} · {s.matches} app{s.matches === 1 ? '' : 's'}
                </div>
              </div>
              <div className="fmx-num text-right" style={{ fontSize: 12, fontWeight: 800 }}>
                <span style={{ color: PC.gold }}>{s.goals}<span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>G</span></span>
                {' '}
                <span style={{ color: PC.acc }}>{s.assists}<span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>A</span></span>
                {s.avg_rating != null && (
                  <span className="fmx-exp" style={{ marginLeft: 10, color: ratingCol(s.avg_rating) }}>{s.avg_rating.toFixed(2)}</span>
                )}
              </div>
            </Tag>
          );
        })}
      </Card>
    </section>
  ) : null;

  /* Home vs Away — apps, goals, assists, W-D-L, rating per side. */
  const homeAwayNode = data?.homeAway && (data.homeAway.home.apps + data.homeAway.away.apps > 0) ? (
    <section>
      <Label>Home vs Away</Label>
      <div className="grid grid-cols-2 gap-2">
        <HomeAwayTile label="HOME" side={data.homeAway.home} tone="pos" />
        <HomeAwayTile label="AWAY" side={data.homeAway.away} tone="acc" />
      </div>
    </section>
  ) : null;

  /* Goal minutes histogram — six 15-minute buckets, 90+ folded in. */
  const goalMinutesNode = data?.goalMinutes && data.goalMinutes.total > 0 ? (
    <section>
      <Label right={<span className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 700 }}>{data.goalMinutes.total} goals</span>}>
        When he scores
      </Label>
      <Card><GoalMinutesBars buckets={data.goalMinutes.buckets} /></Card>
    </section>
  ) : null;

  /* Penalties + Discipline — two compact KPI tiles side by side. */
  const penDiscNode = ((data?.penalties && (data.penalties.scored + data.penalties.open_play) > 0)
      || (data?.discipline && (data.discipline.yellow + data.discipline.red) > 0)) ? (
    <section>
      <Label>Details</Label>
      <div className="grid grid-cols-2 gap-2">
        {data?.penalties && data.penalties.scored > 0 ? (
          <KpiPair
            label="Penalties"
            primary={String(data.penalties.scored)}
            primaryLabel={data.penalties.scored === 1 ? 'converted' : 'converted'}
            secondary={`${data.penalties.open_play} from open play`}
            tone="gold"
          />
        ) : <EmptyPair label="Penalties" hint="No penalty goals yet" />}
        {data?.discipline && (data.discipline.yellow + data.discipline.red) > 0 ? (
          <KpiPair
            label="Discipline"
            primary={
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'baseline' }}>
                {data.discipline.yellow > 0 && (
                  <span style={{ color: 'var(--gold, #fbbf24)' }}>{data.discipline.yellow}<span style={{ fontSize: '.55em', marginLeft: 3 }}>Y</span></span>
                )}
                {data.discipline.red > 0 && (
                  <span style={{ color: 'var(--neg)' }}>{data.discipline.red}<span style={{ fontSize: '.55em', marginLeft: 3 }}>R</span></span>
                )}
              </span>
            }
            primaryLabel=""
            secondary={`${data.discipline.yellow_per_match.toFixed(2)} yellows / match`}
            tone="gold"
          />
        ) : <EmptyPair label="Discipline" hint="Clean sheet on the cards" />}
      </div>
    </section>
  ) : null;

  /* Favourite opponents — top 5 by G+A. */
  const favOppNode = data?.favouriteOpponents && data.favouriteOpponents.length > 0 ? (
    <section>
      <Label>Favourite opponents</Label>
      <Card pad={0}>
        {data.favouriteOpponents.map((o, i) => (
          <div key={o.opponent} className="flex items-center" style={{ gap: 11, padding: '11px 14px', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
            <span className="grid place-items-center shrink-0" style={{ width: 22, height: 22, borderRadius: 8, fontSize: 11, fontWeight: 800, background: 'var(--surface-3)', color: 'var(--ink-3)' }}>
              {i + 1}
            </span>
            <div className="flex-1 min-w-0">
              <div className="truncate" style={{ fontWeight: 700, fontSize: 13 }}>{o.opponent}</div>
              <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 600 }}>
                {o.apps} app{o.apps === 1 ? '' : 's'}
              </div>
            </div>
            <div className="fmx-num text-right" style={{ fontSize: 12, fontWeight: 800, color: 'var(--ink)' }}>
              {o.goals > 0 && <span style={{ color: PC.gold }}>{o.goals}G </span>}
              {o.assists > 0 && <span style={{ color: PC.acc }}>{o.assists}A</span>}
            </div>
          </div>
        ))}
      </Card>
    </section>
  ) : null;

  /* Biggest single-match hauls — 2+ goals in a match. */
  const haulsNode = data?.goalHauls && data.goalHauls.length > 0 ? (
    <section>
      <Label>Biggest hauls</Label>
      <MatchRowList rows={data.goalHauls} onOpenMatch={onOpenMatch} statKind="haul" />
    </section>
  ) : null;

  /* Longest scoring streak. */
  const streakNode = data?.scoringStreak && data.scoringStreak.length >= 2 ? (
    <section>
      <Label>Longest scoring streak</Label>
      <Card>
        <div className="flex items-baseline" style={{ gap: 10 }}>
          <span className="fmx-exp fmx-num" style={{ fontSize: 30, fontWeight: 800, color: PC.gold, lineHeight: 1 }}>
            {data.scoringStreak.length}
          </span>
          <span style={{ fontSize: 12, color: 'var(--ink-3)', fontWeight: 700 }}>
            match{data.scoringStreak.length === 1 ? '' : 'es'} in a row
          </span>
        </div>
        {data.scoringStreak.from && data.scoringStreak.to && (
          <div className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 600, marginTop: 6 }}>
            {data.scoringStreak.from.opponent}
            {data.scoringStreak.from.match_id !== data.scoringStreak.to.match_id && (
              <> → {data.scoringStreak.to.opponent}</>
            )}
            <span style={{ color: 'var(--ink-4)' }}> · {data.scoringStreak.from.season_name}</span>
          </div>
        )}
      </Card>
    </section>
  ) : null;

  /* Best- and worst-rated matches. */
  const bestMatchesNode = data?.bestMatches && data.bestMatches.length > 0 ? (
    <section>
      <Label>Best matches</Label>
      <MatchRowList rows={data.bestMatches} onOpenMatch={onOpenMatch} statKind="rating" />
    </section>
  ) : null;
  const worstMatchesNode = data?.worstMatches && data.worstMatches.length > 0 ? (
    <section>
      <Label>Worst matches</Label>
      <MatchRowList rows={data.worstMatches} onOpenMatch={onOpenMatch} statKind="rating" />
    </section>
  ) : null;

  /* Transfers */
  const transfersNode = data?.transfers && data.transfers.length > 0 ? (
        <section>
          <Label>Transfers</Label>
          <ProfileTransfers transfers={data.transfers} />
        </section>
  ) : null;

  return (
    <div className="p-4">
      {/* Mobile — single column in reading order. */}
      <div className="md:hidden space-y-4">
        {missingDataBannerNode}
        {chipsNode}
        {heroNode}
        {acrossSavesNode}
        {statGridNode}
        {realWorldNode}
        {formNode}
        {last10Node}
        {donutNode}
        {monthsNode}
        {recentNode}
        {bestSeasonNode}
        {debutNode}
        {clutchNode}
        {minutesNode}
        {fmStatsNode}
        {partnershipsNode}
        {milestonesNode}
        {bySaveNode}
        {homeAwayNode}
        {goalMinutesNode}
        {penDiscNode}
        {favOppNode}
        {haulsNode}
        {streakNode}
        {bestMatchesNode}
        {worstMatchesNode}
        {seasonTableNode}
        {competitionTableNode}
        {transfersNode}
      </div>

      {/* Desktop — sticky identity rail (left) + performance dashboard (right). */}
      <div className="hidden md:grid md:grid-cols-[340px_minmax(0,1fr)] md:gap-5 md:items-start">
        <div className="space-y-4 md:sticky md:top-2">
          {missingDataBannerNode}
          {chipsNode}
          {heroNode}
          {acrossSavesNode}
          {realWorldNode}
          {bestSeasonNode}
          {debutNode}
          {clutchNode}
          {minutesNode}
          {partnershipsNode}
          {transfersNode}
          {milestonesNode}
        </div>
        {legacy ? (
        <div className="space-y-4 min-w-0">
          {statGridNode}
          {formNode}
          {last10Node}
          {donutNode}
          {monthsNode}
          {recentNode}
          {fmStatsNode}
          {bySaveNode}
          {homeAwayNode}
          {goalMinutesNode}
          {penDiscNode}
          {favOppNode}
          {haulsNode}
          {streakNode}
          {bestMatchesNode}
          {worstMatchesNode}
          {seasonTableNode}
          {competitionTableNode}
        </div>
        ) : (
        /* Broadcast — the related panels sit side by side in pairs. */
        <div className="space-y-4 min-w-0">
          {statGridNode}
          {formNode}
          {last10Node}
          <PairRow a={donutNode} b={monthsNode} />
          {recentNode}
          {fmStatsNode}
          {bySaveNode}
          {homeAwayNode}
          {goalMinutesNode}
          {penDiscNode}
          <PairRow a={favOppNode} b={haulsNode} />
          {streakNode}
          <PairRow a={bestMatchesNode} b={worstMatchesNode} />
          {seasonTableNode}
          {competitionTableNode}
        </div>
        )}
      </div>
    </div>
  );
}

/** Two panels side by side; a lone panel takes the full width. */
function PairRow({ a, b }: { a: React.ReactNode; b: React.ReactNode }) {
  if (!a && !b) return null;
  if (!a || !b) return <>{a ?? b}</>;
  return <div className="grid grid-cols-2 gap-4 items-start">{a}{b}</div>;
}

function Label({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2.5">
      <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>
        {children}
      </span>
      {right}
    </div>
  );
}

function Chip({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={
        'inline-flex items-center text-[10px] font-semibold px-2 py-1 rounded-md border ' +
        className
      }
    >
      {children}
    </span>
  );
}

function CareerTile({
  label,
  value,
  tone = 'default',
  valueColor,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  /** Explicit value colour — overrides `tone` (e.g. rating green/grey/red). */
  valueColor?: string;
}) {
  return (
    <div
      className="rounded-2xl border text-center"
      style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 10, fontFamily: 'var(--font-sans)' }}
    >
      <p className="text-[9px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--ink-3)' }}>{label}</p>
      <p className="fmx-exp fmx-num mt-1" style={{ fontSize: 20, fontWeight: 800, color: valueColor ?? (tone === 'team' ? 'var(--accent-strong, var(--accent))' : 'var(--ink)') }}>
        {typeof value === 'number' ? <CountUp value={value} dur={800} /> : value}
      </p>
    </div>
  );
}

/* ─── Panel helpers for the extra profile sections ───────────────────── */

function HomeAwayTile({ label, side, tone }: {
  label: 'HOME' | 'AWAY';
  side: HomeAwaySide;
  tone: 'pos' | 'acc';
}) {
  const primary = tone === 'pos' ? PC.pos : PC.acc;
  return (
    <div
      className="rounded-2xl border"
      style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '12px 12px 10px' }}
    >
      <div className="flex items-baseline justify-between">
        <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.14em', color: 'var(--ink-3)' }}>{label}</span>
        <span className="fmx-num" style={{ fontSize: 10, fontWeight: 700, color: 'var(--ink-4)' }}>
          {side.apps} app{side.apps === 1 ? '' : 's'}
        </span>
      </div>
      <div className="flex items-baseline" style={{ gap: 8, marginTop: 8 }}>
        <span className="fmx-exp fmx-num" style={{ fontSize: 22, fontWeight: 800, color: PC.gold, lineHeight: 1 }}>
          {side.goals}
        </span>
        <span style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700 }}>G</span>
        <span className="fmx-exp fmx-num" style={{ fontSize: 22, fontWeight: 800, color: primary, lineHeight: 1, marginLeft: 4 }}>
          {side.assists}
        </span>
        <span style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700 }}>A</span>
      </div>
      <div className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, marginTop: 6 }}>
        {side.wins}W · {side.draws}D · {side.losses}L
        {side.avg_rating != null && (
          <span style={{ color: ratingCol(side.avg_rating), marginLeft: 8 }}>
            {side.avg_rating.toFixed(2)} rtg
          </span>
        )}
      </div>
    </div>
  );
}

function GoalMinutesBars({ buckets }: { buckets: number[] }) {
  const max = Math.max(1, ...buckets);
  const labels = ['0-15', '15-30', '30-45', '45-60', '60-75', '75+'];
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(6, 1fr)', gap: 8, alignItems: 'end', minHeight: 96 }}>
      {buckets.map((v, i) => {
        const h = (v / max) * 68 + 4; // 4-72px range
        return (
          <div key={i} className="flex flex-col items-center" style={{ gap: 5 }}>
            <span className="fmx-num" style={{ fontSize: 10, fontWeight: 800, color: v > 0 ? PC.gold : 'var(--ink-4)' }}>
              {v}
            </span>
            <div
              style={{
                width: '100%',
                height: h,
                borderRadius: 4,
                background: v > 0
                  ? `linear-gradient(180deg, ${PC.gold}, color-mix(in srgb, ${PC.gold} 55%, transparent))`
                  : 'var(--surface-3)',
              }}
            />
            <span style={{ fontSize: 8.5, color: 'var(--ink-4)', fontWeight: 700 }}>{labels[i]}</span>
          </div>
        );
      })}
    </div>
  );
}

function KpiPair({ label, primary, primaryLabel, secondary, tone }: {
  label: string;
  primary: React.ReactNode;
  primaryLabel: string;
  secondary: string;
  tone: 'gold' | 'acc';
}) {
  const primaryColor = tone === 'gold' ? PC.gold : PC.acc;
  return (
    <Card>
      <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.14em', color: 'var(--ink-3)' }}>{label}</div>
      <div className="flex items-baseline" style={{ gap: 6, marginTop: 6 }}>
        <span className="fmx-exp fmx-num" style={{ fontSize: 22, fontWeight: 800, color: primaryColor, lineHeight: 1 }}>
          {primary}
        </span>
        {primaryLabel && (
          <span style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700 }}>{primaryLabel}</span>
        )}
      </div>
      {secondary && (
        <div className="fmx-num" style={{ fontSize: 10, color: 'var(--ink-4)', fontWeight: 700, marginTop: 6 }}>
          {secondary}
        </div>
      )}
    </Card>
  );
}

function EmptyPair({ label, hint }: { label: string; hint: string }) {
  return (
    <Card>
      <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.14em', color: 'var(--ink-3)' }}>{label}</div>
      <p style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 600, marginTop: 8 }}>{hint}</p>
    </Card>
  );
}

function MatchRowList({
  rows,
  onOpenMatch,
  statKind,
}: {
  rows: MatchRowLite[];
  /** Cross-save callers get the match's save_id so they can hop to the
   *  right save before opening the sheet. */
  onOpenMatch?: (matchId: number, saveId?: number | null) => void;
  /** "haul" — highlight the goal count on the right. "rating" — highlight the rating. */
  statKind: 'haul' | 'rating';
}) {
  return (
    <Card pad={0}>
      {rows.map((r, i) => {
        const openMatch = onOpenMatch ? () => onOpenMatch(r.match_id, r.save_id ?? null) : undefined;
        const clickable = !!openMatch;
        const gf = r.goals_for;
        const ga = r.goals_against;
        const outcome = (gf != null && ga != null)
          ? (gf > ga ? 'W' : gf < ga ? 'L' : 'D')
          : null;
        const resBg = outcome === 'W' ? 'var(--pos-soft)' : outcome === 'L' ? 'var(--neg-soft)' : 'var(--surface-3)';
        const resCol = outcome === 'W' ? 'var(--pos)' : outcome === 'L' ? 'var(--neg)' : 'var(--ink-2)';
        return (
          <div
            key={r.match_id}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={openMatch}
            onKeyDown={openMatch ? (e) => { if (e.key === 'Enter') openMatch(); } : undefined}
            className={'flex items-center ' + (clickable ? 'fmx-press cursor-pointer touch-manipulation' : '')}
            style={{ gap: 11, padding: '11px 14px', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}
          >
            {outcome && (
              <span className="grid place-items-center shrink-0" style={{ width: 26, height: 26, borderRadius: 8, fontSize: 11, fontWeight: 800, background: resBg, color: resCol }}>
                {outcome}
              </span>
            )}
            <div className="flex-1 min-w-0">
              <div className="truncate" style={{ fontWeight: 700, fontSize: 13 }}>
                {r.venue === 'home' ? <span style={{ color: 'var(--ink-4)', fontWeight: 700, fontSize: 10.5 }}>H </span> : r.venue === 'away' ? <span style={{ color: 'var(--ink-4)', fontWeight: 700, fontSize: 10.5 }}>A </span> : null}
                {r.opponent}
              </div>
              <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 600 }}>
                {r.competition}
                {r.season_name && <span style={{ color: 'var(--ink-4)' }}> · {r.season_name}</span>}
                {gf != null && ga != null && <span> · {gf}-{ga}</span>}
                {r.save_name && <span style={{ color: 'var(--ink-4)' }}> · {r.save_name}</span>}
              </div>
            </div>
            {statKind === 'haul' ? (
              <span className="fmx-num" style={{ fontSize: 15, fontWeight: 800, color: PC.gold }}>
                {r.goals}<span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>G</span>
                {r.assists > 0 && (
                  <span style={{ color: PC.acc, marginLeft: 6 }}>
                    {r.assists}<span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>A</span>
                  </span>
                )}
              </span>
            ) : r.rating != null ? (
              <span
                className="fmx-exp fmx-num text-center"
                style={{ minWidth: 42, padding: '4px 7px', borderRadius: 8, fontSize: 13, fontWeight: 800, background: `color-mix(in srgb, ${ratingCol(r.rating)} 15%, transparent)`, color: ratingCol(r.rating) }}
              >
                {r.rating.toFixed(1)}
              </span>
            ) : null}
          </div>
        );
      })}
    </Card>
  );
}

