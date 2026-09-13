import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchStadiumImage } from './stadiumImageImport';

/* The network is stubbed here: what's under test is the fetch *policy* —
   that every redirect hop is re-checked against the allowlist, that a
   non-image is refused, and that the width ladder steps down until the
   encoded result fits. */

const CAP = 600 * 1024;

function imageResponse(bytes: number, type = 'image/jpeg') {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': type } });
}
function redirectTo(location: string, status = 302) {
  return new Response(null, { status, headers: { location } });
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchStadiumImage', () => {
  it('follows a Commons redirect to upload.wikimedia.org and stores the bytes', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('https://commons.wikimedia.org/')) {
        return redirectTo('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/1280px-X.jpg');
      }
      return imageResponse(1000);
    }));

    const out = await fetchStadiumImage('https://commons.wikimedia.org/wiki/File:X.jpg', CAP);
    expect(out.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(out.width).toBe(1280);
    expect(calls[0]).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg?width=1280');
    expect(calls[1]).toContain('upload.wikimedia.org');
  });

  it('refuses a redirect that leaves Wikimedia', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.startsWith('https://commons.wikimedia.org/')) return redirectTo('https://evil.example.com/x.jpg');
      return imageResponse(1000);
    }));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/non-Wikimedia URL/i);
  });

  it('refuses a redirect to a private address', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.startsWith('https://commons.wikimedia.org/')) return redirectTo('http://169.254.169.254/latest/meta-data/');
      return imageResponse(1000);
    }));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/non-Wikimedia URL/i);
  });

  it('gives up rather than following a redirect loop forever', async () => {
    let hops = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      hops++;
      return redirectTo('https://upload.wikimedia.org/next.jpg');
    }));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/too many redirects/i);
    expect(hops).toBeLessThanOrEqual(7);
  });

  it('refuses a response that is not an image', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/not an image/i);
  });

  it('reports an HTTP error from the source', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404, headers: { 'content-type': 'text/plain' } })));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/HTTP 404/);
  });

  it('refuses an oversized download by its declared length', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(10), {
      status: 200,
      headers: { 'content-type': 'image/jpeg', 'content-length': String(20 * 1024 * 1024) },
    })));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/too large to download/i);
  });

  it('refuses an empty body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => imageResponse(0)));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/empty body/i);
  });

  it('steps the width down until the encoded image fits the cap', async () => {
    // Too big at 1280 and 1024, fits at 800.
    const sizes: Record<number, number> = { 1280: 900_000, 1024: 700_000, 800: 100_000, 640: 50_000 };
    const widths: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const w = Number(new URL(url).searchParams.get('width'));
      widths.push(w);
      return imageResponse(sizes[w]);
    }));
    const out = await fetchStadiumImage('File:X.jpg', CAP);
    expect(widths).toEqual([1280, 1024, 800]);
    expect(out.width).toBe(800);
    expect(out.bytes).toBeLessThanOrEqual(CAP);
  });

  it('fails cleanly when even the smallest width is too big', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => imageResponse(900_000)));
    await expect(fetchStadiumImage('File:X.jpg', CAP)).rejects.toThrow(/too large to store/i);
  });

  it('never reaches the network for a non-Wikimedia reference', async () => {
    const spy = vi.fn(async () => imageResponse(10));
    vi.stubGlobal('fetch', spy);
    await expect(fetchStadiumImage('https://evil.example.com/x.jpg', CAP)).rejects.toThrow(/Not a Wikimedia/i);
    expect(spy).not.toHaveBeenCalled();
  });
});
