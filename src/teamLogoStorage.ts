/* ──────────────────────────────────────────────────────────────────────────
   teamLogoStorage — team crests in Supabase Storage, the same way stadium
   photos are (see stadiumImageStorage.ts for the full story).

   team_logos.logo_data_url holds ~10 MB of base-64 crests, the biggest
   table left after the stadium photos moved out. This module copies each
   crest into its own public bucket ("team-logos", or TEAM_LOGOS_BUCKET) and
   records where it went in storage_path / mime_type / byte_size.

   Its own bucket, not the stadium one: object names are the hash of the
   bytes, and an object is deleted once no row of *its* table points at it.
   Two tables sharing a bucket could delete each other's files.

   Phase 1 kept every crest's base-64 copy. Phase 2: on Postgres the copy
   is cleared once the crest is in the bucket (clearTeamLogoBase64, run at
   boot after the background backfill), and new uploads that reach the
   bucket store no base-64 at all. The GET route redirects to the bucket.
   An upload that fails, or an SVG the bucket won't take, keeps its
   base-64 copy. SQLite keeps it too, since its column is NOT NULL.

   Same switches as the stadium photos: SUPABASE_URL (or a Supabase
   DATABASE_URL) to serve from the bucket, SUPABASE_SERVICE_ROLE_KEY to
   upload. With neither (SQLite, Electron, local dev) nothing changes.
   ────────────────────────────────────────────────────────────────────── */

import type { DbClient } from './db-wrapper';
import {
  createStadiumImageStore,
  resolveStadiumImageSource,
  type StadiumImageSource,
  type StadiumImageStore,
  type StoreOptions,
  type StoredImageMeta,
} from './stadiumImageStorage';

export const DEFAULT_TEAM_LOGOS_BUCKET = 'team-logos';

export type TeamLogoStore = StadiumImageStore;

export function createTeamLogoStore(options: Omit<StoreOptions, 'bucketEnv' | 'defaultBucket' | 'tag'> = {}): TeamLogoStore {
  return createStadiumImageStore({
    ...options,
    bucketEnv: 'TEAM_LOGOS_BUCKET',
    defaultBucket: DEFAULT_TEAM_LOGOS_BUCKET,
    tag: 'team-logos',
  });
}

/** Delete a crest object once no team_logos row points at it any more. */
export async function releaseLogoPathIfUnused(
  db: DbClient,
  store: TeamLogoStore,
  path: string | null | undefined,
): Promise<void> {
  if (!path || !store.canUpload) return;
  const stillUsed = await db.get('SELECT 1 AS used FROM team_logos WHERE storage_path = ? LIMIT 1', path);
  if (!stillUsed) await store.remove(path);
}

/** Write one crest: upload it when storage is on, then insert or replace
 *  the row. An upload that fails never loses the crest: it keeps its
 *  base-64 copy. */
export async function saveTeamLogo(
  db: DbClient,
  store: TeamLogoStore,
  input: {
    teamName: string;
    dataUrl: string;
    /** Keep the base-64 copy even when the upload worked. True for SQLite,
     *  whose column is still NOT NULL; false on Postgres. Default true. */
    keepBase64WhenStored?: boolean;
  },
  log: (msg: string) => void = (msg) => console.warn(msg),
): Promise<{ storedInBucket: boolean }> {
  let meta: StoredImageMeta | null = null;
  try {
    meta = await store.upload(input.dataUrl);
  } catch (e: any) {
    log(`[team-logos] ${input.teamName}: ${e?.message ?? e}; keeping the crest in the database only`);
  }

  const previous = await db.get('SELECT storage_path FROM team_logos WHERE team_name = ?', input.teamName) as any;

  await db.run(
    `INSERT INTO team_logos (team_name, logo_data_url, storage_path, mime_type, byte_size, updated_at)
     VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT (team_name) DO UPDATE SET
       logo_data_url = excluded.logo_data_url,
       storage_path = excluded.storage_path,
       mime_type = excluded.mime_type,
       byte_size = excluded.byte_size,
       updated_at = CURRENT_TIMESTAMP`,
    input.teamName,
    meta && input.keepBase64WhenStored === false ? null : input.dataUrl,
    meta?.storage_path ?? null,
    meta?.mime_type ?? null,
    meta?.byte_size ?? null,
  );

  if (previous?.storage_path && previous.storage_path !== meta?.storage_path) {
    await releaseLogoPathIfUnused(db, store, previous.storage_path);
  }
  return { storedInBucket: !!meta };
}

