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
    } else {
      setData(null);
      setLoading(true);
    }
    setError(null);
    fetch(url)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const json = await r.json();
        if (!cancelled) {
          cache.set(url, json);
          setData(json as T);
          setLoading(false);
        }
      })
      .catch((e: Error) => {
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
    if (url !== null) cache.delete(url);
    setNonce((n) => n + 1);
  }, [url]);
  return { data, loading, error, refetch };
}
