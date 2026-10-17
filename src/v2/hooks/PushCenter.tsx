import * as React from 'react';
import { isNativeApp } from '../lib/pushClient';

/* ──────────────────────────────────────────────────────────────────────────
   PushCenter — the app-side home for push notifications.

   Fetches recent events from /api/push/history, keeps them fresh, and
   listens to the `fm-push-received` window event that pushClient fires
   whenever a real FCM message lands on the device. Newly-received pushes
   are dropped onto the head of the feed and shown as an in-app pop-up
   banner that Motion-in from the top for a beat.

   Consumers use two hooks:
     - `usePushCenter()` reads the list, the unread count, and gets a
       `markAllSeen()` that clears the pill.
     - `usePushPops()` gives the animated banner component the current
       queue of in-app pop-ups + a `dismiss` for each one.
   ────────────────────────────────────────────────────────────────────── */

export type PushSeverity = 'critical' | 'regular';

export interface PushHistoryItem {
  id: number;
  eventKey: string;
  category: string;
  title: string;
  body: string;
  data: unknown;
  teamColor: string | null;
  severity: PushSeverity;
  seenAt: string | null;
  resolvedAt: string | null;
  sentAt: string;
  /** Sticky rows (missing_opponent_formation) stay in the bell until the
   *  underlying data is fixed — they ignore the "mark all seen" sweep. */
  sticky: boolean;
}

interface PushHistoryResponse {
  items: PushHistoryItem[];
  unread: number;
}

interface PushPop {
  /** Local id — timestamp is fine; the banner queue is small. */
  id: number;
  title: string;
  body: string;
  teamColor: string | null;
}

interface PushCenterCtx {
  items: PushHistoryItem[];
  unread: number;
  loading: boolean;
  refresh: () => Promise<void>;
  markAllSeen: () => Promise<void>;
  /** Delete every non-sticky notification from history. Sticky rows
   *  (missing_opponent_formation) stay because they point at unresolved
   *  data problems the user still needs to fix. */
  clearAll: () => Promise<void>;
  pops: PushPop[];
  dismissPop: (id: number) => void;
}

const Ctx = React.createContext<PushCenterCtx | null>(null);

// 2-minute poll (up from 60 s) with a hard pause while the tab is hidden —
// a background tab was costing us ~30 CU-hours/month on Neon by never letting
// the Postgres compute idle below its 5-minute scale-to-zero threshold.
// The push center is a nice-to-have, not real-time, so the extra 60 s of
// latency on a new push notification is fine.
const REFRESH_INTERVAL_MS = 120_000;
const POP_TTL_MS = 6_500;
const MAX_POPS = 3;

