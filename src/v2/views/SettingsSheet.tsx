import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { Toggle } from '../components/Toggle';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Select } from '@/src/components/ui/Select';
import { usePreferences, type Density, type Pitch, type Ball } from '../hooks/PreferencesProvider';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import { persistLocal } from '../lib/persist';
import { FmDataImportSheet } from './FmDataImportSheet';
import { timeAgo } from './PluginSheet';
import { CompetitionsManagerSheet } from './CompetitionsManagerSheet';
import { readLocalBackupMeta, captureLocalBackup, downloadLocalBackup } from '../lib/localBackup';
import { ClubCrest } from '../components/ClubCrest';
import { ChevronRight, X } from 'lucide-react';
import facepackScript from '@/scripts/upload_facepack.ps1?raw';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   SettingsSheet — app-wide preferences and maintenance actions for V10.

   Currently exposes:
   - Theme: dark / light. Writes data-theme on <html>, which the CSS in
     src/index.css already keys off, so every screen flips together.
   - Clear cache: wipes all stale-while-revalidate entries from
     localStorage (everything written under "fm-v10-cache:") and the
     in-memory caches by hard-reloading. Handy after the user fixes data
     in V9 and wants V10 to refetch immediately.
   - About: version + a short note.
   ────────────────────────────────────────────────────────────────────── */

const THEME_KEY = 'fm-v10-theme';
const CACHE_PREFIX = 'fm-v10-cache:';
type Theme = 'dark' | 'light';

export function applyStoredTheme(): void {
  // Called once at boot from AppV2 so the saved theme is applied before the
  // first paint. Safe in non-browser contexts because it short-circuits.
  if (typeof document === 'undefined') return;
  try {
    const stored = localStorage.getItem(THEME_KEY);
    const theme: Theme = stored === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
  } catch {
    /* ignore */
  }
}

export type SettingsSheetProps = {
  open: boolean;
  onClose: () => void;
  /** When set, the Export section surfaces a JSON save-backup button.
   *  CSV export of a single season lives in the Matches tab header
   *  since it's intrinsically season-scoped. */
  activeSaveId?: number | null;
  activeSaveName?: string | null;
  /** Opens the in-game plugin sheet (owned by AppV2). */
  onOpenPlugin?: () => void;
  /** When the sheet is opened from a specific card ("Manage" on the
   *  Rivals card, for example), scroll straight to that section
   *  instead of dumping the user at the top. */
  focusSection?: string | null;
};

