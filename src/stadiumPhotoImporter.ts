/* ──────────────────────────────────────────────────────────────────────────
   stadiumPhotoImporter — bulk-import ground photos from WIKIPEDIA_STADIUMS.

   The crest counterpart of this file, for stadiums. Called 20 s after boot
   and re-triggerable via /api/admin/import-stadium-photos-wikipedia. For each
   mapped ground that exists in this DB and doesn't already have a photo:

     1. Hit the Wikipedia API for the article's `pageimages/thumbnail` at
        THUMB_WIDTH. This hands us the image the article actually uses rather
        than a filename we guessed, and rasterises/scales it for us — which
        matters because there is no image library on the server.
     2. If the preferred wiki has no page, retry the other one.
     3. Fetch the resolved URL, verify content-type, base-64 encode, and
        INSERT into stadium_images (uploading to Storage when it's on).

   Three deliberate differences from the crest importer:

   - THUMB_WIDTH is 1280, not 256. A crest is a tile; a ground photo is the
     hero image on the stadium page.
   - pilicense is 'free', not 'any'. Crests are fair-use logos shown small;
     these are photographs we re-host and display large, so only freely
     licensed images are taken.
   - Every imported photo is credited with the article it came from, so a
     mapping that turns out to point at the wrong building is visible on the
     page rather than silently wrong.

   Existing photos — user uploads included — are always left alone
   (ON CONFLICT DO NOTHING).
   ────────────────────────────────────────────────────────────────────── */

import type { Db } from './db-wrapper';
import { WIKIPEDIA_STADIUMS, type StadiumArticle } from './wikipediaStadiums';
import { createStadiumImageStore, saveStadiumImage, type StadiumImageStore } from './stadiumImageStorage';

// Used when the caller passes no store: storage off, base-64 only.
const NO_STORAGE = createStadiumImageStore({ env: {} });

const USER_AGENT =
  'FMStatsTracker-StadiumPhotoImporter/1.0 (https://github.com/danielf2306/football-manager-tracker)';
// stadium_images.image_data_url is capped at 600 KB on the encoded string.
// Base-64 adds ~33%, so raw bytes must stay under ~440 KB.
const MAX_RAW_BYTES = 440 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const DELAY_BETWEEN_MS = 200;
const THUMB_WIDTH = 1280;

const CONTENT_TYPE_TO_TAG: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export type StadiumPhotoImportResult = {
  imported: string[];
  skipped_existing: string[];
  skipped_not_in_db: string[];
  failed: Array<{ stadium: string; reason: string }>;
};

/** Ask the Wikipedia API for the article's lead image, scaled to
 *  THUMB_WIDTH. Returns null when the article is missing on that wiki or
 *  has no usable free lead image. */
