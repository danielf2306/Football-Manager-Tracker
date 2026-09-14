import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import * as https from 'node:https';
import * as http from 'node:http';
import { isIP } from 'node:net';

/* ──────────────────────────────────────────────────────────────────────────
   Fetching an image from a URL somebody else supplied.

   The player-photo importer takes URLs pasted out of an LLM's web search, so
   unlike the stadium importer it cannot be pinned to one host — the prompt
   deliberately asks for club sites and football databases as well as
   Wikimedia. That makes it a server-side request forgery surface: whatever
   URL lands in that JSON, the server fetches, from inside the deployment.
   The URL that matters is not a malicious one — it's a plausible-looking
   http://169.254.169.254/… (cloud metadata) or http://localhost:3000/… that
   an LLM hallucinated and nobody read closely.

   So this module fetches by IP address, not by trust:

   1. The URL must be http(s) on a normal web port. Anything else — a
      different scheme, a custom port used to reach an internal service —
      never gets a socket.

   2. Every address the hostname resolves to is checked against the reserved
      ranges (loopback, RFC1918, link-local and the metadata address,
      carrier NAT, ULA, multicast …), and the check runs in the connection's
      OWN lookup. That is what closes DNS rebinding: a name that answers
      public once and private on the second query is rejected at connect
      time, not at validation time, because there is no second query to
      race.

   3. Redirects are followed by hand, so every hop goes through the same two
      checks. `redirect: 'follow'` would do them in the runtime, unchecked.

   4. The body is capped while it streams and the socket is destroyed the
      moment the cap is passed, so a huge or endless response can't be used
      to exhaust memory.
   ────────────────────────────────────────────────────────────────────── */

export const MAX_REDIRECTS = 5;
const CONNECT_TIMEOUT_MS = 15_000;

/** Content types we'll store, mapped to the data-URL tag. */
export const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const ipv4Parts = (ip: string): number[] | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
};

/**
 * Why this address must not be fetched, or null if it's fine.
 *
 * Everything outside the public unicast space is refused: it is either
 * unroutable on the internet or it is somewhere inside the deployment, and
 * an image import has no business reaching either.
 */
export function blockedAddressReason(ip: string): string | null {
  const raw = String(ip ?? '').trim();
  if (!raw) return 'empty address';

  // ::ffff:1.2.3.4 is an IPv4 address wearing an IPv6 hat — unwrap it, or
  // the v4 rules below would never run against it.
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(raw);
  const addr = mapped ? mapped[1] : raw;

  const v4 = ipv4Parts(addr);
  if (v4) {
    const [a, b] = v4;
    if (a === 0) return 'unspecified / this-network (0.0.0.0/8)';
    if (a === 10) return 'private (10.0.0.0/8)';
    if (a === 127) return 'loopback (127.0.0.0/8)';
    if (a === 169 && b === 254) return 'link-local / cloud metadata (169.254.0.0/16)';
    if (a === 172 && b >= 16 && b <= 31) return 'private (172.16.0.0/12)';
    if (a === 192 && b === 168) return 'private (192.168.0.0/16)';
    if (a === 100 && b >= 64 && b <= 127) return 'carrier-grade NAT (100.64.0.0/10)';
    if (a === 198 && (b === 18 || b === 19)) return 'benchmarking (198.18.0.0/15)';
    if (a === 192 && b === 0 && v4[2] === 0) return 'IETF protocol assignments (192.0.0.0/24)';
    if (a === 192 && b === 0 && v4[2] === 2) return 'documentation (192.0.2.0/24)';
    if (a === 198 && b === 51 && v4[2] === 100) return 'documentation (198.51.100.0/24)';
    if (a === 203 && b === 0 && v4[2] === 113) return 'documentation (203.0.113.0/24)';
    if (a >= 224 && a <= 239) return 'multicast (224.0.0.0/4)';
    if (a >= 240) return 'reserved (240.0.0.0/4)';
    return null;
  }

  if (isIP(addr) !== 6) return `not an IP address: ${raw}`;
  const v6 = addr.toLowerCase();
  if (v6 === '::' || v6 === '::0') return 'unspecified (::)';
  if (v6 === '::1') return 'loopback (::1)';
  if (/^f[cd][0-9a-f]{2}:/.test(v6)) return 'unique local (fc00::/7)';
  if (/^fe[89ab][0-9a-f]:/.test(v6)) return 'link-local (fe80::/10)';
  if (/^ff[0-9a-f]{2}:/.test(v6)) return 'multicast (ff00::/8)';
  return null;
}

