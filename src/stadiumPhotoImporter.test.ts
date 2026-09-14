import { describe, it, expect, vi, afterEach } from 'vitest';
import { importWikipediaStadiumPhotos } from './stadiumPhotoImporter';
import { WIKIPEDIA_STADIUMS } from './wikipediaStadiums';

/* Network and DB are both stubbed. What's under test is the import policy:
   what it asks Wikipedia for, which grounds it touches, what it refuses to
   store, and that it never overwrites a photo that already exists. */

type Written = { stadium: string; dataUrl: string; credit: string | null };

function fakeDb(opts: { known: string[]; existing?: string[] }) {
  const written: Written[] = [];
  return {
    written,
    isPg: false,
    async all(sql: string) {
      if (/FROM stadiums/i.test(sql)) return opts.known.map((name) => ({ name }));
      if (/FROM matches/i.test(sql)) return [];
      if (/FROM stadium_images/i.test(sql)) return (opts.existing ?? []).map((s) => ({ stadium_name: s }));
      return [];
    },
    async run(_sql: string, ...params: any[]) {
      written.push({ stadium: params[0], dataUrl: params[1], credit: params[2] ?? null });
      return { changes: 1 } as any;
    },
  } as any;
}

function apiResponse(thumbSource: string | null, missing = false) {
  const page = missing ? { missing: true } : { thumbnail: thumbSource ? { source: thumbSource } : undefined };
  return new Response(JSON.stringify({ query: { pages: [page] } }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
}
function imageResponse(bytes: number, type = 'image/jpeg') {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': type } });
}

afterEach(() => vi.unstubAllGlobals());

// Old Trafford is in the map, so it is a safe fixture to drive one ground.
const ONE = 'Old Trafford';

describe('importWikipediaStadiumPhotos', () => {
  it('asks Wikipedia for a wide, freely licensed lead image', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/w/api.php')) return apiResponse('https://upload.wikimedia.org/x.jpg');
      return imageResponse(1000);
    }));
    const db = fakeDb({ known: [ONE] });
    const out = await importWikipediaStadiumPhotos(db);

    const api = new URL(calls[0]);
    expect(api.hostname).toBe('en.wikipedia.org');
    expect(api.searchParams.get('titles')).toBe(WIKIPEDIA_STADIUMS[ONE].article);
    expect(api.searchParams.get('pithumbsize')).toBe('1280');
    expect(api.searchParams.get('pilicense')).toBe('free');
    expect(api.searchParams.get('redirects')).toBe('1');
    expect(out.imported).toContain(ONE);
  });

  it('credits the article it came from', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/w/api.php') ? apiResponse('https://upload.wikimedia.org/x.jpg') : imageResponse(1000)));
    const db = fakeDb({ known: [ONE] });
    await importWikipediaStadiumPhotos(db);
    const row = db.written.find((w: Written) => w.stadium === ONE);
    expect(row.credit).toBe(`Wikipedia · ${WIKIPEDIA_STADIUMS[ONE].article}`);
    expect(row.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('falls back to the other wiki when the first has no page', async () => {
    const hosts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/w/api.php')) {
        const host = new URL(url).hostname;
        hosts.push(host);
        return apiResponse(null, host === 'en.wikipedia.org');
      }
      return imageResponse(1000);
    }));
    const db = fakeDb({ known: [ONE] });
    await importWikipediaStadiumPhotos(db);
    expect(hosts).toEqual(['en.wikipedia.org', 'he.wikipedia.org']);
  });

  it('reports a ground whose article has no lead image, and stores nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/w/api.php') ? apiResponse(null) : imageResponse(1000)));
    const db = fakeDb({ known: [ONE] });
    const out = await importWikipediaStadiumPhotos(db);
    expect(out.imported).toHaveLength(0);
    expect(out.failed.find((f) => f.stadium === ONE)?.reason).toMatch(/no wikipedia lead image/i);
    expect(db.written).toHaveLength(0);
  });

  it('refuses an SVG lead image — that is a map, not a photo of the ground', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/w/api.php') ? apiResponse('https://upload.wikimedia.org/plan.svg') : imageResponse(1000)));
    const db = fakeDb({ known: [ONE] });
    const out = await importWikipediaStadiumPhotos(db);
    expect(out.imported).toHaveLength(0);
    expect(db.written).toHaveLength(0);
  });

  it('refuses a non-image response and an oversized one', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/w/api.php')
        ? apiResponse('https://upload.wikimedia.org/x.jpg')
        : new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    let out = await importWikipediaStadiumPhotos(fakeDb({ known: [ONE] }));
    expect(out.failed[0].reason).toMatch(/unsupported content-type/i);

    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/w/api.php') ? apiResponse('https://upload.wikimedia.org/x.jpg') : imageResponse(600 * 1024)));
    out = await importWikipediaStadiumPhotos(fakeDb({ known: [ONE] }));
    expect(out.failed[0].reason).toMatch(/too large/i);
  });

  it('never touches a ground that already has a photo', async () => {
    const spy = vi.fn(async () => imageResponse(10));
    vi.stubGlobal('fetch', spy);
    const db = fakeDb({ known: [ONE], existing: [ONE] });
    const out = await importWikipediaStadiumPhotos(db);
    expect(out.skipped_existing).toContain(ONE);
    expect(db.written).toHaveLength(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('skips grounds this database has never heard of, without fetching', async () => {
    const spy = vi.fn(async () => imageResponse(10));
    vi.stubGlobal('fetch', spy);
    const db = fakeDb({ known: [] });
    const out = await importWikipediaStadiumPhotos(db);
    expect(out.imported).toHaveLength(0);
    expect(out.skipped_not_in_db.length).toBe(Object.keys(WIKIPEDIA_STADIUMS).length);
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps going after one ground fails', async () => {
    const known = [ONE, 'Anfield'];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/w/api.php')) {
        return new URL(url).searchParams.get('titles') === 'Old Trafford'
          ? apiResponse(null)
          : apiResponse('https://upload.wikimedia.org/x.jpg');
      }
      return imageResponse(1000);
    }));
    const out = await importWikipediaStadiumPhotos(fakeDb({ known }));
    expect(out.failed.map((f) => f.stadium)).toContain(ONE);
    expect(out.imported).toContain('Anfield');
  });
});

