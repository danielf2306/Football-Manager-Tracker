import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   useFetch — tiny GET hook used by v2 views.

   The monolithic App.tsx mostly uses bare fetch + useState/useEffect.
   We don't want to drag in a full data-layer library yet, so this gives
   v2 a typed wrapper with loading / error / refetch in one place.
   ────────────────────────────────────────────────────────────────────── */

export type FetchState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
};

// Tiny module-scope cache. Lets us paint cached data instantly on re-open
// (e.g. re-opening the same Player Profile sheet) while still re-validating
// in the background, so users don't sit on a "Loading…" placeholder for
// data we've already seen this session.
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Warm the cache for a URL without subscribing. Safe to call repeatedly —
 * de-duplicates concurrent requests and is a no-op once cached. Use it on
 * hover/touchstart of a trigger so the data is already there when the
 * user actually clicks.
 */
export function prefetchFetch(url: string): void {
  if (cache.has(url) || inflight.has(url)) return;
  const p = fetch(url)
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = await r.json();
      cache.set(url, json);
      return json;
    })
    .catch(() => {
      /* swallow — the real useFetch call will surface the error */
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, p);
}

export function useFetch<T>(url: string | null): FetchState<T> {
  const cached = url !== null ? (cache.get(url) as T | undefined) : undefined;
  const [data, setData] = React.useState<T | null>(cached ?? null);
  const [loading, setLoading] = React.useState<boolean>(url !== null && cached === undefined);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);

  React.useEffect(() => {
    if (url === null) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    const hit = cache.get(url) as T | undefined;
    if (hit !== undefined) {
      setData(hit);
      setLoading(false);
      setError(null);
      return;
    }
    setData(null);
    setLoading(true);
    setError(null);
    // Reuse an in-flight prefetch if one is already running for this URL.
    const existing = inflight.get(url) as Promise<T> | undefined;
    const p = existing ?? fetchAndCache<T>(url);
    p.then((json) => {
      if (!cancelled) {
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
  }, [url, nonce]);

  const refetch = React.useCallback(() => {
    if (url !== null) {
      cache.delete(url);
      inflight.delete(url);
    }
    setNonce((n) => n + 1);
  }, [url]);
  return { data, loading, error, refetch };
}

function fetchAndCache<T>(url: string): Promise<T> {
  const p = fetch(url)
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as T;
      cache.set(url, json);
      return json;
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, p);
  return p;
}