/** Why this URL can't be fetched at all, or null if its shape is acceptable. */
export function blockedUrlReason(input: string): string | null {
  let url: URL;
  try {
    url = new URL(String(input ?? '').trim());
  } catch {
    return 'not a URL';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return `unsupported scheme: ${url.protocol.replace(':', '')}`;
  }
  // A port is how you reach an internal service that isn't on the web.
  if (url.port && url.port !== '80' && url.port !== '443') {
    return `unsupported port: ${url.port}`;
  }
  // A hostname that IS an address skips DNS, so check it here too.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    const why = blockedAddressReason(host);
    if (why) return why;
  }
  return null;
}

/**
 * A `lookup` for http.request that refuses to hand back a blocked address.
 *
 * Running the check here rather than before the request is the point: this
 * is the resolution the socket actually connects to, so there is no window
 * between "we checked" and "it connected" for the answer to change.
 */
export function guardedLookup(
  hostname: string,
  options: unknown,
  callback: (err: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void,
): void {
  const opts = (typeof options === 'object' && options !== null ? options : {}) as Record<string, unknown>;
  dnsLookup(hostname, { ...opts, all: true } as never, (err, addresses) => {
    if (err) return callback(err);
    const list = (addresses ?? []) as LookupAddress[];
    if (list.length === 0) return callback(Object.assign(new Error('no addresses'), { code: 'ENOTFOUND' }));
    // ALL of them, not just the one we'd use: a name that resolves to a
    // public and a private address is not a name we want to talk to.
    for (const a of list) {
      const why = blockedAddressReason(a.address);
      if (why) return callback(Object.assign(new Error(`blocked address ${a.address}: ${why}`), { code: 'EBLOCKED' }));
    }
    if (opts.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

export type FetchedImage = {
  dataUrl: string;
  bytes: number;
  contentType: string;
  /** The URL the bytes actually came from, after any redirects. */
  sourceUrl: string;
};

type Once = { status: number; headers: http.IncomingHttpHeaders; body: Buffer | null; location: string | null };

function requestOnce(url: string, userAgent: string, maxBytes: number): Promise<Once> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: 'GET',
        headers: { 'User-Agent': userAgent, Accept: 'image/*' },
        lookup: guardedLookup as never,
        timeout: CONNECT_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : null;
        if (status >= 300 && status < 400 && location) {
          res.resume(); // drain, we only wanted the header
          resolve({ status, headers: res.headers, body: null, location });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            // Stop reading AND stop the transfer — not just one of the two.
            res.destroy();
            req.destroy();
            reject(new Error(`too large (over ${(maxBytes / 1024).toFixed(0)} KiB)`));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks), location: null }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end();
  });
}

/**
 * Fetch an image from an untrusted URL, or throw with why it was refused.
 * `maxBytes` caps the raw body, before base64 expands it by a third.
 */
export async function fetchImageFromUntrustedUrl(
  input: string,
  opts: { maxBytes: number; userAgent: string },
): Promise<FetchedImage> {
  let current = String(input ?? '').trim();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const why = blockedUrlReason(current);
    if (why) throw new Error(why);

    const res = await requestOnce(current, opts.userAgent, opts.maxBytes);

    if (res.location) {
      // Resolve relative redirects against the hop we're on, then loop —
      // the next pass re-runs blockedUrlReason and the guarded lookup.
      current = new URL(res.location, current).toString();
      continue;
    }
    if (res.status !== 200) throw new Error(`http ${res.status}`);

    const contentType = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const tag = IMAGE_TYPES[contentType];
    if (!tag) throw new Error(`unsupported content-type: ${contentType || 'none'}`);

    const body = res.body ?? Buffer.alloc(0);
    if (body.length === 0) throw new Error('empty body');

    return {
      dataUrl: `data:image/${tag};base64,${body.toString('base64')}`,
      bytes: body.length,
      contentType,
      sourceUrl: current,
    };
  }

  throw new Error(`too many redirects (over ${MAX_REDIRECTS})`);
}
