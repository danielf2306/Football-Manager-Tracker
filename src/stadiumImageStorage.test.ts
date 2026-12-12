import { describe, it, expect } from 'vitest';
import {
  createStadiumImageStore,
  parseImageDataUrl,
  publicObjectUrl,
  releaseStoragePathIfUnused,
  resolveStadiumImageSource,
  saveStadiumImage,
  storageConfigFromEnv,
  storageObjectPath,
  supabaseUrlFromDatabaseUrl,
  clearStoredBase64,
} from './stadiumImageStorage';

const JPEG = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-bytes').toString('base64')}`;
const PNG = `data:image/png;base64,${Buffer.from('other-png-bytes').toString('base64')}`;
const ENV = { SUPABASE_URL: 'https://abc.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test' };

type Call = { url: string; method: string; headers: Record<string, string> };

function fakeFetch(opts: { bucketExists?: boolean; uploadStatus?: number; headLength?: number } = {}) {
  const calls: Call[] = [];
  const fn = async (url: string, init: any = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method, headers: init.headers ?? {} });
    const reply = (status: number, body = '', headers: Record<string, string> = {}) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
      text: async () => body,
    });
    if (url.includes('/storage/v1/bucket/') && method === 'GET') {
      return opts.bucketExists === false ? reply(404, '{"error":"not found"}') : reply(200, '{"public":true}');
    }
    if (url.endsWith('/storage/v1/bucket') && method === 'POST') return reply(200, '{"name":"stadium-images"}');
    if (url.includes('/storage/v1/object/public/') && method === 'HEAD') {
      return reply(200, '', { 'content-length': String(opts.headLength ?? 15) });
    }
    if (url.includes('/storage/v1/object/') && method === 'POST') return reply(opts.uploadStatus ?? 200, '{}');
    if (url.includes('/storage/v1/object/') && method === 'DELETE') return reply(200, '{}');
    return reply(500);
  };
  return { fn, calls };
}

/** A tiny in-memory stadium_images table that understands the few
 *  statements the storage helpers send. */
function fakeDb(rows: Record<string, { image_data_url: string; storage_path: string | null }> = {}) {
  const runs: string[] = [];
  return {
    rows,
    runs,
    async all() { return []; },
    async get(sql: string, ...params: any[]) {
      if (/storage_path IS NOT NULL AND image_data_url IS NOT NULL/.test(sql)) {
        return Object.values(rows).some((r) => r.storage_path && r.image_data_url) ? { p: 1 } : undefined;
      }
      if (/WHERE storage_path = \?/.test(sql)) {
        return Object.values(rows).some((r) => r.storage_path === params[0]) ? { used: 1 } : undefined;
      }
      if (/WHERE stadium_name = \?/.test(sql)) return rows[params[0]] ?? undefined;
      return undefined;
    },
    async run(sql: string, ...params: any[]) {
      runs.push(sql);
      if (/^UPDATE stadium_images SET image_data_url = NULL/.test(sql)) {
        let changes = 0;
        for (const r of Object.values(rows)) {
          if (r.storage_path && r.image_data_url) { (r as any).image_data_url = null; changes++; }
        }
        return { changes, lastInsertRowid: 0 };
      }
      const [name, dataUrl, , storagePath] = params;
      if (rows[name] && /DO NOTHING/.test(sql)) return { changes: 0, lastInsertRowid: 0 };
      rows[name] = { image_data_url: dataUrl, storage_path: storagePath };
      return { changes: 1, lastInsertRowid: 0 };
    },
  };
}

