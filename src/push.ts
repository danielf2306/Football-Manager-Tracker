/* ──────────────────────────────────────────────────────────────────────────
   push — thin abstraction over Firebase Cloud Messaging (FCM).

   Callers hand us a `PushMessage` (title + body + category + optional data).
   We:
     1. Check the category isn't muted in push_preferences.
     2. Check we haven't sent the same event_key before (push_events dedupe).
     3. Fan out to every enabled row in push_devices via FCM.
     4. Log the delivery to push_events.

   When FCM isn't configured (no FIREBASE_SERVICE_ACCOUNT_JSON in env), send()
   just no-ops after recording the event. That lets us wire the rule engine
   before the mobile client is signed up for pushes — nothing breaks, and the
   dedupe table stays consistent so we can back-fill later.
   ────────────────────────────────────────────────────────────────────── */

import type { Db } from './db-wrapper.js';

/** The categories the UI + rule engine agree on. Kept in code (not the DB)
 *  so a mistyped category can't silently disable pushes. */
export const PUSH_CATEGORIES = [
  {
    key: 'match_analysis_ready',
    label: 'Match analysis ready',
    description: "When the tactical breakdown you asked Claude to write finishes running.",
    defaultEnabled: true,
  },
  {
    key: 'hattrick',
    label: 'Hat-tricks & braces',
    description: 'A player on your club scores three (or two) in a match.',
    defaultEnabled: true,
  },
  {
    key: 'win_streak',
    label: 'Winning streaks',
    description: '5+ wins in a row — the season peaks and you should notice.',
    defaultEnabled: true,
  },
  {
    key: 'losing_streak',
    label: 'Losing streaks',
    description: '3+ losses in a row — crisis alert.',
    defaultEnabled: true,
  },
  {
    key: 'trophy_won',
    label: 'Trophies',
    description: 'A trophy row is added to a season — congratulations, saved.',
    defaultEnabled: true,
  },
  {
    key: 'player_milestone',
    label: 'Player milestones',
    description: 'A player crosses 10 / 25 / 50 / 100 goals or 50 / 100 / 200 apps.',
    defaultEnabled: true,
  },
  {
    key: 'club_record',
    label: 'Club records',
    description: "New biggest win, longest clean-sheet run, or points-per-game high.",
    defaultEnabled: true,
  },
  {
    key: 'european_qualification',
    label: 'European qualification',
    description: 'Position in the league table locks in a UCL / UEL / UECL spot.',
    defaultEnabled: true,
  },
  {
    key: 'relegation_threat',
    label: 'Relegation danger',
    description: 'Late in the season and you enter (or leave) the drop zone.',
    defaultEnabled: true,
  },
  {
    key: 'stale_data_reminder',
    label: 'Upload reminders',
    description: '~14 days without a new match — nudge to keep the log up to date.',
    defaultEnabled: false,
  },
  {
    key: 'historical_comparison',
    label: 'History caught',
    description: 'An active player overtakes a legend in goals / apps / clean sheets.',
    defaultEnabled: true,
  },
  {
    key: 'rival_milestone',
    label: 'Rival milestones',
    description: 'A rival club or manager you configured hits their own milestone.',
    defaultEnabled: false,
  },
] as const;

export type PushCategoryKey = (typeof PUSH_CATEGORIES)[number]['key'];

export type PushMessage = {
  /** Unique dedupe token (e.g. `hattrick:match:123:player:5`). */
  eventKey: string;
  category: PushCategoryKey;
  title: string;
  body: string;
  /** Optional structured payload — deep-link into a match, a player, etc. */
  data?: Record<string, string>;
};

/** Read the effective enabled state of a category (falls back to the coded
 *  default when there's no row in push_preferences). */
async function isCategoryEnabled(db: Db, category: PushCategoryKey): Promise<boolean> {
  const row = (await db.get(
    'SELECT enabled FROM push_preferences WHERE category = ?',
    category,
  )) as { enabled: number } | undefined;
  if (row) return !!row.enabled;
  const meta = PUSH_CATEGORIES.find((c) => c.key === category);
  return !!meta?.defaultEnabled;
}

async function alreadySent(db: Db, eventKey: string): Promise<boolean> {
  const row = (await db.get(
    'SELECT 1 AS ok FROM push_events WHERE event_key = ?',
    eventKey,
  )) as { ok: 1 } | undefined;
  return !!row;
}

/** Attempt to deliver a push message. Idempotent by `eventKey`. Returns
 *  `{ delivered: boolean, reason?: string }` so the caller can log why
 *  nothing was sent (dedupe, muted category, no devices, no FCM). */
export async function sendPush(
  db: Db,
  message: PushMessage,
): Promise<{ delivered: boolean; reason?: string; deviceCount?: number }> {
  if (!(await isCategoryEnabled(db, message.category))) {
    return { delivered: false, reason: 'category muted' };
  }
  if (await alreadySent(db, message.eventKey)) {
    return { delivered: false, reason: 'already sent' };
  }

  const devices = (await db.all(
    'SELECT device_token FROM push_devices WHERE enabled = 1',
  )) as { device_token: string }[];

  if (devices.length === 0) {
    // Record it anyway so the same trigger doesn't fire again when a device
    // registers later — keeps history consistent.
    await recordSent(db, message);
    return { delivered: false, reason: 'no devices registered' };
  }

  const tokens = devices.map((d) => d.device_token);
  const result = await fcmSend(tokens, message);

  // Prune tokens FCM tells us are dead so we stop trying them.
  if (result.invalidTokens.length > 0) {
    for (const t of result.invalidTokens) {
      await db.run('DELETE FROM push_devices WHERE device_token = ?', t).catch(() => {});
    }
  }

  await recordSent(db, message);
  return {
    delivered: result.ok,
    reason: result.ok ? undefined : result.reason ?? 'FCM not configured or send failed',
    deviceCount: devices.length,
  };
}

