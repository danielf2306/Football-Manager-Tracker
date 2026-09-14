/* ──────────────────────────────────────────────────────────────────────────
   crestImporter — bulk-import team crests from the WIKIPEDIA_ARTICLES map.

   Called 15 s after boot and re-triggerable via /api/admin/import-crests.
   For each entry whose team lives in this DB and doesn't already have a
   logo:

     1. Hit the Wikipedia API for the article's `pageimages/thumbnail`
        at width=256. This asks Wikipedia to hand us the actual crest
        file the article uses (not a filename we guessed) and to
        rasterise SVGs to PNG at that size.
     2. If the preferred wiki (usually en) has no page, retry on the
        other wiki (he) — small Israeli clubs live on he.wikipedia
        only.
     3. Fetch the resolved image URL, verify content-type, base-64
        encode, and INSERT it into team_logos.

   Existing user-uploaded logos are always left alone (ON CONFLICT DO
   NOTHING).
   ────────────────────────────────────────────────────────────────────── */

import type { Db } from './db-wrapper';
import { WIKIPEDIA_ARTICLES, type CrestArticle } from './wikipediaCrests';
import { BUILTIN_CRESTS, BUILTIN_CRESTS_FORCE_REPLACE } from './builtinCrests';

/** One-time cleanup on the very first boot after builtin crests have
 *  been (re-)curated: delete any pre-existing team_logos row for a
 *  team we now ship a hand-picked crest for, so the ordinary
 *  INSERT-OR-IGNORE builtin pass fills the row in fresh. Tracked via
 *  app_config so subsequent boots are a no-op — the user's own
 *  uploads that happen AFTER this pass are safe. */
async function cleanupSuperseded(db: Db, log: (msg: string) => void): Promise<void> {
  const FLAG = 'crest_cleanup_v2_ran';
  try {
    const row = (await db.get('SELECT value FROM app_config WHERE key = ?', FLAG)) as { value: string } | undefined;
    if (row?.value === '1') return;
    const targets = Array.from(BUILTIN_CRESTS_FORCE_REPLACE);
    if (targets.length === 0) return;
    const placeholders = targets.map(() => '?').join(',');
    await db.run(`DELETE FROM team_logos WHERE team_name IN (${placeholders})`, ...targets);
    if (db.isPg) {
      await db.run(
        `INSERT INTO app_config (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        FLAG, '1',
      );
    } else {
      await db.run(
        `INSERT INTO app_config (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        FLAG, '1',
      );
    }
    log(`[crest-import] one-time cleanup: cleared logos for ${targets.length} superseded teams`);
  } catch (e: any) {
    log(`[crest-import] cleanup skipped: ${e?.message ?? e}`);
  }
}

const USER_AGENT =
  'FMStatsTracker-CrestImporter/1.0 (https://github.com/danielf2306/football-manager-tracker)';
// team_logos.logo_data_url cap is 300 KB on the encoded string. Base-64
// adds ~33% overhead, so raw bytes must stay under ~225 KB.
const MAX_RAW_BYTES = 220 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const DELAY_BETWEEN_MS = 200;
const THUMB_WIDTH = 256;

const CONTENT_TYPE_TO_TAG: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg+xml',
};

export type CrestImportResult = {
  imported: string[];
  skipped_existing: string[];
  skipped_not_in_db: string[];
  failed: Array<{ team: string; reason: string }>;
};

/** Ask the Wikipedia API for the article's lead image URL, rasterised
 *  to `THUMB_WIDTH` px so SVGs come back as small PNGs and raster
 *  originals come back scaled down. Returns `null` if the article is
 *  missing on that wiki or if it has no usable lead image. */
