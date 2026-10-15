/* ──────────────────────────────────────────────────────────────────────────
   trophyPhotoImporter — fill in trophy pictures from Wikipedia, but ONLY
   for competitions the user has actually won.

   Same approach as stadiumPhotoImporter: ask the Wikipedia API for an
   article's lead image (`pageimages`), freely licensed only, scaled by
   Wikipedia itself (there is no image library on the server), then store
   it in competition_trophies with a credit line.

   Which competitions:
     · a season_trophies row whose result is a win ('winner…' / 'position-1')
     · or a season that finished 1st in its league (league_position = 1)
   and that has NO competition_trophies row yet — a user upload (or an
   earlier import) is never touched (INSERT … DO NOTHING).

   Getting the RIGHT picture: a competition's own article usually leads
   with its LOGO, not the cup. Two rules keep logos and stadium shots out:
     1. Trophy-specific articles first ("European Champion Clubs' Cup",
        "Meisterschale", …) — their lead image IS the trophy.
     2. A competition's main article is only a fallback, and its image is
        accepted only when the file name says it's a trophy/cup
        ("…trophy.jpg", "…Pokal…", "גביע…").
   Logos are almost always non-free on Wikipedia, so `pilicense=free`
   filters most of them out anyway.

   Bandwidth: this runs on the server and DOWNLOADS (inbound) a ~20-60 KB
   thumbnail per won competition, once. Serving it back to the browser goes
   through /api/competitions/:comp/trophy?v=…, cached `immutable` for a
   year, so each device downloads each trophy once. A competition with no
   usable picture is retried at most once a week, not on every boot.
   ────────────────────────────────────────────────────────────────────── */

import type { Db } from './db-wrapper';

const USER_AGENT =
  'FMStatsTracker-TrophyImporter/1.0 (https://github.com/danielf2306/football-manager-tracker)';
/** Trophies render at ≤ ~110 CSS px; 256 covers 2× screens. */
const THUMB_WIDTH = 256;
/** Raw-byte cap. The PUT route caps the data URL at 300 KB; stay well under
 *  so a stored trophy is never a big download. */
const MAX_RAW_BYTES = 150 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const DELAY_BETWEEN_MS = 200;
/** Don't re-ask Wikipedia for a competition that had no usable picture
 *  more often than this. */
export const RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

const CONTENT_TYPE_TO_TAG: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export type TrophySource = {
  article: string;
  wiki?: 'en' | 'he';
  /** Main competition article: only accept a lead image whose file name
   *  looks like a trophy (see TROPHY_FILE_HINT). */
  needsTrophyFileName?: boolean;
};

/** A file name that reads like a picture of a trophy / cup / shield. */
export const TROPHY_FILE_HINT =
  /troph|trofeo|cup|copa|coppa|coupe|ta[cç]a|pokal|schale|shield|schaal|beker|hexagoal|scudetto|גביע|צלחת/i;

const main = (article: string, wiki: 'en' | 'he' = 'en'): TrophySource => ({ article, wiki, needsTrophyFileName: true });
const trophy = (article: string, wiki: 'en' | 'he' = 'en'): TrophySource => ({ article, wiki });

