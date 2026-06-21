import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   NavShell — the chrome that wraps every in-save screen.

   - Mobile: sticky top header (back + title + settings) and a fixed bottom nav.
   - Desktop: a 236px left sidebar (club head → nav → Switch save / Settings),
     with the content beside it and no bottom nav — matching the design handoff.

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

function clubInitials(name: string): string {
  return name.trim().split(/\s+/).map((w) => w[0]).slice(0, 3).join('').toUpperCase();
}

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
  // backdrop (themed base + ambient blobs + pitch lines + rolling ball) shows
  // through. Content sits on opaque cards; chrome (z-30) and its translucent
  // surfaces stay above the backdrop.
  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ color: 'var(--ink)', fontFamily: 'var(--font-sans)' }}>
      {/* ─── Desktop sidebar ─────────────────────────────────────────── */}
      <aside
        className="hidden md:flex md:flex-col md:w-[236px] md:shrink-0 md:gap-1 md:p-4 md:sticky md:top-0 md:h-screen md:overflow-y-auto"
        style={{ borderRight: '1px solid var(--line-soft)', background: 'color-mix(in srgb, var(--surface) 55%, transparent)' }}
      >
        <div className="flex items-center gap-3 px-2 pt-1 pb-5">
          <div className="shrink-0 w-9 h-9 rounded-xl grid place-items-center text-[12px] font-extrabold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            {clubInitials(saveTitle)}
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-bold truncate leading-tight" style={{ color: 'var(--ink)' }}>{saveTitle}</div>
            {seasonName && (
              <div className="text-[11px] font-medium truncate leading-tight" style={{ color: 'var(--ink-3)' }}>{seasonName}</div>
            )}
          </div>
        </div>

        {NAV_TABS.map((t) => (
          <SideNavItem key={t.value} icon={t.emoji} label={t.label} active={t.value === active} onClick={() => onTabChange(t.value)} />
        ))}

        <div className="flex-1" />

        <SideNavItem icon="🔁" label="Switch save" onClick={onBackToHome} />
        {onOpenSettings && <SideNavItem icon="⚙" label="Settings" onClick={onOpenSettings} />}
      </aside>

      {/* ─── Main column ─────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top header — sticky. Mobile shows the back arrow + cog; desktop keeps
            the title + pickers (nav lives in the sidebar). */}
        <header
          className="sticky top-0 z-30 backdrop-blur"
          style={{ background: 'color-mix(in srgb, var(--bg) 84%, transparent)', borderBottom: '1px solid var(--line-soft)' }}
        >
          <div className="max-w-6xl mx-auto px-3 md:px-8 py-2 md:py-4 flex items-center gap-2 md:gap-3">
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="Back to saves"
              className="md:hidden fmx-press shrink-0 w-8 h-8 rounded-[11px] grid place-items-center"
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
        </header>

        <main className="flex-1 pb-24 md:pb-8">{children}</main>
      </div>

      {/* ─── Mobile bottom nav ───────────────────────────────────────── */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 backdrop-blur pb-[env(safe-area-inset-bottom,0px)]"
        style={{ background: 'color-mix(in srgb, var(--surface) 90%, transparent)', borderTop: '1px solid var(--line)' }}
      >
        <div className="grid grid-cols-5">
          {NAV_TABS.map((t) => (
            <BottomNavButton key={t.value} tab={t} active={t.value === active} onClick={() => onTabChange(t.value)} />
          ))}
        </div>
      </nav>
    </div>
  );
}

/* Desktop sidebar item — icon + label, accent-soft when active. */
function SideNavItem({
  icon,
  label,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  active?: boolean;
  onClick?: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'fmx-press flex items-center gap-3 w-full text-left px-3 py-2.5 rounded-xl text-[14.5px] font-semibold transition-colors ' +
        (active ? '' : 'hover:bg-[color:var(--surface-2)]')
      }
      style={active ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--ink-2)' }}
    >
      <span className="w-5 text-center text-base leading-none">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

/* Mobile bottom-bar tab. */
function BottomNavButton({
  tab,
  active,
  onClick,
}: {
  tab: { value: NavTab; label: string; emoji: string };
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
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
