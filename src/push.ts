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
import { timed, noteFiredPush } from './requestTiming.js';

/** The categories the UI + rule engine agree on. Kept in code (not the DB)
 *  so a mistyped category can't silently disable pushes.
 *
 *  `severity` splits the notification bell into two feeds:
 *    - `critical` — anything about players (injury / milestone / retirement /
 *      history caught), where you want to react quickly.
 *    - `regular`  — club-side achievements and reminders. Nice to see,
 *      doesn't require immediate action. */
export const PUSH_CATEGORIES = [
  {
    key: 'match_analysis_ready',
    label: 'Match analysis ready',
    description: "When the tactical breakdown you asked Claude to write finishes running.",
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'hattrick',
    label: 'Hat-tricks & braces',
    description: 'A player on your club scores three (or two) in a match.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'win_streak',
    label: 'Winning streaks',
    description: '5+ wins in a row — the season peaks and you should notice.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'losing_streak',
    label: 'Losing streaks',
    description: '3+ losses in a row — crisis alert.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'trophy_won',
    label: 'Trophies',
    description: 'A trophy row is added to a season — congratulations, saved.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'player_milestone',
    label: 'Player milestones',
    description: 'A player crosses 10 / 25 / 50 / 100 goals or 50 / 100 / 200 apps.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'club_record',
    label: 'Club records',
    description: "New biggest win, longest clean-sheet run, or points-per-game high.",
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'european_qualification',
    label: 'European qualification',
    description: 'Position in the league table locks in a UCL / UEL / UECL spot.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'relegation_threat',
    label: 'Relegation danger',
    description: 'Late in the season and you enter (or leave) the drop zone.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'stale_data_reminder',
    label: 'Upload reminders',
    description: '~14 days without a new match — nudge to keep the log up to date.',
    defaultEnabled: false,
    severity: 'regular',
  },
  {
    key: 'historical_comparison',
    label: 'History caught',
    description: 'An active player overtakes a legend in goals / apps / clean sheets.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'rival_milestone',
    label: 'Rival milestones',
    description: 'A rival club or manager you configured hits their own milestone.',
    defaultEnabled: false,
    severity: 'regular',
  },
  {
    key: 'injury',
    label: 'Injuries',
    description: "A player of yours is out injured — read from FM's Medical Centre by the in-game plugin.",
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'contract',
    label: 'Contracts',
    description: "A player's contract renewed, or running out within six months — read from the save by the in-game plugin.",
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'transfer',
    label: 'Transfers',
    description: 'A player joins or leaves the club — buy, sell, free, loan.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'club_goals_milestone',
    label: 'Club goal milestones',
    description: 'The club crosses 100 / 200 / 500 goals in a season.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'team_clean_sheet_streak',
    label: 'Clean-sheet streaks',
    description: '3+ clean sheets in a row — the defence is locked in.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'unbeaten_run',
    label: 'Unbeaten runs',
    description: '5+ matches unbeaten — every point counts.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'trophy_double_treble',
    label: 'Trophy doubles & trebles',
    description: 'Two or three trophies in a single season — historic stuff.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'goal_fest_match',
    label: 'Goal-fest wins',
    description: '5+ goals for the club in a single match — a statement day.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'save_anniversary',
    label: 'Save anniversaries',
    description: '1 / 2 / 5 years since you started this save.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'player_scoring_streak',
    label: 'Player scoring streaks',
    description: 'A player scores in 5+ matches in a row — red hot.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'youth_promotion',
    label: 'Youth debuts',
    description: 'A youth-team player makes their senior debut.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'player_retirement',
    label: 'Retirements',
    description: 'A player retires — end of an era.',
    defaultEnabled: true,
    severity: 'critical',
  },
  // ── Detected in-game by the FM26 plugin (plugin/FMTrackerBridge) ──────
  {
    key: 'plugin_match_recorded',
    label: 'Matches recorded in-game',
    description: 'The FM plugin saved a match on its own — score and scorers, no upload needed.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'plugin_needs_attention',
    label: 'In-game upload needs you',
    description: 'A match the FM plugin sent is waiting — e.g. a player name to confirm.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'super_sub',
    label: 'Super subs',
    description: 'A player off the bench scores or assists.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'player_injury',
    label: 'Injuries',
    description: 'A player is forced off injured during a match.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'red_card',
    label: 'Red cards',
    description: 'A player is sent off.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'player_story',
    label: 'Player stories',
    description: 'First ever goal for the club, scoring against a former club — moments FM calls out.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'league_table_update',
    label: 'League tables from the game',
    description: 'Your position whenever the FM plugin reads a league or UEFA league-phase table.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'upcoming_fixtures',
    label: 'Next match',
    description: 'Who you play next, whenever the FM plugin sees the fixture list change.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'squad_update',
    label: 'Squad from the game',
    description: 'New players in the squad and changed shirt numbers, whenever the FM plugin reads Squad → First Team.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'player_profile',
    label: 'Player details from the game',
    description: 'A player\'s birth date, nation, positions or shirt number, whenever the FM plugin reads his profile screen.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'player_retired',
    label: 'Former players retiring',
    description: 'When a player who played for you in a save retires — read from the save file by FM Match Data.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'european_knockouts',
    label: 'European knockouts',
    description: 'Your draw, your progress or exit in a UEFA knockout round — and who wins the final.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'opposition_repeat_scorer',
    label: 'Repeat opposition scorers',
    description: 'A player from the other side scores against you again — with his total against you.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'cup_knockouts',
    label: 'Cup draws & results',
    description: 'Your draw, your progress or exit in a domestic cup round (State Cup) — and who wins the final.',
    defaultEnabled: true,
    severity: 'regular',
  },
  {
    key: 'missing_opponent_formation',
    label: 'Missing opponent formation',
    description: 'A match landed without the opponent formation set. Stays in the bell until you fill it in.',
    defaultEnabled: true,
    severity: 'critical',
  },
  {
    key: 'missing_birth_date',
    label: 'Missing birth date',
    description: "A squad player the FM plugin read has no birth date (FM's squad screen doesn't show it). Stays in the bell until you add it.",
    defaultEnabled: true,
    severity: 'critical',
  },
] as const;

