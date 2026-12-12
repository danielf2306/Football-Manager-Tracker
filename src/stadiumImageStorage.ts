/* ──────────────────────────────────────────────────────────────────────────
   stadiumImageStorage — keep stadium photos in Supabase Storage instead of
   base-64 text inside Postgres.

   Why: stadium_images.image_data_url held ~113 MB of base-64 JPEGs, three
   quarters of the whole database. Moving the bytes to a public Storage
   bucket keeps the database small and lets the browser fetch photos from
   the CDN instead of through the Express server.

   How it switches on:
     SUPABASE_URL                 — read side. When set, a row that has a
                                    storage_path is served as a redirect to
                                    the bucket's public URL.
     SUPABASE_SERVICE_ROLE_KEY    — write side. When set too, every new or
                                    replaced photo is uploaded to the bucket
                                    and the row records where it went.
     STADIUM_IMAGES_BUCKET        — optional, defaults to "stadium-images".

   With neither set (SQLite, Electron, local dev) nothing changes: photos
   stay as base-64 in the column, exactly as before.

   When SUPABASE_URL is unset but DATABASE_URL points at a Supabase
   database, the project URL is worked out from it, so a client that shares
   the database (Electron) still finds the photos.

   Phase 1 kept image_data_url as a full fallback. Phase 2: on Postgres the
   base-64 copy is cleared once the photo is in the bucket (at boot, see
   clearStoredBase64), and new uploads that reach the bucket store no
   base-64 at all. An upload that fails still keeps its base-64 copy.

   Object names are content-addressed — `<sha256>.<ext>` — so re-uploading
   the same bytes is a no-op, a stadium merge only moves the row, and an
   object is removed only once no row points at it any more.
   ────────────────────────────────────────────────────────────────────── */

import { createHash } from 'node:crypto';
import type { DbClient } from './db-wrapper';

export const DEFAULT_STADIUM_IMAGES_BUCKET = 'stadium-images';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const STADIUM_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// One photo is capped at 600 KB of base-64 text (~450 KB of bytes). The
// bucket's own limit leaves headroom without letting a stray upload balloon.
const BUCKET_FILE_SIZE_LIMIT = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

export interface ParsedImage {
  mime: string;
  ext: string;
  bytes: Buffer;
}

/** Split a `data:image/...;base64,...` URL into its type and bytes.
 *  Returns null for anything that isn't one of the image types we keep. */
export function parseImageDataUrl(dataUrl: string | null | undefined): ParsedImage | null {
  if (!dataUrl) return null;
  const match = /^data:(image\/[a-z+]+);base64,(.*)$/is.exec(dataUrl.trim());
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[rawMime];
  if (!ext) return null;
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0) return null;
  return { mime, ext, bytes };
}

/** Content-addressed object name: the same bytes always land at one path. */
export function storageObjectPath(bytes: Buffer, ext: string): string {
  return `${createHash('sha256').update(bytes).digest('hex')}.${ext}`;
}

export interface StadiumImageStorageConfig {
  /** e.g. https://abcd.supabase.co — no trailing slash. */
  url: string;
  bucket: string;
  /** Present only when uploads are allowed. */
  serviceKey: string | null;
}

/** The project URL of a Supabase database connection string, or null when
 *  it isn't one. Handles the direct host (db.<ref>.supabase.co) and the
 *  pooler (user postgres.<ref> on *.pooler.supabase.com). */
export function supabaseUrlFromDatabaseUrl(databaseUrl: string | null | undefined): string | null {
  if (!databaseUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl.trim());
  } catch {
    return null;
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase();
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(host);
  if (direct) return `https://${direct[1]}.supabase.co`;
  if (host.endsWith('.pooler.supabase.com')) {
    const pooled = /^postgres\.([a-z0-9]{20})$/.exec(decodeURIComponent(parsed.username));
    if (pooled) return `https://${pooled[1]}.supabase.co`;
  }
  return null;
}

