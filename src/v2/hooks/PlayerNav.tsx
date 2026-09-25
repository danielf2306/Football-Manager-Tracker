import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerNav — a lightweight context so deeply nested components can open
   any entity profile sheet (player, opposing team, stadium, manager)
   without threading a callback through every prop layer. SaveScope mounts
   the provider; anything below can call useOpenPlayer / useOpenTeam /
   useOpenStadium / useOpenManager to trigger the matching sheet.

   Every hook returns `null` when there's no provider in the tree so
   consumers can fall back to a plain (non-clickable) render outside of
   a save context.
   ────────────────────────────────────────────────────────────────────── */

export type OpenFn = (name: string) => void;
/** Opens a browse sheet that takes no subject. */
export type OpenListFn = () => void;

type NavCtx = {
  openPlayer: OpenFn | null;
  openTeam: OpenFn | null;
  openStadium: OpenFn | null;
  openStadiumList: OpenListFn | null;
  openManager: OpenFn | null;
  openCompetition: OpenFn | null;
};

const EMPTY: NavCtx = { openPlayer: null, openTeam: null, openStadium: null, openStadiumList: null, openManager: null, openCompetition: null };

const PlayerNavContext = React.createContext<NavCtx>(EMPTY);

export function PlayerNavProvider({
  openPlayer,
  openTeam,
  openStadium,
  openStadiumList,
  openManager,
  openCompetition,
  children,
}: {
  openPlayer?: OpenFn;
  openTeam?: OpenFn;
  openStadium?: OpenFn;
  openStadiumList?: OpenListFn;
  openManager?: OpenFn;
  openCompetition?: OpenFn;
  children: React.ReactNode;
}) {
  const value = React.useMemo<NavCtx>(
    () => ({
      openPlayer: openPlayer ?? null,
      openTeam: openTeam ?? null,
      openStadium: openStadium ?? null,
      openStadiumList: openStadiumList ?? null,
      openManager: openManager ?? null,
      openCompetition: openCompetition ?? null,
    }),
    [openPlayer, openTeam, openStadium, openStadiumList, openManager, openCompetition],
  );
  return <PlayerNavContext.Provider value={value}>{children}</PlayerNavContext.Provider>;
}

/** The current openPlayer handler, or null if we're not inside a save scope. */
export function useOpenPlayer(): OpenFn | null {
  return React.useContext(PlayerNavContext).openPlayer;
}

/** Open the opposing-team H2H sheet by team name. */
export function useOpenTeam(): OpenFn | null {
  return React.useContext(PlayerNavContext).openTeam;
}

/** Open the stadium detail sheet by stadium name. */
export function useOpenStadium(): OpenFn | null {
  return React.useContext(PlayerNavContext).openStadium;
}

/** Open the browsable list of every ground played at. */
export function useOpenStadiumList(): OpenListFn | null {
  return React.useContext(PlayerNavContext).openStadiumList;
}

/** Open the rival-manager profile sheet by manager name. */
export function useOpenManager(): OpenFn | null {
  return React.useContext(PlayerNavContext).openManager;
}

/** Open the full-page competition detail view by competition name. */
export function useOpenCompetition(): OpenFn | null {
  return React.useContext(PlayerNavContext).openCompetition;
}