export function SettingsSheet({
  open,
  onClose,
  activeSaveId,
  activeSaveName,
  focusSection,
  onOpenPlugin,
}: SettingsSheetProps) {
  const [theme, setTheme] = React.useState<Theme>(() => readTheme());
  const [cleared, setCleared] = React.useState(false);
  const [authGated, setAuthGated] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [fmImportOpen, setFmImportOpen] = React.useState(false);
  const { density, pitch, advanced, ball, cardOp, bgTint, legacy, setPref } = usePreferences();

  const rivalsSectionRef = React.useRef<HTMLElement | null>(null);
  // Broadcast regroups the sheet into Appearance / This save / Data by
  // re-ordering the same sections (flex order); Legacy keeps source order.
  const ord = (n: number): React.CSSProperties | undefined => (legacy ? undefined : { order: n });

  React.useEffect(() => {
    if (!open) setCleared(false);
  }, [open]);

  // Scroll straight to the requested section when the sheet opens with
  // a focus target — Manage on the Home Rivals card asks for 'rivals'.
  // The Sheet primitive animates the panel in, so we let a couple of
  // frames pass before scrolling to avoid landing at the wrong offset
  // mid-animation.
  React.useEffect(() => {
    if (!open || !focusSection) return;
    const target = focusSection === 'rivals' ? rivalsSectionRef.current : null;
    if (!target) return;
    const t = window.setTimeout(() => {
      try {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch { /* older browser — no-op */ }
    }, 120);
    return () => window.clearTimeout(t);
  }, [open, focusSection]);

  React.useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    fetch('/api/auth/status', { credentials: 'include', signal: ac.signal })
      .then((r) => r.json())
      .then((s: { required?: boolean }) => setAuthGated(Boolean(s?.required)))
      .catch((e) => { if (e.name !== 'AbortError') setAuthGated(false); });
    return () => ac.abort();
  }, [open]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      /* even if the request fails, force a reload — AuthGate will re-check
         status against the (now likely expired) cookie and route us back to
         the login screen. */
    }
    window.location.reload();
  };

  const handleThemeChange = (next: Theme) => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    persistLocal(THEME_KEY, next);
  };

  const handleClearCache = () => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
      }
      for (const k of keys) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    setCleared(true);
    // Hard reload to drop the in-memory caches too. The user already opened
    // settings on purpose, so a refresh is the expected outcome.
    setTimeout(() => window.location.reload(), 250);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Settings"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Settings</SheetTitle>
            <SheetDescription>Preferences and maintenance.</SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 flex flex-col gap-5">
        {!legacy && <h3 className="st-group" style={ord(0)}>Appearance</h3>}
        {!legacy && <h3 className="st-group" style={ord(10)}>This save</h3>}
        {!legacy && <h3 className="st-group" style={ord(20)}>Data</h3>}
        <section style={ord(1)}>
          <LabelTiny className="mb-2">Theme</LabelTiny>
          <div className="grid grid-cols-2 gap-2">
            <ThemeButton
              label="Dark"
              icon="🌑"
              active={theme === 'dark'}
              onClick={() => handleThemeChange('dark')}
            />
            <ThemeButton
              label="Light"
              icon="🌕"
              active={theme === 'light'}
              onClick={() => handleThemeChange('light')}
            />
          </div>
        </section>

        <section style={ord(2)}>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold">Legacy design</p>
              <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                Switch back to the classic look. Your data stays the same.
              </p>
            </div>
            <Toggle checked={legacy} onChange={(v) => setPref('legacy', v)} ariaLabel="Legacy design" />
          </div>
        </section>

        <section style={ord(3)}>
          <LabelTiny className="mb-2">Density</LabelTiny>
          <Segmented
            options={[
              ['compact', 'Compact'],
              ['regular', 'Regular'],
              ['comfy', 'Comfy'],
            ]}
            value={density}
            onChange={(v) => setPref('density', v as Density)}
          />
        </section>

        <section style={ord(5)}>
          <div className="flex items-baseline justify-between mb-2">
            <LabelTiny>Card transparency</LabelTiny>
            <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-2)]">{100 - cardOp}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={85}
            step={1}
            value={100 - cardOp}
            onChange={(e) => setPref('cardOp', 100 - Number(e.target.value))}
            aria-label="Card transparency"
            className="w-full"
            style={{ accentColor: 'var(--accent-strong, var(--accent))' }}
          />
          <p className="text-[10px] text-[color:var(--ink-3)] mt-1.5">
            How see-through every card is — glass blurs whatever's behind it.
            Drag right for more transparency.
          </p>
        </section>

        <section style={ord(6)}>
          <LabelTiny className="mb-2">Background</LabelTiny>
          <div className="grid grid-cols-5 gap-2">
            {BG_PRESETS.map(({ color, label }) => {
              const active = (bgTint ?? null) === color;
              return (
                <button
                  key={color ?? 'default'}
                  type="button"
                  aria-pressed={active}
                  title={label}
                  onClick={() => setPref('bgTint', color)}
                  className={
                    'h-9 rounded-lg border-2 transition-transform hover:scale-[1.06] ' +
                    (active
                      ? 'border-[color:var(--ink)] ring-1 ring-[color:var(--accent)]/40'
                      : 'border-[color:var(--line)] hover:border-[color:var(--line)]')
                  }
                  style={
                    color
                      ? { backgroundColor: color }
                      : {
                          backgroundImage:
                            'linear-gradient(135deg, var(--team, #2563eb) 0%, var(--surface-page, #0a0a0f) 100%)',
                        }
                  }
                />
              );
            })}
          </div>
          <label className="flex items-center gap-2 mt-2.5 cursor-pointer">
            <span className="text-[11px] text-[color:var(--ink-3)]">Custom</span>
            <input
              type="color"
              value={bgTint ?? '#0a0a0f'}
              onChange={(e) => setPref('bgTint', e.target.value)}
              aria-label="Custom background colour"
              className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0"
            />
            {bgTint && (
              <button
                type="button"
                onClick={() => setPref('bgTint', null)}
                className="ml-auto text-[11px] text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
              >
                Reset
              </button>
            )}
          </label>
          <p className="text-[10px] text-[color:var(--ink-3)] mt-1.5">
            Overrides the flat base behind every screen. Default follows your theme;
            the team-coloured glow still rides on top.
          </p>
        </section>

        <section style={ord(4)}>
          <LabelTiny className="mb-2">Pitch backdrop</LabelTiny>
          <Segmented
            options={[
              ['off', 'Off'],
              ['subtle', 'Subtle'],
              ['bold', 'Bold'],
            ]}
            value={pitch}
            onChange={(v) => setPref('pitch', v as Pitch)}
          />
        </section>

        <section style={ord(7)}>
          <LabelTiny className="mb-2">Match ball</LabelTiny>
          <div className="grid grid-cols-2 gap-2">
            {BALL_OPTIONS.map(([value, label]) => (
              <BallOption
                key={value}
                value={value}
                label={label}
                active={ball === value}
                onClick={() => setPref('ball', value)}
              />
            ))}
          </div>
          <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
            Auto picks the ball for the active save's league. Shown rolling in the
            pitch backdrop (turn it off above to hide).
          </p>
        </section>

        <section style={ord(13)}>
          {legacy && <LabelTiny className="mb-2">Push notifications</LabelTiny>}
          <PushSettingsPanel broadcast={!legacy} />
        </section>

        {activeSaveId != null && (
          <section ref={rivalsSectionRef} data-section="rivals" style={ord(12)}>
            <LabelTiny className="mb-2">Rivals · {activeSaveName ?? 'this save'}</LabelTiny>
            <RivalsPanel saveId={activeSaveId} broadcast={!legacy} />
          </section>
        )}

        {onOpenPlugin && (
          <section style={ord(11)}>
            <LabelTiny className="mb-2">In-game plugin</LabelTiny>
            <PluginStatusRow saveId={activeSaveId ?? null} open={open} onOpen={onOpenPlugin} broadcast={!legacy} />
          </section>
        )}

        <section style={ord(21)}>
          <LabelTiny className="mb-2">Import from FM</LabelTiny>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold">Player IDs, photos + stadium photos</p>
              <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                Paste a Squad export with the Unique ID column, then pick your{' '}
                graphics/pictures/players/ folder — headshots land on the matching players.
                Ground photos named after the stadium land the same way.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFmImportOpen(true)}
              className="shrink-0 px-3 py-1.5 rounded-md text-[11px] font-semibold border"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink)' }}
            >
              Open
            </button>
          </div>
          <FacepackScriptRow authGated={!!authGated} />
        </section>

        <section style={ord(25)}>
          <LabelTiny className="mb-2">{legacy ? 'Data' : 'Advanced metrics'}</LabelTiny>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-[color:var(--ink)] font-semibold">Advanced metrics</p>
              <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                Show expected-stats figures (xG, OPPDA, pressing) across the app.
              </p>
            </div>
            {!legacy ? (
              <Toggle checked={advanced} onChange={(v) => setPref('advanced', v)} ariaLabel="Advanced metrics" />
            ) : (
            <div className="w-[124px] shrink-0">
              <Segmented
                options={[
                  ['on', 'On'],
                  ['off', 'Off'],
                ]}
                value={advanced ? 'on' : 'off'}
                onChange={(v) => setPref('advanced', v === 'on')}
              />
            </div>
            )}
          </div>
        </section>

        {!legacy ? (
          <section style={ord(22)}>
            <LabelTiny className="mb-2">Export</LabelTiny>
            <div className="st-rows">
              <div className="st-row">
                <div className="min-w-0">
                  <p className="a">Full backup (JSON)</p>
                  <p className="b">Every save, season, match, player, Hall of Fame entry, league table, transfer and preference in one file.</p>
                </div>
                <a href="/api/saves/export-all" className="st-btn primary">Download</a>
              </div>
              {activeSaveId != null && (
                <div className="st-row">
                  <div className="min-w-0">
                    <p className="a">Just this save (JSON)</p>
                    <p className="b">{activeSaveName ?? 'This save'} — importable as a new save on any device.</p>
                  </div>
                  <a href={`/api/saves/${activeSaveId}/export`} className="st-btn">Download</a>
                </div>
              )}
            </div>
            <p className="text-[10px] text-[color:var(--ink-3)] mt-1.5">For per-season CSV matches, use the ⬇ link on the Matches tab.</p>
          </section>
        ) : (
        <section>
          <LabelTiny className="mb-2">Export</LabelTiny>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
            <div>
              <p className="text-sm text-[color:var(--ink)] font-semibold">
                Full backup (JSON)
              </p>
              <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                Every save, tenure, season, match, player, Hall of Fame entry,
                league table, transfer, and preference in a single file.
              </p>
            </div>
            <a
              href="/api/saves/export-all"
              className="block w-full text-center px-3 py-2 rounded-md team-bg text-sm text-white font-semibold"
            >
              Download full backup
            </a>
            {activeSaveId != null && (
              <>
                <div className="border-t border-[color:var(--line-soft)] pt-3">
                  <p className="text-sm text-[color:var(--ink)] font-semibold">
                    Just this save (JSON)
                  </p>
                  <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                    Snapshot of{' '}
                    <span className="text-[color:var(--ink)]">{activeSaveName ?? 'this save'}</span> —
                    importable as a new save on any device.
                  </p>
                </div>
                <a
                  href={`/api/saves/${activeSaveId}/export`}
                  className="block w-full text-center px-3 py-2 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] text-sm font-semibold"
                >
                  Download this save
                </a>
              </>
            )}
            <p className="text-[10px] text-[color:var(--ink-3)] border-t border-[color:var(--line-soft)] pt-2">
              For per-season CSV matches, use the ⬇ link on the Matches tab.
            </p>
          </div>
        </section>
        )}

        <div style={ord(23)}><LocalBackupSection /></div>

        <div style={ord(26)}><DataToolsSection /></div>

        {!legacy ? (
          <section style={ord(24)}>
            <LabelTiny className="mb-2">Maintenance</LabelTiny>
            <div className="st-rows">
              <div className="st-row">
                <div className="min-w-0">
                  <p className="a">Clear local cache</p>
                  <p className="b">Forgets cached screens on this device and reloads. Your data stays on the server.</p>
                </div>
                <button type="button" onClick={handleClearCache} disabled={cleared} className="st-btn">
                  {cleared ? 'Clearing…' : 'Clear'}
                </button>
              </div>
            </div>
          </section>
        ) : (
        <section>
          <LabelTiny className="mb-2">Maintenance</LabelTiny>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
            <div>
              <p className="text-sm text-[color:var(--ink)] font-semibold">Clear local cache</p>
              <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                Wipes the stale-while-revalidate cache so the next load fetches
                everything fresh from the server. The page will reload.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearCache}
              disabled={cleared}
              className="w-full px-3 py-2 rounded-md bg-rose-500/10 border border-rose-500/40 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 text-sm font-semibold disabled:opacity-50"
            >
              {cleared ? 'Clearing & reloading…' : 'Clear cache'}
            </button>
          </div>
        </section>
        )}

        {authGated && !legacy && (
          <section style={ord(27)}>
            <LabelTiny className="mb-2">Session</LabelTiny>
            <div className="st-rows">
              <div className="st-row">
                <div className="min-w-0">
                  <p className="a">Sign out</p>
                  <p className="b">Ends this device's session. You'll need the app password again.</p>
                </div>
                <button type="button" onClick={handleSignOut} disabled={signingOut} className="st-btn danger">
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          </section>
        )}
        {authGated && legacy && (
          <section>
            <LabelTiny className="mb-2">Session</LabelTiny>
            <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
              <div>
                <p className="text-sm text-[color:var(--ink)] font-semibold">Sign out</p>
                <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
                  Clears the session cookie. You'll be asked for the password again on the next visit.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full px-3 py-2 rounded-md bg-rose-500/10 border border-rose-500/40 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 text-sm font-semibold disabled:opacity-50"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </section>
        )}

        <section style={ord(28)}>
          <LabelTiny className="mb-2">About</LabelTiny>
          <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3">
            <p className="text-sm text-[color:var(--ink)] font-semibold">FM Stats Tracker</p>
            <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
              Track Football Manager seasons, players, and matches.
            </p>
          </div>
        </section>
      </div>
      <FmDataImportSheet open={fmImportOpen} onClose={() => setFmImportOpen(false)} />
    </Sheet>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
   DataToolsSection — V9 → V10 parity maintenance tools:
   - Clean up unused players: removes orphaned players (no matches, goals,
     assists, or Hall-of-Fame entries) via DELETE /api/players/cleanup.
   - Merge duplicate stadiums: folds a source stadium's matches into a target
     and drops the duplicate, via POST /api/stadium-merge. The picker is fed
     by GET /api/stadiums/used (only fetched once the panel is expanded).
   Both are global (not save-scoped), mirroring V9.
   ────────────────────────────────────────────────────────────────────── */