describe('WIKIPEDIA_STADIUMS', () => {
  it('gives every ground a non-empty article title', () => {
    for (const [stadium, entry] of Object.entries(WIKIPEDIA_STADIUMS)) {
      expect(entry.article, stadium).toBeTruthy();
      expect(entry.article.trim(), stadium).toBe(entry.article);
    }
  });

  it('only uses wikis the importer knows how to query', () => {
    for (const [stadium, entry] of Object.entries(WIKIPEDIA_STADIUMS)) {
      if (entry.wiki) expect(['en', 'he'], stadium).toContain(entry.wiki);
    }
  });

  it('only names grounds that are actually in the catalogue', async () => {
    // A key that doesn't match a seeded ground can never match anything, so
    // the entry would sit there looking mapped and quietly do nothing.
    const { STADIUMS_SEED } = await import('./db');
    const known = new Set(STADIUMS_SEED.map((s) => s.name));
    const orphans = Object.keys(WIKIPEDIA_STADIUMS).filter((name) => !known.has(name));
    expect(orphans).toEqual([]);
  });

  it('sends Hebrew article titles to the Hebrew wiki', () => {
    // The importer's fallback retries the *same* title on the other wiki, so
    // a Hebrew title left on the default (en) wiki would miss twice.
    const misrouted = Object.entries(WIKIPEDIA_STADIUMS)
      .filter(([, e]) => /[\u0590-\u05FF]/.test(e.article) && e.wiki !== 'he')
      .map(([name]) => name);
    expect(misrouted).toEqual([]);
  });

  it('does not map two grounds to the same article', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const [stadium, entry] of Object.entries(WIKIPEDIA_STADIUMS)) {
      const prev = seen.get(entry.article);
      if (prev) clashes.push(`${prev} and ${stadium} both → ${entry.article}`);
      seen.set(entry.article, stadium);
    }
    expect(clashes).toEqual([]);
  });
});
