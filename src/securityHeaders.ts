import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { storageConfigFromEnv } from './stadiumImageStorage.ts';

/* ──────────────────────────────────────────────────────────────────────────
   Minimal security headers — no helmet dependency.

   Sets the common defensive headers (frame deny, MIME sniff off, referrer,
   HSTS, COOP/CORP, Permissions-Policy) plus a CSP. The CSP is strict in
   production and relaxed in development so Vite's HMR client (which uses
   inline scripts + a hot-update style tag) keeps working locally.
   ────────────────────────────────────────────────────────────────────── */

/** Origin of the Supabase Storage project, when storage is configured.
 *  Team crests and stadium photos that moved to Storage are served as a
 *  302 redirect from this server to the bucket's public URL, and the CSP
 *  is checked against the redirect target — without this origin in
 *  img-src the browser blocks those images (broken-image placeholders),
 *  while locally, with storage off, everything is served inline. */
export function storageImgSrc(env: Record<string, string | undefined>): string | null {
  const config = storageConfigFromEnv(env);
  if (!config) return null;
  try {
    return new URL(config.url).origin;
  } catch {
    return null;
  }
}

export function buildCsp(isProd: boolean, env: Record<string, string | undefined> = process.env): string {
  const storageOrigin = storageImgSrc(env);
  const directives: Record<string, string> = {
    "default-src": "'self'",
    // Production assets are content-hashed external files. Dev needs inline
    // scripts for Vite's HMR client to install itself.
    "script-src": isProd ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'",
    // Tailwind + the V10 design token system emit a runtime <style> element
    // in dev; inline style attributes on elements are always allowed.
    "style-src": "'self' 'unsafe-inline'",
    // base64 data URLs for OCR uploads and chart icons; blob: for image
    // previews; data: for fonts coming from inlined assets.
    // upload.wikimedia.org: the trophy picker shows Commons thumbnails
    // straight from Wikimedia, so browsing candidates costs no Render
    // bandwidth (the chosen one is then stored and served from 'self').
    "img-src": `'self' data: blob: https://upload.wikimedia.org${storageOrigin ? ` ${storageOrigin}` : ''}`,
    "font-src": "'self' data:",
    "connect-src": isProd ? "'self'" : "'self' ws: wss:",
    "frame-ancestors": "'none'",
    "form-action": "'self'",
    "base-uri": "'self'",
    "object-src": "'none'",
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v}`).join('; ');
}

export function securityHeaders(): RequestHandler {
  const isProd = process.env.NODE_ENV === 'production';
  const csp = buildCsp(isProd);

  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Modern browsers ignore X-Frame-Options when CSP frame-ancestors is
    // set, but older mobile browsers still honour the header.
    res.setHeader('X-Frame-Options', 'DENY');
    // Legacy XSS auditor is disabled by recommendation — modern browsers
    // shipped its replacement (and the auditor itself created bugs).
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Permissions-Policy',
      'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
    );
    res.setHeader('Content-Security-Policy', csp);
    if (isProd) {
      // Render terminates TLS upstream; HSTS only matters on the public
      // edge so a 12-month max-age + subdomains is the standard pick.
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}
