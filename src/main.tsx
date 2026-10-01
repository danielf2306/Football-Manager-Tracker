import React, {StrictMode, Suspense, lazy} from 'react';
import {createRoot} from 'react-dom/client';
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill';
import './index.css';
import { hideBootSplash } from './bootSplash';

/* ──────────────────────────────────────────────────────────────────────────
   Stale-build recovery.

   When Render redeploys mid-session the old chunk hashes 404 — the browser
   is still holding an index.html whose module graph points at files the
   server no longer has. React's lazy() surfaces that as "Failed to fetch
   dynamically imported module" and the ErrorBoundary catches a dead app.
   On a fresh load the fix is a hard reload: index.html comes back with
   the new hashes and the module graph lines up again.

   The sessionStorage key is a one-shot latch — if the reload itself still
   lands on a stale page (unlikely, but possible with aggressive CDN edge
   caching) we don't loop; we fall through and let the ErrorBoundary show
   its normal "Something went wrong" screen with a manual Reload button.
   The latch is cleared on a healthy page load so a later deploy triggers
   the recovery again.
   ────────────────────────────────────────────────────────────────────── */
const STALE_RELOAD_KEY = 'fm-stale-reload';

function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const message =
    typeof err === 'string'
      ? err
      : (err instanceof Error ? err.message : '') ||
        String((err as { message?: unknown })?.message ?? '');
  if (!message) return false;
  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /ChunkLoadError/i.test(message) ||
    /Loading chunk \d+ failed/i.test(message) ||
    /Loading CSS chunk/i.test(message)
  );
}

function tryStaleBuildReload(err: unknown): boolean {
  if (!isChunkLoadError(err)) return false;
  try {
    if (sessionStorage.getItem(STALE_RELOAD_KEY)) return false;
    sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
  } catch {
    /* storage disabled — reload anyway, the user can refresh again if it loops */
  }
  // Hard reload skips the bfcache so the new index.html definitely runs.
  window.location.reload();
  return true;
}

// Clear the latch once the page is up and interactive. If we got here,
// this build loaded cleanly — a FUTURE stale-build landing should get its
// own one-shot reload instead of being stuck as "already tried".
if (typeof window !== 'undefined') {
  const clearLatch = () => {
    try { sessionStorage.removeItem(STALE_RELOAD_KEY); } catch { /* ignore */ }
  };
  if (document.readyState === 'complete') {
    window.setTimeout(clearLatch, 2000);
  } else {
    window.addEventListener('load', () => window.setTimeout(clearLatch, 2000), { once: true });
  }

  // A lazy import failing throws asynchronously as an unhandled rejection
  // in the module script. Catch it before React's error boundary ever
  // sees it so the user gets a seamless reload instead of a flash of the
  // crash screen.
  window.addEventListener('unhandledrejection', (evt) => {
    if (tryStaleBuildReload(evt.reason)) {
      evt.preventDefault();
    }
  });
  // Script-tag module failures surface as regular error events.
  window.addEventListener('error', (evt) => {
    if (tryStaleBuildReload(evt.error ?? evt.message)) {
      evt.preventDefault();
    }
  });
}

// Chrome + Edge on Windows don't ship a colour glyph for the regional-
// indicator flag sequences — every "🇮🇱" ends up rendered as bare
// "IL" text. This drops in a self-hosted Twemoji Country Flags font
// (78 KB, in /public) at boot; the polyfill scopes the @font-face's
// unicode-range to the U+1F1E6-1F1FF and tag-sequence blocks so nothing
// else in the UI changes. macOS, iOS and Android already have working
// flag glyphs — the polyfill detects that and no-ops.
polyfillCountryFlagEmojis('Twemoji Country Flags', '/TwemojiCountryFlags.woff2');

// V10 (src/v2 redesign) is now the only app. V9 was retired once V10 reached
// feature parity; its code is preserved on the `archive/v9` branch if it ever
// needs to be restored. Lazy-loaded so index.tsx stays tiny.
const AppV2 = lazy(() => import('./v2/AppV2'));
const AuthGate = lazy(() => import('./v2/views/AuthGate').then((m) => ({ default: m.AuthGate })));

