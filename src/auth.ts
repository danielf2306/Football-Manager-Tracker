import crypto from 'crypto';
import express, { type Request, type Response, type RequestHandler, type Router } from 'express';

const COOKIE_NAME = 'fm_session';
// "Remember me" = persistent cookie, 30 days. Default (unchecked) = browser
// session only — the cookie is dropped when the tab/window closes, and the
// signed token caps that to 12 h so an open tab can't carry indefinitely.
const REMEMBER_TTL_SEC = 60 * 60 * 24 * 30;
const SESSION_TTL_SEC = 60 * 60 * 12;
const LOGIN_DELAY_MS = 250;

function getPassword(): string | null {
  const p = process.env.APP_PASSWORD;
  return p && p.length > 0 ? p : null;
}

/** Admin-only tools (e.g. the one-shot DB migration page) may need to
 *  authenticate without a session cookie, so they accept APP_PASSWORD
 *  passed in the request body as a fallback. Exported for those routes. */
export function matchesAppPassword(candidate: unknown): boolean {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const pw = getPassword();
  if (!pw) return false;
  if (candidate.length !== pw.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(pw));
}

function getSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 16) return s;
  const pw = getPassword();
  if (!pw) return 'no-auth';
  // Derive a deterministic secret from the password so sessions survive
  // restarts without forcing the user to manage a separate SESSION_SECRET.
  // Rotating the password invalidates every existing session.
  return crypto.createHash('sha256').update('fm-session::' + pw).digest('hex');
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function b64urlDecode(s: string): Buffer {
  let t = s.replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  return Buffer.from(t, 'base64');
}

function signToken(payload: { exp: number }): string {
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const sig = b64url(crypto.createHmac('sha256', getSecret()).update(body).digest());
  return body + '.' + sig;
}

function verifyToken(token: string): { exp: number } | null {
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = b64url(crypto.createHmac('sha256', getSecret()).update(body).digest());
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(b64urlDecode(body).toString('utf-8'));
    if (typeof payload?.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function cookieAttrs(opts: { maxAgeSec?: number }): string {
  const isProd = process.env.NODE_ENV === 'production';
  // SameSite=None + Secure is the most portable "always send this cookie
  // for our origin" combination. The Capacitor APK's WebView on some
  // Android builds was dropping SameSite=Lax cookies from XHR responses
  // between app cold-starts, so a remembered login was forgotten every
  // time the app was reopened. None + Secure survives that; the cookie
  // is still first-party (Set-Cookie is scoped to our origin) so no
  // cross-site exposure is added. Dev builds keep Lax so http://localhost
  // works.
  const sameSite = isProd ? 'None' : 'Lax';
  const parts = ['Path=/', 'HttpOnly', `SameSite=${sameSite}`];
  // Omit Max-Age entirely to make the cookie session-scoped (cleared when
  // the browser closes). Passing 0 explicitly is reserved for "clear now".
  if (typeof opts.maxAgeSec === 'number') parts.push(`Max-Age=${opts.maxAgeSec}`);
  // Secure is REQUIRED when SameSite=None, and is always right in prod.
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

function setSessionCookie(res: Response, token: string, remember: boolean): void {
  const attrs = cookieAttrs(remember ? { maxAgeSec: REMEMBER_TTL_SEC } : {});
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; ${attrs}`);
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${cookieAttrs({ maxAgeSec: 0 })}`);
}

export function isAuthEnabled(): boolean {
  return getPassword() !== null;
}

export function isAuthenticated(req: Request): boolean {
  if (!isAuthEnabled()) return true;
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return false;
  return verifyToken(token) !== null;
}

export const authRequired: RequestHandler = (req, res, next) => {
  if (isAuthenticated(req)) return next();
  res.status(401).json({ error: 'Unauthorised' });
};

export function createAuthRouter(): Router {
  const router = express.Router();

  router.get('/status', (req, res) => {
    res.json({
      required: isAuthEnabled(),
      authenticated: isAuthenticated(req),
    });
  });

  router.post('/login', (req, res) => {
    const pw = getPassword();
    if (!pw) {
      res.status(400).json({ error: 'Auth not configured' });
      return;
    }
    const body = (req.body as { password?: unknown; remember?: unknown } | undefined) ?? {};
    const provided = String(body.password ?? '');
    const remember = body.remember === true;
    // Compare SHA-256 digests so timingSafeEqual always gets equal-length
    // buffers. Comparing the raw strings directly throws RangeError when
    // the two UTF-8 byte lengths differ (e.g. ASCII vs Hebrew), even when
    // the character counts happen to match.
    const provHash = crypto.createHash('sha256').update(provided).digest();
    const pwHash = crypto.createHash('sha256').update(pw).digest();
    const ok = crypto.timingSafeEqual(provHash, pwHash);
    if (!ok) {
      setTimeout(() => res.status(401).json({ error: 'Wrong password' }), LOGIN_DELAY_MS);
      return;
    }
    const ttl = remember ? REMEMBER_TTL_SEC : SESSION_TTL_SEC;
    const exp = Math.floor(Date.now() / 1000) + ttl;
    setSessionCookie(res, signToken({ exp }), remember);
    res.json({ ok: true });
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  return router;
}
