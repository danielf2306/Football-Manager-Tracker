import * as React from 'react';
import { refreshAllFetches } from './useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   usePluginLiveRefresh — what the in-game plugin sends (INS on a report,
   a table, the schedule) shows up without reloading the app.

   While the app is open and visible it polls /api/plugin/activity/latest
   (a marker that moves whenever the plugin brought something in) and, when
   the marker moves, re-fetches what's on screen (refreshAllFetches) and
   nudges PushCenter like an upload does. Hidden tabs don't poll; coming
   back checks at once.
   ────────────────────────────────────────────────────────────────────── */

const EVERY_MS = 10_000;

export function usePluginLiveRefresh(): void {
  React.useEffect(() => {
    let last: string | null = null;
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/api/plugin/activity/latest');
        if (!r.ok) return;
        const { version } = await r.json() as { version?: string };
        if (typeof version !== 'string') return;
        if (last !== null && version !== last) {
          refreshAllFetches();
          window.dispatchEvent(new CustomEvent('fm-match-updated', { detail: { source: 'plugin' } }));
        }
        last = version;
      } catch { /* offline / locked — try again next tick */ }
    };
    void check();
    const timer = window.setInterval(check, EVERY_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