// Every React-side loading state renders nothing so the pre-React boot
// splash (a single spinner painted from index.html) shows through
// unbroken until the first real screen mounts and calls hideBootSplash().
function VersionLoading() {
  return null;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App crashed:', error, errorInfo);
    // Belt-and-braces: if the window-level handlers above missed this
    // (React can wrap a lazy chunk failure before it ever becomes an
    // unhandled rejection, depending on timing), try the one-shot reload
    // here too. If the latch is already set we fall through and let the
    // normal crash UI render below.
    if (tryStaleBuildReload(error)) return;
    (this as any).setState({ componentStack: errorInfo.componentStack ?? null });
    // The boot splash is normally dismissed by whichever screen mounts
    // first (LoginScreen or the loaded AppV2). If we hit this branch,
    // none of them ever mounted — so drop the splash here or the crash
    // UI is buried under the spinner.
    hideBootSplash();
  }

  copyDetails = () => {
    const lines = [
      `Error: ${this.state.error?.message ?? '(no message)'}`,
      '',
      'Stack:',
      this.state.error?.stack ?? '(no stack)',
      '',
      'Component stack:',
      this.state.componentStack ?? '(no component stack)',
    ];
    const text = lines.join('\n');
    try {
      navigator.clipboard.writeText(text);
    } catch {
      /* fallback: select all in the <pre> */
    }
  };

  render() {
    if (this.state.hasError) {
      const message = this.state.error?.message ?? 'An unexpected error occurred.';
      const stack = this.state.error?.stack ?? '';
      const componentStack = this.state.componentStack ?? '';
      return (
        <div style={{
          display: 'flex', flexDirection: 'column' as const, alignItems: 'stretch',
          minHeight: '100vh', background: '#0a0a1a', color: '#fff', fontFamily: 'system-ui, sans-serif',
          padding: '1.5rem', boxSizing: 'border-box' as const,
        }}>
          <h1 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Something went wrong</h1>
          <p style={{ color: '#fca5a5', marginBottom: '1rem', fontFamily: 'ui-monospace, monospace', fontSize: '0.85rem', whiteSpace: 'pre-wrap' as const }}>
            {message}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' as const }}>
            <button
              onClick={() => window.location.reload()}
              style={{
                padding: '0.5rem 1rem', background: '#3b82f6', color: '#fff',
                border: 'none', borderRadius: '0.4rem', cursor: 'pointer', fontSize: '0.85rem'
              }}
            >
              Reload
            </button>
            <button
              onClick={this.copyDetails}
              style={{
                padding: '0.5rem 1rem', background: '#1f2937', color: '#fff',
                border: '1px solid #374151', borderRadius: '0.4rem', cursor: 'pointer', fontSize: '0.85rem'
              }}
            >
              Copy details
            </button>
            <button
              onClick={() => {
                try {
                  const keys: string[] = [];
                  for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && (k.startsWith('fm-v10-') || k.startsWith('fm-v9-'))) keys.push(k);
                  }
                  for (const k of keys) localStorage.removeItem(k);
                } catch {
                  /* ignore */
                }
                window.location.reload();
              }}
              style={{
                padding: '0.5rem 1rem', background: '#7c2d12', color: '#fff',
                border: '1px solid #9a3412', borderRadius: '0.4rem', cursor: 'pointer', fontSize: '0.85rem'
              }}
            >
              Clear cache + reload
            </button>
          </div>
          {(stack || componentStack) && (
            <pre style={{
              flex: 1, overflow: 'auto', background: '#0f0f1a', border: '1px solid #1f2937',
              borderRadius: '0.4rem', padding: '0.75rem', fontSize: '0.7rem', lineHeight: 1.4,
              color: '#cbd5e1', fontFamily: 'ui-monospace, monospace', whiteSpace: 'pre-wrap' as const,
              wordBreak: 'break-word' as const,
            }}>
              {stack && `Stack:\n${stack}\n\n`}
              {componentStack && `Component stack:${componentStack}`}
            </pre>
          )}
        </div>
      );
    }
    return (this as any).props.children;
  }
}

function Root() {
  return (
    <Suspense fallback={<VersionLoading />}>
      <AuthGate>
        <AppV2 />
      </AuthGate>
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);

// The pre-React boot splash is normally removed by whichever screen
// mounts first (LoginScreen or the loaded AppV2). If both paths hang
// for long enough that the user would think the app is broken, force
// it away so the underlying UI (which may be an error screen the
// boundary rendered, or a stuck fetch) becomes visible. Ten seconds is
// well past the p99 cold-start, and the app itself has its own
// per-fetch spinners once the splash is gone.
window.setTimeout(hideBootSplash, 10_000);
