import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  blockedAddressReason,
  blockedUrlReason,
  guardedLookup,
  fetchImageFromUntrustedUrl,
  IMAGE_TYPES,
  MAX_REDIRECTS,
} from './safeImageFetch';

/* ──────────────────────────────────────────────────────────────────────────
   /api/admin/import-player-photos fetches URLs pasted out of an LLM's web
   search. The prompt asks for club sites and football databases, so it
   cannot be pinned to one host the way the stadium importer is — which
   makes it an SSRF surface, and these are the fence.

   The URL that matters isn't a crafted attack. It's a plausible-looking
   http://169.254.169.254/… that a model hallucinated and nobody read.
   ────────────────────────────────────────────────────────────────────── */

describe('blockedAddressReason', () => {
  const BLOCKED = [
    ['127.0.0.1', 'loopback'],
    ['127.1.2.3', 'loopback'],
    ['0.0.0.0', 'unspecified'],
    ['10.0.0.5', 'private'],
    ['172.16.0.1', 'private'],
    ['172.31.255.254', 'private'],
    ['192.168.1.1', 'private'],
    ['169.254.169.254', 'metadata'], // AWS/GCP/Azure credentials endpoint
    ['100.64.0.1', 'NAT'],
    ['198.18.0.1', 'benchmarking'],
    ['224.0.0.1', 'multicast'],
    ['255.255.255.255', 'reserved'],
    ['::1', 'loopback'],
    ['::', 'unspecified'],
    ['fd00::1', 'unique local'],
    ['fe80::1', 'link-local'],
    ['ff02::1', 'multicast'],
    ['::ffff:127.0.0.1', 'loopback'], // IPv4-mapped must not slip past
    ['::ffff:169.254.169.254', 'metadata'],
  ] as const;

  for (const [ip, hint] of BLOCKED) {
    it(`blocks ${ip} (${hint})`, () => {
      const why = blockedAddressReason(ip);
      expect(why, `${ip} should be blocked`).toBeTruthy();
      expect(why!.toLowerCase()).toContain(hint.toLowerCase());
    });
  }

  const ALLOWED = ['1.1.1.1', '8.8.8.8', '208.80.154.224', '172.15.0.1', '172.32.0.1', '11.0.0.1', '2606:4700::1111'];
  for (const ip of ALLOWED) {
    it(`allows public ${ip}`, () => expect(blockedAddressReason(ip)).toBeNull());
  }

  it('rejects anything that is not an address at all', () => {
    expect(blockedAddressReason('example.com')).toContain('not an IP');
    expect(blockedAddressReason('')).toBeTruthy();
  });

  it('does not confuse neighbours of a blocked range with the range', () => {
    // 172.16/12 is 172.16–172.31 only; 100.64/10 is 100.64–100.127 only.
    expect(blockedAddressReason('172.15.255.255')).toBeNull();
    expect(blockedAddressReason('172.32.0.0')).toBeNull();
    expect(blockedAddressReason('100.63.0.1')).toBeNull();
    expect(blockedAddressReason('100.128.0.1')).toBeNull();
  });
});

describe('blockedUrlReason', () => {
  it('accepts an ordinary image URL', () => {
    expect(blockedUrlReason('https://upload.wikimedia.org/a/b/Foo.jpg')).toBeNull();
    expect(blockedUrlReason('http://example.com:80/x.png')).toBeNull();
    expect(blockedUrlReason('https://example.com:443/x.png')).toBeNull();
  });

  it('refuses a non-web scheme', () => {
    for (const u of ['file:///etc/passwd', 'ftp://x/a.jpg', 'gopher://x/1', 'data:image/png;base64,AAA']) {
      expect(blockedUrlReason(u), u).toBeTruthy();
    }
  });

  it('refuses a port that is not a web port', () => {
    // This is how you reach an internal service that isn't on the web.
    expect(blockedUrlReason('http://example.com:6379/')).toContain('port');
    expect(blockedUrlReason('http://example.com:3000/api/saves')).toContain('port');
    expect(blockedUrlReason('http://example.com:22/')).toContain('port');
  });

  it('refuses a literal internal address, so DNS is not the only check', () => {
    expect(blockedUrlReason('http://169.254.169.254/latest/meta-data/')).toContain('metadata');
    expect(blockedUrlReason('http://127.0.0.1/x.png')).toContain('loopback');
    expect(blockedUrlReason('http://[::1]/x.png')).toContain('loopback');
    expect(blockedUrlReason('http://192.168.0.1/x.png')).toContain('private');
  });

  it('refuses junk', () => {
    expect(blockedUrlReason('not a url')).toBeTruthy();
    expect(blockedUrlReason('')).toBeTruthy();
  });
});

