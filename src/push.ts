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

  const fcmOk = await fcmSend(devices.map((d) => d.device_token), message);
  await recordSent(db, message);
  return {
    delivered: fcmOk,
    reason: fcmOk ? undefined : 'FCM not configured or send failed',
    deviceCount: devices.length,
  };
}

async function recordSent(db: Db, m: PushMessage): Promise<void> {
  await db.run(
    'INSERT INTO push_events (event_key, category, title, body, data_json) VALUES (?, ?, ?, ?, ?)',
    m.eventKey, m.category, m.title, m.body, m.data ? JSON.stringify(m.data) : null,
  ).catch(() => { /* unique constraint — someone else won the race, fine */ });
}

/** Placeholder — real FCM send lives here once firebase-admin is wired. */
async function fcmSend(_tokens: string[], _message: PushMessage): Promise<boolean> {
  // Once FIREBASE_SERVICE_ACCOUNT_JSON is set, this will:
  //   1. Init firebase-admin (lazy, once).
  //   2. Call messaging.sendEachForMulticast({ tokens, notification, data }).
  //   3. Prune tokens the response marks as UNREGISTERED / INVALID_ARGUMENT.
  // Until then, no-op so the endpoint surface can ship.
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return false;
  return false;
}