async function resolveLeadImageUrl(article: string, wiki: 'en' | 'he'): Promise<string | null> {
  const params = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    action: 'query',
    titles: article,
    prop: 'pageimages',
    piprop: 'thumbnail|original',
    pithumbsize: String(THUMB_WIDTH),
    // Club crests are fair-use / copyrighted, and pageimages defaults
    // to license=free which silently hides them. Ask for any license so
    // the infobox crest actually comes through.
    pilicense: 'any',
    redirects: '1',
  });
  const url = `https://${wiki}.wikipedia.org/w/api.php?${params}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const page = data?.query?.pages?.[0];
    if (!page || page.missing) return null;
    // Prefer the rasterised thumbnail (bounded to THUMB_WIDTH). Fall
    // back to the original if the wiki couldn't render a thumbnail.
    const src: string | undefined =
      page.thumbnail?.source ?? page.original?.source;
    if (!src) return null;
    if (!/\.(png|svg|jpe?g|webp|gif)(\?|$)/i.test(src)) return null;
    return src;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageAsDataUrl(rawUrl: string): Promise<{ dataUrl: string | null; reason?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT, 'Accept': 'image/*' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) return { dataUrl: null, reason: `http ${res.status}` };
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const tag = CONTENT_TYPE_TO_TAG[ct];
    if (!tag) return { dataUrl: null, reason: `unsupported content-type: ${ct || 'none'}` };
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length === 0) return { dataUrl: null, reason: 'empty body' };
    if (buf.length > MAX_RAW_BYTES) return { dataUrl: null, reason: `too large (${(buf.length / 1024).toFixed(0)} KiB)` };
    return { dataUrl: `data:image/${tag};base64,${buf.toString('base64')}` };
  } catch (e: any) {
    return { dataUrl: null, reason: `fetch failed: ${e?.message ?? String(e)}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Resolve an image URL on the preferred wiki, then fall back to the
 *  other wiki if the preferred one has no page or no lead image. */
async function resolveCrestUrl(entry: CrestArticle): Promise<string | null> {
  const primary = entry.wiki ?? 'en';
  const secondary = primary === 'en' ? 'he' : 'en';
  const found = await resolveLeadImageUrl(entry.article, primary);
  if (found) return found;
  return await resolveLeadImageUrl(entry.article, secondary);
}

