import React, {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import AppV2 from './v2/AppV2';
import { VersionPicker, VersionSwitcher, resolveVersion } from './VersionPicker';
import './index.css';

// Users pick between Version 9 (legacy) and Version 10 (redesign beta) on
// first visit; the choice is persisted in localStorage. `?v=9` / `?v=10`
// query overrides let users bookmark a specific version.
const version = resolveVersion();

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App crashed:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: 'flex', flexDirection: 'column' as const, alignItems: 'center', justifyContent: 'center',
          minHeight: '100vh', background: '#0a0a1a', color: '#fff', fontFamily: 'system-ui, sans-serif',
          padding: '2rem', textAlign: 'center' as const
        }}>
          <h1 style={{ fontSize: '1.5rem', marginBottom: '1rem' }}>Something went wrong</h1>
          <p style={{ color: '#9ca3af', marginBottom: '1.5rem', maxWidth: '400px' }}>
            {this.state.error?.message || 'An unexpected error occurred.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              padding: '0.75rem 1.5rem', background: '#3b82f6', color: '#fff',
              border: 'none', borderRadius: '0.5rem', cursor: 'pointer', fontSize: '1rem'
            }}
          >
            Reload App
          </button>
        </div>
      );
    }
    return (this as any).props.children;
  }
}

function Root() {
  if (version === null) return <VersionPicker />;
  if (version === '10') {
    return (
      <>
        <AppV2 />
        <VersionSwitcher current="10" />
      </>
    );
  }
  return (
    <>
      <App />
      <VersionSwitcher current="9" />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
