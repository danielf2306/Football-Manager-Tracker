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
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { PushNotifications?: PushNotificationsPlugin };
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

    const current = await plugin.checkPermissions();
    let state = current.receive;
    if (state === 'prompt' || state === 'prompt-with-rationale') {
      const asked = await plugin.requestPermissions();
      state = asked.receive;
    }
    if (state !== 'granted') return;

    await plugin.register();
  } catch (err) {
    console.warn('[pushClient] registerForPush failed:', err);
  }
}

/** ID of the Android notification channel this app owns. Kept in sync
 *  with `src/push.ts` so the server sends its push messages to the same
 *  channel this client registers. */
export const PUSH_CHANNEL_ID = 'fm-stats-default';