type UsedStadium = { stadium: string; matches: number };

/* ──────────────────────────────────────────────────────────────────────────
   LocalBackupSection — surfaces the per-device auto-backup kept in
   IndexedDB. Shows when it was last saved + from which device, lets the
   user trigger a fresh capture, and downloads whatever's stored as a
   .json file. Works offline (reads from IndexedDB, not the network).
   ────────────────────────────────────────────────────────────────────── */
function LocalBackupSection() {
  const { showToast } = useToast();
  const [meta, setMeta] = React.useState<Awaited<ReturnType<typeof readLocalBackupMeta>>>(null);
  const [busy, setBusy] = React.useState<'idle' | 'capturing' | 'downloading'>('idle');
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    void readLocalBackupMeta().then((m) => { if (!cancelled) setMeta(m); });
    return () => { cancelled = true; };
  }, [tick]);

  const handleCapture = async () => {
    setBusy('capturing');
    try {
      const m = await captureLocalBackup();
      setMeta(m);
      showToast({ tone: 'success', message: `Local backup saved · ${(m.size / 1024).toFixed(0)} KB` });
    } catch (err: any) {
      showToast({ tone: 'error', message: `Backup failed: ${err.message || err}` });
    } finally {
      setBusy('idle');
      setTick((v) => v + 1);
    }
  };

  const handleDownload = async () => {
    setBusy('downloading');
    try {
      const ok = await downloadLocalBackup();
      if (!ok) showToast({ tone: 'info', message: 'No local backup yet — tap Refresh to capture one.' });
    } catch (err: any) {
      showToast({ tone: 'error', message: `Download failed: ${err.message || err}` });
    } finally {
      setBusy('idle');
    }
  };

  const { legacy } = usePreferences();
  if (!legacy) {
    // Broadcast: one row — when it was last saved and how big, with
    // Refresh and Download on the right.
    return (
      <section>
        <LabelTiny className="mb-2">Local backup · this device</LabelTiny>
        <div className="st-rows">
          <div className="st-row">
            <div className="min-w-0">
              <p className="a">{meta ? `Last saved ${timeAgo(meta.savedAt)} · ${(meta.size / 1024 / 1024 >= 1 ? `${(meta.size / 1024 / 1024).toFixed(1)} MB` : `${(meta.size / 1024).toFixed(0)} KB`)}` : 'No local copy yet'}</p>
              <p className="b">Kept on {meta?.deviceLabel ?? 'this device'} and works offline. Refreshed weekly when you open the app.</p>
            </div>
            <button type="button" className="st-btn" onClick={handleDownload} disabled={busy !== 'idle' || !meta}>
              {busy === 'downloading' ? '…' : 'Download'}
            </button>
            <button type="button" className="st-btn primary" onClick={handleCapture} disabled={busy !== 'idle'}>
              {busy === 'capturing' ? 'Saving…' : 'Refresh'}
            </button>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section>
      <LabelTiny className="mb-2">Local backup · this device</LabelTiny>
      <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
        <div>
          <p className="text-sm text-[color:var(--ink)] font-semibold">
            Offline copy on {meta?.deviceLabel ?? 'this device'}
          </p>
          <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
            Every time you open the app, if the last backup on THIS device is older than a week, a fresh one is pulled in the background and kept in IndexedDB — so you've got a local safety net even if the server is down. Each device keeps its own copy.
          </p>
        </div>
        <div className="rounded-md border border-[color:var(--line-soft)] bg-[color:var(--surface-2)] p-2 text-[11px]">
          {meta ? (
            <>
              <div>
                <span className="text-[color:var(--ink-3)]">Last saved: </span>
                <span className="text-[color:var(--ink)] font-semibold">
                  {new Date(meta.savedAt).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-[color:var(--ink-3)]">Size: </span>
                <span className="text-[color:var(--ink)] font-semibold">{(meta.size / 1024).toFixed(0)} KB</span>
              </div>
            </>
          ) : (
            <span className="text-[color:var(--ink-3)] italic">No local backup saved on this device yet.</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCapture}
            disabled={busy !== 'idle'}
            className="px-3 py-2 rounded-md team-bg text-white text-sm font-semibold disabled:opacity-50"
          >
            {busy === 'capturing' ? 'Capturing…' : 'Refresh now'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={busy !== 'idle' || !meta}
            className="px-3 py-2 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] text-sm font-semibold disabled:opacity-50"
          >
            {busy === 'downloading' ? 'Downloading…' : 'Download local copy'}
          </button>
        </div>
      </div>
    </section>
  );
}

function DataToolsSection() {
  const { showToast } = useToast();

  // ── Competitions art manager ──
  const [compsOpen, setCompsOpen] = React.useState(false);

  // ── Clean up unused players ──
  const [cleanupOpen, setCleanupOpen] = React.useState(false);
  const [cleaning, setCleaning] = React.useState(false);
  const runCleanup = async () => {
    setCleaning(true);
    try {
      const res = await fetch('/api/players/cleanup', { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      const n = j.removed ?? 0;
      showToast({
        tone: 'success',
        message: n > 0 ? `Removed ${n} unused player${n === 1 ? '' : 's'}` : 'No unused players found',
      });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Cleanup failed' });
    } finally {
      setCleaning(false);
      setCleanupOpen(false);
    }
  };

  // ── Merge duplicate stadiums ──
  const [stadOpen, setStadOpen] = React.useState(false);
  const { data: stadData, refetch: refetchStadiums } = useFetch<{ stadiums: UsedStadium[] }>(
    stadOpen ? '/api/stadiums/used' : null,
  );
  const stadiums = stadData?.stadiums ?? [];
  const [src, setSrc] = React.useState('');
  const [tgt, setTgt] = React.useState('');
  const [mergeOpen, setMergeOpen] = React.useState(false);
  const [merging, setMerging] = React.useState(false);
  const canMerge = src !== '' && tgt !== '' && src !== tgt;

  const runMerge = async () => {
    setMerging(true);
    try {
      const res = await fetch('/api/stadium-merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceStadiumName: src, targetStadiumName: tgt }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      const moved = j.matchesUpdated ?? 0;
      showToast({ tone: 'success', message: `Merged — ${moved} match${moved === 1 ? '' : 'es'} moved` });
      setSrc('');
      setTgt('');
      refetchStadiums();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Merge failed' });
    } finally {
      setMerging(false);
      setMergeOpen(false);
    }
  };

  const selectCls =
    'w-full text-sm rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] px-2.5 py-2 ' +
    'focus:border-[color:var(--line)] outline-none';

  const insetIcon =
    'w-8 h-8 rounded-[9px] grid place-items-center text-[15px] bg-[color:var(--field)] border border-[color:var(--line-soft)] shrink-0';
  const insetRow =
    'w-full flex items-center gap-3 p-3 text-left transition-colors hover:bg-white/[0.02] disabled:opacity-50';

  return (
    <section>
      <LabelTiny className="mb-2">Data tools</LabelTiny>
      <div className="rounded-xl border border-[color:var(--line-soft)] overflow-hidden">
        {/* Competitions art manager */}
        <button type="button" onClick={() => setCompsOpen(true)} className={insetRow}>
          <span className={insetIcon} aria-hidden>🏆</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[12.5px] font-semibold text-[color:var(--ink)]">Competition logos & trophies</span>
            <span className="block text-[10px] text-[color:var(--ink-3)] mt-0.5">Upload a badge and a trophy photo for every competition on record.</span>
          </span>
          <span className="text-[color:var(--ink-4)] text-[13px] shrink-0">›</span>
        </button>

        {/* Clean up unused players */}
        <button type="button" onClick={() => setCleanupOpen(true)} disabled={cleaning} className={insetRow + ' border-t border-[color:var(--line-soft)]'}>
          <span className={insetIcon} aria-hidden>🧹</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[12.5px] font-semibold text-[color:var(--ink)]">Clean up unused players</span>
            <span className="block text-[10px] text-[color:var(--ink-3)] mt-0.5">Remove players with no stats or Hall-of-Fame entry.</span>
          </span>
          <span className="text-[color:var(--ink-4)] text-[13px] shrink-0">{cleaning ? '…' : '›'}</span>
        </button>

        {/* One person, two rows across FM versions — the server's report page */}
        <a href="/api/players/unify" target="_blank" rel="noopener noreferrer" className={insetRow + ' border-t border-[color:var(--line-soft)]'}>
          <span className={insetIcon} aria-hidden>🔗</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[12.5px] font-semibold text-[color:var(--ink)]">Same player in FM26 & FM27</span>
            <span className="block text-[10px] text-[color:var(--ink-3)] mt-0.5">Pairs a player who shows up under a new name in the newer FM with his old row — merge keeps his photo, details and history.</span>
          </span>
          <span className="text-[color:var(--ink-4)] text-[13px] shrink-0">↗</span>
        </a>

        {/* Merge any two players */}
        <MergePlayersRow />

        {/* Merge duplicate stadiums */}
        <div className="border-t border-[color:var(--line-soft)]">
          <button type="button" onClick={() => setStadOpen((v) => !v)} aria-expanded={stadOpen} className={insetRow}>
            <span className={insetIcon} aria-hidden>🏟️</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[12.5px] font-semibold text-[color:var(--ink)]">Merge duplicate stadiums</span>
              <span className="block text-[10px] text-[color:var(--ink-3)] mt-0.5">Fold a mistyped or duplicate venue into the right one.</span>
            </span>
            <span className={'text-[color:var(--ink-4)] text-[13px] shrink-0 transition-transform ' + (stadOpen ? 'rotate-180' : '')} aria-hidden>▾</span>
          </button>

          {stadOpen && (
            <div className="px-3 pb-3 space-y-2.5">
              {stadiums.length < 2 ? (
                <p className="text-[11px] text-[color:var(--ink-3)]">
                  {stadData ? 'Need at least two used stadiums to merge.' : 'Loading stadiums…'}
                </p>
              ) : (
                <>
                  <div>
                    <LabelTiny className="mb-1">Merge this (duplicate)</LabelTiny>
                    <Select
                      className={`${selectCls} w-full`}
                      value={src}
                      onChange={setSrc}
                      placeholder="Select a stadium…"
                      options={stadiums.map((s) => ({ value: s.stadium, label: `${s.stadium} (${s.matches})` }))}
                    />
                  </div>
                  <div>
                    <LabelTiny className="mb-1">Into this (keep)</LabelTiny>
                    <Select
                      className={`${selectCls} w-full`}
                      value={tgt}
                      onChange={setTgt}
                      placeholder="Select a stadium…"
                      options={stadiums.map((s) => ({
                        value: s.stadium,
                        label: `${s.stadium} (${s.matches})`,
                        disabled: s.stadium === src,
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setMergeOpen(true)}
                    disabled={!canMerge || merging}
                    className="w-full px-3 py-2 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
                  >
                    {merging ? 'Merging…' : 'Merge stadiums'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={cleanupOpen}
        onClose={() => setCleanupOpen(false)}
        onConfirm={runCleanup}
        tone="destructive"
        icon="🧹"
        title="Clean up unused players?"
        description="Removes every player with no matches, goals, assists, or Hall-of-Fame entry. This cannot be undone."
        confirmLabel="Clean up"
      />
      <CompetitionsManagerSheet open={compsOpen} onClose={() => setCompsOpen(false)} />
      <ConfirmDialog
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        onConfirm={runMerge}
        tone="warning"
        icon="🏟"
        title="Merge stadiums?"
        description={`All matches at "${src}" will move to "${tgt}", and "${src}" will be removed. This cannot be undone.`}
        confirmLabel="Merge"
      />
    </section>
  );
}

/* ── Merge two players ────────────────────────────────────────────────── */

type PlayerListRow = { id: number; name: string; position?: string | null; retired?: number | boolean | null };

/** Type to find a player — the list is every save's, too long for a dropdown. */
function PlayerSearch({ label, players, value, onPick, exclude }: {
  label: string;
  players: PlayerListRow[];
  value: string;
  onPick: (name: string) => void;
  exclude?: string;
}) {
  const [q, setQ] = React.useState('');
  const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hits = React.useMemo(() => {
    const k = fold(q.trim());
    if (k.length < 2) return [];
    return players.filter((p) => p.name !== exclude && fold(p.name).includes(k)).slice(0, 8);
  }, [q, players, exclude]);
  return (
    <div>
      <LabelTiny className="mb-1">{label}</LabelTiny>
      {value ? (
        <div className="flex items-center gap-2 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] px-2.5 py-2">
          <span className="flex-1 text-sm text-[color:var(--ink)] truncate">{value}</span>
          <button type="button" onClick={() => { onPick(''); setQ(''); }} className="text-[11px] text-[color:var(--ink-3)]" aria-label={`Clear ${label}`}>Change</button>
        </div>
      ) : (
        <>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Type a name…"
            className="w-full text-sm rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink)] px-2.5 py-2 focus:border-[color:var(--line)] outline-none"
          />
          {hits.length > 0 && (
            <div className="mt-1 rounded-md border border-[color:var(--line-soft)] overflow-hidden">
              {hits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { onPick(p.name); setQ(''); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[12.5px] text-[color:var(--ink)] hover:bg-white/[0.04] border-t first:border-t-0 border-[color:var(--line-soft)]"
                >
                  <span className="flex-1 truncate">{p.name}</span>
                  {p.position && <span className="text-[10px] text-[color:var(--ink-3)]">{p.position}</span>}
                  {p.retired ? <span className="text-[10px] text-[color:var(--ink-3)]">retired</span> : null}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Fold one player row into another (/api/player-merge): matches, goals,
 *  transfers and photo move over, and the merged name is remembered — an
 *  upload or the plugin spelling it that way lands on the kept player. */
function MergePlayersRow() {
  const { showToast } = useToast();
  const [open, setOpen] = React.useState(false);
  const { data, refetch } = useFetch<PlayerListRow[]>(open ? '/api/players' : null);
  const players = Array.isArray(data) ? data : [];
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/player-merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourcePlayerName: from, targetPlayerName: to }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      showToast({ tone: 'success', message: `Merged "${from}" into ${to} — "${from}" now always means ${to}` });
      setFrom('');
      setTo('');
      refetch();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Merge failed' });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  const insetIcon =
    'w-8 h-8 rounded-[9px] grid place-items-center text-[15px] bg-[color:var(--field)] border border-[color:var(--line-soft)] shrink-0';
  return (
    <div className="border-t border-[color:var(--line-soft)]">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full flex items-center gap-3 p-3 text-left transition-colors hover:bg-white/[0.02]">
        <span className={insetIcon} aria-hidden>👥</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[12.5px] font-semibold text-[color:var(--ink)]">Merge two players</span>
          <span className="block text-[10px] text-[color:var(--ink-3)] mt-0.5">One person saved twice ("Bruno" / "Bruninho") — fold one into the other; the name is remembered.</span>
        </span>
        <span className={'text-[color:var(--ink-4)] text-[13px] shrink-0 transition-transform ' + (open ? 'rotate-180' : '')} aria-hidden>▾</span>
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2.5">
          {!data ? (
            <p className="text-[11px] text-[color:var(--ink-3)]">Loading players…</p>
          ) : (
            <>
              <PlayerSearch label="Merge this (the duplicate)" players={players} value={from} onPick={setFrom} exclude={to} />
              <PlayerSearch label="Into this (keep)" players={players} value={to} onPick={setTo} exclude={from} />
              <button
                type="button"
                onClick={() => setConfirm(true)}
                disabled={!from || !to || from === to || busy}
                className="w-full px-3 py-2 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
              >
                {busy ? 'Merging…' : 'Merge players'}
              </button>
            </>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={run}
        tone="warning"
        icon="👥"
        title="Merge players?"
        description={`Every match, goal, transfer and the photo of "${from}" move to "${to}", and "${from}" is removed. Uploads and the plugin will treat "${from}" as ${to} from now on. This cannot be undone.`}
        confirmLabel="Merge"
      />
    </div>
  );
}

/* ── The facepack upload script, handed out by the app ─────────────────── */

/** Downloads scripts/upload_facepack.ps1 (bundled at build time) and gives
 *  the PowerShell lines to run it against this server. */
function FacepackScriptRow({ authGated }: { authGated: boolean }) {
  const { showToast } = useToast();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://fm-tracker.onrender.com';
  const command = [
    'cd $HOME\\Downloads',
    'Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force',
    'Unblock-File .\\upload_facepack.ps1',
    '.\\upload_facepack.ps1 `',
    '  -FacepackDir "$HOME\\OneDrive\\Documents\\Sports Interactive\\Football Manager 27\\graphics" `',
    `  -ApiUrl "${origin}"${authGated ? ' `' : ''}`,
    ...(authGated ? ['  -Password "<your app password>"'] : []),
  ].join('\n');
  const download = () => {
    const blob = new Blob([facepackScript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'upload_facepack.ps1';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      showToast({ tone: 'success', message: 'Command copied — paste it in PowerShell' });
    } catch {
      showToast({ tone: 'error', message: "Couldn't copy — select the text below instead" });
    }
  };
  return (
    <div className="mt-2 rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-[color:var(--ink)] font-semibold">Player photos script</p>
          <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
            PowerShell, nothing to install. Finds your facepack's photos of the players who still have none
            (files named by FM id, club packs like MHFC_FM26 too — point it at the graphics folder), shrinks them
            and uploads them. Safe to run again.
          </p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button
            type="button"
            onClick={download}
            className="px-3 py-1.5 rounded-md text-[11px] font-semibold border"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink)' }}
          >
            Download
          </button>
          <button
            type="button"
            onClick={copy}
            className="px-3 py-1.5 rounded-md text-[11px] font-semibold border"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink)' }}
          >
            Copy command
          </button>
        </div>
      </div>
      <pre
        dir="ltr"
        className="mt-2 text-[10.5px] leading-snug rounded-md p-2 overflow-x-auto select-all"
        style={{ background: 'var(--surface-3)', color: 'var(--ink-2)' }}
      >{command}</pre>
      <p className="text-[10px] text-[color:var(--ink-3)] mt-1.5">
        Change the folder if your facepack lives elsewhere. Add <code>-DryRun</code> to see what it would upload first.
      </p>
    </div>
  );
}

// Background presets — `null` follows the active theme; the rest mirror V9's
// dark palette so saves carried over keep a familiar look.
const BG_PRESETS: { color: string | null; label: string }[] = [
  { color: null, label: 'Default (theme)' },
  { color: '#1a1a2e', label: 'Purple Night' },
  { color: '#0f172a', label: 'Navy' },
  { color: '#0d1117', label: 'GitHub Dark' },
  { color: '#1e3a5f', label: 'Steel Blue' },
  { color: '#2d1b4e', label: 'Deep Purple' },
  { color: '#1a3c34', label: 'Dark Teal' },
  { color: '#3b1c1c', label: 'Dark Maroon' },
  { color: '#1c1c1c', label: 'Charcoal' },
  { color: '#0a2540', label: 'Midnight' },
];

const BALL_OPTIONS: [Ball, string][] = [
  ['auto', 'Auto (by league)'],
  ['champions-league', 'Champions League'],
  ['premier-league', 'Premier League'],
  ['championship', 'Championship'],
  ['la-liga', 'La Liga'],
  ['bundesliga', 'Bundesliga'],
  ['serie-a', 'Serie A'],
  ['ligue-1', 'Ligue 1'],
  ['ligat-haal', "Ligat Ha'Al"],
];

// Preview image for each ball (matches the files in public/balls/).
const BALL_PREVIEW: Partial<Record<Ball, string>> = {
  'champions-league': '/balls/champions-league.jpg',
  'premier-league': '/balls/premier-league.jpg',
  'championship': '/balls/championship.jpg',
  'la-liga': '/balls/la-liga.webp',
  'bundesliga': '/balls/bundesliga.jpg',
  'serie-a': '/balls/serie-a.jpg',
  'ligue-1': '/balls/ligue-1.jpg',
  'ligat-haal': '/balls/ligat-haal.jpg',
};

function BallOption({
  value,
  label,
  active,
  onClick,
}: {
  value: Ball;
  label: string;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  const preview = BALL_PREVIEW[value];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={
        'flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
      }
    >
      <span
        aria-hidden="true"
        className="shrink-0 w-6 h-6 rounded-full border border-[color:var(--line-soft)] bg-center bg-no-repeat"
        style={
          preview
            ? { backgroundImage: `url('${preview}')`, backgroundSize: '132%' }
            : {
                background:
                  'radial-gradient(circle at 35% 30%, #ffffff, #c8ccd6 55%, #9298a6)',
              }
        }
      />
      <span className="text-[12.5px] font-semibold truncate">{label}</span>
    </button>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      role="group"
      className="grid gap-1 p-1 rounded-lg bg-[color:var(--surface-2)] border border-[color:var(--line-soft)]"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map(([v, label]) => {
        const active = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(v)}
            className={
              'px-2 py-2 rounded-md text-[13px] font-semibold transition-colors ' +
              (active
                ? 'team-bg-soft team-text'
                : 'text-[color:var(--ink-2)] hover:text-[color:var(--ink)]')
            }
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function ThemeButton({
  label,
  icon,
  active,
  onClick,
}: {
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        'flex items-center justify-center gap-2 px-3 py-3 rounded-lg border text-sm font-semibold transition-colors ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
      }
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </button>
  );
}

function readTheme(): Theme {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'light') return 'light';
  } catch {
    /* ignore */
  }
  return 'dark';
}

/* ─── Push notifications panel ────────────────────────────────────────────
   Lists every category the server declares, with an on/off toggle each.
   Shows a "needs Firebase" hint until the server sees a service-account key
   — the toggles still work (server persists preferences either way), we
   just can't deliver anything yet. */
type PushCategoryDto = {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
};
type PushPrefsDto = { categories: PushCategoryDto[]; fcmConfigured: boolean };

function PushSettingsPanel({ broadcast }: { broadcast?: boolean }) {
  const { data, loading, refetch } = useFetch<PushPrefsDto>('/api/push/preferences');
  const [pending, setPending] = React.useState<string | null>(null);
  const [showAll, setShowAll] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [testMessage, setTestMessage] = React.useState<string | null>(null);
  const { showToast } = useToast();

  const toggle = async (key: string, next: boolean) => {
    setPending(key);
    try {
      await fetch(`/api/push/preferences/${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      await refetch();
    } finally {
      setPending(null);
    }
  };

  // Broadcast master switch: on when every category is on; flipping it
  // sets them all (one PUT per category — the same route the rows use).
  const allOn = !!data && data.categories.length > 0 && data.categories.every((c) => c.enabled);
  const setAll = async (next: boolean) => {
    if (!data) return;
    setPending('*');
    try {
      await Promise.all(
        data.categories
          .filter((c) => c.enabled !== next)
          .map((c) =>
            fetch(`/api/push/preferences/${encodeURIComponent(c.key)}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ enabled: next }),
            }),
          ),
      );
      await refetch();
    } finally {
      setPending(null);
    }
  };

  const sendTest = async (delaySec = 0) => {
    setTesting(true);
    setTestMessage(null);
    try {
      const url = delaySec > 0 ? `/api/push/test?delay=${delaySec}` : '/api/push/test';
      const res = await fetch(url, { method: 'POST' });
      const j = (await res.json()) as {
        delivered?: boolean;
        scheduled?: boolean;
        delaySec?: number;
        reason?: string;
        deviceCount?: number;
        teamColor?: string | null;
        teamName?: string | null;
      };
      if (j.scheduled) {
        setTestMessage(
          `Scheduled — the push fires in ${j.delaySec}s. Swipe the app out of Recents NOW.`,
        );
        showToast({
          tone: 'success',
          message: `Push in ${j.delaySec}s — close the app!`,
        });
      } else if (j.delivered) {
        // Include the colour we tried to send so it's obvious whether the
        // grey tint is our fault (no colour) or Samsung ignoring it.
        const colourNote = j.teamColor
          ? `Colour: ${j.teamColor} (${j.teamName ?? 'active tenure'}).`
          : 'No team colour on the active tenure — Android will use its default grey.';
        setTestMessage(`Sent to ${j.deviceCount ?? 0} device(s). ${colourNote}`);
        showToast({ tone: 'success', message: 'Test push sent' });
      } else {
        setTestMessage(j.reason ? `Not sent: ${j.reason}` : 'Not sent.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setTestMessage(`Error: ${msg}`);
    } finally {
      setTesting(false);
    }
  };

  if (broadcast) {
    const cats = data?.categories ?? [];
    const shown = showAll ? cats : cats.slice(0, 8);
    return (
      <div>
        <div className="flex items-center justify-between mb-2">
          <LabelTiny>Push notifications</LabelTiny>
          {data && <Toggle checked={allOn} onChange={(v) => void setAll(v)} ariaLabel="All push notifications" />}
        </div>
        {data && !data.fcmConfigured && (
          <p className="st-note">Firebase isn't linked yet — pick your categories now and they'll fire the moment the server gets its FCM credentials.</p>
        )}
        {loading && !data ? (
          <div className="text-[12px] text-[color:var(--ink-3)]">Loading…</div>
        ) : (
          <div className="st-rows">
            {shown.map((c) => (
              <div key={c.key} className="st-row slim" title={c.description}>
                <p className="a" style={{ fontWeight: 600 }}>{c.label}</p>
                <Toggle
                  checked={c.enabled}
                  onChange={(v) => { if (pending == null) void toggle(c.key, v); }}
                  ariaLabel={c.label}
                />
              </div>
            ))}
            {cats.length > 8 && (
              <button type="button" className="st-more" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show fewer' : `Show all ${cats.length}`}
              </button>
            )}
          </div>
        )}
        {data && (
          <div className="flex flex-wrap gap-2 mt-2.5">
            <button type="button" onClick={() => sendTest(0)} disabled={testing} className="st-btn">
              {testing ? 'Sending…' : 'Send a test push'}
            </button>
            <button type="button" onClick={() => sendTest(15)} disabled={testing} className="st-btn">
              Test in 15s (app closed)
            </button>
          </div>
        )}
        {testMessage && <p className="text-[11px] text-[color:var(--ink-3)] mt-2">{testMessage}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
      {data && !data.fcmConfigured && (
        <div
          className="rounded-md px-3 py-2 text-[11px] leading-snug"
          style={{
            background: 'color-mix(in srgb, var(--gold, #f5b100) 15%, var(--surface))',
            border: '1px solid color-mix(in srgb, var(--gold, #f5b100) 40%, var(--line))',
            color: 'var(--ink-2)',
          }}
        >
          Firebase isn't linked yet — pick your categories now and they'll fire the
          moment the server gets its FCM credentials.
        </div>
      )}

      {loading && !data ? (
        <div className="text-[12px] text-[color:var(--ink-3)]">Loading…</div>
      ) : (
        <div className="divide-y" style={{ borderColor: 'var(--line-soft)' }}>
          {data?.categories.map((c) => (
            <div key={c.key} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[color:var(--ink)]">{c.label}</p>
                <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">{c.description}</p>
              </div>
              <label className="shrink-0 mt-0.5 inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={c.enabled}
                  disabled={pending === c.key}
                  onChange={(e) => toggle(c.key, e.target.checked)}
                  style={{ accentColor: 'var(--accent)', width: 18, height: 18 }}
                />
              </label>
            </div>
          ))}
        </div>
      )}

      {data && (
        <div className="pt-2 border-t" style={{ borderColor: 'var(--line-soft)' }}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => sendTest(0)}
              disabled={testing}
              className="text-[12px] px-3 py-1.5 rounded-md border transition-opacity disabled:opacity-50"
              style={{
                borderColor: 'var(--line)',
                background: 'var(--surface-2, var(--surface))',
                color: 'var(--ink)',
              }}
            >
              {testing ? 'Sending…' : 'Send test now'}
            </button>
            <button
              type="button"
              onClick={() => sendTest(15)}
              disabled={testing}
              className="text-[12px] px-3 py-1.5 rounded-md border transition-opacity disabled:opacity-50"
              style={{
                borderColor: 'var(--line)',
                background: 'var(--surface-2, var(--surface))',
                color: 'var(--ink)',
              }}
            >
              Send test in 15s (swipe app closed)
            </button>
          </div>
          {testMessage && (
            <p className="text-[11px] text-[color:var(--ink-3)] mt-2">{testMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Rivals panel ────────────────────────────────────────────────────────
   Save-scoped list of clubs and managers the user has tagged as a rival.
   The rival_milestone push category reads these on every match upload
   (and every match edit) to fire a derby heads-up when the opponent /
   opponent-manager matches. The list also drives the league-table
   position-crossing check in the daily sweep (added separately). */
type RivalDto = {
  id: number;
  save_id: number;
  club_name: string | null;
  manager_name: string | null;
  created_at: string | null;
};
type RivalsResponse = { rivals: RivalDto[] };

function RivalsPanel({ saveId, broadcast }: { saveId: number; broadcast?: boolean }) {
  const { data, loading, refetch } = useFetch<RivalsResponse>(`/api/saves/${saveId}/rivals`);
  const [club, setClub] = React.useState('');
  const [manager, setManager] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();

  // Rival toggles fired from the club / manager profile sheets emit
  // `fm-rivals-updated`; refetch the list so this panel stays in sync
  // without the user closing and reopening Settings.
  React.useEffect(() => {
    const handler = () => { void refetch(); };
    window.addEventListener('fm-rivals-updated', handler);
    return () => window.removeEventListener('fm-rivals-updated', handler);
  }, [refetch]);

  const add = async () => {
    const clubTrim = club.trim();
    const managerTrim = manager.trim();
    if (!clubTrim && !managerTrim) {
      setError('Enter a club name, a manager name, or both.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/saves/${saveId}/rivals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ club_name: clubTrim || null, manager_name: managerTrim || null }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setClub('');
      setManager('');
      await refetch();
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      showToast({ tone: 'success', message: 'Rival added' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to add rival';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (rivalId: number) => {
    setBusy(true);
    try {
      await fetch(`/api/rivals/${rivalId}`, { method: 'DELETE' });
      await refetch();
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
    } finally {
      setBusy(false);
    }
  };

  const rivals = data?.rivals ?? [];

  if (broadcast) {
    return (
      <div>
        {loading && !data ? (
          <p className="text-[12px] text-[color:var(--ink-3)]">Loading…</p>
        ) : rivals.length > 0 && (
          <div className="st-rows" style={{ marginBottom: 8 }}>
            {rivals.map((r) => (
              <div key={r.id} className="st-row">
                {r.club_name ? (
                  <ClubCrest name={r.club_name} size={30} radius={8} fontSize={9} />
                ) : (
                  <span className="st-ic">👤</span>
                )}
                <div className="min-w-0" style={{ flex: 1 }}>
                  <p className="a">{r.club_name ?? r.manager_name}</p>
                  <p className="b">
                    {r.club_name ? 'Club' : 'Manager'}
                    {r.club_name && r.manager_name ? ` · manager ${r.manager_name}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => remove(r.id)}
                  disabled={busy}
                  className="st-x"
                  aria-label={`Remove ${r.club_name ?? r.manager_name}`}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="st-add">
          <input type="text" placeholder="Club name" value={club} onChange={(e) => setClub(e.target.value)} disabled={busy} aria-label="Club name" />
          <input type="text" placeholder="Manager name" value={manager} onChange={(e) => setManager(e.target.value)} disabled={busy} aria-label="Manager name" />
          <button type="button" onClick={add} disabled={busy || (!club.trim() && !manager.trim())} className="st-btn primary">
            {busy ? 'Saving…' : 'Add rival'}
          </button>
        </div>
        {error && <p className="text-[11px] text-[color:var(--neg)] mt-1">{error}</p>}
        <p className="text-[10px] text-[color:var(--ink-3)] mt-1.5">
          A rival is a club, a manager, or both. Rivals get their own card on Home and a derby heads-up push.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 space-y-3">
      <p className="text-[11px] text-[color:var(--ink-3)] leading-snug">
        Get a derby heads-up whenever you play one of these clubs or a match
        against a manager below. Enter a club, a manager, or both.
      </p>

      {loading && !data ? (
        <p className="text-[12px] text-[color:var(--ink-3)]">Loading…</p>
      ) : rivals.length === 0 ? (
        <p className="text-[11px] text-[color:var(--ink-3)] italic">No rivals yet.</p>
      ) : (
        <ul className="space-y-2">
          {rivals.map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-2 rounded-md px-2.5 py-2"
              style={{
                background: 'var(--surface-2, var(--surface))',
                border: '1px solid var(--line-soft)',
              }}
            >
              <div className="min-w-0 flex-1 leading-tight">
                {r.club_name && (
                  <p className="text-sm font-semibold text-[color:var(--ink)]">{r.club_name}</p>
                )}
                {r.manager_name && (
                  <p className="text-[11px] text-[color:var(--ink-2)]">
                    {r.club_name ? 'Manager: ' : ''}{r.manager_name}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(r.id)}
                disabled={busy}
                className="shrink-0 text-[11px] font-semibold px-2 py-1 rounded-md transition-opacity disabled:opacity-50"
                style={{
                  background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                  color: 'var(--neg, #ef4444)',
                  border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="pt-2 border-t border-[color:var(--line-soft)] space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Club name"
            value={club}
            onChange={(e) => setClub(e.target.value)}
            disabled={busy}
            className="text-[13px] px-2.5 py-2 rounded-md border w-full"
            style={{
              background: 'var(--surface-2, var(--surface))',
              borderColor: 'var(--line)',
              color: 'var(--ink)',
            }}
          />
          <input
            type="text"
            placeholder="Manager name"
            value={manager}
            onChange={(e) => setManager(e.target.value)}
            disabled={busy}
            className="text-[13px] px-2.5 py-2 rounded-md border w-full"
            style={{
              background: 'var(--surface-2, var(--surface))',
              borderColor: 'var(--line)',
              color: 'var(--ink)',
            }}
          />
        </div>
        <button
          type="button"
          onClick={add}
          disabled={busy || (!club.trim() && !manager.trim())}
          className="w-full text-[12px] px-3 py-2 rounded-md font-semibold team-bg text-white transition-opacity disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Add rival'}
        </button>
        {error && <p className="text-[11px] text-[color:var(--neg,#ef4444)]">{error}</p>}
      </div>
    </div>
  );
}

/** One line on the in-game plugin — when it last called in, and anything
 *  waiting — with the way into the plugin sheet. */
function PluginStatusRow({ saveId, open, onOpen, broadcast }: { saveId: number | null; open: boolean; onOpen: () => void; broadcast?: boolean }) {
  const { data } = useFetch<{ plugin: { at: string; version: string | null; game?: string | null } | null; attention: unknown[] }>(
    open ? `/api/plugin/activity?limit=1${saveId ? `&saveId=${saveId}` : ''}` : null,
  );
  const waiting = data?.attention.length ?? 0;
  const line = !data
    ? 'Matches, ratings, tables and more, straight from FM.'
    : data.plugin
      ? `Last seen ${timeAgo(data.plugin.at)}${data.plugin.version ? ` · v${data.plugin.version}` : ''}${data.plugin.game ? ` · ${data.plugin.game}` : ''}`
      : "Hasn't connected yet.";
  if (broadcast) {
    // Same 15-minute window as the header chip.
    const online = !!data?.plugin && Date.now() - new Date(data.plugin.at).getTime() < 15 * 60 * 1000;
    return (
      <button type="button" onClick={onOpen} className="st-rows st-plugin">
        <span className={'st-dot' + (online ? ' on' : '')} aria-hidden />
        <span className="min-w-0" style={{ flex: 1, textAlign: 'left' }}>
          <span className="a">
            <b className={online ? 'pos' : ''}>{online ? 'Online' : 'Offline'}</b>
            {data?.plugin ? ` · ${timeAgo(data.plugin.at)}` : ''}
          </span>
          <span className="b">
            {data?.plugin?.version ? `Plugin v${data.plugin.version}${data.plugin.game ? ` · ${data.plugin.game}` : ''}` : 'FMTrackerBridge'}
            {waiting > 0 ? ` · ${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you` : ''}
          </span>
        </span>
        {waiting > 0 && <span className="st-badge">{waiting}</span>}
        <ChevronRight size={15} color="var(--ink-4)" aria-hidden />
      </button>
    );
  }
  return (
    <div className="rounded-lg fmx-glass border border-[color:var(--line-soft)] p-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] font-semibold">
          FMTrackerBridge
          {waiting > 0 && (
            <span className="ml-2 text-[10.5px] font-bold px-1.5 py-0.5 rounded" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}>
              {waiting} waiting
            </span>
          )}
        </p>
        <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">{line}</p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="shrink-0 px-3 py-1.5 rounded-md text-[11px] font-semibold border"
        style={{ background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink)' }}
      >
        Open
      </button>
    </div>
  );
}