/** Competition name (as the app stores it) → where to look, in order. */
export const TROPHY_SOURCES: Record<string, TrophySource[]> = {
  // UEFA
  'Champions League': [trophy("European Champion Clubs' Cup"), main('UEFA Champions League')],
  'Europa League': [main('UEFA Europa League')],
  'Conference League': [main('UEFA Conference League')],
  'UEFA Super Cup': [main('UEFA Super Cup')],
  // Israel
  "Ligat Ha'Al": [main('Israeli Premier League'), main('ליגת העל בכדורגל', 'he')],
  'State Cup': [main('Israel State Cup'), main('גביע המדינה בכדורגל', 'he')],
  'Toto Cup': [main('Toto Cup'), main('גביע הטוטו', 'he')],
  'Super Cup': [main('Israel Super Cup'), main('אלוף האלופים בכדורגל', 'he')],
  'Liga Leumit': [main('Liga Leumit')],
  // England
  'Premier League': [trophy('Premier League Trophy'), main('Premier League')],
  'FA Cup': [main('FA Cup')],
  'EFL Cup': [main('EFL Cup')],
  'Community Shield': [main('FA Community Shield')],
  'EFL Championship': [main('EFL Championship')],
  // Spain
  'La Liga': [main('La Liga')],
  'Copa del Rey': [main('Copa del Rey')],
  'Supercopa de España': [main('Supercopa de España')],
  // Germany
  Bundesliga: [trophy('Meisterschale'), main('Bundesliga')],
  'DFB-Pokal': [main('DFB-Pokal')],
  'DFL-Supercup': [main('DFL-Supercup')],
  // Italy
  'Serie A': [trophy("Coppa Campioni d'Italia"), main('Serie A')],
  'Coppa Italia': [main('Coppa Italia')],
  'Supercoppa Italiana': [main('Supercoppa Italiana')],
  // France
  'Ligue 1': [trophy('Hexagoal'), main('Ligue 1')],
  'Coupe de France': [main('Coupe de France')],
  'Trophée des Champions': [main('Trophée des Champions')],
  // Portugal
  'Liga Portugal': [main('Primeira Liga')],
  'Taça de Portugal': [main('Taça de Portugal')],
  'Supertaça': [main('Supertaça Cândido de Oliveira')],
  // Netherlands
  Eredivisie: [main('Eredivisie')],
  'KNVB Cup': [main('KNVB Cup')],
  'Johan Cruyff Shield': [main('Johan Cruyff Shield')],
  // Scotland
  'Scottish Premiership': [main('Scottish Premiership')],
  'Scottish Cup': [main('Scottish Cup')],
  'Scottish League Cup': [main('Scottish League Cup')],
};

// Hebrew names the app still recognises map onto the same sources.
TROPHY_SOURCES['ליגת העל'] = TROPHY_SOURCES["Ligat Ha'Al"];
TROPHY_SOURCES['גביע המדינה'] = TROPHY_SOURCES['State Cup'];
TROPHY_SOURCES['גביע הטוטו'] = TROPHY_SOURCES['Toto Cup'];
TROPHY_SOURCES['אלוף האלופים'] = TROPHY_SOURCES['Super Cup'];
TROPHY_SOURCES['ליגת האלופות'] = TROPHY_SOURCES['Champions League'];

/** True when an image URL's file name reads like a trophy. */
export function looksLikeTrophyFile(url: string): boolean {
  let name = url.split('?')[0].split('/').pop() ?? '';
  try { name = decodeURIComponent(name); } catch { /* keep raw */ }
  return TROPHY_FILE_HINT.test(name);
}

/** A won result, as the rest of the server reads it. */
export function isWinResult(result: string | null | undefined): boolean {
  const r = String(result ?? '').toLowerCase();
  return r.includes('winner') || r === 'position-1' || r === 'champion' || r.startsWith('won');
}