describe('guardedLookup', () => {
  const lookup = (host: string) =>
    new Promise<{ err: NodeJS.ErrnoException | null; address?: unknown }>((resolve) => {
      guardedLookup(host, {}, (err, address) => resolve({ err, address }));
    });

  it('refuses a name that resolves to loopback', async () => {
    // localhost is the everyday case: a URL that looks like a hostname but
    // lands inside the deployment.
    const { err } = await lookup('localhost');
    expect(err).toBeTruthy();
    expect(err!.code).toBe('EBLOCKED');
    expect(err!.message).toMatch(/loopback/);
  });

  it('reports an unresolvable name as a DNS error, not as blocked', async () => {
    const { err } = await lookup('no-such-host.invalid');
    expect(err).toBeTruthy();
    expect(err!.code).not.toBe('EBLOCKED');
  });
});

describe('fetchImageFromUntrustedUrl refuses before it opens a socket', () => {
  const call = (url: string) =>
    fetchImageFromUntrustedUrl(url, { maxBytes: 1024, userAgent: 'test' });

  it('rejects the metadata address', async () => {
    await expect(call('http://169.254.169.254/latest/meta-data/iam/')).rejects.toThrow(/metadata/);
  });

  it('rejects loopback by name and by address', async () => {
    await expect(call('http://127.0.0.1:80/x.png')).rejects.toThrow(/loopback/);
    await expect(call('http://localhost/x.png')).rejects.toThrow(/loopback|blocked/);
  });

  it('rejects a non-web port', async () => {
    await expect(call('http://example.com:3000/api/admin/wipe')).rejects.toThrow(/port/);
  });

  it('rejects file:// outright', async () => {
    await expect(call('file:///etc/passwd')).rejects.toThrow(/scheme/);
  });
});

describe('the fence is actually the one the route uses', () => {
  const server = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
  const at = server.indexOf("app.post('/api/admin/import-player-photos'");
  const route = server.slice(at, at + 4000);

  it('routes the fetch through the guard', () => {
    expect(at).toBeGreaterThan(-1);
    expect(route).toContain('fetchImageFromUntrustedUrl');
  });

  it('no longer calls fetch() on the pasted URL itself', () => {
    // The old code did `fetch(url, { redirect: 'follow' })` — following
    // redirects in the runtime means the hops are never re-checked.
    expect(route).not.toMatch(/fetch\(url/);
    expect(route).not.toContain("redirect: 'follow'");
  });

  it('still caps the body', () => {
    expect(route).toContain('MAX_RAW_BYTES');
  });
});

describe('module constants', () => {
  it('stores only real image types', () => {
    expect(Object.keys(IMAGE_TYPES).every((k) => k.startsWith('image/'))).toBe(true);
    expect(IMAGE_TYPES['text/html']).toBeUndefined();
    expect(IMAGE_TYPES['image/svg+xml']).toBeUndefined(); // SVG can carry script
  });

  it('bounds the redirect chain', () => {
    expect(MAX_REDIRECTS).toBeGreaterThan(0);
    expect(MAX_REDIRECTS).toBeLessThanOrEqual(10);
  });
});
