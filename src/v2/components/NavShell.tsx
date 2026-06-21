import * as React from 'react';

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
  // Transparent shell — no opaque background of its own, so the root .fmx-app
  // backdrop (themed base colour + ambient blobs + pitch lines + rolling ball)
  // shows through the gutters on every in-save tab, exactly like the
  // transparent SavesHome screen. Content sits on opaque cards, so readability
  // is unaffected; the sticky header / bottom nav (z-30) and their own
  // translucent surfaces stay above the backdrop.
  return (
    <div className="min-h-screen flex flex-col" style={{ color: 'var(--ink)', fontFamily: 'var(--font-sans)' }}>
      {/* Top header — sticky so it's always reachable */}
      <header
        className="sticky top-0 z-30 backdrop-blur"
        style={{ background: 'color-mix(in srgb, var(--bg) 84%, transparent)', borderBottom: '1px solid var(--line-soft)' }}
      >
        <div className="max-w-6xl mx-auto px-3 md:px-6 py-2 md:py-3 flex items-center gap-2 md:gap-3">
          <button
            type="button"
            onClick={onBackToHome}
            aria-label="Back to saves"
            className="fmx-press shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-[11px] grid place-items-center"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
          >
            ←
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] md:text-lg font-bold truncate leading-tight" style={{ color: 'var(--ink)' }}>
              {saveTitle}
            </h1>
            {seasonName && (
              <p className="text-[10.5px] md:text-[11.5px] font-medium truncate leading-tight" style={{ color: 'var(--ink-3)' }}>
                {seasonName}
              </p>
            )}
          </div>
          {pickers && <div className="hidden md:flex items-center gap-2">{pickers}</div>}
          {headerActions}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              title="Settings"
              className="fmx-press shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-[11px] grid place-items-center text-base"
              style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
            >
              ⚙
            </button>
          )}
        </div>

        {pickers && (
          <div className="md:hidden px-3 pb-2 overflow-x-auto">
            <div className="flex items-center gap-1.5 min-w-min">{pickers}</div>
          </div>
        )}

        {/* Desktop tabs — inline */}
        <nav className="hidden md:block" style={{ borderTop: '1px solid var(--line-soft)' }}>
          <div className="max-w-6xl mx-auto px-3 md:px-6 flex items-center gap-1">
            {NAV_TABS.map((t) => (
              <NavButton key={t.value} tab={t} active={t.value === active} onClick={() => onTabChange(t.value)} variant="top" />
            ))}
          </div>
        </nav>
      </header>

      <main className="flex-1 pb-24 md:pb-8">{children}</main>

      {/* Mobile bottom nav */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 backdrop-blur pb-[env(safe-area-inset-bottom,0px)]"
        style={{ background: 'color-mix(in srgb, var(--surface) 90%, transparent)', borderTop: '1px solid var(--line)' }}
      >
        <div className="grid grid-cols-5">
          {NAV_TABS.map((t) => (
            <NavButton key={t.value} tab={t} active={t.value === active} onClick={() => onTabChange(t.value)} variant="bottom" />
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
  key?: React.Key;
}) {
  if (variant === 'top') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="px-3 py-3 text-sm font-semibold border-b-2 -mb-px transition-colors"
        style={active ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : { color: 'var(--ink-3)', borderColor: 'transparent' }}
      >
        {tab.label}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={'fmx-tab relative flex flex-col items-center gap-1 py-2.5 ' + (active ? 'is-active' : '')}
      style={{ color: active ? 'var(--accent)' : 'var(--ink-4)' }}
    >
      <span className="fmx-tab-ico text-base leading-none">{tab.emoji}</span>
      <span className="text-[10px] font-semibold">{tab.label}</span>
      <span className="fmx-tab-dot" style={{ position: 'absolute', bottom: 2, left: '50%', marginLeft: -2.5 }} />
    </button>
  );
}
