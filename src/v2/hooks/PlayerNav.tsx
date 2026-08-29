import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerNav — a lightweight context so deeply nested components can open
   the PlayerProfileSheet without threading a callback through every prop
   layer. SaveScope mounts the provider; anything below can call
   useOpenPlayer() to trigger the sheet by player name.

   Returns `null` when there's no provider in the tree, so consumers can
   fall back to a plain (non-clickable) render outside of a save context.
   ────────────────────────────────────────────────────────────────────── */

export type OpenPlayerFn = (name: string) => void;

const PlayerNavContext = React.createContext<OpenPlayerFn | null>(null);

export function PlayerNavProvider({
  openPlayer,
  children,
}: {
  openPlayer: OpenPlayerFn;
  children: React.ReactNode;
}) {
  return <PlayerNavContext.Provider value={openPlayer}>{children}</PlayerNavContext.Provider>;
}

/** The current openPlayer handler, or null if we're not inside a save scope. */
export function useOpenPlayer(): OpenPlayerFn | null {
  return React.useContext(PlayerNavContext);
}