/** Remove a team's crest and, when nothing else uses it, its object. */
export async function deleteTeamLogo(db: DbClient, store: TeamLogoStore, teamName: string): Promise<void> {
  const previous = await db.get('SELECT storage_path FROM team_logos WHERE team_name = ?', teamName) as any;
  await db.run('DELETE FROM team_logos WHERE team_name = ?', teamName);
  await releaseLogoPathIfUnused(db, store, previous?.storage_path);
}

/** Where a GET for a crest should go. */
export function resolveTeamLogoSource(
  row: { logo_data_url?: string | null; storage_path?: string | null } | null | undefined,
  store: Pick<TeamLogoStore, 'publicUrl'>,
): StadiumImageSource {
  if (!row) return { kind: 'missing' };
  return resolveStadiumImageSource({ image_data_url: row.logo_data_url, storage_path: row.storage_path }, store);
}

/** Phase 2: drop the base-64 copy of every crest already in the bucket.
 *  Postgres only. Checks first, so a boot with nothing to clear is one
 *  cheap read. Returns how many rows were cleared. */
export async function clearTeamLogoBase64(db: DbClient): Promise<number> {
  const pending = await db.get(
    'SELECT 1 AS p FROM team_logos WHERE storage_path IS NOT NULL AND logo_data_url IS NOT NULL LIMIT 1');
  if (!pending) return 0;
  const result = await db.run(
    'UPDATE team_logos SET logo_data_url = NULL WHERE storage_path IS NOT NULL AND logo_data_url IS NOT NULL');
  return result?.changes ?? 0;
}

export interface LogoBackfillResult {
  uploaded: Array<{ team: string; kb: number }>;
  failed: Array<{ team: string; reason: string }>;
  remaining: number;
}

/** Copy crests that are only in the database into the bucket. Each one is
 *  uploaded, checked through the public URL, then recorded on its row, but
 *  only if the crest hasn't changed meanwhile. Works for up to `budgetMs`
 *  and reports what is left, so it can be run again until nothing is.
 *  Crests the bucket won't take (SVG) stay in the database and are skipped
 *  on later runs of the same process. */
export async function backfillTeamLogos(
  db: DbClient,
  store: TeamLogoStore,
  options: { budgetMs?: number; skip?: Set<string> } = {},
): Promise<LogoBackfillResult> {
  const budgetMs = options.budgetMs ?? 45_000;
  const skip = options.skip ?? new Set<string>();
  const uploaded: LogoBackfillResult['uploaded'] = [];
  const failed: LogoBackfillResult['failed'] = [];
  if (!store.canUpload) throw new Error('Storage uploads are off — set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first');

  const pending = await db.all(
    `SELECT team_name FROM team_logos
      WHERE storage_path IS NULL AND logo_data_url IS NOT NULL
      ORDER BY team_name`) as Array<{ team_name: string }>;
  const started = Date.now();
  for (const { team_name: team } of pending) {
    if (skip.has(team)) continue;
    if (Date.now() - started > budgetMs) break;
    // One row at a time so all the crests are never in memory at once.
    const row = await db.get(
      'SELECT logo_data_url FROM team_logos WHERE team_name = ? AND storage_path IS NULL', team) as any;
    if (!row?.logo_data_url) continue;
    try {
      const meta = await store.upload(row.logo_data_url);
      if (!meta) throw new Error('uploads are off');
      const check = await store.verify(meta);
      if (!check.ok) {
        await releaseLogoPathIfUnused(db, store, meta.storage_path);
        throw new Error(`not readable from the bucket: ${check.reason}`);
      }
      // updated_at is left alone: the bytes are the same, so cached ?v=
      // URLs stay valid.
      const result = await db.run(
        `UPDATE team_logos SET storage_path = ?, mime_type = ?, byte_size = ?
          WHERE team_name = ? AND storage_path IS NULL AND logo_data_url = ?`,
        meta.storage_path, meta.mime_type, meta.byte_size, team, row.logo_data_url);
      if (!result.changes) {
        await releaseLogoPathIfUnused(db, store, meta.storage_path);
        throw new Error('crest changed while it was being copied; run again');
      }
      uploaded.push({ team, kb: Math.round(meta.byte_size / 1024) });
    } catch (e: any) {
      skip.add(team);
      failed.push({ team, reason: e?.message ?? String(e) });
    }
  }

  const left = await db.get(
    'SELECT CAST(COUNT(*) AS INTEGER) AS c FROM team_logos WHERE storage_path IS NULL AND logo_data_url IS NOT NULL') as any;
  return { uploaded, failed, remaining: Number(left?.c) || 0 };
}
