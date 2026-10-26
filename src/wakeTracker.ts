/* ──────────────────────────────────────────────────────────────────────────
   wakeTracker — who keeps the Render server awake.

   Render's free instance sleeps after 15 minutes without an inbound
   request and counts every awake hour against the workspace's 750 a
   month. Every request is tallied here by source — the plugin, the app in
   a browser (and its 10-second live refresh), an uptime monitor, GitHub
   Actions, bots — into 15-minute slots, and every process start is logged
   with the request that came first (who woke it).

   A slot counts as awake when it, or the slot before it, had a request
   (the instance lingers up to 15 minutes after the last one); each awake
   slot is credited to the sources seen in those two slots. The slots kept
   awake by nobody but a monitor or a bot are the hours you could save.
   Pure; tested in wakeTracker.test.ts. Persisted as one app_config row.
   ────────────────────────────────────────────────────────────────────── */

export type WakeSource =
  | 'plugin' | 'app-live-refresh' | 'app' | 'uptime-monitor' | 'github-actions' | 'render' | 'bot' | 'other';

export const WAKE_SOURCE_LABEL: Record<WakeSource, string> = {
  plugin: 'In-game plugin',
  'app-live-refresh': 'App open (live refresh)',
  app: 'App in a browser',
  'uptime-monitor': 'Uptime monitor / scripted ping',
  'github-actions': 'GitHub Actions (daily reminder)',
  render: 'Render',
  bot: 'Bots & link previews',
  other: 'Other',
};

/** Sources that are a person using the app — the hours worth paying for. */
export const USER_SOURCES: ReadonlySet<WakeSource> = new Set(['plugin', 'app-live-refresh', 'app']);

const MONITOR_UA = /uptimerobot|cron-job|betteruptime|better ?stack|pingdom|statuscake|freshping|hetrix|uptime|monitor|healthcheck|keep-?alive|kaffeine/i;
const SCRIPT_UA = /^(curl|wget|python|go-http-client|axios|node-fetch|undici|node|okhttp|java|libwww|httpie|powershell)/i;
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|skype|embedly/i;

export function classifyRequest(path: string, userAgent: string | null | undefined): WakeSource {
  const ua = String(userAgent ?? '');
  if (/FMTrackerBridge/i.test(ua)) return 'plugin';
  if (path.startsWith('/api/plugin/activity/latest')) return 'app-live-refresh';
  if (path.startsWith('/push-tick')) return 'github-actions';
  if (/render/i.test(ua) && !/mozilla/i.test(ua)) return 'render';
  if (MONITOR_UA.test(ua)) return 'uptime-monitor';
  if (BOT_UA.test(ua)) return 'bot';
  // A bare script hitting the health endpoints is a ping somebody set up.
  if ((!ua || SCRIPT_UA.test(ua)) && /^\/api\/(keepalive|version)\b/.test(path)) return 'uptime-monitor';
  if (/mozilla/i.test(ua)) return 'app';
  return 'other';
}

export interface WakeBoot {
  at: string;
  /** RENDER_GIT_COMMIT — a new one means a deploy, not a wake-up. */
  commit: string | null;
  first?: { at: string; source: WakeSource; path: string; agent: string };
}

export interface WakeAgent { agent: string; source: WakeSource; count: number; lastAt: string; path: string }

export interface WakeLog {
  version: 1;
  boots: WakeBoot[];
  /** "2026-10-26T18:15" (UTC, 15-minute slot) → source → requests. */
  slots: Record<string, Partial<Record<WakeSource, number>>>;
  /** "source|User-Agent" (cut to 120 chars) → the non-app callers — who exactly. */
  agents: Record<string, WakeAgent>;
}

export const SLOT_MS = 15 * 60_000;
const KEEP_DAYS = 8;
const KEEP_BOOTS = 80;
const KEEP_AGENTS = 40;

export const emptyWakeLog = (): WakeLog => ({ version: 1, boots: [], slots: {}, agents: {} });

export function slotKey(at: Date): string {
  return new Date(Math.floor(at.getTime() / SLOT_MS) * SLOT_MS).toISOString().slice(0, 16);
}

const agentKey = (ua: string) => (ua.trim() || '(no user agent)').slice(0, 120);

export function recordBoot(log: WakeLog, at: Date, commit: string | null): void {
  log.boots.push({ at: at.toISOString(), commit });
  if (log.boots.length > KEEP_BOOTS) log.boots.splice(0, log.boots.length - KEEP_BOOTS);
}

export function recordRequest(log: WakeLog, at: Date, path: string, userAgent: string | null | undefined): WakeSource {
  const source = classifyRequest(path, userAgent);
  const slot = (log.slots[slotKey(at)] ??= {});
  slot[source] = (slot[source] ?? 0) + 1;
  const boot = log.boots[log.boots.length - 1];
  if (boot && !boot.first) boot.first = { at: at.toISOString(), source, path: path.slice(0, 80), agent: agentKey(String(userAgent ?? '')) };
  if (source !== 'app' && source !== 'app-live-refresh') {
    const agent = agentKey(String(userAgent ?? ''));
    const k = `${source}|${agent}`;
    const a = log.agents[k] ?? { agent, source, count: 0, lastAt: '', path: '' };
    a.count++;
    a.lastAt = at.toISOString();
    a.path = path.slice(0, 80);
    log.agents[k] = a;
  }
  return source;
}

