import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  backfillTeamLogos,
  clearTeamLogoBase64,
  createTeamLogoStore,
  deleteTeamLogo,
  resolveTeamLogoSource,
  saveTeamLogo,
} from './teamLogoStorage';

const PNG = `data:image/png;base64,${Buffer.from('crest-png-bytes').toString('base64')}`;
const WEBP = `data:image/webp;base64,${Buffer.from('other-webp-bytes').toString('base64')}`;
const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`;
const ENV = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test' };

type Call = { url: string; method: string };

function fakeFetch(opts: { uploadStatus?: number; headLength?: number } = {}) {
  const calls: Call[] = [];
  const fn = async (url: string, init: any = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method });
    const reply = (status: number, body = '', headers: Record<string, string> = {}) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
      text: async () => body,
    });
    if (url.includes('/storage/v1/bucket/') && method === 'GET') return reply(200, '{"public":true}');
    if (url.includes('/storage/v1/object/public/') && method === 'HEAD') {
      return reply(200, '', { 'content-length': String(opts.headLength ?? 15) });
    }
    if (url.includes('/storage/v1/object/') && method === 'POST') return reply(opts.uploadStatus ?? 200, '{}');
    if (url.includes('/storage/v1/object/') && method === 'DELETE') return reply(200, '{}');
    return reply(500);
  };
  return { fn, calls };
}

let raw: Database.Database;
const db: any = {
  get: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...p),
  all: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...p),
  run: async (sql: string, ...p: unknown[]) => raw.prepare(sql).run(...p),
};
const row = (team: string) => raw.prepare('SELECT * FROM team_logos WHERE team_name = ?').get(team) as any;

beforeEach(() => {
  raw = new Database(':memory:');
  raw.exec(`CREATE TABLE team_logos (
    team_name TEXT PRIMARY KEY, logo_data_url TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    storage_path TEXT, mime_type TEXT, byte_size INTEGER)`);
});

describe('createTeamLogoStore', () => {
  it('uses its own bucket, not the stadium one', () => {
    expect(createTeamLogoStore({ env: ENV }).config?.bucket).toBe('team-logos');
    expect(createTeamLogoStore({ env: { ...ENV, STADIUM_IMAGES_BUCKET: 'x-y' } }).config?.bucket).toBe('team-logos');
    expect(createTeamLogoStore({ env: { ...ENV, TEAM_LOGOS_BUCKET: 'crests' } }).config?.bucket).toBe('crests');
  });
});

describe('saveTeamLogo', () => {
  it('uploads the crest, records the object and keeps the base-64 copy', async () => {
    const { fn, calls } = fakeFetch();
    const store = createTeamLogoStore({ env: ENV, fetch: fn });
    expect(await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: PNG })).toEqual({ storedInBucket: true });
    expect(row('Hapoel')).toMatchObject({ logo_data_url: PNG, mime_type: 'image/png', byte_size: 15 });
    expect(row('Hapoel').storage_path).toMatch(/^[0-9a-f]{64}\.png$/);
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/object/team-logos/'))).toBe(true);
  });

  it('drops the base-64 copy when asked and the upload worked', async () => {
    const store = createTeamLogoStore({ env: ENV, fetch: fakeFetch().fn });
    await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: PNG, keepBase64WhenStored: false });
    expect(row('Hapoel').logo_data_url).toBeNull();
    expect(row('Hapoel').storage_path).toMatch(/\.png$/);
  });

  it('keeps the base-64 copy when the upload fails, even when asked to drop it', async () => {
    const store = createTeamLogoStore({ env: ENV, fetch: fakeFetch({ uploadStatus: 500 }).fn });
    await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: PNG, keepBase64WhenStored: false }, () => {});
    expect(row('Hapoel')).toMatchObject({ logo_data_url: PNG, storage_path: null });
  });

  it('still saves the crest when the upload fails', async () => {
    const store = createTeamLogoStore({ env: ENV, fetch: fakeFetch({ uploadStatus: 500 }).fn });
    expect(await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: PNG }, () => {})).toEqual({ storedInBucket: false });
    expect(row('Hapoel')).toMatchObject({ logo_data_url: PNG, storage_path: null });
  });

  it('keeps an SVG crest in the database only', async () => {
    const store = createTeamLogoStore({ env: ENV, fetch: fakeFetch().fn });
    await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: SVG }, () => {});
    expect(row('Hapoel')).toMatchObject({ logo_data_url: SVG, storage_path: null });
  });

  it('behaves as before when storage is off', async () => {
    await saveTeamLogo(db, createTeamLogoStore({ env: {} }), { teamName: 'Hapoel', dataUrl: PNG });
    expect(row('Hapoel')).toMatchObject({ logo_data_url: PNG, storage_path: null });
  });

  it('replaces a crest and removes the old object only when no other team uses it', async () => {
    const { fn, calls } = fakeFetch();
    const store = createTeamLogoStore({ env: ENV, fetch: fn });
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url, storage_path) VALUES
      ('Hapoel', 'x', 'old.png'), ('Hapoel B', 'x', 'old.png')`);
    await saveTeamLogo(db, store, { teamName: 'Hapoel', dataUrl: WEBP });
    expect(row('Hapoel').logo_data_url).toBe(WEBP);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await saveTeamLogo(db, store, { teamName: 'Hapoel B', dataUrl: WEBP });
    const deletes = calls.filter((c) => c.method === 'DELETE');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].url).toMatch(/\/team-logos\/old\.png$/);
  });
});

