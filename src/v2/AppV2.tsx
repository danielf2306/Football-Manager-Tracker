import * as React from 'react';
import { ThemeProvider } from '@/src/lib/ThemeProvider';
import { hideBootSplash, setBootStatus } from '@/src/bootSplash';
import { getClubLogoOverride, useMetaVersion, clubShortLabel } from './lib/clubMetaOverrides';
import { clubBrandColors } from './lib/clubColor';
import { useFetch } from './hooks/useFetch';
import type { Save } from './types/api';
import { SavesHome } from './views/SavesHome';
import { CareerUniverse } from './views/CareerUniverse';
import { CareerAtlas } from './views/CareerAtlas';
import { PlayerUniverse } from './views/PlayerUniverse';
import { SaveLanding } from './views/SaveLanding';
import { SaveScope } from './views/SaveScope';
import { SettingsSheet, applyStoredTheme } from './views/SettingsSheet';
import { PluginSheet } from './views/PluginSheet';
import { ToastProvider } from './hooks/ToastProvider';
import { PreferencesProvider, BallController, applyStoredPreferences } from './hooks/PreferencesProvider';
import { AmbientBackground } from './components/motion';
import { setAllOverrides } from './lib/clubColorOverrides';
import { setAllShortNames, setAllLogos, setAllDisplayNames } from './lib/clubMetaOverrides';
import { setAllPlayerPhotos } from './lib/playerPhotos';
import { setAllTrophyOverrides } from './lib/trophyImages';
import { setAllCompetitionLogos } from './lib/competitionLogos';
import { setAllPlayerFullNames, setAllPlayerFullNamesForSave } from './lib/playerDisplay';
import { registerForPush, refreshPushRegistration } from './lib/pushClient';
import { maybeAutoBackup } from './lib/localBackup';
import { PushCenterProvider } from './hooks/PushCenter';
import { PushPopStack } from './components/PushPopStack';
import { usePluginLiveRefresh } from './hooks/usePluginLiveRefresh';

// Apply the saved theme as early as possible so the first paint matches the
// user's preference instead of flashing dark → light.
applyStoredTheme();
// Same for density / pitch / advanced — set the <html> data-* attributes
// before the first paint.
applyStoredPreferences();

/* ──────────────────────────────────────────────────────────────────────────
   AppV2 — entry point for the redesigned UI.

   Navigation flow, mirroring V9:
   1. **SaveLanding** — splash for the active save (or the most recent
      save if the user hasn't picked one yet). This is the very first
      screen on entry — V10 always opens on a club page.
   2. **SavesHome**   — grid of every save, reached via "My Saves".
   3. **SaveScope**   — the in-save tabs, reached via "Open dashboard".

   **CareerUniverse** and **CareerAtlas** hang off SavesHome rather than
   sitting in the ladder: they summarise every save at once, so they belong
   beside the grid, not inside a save.

   Each level is reachable from the back action of the next:
   SaveScope → SaveLanding → SavesHome.

   State is persisted in localStorage so refreshes stay put.
   ────────────────────────────────────────────────────────────────────── */

const ACTIVE_SAVE_KEY = 'fm-v10-active-save';
const BOOT_THEME_KEY = 'fm-v10-boot-theme';

/** Fetch a crest URL and convert it to a base64 data URL so the boot
 *  splash can render it without a network round-trip. Falls back to the
 *  bare URL if the fetch/encode fails — the splash script will attempt
 *  the URL fetch too, so no display is lost. */
async function crestToDataUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) return null;
    const blob = await r.blob();
    // Cap at ~200 KB — well over any real crest, well under localStorage.
    if (blob.size > 200_000) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

type StoredBootTheme = {
  teamName?: string | null;
  teamColor?: string | null;
  teamColor2?: string | null;
  crestUrl?: string | null;
};

function readStoredBootTheme(): StoredBootTheme | null {
  try {
    const raw = localStorage.getItem(BOOT_THEME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredBootTheme) : null;
  } catch {
    return null;
  }
}

