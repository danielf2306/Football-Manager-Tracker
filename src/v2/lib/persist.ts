/* ──────────────────────────────────────────────────────────────────────────
   persistLocal — write a small, important value (a user setting) to
   localStorage even when the stale-while-revalidate fetch cache has filled the
   quota. On a QuotaExceededError the bulky `fm-v10-cache:` entries are evicted
   (they're disposable — re-fetched on demand) and the write is retried, so a
   user's theme / density / pitch / advanced / ball choices ALWAYS stick.
   ────────────────────────────────────────────────────────────────────── */

const CACHE_PREFIX = 'fm-v10-cache:';

export function persistLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    return;
  } catch {
    // Most likely the fetch cache exhausted the quota — fall through to evict.
  }
  try {
    const cacheKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) cacheKeys.push(k);
    }
    for (const k of cacheKeys) localStorage.removeItem(k);
    localStorage.setItem(key, value);
  } catch {
    /* private mode / storage disabled — nothing more we can do */
  }
}
