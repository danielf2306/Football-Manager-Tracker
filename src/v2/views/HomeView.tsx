import * as React from 'react';
import type { Save } from '../types/api';
import { useFetch } from '../hooks/useFetch';
import { useHomeMode } from '../hooks/useHomeMode';
import { HomeHero } from './HomeHero';
import { CareerSummaryView } from './CareerSummaryView';
import { Dashboard, type DashboardProps } from './Dashboard';
import { FabStack } from './MatchesList';
import { RivalsHomeSection } from '../components/RivalsHomeSection';
import { UpcomingFixturesSection } from '../components/UpcomingFixturesSection';
import { usePreferences } from '../hooks/PreferencesProvider';

/* ──────────────────────────────────────────────────────────────────────────
   HomeView — the Home tab shell. Wraps the existing Dashboard with a
   compact club hero + Season/All-Stats toggle, and swaps the body to
   CareerSummaryView when the user picks the all-stats mode.

   The mode persists per-save in useHomeMode. Career stats
   (/api/saves/:id/stats) are fetched here so both the hero sub-line and
   the All-Stats body share a single request.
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

export type HomeViewProps = DashboardProps & {
  /** Always required from SaveScope — the home view is only mounted when
   *  a save is active. Restated as required (Dashboard treats it as
   *  optional) so we can render the hero unconditionally. */
  activeSave: Save;
  /** Career Summary search hands a player name up to SaveScope so the
   *  shared PlayerProfileSheet can hydrate the rest. */
  onSelectPlayerByName?: (name: string) => void;
  /** Tap on a Season card / League PPM row jumps the user straight to
   *  that season's Dashboard. We flip the mode to Season locally so the
   *  body swaps too. */
  onJumpToSeason?: (seasonId: number) => void;
  /** Tap on a "By competition" row goes to the Matches tab. */
  onGoToMatchesTab?: () => void;
  /** Opens the screenshot-upload sheet from the Home FAB. */
  onUpload?: () => void;
  /** Opens the manual add-match sheet from the Home FAB. */
  onAddManually?: () => void;
  /** Opens the manager profile sheet — used by the Rivals card so a
   *  manager-only rival is tappable too. */
  onSelectManager?: (name: string) => void;
  /** Opens the Settings sheet — used by the Rivals card's "Manage" +
   *  empty-state CTA so the user can jump straight to the list editor.
   *  The optional focus target scrolls Settings to that section. */
  onOpenSettings?: (focus?: string) => void;
  /** Opens the deep RivalStatsSheet for one rival. */
  onOpenRivalStats?: (rivalId: number) => void;
  /** Opens the Season Review page for the active season. */
  onOpenSeasonReview?: () => void;
  /** The active season is marked ended — the review gets a banner. */
  seasonEnded?: boolean;
};