/** Persist the boot-splash theme for the next cold load. index.html reads
 *  this synchronously before React runs and recolours the splash to the
 *  save's club — so opening the app feels like re-entering that save, not
 *  hitting a generic loading screen. The crest is INLINED as a data URL so
 *  the splash paints it without any network call — works before the server
 *  wakes and survives an expired auth cookie.
 *
 *  Care is taken NOT to wipe a previously cached crest during intermediate
 *  renders where the logos map hasn't finished loading yet (or when this
 *  fires for the same team as before). Without that, every cold load
 *  briefly rewrote crestUrl to null between "saves came back" and "logos
 *  map filled", and a quick refresh in that window meant no crest. */
async function persistBootTheme(save: Save | null): Promise<void> {
  try {
    if (!save || !save.team_name) {
      // Do NOT clobber a previously saved theme on the way UP through the
      // loading render — landingSave is null until /api/saves resolves.
      // Only fresh Electron / brand-new users legitimately have no save
      // at all, and their splash uses the defaults anyway.
      // Diagnostic breadcrumb so we can see when this early-returns.
      try { localStorage.setItem('fm-v10-boot-theme-diag', 'skip:no-save@' + Date.now()); } catch { /* noop */ }
      return;
    }
    const existing = readStoredBootTheme();
    const sameTeam = existing?.teamName === save.team_name;
    const cachedCrest = sameTeam && typeof existing?.crestUrl === 'string'
      ? existing.crestUrl
      : null;

    const crestSrc = getClubLogoOverride(save.team_name);
    // Try to encode the crest to a data URL so the splash needs no
    // network call. Falls back to the bare URL, then to whatever crest
    // is already stored for the same team (so we never regress).
    let crestDataUrl: string | null = null;
    if (crestSrc) crestDataUrl = await crestToDataUrl(crestSrc);
    const finalCrest = crestDataUrl ?? crestSrc ?? cachedCrest ?? null;

    // Colours: prefer the save's own values, but many saves have no
    // team_color set in the DB — fall back to the club registry
    // (clubBrandColors) so a recognised club (Maccabi Haifa, Man Utd,
    // etc.) still gets its brand palette on the splash.
    const brand = clubBrandColors(save.team_name);
    const teamColor = save.team_color ?? brand?.primary ?? null;
    const teamColor2 = save.team_color_2 ?? brand?.secondary ?? null;

    const payload = {
      teamName: save.team_name,
      teamColor,
      teamColor2,
      crestUrl: finalCrest,
    };
    localStorage.setItem(BOOT_THEME_KEY, JSON.stringify(payload));
    // Also write a compact cookie so the server can inline the theme
    // straight into index.html before it ships the response. Cookies
    // are capped around 4 KB so we omit the crest data URL (the server
    // looks that up from team_logos by team_name) and only carry the
    // small fields. Path=/ so every route the SPA lands on can carry
    // the theme through refreshes.
    try {
      const mini = JSON.stringify({
        n: save.team_name,
        c: teamColor,
        c2: teamColor2,
        // The tile label the app shows ("MH") — the boot splash prints it.
        s: clubShortLabel(save.team_name),
      });
      const encoded = encodeURIComponent(mini);
      const isSecure = window.location.protocol === 'https:';
      const sameSite = isSecure ? 'None' : 'Lax';
      const attrs = ['Path=/', `SameSite=${sameSite}`, 'Max-Age=' + 60 * 60 * 24 * 30];
      if (isSecure) attrs.push('Secure');
      document.cookie = 'fm_boot_theme=' + encoded + '; ' + attrs.join('; ');
    } catch { /* noop */ }
    // Diagnostic breadcrumb: records what we actually wrote (crest URL
    // truncated to keep the record small) so a follow-up boot with
    // ?diag=boot can see whether the write reached localStorage.
    try {
      localStorage.setItem('fm-v10-boot-theme-diag', JSON.stringify({
        writtenAt: new Date().toISOString(),
        teamName: save.team_name,
        teamColor,
        teamColor2,
        crestKind: crestDataUrl ? 'data' : crestSrc ? 'url' : cachedCrest ? 'cached' : 'none',
        crestSrcNull: crestSrc === null,
      }));
    } catch { /* noop */ }
  } catch {
    /* localStorage disabled / quota — the splash just uses defaults */
  }
}