describe('parseImageDataUrl', () => {
  it('reads the type and bytes of a base64 image', () => {
    const parsed = parseImageDataUrl(JPEG)!;
    expect(parsed.mime).toBe('image/jpeg');
    expect(parsed.ext).toBe('jpg');
    expect(parsed.bytes.toString()).toBe('fake-jpeg-bytes');
  });

  it('normalises image/jpg and rejects types we do not store', () => {
    expect(parseImageDataUrl('data:image/jpg;base64,AAAA')!.mime).toBe('image/jpeg');
    expect(parseImageDataUrl('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(parseImageDataUrl('https://example.com/a.jpg')).toBeNull();
    expect(parseImageDataUrl('')).toBeNull();
  });
});

describe('storageObjectPath', () => {
  it('names objects by the hash of their bytes', () => {
    const a = storageObjectPath(Buffer.from('x'), 'jpg');
    expect(a).toMatch(/^[0-9a-f]{64}\.jpg$/);
    expect(storageObjectPath(Buffer.from('x'), 'jpg')).toBe(a);
    expect(storageObjectPath(Buffer.from('y'), 'jpg')).not.toBe(a);
  });
});

describe('supabaseUrlFromDatabaseUrl', () => {
  const ref = 'abcdefghijklmnopqrst';
  it('reads the project from the direct host and from the pooler user', () => {
    expect(supabaseUrlFromDatabaseUrl(`postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`))
      .toBe(`https://${ref}.supabase.co`);
    expect(supabaseUrlFromDatabaseUrl(`postgres://postgres.${ref}:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres`))
      .toBe(`https://${ref}.supabase.co`);
  });

  it('ignores databases that are not Supabase', () => {
    expect(supabaseUrlFromDatabaseUrl('postgresql://u:p@ep-x.neon.tech/db')).toBeNull();
    expect(supabaseUrlFromDatabaseUrl(`postgresql://someone:pw@x.pooler.supabase.com/db`)).toBeNull();
    expect(supabaseUrlFromDatabaseUrl(undefined)).toBeNull();
    expect(supabaseUrlFromDatabaseUrl('nonsense')).toBeNull();
  });

  it('is used when SUPABASE_URL is unset, so a shared-database client finds the bucket', () => {
    const config = storageConfigFromEnv({ DATABASE_URL: `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres` });
    expect(config).toEqual({ url: `https://${ref}.supabase.co`, bucket: 'stadium-images', serviceKey: null });
    expect(storageConfigFromEnv({ SUPABASE_URL: 'https://other.supabase.co', DATABASE_URL: `postgresql://postgres:pw@db.${ref}.supabase.co/postgres` })!.url)
      .toBe('https://other.supabase.co');
  });
});

describe('storageConfigFromEnv', () => {
  it('is off without SUPABASE_URL or with a non-https URL', () => {
    expect(storageConfigFromEnv({})).toBeNull();
    expect(storageConfigFromEnv({ SUPABASE_URL: 'http://abc.supabase.co' })).toBeNull();
    expect(storageConfigFromEnv({ SUPABASE_URL: 'not a url' })).toBeNull();
  });

  it('serves reads with just the URL and uploads only with the key', () => {
    expect(storageConfigFromEnv({ SUPABASE_URL: 'https://abc.supabase.co/' })).toEqual({
      url: 'https://abc.supabase.co', bucket: 'stadium-images', serviceKey: null,
    });
    expect(createStadiumImageStore({ env: { SUPABASE_URL: 'https://abc.supabase.co' } }).canUpload).toBe(false);
    expect(createStadiumImageStore({ env: ENV }).canUpload).toBe(true);
  });

  it('builds the public CDN URL', () => {
    const config = storageConfigFromEnv(ENV)!;
    expect(publicObjectUrl(config, 'abc.jpg')).toBe(
      'https://abc.supabase.co/storage/v1/object/public/stadium-images/abc.jpg');
  });
});

describe('createStadiumImageStore().upload', () => {
  it('does nothing when uploads are off', async () => {
    const { fn, calls } = fakeFetch();
    const store = createStadiumImageStore({ env: {}, fetch: fn });
    expect(await store.upload(JPEG)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('creates the bucket once as public, then uploads to a content-addressed path', async () => {
    const { fn, calls } = fakeFetch({ bucketExists: false });
    const store = createStadiumImageStore({ env: ENV, fetch: fn, log: () => {} });
    const meta = await store.upload(JPEG);
    await store.upload(PNG);

    expect(meta).toEqual({
      storage_path: storageObjectPath(Buffer.from('fake-jpeg-bytes'), 'jpg'),
      mime_type: 'image/jpeg',
      byte_size: 15,
    });
    const creates = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/storage/v1/bucket'));
    expect(creates).toHaveLength(1);
    const uploads = calls.filter((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/'));
    expect(uploads).toHaveLength(2);
    expect(uploads[0].url).toBe(`https://abc.supabase.co/storage/v1/object/stadium-images/${meta!.storage_path}`);
    expect(uploads[0].headers['content-type']).toBe('image/jpeg');
  });

  it('sends a new-style secret key only as apikey, and a JWT key as Bearer too', async () => {
    const a = fakeFetch();
    await createStadiumImageStore({ env: ENV, fetch: a.fn }).upload(JPEG);
    expect(a.calls[0].headers.apikey).toBe('sb_secret_test');
    expect(a.calls[0].headers.authorization).toBeUndefined();

    const b = fakeFetch();
    await createStadiumImageStore({ env: { ...ENV, SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGc.x.y' }, fetch: b.fn }).upload(JPEG);
    expect(b.calls[0].headers.authorization).toBe('Bearer eyJhbGc.x.y');
  });

  it('throws when the upload fails', async () => {
    const { fn } = fakeFetch({ uploadStatus: 403 });
    const store = createStadiumImageStore({ env: ENV, fetch: fn });
    await expect(store.upload(JPEG)).rejects.toThrow(/HTTP 403/);
  });
});

describe('verify', () => {
  it('passes when the CDN serves the same size and fails on a mismatch', async () => {
    const meta = { storage_path: 'a.jpg', mime_type: 'image/jpeg', byte_size: 15 };
    const good = createStadiumImageStore({ env: ENV, fetch: fakeFetch({ headLength: 15 }).fn });
    expect(await good.verify(meta)).toEqual({ ok: true });
    const bad = createStadiumImageStore({ env: ENV, fetch: fakeFetch({ headLength: 9 }).fn });
    expect((await bad.verify(meta)).ok).toBe(false);
  });
});

describe('saveStadiumImage', () => {
  it('keeps the base64 copy and records the object when storage is on', async () => {
    const db = fakeDb();
    const store = createStadiumImageStore({ env: ENV, fetch: fakeFetch().fn });
    const out = await saveStadiumImage(db, store, { stadiumName: 'Anfield', dataUrl: JPEG, credit: null, onExisting: 'replace' });
    expect(out).toEqual({ written: true, storedInBucket: true });
    expect(db.rows.Anfield.image_data_url).toBe(JPEG);
    expect(db.rows.Anfield.storage_path).toMatch(/\.jpg$/);
  });

  it('drops the base64 copy when asked and the upload worked', async () => {
    const db = fakeDb();
    const store = createStadiumImageStore({ env: ENV, fetch: fakeFetch().fn });
    await saveStadiumImage(db, store,
      { stadiumName: 'Anfield', dataUrl: JPEG, credit: null, onExisting: 'replace', keepBase64WhenStored: false });
    expect(db.rows.Anfield.image_data_url).toBeNull();
    expect(db.rows.Anfield.storage_path).toMatch(/\.jpg$/);
  });

  it('keeps the base64 copy when the upload fails, even when asked to drop it', async () => {
    const db = fakeDb();
    const store = createStadiumImageStore({ env: ENV, fetch: fakeFetch({ uploadStatus: 500 }).fn });
    await saveStadiumImage(db, store,
      { stadiumName: 'Anfield', dataUrl: JPEG, credit: null, onExisting: 'replace', keepBase64WhenStored: false }, () => {});
    expect(db.rows.Anfield).toEqual({ image_data_url: JPEG, storage_path: null });
  });

  it('still saves the photo when the upload fails', async () => {
    const db = fakeDb();
    const store = createStadiumImageStore({ env: ENV, fetch: fakeFetch({ uploadStatus: 500 }).fn });
    const out = await saveStadiumImage(db, store,
      { stadiumName: 'Anfield', dataUrl: JPEG, credit: null, onExisting: 'replace' }, () => {});
    expect(out).toEqual({ written: true, storedInBucket: false });
    expect(db.rows.Anfield).toEqual({ image_data_url: JPEG, storage_path: null });
  });

  it('removes the replaced object only when no other stadium uses it', async () => {
    const { fn, calls } = fakeFetch();
    const store = createStadiumImageStore({ env: ENV, fetch: fn });
    const db = fakeDb({
      Anfield: { image_data_url: JPEG, storage_path: 'old.jpg' },
      'Anfield Road': { image_data_url: JPEG, storage_path: 'old.jpg' },
    });
    await saveStadiumImage(db, store, { stadiumName: 'Anfield', dataUrl: PNG, credit: null, onExisting: 'replace' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await saveStadiumImage(db, store, { stadiumName: 'Anfield Road', dataUrl: PNG, credit: null, onExisting: 'replace' });
    const deletes = calls.filter((c) => c.method === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url).toMatch(/\/old\.jpg$/);
  });

  it('leaves an existing photo alone in keep mode', async () => {
    const db = fakeDb({ Anfield: { image_data_url: PNG, storage_path: null } });
    const out = await saveStadiumImage(db, createStadiumImageStore({ env: {} }),
      { stadiumName: 'Anfield', dataUrl: JPEG, credit: null, onExisting: 'keep' });
    expect(out.written).toBe(false);
    expect(db.rows.Anfield.image_data_url).toBe(PNG);
  });
});

describe('clearStoredBase64', () => {
  it('clears only rows already in the bucket', async () => {
    const db = fakeDb({
      Anfield: { image_data_url: JPEG, storage_path: 'a.jpg' },
      Goodison: { image_data_url: PNG, storage_path: null },
    });
    expect(await clearStoredBase64(db)).toBe(1);
    expect(db.rows.Anfield.image_data_url).toBeNull();
    expect(db.rows.Goodison.image_data_url).toBe(PNG);
  });

  it('only reads when there is nothing to clear', async () => {
    const db = fakeDb({ Anfield: { image_data_url: null as any, storage_path: 'a.jpg' } });
    expect(await clearStoredBase64(db)).toBe(0);
    expect(db.runs).toHaveLength(0);
  });
});

describe('releaseStoragePathIfUnused', () => {
  it('does nothing when uploads are off', async () => {
    const { fn, calls } = fakeFetch();
    const store = createStadiumImageStore({ env: { SUPABASE_URL: ENV.SUPABASE_URL }, fetch: fn });
    await releaseStoragePathIfUnused(fakeDb(), store, 'a.jpg');
    expect(calls).toHaveLength(0);
  });
});

describe('resolveStadiumImageSource', () => {
  const on = createStadiumImageStore({ env: ENV });
  const off = createStadiumImageStore({ env: {} });

  it('redirects to the bucket when the row has an object and storage is on', () => {
    expect(resolveStadiumImageSource({ image_data_url: JPEG, storage_path: 'h.jpg' }, on)).toEqual({
      kind: 'redirect', url: 'https://abc.supabase.co/storage/v1/object/public/stadium-images/h.jpg',
    });
  });

  it('serves the base64 copy when storage is off or the row was never uploaded', () => {
    const fromOff = resolveStadiumImageSource({ image_data_url: JPEG, storage_path: 'h.jpg' }, off);
    expect(fromOff.kind).toBe('inline');
    const notUploaded = resolveStadiumImageSource({ image_data_url: JPEG, storage_path: null }, on);
    expect(notUploaded.kind === 'inline' && notUploaded.bytes.toString()).toBe('fake-jpeg-bytes');
  });

  it('reports missing and malformed rows', () => {
    expect(resolveStadiumImageSource(undefined, on).kind).toBe('missing');
    expect(resolveStadiumImageSource({ image_data_url: null, storage_path: 'h.jpg' }, off).kind).toBe('missing');
    expect(resolveStadiumImageSource({ image_data_url: 'garbage', storage_path: null }, on).kind).toBe('malformed');
  });
});
