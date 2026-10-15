import { describe, it, expect, vi, afterEach } from 'vitest';
import { importTrophyPhotos, looksLikeTrophyFile, isWinResult, TROPHY_SOURCES } from './trophyPhotoImporter';

/* Network and DB are stubbed. Under test: only WON competitions are looked
   up, a main-article image must be named like a trophy, user uploads are
   never overwritten, and a miss is not retried on every boot. */

type Written = { sql: string; params: any[] };

function fakeDb(opts: {
  trophies?: Array<{ competition: string; result: string }>;
  leagueTitles?: string[];
  existing?: string[];
  config?: Record<string, string>;
}) {
  const written: Written[] = [];
  const config = { ...(opts.config ?? {}) };
  return {
    written,
    config,
    isPg: false,
    async all(sql: string) {
      if (/FROM season_trophies/i.test(sql)) return opts.trophies ?? [];
      if (/FROM seasons/i.test(sql)) return (opts.leagueTitles ?? []).map((league_name) => ({ league_name }));
      if (/FROM competition_trophies/i.test(sql)) return (opts.existing ?? []).map((competition) => ({ competition }));
      return [];
    },
    async get(sql: string, key: string) {
      if (/FROM app_config/i.test(sql)) return config[key] ? { value: config[key] } : undefined;
      return undefined;
    },
    async run(sql: string, ...params: any[]) {
      written.push({ sql, params });
      if (/app_config/i.test(sql)) config[params[0]] = params[1];
      return { changes: 1 } as any;
    },
  } as any;
}

function apiResponse(thumb: string | null) {
  const page = { thumbnail: thumb ? { source: thumb } : undefined };
  return new Response(JSON.stringify({ query: { pages: [page] } }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
}
function imageResponse(bytes: number) {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': 'image/jpeg' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('helpers', () => {
  it('recognises trophy-like file names', () => {
    expect(looksLikeTrophyFile('https://upload.wikimedia.org/thumb/a/ab/DFB-Pokal_trophy.jpg/256px-DFB-Pokal_trophy.jpg')).toBe(true);
    expect(looksLikeTrophyFile('https://upload.wikimedia.org/x/%D7%92%D7%91%D7%99%D7%A2.jpg')).toBe(true); // גביע
    expect(looksLikeTrophyFile('https://upload.wikimedia.org/x/Allianz_Arena_2015.jpg')).toBe(false);
    expect(looksLikeTrophyFile('https://upload.wikimedia.org/x/Bundesliga_logo.png')).toBe(false);
  });
  it('reads win results the way the server does', () => {
    expect(isWinResult('winner')).toBe(true);
    expect(isWinResult('position-1')).toBe(true);
    expect(isWinResult('runner-up')).toBe(false);
    expect(isWinResult('position-2')).toBe(false);
  });
});

describe('importTrophyPhotos', () => {
  it('only looks up competitions that were won', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/w/api.php')) return apiResponse('https://upload.wikimedia.org/thumb/x/Meisterschale.jpg/256px-Meisterschale.jpg');
      return imageResponse(2000);
    }));
    const db = fakeDb({
      trophies: [{ competition: 'Bundesliga', result: 'winner' }, { competition: 'DFB-Pokal', result: 'runner-up' }],
    });
    const out = await importTrophyPhotos(db);
    expect(out.won).toEqual(['Bundesliga']);
    expect(out.imported.map((i) => i.competition)).toEqual(['Bundesliga']);
    const api = new URL(calls[0]);
    expect(api.searchParams.get('titles')).toBe(TROPHY_SOURCES.Bundesliga[0].article);
    expect(api.searchParams.get('pilicense')).toBe('free');
    expect(api.searchParams.get('pithumbsize')).toBe('256');
    expect(db.written.some((w: Written) => /INSERT OR IGNORE INTO competition_trophies/.test(w.sql))).toBe(true);
  });

  it('counts a 1st-place league finish as a win', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => apiResponse(null)));
    const db = fakeDb({ leagueTitles: ["Ligat Ha'Al"] });
    const out = await importTrophyPhotos(db);
    expect(out.won).toEqual(["Ligat Ha'Al"]);
  });

  it('rejects a main-article image that is not named like a trophy (logo / stadium)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/w/api.php')) return apiResponse('https://upload.wikimedia.org/x/Wembley_Stadium_2019.jpg');
      return imageResponse(2000);
    }));
    const db = fakeDb({ trophies: [{ competition: 'FA Cup', result: 'winner' }] });
    const out = await importTrophyPhotos(db);
    expect(out.imported).toHaveLength(0);
    expect(out.failed.map((f) => f.competition)).toEqual(['FA Cup']);
  });

  it('never touches a competition that already has a picture', async () => {
    const fetchSpy = vi.fn(async () => apiResponse(null));
    vi.stubGlobal('fetch', fetchSpy);
    const db = fakeDb({ trophies: [{ competition: 'Bundesliga', result: 'winner' }], existing: ['Bundesliga'] });
    const out = await importTrophyPhotos(db);
    expect(out.skipped_existing).toEqual(['Bundesliga']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lists won competitions with no lookup entry for manual upload', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const db = fakeDb({ trophies: [{ competition: 'Some Local Cup', result: 'winner' }] });
    const out = await importTrophyPhotos(db);
    expect(out.no_source).toEqual(['Some Local Cup']);
  });

  it('does not re-ask Wikipedia within a week of a miss, unless forced', async () => {
    const fetchSpy = vi.fn(async () => apiResponse(null));
    vi.stubGlobal('fetch', fetchSpy);
    const db = fakeDb({
      trophies: [{ competition: 'Toto Cup', result: 'winner' }],
      config: { 'trophy_import_miss:Toto Cup': new Date().toISOString() },
    });
    const out = await importTrophyPhotos(db);
    expect(out.skipped_recent_miss).toEqual(['Toto Cup']);
    expect(fetchSpy).not.toHaveBeenCalled();
    await importTrophyPhotos(db, () => {}, { force: true });
    expect(fetchSpy).toHaveBeenCalled();
  });
});

