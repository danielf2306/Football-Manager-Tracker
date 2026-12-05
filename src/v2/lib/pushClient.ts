/* ──────────────────────────────────────────────────────────────────────────
   pushClient — the browser side of the mobile push notification flow.

   Only runs inside the Capacitor Android WebView (the sideloadable APK).
   In every other context — desktop browser, Electron, mobile web — this
   module is a no-op, because FCM / firebase-admin is Android-only in our
   setup.

   On the native app it:
     1. Requests notification permission (Android 13+ prompt).
     2. Registers with FCM to receive a device token.
     3. POSTs that token to `/api/push/register` so `sendPush()` on the
        server can fan out to this device.
   ────────────────────────────────────────────────────────────────────── */

// Minimal shape of the Capacitor plugin surface we depend on. Kept inline
// so we don't have to import @capacitor/push-notifications on the web
// bundle — the plugin only exists in the APK build.
type PermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
interface PushRegistrationToken { value: string }
interface NotificationChannel {
  id: string;
  name: string;
  description?: string;
  /** IMPORTANCE_HIGH = 4 (heads-up banner + sound). */
  importance: 1 | 2 | 3 | 4 | 5;
  visibility?: -1 | 0 | 1;
  sound?: string;
  vibration?: boolean;
  lights?: boolean;
  lightColor?: string;
}
interface PushNotificationsPlugin {
  checkPermissions(): Promise<{ receive: PermissionState }>;
  requestPermissions(): Promise<{ receive: PermissionState }>;
  register(): Promise<void>;
  createChannel?(channel: NotificationChannel): Promise<void>;
  addListener(
    eventName: 'registration',
    listener: (token: PushRegistrationToken) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
  addListener(
    eventName: 'registrationError',
    listener: (err: unknown) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
  addListener(
    eventName: 'pushNotificationReceived',
    listener: (notif: PushNotificationReceivedPayload) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
  addListener(
    eventName: 'pushNotificationActionPerformed',
    listener: (event: PushNotificationActionEvent) => void,
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
}

interface PushNotificationReceivedPayload {
  title?: string;
  body?: string;
  data?: Record<string, string>;
  id?: string;
}

interface PushNotificationActionEvent {
  actionId?: string;
  inputValue?: string;
  notification?: {
    title?: string;
    body?: string;
    data?: Record<string, string>;
    id?: string;
  };
}

interface LocalNotificationInput {
  id: number;
  title: string;
  body: string;
  channelId?: string;
  smallIcon?: string;
  extra?: Record<string, unknown>;
  schedule?: { at?: Date };
  /** Accent tint Samsung's Edge Lighting picks up; expects `#RRGGBB`. */
  iconColor?: string;
}
interface LocalNotificationsPlugin {
  requestPermissions(): Promise<{ display: PermissionState }>;
  checkPermissions(): Promise<{ display: PermissionState }>;
  createChannel?(channel: NotificationChannel): Promise<void>;
  schedule(options: { notifications: LocalNotificationInput[] }): Promise<unknown>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    PushNotifications?: PushNotificationsPlugin;
    LocalNotifications?: LocalNotificationsPlugin;
  };
}

function getCapacitor(): CapacitorGlobal | null {
  const w = typeof window === 'undefined' ? null : (window as unknown as { Capacitor?: CapacitorGlobal });
  return w?.Capacitor ?? null;
}

export function isNativeApp(): boolean {
  const cap = getCapacitor();
  return !!cap?.isNativePlatform?.();
}

// Debounce: once we've registered a token in this session, don't send it
// again if the plugin fires `registration` a second time with the same value.
let lastSentToken: string | null = null;

async function postToken(token: string): Promise<void> {
  if (lastSentToken === token) return;
  try {
    const res = await fetch('/api/push/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_token: token, platform: 'android' }),
    });
    if (res.ok) {
      lastSentToken = token;
    } else {
      // Non-2xx — leave lastSentToken untouched so the next registration
      // event will retry the POST.
      console.warn('[pushClient] /api/push/register returned', res.status);
    }
  } catch (err) {
    console.warn('[pushClient] failed to POST device token:', err);
  }
}

/** Kick off the mobile push registration flow. Safe to call on every mount:
 *  on web it returns immediately; on native it checks permission, asks if
 *  needed, then registers. Errors are swallowed so a broken push setup can
 *  never break the app itself. */
export async function registerForPush(): Promise<void> {
  if (!isNativeApp()) return;

  const plugin = getCapacitor()?.Plugins?.PushNotifications;
  if (!plugin) {
    console.warn('[pushClient] running in Capacitor but PushNotifications plugin is missing');
    return;
  }

  try {
    // Register a real notification channel BEFORE anything else. Android
    // 8+ silently drops any notification whose channelId isn't already
    // known to the system — including the ones FCM shows automatically
    // when the app is in the background. The channel we create here has
    // to match the `android.notification.channelId` the server puts on
    // the FCM payload (see src/push.ts → PUSH_CHANNEL_ID). createChannel
    // is idempotent and persists on the device forever, so once the app
    // has been opened once with this code, every future push lands.
    if (typeof plugin.createChannel === 'function') {
      try {
        await plugin.createChannel({
          id: PUSH_CHANNEL_ID,
          name: 'FM Stats Tracker',
          description: 'Match reports, milestones, streaks and reminders.',
          importance: 4,
          visibility: 1,
          sound: undefined,
          vibration: true,
          lights: true,
        });
      } catch (err) {
        console.warn('[pushClient] createChannel failed (ignored):', err);
      }
    }

    // Wire the listeners BEFORE calling register(), otherwise the callback
    // for an already-cached token can fire before we're listening.
    await plugin.addListener('registration', (t) => {
      if (t?.value) void postToken(t.value);
    });
    await plugin.addListener('registrationError', (err) => {
      console.warn('[pushClient] registrationError:', err);
    });
    // Foreground handler: when the app is running (or in Recents), FCM
    // hands the incoming notification to the JS layer instead of building
    // a system-tray notification. Show one ourselves via LocalNotifications
    // so the user sees it either way.
    const local = getCapacitor()?.Plugins?.LocalNotifications;
    if (local) {
      // Make sure the local-notification plugin also has permission and
      // knows about our channel. Both calls are idempotent.
      try {
        await local.requestPermissions();
      } catch { /* already granted or unsupported — ignore */ }
      if (typeof local.createChannel === 'function') {
        try {
          await local.createChannel({
            id: PUSH_CHANNEL_ID,
            name: 'FM Stats Tracker',
            description: 'Match reports, milestones, streaks and reminders.',
            importance: 4,
            visibility: 1,
            vibration: true,
            lights: true,
          });
        } catch { /* channel already exists — ignore */ }
      }
      await plugin.addListener('pushNotificationReceived', (notif) => {
        const title = notif?.title ?? notif?.data?.pushTitle ?? 'FM Stats Tracker';
        const body = notif?.body ?? notif?.data?.pushBody ?? '';
        if (!body && !notif?.title) return;
        const teamColor = normaliseHex(notif?.data?.teamColor)
          ?? readTeamColorFromDom();

        // We deliberately do NOT call LocalNotifications.schedule() here.
        // The native FMMessagingService (mobile-android/java/…) already
        // built a MessagingStyle system-tray notification for this same
        // FCM message before super.onMessageReceived fired this JS event,
        // so scheduling a local one would double it up.
        //
        // If you're testing on the web preview or the old APK, no native
        // service is registered — the plugin still fires the JS event but
        // the tray stays empty. That's acceptable: the in-app pop-up
        // below still lets the user see the push.

        // Broadcast the incoming push to the app so the PushCenter can
        // render an in-app pop-up + refresh the history feed. Plain window
        // CustomEvent so this file doesn't need to know about React.
        try {
          window.dispatchEvent(new CustomEvent('fm-push-received', {
            detail: {
              title,
              body,
              teamColor,
              data: notif?.data ?? {},
              at: Date.now(),
            },
          }));
        } catch { /* server-side / SSR — nothing to do */ }
      });

      // Tap handler — fires when the user opens the app by tapping a
      // notification in the system tray. Data comes from the intent
      // extras our FMMessagingService writes when it builds the tap
      // PendingIntent. Dispatched as `fm-push-tap` for AppV2 to route on.
      await plugin.addListener('pushNotificationActionPerformed', (event) => {
        const data = event?.notification?.data ?? {};
        try {
          window.dispatchEvent(new CustomEvent('fm-push-tap', {
            detail: {
              data,
              at: Date.now(),
            },
          }));
        } catch { /* SSR — nothing to do */ }
      });
    }

    const current = await plugin.checkPermissions();
    let state = current.receive;
    if (state === 'prompt' || state === 'prompt-with-rationale') {
      const asked = await plugin.requestPermissions();
      state = asked.receive;
    }
    if (state !== 'granted') return;

    await plugin.register();
    listening = true;
  } catch (err) {
    console.warn('[pushClient] registerForPush failed:', err);
  }
}

let listening = false;

/** Register the device again when the app comes back to the foreground.
 *  The server can drop a device (a token FCM reports gone), and the app used
 *  to register only once per launch — a WebView left open for days never
 *  came back, so pushes reached no phone. Cheap: FCM hands back the cached
 *  token and /api/push/register is an upsert. */
export async function refreshPushRegistration(): Promise<void> {
  if (!isNativeApp() || !listening) return;
  const plugin = getCapacitor()?.Plugins?.PushNotifications;
  if (!plugin) return;
  try {
    const current = await plugin.checkPermissions();
    if (current.receive !== 'granted') return;
    lastSentToken = null;
    await plugin.register();
  } catch (err) {
    console.warn('[pushClient] refreshPushRegistration failed:', err);
  }
}

/** ID of the Android notification channel this app owns. Kept in sync
 *  with `src/push.ts` so the server sends its push messages to the same
 *  channel this client registers. */
export const PUSH_CHANNEL_ID = 'fm-stats-default';

let _lastNotifId = 0;
function nextLocalNotifId(): number {
  const candidate = Math.floor(Date.now() / 1000) % 2_000_000_000;
  _lastNotifId = candidate <= _lastNotifId ? _lastNotifId + 1 : candidate;
  return _lastNotifId;
}

function normaliseHex(input: string | undefined | null): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : null;
}

/** Read the active `--team` colour off the document root. Both the theme
 *  provider and the ambient renderer keep it in sync with the current
 *  save, so a push that arrives while a specific save is open lights the
 *  edge in that save's colour by default when the payload doesn't
 *  override it. */
function readTeamColorFromDom(): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const cs = getComputedStyle(document.documentElement).getPropertyValue('--team').trim();
    if (!cs) return null;
    if (/^#[0-9a-fA-F]{6}$/.test(cs)) return cs.toUpperCase();
    // Some browsers report the resolved rgb(...) instead. Convert.
    const m = cs.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) {
      const toHex = (n: string) => Number(n).toString(16).padStart(2, '0');
      return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`.toUpperCase();
    }
    return null;
  } catch {
    return null;
  }
}
