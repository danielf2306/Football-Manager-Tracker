import React, {StrictMode, Suspense, lazy} from 'react';
import {createRoot} from 'react-dom/client';
import { VersionPicker, VersionSwitcher, resolveVersion } from './VersionPicker';
import './index.css';

// V9 (legacy App.tsx, ~1.2 MB) and V10 (the src/v2 redesign) are two complete,
// independent apps. Loading them lazily means a visitor only downloads the one
// they actually pick — not both — which roughly halves the initial JS.
const App = lazy(() => import('./App.tsx'));
const AppV2 = lazy(() => import('./v2/AppV2'));

function VersionLoading() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#07070d', color: '#6b7280', fontFamily: 'system-ui, sans-serif', fontSize: '0.8rem' }}>
      Loading…
    </div>
  );
}

// Users pick between Version 9 (legacy) and Version 10 (redesign beta) on
// first visit; the choice is persisted in localStorage. `?v=9` / `?v=10`
// query overrides let users bookmark a specific version.
const version = resolveVersion();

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
    (this as any).setState({ componentStack: errorInfo.componentStack ?? null });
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
  if (version === null) return <VersionPicker />;
  return (
    <Suspense fallback={<VersionLoading />}>
      {version === '10' ? (
        // V10 surfaces "Back to V9" inside Settings → About (no floating pill).
        <AppV2 />
      ) : (
        <>
          <App />
          <VersionSwitcher current="9" />
        </>
      )}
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
