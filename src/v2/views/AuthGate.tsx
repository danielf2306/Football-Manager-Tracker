import * as React from 'react';

type Status = { required: boolean; authenticated: boolean };

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [statusErr, setStatusErr] = React.useState<string | null>(null);

  const refresh = React.useCallback(() => {
    setStatusErr(null);
    fetch('/api/auth/status', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((s: Status) => setStatus(s))
      .catch((e: Error) => setStatusErr(e.message));
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  if (statusErr) {
    return (
      <Center>
        <div style={{ color: '#fca5a5', fontSize: 13 }}>
          Could not check auth status: {statusErr}
        </div>
      </Center>
    );
  }
  if (status === null) {
    return (
      <Center>
        <div style={{ color: '#6b7280', fontSize: 13 }}>Loading…</div>
      </Center>
    );
  }
  if (status.required && !status.authenticated) {
    return <LoginScreen onSuccess={refresh} />;
  }
  return <>{children}</>;
}

function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (r.ok) {
        setPassword('');
        onSuccess();
        return;
      }
      const body = (await r.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? `HTTP ${r.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Center>
      <form
        onSubmit={submit}
        style={{
          width: 320,
          maxWidth: '90vw',
          background: '#0f0f1a',
          border: '1px solid #1f2030',
          borderRadius: 14,
          padding: '1.25rem 1.25rem 1rem',
          color: '#e5e7eb',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>FM Stats Tracker</div>
        <div style={{ fontSize: 12, color: '#9ca3af', marginBottom: 14 }}>Enter the access password to continue.</div>
        <input
          autoFocus
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          disabled={submitting}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '0.55rem 0.7rem',
            background: '#07070d',
            border: '1px solid #2a2a3a',
            borderRadius: 8,
            color: '#fff',
            fontSize: 14,
            outline: 'none',
          }}
        />
        {error && (
          <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 8 }}>{error}</div>
        )}
        <button
          type="submit"
          disabled={submitting || !password}
          style={{
            marginTop: 12,
            width: '100%',
            padding: '0.55rem',
            background: submitting || !password ? '#1f2937' : '#10b981',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            cursor: submitting || !password ? 'not-allowed' : 'pointer',
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Center>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#07070d',
        padding: '1rem',
      }}
    >
      {children}
    </div>
  );
}