export function PushCenterProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<PushHistoryItem[]>([]);
  const [unread, setUnread] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [pops, setPops] = React.useState<PushPop[]>([]);

  // Highest push_events row id we've already surfaced. New rows above
  // this line get an in-app pop banner on the next refresh — that's how
  // the web build gets "live" pops without an FCM channel of its own.
  // The initial fetch just seeds the mark so we don't blast a banner
  // for every historical row on mount.
  const highWaterIdRef = React.useRef<number>(-1);
  const seededRef = React.useRef<boolean>(false);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch('/api/push/history?limit=100');
      if (!res.ok) return;
      const j = (await res.json()) as PushHistoryResponse;
      const items = j.items ?? [];
      setItems(items);
      setUnread(j.unread ?? 0);

      // Pop-generation from history is the WEB path — native builds get
      // their pops from the fm-push-received handler below when FCM
      // hands the notification to the JS layer. Skipping native here
      // avoids showing the same push twice on the phone.
      const maxId = items.reduce((m, it) => (it.id > m ? it.id : m), -1);
      if (!seededRef.current) {
        highWaterIdRef.current = maxId;
        seededRef.current = true;
      } else if (!isNativeApp() && maxId > highWaterIdRef.current) {
        // Fire pops for every row above the mark, in ascending id order
        // so the newest lands on top. The MAX_POPS cap on setPops handles
        // the case where a large batch (say a bulk upload firing several
        // triggers) lands between refreshes.
        const fresh = items
          .filter((it) => it.id > highWaterIdRef.current)
          .sort((a, b) => a.id - b.id);
        if (fresh.length > 0) {
          const now = Date.now();
          const nextPops: PushPop[] = fresh.map((it, i) => ({
            id: now + i,
            title: it.title,
            body: it.body,
            teamColor: it.teamColor,
          }));
          setPops((prev) => [...prev, ...nextPops].slice(-MAX_POPS));
        }
        highWaterIdRef.current = maxId;
      } else if (maxId > highWaterIdRef.current) {
        // Native path — still advance the mark so a later web-only run
        // (unlikely, but possible in a shared browser) doesn't re-pop.
        highWaterIdRef.current = maxId;
      }
    } catch { /* offline — keep prior feed */ }
    finally {
      setLoading(false);
    }
  }, []);

  const markAllSeen = React.useCallback(async () => {
    // Optimistically flip every non-sticky row to seen; sticky rows keep
    // their state (they'll only clear when the underlying data is fixed).
    setItems((prev) => {
      const next = prev.map((it) => (it.seenAt || it.sticky ? it : { ...it, seenAt: new Date().toISOString() }));
      const remaining = next.filter((i) => (i.sticky ? !i.resolvedAt : !i.seenAt)).length;
      setUnread(remaining);
      return next;
    });
    try {
      await fetch('/api/push/history/mark-seen', { method: 'POST' });
    } catch { /* the next refresh will retry the marker */ }
  }, []);

  const clearAll = React.useCallback(async () => {
    // Optimistic drop of every non-sticky row so the sheet empties the
    // instant the user taps Clear. Sticky rows (missing_opponent_formation)
    // stay because their fix is what makes them go away, not a tap.
    setItems((prev) => {
      const next = prev.filter((it) => it.sticky);
      const remaining = next.filter((i) => (i.sticky ? !i.resolvedAt : !i.seenAt)).length;
      setUnread(remaining);
      return next;
    });
    try {
      await fetch('/api/push/history/clear', { method: 'POST' });
    } catch { /* the next refresh will retry the cleanup */ }
  }, []);

  const dismissPop = React.useCallback((id: number) => {
    setPops((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // Initial + interval fetch. The interval is paused whenever the tab is
  // hidden (iOS Safari bg tabs, phone screen off, user switched tabs on
  // desktop) and resumed with an immediate refresh when it becomes visible
  // again, so a background tab never ticks against the DB.
  React.useEffect(() => {
    let timer: number | null = null;
    const start = () => {
      if (timer != null) return;
      timer = window.setInterval(() => { void refresh(); }, REFRESH_INTERVAL_MS);
    };
    const stop = () => {
      if (timer == null) return;
      window.clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
        start();
      } else {
        stop();
      }
    };
    void refresh();
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);

  // Auto-expire each pop individually based on when it was created.
  React.useEffect(() => {
    if (pops.length === 0) return;
    const timers = pops.map((pop) => {
      const elapsed = Date.now() - pop.id;
      const remaining = Math.max(0, POP_TTL_MS - elapsed);
      return window.setTimeout(() => dismissPop(pop.id), remaining);
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [pops, dismissPop]);

  // Listen to the FCM foreground event and drive pop + refresh.
  React.useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent).detail as {
        title?: string; body?: string; teamColor?: string | null; at?: number;
      } | undefined;
      if (!detail) return;
      const pop: PushPop = {
        id: detail.at ?? Date.now(),
        title: detail.title ?? 'FM Stats Tracker',
        body: detail.body ?? '',
        teamColor: detail.teamColor ?? null,
      };
      setPops((prev) => [...prev, pop].slice(-MAX_POPS));
      // Pull the fresh row into history too.
      void refresh();
    };
    window.addEventListener('fm-push-received', handler);
    return () => window.removeEventListener('fm-push-received', handler);
  }, [refresh]);

  // A match save can resolve a sticky missing_opponent_formation push on
  // the server (and its propagated siblings). Refetch history immediately
  // so the bell + sheet drop those rows instead of waiting for the poll.
  React.useEffect(() => {
    const handler = () => { void refresh(); };
    window.addEventListener('fm-match-updated', handler);
    // Same for a player edit (a birth date clears missing_birth_date).
    window.addEventListener('fm-player-updated', handler);
    return () => {
      window.removeEventListener('fm-match-updated', handler);
      window.removeEventListener('fm-player-updated', handler);
    };
  }, [refresh]);

  const value: PushCenterCtx = React.useMemo(
    () => ({ items, unread, loading, refresh, markAllSeen, clearAll, pops, dismissPop }),
    [items, unread, loading, refresh, markAllSeen, clearAll, pops, dismissPop],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePushCenter(): PushCenterCtx {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error('usePushCenter must be used inside <PushCenterProvider>');
  return ctx;
}