async function recordSent(db: Db, m: PushMessage): Promise<void> {
  await db.run(
    'INSERT INTO push_events (event_key, category, title, body, data_json) VALUES (?, ?, ?, ?, ?)',
    m.eventKey, m.category, m.title, m.body, m.data ? JSON.stringify(m.data) : null,
  ).catch(() => { /* unique constraint — someone else won the race, fine */ });
}

type FcmResult = { ok: boolean; reason?: string; invalidTokens: string[] };

// Lazy singleton — firebase-admin only loads (and only initialises an App)
// once, on the first send. `null` means "we tried and there's no credential
// or it's malformed"; a real messaging instance means we're ready to send.
let fcmMessaging: unknown | null | undefined = undefined;

async function getFcmMessaging(): Promise<unknown | null> {
  if (fcmMessaging !== undefined) return fcmMessaging as unknown | null;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) {
    fcmMessaging = null;
    return null;
  }

  let creds: Record<string, unknown>;
  try {
    creds = JSON.parse(raw);
  } catch (err) {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON:', err);
    fcmMessaging = null;
    return null;
  }

  try {
    const admin = await import('firebase-admin');
    const app = admin.apps.length
      ? admin.apps[0]!
      : admin.initializeApp({ credential: admin.credential.cert(creds as never) });
    fcmMessaging = admin.messaging(app as never);
    return fcmMessaging;
  } catch (err) {
    console.error('[push] firebase-admin init failed:', err);
    fcmMessaging = null;
    return null;
  }
}

async function fcmSend(tokens: string[], message: PushMessage): Promise<FcmResult> {
  const messaging = await getFcmMessaging();
  if (!messaging) {
    return { ok: false, reason: 'FCM not configured', invalidTokens: [] };
  }
  if (tokens.length === 0) {
    return { ok: true, invalidTokens: [] };
  }

  try {
    // FCM requires every value under `data` to be a string, so serialise
    // whatever the caller sends. The client's foreground handler uses this
    // for deep-linking. When the caller passes NO data, we send a
    // notification-only message — Capacitor's MessagingService treats
    // "notification + non-empty data" as a data message and delegates to
    // the JS layer instead of building the system-tray notification, which
    // is what silently swallowed our production sends even though FCM
    // reported success. Notification-only messages, on the other hand, are
    // displayed by the OS directly (same path Firebase Console uses).
    const hasData = message.data && Object.keys(message.data).length > 0;
    const dataStrings: Record<string, string> = {};
    if (hasData) {
      for (const [k, v] of Object.entries(message.data!)) {
        dataStrings[k] = typeof v === 'string' ? v : String(v);
      }
      // Duplicate the notification content into data so the foreground
      // handler still has it — only when we already have a data payload.
      dataStrings.pushTitle = message.title;
      dataStrings.pushBody = message.body;
      dataStrings.pushCategory = message.category;
    }

    // Minimal payload — matches what Firebase Console's "Send test message"
    // fires, which we've confirmed reaches the device. Once this proves the
    // pipeline works end-to-end, we can layer android-specific options back
    // on incrementally.
    const payload: Record<string, unknown> = {
      tokens,
      notification: { title: message.title, body: message.body },
    };
    if (hasData) {
      payload.data = dataStrings;
      // Android priority only matters when we've got a data component;
      // notification-only messages already get high priority by default.
      payload.android = { priority: 'high' as const };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res: any = await (messaging as any).sendEachForMulticast(payload);

    // Log per-response outcomes so a "successCount: 1" that never lights up
    // the tray is diagnosable from the Render logs.
    const successCount = res?.successCount ?? 0;
    const failureCount = res?.failureCount ?? 0;
    console.log(
      `[push] FCM sendEachForMulticast: success=${successCount} failure=${failureCount} tokens=${tokens.length}`,
    );
    if (Array.isArray(res?.responses)) {
      res.responses.forEach((r: { success: boolean; messageId?: string; error?: { code?: string; message?: string } }, i: number) => {
        if (r.success) {
          console.log(`[push]   [${i}] ok messageId=${r.messageId ?? '(none)'}`);
        } else {
          console.warn(`[push]   [${i}] FAIL code=${r.error?.code ?? '?'} msg=${r.error?.message ?? '?'}`);
        }
      });
    }

    const invalidTokens: string[] = [];
    if (Array.isArray(res?.responses)) {
      res.responses.forEach((r: { success: boolean; error?: { code?: string } }, i: number) => {
        if (r.success) return;
        const code = r.error?.code ?? '';
        // These codes mean the token will never work again — safe to drop.
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token' ||
          code === 'messaging/invalid-argument'
        ) {
          invalidTokens.push(tokens[i]);
        }
      });
    }
    return { ok: successCount > 0, invalidTokens };
  } catch (err) {
    console.error('[push] FCM send failed:', err);
    return { ok: false, reason: 'FCM send failed', invalidTokens: [] };
  }
}
