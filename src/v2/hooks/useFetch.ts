import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   useFetch — tiny GET hook used by v2 views.

   The monolithic App.tsx mostly uses bare fetch + useState/useEffect.
   We don't want to drag in a full data-layer library yet, so this gives
   v2 a typed wrapper with loading / error / refetch in one place.

   Persistent (stale-while-revalidate) caching: pass `persistKey` to mirror
   the response into localStorage. Subsequent page loads paint the previous
   session's data instantly while a fresh fetch runs in the background, so
   the Dashboard no longer hangs on "Loading…" while the server warms up.
   ────────────────────────────────────────────────────────────────────── */

export type FetchState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
};

export type FetchOptions = {
  /**
   * When set, the response is mirrored to localStorage under this key and
   * read back on the next mount for an instant first paint (stale-while-
   * revalidate). Skip this for fast endpoints — the synchronous JSON parse
   * costs more than the saved round-trip.
   */
  persistKey?: string;
};

// Tiny module-scope cache. Lets us paint cached data instantly on re-open
// (e.g. re-opening the same Player Profile sheet) while still re-validating
// in the background, so users don't sit on a "Loading…" placeholder for
// data we've already seen this session.
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
// Per-URL generation counter: tracks freshness of each URL independently so
// concurrent fetches for different URLs don't invalidate each other's cache.
const urlGen = new Map<string, number>();
let genSeq = 0;

function nextGen(url: string): number {
  const g = ++genSeq;
  urlGen.set(url, g);
  return g;
}

function isCurrentGen(url: string, gen: number): boolean {
  return urlGen.get(url) === gen;
}

const PERSIST_PREFIX = 'fm-v10-cache:';

function readPersisted<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PERSIST_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writePersisted<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PERSIST_PREFIX + key, JSON.stringify(value));
  } catch {
    /* quota / private mode — fall back to in-memory only */
  }
}

/**
 * Warm the cache for a URL without subscribing. Safe to call repeatedly —
 * de-duplicates concurrent requests and is a no-op once cached. Use it on
 * hover/touchstart of a trigger so the data is already there when the
 * user actually clicks.
 */
export function prefetchFetch(url: string): void {
  if (cache.has(url) || inflight.has(url)) return;
  const gen = nextGen(url);
  const p = fetch(url)
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = await r.json();
      if (isCurrentGen(url, gen)) cache.set(url, json);
      return json;
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, p);
  p.catch(() => {});
}

export function useFetch<T>(url: string | null, options?: FetchOptions): FetchState<T> {
  const persistKey = options?.persistKey ?? null;
  // First, in-memory cache; if missing, fall back to localStorage so a fresh
  // page load still gets an instant paint instead of staring at a spinner.
  const initial: T | null =
    url !== null
      ? ((cache.get(url) as T | undefined) ?? (persistKey ? readPersisted<T>(persistKey) : null))
      : null;
  const [data, setData] = React.useState<T | null>(initial);
  // We're never "loading" when we have something to paint — we revalidate
  // in the background instead.
  const [loading, setLoading] = React.useState<boolean>(url !== null && initial === null);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);

  // Synchronously reset state when url changes so we never render stale data
  // from the previous URL before the effect fires.
  const [prevUrl, setPrevUrl] = React.useState(url);
  if (url !== prevUrl) {
    setPrevUrl(url);
    const cached: T | null = url !== null
      ? ((cache.get(url) as T | undefined) ?? (persistKey ? readPersisted<T>(persistKey) : null))
      : null;
    setData(cached);
    setLoading(url !== null && cached === null);
    setError(null);
  }

  React.useEffect(() => {
    if (url === null) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    // In-memory hit → instant paint, still revalidate in case the cache is
    // stale within this session (e.g. another fetch updated it).
    const memHit = cache.get(url) as T | undefined;
    const persisted = persistKey ? readPersisted<T>(persistKey) : null;
    if (memHit !== undefined) {
      setData(memHit);
      setLoading(false);
      setError(null);
    } else if (persisted !== null) {
      setData(persisted);
      // Don't flag loading: we have *something* to render. The fresh
      // response will overwrite it transparently when it arrives.
      setLoading(false);
      setError(null);
    } else {
      setData(null);
      setLoading(true);
      setError(null);
    }
    // Reuse an in-flight prefetch if one is already running for this URL.
    const existing = inflight.get(url) as Promise<T> | undefined;
    const gen = nextGen(url);
    const p = existing ?? fetchAndCache<T>(url, gen);
    p.then((json) => {
      if (!cancelled) {
        if (persistKey) writePersisted(persistKey, json);
        setData(json);
        setLoading(false);
      }
    }).catch((e: Error) => {
      if (!cancelled) {
        setError(e.message);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url, nonce, persistKey]);

  const refetch = React.useCallback(() => {
    if (url !== null) {
      cache.delete(url);
      inflight.delete(url);
      nextGen(url);
    }
    if (persistKey) {
      try {
        localStorage.removeItem(PERSIST_PREFIX + persistKey);
      } catch {
        /* ignore */
      }
    }
    setNonce((n) => n + 1);
  }, [url, persistKey]);
  return { data, loading, error, refetch };
}

function fetchAndCache<T>(url: string, gen: number): Promise<T> {
  const p = fetch(url)
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as T;
      if (isCurrentGen(url, gen)) cache.set(url, json);
      return json;
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, p);
  return p;
}
