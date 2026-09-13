/* ──────────────────────────────────────────────────────────────────────────
   Bulk stadium-photo import from Wikimedia Commons.

   Fetching a URL that someone else supplied is an SSRF hole unless it is
   fenced in, so this module does three things rather than one:

   1. It only ever talks to Wikimedia. Every candidate URL is reduced to a
      Commons *file name*, and the request is then rebuilt from scratch
      against commons.wikimedia.org. A pasted URL is never used verbatim, so
      a link to an internal host can't be smuggled through — and neither can
      a redirect, because every hop is re-checked against the allowlist.

   2. It asks Commons to do the resizing. The stored photo has to fit a
      600 KB data URL and there is no image library on the server, so
      Special:FilePath?width=… is used to get a scaled render, stepping the
      width down until the encoded result fits.

   3. It caps what it will read, so a huge file can't be used to exhaust
      memory.
   ────────────────────────────────────────────────────────────────────── */

/** The only hosts this module will fetch from, at any redirect hop. */
export const ALLOWED_HOSTS = new Set(['commons.wikimedia.org', 'upload.wikimedia.org']);

/** Widths tried in order until the encoded data URL fits the cap. */
export const WIDTH_LADDER = [1280, 1024, 800, 640];

const MAX_RAW_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

// Wikimedia asks automated clients to identify themselves.
const USER_AGENT = 'FMStatsTracker/1.0 (stadium photo import; +https://github.com/danielf2306/Football-Manager-Tracker)';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;

/**
 * Reduce anything the user might paste to a bare Commons file name.
 *
 * Accepts a direct upload.wikimedia.org file or thumb URL, a Commons (or
 * Wikipedia) File: page, a Special:FilePath link, or a bare file name.
 * Returns null when the input isn't a Wikimedia image reference — which is
 * what stops a non-Wikimedia URL from ever reaching the network.
 */
export function commonsFileName(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;

  // Bare "File:Name.jpg" or "Name.jpg". A Commons file name has no slashes
  // and no colons, which also rejects anything carrying a URL scheme we
  // haven't handled above (ftp:, file:, javascript: …).
  if (!/^https?:\/\//i.test(raw)) {
    const bare = raw.replace(/^file:/i, '').trim();
    if (!bare || /[/\\:]/.test(bare)) return null;
    return IMAGE_EXT.test(bare) ? normaliseName(bare) : null;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const host = url.hostname.toLowerCase();
  const isWikimedia =
    host === 'upload.wikimedia.org' ||
    /(^|\.)wikimedia\.org$/.test(host) ||
    /(^|\.)wikipedia\.org$/.test(host);
  if (!isWikimedia) return null;

  const segments = url.pathname.split('/').filter(Boolean).map(decodeSafe);

  // .../wiki/Special:FilePath/Name.jpg
  const fpIndex = segments.findIndex((s) => /^special:filepath$/i.test(s));
  if (fpIndex >= 0 && segments[fpIndex + 1]) {
    const name = segments.slice(fpIndex + 1).join('/');
    return IMAGE_EXT.test(name) ? normaliseName(name) : null;
  }

  // .../wiki/File:Name.jpg
  const filePage = segments.find((s) => /^file:/i.test(s));
  if (filePage) {
    const name = filePage.replace(/^file:/i, '');
    return IMAGE_EXT.test(name) ? normaliseName(name) : null;
  }

  // upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/800px-Name.jpg
  // — the original file is the segment before the rendered thumbnail.
  if (segments.includes('thumb')) {
    for (let i = segments.length - 1; i >= 0; i--) {
      if (IMAGE_EXT.test(segments[i]) && i !== segments.length - 1) return normaliseName(segments[i]);
    }
  }

  // upload.wikimedia.org/wikipedia/commons/a/ab/Name.jpg
  const last = segments[segments.length - 1];
  if (last && IMAGE_EXT.test(last)) return normaliseName(last);

  return null;
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Commons treats spaces and underscores as the same character. */
function normaliseName(name: string): string {
  return name.replace(/ /g, '_').trim();
}

/** The scaled-render URL for a file. Always rebuilt from the file name. */
export function filePathUrl(fileName: string, width: number): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=${width}`;
}

export function isAllowedUrl(candidate: string): boolean {
  try {
    const u = new URL(candidate);
    return u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Caption text from the licence fields, so CC BY-SA images stay credited. */
export function buildCredit(parts: { credit?: string; attribution?: string; license?: string }): string | null {
  const explicit = String(parts.credit ?? '').trim();
  if (explicit) return explicit.slice(0, 300);
  const bits = [String(parts.attribution ?? '').trim(), String(parts.license ?? '').trim()].filter(Boolean);
  return bits.length > 0 ? bits.join(' · ').slice(0, 300) : null;
}

export type FetchedImage = { dataUrl: string; bytes: number; width: number; sourceUrl: string };

/**
 * Fetch one image, following redirects by hand so every hop is re-checked
 * against the allowlist. Rejects anything that isn't an image, or that is
 * larger than the raw byte cap.
 */
async function fetchAllowed(startUrl: string): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUrl(current)) throw new Error(`Refusing to fetch a non-Wikimedia URL (${safeHost(current)})`);
    const res = await fetch(current, {
      redirect: 'manual',
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Redirect without a location (HTTP ${res.status})`);
      current = new URL(location, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`Source returned HTTP ${res.status}`);

    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) throw new Error(`Source is not an image (${contentType || 'unknown type'})`);

    const declared = Number(res.headers.get('content-length') ?? '0');
    if (declared && declared > MAX_RAW_BYTES) throw new Error('Source image is too large to download');

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > MAX_RAW_BYTES) throw new Error('Source image is too large to download');
    if (buffer.length === 0) throw new Error('Source returned an empty body');
    return { buffer, contentType, finalUrl: current };
  }
  throw new Error('Too many redirects');
}

function safeHost(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return 'invalid URL';
  }
}

/**
 * Resolve a user-supplied reference to a stored-ready data URL, stepping the
 * requested width down until the encoded result fits `maxBytes`.
 */
export async function fetchStadiumImage(reference: string, maxBytes: number): Promise<FetchedImage> {
  const fileName = commonsFileName(reference);
  if (!fileName) {
    throw new Error('Not a Wikimedia Commons image link — expected a commons.wikimedia.org or upload.wikimedia.org URL');
  }
  let lastBytes = 0;
  for (const width of WIDTH_LADDER) {
    const url = filePathUrl(fileName, width);
    const { buffer, contentType, finalUrl } = await fetchAllowed(url);
    const dataUrl = `data:${contentType};base64,${buffer.toString('base64')}`;
    lastBytes = dataUrl.length;
    if (dataUrl.length <= maxBytes) {
      return { dataUrl, bytes: dataUrl.length, width, sourceUrl: finalUrl };
    }
  }
  throw new Error(`Image still ${Math.round(lastBytes / 1024)} KB at the smallest width — too large to store`);
}