/** Drops slots older than KEEP_DAYS and the least recent agents. */
export function pruneWakeLog(log: WakeLog, now: Date): void {
  const cutoff = slotKey(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
  for (const k of Object.keys(log.slots)) if (k < cutoff) delete log.slots[k];
  const agents = Object.entries(log.agents).sort((a, b) => b[1].lastAt.localeCompare(a[1].lastAt));
  if (agents.length > KEEP_AGENTS) log.agents = Object.fromEntries(agents.slice(0, KEEP_AGENTS));
}

/** The stored log plus what this process tallied before it was loaded. */
export function mergeWakeLogs(stored: WakeLog | null, fresh: WakeLog): WakeLog {
  if (!stored || stored.version !== 1) return fresh;
  const out: WakeLog = { version: 1, boots: [...stored.boots, ...fresh.boots], slots: { ...stored.slots }, agents: { ...stored.agents } };
  for (const [k, s] of Object.entries(fresh.slots)) {
    const slot = (out.slots[k] = { ...(out.slots[k] ?? {}) });
    for (const [src, n] of Object.entries(s)) slot[src as WakeSource] = (slot[src as WakeSource] ?? 0) + (n ?? 0);
  }
  for (const [k, a] of Object.entries(fresh.agents)) {
    const prev = out.agents[k];
    out.agents[k] = prev ? { ...a, count: prev.count + a.count } : a;
  }
  if (out.boots.length > KEEP_BOOTS) out.boots = out.boots.slice(-KEEP_BOOTS);
  return out;
}

export interface WakeDay {
  date: string;
  awakeHours: number;
  /** Awake hours with no user at all — only monitors, bots, Render, … */
  idleHours: number;
  bySource: Partial<Record<WakeSource, number>>;
}

export interface WakeSummary {
  days: WakeDay[];
  /** Hours each source was present in (a slot can credit several). */
  bySource: Array<{ source: WakeSource; label: string; hours: number; requests: number }>;
  awakeHours: number;
  idleHours: number;
  boots: Array<WakeBoot & { kind: 'deploy' | 'wake' | 'start' }>;
  agents: WakeAgent[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeWakeLog(log: WakeLog, now: Date): WakeSummary {
  const keys = Object.keys(log.slots).sort();
  const days = new Map<string, WakeDay>();
  const srcHours = new Map<WakeSource, number>();
  const srcRequests = new Map<WakeSource, number>();
  let awake = 0;
  let idle = 0;
  if (keys.length > 0) {
    const first = new Date(`${keys[0]}:00Z`).getTime();
    const last = Math.min(now.getTime(), new Date(`${keys[keys.length - 1]}:00Z`).getTime() + SLOT_MS);
    for (let t = first; t <= last; t += SLOT_MS) {
      const here = log.slots[slotKey(new Date(t))] ?? {};
      const before = log.slots[slotKey(new Date(t - SLOT_MS))] ?? {};
      const sources = new Set([...Object.keys(here), ...Object.keys(before)] as WakeSource[]);
      if (sources.size === 0) continue;
      const day = new Date(t).toISOString().slice(0, 10);
      const d = days.get(day) ?? { date: day, awakeHours: 0, idleHours: 0, bySource: {} };
      d.awakeHours += 0.25;
      awake += 0.25;
      const userPresent = [...sources].some((s) => USER_SOURCES.has(s));
      if (!userPresent) { d.idleHours += 0.25; idle += 0.25; }
      for (const s of sources) {
        d.bySource[s] = (d.bySource[s] ?? 0) + 0.25;
        srcHours.set(s, (srcHours.get(s) ?? 0) + 0.25);
      }
      days.set(day, d);
    }
    for (const s of Object.values(log.slots)) {
      for (const [src, n] of Object.entries(s)) srcRequests.set(src as WakeSource, (srcRequests.get(src as WakeSource) ?? 0) + (n ?? 0));
    }
  }
  let prevCommit: string | null | undefined;
  const boots = log.boots.map((b) => {
    const kind: 'deploy' | 'wake' | 'start' = prevCommit === undefined ? 'start' : b.commit && b.commit !== prevCommit ? 'deploy' : 'wake';
    prevCommit = b.commit;
    return { ...b, kind };
  }).reverse();
  return {
    days: [...days.values()].map((d) => ({ ...d, awakeHours: round2(d.awakeHours), idleHours: round2(d.idleHours) })).reverse(),
    bySource: [...srcHours.entries()]
      .map(([source, hours]) => ({ source, label: WAKE_SOURCE_LABEL[source], hours: round2(hours), requests: srcRequests.get(source) ?? 0 }))
      .sort((a, b) => b.hours - a.hours),
    awakeHours: round2(awake),
    idleHours: round2(idle),
    boots,
    agents: Object.values(log.agents).sort((a, b) => b.count - a.count),
  };
}