export type PushCategoryKey = (typeof PUSH_CATEGORIES)[number]['key'];
export type PushSeverity = 'critical' | 'regular';

export function severityFor(category: PushCategoryKey): PushSeverity {
  const meta = PUSH_CATEGORIES.find((c) => c.key === category);
  return (meta?.severity ?? 'regular') as PushSeverity;
}

/** "Sticky" categories keep showing in the bell as unread until the
 *  underlying data is fixed — the mark-all-seen endpoint deliberately
 *  won't clear them, and a caller-driven resolveXxxPush stamps
 *  push_events.resolved_at when the data problem goes away. Only actionable
 *  categories should live here — a hat-trick can't be "fixed", so it isn't. */
export function isStickyCategory(category: PushCategoryKey): boolean {
  return category === 'missing_opponent_formation' || category === 'missing_birth_date';
}

export type PushMessage = {
  /** Unique dedupe token (e.g. `hattrick:match:123:player:5`). */
  eventKey: string;
  category: PushCategoryKey;
  title: string;
  body: string;
  /** Optional structured payload — deep-link into a match, a player, etc. */
  data?: Record<string, string>;
  /** Optional hex colour (e.g. `#ff9800`) that Samsung's Edge Lighting will
   *  pick up, and that the in-app pop-up + history row use for accents.
   *  Callers usually pass the active tenure's team_color. */
  teamColor?: string;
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
export function sendPush(
  db: Db,
  message: PushMessage,
): Promise<{ delivered: boolean; reason?: string; deviceCount?: number }> {
  // Counted in a plugin request's timing (src/requestTiming.ts).
  return timed('push', () => sendPushNow(db, message));
}

async function sendPushNow(
  db: Db,
  message: PushMessage,
): Promise<{ delivered: boolean; reason?: string; deviceCount?: number }> {
  if (!(await isCategoryEnabled(db, message.category))) {
    return { delivered: false, reason: 'category muted' };
  }
  if (await alreadySent(db, message.eventKey)) {
    return { delivered: false, reason: 'already sent' };
  }
  noteFiredPush(message);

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
  const severity = severityFor(m.category);
  // Try the extended schema first (team_color + severity). If those columns
  // don't exist yet — Postgres will throw, SQLite will silently return the
  // "column not found" error — fall back to the old shape so an old prod
  // deploy without the migration keeps working.
  try {
    await db.run(
      'INSERT INTO push_events (event_key, category, title, body, data_json, team_color, severity) VALUES (?, ?, ?, ?, ?, ?, ?)',
      m.eventKey, m.category, m.title, m.body, m.data ? JSON.stringify(m.data) : null,
      m.teamColor ?? null, severity,
    );
    return;
  } catch { /* fall through to the legacy insert */ }
  await db.run(
    'INSERT INTO push_events (event_key, category, title, body, data_json) VALUES (?, ?, ?, ?, ?)',
    m.eventKey, m.category, m.title, m.body, m.data ? JSON.stringify(m.data) : null,
  ).catch(() => { /* unique constraint — someone else won the race, fine */ });
}

/** Only FCM answers that say the TOKEN is gone drop a device.
 *  `messaging/invalid-argument` is about the message (a field FCM won't take),
 *  not the phone — treating it as a dead token deleted the user's only device
 *  on 2026-12-05, and every push after that was recorded with no phone to
 *  reach ("no devices registered") until the app registered again. */
export function isDeadTokenError(code: string): boolean {
  return code === 'messaging/registration-token-not-registered'
    || code === 'messaging/invalid-registration-token';
}

type FcmResult = { ok: boolean; reason?: string; invalidTokens: string[] };

const PUSH_CHANNEL_ID = 'fm-stats-default';

// Lazy singleton — firebase-admin only loads (and only initialises an App)
// once, on the first send. `null` means "we tried and there's no credential
// or it's malformed"; a real messaging instance means we're ready to send.
// A shared Promise prevents concurrent callers from double-initialising.
let fcmInitPromise: Promise<unknown | null> | undefined = undefined;

async function getFcmMessaging(): Promise<unknown | null> {
  if (!fcmInitPromise) {
    fcmInitPromise = initFcm();
  }
  return fcmInitPromise;
}

async function initFcm(): Promise<unknown | null> {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) {
    return null;
  }

  let creds: Record<string, unknown>;
  try {
    creds = JSON.parse(raw);
  } catch (err) {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON:', err);
    return null;
  }

  try {
    const admin = await import('firebase-admin');
    const app = admin.apps.length
      ? admin.apps[0]!
      : admin.initializeApp({ credential: admin.credential.cert(creds as never) });
    return admin.messaging(app as never);
  } catch (err) {
    console.error('[push] firebase-admin init failed:', err);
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

    // Loop with single-token `send()` calls instead of the multicast API.
    // Firebase Console's "Send test message" also drops down to send() and
    // we know that reaches the tray on this device — so mirroring that
    // exact call rules the send() vs sendEachForMulticast distinction out
    // of the diagnostic.
    let successCount = 0;
    let failureCount = 0;
    const invalidTokens: string[] = [];

    // Normalise the team colour. Tenures store the hex in `#RRGGBB` most of
    // the time but shorthand `#RGB` and the bare hex without `#` also exist
    // in real data — accept all three and expand to the canonical form here.
    // Samsung's Edge Lighting picks up whatever ends up on
    // `android.notification.color`; a bad value silently disables it.
    const teamColor = normaliseFcmColor(message.teamColor);
    if (message.teamColor && !teamColor) {
      console.warn(`[push] teamColor ${JSON.stringify(message.teamColor)} did not normalise to #RRGGBB`);
    }
    if (teamColor) console.log(`[push] using teamColor=${teamColor}`);

    // Always stamp teamColor + title/body/category into `data` — our native
    // FMMessagingService (on the APK build) reads them from there to build
    // a MessagingStyle notification that Samsung's One UI actually paints
    // in colour. It's safe to send `data` alongside `notification` because
    // the custom service overrides the plugin's default swallow-when-data
    // behaviour by extending it and building its own tray notification.
    if (teamColor) dataStrings.teamColor = teamColor;
    dataStrings.pushTitle = message.title;
    dataStrings.pushBody = message.body;
    dataStrings.pushCategory = message.category;
    const hasAnyData = Object.keys(dataStrings).length > 0;

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const androidNotification: Record<string, unknown> = {
        channelId: PUSH_CHANNEL_ID,
        // Point at the monochrome silhouette the APK build ships as
        // `drawable/ic_push_notification`. Android tints the small icon
        // with `color` ONLY when the drawable is a white-on-transparent
        // silhouette — a full-colour bitmap keeps its own palette and
        // shows up grey. AndroidManifest also declares this as the
        // default_notification_icon so the plugin picks it up when a
        // message arrives without an explicit icon.
        icon: 'ic_push_notification',
        // Escalate to a heads-up notification so Samsung's Edge Lighting
        // treats it as important enough to glow the screen edges.
        // notification_priority is the per-message override; without it
        // Samsung sometimes falls back to a "silent" render even when the
        // channel importance is HIGH.
        notificationPriority: 'PRIORITY_MAX',
        visibility: 'PUBLIC',
        defaultSound: true,
        defaultVibrateTimings: true,
      };
      if (teamColor) {
        androidNotification.color = teamColor;
        androidNotification.lightSettings = {
          color: teamColor,
          lightOnDurationMillis: 1000,
          lightOffDurationMillis: 1000,
        };
      }
      // Deliberately NOT setting `notification.image` any more. When it's
      // set, FCM has to fetch the URL before delivering the message, and
      // on Render's free-tier cold start that can add 30+ seconds — the
      // whole reason Samsung "delayed until you open the app". Samsung
      // One UI 8.5 doesn't render the accent tint from `notification.image`
      // for third-party apps anyway (we confirmed that empirically), so
      // dropping it costs us nothing visible and gets us real-time
      // delivery back.
      const singleMessage: Record<string, unknown> = {
        token,
        notification: { title: message.title, body: message.body },
        android: {
          // FCM message priority — the ONE flag Google uses to decide
          // whether to wake the device from doze mode. 'high' forces
          // real-time delivery; 'normal' (default) is best-effort and
          // Samsung's aggressive battery management delays it.
          priority: 'high' as const,
          // Allow delivery while the device is booted-locked (before the
          // user unlocks after a reboot). Costs nothing when the phone is
          // already unlocked and helps first push after a restart.
          directBootOk: true,
          // Cap message freshness at ~24h. Notifications that couldn't be
          // delivered inside a day are almost certainly stale anyway, and
          // capping the TTL means Samsung's queue doesn't hold onto old
          // messages for the full 4-week FCM default.
          ttl: 86_400_000,
          notification: androidNotification,
        },
      };
      if (hasAnyData) {
        singleMessage.data = dataStrings;
      }
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const messageId: string = await (messaging as any).send(singleMessage);
        successCount++;
        console.log(`[push] FCM send [${i}] ok messageId=${messageId}`);
      } catch (err) {
        failureCount++;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const code = (err as any)?.code ?? '';
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const msg = (err as any)?.message ?? String(err);
        console.warn(`[push] FCM send [${i}] FAIL code=${code} msg=${msg}`);
        if (isDeadTokenError(code)) invalidTokens.push(token);
      }
    }
    console.log(
      `[push] FCM send loop: success=${successCount} failure=${failureCount} tokens=${tokens.length}`,
    );
    return { ok: successCount > 0, invalidTokens };
  } catch (err) {
    console.error('[push] FCM send failed:', err);
    return { ok: false, reason: 'FCM send failed', invalidTokens: [] };
  }
}

/** Accept `#RRGGBB`, `#RGB`, or the bare hex without a `#`, and return the
 *  canonical `#RRGGBB` FCM (and Samsung Edge Lighting) expect. Rejects
 *  everything else, including `rgb(…)`, HSL, and CSS variable references. */
function normaliseFcmColor(input: string | null | undefined): string | null {
  if (!input || typeof input !== 'string') return null;
  const raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const [r, g, b] = raw;
    return `#${(r + r + g + g + b + b).toUpperCase()}`;
  }
  return null;
}
