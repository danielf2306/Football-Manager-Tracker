import * as React from 'react';
import { ClubCrest } from './ClubCrest';
import { Home, ClipboardList, Users, BarChart3, Trophy, Repeat, Settings as SettingsIcon } from 'lucide-react';
import { usePreferences } from '../hooks/PreferencesProvider';

/** Broadcast line icons for the five tabs (legacy keeps the emoji). */
const TAB_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  home: Home, matches: ClipboardList, squad: Users, stats: BarChart3, records: Trophy,
};

/* ──────────────────────────────────────────────────────────────────────────
   NavShell — the chrome that wraps every in-save screen, in the "Broadcast
   ribbon" design (Toolbar B).

   - A gradient ribbon (team → team·gold) caps a glass header.
   - Mobile: sticky header = back · club lockup (crest + name + live/season) ·
     alerts + cog, with a scrolling picker row beneath; fixed bottom nav.
   - Desktop: a 236px left sidebar (ribbon edge → club head → nav → Switch save
     / Settings); the header shows a short ribbon, the screen title, then the
     pickers + alerts + cog.

   Same slots/handlers as before — the ribbon + crest lockup are presentation;
   `pickers`, `headerActions` and the cog keep their existing behaviour.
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
  /** Broadcast desktop only: extra tools in the title bar (plugin status,
   *  Add manually, Upload screenshots). Hidden on mobile, where the FABs stay. */
  desktopTools?: React.ReactNode;
  /** Optional: when set, the club crest + name lockup in the header and
   *  sidebar becomes a button that fires this — for opening the Edit
   *  crest sheet on the user's own club. */
  onEditClub?: () => void;
  children: React.ReactNode;
};

function clubInitials(name: string): string {
  return name.trim().split(/\s+/).map((w) => w[0]).slice(0, 3).join('').toUpperCase();
}

/* The gradient ribbon — horizontal (header) or vertical (sidebar edge). */
const RIBBON = 'linear-gradient(90deg, var(--team), color-mix(in srgb, var(--team) 40%, var(--gold)))';
const RIBBON_V = 'linear-gradient(180deg, var(--team), color-mix(in srgb, var(--team) 40%, var(--gold)))';
const CREST_BG = 'linear-gradient(150deg, var(--team), color-mix(in srgb, var(--team) 52%, #000))';

/* Club crest with a gold "medal" corner notch. `ring` is the colour the medal
   halo sits on (page bg in the header, surface in the sidebar). */
