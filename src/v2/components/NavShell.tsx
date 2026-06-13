import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   NavShell — the chrome that wraps every in-save screen.

   - Sticky top header with back-to-saves arrow + save title + season picker
   - Mobile: fixed bottom nav (5 tabs)
   - Desktop: 5 tabs rendered inline in the header, no bottom nav
   - The active screen content fills the area between header and nav.

   Tabs are state, not URLs — we don't want to drag in a router yet, and
   in-save navigation never needs deep links beyond "open this save".
   ────────────────────────────────────────────────────────────────────── */

export type NavTab = 'home' | 'matches' | 'squad' | 'stats' | 'records';

export const NAV_TABS: ReadonlyArray<{
  value: NavTab;
  label: string;
  emoji: string;
}> = [
  { value: 'home', label: 'Home', emoji: '🏠' },
  { value: 'matches', label: 'Matches', emoji: '📋' },
  { value: 'squad', label: 'Squad', emoji: '👥' },
  { value: 'stats', label: 'Stats', emoji: '📊' },
  { value: 'records', label: 'Records', emoji: '🏆' },
];

export type NavShellProps = {
  /** Save name displayed in the header (e.g. "Leicester City"). */
  saveTitle: string;
  /** Optional season name shown beneath the save name. */
  seasonName?: string | null;
  /** Optional dropdown elements rendered after the title (save/season pickers). */
  pickers?: React.ReactNode;
  active: NavTab;
  onTabChange: (next: NavTab) => void;
  onBackToHome: () => void;
  /** Opens the app-wide Settings sheet — owned by AppV2. */
  onOpenSettings?: () => void;
  /** Optional buttons rendered in the header just before the Settings cog
   *  (e.g. missing-data badge, match-count anomaly badge). */
  headerActions?: React.ReactNode;
  children: React.ReactNode;
};

export function NavShell({
  saveTitle,
  seasonName,
  pickers,
  active,
  onTabChange,
  onBackToHome,
  onOpenSettings,
  headerActions,
  children,
}: NavShellProps) {
  return (
    <div className="min-h-screen flex flex-col">
      {/* Top header — sticky so it's always reachable */}
      <header className="sticky top-0 z-30 bg-[#07070d]/95 backdrop-blur border-b border-[#1f2030]">
        {/* Title row: back arrow + save / season title + (desktop only) pickers.
            On mobile pickers move to a dedicated second row below, otherwise
            the h1 gets shrunk to zero width on narrow screens (360px). */}
        <div className="max-w-6xl mx-auto px-3 md:px-6 py-2 md:py-3 flex items-center gap-2 md:gap-3">
          <button
            type="button"
            onClick={onBackToHome}
            aria-label="Back to saves"
            className="shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-lg bg-[#0a0a15] border border-[#1f2030] text-gray-400 hover:text-white hover:border-[#2a2a3a] flex items-center justify-center"
          >
            ←
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm md:text-lg font-bold text-white truncate leading-tight">
              {saveTitle}
            </h1>
            {seasonName && (
              <p className="text-[10px] md:text-[11px] text-gray-500 truncate leading-tight">
                {seasonName}
              </p>
            )}
          </div>
          {pickers && (
            <div className="hidden md:flex items-center gap-2">{pickers}</div>
          )}
          {headerActions}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              title="Settings"
              className="shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-lg bg-[#0a0a15] border border-[#1f2030] text-gray-400 hover:text-white hover:border-[#2a2a3a] flex items-center justify-center text-base"
            >
              ⚙
            </button>
          )}
        </div>

        {/* Mobile pickers row — horizontally scrollable so two long select
            labels don't crush each other on a 360px viewport. */}
        {pickers && (
          <div className="md:hidden px-3 pb-2 -mx-0 overflow-x-auto">
            <div className="flex items-center gap-1.5 min-w-min">{pickers}</div>
          </div>
        )}

        {/* Desktop tabs — inline */}
        <nav className="hidden md:block border-t border-[#1f2030]">
          <div className="max-w-6xl mx-auto px-3 md:px-6 flex items-center gap-1">
            {NAV_TABS.map((t) => (
              <NavButton
                key={t.value}
                tab={t}
                active={t.value === active}
                onClick={() => onTabChange(t.value)}
                variant="top"
              />
            ))}
          </div>
        </nav>
      </header>

      <main className="flex-1 pb-24 md:pb-8">{children}</main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#07070d]/95 backdrop-blur border-t border-[#1f2030] pb-[env(safe-area-inset-bottom,0px)]">
        <div className="grid grid-cols-5">
          {NAV_TABS.map((t) => (
            <NavButton
              key={t.value}
              tab={t}
              active={t.value === active}
              onClick={() => onTabChange(t.value)}
              variant="bottom"
            />
          ))}
        </div>
      </nav>
    </div>
  );
}

function NavButton({
  tab,
  active,
  onClick,
  variant,
}: {
  tab: { value: NavTab; label: string; emoji: string };
  active: boolean;
  onClick: () => void;
  variant: 'top' | 'bottom';
  // The project ships without @types/react, so React's reserved `key`
  // doesn't get stripped from the implicit prop type. Declaring it keeps
  // call sites with `<NavButton key=...>` type-clean.
  key?: React.Key;
}) {
  if (variant === 'top') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'px-3 py-3 text-sm font-medium border-b-2 -mb-px transition-colors',
          active
            ? 'team-text border-[color:var(--team)]'
            : 'text-gray-400 border-transparent hover:text-white'
        )}
      >
        {tab.label}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center gap-0.5 py-2.5',
        active ? 'team-text' : 'text-gray-500'
      )}
    >
      <span className="text-base leading-none">{tab.emoji}</span>
      <span className="text-[10px] font-medium">{tab.label}</span>
    </button>
  );
}