describe('deleteTeamLogo', () => {
  it('deletes the row and its now-unused object', async () => {
    const { fn, calls } = fakeFetch();
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url, storage_path) VALUES ('Hapoel', 'x', 'a.png')`);
    await deleteTeamLogo(db, createTeamLogoStore({ env: ENV, fetch: fn }), 'Hapoel');
    expect(row('Hapoel')).toBeUndefined();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });
});

describe('backfillTeamLogos', () => {
  it('copies database-only crests, skips SVG, and leaves updated_at alone', async () => {
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url, updated_at) VALUES
      ('A', '${PNG}', '2026-01-01 00:00:00'), ('B', '${SVG}', '2026-01-01 00:00:00')`);
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url, storage_path) VALUES ('C', '${WEBP}', 'done.webp')`);
    const store = createTeamLogoStore({ env: ENV, fetch: fakeFetch().fn });
    const skip = new Set<string>();
    const first = await backfillTeamLogos(db, store, { skip });
    expect(first.uploaded.map((u) => u.team)).toEqual(['A']);
    expect(first.failed.map((f) => f.team)).toEqual(['B']);
    expect(first.remaining).toBe(1);
    expect(row('A').storage_path).toMatch(/\.png$/);
    expect(row('A').updated_at).toBe('2026-01-01 00:00:00');
    expect(row('C').storage_path).toBe('done.webp');
    const second = await backfillTeamLogos(db, store, { skip });
    expect(second.uploaded).toHaveLength(0);
    expect(second.failed).toHaveLength(0);
  });

  it('does not record an object the CDN serves with the wrong size', async () => {
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url) VALUES ('A', '${PNG}')`);
    const { fn, calls } = fakeFetch({ headLength: 3 });
    const out = await backfillTeamLogos(db, createTeamLogoStore({ env: ENV, fetch: fn }));
    expect(out.failed[0].reason).toMatch(/size mismatch/);
    expect(row('A').storage_path).toBeNull();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('refuses to run when uploads are off', async () => {
    await expect(backfillTeamLogos(db, createTeamLogoStore({ env: {} }))).rejects.toThrow(/uploads are off/);
  });
});

describe('clearTeamLogoBase64', () => {
  it('clears only crests already in the bucket', async () => {
    raw.exec(`INSERT INTO team_logos (team_name, logo_data_url, storage_path) VALUES
      ('A', '${PNG}', 'a.png'), ('B', '${SVG}', NULL)`);
    expect(await clearTeamLogoBase64(db)).toBe(1);
    expect(row('A').logo_data_url).toBeNull();
    expect(row('B').logo_data_url).toBe(SVG);
    expect(await clearTeamLogoBase64(db)).toBe(0);
  });
});

describe('resolveTeamLogoSource', () => {
  const on = createTeamLogoStore({ env: ENV });
  const off = createTeamLogoStore({ env: {} });
  it('redirects to the team-logos bucket when the row has an object', () => {
    expect(resolveTeamLogoSource({ logo_data_url: PNG, storage_path: 'h.png' }, on)).toEqual({
      kind: 'redirect', url: 'https://abc.supabase.co/storage/v1/object/public/team-logos/h.png',
    });
  });
  it('serves the base-64 copy when storage is off', () => {
    expect(resolveTeamLogoSource({ logo_data_url: PNG, storage_path: 'h.png' }, off)).toMatchObject({ kind: 'inline', mime: 'image/png' });
  });
  it('is missing when the crest is only in the bucket and storage is off', () => {
    expect(resolveTeamLogoSource({ logo_data_url: null, storage_path: 'h.png' }, off)).toEqual({ kind: 'missing' });
  });
  it('is missing with no row', () => {
    expect(resolveTeamLogoSource(undefined, on)).toEqual({ kind: 'missing' });
  });
});
