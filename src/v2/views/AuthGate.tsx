import * as React from 'react';
import { AmbientBackground } from '../components/motion';
import { hideBootSplash, setBootStatus } from '../../bootSplash';

type Status = { required: boolean; authenticated: boolean };

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [statusErr, setStatusErr] = React.useState<string | null>(null);

  const refresh = React.useCallback(() => {
    setStatusErr(null);
    setBootStatus('Checking access…');
    fetch('/api/auth/status', { credentials: 'same-origin' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((s: Status) => setStatus(s))
      .catch((e: Error) => setStatusErr(e.message));
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  // Hide the boot splash once the auth probe has errored so the user
  // sees the message instead of an eternal spinner.
  React.useEffect(() => {
    if (statusErr) hideBootSplash();
  }, [statusErr]);

  if (statusErr) {
    return (
      <Shell>
        <Note tone="error">Could not check auth status: {statusErr}</Note>
      </Shell>
    );
  }
  // Auth status still probing — render nothing so the pre-React boot
  // splash (a centred spinner) shows through unbroken.
  if (status === null) return null;
  if (status.required && !status.authenticated) {
    return <LoginScreen onSuccess={refresh} />;
  }
  return <>{children}</>;
}

/* ──────────────────────────────────────────────────────────────────────────
   Login screen — V10 styled.

   Reuses the app's ambient backdrop + grass pitch (the .fmx-app wrapper)
   and the design tokens (--surface, --ink, --accent, --line-soft, --neg)
   so the gate sits inside the same visual world as the rest of the app.

   The password input is locked to printable ASCII. The server rejects
   any password whose UTF-8 bytes don't match anyway (Hebrew was the
   original "Server error" trigger); flagging it client-side gives the
   user a clear reason and avoids a wasted round-trip.
   ────────────────────────────────────────────────────────────────────── */

// Printable ASCII range only — anything outside this is a layout problem.
const NON_ASCII_RE = /[^\x20-\x7E]/;

function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);

  // The login form is a "real" screen the user is going to interact with,
  // so drop the boot spinner as soon as it mounts.
  React.useEffect(() => { hideBootSplash(); }, []);
  const hasNonAscii = NON_ASCII_RE.test(password);
  const disabled = submitting || !password || hasNonAscii;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, remember }),
      });
      if (r.ok) {
        setPassword('');
        onSuccess();
        return;
      }
      const body = (await r.json().catch(() => null)) as { error?: string } | null;
      setServerError(body?.error ?? `HTTP ${r.status}`);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const validationMessage = hasNonAscii
    ? "הסיסמה מכילה תווים שאינם באנגלית. החלף את פריסת המקלדת ל־English ובדוק את הסיסמה מההתחלה."
    : null;
  const shownError = validationMessage ?? serverError;

  return (
    <Shell>
      <form
        onSubmit={submit}
        className="fmx-glass fmx-stagger rounded-2xl border w-full max-w-sm p-6"
        style={{
          borderColor: 'var(--line-soft)',
          boxShadow: 'var(--fmx-shadow)',
        }}
      >
        <header>
          <div
            className="text-[10px] font-semibold uppercase tracking-[0.18em] mb-1.5"
            style={{ color: 'var(--ink-3)' }}
          >
            FM Stats Tracker
          </div>
          <div
            className="fmx-exp text-xl font-bold leading-tight"
            style={{ color: 'var(--ink)' }}
          >
            Sign in
          </div>
          <p
            className="text-xs mt-1.5"
            style={{ color: 'var(--ink-2)' }}
          >
            Enter your access password to continue.
          </p>
        </header>

        <div className="mt-5">
          <label
            htmlFor="login-password"
            className="block text-[10px] font-semibold uppercase tracking-[0.15em] mb-1.5"
            style={{ color: 'var(--ink-3)' }}
          >
            Password
          </label>
          <input
            id="login-password"
            autoFocus
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setServerError(null);
            }}
            placeholder="••••••••"
            autoComplete="current-password"
            spellCheck={false}
            inputMode="text"
            // Hint to mobile keyboards that this is a Latin-script field.
            lang="en"
            disabled={submitting}
            className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none border transition-colors fmx-num"
            style={{
              background: 'var(--surface-2)',
              borderColor: hasNonAscii ? 'var(--neg)' : 'var(--line)',
              color: 'var(--ink)',
            }}
          />
        </div>

        {shownError && (
          <div
            role="alert"
            className="mt-3 text-xs leading-snug rounded-lg px-3 py-2 border"
            style={{
              color: 'var(--neg)',
              borderColor: 'color-mix(in srgb, var(--neg) 35%, transparent)',
              background: 'color-mix(in srgb, var(--neg) 12%, transparent)',
              direction: validationMessage ? 'rtl' : 'ltr',
              textAlign: validationMessage ? 'right' : 'left',
            }}
          >
            {shownError}
          </div>
        )}

        <label
          className="mt-4 flex items-center gap-2 text-xs cursor-pointer select-none"
          style={{ color: 'var(--ink-2)' }}
        >
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            disabled={submitting}
            className="w-4 h-4 rounded cursor-pointer"
            style={{ accentColor: 'var(--accent-strong, var(--accent))' }}
          />
          <span>Remember me for 30 days</span>
        </label>

        <button
          type="submit"
          disabled={disabled}
          className="fmx-press w-full rounded-lg mt-5 py-2.5 text-sm font-semibold transition-opacity"
          style={{
            background: disabled ? 'var(--surface-3)' : 'var(--accent-strong, var(--accent))',
            color: disabled ? 'var(--ink-3)' : '#ffffff',
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled && !submitting ? 0.85 : 1,
          }}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="fmx-app min-h-screen flex items-center justify-center px-4 py-10"
      style={{
        background: 'var(--surface-page, #07070d)',
        color: 'var(--ink, #f3f6fc)',
        fontFamily: 'var(--font-sans)',
      }}
    >
      <AmbientBackground />
      {children}
    </div>
  );
}

function Note({ children, tone }: { children: React.ReactNode; tone?: 'error' }) {
  return (
    <div
      className="text-sm rounded-lg px-4 py-3 border fmx-glass"
      style={{
        color: tone === 'error' ? 'var(--neg)' : 'var(--ink-2)',
        borderColor: 'var(--line-soft)',
      }}
    >
      {children}
    </div>
  );
}