function Crest({ name, size, ring }: { name: string; size: number; ring: string }) {
  const r = Math.round(size * 0.26);
  return (
    <div
      className="relative grid place-items-center shrink-0 exp"
      style={{
        width: size,
        height: size,
        boxShadow: '0 8px 18px -8px var(--team)',
      }}
    >
      <ClubCrest name={name} size={size} radius={r} fontSize={Math.round(size * 0.34)} />
      <span
        aria-hidden
        className="absolute grid place-items-center"
        style={{
          right: -5,
          bottom: -5,
          width: Math.round(size * 0.42),
          height: Math.round(size * 0.42),
          borderRadius: Math.round(size * 0.14),
          fontSize: size * 0.21,
          color: 'var(--bg)',
          background: 'var(--gold)',
          boxShadow: `0 0 0 2px ${ring}`,
        }}
      >
        ★
      </span>
    </div>
  );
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
  desktopTools,
  onEditClub,
  children,
}: NavShellProps) {
  const { legacy } = usePreferences();
  const iconFor = (value: string, emoji: string, size = 18) => {
    const I = TAB_ICONS[value];
    return legacy || !I ? emoji : <I size={size} strokeWidth={2} />;
  };
  const screenTitle = NAV_TABS.find((t) => t.value === active)?.label ?? saveTitle;

  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ color: 'var(--ink)', fontFamily: 'var(--font-sans)' }}>
      {/* ─── Desktop sidebar ─────────────────────────────────────────── */}
      <aside
        className="hidden md:flex md:flex-col md:w-[236px] md:shrink-0 md:gap-1 md:p-4 md:sticky md:top-0 md:h-screen md:overflow-y-auto relative"
        style={{ borderRight: '1px solid var(--line-soft)', background: 'color-mix(in srgb, var(--surface) 55%, transparent)' }}
      >
        {/* Vertical ribbon at the sidebar's left edge. */}
        <span aria-hidden className="absolute left-0 top-0 bottom-0" style={{ width: 3, background: RIBBON_V }} />

        {onEditClub ? (
          <button
            type="button"
            onClick={onEditClub}
            className="flex items-center gap-3 px-2 pt-1 pb-5 w-full text-left rounded-lg hover:bg-[color:var(--surface-2)] transition-colors"
            aria-label="Edit crest"
            title="Edit crest"
          >
            <Crest name={saveTitle} size={36} ring="var(--surface)" />
            <div className="min-w-0">
              <div className="text-[14px] font-bold truncate leading-tight" style={{ color: 'var(--ink)' }}>{saveTitle}</div>
              {seasonName && (
                <div className="text-[11px] font-medium truncate leading-tight" style={{ color: 'var(--ink-3)' }}>{seasonName}</div>
              )}
            </div>
            <span aria-hidden className="text-[11px]" style={{ color: 'var(--ink-3)' }}>✎</span>
          </button>
        ) : (
          <div className="flex items-center gap-3 px-2 pt-1 pb-5">
            <Crest name={saveTitle} size={36} ring="var(--surface)" />
            <div className="min-w-0">
              <div className="text-[14px] font-bold truncate leading-tight" style={{ color: 'var(--ink)' }}>{saveTitle}</div>
              {seasonName && (
                <div className="text-[11px] font-medium truncate leading-tight" style={{ color: 'var(--ink-3)' }}>{seasonName}</div>
              )}
            </div>
          </div>
        )}

        {NAV_TABS.map((t) => (
          <SideNavItem key={t.value} icon={iconFor(t.value, t.emoji)} label={t.label} active={t.value === active} onClick={() => onTabChange(t.value)} />
        ))}

        <div className="flex-1" />

        <SideNavItem icon={legacy ? '🔁' : <Repeat size={18} strokeWidth={2} />} label="Switch save" onClick={onBackToHome} />
        {onOpenSettings && <SideNavItem icon={legacy ? '⚙' : <SettingsIcon size={18} strokeWidth={2} />} label="Settings" onClick={onOpenSettings} />}
      </aside>

      {/* ─── Main column ─────────────────────────────────────────────── */}
      {/* overflow-x-clip (not overflow-x-hidden) — hidden makes the div a
          scroll container implicitly, and stacked scroll containers eat
          vertical flicks. clip caps horizontal overflow without touching
          scrolling. */}
      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        <header
          className="sticky top-0 z-30 backdrop-blur"
          style={{
            background: 'linear-gradient(180deg, color-mix(in srgb, var(--bg) 86%, transparent), color-mix(in srgb, var(--bg) 72%, transparent))',
            borderBottom: '1px solid var(--line)',
          }}
        >
          {/* Gradient ribbon cap. */}
          <span aria-hidden className="block" style={{ height: 3, background: RIBBON }} />

          {/* Mobile bar — back · lockup · trail. */}
          <div className="md:hidden flex items-stretch">
            <button
              type="button"
              onClick={onBackToHome}
              aria-label="Back to saves"
              className="grid place-items-center shrink-0"
              style={{ width: 46, color: 'var(--ink-3)', fontSize: 16, borderRight: '1px solid var(--line-soft)' }}
            >
              ←
            </button>
            {onEditClub ? (
              <button
                type="button"
                onClick={onEditClub}
                className="flex items-center gap-3 flex-1 min-w-0 text-left"
                style={{ padding: '11px 14px', background: 'transparent', border: 0, color: 'inherit', font: 'inherit' }}
                aria-label="Edit crest"
                title="Edit crest"
              >
                <Crest name={saveTitle} size={42} ring="var(--bg)" />
                <div className="min-w-0 flex-1">
                  <div className="exp truncate" style={{ fontSize: 17, fontWeight: 800, lineHeight: 1, color: 'var(--ink)' }}>{saveTitle}</div>
                  <div className="flex items-center gap-1.5" style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, marginTop: 4 }}>
                    <span className="flex items-center gap-1" style={{ color: 'var(--pos)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                      <i className="block" style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--pos)' }} />
                      Live
                    </span>
                    {seasonName && <span className="truncate">· {seasonName}</span>}
                  </div>
                </div>
              </button>
            ) : (
              <div className="flex items-center gap-3 flex-1 min-w-0" style={{ padding: '11px 14px' }}>
                <Crest name={saveTitle} size={42} ring="var(--bg)" />
                <div className="min-w-0 flex-1">
                  <div className="exp truncate" style={{ fontSize: 17, fontWeight: 800, lineHeight: 1 }}>{saveTitle}</div>
                  <div className="flex items-center gap-1.5" style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, marginTop: 4 }}>
                    <span className="flex items-center gap-1" style={{ color: 'var(--pos)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.08em' }}>
                      <i className="block" style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--pos)' }} />
                      Live
                    </span>
                    {seasonName && <span className="truncate">· {seasonName}</span>}
                  </div>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2 shrink-0" style={{ padding: '0 13px', borderLeft: '1px solid var(--line-soft)' }}>
              {headerActions}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  aria-label="Settings"
                  title="Settings"
                  className="grid place-items-center"
                  style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)', fontSize: 15 }}
                >
                  ⚙
                </button>
              )}
            </div>
          </div>

          {/* Mobile picker row. */}
          {pickers && (
            <div
              className="md:hidden flex items-center gap-2 overflow-x-auto"
              style={{ padding: '9px 13px', borderTop: '1px solid var(--line-soft)', background: 'color-mix(in srgb, var(--surface) 30%, transparent)', scrollbarWidth: 'none' }}
            >
              {pickers}
            </div>
          )}

          {/* Desktop bar — short ribbon · screen title · tools. */}
          <div className="hidden md:flex items-center">
            <span aria-hidden className="self-stretch" style={{ width: 3, background: RIBBON_V }} />
            <h1 className="exp flex-1 truncate" style={{ fontSize: 19, fontWeight: 800, padding: '15px 4px 15px 16px', color: 'var(--ink)' }}>
              {screenTitle}
            </h1>
            <div className="flex items-center gap-2" style={{ padding: '0 16px' }}>
              {pickers}
              {!legacy && desktopTools}
              {headerActions}
              {onOpenSettings && legacy && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  aria-label="Settings"
                  title="Settings"
                  className="grid place-items-center"
                  style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)', fontSize: 15 }}
                >
                  ⚙
                </button>
              )}
            </div>
          </div>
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
            <BottomNavButton key={t.value} tab={t} icon={iconFor(t.value, t.emoji, 20)} active={t.value === active} onClick={() => onTabChange(t.value)} />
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
  icon: React.ReactNode;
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
      style={
        active
          ? {
              background: 'var(--accent-soft)',
              // --accent-strong lifts dark, low-saturation brands so the
              // active nav item stays legible on the soft-tint background.
              color: 'var(--accent-strong, var(--team))',
            }
          : { color: 'var(--ink-2)' }
      }
    >
      <span className="w-5 text-center text-base leading-none grid place-items-center">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

/* Mobile bottom-bar tab. */
function BottomNavButton({
  tab,
  icon,
  active,
  onClick,
}: {
  tab: { value: NavTab; label: string; emoji: string };
  icon?: React.ReactNode;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={'fmx-tab relative flex flex-col items-center gap-1 py-2.5 ' + (active ? 'is-active' : '')}
      style={{ color: active ? 'var(--accent-strong, var(--accent))' : 'var(--ink-4)' }}
    >
      <span className="fmx-tab-ico text-base leading-none grid place-items-center">{icon ?? tab.emoji}</span>
      <span className="text-[10px] font-semibold">{tab.label}</span>
      <span className="fmx-tab-dot" style={{ position: 'absolute', bottom: 2, left: '50%', marginLeft: -2.5 }} />
    </button>
  );
}