async function allKnownTeamNames(db: Db): Promise<Set<string>> {
  const rowsets = await Promise.all([
    db.all("SELECT DISTINCT opponent AS name FROM matches WHERE opponent IS NOT NULL AND TRIM(opponent) <> ''"),
    db.all("SELECT DISTINCT team_name AS name FROM tenures WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
    db.all('SELECT team_name AS name FROM team_short_names'),
    db.all('SELECT team_name AS name FROM team_display_names'),
    db.all('SELECT team_name AS name FROM team_home_stadiums'),
    // Teams the user has only ever seen in an uploaded league table
    // (never played, but shown alongside their squad) still deserve a
    // crest — otherwise every league table has a couple of blank tiles.
    db.all("SELECT DISTINCT team_name AS name FROM league_table_entries WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
  ]);
  const seen = new Set<string>();
  for (const rows of rowsets) {
    for (const r of rows as Array<{ name: string }>) {
      const trimmed = (r.name ?? '').trim();
      if (trimmed) seen.add(trimmed);
    }
  }
  return seen;
}

/** Run the import pass. Idempotent — subsequent runs skip teams that
 *  already have a logo, so it's safe to call on every boot. */
export async function importWikipediaCrests(
  db: Db,
  log: (msg: string) => void = () => {},
): Promise<CrestImportResult> {
  const result: CrestImportResult = {
    imported: [],
    skipped_existing: [],
    skipped_not_in_db: [],
    failed: [],
  };

  const knownTeams = await allKnownTeamNames(db);
  const existingLogosRows = (await db.all('SELECT team_name FROM team_logos')) as Array<{ team_name: string }>;
  const hasLogo = new Set(existingLogosRows.map((r) => r.team_name));

  // One-time cleanup so hand-picked builtin crests supersede any
  // pre-existing (typically wrong) Wikipedia-imported ones. Runs
  // exactly once — tracked via app_config — so a user's later manual
  // override survives future boots.
  await cleanupSuperseded(db, log);
  // Refresh the "already has a logo" snapshot in case the cleanup
  // above just removed a few rows.
  const refreshedRows = (await db.all('SELECT team_name FROM team_logos')) as Array<{ team_name: string }>;
  const stillHasLogo = new Set(refreshedRows.map((r) => r.team_name));

  // First: seed built-in crests for the small Israeli lower-division
  // clubs Wikipedia's pageimages doesn't cover. These are pre-encoded
  // WEBP data URLs in src/builtinCrests.ts, so no fetch is needed.
  for (const [teamName, dataUrl] of Object.entries(BUILTIN_CRESTS)) {
    if (!knownTeams.has(teamName)) {
      result.skipped_not_in_db.push(teamName);
      continue;
    }
    if (stillHasLogo.has(teamName)) {
      result.skipped_existing.push(teamName);
      continue;
    }
    try {
      if (db.isPg) {
        await db.run(
          `INSERT INTO team_logos (team_name, logo_data_url, updated_at)
           VALUES (?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (team_name) DO NOTHING`,
          teamName,
          dataUrl,
        );
      } else {
        await db.run(
          'INSERT OR IGNORE INTO team_logos (team_name, logo_data_url) VALUES (?, ?)',
          teamName,
          dataUrl,
        );
      }
      stillHasLogo.add(teamName);
      hasLogo.add(teamName);
      result.imported.push(teamName);
      log(`[crest-import] ${teamName} → ${(dataUrl.length / 1024).toFixed(1)} KiB (builtin)`);
    } catch (e: any) {
      result.failed.push({ team: teamName, reason: e?.message ?? String(e) });
      log(`[crest-import] ${teamName} threw (builtin): ${e?.message ?? String(e)}`);
    }
  }

  const entries = Object.entries(WIKIPEDIA_ARTICLES);
  for (const [teamName, entry] of entries) {
    if (!knownTeams.has(teamName)) {
      result.skipped_not_in_db.push(teamName);
      continue;
    }
    if (hasLogo.has(teamName)) {
      result.skipped_existing.push(teamName);
      continue;
    }

    try {
      const imageUrl = await resolveCrestUrl(entry);
      if (!imageUrl) {
        result.failed.push({ team: teamName, reason: `no wikipedia lead image for "${entry.article}"` });
        log(`[crest-import] ${teamName} FAILED: no wikipedia lead image for "${entry.article}"`);
        continue;
      }
      const { dataUrl, reason } = await fetchImageAsDataUrl(imageUrl);
      if (!dataUrl) {
        result.failed.push({ team: teamName, reason: reason ?? 'unknown' });
        log(`[crest-import] ${teamName} FAILED: ${reason ?? 'unknown'}`);
        continue;
      }
      if (db.isPg) {
        await db.run(
          `INSERT INTO team_logos (team_name, logo_data_url, updated_at)
           VALUES (?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (team_name) DO NOTHING`,
          teamName,
          dataUrl,
        );
      } else {
        await db.run(
          'INSERT OR IGNORE INTO team_logos (team_name, logo_data_url) VALUES (?, ?)',
          teamName,
          dataUrl,
        );
      }
      result.imported.push(teamName);
      log(`[crest-import] ${teamName} → ${(dataUrl.length / 1024).toFixed(1)} KiB`);
    } catch (e: any) {
      result.failed.push({ team: teamName, reason: e?.message ?? String(e) });
      log(`[crest-import] ${teamName} threw: ${e?.message ?? String(e)}`);
    }

    // Pace requests so we don't hammer Wikimedia on a fresh boot.
    if (DELAY_BETWEEN_MS > 0) {
      await new Promise((resolve) => setTimeout(resolve, DELAY_BETWEEN_MS));
    }
  }

  log(
    `[crest-import] done: ${result.imported.length} imported, ` +
      `${result.skipped_existing.length} skipped (existing), ` +
      `${result.skipped_not_in_db.length} skipped (not in DB), ` +
      `${result.failed.length} failed`,
  );
  return result;
}