type Level = 'savesHome' | 'universe' | 'atlas' | 'players' | 'landing' | 'scope';

function readStoredSaveId(): number | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SAVE_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

export default function AppV2() {
  const { data: saves, loading, error, refetch: refetchSaves } = useFetch<Save[]>('/api/saves');
  // What the in-game plugin sends shows up without reloading the app.
  usePluginLiveRefresh();
  // Load user-set team colour overrides once at boot. clubBrandHex() /
  // clubBrandColors() check this cache first before falling back to the
  // static registry, so overrides flow through every rendering site.
  React.useEffect(() => {
    let cancelled = false;
    const loadColours = () =>
      fetch('/api/team-colors')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.overrides) return;
          setAllOverrides(j.overrides);
        })
        .catch(() => { /* offline / first-boot before schema — no overrides yet */ });
    const loadShortNames = () =>
      fetch('/api/team-short-names')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.overrides) return;
          setAllShortNames(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadLogos = () =>
      fetch('/api/team-logos')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.overrides) return;
          setAllLogos(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadDisplayNames = () =>
      fetch('/api/team-display-names')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.overrides) return;
          setAllDisplayNames(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadPlayerPhotos = () =>
      fetch('/api/player-photos')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.photos) return;
          setAllPlayerPhotos(j.photos);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadPlayerFullNames = () =>
      fetch('/api/player-full-names')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !j?.overrides) return;
          setAllPlayerFullNames(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadTrophyOverrides = () =>
      fetch('/api/competition-trophies')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !Array.isArray(j?.overrides)) return;
          setAllTrophyOverrides(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    const loadCompetitionLogos = () =>
      fetch('/api/competition-logos')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (cancelled || !Array.isArray(j?.overrides)) return;
          setAllCompetitionLogos(j.overrides);
        })
        .catch(() => { /* first boot before migration — no rows yet */ });
    void loadColours();
    void loadShortNames();
    void loadLogos();
    void loadDisplayNames();
    void loadPlayerPhotos();
    void loadPlayerFullNames();
    void loadTrophyOverrides();
    void loadCompetitionLogos();
    // The server-side Wikipedia crest importer runs in the background
    // after boot, so /api/team-logos grows for the first ~60 seconds
    // after a fresh Render deploy. Poll every 30 s for the first
    // ten minutes so the UI picks new crests up without the user
    // having to force-close and reopen the app.
    //
    // Paused while the tab is hidden so a background tab doesn't fire
    // the poll — otherwise this alone keeps the Neon compute awake and
    // off its scale-to-zero threshold.
    //
    // This poll used to re-download every crest as base-64 — megabytes a
    // time, twenty times over. The endpoint now returns only which teams
    // have a crest and when each changed, so a poll is a few KB and the
    // images themselves come from the browser cache.
    const started = Date.now();
    let poll: number | null = null;
    const stop = () => {
      if (poll != null) { window.clearInterval(poll); poll = null; }
    };
    const start = () => {
      if (poll != null) return;
      if (Date.now() - started > 10 * 60 * 1000) return;
      poll = window.setInterval(() => {
        if (Date.now() - started > 10 * 60 * 1000) { stop(); return; }
        void loadLogos();
      }, 30_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') start();
      else stop();
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Mobile-only: register with FCM for push notifications. No-ops on web.
  React.useEffect(() => {
    void registerForPush();
    // Back in the foreground → register again, so a device the server
    // dropped comes back without closing the app.
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshPushRegistration(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Per-device offline backup. Checks on every app open whether this
  // device's last stored backup is older than a week; if so, downloads
  // /api/saves/export-all in the background and keeps the whole payload
  // in IndexedDB. Settings exposes a "Download local backup" button that
  // reads from here. Any error (offline, unauth) is silent — the manual
  // Settings download of /api/saves/export-all is still the primary path.
  React.useEffect(() => {
    const t = window.setTimeout(() => { void maybeAutoBackup(); }, 2500);
    return () => window.clearTimeout(t);
  }, []);

  // Deep-link intent from a tapped push notification. Consumed by
  // SaveScope the moment the correct save mounts — either a specific
  // match, a specific player (opens the profile sheet), a specific
  // season (drops into the Matches tab), or just a tab hint.
  const [pendingPushNav, setPendingPushNav] = React.useState<{
    saveId: number;
    matchId?: number;
    seasonId?: number;
    playerName?: string;
    tab?: 'home' | 'matches' | 'squad' | 'stats' | 'records';
  } | null>(null);
  const [activeSaveId, setActiveSaveId] = React.useState<number | null>(readStoredSaveId);
  // "Entered" is intentionally NOT persisted — a hard refresh on any
  // in-save tab returns the user to the SaveLanding splash for the active
  // save. This matches V9's behaviour and gives every reload a calm,
  // hero-card entry point instead of dropping straight into stats.
  const [entered, setEntered] = React.useState<boolean>(false);
  // True only after the user explicitly taps "My Saves". Reset by picking
  // a save or by entering the dashboard — landing is the default state.
  const [showingSavesGrid, setShowingSavesGrid] = React.useState(false);
  // Career Universe — the cross-save summary, opened from Saves Home. Not
  // persisted: it's a place you visit, not a place you live.
  const [showingUniverse, setShowingUniverse] = React.useState(false);
  // Career Atlas — the cross-save nations map, also opened from Saves Home.
  // A page of its own rather than a side sheet; not persisted either.
  const [showingAtlas, setShowingAtlas] = React.useState(false);
  // Player Universe — the cross-save player library. Reachable from
  // Saves Home and from a Player Profile sheet's cross-save link.
  const [showingPlayers, setShowingPlayers] = React.useState(false);
  // Optional player name to focus when Player Universe mounts (used
  // when the user drilled into a save's player profile from the
  // universe view and then wants to come back to the same player).
  const [pendingPlayerName, setPendingPlayerName] = React.useState<string | null>(null);

  const persistActiveSave = React.useCallback((id: number | null) => {
    try {
      if (id === null) localStorage.removeItem(ACTIVE_SAVE_KEY);
      else localStorage.setItem(ACTIVE_SAVE_KEY, String(id));
    } catch {
      /* private mode */
    }
  }, []);

  // Kept for source compatibility — the persisted "entered" flag was
  // removed in favour of the Refresh → Landing behaviour above, so this
  // is a no-op. Removing all the callers below would inflate the diff.
  const persistEntered = React.useCallback((_id: number | null) => {
    /* no-op: entered is now session-only */
  }, []);

  const pickSave = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(false);
      setShowingSavesGrid(false);
      setShowingUniverse(false);
      setShowingAtlas(false);
      persistActiveSave(id);
      persistEntered(null);
    },
    [persistActiveSave, persistEntered]
  );

  // Per-save full_name overrides: replace the save-scoped layer of the
  // playerDisplay cache when the active save changes. Cleared when no
  // save is open so a stale override from the previous save never
  // leaks into a global-only screen.
  React.useEffect(() => {
    if (activeSaveId == null) {
      setAllPlayerFullNamesForSave([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/saves/${activeSaveId}/player-full-names`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled) return;
        setAllPlayerFullNamesForSave(Array.isArray(j?.overrides) ? j.overrides : []);
      })
      .catch(() => { /* first boot before migration — no rows yet */ });
    return () => { cancelled = true; };
  }, [activeSaveId]);

  const enterDashboard = React.useCallback(() => {
    if (activeSaveId === null) return;
    setEntered(true);
    setShowingSavesGrid(false);
    setShowingUniverse(false);
    setShowingAtlas(false);
    persistEntered(activeSaveId);
  }, [activeSaveId, persistEntered]);

  const showSavesGrid = React.useCallback(() => {
    setShowingSavesGrid(true);
  }, []);

  const goToLanding = React.useCallback(() => {
    setEntered(false);
    setShowingSavesGrid(false);
    setShowingUniverse(false);
    setShowingAtlas(false);
    persistEntered(null);
  }, [persistEntered]);

  const switchSaveInScope = React.useCallback(
    (id: number) => {
      setActiveSaveId(id);
      setEntered(true);
      setShowingSavesGrid(false);
      setShowingUniverse(false);
      setShowingAtlas(false);
      persistActiveSave(id);
      persistEntered(id);
    },
    [persistActiveSave, persistEntered]
  );

  // Settings sheet is owned at the root so every screen shares the same
  // instance. Must stay above any early returns — moving it below the
  // loading / error guards (where it lived briefly) makes React call a
  // different number of hooks on the first vs second render, which is
  // exactly the #310 "rendered more hooks" error.
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  // Optional section id to focus once the sheet mounts — the Home tab's
  // Rivals card passes 'rivals' so Manage lands directly on the editor
  // instead of the top of Settings.
  const [settingsFocus, setSettingsFocus] = React.useState<string | null>(null);
  // The FM26 plugin sheet — opened from Settings, or by tapping an
  // "in-game match is waiting" push (data.inboxId).
  const [pluginOpen, setPluginOpen] = React.useState(false);
  const openSettings = React.useCallback((focus?: string) => {
    setSettingsFocus(focus ?? null);
    setSettingsOpen(true);
  }, []);

  // Listen for push notification taps — pushClient dispatches an
  // `fm-push-tap` window event with the FCM data payload. Route based on
  // whatever the payload carries: matchId → match detail sheet,
  // playerName → player profile sheet, seasonId → Matches tab focused on
  // that season. If no saveId is in the payload the tap is assumed to be
  // for the currently-active save (which is the common case: pushes are
  // written per-save, and the app is usually already open on it).
  const activeSaveIdRef = React.useRef(activeSaveId);
  React.useEffect(() => { activeSaveIdRef.current = activeSaveId; }, [activeSaveId]);
  React.useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent).detail as {
        data?: Record<string, string>;
      } | undefined;
      const data = detail?.data ?? {};
      // A plugin batch waiting on the user — its answers live in the plugin sheet.
      if (Number(data.inboxId) > 0 && !(Number(data.matchId) > 0)) {
        setPluginOpen(true);
        return;
      }
      const matchId = Number(data.matchId);
      const seasonId = Number(data.seasonId);
      const playerName = typeof data.playerName === 'string' && data.playerName.trim().length > 0
        ? data.playerName.trim()
        : undefined;
      const saveIdFromPayload = Number(data.saveId);
      const saveId = Number.isFinite(saveIdFromPayload) && saveIdFromPayload > 0
        ? saveIdFromPayload
        : activeSaveIdRef.current ?? 0;
      if (!saveId || saveId <= 0) return;

      const hasMatch = Number.isFinite(matchId) && matchId > 0;
      const hasPlayer = !!playerName;
      const hasSeason = Number.isFinite(seasonId) && seasonId > 0;
      const hasExplicitSave = Number.isFinite(saveIdFromPayload) && saveIdFromPayload > 0;
      // Save-only pushes (stale_data_reminder, save_anniversary) still
      // deserve a landing: drop the user on the save home. Reject only
      // when there's literally nothing to point at — no match, no
      // player, no season, and no explicit save in the payload either
      // (falling back to active save alone would activate the save the
      // user is already on and do nothing visible).
      if (!hasMatch && !hasPlayer && !hasSeason && !hasExplicitSave) return;

      // Category-aware tab hint for season-scoped pushes that don't
      // point at a single match or player. Streaks + trophies + club
      // records belong on Records; club-goal milestones on Stats;
      // everything else on Matches. The native tray tap stamps the
      // category as `pushCategory` in FCM data (see src/push.ts
      // fcmSend), and the in-app row tap in PushHistorySheet mirrors
      // that key.
      const category = typeof data.pushCategory === 'string' ? data.pushCategory : '';
      const RECORDS_CATEGORIES = new Set([
        'win_streak', 'losing_streak', 'team_clean_sheet_streak', 'unbeaten_run',
        'club_record', 'trophy_won', 'trophy_double_treble',
      ]);
      const STATS_CATEGORIES = new Set(['club_goals_milestone']);
      const seasonTab: 'records' | 'stats' | 'matches' = RECORDS_CATEGORIES.has(category)
        ? 'records'
        : STATS_CATEGORIES.has(category)
          ? 'stats'
          : 'matches';

      // Activate the save + drop into the scope so SaveScope mounts.
      setActiveSaveId(saveId);
      setEntered(true);
      setShowingSavesGrid(false);
      setShowingUniverse(false);
      setShowingAtlas(false);
      persistActiveSave(saveId);
      persistEntered(saveId);
      setPendingPushNav({
        saveId,
        matchId: hasMatch ? matchId : undefined,
        seasonId: hasSeason ? seasonId : undefined,
        playerName: hasPlayer ? playerName : undefined,
        // Fall back to a sensible tab when there's no match/player
        // target: season-scoped pushes go to their category's home
        // (Records for streaks & trophies, Stats for club-goal
        // milestones, Matches otherwise). Save-only pushes land on Home.
        tab: !hasMatch && !hasPlayer
          ? (hasSeason ? seasonTab : 'home')
          : undefined,
      });
    };
    window.addEventListener('fm-push-tap', handler);
    return () => window.removeEventListener('fm-push-tap', handler);
  }, [persistActiveSave, persistEntered]);

  // Reflect the saves fetch in the boot-splash status line so the user
  // knows what's happening while the initial payload comes down.
  React.useEffect(() => {
    if (loading) setBootStatus('Loading your saves…', 2);
  }, [loading]);

  // On the very first paint of a real screen — either the error state or
  // the actual content below — drop the boot spinner. The error branch
  // fires from a useEffect so the fade lands with the visible frame.
  React.useEffect(() => {
    if (error) hideBootSplash();
  }, [error]);
  React.useEffect(() => {
    if (!loading && !error) hideBootSplash();
  }, [loading, error]);

  // Landing always has something to show: the explicit choice if there
  // is one, otherwise the most recent save (which is saves[0] — the
  // /api/saves endpoint returns DESC by created_at). Computed here (not
  // after the early returns below) so the boot-theme effect can depend
  // on it without violating the Rules of Hooks — hooks must run in the
  // same order every render, even the ones that return null.
  const activeSaves = saves ?? [];
  const explicitLanding = activeSaves.find((s) => s.id === activeSaveId) ?? null;
  const landingSave = explicitLanding ?? activeSaves[0] ?? null;

  // Cache the current save's identity + colours + crest URL for the boot
  // splash on the NEXT cold load. Depends on the meta-overrides version
  // as well so that a crest arriving later (via the ten-minute /api/team-
  // logos poll) re-writes the boot theme with the freshly resolved URL.
  const metaVersion = useMetaVersion();
  React.useEffect(() => {
    persistBootTheme(landingSave);
  }, [
    landingSave?.id,
    landingSave?.team_name,
    landingSave?.team_color,
    landingSave?.team_color_2,
    metaVersion,
  ]);

  // While the initial /api/saves fetch is in flight, render nothing so
  // the pre-React boot splash (a centred spinner) keeps showing. This
  // makes the whole load feel like one continuous spinner instead of
  // flashing an intermediate "Loading…" screen.
  if (loading) return null;
  if (error) {
    return (
      <div className="min-h-screen bg-[#07070d] text-[color:var(--neg)] flex items-center justify-center p-4">
        Failed to load saves: {error}
      </div>
    );
  }

  const allSaves = activeSaves;
  const explicit = explicitLanding;

  const level: Level =
    allSaves.length === 0
      ? 'savesHome'
      : showingUniverse
        ? 'universe'
        : showingAtlas
          ? 'atlas'
          : showingPlayers
            ? 'players'
            : showingSavesGrid
              ? 'savesHome'
              : entered && explicit
                ? 'scope'
                : 'landing';

  return (
    <ThemeProvider primaryColor={landingSave?.team_color ?? null}>
      <PreferencesProvider>
      <ToastProvider>
      <PushCenterProvider>
        <BallController leagueName={landingSave?.league_name ?? null} />
        <div className="fmx-app min-h-screen bg-[#07070d] text-gray-100">
        <AmbientBackground />
        <PushPopStack />
        {level === 'savesHome' && (
          <SavesHome
            saves={allSaves}
            onOpenSave={(id) => {
              refetchSaves();
              pickSave(id);
            }}
            onBack={landingSave ? () => setShowingSavesGrid(false) : undefined}
            onOpenSettings={openSettings}
            onOpenUniverse={allSaves.length > 0 ? () => setShowingUniverse(true) : undefined}
            onOpenAtlas={() => setShowingAtlas(true)}
            onOpenPlayers={allSaves.length > 0 ? () => setShowingPlayers(true) : undefined}
            onSavesChanged={refetchSaves}
          />
        )}
        {level === 'universe' && (
          <CareerUniverse
            onBack={() => setShowingUniverse(false)}
            onOpenSave={(id) => {
              refetchSaves();
              pickSave(id);
            }}
          />
        )}
        {level === 'atlas' && (
          <CareerAtlas onBack={() => setShowingAtlas(false)} />
        )}
        {level === 'players' && (
          <PlayerUniverse
            onBack={() => {
              setShowingPlayers(false);
              setPendingPlayerName(null);
            }}
            initialPlayerName={pendingPlayerName}
            onOpenMatchInSave={(sid, matchId) => {
              setShowingPlayers(false);
              setPendingPlayerName(null);
              setPendingPushNav({ saveId: sid, matchId });
              setActiveSaveId(sid);
              setEntered(true);
              setShowingSavesGrid(false);
              setShowingUniverse(false);
              setShowingAtlas(false);
              persistActiveSave(sid);
              persistEntered(sid);
            }}
            onOpenInSave={(sid, playerName) => {
              // Jump straight into that save with the player queued up in
              // the pushNav slot — SaveScope consumes it and opens the
              // regular PlayerProfileSheet scoped to the save.
              setShowingPlayers(false);
              setPendingPushNav({ saveId: sid, playerName });
              setActiveSaveId(sid);
              setEntered(true);
              setShowingSavesGrid(false);
              setShowingUniverse(false);
              setShowingAtlas(false);
              persistActiveSave(sid);
              persistEntered(sid);
              // The pendingPlayerName slot lets Saves Home's "back from a
              // save" path (if we ever add one) re-open the universe on
              // the same player. Not consumed today, kept for wiring.
              setPendingPlayerName(playerName);
            }}
          />
        )}
        {level === 'landing' && landingSave && (
          <SaveLanding
            save={landingSave}
            onOpenSettings={openSettings}
            onEnter={() => {
              if (!explicit) {
                // Promote the default-shown save to the active id when the
                // user actually commits by entering its dashboard.
                setActiveSaveId(landingSave.id);
                persistActiveSave(landingSave.id);
              }
              setEntered(true);
              persistEntered(landingSave.id);
            }}
            onBackToSaves={showSavesGrid}
            onClubSwitched={refetchSaves}
            onSaveDeleted={() => {
              // Clear the active selection so AppV2 re-derives `landingSave`
              // from the remaining saves after the refetch.
              setActiveSaveId(null);
              setEntered(false);
              persistActiveSave(null);
              persistEntered(null);
              setShowingSavesGrid(true);
              refetchSaves();
            }}
          />
        )}
        {level === 'scope' && explicit && (
          <SaveScope
            saves={allSaves}
            activeSave={explicit}
            onActiveSaveChange={switchSaveInScope}
            onBackToHome={goToLanding}
            onOpenSettings={openSettings}
            initialPushNav={
              pendingPushNav && pendingPushNav.saveId === explicit.id
                ? pendingPushNav
                : null
            }
            onPushNavConsumed={() => setPendingPushNav(null)}
            onOpenPlugin={() => setPluginOpen(true)}
            onOpenPlayerUniverse={(playerName) => {
              setPendingPlayerName(playerName);
              setShowingPlayers(true);
            }}
          />
        )}

          <SettingsSheet
            open={settingsOpen}
            onClose={() => { setSettingsOpen(false); setSettingsFocus(null); }}
            activeSaveId={landingSave?.id ?? null}
            activeSaveName={landingSave?.team_name ?? landingSave?.name ?? null}
            focusSection={settingsFocus}
            onOpenPlugin={() => setPluginOpen(true)}
          />
          <PluginSheet open={pluginOpen} onClose={() => setPluginOpen(false)} saveId={landingSave?.id ?? null} />
        </div>
      </PushCenterProvider>
      </ToastProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}
