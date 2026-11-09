/* ──────────────────────────────────────────────────────────────────────────
   requestTiming — where a plugin request's time goes.

   The plugin routes run inside runWithTiming(); the database wrapper and
   sendPush add their time to the running request's tally (timed()), so a
   request knows how long it spent on the database and on pushes without
   passing anything around. The plugin stamps each send with the moment the
   screen was captured (capturedAt), which gives the wait before it reached
   the server. summarizeTiming / describeTiming are pure and tested.
   ────────────────────────────────────────────────────────────────────── */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Tally {
  startedAt: number;
  dbMs: number;
  dbQueries: number;
  pushMs: number;
  pushes: number;
  /** The pushes this request actually sent (not muted / deduped) — the
   *  plugin shows them as in-game pop-ups (src/gamePanel.ts gameToasts). */
  fired: Array<{ category: string; title: string; body: string }>;
}

const store = new AsyncLocalStorage<Tally>();

export function newTally(now = Date.now()): Tally {
  return { startedAt: now, dbMs: 0, dbQueries: 0, pushMs: 0, pushes: 0, fired: [] };
}

export function runWithTiming<T>(tally: Tally, fn: () => T): T {
  return store.run(tally, fn);
}

/** Times `fn` into the running request's tally, if there is one. */
export async function timed<T>(kind: 'db' | 'push', fn: () => Promise<T>): Promise<T> {
  const t = store.getStore();
  if (!t) return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    const ms = performance.now() - start;
    if (kind === 'db') { t.dbMs += ms; t.dbQueries++; } else { t.pushMs += ms; t.pushes++; }
  }
}

/** Notes a push the running request sent, if there is a tally. */
export function noteFiredPush(p: { category: string; title: string; body: string }): void {
  store.getStore()?.fired.push({ category: p.category, title: p.title, body: p.body });
}

export interface RequestTiming {
  /** On the server, start to answer. */
  serverMs: number;
  /** Of which on the database (pushes' own queries included). */
  dbMs: number;
  dbQueries: number;
  /** Of which sending pushes. */
  pushMs: number;
  pushes: number;
  /** From the screen's capture in the game to the server receiving it —
   *  the plugin's queue plus the trip; null without a capturedAt. */
  waitMs: number | null;
}

export function summarizeTiming(t: Tally, capturedAt: unknown, now = Date.now()): RequestTiming {
  const captured = typeof capturedAt === 'string' ? Date.parse(capturedAt) : NaN;
  const wait = Number.isFinite(captured) ? t.startedAt - captured : NaN;
  return {
    serverMs: Math.round(now - t.startedAt),
    dbMs: Math.round(t.dbMs),
    dbQueries: t.dbQueries,
    pushMs: Math.round(t.pushMs),
    pushes: t.pushes,
    // A PC clock a little ahead of the server's would read negative.
    waitMs: Number.isFinite(wait) ? Math.max(0, Math.round(wait)) : null,
  };
}

const secs = (ms: number) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);

/** "⏱ 2.4 s on the server — database 1.6 s (85 queries), pushes 0.6 s (2) · 3.1 s before it arrived". */
export function describeTiming(t: RequestTiming | null | undefined): string | null {
  if (!t || typeof t.serverMs !== 'number') return null;
  const parts = [`database ${secs(t.dbMs)} (${t.dbQueries} ${t.dbQueries === 1 ? 'query' : 'queries'})`];
  if (t.pushes > 0) parts.push(`pushes ${secs(t.pushMs)} (${t.pushes})`);
  const wait = t.waitMs != null ? ` · ${secs(t.waitMs)} before it arrived` : '';
  return `⏱ ${secs(t.serverMs)} on the server — ${parts.join(', ')}${wait}`;
}