export function HomeView(props: HomeViewProps) {
  const {
    activeSave,
    stats,
    activeSeasonName,
    onSelectPlayerByName,
    onJumpToSeason,
    onSelectTeam,
    onGoToMatchesTab,
    onUpload,
    onAddManually,
    onSelectManager,
    onOpenSettings,
    onOpenRivalStats,
    onOpenSeasonReview,
    seasonEnded,
  } = props;
  const [mode, setMode] = useHomeMode(activeSave.id);
  const { legacy } = usePreferences();

  // Jumping to a season from the Career Summary should land the user on
  // that season's Dashboard, not on All Stats.
  const handleJump = React.useCallback(
    (seasonId: number) => {
      onJumpToSeason?.(seasonId);
      setMode('season');
    },
    [onJumpToSeason, setMode],
  );
  // Same pattern for the competition row → matches tab.
  const handleGoToMatches = React.useCallback(() => {
    onGoToMatchesTab?.();
  }, [onGoToMatchesTab]);

  const { data: career, loading } = useFetch<CareerStats>(
    `/api/saves/${activeSave.id}/stats`,
    { persistKey: `career-stats:${activeSave.id}` },
  );

  const seasonSub = buildSeasonSub({
    seasonName: activeSeasonName,
    matchesPlayed: stats?.teamStats?.matches_played,
  });
  const allStatsSub = buildAllStatsSub(career);

  return (
    <div className="max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
      <HomeHero
        clubName={activeSave.team_name ?? activeSave.name}
        initials={clubInitials(activeSave.team_name ?? activeSave.name)}
        seasonSub={seasonSub}
        allStatsSub={allStatsSub}
        mode={mode}
        onModeChange={setMode}
        onOpenSeasonReview={onOpenSeasonReview}
      />

      {mode === 'season' && seasonEnded && onOpenSeasonReview && (
        <button
          type="button"
          onClick={onOpenSeasonReview}
          className="w-full mb-4 flex items-center gap-3 text-left rounded-xl"
          style={{
            padding: '12px 14px',
            background: 'var(--accent-soft)',
            border: '1px solid var(--accent)',
            color: 'var(--ink)',
          }}
        >
          <span aria-hidden style={{ fontSize: 24, lineHeight: 1 }}>🏁</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold">{activeSeasonName ?? 'The season'} is over</span>
            <span className="block text-[11.5px] font-medium" style={{ color: 'var(--ink-2)' }}>
              See the season review — match of the season, upsets, streaks, awards and more.
            </span>
          </span>
          <span aria-hidden style={{ color: 'var(--ink-3)', fontWeight: 800 }}>›</span>
        </button>
      )}

      {mode === 'season' && !seasonEnded && legacy && (
        <UpcomingFixturesSection seasonId={props.activeSeasonId} onSelectTeam={onSelectTeam} onSelectFixture={props.onOpenPreMatch} />
      )}

      {mode === 'season' ? (
        <Dashboard {...props} chromeless fixturesSeasonId={!seasonEnded ? props.activeSeasonId ?? null : null} />
      ) : (
        <CareerSummaryView
          saveId={activeSave.id}
          teamName={activeSave.team_name}
          career={career}
          loading={loading}
          onSelectPlayer={onSelectPlayerByName}
          onSelectSeason={handleJump}
          onSelectTeam={onSelectTeam}
          onGoToMatches={handleGoToMatches}
          onSelectMatch={props.onSelectMatch}
        />
      )}

      <RivalsHomeSection
        saveId={activeSave.id}
        clubName={activeSave.team_name ?? null}
        onSelectTeam={onSelectTeam}
        onSelectManager={onSelectManager}
        onOpenSettings={onOpenSettings ? () => onOpenSettings('rivals') : undefined}
        onOpenRivalStats={onOpenRivalStats}
      />

      <FabStack onUpload={onUpload} onAddManually={onAddManually} />
    </div>
  );
}

function buildSeasonSub(args: {
  seasonName: string | null | undefined;
  matchesPlayed: number | undefined;
}): string | null {
  const bits: string[] = [];
  if (args.seasonName) bits.push(args.seasonName);
  if (args.matchesPlayed != null && args.matchesPlayed > 0) {
    bits.push(`${args.matchesPlayed} matches`);
  }
  return bits.length > 0 ? bits.join(' · ') : null;
}

function buildAllStatsSub(career: CareerStats | null): string | null {
  if (!career || !career.total_matches) return null;
  const seasons = career.season_count ?? 0;
  const trophies = career.trophies ?? 0;
  const winRate =
    career.total_matches > 0
      ? ((career.wins ?? 0) / career.total_matches) * 100
      : 0;
  return [
    `${seasons} ${seasons === 1 ? 'season' : 'seasons'}`,
    `${trophies} ${trophies === 1 ? 'title' : 'titles'}`,
    `${winRate.toFixed(1)}% win rate`,
  ].join(' · ');
}

function clubInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 4)
    .toUpperCase();
}