async function resolveLeadImageUrl(article: string, wiki: 'en' | 'he'): Promise<string | null> {
  const params = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    action: 'query',
    titles: article,
    prop: 'pageimages',
    piprop: 'thumbnail|original',
    pithumbsize: String(THUMB_WIDTH),
    // Only freely licensed images: these are photographs we re-host and
    // display at hero size, unlike the fair-use crests.
    pilicense: 'free',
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
    const src: string | undefined = page.thumbnail?.source ?? page.original?.source;
    if (!src) return null;
    // An SVG lead image on a stadium article is a map or a pitch diagram,
    // not a photo of the ground — skip rather than store it as the hero.
    if (!/\.(png|jpe?g|webp|gif)(\?|$)/i.test(src)) return null;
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
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return { dataUrl: null, reason: 'empty body' };
    if (buf.length > MAX_RAW_BYTES) return { dataUrl: null, reason: `too large (${(buf.length / 1024).toFixed(0)} KiB)` };
    return { dataUrl: `data:image/${tag};base64,${buf.toString('base64')}` };
  } catch (e: any) {
    return { dataUrl: null, reason: `fetch failed: ${e?.message ?? String(e)}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Preferred wiki first, then the other one. */
async function resolveStadiumImageUrl(entry: StadiumArticle): Promise<string | null> {
  const primary = entry.wiki ?? 'en';
  const secondary = primary === 'en' ? 'he' : 'en';
  return (await resolveLeadImageUrl(entry.article, primary))
    ?? (await resolveLeadImageUrl(entry.article, secondary));
}

/** Every ground this DB knows about: the catalogue plus anything that has
 *  actually been recorded on a match. */
async function allKnownStadiumNames(db: Db): Promise<Set<string>> {
  const rowsets = await Promise.all([
    db.all("SELECT name AS name FROM stadiums WHERE name IS NOT NULL AND TRIM(name) <> ''"),
    db.all("SELECT DISTINCT stadium AS name FROM matches WHERE stadium IS NOT NULL AND TRIM(stadium) <> ''"),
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

/** Run the import pass. Idempotent — grounds that already have a photo are
 *  skipped, so it's safe to call on every boot. */
export async function importWikipediaStadiumPhotos(
  db: Db,
  log: (msg: string) => void = () => {},
  store: StadiumImageStore = NO_STORAGE,
): Promise<StadiumPhotoImportResult> {
  const result: StadiumPhotoImportResult = {
    imported: [],
    skipped_existing: [],
    skipped_not_in_db: [],
    failed: [],
  };

  const knownStadiums = await allKnownStadiumNames(db);
  const existingRows = (await db.all('SELECT stadium_name FROM stadium_images')) as Array<{ stadium_name: string }>;
  const hasPhoto = new Set(existingRows.map((r) => r.stadium_name));

  for (const [stadiumName, entry] of Object.entries(WIKIPEDIA_STADIUMS)) {
    if (!knownStadiums.has(stadiumName)) {
      result.skipped_not_in_db.push(stadiumName);
      continue;
    }
    if (hasPhoto.has(stadiumName)) {
      result.skipped_existing.push(stadiumName);
      continue;
    }

    try {
      const imageUrl = await resolveStadiumImageUrl(entry);
      if (!imageUrl) {
        result.failed.push({ stadium: stadiumName, reason: `no wikipedia lead image for "${entry.article}"` });
        log(`[stadium-photos] ${stadiumName} FAILED: no wikipedia lead image for "${entry.article}"`);
        continue;
      }
      const { dataUrl, reason } = await fetchImageAsDataUrl(imageUrl);
      if (!dataUrl) {
        result.failed.push({ stadium: stadiumName, reason: reason ?? 'unknown' });
        log(`[stadium-photos] ${stadiumName} FAILED: ${reason ?? 'unknown'}`);
        continue;
      }
      const credit = `Wikipedia · ${entry.article}`;
      // Existing photos are never replaced here; a row that appeared since
      // the scan above is left alone too.
      await saveStadiumImage(
        db, store, { stadiumName, dataUrl, credit, onExisting: 'keep', keepBase64WhenStored: !db.isPg }, log);
      hasPhoto.add(stadiumName);
      result.imported.push(stadiumName);
      log(`[stadium-photos] ${stadiumName} → ${(dataUrl.length / 1024).toFixed(1)} KiB`);
    } catch (e: any) {
      result.failed.push({ stadium: stadiumName, reason: e?.message ?? String(e) });
      log(`[stadium-photos] ${stadiumName} threw: ${e?.message ?? String(e)}`);
    }

    // Pace requests so a fresh boot doesn't hammer Wikimedia.
    if (DELAY_BETWEEN_MS > 0) {
      await new Promise((resolve) => setTimeout(resolve, DELAY_BETWEEN_MS));
    }
  }

  log(
    `[stadium-photos] done: ${result.imported.length} imported, ` +
      `${result.skipped_existing.length} skipped (existing), ` +
      `${result.skipped_not_in_db.length} skipped (not in DB), ` +
      `${result.failed.length} failed`,
  );
  return result;
}