/** Read the storage settings from the environment. Null when there is no
 *  Supabase URL (set, or derived from DATABASE_URL) or it isn't https,
 *  which keeps the old behaviour. */
export function storageConfigFromEnv(
  env: Record<string, string | undefined>,
  bucketEnv = 'STADIUM_IMAGES_BUCKET',
  defaultBucket = DEFAULT_STADIUM_IMAGES_BUCKET,
): StadiumImageStorageConfig | null {
  const rawUrl = (env.SUPABASE_URL ?? '').trim() || supabaseUrlFromDatabaseUrl(env.DATABASE_URL) || '';
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const url = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  const bucket = (env[bucketEnv] ?? '').trim() || defaultBucket;
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/.test(bucket)) return null;
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim() || null;
  return { url, bucket, serviceKey };
}

/** Public CDN URL for an object in a public bucket. */
export function publicObjectUrl(config: StadiumImageStorageConfig, path: string): string {
  return `${config.url}/storage/v1/object/public/${encodeURIComponent(config.bucket)}/${encodeURIComponent(path)}`;
}

/** What the database should record about a stored photo. */
export interface StoredImageMeta {
  storage_path: string;
  mime_type: string;
  byte_size: number;
}

type FetchLike = (input: string, init?: any) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface StadiumImageStore {
  /** Settings in use, or null when storage is off. */
  readonly config: StadiumImageStorageConfig | null;
  /** True when new photos are uploaded (URL and service key both set). */
  readonly canUpload: boolean;
  /** Public URL for a stored object, or null when storage is off. */
  publicUrl(path: string): string | null;
  /** Upload a data URL. Resolves to null when uploads are off; throws when
   *  an upload was attempted and failed. */
  upload(dataUrl: string): Promise<StoredImageMeta | null>;
  /** Remove an object. Errors are logged, never thrown. */
  remove(path: string): Promise<void>;
  /** HEAD the public URL and confirm the CDN serves exactly `byteSize` bytes. */
  verify(meta: StoredImageMeta): Promise<{ ok: boolean; reason?: string }>;
}

export interface StoreOptions {
  env?: Record<string, string | undefined>;
  fetch?: FetchLike;
  log?: (msg: string) => void;
  /** Env var that may override the bucket name. Default STADIUM_IMAGES_BUCKET. */
  bucketEnv?: string;
  /** Bucket used when that env var is unset. Default "stadium-images". */
  defaultBucket?: string;
  /** Prefix for log lines. Default "stadium-images". */
  tag?: string;
}