import { searchCommonsTrophies, storeCommonsTrophy, commonsQueriesFor, isWikimediaUpload } from './trophyPhotoImporter';

function commonsPage(title: string, opts: { mime?: string; thumb?: string; index?: number } = {}) {
  return {
    title,
    index: opts.index ?? 1,
    imageinfo: [{
      mime: opts.mime ?? 'image/jpeg',
      thumburl: opts.thumb ?? `https://upload.wikimedia.org/thumb/${encodeURIComponent(title)}/256px.jpg`,
      thumbwidth: 256, thumbheight: 256,
      descriptionurl: 'https://commons.wikimedia.org/wiki/' + title,
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a href="x">Jane</a>' } },
    }],
  };
}
const commonsResponse = (pages: any[]) =>
  new Response(JSON.stringify({ query: { pages } }), { status: 200, headers: { 'content-type': 'application/json' } });

describe('Commons picker', () => {
  it('searches Hebrew + English phrases for Israeli cups', () => {
    const q = commonsQueriesFor('State Cup');
    expect(q).toContain('גביע המדינה');
    expect(q).toContain('State Cup trophy');
  });

  it('offers only trophy-named photos on upload.wikimedia.org, deduped, in rank order', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => commonsResponse([
      commonsPage('File:FA Cup trophy 2019.jpg', { index: 2 }),
      commonsPage('File:Wembley stadium.jpg', { index: 1 }),
      commonsPage('File:FA Cup logo.svg', { mime: 'image/svg+xml', index: 3 }),
      commonsPage('File:Cup evil.jpg', { thumb: 'https://evil.example/x.jpg', index: 4 }),
      commonsPage('File:FA Cup winners trophy.jpg', { index: 5 }),
    ])));
    const out = await searchCommonsTrophies('FA Cup');
    expect(out.map((c) => c.title)).toEqual(['File:FA Cup trophy 2019.jpg', 'File:FA Cup winners trophy.jpg']);
    expect(out[0].license).toBe('CC BY-SA 4.0');
    expect(out[0].artist).toBe('Jane');
  });

  it('stores only a re-resolved Commons file, with a credit', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('commons.wikimedia.org')) return commonsResponse([commonsPage('File:Toto Cup trophy.jpg')]);
      return new Response(new Uint8Array(3000), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }));
    const db = fakeDb({});
    const ok = await storeCommonsTrophy(db, 'Toto Cup', 'File:Toto Cup trophy.jpg');
    expect('credit' in ok && ok.credit).toContain('Wikimedia Commons · Toto Cup trophy.jpg · CC BY-SA 4.0 · Jane');
    expect(db.written.some((w: Written) => /ON CONFLICT\(competition\) DO UPDATE/.test(w.sql))).toBe(true);

    const bad = await storeCommonsTrophy(db, 'Toto Cup', 'https://evil.example/x.jpg');
    expect('error' in bad).toBe(true);
    expect(isWikimediaUpload('https://upload.wikimedia.org/a.jpg')).toBe(true);
    expect(isWikimediaUpload('http://upload.wikimedia.org/a.jpg')).toBe(false);
    expect(isWikimediaUpload('https://upload.wikimedia.org.evil.com/a.jpg')).toBe(false);
  });
});