async function resolveLeadImageUrl(source: TrophySource): Promise<string | null> {
  const params = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    action: 'query',
    titles: source.article,
    prop: 'pageimages',
    piprop: 'thumbnail|original',
    pithumbsize: String(THUMB_WIDTH),
    // Free images only: these are re-hosted, and it keeps out most logos.
    pilicense: 'free',
    redirects: '1',
  });
  const url = `https://${source.wiki ?? 'en'}.wikipedia.org/w/api.php?${params}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const page = data?.query?.pages?.[0];
    if (!page || page.missing) return null;
    // The thumbnail only — an `original` can be many MB.
    const src: string | undefined = page.thumbnail?.source;
    if (!src) return null;
    // SVG lead images are logos / diagrams, never a photo of a cup.
    if (!/\.(png|jpe?g|webp|gif)(\?|$)/i.test(src)) return null;
    if (source.needsTrophyFileName && !looksLikeTrophyFile(page.thumbnail?.source ?? '')) return null;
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
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' },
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

/** Every competition the user has won, across every save. */
export async function wonCompetitions(db: Db): Promise<string[]> {
  const out = new Set<string>();
  const trophies = (await db.all(
    "SELECT DISTINCT competition, result FROM season_trophies WHERE competition IS NOT NULL AND TRIM(competition) <> ''",
  )) as Array<{ competition: string; result: string }>;
  for (const t of trophies) if (isWinResult(t.result)) out.add(t.competition.trim());
  const leagues = (await db.all(
    "SELECT DISTINCT league_name FROM seasons WHERE league_position = 1 AND league_name IS NOT NULL AND TRIM(league_name) <> ''",
  ).catch(() => [])) as Array<{ league_name: string }>;
  for (const l of leagues) out.add(l.league_name.trim());
  return [...out].sort();
}

export type TrophyImportResult = {
  won: string[];
  imported: Array<{ competition: string; credit: string; kib: number }>;
  skipped_existing: string[];
  /** Won, but no mapping — upload by hand. */
  no_source: string[];
  /** Tried within RETRY_AFTER_MS and found nothing — not asked again yet. */
  skipped_recent_miss: string[];
  failed: Array<{ competition: string; reason: string }>;
};

const missKey = (competition: string) => `trophy_import_miss:${competition}`;

async function setConfig(db: Db, key: string, value: string): Promise<void> {
  if (db.isPg) {
    await db.run(
      `INSERT INTO app_config (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      key, value,
    );
  } else {
    await db.run(
      `INSERT INTO app_config (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      key, value,
    );
  }
}

/** Run the import. Idempotent; safe on every boot and after every trophy.
 *  `force` ignores the once-a-week retry throttle. `only` narrows the run
 *  to some competitions (still only if won). */
export async function importTrophyPhotos(
  db: Db,
  log: (msg: string) => void = () => {},
  opts: { force?: boolean; only?: string[] } = {},
): Promise<TrophyImportResult> {
  const won = await wonCompetitions(db);
  const result: TrophyImportResult = {
    won, imported: [], skipped_existing: [], no_source: [], skipped_recent_miss: [], failed: [],
  };
  const existing = new Set(
    ((await db.all('SELECT competition FROM competition_trophies')) as Array<{ competition: string }>).map((r) => r.competition),
  );
  const targets = opts.only ? won.filter((c) => opts.only!.includes(c)) : won;

  for (const competition of targets) {
    if (existing.has(competition)) { result.skipped_existing.push(competition); continue; }
    const sources = TROPHY_SOURCES[competition];
    if (!sources) { result.no_source.push(competition); continue; }
    if (!opts.force) {
      const miss = (await db.get('SELECT value FROM app_config WHERE key = ?', missKey(competition)).catch(() => null)) as { value: string } | null;
      if (miss?.value && Date.now() - Date.parse(miss.value) < RETRY_AFTER_MS) {
        result.skipped_recent_miss.push(competition);
        continue;
      }
    }

    try {
      let picked: { url: string; source: TrophySource } | null = null;
      for (const source of sources) {
        const url = await resolveLeadImageUrl(source);
        if (url) { picked = { url, source }; break; }
        if (DELAY_BETWEEN_MS > 0) await new Promise((r) => setTimeout(r, DELAY_BETWEEN_MS));
      }
      if (!picked) {
        const reason = `no free trophy picture on ${sources.map((s) => `${s.wiki ?? 'en'}:"${s.article}"`).join(', ')}`;
        result.failed.push({ competition, reason });
        await setConfig(db, missKey(competition), new Date().toISOString()).catch(() => {});
        log(`[trophy-photos] ${competition}: ${reason}`);
        continue;
      }
      const { dataUrl, reason } = await fetchImageAsDataUrl(picked.url);
      if (!dataUrl) {
        result.failed.push({ competition, reason: reason ?? 'unknown' });
        await setConfig(db, missKey(competition), new Date().toISOString()).catch(() => {});
        log(`[trophy-photos] ${competition} FAILED: ${reason ?? 'unknown'}`);
        continue;
      }
      const credit = `Wikipedia (${picked.source.wiki ?? 'en'}) · ${picked.source.article}`;
      if (db.isPg) {
        await db.run(
          `INSERT INTO competition_trophies (competition, trophy_data_url, credit, updated_at)
           VALUES (?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (competition) DO NOTHING`,
          competition, dataUrl, credit,
        );
      } else {
        await db.run(
          'INSERT OR IGNORE INTO competition_trophies (competition, trophy_data_url, credit) VALUES (?, ?, ?)',
          competition, dataUrl, credit,
        );
      }
      existing.add(competition);
      const kib = Number(((dataUrl.length * 3) / 4 / 1024).toFixed(1));
      result.imported.push({ competition, credit, kib });
      log(`[trophy-photos] ${competition} → ${kib} KiB (${credit})`);
    } catch (e: any) {
      result.failed.push({ competition, reason: e?.message ?? String(e) });
      log(`[trophy-photos] ${competition} threw: ${e?.message ?? String(e)}`);
    }
    if (DELAY_BETWEEN_MS > 0) await new Promise((r) => setTimeout(r, DELAY_BETWEEN_MS));
  }

  log(
    `[trophy-photos] won ${won.length}: ${result.imported.length} imported, ` +
      `${result.skipped_existing.length} already had a picture, ${result.no_source.length} no source, ` +
      `${result.skipped_recent_miss.length} skipped (tried this week), ${result.failed.length} failed`,
  );
  return result;
}

/* ──────────────────────────────────────────────────────────────────────────
   Wikimedia Commons picker.

   The article lead-image pass above only finds a trophy when an article
   leads with a free photo of it — most competition articles lead with a
   (non-free) logo, so many won competitions come back empty. Commons is
   a better source: everything on it is freely licensed, and it has photos
   of most domestic cups. But a search can't tell "the trophy" from "a
   player lifting it", so a person picks:

     1. searchCommonsTrophies() returns a handful of candidates (thumbnail
        URL on upload.wikimedia.org, licence, author). The browser loads
        those thumbnails straight from Wikimedia — no Render bandwidth.
     2. storeCommonsTrophy() takes the chosen FILE TITLE (never a URL from
        the client), re-resolves it with the Commons API, downloads that
        one 256 px thumbnail and stores it with a credit line.
   ────────────────────────────────────────────────────────────────────── */

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** Extra Commons search phrases per competition (English + Hebrew). The
 *  generic "<name> trophy" / "<name>" are always tried too. */
export const COMMONS_QUERIES: Record<string, string[]> = {
  "Ligat Ha'Al": ['Israeli Premier League trophy', 'Israeli championship trophy', 'צלחת האליפות'],
  'State Cup': ['Israel State Cup trophy', 'Israel State Cup', 'גביע המדינה'],
  'Toto Cup': ['Toto Cup trophy', 'Toto Cup Israel', 'גביע הטוטו'],
  'Super Cup': ['Israel Super Cup trophy', 'Israel Super Cup', 'אלוף האלופים'],
  'Champions League': ['UEFA Champions League trophy', "European Champion Clubs' Cup"],
  'Europa League': ['UEFA Europa League trophy', 'UEFA Cup trophy'],
  'Conference League': ['UEFA Conference League trophy'],
  'UEFA Super Cup': ['UEFA Super Cup trophy'],
  'Premier League': ['Premier League trophy'],
  'FA Cup': ['FA Cup trophy'],
  'EFL Cup': ['EFL Cup trophy', 'Football League Cup trophy', 'Carabao Cup trophy'],
  'EFL Championship': ['EFL Championship trophy', 'Football League Championship trophy'],
  'Community Shield': ['FA Community Shield trophy'],
  'La Liga': ['La Liga trophy'],
  'Copa del Rey': ['Copa del Rey trophy'],
  Bundesliga: ['Meisterschale'],
  'DFB-Pokal': ['DFB-Pokal trophy'],
  'Serie A': ["Coppa Campioni d'Italia", 'Serie A trophy'],
  'Coppa Italia': ['Coppa Italia trophy'],
  'Ligue 1': ['Hexagoal', 'Ligue 1 trophy'],
  'Coupe de France': ['Coupe de France trophy'],
};
COMMONS_QUERIES['ליגת העל'] = COMMONS_QUERIES["Ligat Ha'Al"];
COMMONS_QUERIES['גביע המדינה'] = COMMONS_QUERIES['State Cup'];
COMMONS_QUERIES['גביע הטוטו'] = COMMONS_QUERIES['Toto Cup'];
COMMONS_QUERIES['אלוף האלופים'] = COMMONS_QUERIES['Super Cup'];
COMMONS_QUERIES['ליגת האלופות'] = COMMONS_QUERIES['Champions League'];

export function commonsQueriesFor(competition: string): string[] {
  const extra = COMMONS_QUERIES[competition] ?? [];
  return [...new Set([...extra, `${competition} trophy`, competition])];
}

export type CommonsCandidate = {
  /** "File:…" — what the client sends back to choose it. */
  title: string;
  thumbUrl: string;
  width: number | null;
  height: number | null;
  license: string | null;
  artist: string | null;
  pageUrl: string | null;
};

const stripHtml = (s: unknown): string | null => {
  if (typeof s !== 'string') return null;
  const t = s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 120) : null;
};

/** Only Wikimedia's own upload host is ever fetched. */
export function isWikimediaUpload(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'upload.wikimedia.org';
  } catch {
    return false;
  }
}

function toCandidate(page: any): CommonsCandidate | null {
  const info = page?.imageinfo?.[0];
  const title: string | undefined = page?.title;
  if (!info || !title || !title.startsWith('File:')) return null;
  const mime = String(info.mime ?? '').toLowerCase();
  // Photos only — SVGs are logos / diagrams.
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
  const thumbUrl: string | undefined = info.thumburl;
  if (!thumbUrl || !isWikimediaUpload(thumbUrl)) return null;
  const meta = info.extmetadata ?? {};
  return {
    title,
    thumbUrl,
    width: Number(info.thumbwidth) || null,
    height: Number(info.thumbheight) || null,
    license: stripHtml(meta.LicenseShortName?.value),
    artist: stripHtml(meta.Artist?.value),
    pageUrl: typeof info.descriptionurl === 'string' ? info.descriptionurl : null,
  };
}

async function commonsQuery(params: Record<string, string>): Promise<any | null> {
  const qs = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    action: 'query',
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: String(THUMB_WIDTH),
    iiextmetadatafilter: 'LicenseShortName|Artist',
    ...params,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${COMMONS_API}?${qs}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Up to `limit` candidate photos for one competition's trophy. A file
 *  must be named like a trophy/cup (TROPHY_FILE_HINT) to be offered. */
export async function searchCommonsTrophies(competition: string, limit = 12): Promise<CommonsCandidate[]> {
  const out: CommonsCandidate[] = [];
  const seen = new Set<string>();
  for (const q of commonsQueriesFor(competition)) {
    if (out.length >= limit) break;
    const data = await commonsQuery({
      generator: 'search',
      gsrsearch: `${q} filetype:bitmap`,
      gsrnamespace: '6',
      gsrlimit: '15',
    });
    const pages: any[] = Array.isArray(data?.query?.pages) ? data.query.pages : [];
    // generator=search returns pages unordered; `index` is the rank.
    pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const p of pages) {
      const c = toCandidate(p);
      if (!c || seen.has(c.title)) continue;
      if (!TROPHY_FILE_HINT.test(c.title)) continue;
      seen.add(c.title);
      out.push(c);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Store the user's chosen Commons file as this competition's trophy
 *  (replacing whatever was there — this is an explicit choice). */
export async function storeCommonsTrophy(
  db: Db,
  competition: string,
  fileTitle: string,
): Promise<{ ok: true; credit: string; kib: number } | { ok: false; error: string }> {
  const title = String(fileTitle ?? '').trim();
  if (!title.startsWith('File:') || title.length > 300) return { ok: false, error: 'not a Commons file title' };
  const data = await commonsQuery({ titles: title });
  const page = Array.isArray(data?.query?.pages) ? data.query.pages[0] : null;
  const cand = page ? toCandidate(page) : null;
  if (!cand) return { ok: false, error: 'file not found on Commons (or not a photo)' };
  const { dataUrl, reason } = await fetchImageAsDataUrl(cand.thumbUrl);
  if (!dataUrl) return { ok: false, error: reason ?? 'download failed' };
  const credit = [
    `Wikimedia Commons · ${cand.title.replace(/^File:/, '')}`,
    cand.license,
    cand.artist,
  ].filter(Boolean).join(' · ');
  if (db.isPg) {
    await db.run(
      `INSERT INTO competition_trophies (competition, trophy_data_url, credit, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (competition) DO UPDATE SET
         trophy_data_url = EXCLUDED.trophy_data_url,
         credit = EXCLUDED.credit,
         updated_at = CURRENT_TIMESTAMP`,
      competition, dataUrl, credit,
    );
  } else {
    await db.run(
      `INSERT INTO competition_trophies (competition, trophy_data_url, credit, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(competition) DO UPDATE SET
         trophy_data_url = excluded.trophy_data_url,
         credit = excluded.credit,
         updated_at = CURRENT_TIMESTAMP`,
      competition, dataUrl, credit,
    );
  }
  return { ok: true, credit, kib: Number(((dataUrl.length * 3) / 4 / 1024).toFixed(1)) };
}