export function createStadiumImageStore(options: StoreOptions = {}): StadiumImageStore {
  const config = storageConfigFromEnv(options.env ?? process.env, options.bucketEnv, options.defaultBucket);
  const tag = options.tag ?? 'stadium-images';
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init) as any);
  const log = options.log ?? ((msg: string) => console.log(msg));
  const canUpload = !!config?.serviceKey;

  const authHeaders = (): Record<string, string> => {
    const key = config!.serviceKey!;
    const headers: Record<string, string> = { apikey: key };
    // Legacy service_role keys are JWTs and go in Authorization as well.
    // The newer sb_secret_ keys are not JWTs and must only travel as apikey.
    if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
    return headers;
  };

  const withTimeout = async (input: string, init: any = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await doFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  // Create the bucket on first upload if it isn't there yet. Shared across
  // concurrent uploads; reset on failure so the next upload tries again.
  let bucketReady: Promise<void> | null = null;
  const ensureBucket = (): Promise<void> => {
    if (!bucketReady) {
      bucketReady = (async () => {
        const base = `${config!.url}/storage/v1/bucket`;
        const existing = await withTimeout(`${base}/${encodeURIComponent(config!.bucket)}`, { headers: authHeaders() });
        if (existing.ok) {
          const body = await existing.text();
          if (/"public"\s*:\s*false/.test(body)) {
            log(`[${tag}] bucket "${config!.bucket}" exists but is private; photos will not load until it is made public`);
          }
          return;
        }
        const created = await withTimeout(base, {
          method: 'POST',
          headers: { ...authHeaders(), 'content-type': 'application/json' },
          body: JSON.stringify({
            id: config!.bucket,
            name: config!.bucket,
            public: true,
            file_size_limit: BUCKET_FILE_SIZE_LIMIT,
            allowed_mime_types: STADIUM_IMAGE_MIME_TYPES,
          }),
        });
        if (!created.ok) {
          const body = await created.text();
          // Another instance may have created it a moment ago.
          if (created.status === 409 || /duplicate|already exists/i.test(body)) return;
          throw new Error(`could not create bucket "${config!.bucket}" (HTTP ${created.status})`);
        }
        log(`[${tag}] created public bucket "${config!.bucket}"`);
      })().catch((e) => {
        bucketReady = null;
        throw e;
      });
    }
    return bucketReady;
  };

  return {
    config,
    canUpload,
    publicUrl(path: string) {
      return config ? publicObjectUrl(config, path) : null;
    },
    async upload(dataUrl: string) {
      if (!canUpload) return null;
      const parsed = parseImageDataUrl(dataUrl);
      if (!parsed) throw new Error('not a supported base64 image data URL');
      await ensureBucket();
      const path = storageObjectPath(parsed.bytes, parsed.ext);
      const res = await withTimeout(
        `${config!.url}/storage/v1/object/${encodeURIComponent(config!.bucket)}/${encodeURIComponent(path)}`,
        {
          method: 'POST',
          headers: {
            ...authHeaders(),
            'content-type': parsed.mime,
            'cache-control': 'max-age=31536000',
            // Same name means same bytes, so overwriting is harmless.
            'x-upsert': 'true',
          },
          body: parsed.bytes,
        },
      );
      if (!res.ok) throw new Error(`storage upload failed (HTTP ${res.status})`);
      return { storage_path: path, mime_type: parsed.mime, byte_size: parsed.bytes.length };
    },
    async remove(path: string) {
      if (!canUpload || !path) return;
      try {
        const res = await withTimeout(
          `${config!.url}/storage/v1/object/${encodeURIComponent(config!.bucket)}/${encodeURIComponent(path)}`,
          { method: 'DELETE', headers: authHeaders() },
        );
        if (!res.ok && res.status !== 404) log(`[${tag}] could not delete ${path} (HTTP ${res.status})`);
      } catch (e: any) {
        log(`[${tag}] could not delete ${path}: ${e?.message ?? e}`);
      }
    },
    async verify(meta: StoredImageMeta) {
      if (!config) return { ok: false, reason: 'storage not configured' };
      try {
        const res = await withTimeout(publicObjectUrl(config, meta.storage_path), { method: 'HEAD' });
        if (!res.ok) return { ok: false, reason: `public URL returned HTTP ${res.status}` };
        const length = Number(res.headers.get('content-length'));
        if (Number.isFinite(length) && length > 0 && length !== meta.byte_size) {
          return { ok: false, reason: `size mismatch (${length} vs ${meta.byte_size})` };
        }
        return { ok: true };
      } catch (e: any) {
        return { ok: false, reason: e?.message ?? String(e) };
      }
    },
  };
}

/** Delete an object once no stadium_images row points at it any more.
 *  Safe to call after any delete, replace or merge. */
export async function releaseStoragePathIfUnused(
  db: DbClient,
  store: StadiumImageStore,
  path: string | null | undefined,
): Promise<void> {
  if (!path || !store.canUpload) return;
  const stillUsed = await db.get('SELECT 1 AS used FROM stadium_images WHERE storage_path = ? LIMIT 1', path);
  if (!stillUsed) await store.remove(path);
}

export interface SaveStadiumImageInput {
  stadiumName: string;
  dataUrl: string;
  credit: string | null;
  /** 'replace' overwrites an existing photo; 'keep' leaves it alone. */
  onExisting: 'replace' | 'keep';
  /** Keep the base-64 copy even when the bucket upload worked. True for
   *  SQLite, whose column is still NOT NULL; false on Postgres. */
  keepBase64WhenStored?: boolean;
}

/** Write one stadium photo: upload it when storage is on, then insert or
 *  update the row. If the upload fails the photo is still saved as base-64,
 *  so a Storage outage never loses a user's upload. Returns whether a row
 *  was written. */
export async function saveStadiumImage(
  db: DbClient,
  store: StadiumImageStore,
  input: SaveStadiumImageInput,
  log: (msg: string) => void = (msg) => console.warn(msg),
): Promise<{ written: boolean; storedInBucket: boolean }> {
  let meta: StoredImageMeta | null = null;
  try {
    meta = await store.upload(input.dataUrl);
  } catch (e: any) {
    log(`[stadium-images] ${input.stadiumName}: ${e?.message ?? e}; keeping the photo in the database only`);
  }

  const previous = input.onExisting === 'replace'
    ? await db.get('SELECT storage_path FROM stadium_images WHERE stadium_name = ?', input.stadiumName) as any
    : null;

  const conflict = input.onExisting === 'replace'
    ? `DO UPDATE SET
         image_data_url = excluded.image_data_url,
         credit = excluded.credit,
         storage_path = excluded.storage_path,
         mime_type = excluded.mime_type,
         byte_size = excluded.byte_size,
         updated_at = CURRENT_TIMESTAMP`
    : 'DO NOTHING';

  const result = await db.run(
    `INSERT INTO stadium_images (stadium_name, image_data_url, credit, storage_path, mime_type, byte_size, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (stadium_name) ${conflict}`,
    input.stadiumName,
    meta && input.keepBase64WhenStored === false ? null : input.dataUrl,
    input.credit,
    meta?.storage_path ?? null,
    meta?.mime_type ?? null,
    meta?.byte_size ?? null,
  );
  const written = (result?.changes ?? 0) > 0;

  // The old object, or the one we just uploaded for a row we then didn't
  // write, may now be unreferenced.
  if (previous?.storage_path && previous.storage_path !== meta?.storage_path) {
    await releaseStoragePathIfUnused(db, store, previous.storage_path);
  }
  if (!written && meta) {
    await releaseStoragePathIfUnused(db, store, meta.storage_path);
  }
  return { written, storedInBucket: written && !!meta };
}

/** Where a GET for a stadium photo should go. */
export type StadiumImageSource =
  | { kind: 'redirect'; url: string }
  | { kind: 'inline'; mime: string; bytes: Buffer }
  | { kind: 'missing' }
  | { kind: 'malformed' };

export function resolveStadiumImageSource(
  row: { image_data_url?: string | null; storage_path?: string | null } | null | undefined,
  store: Pick<StadiumImageStore, 'publicUrl'>,
): StadiumImageSource {
  if (!row) return { kind: 'missing' };
  if (row.storage_path) {
    const url = store.publicUrl(row.storage_path);
    if (url) return { kind: 'redirect', url };
  }
  if (!row.image_data_url) return { kind: 'missing' };
  const match = /^data:(image\/[a-z+]+);base64,(.*)$/is.exec(row.image_data_url);
  if (!match) return { kind: 'malformed' };
  return { kind: 'inline', mime: match[1], bytes: Buffer.from(match[2], 'base64') };
}

/** Phase 2: drop the base-64 copy of every photo that is already in the
 *  bucket. Postgres only (the SQLite column is still NOT NULL). Checks
 *  first, so a boot with nothing to clear is one cheap read. Returns how
 *  many rows were cleared. */
export async function clearStoredBase64(db: DbClient): Promise<number> {
  const pending = await db.get(
    'SELECT 1 AS p FROM stadium_images WHERE storage_path IS NOT NULL AND image_data_url IS NOT NULL LIMIT 1');
  if (!pending) return 0;
  const result = await db.run(
    'UPDATE stadium_images SET image_data_url = NULL WHERE storage_path IS NOT NULL AND image_data_url IS NOT NULL');
  return result?.changes ?? 0;
}
