console.log('[boot] Process starting, PID=' + process.pid + ', PORT=' + process.env.PORT + ', NODE_ENV=' + process.env.NODE_ENV);
process.on('uncaughtException', (err) => { console.error('[FATAL] Uncaught exception:', err); process.exit(1); });
process.on('unhandledRejection', (err) => { console.error('[FATAL] Unhandled rejection:', err); });

import dotenv from 'dotenv';
import path_env from 'path';
// In Electron production, APP_ROOT points to the app root; in dev, CWD is correct.
const envPath = process.env.APP_ROOT
  ? path_env.join(process.env.APP_ROOT, '.env.local')
  : '.env.local';
console.log(`[dotenv] Loading from: ${envPath}`);
const dotenvResult = dotenv.config({ path: envPath });
if (dotenvResult.error) {
  console.log(`[dotenv] Not loaded: ${dotenvResult.error.message}`);
} else {
  console.log(`[dotenv] Loaded successfully, keys: ${Object.keys(dotenvResult.parsed || {}).join(', ')}`);
}

import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { initDb, initPgDb, normalizeClubName, KNOWN_CLUBS_SEED, type Db } from './src/db.ts';
import { canonicalClubName, setCanonicalClubs } from './src/clubNames.ts';
import { renderDuplicatesPage, DUPLICATES_PAGE_SCRIPT } from './src/stadiumDuplicatesPage.ts';
import { renderMissingPhotosPage, MISSING_PHOTOS_PAGE_SCRIPT } from './src/playerPhotosPage.ts';
import { fetchImageFromUntrustedUrl } from './src/safeImageFetch.ts';
import {
  findStadiumDuplicates,
  clusterDuplicates,
  normalizeStadium as stadiumCompareKey,
  pairKey,
  REASON_LABELS,
  type StadiumEntry,
} from './src/stadiumNames.ts';
import { findDuplicateTeamGroups, teamCompareKey } from './src/teamNames.ts';
import { nationGroupKey, pickNationDisplay } from './src/nationNames.ts';
import { buildSeasonReview, type RvMatch, type RvGoal, type RvOppGoal, type RvApp, type RvTableRow, type RvPrior, type RvSaveSeason } from './src/seasonReview.ts';
import {
  mergePlayers,
  ratingMinApps,
  scanMatches,
  pickFortress,
  pickGraveyard,
  neverLostCount,
  FORTRESS_MIN,
} from './src/careerUniverse.ts';
import { authRequired, createAuthRouter, isAuthEnabled } from './src/auth.ts';
import { createRateLimiter } from './src/rateLimit.ts';
import { fetchStadiumImage, buildCredit } from './src/stadiumImageImport.ts';
import { buildStadiumIndex, matchStadiumFile } from './src/stadiumNameMatch.ts';
import { importWikipediaCrests } from './src/crestImporter.ts';
import { importTrophyPhotos, isWinResult, searchCommonsTrophies, storeCommonsTrophy, type CommonsCandidate } from './src/trophyPhotoImporter.ts';
import { importWikipediaStadiumPhotos } from './src/stadiumPhotoImporter.ts';
import { securityHeaders } from './src/securityHeaders.ts';

/** Canonical opponent name: existing curated/Hebrew map first, then the
 *  normalised OCR-variant canonicaliser. Used at ingest, in rivals aggregation
 *  and by the startup canonicalisation pass. */
function canonOpp(name: string | null | undefined): string {
  return canonicalClubName(normalizeClubName(name));
}

/** One-time-per-boot pass: stamp legacy save_rivals rows with the club their
 *  save is currently managing, so rivalries can be looked up per club rather
 *  than per save. Idempotent — only rows still missing a team_name are
 *  touched, so it costs nothing on every boot after the first. */
async function backfillRivalTeamNames(database: Db): Promise<void> {
  try {
    const result = await database.run(`
      UPDATE save_rivals
      SET team_name = (
        SELECT t.team_name FROM saves s
        JOIN tenures t ON t.id = s.current_tenure_id
        WHERE s.id = save_rivals.save_id
      )
      WHERE team_name IS NULL
    `);
    const changed = result?.changes ?? 0;
    if (changed > 0) startupLog(`[startup] Stamped ${changed} rival(s) with their club`);
  } catch (err: any) {
    // Column not migrated in yet on a very old DB — the read path falls back
    // to save-scoped rivals, so this is not fatal.
    console.error('[startup] rival team_name backfill failed:', err?.message);
  }
}

/** One-time-per-boot pass: snap existing match opponent names to their canonical
 *  form so OCR variants of the same club stop splitting across rivals / H2H.
 *  Idempotent (canonOpp(canonical) === canonical), so it's safe every startup. */
async function migrateOpponentNames(database: Db): Promise<void> {
  try {
    const rows = (await database.all(
      'SELECT DISTINCT opponent FROM matches WHERE opponent IS NOT NULL',
    )) as { opponent: string }[];
    let changed = 0;
    for (const { opponent } of rows) {
      const canon = canonOpp(opponent);
      if (canon && canon !== opponent) {
        await database.run('UPDATE matches SET opponent = ? WHERE opponent = ?', canon, opponent);
        changed += 1;
      }
    }
    if (changed > 0) startupLog(`[startup] Canonicalised ${changed} opponent name variant(s)`);
  } catch (err: any) {
    console.error('[startup] opponent canonicalisation failed:', err?.message);
  }
}
import { ALL_KNOWN_COMPETITIONS, LEAGUE_FORMATS, EUROPEAN_COMPETITIONS, LEAGUE_COMPETITIONS as LEAGUE_COMPETITIONS_LIST } from './src/leagues.ts';
import { applySummerQualifierRule } from './src/competitionRules.ts';

// Startup logger: writes critical startup events to a file Electron can read
function startupLog(msg: string) {
  const logPath = process.env.ELECTRON_STARTUP_LOG;
  if (logPath) {
    try { fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`); } catch (_) {}
  }
  console.log(msg);
}

let db: Db;
import Anthropic from '@anthropic-ai/sdk';
import { google, type drive_v3 } from 'googleapis';

const app = express();
// Render (and most platforms) sits behind a reverse proxy. Without this,
// `req.ip` resolves to the proxy and every real user shares one bucket,
// neutering per-IP rate limits.
app.set('trust proxy', 1);
const PORT = parseInt(process.env.PORT || '3000', 10);

// Map FM role/position abbreviations to standard positions
const FM_POSITION_MAP: Record<string, string> = {
  'GK': 'GK', 'SK': 'GK',
  'D(R)': 'RB', 'DR': 'RB', 'WB(R)': 'RWB', 'WBR': 'RWB', 'RWB': 'RWB', 'CWB(R)': 'RWB', 'IWB(R)': 'RB', 'IFB(R)': 'RB', 'FB(R)': 'RB', 'NFB(R)': 'RB',
  'D(L)': 'LB', 'DL': 'LB', 'WB(L)': 'LWB', 'WBL': 'LWB', 'LWB': 'LWB', 'CWB(L)': 'LWB', 'IWB(L)': 'LB', 'IFB(L)': 'LB', 'FB(L)': 'LB', 'NFB(L)': 'LB',
  'D(C)': 'CB', 'DC': 'CB', 'CB': 'CB', 'BPD': 'CB', 'CD': 'CB', 'BCB': 'CB', 'NCB': 'CB', 'WCB': 'CB', 'L': 'CB',
  'DM': 'CDM', 'DLP': 'CDM', 'A': 'CDM', 'HB': 'CDM', 'BWM': 'CDM', 'RPM': 'CDM', 'REG': 'CDM', 'VOL': 'CDM', 'SV': 'CDM', 'DMC': 'CDM',
  'M(C)': 'CM', 'MC': 'CM', 'CM': 'CM', 'CHM': 'CM', 'MEZ': 'CM', 'CAR': 'CM', 'BBM': 'CM', 'AP': 'CM', 'DLP(S)': 'CM',
  'M(R)': 'RM', 'MR': 'RM', 'W(R)': 'RM', 'WTM(R)': 'RM', 'WM(R)': 'RM', 'RM': 'RM',
  'M(L)': 'LM', 'ML': 'LM', 'W(L)': 'LM', 'WTM(L)': 'LM', 'WM(L)': 'LM', 'LM': 'LM',
  'AM(C)': 'CAM', 'AMC': 'CAM', 'CAM': 'CAM', 'ENG': 'CAM', 'TRQ': 'CAM', 'SS': 'CAM', 'AM': 'CAM',
  'AM(R)': 'RW', 'AMR': 'RW', 'IF(R)': 'RW', 'IW(R)': 'RW', 'RW': 'RW', 'W(R)AMR': 'RW', 'RAMa': 'RW',
  'AM(L)': 'LW', 'AML': 'LW', 'IF(L)': 'LW', 'IW(L)': 'LW', 'LW': 'LW', 'W(L)AML': 'LW', 'LAMa': 'LW',
  'ST': 'ST', 'CF': 'ST', 'AF': 'ST', 'PF': 'ST', 'DLF': 'ST', 'TM': 'ST', 'P': 'ST', 'F9': 'ST', 'WFD': 'ST', 'T': 'ST', 'CF(S)': 'ST', 'CF(A)': 'ST',
};

function mapFmPosition(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (FM_POSITION_MAP[cleaned]) return FM_POSITION_MAP[cleaned];
  const upper = cleaned.toUpperCase();
  if (FM_POSITION_MAP[upper]) return FM_POSITION_MAP[upper];
  for (const [key, val] of Object.entries(FM_POSITION_MAP)) {
    if (key.toUpperCase() === upper) return val;
  }
  if (/^S\d+$/i.test(cleaned)) return null;
  return null;
}

// Competition name aliases — Hebrew → English (Israeli FM screenshots),
// English sponsor names → canonical (e.g. "Carabao Cup" → "EFL Cup"),
// and a few stylistic variants. Acts as the post-OCR safety net so the
// DB always stores a canonical competition name regardless of how the
// model phrased it. We DO NOT include `'Premier League': "Ligat Ha'Al"`
// here — that was a legacy alias from when the app was Israel-only.
const COMPETITION_NAME_MAP: Record<string, string> = {
  // Hebrew (Israeli FM)
  'ליגת העל': "Ligat Ha'Al",
  'גביע המדינה': 'State Cup',
  'גביע הטוטו': 'Toto Cup',
  'ליגת האלופות': 'Champions League',
  'מוקדמות ליגת האלופות': 'CL Qualifiers',
  'אלוף האלופים': 'Super Cup',
  // English cup sponsor aliases — every label below has historically been
  // the EFL League Cup (the second-tier English knockout). The cup
  // changes sponsor every few seasons and FM saves carry the era's name.
  'League Cup': 'EFL Cup',
  'Carabao Cup': 'EFL Cup',
  'Carling Cup': 'EFL Cup',
  'Capital One Cup': 'EFL Cup',
  'Worthington Cup': 'EFL Cup',
  // FA Cup naming variants
  'The FA Cup': 'FA Cup',
  'Emirates FA Cup': 'FA Cup',
  // Community Shield naming variants
  'FA Community Shield': 'Community Shield',
  'Charity Shield': 'Community Shield',
  // Other minor variants
  'DFB Pokal': 'DFB-Pokal',
  'German Super Cup': 'DFL-Supercup',
  // UEFA Super Cup — the one-match final between CL and EL winners,
  // played mid-August. Distinct from the Israeli 'Super Cup' / 'אלוף
  // האלופים' (also played in August), so the client and the OCR need
  // the UEFA-prefixed spelling. These aliases catch every spelling of
  // the European trophy FM has ever shipped.
  'European Super Cup': 'UEFA Super Cup',
  'Super Cup Europe': 'UEFA Super Cup',
  'UEFA SuperCup': 'UEFA Super Cup',
  'Supercoppa UEFA': 'UEFA Super Cup',
  'Supercopa de Europa': 'UEFA Super Cup',
  'Supercoupe UEFA': 'UEFA Super Cup',
  'UEFA-Superpokal': 'UEFA Super Cup',
  'סופר קאפ אירופי': 'UEFA Super Cup',
  'סופרקאפ אירופי': 'UEFA Super Cup',
};
const VENUE_NAME_MAP: Record<string, string> = {
  'בית': 'home',
  'משחק בית': 'home',
  'חוץ': 'away',
  'משחק חוץ': 'away',
  'ניטרלי': 'neutral',
};
const LEAGUE_COMPETITIONS = new Set(Object.keys(LEAGUE_FORMATS));
function normalizeCompetition(name: string): string {
  return COMPETITION_NAME_MAP[name] || name;
}
function normalizeVenue(venue: string): string {
  return VENUE_NAME_MAP[venue] || venue;
}

/** Stadium names the user has merged away, keyed by the retired name in
 *  lower case → the surviving name. Loaded at boot and refreshed whenever a
 *  merge lands, so the hot ingest path is a Map lookup rather than a query.
 *  See loadStadiumAliases(). */
let STADIUM_ALIASES = new Map<string, string>();

async function loadStadiumAliases(): Promise<void> {
  try {
    const rows = (await db.all('SELECT alias, canonical FROM stadium_aliases')) as any[];
    STADIUM_ALIASES = new Map(
      rows
        .map((r: any) => [stadiumCompareKey(String(r.alias)), String(r.canonical)] as const)
        .filter(([key]) => key.length > 0),
    );
  } catch (_) {
    // Table not migrated in yet — no aliases to apply.
    STADIUM_ALIASES = new Map();
  }
}

function normalizeStadium(stadium: string | null | undefined): string | null {
  if (!stadium) return stadium ?? null;
  const trimmed = stadium.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower === 'netanya stadium' ||
    lower === 'miriam stadium' ||
    lower === 'miriam stadium (netanya)' ||
    lower === 'אצטדיון מרים' ||
    lower === 'איצטדיון מרים'
  ) {
    return 'Netanya Stadium (Miriam)';
  }
  // A name the user has already merged away comes back as the survivor, so
  // re-uploading an old screenshot can't resurrect a resolved duplicate.
  //
  // Matched on the comparison key, not the raw string: the OCR is the very
  // thing that produces the variants, so "Haifa  International Stadium.",
  // "HAIFA INTERNATIONAL STADIUM" and an accented spelling all have to fold
  // into the same alias. An exact lower-case match would miss every one.
  const key = stadiumCompareKey(trimmed);
  const alias = key ? STADIUM_ALIASES.get(key) : undefined;
  if (alias) return alias;
  return trimmed;
}

function calculateAgeAtDate(birthDate: string, refDate: string): number {
  const b = new Date(birthDate + 'T00:00:00'), r = new Date(refDate + 'T00:00:00');
  let age = r.getFullYear() - b.getFullYear();
  const md = r.getMonth() - b.getMonth();
  if (md < 0 || (md === 0 && r.getDate() < b.getDate())) age--;
  return age;
}
function calculateAgeDays(birthDate: string, refDate: string): number {
  return Math.floor((new Date(refDate + 'T00:00:00').getTime() - new Date(birthDate + 'T00:00:00').getTime()) / (24 * 60 * 60 * 1000));
}
function formatAgeFull(birthDate: string, refDate: string): string {
  const years = calculateAgeAtDate(birthDate, refDate);
  const bday = new Date(birthDate + 'T00:00:00');
  const bdayThisYear = new Date(new Date(refDate + 'T00:00:00').getFullYear(), bday.getMonth(), bday.getDate());
  const ref = new Date(refDate + 'T00:00:00');
  if (bdayThisYear > ref) bdayThisYear.setFullYear(bdayThisYear.getFullYear() - 1);
  const days = Math.floor((ref.getTime() - bdayThisYear.getTime()) / (24 * 60 * 60 * 1000));
  return `${years} years, ${days} days`;
}

function parseFee(fee: string | null | undefined): number {
  if (!fee) return 0;
  const m = fee.match(/€?([\d.]+)\s*(M|K)?/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  if (isNaN(val)) return 0;
  const unit = (m[2] || '').toUpperCase();
  if (unit === 'M') return val * 1_000_000;
  if (unit === 'K') return val * 1_000;
  return val;
}

function formatFeeShort(amount: number): string {
  if (amount >= 1_000_000) return `€${+(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `€${+(amount / 1_000).toFixed(0)}K`;
  if (amount > 0) return `€${amount}`;
  return '€0';
}

// Defensive headers (CSP / HSTS / frame deny / nosniff / COOP / CORP /
// Permissions-Policy). CSP is strict in prod, relaxed in dev so Vite HMR
// keeps working. Mounted before everything else so even error responses
// carry the headers.
app.use(securityHeaders());

// 21 compressed screenshots (≤1600×1600 JPEG 80%) with base64 overhead
// land around 20-25 MB worst-case. 40 MB gives a small safety margin
// without leaving the server open to a single request eating arbitrary
// RAM. The per-image / per-array caps in /api/upload-stats below
// enforce the realistic upper bound.
app.use(express.json({ limit: '40mb' }));
// Gzip / deflate every response. The big JSON payloads (season stats with
// every match + player_stats + goal_events) shrink ~5–10× over the wire,
// which is the dominant cost on mobile networks.
app.use(compression());

// Per-IP rate limiters. Order matters — Express runs middlewares in the
// order they're registered. Mount narrow routes' limiters before the
// broader /api one so a hot endpoint hits its tight bucket first.
const globalApiLimit = createRateLimiter({ windowMs: 60_000, max: 240 });
const loginLimit = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 8,
  message: 'Too many login attempts — try again in a few minutes.',
});
const uploadLimit = createRateLimiter({
  windowMs: 60_000,
  max: 12,
  message: 'Upload throttle — wait a moment before sending more screenshots.',
});
// The photo importer fans out to Wikimedia, so it gets its own tight bucket
// on top of the global /api one.
const imageImportLimit = createRateLimiter({
  windowMs: 60_000,
  max: 6,
  message: 'Import throttle — wait a moment before sending another batch.',
});

app.use('/api', globalApiLimit);
app.use('/api/auth/login', loginLimit);
app.use('/api/upload-stats', uploadLimit);
app.use('/api/stadiums/images/import', imageImportLimit);

// Single-password gate. APP_PASSWORD is read from the environment; when
// unset (Electron, local dev) auth is disabled. /api/auth/* is mounted
// before the gate so login/logout/status remain reachable when locked out.
app.use('/api/auth', createAuthRouter());

// Pre-auth health endpoints — must sit BEFORE the auth gate so external
// uptime monitors (and Render's own probes) can hit them without a session
// cookie. Both are read-only trivial pings and safe to expose.
app.get('/api/version', (_req, res) => {
  res.json({ version: APP_VERSION });
});
app.get('/api/keepalive', async (_req, res) => {
  try {
    await db.get('SELECT 1 AS ok');
    res.json({ ok: true, db: db.isPg ? 'pg' : 'sqlite', ts: new Date().toISOString() });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.use('/api', authRequired);

// ── Scheduled tick: stale-data reminders (called by GitHub Actions) ─────
// Runs outside /api so the daily cron doesn't need the APP_PASSWORD cookie;
// authenticated instead by the PUSH_TICK_SECRET env var. When the secret is
// unset the endpoint refuses every request — the only way to accidentally
// open it is a misconfigured deploy, and even then the trigger is safe
// (idempotent, best-effort).
app.post('/push-tick-stale-reminders', async (req, res) => {
  try {
    const expected = process.env.PUSH_TICK_SECRET;
    if (!expected) return res.status(503).json({ error: 'push tick disabled' });
    const provided = String(
      req.headers['x-tick-token']
      ?? (typeof req.query.token === 'string' ? req.query.token : ''),
    );
    if (provided !== expected) return res.status(401).json({ error: 'unauthorised' });
    const {
      checkStaleDataAndPush,
      checkSaveAnniversariesAndPush,
      sweepResolvedFormationPushes,
      sweepMissingOpponentFormationAndPush,
    } = await import('./src/pushTriggers.js');
    const stale = await checkStaleDataAndPush(db);
    const anniv = await checkSaveAnniversariesAndPush(db);
    const resolvedFormation = await sweepResolvedFormationPushes(db);
    // Backfill sticky push per outstanding missing-formation match across
    // every save. Each fire dedupes on match id so the first run picks up
    // everything and every subsequent run is a no-op for known matches.
    const missingFormation = await sweepMissingOpponentFormationAndPush(db);
    console.log('[push] daily-tick result: stale=', stale, ' anniversaries=', anniv, ' resolvedFormation=', resolvedFormation, ' missingFormation=', missingFormation);
    res.json({ ok: true, stale, anniversaries: anniv, resolvedFormation, missingFormation });
  } catch (e: any) {
    console.error('[push] stale-tick failed:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Push notification image (public — FCM fetches it) ────────────────────
// Google's FCM servers pull the URL in `notification.image` and cache it,
// so this endpoint has to be reachable without APP_PASSWORD. It takes only
// display parameters (colour + title + body) and holds no user data, so
// exposing it is fine. The output is a small PNG with a solid team-colour
// background, the club name across the top, and a short body underneath —
// exactly what Samsung One UI shows large-and-centred inside a
// notification, and the workaround for Samsung stripping the tint colour
// off the small icon on One UI 7+.
app.get('/push-image.png', async (req, res) => {
  try {
    const rawColor = String(req.query.color ?? '').trim();
    const title = String(req.query.title ?? '').slice(0, 60);
    const body = String(req.query.body ?? '').slice(0, 120);
    const bg = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#2563EB';

    // FCM's `image` field expects at least ~256px on the shorter side and
    // renders in a 2:1 landscape box; 1024x512 covers every density
    // without upscaling. Escape the text so a stray < or & from the API
    // doesn't break the SVG.
    const esc = (s: string) => s
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

    // Very rough font-metric-free wrapping — good enough for a
    // notification banner and avoids pulling in a text-layout dep. The
    // constant is chars-per-line at the given font size for the DejaVu
    // Sans / Arial fallbacks. Long lines overflow gracefully — the SVG
    // just clips at the viewBox edge.
    const wrap = (text: string, maxCharsPerLine: number): string[] => {
      const words = text.split(/\s+/).filter(Boolean);
      const lines: string[] = [];
      let current = '';
      for (const w of words) {
        if (!current) { current = w; continue; }
        if ((current + ' ' + w).length > maxCharsPerLine) {
          lines.push(current);
          current = w;
        } else {
          current += ' ' + w;
        }
      }
      if (current) lines.push(current);
      return lines.slice(0, 3); // hard cap so the layout never blows past the bottom
    };

    const titleLines = wrap(title, 22).slice(0, 2);
    const bodyLines = wrap(body, 38).slice(0, 2);
    const titleTspans = titleLines
      .map((line, i) => `<tspan x="60" ${i === 0 ? '' : 'dy="1.05em"'}>${esc(line)}</tspan>`)
      .join('');
    const bodyTspans = bodyLines
      .map((line, i) => `<tspan x="60" ${i === 0 ? '' : 'dy="1.15em"'}>${esc(line)}</tspan>`)
      .join('');
    // Push everything down when the title wraps to two lines so the body
    // still clears the bottom footer.
    const bodyStartY = titleLines.length > 1 ? 380 : 340;

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0.72"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="512" fill="url(#g)"/>
  <g fill="white" opacity="0.14">
    <circle cx="920" cy="80" r="48"/>
    <circle cx="60" cy="440" r="84"/>
    <circle cx="880" cy="440" r="32"/>
  </g>
  <text y="200" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif"
        font-weight="900" font-size="64" fill="white" letter-spacing="-1">${titleTspans}</text>
  <text y="${bodyStartY}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif"
        font-weight="500" font-size="34" fill="white" fill-opacity="0.92">${bodyTspans}</text>
  <text x="60" y="470" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif"
        font-weight="700" font-size="24" fill="white" fill-opacity="0.72"
        letter-spacing="4">FM STATS TRACKER</text>
</svg>`;

    const { Resvg } = await import('@resvg/resvg-js');
    const png = new Resvg(svg, {
      background: bg,
      fitTo: { mode: 'width', value: 1024 },
      font: { loadSystemFonts: true },
    }).render().asPng();

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(png);
  } catch (e: any) {
    console.error('push-image render:', e);
    res.status(500).send('image render failed');
  }
});
startupLog(`[auth] gate ${isAuthEnabled() ? 'ENABLED (APP_PASSWORD set)' : 'disabled (no APP_PASSWORD)'}`);

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || '' });

// ==================== PREFERENCES API ====================

app.get('/api/preferences/section-order', async (_req, res) => {
  try {
    const row = await db.get("SELECT value FROM preferences WHERE key = 'section-order'") as { value: string } | undefined;
    res.json({ order: row ? JSON.parse(row.value) : null });
  } catch (err: any) {
    console.error('[preferences] Error reading section-order:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/preferences/section-order', async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order)) {
      return res.status(400).json({ error: 'order must be an array' });
    }
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM preferences WHERE key = 'section-order'");
      await tx.run("INSERT INTO preferences (key, value, updated_at) VALUES ('section-order', ?, CURRENT_TIMESTAMP)", JSON.stringify(order));
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[preferences] Error saving section-order:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ==================== END PREFERENCES API ====================

// Read app version from package.json
// In CJS bundles (Electron), import.meta.url is empty — fall back to __dirname or cwd
const appRoot = process.env.APP_ROOT || (import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : (typeof __dirname !== 'undefined' ? __dirname : process.cwd()));
const pkgPath = path.join(appRoot, 'package.json');
const APP_VERSION = (fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf-8')).version : 'unknown').replace(/\.0$/, '');

// /api/version and /api/keepalive live above the auth gate so external
// uptime monitors can hit them without a session cookie — see the pre-auth
// block near app.use('/api/auth', ...).

// Debug: check env vars (only shows if they exist, not their values)
app.get('/api/debug-env', (_req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  const dbUrl = process.env.DATABASE_URL || '';
  res.json({
    DATABASE_URL_SET: !!dbUrl,
    DATABASE_URL_LENGTH: dbUrl.length,
    ANTHROPIC_API_KEY_SET: !!apiKey,
    ANTHROPIC_API_KEY_LENGTH: apiKey.length,
    DB_PATH: process.env.DB_PATH,
    APP_ROOT: process.env.APP_ROOT,
    NODE_ENV: process.env.NODE_ENV,
    CWD: process.cwd(),
    dbIsPg: db?.isPg ?? 'unknown',
  });
});

// Sync status diagnostic endpoint
app.get('/api/sync/status', async (_req, res) => {
  res.json({
    mode: db.isPg ? 'neon-primary' : 'sqlite-local',
    databaseUrlSet: !!process.env.DATABASE_URL,
  });
});

// ==================== SAVES API ====================

app.get('/api/saves', async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const saves = await db.all(`
      SELECT s.id, s.name, s.created_at, s.current_tenure_id,
        COALESCE(s.is_archived, 0) as is_archived,
        t.id as tenure_id, t.team_name, t.team_color, t.team_color_2,
        CAST((
          SELECT COUNT(DISTINCT se2.id) FROM seasons se2
          JOIN tenures tt ON se2.tenure_id = tt.id
          WHERE tt.save_id = s.id
        ) AS INTEGER) as season_count,
        (
          SELECT MAX(m2.created_at) FROM matches m2
          JOIN seasons se2 ON m2.season_id = se2.id
          JOIN tenures tt ON se2.tenure_id = tt.id
          WHERE tt.save_id = s.id
        ) as last_match_at,
        COALESCE(
          (
            SELECT se3.league_name FROM seasons se3
            JOIN tenures tt3 ON se3.tenure_id = tt3.id
            WHERE tt3.save_id = s.id AND se3.league_name IS NOT NULL
            ORDER BY se3.created_at DESC, se3.id DESC
            LIMIT 1
          ),
          (
            -- Fallback: infer the league from the most-played competition
            -- across the save's matches. leagueToBall() filters unknowns,
            -- so a cup slipping through here still lands on the CL default.
            SELECT m4.competition FROM matches m4
            JOIN seasons se4 ON se4.id = m4.season_id
            JOIN tenures tt4 ON tt4.id = se4.tenure_id
            WHERE tt4.save_id = s.id AND m4.competition IS NOT NULL
            GROUP BY m4.competition
            ORDER BY COUNT(*) DESC
            LIMIT 1
          )
        ) as league_name
      FROM saves s
      LEFT JOIN tenures t ON t.id = s.current_tenure_id
      ${includeArchived ? '' : 'WHERE COALESCE(s.is_archived, 0) = 0'}
      ORDER BY s.created_at DESC
    `);
    res.json(saves);
  } catch (err: any) {
    console.error('[saves] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/saves/:saveId/archive', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  const { archived } = req.body;
  if (typeof archived !== 'boolean') return res.status(400).json({ error: 'archived must be a boolean' });
  try {
    await db.run('UPDATE saves SET is_archived = ? WHERE id = ?', archived ? 1 : 0, saveId);
    res.json({ success: true });
  } catch (err: any) {
    console.error('[saves] archive error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/saves/:saveId/rename', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  const { name } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'name is required' });
  try {
    await db.run('UPDATE saves SET name = ? WHERE id = ?', name.trim(), saveId);
    res.json({ success: true });
  } catch (err: any) {
    console.error('[saves] rename error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/saves/:saveId', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    await db.transaction(async (tx) => {
      const tenures = await tx.all('SELECT id FROM tenures WHERE save_id = ?', saveId) as any[];
      const tenureIds = tenures.map((t: any) => t.id);
      if (tenureIds.length) {
        const seasons = await tx.all(`SELECT id FROM seasons WHERE tenure_id IN (${tenureIds.map(() => '?').join(',')})`, ...tenureIds) as any[];
        const seasonIds = seasons.map((s: any) => s.id);
        if (seasonIds.length) {
          const ph = seasonIds.map(() => '?').join(',');
          const matchRows = await tx.all(`SELECT id FROM matches WHERE season_id IN (${ph})`, ...seasonIds) as any[];
          const matchIds = matchRows.map((m: any) => m.id);
          if (matchIds.length) {
            const mph = matchIds.map(() => '?').join(',');
            await tx.run(`DELETE FROM match_goals WHERE match_id IN (${mph})`, ...matchIds);
            await tx.run(`DELETE FROM match_player_stats WHERE match_id IN (${mph})`, ...matchIds);
            await tx.run(`DELETE FROM matches WHERE id IN (${mph})`, ...matchIds);
          }
          await tx.run(`DELETE FROM season_competitions WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM season_trophies WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM season_league_qualifications WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM team_season_qualifications WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM team_historical_placements WHERE season_id IN (${ph})`, ...seasonIds);
          const snapshots = await tx.all(`SELECT id FROM league_table_snapshots WHERE season_id IN (${ph})`, ...seasonIds) as any[];
          const snapIds = snapshots.map((s: any) => s.id);
          if (snapIds.length) {
            await tx.run(`DELETE FROM league_table_entries WHERE snapshot_id IN (${snapIds.map(() => '?').join(',')})`, ...snapIds);
          }
          await tx.run(`DELETE FROM league_table_snapshots WHERE season_id IN (${ph})`, ...seasonIds);
          const brackets = (await tx.all(`SELECT id FROM knockout_brackets WHERE season_id IN (${ph})`, ...seasonIds) as any[]).map((b: any) => b.id);
          if (brackets.length > 0) {
            await tx.run(`DELETE FROM knockout_ties WHERE bracket_id IN (${brackets.map(() => '?').join(',')})`, ...brackets);
          }
          await tx.run(`DELETE FROM knockout_brackets WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM player_transfers WHERE season_id IN (${ph})`, ...seasonIds);
          await tx.run(`DELETE FROM seasons WHERE id IN (${ph})`, ...seasonIds);
        }
        await tx.run('DELETE FROM player_transfers WHERE save_id = ?', saveId);
        await tx.run('DELETE FROM player_save_full_names WHERE save_id = ?', saveId);
        // Null out current_tenure_id before deleting tenures (circular FK in PostgreSQL)
        await tx.run('UPDATE saves SET current_tenure_id = NULL WHERE id = ?', saveId);
        await tx.run(`DELETE FROM tenures WHERE id IN (${tenureIds.map(() => '?').join(',')})`, ...tenureIds);
      }
      await tx.run('DELETE FROM saves WHERE id = ?', saveId);
    });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[saves] delete error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/stats/overview', async (_req, res) => {
  try {
    const stats = await db.get(`
      SELECT
        CAST(COUNT(m.id) AS INTEGER) as total_matches,
        CAST(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as wins,
        CAST(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as draws,
        CAST(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as losses,
        CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
        CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against,
        CAST(SUM(CASE WHEN m.goals_against = 0 THEN 1 ELSE 0 END) AS INTEGER) as clean_sheets,
        CAST(COUNT(DISTINCT se.id) AS INTEGER) as season_count,
        CAST(COUNT(DISTINCT s.id) AS INTEGER) as save_count
      FROM saves s
      JOIN tenures t ON t.save_id = s.id
      LEFT JOIN seasons se ON se.tenure_id = t.id
      LEFT JOIN matches m ON m.season_id = se.id
      WHERE COALESCE(s.is_archived, 0) = 0
    `) as any;
    const trophyCount = await db.get(`
      SELECT CAST(COUNT(*) AS INTEGER) as cnt FROM season_trophies st
      WHERE (st.result = 'winner' OR st.result = 'position-1')
        AND (st.season_id IS NULL OR EXISTS (
          SELECT 1 FROM seasons se
          JOIN tenures t ON se.tenure_id = t.id
          JOIN saves s ON t.save_id = s.id
          WHERE se.id = st.season_id AND COALESCE(s.is_archived, 0) = 0
        ))
    `) as any;
    res.json({ ...(stats || {}), trophies: trophyCount?.cnt || 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/saves', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'name is required' });
    const saveResult = await db.run('INSERT INTO saves (name) VALUES (?)', name.trim());
    res.json({ success: true, saveId: saveResult.lastInsertRowid });
  } catch (err: any) {
    console.error('[saves] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/saves/:saveId/switch-club', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  const { teamName, teamColor, teamColor2 } = req.body;
  if (!teamName?.trim()) return res.status(400).json({ error: 'teamName is required' });
  try {
    let tenureId: number | bigint = 0;
    await db.transaction(async (tx) => {
      const tenureResult = await tx.run(
        'INSERT INTO tenures (save_id, team_name, team_color, team_color_2) VALUES (?, ?, ?, ?)',
        saveId, teamName.trim(), teamColor || null, teamColor2 || null
      );
      tenureId = tenureResult.lastInsertRowid;
      await tx.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', tenureId, saveId);
    });
    res.json({ success: true, tenureId, teamName: teamName.trim(), teamColor: teamColor || null, teamColor2: teamColor2 || null });
  } catch (err: any) {
    console.error('[saves] switch-club error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/saves/:saveId/tenures', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    const tenures = await db.all(`
      SELECT t.id, t.team_name, t.team_color, t.started_at,
        CAST(COUNT(DISTINCT se.id) AS INTEGER) as season_count,
        CAST(COUNT(m.id) AS INTEGER) as total_matches,
        CAST(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as wins,
        CAST(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as draws,
        CAST(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as losses,
        CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
        CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against
      FROM tenures t
      LEFT JOIN seasons se ON se.tenure_id = t.id
      LEFT JOIN matches m ON m.season_id = se.id
      WHERE t.save_id = ?
      GROUP BY t.id, t.team_name, t.team_color, t.started_at
      ORDER BY t.started_at ASC
    `, saveId);
    res.json(tenures);
  } catch (err: any) {
    console.error('[saves] tenures GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// Google Drive sync (Roadmap #20)
// ──────────────────────────────────────────────────────────────────────────
// Single-user OAuth model — this is a personal app, so we keep one Drive
// token in app_config under "drive_tokens". The redirect URI is derived
// from the request host so production (Render) and local dev both work
// without changing env vars.
//
// Required env vars in production:
//   GOOGLE_CLIENT_ID
//   GOOGLE_CLIENT_SECRET
// Optional:
//   GOOGLE_OAUTH_REDIRECT_URI — overrides the auto-derived value
// ──────────────────────────────────────────────────────────────────────────

const DRIVE_TOKEN_KEY = 'drive_tokens';

function deriveRedirectUri(req: express.Request): string {
  if (process.env.GOOGLE_OAUTH_REDIRECT_URI) return process.env.GOOGLE_OAUTH_REDIRECT_URI;
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = req.headers.host;
  return `${proto}://${host}/api/drive/auth/callback`;
}

function buildOAuthClient(redirectUri: string) {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri,
  );
}

async function readDriveTokens(): Promise<any | null> {
  try {
    const row = await db.get('SELECT value FROM app_config WHERE key = ?', DRIVE_TOKEN_KEY) as any;
    if (!row?.value) return null;
    return JSON.parse(row.value);
  } catch (_) {
    return null;
  }
}

async function writeDriveTokens(tokens: any | null): Promise<void> {
  if (tokens == null) {
    await db.run('DELETE FROM app_config WHERE key = ?', DRIVE_TOKEN_KEY).catch(() => {});
    return;
  }
  const value = JSON.stringify(tokens);
  // SQLite vs PG upsert — try insert, fall back to update.
  try {
    await db.run('INSERT INTO app_config (key, value) VALUES (?, ?)', DRIVE_TOKEN_KEY, value);
  } catch (_) {
    await db.run('UPDATE app_config SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?', value, DRIVE_TOKEN_KEY).catch(() => {});
  }
}

async function getAuthedDrive(redirectUri: string): Promise<drive_v3.Drive | null> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return null;
  const tokens = await readDriveTokens();
  if (!tokens) return null;
  const oauth2 = buildOAuthClient(redirectUri);
  oauth2.setCredentials(tokens);
  // Persist refreshed tokens so the next call doesn't have to renew.
  oauth2.on('tokens', (next) => {
    void writeDriveTokens({ ...tokens, ...next });
  });
  return google.drive({ version: 'v3', auth: oauth2 });
}

app.get('/api/drive/status', async (req, res) => {
  try {
    const configured = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    const tokens = await readDriveTokens();
    res.json({
      configured,
      connected: !!tokens,
      redirectUri: configured ? deriveRedirectUri(req) : null,
    });
  } catch (err: any) {
    console.error('[drive/status] error:', err.message);
    res.status(500).json({ error: 'Failed to check Drive status' });
  }
});

app.get('/api/drive/auth/url', (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(503).json({
      error: 'Drive sync is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.',
    });
  }
  const redirectUri = deriveRedirectUri(req);
  const oauth2 = buildOAuthClient(redirectUri);
  const url = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    // drive.readonly lets V10 list + download Football Manager screenshots
    // the user has on Drive. That's the only Drive interaction V10 needs
    // — #20 was re-scoped from "back up saves" to "pick screenshots from
    // Drive as an OCR source".
    scope: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  res.json({ url, redirectUri });
});

app.get('/api/drive/auth/callback', async (req, res) => {
  const code = String(req.query.code ?? '');
  if (!code) return res.status(400).send('Missing OAuth code');
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(503).send('Drive sync is not configured on the server.');
  }
  try {
    const redirectUri = deriveRedirectUri(req);
    const oauth2 = buildOAuthClient(redirectUri);
    const { tokens } = await oauth2.getToken(code);
    await writeDriveTokens(tokens);
    // Tiny self-closing page — the auth flow opens in a new tab; we close
    // it back so the user lands back on the original Settings panel.
    res.set('Content-Type', 'text/html').send(`<!doctype html>
<html><head><title>Connected</title></head>
<body style="background:#0a0a15;color:#f3f4f6;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;gap:12px;">
  <p style="font-size:18px;font-weight:700;color:#34d399">✓ Google Drive connected</p>
  <p style="color:#9ca3af">You can close this tab.</p>
  <script>setTimeout(() => window.close(), 1500);</script>
</body></html>`);
  } catch (err: any) {
    console.error('[drive/callback] error:', err.message);
    res.status(500).type('text/plain').send(`Drive connect failed: ${err.message}`);
  }
});

app.post('/api/drive/disconnect', async (_req, res) => {
  try {
    await writeDriveTokens(null);
    res.json({ success: true });
  } catch (err: any) {
    console.error('[drive/disconnect] error:', err.message);
    res.status(500).json({ error: 'Failed to disconnect Drive' });
  }
});

// List image files from the user's Drive. Optional `?folder=Name` filter
// narrows the search to one folder by name; otherwise everything image-shaped
// the user has is fair game (sorted newest-first so the FM screenshot the
// user just took is at the top of the picker).
app.get('/api/drive/images', async (req, res) => {
  try {
    const drive = await getAuthedDrive(deriveRedirectUri(req));
    if (!drive) return res.status(401).json({ error: 'Not connected to Drive' });
    const folderName = String(req.query.folder ?? '').trim();
    const pageSize = Math.min(50, Number(req.query.pageSize) || 30);
    const pageToken = String(req.query.pageToken ?? '') || undefined;

    let parentClause = '';
    if (folderName) {
      const search = await drive.files.list({
        q: `name = '${folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'files(id, name)',
        pageSize: 5,
      });
      const folder = search.data.files?.[0];
      if (folder?.id) parentClause = ` and '${folder.id}' in parents`;
    }

    const list = await drive.files.list({
      q: `mimeType contains 'image/' and trashed = false${parentClause}`,
      fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, thumbnailLink, iconLink)',
      orderBy: 'modifiedTime desc',
      pageSize,
      pageToken,
    });
    res.json({
      files: list.data.files ?? [],
      nextPageToken: list.data.nextPageToken ?? null,
    });
  } catch (err: any) {
    console.error('[drive/images] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Download a single image as a data URL — the V10 upload sheet then drops
// it straight into the existing /api/upload-stats payload alongside any
// images the user picked from the device.
app.get('/api/drive/image/:fileId', async (req, res) => {
  try {
    const drive = await getAuthedDrive(deriveRedirectUri(req));
    if (!drive) return res.status(401).json({ error: 'Not connected to Drive' });
    const meta = await drive.files.get({
      fileId: req.params.fileId,
      fields: 'id, name, mimeType, size',
    });
    const stream = await drive.files.get(
      { fileId: req.params.fileId, alt: 'media' },
      { responseType: 'arraybuffer' },
    );
    const buf = Buffer.from(stream.data as ArrayBuffer);
    const mime = meta.data.mimeType ?? 'image/jpeg';
    res.json({
      id: meta.data.id,
      name: meta.data.name,
      mimeType: mime,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
    });
  } catch (err: any) {
    console.error('[drive/image] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/saves/:saveId/export', async (req, res) => {
  const saveId = Number(req.params.saveId);
  try {
    const save = await db.get('SELECT * FROM saves WHERE id = ?', saveId) as any;
    if (!save) return res.status(404).json({ error: 'Save not found' });
    const tenures = await db.all('SELECT * FROM tenures WHERE save_id = ?', saveId) as any[];
    const tenureIds = tenures.map((t: any) => t.id);
    const seasons = tenureIds.length
      ? await db.all(`SELECT * FROM seasons WHERE tenure_id IN (${tenureIds.map(() => '?').join(',')})`, ...tenureIds)
      : [];
    const seasonIds = (seasons as any[]).map((s: any) => s.id);
    let matches: any[] = [], matchPlayerStats: any[] = [], matchGoals: any[] = [],
        seasonComps: any[] = [], seasonTrophies: any[] = [], players: any[] = [];
    if (seasonIds.length) {
      const ph = seasonIds.map(() => '?').join(',');
      matches = await db.all(`SELECT * FROM matches WHERE season_id IN (${ph})`, ...seasonIds) as any[];
      const matchIds = matches.map((m: any) => m.id);
      if (matchIds.length) {
        const mph = matchIds.map(() => '?').join(',');
        matchPlayerStats = await db.all(`SELECT * FROM match_player_stats WHERE match_id IN (${mph})`, ...matchIds) as any[];
        matchGoals = await db.all(`SELECT * FROM match_goals WHERE match_id IN (${mph})`, ...matchIds) as any[];
        const playerIds = [...new Set(matchPlayerStats.map((s: any) => s.player_id))];
        if (playerIds.length) {
          players = await db.all(`SELECT * FROM players WHERE id IN (${playerIds.map(() => '?').join(',')})`, ...playerIds) as any[];
        }
      }
      seasonComps = await db.all(`SELECT * FROM season_competitions WHERE season_id IN (${ph})`, ...seasonIds) as any[];
      seasonTrophies = await db.all(`SELECT * FROM season_trophies WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    }
    let leagueTableSnapshots: any[] = [], leagueTableEntries: any[] = [];
    if (seasonIds.length) {
      const ph = seasonIds.map(() => '?').join(',');
      leagueTableSnapshots = await db.all(`SELECT * FROM league_table_snapshots WHERE season_id IN (${ph})`, ...seasonIds) as any[];
      if (leagueTableSnapshots.length) {
        const snapIds = leagueTableSnapshots.map((s: any) => s.id);
        leagueTableEntries = await db.all(`SELECT * FROM league_table_entries WHERE snapshot_id IN (${snapIds.map(() => '?').join(',')})`, ...snapIds) as any[];
      }
    }
    let teamPlacements: any[] = [];
    if (seasonIds.length) {
      const ph = seasonIds.map(() => '?').join(',');
      teamPlacements = await db.all(`SELECT * FROM team_historical_placements WHERE season_id IN (${ph})`, ...seasonIds) as any[];
    }
    const hofEntries = tenures.length > 0
      ? await db.all(
          `SELECT * FROM hall_of_fame WHERE team_name IN (${tenures.map(() => '?').join(',')})`,
          ...tenures.map((t: any) => t.team_name)
        ) as any[]
      : [];
    const data = {
      version: 1, type: 'save', exported_at: new Date().toISOString(),
      save: { name: save.name },
      tenures, seasons, players, matches, match_player_stats: matchPlayerStats,
      match_goals: matchGoals, season_competitions: seasonComps,
      season_trophies: seasonTrophies, hall_of_fame: hofEntries,
      league_table_snapshots: leagueTableSnapshots, league_table_entries: leagueTableEntries,
      team_historical_placements: teamPlacements,
    };
    const safeName = save.name.replace(/[^a-zA-Z0-9_\-. ]/g, '').replace(/\s+/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="fm_save_${safeName}_${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/saves/export-all', async (_req, res) => {
  try {
    const [saves, tenures, seasons, players, matches, matchPlayerStats, matchGoals,
           seasonComps, seasonTrophies, seasonLeagueQuals, teamSeasonQuals,
           teamPlacements, hof, playerTransfers, leagueSnapshots, leagueEntries,
           stadiums, knownClubs, preferences] = await Promise.all([
      db.all('SELECT * FROM saves'),
      db.all('SELECT * FROM tenures'),
      db.all('SELECT * FROM seasons'),
      db.all('SELECT * FROM players'),
      db.all('SELECT * FROM matches'),
      db.all('SELECT * FROM match_player_stats'),
      db.all('SELECT * FROM match_goals'),
      db.all('SELECT * FROM season_competitions'),
      db.all('SELECT * FROM season_trophies'),
      db.all('SELECT * FROM season_league_qualifications'),
      db.all('SELECT * FROM team_season_qualifications'),
      db.all('SELECT * FROM team_historical_placements'),
      db.all('SELECT * FROM hall_of_fame'),
      db.all('SELECT * FROM player_transfers'),
      db.all('SELECT * FROM league_table_snapshots'),
      db.all('SELECT * FROM league_table_entries'),
      db.all('SELECT * FROM stadiums'),
      db.all('SELECT * FROM known_clubs'),
      db.all('SELECT * FROM preferences'),
    ]);
    const data = {
      version: 1,
      type: 'full-backup',
      exported_at: new Date().toISOString(),
      saves,
      tenures,
      seasons,
      players,
      matches,
      match_player_stats: matchPlayerStats,
      match_goals: matchGoals,
      season_competitions: seasonComps,
      season_trophies: seasonTrophies,
      season_league_qualifications: seasonLeagueQuals,
      team_season_qualifications: teamSeasonQuals,
      team_historical_placements: teamPlacements,
      hall_of_fame: hof,
      player_transfers: playerTransfers,
      league_table_snapshots: leagueSnapshots,
      league_table_entries: leagueEntries,
      stadiums,
      known_clubs: knownClubs,
      preferences,
    };
    res.setHeader('Content-Disposition', `attachment; filename=fm_full_backup_${new Date().toISOString().slice(0, 10)}.json`);
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

async function importSingleSave(data: any): Promise<{ saveId: number | bigint; seasons: number; matches: number }> {
  let newSaveId: number | bigint = 0;
  const tenureIdMap: Record<number, number | bigint> = {};
  const seasonIdMap: Record<number, number | bigint> = {};
  const playerIdMap: Record<number, number | bigint> = {};
  const matchIdMap: Record<number, number | bigint> = {};

  await db.transaction(async (tx) => {
    const existing = await tx.get('SELECT id FROM saves WHERE name = ?', data.save.name) as any;
    const saveName = existing ? `${data.save.name} (imported)` : data.save.name;
    const saveRes = await tx.run('INSERT INTO saves (name) VALUES (?)', saveName);
    newSaveId = saveRes.lastInsertRowid;

    for (const t of (data.tenures || [])) {
      const tRes = await tx.run('INSERT INTO tenures (save_id, team_name, team_color, team_color_2, started_at) VALUES (?, ?, ?, ?, ?)',
        newSaveId, t.team_name, t.team_color || null, t.team_color_2 || null, t.started_at || new Date().toISOString());
      tenureIdMap[t.id] = tRes.lastInsertRowid;
    }
    const lastNewTenureId = Object.values(tenureIdMap).at(-1);
    if (lastNewTenureId) await tx.run('UPDATE saves SET current_tenure_id = ? WHERE id = ?', lastNewTenureId, newSaveId);

    const allExistingPlayers = await tx.all('SELECT id, name FROM players') as any[];
    const existingPlayerMap = new Map(allExistingPlayers.map((p: any) => [p.name, p.id]));
    const newPlayers = (data.players || []).filter((p: any) => !existingPlayerMap.has(p.name));
    for (const p of (data.players || [])) {
      if (existingPlayerMap.has(p.name)) {
        playerIdMap[p.id] = existingPlayerMap.get(p.name)!;
      }
    }
    for (const p of newPlayers) {
      const pRes = await tx.run('INSERT INTO players (name, position, retired) VALUES (?, ?, ?)',
        p.name, p.position || null, p.retired || 0);
      playerIdMap[p.id] = pRes.lastInsertRowid;
      existingPlayerMap.set(p.name, pRes.lastInsertRowid);
    }

    for (const s of (data.seasons || [])) {
      const newTenureId = s.tenure_id != null ? tenureIdMap[s.tenure_id] ?? null : null;
      const sRes = await tx.run(
        'INSERT INTO seasons (name, team_name, team_color, team_color_2, tenure_id, created_at, is_ended, league_position, league_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        s.name, s.team_name || null, s.team_color || null, s.team_color_2 || null, newTenureId ?? null, s.created_at || new Date().toISOString(), s.is_ended ?? 0, s.league_position ?? null, s.league_name || null);
      seasonIdMap[s.id] = sRes.lastInsertRowid;
    }

    for (const m of (data.matches || [])) {
      const newSeasonId = seasonIdMap[m.season_id];
      if (!newSeasonId) continue;
      const mRes = await tx.run(`INSERT INTO matches (season_id, created_at, opponent, competition,
        goals_for, goals_against, possession, xg, oppda, shot_conversion, match_date,
        shots_on_target, total_shots, penalties_won, penalties_scored, corners, fouls,
        crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork,
        final_third_passes, offsides, own_goals, venue, opponent_manager, opponent_formation,
        has_advanced_stats, stadium)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        newSeasonId, m.created_at, m.opponent, m.competition,
        m.goals_for??0, m.goals_against??0, m.possession??0, m.xg??0, m.oppda??0, m.shot_conversion??0, m.match_date??null,
        m.shots_on_target??0, m.total_shots??0, m.penalties_won??0, m.penalties_scored??0, m.corners??0, m.fouls??0,
        m.crosses_completed??0, m.crosses_total??0, m.clear_cut_chances??0, m.pass_accuracy??0, m.woodwork??0,
        m.final_third_passes??0, m.offsides??0, m.own_goals??0, m.venue??'home', m.opponent_manager??null, m.opponent_formation??null,
        m.has_advanced_stats ?? 1, m.stadium??null);
      matchIdMap[m.id] = mRes.lastInsertRowid;
    }

    const BATCH = 50;
    const batchInsert = async (rows: any[][], sql: string, colCount: number, suffix?: string) => {
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const ph = batch.map((_, bi) => `(${Array.from({ length: colCount }, (_, ci) => '?').join(',')})`).join(',');
        await tx.run(`${sql} VALUES ${ph}${suffix ? ' ' + suffix : ''}`, ...batch.flat());
      }
    };

    const mpsRows = (data.match_player_stats || [])
      .map((mps: any) => {
        const nMatchId = matchIdMap[mps.match_id]; const nPlayerId = playerIdMap[mps.player_id];
        if (!nMatchId || !nPlayerId) return null;
        return [nMatchId, nPlayerId, mps.goals||0, mps.assists||0, mps.rating||0, mps.yellow_cards||0, mps.red_cards||0, mps.position||null];
      }).filter(Boolean) as any[][];
    await batchInsert(mpsRows, 'INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards, position)', 8);

    const mgRows = (data.match_goals || [])
      .map((g: any) => {
        const nMatchId = matchIdMap[g.match_id];
        if (!nMatchId) return null;
        return [nMatchId, g.player_id ? (playerIdMap[g.player_id] ?? null) : null,
          g.minute||null, g.is_own_goal||0, g.is_penalty||0, g.og_player_name||null,
          g.assist_player_id ? (playerIdMap[g.assist_player_id] ?? null) : null];
      }).filter(Boolean) as any[][];
    await batchInsert(mgRows, 'INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id)', 7);

    const scRows = (data.season_competitions || [])
      .map((c: any) => { const nId = seasonIdMap[c.season_id]; return nId ? [nId, c.competition] : null; })
      .filter(Boolean) as any[][];
    await batchInsert(scRows,
      db.isPg ? 'INSERT INTO season_competitions (season_id, competition)' : 'INSERT OR IGNORE INTO season_competitions (season_id, competition)',
      2, db.isPg ? 'ON CONFLICT DO NOTHING' : undefined);

    const stRows = (data.season_trophies || [])
      .map((t: any) => { const nId = seasonIdMap[t.season_id]; return nId ? [nId, t.competition, t.result, t.details||null, t.season_label||null] : null; })
      .filter(Boolean) as any[][];
    await batchInsert(stRows, 'INSERT INTO season_trophies (season_id, competition, result, details, season_label)', 5);

    for (const h of (data.hall_of_fame || [])) {
      const exists = await tx.get('SELECT id FROM hall_of_fame WHERE team_name = ? AND category = ? AND COALESCE(player_name,\'\') = COALESCE(?,\'\')',
        h.team_name, h.category, h.player_name || null) as any;
      if (!exists) {
        await tx.run('INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?,?,?,?,?,?,?,?,?)',
          h.team_name, h.category, h.player_name||null, h.value, h.numeric_value||0, h.detail||null, h.shirt_number??null, h.is_from_fm||0, h.sort_order||0);
      }
    }

    const snapshotIdMap: Record<number, number | bigint> = {};
    for (const snap of (data.league_table_snapshots || [])) {
      const nSeasonId = seasonIdMap[snap.season_id];
      if (!nSeasonId) continue;
      const sRes = await tx.run('INSERT INTO league_table_snapshots (season_id, matches_played_at_upload, label, uploaded_at, competition) VALUES (?,?,?,?,?)',
        nSeasonId, snap.matches_played_at_upload || 0, snap.label || null, snap.uploaded_at || new Date().toISOString(), snap.competition || null);
      snapshotIdMap[snap.id] = sRes.lastInsertRowid;
    }

    const lteRows = (data.league_table_entries || [])
      .map((entry: any) => {
        const nSnapId = snapshotIdMap[entry.snapshot_id];
        if (!nSnapId) return null;
        return [nSnapId, entry.position, entry.team_name, entry.matches_played||0, entry.wins||0, entry.draws||0, entry.losses||0,
          entry.goals_for||0, entry.goals_against||0, entry.goal_difference||0, entry.points||0, entry.info_marker||null, entry.points_deduction||0, entry.deduction_reason||null];
      }).filter(Boolean) as any[][];
    await batchInsert(lteRows, 'INSERT INTO league_table_entries (snapshot_id, position, team_name, matches_played, wins, draws, losses, goals_for, goals_against, goal_difference, points, info_marker, points_deduction, deduction_reason)', 14);

    const thpRows = (data.team_historical_placements || [])
      .map((p: any) => { const nId = seasonIdMap[p.season_id]; return nId ? [nId, p.team_name, p.division||null, p.position||null, p.notes||null] : null; })
      .filter(Boolean) as any[][];
    await batchInsert(thpRows, 'INSERT INTO team_historical_placements (season_id, team_name, division, position, notes)', 5);
  });

  return { saveId: newSaveId, seasons: Object.keys(seasonIdMap).length, matches: Object.keys(matchIdMap).length };
}

app.post('/api/saves/import', async (req, res) => {
  let data = req.body;
  if (data && data.type === 'full-backup' && Array.isArray(data.saves)) {
    try {
      const allTenures = data.tenures || [];
      const allSeasons = data.seasons || [];
      const allMatches = data.matches || [];
      const allMps = data.match_player_stats || [];
      const allMg = data.match_goals || [];
      const allSc = data.season_competitions || [];
      const allSt = data.season_trophies || [];
      const allHof = data.hall_of_fame || [];
      const allSnapshots = data.league_table_snapshots || [];
      const allEntries = data.league_table_entries || [];
      const allPlacements = data.team_historical_placements || [];
      const allPlayers = data.players || [];
      let totalSeasons = 0, totalMatches = 0, lastSaveId: number | bigint = 0;
      for (const save of data.saves) {
        const tenures = allTenures.filter((t: any) => t.save_id === save.id);
        const tenureIds = new Set(tenures.map((t: any) => t.id));
        const seasons = allSeasons.filter((s: any) => tenureIds.has(s.tenure_id));
        const seasonIds = new Set(seasons.map((s: any) => s.id));
        const matches = allMatches.filter((m: any) => seasonIds.has(m.season_id));
        const matchIds = new Set(matches.map((m: any) => m.id));
        const mps = allMps.filter((r: any) => matchIds.has(r.match_id));
        const mg = allMg.filter((r: any) => matchIds.has(r.match_id));
        const sc = allSc.filter((r: any) => seasonIds.has(r.season_id));
        const st = allSt.filter((r: any) => seasonIds.has(r.season_id));
        const snapshots = allSnapshots.filter((r: any) => seasonIds.has(r.season_id));
        const snapshotIds = new Set(snapshots.map((s: any) => s.id));
        const entries = allEntries.filter((r: any) => snapshotIds.has(r.snapshot_id));
        const placements = allPlacements.filter((r: any) => seasonIds.has(r.season_id));
        const teamNames = new Set(tenures.map((t: any) => t.team_name));
        const hof = allHof.filter((r: any) => teamNames.has(r.team_name));
        const playerIds = new Set(mps.map((r: any) => r.player_id));
        const players = allPlayers.filter((p: any) => playerIds.has(p.id));
        const perSave = {
          type: 'save' as const, save: { name: save.name },
          tenures, seasons, players, matches,
          match_player_stats: mps, match_goals: mg,
          season_competitions: sc, season_trophies: st,
          hall_of_fame: hof, league_table_snapshots: snapshots,
          league_table_entries: entries, team_historical_placements: placements,
        };
        const inner = await importSingleSave(perSave);
        totalSeasons += inner.seasons; totalMatches += inner.matches; lastSaveId = inner.saveId;
      }
      return res.json({ success: true, saveId: lastSaveId, saves: data.saves.length, seasons: totalSeasons, matches: totalMatches });
    } catch (err: any) {
      console.error('[saves] full-backup import error:', err.message);
      return res.status(500).json({ error: err.message });
    }
  }
  if (!data || data.type !== 'save' || !data.save || !Array.isArray(data.tenures)) {
    return res.status(400).json({ error: 'Invalid save backup file' });
  }
  try {
    const result = await importSingleSave(data);
    res.json({ success: true, saveId: result.saveId, seasons: result.seasons, matches: result.matches });
  } catch (err: any) {
    console.error('[saves] import error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/* ──────────────────────────────────────────────────────────────────────────
   computeSaveLanding — the "broadcast" summary for a save's latest season,
   powering the Save Landing splash and the Saves Home cinematic cards:
   league position + points, recent form (last 5 W/D/L), the LAST result, season
   goals / win-rate, the top scorer, and season progress (played / total).
   Everything degrades gracefully: a save with no league table just omits the
   position/total, a brand-new save returns nulls.
   ────────────────────────────────────────────────────────────────────── */
async function computeSaveLanding(saveId: number): Promise<any> {
  // The "current" season = the one in this save with the most recent match.
  const season = await db.get(`
    SELECT se.id, se.name, se.league_name, se.league_position, t.team_name
    FROM tenures t JOIN seasons se ON se.tenure_id = t.id
    WHERE t.save_id = ?
    ORDER BY COALESCE((SELECT MAX(m.match_date) FROM matches m WHERE m.season_id = se.id), '0') DESC, se.id DESC
    LIMIT 1
  `, saveId) as any;
  if (!season) return null;

  const teamName: string = season.team_name || '';
  const matches = await db.all(
    `SELECT opponent, competition, goals_for, goals_against, venue, match_date, stadium
     FROM matches WHERE season_id = ?
     ORDER BY COALESCE(match_date, '0') ASC, id ASC`,
    season.id,
  ) as any[];
  // Season may not have league_name set yet (new save). Detect from the
  // match set using the registry — same heuristic the client uses. We
  // only pick a known league here; if no league match has been uploaded
  // yet we leave leagueName null so the card shows the empty state rather
  // than inventing a league out of CL qualifier / cup results.
  let leagueName: string | null = season.league_name || null;
  if (!leagueName) {
    const leagueCounts = new Map<string, number>();
    for (const m of matches) {
      if (LEAGUE_COMPETITIONS.has(m.competition)) {
        leagueCounts.set(m.competition, (leagueCounts.get(m.competition) ?? 0) + 1);
      }
    }
    let best: string | null = null;
    let max = 0;
    for (const [c, n] of leagueCounts) { if (n > max) { max = n; best = c; } }
    leagueName = best;
  }

  const wdl = (m: any) => (m.goals_for > m.goals_against ? 'W' : m.goals_for === m.goals_against ? 'D' : 'L');
  // The card headlines league shape: Position / Points / Form / played.
  // If the season has a league assigned but zero matches in it yet, every
  // one of those must read empty — not fall back to the all-comps roll-up,
  // which would turn 3 CL qualifier wins into "9 pts, Form WWW, 3 played"
  // and read as if league play had started.
  const leagueMatches = leagueName ? matches.filter((m) => m.competition === leagueName) : matches;
  const played = leagueMatches.length;
  const wins = matches.filter((m) => m.goals_for > m.goals_against).length;
  const goalsFor = matches.reduce((s, m) => s + (m.goals_for || 0), 0);
  const winRate = matches.length > 0 ? Math.round((wins / matches.length) * 1000) / 10 : 0;
  // Form is the user's last 5 results across every competition —
  // qualifier wins and cup results are still real wins, and the user
  // wants that readout even before the league fixtures kick off.
  // League-only form belongs in the standings table (the user-row pips),
  // not in the broadcast card's "how are we doing lately" strip.
  const form = matches.slice(-5).map(wdl);
  const lastM = matches.length > 0 ? matches[matches.length - 1] : null;
  const lastResult = lastM
    ? {
        opponent: lastM.opponent,
        goals_for: lastM.goals_for,
        goals_against: lastM.goals_against,
        result: wdl(lastM),
        venue: lastM.venue || 'home',
        stadium: lastM.stadium || null,
        competition: lastM.competition || null,
        match_date: lastM.match_date || null,
      }
    : null;

  // League position / points / progress — these come EXCLUSIVELY from an
  // uploaded league table snapshot. The card used to fall back to the
  // manual season.league_position and to a match-derived point total, but
  // both of those invented numbers for a season that had never actually
  // seen a standings upload — a single league win read as "3 pts" with no
  // table in sight. Leaving position and points as null here is what makes
  // the card render "—" so the user can tell nothing has been uploaded yet.
  let position: number | null = null;
  let points: number | null = null;
  let total: number | null = null;
  try {
    // Save-landing standings only come from the MAIN league table — European
    // tables (CL/EL/ECL) live in the same table keyed on `competition` and
    // must not be surfaced here as the user's league position.
    const snap = await db.get(
      `SELECT id FROM league_table_snapshots WHERE season_id = ? AND competition IS NULL ORDER BY matches_played_at_upload DESC, uploaded_at DESC, id DESC LIMIT 1`,
      season.id,
    ) as any;
    if (snap) {
      const entry = await db.get(
        `SELECT position, points, matches_played FROM league_table_entries WHERE snapshot_id = ? AND team_name = ? LIMIT 1`,
        snap.id, teamName,
      ) as any;
      const teamsRow = await db.get(`SELECT COUNT(*) as n FROM league_table_entries WHERE snapshot_id = ?`, snap.id) as any;
      const teams = teamsRow ? Number(teamsRow.n) : 0;
      if (entry) {
        position = entry.position != null ? Number(entry.position) : null;
        points = entry.points != null ? Number(entry.points) : null;
      }
      if (teams > 1) total = (teams - 1) * 2;
    }
  } catch (_) { /* no snapshot — position/points stay null so the card reads "—" */ }

  // Top scorer of the season + shirt number.
  let topScorer: any = null;
  try {
    const ts = await db.get(`
      SELECT p.name, p.shirt_number, CAST(SUM(mps.goals) AS INTEGER) as goals
      FROM match_player_stats mps
      JOIN players p ON p.id = mps.player_id
      JOIN matches m ON m.id = mps.match_id
      WHERE m.season_id = ?
      GROUP BY p.id, p.name, p.shirt_number
      HAVING SUM(mps.goals) > 0
      ORDER BY goals DESC LIMIT 1
    `, season.id) as any;
    if (ts) topScorer = { name: ts.name, goals: Number(ts.goals) || 0, shirt: ts.shirt_number != null ? Number(ts.shirt_number) : null };
  } catch (_) { /* ignore */ }

  return {
    season_name: season.name,
    league_name: leagueName,
    position,
    points,
    goals_for: goalsFor,
    win_rate: winRate,
    played,
    total,
    form,
    last_result: lastResult,
    top_scorer: topScorer,
  };
}

// Per-save broadcast summaries for the Saves Home cinematic cards.
app.get('/api/saves/summaries', async (_req, res) => {
  try {
    const saves = await db.all(`SELECT id FROM saves WHERE COALESCE(is_archived, 0) = 0`) as any[];
    const out: Record<string, any> = {};
    for (const s of saves) {
      try {
        out[String(s.id)] = await computeSaveLanding(Number(s.id));
      } catch (e: any) {
        console.warn('[saves] summary failed for', s.id, e.message);
        out[String(s.id)] = null;
      }
    }
    res.json(out);
  } catch (err: any) {
    console.error('[saves] summaries error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// GET /api/career/universe
//
// The Career Universe screen — one payload summarising EVERY save at once.
// Almost nothing here is a new kind of aggregation: `players`, `stadiums` and
// `matches` are global tables reached through `tenures`, so most of these are
// the per-save queries with the `save_id` filter dropped and a GROUP BY moved
// one level out.
//
// Two decisions worth knowing about:
//   · Archived saves are INCLUDED. The screen is a career record, and hiding
//     a finished save would silently change every all-time total. Each save
//     row carries `is_archived` so the UI can mark it instead.
//   · Player rows are MERGED across saves. `players` is global and keyed by a
//     unique name, so a player who turned out for two of your clubs is
//     already one row — the leaderboard just stops filtering by save. The
//     per-save split rides along on each row so the UI can break it back out.
// ──────────────────────────────────────────────────────────────────────────
app.get('/api/career/universe', async (_req, res) => {
  try {
    // ── 1 · Per-save aggregates ─────────────────────────────────────────
    // `t` is the save's CURRENT tenure (one row — used for the club identity);
    // `ta` fans out over every tenure so the match counts cover the whole save
    // including clubs the user has since left.
    const saveRows = await db.all(`
      SELECT
        s.id, s.name, s.created_at,
        COALESCE(s.is_archived, 0) as is_archived,
        t.team_name, t.team_color, t.team_color_2,
        (
          SELECT se3.league_name FROM seasons se3
          JOIN tenures tt3 ON se3.tenure_id = tt3.id
          WHERE tt3.save_id = s.id AND se3.league_name IS NOT NULL
          ORDER BY se3.created_at DESC, se3.id DESC
          LIMIT 1
        ) as league_name,
        CAST(COUNT(DISTINCT se.id) AS INTEGER) as seasons,
        CAST(COUNT(m.id) AS INTEGER) as matches,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as wins,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as draws,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as losses,
        CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
        CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against,
        CAST(COALESCE(SUM(CASE WHEN m.goals_against = 0 THEN 1 ELSE 0 END), 0) AS INTEGER) as clean_sheets
      FROM saves s
      LEFT JOIN tenures t ON t.id = s.current_tenure_id
      LEFT JOIN tenures ta ON ta.save_id = s.id
      LEFT JOIN seasons se ON se.tenure_id = ta.id
      LEFT JOIN matches m ON m.season_id = se.id
      GROUP BY s.id, s.name, s.created_at, s.is_archived, t.team_name, t.team_color, t.team_color_2
      ORDER BY COUNT(m.id) DESC, s.created_at DESC
    `) as any[];

    const saves = saveRows.map((r: any) => {
      const matches = Number(r.matches) || 0;
      const wins = Number(r.wins) || 0;
      return {
        id: Number(r.id),
        name: r.name,
        team_name: r.team_name ?? null,
        team_color: r.team_color ?? null,
        team_color_2: r.team_color_2 ?? null,
        league_name: r.league_name ?? null,
        is_archived: Number(r.is_archived) === 1 ? 1 : 0,
        seasons: Number(r.seasons) || 0,
        matches,
        wins,
        draws: Number(r.draws) || 0,
        losses: Number(r.losses) || 0,
        goals_for: Number(r.goals_for) || 0,
        goals_against: Number(r.goals_against) || 0,
        clean_sheets: Number(r.clean_sheets) || 0,
        win_rate: matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : 0,
      };
    });

    const sum = (pick: (s: typeof saves[number]) => number) => saves.reduce((a, s) => a + pick(s), 0);
    const totalMatches = sum((s) => s.matches);
    const totalWins = sum((s) => s.wins);
    const totalDraws = sum((s) => s.draws);

    // The screen adopts the accent of the save with the most matches — the
    // rows are already ordered by match count, so it's the first one with
    // any matches at all.
    const accentSave = saves.find((s) => s.matches > 0) ?? saves[0] ?? null;

    // ── 2 · Trophies, grouped by competition ────────────────────────────
    let trophyRows: any[] = [];
    try {
      trophyRows = await db.all(`
        SELECT st.competition, se.name as season_name, t.save_id
        FROM season_trophies st
        JOIN seasons se ON se.id = st.season_id
        JOIN tenures t ON t.id = se.tenure_id
        WHERE (st.result = 'winner' OR st.result = 'position-1')
        ORDER BY se.created_at ASC, se.id ASC
      `) as any[];
    } catch (e: any) {
      console.warn('[universe] trophies failed:', e.message);
    }
    const trophyMap = new Map<string, { competition: string; count: number; seasons: string[]; save_ids: number[] }>();
    for (const r of trophyRows) {
      const key = r.competition || '—';
      const row = trophyMap.get(key) ?? { competition: key, count: 0, seasons: [], save_ids: [] };
      row.count += 1;
      if (r.season_name) row.seasons.push(String(r.season_name));
      const sid = Number(r.save_id);
      if (Number.isFinite(sid) && !row.save_ids.includes(sid)) row.save_ids.push(sid);
      trophyMap.set(key, row);
    }
    const trophies = Array.from(trophyMap.values()).sort(
      (a, b) => b.count - a.count || a.competition.localeCompare(b.competition),
    );
    const totalTrophies = trophyRows.length;

    // ── 3 · Players, grouped per (player, save) then merged ─────────────
    // The GROUP BY keeps the save dimension so the UI can show "49 at
    // Newcastle, 17 at Lens" behind a merged total. `rated_apps` is carried
    // so the merged rating is weighted by appearances rather than being an
    // average of averages.
    const playerRows = await db.all(`
      SELECT p.id, p.name, t.save_id,
        CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps,
        CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals,
        CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) as assists,
        AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as rating,
        CAST(COALESCE(SUM(CASE WHEN mps.rating > 0 THEN 1 ELSE 0 END), 0) AS INTEGER) as rated_apps
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON m.id = mps.match_id
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      GROUP BY p.id, p.name, t.save_id
    `) as any[];

    const merged = mergePlayers(playerRows);
    const RATING_MIN_APPS = ratingMinApps(merged);
    const players = {
      total: merged.length,
      multi_save: merged.filter((p) => p.save_ids.length > 1).length,
      with_goals: merged.filter((p) => p.goals > 0).length,
      scorers: merged
        .filter((p) => p.goals > 0)
        .sort((a, b) => b.goals - a.goals || b.apps - a.apps || a.name.localeCompare(b.name))
        .slice(0, 10),
      appearances: merged
        .slice()
        .sort((a, b) => b.apps - a.apps || b.goals - a.goals || a.name.localeCompare(b.name))
        .slice(0, 10),
      assists: merged
        .filter((p) => p.assists > 0)
        .sort((a, b) => b.assists - a.assists || b.apps - a.apps || a.name.localeCompare(b.name))
        .slice(0, 10),
      ratings: merged
        .filter((p) => p.rating != null && p.apps >= RATING_MIN_APPS)
        .sort((a, b) => (b.rating as number) - (a.rating as number) || b.apps - a.apps)
        .slice(0, 10),
      rating_min_apps: RATING_MIN_APPS,
    };

    // ── 4 · Grounds ─────────────────────────────────────────────────────
    const groundRows = await db.all(`
      SELECT m.stadium as stadium,
        CAST(COUNT(*) AS INTEGER) as matches,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as wins,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as draws,
        CAST(COALESCE(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) as losses,
        CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
        CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against
      FROM matches m
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      WHERE m.stadium IS NOT NULL AND m.stadium != ''
      GROUP BY m.stadium
      ORDER BY COUNT(*) DESC, m.stadium ASC
    `) as any[];
    const groundList = groundRows.map((r: any) => {
      const matches = Number(r.matches) || 0;
      const wins = Number(r.wins) || 0;
      return {
        stadium: String(r.stadium),
        matches,
        wins,
        draws: Number(r.draws) || 0,
        losses: Number(r.losses) || 0,
        goals_for: Number(r.goals_for) || 0,
        goals_against: Number(r.goals_against) || 0,
        win_rate: matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : 0,
      };
    });
    const fortress = pickFortress(groundList);
    const graveyard = pickGraveyard(groundList);
    const neverLost = neverLostCount(groundList);
    const grounds = {
      total: groundList.length,
      top: groundList.slice(0, 6),
      fortress,
      graveyard,
      never_lost: neverLost,
      fortress_min: FORTRESS_MIN,
    };

    // ── 4b · Rivals, across every save ──────────────────────────────────
    // Rivalries are per-club (save_rivals.team_name), so the same enemy marked
    // in one Maccabi Haifa save counts every meeting in the other one too.
    // Three balances per rival, which is what makes a rivalry readable: the
    // record, the goals, and whether it turns on where it was played.
    let rivals: any[] = [];
    try {
      const rivalRows = await db.all(`
        SELECT m.opponent AS rival, m.venue AS venue,
               CAST(COUNT(*) AS INTEGER) AS played,
               CAST(COALESCE(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) AS wins,
               CAST(COALESCE(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) AS draws,
               CAST(COALESCE(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END), 0) AS INTEGER) AS losses,
               CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) AS goals_for,
               CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) AS goals_against,
               MIN(m.match_date) AS first_meeting,
               MAX(m.match_date) AS last_meeting
          FROM matches m
          JOIN seasons se ON se.id = m.season_id
          JOIN tenures t ON t.id = se.tenure_id
         WHERE m.opponent IN (
           SELECT DISTINCT club_name FROM save_rivals WHERE club_name IS NOT NULL AND club_name != ''
         )
         GROUP BY m.opponent, m.venue
      `) as any[];

      const blank = () => ({ played: 0, wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 });
      const byRival = new Map<string, any>();
      for (const r of rivalRows) {
        const name = String(r.rival);
        const cur = byRival.get(name) ?? {
          rival: name,
          ...blank(),
          home: blank(),
          away: blank(),
          neutral: blank(),
          first_meeting: null as string | null,
          last_meeting: null as string | null,
        };
        const v = r.venue === 'away' ? 'away' : r.venue === 'neutral' ? 'neutral' : 'home';
        for (const target of [cur, cur[v]]) {
          target.played += Number(r.played) || 0;
          target.wins += Number(r.wins) || 0;
          target.draws += Number(r.draws) || 0;
          target.losses += Number(r.losses) || 0;
          target.goals_for += Number(r.goals_for) || 0;
          target.goals_against += Number(r.goals_against) || 0;
        }
        cur.first_meeting = minDate(cur.first_meeting, r.first_meeting);
        cur.last_meeting = maxDate(cur.last_meeting, r.last_meeting);
        byRival.set(name, cur);
      }

      // Which saves flagged each one, so the UI can tag a rivalry that spans
      // more than one save the way a merged player row is tagged.
      const flagRows = await db.all(`
        SELECT r.club_name AS rival, r.team_name AS team_name, r.save_id AS save_id
          FROM save_rivals r
         WHERE r.club_name IS NOT NULL AND r.club_name != ''
      `) as any[];
      const clubsByRival = new Map<string, Set<string>>();
      for (const f of flagRows) {
        const name = String(f.rival);
        if (!clubsByRival.has(name)) clubsByRival.set(name, new Set());
        if (f.team_name) clubsByRival.get(name)!.add(String(f.team_name));
      }

      rivals = Array.from(byRival.values())
        .map((r: any) => ({
          ...r,
          goal_difference: r.goals_for - r.goals_against,
          win_rate: r.played > 0 ? Number(((r.wins / r.played) * 100).toFixed(1)) : 0,
          flagged_by: Array.from(clubsByRival.get(r.rival) ?? []).sort(),
        }))
        .sort((a: any, b: any) => b.played - a.played || a.rival.localeCompare(b.rival));

      // A rival marked but never played still belongs on the list — an empty
      // row says "you flagged them and never met", which is information.
      for (const [name, clubs] of clubsByRival) {
        if (byRival.has(name)) continue;
        rivals.push({
          rival: name,
          played: 0, wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0,
          home: blank(), away: blank(), neutral: blank(),
          first_meeting: null, last_meeting: null,
          goal_difference: 0, win_rate: 0,
          flagged_by: Array.from(clubs).sort(),
        });
      }
    } catch (e: any) {
      // save_rivals not migrated in yet — the rest of the payload is fine.
      console.warn('[universe] rivals failed:', e.message);
    }

    // ── 5 · Advanced averages + tracking coverage ───────────────────────
    let advanced: any = null;
    let coverage: any = null;
    try {
      const adv = await db.get(`
        SELECT
          AVG(CASE WHEN m.possession > 0 THEN m.possession ELSE NULL END) as avg_possession,
          AVG(CASE WHEN m.xg > 0 THEN m.xg ELSE NULL END) as avg_xg,
          AVG(CASE WHEN m.pass_accuracy > 0 THEN m.pass_accuracy ELSE NULL END) as avg_pass_accuracy,
          AVG(CASE WHEN m.total_shots > 0 THEN m.total_shots ELSE NULL END) as avg_shots,
          AVG(CASE WHEN m.shot_conversion > 0 THEN m.shot_conversion ELSE NULL END) as avg_shot_conversion,
          CAST(COALESCE(SUM(m.total_shots), 0) AS INTEGER) as total_shots,
          CAST(COALESCE(SUM(m.shots_on_target), 0) AS INTEGER) as total_shots_on_target,
          CAST(COUNT(m.id) AS INTEGER) as total,
          CAST(COALESCE(SUM(CASE WHEN m.possession > 0 OR m.xg > 0 OR m.total_shots > 0 THEN 1 ELSE 0 END), 0) AS INTEGER) as with_advanced,
          CAST(COALESCE(SUM(CASE WHEN m.stadium IS NOT NULL AND m.stadium != '' THEN 1 ELSE 0 END), 0) AS INTEGER) as with_stadium
        FROM matches m
        JOIN seasons se ON se.id = m.season_id
        JOIN tenures t ON t.id = se.tenure_id
      `) as any;
      if (adv) {
        const shotsOnTargetPct = Number(adv.total_shots) > 0
          ? (Number(adv.total_shots_on_target) / Number(adv.total_shots)) * 100
          : null;
        advanced = {
          avg_possession: adv.avg_possession != null ? Number(Number(adv.avg_possession).toFixed(1)) : null,
          avg_xg: adv.avg_xg != null ? Number(Number(adv.avg_xg).toFixed(2)) : null,
          avg_pass_accuracy: adv.avg_pass_accuracy != null ? Number(Number(adv.avg_pass_accuracy).toFixed(1)) : null,
          avg_shots: adv.avg_shots != null ? Number(Number(adv.avg_shots).toFixed(1)) : null,
          avg_shot_conversion: adv.avg_shot_conversion != null ? Number(Number(adv.avg_shot_conversion).toFixed(1)) : null,
          shots_on_target_pct: shotsOnTargetPct != null ? Number(shotsOnTargetPct.toFixed(1)) : null,
        };
        const withPlayerStats = await db.get(`
          SELECT CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as cnt
          FROM match_player_stats mps
          JOIN matches m ON m.id = mps.match_id
          JOIN seasons se ON se.id = m.season_id
          JOIN tenures t ON t.id = se.tenure_id
        `) as any;
        const total = Number(adv.total) || 0;
        const pct = (n: number) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);
        coverage = {
          matches: total,
          player_stats: pct(Number(withPlayerStats?.cnt) || 0),
          advanced: pct(Number(adv.with_advanced) || 0),
          stadium: pct(Number(adv.with_stadium) || 0),
          missing: total - Math.min(total, Number(adv.with_advanced) || 0),
        };
      }
    } catch (e: any) {
      // Legacy DBs predating the advanced columns — the rest of the payload
      // is still perfectly good, so degrade instead of failing the screen.
      console.warn('[universe] advanced failed:', e.message);
    }

    // ── 6 · One chronological scan → venue split, competitions, records,
    //        goal distribution and streaks ──────────────────────────────
    const matchRows = await db.all(`
      SELECT m.id, m.match_date, m.competition, m.opponent, m.venue,
        m.goals_for, m.goals_against, t.save_id, se.name as season_name
      FROM matches m
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      ORDER BY t.save_id ASC, COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
    `) as any[];

    const scan = scanMatches(matchRows as any);

    res.json({
      totals: {
        saves: saves.length,
        seasons: sum((s) => s.seasons),
        matches: totalMatches,
        wins: totalWins,
        draws: totalDraws,
        losses: sum((s) => s.losses),
        goals_for: sum((s) => s.goals_for),
        goals_against: sum((s) => s.goals_against),
        clean_sheets: sum((s) => s.clean_sheets),
        trophies: totalTrophies,
        players: players.total,
        grounds: grounds.total,
        points: totalWins * 3 + totalDraws,
        win_rate: totalMatches > 0 ? Number(((totalWins / totalMatches) * 100).toFixed(1)) : 0,
        ppm: totalMatches > 0 ? Number(((totalWins * 3 + totalDraws) / totalMatches).toFixed(2)) : 0,
      },
      accent: accentSave
        ? {
            save_id: accentSave.id,
            team_name: accentSave.team_name,
            team_color: accentSave.team_color,
            team_color_2: accentSave.team_color_2,
            matches: accentSave.matches,
          }
        : null,
      saves,
      balance: scan.venue,
      competitions: scan.competitions,
      players,
      grounds,
      rivals,
      records: {
        biggest_win: scan.biggest_win,
        heaviest_defeat: scan.heaviest_defeat,
        highest_scoring: scan.highest_scoring,
        distribution: scan.distribution,
        streaks: scan.streaks,
      },
      trophies,
      advanced,
      coverage,
    });
  } catch (err: any) {
    console.error('[universe] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/saves/:saveId/stats', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    const stats = await db.get(`
      SELECT
        CAST(COUNT(m.id) AS INTEGER) as total_matches,
        CAST(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as wins,
        CAST(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as draws,
        CAST(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as losses,
        CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
        CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against,
        CAST(SUM(CASE WHEN m.goals_against = 0 THEN 1 ELSE 0 END) AS INTEGER) as clean_sheets,
        CAST(COUNT(DISTINCT se.id) AS INTEGER) as season_count,
        CAST(COUNT(DISTINCT t.id) AS INTEGER) as club_count
      FROM tenures t
      LEFT JOIN seasons se ON se.tenure_id = t.id
      LEFT JOIN matches m ON m.season_id = se.id
      WHERE t.save_id = ?
    `, saveId) as any;

    // Career-wide advanced metrics — the 17 tiles V9 surfaces on its
    // all-time home screen. We average per-match values across matches
    // where the metric is present (the partial-data guards mirror the
    // per-season stats endpoint).
    let advanced: any = null;
    try {
      const adv = await db.get(`
        SELECT
          AVG(CASE WHEN m.possession > 0 THEN m.possession ELSE NULL END) as avg_possession,
          AVG(CASE WHEN m.xg > 0 THEN m.xg ELSE NULL END) as avg_xg,
          AVG(CASE WHEN m.oppda > 0 THEN m.oppda ELSE NULL END) as avg_oppda,
          AVG(CASE WHEN m.shot_conversion > 0 THEN m.shot_conversion ELSE NULL END) as avg_shot_conversion,
          AVG(CASE WHEN m.pass_accuracy > 0 THEN m.pass_accuracy ELSE NULL END) as avg_pass_accuracy,
          AVG(CASE WHEN m.total_shots > 0 THEN m.total_shots ELSE NULL END) as avg_shots,
          AVG(CASE WHEN m.shots_on_target > 0 THEN m.shots_on_target ELSE NULL END) as avg_shots_on_target,
          AVG(CASE WHEN m.corners > 0 THEN m.corners ELSE NULL END) as avg_corners,
          AVG(CASE WHEN m.clear_cut_chances > 0 THEN m.clear_cut_chances ELSE NULL END) as avg_ccc,
          AVG(CASE WHEN m.final_third_passes > 0 THEN m.final_third_passes ELSE NULL END) as avg_final_third,
          AVG(CASE WHEN m.fouls > 0 THEN m.fouls ELSE NULL END) as avg_fouls,
          AVG(CASE WHEN m.offsides > 0 THEN m.offsides ELSE NULL END) as avg_offsides,
          AVG(CASE WHEN m.woodwork > 0 THEN m.woodwork ELSE NULL END) as avg_woodwork,
          CAST(COALESCE(SUM(m.penalties_scored), 0) AS INTEGER) as penalties_scored,
          CAST(COALESCE(SUM(m.penalties_won), 0) AS INTEGER) as penalties_won,
          CAST(COALESCE(SUM(m.own_goals), 0) AS INTEGER) as own_goals,
          CAST(COALESCE(SUM(m.total_shots), 0) AS INTEGER) as total_shots,
          CAST(COALESCE(SUM(m.shots_on_target), 0) AS INTEGER) as total_shots_on_target,
          CAST(COALESCE(SUM(m.crosses_completed), 0) AS INTEGER) as total_crosses_completed,
          CAST(COALESCE(SUM(m.crosses_total), 0) AS INTEGER) as total_crosses_total
        FROM tenures t
        JOIN seasons se ON se.tenure_id = t.id
        JOIN matches m ON m.season_id = se.id
        WHERE t.save_id = ?
      `, saveId) as any;
      if (adv) {
        const crossesPct = adv.total_crosses_total > 0
          ? (adv.total_crosses_completed / adv.total_crosses_total) * 100
          : null;
        const shotsOnTargetPct = adv.total_shots > 0
          ? (adv.total_shots_on_target / adv.total_shots) * 100
          : null;
        advanced = {
          avg_possession: adv.avg_possession != null ? Number(Number(adv.avg_possession).toFixed(1)) : null,
          avg_xg: adv.avg_xg != null ? Number(Number(adv.avg_xg).toFixed(2)) : null,
          avg_oppda: adv.avg_oppda != null ? Number(Number(adv.avg_oppda).toFixed(2)) : null,
          avg_shot_conversion: adv.avg_shot_conversion != null ? Number(Number(adv.avg_shot_conversion).toFixed(1)) : null,
          avg_pass_accuracy: adv.avg_pass_accuracy != null ? Number(Number(adv.avg_pass_accuracy).toFixed(1)) : null,
          avg_shots: adv.avg_shots != null ? Number(Number(adv.avg_shots).toFixed(1)) : null,
          avg_shots_on_target: adv.avg_shots_on_target != null ? Number(Number(adv.avg_shots_on_target).toFixed(1)) : null,
          shots_on_target_pct: shotsOnTargetPct != null ? Number(shotsOnTargetPct.toFixed(1)) : null,
          crossing_accuracy: crossesPct != null ? Number(crossesPct.toFixed(1)) : null,
          avg_corners: adv.avg_corners != null ? Number(Number(adv.avg_corners).toFixed(1)) : null,
          avg_ccc: adv.avg_ccc != null ? Number(Number(adv.avg_ccc).toFixed(1)) : null,
          avg_final_third: adv.avg_final_third != null ? Number(Number(adv.avg_final_third).toFixed(1)) : null,
          avg_fouls: adv.avg_fouls != null ? Number(Number(adv.avg_fouls).toFixed(1)) : null,
          avg_offsides: adv.avg_offsides != null ? Number(Number(adv.avg_offsides).toFixed(1)) : null,
          avg_woodwork: adv.avg_woodwork != null ? Number(Number(adv.avg_woodwork).toFixed(1)) : null,
          penalties_scored: Number(adv.penalties_scored) || 0,
          penalties_won: Number(adv.penalties_won) || 0,
          own_goals: Number(adv.own_goals) || 0,
        };
      }
    } catch (_) { /* leave advanced as null on legacy DBs missing columns */ }
    // Trophies = season_trophies rows with result='winner' / 'position-1'.
    // Two paths so orphan seasons (tenure_id NULL but team_name matching this
    // save's club) still count, mirroring the /api/seasons handler:
    //   (a) seasons properly linked through tenures to this save
    //   (b) orphan seasons whose team_name matches this save's current club
    let trophies = 0;
    try {
      const t = await db.get(`
        SELECT CAST(COUNT(*) AS INTEGER) as cnt
        FROM season_trophies st
        JOIN seasons se ON se.id = st.season_id
        WHERE (st.result = 'winner' OR st.result = 'position-1')
          AND (
            se.tenure_id IN (SELECT id FROM tenures WHERE save_id = ?)
            OR (se.tenure_id IS NULL AND se.team_name = (
              SELECT t.team_name FROM saves s
              LEFT JOIN tenures t ON t.id = s.current_tenure_id
              WHERE s.id = ?
            ))
          )
      `, saveId, saveId) as any;
      trophies = Number(t?.cnt) || 0;
    } catch (_) { /* fall through */ }
    let landing: any = null;
    try { landing = await computeSaveLanding(saveId); } catch (_) { /* optional */ }
    res.json({ ...(stats || {}), trophies, advanced, landing });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Save-scoped player search — Career Summary surfaces this as the
// "search players across all seasons" input. Returns the players who
// have a match_player_stats row in any season of this save, ranked by
// total apps so the most familiar names float to the top.
app.get('/api/saves/:saveId/players/search', async (req, res) => {
  const saveId = Number(req.params.saveId);
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return res.json({ players: [] });
  try {
    const rows = await db.all(`
      SELECT p.id, p.name, p.position,
        CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps,
        CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON m.id = mps.match_id
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      WHERE t.save_id = ? AND LOWER(p.name) LIKE LOWER(?) ESCAPE '\'
      GROUP BY p.id, p.name, p.position
      ORDER BY apps DESC, goals DESC
      LIMIT 20
    `, saveId, `%${q.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`) as any[];
    res.json({
      players: rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        position: r.position ?? null,
        apps: Number(r.apps) || 0,
        goals: Number(r.goals) || 0,
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Per-season breakdown of every advanced stat — powers the "tap a row →
// per-season values" sheet on the Career Summary Advanced stats list.
app.get('/api/saves/:saveId/seasons-advanced', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    const rows = await db.all(`
      SELECT
        se.id, se.name, se.created_at,
        AVG(CASE WHEN m.possession > 0 THEN m.possession ELSE NULL END) as avg_possession,
        AVG(CASE WHEN m.xg > 0 THEN m.xg ELSE NULL END) as avg_xg,
        AVG(CASE WHEN m.oppda > 0 THEN m.oppda ELSE NULL END) as avg_oppda,
        AVG(CASE WHEN m.shot_conversion > 0 THEN m.shot_conversion ELSE NULL END) as avg_shot_conversion,
        AVG(CASE WHEN m.pass_accuracy > 0 THEN m.pass_accuracy ELSE NULL END) as avg_pass_accuracy,
        AVG(CASE WHEN m.total_shots > 0 THEN m.total_shots ELSE NULL END) as avg_shots,
        AVG(CASE WHEN m.shots_on_target > 0 THEN m.shots_on_target ELSE NULL END) as avg_shots_on_target,
        AVG(CASE WHEN m.corners > 0 THEN m.corners ELSE NULL END) as avg_corners,
        AVG(CASE WHEN m.clear_cut_chances > 0 THEN m.clear_cut_chances ELSE NULL END) as avg_ccc,
        AVG(CASE WHEN m.final_third_passes > 0 THEN m.final_third_passes ELSE NULL END) as avg_final_third,
        AVG(CASE WHEN m.fouls > 0 THEN m.fouls ELSE NULL END) as avg_fouls,
        AVG(CASE WHEN m.offsides > 0 THEN m.offsides ELSE NULL END) as avg_offsides,
        AVG(CASE WHEN m.woodwork > 0 THEN m.woodwork ELSE NULL END) as avg_woodwork,
        CAST(COALESCE(SUM(m.penalties_scored), 0) AS INTEGER) as penalties_scored,
        CAST(COALESCE(SUM(m.penalties_won), 0) AS INTEGER) as penalties_won,
        CAST(COALESCE(SUM(m.own_goals), 0) AS INTEGER) as own_goals,
        CAST(COALESCE(SUM(m.total_shots), 0) AS INTEGER) as total_shots,
        CAST(COALESCE(SUM(m.shots_on_target), 0) AS INTEGER) as total_shots_on_target,
        CAST(COALESCE(SUM(m.crosses_completed), 0) AS INTEGER) as total_crosses_completed,
        CAST(COALESCE(SUM(m.crosses_total), 0) AS INTEGER) as total_crosses_total,
        CAST(COUNT(m.id) AS INTEGER) as matches_played
      FROM seasons se
      JOIN tenures t ON t.id = se.tenure_id
      LEFT JOIN matches m ON m.season_id = se.id
      WHERE t.save_id = ?
      GROUP BY se.id, se.name, se.created_at
      ORDER BY se.created_at ASC
    `, saveId) as any[];

    const seasons = rows.map((r: any) => {
      const crossesPct = r.total_crosses_total > 0
        ? (r.total_crosses_completed / r.total_crosses_total) * 100
        : null;
      const shotsOnTargetPct = r.total_shots > 0
        ? (r.total_shots_on_target / r.total_shots) * 100
        : null;
      return {
        id: r.id,
        name: r.name,
        matches_played: Number(r.matches_played) || 0,
        avg_possession: r.avg_possession != null ? Number(Number(r.avg_possession).toFixed(1)) : null,
        avg_xg: r.avg_xg != null ? Number(Number(r.avg_xg).toFixed(2)) : null,
        avg_oppda: r.avg_oppda != null ? Number(Number(r.avg_oppda).toFixed(2)) : null,
        avg_shot_conversion: r.avg_shot_conversion != null ? Number(Number(r.avg_shot_conversion).toFixed(1)) : null,
        avg_pass_accuracy: r.avg_pass_accuracy != null ? Number(Number(r.avg_pass_accuracy).toFixed(1)) : null,
        avg_shots: r.avg_shots != null ? Number(Number(r.avg_shots).toFixed(1)) : null,
        avg_shots_on_target: r.avg_shots_on_target != null ? Number(Number(r.avg_shots_on_target).toFixed(1)) : null,
        shots_on_target_pct: shotsOnTargetPct != null ? Number(shotsOnTargetPct.toFixed(1)) : null,
        crossing_accuracy: crossesPct != null ? Number(crossesPct.toFixed(1)) : null,
        avg_corners: r.avg_corners != null ? Number(Number(r.avg_corners).toFixed(1)) : null,
        avg_ccc: r.avg_ccc != null ? Number(Number(r.avg_ccc).toFixed(1)) : null,
        avg_final_third: r.avg_final_third != null ? Number(Number(r.avg_final_third).toFixed(1)) : null,
        avg_fouls: r.avg_fouls != null ? Number(Number(r.avg_fouls).toFixed(1)) : null,
        avg_offsides: r.avg_offsides != null ? Number(Number(r.avg_offsides).toFixed(1)) : null,
        avg_woodwork: r.avg_woodwork != null ? Number(Number(r.avg_woodwork).toFixed(1)) : null,
        penalties_scored: Number(r.penalties_scored) || 0,
        penalties_won: Number(r.penalties_won) || 0,
        own_goals: Number(r.own_goals) || 0,
      };
    });

    res.json({ seasons });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// GET /api/saves/:saveId/career-records
// Aggregates the Career-Summary sections that go beyond the basic counters
// /stats already returns: per-competition breakdown, current + best
// streaks, and per-season League Points-per-Match. Future waves layer
// leaderboards, transfers, season-by-season, rivals, clutch, partnerships,
// and stadium records on top of the same handler.
// ──────────────────────────────────────────────────────────────────────────
app.get('/api/saves/:saveId/career-records', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    // Pull every match attached to this save, ordered chronologically. The
    // streak walker depends on this order; the rest of the aggregations
    // sort their own slices.
    const matches = await db.all(`
      SELECT m.id, m.season_id, m.match_date, m.competition,
        m.goals_for, m.goals_against, m.opponent, m.venue,
        se.name as season_name
      FROM tenures t
      JOIN seasons se ON se.tenure_id = t.id
      JOIN matches m ON m.season_id = se.id
      WHERE t.save_id = ?
      ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
    `, saveId) as any[];

    // ── By competition ──────────────────────────────────────────────
    const compMap = new Map<string, { played: number; wins: number; draws: number; losses: number; goals_for: number; goals_against: number }>();
    for (const m of matches) {
      const k = m.competition || '—';
      const row = compMap.get(k) ?? { played: 0, wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 };
      row.played += 1;
      if (m.goals_for > m.goals_against) row.wins += 1;
      else if (m.goals_for === m.goals_against) row.draws += 1;
      else row.losses += 1;
      row.goals_for += Number(m.goals_for) || 0;
      row.goals_against += Number(m.goals_against) || 0;
      compMap.set(k, row);
    }
    const byCompetition = Array.from(compMap.entries())
      .map(([competition, row]) => ({
        competition,
        ...row,
        points: row.wins * 3 + row.draws,
      }))
      .sort((a, b) => b.played - a.played);

    // ── Streaks ─────────────────────────────────────────────────────
    // Tail-aligned current streak: walk from the most recent match
    // backwards until the streak's invariant breaks. Best streak: walk
    // forwards through the full sequence tracking max-so-far.
    const orderedDesc = [...matches].reverse();
    // Compact projection — same shape every streak / per-season sheet uses
    // for its match rows. Dropped on the server so the client never has to
    // strip large opaque match objects.
    const projectMatch = (m: any) => ({
      id: m.id,
      season_id: m.season_id,
      season_name: m.season_name,
      match_date: m.match_date,
      competition: m.competition,
      opponent: m.opponent,
      venue: m.venue,
      goals_for: Number(m.goals_for) || 0,
      goals_against: Number(m.goals_against) || 0,
    });
    const currentWalkBack = (predicate: (m: any) => boolean): { count: number; matches: any[] } => {
      const out: any[] = [];
      for (const m of orderedDesc) {
        if (predicate(m)) out.push(projectMatch(m));
        else break;
      }
      // Display order: oldest → newest, mirrors the per-streak narrative.
      return { count: out.length, matches: out.reverse() };
    };
    const bestWalkForward = (predicate: (m: any) => boolean): { count: number; matches: any[] } => {
      let bestRun: any[] = [];
      let curr: any[] = [];
      for (const m of matches) {
        if (predicate(m)) {
          curr.push(projectMatch(m));
          if (curr.length > bestRun.length) bestRun = [...curr];
        } else {
          curr = [];
        }
      }
      return { count: bestRun.length, matches: bestRun };
    };

    // The "league" for the streak labels is the per-season most-played
    // competition; matched at filter time using the season_id → name lookup.
    const seasonLeagueMap = new Map<number, string>();
    {
      const perSeasonCompCounts = new Map<number, Map<string, number>>();
      for (const m of matches) {
        const inner = perSeasonCompCounts.get(m.season_id) ?? new Map<string, number>();
        inner.set(m.competition, (inner.get(m.competition) ?? 0) + 1);
        perSeasonCompCounts.set(m.season_id, inner);
      }
      for (const [sid, inner] of perSeasonCompCounts.entries()) {
        let best: string | null = null;
        let bestN = 0;
        // Prefer a recognised league competition (in LEAGUE_FORMATS) so cup /
        // European matches never get counted as "league" points; only fall
        // back to the most-played competition when no league is recognised.
        let bestLeague: string | null = null;
        let bestLeagueN = 0;
        for (const [c, n] of inner.entries()) {
          if (n > bestN) { bestN = n; best = c; }
          if ((LEAGUE_FORMATS as any)[c] && n > bestLeagueN) { bestLeagueN = n; bestLeague = c; }
        }
        const chosen = bestLeague ?? best;
        if (chosen) seasonLeagueMap.set(sid, chosen);
      }
    }
    const isLeague = (m: any): boolean => seasonLeagueMap.get(m.season_id) === m.competition;

    const win = (m: any) => m.goals_for > m.goals_against;
    const draw = (m: any) => m.goals_for === m.goals_against;
    const unbeaten = (m: any) => m.goals_for >= m.goals_against;
    const scoring = (m: any) => m.goals_for > 0;
    const cleanSheet = (m: any) => m.goals_against === 0;

    const leagueOnly = matches.filter(isLeague);
    const leagueOnlyDesc = [...leagueOnly].reverse();
    const currentLeagueWalkBack = (predicate: (m: any) => boolean): { count: number; matches: any[] } => {
      const out: any[] = [];
      for (const m of leagueOnlyDesc) {
        if (predicate(m)) out.push(projectMatch(m));
        else break;
      }
      return { count: out.length, matches: out.reverse() };
    };
    const bestLeagueWalkForward = (predicate: (m: any) => boolean): { count: number; matches: any[] } => {
      let bestRun: any[] = [];
      let curr: any[] = [];
      for (const m of leagueOnly) {
        if (predicate(m)) {
          curr.push(projectMatch(m));
          if (curr.length > bestRun.length) bestRun = [...curr];
        } else {
          curr = [];
        }
      }
      return { count: bestRun.length, matches: bestRun };
    };

    const streaks = {
      current: {
        win: currentWalkBack(win),
        league_win: currentLeagueWalkBack(win),
        unbeaten: currentWalkBack(unbeaten),
        scoring: currentWalkBack(scoring),
        clean_sheet: currentWalkBack(cleanSheet),
      },
      best: {
        win: bestWalkForward(win),
        league_win: bestLeagueWalkForward(win),
        unbeaten: bestWalkForward(unbeaten),
        scoring: bestWalkForward(scoring),
        clean_sheet: bestWalkForward(cleanSheet),
      },
    };
    // Convert {count, matches} to flat counts for the legacy clients while
    // keeping the matches alongside for the drill-down sheets.
    const streakSummary = {
      current: {
        win: streaks.current.win.count,
        league_win: streaks.current.league_win.count,
        unbeaten: streaks.current.unbeaten.count,
        scoring: streaks.current.scoring.count,
        clean_sheet: streaks.current.clean_sheet.count,
      },
      best: {
        win: streaks.best.win.count,
        league_win: streaks.best.league_win.count,
        unbeaten: streaks.best.unbeaten.count,
        scoring: streaks.best.scoring.count,
        clean_sheet: streaks.best.clean_sheet.count,
      },
      matches: {
        current_win: streaks.current.win.matches,
        current_league_win: streaks.current.league_win.matches,
        current_unbeaten: streaks.current.unbeaten.matches,
        current_scoring: streaks.current.scoring.matches,
        current_clean_sheet: streaks.current.clean_sheet.matches,
        best_win: streaks.best.win.matches,
        best_league_win: streaks.best.league_win.matches,
        best_unbeaten: streaks.best.unbeaten.matches,
        best_scoring: streaks.best.scoring.matches,
        best_clean_sheet: streaks.best.clean_sheet.matches,
      },
    };
    // suppress unused warning for `draw` — kept for future streak types
    void draw;

    // Best player scoring streak — consecutive matches with at least one
    // goal for a single player. Surfaces V9's "Best scoring streak" tile.
    let bestPlayerScoringStreak: { player_name: string; matches: number; goals: number } | null = null;
    try {
      const matchIds = matches.map((m: any) => m.id);
      if (matchIds.length > 0) {
        const ph = matchIds.map(() => '?').join(',');
        const mps = await db.all(`
          SELECT mps.match_id, mps.player_id, mps.goals, p.name
          FROM match_player_stats mps
          JOIN players p ON p.id = mps.player_id
          WHERE mps.match_id IN (${ph})
        `, ...matchIds) as any[];
        const playersByMatch = new Map<number, Map<number, { name: string; goals: number }>>();
        for (const r of mps) {
          const inner = playersByMatch.get(r.match_id) ?? new Map();
          inner.set(r.player_id, { name: r.name, goals: Number(r.goals) || 0 });
          playersByMatch.set(r.match_id, inner);
        }
        // For each player, walk the chronological match list and track the
        // longest run of matches with at least one goal.
        // If a player didn't appear in a match, the streak carries forward
        // (only reset when the player played but didn't score).
        type Run = { matches: number; goals: number };
        const playerRuns = new Map<number, { name: string; best: Run; curr: Run }>();
        for (const m of matches) {
          const players = playersByMatch.get(m.id);
          if (!players) continue;
          for (const [pid, info] of players.entries()) {
            const slot = playerRuns.get(pid) ?? {
              name: info.name,
              best: { matches: 0, goals: 0 },
              curr: { matches: 0, goals: 0 },
            };
            if (info.goals > 0) {
              slot.curr.matches += 1;
              slot.curr.goals += info.goals;
              if (slot.curr.matches > slot.best.matches) slot.best = { ...slot.curr };
            } else {
              slot.curr = { matches: 0, goals: 0 };
            }
            playerRuns.set(pid, slot);
          }
        }
        for (const [, slot] of playerRuns.entries()) {
          if (
            !bestPlayerScoringStreak ||
            slot.best.matches > bestPlayerScoringStreak.matches ||
            (slot.best.matches === bestPlayerScoringStreak.matches &&
              slot.best.goals > bestPlayerScoringStreak.goals)
          ) {
            bestPlayerScoringStreak = {
              player_name: slot.name,
              matches: slot.best.matches,
              goals: slot.best.goals,
            };
          }
        }
      }
    } catch (_) { /* best-effort */ }

    // ── League PPM per season ──────────────────────────────────────
    type PpmRow = {
      season_id: number;
      season_name: string;
      league_name: string | null;
      league_matches: number;
      league_points: number;
      league_ppm: number;
    };
    const ppmBySeason = new Map<number, PpmRow>();
    for (const m of matches) {
      const leagueName = seasonLeagueMap.get(m.season_id) ?? null;
      if (!leagueName) continue;
      if (m.competition !== leagueName) continue;
      const row = ppmBySeason.get(m.season_id) ?? {
        season_id: m.season_id,
        season_name: m.season_name,
        league_name: leagueName,
        league_matches: 0,
        league_points: 0,
        league_ppm: 0,
      };
      row.league_matches += 1;
      if (m.goals_for > m.goals_against) row.league_points += 3;
      else if (m.goals_for === m.goals_against) row.league_points += 1;
      ppmBySeason.set(m.season_id, row);
    }
    const seasonsPpm: PpmRow[] = [];
    for (const row of ppmBySeason.values()) {
      row.league_ppm = row.league_matches > 0 ? row.league_points / row.league_matches : 0;
      row.league_ppm = Number(row.league_ppm.toFixed(2));
      seasonsPpm.push(row);
    }
    // Chronological for the "Show all" view in CareerSummaryView.
    seasonsPpm.sort((a, b) => a.season_id - b.season_id);
    const totalLeaguePoints = seasonsPpm.reduce((acc, r) => acc + r.league_points, 0);
    const totalLeagueMatches = seasonsPpm.reduce((acc, r) => acc + r.league_matches, 0);
    const careerPpm = totalLeagueMatches > 0
      ? Number((totalLeaguePoints / totalLeagueMatches).toFixed(2))
      : 0;
    let bestPpm: PpmRow | null = null;
    let worstPpm: PpmRow | null = null;
    for (const r of seasonsPpm) {
      if (r.league_matches === 0) continue;
      if (!bestPpm || r.league_ppm > bestPpm.league_ppm) bestPpm = r;
      if (!worstPpm || r.league_ppm < worstPpm.league_ppm) worstPpm = r;
    }
    const leaguePpm = {
      career_ppm: careerPpm,
      best: bestPpm,
      worst: worstPpm,
      seasons: seasonsPpm,
    };

    // ── Per-season summary cards (Wave 4) ───────────────────────────
    type SeasonCardRow = {
      season_id: number;
      season_name: string;
      played: number;
      wins: number;
      draws: number;
      losses: number;
      goals_for: number;
      goals_against: number;
      clean_sheets: number;
      league_points: number;
      league_name: string | null;
      trophies: Array<{ competition: string; result: string }>;
      net_spend: number | null;
    };
    const seasonCardMap = new Map<number, SeasonCardRow>();
    for (const m of matches) {
      const row = seasonCardMap.get(m.season_id) ?? {
        season_id: m.season_id,
        season_name: m.season_name,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goals_for: 0,
        goals_against: 0,
        clean_sheets: 0,
        league_points: 0,
        league_name: seasonLeagueMap.get(m.season_id) ?? null,
        trophies: [] as Array<{ competition: string; result: string }>,
        net_spend: null,
      };
      row.played += 1;
      if (m.goals_for > m.goals_against) row.wins += 1;
      else if (m.goals_for === m.goals_against) row.draws += 1;
      else row.losses += 1;
      row.goals_for += Number(m.goals_for) || 0;
      row.goals_against += Number(m.goals_against) || 0;
      if (m.goals_against === 0) row.clean_sheets += 1;
      if (m.competition === row.league_name) {
        if (m.goals_for > m.goals_against) row.league_points += 3;
        else if (m.goals_for === m.goals_against) row.league_points += 1;
      }
      seasonCardMap.set(m.season_id, row);
    }
    // Attach trophies per season.
    try {
      const seasonIds = Array.from(seasonCardMap.keys());
      if (seasonIds.length > 0) {
        const ph = seasonIds.map(() => '?').join(',');
        const tRows = await db.all(
          `SELECT season_id, competition, result FROM season_trophies WHERE season_id IN (${ph})`,
          ...seasonIds,
        ) as any[];
        for (const t of tRows) {
          const slot = seasonCardMap.get(t.season_id);
          if (slot) slot.trophies.push({ competition: t.competition, result: t.result });
        }
      }
    } catch (_) { /* trophies are best-effort */ }
    // Attach net spend per season — players signed/sold during the season's
    // signed_season_id window. parseTransferFee handles the textual fees.
    try {
      const seasonIds = Array.from(seasonCardMap.keys());
      if (seasonIds.length > 0) {
        const ph = seasonIds.map(() => '?').join(',');
        // Collect player_transfers player_ids first so we can skip
        // players-table entries that are already covered, avoiding
        // double-counting the same signing fee.
        const ptPlayerIds = new Set<number>();
        try {
          const ptRows = await db.all(
            `SELECT player_id, season_id, fee, transfer_type FROM player_transfers WHERE season_id IN (${ph})`,
            ...seasonIds,
          ) as any[];
          for (const pt of ptRows) {
            ptPlayerIds.add(pt.player_id);
            const slot = seasonCardMap.get(pt.season_id);
            if (!slot) continue;
            const fee = parseTransferFee(pt.fee);
            if (fee == null) continue;
            if (isIncomingPaidTransfer(pt.transfer_type)) {
              slot.net_spend = (slot.net_spend ?? 0) - fee;
            } else {
              slot.net_spend = (slot.net_spend ?? 0) + fee;
            }
          }
        } catch (_) { /* legacy DBs */ }
        const playerRows = await db.all(
          `SELECT id, signed_season_id, transfer_fee, transfer_type FROM players WHERE signed_season_id IN (${ph})`,
          ...seasonIds,
        ) as any[];
        for (const p of playerRows) {
          if (ptPlayerIds.has(p.id)) continue;
          const slot = seasonCardMap.get(p.signed_season_id);
          if (!slot) continue;
          const fee = parseTransferFee(p.transfer_fee);
          if (fee == null) continue;
          if (isIncomingPaidTransfer(p.transfer_type)) {
            slot.net_spend = (slot.net_spend ?? 0) - fee;
          } else {
            slot.net_spend = (slot.net_spend ?? 0) + fee;
          }
        }
      }
    } catch (_) { /* net spend optional */ }
    const seasonsList = Array.from(seasonCardMap.values()).sort(
      (a, b) => b.season_id - a.season_id,
    );

    // ── Transfer ledger (Wave 4) ────────────────────────────────────
    // Returns both the career totals AND the per-player breakdown so
    // tapping a tile on the client can open a drill-down (Spent =
    // incoming-paid list, Received = outgoing-paid list, Net = both).
    type TxItem = {
      player_id: number | null;
      player_name: string;
      fee: number;
      fee_str: string | null;
      club: string | null;
      transfer_type: string | null;
      season_id: number | null;
      season_name: string | null;
      source: 'players' | 'player_transfers';
    };
    let transfers: {
      spent: number;
      received: number;
      net: number;
      incoming: TxItem[];
      outgoing: TxItem[];
    } | null = null;
    try {
      let spent = 0;
      let received = 0;
      const incoming: TxItem[] = [];
      const outgoing: TxItem[] = [];
      try {
        const players = await db.all(`
          SELECT p.id, p.name, p.transfer_fee, p.transfer_type, p.signed_from, p.signed_season_id,
            se.name as season_name
          FROM players p
          LEFT JOIN seasons se ON se.id = p.signed_season_id
          WHERE p.signed_season_id IN (
            SELECT se.id FROM seasons se
            JOIN tenures t ON t.id = se.tenure_id
            WHERE t.save_id = ?
          )
        `, saveId) as any[];
        for (const p of players) {
          const fee = parseTransferFee(p.transfer_fee);
          if (fee == null) continue;
          const item: TxItem = {
            player_id: p.id,
            player_name: p.name,
            fee,
            fee_str: p.transfer_fee ?? null,
            club: p.signed_from ?? null,
            transfer_type: p.transfer_type ?? null,
            season_id: p.signed_season_id ?? null,
            season_name: p.season_name ?? null,
            source: 'players',
          };
          if (isIncomingPaidTransfer(p.transfer_type)) {
            spent += fee;
            incoming.push(item);
          } else {
            received += fee;
            outgoing.push(item);
          }
        }
      } catch (_) { /* missing columns on legacy DBs */ }
      try {
        const ptPlayerIds = new Set<number>();
        const pt = await db.all(`
          SELECT pt.fee, pt.transfer_type, pt.club, pt.season_id, pt.season_label,
            p.id as player_id, p.name as player_name,
            se.name as season_name
          FROM player_transfers pt
          JOIN players p ON p.id = pt.player_id
          LEFT JOIN seasons se ON se.id = pt.season_id
          WHERE pt.save_id = ?
        `, saveId) as any[];
        for (const r of pt) {
          ptPlayerIds.add(r.player_id);
          const fee = parseTransferFee(r.fee);
          if (fee == null) continue;
          const item: TxItem = {
            player_id: r.player_id,
            player_name: r.player_name,
            fee,
            fee_str: r.fee ?? null,
            club: r.club ?? null,
            transfer_type: r.transfer_type ?? null,
            season_id: r.season_id ?? null,
            season_name: r.season_name ?? r.season_label ?? null,
            source: 'player_transfers',
          };
          if (isIncomingPaidTransfer(r.transfer_type)) {
            spent += fee;
            incoming.push(item);
          } else {
            received += fee;
            outgoing.push(item);
          }
        }
        // Remove players-table entries that are already covered by
        // player_transfers to avoid double-counting the same signing.
        const deduped = incoming.filter(i => i.source !== 'players' || !ptPlayerIds.has(i.player_id!));
        const dedupedOut = outgoing.filter(i => i.source !== 'players' || !ptPlayerIds.has(i.player_id!));
        const removedIn = incoming.filter(i => i.source === 'players' && ptPlayerIds.has(i.player_id!));
        const removedOut = outgoing.filter(i => i.source === 'players' && ptPlayerIds.has(i.player_id!));
        spent -= removedIn.reduce((s, i) => s + i.fee, 0);
        received -= removedOut.reduce((s, i) => s + i.fee, 0);
        incoming.length = 0; incoming.push(...deduped);
        outgoing.length = 0; outgoing.push(...dedupedOut);
      } catch (_) { /* legacy schema */ }
      // Sort biggest-deal-first so the drill-down opens with the most
      // expensive moves at the top.
      incoming.sort((a, b) => b.fee - a.fee);
      outgoing.sort((a, b) => b.fee - a.fee);
      transfers = { spent, received, net: received - spent, incoming, outgoing };
    } catch (_) { /* leave null */ }

    // ── Leaderboards (Wave 4) ───────────────────────────────────────
    let leaderboards: any = null;
    try {
      // Save-scoped player aggregates — total apps / goals / assists /
      // weighted rating across every season in this save.
      const rows = await db.all(`
        SELECT p.id, p.name,
          CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps,
          CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals,
          CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) as assists,
          AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating,
          CAST(SUM(CASE WHEN mps.rating > 0 THEN 1 ELSE 0 END) AS INTEGER) as rated
        FROM players p
        JOIN match_player_stats mps ON mps.player_id = p.id
        JOIN matches m ON m.id = mps.match_id
        JOIN seasons se ON se.id = m.season_id
        JOIN tenures t ON t.id = se.tenure_id
        WHERE t.save_id = ?
        GROUP BY p.id, p.name
      `, saveId) as any[];
      const players = rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        apps: Number(r.apps) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        avg_rating: r.avg_rating != null ? Number(Number(r.avg_rating).toFixed(2)) : null,
        rated: Number(r.rated) || 0,
      }));
      // Career rating board spans every season, so a tiny sample (a player
      // with a couple of cameo ratings) shouldn't top an all-time list.
      // Require a meaningful body of rated appearances; fall back to a lower
      // bar only if nobody clears it, so the board is never empty on short saves.
      const RATING_MIN_APPS = 30;
      const ratingQualified = players.filter((p: any) => p.rated >= RATING_MIN_APPS);
      const ratingEligible = ratingQualified.length > 0
        ? ratingQualified
        : players.filter((p: any) => p.rated >= 3);
      const slice = (arr: any[], key: string, minThreshold = 0) =>
        arr
          .filter((p: any) => (p[key] ?? 0) > minThreshold)
          .sort((a: any, b: any) => (b[key] ?? 0) - (a[key] ?? 0))
          .slice(0, 20);
      leaderboards = {
        total_players: players.length,
        goals: slice(players, 'goals'),
        assists: slice(players, 'assists'),
        apps: slice(players, 'apps'),
        rating: ratingEligible
          .sort((a: any, b: any) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0))
          .slice(0, 20),
      };
    } catch (_) { /* leave null */ }

    // ── Rivals (Wave 5) ─────────────────────────────────────────────
    type RivalRow = {
      opponent: string;
      played: number;
      wins: number;
      draws: number;
      losses: number;
      goals_for: number;
      goals_against: number;
      points: number;
      seasons: number;
      win_rate: number;
      current_win_streak: number;
    };
    const rivalMap = new Map<string, { row: RivalRow; seasonsSeen: Set<number> }>();
    // Per opponent, walk in chronological order and track the run of W's
    // ending at the most recent match.
    const matchesByOpponent = new Map<string, any[]>();
    for (const m of matches) {
      if (!m.opponent) continue;
      // Group by canonical name so OCR variants of the same club merge into one
      // rival (defensive — ingest + the startup pass already canonicalise stored
      // names, but this protects any row written before the canonicaliser ran).
      const key = canonOpp(m.opponent);
      if (!key) continue;
      const list = matchesByOpponent.get(key) ?? [];
      list.push(m);
      matchesByOpponent.set(key, list);
    }
    for (const [opponent, list] of matchesByOpponent.entries()) {
      const row: RivalRow = {
        opponent,
        played: 0, wins: 0, draws: 0, losses: 0,
        goals_for: 0, goals_against: 0,
        points: 0, seasons: 0, win_rate: 0, current_win_streak: 0,
      };
      const seasonsSeen = new Set<number>();
      for (const m of list) {
        row.played += 1;
        if (m.goals_for > m.goals_against) { row.wins += 1; row.points += 3; }
        else if (m.goals_for === m.goals_against) { row.draws += 1; row.points += 1; }
        else row.losses += 1;
        row.goals_for += Number(m.goals_for) || 0;
        row.goals_against += Number(m.goals_against) || 0;
        seasonsSeen.add(m.season_id);
      }
      row.seasons = seasonsSeen.size;
      row.win_rate = row.played > 0 ? Math.round((row.wins / row.played) * 100) : 0;
      // current run: walk backwards from latest match
      const rev = [...list].reverse();
      for (const m of rev) {
        if (m.goals_for > m.goals_against) row.current_win_streak += 1;
        else break;
      }
      rivalMap.set(opponent, { row, seasonsSeen });
    }
    const rivals = Array.from(rivalMap.values())
      .map((v) => v.row)
      .filter((r) => r.played >= 3)
      .sort((a, b) => b.points - a.points || b.played - a.played);

    // ── Clutch players (Wave 5) ────────────────────────────────────
    let clutch: any[] = [];
    try {
      const matchIds = matches.map((m: any) => m.id);
      if (matchIds.length > 0) {
        const ph = matchIds.map(() => '?').join(',');
        // For each goal, derive whether it was late (>=80'), whether it
        // came in a "big game" (vs a top rival = opponent in rivals list
        // with >=5 matches), and whether it was a winning goal (last goal
        // of a winning match).
        const goalRows = await db.all(`
          SELECT mg.match_id, mg.player_id, mg.minute, mg.is_penalty, mg.is_own_goal,
            p.name, m.goals_for, m.goals_against, m.opponent
          FROM match_goals mg
          JOIN matches m ON m.id = mg.match_id
          LEFT JOIN players p ON p.id = mg.player_id
          WHERE mg.match_id IN (${ph}) AND mg.is_own_goal = 0
          ORDER BY mg.match_id ASC, mg.minute ASC, mg.id ASC
        `, ...matchIds) as any[];
        const bigGameOpponents = new Set(
          rivals.filter((r) => r.played >= 5 && r.win_rate <= 70).map((r) => r.opponent),
        );
        // Group goals by match to identify the winning goal.
        const goalsByMatch = new Map<number, any[]>();
        for (const g of goalRows) {
          const list = goalsByMatch.get(g.match_id) ?? [];
          list.push(g);
          goalsByMatch.set(g.match_id, list);
        }
        const playerMap = new Map<number, any>();
        for (const [, goals] of goalsByMatch.entries()) {
          const lastWinGoal = (() => {
            const first = goals[0];
            if (!first) return null;
            if (first.goals_for <= first.goals_against) return null;
            // Find the goal that broke the tie *into* a lead — the user's
            // (goals_against + 1)-th tally. Mirrors V9's helper.
            // Clamp to array length because own goals (excluded from this
            // array) inflate goals_for beyond the scored-goals count.
            const allowed = first.goals_against;
            const winningIndex = Math.min(allowed, goals.length - 1);
            return goals[winningIndex];
          })();
          for (const g of goals) {
            if (!g.player_id) continue;
            const slot = playerMap.get(g.player_id) ?? {
              player_id: g.player_id,
              name: g.name,
              late: 0,
              winners: 0,
              big_games: new Set<number>(),
            };
            if (Number(g.minute) >= 80) slot.late += 1;
            if (lastWinGoal && lastWinGoal.player_id === g.player_id && g.minute === lastWinGoal.minute) {
              slot.winners += 1;
            }
            if (bigGameOpponents.has(g.opponent)) slot.big_games.add(g.match_id);
            playerMap.set(g.player_id, slot);
          }
        }
        clutch = Array.from(playerMap.values())
          .map((p: any) => {
            const bigGames = p.big_games.size;
            const score = p.late * 4 + p.winners * 6 + bigGames * 3;
            return {
              player_id: p.player_id,
              name: p.name,
              late: p.late,
              winners: p.winners,
              big_games: bigGames,
              score,
            };
          })
          .filter((p: any) => p.score > 0)
          .sort((a: any, b: any) => b.score - a.score)
          .slice(0, 20);
      }
    } catch (e: any) {
      console.error('[career-records] clutch error:', e.message);
    }

    // ── Goal partnerships (Wave 5) ─────────────────────────────────
    let partnerships: any[] = [];
    try {
      const partRows = await db.all(`
        SELECT
          ap.id as assister_id, ap.name as assister_name,
          sp.id as scorer_id,  sp.name as scorer_name,
          CAST(COUNT(*) AS INTEGER) as goals
        FROM match_goals mg
        JOIN matches m ON m.id = mg.match_id
        JOIN seasons se ON se.id = m.season_id
        JOIN tenures t ON t.id = se.tenure_id
        JOIN players sp ON sp.id = mg.player_id
        JOIN players ap ON ap.id = mg.assist_player_id
        WHERE t.save_id = ? AND mg.is_own_goal = 0 AND mg.assist_player_id IS NOT NULL
        GROUP BY ap.id, ap.name, sp.id, sp.name
        HAVING CAST(COUNT(*) AS INTEGER) >= 4
        ORDER BY goals DESC
        LIMIT 20
      `, saveId) as any[];
      partnerships = partRows.map((r: any) => ({
        assister: r.assister_name,
        scorer: r.scorer_name,
        goals: Number(r.goals) || 0,
      }));
    } catch (_) { /* legacy */ }

    // ── Stadium records (Wave 5) ───────────────────────────────────
    let stadiums: any = null;
    try {
      const stRows = await db.all(`
        SELECT m.stadium,
          CAST(COUNT(*) AS INTEGER) as played,
          CAST(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as wins,
          CAST(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as draws,
          CAST(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS INTEGER) as losses,
          CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) as goals_for,
          CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) as goals_against,
          MIN(m.match_date) as first_match
        FROM matches m
        JOIN seasons se ON se.id = m.season_id
        JOIN tenures t ON t.id = se.tenure_id
        WHERE t.save_id = ? AND m.stadium IS NOT NULL AND m.stadium != ''
        GROUP BY m.stadium
      `, saveId) as any[];
      const all = stRows.map((r: any) => {
        const played = Number(r.played) || 0;
        const wins = Number(r.wins) || 0;
        const draws = Number(r.draws) || 0;
        return {
          stadium: r.stadium,
          played,
          wins,
          draws,
          losses: Number(r.losses) || 0,
          goals_for: Number(r.goals_for) || 0,
          goals_against: Number(r.goals_against) || 0,
          win_rate: played > 0 ? Math.round((wins / played) * 1000) / 10 : 0,
          first_match: r.first_match,
        };
      });
      // Try to identify the home ground — most-played stadium across
      // matches the save's team played at HOME. Falls back to most-played
      // overall if home matches don't differentiate.
      const homeRow = await db.get(`
        SELECT m.stadium, CAST(COUNT(*) AS INTEGER) as cnt
        FROM matches m
        JOIN seasons se ON se.id = m.season_id
        JOIN tenures t ON t.id = se.tenure_id
        WHERE t.save_id = ? AND m.venue = 'home' AND m.stadium IS NOT NULL AND m.stadium != ''
        GROUP BY m.stadium ORDER BY cnt DESC LIMIT 1
      `, saveId) as any;
      const homeName = homeRow?.stadium ?? null;
      const featured = homeName ? all.find((s: any) => s.stadium === homeName) ?? null : null;
      stadiums = {
        featured,
        all: all.sort((a: any, b: any) => b.played - a.played || b.win_rate - a.win_rate),
      };
    } catch (e: any) {
      console.error('[career-records] stadiums error:', e.message);
    }

    res.json({
      byCompetition,
      streaks: {
        ...streakSummary,
        best_player_scoring: bestPlayerScoringStreak,
      },
      leaguePpm,
      seasons: seasonsList,
      transfers,
      leaderboards,
      rivals: rivals.slice(0, 25),
      total_rivals: rivals.length,
      clutch,
      partnerships,
      stadiums,
    });
  } catch (err: any) {
    console.error('[career-records] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// GET /api/saves/:saveId/compare-summary
// Returns a single object with everything the Compare Saves view needs:
// career summary, achievements, playing style, signature players, league
// performance (per zone), and management style.
// ──────────────────────────────────────────────────────────────────────────
function deriveZoneBoundsServer(
  totalTeams: number,
  defaultRules: Record<number, string>,
  playoffSplit?: { topSize?: number } | null,
): { topEnd: number; bottomStart: number } {
  // Mirror LeagueAnalysis.deriveZoneBounds: if the league has an explicit
  // playoff split (e.g. Ligat Ha'Al's top-6 trigger), trust it and split the
  // remaining teams equally into Middle vs Bottom.
  if (playoffSplit && Number.isFinite(playoffSplit.topSize as any)) {
    const topEnd = Math.max(1, Math.min(totalTeams - 1, Number(playoffSplit.topSize)));
    const nonTop = totalTeams - topEnd;
    const bottomCount = Math.max(1, Math.floor(nonTop / 2));
    const bottomStart = totalTeams - bottomCount + 1;
    return { topEnd, bottomStart: Math.max(bottomStart, topEnd + 1) };
  }
  const topKeywords = ['champion', 'champions league', 'europa league', 'conference league', 'promotion'];
  let topEnd = 0;
  let bottomStart = totalTeams + 1;
  for (const [posStr, label] of Object.entries(defaultRules || {})) {
    const pos = Number(posStr);
    if (!Number.isFinite(pos)) continue;
    const lower = (label || '').toLowerCase();
    if (topKeywords.some(k => lower.includes(k))) {
      if (pos > topEnd) topEnd = pos;
    }
    if (lower.includes('relegation')) {
      if (pos < bottomStart) bottomStart = pos;
    }
  }
  const cap = Math.min(6, totalTeams);
  if (topEnd <= 0) topEnd = cap;
  topEnd = Math.min(topEnd, cap);
  if (bottomStart > totalTeams) bottomStart = Math.max(totalTeams - 6, topEnd + 1);
  const minBottomSize = Math.max(Math.ceil(totalTeams / 4), Math.min(6, totalTeams - topEnd));
  const widenedBottomStart = totalTeams - minBottomSize + 1;
  if (widenedBottomStart < bottomStart && widenedBottomStart > topEnd) {
    bottomStart = widenedBottomStart;
  }
  if (bottomStart <= topEnd) bottomStart = topEnd + 1;
  return { topEnd, bottomStart };
}

function parseTransferFee(fee: string | null | undefined): number | null {
  if (!fee) return null;
  const s = String(fee).trim();
  if (!s || /free/i.test(s)) return 0;
  const m = s.match(/(\d+(?:\.\d+)?)\s*([MmKk])?/);
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = (m[2] || '').toLowerCase();
  if (suffix === 'm') return Math.round(num * 1_000_000);
  if (suffix === 'k') return Math.round(num * 1_000);
  return Math.round(num);
}

// Single shared rule for "is this a transfer the user paid for?" — excludes
// outgoing types (sold/sale/loan-out/released) and academy promotions (Youth).
// Word boundary on `out\b` so types like 'Outright Buy' aren't false-positives.
// Unknown / blank types are treated as INCOMING so older hand-entered rows
// still count.
const OUTGOING_OR_FREE_TYPE = /sold|sale|loan\s*out|released|youth|free|out\b/;
function isIncomingPaidTransfer(type: string | null | undefined): boolean {
  const t = (type || '').toLowerCase().trim();
  if (!t) return true;
  return !OUTGOING_OR_FREE_TYPE.test(t);
}

function rankEuropeanResult(result: string): number {
  const r = (result || '').toLowerCase();
  if (r.includes('winner') || r === 'position-1') return 100;
  if (r.includes('runner') || r === 'position-2' || r.includes('final')) return 90;
  if (r.includes('semi')) return 80;
  if (r.includes('quarter')) return 70;
  if (r.includes('round-of-16') || r.includes('r16') || r.includes('round of 16')) return 60;
  if (r.includes('group')) return 50;
  if (r.includes('qualif')) return 40;
  if (r.includes('preliminary')) return 30;
  return 10;
}

function labelEuropeanResult(result: string): string {
  const r = (result || '').toLowerCase();
  if (r.includes('winner') || r === 'position-1') return 'Winner';
  if (r.includes('runner') || r === 'position-2') return 'Runner-up';
  if (r.includes('final')) return 'Final';
  if (r.includes('semi')) return 'Semi-Final';
  if (r.includes('quarter')) return 'Quarter-Final';
  if (r.includes('round-of-16') || r.includes('r16') || r.includes('round of 16')) return 'Round of 16';
  if (r.includes('group')) return 'Group Stage';
  if (r.includes('qualif')) return 'Qualifying Round';
  if (r.includes('preliminary')) return 'Preliminary';
  return result || '';
}

function classifyTrophyKind(competition: string): 'league' | 'cup' | 'european' | 'super_cup' {
  if (EUROPEAN_COMPETITIONS.includes(competition)) return 'european';
  if (/super\s*cup|supercup|supercopa|super[- ]?cup|alouf|אלוף/i.test(competition)) return 'super_cup';
  if ((LEAGUE_FORMATS as any)[competition]) return 'league';
  return 'cup';
}

/**
 * Every player who has appeared in this save, grouped by their nation.
 * Each row also carries the second_nation so the client can render the
 * pair (big + small flag). Sorted by group size desc, then by player
 * appearances desc within each group. Unset-nation players go into an
 * "Unknown" bucket at the bottom.
 */
app.get('/api/saves/:saveId/players-by-nation', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    const rows = await db.all(`
      SELECT p.id, p.name, p.position, p.shirt_number, p.nation, p.second_nation,
        p.is_youth, p.retired, p.full_name,
        CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps,
        CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals,
        CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) as assists,
        AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON m.id = mps.match_id
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      WHERE t.save_id = ?
      GROUP BY p.id, p.name, p.position, p.shirt_number, p.nation, p.second_nation, p.is_youth, p.retired, p.full_name
    `, saveId) as any[];

    // Group by nation client-side — server-side GROUP BY loses the per-
    // player rows we still want to render. "Unknown" collects the rest.
    const groups = new Map<string, {
      nation: string | null;
      players: any[];
    }>();
    for (const r of rows) {
      const key = r.nation && String(r.nation).trim() ? String(r.nation).trim() : '__UNKNOWN__';
      let g = groups.get(key);
      if (!g) {
        g = { nation: key === '__UNKNOWN__' ? null : key, players: [] };
        groups.set(key, g);
      }
      g.players.push({
        id: r.id,
        name: r.name,
        full_name: r.full_name ?? null,
        position: r.position ?? null,
        shirt_number: r.shirt_number ?? null,
        nation: r.nation ?? null,
        second_nation: r.second_nation ?? null,
        is_youth: Number(r.is_youth) > 0 ? 1 : 0,
        retired: Number(r.retired) > 0 ? 1 : 0,
        apps: Number(r.apps) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        avg_rating: r.avg_rating != null ? Number(Number(r.avg_rating).toFixed(2)) : null,
      });
    }
    // Sort players within each group by apps then goals — same order as
    // the squad list. Then sort groups by size desc, with Unknown last.
    for (const g of groups.values()) {
      g.players.sort((a, b) => b.apps - a.apps || b.goals - a.goals || a.name.localeCompare(b.name));
    }
    const nations = Array.from(groups.values())
      .sort((a, b) => {
        if (a.nation === null) return 1;
        if (b.nation === null) return -1;
        return b.players.length - a.players.length || a.nation.localeCompare(b.nation);
      });

    res.json({
      totalPlayers: rows.length,
      distinctNations: nations.filter((n) => n.nation !== null).length,
      unknownCount: nations.find((n) => n.nation === null)?.players.length ?? 0,
      nations,
    });
  } catch (err: any) {
    console.error('Error building players-by-nation:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Career-wide "nations atlas" — every player who has EVER appeared in any
 * save (archived or not), grouped by nation with a rollup per save. Powers
 * the cross-save Career Atlas sheet on Saves Home. Small payload: we ship
 * the nation → count map plus the top-scoring player per nation as a
 * "star of nation".
 */
app.get('/api/nations/atlas', async (_req, res) => {
  try {
    // Every player who has appeared in any save — WITH or WITHOUT a nation,
    // so the atlas can also list who is still missing one.
    const rows = await db.all(`
      SELECT p.id, p.name, p.full_name, p.position, p.shirt_number,
        p.nation, p.second_nation, p.is_youth, p.retired, p.is_regen,
        t.save_id, s.name AS save_name,
        CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps,
        CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals,
        CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) as assists,
        SUM(CASE WHEN mps.rating > 0 THEN mps.rating ELSE 0 END) as rating_sum,
        CAST(SUM(CASE WHEN mps.rating > 0 THEN 1 ELSE 0 END) AS INTEGER) as rating_n
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON m.id = mps.match_id
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      JOIN saves s ON s.id = t.save_id
      GROUP BY p.id, p.name, p.full_name, p.position, p.shirt_number,
        p.nation, p.second_nation, p.is_youth, p.retired, p.is_regen, t.save_id, s.name
    `) as any[];
    const photoIds = new Set<number>(
      ((await db.all('SELECT player_id FROM player_photos').catch(() => [])) as any[])
        .map((r: any) => Number(r.player_id)),
    );

    type Star = {
      id: number; name: string; full_name: string | null;
      position: string | null; shirt_number: number | null;
      nation: string | null; second_nation: string | null;
      is_youth: number; retired: number;
      apps: number; goals: number; assists: number; avg_rating: number | null;
    };
    type RosterPlayer = Star & {
      has_photo: number;
      /** FM newgen — no real-world face, so never flagged for a photo. */
      is_regen: number;
      saveNames: string[];
    };

    // Aggregate per player first (a player can span multiple saves — we
    // want their combined apps/goals, but count them once).
    const perPlayer = new Map<number, {
      row: RosterPlayer;
      saveIds: Set<number>;
      ratingSum: number;
      ratingN: number;
    }>();
    for (const r of rows) {
      const id = Number(r.id);
      let e = perPlayer.get(id);
      if (!e) {
        e = {
          row: {
            id,
            name: r.name,
            full_name: r.full_name ?? null,
            position: r.position ?? null,
            shirt_number: r.shirt_number ?? null,
            nation: r.nation != null && String(r.nation).trim() ? String(r.nation).trim() : null,
            second_nation: r.second_nation != null && String(r.second_nation).trim() ? String(r.second_nation).trim() : null,
            is_youth: Number(r.is_youth) > 0 ? 1 : 0,
            retired: Number(r.retired) > 0 ? 1 : 0,
            apps: 0, goals: 0, assists: 0, avg_rating: null,
            has_photo: photoIds.has(id) ? 1 : 0,
            is_regen: Number(r.is_regen) > 0 ? 1 : 0,
            saveNames: [],
          },
          saveIds: new Set(),
          ratingSum: 0,
          ratingN: 0,
        };
        perPlayer.set(id, e);
      }
      e.row.apps += Number(r.apps) || 0;
      e.row.goals += Number(r.goals) || 0;
      e.row.assists += Number(r.assists) || 0;
      e.ratingSum += Number(r.rating_sum) || 0;
      e.ratingN += Number(r.rating_n) || 0;
      const sid = Number(r.save_id);
      if (!e.saveIds.has(sid)) {
        e.saveIds.add(sid);
        e.row.saveNames.push(String(r.save_name));
      }
    }
    for (const e of perPlayer.values()) {
      e.row.avg_rating = e.ratingN > 0 ? Number((e.ratingSum / e.ratingN).toFixed(2)) : null;
    }

    // One country, one group — whatever spelling each player was saved
    // with ("Israel" / "israel " / "ישראל" all land on the same key).
    // The group's display name is its best spelling, and every player's
    // nation is rewritten to it so the client never sees two variants.
    const spellings = new Map<string, Map<string, number>>();
    const tally = (raw: string | null) => {
      const key = nationGroupKey(raw);
      if (!key || !raw) return;
      const m = spellings.get(key) ?? new Map<string, number>();
      m.set(raw, (m.get(raw) ?? 0) + 1);
      spellings.set(key, m);
    };
    for (const e of perPlayer.values()) {
      tally(e.row.nation);
      tally(e.row.second_nation);
    }
    const displayByKey = new Map<string, string>();
    for (const [key, m] of spellings) displayByKey.set(key, pickNationDisplay(m));
    const displayNation = (raw: string | null | undefined): string | null => {
      const key = nationGroupKey(raw);
      return key ? displayByKey.get(key) ?? String(raw).trim() : null;
    };
    for (const e of perPlayer.values()) {
      e.row.nation = displayNation(e.row.nation);
      e.row.second_nation = displayNation(e.row.second_nation);
      // A second passport that names the primary country again is noise.
      if (e.row.second_nation && e.row.second_nation === e.row.nation) e.row.second_nation = null;
    }

    type Bucket = {
      nation: string;
      playerCount: number;
      /** Players who hold this country as a SECOND passport only. */
      secondCount: number;
      saveCount: number;
      totalApps: number;
      totalGoals: number;
      star: Star | null;
      /** Save names the country has appeared in. Cap at 6 to keep the
       *  payload small. */
      saveNames: string[];
      /** Roster ids — primary nation first, then second passports. Each
       *  player appears once per country. */
      playerIds: number[];
      secondIds: number[];
    };
    const groups = new Map<string, Bucket>();
    const bucketFor = (nation: string): Bucket => {
      let b = groups.get(nation);
      if (!b) {
        b = {
          nation, playerCount: 0, secondCount: 0, saveCount: 0,
          totalApps: 0, totalGoals: 0, star: null, saveNames: [],
          playerIds: [], secondIds: [],
        };
        groups.set(nation, b);
      }
      return b;
    };
    const byApps = [...perPlayer.values()].sort(
      (a, b) => b.row.apps - a.row.apps || b.row.goals - a.row.goals || a.row.name.localeCompare(b.row.name),
    );
    for (const entry of byApps) {
      const { row } = entry;
      if (row.second_nation) {
        const b2 = bucketFor(row.second_nation);
        b2.secondCount += 1;
        b2.secondIds.push(row.id);
      }
      if (!row.nation) continue;
      const bucket = bucketFor(row.nation);
      bucket.playerCount += 1;
      bucket.playerIds.push(row.id);
      bucket.totalApps += row.apps;
      bucket.totalGoals += row.goals;
      for (const sn of row.saveNames) {
        if (!bucket.saveNames.includes(sn)) bucket.saveNames.push(sn);
      }
      const beats =
        !bucket.star ||
        row.goals > bucket.star.goals ||
        (row.goals === bucket.star.goals &&
          (row.avg_rating ?? 0) > (bucket.star.avg_rating ?? 0)) ||
        (row.goals === bucket.star.goals &&
          (row.avg_rating ?? 0) === (bucket.star.avg_rating ?? 0) &&
          row.apps > bucket.star.apps);
      if (beats) {
        const { has_photo: _hp, is_regen: _rg, saveNames: _sn, ...star } = row;
        bucket.star = { ...star };
      }
    }
    for (const g of groups.values()) {
      g.saveCount = g.saveNames.length;
      if (g.saveNames.length > 6) g.saveNames = g.saveNames.slice(0, 6);
    }
    const nations = Array.from(groups.values()).sort(
      (a, b) => b.playerCount - a.playerCount || b.secondCount - a.secondCount || a.nation.localeCompare(b.nation),
    );

    // Roll up all-saves totals for the header KPI tiles — players with a
    // nation set, and the countries they come from.
    const withNation = byApps.filter((e) => e.row.nation);
    const totalPlayers = withNation.length;
    const totalCountries = nations.filter((n) => n.playerCount > 0).length;
    const totalSaves = new Set<number>();
    for (const entry of perPlayer.values()) {
      for (const s of entry.saveIds) totalSaves.add(s);
    }

    // Map counts — country → unique-player count that includes BOTH
    // primary nation AND second passport, so the world-map chloropleth
    // lights up dual-national heritage too. Kept separate from `nations`
    // so the ranked list stays primary-only.
    const mapCounts: Record<string, number> = {};
    for (const n of nations) {
      const c = n.playerCount + n.secondCount;
      if (c > 0) mapCounts[n.nation] = c;
    }

    // ── Manager portrait ────────────────────────────────────────────────
    // Roll the per-player rows up to a per-nation totals table so we can
    // pick the "who you trust", "who you play the most" and "who scores
    // for you" quick reads. Nations with a tiny sample get filtered out
    // of the "trust" pick so a one-cap Faroe Islander doesn't win it.
    const nationTotals = new Map<string, {
      nation: string; players: number; apps: number; goals: number;
      assists: number; ratingSum: number; ratingApps: number;
    }>();
    for (const entry of withNation) {
      const nation = entry.row.nation as string;
      const t = nationTotals.get(nation) ?? {
        nation, players: 0, apps: 0, goals: 0,
        assists: 0, ratingSum: 0, ratingApps: 0,
      };
      t.players += 1;
      t.apps += entry.row.apps;
      t.goals += entry.row.goals;
      t.assists += entry.row.assists;
      if (entry.row.avg_rating != null && entry.row.apps > 0) {
        t.ratingSum += entry.row.avg_rating * entry.row.apps;
        t.ratingApps += entry.row.apps;
      }
      nationTotals.set(nation, t);
    }
    const totalsList = Array.from(nationTotals.values());
    const TRUST_MIN_APPS = 5;
    const trustCandidates = totalsList.filter((t) => t.ratingApps >= TRUST_MIN_APPS);
    const mostTrusted = trustCandidates.length
      ? [...trustCandidates].sort((a, b) =>
          (b.ratingSum / b.ratingApps) - (a.ratingSum / a.ratingApps) ||
          b.ratingApps - a.ratingApps,
        )[0]
      : null;
    const mostUsed = totalsList.length
      ? [...totalsList].sort((a, b) => b.apps - a.apps || b.players - a.players)[0]
      : null;
    const topScoring = totalsList.length
      ? [...totalsList].sort((a, b) => b.goals - a.goals || b.apps - a.apps)[0]
      : null;

    // Position × nation combo — "your favourite type": which
    // (nation, position) pair has the most distinct players you've had.
    // Filters out the null-position "–" bucket.
    const comboCounts = new Map<string, { nation: string; position: string; players: number }>();
    for (const entry of withNation) {
      const pos = entry.row.position?.trim();
      if (!pos) continue;
      const nation = entry.row.nation as string;
      const key = nation + '||' + pos;
      const c = comboCounts.get(key) ?? { nation, position: pos, players: 0 };
      c.players += 1;
      comboCounts.set(key, c);
    }
    const favouriteType = comboCounts.size
      ? [...comboCounts.values()].sort((a, b) => b.players - a.players)[0]
      : null;

    // ── Trophies by nation ───────────────────────────────────────────────
    // Every trophy the user has WON (result LIKE 'Winner%' — the
    // Winner/Champion/Cup Winner variants all start that way), with
    // the squad composition of that season's players. Grouped-by-
    // nation percentages let us render "majority Israeli", "8-nation
    // squad" etc.
    let trophyPayload: Array<{
      trophyId: number;
      competition: string;
      seasonName: string | null;
      saveName: string | null;
      teamName: string | null;
      uniqueNations: number;
      majorityNation: string | null;
      majorityPct: number | null;
      squadSize: number;
      unsetCount: number;
      /** Full breakdown of the winning squad's nations — flag chips per
       *  trophy card. Ordered by count desc so the ribbon reads
       *  majority-first. */
      nations: Array<{ nation: string; count: number }>;
    }> = [];
    try {
      const trophyRows = await db.all(`
        SELECT st.id AS trophy_id, st.competition, st.result, st.season_id, st.season_label,
          se.id AS s_id, se.name AS season_name, se.tenure_id,
          t.team_name, t.save_id, sv.name AS save_name
        FROM season_trophies st
        LEFT JOIN seasons se ON se.id = st.season_id
        LEFT JOIN tenures t ON t.id = se.tenure_id
        LEFT JOIN saves sv ON sv.id = t.save_id
        WHERE st.result LIKE 'Winner%' OR st.result = 'Champion' OR st.result LIKE 'Won%'
      `) as any[];
      for (const t of trophyRows) {
        // For each trophy, pull the nation of every distinct player who
        // appeared for our team in that season. When season_id is null
        // (historical trophy without a linked season) we skip the squad
        // rollup and still surface the trophy card.
        let squadRows: any[] = [];
        if (t.season_id != null) {
          squadRows = await db.all(`
            SELECT DISTINCT p.id, p.nation
            FROM match_player_stats mps
            JOIN matches m ON m.id = mps.match_id
            JOIN players p ON p.id = mps.player_id
            WHERE m.season_id = ?
          `, t.season_id) as any[];
        }
        const counts = new Map<string, number>();
        let unset = 0;
        for (const r of squadRows) {
          const nation = displayNation(r.nation);
          if (!nation) { unset += 1; continue; }
          counts.set(nation, (counts.get(nation) ?? 0) + 1);
        }
        const total = squadRows.length;
        let majority: [string, number] | null = null;
        for (const entry of counts.entries()) {
          if (!majority || entry[1] > majority[1]) majority = entry;
        }
        const nationsBreakdown = Array.from(counts.entries())
          .map(([nation, count]) => ({ nation, count }))
          .sort((a, b) => b.count - a.count || a.nation.localeCompare(b.nation));
        trophyPayload.push({
          trophyId: Number(t.trophy_id),
          competition: String(t.competition),
          seasonName: t.season_name ?? t.season_label ?? null,
          saveName: t.save_name ?? null,
          teamName: t.team_name ?? null,
          uniqueNations: counts.size,
          majorityNation: majority ? majority[0] : null,
          majorityPct: majority && total > 0 ? Math.round((majority[1] / total) * 100) : null,
          squadSize: total,
          unsetCount: unset,
          nations: nationsBreakdown,
        });
      }
      // Newest first — season_name and save_name aren't reliably ordered,
      // so use trophy_id descending as a proxy for insertion order.
      trophyPayload.sort((a, b) => b.trophyId - a.trophyId);
    } catch (err) {
      console.warn('[nations/atlas] trophies rollup failed:', err);
      trophyPayload = [];
    }

    res.json({
      totalPlayers,
      totalCountries,
      totalSaves: totalSaves.size,
      nations,
      mapCounts,
      // Every player once, keyed by id — nations reference them through
      // playerIds / secondIds, and the "missing info" list reads from here.
      roster: byApps.map((e) => e.row),
      trophies: trophyPayload,
      portrait: {
        mostTrusted: mostTrusted
          ? {
              nation: mostTrusted.nation,
              avgRating: Number((mostTrusted.ratingSum / mostTrusted.ratingApps).toFixed(2)),
              apps: mostTrusted.ratingApps,
              players: mostTrusted.players,
            }
          : null,
        mostUsed: mostUsed
          ? { nation: mostUsed.nation, apps: mostUsed.apps, players: mostUsed.players }
          : null,
        topScoring: topScoring
          ? { nation: topScoring.nation, goals: topScoring.goals, players: topScoring.players }
          : null,
        favouriteType: favouriteType
          ? { nation: favouriteType.nation, position: favouriteType.position, players: favouriteType.players }
          : null,
      },
    });
  } catch (err: any) {
    console.error('Error building nations atlas:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Set just a player's nation / second nation — the Career Atlas "missing
 * info" list fixes players inline without the full edit form. The general
 * PUT /api/players/:id needs name + position too (it would null a missing
 * position), so this stays a narrow patch: only the keys sent are touched.
 */
app.put('/api/players/:id/nation', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isInteger(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid playerId' });
  const body = req.body ?? {};
  const clean = (v: unknown): string | null | undefined => {
    if (v === undefined) return undefined;
    if (v === null) return null;
    if (typeof v !== 'string') return undefined;
    const t = v.trim().slice(0, 80);
    return t || null;
  };
  const nation = clean(body.nation);
  const secondNation = clean(body.second_nation);
  const fields: string[] = [];
  const params: any[] = [];
  if (nation !== undefined) { fields.push('nation = ?'); params.push(nation); }
  if (secondNation !== undefined) { fields.push('second_nation = ?'); params.push(secondNation); }
  if (fields.length === 0) return res.status(400).json({ error: 'nothing to update' });
  try {
    const exists = await db.get('SELECT id FROM players WHERE id = ?', playerId) as any;
    if (!exists) return res.status(404).json({ error: 'player not found' });
    await db.run(`UPDATE players SET ${fields.join(', ')} WHERE id = ?`, ...params, playerId);
    res.json({ success: true });
  } catch (err: any) {
    console.error('Error updating player nation:', err);
    res.status(500).json({ error: err.message || 'Failed to update nation' });
  }
});

app.get('/api/saves/:saveId/compare-summary', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });

  try {
    // ── Save header
    const saveRow = await db.get(`
      SELECT s.id, s.name, COALESCE(s.is_archived, 0) as is_archived,
             t.team_name as team_name, t.team_color as team_color
      FROM saves s
      LEFT JOIN tenures t ON t.id = s.current_tenure_id
      WHERE s.id = ?
    `, saveId) as any;
    if (!saveRow) return res.status(404).json({ error: 'save not found' });

    // ── Seasons for this save
    const seasonRows = await db.all(`
      SELECT se.id, se.name, se.created_at, se.is_ended, se.league_position, se.league_name
      FROM seasons se
      JOIN tenures t ON se.tenure_id = t.id
      WHERE t.save_id = ?
      ORDER BY se.created_at ASC
    `, saveId) as any[];
    const seasonIds = seasonRows.map((s: any) => s.id);
    const ph = seasonIds.length ? seasonIds.map(() => '?').join(',') : null;

    // ── Matches (everything for this save)
    let allMatches: any[] = [];
    if (ph) {
      allMatches = await db.all(`
        SELECT id, season_id, opponent, competition, match_date, goals_for, goals_against,
               possession, xg, pass_accuracy, oppda, shot_conversion, venue, opponent_manager
        FROM matches WHERE season_id IN (${ph})
      `, ...seasonIds) as any[];
    }

    // ── Summary section
    let summary: any = {
      seasons: seasonIds.length,
      total_matches: allMatches.length,
      main_league: null,
      status: saveRow.is_archived ? 'archived' : 'active',
    };
    try {
      const leagueCounts: Record<string, number> = {};
      for (const m of allMatches) {
        if ((LEAGUE_FORMATS as any)[m.competition]) {
          leagueCounts[m.competition] = (leagueCounts[m.competition] || 0) + 1;
        }
      }
      const entries = Object.entries(leagueCounts).sort((a, b) => b[1] - a[1]);
      if (entries.length > 0) summary.main_league = entries[0][0];
    } catch (e: any) {
      console.error('[compare-summary] summary error:', e.message);
    }

    // ── Achievements
    let achievements: any = {
      trophies: [], best_finish: null, avg_finish: null,
      seasons_to_first_title: null, best_european_run: null,
    };
    try {
      if (ph) {
        const trophyRows = await db.all(
          `SELECT season_id, competition, result FROM season_trophies WHERE season_id IN (${ph})`,
          ...seasonIds,
        ) as any[];

        // Trophies = winners + super-cups by kind
        const trophyCounter: Record<string, { kind: 'league' | 'cup' | 'european' | 'super_cup'; competition: string; count: number }> = {};
        for (const t of trophyRows) {
          const result = (t.result || '').toLowerCase();
          const isWinner = result.includes('winner') || result === 'position-1';
          if (!isWinner) continue;
          const kind = classifyTrophyKind(t.competition);
          const key = `${kind}|${t.competition}`;
          if (!trophyCounter[key]) trophyCounter[key] = { kind, competition: t.competition, count: 0 };
          trophyCounter[key].count += 1;
        }
        achievements.trophies = Object.values(trophyCounter).sort((a, b) => b.count - a.count);

        // Best finish + avg finish. Two sources, in order of preference:
        //  1. seasons.league_position (manual override the user filled in).
        //  2. The user's team's position in each season's LATEST league_table
        //     snapshot — derived automatically from the standings the user
        //     already uploaded, so they never have to type it in.
        // Build the set of team names this user has managed in THIS save —
        // tenures table records each club change, so we include every team
        // they've ever held instead of only the current one. Without this a
        // mid-save move (e.g. Birmingham → Leicester) would silently drop
        // every Birmingham-era finish because the snapshot rows still say
        // Birmingham while saveRow.team_name = Leicester.
        const userTeamNorms = new Set<string>();
        if (saveRow.team_name) userTeamNorms.add(String(saveRow.team_name).trim().toLowerCase());
        try {
          const tenureNames = await db.all(
            `SELECT DISTINCT team_name FROM tenures WHERE save_id = ?`,
            saveId
          ) as any[];
          for (const r of tenureNames) {
            if (r.team_name) userTeamNorms.add(String(r.team_name).trim().toLowerCase());
          }
        } catch (_) { /* fall through */ }
        const finishMap: Record<number, { pos: number; comp: string }> = {};
        // Seed from the manual league_position column first.
        for (const s of seasonRows as any[]) {
          const pos = Number(s.league_position);
          if (Number.isFinite(pos) && pos > 0) {
            finishMap[s.id] = { pos, comp: (s.league_name as string) || '' };
          }
        }
        // Fill in seasons that don't have a manual finish from snapshots.
        if (userTeamNorms.size > 0) {
          try {
            // Final-position computation reads the MAIN league table only;
            // the user's European-stage finish is a separate concept and
            // doesn't belong in the career finish summary.
            const latestSnapsForFinish: any[] = await db.all(`
              SELECT s1.id, s1.season_id
              FROM league_table_snapshots s1
              WHERE s1.season_id IN (${ph})
                AND s1.competition IS NULL
                AND s1.id = (
                  SELECT s2.id FROM league_table_snapshots s2
                  WHERE s2.season_id = s1.season_id
                    AND s2.competition IS NULL
                  ORDER BY s2.matches_played_at_upload DESC, s2.uploaded_at DESC, s2.id DESC
                  LIMIT 1
                )
            `, ...seasonIds);
            const snapIds = latestSnapsForFinish.map((r: any) => r.id);
            if (snapIds.length > 0) {
              const sph2 = snapIds.map(() => '?').join(',');
              const entryRows: any[] = await db.all(`
                SELECT snapshot_id, position, team_name
                FROM league_table_entries
                WHERE snapshot_id IN (${sph2})
              `, ...snapIds);
              const snapToSeason: Record<number, number> = {};
              for (const r of latestSnapsForFinish) snapToSeason[r.id] = r.season_id;
              const seasonLeague: Record<number, string> = {};
              for (const s of seasonRows as any[]) seasonLeague[s.id] = (s.league_name as string) || '';
              for (const e of entryRows) {
                if (userTeamNorms.has(((e.team_name || '') as string).trim().toLowerCase())) {
                  const sid = snapToSeason[e.snapshot_id];
                  if (sid != null && !finishMap[sid]) {
                    const pos = Number(e.position);
                    if (Number.isFinite(pos) && pos > 0) {
                      finishMap[sid] = { pos, comp: seasonLeague[sid] || '' };
                    }
                  }
                }
              }
            }
          } catch (e: any) {
            console.error('[compare-summary] finish-from-snapshot error:', e.message);
          }
        }
        const finishes = Object.values(finishMap);
        if (finishes.length > 0) {
          const best = finishes.reduce((acc, x) => (x.pos < acc.pos ? x : acc), finishes[0]);
          achievements.best_finish = { position: best.pos, competition: best.comp || '' };
          achievements.avg_finish = finishes.reduce((s, x) => s + x.pos, 0) / finishes.length;
        }

        // Seasons to first title (any league/cup/european winner row)
        const seasonIdx: Record<number, number> = {};
        seasonRows.forEach((s: any, i: number) => { seasonIdx[s.id] = i + 1; });
        const winnerSeasons = trophyRows
          .filter(t => {
            const r = (t.result || '').toLowerCase();
            return r.includes('winner') || r === 'position-1';
          })
          .map(t => seasonIdx[t.season_id])
          .filter(n => Number.isFinite(n));
        if (winnerSeasons.length > 0) achievements.seasons_to_first_title = Math.min(...winnerSeasons);

        // Best European run
        const euroTrophies = trophyRows.filter(t => EUROPEAN_COMPETITIONS.includes(t.competition));
        if (euroTrophies.length > 0) {
          const top = euroTrophies.reduce((acc, t) =>
            rankEuropeanResult(t.result) > rankEuropeanResult(acc.result) ? t : acc, euroTrophies[0]);
          achievements.best_european_run = `${top.competition} — ${labelEuropeanResult(top.result)}`;
        }
      }
    } catch (e: any) {
      console.error('[compare-summary] achievements error:', e.message);
    }

    // ── Playing Style
    let style: any = {
      goals_per_match: 0, ga_per_match: 0,
      avg_xg: 0, avg_possession: 0, avg_pass_accuracy: 0,
      avg_oppda: 0, avg_shot_conversion: 0,
      home_win_pct: 0, away_win_pct: 0,
    };
    try {
      const n = allMatches.length;
      if (n > 0) {
        let gf = 0, ga = 0;
        let xgSum = 0, xgN = 0;
        let posSum = 0, posN = 0;
        let passSum = 0, passN = 0;
        let oppSum = 0, oppN = 0;
        let convSum = 0, convN = 0;
        let homeN = 0, homeW = 0;
        let awayN = 0, awayW = 0;
        for (const m of allMatches) {
          gf += Number(m.goals_for) || 0;
          ga += Number(m.goals_against) || 0;
          const xg = Number(m.xg); if (Number.isFinite(xg) && xg > 0) { xgSum += xg; xgN += 1; }
          const pos = Number(m.possession); if (Number.isFinite(pos) && pos > 0) { posSum += pos; posN += 1; }
          const pa = Number(m.pass_accuracy); if (Number.isFinite(pa) && pa > 0) { passSum += pa; passN += 1; }
          const opp = Number(m.oppda); if (Number.isFinite(opp) && opp > 0) { oppSum += opp; oppN += 1; }
          const conv = Number(m.shot_conversion); if (Number.isFinite(conv) && conv > 0) { convSum += conv; convN += 1; }
          const isWin = (Number(m.goals_for) || 0) > (Number(m.goals_against) || 0);
          if (m.venue === 'home') { homeN += 1; if (isWin) homeW += 1; }
          else if (m.venue === 'away') { awayN += 1; if (isWin) awayW += 1; }
        }
        style.goals_per_match = gf / n;
        style.ga_per_match = ga / n;
        style.avg_xg = xgN > 0 ? xgSum / xgN : 0;
        style.avg_possession = posN > 0 ? posSum / posN : 0;
        style.avg_pass_accuracy = passN > 0 ? passSum / passN : 0;
        style.avg_oppda = oppN > 0 ? oppSum / oppN : 0;
        style.avg_shot_conversion = convN > 0 ? convSum / convN : 0;
        style.home_win_pct = homeN > 0 ? (homeW / homeN) * 100 : 0;
        style.away_win_pct = awayN > 0 ? (awayW / awayN) * 100 : 0;
      }
    } catch (e: any) {
      console.error('[compare-summary] style error:', e.message);
    }

    // ── Signature Players
    let players: any = { top_scorer: null, most_apps: null, most_expensive: null, youth_promoted: 0 };
    try {
      if (ph) {
        const matchIds = allMatches.map(m => m.id);
        if (matchIds.length > 0) {
          const mph = matchIds.map(() => '?').join(',');
          const playerAgg = await db.all(`
            SELECT p.id, p.name, p.signed_from, p.transfer_fee, p.is_youth,
              (SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth') as youth_count,
              CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) as goals,
              CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) as apps
            FROM match_player_stats mps
            JOIN players p ON p.id = mps.player_id
            WHERE mps.match_id IN (${mph})
            GROUP BY p.id, p.name, p.signed_from, p.transfer_fee, p.is_youth
          `, ...matchIds) as any[];

          if (playerAgg.length > 0) {
            const topScorer = playerAgg.reduce((acc, x) => (x.goals > acc.goals ? x : acc), playerAgg[0]);
            if (topScorer.goals > 0) {
              players.top_scorer = { name: topScorer.name, goals: topScorer.goals, apps: topScorer.apps };
            }
            const mostApps = playerAgg.reduce((acc, x) => (x.apps > acc.apps ? x : acc), playerAgg[0]);
            if (mostApps.apps > 0) {
              players.most_apps = { name: mostApps.name, apps: mostApps.apps };
            }
            // Most expensive — combine two sources and pick the global max:
            //   1. players.transfer_fee (single per-player value, set via the
            //      player-edit dialog).
            //   2. player_transfers.fee (per-event transfer history — usually
            //      the more complete source because the user can record every
            //      signing here).
            // Skip clearly-outgoing transfer types so a big sale doesn't beat
            // the actual most expensive purchase.
            const candidates: Array<{ name: string; fee_str: string | null; fee_num: number; from_club: string | null }> = [];
            for (const p of playerAgg) {
              const v = parseTransferFee(p.transfer_fee);
              if (v !== null && v > 0) {
                candidates.push({ name: p.name, fee_str: p.transfer_fee, fee_num: v, from_club: p.signed_from });
              }
            }
            try {
              const incomingTransfers = await db.all(`
                SELECT p.name, pt.fee, pt.club, pt.transfer_type
                FROM player_transfers pt
                JOIN players p ON p.id = pt.player_id
                WHERE pt.season_id IN (${ph})
                  AND pt.fee IS NOT NULL AND pt.fee != ''
              `, ...seasonIds) as any[];
              for (const t of incomingTransfers) {
                if (!isIncomingPaidTransfer(t.transfer_type)) continue;
                const v = parseTransferFee(t.fee);
                if (v !== null && v > 0) {
                  candidates.push({ name: t.name, fee_str: t.fee, fee_num: v, from_club: t.club });
                }
              }
            } catch (e: any) {
              console.error('[compare-summary] player_transfers fee scan error:', e.message);
            }
            if (candidates.length > 0) {
              const most = candidates.reduce((acc, x) => (x.fee_num > acc.fee_num ? x : acc), candidates[0]);
              players.most_expensive = { name: most.name, fee: most.fee_str, from_club: most.from_club };
            }
            // Youth promoted: players actually flagged as academy products
            // (the Youth toggle) or with a recorded "Youth" transfer event —
            // not merely anyone missing a signed_from club.
            players.youth_promoted = playerAgg.filter(p =>
              Number(p.is_youth) > 0 || Number(p.youth_count) > 0
            ).length;
          }
        }
      }
    } catch (e: any) {
      console.error('[compare-summary] players error:', e.message);
    }

    // ── League performance (zone PPM + longest win streak)
    let league_perf: any = {
      overall_ppm: 0, top_zone_ppm: 0, middle_zone_ppm: 0, bottom_zone_ppm: 0,
      longest_win_streak: 0,
    };
    try {
      const leagueMatches = allMatches.filter(m => (LEAGUE_FORMATS as any)[m.competition]);
      if (leagueMatches.length > 0) {
        let w = 0, d = 0;
        for (const m of leagueMatches) {
          if (m.goals_for > m.goals_against) w += 1;
          else if (m.goals_for === m.goals_against) d += 1;
        }
        league_perf.overall_ppm = (w * 3 + d) / leagueMatches.length;

        // Longest win streak (league only, sorted by date)
        const sorted = [...leagueMatches].sort((a, b) => {
          const da = a.match_date || ''; const db2 = b.match_date || '';
          if (da !== db2) return da.localeCompare(db2);
          return a.id - b.id;
        });
        let cur = 0, best = 0;
        for (const m of sorted) {
          if (m.goals_for > m.goals_against) { cur += 1; if (cur > best) best = cur; }
          else { cur = 0; }
        }
        league_perf.longest_win_streak = best;

        // Per-zone PPM. For each season, take the latest snapshot, derive zones,
        // classify each league match's opponent → zone bucket.
        if (ph) {
          // Latest MAIN LEAGUE snapshot per season — European tables live in
          // the same relation keyed on `competition` and must not be the
          // "latest snapshot" here.
          const latestSnapshots = await db.all(`
            SELECT s1.id, s1.season_id
            FROM league_table_snapshots s1
            WHERE s1.season_id IN (${ph})
              AND s1.competition IS NULL
              AND s1.id = (
                SELECT s2.id FROM league_table_snapshots s2
                WHERE s2.season_id = s1.season_id
                  AND s2.competition IS NULL
                ORDER BY s2.matches_played_at_upload DESC, s2.uploaded_at DESC, s2.id DESC
                LIMIT 1
              )
          `, ...seasonIds) as any[];

          const snapshotIds = latestSnapshots.map((s: any) => s.id);
          let entries: any[] = [];
          if (snapshotIds.length > 0) {
            const sph = snapshotIds.map(() => '?').join(',');
            entries = await db.all(`
              SELECT snapshot_id, position, team_name FROM league_table_entries
              WHERE snapshot_id IN (${sph})
            `, ...snapshotIds) as any[];
          }
          // Index: season_id → entries
          const seasonToSnap: Record<number, number> = {};
          for (const r of latestSnapshots) seasonToSnap[r.season_id] = r.id;
          const snapToEntries: Record<number, any[]> = {};
          for (const e of entries) {
            (snapToEntries[e.snapshot_id] = snapToEntries[e.snapshot_id] || []).push(e);
          }
          // Per-season zone classification
          const zoneAgg: Record<'top' | 'mid' | 'bot', { w: number; d: number; n: number }> = {
            top: { w: 0, d: 0, n: 0 }, mid: { w: 0, d: 0, n: 0 }, bot: { w: 0, d: 0, n: 0 },
          };
          const norm = (s: any) => (s || '').toString().trim().toLowerCase();
          // Per-season match counts by competition — used as a fallback when
          // seasons.league_name is null (the user never picked one explicitly).
          const seasonCompCounts: Record<number, Record<string, number>> = {};
          for (const m of leagueMatches) {
            const sc = (seasonCompCounts[m.season_id] = seasonCompCounts[m.season_id] || {});
            if ((LEAGUE_FORMATS as any)[m.competition]) {
              sc[m.competition] = (sc[m.competition] || 0) + 1;
            }
          }
          for (const season of seasonRows) {
            const snapId = seasonToSnap[season.id];
            if (!snapId) continue;
            const ents = snapToEntries[snapId] || [];
            if (ents.length === 0) continue;
            // Prefer the explicit league_name on the season, else derive from
            // this season's match-competition counts (most-played wins).
            const leagueName = season.league_name as string | null;
            let fmt = leagueName ? (LEAGUE_FORMATS as any)[leagueName] : null;
            if (!fmt) {
              const counts = seasonCompCounts[season.id] || {};
              const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
              if (top) fmt = (LEAGUE_FORMATS as any)[top];
            }
            if (!fmt) continue;
            const { topEnd, bottomStart } = deriveZoneBoundsServer(fmt.totalTeams, fmt.defaultRules, fmt.playoffSplit || null);
            const teamZone: Record<string, 'top' | 'mid' | 'bot'> = {};
            for (const e of ents) {
              const z: 'top' | 'mid' | 'bot' = e.position <= topEnd ? 'top' : e.position >= bottomStart ? 'bot' : 'mid';
              teamZone[norm(e.team_name)] = z;
            }
            const seasonLeagueMatches = leagueMatches.filter(m => m.season_id === season.id);
            for (const m of seasonLeagueMatches) {
              const z = teamZone[norm(m.opponent)];
              if (!z) continue;
              zoneAgg[z].n += 1;
              if (m.goals_for > m.goals_against) zoneAgg[z].w += 1;
              else if (m.goals_for === m.goals_against) zoneAgg[z].d += 1;
            }
          }
          league_perf.top_zone_ppm = zoneAgg.top.n > 0 ? (zoneAgg.top.w * 3 + zoneAgg.top.d) / zoneAgg.top.n : 0;
          league_perf.middle_zone_ppm = zoneAgg.mid.n > 0 ? (zoneAgg.mid.w * 3 + zoneAgg.mid.d) / zoneAgg.mid.n : 0;
          league_perf.bottom_zone_ppm = zoneAgg.bot.n > 0 ? (zoneAgg.bot.w * 3 + zoneAgg.bot.d) / zoneAgg.bot.n : 0;
        }
      }
    } catch (e: any) {
      console.error('[compare-summary] league_perf error:', e.message);
    }

    // ── Management style
    let management: any = {
      avg_transfers_in_per_season: 0, total_spend_eur: null,
      rival_managers_beaten: 0, tenure_changes: 0,
    };
    try {
      if (ph) {
        // Tenure changes
        const tenureCount = await db.get(`SELECT CAST(COUNT(*) AS INTEGER) as c FROM tenures WHERE save_id = ?`, saveId) as any;
        management.tenure_changes = tenureCount?.c || 0;

        // Transfers in / season. Counts paid signings only — outgoing types
        // (sold/sale/loan-out/released) and Youth promotions / Free moves are
        // excluded so this metric tracks "how active is the user in the
        // market", not academy graduations.
        const transferRows = await db.all(`
          SELECT pt.id, pt.transfer_type FROM player_transfers pt
          WHERE pt.season_id IN (${ph})
        `, ...seasonIds) as any[];
        const transfersIn = transferRows.filter((t: any) => isIncomingPaidTransfer(t.transfer_type)).length;
        if (seasonIds.length > 0) {
          management.avg_transfers_in_per_season = transfersIn / seasonIds.length;
        }

        // Total spend — combine two sources, same logic as most_expensive:
        //   1. players.transfer_fee for players who have appearances in this
        //      save's matches (single per-player figure).
        //   2. player_transfers.fee for in-transfers attached to this save's
        //      seasons (the more complete source — the user can log every
        //      individual signing here).
        let total = 0;
        let hasFees = false;
        const matchIds = allMatches.map(m => m.id);
        if (matchIds.length > 0) {
          const mph = matchIds.map(() => '?').join(',');
          const playerFees = await db.all(`
            SELECT DISTINCT p.id, p.transfer_fee
            FROM players p
            JOIN match_player_stats mps ON mps.player_id = p.id
            WHERE mps.match_id IN (${mph})
          `, ...matchIds) as any[];
          for (const p of playerFees) {
            const v = parseTransferFee(p.transfer_fee);
            if (v !== null && v > 0) { total += v; hasFees = true; }
          }
        }
        try {
          // Two paths into player_transfers:
          //  (a) rows attached to this save's seasons via season_id
          //  (b) rows whose player_id has any appearance in this save's
          //      matches — catches transfers the user logged without picking
          //      a season (season_id null or pointing to a deleted season).
          // Dedupe by pt.id so a row covered by both paths isn't counted twice.
          const seen = new Set<number>();
          const seasonScoped = await db.all(`
            SELECT pt.id, pt.fee, pt.transfer_type
            FROM player_transfers pt
            WHERE pt.season_id IN (${ph})
              AND pt.fee IS NOT NULL AND pt.fee != ''
          `, ...seasonIds) as any[];
          for (const t of seasonScoped) seen.add(t.id);
          // Players are UNIQUE by name so the same player_id can appear in
          // multiple saves' matches. Restrict the unlinked-fee fallback to
          // rows whose season_id IS NULL — otherwise we'd pull transfers
          // that were explicitly logged against ANOTHER save's seasons and
          // double-count them here.
          let playerScoped: any[] = [];
          const matchIdsForPlayers = allMatches.map(m => m.id);
          if (matchIdsForPlayers.length > 0) {
            const mph2 = matchIdsForPlayers.map(() => '?').join(',');
            playerScoped = await db.all(`
              SELECT pt.id, pt.fee, pt.transfer_type
              FROM player_transfers pt
              WHERE pt.season_id IS NULL
                AND pt.player_id IN (
                  SELECT DISTINCT mps.player_id FROM match_player_stats mps
                  WHERE mps.match_id IN (${mph2})
                )
                AND pt.fee IS NOT NULL AND pt.fee != ''
            `, ...matchIdsForPlayers) as any[];
          }
          const allFees = [...seasonScoped, ...playerScoped.filter(t => !seen.has(t.id))];
          for (const t of allFees) {
            if (!isIncomingPaidTransfer(t.transfer_type)) continue;
            const v = parseTransferFee(t.fee);
            if (v !== null && v > 0) { total += v; hasFees = true; }
          }
        } catch (e: any) {
          console.error('[compare-summary] player_transfers total scan error:', e.message);
        }
        management.total_spend_eur = hasFees ? total : null;

        // Rival managers beaten (distinct opponent_manager in won matches)
        const managers = new Set<string>();
        for (const m of allMatches) {
          if ((Number(m.goals_for) || 0) > (Number(m.goals_against) || 0)) {
            const name = (m.opponent_manager || '').trim().toLowerCase();
            if (name) managers.add(name);
          }
        }
        management.rival_managers_beaten = managers.size;
      }
    } catch (e: any) {
      console.error('[compare-summary] management error:', e.message);
    }

    res.json({
      save_id: saveRow.id,
      save_name: saveRow.name,
      team_name: saveRow.team_name || null,
      team_color: saveRow.team_color || null,
      is_archived: !!saveRow.is_archived,
      summary,
      achievements,
      style,
      players,
      league_perf,
      management,
    });
  } catch (err: any) {
    console.error('[compare-summary] fatal:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ==================== END SAVES API ====================

// Reset goals and/or assists for a specific player in a specific season
app.post('/api/seasons/:id/players/:playerId/reset', async (req, res) => {
  const seasonId = Number(req.params.id);
  const playerId = Number(req.params.playerId);
  if (!Number.isFinite(seasonId) || !Number.isFinite(playerId)) return res.status(400).json({ error: 'invalid seasonId or playerId' });
  const { resetGoals, resetAssists } = req.body;
  try {
    await db.transaction(async (tx) => {
      if (resetGoals) {
        await tx.run(
          `UPDATE match_player_stats SET goals = 0
           WHERE player_id = ? AND match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
          playerId, seasonId
        );
        // Also remove goal events for this player in this season
        await tx.run(
          `DELETE FROM match_goals
           WHERE player_id = ? AND is_own_goal = 0 AND match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
          playerId, seasonId
        );
        // Update goals_for only for matches where this player had stats
        const affectedMatches = await tx.all(
          `SELECT DISTINCT m.id FROM matches m
           JOIN match_player_stats mps ON mps.match_id = m.id
           WHERE m.season_id = ? AND mps.player_id = ?`, seasonId, playerId
        ) as any[];
        for (const m of affectedMatches) {
          const totalGoals = await tx.get(
            `SELECT COALESCE(SUM(goals), 0) as total FROM match_player_stats WHERE match_id = ?`, m.id
          ) as any;
          const ownGoals = await tx.get(
            `SELECT COUNT(*) as count FROM match_goals WHERE match_id = ? AND is_own_goal = 1`, m.id
          ) as any;
          await tx.run(`UPDATE matches SET goals_for = ? WHERE id = ?`, Number(totalGoals?.total || 0) + Number(ownGoals?.count || 0), m.id);
        }
      }
      if (resetAssists) {
        await tx.run(
          `UPDATE match_player_stats SET assists = 0
           WHERE player_id = ? AND match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
          playerId, seasonId
        );
        await tx.run(
          `UPDATE match_goals SET assist_player_id = NULL
           WHERE assist_player_id = ? AND match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
          playerId, seasonId
        );
      }
    });
    console.log(`[reset-player] Reset ${resetGoals ? 'goals' : ''}${resetGoals && resetAssists ? '+' : ''}${resetAssists ? 'assists' : ''} for player ${playerId} in season ${seasonId}`);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error resetting player stats:', error);
    res.status(500).json({ error: error.message });
  }
});

// Hall of Fame - get all data merged with FM achievements
app.get('/api/hall-of-fame/:teamName', async (req, res) => {
  const teamName = req.params.teamName;
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;
  // Two blocks of this payload are expensive and nothing in the app reads
  // them: `milestones` replays every match_player_stats row the club has ever
  // recorded, and `allPlayers`/`goldenGeneration` build a full career row per
  // player. Together they were ~85% of the response on every app open. They
  // stay available behind ?include= so a future caller can ask, but the keys
  // are always present (empty) so the response shape never changes.
  const include = new Set(
    String(req.query.include ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const wantMilestones = include.has('milestones') || include.has('all');
  const wantAllPlayers = include.has('allPlayers') || include.has('all');
  try {
    // Get historical seed data
    const historical = await db.all('SELECT * FROM hall_of_fame WHERE team_name = ? ORDER BY category, sort_order', teamName) as any[];

    // Get FM data: seasons, trophies, player stats — scoped to save if provided
    const seasons = saveId
      ? await db.all('SELECT se.* FROM seasons se JOIN tenures t ON se.tenure_id = t.id WHERE se.team_name = ? AND t.save_id = ? ORDER BY se.created_at ASC', teamName, saveId) as any[]
      : await db.all('SELECT * FROM seasons WHERE team_name = ? ORDER BY created_at ASC', teamName) as any[];
    const seasonIds = seasons.map((s: any) => s.id);

    let fmTrophies: any[] = [];
    let fmPlayerStats: any[] = [];
    let fmMatches: any[] = [];

    if (seasonIds.length > 0) {
      const ph = seasonIds.map(() => '?').join(',');
      fmTrophies = await db.all(
        `SELECT st.*, s.name as season_name FROM season_trophies st JOIN seasons s ON st.season_id = s.id WHERE st.season_id IN (${ph})`,
        ...seasonIds) as any[];
      fmPlayerStats = await db.all(
        `SELECT p.name, p.id as player_id, p.position, p.secondary_positions, p.retired, p.birth_date, p.is_youth, p.signed_from, p.transfer_type, p.transfer_fee, p.signed_season_id, p.left_to, p.departure_type, p.departure_fee,
         SUM(mps.goals) as goals, SUM(mps.assists) as assists, COUNT(DISTINCT mps.match_id) as matches,
         AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating,
         (SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id) as transfer_count,
         (SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth') as youth_count
         FROM match_player_stats mps JOIN players p ON mps.player_id = p.id JOIN matches m ON mps.match_id = m.id
         WHERE m.season_id IN (${ph}) GROUP BY p.id ORDER BY goals DESC`,
        ...seasonIds) as any[];
      fmMatches = await db.all(
        `SELECT * FROM matches WHERE season_id IN (${ph}) ORDER BY match_date ASC, id ASC`,
        ...seasonIds) as any[];
    }

    // Parse historical trophies. Trophy categories are now derived from actual data
    // (legacy Israeli slugs `trophy_league`/`trophy_cup`/`trophy_toto`/`trophy_super`
    // still resolve via trophyNameMap; other competitions use a slug derived from
    // their display name and the display name is taken from the row's `value` field).
    const trophies: Record<string, { name: string; years: string[]; fmYears: string[] }> = {};
    const trophyNameMap: Record<string, string> = {
      'trophy_league': "Ligat Ha'Al",
      'trophy_cup': 'State Cup',
      'trophy_toto': 'Toto Cup',
      'trophy_super': 'Super Cup',
    };

    // Trophies are won over a SEASON, so normalise every year label to the
    // "YYYY/YY Season" form. Seed data is inconsistent: some entries are
    // already "1983/84 Season", others are a single end-year like "1984"
    // (which is the same 1983/84 season). Converting + de-duplicating keeps
    // one entry per title instead of double-counting.
    const toSeasonLabel = (raw: string): string => {
      const s = (raw || '').trim();
      const seasonMatch = s.match(/^(\d{4})\/(\d{2})/);
      if (seasonMatch) return `${seasonMatch[1]}/${seasonMatch[2]} Season`;
      const yearMatch = s.match(/^(\d{4})$/);
      if (yearMatch) {
        const end = parseInt(yearMatch[1], 10);
        return `${end - 1}/${String(end).slice(2)} Season`;
      }
      return s;
    };

    // Collect ALL historical trophy entries (seed data has comma-separated years, manual adds have one year each)
    historical.filter(h => h.category?.startsWith('trophy_')).forEach(h => {
      const cat = h.category;
      if (!trophies[cat]) trophies[cat] = { name: h.value || trophyNameMap[cat] || cat, years: [], fmYears: [] };
      if (h.detail) {
        h.detail.split(',').map((y: string) => toSeasonLabel(y)).filter(Boolean).forEach((y: string) => {
          if (!trophies[cat].years.includes(y)) trophies[cat].years.push(y);
        });
      }
    });

    // Add FM trophies (winners only)
    fmTrophies.filter(t => t.result === 'winner' || t.result === 'position-1').forEach(t => {
      const comp = t.competition;
      const year = toSeasonLabel(t.season_name || '');
      const catKey = comp === "Ligat Ha'Al" ? 'trophy_league' : comp === 'State Cup' ? 'trophy_cup' : comp === 'Toto Cup' ? 'trophy_toto' : comp === 'Super Cup' ? 'trophy_super' : `trophy_${comp.toLowerCase().replace(/\s+/g, '_')}`;
      if (!trophies[catKey]) trophies[catKey] = { name: comp, years: [], fmYears: [] };
      if (!trophies[catKey].years.includes(year) && !trophies[catKey].fmYears.includes(year)) {
        trophies[catKey].fmYears.push(year);
      }
    });

    // Sort trophy years chronologically
    const sortYears = (a: string, b: string) => {
      const numA = parseInt(a.replace(/\D.*/, '')) || 0;
      const numB = parseInt(b.replace(/\D.*/, '')) || 0;
      return numA - numB;
    };
    for (const cat of Object.keys(trophies)) {
      trophies[cat].years.sort(sortYears);
      trophies[cat].fmYears.sort(sortYears);
    }

    // Parse historical records
    const records = historical.filter(h => h.category === 'record').map(h => ({
      label: h.value, value: h.numeric_value, detail: h.detail, player: h.player_name, isFromFm: false,
    }));

    // Add FM records: check if any FM records beat historical ones
    if (fmMatches.length > 0) {
      // Best win streak
      let bestWin = 0, curr = 0, bestSeason = '';
      fmMatches.forEach(m => {
        if (m.goals_for > m.goals_against) { curr++; if (curr > bestWin) { bestWin = curr; bestSeason = seasons.find((s: any) => s.id === m.season_id)?.name || ''; } }
        else curr = 0;
      });
      if (bestWin > 0) records.push({ label: 'Best win streak (FM)', value: bestWin, detail: `${bestWin} consecutive wins, ${bestSeason}`, player: null, isFromFm: true });

      // Best unbeaten
      let bestUnbeaten = 0; curr = 0; bestSeason = '';
      fmMatches.forEach(m => {
        if (m.goals_for >= m.goals_against) { curr++; if (curr > bestUnbeaten) { bestUnbeaten = curr; bestSeason = seasons.find((s: any) => s.id === m.season_id)?.name || ''; } }
        else curr = 0;
      });
      if (bestUnbeaten > 0) records.push({ label: 'Best unbeaten run (FM)', value: bestUnbeaten, detail: `${bestUnbeaten} matches, ${bestSeason}`, player: null, isFromFm: true });
    }

    // Age records — youngest/oldest scorer and assister
    const ageRecords: any[] = [];
    try {
      if (seasonIds.length > 0) {
        const ph = seasonIds.map(() => '?').join(',');
        const goalEvents = await db.all(`
          SELECT mg.player_id, mg.assist_player_id, m.match_date, m.opponent, m.competition,
            p.name as scorer_name, p.birth_date as scorer_birth_date,
            ap.name as assist_name, ap.birth_date as assist_birth_date
          FROM match_goals mg
          JOIN matches m ON mg.match_id = m.id
          LEFT JOIN players p ON mg.player_id = p.id
          LEFT JOIN players ap ON mg.assist_player_id = ap.id
          WHERE m.season_id IN (${ph}) AND mg.is_own_goal = 0
        `, ...seasonIds) as any[];

        let youngestScorer: any = null, oldestScorer: any = null;
        let youngestAssister: any = null, oldestAssister: any = null;

        for (const ge of goalEvents) {
          if (ge.scorer_birth_date && ge.match_date && ge.player_id) {
            const days = calculateAgeDays(ge.scorer_birth_date, ge.match_date);
            const years = calculateAgeAtDate(ge.scorer_birth_date, ge.match_date);
            if (years < 15 || years > 50) continue;
            if (!youngestScorer || days < youngestScorer.days) youngestScorer = { name: ge.scorer_name, days, age: formatAgeFull(ge.scorer_birth_date, ge.match_date), ageYears: years, opponent: ge.opponent, date: ge.match_date, competition: ge.competition };
            if (!oldestScorer || days > oldestScorer.days) oldestScorer = { name: ge.scorer_name, days, age: formatAgeFull(ge.scorer_birth_date, ge.match_date), ageYears: years, opponent: ge.opponent, date: ge.match_date, competition: ge.competition };
          }
          if (ge.assist_birth_date && ge.match_date && ge.assist_player_id) {
            const days = calculateAgeDays(ge.assist_birth_date, ge.match_date);
            const years = calculateAgeAtDate(ge.assist_birth_date, ge.match_date);
            if (years < 15 || years > 50) continue;
            if (!youngestAssister || days < youngestAssister.days) youngestAssister = { name: ge.assist_name, days, age: formatAgeFull(ge.assist_birth_date, ge.match_date), ageYears: years, opponent: ge.opponent, date: ge.match_date, competition: ge.competition };
            if (!oldestAssister || days > oldestAssister.days) oldestAssister = { name: ge.assist_name, days, age: formatAgeFull(ge.assist_birth_date, ge.match_date), ageYears: years, opponent: ge.opponent, date: ge.match_date, competition: ge.competition };
          }
        }

        if (youngestScorer) ageRecords.push({ label: 'Youngest Scorer', value: youngestScorer.ageYears, detail: `${youngestScorer.name} (${youngestScorer.age}) vs ${youngestScorer.opponent}`, player: youngestScorer.name, isFromFm: true });
        if (oldestScorer) ageRecords.push({ label: 'Oldest Scorer', value: oldestScorer.ageYears, detail: `${oldestScorer.name} (${oldestScorer.age}) vs ${oldestScorer.opponent}`, player: oldestScorer.name, isFromFm: true });
        if (youngestAssister) ageRecords.push({ label: 'Youngest Assister', value: youngestAssister.ageYears, detail: `${youngestAssister.name} (${youngestAssister.age}) vs ${youngestAssister.opponent}`, player: youngestAssister.name, isFromFm: true });
        if (oldestAssister) ageRecords.push({ label: 'Oldest Assister', value: oldestAssister.ageYears, detail: `${oldestAssister.name} (${oldestAssister.age}) vs ${oldestAssister.opponent}`, player: oldestAssister.name, isFromFm: true });
      }
    } catch (e) { console.error('[age-records]', e); }

    // Build FM stats lookup by player name
    const fmStatsMap: Record<string, { goals: number; assists: number; matches: number }> = {};
    fmPlayerStats.forEach((p: any) => {
      fmStatsMap[p.name] = { goals: Number(p.goals) || 0, assists: Number(p.assists) || 0, matches: Number(p.matches) || 0 };
    });

    // Build shirt number lookup from ANY DB entry for each player
    const shirtMap: Record<string, number> = {};
    historical.forEach(h => {
      if (h.shirt_number != null && h.player_name && !(h.player_name in shirtMap)) {
        shirtMap[h.player_name] = h.shirt_number;
      }
    });

    // Historical top scorers — DB value = real-world stats, FM gets ADDED on top
    const topScorers = historical.filter(h => h.category === 'top_scorer').map(h => {
      const fm = fmStatsMap[h.player_name];
      // If historical entry is a placeholder (no real value) but FM data exists, show FM detail
      const useFmDetail = fm && (!h.numeric_value || h.numeric_value === 0);
      return {
        name: h.player_name,
        goals: Number(h.numeric_value) + (fm?.goals || 0),
        realWorldGoals: Number(h.numeric_value),
        fmGoals: fm?.goals || 0,
        detail: useFmDetail ? `FM: ${fm.matches} matches` : h.detail,
        shirtNumber: shirtMap[h.player_name] || h.shirt_number,
        isFromFm: !!fm,
      };
    });
    // Add FM-only top scorers (no DB entry in this category)
    fmPlayerStats.filter(p => p.goals > 0).forEach(p => {
      if (!topScorers.find(ts => ts.name === p.name)) {
        topScorers.push({ name: p.name, goals: Number(p.goals) || 0, realWorldGoals: 0, fmGoals: Number(p.goals) || 0, detail: `FM: ${p.matches} matches`, shirtNumber: shirtMap[p.name] || null, isFromFm: true });
      }
    });
    topScorers.sort((a, b) => b.goals - a.goals);

    // Historical most appearances — same pattern
    const mostApps = historical.filter(h => h.category === 'most_appearances').map(h => {
      const fm = fmStatsMap[h.player_name];
      const useFmDetail = fm && (!h.numeric_value || h.numeric_value === 0);
      return {
        name: h.player_name,
        apps: Number(h.numeric_value) + (fm?.matches || 0),
        realWorldApps: Number(h.numeric_value),
        fmApps: fm?.matches || 0,
        detail: useFmDetail ? `FM: ${fm.goals}G ${fm.assists}A` : h.detail,
        shirtNumber: shirtMap[h.player_name] || h.shirt_number,
        isFromFm: !!fm,
      };
    });
    fmPlayerStats.forEach(p => {
      if (!mostApps.find(a => a.name === p.name)) {
        mostApps.push({ name: p.name, apps: Number(p.matches) || 0, realWorldApps: 0, fmApps: Number(p.matches) || 0, detail: `FM: ${p.goals}G ${p.assists}A`, shirtNumber: shirtMap[p.name] || null, isFromFm: true });
      }
    });
    mostApps.sort((a, b) => b.apps - a.apps);

    // Top assisters — same pattern as scorers
    const topAssisters = historical.filter(h => h.category === 'top_assister').map(h => {
      const fm = fmStatsMap[h.player_name];
      const useFmDetail = fm && (!h.numeric_value || h.numeric_value === 0);
      return {
        name: h.player_name,
        assists: Number(h.numeric_value) + (fm?.assists || 0),
        realWorldAssists: Number(h.numeric_value),
        fmAssists: fm?.assists || 0,
        detail: useFmDetail ? `FM: ${fm.matches} matches` : h.detail,
        shirtNumber: shirtMap[h.player_name] || h.shirt_number,
        isFromFm: !!fm,
      };
    });
    fmPlayerStats.filter(p => p.assists > 0).forEach(p => {
      if (!topAssisters.find(a => a.name === p.name)) {
        topAssisters.push({ name: p.name, assists: Number(p.assists) || 0, realWorldAssists: 0, fmAssists: Number(p.assists) || 0, detail: `FM: ${p.matches} matches`, shirtNumber: shirtMap[p.name] || null, isFromFm: true });
      }
    });
    topAssisters.sort((a, b) => b.assists - a.assists);

    // De-duplicate a list by player name, keeping the first occurrence. A
    // player can end up with more than one row in a category (e.g. a seeded
    // legend the user also added manually), which otherwise renders twice.
    const dedupeByName = <T extends { name: string }>(list: T[]): T[] => {
      const seen = new Set<string>();
      const out: T[] = [];
      for (const item of list) {
        if (seen.has(item.name)) continue;
        seen.add(item.name);
        out.push(item);
      }
      return out;
    };

    // Legends — enrich with stats from all categories
    const legends = dedupeByName(historical.filter(h => h.category === 'legend').map(h => {
      const fm = fmStatsMap[h.player_name];
      const rwGoalsEntry = historical.find(e => e.category === 'top_scorer' && e.player_name === h.player_name);
      const rwAppsEntry = historical.find(e => e.category === 'most_appearances' && e.player_name === h.player_name);
      const rwAssistsEntry = historical.find(e => e.category === 'top_assister' && e.player_name === h.player_name);
      return {
        name: h.player_name,
        detail: h.detail,
        shirtNumber: shirtMap[h.player_name] || h.shirt_number,
        isFromFm: false,
        goals: Number(rwGoalsEntry?.numeric_value || 0) + (fm?.goals || 0),
        assists: Number(rwAssistsEntry?.numeric_value || 0) + (fm?.assists || 0),
        apps: Number(rwAppsEntry?.numeric_value || 0) + (fm?.matches || 0),
      };
    }));

    // Leaderboard eligibility: a player needs at least MIN_APPS total
    // appearances (real-world + FM) to make the scorer / assister / apps lists.
    // Manually-added (real-world) players are always kept — they're intentional
    // historical entries, not the few-game FM noise the threshold targets.
    const MIN_APPS = 5;
    const appsByName: Record<string, number> = {};
    const manualPlayers = new Set<string>();
    historical
      .filter((h: any) => h.player_name && ['top_scorer', 'top_assister', 'most_appearances', 'legend'].includes(h.category))
      .forEach((h: any) => {
        manualPlayers.add(h.player_name);
        if (h.category === 'most_appearances') {
          appsByName[h.player_name] = (appsByName[h.player_name] || 0) + (Number(h.numeric_value) || 0);
        }
      });
    for (const [pname, fm] of Object.entries(fmStatsMap)) {
      appsByName[pname] = (appsByName[pname] || 0) + ((fm as any).matches || 0);
    }
    const meetsApps = (name: string) => manualPlayers.has(name) || (appsByName[name] || 0) >= MIN_APPS;
    // Sorted highest-first already, so dedupe keeps the best row per player.
    const eligScorers = dedupeByName(topScorers.filter((p) => meetsApps(p.name)));
    const eligAssisters = dedupeByName(topAssisters.filter((p) => meetsApps(p.name)));
    const eligApps = dedupeByName(mostApps.filter((p) => meetsApps(p.name)));

    res.json({
      teamName,
      founded: teamName === 'Maccabi Haifa' ? 1913 : null,
      totalTrophies: Object.values(trophies).reduce((acc, t) => acc + t.years.length + t.fmYears.length, 0),
      trophies,
      // Return top 20 + all above threshold for "Show More"
      topScorers: eligScorers.filter((p, i) => i < 20 || p.goals >= 50),
      totalScorers: eligScorers.length,
      mostAppearances: eligApps.filter((p, i) => i < 20 || p.apps >= 100),
      totalAppearances: eligApps.length,
      topAssisters: eligAssisters.filter((p, i) => i < 20 || p.assists >= 50),
      totalAssisters: eligAssisters.length,
      legends,
      records: [...records, ...ageRecords],
      ageRecords,
      fmSeasons: seasons.length,
      rawEntries: historical,
      fmPlayerStats: fmStatsMap,
      // Position + retired lookup from players table for ALL players (including historical)
      playerPositionMap: await (async () => {
        try {
          const allP = await db.all('SELECT name, position FROM players WHERE position IS NOT NULL') as any[];
          const map: Record<string, string> = {};
          allP.forEach((p: any) => { map[p.name] = p.position; });
          return map;
        } catch { return {}; }
      })(),
      playerRetiredMap: await (async () => {
        try {
          const allP = await db.all('SELECT name FROM players WHERE retired = 1') as any[];
          const map: Record<string, boolean> = {};
          allP.forEach((p: any) => { map[p.name] = true; });
          return map;
        } catch { return {}; }
      })(),
      playerBirthDateMap: await (async () => {
        try {
          const allP = await db.all('SELECT name, birth_date FROM players WHERE birth_date IS NOT NULL') as any[];
          const map: Record<string, string> = {};
          allP.forEach((p: any) => { map[p.name] = p.birth_date; });
          return map;
        } catch { return {}; }
      })(),
      // Debut/retirement ages per player
      ...await (async () => {
        if (!wantAllPlayers) return { allPlayers: [], goldenGeneration: [] };
        const debutRetireData: Record<string, { debutAge: number | null; debutDate: string | null; debutOpponent: string | null; lastMatchAge: number | null; lastMatchDate: string | null }> = {};
        try {
          if (seasonIds.length > 0) {
            const ph2 = seasonIds.map(() => '?').join(',');
            const firstLastMatches = await db.all(`
              SELECT p.name, p.birth_date,
                MIN(m.match_date) as first_match, MAX(m.match_date) as last_match,
                (SELECT m2.opponent FROM matches m2 JOIN match_player_stats mps2 ON mps2.match_id = m2.id WHERE mps2.player_id = p.id AND m2.season_id IN (${ph2}) AND m2.match_date IS NOT NULL ORDER BY m2.match_date ASC LIMIT 1) as debut_opponent
              FROM match_player_stats mps
              JOIN matches m ON mps.match_id = m.id
              JOIN players p ON mps.player_id = p.id
              WHERE m.season_id IN (${ph2}) AND p.birth_date IS NOT NULL AND m.match_date IS NOT NULL
              GROUP BY p.id
            `, ...seasonIds, ...seasonIds) as any[];
            for (const p of firstLastMatches) {
              debutRetireData[p.name] = {
                debutAge: p.first_match ? calculateAgeAtDate(p.birth_date, p.first_match) : null,
                debutDate: p.first_match,
                debutOpponent: p.debut_opponent,
                lastMatchAge: p.last_match ? calculateAgeAtDate(p.birth_date, p.last_match) : null,
                lastMatchDate: p.last_match,
              };
            }
          }
        } catch (e) { console.error('[debut-retire]', e); }

        // All players for search tab — enrich with real-world stats
        const allPlayers = fmPlayerStats.map((p: any) => {
          const rwGoals = historical.find(e => e.category === 'top_scorer' && e.player_name === p.name);
          const rwAssists = historical.find(e => e.category === 'top_assister' && e.player_name === p.name);
          const rwApps = historical.find(e => e.category === 'most_appearances' && e.player_name === p.name);
          return {
            name: p.name,
            playerId: p.player_id,
            position: p.position || null,
            retired: !!p.retired,
            birthDate: p.birth_date || null,
            secondaryPositions: p.secondary_positions || null,
            goals: p.goals,
            assists: p.assists,
            matches: p.matches,
            rwGoals: Number(rwGoals?.numeric_value) || 0,
            rwAssists: Number(rwAssists?.numeric_value) || 0,
            rwApps: Number(rwApps?.numeric_value) || 0,
            avgRating: p.avg_rating ? Number(p.avg_rating).toFixed(2) : null,
            shirtNumber: shirtMap[p.name] ?? null,
            signedFrom: p.signed_from || null,
            transferType: p.transfer_type || null,
            transferFee: p.transfer_fee || null,
            signedSeasonId: p.signed_season_id || null,
            leftTo: p.left_to || null,
            departureType: p.departure_type || null,
            departureFee: p.departure_fee || null,
            transferCount: Number(p.transfer_count) || 0,
            isYouth: Number(p.is_youth) > 0 || Number(p.youth_count) > 0,
            debutAge: debutRetireData[p.name]?.debutAge ?? null,
            debutDate: debutRetireData[p.name]?.debutDate ?? null,
            debutOpponent: debutRetireData[p.name]?.debutOpponent ?? null,
            lastMatchAge: debutRetireData[p.name]?.lastMatchAge ?? null,
            lastMatchDate: debutRetireData[p.name]?.lastMatchDate ?? null,
          };
        });

        // Golden Generation: birth-year cohorts among academy products
        const goldenGeneration = (() => {
          const youthPlayers = fmPlayerStats.filter((p: any) => Number(p.youth_count) > 0 && p.birth_date);
          const byYear: Record<number, { players: any[]; totalGoals: number; totalAssists: number; totalApps: number }> = {};
          for (const p of youthPlayers) {
            const year = parseInt(p.birth_date.split('-')[0]);
            if (!byYear[year]) byYear[year] = { players: [], totalGoals: 0, totalAssists: 0, totalApps: 0 };
            byYear[year].players.push({ name: p.name, goals: Number(p.goals), assists: Number(p.assists), matches: Number(p.matches) });
            byYear[year].totalGoals += Number(p.goals);
            byYear[year].totalAssists += Number(p.assists);
            byYear[year].totalApps += Number(p.matches);
          }
          return Object.entries(byYear)
            .map(([year, data]) => ({ birthYear: Number(year), ...data, playerCount: data.players.length }))
            .sort((a, b) => (b.totalGoals + b.totalAssists) - (a.totalGoals + a.totalAssists));
        })();

        return { allPlayers, goldenGeneration };
      })(),
      milestones: await (async () => {
        if (!wantMilestones || seasonIds.length === 0) return [];
        const ph2 = seasonIds.map(() => '?').join(',');
        const matchStats = await db.all(
          `SELECT p.name, p.id as player_id, m.opponent, m.match_date, m.goals_for, m.goals_against,
           s.name as season_name, mps.goals, mps.assists
           FROM match_player_stats mps
           JOIN players p ON mps.player_id = p.id
           JOIN matches m ON mps.match_id = m.id
           JOIN seasons s ON m.season_id = s.id
           WHERE m.season_id IN (${ph2})
           ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC`,
          ...seasonIds) as any[];
        const goalThresholds = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500];
        const assistThresholds = [25, 50, 75, 100, 150, 200, 300];
        const appThresholds = [50, 100, 150, 200, 250, 300, 400, 500];
        const contribThresholds = [50, 100, 150, 200, 300, 400, 500];
        const running: Record<number, { name: string; goals: number; assists: number; apps: number; nextG: number; nextA: number; nextApp: number; nextC: number }> = {};
        const milestones: { player: string; type: string; value: number; opponent: string; date: string; season: string; score: string }[] = [];
        for (const row of matchStats) {
          if (!running[row.player_id]) {
            running[row.player_id] = { name: row.name, goals: 0, assists: 0, apps: 0, nextG: 0, nextA: 0, nextApp: 0, nextC: 0 };
          }
          const r = running[row.player_id];
          r.goals += row.goals || 0;
          r.assists += row.assists || 0;
          r.apps += 1;
          const contrib = r.goals + r.assists;
          const score = `${row.goals_for}-${row.goals_against}`;
          while (r.nextG < goalThresholds.length && r.goals >= goalThresholds[r.nextG]) {
            milestones.push({ player: r.name, type: 'goal', value: goalThresholds[r.nextG], opponent: row.opponent, date: row.match_date, season: row.season_name, score });
            r.nextG++;
          }
          while (r.nextA < assistThresholds.length && r.assists >= assistThresholds[r.nextA]) {
            milestones.push({ player: r.name, type: 'assist', value: assistThresholds[r.nextA], opponent: row.opponent, date: row.match_date, season: row.season_name, score });
            r.nextA++;
          }
          while (r.nextApp < appThresholds.length && r.apps >= appThresholds[r.nextApp]) {
            milestones.push({ player: r.name, type: 'appearance', value: appThresholds[r.nextApp], opponent: row.opponent, date: row.match_date, season: row.season_name, score });
            r.nextApp++;
          }
          while (r.nextC < contribThresholds.length && contrib >= contribThresholds[r.nextC]) {
            milestones.push({ player: r.name, type: 'contribution', value: contribThresholds[r.nextC], opponent: row.opponent, date: row.match_date, season: row.season_name, score });
            r.nextC++;
          }
        }
        milestones.sort((a, b) => b.value - a.value || (a.date || '').localeCompare(b.date || ''));
        return milestones;
      })(),
    });
  } catch (error: any) {
    console.error('Error getting hall of fame:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get all matches for a specific player
app.get('/api/player-matches/:playerName', async (req, res) => {
  try {
    const playerName = decodeURIComponent(req.params.playerName);
    const matches = await db.all(
      `SELECT m.id, m.opponent, m.competition, m.match_date, m.goals_for, m.goals_against,
       m.possession, m.xg, s.name as season_name, m.season_id,
       mps.goals, mps.assists, mps.rating,
       p.position
       FROM match_player_stats mps
       JOIN players p ON mps.player_id = p.id
       JOIN matches m ON mps.match_id = m.id
       JOIN seasons s ON m.season_id = s.id
       WHERE p.name = ?
       ORDER BY m.match_date DESC, m.id DESC`,
      playerName
    ) as any[];
    res.json({ matches });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Split a player: create a new player and move selected match stats to them
// Diagnostic — returns every `players` row whose name LIKE %q%, plus
// per-row apps/goals/assists/photo/HoF-visibility so we can spot
// "invisible" duplicates that survived a UNIQUE(name) constraint due
// to trailing whitespace, case or unicode variants. `nameChars`
// prints the codepoints of the name column verbatim so RTL / zero-
// width joiner variants become obvious. Read-only.
app.get('/api/admin/lookup-players-by-name-like', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) return res.status(400).json({ error: 'q must be at least 2 characters' });
    const like = `%${q.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    const rows = (await db.all(
      `SELECT p.id, p.name, p.full_name, p.fm_id, p.position, p.shirt_number,
              p.retired, p.is_regen, p.nation,
              CAST((SELECT COUNT(DISTINCT match_id) FROM match_player_stats WHERE player_id = p.id) AS INTEGER) AS apps,
              CAST((SELECT COALESCE(SUM(goals), 0) FROM match_player_stats WHERE player_id = p.id) AS INTEGER) AS goals,
              CAST((SELECT COALESCE(SUM(assists), 0) FROM match_player_stats WHERE player_id = p.id) AS INTEGER) AS assists,
              (CASE WHEN EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id) THEN 1 ELSE 0 END) AS has_photo,
              (CASE WHEN EXISTS (SELECT 1 FROM hall_of_fame h WHERE h.player_name = p.name) THEN 1 ELSE 0 END) AS in_hof
         FROM players p
        WHERE LOWER(p.name) LIKE LOWER(?) ESCAPE '\\'
        ORDER BY p.name, p.id`,
      like,
    )) as any[];
    // Attach unicode codepoints of the name — makes trailing-space /
    // ZWJ / RTL-mark duplicates obvious in the response.
    const players = rows.map((r) => ({
      ...r,
      nameLength: String(r.name).length,
      nameCodepoints: Array.from(String(r.name)).map((c) => c.codePointAt(0)?.toString(16)),
    }));
    res.json({ q, count: players.length, players });
  } catch (err: any) {
    console.error('[lookup-players-by-name-like] failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// Merge two player rows into one — takes a keeper and a duplicate, moves
// every match_player_stats / match_goals / player_transfers / player_photos
// / player_name_resolutions row that points at the duplicate onto the
// keeper, then deletes the duplicate. Optional preferKeeperFields lets you
// pull columns from the duplicate onto the keeper when the keeper is null
// (default: keep whatever the keeper already had). previewOnly: true
// returns what would be moved without touching the DB.
// Retarget every "name-shaped" reference to a source player over to a
// target name inside an open transaction. Used by every merge / rename
// path so a single change to how we track name references (e.g. adding
// a new table) only needs to be made here.
//
// Handles three tables:
//  - hall_of_fame.player_name — no unique constraint, plain UPDATE
//  - player_name_resolutions.resolved_name — plain UPDATE
//  - player_save_full_names(save_id, player_name) — HAS a PRIMARY KEY
//    on (save_id, player_name), so a naive UPDATE errors on any save
//    that already has a row for the target name. We first delete the
//    colliding source rows (the target row is authoritative) and only
//    then rename what's left.
//
// Every operation is guarded so a single-table failure never blocks
// the merge, but errors go to console.warn instead of being silently
// swallowed — the old `.catch(() => undefined)` pattern hid every
// mistake and made "why did this row stay orphaned?" bugs
// undiagnosable from logs.
async function retargetPlayerNameAcrossTables(
  tx: { get: any; all: any; run: any },
  fromName: string,
  toName: string,
): Promise<void> {
  if (!fromName || !toName || fromName === toName) return;
  try {
    await tx.run('UPDATE hall_of_fame SET player_name = ? WHERE player_name = ?', toName, fromName);
  } catch (err: any) {
    console.warn('[retargetPlayerName] hall_of_fame update failed', { fromName, toName, err: err?.message ?? err });
  }
  try {
    await tx.run('UPDATE player_name_resolutions SET resolved_name = ? WHERE resolved_name = ?', toName, fromName);
  } catch (err: any) {
    console.warn('[retargetPlayerName] player_name_resolutions update failed', { fromName, toName, err: err?.message ?? err });
  }
  try {
    // Dedupe first — delete every source row whose save_id already has
    // a target row, so the UPDATE below can't hit the PK collision that
    // used to silently orphan the source row via .catch().
    await tx.run(
      `DELETE FROM player_save_full_names
         WHERE player_name = ?
           AND save_id IN (SELECT save_id FROM player_save_full_names WHERE player_name = ?)`,
      fromName, toName,
    );
    await tx.run('UPDATE player_save_full_names SET player_name = ? WHERE player_name = ?', toName, fromName);
  } catch (err: any) {
    console.warn('[retargetPlayerName] player_save_full_names update failed', { fromName, toName, err: err?.message ?? err });
  }
}

app.post('/api/admin/player-merge', async (req, res) => {
  try {
    const { keeperId, duplicateId, previewOnly } = req.body ?? {};
    const kId = Number(keeperId);
    const dId = Number(duplicateId);
    if (!Number.isInteger(kId) || !Number.isInteger(dId) || kId === dId) {
      return res.status(400).json({ error: 'keeperId and duplicateId must be distinct integers' });
    }
    const keeper = await db.get('SELECT id, name, full_name, fm_id, position, shirt_number, nation, second_nation FROM players WHERE id = ?', kId) as any;
    const dup = await db.get('SELECT id, name, full_name, fm_id, position, shirt_number, nation, second_nation FROM players WHERE id = ?', dId) as any;
    if (!keeper || !dup) return res.status(404).json({ error: 'keeper or duplicate not found' });

    // Preview: how many rows would move?
    const [apps, goals, assists, transfers, photos, resolutions] = await Promise.all([
      db.get('SELECT COUNT(*) AS n FROM match_player_stats WHERE player_id = ?', dId),
      db.get('SELECT COUNT(*) AS n FROM match_goals WHERE player_id = ?', dId).catch(() => ({ n: 0 })),
      db.get('SELECT COUNT(*) AS n FROM match_goals WHERE assist_player_id = ?', dId).catch(() => ({ n: 0 })),
      db.get('SELECT COUNT(*) AS n FROM player_transfers WHERE player_id = ?', dId).catch(() => ({ n: 0 })),
      db.get('SELECT COUNT(*) AS n FROM player_photos WHERE player_id = ?', dId).catch(() => ({ n: 0 })),
      db.get('SELECT COUNT(*) AS n FROM player_name_resolutions WHERE resolved_name = ?', dup.name).catch(() => ({ n: 0 })),
    ]) as any[];
    const preview = {
      keeper, duplicate: dup,
      wouldMove: {
        matchPlayerStats: Number(apps?.n) || 0,
        matchGoalsScored: Number(goals?.n) || 0,
        matchGoalsAssisted: Number(assists?.n) || 0,
        playerTransfers: Number(transfers?.n) || 0,
        playerPhotos: Number(photos?.n) || 0,
        nameResolutions: Number(resolutions?.n) || 0,
      },
    };
    if (previewOnly) return res.json({ previewOnly: true, ...preview });

    const result = await db.transaction(async (tx) => {
      // If the keeper AND the duplicate both have a match_player_stats row
      // for the same match, the UPDATE below would collide on (match_id,
      // player_id) UNIQUE. Delete the duplicate's row in that case — the
      // keeper's row is presumed correct.
      await tx.run(
        `DELETE FROM match_player_stats
          WHERE player_id = ? AND match_id IN (
            SELECT match_id FROM match_player_stats WHERE player_id = ?
          )`,
        dId, kId,
      );
      const r1 = await tx.run('UPDATE match_player_stats SET player_id = ? WHERE player_id = ?', kId, dId);
      const r2 = await tx.run('UPDATE match_goals SET player_id = ? WHERE player_id = ?', kId, dId).catch(() => ({ changes: 0 } as any));
      const r3 = await tx.run('UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ?', kId, dId).catch(() => ({ changes: 0 } as any));
      const r4 = await tx.run('UPDATE player_transfers SET player_id = ? WHERE player_id = ?', kId, dId).catch(() => ({ changes: 0 } as any));
      // Photos: keeper wins if both have one; otherwise move.
      const keeperHasPhoto = await tx.get('SELECT 1 AS x FROM player_photos WHERE player_id = ?', kId) as any;
      if (keeperHasPhoto) {
        await tx.run('DELETE FROM player_photos WHERE player_id = ?', dId).catch(() => undefined);
      } else {
        await tx.run('UPDATE player_photos SET player_id = ? WHERE player_id = ?', kId, dId).catch(() => undefined);
      }
      // Backfill null keeper columns from the duplicate before dropping it.
      const fields: Array<[string, any]> = [
        ['full_name', dup.full_name],
        ['fm_id', dup.fm_id],
        ['position', dup.position],
        ['shirt_number', dup.shirt_number],
        ['nation', dup.nation],
        ['second_nation', dup.second_nation],
      ];
      for (const [col, val] of fields) {
        if (val != null && (keeper as any)[col] == null) {
          await tx.run(`UPDATE players SET ${col} = ? WHERE id = ? AND ${col} IS NULL`, val, kId);
        }
      }
      // Retarget name-resolutions + player_save_full_names via the shared
      // helper (logs on failure instead of silently dropping). HoF is
      // handled manually below because this endpoint needs per-row
      // team_name-aware clash resolution the generic helper doesn't do.
      try {
        await tx.run('UPDATE player_name_resolutions SET resolved_name = ? WHERE resolved_name = ?', keeper.name, dup.name);
      } catch (err: any) {
        console.warn('[player-merge] player_name_resolutions update failed', { from: dup.name, to: keeper.name, err: err?.message ?? err });
      }
      try {
        await tx.run(
          `DELETE FROM player_save_full_names
             WHERE player_name = ?
               AND save_id IN (SELECT save_id FROM player_save_full_names WHERE player_name = ?)`,
          dup.name, keeper.name,
        );
        await tx.run('UPDATE player_save_full_names SET player_name = ? WHERE player_name = ?', keeper.name, dup.name);
      } catch (err: any) {
        console.warn('[player-merge] player_save_full_names update failed', { from: dup.name, to: keeper.name, err: err?.message ?? err });
      }
      // Rename Hall of Fame entries too, keyed on player_name, so a
      // future /api/players/<dup.name>/seasons doesn't re-materialise
      // the orphan row we're about to delete. Guarded by a unique-check
      // — if the keeper already has an HoF entry with the same
      // team_name the duplicate one is dropped instead of merged.
      try {
        const dupHof = await tx.all('SELECT id, team_name FROM hall_of_fame WHERE player_name = ?', dup.name) as Array<{ id: number; team_name: string | null }>;
        for (const h of dupHof) {
          const clash = await tx.get(
            'SELECT id FROM hall_of_fame WHERE player_name = ? AND COALESCE(team_name, \'\') = COALESCE(?, \'\')',
            keeper.name, h.team_name,
          ) as { id: number } | undefined;
          if (clash) {
            await tx.run('DELETE FROM hall_of_fame WHERE id = ?', h.id);
          } else {
            await tx.run('UPDATE hall_of_fame SET player_name = ? WHERE id = ?', keeper.name, h.id);
          }
        }
      } catch { /* HoF table may not exist on legacy DBs */ }
      await tx.run('DELETE FROM players WHERE id = ?', dId);
      return {
        matchesMoved: (r1 as any).changes || 0,
        goalsMoved: (r2 as any).changes || 0,
        assistsMoved: (r3 as any).changes || 0,
        transfersMoved: (r4 as any).changes || 0,
      };
    });
    console.log(`[player-merge] keeper=${kId} <- duplicate=${dId}: moved ${(result as any).matchesMoved} stats`);
    res.json({ success: true, ...(result as any), keeper, duplicate: dup });
  } catch (err: any) {
    console.error('[player-merge] failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// Bulk / conditional split. Takes a source player and a set of season
// conditions (each matches a season row by seasonNameLike + optional
// teamName); every match belonging to a matching season is moved from
// the source player to the target player. Optionally renames the
// source row at the end. Idempotent-ish: re-running with the same
// input on an already-split DB moves 0 rows because the seasons no
// longer contain any of the source's stats.
//
// Used to unwind an OCR merge like "Khalaili" that hid two different
// real players; the caller supplies the criteria that distinguish
// them (which seasons at which club belong to whom) rather than
// picking match_ids one at a time. --dry-run: pass previewOnly: true
// to see what would move without touching the DB.
app.post('/api/admin/player-split-conditional', async (req, res) => {
  try {
    const { sourceName, targetName, renameSourceTo, conditions, previewOnly } = req.body ?? {};
    if (!sourceName || !targetName || !Array.isArray(conditions) || conditions.length === 0) {
      return res.status(400).json({ error: 'sourceName, targetName and non-empty conditions[] are required' });
    }
    if (sourceName === targetName) {
      return res.status(400).json({ error: 'sourceName and targetName must differ' });
    }
    const source = await db.get('SELECT id FROM players WHERE name = ?', sourceName) as any;
    if (!source) return res.status(404).json({ error: `Source player "${sourceName}" not found` });

    // Build the season-id list from the caller's conditions. Each entry
    // is { seasonNameLike, teamName? }; we OR them together. teamName is
    // matched against BOTH seasons.team_name and its tenure's team_name
    // so a season whose per-row team_name was left null still gets
    // picked up if the tenure identifies the club.
    const seasonIds = new Set<number>();
    const conditionSummary: Array<{ pattern: string; team?: string; matched: number }> = [];
    for (const cond of conditions) {
      const pat: string = String(cond?.seasonNameLike ?? '').trim();
      const team: string = String(cond?.teamName ?? '').trim();
      if (!pat) continue;
      const like = `%${pat}%`;
      const rows = team
        ? (await db.all(
            `SELECT s.id FROM seasons s
             LEFT JOIN tenures t ON t.id = s.tenure_id
             WHERE s.name LIKE ?
               AND (s.team_name = ? OR t.team_name = ?)`,
            like, team, team,
          )) as { id: number }[]
        : (await db.all(`SELECT id FROM seasons WHERE name LIKE ?`, like)) as { id: number }[];
      for (const r of rows) seasonIds.add(Number(r.id));
      conditionSummary.push({ pattern: pat, team: team || undefined, matched: rows.length });
    }
    if (seasonIds.size === 0) {
      return res.status(400).json({
        error: 'No seasons matched the supplied conditions — nothing to move.',
        conditions: conditionSummary,
      });
    }

    // Which matches (of the SOURCE player) live in those seasons? A match
    // is only movable if the source actually has a match_player_stats row
    // in it — otherwise this call would create phantom target stats.
    const seasonIdPh = Array.from(seasonIds).map(() => '?').join(',');
    const matches = (await db.all(
      `SELECT DISTINCT m.id, m.match_date, m.opponent, m.season_id, s.name AS season_name
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       JOIN match_player_stats mps ON mps.match_id = m.id
       WHERE mps.player_id = ? AND m.season_id IN (${seasonIdPh})
       ORDER BY m.match_date`,
      source.id, ...seasonIds,
    )) as Array<{ id: number; match_date: string | null; opponent: string; season_id: number; season_name: string }>;

    if (previewOnly) {
      return res.json({
        previewOnly: true,
        sourceName, targetName, renameSourceTo: renameSourceTo || null,
        conditions: conditionSummary,
        seasonIds: [...seasonIds],
        wouldMove: matches.length,
        matches: matches.slice(0, 40),
      });
    }

    const result = await db.transaction(async (tx) => {
      // Create-or-get the target player row.
      let target = await tx.get('SELECT id FROM players WHERE name = ?', targetName) as any;
      if (!target) {
        await tx.run('INSERT INTO players (name) VALUES (?)', targetName);
        target = await tx.get('SELECT id FROM players WHERE name = ?', targetName) as any;
      }

      let moved = 0;
      let goalsMoved = 0;
      let assistsMoved = 0;
      for (const m of matches) {
        const r = await tx.run(
          'UPDATE match_player_stats SET player_id = ? WHERE player_id = ? AND match_id = ?',
          target.id, source.id, m.id,
        );
        moved += (r as any).changes || 0;
        try {
          const g = await tx.run(
            'UPDATE match_goals SET player_id = ? WHERE player_id = ? AND match_id = ?',
            target.id, source.id, m.id,
          );
          goalsMoved += (g as any).changes || 0;
          const a = await tx.run(
            'UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ? AND match_id = ?',
            target.id, source.id, m.id,
          );
          assistsMoved += (a as any).changes || 0;
        } catch { /* match_goals may not exist in older DBs */ }
      }

      // Optional: rename the surviving source row (typically to its full
      // name, so "Khalaili" becomes "Anan Khalaili" once split).
      let renamedTo: string | null = null;
      if (renameSourceTo && renameSourceTo !== sourceName) {
        const clash = await tx.get('SELECT id FROM players WHERE name = ? AND id != ?', renameSourceTo, source.id) as any;
        if (clash) {
          throw new Error(`Cannot rename source to "${renameSourceTo}" — that name is already taken by player id ${clash.id}.`);
        }
        await tx.run('UPDATE players SET name = ? WHERE id = ?', renameSourceTo, source.id);
        renamedTo = renameSourceTo;
      }

      return {
        sourceId: source.id,
        targetId: target.id,
        matchesMoved: moved,
        goalsMoved,
        assistsMoved,
        renamedSourceTo: renamedTo,
      };
    });

    console.log(`[player-split-conditional] "${sourceName}" → "${targetName}" moved ${(result as any).matchesMoved} rows across ${matches.length} matches`);
    res.json({ success: true, ...(result as any), conditions: conditionSummary });
  } catch (error: any) {
    console.error('[player-split-conditional] failed:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/player-split', async (req, res) => {
  try {
    const { originalPlayerName, newPlayerName, matchIdsToMove } = req.body;
    if (!originalPlayerName || !newPlayerName || !matchIdsToMove?.length) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    // Get original player id
    const origPlayer = await db.get('SELECT id FROM players WHERE name = ?', originalPlayerName) as any;
    if (!origPlayer) return res.status(404).json({ error: 'Original player not found' });

    const result = await db.transaction(async (tx) => {
      // Create or get the new player
      let newPlayer = await tx.get('SELECT id FROM players WHERE name = ?', newPlayerName) as any;
      if (!newPlayer) {
        await tx.run('INSERT INTO players (name) VALUES (?)', newPlayerName);
        newPlayer = await tx.get('SELECT id FROM players WHERE name = ?', newPlayerName) as any;
      }

      // Move match_player_stats for selected matches
      let movedCount = 0;
      for (const matchId of matchIdsToMove) {
        const r = await tx.run(
          'UPDATE match_player_stats SET player_id = ? WHERE player_id = ? AND match_id = ?',
          newPlayer.id, origPlayer.id, matchId
        );
        movedCount += (r as any).changes || 0;
      }

      // Also move match_goals entries for those matches
      try {
        for (const matchId of matchIdsToMove) {
          await tx.run(
            'UPDATE match_goals SET player_id = ? WHERE player_id = ? AND match_id = ?',
            newPlayer.id, origPlayer.id, matchId
          );
          await tx.run(
            'UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ? AND match_id = ?',
            newPlayer.id, origPlayer.id, matchId
          );
        }
      } catch (_) { /* match_goals might not exist */ }

      return { movedCount, newPlayerId: newPlayer.id };
    });

    console.log(`[player-split] Split "${originalPlayerName}" -> "${newPlayerName}", moved ${(result as any).movedCount} match stats for ${matchIdsToMove.length} matches (IDs: ${matchIdsToMove.join(', ')})`);
    res.json({ success: true, ...(result as any) });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// A player's individual matches (save-scoped) — used by the split UI so the
// user can pick which matches to move to a different player.
app.get('/api/players/:name/matches', async (req, res) => {
  const playerName = decodeURIComponent(req.params.name);
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;
  try {
    // Accept the display override too — same fallback as /seasons.
    let player = await db.get('SELECT id FROM players WHERE name = ?', playerName) as any;
    if (!player) player = await db.get('SELECT id FROM players WHERE full_name = ? LIMIT 1', playerName) as any;
    if (!player) return res.status(404).json({ error: 'Player not found' });
    // Cross-save mode always joins tenures + saves so each match row can
    // carry its own save context — the client uses it to label rows and
    // to hand off to the right save when a match is tapped.
    const saveScope = saveId
      ? 'JOIN tenures t ON s.tenure_id = t.id WHERE t.save_id = ? AND mps.player_id = ?'
      : 'JOIN tenures t ON s.tenure_id = t.id JOIN saves sv ON t.save_id = sv.id WHERE mps.player_id = ?';
    const params = saveId ? [saveId, player.id] : [player.id];
    const selectSave = saveId ? 't.save_id AS save_id, NULL AS save_name' : 't.save_id AS save_id, sv.name AS save_name';
    // Cross-save mode orders by upload time (m.created_at) so the most
    // recently PLAYED save floats to the top — in-game dates from
    // different saves live on parallel timelines, so a match_date sort
    // would happily surface a 2033 match from an old save above yesterday's
    // 2026 match in the current one. Within a save the tiebreak still
    // falls back to in-game date so matches read chronologically.
    // Single-save mode keeps the original in-game date sort.
    const orderBy = saveId
      ? "ORDER BY COALESCE(m.match_date, '9999-12-31') DESC, m.id DESC"
      : "ORDER BY m.created_at DESC, COALESCE(m.match_date, '9999-12-31') DESC, m.id DESC";
    const rows = await db.all(`
      SELECT m.id as match_id, m.match_date, m.opponent, m.competition, s.name as season_name,
        m.venue, m.goals_for, m.goals_against,
        mps.goals, mps.assists, mps.rating,
        ${selectSave}
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${saveScope}
      ${orderBy}
    `, ...params) as any[];
    res.json({
      matches: rows.map((r: any) => ({
        match_id: r.match_id,
        match_date: r.match_date ?? null,
        opponent: r.opponent,
        competition: r.competition,
        season_name: r.season_name,
        venue: r.venue ?? null,
        goals_for: r.goals_for != null ? Number(r.goals_for) : null,
        goals_against: r.goals_against != null ? Number(r.goals_against) : null,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        rating: r.rating != null && Number(r.rating) > 0 ? Number(r.rating) : null,
        save_id: r.save_id != null ? Number(r.save_id) : null,
        save_name: r.save_name ?? null,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Merge two players: move all stats from source to target, then delete source
app.post('/api/player-merge', async (req, res) => {
  try {
    const { sourcePlayerName, targetPlayerName } = req.body;
    if (!sourcePlayerName || !targetPlayerName) return res.status(400).json({ error: 'Missing fields' });

    const source = await db.get('SELECT id FROM players WHERE name = ?', sourcePlayerName) as any;
    const target = await db.get('SELECT id FROM players WHERE name = ?', targetPlayerName) as any;
    if (!source) return res.status(404).json({ error: 'Source player not found' });
    if (!target) return res.status(404).json({ error: 'Target player not found' });
    if (source.id === target.id) return res.status(400).json({ error: 'Source and target are the same player' });

    await db.transaction(async (tx) => {
      // Handle match_player_stats — merge duplicates for same match
      const sourceStats = await tx.all('SELECT * FROM match_player_stats WHERE player_id = ?', source.id) as any[];
      for (const ss of sourceStats) {
        const targetStat = await tx.get('SELECT * FROM match_player_stats WHERE player_id = ? AND match_id = ?', target.id, ss.match_id) as any;
        if (targetStat) {
          await tx.run(`UPDATE match_player_stats SET goals = goals + ?, assists = assists + ?, rating = CASE WHEN rating > 0 THEN rating ELSE ? END, yellow_cards = yellow_cards + ?, red_cards = red_cards + ? WHERE id = ?`,
            ss.goals, ss.assists, ss.rating, ss.yellow_cards, ss.red_cards, targetStat.id);
          await tx.run('DELETE FROM match_player_stats WHERE id = ?', ss.id);
        } else {
          await tx.run('UPDATE match_player_stats SET player_id = ? WHERE id = ?', target.id, ss.id);
        }
      }
      // Move match_goals (scorer and assist) — for matches where the target
      // already has goal events, delete the source's duplicates to avoid
      // double-counting (match_player_stats was already summed above).
      const sourceGoalMatchIds = await tx.all(
        'SELECT DISTINCT match_id FROM match_goals WHERE player_id = ?', source.id
      ) as any[];
      for (const row of sourceGoalMatchIds) {
        const targetHasGoals = await tx.get(
          'SELECT 1 FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, target.id
        );
        if (targetHasGoals) {
          await tx.run('DELETE FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, source.id);
        }
      }
      await tx.run('UPDATE match_goals SET player_id = ? WHERE player_id = ?', target.id, source.id);
      await tx.run('UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ?', target.id, source.id);
      // Move player_transfers
      await tx.run('UPDATE player_transfers SET player_id = ? WHERE player_id = ?', target.id, source.id);
      // Move player_photos: keep target's if it has one, otherwise move source's
      const targetHasPhoto = await tx.get('SELECT 1 AS x FROM player_photos WHERE player_id = ?', target.id).catch(() => undefined) as any;
      if (targetHasPhoto) {
        await tx.run('DELETE FROM player_photos WHERE player_id = ?', source.id).catch(() => undefined);
      } else {
        await tx.run('UPDATE player_photos SET player_id = ? WHERE player_id = ?', target.id, source.id).catch(() => undefined);
      }
      // Retarget name-shaped references (hall_of_fame + name resolutions
      // + per-save display names). Dedupes save_full_names before the
      // UPDATE so a target already recorded in the same save doesn't
      // silently orphan the source row.
      await retargetPlayerNameAcrossTables(tx, sourcePlayerName, targetPlayerName);
      // Delete source player
      await tx.run('DELETE FROM players WHERE id = ?', source.id);
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Merge two stadiums, from the Settings data tool. Delegates to the same
// implementation as /api/stadiums/merge so a merge made here is recorded as
// an alias too — without that, the OCR reading the old name simply recreated
// the ground the user had just folded away. Response shape is unchanged, the
// Settings UI reads `matchesUpdated`.
app.post('/api/stadium-merge', async (req, res) => {
  try {
    const { sourceStadiumName, targetStadiumName } = req.body;
    if (!sourceStadiumName || !targetStadiumName) return res.status(400).json({ error: 'Missing fields' });
    if (sourceStadiumName === targetStadiumName) return res.status(400).json({ error: 'Source and target are the same' });

    const matchCount = await db.get('SELECT COUNT(*) as c FROM matches WHERE stadium = ?', sourceStadiumName) as any;
    const stadiumRow = await db.get('SELECT id FROM stadiums WHERE name = ?', sourceStadiumName) as any;
    if (Number(matchCount?.c || 0) === 0 && !stadiumRow) {
      return res.status(404).json({ error: `Stadium "${sourceStadiumName}" not found` });
    }

    const matchesUpdated = await mergeStadiumNames(String(sourceStadiumName), String(targetStadiumName));
    res.json({ success: true, matchesUpdated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Rename a player and/or update position/retired status across the entire DB
app.post('/api/player-rename', async (req, res) => {
  try {
    const { oldName, newName, position, shirtNumber, retired, isYouth, signed_from, transfer_type, transfer_fee, signed_season_id, left_to, departure_type, departure_fee, birth_date, secondary_positions } = req.body;
    if (!oldName) return res.status(400).json({ error: 'Missing fields' });

    let player = await db.get('SELECT id FROM players WHERE name = ?', oldName) as any;
    if (!player) {
      // Create the player if they don't exist (e.g. historical HoF players)
      if (position || shirtNumber != null || retired !== undefined) {
        await db.run('INSERT INTO players (name, position, retired) VALUES (?, ?, ?)', oldName, position || null, retired ? 1 : 0);
        player = await db.get('SELECT id FROM players WHERE name = ?', oldName) as any;
      } else if (!newName) {
        return res.json({ success: true, skipped: true });
      } else {
        return res.status(404).json({ error: 'Player not found' });
      }
    }

    const finalName = newName || oldName;

    // Check if new name conflicts
    if (newName && newName !== oldName) {
      const existing = await db.get('SELECT id FROM players WHERE name = ? AND id != ?', newName, player.id) as any;
      if (existing) return res.status(409).json({ error: 'A player with that name already exists' });
    }

    await db.transaction(async (tx) => {
      if (newName && newName !== oldName) {
        await tx.run('UPDATE players SET name = ? WHERE id = ?', newName, player.id);
        await tx.run('UPDATE hall_of_fame SET player_name = ? WHERE player_name = ?', newName, oldName);
      }

      if (position) {
        await tx.run('UPDATE players SET position = ? WHERE id = ?', position, player.id);
      }

      if (retired !== undefined) {
        await tx.run('UPDATE players SET retired = ? WHERE id = ?', retired ? 1 : 0, player.id);
      }

      if (isYouth !== undefined) {
        try { await tx.run('UPDATE players SET is_youth = ? WHERE id = ?', isYouth ? 1 : 0, player.id); } catch (e: any) { console.error('[player-rename] is_youth update error:', e.message); }
      }

      if (signed_from !== undefined) await tx.run('UPDATE players SET signed_from = ? WHERE id = ?', signed_from || null, player.id);
      if (transfer_type !== undefined) await tx.run('UPDATE players SET transfer_type = ? WHERE id = ?', transfer_type || null, player.id);
      if (transfer_fee !== undefined) await tx.run('UPDATE players SET transfer_fee = ? WHERE id = ?', transfer_fee ?? null, player.id);
      if (signed_season_id !== undefined) await tx.run('UPDATE players SET signed_season_id = ? WHERE id = ?', signed_season_id ?? null, player.id);
      if (left_to !== undefined) await tx.run('UPDATE players SET left_to = ? WHERE id = ?', left_to || null, player.id);
      if (departure_type !== undefined) await tx.run('UPDATE players SET departure_type = ? WHERE id = ?', departure_type || null, player.id);
      if (departure_fee !== undefined) await tx.run('UPDATE players SET departure_fee = ? WHERE id = ?', departure_fee || null, player.id);

      if (birth_date !== undefined) {
        try { await tx.run('UPDATE players SET birth_date = ? WHERE id = ?', birth_date || null, player.id); } catch (e: any) { console.error('[player-rename] birth_date update error:', e.message); }
      }
      if (secondary_positions !== undefined) {
        try { await tx.run('UPDATE players SET secondary_positions = ? WHERE id = ?', secondary_positions || null, player.id); } catch (e: any) { console.error('[player-rename] secondary_positions update error:', e.message); }
      }

      if (shirtNumber != null) {
        await tx.run('UPDATE hall_of_fame SET shirt_number = ? WHERE player_name = ?', shirtNumber, finalName);
      }
    });

    // If the caller flipped `retired` on, celebrate. Dedupes per player id
    // so an accidental un-retire → re-retire won't fire twice.
    if (retired === true) {
      try {
        const { checkPlayerRetirementAndPush } = await import('./src/pushTriggers.js');
        await checkPlayerRetirementAndPush(db, player.id);
      } catch (err) {
        console.warn('[push] retirement trigger failed for player', player.id, err);
      }
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add custom Hall of Fame entry
app.post('/api/hall-of-fame/:teamName', async (req, res) => {
  const teamName = req.params.teamName;
  const { category, playerName, value, numericValue, detail, shirtNumber, isFromFm } = req.body;
  try {
    // Check if player already exists in this category - if so, update instead of duplicating
    if (playerName) {
      const existing = await db.get('SELECT id FROM hall_of_fame WHERE team_name = ? AND category = ? AND player_name = ?', teamName, category, playerName) as any;
      if (existing) {
        await db.run(
          'UPDATE hall_of_fame SET value = ?, numeric_value = ?, detail = ?, shirt_number = COALESCE(?, shirt_number), is_from_fm = ? WHERE id = ?',
          value, numericValue || 0, detail || null, shirtNumber ?? null, isFromFm ? 1 : 0, existing.id
        );
        // Propagate shirt_number across all categories for same player
        if (shirtNumber != null) {
          await db.run('UPDATE hall_of_fame SET shirt_number = ? WHERE team_name = ? AND player_name = ? AND (shirt_number IS NULL OR shirt_number != ?)',
            shirtNumber, teamName, playerName, shirtNumber);
        }
        res.json({ success: true, merged: true });
        return;
      }
    }
    const maxOrder = await db.get('SELECT MAX(sort_order) as max FROM hall_of_fame WHERE team_name = ? AND category = ?', teamName, category) as any;
    await db.run(
      'INSERT INTO hall_of_fame (team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      teamName, category, playerName || null, value, numericValue || 0, detail || null, shirtNumber ?? null, isFromFm ? 1 : 0, (maxOrder?.max || 0) + 1
    );
    // Propagate shirt_number across categories for same player
    if (playerName && shirtNumber != null) {
      await db.run('UPDATE hall_of_fame SET shirt_number = ? WHERE team_name = ? AND player_name = ? AND (shirt_number IS NULL OR shirt_number != ?)',
        shirtNumber, teamName, playerName, shirtNumber);
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Update Hall of Fame entry
app.put('/api/hall-of-fame/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
    const { playerName, value, numericValue, detail, shirtNumber, category } = req.body;
    await db.run(
      'UPDATE hall_of_fame SET player_name = ?, value = ?, numeric_value = ?, detail = ?, shirt_number = ?, category = ? WHERE id = ?',
      playerName || null, value, numericValue || 0, detail || null, shirtNumber ?? null, category, id
    );
    if (playerName && shirtNumber != null) {
      const entry = await db.get('SELECT team_name FROM hall_of_fame WHERE id = ?', id) as any;
      if (entry) {
        await db.run('UPDATE hall_of_fame SET shirt_number = ? WHERE team_name = ? AND player_name = ? AND id != ?',
          shirtNumber, entry.team_name, playerName, id);
      }
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Delete Hall of Fame entry
app.delete('/api/hall-of-fame/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
    await db.run('DELETE FROM hall_of_fame WHERE id = ?', id);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Reset all assists for a specific season (sets all player assists to 0)
app.post('/api/seasons/:id/reset-assists', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
  try {
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE match_player_stats SET assists = 0
         WHERE match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
        seasonId
      );
      await tx.run(
        `UPDATE match_goals SET assist_player_id = NULL
         WHERE match_id IN (SELECT id FROM matches WHERE season_id = ?)`,
        seasonId
      );
    });
    console.log(`[reset-assists] Reset all assists for season ${seasonId}`);
    res.json({ success: true, message: `All assists reset for season ${seasonId}` });
  } catch (error: any) {
    console.error('Error resetting assists:', error);
    res.status(500).json({ error: error.message });
  }
});

// Fix duplicate assists: clear assist_player_id from match_goals where it was manually added,
// since assists are tracked via match_player_stats only
app.post('/api/fix-duplicate-assists', async (req, res) => {
  try {
    // For each match, compare: the assist count in match_player_stats vs assist_player_id entries in match_goals
    // If match_goals has assist_player_id set AND the player's match_player_stats.assists already accounts for it,
    // that means the assist was double-counted. Clear the match_goals.assist_player_id.
    const allGoalsWithAssists = await db.all(`
      SELECT mg.id, mg.match_id, mg.assist_player_id, p.name as assist_name
      FROM match_goals mg
      JOIN players p ON mg.assist_player_id = p.id
      WHERE mg.assist_player_id IS NOT NULL
    `) as any[];

    let clearedCount = 0;
    // Group by match_id + assist_player_id
    const matchAssistMap: Record<string, { goalIds: number[]; matchId: number; playerId: number; playerName: string }> = {};
    for (const g of allGoalsWithAssists) {
      const key = `${g.match_id}-${g.assist_player_id}`;
      if (!matchAssistMap[key]) matchAssistMap[key] = { goalIds: [], matchId: g.match_id, playerId: g.assist_player_id, playerName: g.assist_name };
      matchAssistMap[key].goalIds.push(g.id);
    }

    for (const entry of Object.values(matchAssistMap)) {
      // Get the "official" assist count from match_player_stats
      const mps = await db.get(
        'SELECT assists FROM match_player_stats WHERE match_id = ? AND player_id = ?',
        entry.matchId, entry.playerId
      ) as any;
      const officialAssists = mps?.assists || 0;
      const goalEventAssists = entry.goalIds.length;

      // If goal_events has more assists than player_stats, the extras were manually added and caused duplication
      // Clear ALL assist_player_id for this player in this match (player_stats is the source of truth)
      if (goalEventAssists > 0 && officialAssists >= goalEventAssists) {
        // Both sources have the same assists - this means they were double-counted
        // Clear the goal_events assist references since player_stats is authoritative
        for (const gId of entry.goalIds) {
          await db.run('UPDATE match_goals SET assist_player_id = NULL WHERE id = ?', gId);
          clearedCount++;
        }
      }
    }

    console.log(`[fix-assists] Cleared ${clearedCount} duplicate assist references from match_goals`);
    res.json({ success: true, clearedCount, message: `Cleared ${clearedCount} duplicate assist references` });
  } catch (error: any) {
    console.error('Error fixing assists:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get all seasons
app.get('/api/seasons', async (req, res) => {
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;
  try {
    let seasons: any[];
    if (saveId) {
      // Primary: seasons attached to this save via tenure.
      const linked = await db.all(`SELECT se.* FROM seasons se JOIN tenures t ON se.tenure_id = t.id WHERE t.save_id = ?`, saveId) as any[];
      // Safety net: pick up orphan seasons (no tenure_id) that match the save's team_name.
      // Without this, a season created when the save had no tenure becomes invisible to the seasons-by-save endpoint
      // (the click handlers and "SEASON" nav fall over when this list is empty).
      const save = await db.get('SELECT t.team_name FROM saves s LEFT JOIN tenures t ON t.id = s.current_tenure_id WHERE s.id = ?', saveId) as any;
      let orphans: any[] = [];
      if (save?.team_name) {
        orphans = await db.all('SELECT * FROM seasons WHERE tenure_id IS NULL AND team_name = ?', save.team_name) as any[];
      }
      const seen = new Set<number>();
      seasons = [];
      for (const row of [...linked, ...orphans]) {
        if (!seen.has(row.id)) { seen.add(row.id); seasons.push(row); }
      }
      seasons.sort(compareSeasonsDesc);
    } else {
      seasons = await db.all("SELECT * FROM seasons") as any[];
      seasons.sort(compareSeasonsDesc);
    }
    res.json(seasons);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: full opponent-count breakdown for a single season's Ligat Ha'Al
// Flags opponents that have a non-standard meeting count (not 2 or 4).
app.get('/api/admin/season-league-opponent-breakdown', async (req, res) => {
  try {
    const seasonIdRaw = req.query.season_id as string | undefined;
    const seasonName = req.query.season_name as string | undefined;
    let season: any;
    if (seasonIdRaw) {
      season = await db.get('SELECT * FROM seasons WHERE id = ?', Number(seasonIdRaw));
    } else if (seasonName) {
      season = await db.get('SELECT * FROM seasons WHERE name = ?', seasonName);
    } else {
      return res.status(400).json({ error: 'season_id or season_name required' });
    }
    if (!season) return res.status(404).json({ error: 'season not found' });
    const matches: any[] = await db.all(
      "SELECT id, opponent, match_date, venue, goals_for, goals_against FROM matches WHERE season_id = ? AND competition = ? ORDER BY COALESCE(match_date, '9999-12-31')",
      season.id, "Ligat Ha'Al"
    );
    // Group by opponent
    const byOpp: Record<string, any[]> = {};
    matches.forEach((m: any) => {
      if (!byOpp[m.opponent]) byOpp[m.opponent] = [];
      byOpp[m.opponent].push({
        id: m.id,
        date: m.match_date,
        venue: m.venue,
        score: `${m.goals_for}-${m.goals_against}`,
      });
    });
    const opponents = Object.entries(byOpp).map(([name, ms]) => {
      const homes = ms.filter((m: any) => m.venue === 'home').length;
      const aways = ms.filter((m: any) => m.venue === 'away').length;
      const count = ms.length;
      const expectedTop6 = 4;
      const expectedBottom8 = 2;
      const isStandardCount = count === expectedTop6 || count === expectedBottom8;
      const flag = !isStandardCount ? (count < expectedBottom8 ? 'BELOW_MIN' : count === 3 ? 'ODD_THREE' : 'OTHER') : null;
      return { name, count, homes, aways, flag, matches: ms };
    }).sort((a, b) => (a.flag ? 0 : 1) - (b.flag ? 0 : 1) || b.count - a.count);
    const expectedTotal = 36;
    const anomalies = opponents.filter(o => o.flag);
    res.json({
      season: { id: season.id, name: season.name, team_name: season.team_name },
      competition: "Ligat Ha'Al",
      total_matches: matches.length,
      expected_total: expectedTotal,
      diff_from_expected: matches.length - expectedTotal,
      distinct_opponents: opponents.length,
      anomaly_count: anomalies.length,
      anomalies,
      all_opponents: opponents,
    });
  } catch (error: any) {
    console.error('Error computing league opponent breakdown:', error);
    res.status(500).json({ error: error.message });
  }
});

// Admin: drill-down into the anomalous competitions — return each match with
// "suspect" flags. The strongest signal for Ligat Ha'Al is an opponent that
// appears 3+ times (you play every opponent twice, so the third match is
// almost certainly a mis-categorised cup/European game).
app.get('/api/admin/match-count-anomaly-details', async (_req, res) => {
  try {
    // Find anomalous (season_id, competition) pairs using the dynamic resolver
    const grouped: any[] = await db.all(`
      SELECT m.season_id, s.name AS season_name, s.team_name, m.competition, COUNT(*) AS match_count
      FROM matches m
      JOIN seasons s ON s.id = m.season_id
      GROUP BY m.season_id, s.name, s.team_name, m.competition
    `);
    const anomalous: any[] = [];
    for (const g of grouped) {
      let max: number | null = null;
      if (g.competition === "Ligat Ha'Al") {
        max = await resolveLigatHaAlMaxForSeason(g.season_id, g.team_name);
      } else if (STATIC_MAX_MATCHES[g.competition] != null) {
        max = STATIC_MAX_MATCHES[g.competition];
      }
      if (max != null && Number(g.match_count) > max) {
        anomalous.push({ ...g, max_allowed: max });
      }
    }

    // For each anomalous bucket, pull all matches and also every match in
    // the season (so we can look for duplicate opponents across competitions).
    const result: any[] = [];
    for (const bucket of anomalous) {
      const compMatches: any[] = await db.all(
        'SELECT id, match_date, opponent, competition, goals_for, goals_against, venue FROM matches WHERE season_id = ? AND competition = ? ORDER BY COALESCE(match_date, \'9999-12-31\'), id',
        bucket.season_id, bucket.competition
      );
      const allSeasonMatches: any[] = await db.all(
        'SELECT id, match_date, opponent, competition FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, \'9999-12-31\'), id',
        bucket.season_id
      );
      // Count opponent occurrences WITHIN this competition
      const oppCountInComp: Record<string, number> = {};
      compMatches.forEach((m: any) => {
        oppCountInComp[m.opponent] = (oppCountInComp[m.opponent] || 0) + 1;
      });
      // Count opponent occurrences across the whole season (for context)
      const oppCountInSeason: Record<string, number> = {};
      allSeasonMatches.forEach((m: any) => {
        oppCountInSeason[m.opponent] = (oppCountInSeason[m.opponent] || 0) + 1;
      });
      const annotated = compMatches.map((m: any) => {
        const inCompCount = oppCountInComp[m.opponent];
        const inSeasonCount = oppCountInSeason[m.opponent];
        // In Ligat Ha'Al you face each opponent at most twice (regular season)
        // or up to 3 times once playoff split is included, never 4.
        const suspect =
          (bucket.competition === "Ligat Ha'Al" && inCompCount >= 4) ||
          (bucket.competition !== "Ligat Ha'Al" && inCompCount >= 3);
        return {
          id: m.id,
          match_date: m.match_date,
          opponent: m.opponent,
          score: `${m.goals_for}-${m.goals_against}`,
          venue: m.venue,
          opponent_in_competition: inCompCount,
          opponent_in_season: inSeasonCount,
          suspect,
        };
      });
      result.push({
        season_id: bucket.season_id,
        season_name: bucket.season_name,
        competition: bucket.competition,
        match_count: Number(bucket.match_count),
        max_allowed: bucket.max_allowed,
        excess: Number(bucket.match_count) - bucket.max_allowed,
        suspect_count: annotated.filter((a: any) => a.suspect).length,
        matches: annotated,
      });
    }
    res.json({ anomalies: result });
  } catch (error: any) {
    console.error('Error computing match count anomaly details:', error);
    res.status(500).json({ error: error.message });
  }
});

// Admin: dump full match details for a list of match ids
app.get('/api/admin/match-details', async (req, res) => {
  try {
    const idsParam = (req.query.ids as string) || '';
    const ids = idsParam.split(',').map(s => Number(s.trim())).filter(n => !isNaN(n));
    if (ids.length === 0) return res.status(400).json({ error: 'ids query param required (comma-separated)' });
    const placeholders = ids.map(() => '?').join(',');
    const matches: any[] = await db.all(
      `SELECT m.*, s.name AS season_name FROM matches m JOIN seasons s ON s.id = m.season_id WHERE m.id IN (${placeholders}) ORDER BY m.match_date`,
      ...ids
    );
    // Attach player stats for each match
    const result = [];
    for (const m of matches) {
      const playerStats: any[] = await db.all(
        `SELECT mps.*, p.name FROM match_player_stats mps JOIN players p ON p.id = mps.player_id WHERE mps.match_id = ? ORDER BY (mps.goals + mps.assists) DESC, mps.rating DESC`,
        m.id
      );
      const scorers = playerStats.filter((p: any) => (p.goals || 0) > 0).map((p: any) => `${p.name} x${p.goals}`);
      const assisters = playerStats.filter((p: any) => (p.assists || 0) > 0).map((p: any) => `${p.name} x${p.assists}`);
      const yellowCards = playerStats.filter((p: any) => (p.yellow_cards || 0) > 0).map((p: any) => p.name);
      const redCards = playerStats.filter((p: any) => (p.red_cards || 0) > 0).map((p: any) => p.name);
      result.push({
        id: m.id,
        season_name: m.season_name,
        match_date: m.match_date,
        competition: m.competition,
        opponent: m.opponent,
        venue: m.venue,
        score: `${m.goals_for}-${m.goals_against}`,
        result: m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D',
        opponent_manager: m.opponent_manager,
        opponent_formation: m.opponent_formation,
        possession: m.possession,
        xg: m.xg,
        oppda: m.oppda,
        total_shots: m.total_shots,
        shots_on_target: m.shots_on_target,
        shot_conversion: m.shot_conversion,
        pass_accuracy: m.pass_accuracy,
        clear_cut_chances: m.clear_cut_chances,
        corners: m.corners,
        fouls: m.fouls,
        offsides: m.offsides,
        penalties_scored: m.penalties_scored,
        penalties_won: m.penalties_won,
        own_goals: m.own_goals,
        scorers,
        assisters,
        yellow_cards: yellowCards,
        red_cards: redCards,
        player_count: playerStats.length,
      });
    }
    res.json({ matches: result });
  } catch (error: any) {
    console.error('Error fetching match details:', error);
    res.status(500).json({ error: error.message });
  }
});

// Admin: reclassify a match's competition only, without touching any other fields.
// Used for fixing OCR mis-categorisations.
app.post('/api/admin/reclassify-match', async (req, res) => {
  try {
    const { match_id, competition } = req.body || {};
    if (!match_id || !competition) {
      return res.status(400).json({ error: 'match_id and competition are required' });
    }
    const existing = await db.get('SELECT id, competition, opponent, match_date, season_id FROM matches WHERE id = ?', match_id);
    if (!existing) return res.status(404).json({ error: 'match not found' });
    await db.run('UPDATE matches SET competition = ? WHERE id = ?', competition, match_id);
    // Sync season_competitions: add the new competition if not already present,
    // and remove the old competition if no matches remain in it for this season.
    await syncSeasonCompetitionsAfterReclassify(existing.season_id, existing.competition, competition);
    const updated = await db.get('SELECT id, competition, opponent, match_date FROM matches WHERE id = ?', match_id);
    res.json({ before: existing, after: updated });
  } catch (error: any) {
    console.error('Error reclassifying match:', error);
    res.status(500).json({ error: error.message });
  }
});

// Admin: recompute season_competitions from the actual matches table.
// Useful after a bulk reclassify to sync the list.
// Admin: list matches that never got an opponent_formation. Useful for
// spotting screenshots the OCR couldn't parse the shape from and matches
// that were added manually without the formation field filled in.
// Optional ?saveId= narrows to a single save.
app.get('/api/admin/matches-missing-formation', async (req, res) => {
  try {
    const saveIdRaw = req.query.saveId;
    const saveId = saveIdRaw ? Number(saveIdRaw) : null;
    const params: any[] = [];
    let where = "(m.opponent_formation IS NULL OR TRIM(m.opponent_formation) = '')";
    if (saveId) {
      where += ' AND sv.id = ?';
      params.push(saveId);
    }
    const rows = await db.all(
      `SELECT m.id, m.match_date, m.venue, m.competition, m.opponent,
              m.goals_for, m.goals_against,
              s.id AS season_id, s.name AS season_name,
              sv.id AS save_id, sv.name AS save_name
         FROM matches m
         JOIN seasons s ON s.id = m.season_id
         JOIN tenures t ON t.id = s.tenure_id
         JOIN saves sv ON sv.id = t.save_id
        WHERE ${where}
        ORDER BY sv.name, s.created_at, COALESCE(m.match_date, '9999-12-31'), m.id`,
      ...params,
    ) as any[];
    res.json({
      total: rows.length,
      saveId: saveId ?? null,
      matches: rows,
    });
  } catch (err: any) {
    console.error('[missing-formation] error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Same data as /api/admin/matches-missing-formation but rendered as a styled
// HTML page grouped by save → season, so the user can glance at it in a
// browser without a JSON viewer.
app.get('/api/admin/matches-missing-formation.html', async (_req, res) => {
  try {
    const rows = await db.all(
      `SELECT m.id, m.match_date, m.venue, m.competition, m.opponent,
              m.goals_for, m.goals_against,
              s.id AS season_id, s.name AS season_name,
              sv.id AS save_id, sv.name AS save_name,
              t.team_name AS save_team, t.team_color AS save_color
         FROM matches m
         JOIN seasons s ON s.id = m.season_id
         JOIN tenures t ON t.id = s.tenure_id
         JOIN saves sv ON sv.id = t.save_id
        WHERE (m.opponent_formation IS NULL OR TRIM(m.opponent_formation) = '')
        ORDER BY sv.name, s.created_at, COALESCE(m.match_date, '9999-12-31'), m.id`,
    ) as any[];
    const escape = (v: any) => String(v ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string
    ));
    const byBucket = new Map<string, any[]>();
    for (const r of rows) {
      const key = `${r.save_id}::${r.season_id}`;
      if (!byBucket.has(key)) byBucket.set(key, []);
      byBucket.get(key)!.push(r);
    }
    const sections: string[] = [];
    for (const [key, matches] of byBucket) {
      const first = matches[0];
      const color = first.save_color || '#3b6ff5';
      sections.push(`
        <section class="save-block">
          <header style="border-left:6px solid ${escape(color)};">
            <h2>${escape(first.save_name)} <small>· ${escape(first.save_team ?? '')}</small></h2>
            <h3>${escape(first.season_name)} <span class="pill">${matches.length} missing</span></h3>
          </header>
          <table>
            <thead><tr><th>#</th><th>Date</th><th>Venue</th><th>Competition</th><th>Opponent</th><th>Score</th></tr></thead>
            <tbody>
              ${matches.map((m) => `
                <tr>
                  <td class="num">${m.id}</td>
                  <td>${escape(m.match_date ?? '—')}</td>
                  <td>${escape(m.venue ?? '—')}</td>
                  <td>${escape(m.competition ?? '—')}</td>
                  <td>${escape(m.opponent ?? '—')}</td>
                  <td class="num">${m.goals_for}–${m.goals_against}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </section>
      `);
    }
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Matches missing opponent formation</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #0a0e14; color: #e6ecff; margin: 0; padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .top { max-width: 900px; margin: 0 auto 20px; }
  .top p { color: #9aa3b8; margin: 4px 0 0; }
  .save-block { max-width: 900px; margin: 0 auto 24px; background: #12121c; border-radius: 12px; overflow: hidden; }
  .save-block header { padding: 14px 18px; background: #1a1d2b; }
  .save-block h2 { margin: 0; font-size: 15px; letter-spacing: .04em; text-transform: uppercase; color: #9aa3b8; }
  .save-block h2 small { font-weight: 500; text-transform: none; letter-spacing: 0; color: #6b7385; }
  .save-block h3 { margin: 6px 0 0; font-size: 18px; color: #f3f4f6; display: flex; gap: 12px; align-items: baseline; }
  .pill { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; background: rgba(239, 68, 68, .18); color: #fca5a5; padding: 3px 10px; border-radius: 999px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 10px 14px; text-align: left; border-top: 1px solid rgba(148, 163, 184, .1); }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: #6b7385; font-weight: 700; background: #14162152; }
  td.num { font-variant-numeric: tabular-nums; color: #cbd5e1; }
  .empty { max-width: 900px; margin: 40px auto; text-align: center; color: #34d399; font-size: 18px; }
</style></head><body>
  <div class="top">
    <h1>Matches missing opponent formation</h1>
    <p>Total: <b>${rows.length}</b> match${rows.length === 1 ? '' : 'es'} across ${byBucket.size} season${byBucket.size === 1 ? '' : 's'}.</p>
  </div>
  ${rows.length === 0 ? '<div class="empty">🎉 Every match has an opponent formation on file.</div>' : sections.join('')}
</body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err: any) {
    console.error('[missing-formation.html] error:', err.message);
    res.status(500).send(`<pre>${String(err.message).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`);
  }
});

app.post('/api/admin/resync-season-competitions', async (_req, res) => {
  try {
    const seasons: any[] = await db.all('SELECT id, name FROM seasons');
    const results: any[] = [];
    for (const s of seasons) {
      const existing: any[] = await db.all('SELECT competition FROM season_competitions WHERE season_id = ?', s.id);
      const existingSet = new Set(existing.map((r: any) => r.competition));
      const actual: any[] = await db.all('SELECT DISTINCT competition FROM matches WHERE season_id = ?', s.id);
      const actualSet = new Set(actual.map((r: any) => r.competition));
      const toAdd: string[] = [];
      const toRemove: string[] = [];
      for (const c of actualSet) if (!existingSet.has(c)) toAdd.push(c);
      for (const c of existingSet) if (!actualSet.has(c)) toRemove.push(c);
      for (const c of toAdd) {
        await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', s.id, c);
      }
      for (const c of toRemove) {
        await db.run('DELETE FROM season_competitions WHERE season_id = ? AND competition = ?', s.id, c);
      }
      if (toAdd.length > 0 || toRemove.length > 0) {
        results.push({ season_id: s.id, season_name: s.name, added: toAdd, removed: toRemove });
      }
    }
    res.json({ updated_seasons: results.length, details: results });
  } catch (error: any) {
    console.error('Error resyncing season_competitions:', error);
    res.status(500).json({ error: error.message });
  }
});

// Helper: keep season_competitions in sync when a match is reclassified.
// Adds the destination competition if it isn't already listed for the season,
// and removes the source competition if it's now orphaned (no matches AND no
// trophies remain for it in this season — a trophy without matches is a
// legitimate user record we must preserve).
async function syncSeasonCompetitionsAfterReclassify(seasonId: number, oldComp: string, newComp: string) {
  if (!seasonId || oldComp === newComp) return;
  try {
    // Add the new competition if it isn't listed yet for this season
    const existingNew = await db.get('SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, newComp) as any;
    if (!existingNew) {
      await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, newComp);
    }
    await removeCompetitionIfOrphan(seasonId, oldComp);
  } catch (e) {
    console.error('[syncSeasonCompetitionsAfterReclassify] failed:', e);
  }
}

// Helper: drop a season_competitions row if it has zero backing matches AND
// zero trophies. Used after match delete / reclassify so an OCR-misclassified
// match that gets fixed or removed doesn't leave a stray competition on the
// season (e.g. Ligat Ha'Al lingering on a Leicester season). A trophy alone
// keeps the entry — the user explicitly recorded a result.
async function removeCompetitionIfOrphan(seasonId: number, competition: string) {
  if (!seasonId || !competition) return;
  try {
    const matchCount = await db.get('SELECT COUNT(*) AS c FROM matches WHERE season_id = ? AND competition = ?', seasonId, competition) as any;
    if (matchCount && Number(matchCount.c) > 0) return;
    const trophyCount = await db.get('SELECT COUNT(*) AS c FROM season_trophies WHERE season_id = ? AND competition = ?', seasonId, competition) as any;
    if (trophyCount && Number(trophyCount.c) > 0) return;
    await db.run('DELETE FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, competition);
  } catch (e) {
    console.error('[removeCompetitionIfOrphan] failed:', e);
  }
}

// Admin: one-shot batch reclassify for the 6 OCR mis-categorised Ligat Ha'Al → State Cup matches
// identified on 2026-04-11. Hit this once and it will update all of them.
app.post('/api/admin/reclassify-state-cup-batch-2026', async (_req, res) => {
  try {
    const updates = [
      { match_id: 430, competition: 'State Cup', expected_opponent: 'Bnei Tira' },
      { match_id: 447, competition: 'State Cup', expected_opponent: 'Maccabi Jaffa' },
      { match_id: 409, competition: 'State Cup', expected_opponent: 'Hapoel Petah Tikva' },
      { match_id: 394, competition: 'State Cup', expected_opponent: 'Hapoel Tel Aviv' },
      { match_id: 263, competition: 'State Cup', expected_opponent: 'Hapoel Jerusalem' },
      { match_id: 364, competition: 'State Cup', expected_opponent: 'Bnei Sakhnin' },
    ];
    const results: any[] = [];
    for (const u of updates) {
      const existing = await db.get('SELECT id, competition, opponent, match_date, season_id FROM matches WHERE id = ?', u.match_id);
      if (!existing) {
        results.push({ match_id: u.match_id, status: 'NOT_FOUND' });
        continue;
      }
      if (existing.opponent !== u.expected_opponent) {
        results.push({
          match_id: u.match_id,
          status: 'OPPONENT_MISMATCH',
          expected: u.expected_opponent,
          found: existing.opponent,
        });
        continue;
      }
      if (existing.competition === u.competition) {
        results.push({ match_id: u.match_id, status: 'ALREADY_UPDATED', current: existing });
        continue;
      }
      await db.run('UPDATE matches SET competition = ? WHERE id = ?', u.competition, u.match_id);
      await syncSeasonCompetitionsAfterReclassify(existing.season_id, existing.competition, u.competition);
      const updated = await db.get('SELECT id, competition, opponent, match_date FROM matches WHERE id = ?', u.match_id);
      results.push({ match_id: u.match_id, status: 'UPDATED', before: existing, after: updated });
    }
    res.json({ results });
  } catch (error: any) {
    console.error('Error running batch reclassify:', error);
    res.status(500).json({ error: error.message });
  }
});

// Static per-season max match counts for competitions that don't have a split
// playoff format. Ligat Ha'Al is handled dynamically (36 for top-6, 33 for
// bottom-8) — see resolveMaxMatchesForLeague() below.
const STATIC_MAX_MATCHES: Record<string, number> = {
  'State Cup': 10,
  'Toto Cup': 10,
  'Super Cup': 3,
  'Champions League': 20,
  'Europa League': 20,
  'Conference League': 20,
  'CL Qualifiers': 10,
  'EL Qualifiers': 10,
  'ECL Qualifiers': 10,
  // Top-5 European leagues — full round-robins, no playoff split
  'Premier League': 38,
  'La Liga': 38,
  'Serie A': 38,
  'Bundesliga': 34,
  'Ligue 1': 34,
};

// Resolve the league max for a specific season. For Ligat Ha'Al, if the user
// finished the season in the bottom-8 (playoff relegation), the max is 33,
// otherwise 36 (playoff championship). We detect the position from the most
// recent league-table snapshot for that season; if there's no snapshot yet we
// default to the best case (36).
async function resolveLigatHaAlMaxForSeason(seasonId: number, userTeamName: string | null): Promise<number> {
  const defaultMax = 36;
  if (!userTeamName) return defaultMax;
  try {
    // Main-league scope only: the Playoff split lives in the Israeli league,
    // not in UEFA tables, so a CL/EL/ECL snapshot must not be consulted.
    const snap = await db.get(
      'SELECT id FROM league_table_snapshots WHERE season_id = ? AND competition IS NULL ORDER BY matches_played_at_upload DESC, uploaded_at DESC LIMIT 1',
      seasonId
    ) as any;
    if (!snap) return defaultMax;
    const entry = await db.get(
      'SELECT position FROM league_table_entries WHERE snapshot_id = ? AND team_name = ?',
      snap.id, userTeamName
    ) as any;
    if (!entry) return defaultMax;
    // Top-6 playoff championship → 36 matches. Bottom-8 → 33 matches.
    return Number(entry.position) <= 6 ? 36 : 33;
  } catch (_e) {
    return defaultMax;
  }
}

// Admin: find seasons/competitions where the number of matches exceeds the realistic maximum
app.get('/api/admin/match-count-anomalies', async (_req, res) => {
  try {
    const rows: any[] = await db.all(`
      SELECT m.season_id, s.name AS season_name, s.team_name, m.competition, COUNT(*) AS match_count
      FROM matches m
      JOIN seasons s ON s.id = m.season_id
      GROUP BY m.season_id, s.name, s.team_name, m.competition
      ORDER BY s.name DESC, m.competition
    `);
    const anomalies: any[] = [];
    for (const r of rows) {
      const count = Number(r.match_count);
      let max: number | null = null;
      if (r.competition === "Ligat Ha'Al") {
        max = await resolveLigatHaAlMaxForSeason(r.season_id, r.team_name);
      } else if (STATIC_MAX_MATCHES[r.competition] != null) {
        max = STATIC_MAX_MATCHES[r.competition];
      }
      if (max == null) {
        anomalies.push({ ...r, match_count: count, max_allowed: null, excess: null, unknown_competition: true });
      } else if (count > max) {
        anomalies.push({ ...r, match_count: count, max_allowed: max, excess: count - max });
      }
    }
    res.json({
      limits: { ...STATIC_MAX_MATCHES, "Ligat Ha'Al": '36 (top-6) / 33 (bottom-8) — dynamic' },
      anomaly_count: anomalies.length,
      anomalies,
    });
  } catch (error: any) {
    console.error('Error computing match count anomalies:', error);
    res.status(500).json({ error: error.message });
  }
});

// Players who appear in any match within this save but are missing key
// metadata — position, shirt number, birth date, or transfer history. Drives
// the top-bar "!" alert on V10. Retired players are excluded since their
// record is already considered closed.
app.get('/api/saves/:saveId/players-missing-data', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isInteger(saveId)) return res.status(400).json({ error: 'Invalid saveId' });
  try {
    const tenures: any[] = await db.all('SELECT team_name FROM tenures WHERE save_id = ?', saveId);
    const teamNames: string[] = tenures.map((t: any) => t.team_name).filter(Boolean);
    // The current tenure's team_name may differ from the historical tenure
    // rows — include it so Hall-of-Fame lookups match consistently.
    try {
      const curTenure = (await db.get(
        'SELECT t.team_name FROM tenures t JOIN saves s ON s.current_tenure_id = t.id WHERE s.id = ?', saveId,
      )) as any;
      if (curTenure?.team_name && !teamNames.includes(curTenure.team_name)) teamNames.push(curTenure.team_name);
    } catch { /* best-effort */ }

    // Players who appear in this save's matches.
    const rows: any[] = await db.all(`
      SELECT p.id, p.name, p.position, p.shirt_number, p.birth_date, p.is_youth, p.alerts_muted,
        CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) AS apps,
        CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) AS goals,
        CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) AS assists,
        CAST((SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id) AS INTEGER) AS transfer_count,
        CAST((SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth') AS INTEGER) AS youth_count
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON m.id = mps.match_id
      JOIN seasons se ON se.id = m.season_id
      JOIN tenures t ON t.id = se.tenure_id
      WHERE t.save_id = ? AND COALESCE(p.retired, 0) = 0
      GROUP BY p.id, p.name, p.position, p.shirt_number, p.birth_date, p.is_youth, p.alerts_muted
    `, saveId);

    // Manually-added past players — Hall-of-Fame entries for the save's team(s)
    // with no tracked matches. LEFT JOIN players so a legend that only exists
    // in the Hall of Fame (no players row yet) still surfaces; their position /
    // birth date come back null and are flagged accordingly.
    let pastRows: any[] = [];
    if (teamNames.length > 0) {
      const ph = teamNames.map(() => '?').join(',');
      pastRows = await db.all(`
        SELECT DISTINCT h.player_name AS name, p.id AS id, p.position, p.shirt_number, p.birth_date, p.is_youth, p.alerts_muted,
          0 AS apps, 0 AS goals, 0 AS assists,
          CAST(COALESCE((SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id), 0) AS INTEGER) AS transfer_count,
          CAST(COALESCE((SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth'), 0) AS INTEGER) AS youth_count
        FROM hall_of_fame h
        LEFT JOIN players p ON p.name = h.player_name
        WHERE h.player_name IS NOT NULL AND h.team_name IN (${ph})
          AND COALESCE(p.retired, 0) = 0
      `, ...teamNames);
    }

    // Shirt numbers are stored on hall_of_fame (keyed by player_name), not on
    // the players table, so resolve each player's number from the Hall of Fame
    // of the save's team(s) — exactly how every display surface reads it.
    const hofShirtByName: Record<string, number> = {};
    if (teamNames.length > 0) {
      const hofRows: any[] = await db.all(
        `SELECT player_name, shirt_number FROM hall_of_fame
         WHERE shirt_number IS NOT NULL AND player_name IS NOT NULL
           AND team_name IN (${teamNames.map(() => '?').join(',')})
         ORDER BY id ASC`,
        ...teamNames
      );
      for (const h of hofRows) {
        if (!(h.player_name in hofShirtByName)) hofShirtByName[h.player_name] = Number(h.shirt_number);
      }
    }

    // De-dup by name — a Hall-of-Fame player may have no players row (null id),
    // so name (unique in the players table) is the reliable key here.
    const matchNames = new Set(rows.map((r: any) => r.name));
    const allRows = [...rows, ...pastRows.filter((r: any) => !matchNames.has(r.name))];

    const players = allRows
      .map((r: any) => ({
        id: r.id,
        name: r.name,
        position: r.position ?? null,
        // shirt_number 0 is a deliberate "no number" — keep it (only null is missing).
        shirt_number: r.shirt_number ?? hofShirtByName[r.name] ?? null,
        birth_date: r.birth_date ?? null,
        apps: Number(r.apps) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        transfer_count: Number(r.transfer_count) || 0,
        // Academy products legitimately have no transfer record, so they must
        // not be flagged for "missing transfers".
        is_youth: Number(r.is_youth) > 0 || Number(r.youth_count) > 0,
        // Muted players still appear in the list (so they can be un-muted) but
        // are excluded from the badge count on the client.
        muted: Number(r.alerts_muted) > 0,
      }))
      .map((p) => {
        const missing: string[] = [];
        if (!p.position) missing.push('position');
        if (p.shirt_number == null) missing.push('shirt');
        if (!p.birth_date) missing.push('birthDate');
        // Transfers only apply to the active squad — a historical/manual legend
        // (no tracked apps) isn't expected to have a transfer record.
        if (p.transfer_count === 0 && !p.is_youth && p.apps > 0) missing.push('transfers');
        return { ...p, missing };
      })
      .filter((p) => p.missing.length > 0)
      .sort((a, b) => b.apps - a.apps || a.name.localeCompare(b.name));
    res.json({ players });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Mute / un-mute a player in the missing-data alerts. By name so it also works
// for Hall-of-Fame legends that don't have a players row yet (one is created).
app.post('/api/players/:name/mute-alerts', async (req, res) => {
  const playerName = decodeURIComponent(req.params.name);
  const muted = req.body && req.body.muted ? 1 : 0;
  try {
    await db.run(
      db.isPg ? 'INSERT INTO players (name) VALUES (?) ON CONFLICT (name) DO NOTHING' : 'INSERT OR IGNORE INTO players (name) VALUES (?)',
      playerName);
    await db.run('UPDATE players SET alerts_muted = ? WHERE name = ?', muted, playerName);
    res.json({ success: true, muted: muted === 1 });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: initialize the full schema on the Neon PostgreSQL database.
// Safe to run on an empty or existing DB — all statements use IF NOT EXISTS.
// Must be called before any sync/push when pointing at a fresh Neon project.
// Usage: POST /api/admin/init-neon-schema
app.post('/api/admin/init-neon-schema', async (_req, res) => {
  if (!process.env.DATABASE_URL) {
    return res.status(400).json({ error: 'DATABASE_URL not set' });
  }
  try {
    const pgDb = await initPgDb();
    pgDb.close();
    res.json({ success: true, message: 'Neon schema initialized successfully' });
  } catch (err: any) {
    console.error('[init-neon-schema] Error:', err);
    res.status(500).json({ error: err.message, detail: err.detail || null });
  }
});

// Admin: one-time backup of local SQLite hall_of_fame table to Neon PostgreSQL.
// Creates the table on Neon if missing, upserts every row preserving IDs, and
// advances the id sequence so future SERIAL inserts don't collide. Idempotent.
// Usage: POST /api/admin/backup-hall-of-fame-to-neon
app.post('/api/admin/backup-hall-of-fame-to-neon', async (_req, res) => {
  try {
    if (!process.env.DATABASE_URL) {
      return res.status(400).json({ error: 'DATABASE_URL not set — no Neon target configured' });
    }
    if (db.isPg) {
      return res.status(400).json({
        error: 'Current primary DB is already PostgreSQL. This script reads from SQLite.',
      });
    }

    // Read every row from the local SQLite hall_of_fame table
    const rows = await db.all('SELECT * FROM hall_of_fame ORDER BY id') as any[];
    console.log(`[hof-backup] Read ${rows.length} row(s) from SQLite hall_of_fame`);

    if (rows.length === 0) {
      return res.json({
        success: true,
        message: 'SQLite hall_of_fame is empty — nothing to back up',
        sqlite_rows: 0,
      });
    }

    // Connect to Neon directly (independent from the background sync pool)
    const { Pool } = await import('pg');
    let connectionString = process.env.DATABASE_URL!;
    connectionString = connectionString.replace(/[&?]channel_binding=[^&]*/g, '');
    const pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
    });

    const startTime = Date.now();
    let insertedCount = 0;
    let updatedCount = 0;
    let neonBeforeCount = 0;
    let neonAfterCount = 0;

    const client = await pool.connect();
    try {
      // Ensure the table exists on Neon with a schema matching the SQLite version
      await client.query(`
        CREATE TABLE IF NOT EXISTS hall_of_fame (
          id SERIAL PRIMARY KEY,
          team_name TEXT NOT NULL,
          category TEXT NOT NULL,
          player_name TEXT,
          value TEXT,
          numeric_value INTEGER DEFAULT 0,
          detail TEXT,
          shirt_number INTEGER,
          is_from_fm INTEGER DEFAULT 0,
          sort_order INTEGER DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await client.query('CREATE INDEX IF NOT EXISTS idx_hof_team_name ON hall_of_fame(team_name)');

      // Capture pre-backup row count for the report
      const beforeResult = await client.query('SELECT COUNT(*)::int AS count FROM hall_of_fame');
      neonBeforeCount = beforeResult.rows[0]?.count ?? 0;

      // SQLite has loose typing — coerce all integer columns to proper JS numbers
      // before passing to Postgres, which is strict about INTEGER columns.
      const toInt = (v: any): number | null => {
        if (v === null || v === undefined) return null;
        if (typeof v === 'boolean') return v ? 1 : 0;
        const n = parseInt(String(v), 10);
        return isNaN(n) ? null : n;
      };

      // Upsert every SQLite row, preserving IDs. xmax=0 ⇒ this call inserted a new row.
      await client.query('BEGIN');

      for (const row of rows) {
        const result = await client.query(
          `INSERT INTO hall_of_fame
             (id, team_name, category, player_name, value, numeric_value, detail, shirt_number, is_from_fm, sort_order, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, COALESCE($11::timestamp, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO UPDATE SET
             team_name = EXCLUDED.team_name,
             category = EXCLUDED.category,
             player_name = EXCLUDED.player_name,
             value = EXCLUDED.value,
             numeric_value = EXCLUDED.numeric_value,
             detail = EXCLUDED.detail,
             shirt_number = EXCLUDED.shirt_number,
             is_from_fm = EXCLUDED.is_from_fm,
             sort_order = EXCLUDED.sort_order
           RETURNING (xmax = 0) AS is_insert`,
          [
            toInt(row.id),
            row.team_name,
            row.category,
            row.player_name ?? null,
            row.value ?? null,
            toInt(row.numeric_value) ?? 0,
            row.detail ?? null,
            toInt(row.shirt_number),
            toInt(row.is_from_fm) ?? 0,
            toInt(row.sort_order) ?? 0,
            row.created_at ?? null,
          ]
        );
        if (result.rows[0]?.is_insert) insertedCount++;
        else updatedCount++;
      }

      // Advance the SERIAL sequence past the largest backed-up ID so that future
      // auto-generated inserts won't collide with existing rows
      await client.query(
        `SELECT setval(
           pg_get_serial_sequence('hall_of_fame','id'),
           GREATEST((SELECT COALESCE(MAX(id), 0) FROM hall_of_fame), 1),
           true
         )`
      );

      await client.query('COMMIT');

      const afterResult = await client.query('SELECT COUNT(*)::int AS count FROM hall_of_fame');
      neonAfterCount = afterResult.rows[0]?.count ?? 0;
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
      await pool.end();
    }

    const elapsedMs = Date.now() - startTime;
    console.log(`[hof-backup] Done in ${elapsedMs}ms — inserted=${insertedCount}, updated=${updatedCount}`);

    res.json({
      success: true,
      elapsed_ms: elapsedMs,
      sqlite_rows: rows.length,
      neon_before_count: neonBeforeCount,
      neon_after_count: neonAfterCount,
      inserted: insertedCount,
      updated: updatedCount,
    });
  } catch (err: any) {
    console.error('[hof-backup] Error:', err);
    res.status(500).json({
      error: err.message || 'Unknown error',
      detail: err.detail || null,
      hint: err.hint || null,
    });
  }
});

// Create a new season
app.post('/api/seasons', async (req, res) => {
  try {
    const { name, team_name, team_color, tenureId, league_name } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const result = await db.run(
      'INSERT INTO seasons (name, team_name, team_color, tenure_id, league_name) VALUES (?, ?, ?, ?, ?)',
      name, team_name || null, team_color || null, tenureId || null, league_name || null
    );
    const created = await db.get('SELECT * FROM seasons WHERE id = ?', result.lastInsertRowid) as any;
    res.json(created || { id: result.lastInsertRowid, name, team_name: team_name || null, team_color: team_color || null, tenure_id: tenureId || null, league_name: league_name || null });
  } catch (error: any) {
    console.error('Error creating season in DB:', error);
    res.status(500).json({ error: `Failed to create season: ${error.message}` });
  }
});

// Get stats for a specific season
/* ──────────────────────────────────────────────────────────────────────────
   GET /api/seasons/:id/lineups

   The per-match XIs, split out of /api/seasons/:id/stats so the first paint
   of a save doesn't carry them. Returns a { matchId: rows[] } map rather
   than a list, because every caller merges it back onto a match it already
   has. Same row shape the stats route embedded, so the merge is a straight
   assignment.

   Deliberately NOT competition-filtered: it's a lookup table keyed by match
   id, so a caller that filtered its matches just finds fewer keys.
   ────────────────────────────────────────────────────────────────────── */
app.get('/api/seasons/:id/lineups', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });

    const rows = await db.all(
      `SELECT mps.match_id, mps.player_id, p.name, mps.goals, mps.assists,
              mps.rating, mps.yellow_cards, mps.red_cards
       FROM match_player_stats mps
       JOIN players p ON mps.player_id = p.id
       JOIN matches m ON mps.match_id = m.id
       WHERE m.season_id = ?`,
      seasonId,
    ) as any[];

    const lineups: Record<number, any[]> = {};
    for (const r of rows) {
      (lineups[r.match_id] ??= []).push({
        player_id: r.player_id,
        name: r.name,
        goals: r.goals,
        assists: r.assists,
        rating: r.rating || 0,
        yellow_cards: r.yellow_cards || 0,
        red_cards: r.red_cards || 0,
      });
    }
    res.json({ lineups });
  } catch (e: any) {
    console.error('season lineups:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/seasons/:id/stats', async (req, res) => {
  try {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
  const competition = req.query.competition as string;
  // The per-match lineups (matches[].player_stats) are by far the biggest
  // thing this route returns — the full XI repeated for every match, which
  // outgrows the rest of the payload as a season fills up. The Dashboard,
  // the match list and the squad never read them; the Stats tab, the match
  // sheet and the Monthly Summary do. They come from
  // GET /api/seasons/:id/lineups now, so the first paint doesn't wait on
  // them. ?include=lineups keeps the old single-request shape for anything
  // that wants it (the CSV export, a curl, a future caller).
  const wantLineups = String(req.query.include ?? '')
    .split(',')
    .map((s) => s.trim())
    .includes('lineups');
  console.log(`[stats] Fetching stats for season=${seasonId}, competition=${competition || 'All'}, lineups=${wantLineups}`);

  let matchesQuery = 'SELECT * FROM matches WHERE season_id = ?';
  let matchParams: any[] = [seasonId];

  if (competition && competition !== 'All') {
    matchesQuery += ' AND competition = ?';
    matchParams.push(competition);
  }
  matchesQuery += " ORDER BY COALESCE(match_date, '9999-12-31') ASC, id ASC";

  let mpsQuery = `
    SELECT mps.*, p.name, m.competition
    FROM match_player_stats mps
    JOIN players p ON mps.player_id = p.id
    JOIN matches m ON mps.match_id = m.id
    WHERE m.season_id = ?
  `;
  let mpsParams: any[] = [seasonId];

  if (competition && competition !== 'All') {
    mpsQuery += ' AND m.competition = ?';
    mpsParams.push(competition);
  }
  mpsQuery += " ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC";

  // Run the matches lookup, the player-stats join, and the players-meta
  // fetch in parallel — they're independent and used to be awaited one
  // after the other for no real reason. Scope the players query to those
  // who actually appeared this season so we don't full-scan the table.
  const playersMetaQuery = `
    SELECT p.id, p.position, p.birth_date, p.secondary_positions, p.shirt_number, p.is_youth,
      p.nation, p.second_nation, p.full_name, p.fm_id, p.is_regen,
      (SELECT COUNT(*) FROM player_transfers pt WHERE pt.player_id = p.id AND pt.transfer_type = 'Youth') AS youth_tx,
      (CASE WHEN EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id) THEN 1 ELSE 0 END) AS has_photo
    FROM players p
    WHERE p.id IN (
      SELECT DISTINCT mps.player_id
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      WHERE m.season_id = ?
    )
  `;
  const playersMetaFallbackQuery = `
    SELECT id, position FROM players
    WHERE id IN (
      SELECT DISTINCT mps.player_id
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      WHERE m.season_id = ?
    )
  `;

  const [matches, matchPlayerStats, playersMeta] = await Promise.all([
    db.all(matchesQuery, ...matchParams),
    db.all(mpsQuery, ...mpsParams),
    db.all(playersMetaQuery, seasonId).catch(async () =>
      // birth_date / secondary_positions are migration columns that may not
      // exist on older DBs — fall back to the minimal projection.
      db.all(playersMetaFallbackQuery, seasonId).catch(() => [] as any[]),
    ),
  ]) as [any[], any[], any[]];

  console.log(`[stats] Found ${matches.length} matches`);
  console.log(`[stats] Found ${matchPlayerStats.length} player stat entries`);

  // playersMeta is already fetched above (in parallel with matches /
  // match_player_stats), and scoped to players who actually appeared this
  // season. Just unpack it into the lookup maps the rest of the handler
  // expects.
  let playerPositions: Record<number, string | null> = {};
  let playerBirthDates: Record<number, string | null> = {};
  let playerSecondaryPositions: Record<number, string | null> = {};
  let playerShirtNumbers: Record<number, number | null> = {};
  let playerNations: Record<number, string | null> = {};
  let playerSecondNations: Record<number, string | null> = {};
  // Youth-academy membership: the is_youth flag OR any 'Youth' transfer (matches
  // how the player profile resolves it). Drives the Academy stats section.
  let playerYouth: Record<number, boolean> = {};
  // Extras the Squad list uses to grade completeness (missing-data
  // badge / banner). Regens skip a couple of the checks — see
  // src/v2/lib/playerCompleteness.ts.
  let playerFullNames: Record<number, string | null> = {};
  let playerFmIds: Record<number, number | null> = {};
  let playerIsRegen: Record<number, number | null> = {};
  let playerHasPhoto: Record<number, boolean> = {};
  for (const p of playersMeta as any[]) {
    playerPositions[p.id] = p.position || null;
    playerBirthDates[p.id] = p.birth_date || null;
    playerSecondaryPositions[p.id] = p.secondary_positions || null;
    playerShirtNumbers[p.id] = p.shirt_number != null ? Number(p.shirt_number) : null;
    playerNations[p.id] = p.nation || null;
    playerSecondNations[p.id] = p.second_nation || null;
    playerYouth[p.id] = Number(p.is_youth) > 0 || Number(p.youth_tx) > 0;
    playerFullNames[p.id] = p.full_name || null;
    playerFmIds[p.id] = p.fm_id != null ? Number(p.fm_id) : null;
    playerIsRegen[p.id] = p.is_regen != null ? Number(p.is_regen) : null;
    playerHasPhoto[p.id] = Number(p.has_photo) > 0;
  }

  // Calculate overall team stats
  let totalPossession = 0, totalXg = 0, totalOppda = 0, totalShotConv = 0;
  let goalsFor = 0, goalsAgainst = 0;
  let advancedGoalsFor = 0;
  let totalYellowCards = 0, totalRedCards = 0;
  let totalShotsOnTarget = 0, totalShots = 0;
  let totalPenaltiesWon = 0, totalPenaltiesScored = 0;
  let totalCorners = 0, totalFouls = 0;
  let totalCrossesCompleted = 0, totalCrossesTotal = 0;
  let totalClearCutChances = 0, totalPassAccuracy = 0;
  let totalWoodwork = 0, totalFinalThirdPasses = 0, totalOffsides = 0, totalOwnGoals = 0;
  let advancedMatchCount = 0;
  // Per-stat counters: only count matches where the stat is non-zero (except fouls & offsides which always count)
  let countPossession = 0, countXg = 0, countOppda = 0, countShotConv = 0;
  let countCorners = 0, countClearCutChances = 0, countPassAccuracy = 0;
  let countWoodwork = 0, countFinalThirdPasses = 0;

  matches.forEach((m: any) => {
    goalsFor += m.goals_for;
    goalsAgainst += m.goals_against;
    totalOwnGoals += (m.own_goals || 0);

    // Only include matches with advanced stats in average calculations
    if (m.has_advanced_stats && m.has_advanced_stats !== 0) {
      advancedMatchCount++;
      advancedGoalsFor += m.goals_for;

      // For fouls and offsides: always count (even when 0)
      totalFouls += (m.fouls || 0);
      totalOffsides += (m.offsides || 0);

      // For all other stats: only include in average when non-zero
      if (m.possession) { totalPossession += m.possession; countPossession++; }
      if (m.xg) { totalXg += m.xg; countXg++; }
      if (m.oppda) { totalOppda += m.oppda; countOppda++; }
      if (m.shot_conversion) { totalShotConv += m.shot_conversion; countShotConv++; }
      if (m.shots_on_target) { totalShotsOnTarget += m.shots_on_target; }
      if (m.total_shots) { totalShots += m.total_shots; }
      totalPenaltiesWon += (m.penalties_won || 0);
      totalPenaltiesScored += (m.penalties_scored || 0);
      if (m.corners) { totalCorners += m.corners; countCorners++; }
      if (m.crosses_completed) { totalCrossesCompleted += m.crosses_completed; }
      if (m.crosses_total) { totalCrossesTotal += m.crosses_total; }
      if (m.clear_cut_chances) { totalClearCutChances += m.clear_cut_chances; countClearCutChances++; }
      if (m.pass_accuracy) { totalPassAccuracy += m.pass_accuracy; countPassAccuracy++; }
      if (m.woodwork) { totalWoodwork += m.woodwork; countWoodwork++; }
      if (m.final_third_passes) { totalFinalThirdPasses += m.final_third_passes; countFinalThirdPasses++; }
    }
  });

  matchPlayerStats.forEach((mps: any) => {
    totalYellowCards += (mps.yellow_cards || 0);
    totalRedCards += (mps.red_cards || 0);
  });

  const matchCount = matches.length;
  const teamStats = matchCount > 0 ? {
    average_possession: countPossession > 0 ? (totalPossession / countPossession).toFixed(1) : '0.0',
    xg: countXg > 0 ? (totalXg / countXg).toFixed(2) : '0.00',
    oppda: countOppda > 0 ? (totalOppda / countOppda).toFixed(2) : '0.00',
    shot_conversion: totalShots > 0 ? ((advancedGoalsFor / totalShots) * 100).toFixed(1) : '0.0',
    goals_for: goalsFor,
    goals_against: goalsAgainst,
    matches_played: matchCount,
    total_yellow_cards: totalYellowCards,
    total_red_cards: totalRedCards,
    shots_on_target_pct: totalShots > 0 ? ((totalShotsOnTarget / totalShots) * 100).toFixed(1) : null,
    total_shots_on_target: totalShotsOnTarget,
    total_shots: totalShots,
    penalties_scored: totalPenaltiesScored,
    penalties_won: totalPenaltiesWon,
    avg_corners: countCorners > 0 ? (totalCorners / countCorners).toFixed(1) : '0.0',
    avg_fouls: advancedMatchCount > 0 ? (totalFouls / advancedMatchCount).toFixed(1) : '0.0',
    crossing_accuracy: totalCrossesTotal > 0 ? ((totalCrossesCompleted / totalCrossesTotal) * 100).toFixed(1) : null,
    total_crosses_completed: totalCrossesCompleted,
    total_crosses_total: totalCrossesTotal,
    avg_clear_cut_chances: countClearCutChances > 0 ? (totalClearCutChances / countClearCutChances).toFixed(1) : '0.0',
    avg_pass_accuracy: countPassAccuracy > 0 ? (totalPassAccuracy / countPassAccuracy).toFixed(1) : '0.0',
    avg_woodwork: countWoodwork > 0 ? (totalWoodwork / countWoodwork).toFixed(1) : '0.0',
    avg_final_third_passes: countFinalThirdPasses > 0 ? (totalFinalThirdPasses / countFinalThirdPasses).toFixed(1) : '0.0',
    avg_offsides: advancedMatchCount > 0 ? (totalOffsides / advancedMatchCount).toFixed(1) : '0.0',
    total_own_goals: totalOwnGoals,
  } : null;

  // Calculate player totals
  const playerTotalsMap = new Map();
  matchPlayerStats.forEach((mps: any) => {
    if (!playerTotalsMap.has(mps.player_id)) {
      playerTotalsMap.set(mps.player_id, {
        id: mps.player_id,
        name: mps.name,
        position: playerPositions[mps.player_id] || null,
        secondary_positions: playerSecondaryPositions[mps.player_id] || null,
        birth_date: playerBirthDates[mps.player_id] || null,
        shirt_number: playerShirtNumbers[mps.player_id] ?? null,
        nation: playerNations[mps.player_id] || null,
        second_nation: playerSecondNations[mps.player_id] || null,
        is_youth: playerYouth[mps.player_id] ? 1 : 0,
        full_name: playerFullNames[mps.player_id] ?? null,
        fm_id: playerFmIds[mps.player_id] ?? null,
        is_regen: playerIsRegen[mps.player_id] ?? null,
        has_photo: playerHasPhoto[mps.player_id] ?? false,
        goals: 0,
        assists: 0,
        matches_played: 0,
        total_rating: 0,
        rated_matches: 0,
        yellow_cards: 0,
        red_cards: 0,
      });
    }
    const p = playerTotalsMap.get(mps.player_id);
    p.goals += mps.goals;
    p.assists += mps.assists;
    p.matches_played += 1;
    if (mps.rating && mps.rating > 0) {
      p.total_rating += mps.rating;
      p.rated_matches += 1;
    }
    p.yellow_cards += (mps.yellow_cards || 0);
    p.red_cards += (mps.red_cards || 0);
  });

  const playerStats = Array.from(playerTotalsMap.values()).map((p: any) => ({
    ...p,
    avg_rating: p.rated_matches > 0 ? parseFloat((p.total_rating / p.rated_matches).toFixed(2)) : null,
  }));

  // Average squad age (based on first match date of the season)
  const seasonFirstMatchDate = matches[0]?.match_date || null;
  const averageSquadAge = (() => {
    if (!seasonFirstMatchDate) return null;
    const ages = playerStats.filter((p: any) => p.birth_date).map((p: any) => calculateAgeAtDate(p.birth_date, seasonFirstMatchDate));
    return ages.length > 0 ? Number((ages.reduce((a: number, b: number) => a + b, 0) / ages.length).toFixed(1)) : null;
  })();

  // Fetch all matches for streaks (unfiltered). When the request has no
  // competition filter, `matches` already IS the unfiltered list — skip
  // the duplicate round-trip and reuse it. Same trick applies to the
  // match-player-stats query below.
  const isAllComps = !competition || competition === 'All';
  const allMatches = isAllComps
    ? matches
    : await db.all("SELECT * FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, '9999-12-31') ASC, id ASC", seasonId);

  // Resolve which competition is "the league" for this season. Prefer the
  // seasons.league_name column when set; otherwise pick the most-played
  // competition across the season's matches. Used to filter "league" win
  // streaks and the like — the legacy hard-coded "Ligat Ha'Al" left every
  // non-Israeli save with empty league-streak buckets.
  const seasonRow = await db.get(
    'SELECT league_name FROM seasons WHERE id = ?',
    seasonId,
  ) as { league_name?: string | null } | undefined;
  let seasonLeagueComp: string | null = seasonRow?.league_name ?? null;
  if (!seasonLeagueComp) {
    const counts = new Map<string, number>();
    for (const m of allMatches as Array<{ competition: string }>) {
      counts.set(m.competition, (counts.get(m.competition) ?? 0) + 1);
    }
    let bestCount = 0;
    let bestLeague: string | null = null;
    let bestLeagueCount = 0;
    for (const [c, n] of counts) {
      if (n > bestCount) { bestCount = n; seasonLeagueComp = c; }
      if ((LEAGUE_FORMATS as any)[c] && n > bestLeagueCount) { bestLeagueCount = n; bestLeague = c; }
    }
    if (bestLeague) seasonLeagueComp = bestLeague;
  }
  const allMatchPlayerStats = isAllComps
    ? matchPlayerStats
    : await db.all(`
    SELECT mps.*, p.name, m.competition
    FROM match_player_stats mps
    JOIN players p ON mps.player_id = p.id
    JOIN matches m ON mps.match_id = m.id
    WHERE m.season_id = ?
    ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
  `, seasonId);

  // Goal timing data
  let goalTimingQuery = `
    SELECT mg.*, p.name as player_name, ap.name as assist_player_name, m.opponent, m.match_date, m.goals_for, m.goals_against
    FROM match_goals mg
    JOIN matches m ON mg.match_id = m.id
    LEFT JOIN players p ON mg.player_id = p.id
    LEFT JOIN players ap ON mg.assist_player_id = ap.id
    WHERE m.season_id = ?
  `;
  let goalTimingParams: any[] = [seasonId];
  if (competition && competition !== 'All') {
    goalTimingQuery += ' AND m.competition = ?';
    goalTimingParams.push(competition);
  }
  goalTimingQuery += ' ORDER BY mg.minute ASC';
  const goalEvents = await db.all(goalTimingQuery, ...goalTimingParams);
  console.log(`[stats] Found ${goalEvents.length} goal events`);

  const goalTiming = {
    '0-15': 0, '15-30': 0, '30-45': 0, '45+': 0,
    '45-60': 0, '60-75': 0, '75-90': 0, '90+': 0,
  };
  const goalTimingDetails: Record<string, { player_name: string; minute: number; opponent: string; match_date: string; score: string; is_penalty: boolean }[]> = {
    '0-15': [], '15-30': [], '30-45': [], '45+': [],
    '45-60': [], '60-75': [], '75-90': [], '90+': [],
  };
  goalEvents.forEach((g: any) => {
    if (g.is_own_goal) return; // Don't count opposition own goals in our timing
    const min = g.minute || 0;
    const detail = { player_name: g.player_name || 'Unknown', minute: min, opponent: g.opponent, match_date: g.match_date, score: `${g.goals_for}-${g.goals_against}`, is_penalty: !!g.is_penalty };
    let period: string;
    if (min <= 15) period = '0-15';
    else if (min <= 30) period = '15-30';
    else if (min < 45) period = '30-45';
    else if (min <= 48) period = '45+';
    else if (min <= 60) period = '45-60';
    else if (min <= 75) period = '60-75';
    else if (min < 90) period = '75-90';
    else period = '90+';
    goalTiming[period]++;
    goalTimingDetails[period].push(detail);
  });

  // Calculate per-season streaks (within this season only).
  // Cross-season streaks are computed separately on the all-seasons home page.
  let overallWinStreak = 0, currentOverallWinStreak = 0;
  let leagueWinStreak = 0, currentLeagueWinStreak = 0;
  let cleanSheetStreak = 0, currentCleanSheetStreak = 0;
  let unbeatenStreak = 0, currentUnbeatenStreak = 0;
  let scoringStreak = 0, currentScoringStreak = 0;
  let currentOverallWinStreakMatches: any[] = [];
  let currentLeagueWinStreakMatches: any[] = [];
  let currentCleanSheetStreakMatches: any[] = [];
  let currentUnbeatenStreakMatches: any[] = [];
  let currentScoringStreakMatches: any[] = [];

  allMatches.forEach((m: any) => {
    const matchInfo = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against };
    if (m.goals_for > m.goals_against) {
      currentOverallWinStreak++;
      currentOverallWinStreakMatches.push(matchInfo);
      overallWinStreak = Math.max(overallWinStreak, currentOverallWinStreak);
    } else {
      currentOverallWinStreak = 0;
      currentOverallWinStreakMatches = [];
    }
    if (seasonLeagueComp && m.competition === seasonLeagueComp) {
      if (m.goals_for > m.goals_against) {
        currentLeagueWinStreak++;
        currentLeagueWinStreakMatches.push(matchInfo);
        leagueWinStreak = Math.max(leagueWinStreak, currentLeagueWinStreak);
      } else {
        currentLeagueWinStreak = 0;
        currentLeagueWinStreakMatches = [];
      }
    }
    if (m.goals_against === 0) {
      currentCleanSheetStreak++;
      currentCleanSheetStreakMatches.push(matchInfo);
      cleanSheetStreak = Math.max(cleanSheetStreak, currentCleanSheetStreak);
    } else {
      currentCleanSheetStreak = 0;
      currentCleanSheetStreakMatches = [];
    }
    // Unbeaten streak
    if (m.goals_for >= m.goals_against) {
      currentUnbeatenStreak++;
      currentUnbeatenStreakMatches.push(matchInfo);
      unbeatenStreak = Math.max(unbeatenStreak, currentUnbeatenStreak);
    } else {
      currentUnbeatenStreak = 0;
      currentUnbeatenStreakMatches = [];
    }
    // Scoring streak (at least 1 goal)
    if (m.goals_for > 0) {
      currentScoringStreak++;
      currentScoringStreakMatches.push(matchInfo);
      scoringStreak = Math.max(scoringStreak, currentScoringStreak);
    } else {
      currentScoringStreak = 0;
      currentScoringStreakMatches = [];
    }
  });

  // Player streaks
  const playerScoringStreaks = new Map();
  const playerAssistStreaks = new Map();
  const allPlayerTotalsMap = new Map();

  allMatchPlayerStats.forEach((mps: any) => {
    if (!allPlayerTotalsMap.has(mps.player_id)) {
      allPlayerTotalsMap.set(mps.player_id, { id: mps.player_id, name: mps.name });
    }
  });

  allMatches.forEach((m: any) => {
    const playersInMatch = allMatchPlayerStats.filter((mps: any) => mps.match_id === m.id);
    const matchInfo = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against };
    allPlayerTotalsMap.forEach((_, playerId) => {
      const stat = playersInMatch.find((mps: any) => mps.player_id === playerId);
      if (!playerScoringStreaks.has(playerId)) {
        playerScoringStreaks.set(playerId, { currentMatches: 0, currentGoals: 0, maxMatches: 0, maxGoals: 0, name: allPlayerTotalsMap.get(playerId).name, currentMatchList: [] as any[], maxMatchList: [] as any[] });
      }
      const streak = playerScoringStreaks.get(playerId);
      // If player didn't appear in this match, don't change streak (carry it forward)
      if (!stat) return;
      if (stat.goals > 0) {
        streak.currentMatches++;
        streak.currentGoals += stat.goals;
        streak.currentMatchList.push({ ...matchInfo, goals: stat.goals });
        if (streak.currentMatches > streak.maxMatches) {
          streak.maxMatches = streak.currentMatches;
          streak.maxGoals = streak.currentGoals;
          streak.maxMatchList = [...streak.currentMatchList];
        }
      } else {
        // Player played but didn't score — reset
        streak.currentMatches = 0;
        streak.currentGoals = 0;
        streak.currentMatchList = [];
      }
    });

    allPlayerTotalsMap.forEach((_, playerId) => {
      const stat = playersInMatch.find((mps: any) => mps.player_id === playerId);
      if (!playerAssistStreaks.has(playerId)) {
        playerAssistStreaks.set(playerId, { currentMatches: 0, currentAssists: 0, maxMatches: 0, maxAssists: 0, name: allPlayerTotalsMap.get(playerId).name, currentMatchList: [] as any[], maxMatchList: [] as any[] });
      }
      const streak = playerAssistStreaks.get(playerId);
      // If player didn't appear in this match, don't change streak (carry it forward)
      if (!stat) return;
      if (stat.assists > 0) {
        streak.currentMatches++;
        streak.currentAssists += stat.assists;
        streak.currentMatchList.push({ ...matchInfo, assists: stat.assists });
        if (streak.currentMatches > streak.maxMatches) {
          streak.maxMatches = streak.currentMatches;
          streak.maxAssists = streak.currentAssists;
          streak.maxMatchList = [...streak.currentMatchList];
        }
      } else {
        // Player played but didn't assist — reset
        streak.currentMatches = 0;
        streak.currentAssists = 0;
        streak.currentMatchList = [];
      }
    });
  });

  // For current streaks: pick the player with the longest active scoring/assist streak
  const topCurrentScoringStreak = Array.from(playerScoringStreaks.values()).filter((s: any) => s.currentMatches > 0).sort((a: any, b: any) => b.currentMatches - a.currentMatches)[0] || null;
  const topCurrentAssistStreak = Array.from(playerAssistStreaks.values()).filter((s: any) => s.currentMatches > 0).sort((a: any, b: any) => b.currentMatches - a.currentMatches)[0] || null;
  // For best-ever streaks: pick the player with the longest all-time scoring/assist streak
  const topBestScoringStreak = Array.from(playerScoringStreaks.values()).sort((a: any, b: any) => b.maxMatches - a.maxMatches)[0] || null;
  const topBestAssistStreak = Array.from(playerAssistStreaks.values()).sort((a: any, b: any) => b.maxMatches - a.maxMatches)[0] || null;

  // Fetch all goal events for the season (for penalty indicators). Same
  // dedup as above — when no competition filter is set, `goalEvents` is
  // already the unfiltered list and has every field we need here.
  const allGoalEvents = isAllComps
    ? goalEvents
    : await db.all(`
    SELECT mg.*, p.name as player_name, ap.name as assist_player_name
    FROM match_goals mg
    JOIN matches m ON mg.match_id = m.id
    LEFT JOIN players p ON mg.player_id = p.id
    LEFT JOIN players ap ON mg.assist_player_id = ap.id
    WHERE m.season_id = ?
    ORDER BY mg.minute ASC
  `, seasonId);

  // Build match details from FILTERED matches (respects competition filter).
  // The previous .filter() pass per match was O(matches × stats) — group
  // the lookups into maps once so the loop is linear.
  const mpsByMatch = new Map<number, any[]>();
  for (const mps of allMatchPlayerStats as any[]) {
    const bucket = mpsByMatch.get(mps.match_id);
    if (bucket) bucket.push(mps);
    else mpsByMatch.set(mps.match_id, [mps]);
  }
  const goalsByMatch = new Map<number, any[]>();
  for (const ge of allGoalEvents as any[]) {
    const bucket = goalsByMatch.get(ge.match_id);
    if (bucket) bucket.push(ge);
    else goalsByMatch.set(ge.match_id, [ge]);
  }

  const matchesWithScorers = matches.map((match: any) => {
    const player_stats = (mpsByMatch.get(match.id) ?? []).map((mps: any) => ({
      player_id: mps.player_id,
      name: mps.name,
      goals: mps.goals,
      assists: mps.assists,
      rating: mps.rating || 0,
      yellow_cards: mps.yellow_cards || 0,
      red_cards: mps.red_cards || 0,
    }));
    // `scorers` is only the players who scored — a fraction of the XI, and
    // the match cards on the Dashboard need it, so it always ships.
    const scorers = player_stats.filter((p: any) => p.goals > 0);
    const goal_events = (goalsByMatch.get(match.id) ?? [])
      .map((ge: any) => ({
        id: ge.id,
        player_name: ge.is_own_goal ? (ge.og_player_name || 'o.g.') : ge.player_name,
        minute: ge.minute,
        is_own_goal: !!ge.is_own_goal,
        is_penalty: !!ge.is_penalty,
        assist_player_id: ge.assist_player_id || null,
        assist_player_name: ge.assist_player_name || null,
      }));
    return wantLineups
      ? { ...match, scorers, player_stats, goal_events }
      : { ...match, scorers, goal_events };
  });

  const lastMatchData = matchesWithScorers.length > 0 ? matchesWithScorers[matchesWithScorers.length - 1] : null;

  // Calculate per-player card accumulation for suspension tracking.
  // Israeli domestic tier: Ligat Ha'Al + State Cup + Toto Cup + Super Cup share a combined yellow card count.
  //   Yellow suspension thresholds (Israeli format): 5 / 9 / 11 yellows trigger 1st / 2nd / 3rd suspension.
  // Other competitions (Champions League, Europa League, Conference League, qualifiers): tracked separately,
  //   following UEFA-style 3-yellow threshold (1 suspension per 3 yellows).
  // Red cards: each direct red suspends the player. 1st red = 1 match, 2nd red = 2 matches, etc.
  const ISRAELI_DOMESTIC_TIER = new Set(["Ligat Ha'Al", 'State Cup', 'Toto Cup', 'Super Cup']);
  const getCompBucket = (comp: string) => ISRAELI_DOMESTIC_TIER.has(comp) ? 'Israeli Domestic' : comp;

  const israeliYellowsToSuspensions = (yellows: number): number => {
    let count = 0;
    if (yellows >= 5) count++;
    if (yellows >= 9) count++;
    if (yellows >= 11) count++;
    // Every additional 2 yellows after 11 triggers another suspension
    if (yellows > 11) count += Math.floor((yellows - 11) / 2);
    return count;
  };

  const redCardsToSuspensions = (reds: number): number => {
    // 1st red = 1 match, 2nd red = 2 matches, 3rd red = 3 matches, etc. (triangular sum)
    return (reds * (reds + 1)) / 2;
  };

  const playerCardsByCompetition: Record<number, Record<string, { yellows: number; reds: number; threshold: number; suspended: number }>> = {};
  allMatchPlayerStats.forEach((mps: any) => {
    if ((mps.yellow_cards || 0) === 0 && (mps.red_cards || 0) === 0) return;
    if (!playerCardsByCompetition[mps.player_id]) playerCardsByCompetition[mps.player_id] = {};
    const bucket = getCompBucket(mps.competition);
    if (!playerCardsByCompetition[mps.player_id][bucket]) {
      playerCardsByCompetition[mps.player_id][bucket] = {
        yellows: 0, reds: 0, threshold: bucket === 'Israeli Domestic' ? 5 : 3, suspended: 0,
      };
    }
    playerCardsByCompetition[mps.player_id][bucket].yellows += (mps.yellow_cards || 0);
    playerCardsByCompetition[mps.player_id][bucket].reds += (mps.red_cards || 0);
  });
  Object.values(playerCardsByCompetition).forEach(comps => {
    Object.entries(comps).forEach(([bucket, c]) => {
      if (bucket === 'Israeli Domestic') {
        c.suspended = israeliYellowsToSuspensions(c.yellows) + redCardsToSuspensions(c.reds);
      } else {
        // UEFA / other: threshold yellows per suspension + triangular reds
        c.suspended = Math.floor(c.yellows / c.threshold) + redCardsToSuspensions(c.reds);
      }
    });
  });

  // Stadium stats for this season
  const stadiumStatsMap: Record<string, { wins: number; draws: number; losses: number; gf: number; ga: number; cleanSheets: number; matchList: any[] }> = {};
  matches.forEach((m: any) => {
    if (!m.stadium) return;
    if (!stadiumStatsMap[m.stadium]) stadiumStatsMap[m.stadium] = { wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, cleanSheets: 0, matchList: [] };
    const s = stadiumStatsMap[m.stadium];
    s.gf += m.goals_for; s.ga += m.goals_against;
    if (m.goals_against === 0) s.cleanSheets++;
    if (m.goals_for > m.goals_against) s.wins++;
    else if (m.goals_for === m.goals_against) s.draws++;
    else s.losses++;
    s.matchList.push({ id: m.id, opponent: m.opponent, match_date: m.match_date, goals_for: m.goals_for, goals_against: m.goals_against, venue: m.venue });
  });
  const stadiumStats = Object.entries(stadiumStatsMap).map(([name, data]) => {
    const total = data.wins + data.draws + data.losses;
    return { stadium: name, matches: total, wins: data.wins, draws: data.draws, losses: data.losses, goalsFor: data.gf, goalsAgainst: data.ga, cleanSheets: data.cleanSheets, winRate: total > 0 ? Number(((data.wins / total) * 100).toFixed(1)) : 0, matchList: data.matchList };
  }).sort((a, b) => b.matches - a.matches);
  const fortress = stadiumStats.filter(s => s.matchList.filter(m => m.venue === 'home').length >= 2).map(s => {
    const hm = s.matchList.filter(m => m.venue === 'home');
    const hw = hm.filter(m => m.goals_for > m.goals_against).length;
    return { ...s, homeWinRate: hm.length > 0 ? Number(((hw / hm.length) * 100).toFixed(1)) : 0, homeMatches: hm.length };
  }).sort((a, b) => b.homeWinRate - a.homeWinRate || b.homeMatches - a.homeMatches)[0] || null;
  const mostGoalsStadium = stadiumStats.length > 0 ? stadiumStats.reduce((best, s) => s.goalsFor > best.goalsFor ? s : best, stadiumStats[0]) : null;
  const mostCSStadium = stadiumStats.length > 0 ? stadiumStats.reduce((best, s) => s.cleanSheets > best.cleanSheets ? s : best, stadiumStats[0]) : null;

  console.log(`[stats] Returning: ${matches.length} matches, ${playerStats.length} players, goalEvents=${goalEvents.length}, streaks OK`);
  res.json({
    teamStats,
    playerStats,
    averageSquadAge,
    seasonFirstMatchDate,
    streaks: {
      overallWinStreak: currentOverallWinStreak,
      overallWinStreakMatches: currentOverallWinStreakMatches,
      leagueWinStreak: currentLeagueWinStreak,
      leagueWinStreakMatches: currentLeagueWinStreakMatches,
      cleanSheetStreak: currentCleanSheetStreak,
      cleanSheetStreakMatches: currentCleanSheetStreakMatches,
      topScoringStreak: topCurrentScoringStreak ? { name: topCurrentScoringStreak.name, maxMatches: topCurrentScoringStreak.currentMatches, maxGoals: topCurrentScoringStreak.currentGoals, matches: topCurrentScoringStreak.currentMatchList || [] } : null,
      topAssistStreak: topCurrentAssistStreak ? { name: topCurrentAssistStreak.name, maxMatches: topCurrentAssistStreak.currentMatches, maxAssists: topCurrentAssistStreak.currentAssists, matches: topCurrentAssistStreak.currentMatchList || [] } : null,
      bestScoringStreak: topBestScoringStreak ? { name: topBestScoringStreak.name, maxMatches: topBestScoringStreak.maxMatches, maxGoals: topBestScoringStreak.maxGoals, matches: topBestScoringStreak.maxMatchList || [] } : null,
      bestAssistStreak: topBestAssistStreak ? { name: topBestAssistStreak.name, maxMatches: topBestAssistStreak.maxMatches, maxAssists: topBestAssistStreak.maxAssists, matches: topBestAssistStreak.maxMatchList || [] } : null,
      bestOverallWinStreak: overallWinStreak,
      bestOverallWinStreakMatches: (() => { let best: any[] = [], curr: any[] = []; allMatches.forEach((m: any) => { if (m.goals_for > m.goals_against) { curr.push({ id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against }); if (curr.length > best.length) best = [...curr]; } else curr = []; }); return best; })(),
      bestLeagueWinStreak: leagueWinStreak,
      bestLeagueWinStreakMatches: (() => { if (!seasonLeagueComp) return []; let best: any[] = [], curr: any[] = []; allMatches.filter((m: any) => m.competition === seasonLeagueComp).forEach((m: any) => { if (m.goals_for > m.goals_against) { curr.push({ id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against }); if (curr.length > best.length) best = [...curr]; } else curr = []; }); return best; })(),
      bestCleanSheetStreak: cleanSheetStreak,
      bestCleanSheetStreakMatches: (() => { let best: any[] = [], curr: any[] = []; allMatches.forEach((m: any) => { if (m.goals_against === 0) { curr.push({ id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against }); if (curr.length > best.length) best = [...curr]; } else curr = []; }); return best; })(),
      // Current unbeaten & scoring streaks
      unbeatenStreak: currentUnbeatenStreak,
      unbeatenStreakMatches: currentUnbeatenStreakMatches,
      bestUnbeatenStreak: unbeatenStreak,
      bestUnbeatenStreakMatches: (() => { let best: any[] = [], curr: any[] = []; allMatches.forEach((m: any) => { const info = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against }; if (m.goals_for >= m.goals_against) { curr.push(info); if (curr.length > best.length) best = [...curr]; } else curr = []; }); return best; })(),
      scoringStreak: currentScoringStreak,
      scoringStreakMatches: currentScoringStreakMatches,
      bestScoringRunStreak: scoringStreak,
      bestScoringRunStreakMatches: (() => { let best: any[] = [], curr: any[] = []; allMatches.forEach((m: any) => { const info = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against }; if (m.goals_for > 0) { curr.push(info); if (curr.length > best.length) best = [...curr]; } else curr = []; }); return best; })(),
    },
    lastMatch: lastMatchData,
    matches: matchesWithScorers,
    goalTiming,
    goalTimingDetails,
    hasGoalTimingData: goalEvents.length > 0,
    playerCardsByCompetition,
    stadiumStats, fortress, mostGoalsStadium, mostCSStadium,
    ...await (async () => {
      // Run the two trailing lookups in parallel — they're independent and
      // were previously evaluated serially as part of the response literal.
      const [seasonCompetitions, seasonTrophies] = await Promise.all([
        db.all('SELECT * FROM season_competitions WHERE season_id = ?', seasonId),
        db.all('SELECT * FROM season_trophies WHERE season_id = ?', seasonId),
      ]);
      return { seasonCompetitions, seasonTrophies };
    })(),
  });
  } catch (error: any) {
    console.error('Error in GET /api/seasons/:id/stats:', error.message);
    console.error('Stack:', error.stack);
    res.status(500).json({ error: `Failed to load season stats: ${error.message}` });
  }
});

// Delete matches for a specific season and competition
app.delete('/api/seasons/:id/stats', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
  const competition = req.query.competition as string;

  try {
    await db.transaction(async (tx) => {
      let matchesQuery = 'SELECT id FROM matches WHERE season_id = ?';
      let matchParams: any[] = [seasonId];
      if (competition && competition !== 'All') {
        matchesQuery += ' AND competition = ?';
        matchParams.push(competition);
      }
      const matchesToDelete = await tx.all(matchesQuery, ...matchParams) as { id: number }[];
      const matchIds = matchesToDelete.map(m => m.id);
      if (matchIds.length > 0) {
        const placeholders = matchIds.map(() => '?').join(',');
        await tx.run(`DELETE FROM match_goals WHERE match_id IN (${placeholders})`, ...matchIds);
        await tx.run(`DELETE FROM match_player_stats WHERE match_id IN (${placeholders})`, ...matchIds);
        await tx.run(`DELETE FROM matches WHERE id IN (${placeholders})`, ...matchIds);
      }
    });
    if (competition && competition !== 'All') {
      await removeCompetitionIfOrphan(Number(seasonId), competition);
    }
    try {
      const p = await import('./src/pushTriggers.js');
      await p.sweepResolvedFormationPushes(db);
    } catch (err) {
      console.warn('[push] sweepResolvedFormationPushes failed after bulk match delete', err);
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting matches:', error);
    res.status(500).json({ error: 'Failed to delete matches' });
  }
});

// Delete an entire season and all related data
app.delete('/api/seasons/:id', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });

  try {
    await db.transaction(async (tx) => {
      const matchIds = (await tx.all('SELECT id FROM matches WHERE season_id = ?', seasonId) as { id: number }[]).map(m => m.id);
      if (matchIds.length > 0) {
        const placeholders = matchIds.map(() => '?').join(',');
        await tx.run(`DELETE FROM match_goals WHERE match_id IN (${placeholders})`, ...matchIds);
        await tx.run(`DELETE FROM match_player_stats WHERE match_id IN (${placeholders})`, ...matchIds);
        await tx.run(`DELETE FROM matches WHERE id IN (${placeholders})`, ...matchIds);
      }
      await tx.run('DELETE FROM season_competitions WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM season_trophies WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM season_league_qualifications WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM team_season_qualifications WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM team_historical_placements WHERE season_id = ?', seasonId);
      const snapshots = (await tx.all('SELECT id FROM league_table_snapshots WHERE season_id = ?', seasonId) as { id: number }[]).map(s => s.id);
      if (snapshots.length > 0) {
        const sph = snapshots.map(() => '?').join(',');
        await tx.run(`DELETE FROM league_table_entries WHERE snapshot_id IN (${sph})`, ...snapshots);
      }
      await tx.run('DELETE FROM league_table_snapshots WHERE season_id = ?', seasonId);
      const brackets = (await tx.all('SELECT id FROM knockout_brackets WHERE season_id = ?', seasonId) as { id: number }[]).map(b => b.id);
      if (brackets.length > 0) {
        const bph = brackets.map(() => '?').join(',');
        await tx.run(`DELETE FROM knockout_ties WHERE bracket_id IN (${bph})`, ...brackets);
      }
      await tx.run('DELETE FROM knockout_brackets WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM player_transfers WHERE season_id = ?', seasonId);
      await tx.run('DELETE FROM seasons WHERE id = ?', seasonId);
    });
    try {
      const p = await import('./src/pushTriggers.js');
      await p.sweepResolvedFormationPushes(db);
    } catch (err) {
      console.warn('[push] sweepResolvedFormationPushes failed after season delete', err);
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting season:', error);
    res.status(500).json({ error: 'Failed to delete season' });
  }
});

// Update a specific match
app.put('/api/matches/:id', async (req, res) => {
  const matchId = Number(req.params.id);
  if (!Number.isFinite(matchId)) return res.status(400).json({ error: 'invalid matchId' });
  try {
    const { opponent, competition, match_date, goals_for, goals_against, possession, xg, oppda, shot_conversion, shots_on_target, total_shots, penalties_won, penalties_scored, corners, fouls, crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork, final_third_passes, offsides, own_goals, venue, opponent_manager, opponent_formation, player_stats, goal_events } = req.body;
    const stadium = normalizeStadium(req.body.stadium);
    const priorMatch = await db.get('SELECT season_id, competition FROM matches WHERE id = ?', matchId) as any;
    if (!priorMatch) return res.status(404).json({ error: 'Match not found' });
    await db.transaction(async (tx) => {
      const hasAdv = [possession, xg, oppda, shot_conversion, total_shots, shots_on_target, corners, fouls, pass_accuracy].some(v => v != null && v !== '') ? 1 : 0;
      await tx.run(`
        UPDATE matches
        SET opponent = ?, competition = ?, match_date = ?, goals_for = ?, goals_against = ?,
            possession = ?, xg = ?, oppda = ?, shot_conversion = ?, shots_on_target = ?, total_shots = ?,
            penalties_won = ?, penalties_scored = ?, corners = ?, fouls = ?, crosses_completed = ?,
            crosses_total = ?, clear_cut_chances = ?, pass_accuracy = ?, woodwork = ?, final_third_passes = ?, offsides = ?,
            own_goals = ?, venue = ?, opponent_manager = ?, opponent_formation = ?, stadium = ?, has_advanced_stats = ?
        WHERE id = ?
      `, canonOpp(opponent) || 'Unknown', normalizeCompetition(competition || ''), match_date, Number(goals_for) || 0, Number(goals_against) || 0,
        Number(possession) || 0, Number(xg) || 0, Number(oppda) || 0, Number(shot_conversion) || 0,
        Number(shots_on_target) || 0, Number(total_shots) || 0,
        Math.max(Number(penalties_won) || 0, Number(penalties_scored) || 0), Number(penalties_scored) || 0, Number(corners) || 0, Number(fouls) || 0,
        Number(crosses_completed) || 0, Number(crosses_total) || 0, Number(clear_cut_chances) || 0,
        Number(pass_accuracy) || 0, Number(woodwork) || 0, Number(final_third_passes) || 0, Number(offsides) || 0,
        Number(own_goals) || 0, venue || 'home', opponent_manager || null, opponent_formation || null, stadium || null, hasAdv,
        matchId);

      if (player_stats && Array.isArray(player_stats)) {
        for (const stat of player_stats) {
          const existing = await tx.get('SELECT id FROM match_player_stats WHERE match_id = ? AND player_id = ?', matchId, stat.player_id);
          if (existing) {
            await tx.run(`
              UPDATE match_player_stats
              SET goals = ?, assists = ?, rating = ?, yellow_cards = ?, red_cards = ?
              WHERE match_id = ? AND player_id = ?
            `,
              Number(stat.goals) || 0,
              Number(stat.assists) || 0,
              Number(stat.rating) || 0,
              Number(stat.yellow_cards) || 0,
              Number(stat.red_cards) || 0,
              matchId,
              stat.player_id
            );
          } else {
            await tx.run(
              'INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES (?, ?, ?, ?, ?, ?, ?)',
              matchId, stat.player_id,
              Number(stat.goals) || 0, Number(stat.assists) || 0, Number(stat.rating) || 0,
              Number(stat.yellow_cards) || 0, Number(stat.red_cards) || 0
            );
          }
        }
        // Remove players that were deleted from the match
        const submittedPlayerIds = player_stats.map((s: any) => s.player_id).filter(Boolean);
        if (submittedPlayerIds.length > 0) {
          const placeholders = submittedPlayerIds.map(() => '?').join(',');
          await tx.run(`DELETE FROM match_goals WHERE match_id = ? AND player_id NOT IN (${placeholders}) AND is_own_goal = 0`, matchId, ...submittedPlayerIds);
          await tx.run(`DELETE FROM match_player_stats WHERE match_id = ? AND player_id NOT IN (${placeholders})`, matchId, ...submittedPlayerIds);
        } else {
          await tx.run('DELETE FROM match_goals WHERE match_id = ? AND is_own_goal = 0', matchId);
          await tx.run('DELETE FROM match_player_stats WHERE match_id = ?', matchId);
        }
      }

      if (goal_events && Array.isArray(goal_events)) {
        // Full replacement: delete ALL goal events and re-insert
        await tx.run('DELETE FROM match_goals WHERE match_id = ?', matchId);
        for (const ge of goal_events) {
          let playerId: number | null = null;
          let ogPlayerName: string | null = null;
          if (ge.is_own_goal) {
            ogPlayerName = ge.player_name || null;
          } else if (ge.player_name) {
            const row = await tx.get('SELECT id FROM players WHERE name = ?', ge.player_name) as { id: number } | undefined;
            if (row) playerId = row.id;
          }
          // Save assist_player_id if provided by the frontend picker
          let assistPlayerId: number | null = null;
          if (!ge.is_own_goal) {
            if (ge.assist_player_name) {
              const row = await tx.get('SELECT id FROM players WHERE name = ?', ge.assist_player_name) as { id: number } | undefined;
              if (row) assistPlayerId = row.id;
            } else if (ge.assist_player_id) {
              assistPlayerId = ge.assist_player_id;
            }
          }
          await tx.run('INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
            matchId, playerId, ge.minute || null, ge.is_own_goal ? 1 : 0, ge.is_penalty ? 1 : 0, ogPlayerName, assistPlayerId);
        }
      }
    });

    // Fire hat-trick push if this edit added a 3rd goal to any player.
    // Dedupe by event_key means a re-save can't spam.
    try {
      const { checkHattrickAndPush } = await import('./src/pushTriggers.js');
      await checkHattrickAndPush(db, matchId as number);
    } catch (err) {
      console.warn('[push] hattrick trigger failed for edited match', matchId, err);
    }
    // Auto-resolve the missing-opponent-formation sticky push if the edit
    // finally filled the formation in. Match edits never *fire* this
    // trigger — the upload path (POST /api/upload-stats) and the daily
    // sweep are the only sources that originate it. Firing again from
    // the edit path risks a duplicate FCM push whenever the user re-saves
    // a match: if dedupe races (rare), if the push_events row was
    // somehow lost, or if the client sends an empty formation while the
    // eventKey lookup misses. Skipping the check-branch entirely means
    // saving a match can only ever CLEAR the notification, never re-emit it.
    try {
      const p = await import('./src/pushTriggers.js');
      if (opponent_formation && String(opponent_formation).trim().length > 0) {
        await p.resolveOpponentFormationPush(db, matchId as number);
      }
    } catch (err) {
      console.warn('[push] opponent-formation resolve failed for match', matchId, err);
    }

    // Rival derby check — safe on edit because sendPush dedupes on the
    // per-match eventKey (`rival_derby:match:<id>`). If the user edited
    // the opponent name or the opponent_manager and the new value now
    // matches a configured rival, this is the first time it can fire.
    try {
      const { checkRivalDerbyAndPush } = await import('./src/pushTriggers.js');
      await checkRivalDerbyAndPush(db, [matchId as number]);
    } catch (err) {
      console.warn('[push] rival derby trigger failed for match', matchId, err);
    }

    // Auto-propagate opponent_manager and opponent_formation
    const propagatedMatches: { id: number; opponent: string; match_date: string | null; goals_for: number; goals_against: number; updated_fields: string[] }[] = [];
    if (opponent_manager || opponent_formation) {
      try {
        const currentMatch = await db.get('SELECT season_id, opponent FROM matches WHERE id = ?', matchId) as any;
        if (currentMatch) {
          // 1) Propagate manager + formation to matches against the same opponent team
          const sameOpponentMatches = await db.all(
            `SELECT id, opponent_manager, opponent_formation, match_date, goals_for, goals_against FROM matches
             WHERE season_id = ? AND opponent = ? AND id != ?
             ORDER BY match_date ASC, id ASC`,
            currentMatch.season_id, currentMatch.opponent, matchId) as any[];

          const propagatedIds = new Set<number>();
          for (const m of sameOpponentMatches) {
            const updatedFields: string[] = [];
            if (opponent_manager && (!m.opponent_manager || m.opponent_manager.trim() === '')) {
              await db.run('UPDATE matches SET opponent_manager = ? WHERE id = ?', opponent_manager, m.id);
              updatedFields.push('manager');
            }
            if (opponent_formation && (!m.opponent_formation || m.opponent_formation.trim() === '')) {
              await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', opponent_formation, m.id);
              updatedFields.push('formation');
            }
            if (updatedFields.length > 0) {
              propagatedIds.add(m.id);
              propagatedMatches.push({
                id: m.id,
                opponent: currentMatch.opponent,
                match_date: m.match_date,
                goals_for: m.goals_for,
                goals_against: m.goals_against,
                updated_fields: updatedFields,
              });
            }
          }

          // 2) Reverse pull: if this match has a manager but no formation, pull formation from existing matches with same manager
          let effectiveFormation = opponent_formation;
          if (opponent_manager && !opponent_formation) {
            const existingFormation = await db.get(
              `SELECT opponent_formation FROM matches
               WHERE opponent_manager = ? AND id != ? AND opponent_formation IS NOT NULL AND opponent_formation != ''
               LIMIT 1`,
              opponent_manager, matchId) as any;

            if (existingFormation?.opponent_formation) {
              effectiveFormation = existingFormation.opponent_formation;
              // Apply pulled formation to current match
              await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, matchId);

              // Also propagate to same-opponent matches that don't have a formation
              for (const m of sameOpponentMatches) {
                if (propagatedIds.has(m.id)) continue;
                if (!m.opponent_formation || m.opponent_formation.trim() === '') {
                  await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, m.id);
                  propagatedIds.add(m.id);
                  propagatedMatches.push({
                    id: m.id,
                    opponent: currentMatch.opponent,
                    match_date: m.match_date,
                    goals_for: m.goals_for,
                    goals_against: m.goals_against,
                    updated_fields: ['formation'],
                  });
                }
              }
            }
          }

          // 3) Propagate formation to all matches with the same opponent_manager (across all teams)
          if (opponent_manager && effectiveFormation) {
            const sameManagerMatches = await db.all(
              `SELECT id, opponent, opponent_formation, match_date, goals_for, goals_against FROM matches
               WHERE opponent_manager = ? AND id != ? AND (opponent_formation IS NULL OR opponent_formation = '')
               ORDER BY match_date ASC, id ASC`,
              opponent_manager, matchId) as any[];

            for (const m of sameManagerMatches) {
              if (propagatedIds.has(m.id)) continue;
              await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, m.id);
              propagatedIds.add(m.id);
              propagatedMatches.push({
                id: m.id,
                opponent: m.opponent,
                match_date: m.match_date,
                goals_for: m.goals_for,
                goals_against: m.goals_against,
                updated_fields: ['formation'],
              });
            }
          }
        }
      } catch (propagateError) {
        console.error('Error propagating opponent_manager/formation:', propagateError);
      }
    }

    // Stadium: auto-add to DB if not exists + propagation
    if (stadium) {
      try {
        const existing = await db.get('SELECT id FROM stadiums WHERE name = ?', stadium);
        if (!existing) {
          await db.run('INSERT INTO stadiums (name, is_active) VALUES (?, 1)', stadium);
        }
      } catch (_) {}
      try {
        const currentMatch = await db.get('SELECT season_id, venue, opponent FROM matches WHERE id = ?', matchId) as any;
        if (currentMatch) {
          if (currentMatch.venue === 'home') {
            await db.run(`UPDATE matches SET stadium = ? WHERE id != ? AND venue = 'home' AND (stadium IS NULL OR stadium = '')
              AND season_id IN (SELECT s.id FROM seasons s WHERE s.tenure_id = (SELECT s2.tenure_id FROM seasons s2 WHERE s2.id = ?))`,
              stadium, matchId, currentMatch.season_id);
          } else if (currentMatch.venue === 'away') {
            await db.run(`UPDATE matches SET stadium = ? WHERE id != ? AND opponent = ? AND venue = 'away' AND (stadium IS NULL OR stadium = '')`,
              stadium, matchId, currentMatch.opponent);
          }
        }
      } catch (e: any) { console.error('[stadium-propagation] Error:', e.message); }
    }

    if (priorMatch?.season_id) {
      const nextComp = normalizeCompetition(competition || '');
      if (priorMatch.competition !== nextComp) {
        await syncSeasonCompetitionsAfterReclassify(priorMatch.season_id, priorMatch.competition, nextComp);
      }
    }
    // Sweep every sticky missing_opponent_formation push whose match now
    // carries a formation — the propagate path above fills the formation
    // in on sibling matches without going through the match-edit endpoint,
    // so the per-match resolve at line ~5740 only catches the one the user
    // actively edited. Cheap because the WHERE clause only touches rows
    // still marked unresolved.
    try {
      const p = await import('./src/pushTriggers.js');
      await p.sweepResolvedFormationPushes(db);
    } catch (err) {
      console.warn('[push] sweepResolvedFormationPushes failed after match edit', matchId, err);
    }
    res.json({ success: true, propagated: propagatedMatches });
  } catch (error) {
    console.error('Error updating match:', error);
    res.status(500).json({ error: 'Failed to update match' });
  }
});

// Update a single player's stats in a match (for player card editing)
app.put('/api/matches/:matchId/players/:playerId', async (req, res) => {
  const matchId = Number(req.params.matchId);
  const playerId = Number(req.params.playerId);
  if (!Number.isFinite(matchId) || !Number.isFinite(playerId)) return res.status(400).json({ error: 'invalid matchId or playerId' });
  try {
    const { goals, assists, rating, yellow_cards, red_cards } = req.body;
    await db.transaction(async (tx) => {
      await tx.run(`
        UPDATE match_player_stats
        SET goals = ?, assists = ?, rating = ?, yellow_cards = ?, red_cards = ?
        WHERE match_id = ? AND player_id = ?
      `,
        Number(goals) || 0,
        Number(assists) || 0,
        Number(rating) || 0,
        Number(yellow_cards) || 0,
        Number(red_cards) || 0,
        matchId,
        playerId
      );

      const newGoalCount = Number(goals) || 0;
      const existing = Number(((await tx.get(
        'SELECT COUNT(*) as cnt FROM match_goals WHERE match_id = ? AND player_id = ? AND is_own_goal = 0',
        matchId, playerId)) as any)?.cnt) || 0;

      if (newGoalCount > existing) {
        const needed = newGoalCount - existing;
        const nullAvailable = Number(((await tx.get(
          'SELECT COUNT(*) as cnt FROM match_goals WHERE match_id = ? AND player_id IS NULL AND is_own_goal = 0',
          matchId)) as any)?.cnt) || 0;
        const toClaim = Math.min(nullAvailable, needed);
        if (toClaim > 0) {
          const rowsToClaim = await tx.all(
            'SELECT id FROM match_goals WHERE match_id = ? AND player_id IS NULL AND is_own_goal = 0 ORDER BY id ASC',
            matchId) as any[];
          const claimIds = rowsToClaim.slice(0, toClaim).map((r: any) => r.id);
          if (claimIds.length > 0) {
            const ph = claimIds.map(() => '?').join(',');
            await tx.run(`UPDATE match_goals SET player_id = ? WHERE id IN (${ph})`, playerId, ...claimIds);
          }
        }
        for (let i = existing + toClaim; i < newGoalCount; i++) {
          await tx.run(
            'INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty) VALUES (?, ?, NULL, 0, 0)',
            matchId, playerId);
        }
      } else if (newGoalCount < existing) {
        const toRemove = Number(existing - newGoalCount);
        const rowsToRemove = await tx.all(
          'SELECT id FROM match_goals WHERE match_id = ? AND player_id = ? AND is_own_goal = 0 ORDER BY id DESC',
          matchId, playerId) as any[];
        const removeIds = rowsToRemove.slice(0, toRemove).map((r: any) => r.id);
        if (removeIds.length > 0) {
          const ph = removeIds.map(() => '?').join(',');
          await tx.run(`DELETE FROM match_goals WHERE id IN (${ph})`, ...removeIds);
        }
      }
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating player match stat:', error);
    res.status(500).json({ error: 'Failed to update player stat' });
  }
});

// Bulk delete matches
app.post('/api/matches/bulk-delete', async (req, res) => {
  try {
    const { matchIds } = req.body;
    if (!Array.isArray(matchIds) || matchIds.length === 0) {
      return res.status(400).json({ error: 'matchIds must be a non-empty array' });
    }
    const ph = matchIds.map(() => '?').join(',');
    const deletedMatches = await db.all(`SELECT id, season_id, competition FROM matches WHERE id IN (${ph})`, ...matchIds) as any[];
    await db.transaction(async (tx) => {
      for (const id of matchIds) {
        await tx.run('DELETE FROM match_goals WHERE match_id = ?', id);
        await tx.run('DELETE FROM match_player_stats WHERE match_id = ?', id);
        await tx.run('DELETE FROM matches WHERE id = ?', id);
      }
    });
    const orphanPairs = new Map<string, { sid: number; comp: string }>();
    for (const m of deletedMatches) {
      const key = `${m.season_id}\0${m.competition}`;
      if (!orphanPairs.has(key)) orphanPairs.set(key, { sid: m.season_id, comp: m.competition });
    }
    for (const { sid, comp } of orphanPairs.values()) {
      await removeCompetitionIfOrphan(Number(sid), comp);
    }
    res.json({ success: true, deleted: matchIds.length });
  } catch (error: any) {
    console.error('Error bulk deleting matches:', error);
    res.status(500).json({ error: 'Failed to delete matches' });
  }
});

// Manually create a match without going through OCR. Used by V10's
// AddMatchSheet for the case where the user wants to enter a match by
// hand (e.g. correcting a missed game, recording a historical fixture).
// Required: opponent, competition, goals_for, goals_against, venue.
// Everything else is optional and defaults to 0 / null.
app.post('/api/seasons/:seasonId/matches', async (req, res) => {
  const seasonId = Number(req.params.seasonId);
  if (!Number.isInteger(seasonId)) return res.status(400).json({ error: 'Invalid seasonId' });
  const {
    opponent, competition, match_date,
    goals_for, goals_against, venue,
    possession, xg, oppda, shot_conversion,
    total_shots, shots_on_target,
    corners, fouls, offsides,
    pass_accuracy, clear_cut_chances, woodwork, final_third_passes,
    crosses_completed, crosses_total,
    penalties_won, penalties_scored, own_goals,
    opponent_manager, opponent_formation,
  } = req.body || {};
  const stadium = normalizeStadium(req.body?.stadium);
  if (!opponent || !competition) {
    return res.status(400).json({ error: 'opponent and competition are required' });
  }
  if (goals_for == null || goals_against == null) {
    return res.status(400).json({ error: 'goals_for and goals_against are required' });
  }
  const hasAdvanced = [possession, xg, oppda, shot_conversion, total_shots, shots_on_target, corners, fouls, pass_accuracy].some(v => v != null && v !== '') ? 1 : 0;
  try {
    const result = await db.run(`
      INSERT INTO matches (
        season_id, opponent, competition, match_date,
        goals_for, goals_against, venue,
        possession, xg, oppda, shot_conversion,
        total_shots, shots_on_target,
        corners, fouls, offsides,
        pass_accuracy, clear_cut_chances, woodwork, final_third_passes,
        crosses_completed, crosses_total,
        penalties_won, penalties_scored, own_goals,
        opponent_manager, opponent_formation, stadium, has_advanced_stats
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      seasonId, canonOpp(opponent), normalizeCompetition(competition), match_date || null,
      Number(goals_for) || 0, Number(goals_against) || 0, venue || 'home',
      Number(possession) || 0, Number(xg) || 0, Number(oppda) || 0, Number(shot_conversion) || 0,
      Number(total_shots) || 0, Number(shots_on_target) || 0,
      Number(corners) || 0, Number(fouls) || 0, Number(offsides) || 0,
      Number(pass_accuracy) || 0, Number(clear_cut_chances) || 0, Number(woodwork) || 0, Number(final_third_passes) || 0,
      Number(crosses_completed) || 0, Number(crosses_total) || 0,
      Number(penalties_won) || 0, Number(penalties_scored) || 0, Number(own_goals) || 0,
      opponent_manager || null, opponent_formation || null, stadium || null, hasAdvanced,
    );
    const comp = normalizeCompetition(competition);
    try {
      const existing = await db.get('SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, comp);
      if (!existing) {
        await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, comp);
      }
    } catch (_) { /* ignore duplicate */ }
    res.json({ matchId: result.lastInsertRowid, ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// CSV export of a season's matches — drives the V10 Matches "Download
// CSV" link. One row per match, all numeric stats included.
app.get('/api/seasons/:seasonId/export.csv', async (req, res) => {
  const seasonId = Number(req.params.seasonId);
  if (!Number.isInteger(seasonId)) return res.status(400).send('Invalid seasonId');
  try {
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).send('Season not found');
    const matches = await db.all(`
      SELECT * FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, '9999-12-31'), id
    `, seasonId) as any[];
    const cols = [
      'id', 'match_date', 'opponent', 'competition', 'venue', 'stadium',
      'goals_for', 'goals_against', 'possession', 'xg', 'oppda', 'shot_conversion',
      'total_shots', 'shots_on_target', 'corners', 'fouls', 'offsides',
      'pass_accuracy', 'clear_cut_chances', 'woodwork', 'final_third_passes',
      'penalties_won', 'penalties_scored', 'own_goals',
      'opponent_manager', 'opponent_formation',
    ];
    const escape = (v: any): string => {
      if (v == null) return '';
      const s = String(v);
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [cols.join(',')];
    for (const m of matches) {
      lines.push(cols.map((c) => escape(m[c])).join(','));
    }
    const safeSeasonName = (season.name || 'season').replace(/[^a-zA-Z0-9_\-. ]/g, '').replace(/\s+/g, '_');
    const filename = `fm_${safeSeasonName}_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(lines.join('\n'));
  } catch (err: any) {
    res.status(500).send(err.message);
  }
});

// Import matches into a season from a CSV in the same shape as export.csv.
// Additive: every row becomes a NEW match (the CSV `id` column is ignored to
// avoid colliding with existing rows). Match-level only — player stats and
// goal events aren't in the CSV, mirroring the export.
app.post('/api/seasons/:seasonId/import-csv', async (req, res) => {
  const seasonId = Number(req.params.seasonId);
  if (!Number.isInteger(seasonId)) return res.status(400).json({ error: 'Invalid seasonId' });
  const csv = req.body?.csv;
  if (typeof csv !== 'string' || !csv.trim()) return res.status(400).json({ error: 'csv text is required' });

  try {
    const season = await db.get('SELECT id FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    const rows = parseCsv(csv);
    if (rows.length < 2) return res.status(400).json({ error: 'CSV has no data rows' });
    const header = rows[0].map((h) => h.trim());
    const idxOf = (name: string) => header.indexOf(name);
    if (idxOf('opponent') === -1 || idxOf('goals_for') === -1 || idxOf('goals_against') === -1) {
      return res.status(400).json({ error: 'CSV must include opponent, goals_for and goals_against columns' });
    }

    const num = (v: string | undefined) => {
      if (v == null || v === '') return 0;
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };
    const str = (v: string | undefined) => (v == null || v === '' ? null : v);

    let inserted = 0;
    let skipped = 0;
    const nowIso = new Date().toISOString();
    await db.transaction(async (tx) => {
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        if (row.length === 1 && row[0].trim() === '') continue; // trailing blank line
        const get = (name: string) => row[idxOf(name)];
        const opponent = (get('opponent') ?? '').trim();
        if (!opponent) { skipped++; continue; }
        const competition = normalizeCompetition(str(get('competition')) ?? '');
        const venueRaw = (get('venue') ?? '').trim().toLowerCase();
        const venue = venueRaw === 'away' ? 'away' : venueRaw === 'neutral' ? 'neutral' : 'home';
        const csvHasAdvanced = (num(get('possession')) || num(get('xg')) || num(get('oppda')) || num(get('shot_conversion')) || num(get('total_shots')) || num(get('shots_on_target')) || num(get('corners')) || num(get('fouls')) || num(get('pass_accuracy'))) ? 1 : 0;
        await tx.run(
          `INSERT INTO matches (season_id, created_at, opponent, competition, venue, stadium,
            goals_for, goals_against, possession, xg, oppda, shot_conversion,
            total_shots, shots_on_target, corners, fouls, offsides, pass_accuracy,
            clear_cut_chances, woodwork, final_third_passes, penalties_won, penalties_scored,
            own_goals, match_date, opponent_manager, opponent_formation, has_advanced_stats)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          seasonId, nowIso, opponent, competition || null, venue, normalizeStadium(str(get('stadium'))),
          num(get('goals_for')), num(get('goals_against')), num(get('possession')), num(get('xg')),
          num(get('oppda')), num(get('shot_conversion')), num(get('total_shots')), num(get('shots_on_target')),
          num(get('corners')), num(get('fouls')), num(get('offsides')), num(get('pass_accuracy')),
          num(get('clear_cut_chances')), num(get('woodwork')), num(get('final_third_passes')),
          num(get('penalties_won')), num(get('penalties_scored')), num(get('own_goals')),
          str(get('match_date')), str(get('opponent_manager')), str(get('opponent_formation')),
          csvHasAdvanced,
        );
        inserted++;
      }
    });

    // Sync season_competitions for all competitions in the imported matches
    const importedComps = new Set<string>();
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (row.length === 1 && row[0].trim() === '') continue;
      const get = (name: string) => row[idxOf(name)];
      const comp = normalizeCompetition(str(get('competition')) ?? '');
      if (comp) importedComps.add(comp);
    }
    for (const comp of importedComps) {
      try {
        const existing = await db.get('SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, comp);
        if (!existing) {
          await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, comp);
        }
      } catch (_) { /* ignore duplicate */ }
    }

    res.json({ success: true, inserted, skipped });
  } catch (error: any) {
    console.error('Error importing CSV:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Minimal RFC-4180-ish CSV parser: handles quoted fields, escaped quotes
// ("") and embedded commas / newlines inside quotes. Returns rows of cells.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  // Flush the last field/row if the file didn't end with a newline.
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

// Update season properties (team_name, team_color)
app.put('/api/seasons/:id', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const { name, team_name, team_color, league_name } = req.body;
    if (name) {
      await db.run('UPDATE seasons SET name = ?, team_name = ?, team_color = ?, league_name = ? WHERE id = ?',
        name, team_name || null, team_color || null, league_name || null, seasonId
      );
    } else {
      await db.run('UPDATE seasons SET team_name = ?, team_color = ?, league_name = ? WHERE id = ?',
        team_name || null, team_color || null, league_name || null, seasonId
      );
    }
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId);
    if (!season) return res.status(404).json({ error: 'Season not found' });
    res.json(season);
  } catch (error: any) {
    console.error('Error updating season:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/seasons/:id/end', async (req, res) => {
  try {
    const { league_position } = req.body;
    const seasonId = Number(req.params.id);
    await db.run('UPDATE seasons SET is_ended = 1, league_position = ? WHERE id = ?',
      league_position ?? null, seasonId);
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    // Auto-championship trophy: finishing 1st in the season's league is
    // the trophy the user usually reaches for anyway, and it's easy to
    // forget to log it after clicking End season. Idempotent — only
    // fires when a season_trophies row for the same (season, league)
    // isn't already there. Same shape as the league-table snapshot
    // auto-create path (server.ts, ~10240).
    if (Number(league_position) === 1) {
      try {
        let leagueComp: string | null = season?.league_name ?? null;
        if (!leagueComp) {
          const rows = await db.all(
            `SELECT competition, COUNT(*) AS c FROM matches WHERE season_id = ?
             GROUP BY competition ORDER BY c DESC LIMIT 1`,
            seasonId,
          ) as Array<{ competition: string }>;
          leagueComp = rows[0]?.competition ?? null;
        }
        if (leagueComp) {
          const existingTrophy = await db.get(
            'SELECT id FROM season_trophies WHERE season_id = ? AND competition = ?',
            seasonId, leagueComp,
          ) as any;
          if (!existingTrophy) {
            await db.run(
              "INSERT INTO season_trophies (season_id, competition, result) VALUES (?, ?, 'winner')",
              seasonId, leagueComp,
            );
            // Mirror the league-table path — also add to season_competitions
            // so the trophy's competition shows up in per-comp filters.
            try {
              const existingComp = await db.get(
                'SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?',
                seasonId, leagueComp,
              ) as any;
              if (!existingComp) {
                await db.run(
                  'INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)',
                  seasonId, leagueComp,
                );
              }
            } catch { /* season_competitions may not exist */ }
            try {
              const { checkTrophyWonAndPush, checkTrophyDoubleTrebleAndPush } = await import('./src/pushTriggers.js');
              await checkTrophyWonAndPush(db, seasonId, leagueComp, 'winner');
              queueTrophyImport(leagueComp);
              await checkTrophyDoubleTrebleAndPush(db, seasonId);
            } catch (err) {
              console.warn('[push] season-end auto-championship trigger failed', err);
            }
          }
        }
      } catch (err) {
        console.warn('[season-end] auto-championship trophy failed:', err);
      }
    }

    // European qualification / relegation-threat pushes, based on final
    // league position. Dedupe per (season, kind) so a manual "end season"
    // click twice doesn't fire twice.
    try {
      const { checkSeasonEndPushes } = await import('./src/pushTriggers.js');
      await checkSeasonEndPushes(db, seasonId);
    } catch (err) {
      console.warn('[push] season-end trigger failed for season', seasonId, err);
    }
    res.json(season);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/seasons/:id/reopen', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    await db.run('UPDATE seasons SET is_ended = 0 WHERE id = ?', seasonId);
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId);
    if (!season) return res.status(404).json({ error: 'Season not found' });
    res.json(season);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ── Match tactical analysis (Claude-generated) ─────────────────────────────
// GET  /api/matches/:id/analysis   → stored analysis, or null
// POST /api/matches/:id/analysis   → generate fresh via Claude, store, return
app.get('/api/matches/:id/analysis', async (req, res) => {
  const matchId = Number(req.params.id);
  if (!Number.isInteger(matchId)) return res.status(400).json({ error: 'bad id' });
  try {
    const row = await db.get('SELECT tactical_analysis FROM matches WHERE id = ?', matchId) as any;
    if (!row) return res.status(404).json({ error: 'match not found' });
    res.json({ analysis: row.tactical_analysis || null });
  } catch (e: any) {
    console.error('analysis get:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/matches/:id/analysis', async (req, res) => {
  const matchId = Number(req.params.id);
  if (!Number.isInteger(matchId)) return res.status(400).json({ error: 'bad id' });
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'Analysis unavailable: ANTHROPIC_API_KEY not set.' });
  }
  try {
    const match = await db.get('SELECT * FROM matches WHERE id = ?', matchId) as any;
    if (!match) return res.status(404).json({ error: 'match not found' });

    // Pull the club (tenure) that owns this match and its player-stat lines.
    const club = await db.get(
      `SELECT t.team_name AS team_name
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id = ?`,
      matchId,
    ) as any;
    const ourTeam = club?.team_name || 'our club';

    // Order by rating DESC — plain ORDER BY works on both SQLite and PG.
    // NULLS placement varies between the two, so we just sort in JS after.
    const playerLines = (await db.all(
      `SELECT p.name, mps.goals, mps.assists, mps.rating, mps.yellow_cards, mps.red_cards
       FROM match_player_stats mps
       JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id = ?`,
      matchId,
    )) as any[];
    playerLines.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.goals || 0) - (a.goals || 0));

    const goals = await db.all(
      `SELECT mg.minute, mg.is_own_goal, mg.is_penalty, p.name AS scorer
       FROM match_goals mg
       LEFT JOIN players p ON p.id = mg.player_id
       WHERE mg.match_id = ?
       ORDER BY mg.minute`,
      matchId,
    ) as any[];

    // Build a compact context. Only fields the model actually needs.
    const venue = match.venue === 'away' ? 'away' : match.venue === 'neutral' ? 'neutral' : 'home';
    const result = match.goals_for > match.goals_against ? 'win' : match.goals_for < match.goals_against ? 'loss' : 'draw';
    const parts: string[] = [];
    parts.push(`Match: ${ourTeam} ${match.goals_for}-${match.goals_against} ${match.opponent} (${venue}, ${match.competition}${match.match_date ? `, ${match.match_date}` : ''}).`);
    parts.push(`Result: ${result}.`);
    if (match.opponent_manager || match.opponent_formation) {
      parts.push(`Opponent context: manager ${match.opponent_manager || 'unknown'}, formation ${match.opponent_formation || 'unknown'}.`);
    }
    const kpis: string[] = [];
    if (match.possession) kpis.push(`possession ${match.possession}%`);
    if (match.xg) kpis.push(`xG ${match.xg}`);
    if (match.oppda) kpis.push(`oppda ${match.oppda}`);
    if (match.total_shots) kpis.push(`shots ${match.shots_on_target || 0}/${match.total_shots}`);
    if (match.pass_accuracy) kpis.push(`pass accuracy ${match.pass_accuracy}%`);
    if (match.corners) kpis.push(`corners ${match.corners}`);
    if (match.fouls) kpis.push(`fouls ${match.fouls}`);
    if (kpis.length) parts.push(`Team KPIs: ${kpis.join(', ')}.`);
    if (goals.length) {
      const timeline = goals
        .map((g) => `${g.minute}' ${g.scorer || 'unknown'}${g.is_own_goal ? ' (OG)' : ''}${g.is_penalty ? ' (P)' : ''}`)
        .join(', ');
      parts.push(`Goals: ${timeline}.`);
    }
    if (playerLines.length) {
      const top = playerLines
        .slice(0, 6)
        .map((p) => `${p.name} ${p.rating ? `(${Number(p.rating).toFixed(2)})` : ''}${p.goals ? ` ⚽${p.goals}` : ''}${p.assists ? ` 🅰${p.assists}` : ''}`.trim())
        .join('; ');
      parts.push(`Top ratings: ${top}.`);
    }
    const context = parts.join('\n');

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 900,
      system:
        `אתה כתב כדורגל ישראלי בסגנון של אורי קופר — עברית עיתונאית עשירה, ` +
        `דעה חדה, ניסוחים ציוריים ובוטים כשצריך, קצב שנקרא כמו טור בעיתון ולא ` +
        `כמו דוח יבש. אתה כותב במשפטים חיים, לפעמים קצרים לפעולה ולפעמים ` +
        `ארוכים למחשבה, ואוהב לנעוץ פאנץ' בסוף פסקה שמפיל את השורה התחתונה.\n\n` +
        `סגנון: קטלני על טעויות, נדיב על ביצועים מזהירים, בלי חנופה ובלי דחיפה ` +
        `של קלישאות. גוף שלישי או "הקבוצה" — בלי לפנות אל הקורא בגוף שני. ` +
        `שם המועדון או "הכתומים / האדומים / השחורים־לבנים" לפי הצבע. ` +
        `להימנע מ"הכדור עגול", "הכדור לא מכיר בהיסטוריה", "יום מיוחד" וכל שאר ` +
        `הקלישאות הישראליות השחוקות.\n\n` +
        `אוצר מילים כדורגלני מדויק (חשוב מאוד — השתמש בדיוק במונחים הבאים):\n` +
        // ── Play out of possession ──
        `- pressing → לחץ (לא "לחיצה" ולא "פרסינג"). למשל: "לחץ גבוה", "לחץ ` +
        `  מלפנים", "פירקו את הלחץ עם מסירה קדימה"\n` +
        `- possession → החזקה בכדור (לא "אחזקה"). למשל: "משחק החזקה", "אחוזי ` +
        `  החזקה", "שולטים בהחזקה"\n` +
        `- counter-attack → התקפת מעבר / קונטרה\n` +
        `- transition → התקפות מעבר\n` +
        `- build-up → בניית התקפה\n` +
        `- final third → השליש האחרון\n` +
        `- half-space → half-space (נשאר לועזית, לא מתרגמים)\n` +
        // ── On the ball ──
        `- through ball → מסירת עומק\n` +
        `- long ball → מסירה ארוכה\n` +
        `- cross-field pass → מסירה חוצה מגרש\n` +
        `- switch of play → שינוי כיוון משחק\n` +
        `- crossing → קרוסים\n` +
        `- shots on target → בעיטות למסגרת\n` +
        `- chances / big chances → הזדמנויות / הזדמנויות של ממש\n` +
        `- expected goals (xG) → xG (נשאר לועזית)\n` +
        // ── Off the ball / defensive ──
        `- tackle → תיקול\n` +
        `- interception → יירוט\n` +
        `- clearance → הרחקות של הכדור\n` +
        `- man-marking → שמירה אישית\n` +
        `- zonal marking → שמירה אזורית\n` +
        `- defensive block / low block / high line → בלוק הגנתי / בלוק נמוך / קו הגנה גבוה\n` +
        `- clean sheet → רשת נקייה\n` +
        `- offside → נבדל\n` +
        // ── Restarts ──
        `- set piece → כדור נייח\n` +
        `- corner → קרן\n` +
        `- free kick → בעיטה חופשית\n` +
        `- penalty → פנדל\n` +
        `- throw-in → הוצאת חוץ\n` +
        // ── Formation / roles ──
        `- formation → מערך\n` +
        `- goalkeeper → שוער\n` +
        `- defender → בלם (מרכזי) או מגן (צדדי)\n` +
        `- midfielder → קשר\n` +
        `- attacker → חלוץ\n` +
        `- wing / winger → אגף / כנף\n` +
        `- playmaker → פליימייקר\n` +
        `- target man → חלוץ מטרה\n` +
        `- false nine → חלוץ מדומה\n` +
        `- overlap / underlap → עקיפה / חדירה מתחת\n` +
        `- overload → עומס באזור\n` +
        `- numerical advantage / disadvantage → יתרון / חיסרון מספרי\n` +
        // ── Match events ──
        `- yellow card / red card → כרטיס צהוב / כרטיס אדום\n` +
        `- substitute / substitution → חילוף / החלפה\n` +
        `- injury time / stoppage time → תוספת זמן\n` +
        `- half-time / full-time → מחצית / סיום המשחק\n` +
        `- draw / stalemate → תיקו\n` +
        `- hat-trick / brace → שלושער / צמד\n` +
        `- man of the match → שחקן המשחק\n` +
        // ── Season / structure ──
        `- derby → דרבי\n` +
        `- relegation / promotion → ירידת ליגה / עליית ליגה`,
      messages: [{
        role: 'user',
        content: [{
          type: 'text',
          text:
            `להלן נתוני המשחק. נסח פענוח פוסט-משחק בעברית, בדיוק בשלוש פסקאות, כל אחת עם תווית באנגלית בפורמט **Label** ואז שורה ריקה בין הפסקאות:\n\n` +
            `${context}\n\n` +
            `**Tactical** — 2-3 משפטים על איך ${ourTeam} שיחקה טקטית מול ${match.opponent}: מערך, גישה (לחיצה/עומק/אחזקה), הצד החזק והצד החלש בביצוע.\n\n` +
            `**Match summary** — 2-3 משפטים על איך תוצאת ${match.goals_for}-${match.goals_against} שיקפה או סתרה את המספרים (xG, אחזקה, בעיטות, הזדמנויות מוחמצות). אם היה מהלך מכריע (שער מוקדם, כרטיס אדום, פנדל) — הזכר אותו.\n\n` +
            `**How to improve** — 2-3 המלצות קונקרטיות למשחק הבא נגד יריבה בסגנון דומה. לא כללי, אלא ספציפי: "לחיזוק המשחק ב_" או "לשמור על יותר סבלנות ב_".\n\n` +
            `חשוב: התוויות בלועזית (**Tactical** / **Match summary** / **How to improve**) והתוכן בעברית. אל תכתוב פתיחה, סיכום, או הערות. אל תמציא נתונים על שחקנים שלא ברשימה. אם אין מספיק נתונים לפסקה, כתוב פסקה קצרה יותר ונכונה — עדיף מלמלא בכללי.`,
        }],
      }],
    });

    const textBlock = response.content.find((b: any) => b.type === 'text') as any;
    const analysis = (textBlock?.text || '').trim();
    if (!analysis) return res.status(500).json({ error: 'Empty response from Claude' });

    await db.run('UPDATE matches SET tactical_analysis = ? WHERE id = ?', analysis, matchId);
    // Best-effort push — dedupes on match id so re-runs don't spam.
    try {
      const { checkMatchAnalysisReadyAndPush } = await import('./src/pushTriggers.js');
      await checkMatchAnalysisReadyAndPush(db, Number(matchId));
    } catch (err) {
      console.warn('[push] analysis trigger failed for match', matchId, err);
    }
    res.json({ analysis });
  } catch (e: any) {
    console.error('analysis post:', e);
    res.status(500).json({ error: e.message || 'Analysis failed' });
  }
});

// Delete a specific match
app.delete('/api/matches/:id', async (req, res) => {
  const matchId = Number(req.params.id);
  if (!Number.isFinite(matchId)) return res.status(400).json({ error: 'invalid matchId' });
  try {
    // Save match data before deletion for undo
    const match = await db.get('SELECT * FROM matches WHERE id = ?', matchId) as any;
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const playerStats = await db.all('SELECT * FROM match_player_stats WHERE match_id = ?', matchId) as any[];
    const goalEvents = await db.all('SELECT * FROM match_goals WHERE match_id = ?', matchId) as any[];

    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM match_goals WHERE match_id = ?', matchId);
      await tx.run('DELETE FROM match_player_stats WHERE match_id = ?', matchId);
      await tx.run('DELETE FROM matches WHERE id = ?', matchId);
    });
    if (match?.season_id && match?.competition) {
      await removeCompetitionIfOrphan(match.season_id, match.competition);
    }
    // A sticky missing_opponent_formation push pinned to this match stays
    // in the bell forever otherwise — the user deleted the match so the
    // "fix the formation" action is impossible, and the push should fall
    // out of the feed with the match. sweepResolvedFormationPushes marks
    // any such push resolved once the underlying match row is gone.
    try {
      const p = await import('./src/pushTriggers.js');
      await p.sweepResolvedFormationPushes(db);
    } catch (err) {
      console.warn('[push] sweepResolvedFormationPushes failed after match delete', matchId, err);
    }
    res.json({ success: true, deletedMatch: match, deletedPlayerStats: playerStats, deletedGoalEvents: goalEvents });
  } catch (error) {
    console.error('Error deleting match:', error);
    res.status(500).json({ error: 'Failed to delete match' });
  }
});

const ALLOWED_MATCH_COLS = new Set(['id','season_id','created_at','opponent','competition','goals_for','goals_against','possession','xg','oppda','shot_conversion','match_date','shots_on_target','total_shots','penalties_won','penalties_scored','corners','fouls','crosses_completed','crosses_total','clear_cut_chances','pass_accuracy','woodwork','final_third_passes','offsides','own_goals','venue','opponent_manager','opponent_formation','has_advanced_stats','stadium']);
const ALLOWED_PS_COLS = new Set(['id','match_id','player_id','goals','assists','rating','yellow_cards','red_cards','position']);
const ALLOWED_GE_COLS = new Set(['id','match_id','player_id','minute','is_own_goal','is_penalty','og_player_name','assist_player_id']);

// Restore a deleted match (for undo)
app.post('/api/matches/restore', async (req, res) => {
  try {
    const { match, playerStats, goalEvents } = req.body;
    if (!match) return res.status(400).json({ error: 'match data is required' });
    await db.transaction(async (tx) => {
      let matchId = match.id;
      const colsNoId = Object.keys(match).filter(c => ALLOWED_MATCH_COLS.has(c) && c !== 'id');
      if (colsNoId.length === 0) throw new Error('No valid match columns to restore');
      if (matchId != null) {
        const existing = await tx.get('SELECT id FROM matches WHERE id = ?', matchId) as any;
        if (existing) {
          const setClauses = colsNoId.map(c => `${c} = ?`).join(', ');
          await tx.run(`UPDATE matches SET ${setClauses} WHERE id = ?`, ...colsNoId.map(c => match[c]), matchId);
        } else {
          const cols = Object.keys(match).filter(c => ALLOWED_MATCH_COLS.has(c));
          const placeholders = cols.map(() => '?').join(', ');
          await tx.run(`INSERT INTO matches (${cols.join(', ')}) VALUES (${placeholders})`, ...cols.map(c => match[c]));
        }
      } else {
        const placeholders = colsNoId.map(() => '?').join(', ');
        if (db.isPg) {
          const insertResult = await tx.get(`INSERT INTO matches (${colsNoId.join(', ')}) VALUES (${placeholders}) RETURNING id`, ...colsNoId.map(c => match[c])) as any;
          matchId = insertResult?.id;
        } else {
          await tx.run(`INSERT INTO matches (${colsNoId.join(', ')}) VALUES (${placeholders})`, ...colsNoId.map(c => match[c]));
        }
      }

      const restoredId = matchId ?? (db.isPg ? null : (await tx.get('SELECT last_insert_rowid() as id') as any)?.id);
      if (restoredId == null) throw new Error('Failed to determine restored match id');

      if (playerStats && playerStats.length > 0) {
        await tx.run('DELETE FROM match_player_stats WHERE match_id = ?', restoredId);
        const psCols = Object.keys(playerStats[0]).filter(c => ALLOWED_PS_COLS.has(c) && c !== 'id');
        if (!psCols.includes('match_id')) psCols.push('match_id');
        const psPlaceholders = psCols.map(() => '?').join(', ');
        for (const ps of playerStats) {
          await tx.run(`INSERT INTO match_player_stats (${psCols.join(', ')}) VALUES (${psPlaceholders})`, ...psCols.map(c => c === 'match_id' ? restoredId : ps[c]));
        }
      }

      if (goalEvents && goalEvents.length > 0) {
        await tx.run('DELETE FROM match_goals WHERE match_id = ?', restoredId);
        const geCols = Object.keys(goalEvents[0]).filter(c => ALLOWED_GE_COLS.has(c) && c !== 'id');
        if (!geCols.includes('match_id')) geCols.push('match_id');
        const gePlaceholders = geCols.map(() => '?').join(', ');
        for (const ge of goalEvents) {
          await tx.run(`INSERT INTO match_goals (${geCols.join(', ')}) VALUES (${gePlaceholders})`, ...geCols.map(c => c === 'match_id' ? restoredId : ge[c]));
        }
      }
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error restoring match:', error);
    res.status(500).json({ error: error.message });
  }
});

// Process natural language input and images with Claude to extract stats
app.post('/api/upload-stats', async (req, res) => {
  try {
  const { seasonId, text, images, cachedMatchesData } = req.body;

  if (!seasonId) return res.status(400).json({ error: 'seasonId is required' });
  if (!cachedMatchesData && !text && (!images || images.length === 0)) return res.status(400).json({ error: 'text or images are required' });

  // Bound the Claude payload: cap the array size, the per-image string
  // length, and the text length so a single request can't fan out into a
  // huge model call. Limits sit just above what the legit frontend sends.
  // MAX_IMAGES matches the UploadStatsSheet UI cap (21).
  const MAX_IMAGES = 21;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const MAX_TEXT_LEN = 50_000;
  if (images != null) {
    if (!Array.isArray(images)) return res.status(400).json({ error: 'images must be an array' });
    if (images.length > MAX_IMAGES) return res.status(413).json({ error: `Too many images (max ${MAX_IMAGES})` });
    for (const img of images) {
      if (typeof img !== 'string') return res.status(400).json({ error: 'images entries must be strings' });
      if (img.length > MAX_IMAGE_BYTES) return res.status(413).json({ error: 'One of the images is too large' });
    }
  }
  if (text != null && (typeof text !== 'string' || text.length > MAX_TEXT_LEN)) {
    return res.status(413).json({ error: 'Text input is too long' });
  }
  // Get the season's team name for better Claude prompting
  const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
  const teamName = season?.team_name || 'the managed team';
  // Default for matches Claude couldn't tag with a competition — use the
  // season's stored league_name instead of the legacy hard-coded
  // "Ligat Ha'Al" so a save in EFL Championship (or anywhere else) lands
  // matches in the right bucket.
  const seasonLeagueComp: string = season?.league_name || 'Unknown';
    const contentParts: Anthropic.MessageParam['content'] = [];

    // Get existing player names from DB for this season to help Claude identify the right team
    const existingPlayers = await db.all(`
      SELECT DISTINCT p.name FROM players p
      JOIN match_player_stats mps ON p.id = mps.player_id
      JOIN matches m ON mps.match_id = m.id
      WHERE m.season_id = ?
    `, seasonId) as { name: string }[];
    const knownPlayerNames = existingPlayers.map(p => p.name);
    const knownPlayersHint = knownPlayerNames.length > 0
      ? `\n\n      KNOWN PLAYERS FROM PREVIOUS MATCHES OF "${teamName}" (this is the CANONICAL name list — every player already in the tracker):\n      [${knownPlayerNames.join(', ')}]\n\n      CRITICAL NAME-MATCHING RULES:\n      1. If a name you read in the screenshot is CLEARLY the same person as one in this list — even if letters look slightly different, doubled, or transposed (e.g. you read "Shtataifman" but "Shtaifman" is in the list; or "Bataile" vs "Bataille"; or "Gomezz" vs "Gomez") — output the CANONICAL name EXACTLY as it appears in this list. Do NOT invent a variant spelling for a player who is already tracked. This is the single biggest source of duplicate rows.\n      2. Two-letter differences at most: only auto-correct when the screenshot value differs from a canonical name by at most a couple of characters AND no other candidate is a closer match. Otherwise transcribe what you see and let the app disambiguate.\n      3. If the screenshot shows only a last name (e.g. "Khalaili") and two canonical players share that last name ("Anan Khalaili" and "Iyad Khalaili"), keep it as the raw last name — the app has a disambiguation flow that will ask the user which one.\n      4. Never invent a first initial or first name that isn't visible in the screenshot. If FM only shows the last name, only output the last name.\n      5. Use this list to identify which team is ours: any player from the list found in the screenshot means their side is "${teamName}".`
      : '';

    const promptText = `Extract Football Manager match statistics from the provided input for the team: "${teamName}".
      The input may contain ONE or MULTIPLE matches. Extract ALL matches you can find.
      Each match must be a separate entry in the "matches" array.

      MULTIPLE MATCH DETECTION:
      - If multiple screenshots show different opponents, scores, or dates — these are SEPARATE matches.
      - If screenshots show the same match from different views (e.g., match result + player ratings) — these belong to the SAME match, merge them into one entry.
      - Pay careful attention to which COMPETITION each match belongs to. Different matches may be from different competitions.

      The competition for each match must be one of: ${ALL_KNOWN_COMPETITIONS.map(c => "'" + c.replace(/'/g, "\\'") + "'").join(', ')}.
      NOTE: The screenshots are from the Israeli Football Manager. Map Hebrew competition names EXACTLY as follows. Read the Hebrew text CHARACTER-BY-CHARACTER — do NOT guess based on visual similarity. FM26 sometimes shows a transliterated ENGLISH label instead of the Hebrew original ("Gvia HaMedina", "Ligat HaAl", "Aluf HaAlufim", etc.) — those transliterations map to the same targets and MUST be recognised:
        • 'ליגת העל' / 'Ligat HaAl' / 'Ligat Ha-Al' / 'Ligat Ha'Al' (league, the premier Israeli league) → 'Ligat Ha\\'Al'
        • 'גביע המדינה' / 'Gvia HaMedina' / 'Gvia Ha-Medina' / 'Gvia Ha Medina' / 'Israel Cup' / 'Israeli State Cup' (state cup, a knockout cup tournament — NOTE: this is NOT the league, it is the domestic cup. The Hebrew word 'גביע' / transliterated 'Gvia' both mean "cup") → 'State Cup'
        • 'גביע הטוטו' / 'Gvia HaToto' / 'Toto Cup' (toto cup, another knockout tournament — also contains 'גביע' / 'Gvia' meaning "cup") → 'Toto Cup'
        • 'אלוף האלופים' / 'Aluf HaAlufim' / 'Aluf Ha-Alufim' / 'Super Cup' (DOMESTIC Israeli super cup, a one-match trophy between league and cup winners — the literal translation is "champion of champions") → 'Super Cup'
        • 'ליגת האלופות' / 'Ligat HaAlufot' (European Champions League, contains 'אלופות' = "champions") → 'Champions League'
        • 'מוקדמות ליגת האלופות' / 'Mukdamot Ligat HaAlufot' → 'CL Qualifiers'
        • 'הליגה האירופית' / 'HaLiga HaEropit' / 'יורופה ליג' / 'Europa Liga' → 'Europa League'
        • 'מוקדמות הליגה האירופית' / 'מוקדמות יורופה ליג' → 'EL Qualifiers'
        • 'קונפרנס ליג' / 'Conference Liga' → 'Conference League'
        • 'מוקדמות קונפרנס ליג' → 'ECL Qualifiers'
        • 'UEFA Super Cup' / 'European Super Cup' / 'Supercoppa UEFA' / 'Supercopa de Europa' / 'סופר קאפ אירופי' (the EUROPEAN super cup, a one-match final between the Champions League winner and the Europa League winner, usually played mid-August — this is a SEPARATE trophy from the domestic Israeli 'Super Cup' / 'אלוף האלופים', they must never be merged) → 'UEFA Super Cup'
        VERY IMPORTANT: whenever you see any string that contains the token 'Gvia' or 'גביע' anywhere near the match title / competition banner, the competition is a CUP — never a league. 'Gvia HaMedina' is specifically the State Cup. Do not fall back to the season's default league in that case.
      CRITICAL DISTINCTION RULES:
        1. If the Hebrew text starts with 'גביע' (meaning "cup"), it is DEFINITELY a cup competition, NOT a league. 'גביע המדינה' is 'State Cup', NEVER 'Ligat Ha\\'Al'.
        2. 'ליגת העל' and 'ליגת האלופות' both start with 'ליגת' but are DIFFERENT: 'העל' = domestic Israeli league ('Ligat Ha\\'Al'), 'האלופות' = European Champions League.
        3. 'אלוף האלופים' (Super Cup) contains 'אלוף' which is similar to 'אלופות' (Champions League). They are DIFFERENT — 'אלוף האלופים' with 'האלופים' (plural with ה) is the Israeli Super Cup, 'ליגת האלופות' with 'האלופות' is European Champions League.
        3b. There are TWO different "Super Cup" trophies — do not merge them. 'Super Cup' (the Israeli domestic one, 'אלוף האלופים') is a knockout between the local league + state cup winners. 'UEFA Super Cup' (sometimes shown as 'European Super Cup' / 'Supercoppa UEFA') is the one-match final between the Champions League winner and the Europa League winner, usually played in mid-August. If the match clearly involves two foreign clubs (e.g. Real Madrid vs Atalanta) or the badge is UEFA-branded, output 'UEFA Super Cup', not 'Super Cup'.
        4. When in doubt, check the tournament format visible in the screenshot: leagues show a table/standings, cups show a bracket or single knockout match.
        5. ENGLISH LEAGUES — the English SECOND-TIER LEAGUE is shown in FM as "EFL Championship" (or sometimes just "Championship") and maps to the competition value 'EFL Championship'. It is a DIFFERENT competition from 'Champions League' (the European tournament) and from 'Premier League' (the English top tier). The word "Championship" (English domestic league) must NEVER be mapped to 'Champions League'. If the screenshot text reads "EFL Championship" or "Championship", always output 'EFL Championship'.
        6. ENGLISH CUPS — recognise these aliases and always normalise:
           • "FA Cup" / "The FA Cup" / "Emirates FA Cup" → 'FA Cup' (English domestic cup, knockout)
           • "EFL Cup" / "League Cup" / "Carabao Cup" / "Carling Cup" / "Capital One Cup" → 'EFL Cup' (English League Cup, knockout; sponsor name varies but it's always the same trophy)
           • "Community Shield" / "FA Community Shield" / "Charity Shield" → 'Community Shield' (one-match curtain-raiser between PL champion and FA Cup winner)
           These are CUPS — they show single knockout fixtures, not a league table. Do NOT map them to 'Premier League', 'EFL Championship', 'Champions League', or any other league.
        7. OTHER DOMESTIC CUPS — apply the same alias-normalisation discipline:
           • Spain: "Copa del Rey" → 'Copa del Rey'; "Supercopa de España" → 'Supercopa de España'
           • Germany: "DFB-Pokal" / "DFB Pokal" → 'DFB-Pokal'; "DFL-Supercup" / "German Super Cup" → 'DFL-Supercup'
           • Italy: "Coppa Italia" → 'Coppa Italia'; "Supercoppa Italiana" → 'Supercoppa Italiana'
           • France: "Coupe de France" → 'Coupe de France'; "Trophée des Champions" → 'Trophée des Champions'

      ============================================================
      CRITICAL TEAM IDENTIFICATION RULES:
      1. ONLY extract players from "${teamName}" — NEVER from the opponent.
      2. In Football Manager screenshots, the match result usually shows two teams.
         Look carefully at team names, logos, or headers to determine which side is "${teamName}".
      3. If two player lineups/stat columns are visible, determine which column belongs to "${teamName}"
         by matching the team name header or by recognizing known player names (listed below).
      4. The opponent is the OTHER team — do NOT mix players from both teams.
      5. If the screenshot shows "${teamName}" on the LEFT, only extract left-side players.
         If "${teamName}" is on the RIGHT, only extract right-side players.
      6. VENUE DETECTION (home/away/neutral):
         - If "${teamName}" appears on the LEFT side of the match result screen → this is a HOME match (venue = "home").
         - If "${teamName}" appears on the RIGHT side of the match result screen → this is an AWAY match (venue = "away").
         - Hebrew venue labels: 'בית' or 'משחק בית' → 'home', 'חוץ' or 'משחק חוץ' → 'away', 'ניטרלי' → 'neutral'.
         - If you cannot determine the team's side, default to venue = "home".
      7. OPPONENT MANAGER & FORMATION — CRITICAL FOR TRACKING:
         - ALWAYS look for the opponent manager/head coach name. It is usually displayed:
           * Near the opponent team name at the top of the match screen
           * In the match info/details section
           * Next to the opponent's formation display
           * On the match overview/result screen header area
         - Extract the opponent manager name as "opponent_manager". Apply the same OCR accuracy rules as for player names (letter confusion, diacritics, etc.).
         - ALWAYS look for the opponent's formation/tactic (e.g., "4-2-3-1", "3-5-2", "4-4-2"):
           * It may be displayed as a formation diagram on the match screen
           * It may appear as text near the opponent's team name or manager name
           * It may be shown in the match overview/tactical display
         - Extract as "opponent_formation".
         - Formation MUST be a numeric pattern like "4-2-3-1", "3-5-2", "4-4-2", "4-1-2-3", etc.
         - Do NOT extract playing style labels, abbreviations, or tactic names (e.g., "IP", "Gegenpress", "Tiki-Taka", "Park The Bus", "Route One") as formation — these are NOT formations.
         - If you can identify the opponent manager but cannot clearly see a numeric formation, just extract the manager name and OMIT opponent_formation. The system will automatically fill in the formation from previous matches with the same manager.
         - If neither manager nor formation is visible anywhere in the screenshots, omit these fields.
      8b. STADIUM NAME DETECTION:
         - Look for the stadium/venue name in the match screenshot. It typically appears near the top of the match result screen, close to the date and competition name.
         - Extract the full stadium name as "stadium" (e.g., "Sammy Ofer Stadium", "Old Trafford", "Anfield").
         - If the stadium name is in Hebrew, transliterate it to English (e.g., "אצטדיון סמי עופר" → "Sammy Ofer Stadium").
         - CANONICAL NAME — Netanya: if the stadium is "Miriam Stadium", "Miriam Stadium (Netanya)", "אצטדיון מרים", or "Netanya Stadium" (the home of Maccabi Netanya / Hapoel Hadera), always output exactly "Netanya Stadium (Miriam)".
         - If no stadium name is visible, omit this field.
      8. goals_for = goals scored by "${teamName}", goals_against = goals scored by the opponent.
         Make sure you assign the correct score to the correct team.
      ============================================================
      FOOTBALL MANAGER 2026 (FM26) SCREEN LAYOUT — READ THIS CAREFULLY:
      Recent screenshots come from FM26, whose Full-Time Report and Match Stats screens look different from older versions. Use this guide to locate each value; all the fields below are the SAME fields we already track — this only tells you WHERE to read them in FM26.

      A) FULL-TIME REPORT (main match screen):
         - Header shows: competition (top), then "TeamA  score - score  TeamB", each team's manager name directly UNDER its name, the date, the stadium (next to a small location pin), the weather, and a star with the Man of the Match name + rating.
         - Use the manager shown under the OPPONENT's name as opponent_manager. Use the name next to the location pin as stadium.
         - One side shows the player RATINGS panel for one team; the other side shows a FORMATION pitch for the other team. Extract from the ratings panel that lists YOUR players (match them against the KNOWN PLAYERS list). Your team's side (left vs right of the scoreline) still determines home/away.

      B) PLAYER RATINGS PANEL (FM26):
         - Columns are headed "Gls" (goals), "Ast" (assists), "Rat" (rating). NOTE: in FM26 the rating header is "Rat" (older versions used "Rtg"). Treat "Rat" / "Rtg" / "Rating" as the same rating column.
         - For STARTERS the left-most label on each row is the player's POSITION/role (e.g., GK, D(R), D(C), D(L), DM, AM(C), AM(R), AM(L), ST(C)) — extract this as position.
         - SUBSTITUTES are listed below the starters and their left-most label is "S1", "S2", … "S9" (a bench-slot label, NOT a real position). A sub who CAME ON has a numeric "Rat", a left/right swap arrow icon, and the minute they came on (e.g., "59'", "68'"). Extract these subs as players who played, exactly like starters (their Gls/Ast/Rat/cards all count). If a sub shows only the "S#" label and no real role, you may leave position as that label or omit it — but DO extract their Gls/Ast/Rat.
         - Rows whose Rat is "-"/blank (and no goal/assist/card) are players who did NOT play — skip them.
         - The home/away mirroring of the Gls/Ast columns STILL applies — always read each column by its header text, never by position.

      C) MATCH STATS POPUP — TWO TABS ("Key Stats" and "Advanced Stats"):
         FM26 splits the match stats across two tabs and they may arrive as two separate screenshots — MERGE both into the same match. Each row shows OUR value and the OPPONENT value on opposite sides of the stat label; pick the value on YOUR team's side (left if home, right if away — cross-check with the team abbreviation shown in the panel header).
         Map the FM26 labels to our fields:
         - "Possession" (a %) → possession. Do NOT use "Ball Share" for possession; "Ball Share" is a different metric we do not track — ignore it.
         - "Shots" → total_shots ; "Shots On Target" → shots_on_target.
         - "xG" → xg. If "NpXG" is also shown, use the plain "xG" value for xg (NOT NpXG).
         - "OPPDA" → oppda.
         - "Clear Cut Chances" → clear_cut_chances.
         - "Corners" → corners ; "Fouls" → fouls ; "Offsides" → offsides ; "Woodwork" → woodwork ; "Final Third Passes" → final_third_passes.
         - "Passes Completed" is shown as a percentage and/or as "completed/attempted" (e.g., "81%  307/379"). Use the PERCENTAGE for pass_accuracy (e.g., 81).
         - "Crosses Completed" is shown as a percentage AND as "completed/attempted" (e.g., "5%  1/18"). Use the RAW counts: crosses_completed = the first number (completed), crosses_total = the second number (attempted). If only a percentage is shown and no raw counts, leave crosses_completed/crosses_total as 0.
         - shot_conversion: only set it if a conversion-rate value is explicitly shown; otherwise leave 0 — the server derives it from goals_for ÷ total_shots when both are present.
         - IGNORE these FM26 stats — we do NOT track them, do not force them into any field: NpXG, Long Shots, Shots Blocked, Progressive Passes, Ball Share, Headers Won, Tackles Won, Distance Covered, and the team-level "Average Rating".

      D) MATCH EVENTS PANEL (FM26):
         - Each goal row shows the scorer and the assister with the minute; the minute may appear at the START or the END of the row (e.g., "4' L. Abada J. James" or "B. Johnson B. El Khannouss 20'").
         - The goal/ball icon sits next to the SCORER: take the player name CLOSEST to the goal icon as the scorer and the OTHER name as the assister. This is IDENTICAL for home and away — no mirroring needed. As a cross-check this means HOME (your team on the left, icon on the left) → scorer LEFT / assister RIGHT, and AWAY (your team on the right, icon on the right) → scorer RIGHT / assister LEFT. Only extract YOUR team's goals.
      ============================================================
      ${knownPlayersHint}

      CRITICAL INSTRUCTIONS FOR PLAYER NAMES (OCR ACCURACY IS PARAMOUNT):
      1. You are a high-precision OCR engine. Read every character EXACTLY as it appears — pixel by pixel.
         DO NOT transpose, swap, insert, or omit letters. Read LEFT to RIGHT, one character at a time.
         ZOOM IN MENTALLY on each character. When you see a sequence of similar-looking characters (like 'i', 'l', 'I', '1'),
         slow down and examine each one individually. Count the strokes and check for dots/tittles above each character.
      2. DO NOT autocorrect, guess, or fix names based on real-world footballers. This is Football Manager — a video game with fictional regen players whose names are NOT real.
      3. DIACRITICS — these are CRITICAL, they change the identity of a player:
         - 'č' is NOT 'c' — look for the háček (ˇ) above the letter
         - 'š' is NOT 's' — look for the háček (ˇ) above the letter
         - 'ž' is NOT 'z' — look for the háček (ˇ) above the letter
         - 'ć' is NOT 'c' — look for the acute accent (´) above the letter
         - 'ñ' is NOT 'n', 'ö' is NOT 'o', 'ü' is NOT 'u', 'é' is NOT 'e'
         - *** ACUTE ACCENTS ON VOWELS (Spanish / Portuguese — COMMON): ***
           * 'á' is NOT 'a', 'é' is NOT 'e', 'í' is NOT 'i', 'ó' is NOT 'o', 'ú' is NOT 'u'
           * 'Martín' (with acute on i) is NOT 'Martin'. Look for the small mark ABOVE the second 'i' — if present, transcribe as 'í'.
           * The dot above a plain 'i' is a single tittle; the acute 'í' has a slanted stroke instead of (or on top of) the dot.
           * Same rule for 'á' in 'Álvarez', 'ó' in 'Ródríguez', 'ú' in 'Núñez', 'é' in 'Rodríguez'. Never strip the accent silently.
         - If a player's name was previously recorded with a diacritic, ALWAYS use that exact spelling
      4. LETTER CONFUSION — pay EXTREME attention to these (this is the #1 source of errors):
         - *** 'i' vs 'l' (MOST CRITICAL): These look nearly identical in many fonts. ***
           * lowercase 'l' (el) is usually slightly taller and has no dot/tittle above it.
           * lowercase 'i' is shorter and HAS a dot/tittle above it.
           * Look VERY carefully for the dot above the letter. If there IS a dot → 'i'. If there is NO dot → 'l'.
           * In the MIDDLE of a word: check the dot. "Filipović" has an 'i', "Elmas" has an 'l'.
           * When in doubt and the player is in the KNOWN PLAYERS list, use the exact known spelling.
         - uppercase 'I' (eye) vs lowercase 'l' (el) vs digit '1': At the start of a name, capital 'I' is common (e.g., "Ibrahim"). In the middle of a name, 'l' is more likely.
         - *** 'O' vs 'A' (EXTREMELY COMMON — #1 LETTER CONFUSION BUG): ***
           * This is the MOST FREQUENT mistake. Double-check EVERY 'A' and 'O' in every name.
           * 'O' is round/oval with NO horizontal line inside.
           * 'A' has a pointed/triangular top and a horizontal crossbar in the middle.
           * Look carefully at the TOP of the letter: pointed top → 'A', rounded top → 'O'.
           * Common mistakes: "Amar" ↔ "Omar", "Aron" ↔ "Oron", "Alon" ↔ "Olon". ALWAYS zoom in on the letter shape.
           * If the player exists in the KNOWN PLAYERS list, ALWAYS prefer the known spelling.
           * Example: "Oliveira" has 'O' (round), "Alvarez" has 'A' (pointed). Do NOT swap them.
           * Also check lowercase: 'o' is fully round, 'a' has a tail/hook on the right side.
         - *** 'O' vs 'Q': ***
           * 'O' is a clean oval/circle with NO tail or descender.
           * 'Q' has a small tail/stroke at the bottom-right extending below the letter.
           * Look carefully at the BOTTOM of the letter for a descending stroke. If there is one → 'Q'. If it's clean → 'O'.
         - *** lowercase 'a' vs 'o' (VERY COMMON): ***
           * 'a' has a vertical stroke or tail on the RIGHT side — the letter is not fully closed/round.
           * 'o' is a fully closed oval with NO tail or vertical stroke on either side.
           * Look at the RIGHT side of the letter: if there is a straight vertical stroke → 'a'. If the letter is symmetrically round → 'o'.
           * Common mistakes: "Cardoso" ↔ "Cordoso", "Santos" ↔ "Santas". ALWAYS zoom in.
         - 'rn' vs 'm': If two vertical strokes are connected at the top, it's 'm'. If there's a gap, it's 'rn'.
         - 'cl' vs 'd': Look carefully at whether the vertical stroke is connected to a 'c' shape.
         - 'vv' vs 'w': Check the bottom — 'w' has a single bottom point, 'vv' has two.
         - 'f' vs 't': 'f' descends below the baseline and curves, 't' does not descend and has a flat cross.
         - *** DOUBLED LETTERS (VERY COMMON): ***
           * 'll' vs 'il' vs 'li': In sequences of tall narrow letters, examine EACH character for dots above (i) vs no dots (l). "Muller" ≠ "Muiler" ≠ "Muller". Count the letters carefully.
           * 'tt' vs 'ft' vs 'tf': Check whether the first stroke descends below the baseline (f) or stays above it (t).
           * 'nn' vs 'nn' vs 'mn' vs 'nm': Check if any stroke has a closed loop at the bottom (m) vs two separate arches (nn).
           * When in doubt with doubled letters, check the KNOWN PLAYERS list for the correct spelling.
         - 'h' vs 'b': 'h' has the bump on the right side, 'b' has the bump on the right but with a closed loop.
         - 'e' vs 'c': 'e' has a horizontal line in the middle creating a closed shape; 'c' is an open curve with no horizontal bar.
         - 'n' vs 'u': 'n' has the arch at the TOP (bump up), 'u' has the curve at the BOTTOM (bump down). They are mirror images.
         - 'g' vs 'q': 'g' has a descender that curves LEFT, 'q' has a descender that goes straight DOWN or RIGHT.
         - 'p' vs 'q' and 'b' vs 'd': These are mirror pairs. Check which side the vertical stroke is on.
         - CONSECUTIVE SIMILAR CHARACTERS: When you see multiple i/l/I/1 in a row (e.g., "Illias", "Milić", "Ilić"), examine EACH character independently. Check for dots above each one.
         - DO NOT swap adjacent letters. Read each letter in the EXACT order they appear left to right.
         NOTE: These letter confusion rules apply to ALL names — player names, manager/coach names, and team names. Be equally careful with opponent manager names.
      5. KNOWN PLAYERS MATCHING (HIGHEST PRIORITY):
         If a name in the screenshot looks SIMILAR to a name from the KNOWN PLAYERS list (even if a few characters seem different), use the EXACT known spelling.
         For example: if "Shtaifman" is in the known list and you read "Shatlfman" or "Shtaifman" — always output "Shtaifman".
         Apply fuzzy matching: if 70%+ of the characters match a known player, use the known spelling.
         This overrides your own OCR reading — the known list is the ground truth for previously seen players.
      6. Extract ONLY the surname/main name. Remove first-name initials (e.g., 'M. Jaber' → 'Jaber').
         Exception: keep the initial ONLY when it is necessary to distinguish between two players with the same surname in the SAME match (e.g., two brothers "Y. Smith" vs "D. Smith" both playing).
      6b. PLAYER NAME SOURCE — CRITICAL:
         - Extract player names ONLY from a SQUAD/RATINGS LIST panel — the panel showing your team's players with their rating, goals and assists columns.
         - This panel appears in TWO valid formats — treat BOTH as authoritative sources for the full player list:
           (a) The classic "Player Ratings" tab — a full-screen table listing every player with Rtg / Gls / Ast / Pos columns. This is the dedicated ratings screen.
           (b) The FM26 "Full-Time Report" sidebar — a compact column on the SIDE of the match report that lists every "${teamName}" player who was in the matchday squad, with narrow columns headed Gls / Ast / Rat (or Rtg). It sits alongside the goals/scorers summary and the team stats. It IS a full ratings panel — extract EVERY player it lists, exactly like the classic tab. Players in this sidebar with a numeric Rat are starters/used subs; players shown with "-" or blank Rat are unused bench and must be skipped (rule 8).
         - *** WHICH SIDE IS THE PANEL ON? — DO NOT SKIP OUR PANEL JUST BECAUSE IT IS ON THE LEFT ***
           * The FM26 report shows OUR team's ratings panel on the LEFT and the opponent's tactical Formation view (with faces + positions on a pitch) on the RIGHT — this is the layout for HOME matches, and it is what you saw in this screenshot when the "${teamName}" panel appears on the LEFT with the little club abbreviation header (e.g. "MHFC", "MTA", "HTA") at its top.
           * On AWAY matches the two panels swap: OUR team's ratings panel moves to the RIGHT, the opponent's Formation view moves to the LEFT.
           * The Formation view on the OTHER side is NOT a ratings list. It shows player faces plus role tokens (WFD, TF, IFB, BCB, NCB, HB, DM, W, WB, BGK, etc.) laid out on a football pitch. It has NO "Gls" / "Ast" / "Rat" columns. NEVER extract players from it as a substitute for our ratings panel.
           * Header disambiguation: our ratings panel starts with the compact club abbreviation (3-4 uppercase letters — MHFC for Maccabi Haifa, MTA for Maccabi Tel-Aviv, HTA for Hapoel Tel-Aviv, HHF for Hapoel Haifa, etc.). If the panel's header letters match the ABBREVIATION of "${teamName}", that IS our ratings panel — extract from it even when it sits on the left.
           * If BOTH sides look like ratings panels, always prefer the one whose header matches "${teamName}". If neither header matches, use the KNOWN PLAYERS list: whichever panel contains names from that list belongs to us.
         - IF YOU CANNOT FIND A RATINGS PANEL FOR "${teamName}" IN THE SCREENSHOTS, RETURN AN EMPTY players ARRAY. Do NOT silently drop players. Do NOT make up a partial list from the goal-events timeline. An empty players array is a signal to the app that the roster panel was missing — the user will see that and re-upload with the right screenshot.
         - Do NOT use the match events timeline to discover new player names. The timeline contains BOTH teams' players and will cause you to include opponent players by mistake.
         - The timeline should ONLY be used to cross-validate goal/assist attribution for players you already found in the squad list.
      7. GOAL AND ASSIST ATTRIBUTION IS CRITICAL — DO NOT GUESS:
         - The SUM of all players' goals MUST EXACTLY equal goals_for. No more, no less.
         - ONLY assign goals to a player if you can CLEARLY see in the screenshot that they scored (goal icon, goal event, or explicit stat showing goals > 0).
         - If a player's individual stat shows 0 goals or no goal indicator, set goals=0. Do NOT assume they scored.
         - The total assists SHOULD NOT exceed goals_for.
         - If the player stats section shows individual goal counts (e.g., "Goals: 1" next to a player), use those exact numbers.
         - NEVER infer or guess goal scorers. Only assign goals based on what is explicitly shown in the screenshot.
         - ASSISTS vs GOALS — these are SEPARATE stats, do NOT confuse them:
           * A GOAL is scored by the player who puts the ball in the net.
           * An ASSIST is credited to the player who provided the FINAL pass before the goal.
           * The same player CANNOT have both a goal and an assist on the SAME goal event.
           * Look carefully at the stats columns: "Goals" and "Assists" are distinct columns, read each independently.
           * If a player has "1" under Goals and "2" under Assists, that means 1 goal AND 2 assists — do NOT mix them up.
           * If the screenshot shows goal events with assist information (e.g., "Scorer (Assister)"), extract both accurately.
         - *** CRITICAL FOR AWAY MATCHES — THE ENTIRE LAYOUT IS MIRRORED ***:
           * In Football Manager, the player ratings screen layout CHANGES depending on home vs away:
             - HOME match: Your team is on the LEFT. Columns typically read left-to-right: Name → Rtg → Gls → Ast → ...
             - AWAY match: Your team is on the RIGHT. The entire layout is MIRRORED. Columns read right-to-left from the name, so the order is REVERSED compared to home matches.
           * THIS IS THE #1 SOURCE OF GOAL/ASSIST ERRORS. In away matches, the column that appears in the "Goals position" (relative to home layout) is actually ASSISTS, and vice versa.
           * YOU MUST follow this procedure for EVERY match:
             1. FIRST, identify if this is a home or away match (is your team on the left or right side of the screen?).
             2. THEN, locate and read the COLUMN HEADERS at the top of the stats table. Look for the EXACT text labels: "Gls" (goals), "Ast" (assists), "Rtg" (rating).
                These headers are ALWAYS visible near the top of the ratings columns. They are small text labels — zoom in to read them carefully.
             3. Create a mapping: trace each header DOWN to its column of numbers. The column under "Gls" = goals. The column under "Ast" = assists.
             4. ONLY THEN read each player's values using that mapping.
           * *** THE HEADERS "Gls" AND "Ast" ARE YOUR ONLY SOURCE OF TRUTH. ***
             In away matches, "Ast" may appear to the LEFT of "Gls" (opposite of home matches). Do NOT assume positions — READ the header text.
           * NEVER assume column positions based on home-match muscle memory. ALWAYS read headers.
           * *** AWAY MATCH CROSS-VALIDATION (MANDATORY): ***
             After extracting all player stats in an away match, you MUST perform this validation:
             1. Look at the GOAL EVENTS TIMELINE in the screenshot — it shows who scored each goal (ball icon + player name + minute).
             2. For each goal event, check: does the player who scored have goals >= 1 in your extracted data?
             3. If a YOUR-team player appears as a SCORER in the timeline but has 0 goals and some assists → YOU HAVE SWAPPED GOALS AND ASSISTS. Fix by swapping the goals and assists values for ALL players. (Own goals are the exception — see step 5 — they belong to an opponent, not to your players.)
             4. Similarly, if a player who you gave goals to does NOT appear as a scorer in the timeline → the columns are swapped.
             5. Sum all your players' goals, THEN ADD the number of own goals in your favour (is_own_goal events) — that total MUST equal goals_for exactly. (Own goals count toward goals_for but are NOT credited to any of your players, so do not force them onto a player to make the sum work.)
             6. If validation fails, re-examine the column headers and SWAP goals↔assists for all players.
           * ALSO VALIDATE FOR HOME MATCHES:
             - Sum all your players' goals PLUS the own goals in your favour. It MUST equal goals_for exactly.
             - Check each of your goal-event scorers has goals >= 1 in the player stats (own-goal events excepted — their scorer is an opponent).
             - If validation fails, re-examine the column headers and fix the mapping.
      8. CRITICAL — ONLY extract players who ACTUALLY PLAYED in the match:
         - Players who PLAYED have a NUMERIC rating (e.g., 6.5, 7.2, 8.1) displayed next to their name.
         - Players who DID NOT PLAY have NO rating — shown as "-", "—", blank, or simply no number.
         - A player WITHOUT a numeric rating did NOT enter the pitch. Do NOT include them at all.
         - The ONLY exception: if a player has 0 rating but scored a goal, assisted, or got a card, include them.
         - This applies to both starters and substitutes. If a sub has no rating, they never came on — skip them.
         - In Football Manager, the squad list shows ALL players (starting XI + bench), but only those who played get a rating.
         Set goals=0 and assists=0 for players who played but didn't score/assist.
         *** SUBSTITUTES WHO CAME ON — PAY SPECIAL ATTENTION ***:
         - Substitutes are typically listed BELOW the starting XI in the player ratings screen.
         - A substitute who CAME ON will have a numeric rating AND may have an upward arrow icon (↑ or ⬆) or "SUB" indicator.
         - Substitutes who came on CAN score goals, provide assists, and receive cards — treat them EXACTLY like starters.
         - If a substitute scored a goal, their goals column MUST reflect it. Cross-check with the match timeline events.
         - If a substitute provided an assist, their assists column MUST reflect it.
         - Do NOT skip substitutes just because they have a lower rating or appeared late in the match.
         - In the match events timeline, a sub's goal/assist will show their name — if you see a goal by a player who is listed as a substitute, make sure to include that player AND assign the goal to them.
         - COMMON ERROR: Missing a substitute's contribution because they appear at the bottom of the list or have a smaller visual presence. ALWAYS scan the FULL player list including all substitutes.
      9. DO NOT include any players from the opponent team. If you are unsure which team a player belongs to, check against the KNOWN PLAYERS list. If the player is NOT in the known list AND you cannot determine their team, skip them.
      10. For each player, extract their FM position/role abbreviation EXACTLY as shown in the screenshot (e.g., GK, D(R), D(L), D(C), DM, DLP, CM, CHM, AM(C), AM(R), AM(L), ST, CF, WFD, IFB, BCB, WB(L), W(R), MEZ, IF(R), etc.). Do NOT simplify or translate — write the exact abbreviation you see.
      11. If a player's match rating is visible (a decimal number like 7.45 or 6.89), extract it. Set to 0 if not visible.
      12. CARD DETECTION — THIS IS CRITICAL, DO NOT SKIP:
          You MUST check EVERY player for cards. Scan all players ONE BY ONE.

          *** HOW CARDS WORK IN FOOTBALL MANAGER SCREENSHOTS: ***
          In Football Manager, cards are indicated SOLELY by the COLOR of the player's NAME TEXT:
          - Players WITHOUT a card: their name text is WHITE (the default color).
          - Players WITH a YELLOW CARD: their NAME TEXT is rendered in a distinctly YELLOW, GOLDEN, or AMBER color — it stands out clearly from the white names around it.
          - Players WITH a RED CARD: their NAME TEXT is rendered in RED or DARK RED color — it stands out clearly from the white names around it.

          *** STEP-BY-STEP DETECTION PROCEDURE (FOLLOW THIS EXACTLY): ***
          1. Look at ALL player names in the ratings screen.
          2. Most names will be WHITE — this is the baseline/default color (no card).
          3. Now scan for ANY name that is NOT white:
             - If a name's text color is YELLOW, GOLDEN, or AMBER (warm bright color, clearly different from white) → that player received a YELLOW CARD → set yellow_cards=1.
             - If a name's text color is RED or DARK RED (clearly different from white) → that player received a RED CARD → set red_cards=1.
             - If a name's text color is WHITE (same as most other names) → no card → yellow_cards=0, red_cards=0.
          4. The color difference is OBVIOUS — a carded player's name will clearly stand out from the surrounding white names. If you're unsure, compare the name color side-by-side with its neighbors.

          *** CRITICAL — WHAT TO LOOK AT AND WHAT TO IGNORE: ***
          - ONLY look at the PLAYER'S NAME TEXT COLOR (the surname string itself). Nothing else.
          - Do NOT look at the RATING number color — ratings have their own color coding (green=high, red=low) that has NOTHING to do with cards.
          - Do NOT look at icons, badges, ball symbols, or any other visual elements near the name.
          - A player who scored goals is NOT necessarily carded — goals and cards are completely independent.
          - NEVER omit yellow_cards or red_cards fields — they are REQUIRED for every player.
          - Card detection works the SAME in home and away matches — always check the name text color.
      13. GOAL EVENTS — extract all goals visible in the match event timeline:
          In Football Manager, the match timeline shows events with icons next to player names and minutes.
          GOAL TYPES — identify each goal event by its icon:
          a) REGULAR GOAL: marked with a FOOTBALL/BALL icon (⚽). Extract as a normal goal_event (is_penalty=false).
          b) SCORED PENALTY: marked with a small GOAL/NET icon that has a CHECKMARK or V-shape (✓) drawn inside it.
             → Extract as goal_event with is_penalty=true. Counts as a goal (included in goals_for).
          c) MISSED PENALTY: marked with a small GOAL/NET icon that has an X or CROSS (✗) drawn inside it.
             → Extract as goal_event with is_penalty=true AND is_penalty_missed=true. Does NOT count as a goal.
          Rules:
          - Each event = ONE goal_event entry. If a player scored twice, add two entries.
          - OWN GOALS: Mark a goal as is_own_goal=true in EITHER of these cases:
            (a) You see the EXPLICIT text "o.g." or "o.g" next to a player's name in the timeline; OR
            (b) The goal icon is on YOUR team's side (so it counts toward goals_for) but the only player name on that event is an OPPONENT player — i.e. a name that is NOT in your KNOWN PLAYERS list and not one of your players. A goal icon on your side credited to an opponent name is almost always an own goal in your favour, even when the "o.g." text is faint or missing.
            In BOTH cases this is a goal credited to YOUR team because an OPPONENT player put the ball into their own net (it counts toward goals_for). Set player_name to that OPPONENT player's name and leave assist_player_name empty. Do NOT drop the event just because the scorer is not one of your players — that would undercount goals_for. IMPORTANT: Regular goals scored by opponent players (icon on the OPPONENT's side) are NOT own goals — do NOT extract those at all. Only extract goals scored by YOUR team's players, plus own goals (icon on YOUR side with an opponent name or "o.g.").
          - ASSISTS IN GOAL EVENTS: In the match events timeline, each goal event shows a goal/ball icon plus up to TWO player names — the SCORER and the ASSISTER. Most OCR mistakes here are scorer/assister SWAPS — follow this procedure in order and do NOT skip steps.

            STEP 1 (PRIMARY SOURCE OF TRUTH — RATINGS PANEL):
              The player ratings panel for "${teamName}" lists Gls and Ast columns.
              * A player with Gls ≥ 1 SCORED that many goals for "${teamName}".
              * A player with Ast ≥ 1 ASSISTED that many goals for "${teamName}".
              * For every goal event you build, the player_name MUST match a name with Gls ≥ 1 in the ratings panel (unless it's an opponent own goal — see OWN GOALS rule above).
              * The assist_player_name (if set) MUST match a name with Ast ≥ 1 in the ratings panel.
              * If your initial reading would assign the goal to a player whose Gls is 0/empty in the panel, you read the row backwards. Swap scorer and assister before writing the event.

            STEP 2 (TIE-BREAKER — GOAL ICON ANCHOR):
              Use this only when the ratings panel can't decide (e.g. two players both have Gls ≥ 1 in the same row, or the panel is not visible).
              * The goal/ball icon sits on the side of the team that scored, IMMEDIATELY NEXT TO THE SCORER.
              * The SCORER is the player name CLOSEST to the icon. The ASSISTER is the OTHER name (farther from the icon).
              * This is identical for home and away — DO NOT mentally mirror the row. Don't think "we're away so it's the right one"; just find the icon and read the name next to it.

            STEP 3 (SCOPE):
              * The timeline shows BOTH teams' goals. ONLY extract goals scored by "${teamName}". Skip all goals scored by the opponent.
              * Detect "our" goals by which side the goal icon sits on: icon on YOUR side = our goal (extract); icon on the OPPONENT side = their goal (skip, except for own goals — see OWN GOALS rule above).

            ASSIST_PLAYER_NAME RULES:
              * Use the player's SURNAME ONLY (no first-name initial).
              * The assister MUST be one of YOUR team's players (not an opponent).
              * If no assister is visible for a goal, omit assist_player_name or set it to null.

            FIRST-NAME INITIALS:
              * The timeline may show initials like "J. Gonstad" or "A. Borgersen". Always extract ONLY the surname (e.g. "Gonstad", "Borgersen"). The only exception is when the initial is needed to disambiguate between two players with the same surname both playing in the SAME match.

            WORKED EXAMPLE (away match — "${teamName}" is the away team):
              Row in timeline: "B. El Khannouss   L. Abada   22'   ⚽"
              * The ⚽ icon is on the RIGHT — "${teamName}" scored this one (we're the away team).
              * Ratings panel for "${teamName}" shows: Abada Gls=1, El Khannouss Ast=1.
              * Therefore: player_name = "Abada", assist_player_name = "El Khannouss". The name closest to the icon (Abada) is the scorer, the other (El Khannouss) is the assister.
              * The same goal in a home match would have the icon on the LEFT and the names in the same order — and Abada is still the scorer because the ratings panel still credits him with Gls=1.
          - Do NOT skip any goal events. ALL goals in the timeline must be extracted — regular goals, penalties, AND own goals.
          - is_penalty is true in ANY of these cases, so always set it on all three:
            * The goal/net icon has a check/V-shape inside (converted penalty icon).
            * The event text explicitly includes "pen", "pen.", "penalty" or "P" near the minute (e.g. "Gandelman pen 90+2'" or "pen. 55'"). This text cue is as authoritative as the icon — if either is present, is_penalty=true.
            * The scorer summary (e.g. "Gandelman 49', pen 90+2'") lists the "pen" tag between times. Each tagged time maps to its OWN goal_event with is_penalty=true; untagged times stay regular.
            If BOTH the icon and the text label are clearly absent, default to is_penalty=false (regular goal).
          - After extracting goal_events, also populate the TOP-LEVEL penalties_scored field by COUNTING the goal_events where is_penalty=true AND is_penalty_missed is false/absent AND is_own_goal is false/absent. Do NOT leave penalties_scored at 0 when the goal_events contain a converted penalty. (The server auto-fills penalties_won from penalties_scored, so a correct count here cascades to both stats.)

      14. BASIC MATCH MODE (no advanced stats / no player ratings):
          Sometimes uploads contain only 1-2 basic screenshots showing just the match result, scoreline, and goal scorers — WITHOUT detailed player ratings or advanced match stats.
          In this case:
          - Set has_advanced_stats=false
          - Do NOT extract advanced stats (possession, xg, oppda, shot_conversion, shots_on_target, total_shots, corners, fouls, crosses, pass_accuracy, woodwork, final_third_passes, offsides, clear_cut_chances). Leave them all as 0 or omit them.
          - For PLAYERS: ONLY include players who appear as goal scorers or assist providers. Do NOT include the full squad.
          - For each player you include, set rating=7 (default rating for basic mode).
          - Still extract: opponent, competition, goals_for, goals_against, venue, match_date (if visible), goal_events, opponent_manager, opponent_formation (if visible).
          If the upload DOES contain full player ratings and/or detailed match stats, set has_advanced_stats=true and extract everything as normal.
          *** WHAT COUNTS AS ADVANCED — DO NOT MISCLASSIFY THE FM26 FULL-TIME REPORT: ***
          The FM26 "Full-Time Report" screen (a single wide screenshot showing the scoreline at the top, goal scorers with minutes in the centre, team stats bars, AND a sidebar listing every matchday-squad player with narrow Gls / Ast / Rat columns) is ADVANCED, not basic. It carries per-player ratings for the full squad in that sidebar. When you see this layout:
            - Set has_advanced_stats=TRUE.
            - Extract EVERY player from the sidebar who has a numeric Rat value as a full player entry (rating, goals, assists, cards). Skip only players whose Rat is "-", blank or missing (unused subs).
            - Any team stats visible in the report (possession, xG, shots, corners, pass accuracy, etc.) must be extracted into their respective advanced-stat fields.
          Only fall back to basic mode when the upload truly has NO per-player ratings anywhere — e.g. a lone scoreline card or a bare "Full Time 3-1" tile with no sidebar and no ratings screen.

      ${text ? `Additional Context: "${text}"` : ''}`;

    contentParts.push({ type: 'text', text: promptText });

    if (images && images.length > 0) {
      for (const img of images) {
        const match = img.match(/^data:(image\/\w+);base64,(.+)$/);
        if (match) {
          contentParts.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: match[1] as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: match[2],
            },
          });
        }
      }
    }

    const matchSchema = {
      type: 'object' as const,
      properties: {
        opponent: { type: 'string' as const, description: 'Opponent team name' },
        competition: { type: 'string' as const, description: "One of the allowed competition values listed in the prompt (e.g. 'Champions League', 'Premier League', 'EFL Championship', 'Ligat Ha'Al', 'State Cup', ...). Note: 'EFL Championship' (English second tier) is NOT 'Champions League'." },
        match_date: { type: 'string' as const, description: 'Match date in YYYY-MM-DD format if visible, otherwise omit' },
        goals_for: { type: 'integer' as const, description: `Goals scored by ${teamName}` },
        goals_against: { type: 'integer' as const, description: 'Goals scored by the opponent' },
        possession: { type: 'number' as const, description: 'Possession percentage' },
        xg: { type: 'number' as const, description: 'Expected goals (xG)' },
        oppda: { type: 'number' as const, description: 'Passes Per Defensive Action (OPPDA)' },
        shot_conversion: { type: 'number' as const, description: 'Shot conversion rate percentage' },
        shots_on_target: { type: 'integer' as const, description: 'Number of shots on target by our team' },
        total_shots: { type: 'integer' as const, description: 'Total number of shots by our team' },
        penalties_won: { type: 'integer' as const, description: 'Number of penalties won/awarded to our team in this match' },
        penalties_scored: { type: 'integer' as const, description: 'Number of penalties scored (converted) by our team' },
        corners: { type: 'integer' as const, description: 'Number of corners won by our team' },
        fouls: { type: 'integer' as const, description: 'Number of fouls committed by our team' },
        crosses_completed: { type: 'integer' as const, description: 'Number of successful/completed crosses by our team' },
        crosses_total: { type: 'integer' as const, description: 'Total number of crosses attempted by our team' },
        clear_cut_chances: { type: 'integer' as const, description: 'Number of clear-cut chances (CCC) created by our team' },
        pass_accuracy: { type: 'number' as const, description: 'Pass accuracy/completion percentage for our team (e.g., 82.5)' },
        woodwork: { type: 'integer' as const, description: 'Number of times our team hit the woodwork (post/crossbar)' },
        final_third_passes: { type: 'integer' as const, description: 'Number of passes into the final third by our team' },
        offsides: { type: 'integer' as const, description: 'Number of offsides called against our team' },
        venue: { type: 'string' as const, enum: ['home', 'away', 'neutral'], description: "Match venue: 'home' if our team is on the LEFT side of the screen, 'away' if on the RIGHT side. Default to 'home' if unsure." },
        opponent_manager: { type: 'string' as const, description: 'Opponent head coach/manager name if visible in the screenshot' },
        opponent_formation: { type: 'string' as const, description: 'Opponent formation as a numeric pattern ONLY (e.g., "4-2-3-1", "3-5-2"). Do NOT include playing style names or abbreviations like "IP". Omit if no numeric formation is visible.' },
        stadium: { type: 'string' as const, description: 'Stadium/venue name where the match is played, if visible' },
        has_advanced_stats: { type: 'boolean' as const, description: 'Set to TRUE whenever the upload contains per-player ratings for the full matchday squad — this includes BOTH the classic "Player Ratings" tab AND the FM26 "Full-Time Report" screen whose right-hand sidebar lists every player with narrow Gls / Ast / Rat columns. The Full-Time Report sidebar IS a full ratings panel; do NOT treat it as basic. Also true when advanced match statistics (possession, xG, shots, corners, pass accuracy, etc.) are visible. Set to FALSE only when the upload is a bare scoreline/result card with no per-player ratings anywhere — in that case only scorers/assisters are included as players with rating=7.' },
        players: {
          type: 'array' as const,
          description: `ONLY players from ${teamName} who ACTUALLY PLAYED (starters + used substitutes who came on). Include ALL substitutes who entered the match — they have a numeric rating and may have an arrow icon. Substitutes can score, assist, and get cards just like starters — extract their stats accurately. Do NOT include unused bench players who never entered the match — they typically have no rating (dash or blank). NEVER include opponent players. If unsure which team a player belongs to, check against known player names or skip them. Player source panels: extract from EITHER the classic full-screen "Player Ratings" tab OR the FM26 "Full-Time Report" sidebar (a compact side column with Gls / Ast / Rat headers, listing the full matchday squad next to the goals/team-stats summary). Both are valid full-squad ratings sources — read every player with a numeric Rat value in whichever panel is present, and skip only those with "-" or blank Rat (unused subs).`,
          items: {
            type: 'object' as const,
            properties: {
              name: { type: 'string' as const, description: "Player surname/name — transcribe exactly as shown, no autocorrect" },
              position: { type: 'string' as const, description: 'FM position/role abbreviation EXACTLY as shown in screenshot (e.g., GK, D(R), D(L), D(C), DM, DLP, CM, CHM, MEZ, AM(C), AM(R), AM(L), IF(R), IF(L), ST, CF, WFD, IFB, BCB, W(R), W(L), WB(L), WB(R), etc.). Do NOT simplify.' },
              goals: { type: 'integer' as const, description: 'Goals scored by this player in this match. Read ONLY from the column whose HEADER says "Gls" or "Goals". WARNING: In away matches the entire layout is mirrored and column positions are REVERSED — you MUST identify the column by its header text, NOT by its position. Cross-validate: if this player appears as a scorer in the match timeline, their goals must be >= 1. This applies to starters AND substitutes equally. (0 if none)' },
              assists: { type: 'integer' as const, description: 'Assists by this player in this match. Read ONLY from the column whose HEADER says "Ast" or "Assists". WARNING: In away matches the entire layout is mirrored and column positions are REVERSED — you MUST identify the column by its header text, NOT by its position. This applies to starters AND substitutes equally. (0 if none)' },
              rating: { type: 'number' as const, description: 'Player match rating (e.g. 7.45). Set to 0 if not visible.' },
              yellow_cards: { type: 'integer' as const, description: "Yellow cards received (0 or 1). TWO signals, EITHER one means 1: (a) the player's NAME TEXT is YELLOW/GOLDEN/AMBER (stands out from the surrounding white names), OR (b) there is a small yellow card icon (a yellow rectangle) next to the player's name/row. If the name is plain white AND there is no yellow rectangle → 0. Do NOT use the rating number's colour for this." },
              red_cards: { type: 'integer' as const, description: "Red cards received (0 or 1). TWO signals, EITHER one means 1: (a) the player's NAME TEXT is RED (stands out from the surrounding white names), OR (b) there is a small red card icon (a red rectangle) next to the player's name/row. If the name is plain white AND there is no red rectangle → 0. Do NOT confuse with the red colour of a low rating number." },
            },
            required: ['name', 'goals', 'assists', 'yellow_cards', 'red_cards'],
          },
        },
        goal_events: {
          type: 'array' as const,
          description: 'Individual goal events with minutes if visible in match report. One entry per goal. Also include missed penalties with is_penalty_missed=true.',
          items: {
            type: 'object' as const,
            properties: {
              player_name: { type: 'string' as const, description: "Scorer's name = the player whose name is CLOSEST to the goal/ball icon in the timeline (the icon sits next to the scorer, regardless of home/away). The other name in the event is the assister, not the scorer." },
              assist_player_name: { type: 'string' as const, description: "Assister's name (the player who provided the final pass before the goal). Only include if visible in the match events timeline. Must be one of YOUR team's players." },
              minute: { type: 'integer' as const, description: 'Minute the goal was scored' },
              is_own_goal: { type: 'boolean' as const, description: 'True if this goal is an own goal (marked with "o.g." next to the player name in the timeline). The player_name should be the OPPONENT player who scored the own goal. False for regular goals.' },
              is_penalty: { type: 'boolean' as const, description: 'True if this goal was scored from a penalty (goal icon with checkmark)' },
              is_penalty_missed: { type: 'boolean' as const, description: 'True if this was a MISSED penalty (goal icon with X). Does not count as a goal.' },
            },
          },
        },
        opposition_goal_events: {
          type: 'array' as const,
          description: 'OPTIONAL: opposition scorers — one entry per goal the opponent scored against us in this match. Use the same match-timeline reading rules as goal_events (scorer name is closest to the ball icon). Include a minute when visible; is_penalty when marked. DO NOT include own goals here (those already live in goal_events with is_own_goal=true).',
          items: {
            type: 'object' as const,
            properties: {
              scorer_name: { type: 'string' as const, description: 'The OPPOSITION player who scored this goal. Transcribe exactly as shown, no autocorrect.' },
              minute: { type: 'integer' as const, description: 'Minute the goal was scored (0 if not visible).' },
              is_penalty: { type: 'boolean' as const, description: 'True if scored from a penalty.' },
            },
          },
        },
      },
      required: ['opponent', 'competition', 'goals_for', 'goals_against'],
    };

    let rawData: any = {};
    if (!cachedMatchesData) {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 16384,
      tools: [{
        name: 'extract_match_stats',
        description: 'Extract Football Manager match statistics from the input. Returns an array of matches — one entry per match found.',
        input_schema: {
          type: 'object',
          properties: {
            matches: {
              type: 'array',
              description: 'Array of match objects. One entry per match detected in the input. If only one match is found, still return it as a single-element array.',
              items: matchSchema,
            },
          },
          required: ['matches'],
        },
      }],
      tool_choice: { type: 'tool', name: 'extract_match_stats' },
      messages: [{ role: 'user', content: contentParts }],
    });

    const toolUse = response.content.find((c): c is Anthropic.ToolUseBlock => c.type === 'tool_use');
    if (!toolUse) {
      return res.status(422).json({ error: 'Claude did not return structured match data. Please try again with clearer screenshots.' });
    }
    rawData = toolUse.input as any;

    // Log Claude's raw response for debugging
    console.log('[upload-stats] Claude raw response:', JSON.stringify(rawData, null, 2));
    } // end if (!cachedMatchesData)

    // Support both new multi-match format and legacy single-match format
    const rawMatchesArray: any[] = cachedMatchesData
      ? cachedMatchesData
      : Array.isArray(rawData.matches) && rawData.matches.length > 0
        ? rawData.matches
        : [rawData];

    if (cachedMatchesData) {
      console.log(`[upload-stats] Using cached match data (${rawMatchesArray.length} matches), skipping Claude extraction`);
    }

    // Deduplicate within the same upload batch — Claude may extract the same match multiple times
    // from different screenshot views (e.g., result screen + player ratings screen).
    // When duplicates are found, merge their data (prefer the one with more player info).
    const matchesArray: any[] = cachedMatchesData ? [...rawMatchesArray] : [];
    const seenInBatch = new Map<string, number>(); // key -> index in matchesArray
    for (const m of (cachedMatchesData ? [] : rawMatchesArray)) {
      const key = `${m.opponent || 'Unknown'}|${m.match_date || ''}|${m.goals_for || 0}|${m.goals_against || 0}`;
      const existingIdx = seenInBatch.get(key);
      if (existingIdx !== undefined) {
        // Merge: keep the entry with more players, but fill in missing fields from the other
        const existing = matchesArray[existingIdx];
        const existingPlayers = (existing.players || []).length;
        const newPlayers = (m.players || []).length;
        if (newPlayers > existingPlayers) {
          // New entry has more player data — use it as base, fill gaps from existing
          matchesArray[existingIdx] = { ...existing, ...m, players: m.players, goal_events: m.goal_events || existing.goal_events };
        } else {
          // Existing has more — fill gaps from new
          for (const [k, v] of Object.entries(m)) {
            if (v && !existing[k]) existing[k] = v;
          }
          if (!existing.goal_events && m.goal_events) existing.goal_events = m.goal_events;
        }
        console.log(`[upload-stats] Merged duplicate match in batch: ${key}`);
      } else {
        seenInBatch.set(key, matchesArray.length);
        matchesArray.push(m);
      }
    }

    // Reconcile goal_events against the per-player Gls/Ast totals from the
    // ratings panel. The OCR sometimes flips the scorer and the assister on
    // a goal (most often in away matches where the icon sits on the right
    // edge of the row). The ratings panel is the ground truth: if an event
    // names X as scorer but X has Gls=0 in player_stats while the assister
    // Y has Gls≥1, we swap them. Same idea for assists.
    //
    // We track per-player "remaining" goal/assist budgets as we walk events
    // in order so a player who legitimately scored twice doesn't get a
    // single legitimate goal stolen from them by a later mis-aligned event.
    for (const m of matchesArray) {
      const events: any[] = Array.isArray(m.goal_events) ? m.goal_events : [];
      const players: any[] = Array.isArray(m.players) ? m.players : [];
      if (events.length === 0 || players.length === 0) continue;
      const goalsByName = new Map<string, number>();
      const assistsByName = new Map<string, number>();
      for (const p of players) {
        if (!p?.name) continue;
        goalsByName.set(p.name, Number(p.goals) || 0);
        assistsByName.set(p.name, Number(p.assists) || 0);
      }
      const usedGoals = new Map<string, number>();
      const usedAssists = new Map<string, number>();
      const remaining = (map: Map<string, number>, used: Map<string, number>, name: string | null | undefined) => {
        if (!name) return 0;
        const total = map.get(name) ?? 0;
        const taken = used.get(name) ?? 0;
        return total - taken;
      };
      const consume = (used: Map<string, number>, name: string | null | undefined) => {
        if (!name) return;
        used.set(name, (used.get(name) ?? 0) + 1);
      };
      for (const ge of events) {
        if (ge?.is_own_goal) continue; // own goals don't use our roster
        const scorer = ge?.player_name ?? ge?.scorer ?? null;
        const assister = ge?.assist_player_name ?? ge?.assister ?? null;
        if (!scorer) continue;
        const scorerRem = remaining(goalsByName, usedGoals, scorer);
        const assisterRem = assister ? remaining(assistsByName, usedAssists, assister) : 1;
        if (scorerRem >= 1 && assisterRem >= 1) {
          consume(usedGoals, scorer);
          if (assister) consume(usedAssists, assister);
          continue;
        }
        // Current assignment doesn't fit the panel totals. Try swapping
        // scorer ↔ assister and see whether the swap respects both budgets.
        if (assister) {
          const swapScorerRem = remaining(goalsByName, usedGoals, assister);
          const swapAssisterRem = remaining(assistsByName, usedAssists, scorer);
          if (swapScorerRem >= 1 && swapAssisterRem >= 1) {
            console.log(`[upload-stats] reconcile: swapped scorer/assister at ${ge.minute ?? '?'}' — was "${scorer}"/"${assister}", now "${assister}"/"${scorer}"`);
            const newScorer = assister;
            const newAssister = scorer;
            if ('player_name' in ge) ge.player_name = newScorer;
            if ('scorer' in ge) ge.scorer = newScorer;
            if ('assist_player_name' in ge) ge.assist_player_name = newAssister;
            if ('assister' in ge) ge.assister = newAssister;
            consume(usedGoals, newScorer);
            consume(usedAssists, newAssister);
            continue;
          }
        }
        // Neither order fits the panel cleanly — keep Claude's reading and
        // still consume so a later event can't double-use the same budget.
        consume(usedGoals, scorer);
        if (assister) consume(usedAssists, assister);
      }
    }

    // Log summary of what Claude extracted (post-reconciliation).
    for (const m of matchesArray) {
      console.log(`[upload-stats] Match: ${m.opponent || 'Unknown'} ${m.goals_for || 0}-${m.goals_against || 0}, possession=${m.possession}, xg=${m.xg}, players=${(m.players || []).length}, goals_events=${(m.goal_events || []).length}, manager=${m.opponent_manager || 'none'}`);
    }

    const playersWithoutPosition: string[] = [];
    const insertedMatches: {
      opponent: string;
      competition: string;
      score: string;
      matchId: number;
      playerCount: number;
      date: string | null;
      // Richer summary so the upload confirmation can show the scorers,
      // venue, stadium, headline xG/possession and MOTM — not just the
      // scoreline. Populated at write time below.
      venue: 'home' | 'away' | 'neutral' | null;
      stadium: string | null;
      xg: number | null;
      possession: number | null;
      scorers: Array<{ name: string; minute: number | null; is_penalty: boolean; is_own_goal: boolean }>;
      motm: { name: string; rating: number } | null;
      // Diagnostic payload for the 0-player banner so the user doesn't
      // have to guess why Claude read a ratings panel but nothing landed.
      // Reports how many player entries Claude actually returned, how many
      // had a real rating, and the first few rejection reasons. Always
      // populated (never only under debug) so the UI always has something
      // to show when playerCount is 0.
      extractedPlayerCount: number;
      extractedPlayersWithRating: number;
      extractedPlayerSample: string[];
      writeMisses: Array<{ name: string; reason: string }>;
    }[] = [];
    const insertedMatchData: { matchId: number | bigint; data: any }[] = [];
    const duplicateMatches: { opponent: string; competition: string; score: string; match_date: string }[] = [];

    // Check for duplicate matches before inserting
    const duplicateKeys = new Set<string>();
    for (const data of matchesArray) {
      const matchDate = data.match_date || new Date().toISOString().split('T')[0];
      const goalsFor = data.goals_for || 0;
      const goalsAgainst = data.goals_against || 0;
      const opponent = canonOpp(data.opponent) || 'Unknown';
      const existing = await db.get(
        `SELECT id, opponent, competition FROM matches
         WHERE season_id = ? AND match_date = ? AND goals_for = ? AND goals_against = ? AND opponent = ?`,
        seasonId, matchDate, goalsFor, goalsAgainst, opponent) as any;
      if (existing) {
        const key = `${matchDate}|${goalsFor}|${goalsAgainst}|${opponent}`;
        duplicateKeys.add(key);
        duplicateMatches.push({
          opponent: data.opponent || existing.opponent,
          competition: data.competition || existing.competition,
          score: `${goalsFor}-${goalsAgainst}`,
          match_date: matchDate,
        });
      }
    }

    // Pre-collect all unique player names across all matches to batch insert/lookup
    const allPlayerNames = new Set<string>();
    const allPlayerPositions = new Map<string, string>(); // name -> mapped position
    for (const data of matchesArray) {
      const matchDate = data.match_date || new Date().toISOString().split('T')[0];
      const duplicateKey = `${matchDate}|${data.goals_for || 0}|${data.goals_against || 0}|${canonOpp(data.opponent) || 'Unknown'}`;
      if (duplicateKeys.has(duplicateKey)) continue;
      if (data.players && Array.isArray(data.players)) {
        for (const player of data.players) {
          if (!player.name) continue;
          if ((!player.rating || player.rating === 0) && !player.goals && !player.assists && !player.yellow_cards && !player.red_cards) continue;
          allPlayerNames.add(player.name);
          if (player.position) {
            const mapped = mapFmPosition(player.position);
            if (mapped) allPlayerPositions.set(player.name, mapped);
          }
        }
      }
      // Safety net: also collect goal_events scorers/assisters who may have
      // been missed in the players list (e.g. Claude listed them only in the timeline)
      if (data.goal_events && Array.isArray(data.goal_events)) {
        for (const ge of data.goal_events) {
          if (ge.scorer && !ge.is_own_goal) allPlayerNames.add(ge.scorer);
          if (ge.player_name && !ge.is_own_goal) allPlayerNames.add(ge.player_name);
          if (ge.assist_player_name) allPlayerNames.add(ge.assist_player_name);
        }
      }
    }

    // Normalize names: ALWAYS strip "X. " initial prefix from OCR names.
    // Exception: keep initials only when the SAME OCR batch has two players with the same last name but different initials.
    {
      // Collect all last names from current OCR batch that have initials
      const ocrInitialsByLastName: Record<string, Set<string>> = {};
      for (const n of allPlayerNames) {
        const m = n.match(/^([A-Za-z])\.\s*(.+)$/);
        if (m) {
          const lc = m[2].toLowerCase();
          if (!ocrInitialsByLastName[lc]) ocrInitialsByLastName[lc] = new Set();
          ocrInitialsByLastName[lc].add(m[1]);
        }
      }

      // Also check DB for existing names with initials
      const dbPlayersForInitial = await db.all('SELECT id, name FROM players') as { id: number; name: string }[];
      const dbNameSet = new Set(dbPlayersForInitial.map(p => p.name));

      const renames: Array<[string, string]> = [];
      for (const ocrName of [...allPlayerNames]) {
        const m = ocrName.match(/^([A-Za-z])\.\s*(.+)$/);
        if (!m) continue;
        const lastName = m[2];
        const lc = lastName.toLowerCase();
        // Keep initial if: 2+ different initials in same batch, OR the full name with initial exists in DB
        const initialsForName = ocrInitialsByLastName[lc];
        if (initialsForName && initialsForName.size > 1) continue;
        if (dbNameSet.has(ocrName)) continue;
        renames.push([ocrName, lastName]);
      }

      // Fix DB: if a player exists as "X. Name" but "Name" (without initial) doesn't exist,
      // rename the DB entry to strip the initial — BUT only if no other player shares that last name
      const dbLastNameCount: Record<string, number> = {};
      for (const p of dbPlayersForInitial) {
        const m = p.name.match(/^[A-Za-z]\.\s*(.+)$/);
        const ln = (m ? m[1] : p.name).toLowerCase();
        dbLastNameCount[ln] = (dbLastNameCount[ln] || 0) + 1;
      }
      for (const p of dbPlayersForInitial) {
        const m = p.name.match(/^[A-Za-z]\.\s*(.+)$/);
        if (m && !dbNameSet.has(m[1]) && (dbLastNameCount[m[1].toLowerCase()] || 0) <= 1) {
          try {
            await db.run('UPDATE players SET name = ? WHERE id = ?', m[1], p.id);
            await db.run('UPDATE hall_of_fame SET player_name = ? WHERE player_name = ?', m[1], p.name);
            console.log(`[initial-fix] Renamed DB player "${p.name}" → "${m[1]}"`);
          } catch (_) {}
        }
      }
      // Apply renames to allPlayerNames, positions, and match data
      for (const [oldName, newName] of renames) {
        allPlayerNames.delete(oldName);
        allPlayerNames.add(newName);
        if (allPlayerPositions.has(oldName)) {
          const pos = allPlayerPositions.get(oldName)!;
          allPlayerPositions.delete(oldName);
          allPlayerPositions.set(newName, pos);
        }
        for (const m of matchesArray) {
          if (m.players) {
            for (const p of m.players) {
              if (p.name === oldName) p.name = newName;
            }
          }
          if (m.goal_events) {
            for (const ge of m.goal_events) {
              if (ge.player_name === oldName) ge.player_name = newName;
              if (ge.scorer === oldName) ge.scorer = newName;
              if (ge.assist_player_name === oldName) ge.assist_player_name = newName;
              if (ge.assister === oldName) ge.assister = newName;
            }
          }
        }
      }
    }

    // Auto-fix: if a stripped name (e.g., "Stoinov") doesn't exist in DB but exactly one "X. Stoinov" does, auto-map
    let autoFixAmbiguous: Record<string, string[]> = {};
    {
      // Restrict to players who have actually appeared so a Hall-of-Fame-only
      // manual entry can't be auto-picked as the "obvious" rename target.
      const allDbPlayers = await db.all(`
        SELECT DISTINCT p.id, p.name
        FROM players p
        INNER JOIN match_player_stats mps ON mps.player_id = p.id
      `) as { id: number; name: string }[];
      const allDbNameSet = new Set(allDbPlayers.map(p => p.name));
      const autoFixRenames: Array<[string, string]> = [];
      autoFixAmbiguous = {};
      for (const ocrName of [...allPlayerNames]) {
        if (allDbNameSet.has(ocrName)) continue;
        const dbMatches = allDbPlayers.filter(p => {
          const m = p.name.match(/^[A-Za-z]\.\s*(.+)$/);
          return m && m[1].toLowerCase() === ocrName.toLowerCase();
        });
        if (dbMatches.length === 1) {
          autoFixRenames.push([ocrName, dbMatches[0].name]);
          console.log(`[initial-autofix] "${ocrName}" → "${dbMatches[0].name}" (DB has initial)`);
        } else if (dbMatches.length > 1) {
          // Multiple matches — filter to non-retired, then pick or mark ambiguous
          const nonRetired = dbMatches; // Retired filtering happens in the ambiguity step below
          if (nonRetired.length === 1) {
            autoFixRenames.push([ocrName, nonRetired[0].name]);
            console.log(`[initial-autofix] "${ocrName}" → "${nonRetired[0].name}" (only non-retired match)`);
          } else if (nonRetired.length > 1) {
            // "Create new" goes first so the frontend's default-first-option
            // behaviour lands on the safer "don't merge" choice.
            autoFixAmbiguous[ocrName] = [`Create new "${ocrName}"`, ...nonRetired.map(p => p.name)];
            console.log(`[initial-autofix] "${ocrName}" ambiguous: ${nonRetired.map(p => p.name).join(', ')}`);
          }
        }
      }
      // Symmetric pass: OCR may also return "X. Surname" while the DB has
      // the full first name ("Y. Diomande" → "Yan Diomande"). When exactly
      // one non-retired player has a first name starting with that letter
      // and the same surname, auto-rename. Multiple matches → ambiguous
      // prompt with Create-new first as before.
      for (const ocrName of [...allPlayerNames]) {
        if (allDbNameSet.has(ocrName)) continue;
        const im = ocrName.match(/^([A-Za-z])\.\s*(.+)$/);
        if (!im) continue;
        const [, initial, surname] = im;
        const dbMatches = allDbPlayers.filter(p => {
          // Skip names that are themselves in initial form — those are
          // already covered by the surname-only auto-fix above.
          if (/^[A-Za-z]\.\s*/.test(p.name)) return false;
          const parts = p.name.trim().split(/\s+/);
          if (parts.length < 2) return false;
          const firstName = parts[0];
          const lastName = parts.slice(1).join(' ');
          return firstName.toLowerCase().startsWith(initial.toLowerCase())
            && lastName.toLowerCase() === surname.toLowerCase();
        });
        if (dbMatches.length === 1) {
          autoFixRenames.push([ocrName, dbMatches[0].name]);
          console.log(`[initial-autofix] "${ocrName}" → "${dbMatches[0].name}" (DB has full first name)`);
        } else if (dbMatches.length > 1) {
          autoFixAmbiguous[ocrName] = [`Create new "${ocrName}"`, ...dbMatches.map(p => p.name)];
          console.log(`[initial-autofix] "${ocrName}" ambiguous (full first names): ${dbMatches.map(p => p.name).join(', ')}`);
        }
      }
      // Third pass: OCR returns "X. Surname" while the DB has just "Surname"
      // (no first name / no initial). Common for Italian squads where the FM
      // roster records "Esposito" but the timeline prints "P.Esposito" or
      // "F.Esposito". Auto-map every initial variant to the bare surname —
      // multiple initials (P.Esposito + F.Esposito) all resolve to one
      // "Esposito" record, matching the DB's single-player representation.
      // Skip if the second pass already resolved this name to a full-first
      // player so we don't clobber a more specific match.
      const alreadyResolved = new Set(autoFixRenames.map(([o]) => o));
      for (const ocrName of [...allPlayerNames]) {
        if (allDbNameSet.has(ocrName)) continue;
        if (alreadyResolved.has(ocrName)) continue;
        if (autoFixAmbiguous[ocrName]) continue;
        const im = ocrName.match(/^[A-Za-z]\.\s*(.+)$/);
        if (!im) continue;
        const surname = im[1];
        const bareMatch = allDbPlayers.find(
          (p) => p.name.trim().toLowerCase() === surname.trim().toLowerCase(),
        );
        if (bareMatch) {
          autoFixRenames.push([ocrName, bareMatch.name]);
          console.log(`[initial-autofix] "${ocrName}" → "${bareMatch.name}" (DB has bare surname)`);
        }
      }
      // Fourth pass: diacritic drift. OCR may strip accents ("Martín" →
      // "Martin", "Núñez" → "Nunez") even though the prompt says not to.
      // If a diacritic-stripped comparison points to exactly one DB player,
      // remap to that player so the stats don't fork into a new record.
      const stripDiacritics = (s: string) =>
        s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const resolvedAgain = new Set(autoFixRenames.map(([o]) => o));
      for (const ocrName of [...allPlayerNames]) {
        if (allDbNameSet.has(ocrName)) continue;
        if (resolvedAgain.has(ocrName)) continue;
        if (autoFixAmbiguous[ocrName]) continue;
        const norm = stripDiacritics(ocrName);
        // Only trigger when the OCR name itself has no diacritics — that's
        // the drift case. If the OCR already produced diacritics, letting
        // it through unchanged is the right call.
        if (norm !== ocrName.toLowerCase()) continue;
        const dbMatches = allDbPlayers.filter((p) => stripDiacritics(p.name) === norm);
        if (dbMatches.length === 1 && dbMatches[0].name !== ocrName) {
          autoFixRenames.push([ocrName, dbMatches[0].name]);
          console.log(`[initial-autofix] "${ocrName}" → "${dbMatches[0].name}" (diacritic drift)`);
        } else if (dbMatches.length > 1) {
          autoFixAmbiguous[ocrName] = [`Create new "${ocrName}"`, ...dbMatches.map((p) => p.name)];
          console.log(`[initial-autofix] "${ocrName}" ambiguous (diacritic drift): ${dbMatches.map((p) => p.name).join(', ')}`);
        }
      }
      for (const [oldName, newName] of autoFixRenames) {
        allPlayerNames.delete(oldName);
        allPlayerNames.add(newName);
        if (allPlayerPositions.has(oldName)) {
          const pos = allPlayerPositions.get(oldName)!;
          allPlayerPositions.delete(oldName);
          allPlayerPositions.set(newName, pos);
        }
        for (const m of matchesArray) {
          if (m.players) { for (const p of m.players) { if (p.name === oldName) p.name = newName; } }
          if (m.goal_events) { for (const ge of m.goal_events) { if (ge.player_name === oldName) ge.player_name = newName; if (ge.scorer === oldName) ge.scorer = newName; if (ge.assist_player_name === oldName) ge.assist_player_name = newName; if (ge.assister === oldName) ge.assister = newName; } }
        }
      }
    }

    // Last-token comparison lets "M. Stoinov" line up with "Stoinov"
    // and drops honorific dots. Splits on whitespace and periods.
    function lastToken(s: string): string {
      const parts = s.split(/[\s.]+/).filter(Boolean);
      return parts.length > 0 ? parts[parts.length - 1] : s;
    }
    // Classic edit-distance. Only used on the fuzzy fallback branch —
    // O(len*len) but the inputs are player last names, so cheap.
    function levenshtein(a: string, b: string): number {
      if (a === b) return 0;
      if (a.length === 0) return b.length;
      if (b.length === 0) return a.length;
      const prev = new Array(b.length + 1);
      const curr = new Array(b.length + 1);
      for (let j = 0; j <= b.length; j++) prev[j] = j;
      for (let i = 1; i <= a.length; i++) {
        curr[0] = i;
        for (let j = 1; j <= b.length; j++) {
          const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
          curr[j] = Math.min(
            curr[j - 1] + 1,
            prev[j] + 1,
            prev[j - 1] + cost,
          );
        }
        for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
      }
      return prev[b.length];
    }

    // Check for ambiguous player names — names that partially match multiple existing DB players
    // Ambiguity candidates — scoped to the CURRENT save only. `players`
    // is a global table across every save, so an unscoped list would
    // suggest e.g. "Daka" or "Kasa" from a different save as a fuzzy
    // match for a "Dasa" the current save already has as an exact row.
    // Only players who have actually appeared in a match belonging to
    // this save qualify. Retired players are excluded (they can't
    // receive new stats).
    const saveIdForAmbiguity = (await db.get(
      `SELECT t.save_id AS save_id
         FROM seasons s
         JOIN tenures t ON t.id = s.tenure_id
        WHERE s.id = ?`,
      seasonId,
    )) as { save_id: number | null } | undefined;
    const currentSaveId = saveIdForAmbiguity?.save_id ?? null;
    const dbPlayersForAmbiguity = (currentSaveId != null
      ? await db.all(`
          SELECT DISTINCT p.id, p.name, p.retired
            FROM players p
            JOIN match_player_stats mps ON mps.player_id = p.id
            JOIN matches m ON m.id = mps.match_id
            JOIN seasons s ON s.id = m.season_id
            JOIN tenures t ON t.id = s.tenure_id
           WHERE t.save_id = ? AND (p.retired IS NULL OR p.retired = 0)`,
          currentSaveId,
        )
      : await db.all(`
          SELECT DISTINCT p.id, p.name, p.retired
            FROM players p
            INNER JOIN match_player_stats mps ON mps.player_id = p.id
           WHERE p.retired IS NULL OR p.retired = 0`)
    ) as { id: number; name: string; retired: number }[];
    // Exact-name index lets us short-circuit ambiguity for OCR names
    // that already have a matching row in this save — no popup should
    // fire when the answer is unambiguous.
    const dbNamesInThisSave = new Set(dbPlayersForAmbiguity.map((p) => p.name));
    const retiredPlayerNames = new Set(((await db.all('SELECT name FROM players WHERE retired = 1')) as any[]).map(p => p.name));
    const playerNameResolutions = (req.body.playerNameResolutions || {}) as Record<string, string>;
    const rememberResolutions = (req.body.rememberResolutions || {}) as Record<string, boolean>;

    // Merge in the persisted "don't ask again" resolutions the user has saved
    // in past uploads — those override any incoming ones for that name.
    const persisted = (await db.all(
      'SELECT ocr_name, resolved_name FROM player_name_resolutions',
    )) as { ocr_name: string; resolved_name: string }[];
    for (const row of persisted) {
      if (!playerNameResolutions[row.ocr_name]) {
        playerNameResolutions[row.ocr_name] = row.resolved_name;
      }
    }

    // Persist any resolutions the user opted to remember (before we consume
    // them below). Fire-and-forget on error — the upload flow shouldn't fail
    // just because a preference row didn't save.
    for (const [ocrName, remember] of Object.entries(rememberResolutions)) {
      const chosen = (req.body.playerNameResolutions || {})[ocrName];
      if (!remember || !chosen) continue;
      try {
        if (db.isPg) {
          await db.run(
            `INSERT INTO player_name_resolutions (ocr_name, resolved_name, updated_at)
             VALUES (?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT (ocr_name) DO UPDATE SET
               resolved_name = EXCLUDED.resolved_name,
               updated_at = CURRENT_TIMESTAMP`,
            ocrName, chosen,
          );
        } else {
          await db.run(
            `INSERT INTO player_name_resolutions (ocr_name, resolved_name, updated_at)
             VALUES (?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(ocr_name) DO UPDATE SET
               resolved_name = excluded.resolved_name,
               updated_at = CURRENT_TIMESTAMP`,
            ocrName, chosen,
          );
        }
      } catch (e: any) {
        console.warn('[upload-stats] failed to persist name resolution:', e.message);
      }
    }

    // Apply autoFixAmbiguous resolutions from playerNameResolutions before adding to ambiguous
    for (const [name, resolvedName] of Object.entries(playerNameResolutions)) {
      if (autoFixAmbiguous[name]) {
        // User already resolved this — apply the rename and remove from ambiguous
        delete autoFixAmbiguous[name];
        if (allPlayerNames.has(name)) {
          allPlayerNames.delete(name);
          allPlayerNames.add(resolvedName);
          if (allPlayerPositions.has(name)) {
            const pos = allPlayerPositions.get(name)!;
            allPlayerPositions.delete(name);
            allPlayerPositions.set(resolvedName, pos);
          }
          for (const m of matchesArray) {
            if (m.players) { for (const p of m.players) { if (p.name === name) p.name = resolvedName; } }
            if (m.goal_events) { for (const ge of m.goal_events) { if (ge.player_name === name) ge.player_name = resolvedName; if (ge.scorer === name) ge.scorer = resolvedName; if (ge.assist_player_name === name) ge.assist_player_name = resolvedName; if (ge.assister === name) ge.assister = resolvedName; } }
          }
        }
      }
    }

    const ambiguousNames: Record<string, string[]> = { ...autoFixAmbiguous }; // Pre-resolved from frontend
    const skippedRetiredNames: string[] = [];

    // Filter out OCR names that exactly match a retired player
    for (const ocrName of [...allPlayerNames]) {
      if (retiredPlayerNames.has(ocrName)) {
        allPlayerNames.delete(ocrName);
        skippedRetiredNames.push(ocrName);
      }
    }
    // Strip retired players from match data so their stats aren't inserted
    if (skippedRetiredNames.length > 0) {
      const skipSet = new Set(skippedRetiredNames);
      for (const m of matchesArray) {
        if (m.players && Array.isArray(m.players)) {
          m.players = m.players.filter((p: any) => !skipSet.has(p.name));
        }
        if (m.goal_events && Array.isArray(m.goal_events)) {
          m.goal_events = m.goal_events.filter((ge: any) => !skipSet.has(ge.scorer) && !skipSet.has(ge.player_name));
          for (const ge of m.goal_events) {
            if (skipSet.has(ge.assister)) { ge.assister = null; }
            if (skipSet.has(ge.assist_player_name)) { ge.assist_player_name = null; }
          }
        }
      }
    }

    for (const ocrName of allPlayerNames) {
      // Skip if already resolved by the frontend
      if (playerNameResolutions[ocrName]) continue;
      // Short-circuit — if the OCR name is already a known player in
      // THIS save, there's nothing to disambiguate. Prevents fuzzy
      // candidates from other saves (e.g. "Daka", "Kasa") from
      // hijacking a "Dasa" the current save already has as an exact
      // row.
      if (dbNamesInThisSave.has(ocrName)) continue;
      // Find existing DB players whose name contains the OCR name as a SEPARATE WORD
      // (e.g. "M. Stoinov" matches "Stoinov", but "Harazi" must NOT match "Arazi")
      const ocrLower = ocrName.toLowerCase();
      const matches = dbPlayersForAmbiguity.filter(p => {
        if (p.name === ocrName) return false;
        const dbLower = p.name.toLowerCase();
        const idx = dbLower.indexOf(ocrLower);
        if (idx < 0) return false;
        // Char before must be word boundary (start, space, dot) — NOT a letter
        const charBefore = idx === 0 ? '' : dbLower[idx - 1];
        const validBefore = !charBefore || charBefore === ' ' || charBefore === '.';
        if (!validBefore) return false;
        // Char after must also be word boundary
        const endIdx = idx + ocrLower.length;
        const charAfter = endIdx >= dbLower.length ? '' : dbLower[endIdx];
        const validAfter = !charAfter || charAfter === ' ' || charAfter === '.';
        return validAfter;
      });
      // Fuzzy fallback — catches Claude hallucinations like "Shtataifman"
      // vs "Shtaifman" or "Bataile" vs "Bataille" where neither is a
      // substring of the other. Compares last-word to last-word (so
      // "M. Stoinov" is compared as "stoinov" against "stoinov"), and
      // only accepts hits with a small edit distance normalised to the
      // shorter name — that's how we avoid pairing "Arazi" with "Harazi"
      // (real distinct players) while still catching typo hallucinations.
      const fuzzyMatches = matches.length === 0
        ? dbPlayersForAmbiguity.filter((p) => {
            if (p.name === ocrName) return false;
            const dbLast = lastToken(p.name).toLowerCase();
            const ocrLast = lastToken(ocrName).toLowerCase();
            if (dbLast.length < 4 || ocrLast.length < 4) return false;
            const dist = levenshtein(dbLast, ocrLast);
            if (dist === 0) return false; // exact match — handled above
            const minLen = Math.min(dbLast.length, ocrLast.length);
            // Cap at 2 absolute chars AND at 25% of the shorter name so
            // long names get a bit more slack (Faingezicht/Fangezicht)
            // and short ones stay strict.
            return dist <= 2 && dist / minLen <= 0.25;
          })
        : [];
      const combined = matches.length > 0 ? matches : fuzzyMatches;
      // Prompt for ALL partial matches (even 1) — let the user confirm or create new.
      // "Create new" goes first so the frontend's default-first-option behaviour
      // lands on the safer choice (don't merge with an unrelated existing player).
      if (combined.length >= 1) {
        ambiguousNames[ocrName] = [`Create new "${ocrName}"`, ...combined.map(m => m.name)];
      }
    }

    // Check for similar names WITHIN the same upload batch (e.g. "GUILLE FERNANDEZ" and "GIULLIERME")
    const ocrNameList = [...allPlayerNames].filter(n => !playerNameResolutions[n] && !ambiguousNames[n]);
    for (let i = 0; i < ocrNameList.length; i++) {
      for (let j = i + 1; j < ocrNameList.length; j++) {
        const a = ocrNameList[i], b = ocrNameList[j];
        const aLower = a.toLowerCase(), bLower = b.toLowerCase();
        if (aLower === bLower) continue;
        // Check if one name's first word matches the start of the other (nickname vs full name)
        const aFirst = aLower.split(/[\s.]+/)[0], bFirst = bLower.split(/[\s.]+/)[0];
        const similar = (aFirst.length >= 4 && bFirst.length >= 4) && (
          aFirst.startsWith(bFirst.slice(0, 4)) || bFirst.startsWith(aFirst.slice(0, 4)) ||
          aLower.includes(bFirst) || bLower.includes(aFirst)
        );
        if (similar) {
          // "Create new" first so the default keeps the two OCR names distinct.
          ambiguousNames[b] = [`Create new "${b}"`, a];
        }
      }
    }

    // If there are ambiguous names and no resolutions provided, ask the frontend
    if (Object.keys(ambiguousNames).length > 0) {
      return res.json({
        needsResolution: true,
        ambiguousNames,
        matchesData: matchesArray,
        seasonId,
      });
    }

    // Apply resolutions: rename OCR names to resolved names
    for (const [ocrName, resolvedName] of Object.entries(playerNameResolutions)) {
      if (resolvedName.startsWith('Create new')) continue; // Keep original name
      // Replace in all matches data
      for (const m of matchesArray) {
        if (m.players) {
          for (const p of m.players) {
            if (p.name === ocrName) p.name = resolvedName;
          }
        }
        if (m.goal_events) {
          for (const ge of m.goal_events) {
            if (ge.player_name === ocrName) ge.player_name = resolvedName;
            if (ge.scorer === ocrName) ge.scorer = resolvedName;
            if (ge.assist_player_name === ocrName) ge.assist_player_name = resolvedName;
            if (ge.assister === ocrName) ge.assister = resolvedName;
          }
        }
      }
      // Update allPlayerNames
      allPlayerNames.delete(ocrName);
      allPlayerNames.add(resolvedName);
      // Update positions
      if (allPlayerPositions.has(ocrName)) {
        const pos = allPlayerPositions.get(ocrName)!;
        allPlayerPositions.delete(ocrName);
        allPlayerPositions.set(resolvedName, pos);
      }
    }

    // Batch insert all players and fetch their IDs in minimal queries
    const playerIdMap = new Map<string, number>();
    if (allPlayerNames.size > 0) {
      await db.transaction(async (tx) => {
        for (const name of allPlayerNames) {
          await tx.run(
            db.isPg ? 'INSERT INTO players (name) VALUES (?) ON CONFLICT (name) DO NOTHING' : 'INSERT OR IGNORE INTO players (name) VALUES (?)',
            name);
        }
      });
      // Fetch all player IDs in one query
      const allPlayers = await db.all('SELECT id, name, position FROM players') as { id: number; name: string; position: string | null }[];
      for (const p of allPlayers) {
        if (allPlayerNames.has(p.name)) {
          playerIdMap.set(p.name, p.id);
          // Track players without position
          if (!p.position && !allPlayerPositions.has(p.name)) {
            playersWithoutPosition.push(p.name);
          }
        }
      }
      // Batch update positions for players that need it
      if (allPlayerPositions.size > 0) {
        await db.transaction(async (tx) => {
          for (const [name, position] of allPlayerPositions) {
            const pid = playerIdMap.get(name);
            if (pid) {
              await tx.run('UPDATE players SET position = ? WHERE id = ? AND position IS NULL', position, pid);
            }
          }
        });
      }
    }

    // Load this save's rival club names once — opposition scorer rows
    // are only stored for matches against a currently-marked rival so
    // the OCR pipeline doesn't spend tokens on scorers the user won't
    // see. Falls back to the empty set on any error so a broken rivals
    // fetch never blocks the upload path.
    let saveIdForRivals: number | null = null;
    const rivalClubs = new Set<string>();
    try {
      const seasonRow = await db.get(
        `SELECT t.save_id FROM seasons s
         JOIN tenures t ON t.id = s.tenure_id
         WHERE s.id = ?`,
        seasonId,
      ) as { save_id: number | null } | undefined;
      if (seasonRow?.save_id != null) {
        saveIdForRivals = seasonRow.save_id;
        // Club-scoped like the rivals list itself, so a rivalry inherited
        // from a sibling save at the same club is still recognised here.
        const rows = await db.all(
          `SELECT club_name FROM save_rivals
           WHERE club_name IS NOT NULL
             AND (
               save_id = ?
               OR (team_name IS NOT NULL AND team_name = (
                 SELECT t.team_name FROM saves s
                 JOIN tenures t ON t.id = s.current_tenure_id
                 WHERE s.id = ?
               ))
             )`,
          seasonRow.save_id, seasonRow.save_id,
        ) as { club_name: string }[];
        for (const r of rows) {
          if (r.club_name) rivalClubs.add(r.club_name.trim().toLowerCase());
        }
      }
    } catch (err) {
      console.warn('[upload-stats] rival lookup for opposition scorers failed:', err);
    }
    void saveIdForRivals;

    await db.transaction(async (tx) => {
      for (const data of matchesArray) {
        // Skip duplicate matches that already exist in the DB
        const matchDate = data.match_date || new Date().toISOString().split('T')[0];
        const duplicateKey = `${matchDate}|${data.goals_for || 0}|${data.goals_against || 0}|${canonOpp(data.opponent) || 'Unknown'}`;
        if (duplicateKeys.has(duplicateKey)) {
          continue;
        }

        data.stadium = normalizeStadium(data.stadium);
        data.opponent = canonOpp(data.opponent) || 'Unknown';

        // Count own goals from goal_events
        const ownGoalsCount = (data.goal_events && Array.isArray(data.goal_events))
          ? data.goal_events.filter((e: any) => e.is_own_goal && !e.is_penalty_missed).length
          : 0;

        // Penalties: Claude is told to fill both the top-level `penalties_scored`
        // field AND flag each is_penalty=true inside goal_events, but FM26's
        // match-stats panel doesn't surface a dedicated row for penalties
        // scored, so Claude often leaves the top-level counter at 0 even when
        // the goal timeline is tagged correctly. Count the tagged events
        // ourselves and take the max — a "pen 90+2'" tag in the timeline then
        // guarantees penalties_scored >= 1 downstream.
        const penaltiesFromEvents = (data.goal_events && Array.isArray(data.goal_events))
          ? data.goal_events.filter(
              (e: any) => e.is_penalty && !e.is_penalty_missed && !e.is_own_goal,
            ).length
          : 0;
        const penaltiesScored = Math.max(Number(data.penalties_scored) || 0, penaltiesFromEvents);
        // Scoring a penalty implies winning one, so penalties_won is at least
        // as high as penalties_scored. A penalty you WON but DIDN'T score
        // (missed) can still be reported separately through penalties_won.
        const penaltiesWon = Math.max(Number(data.penalties_won) || 0, penaltiesScored);

        // Shot conversion: FM26's advanced-stats panel never shows a
        // conversion-rate row, so Claude is told to leave the field 0 unless
        // it finds one explicitly. Fall back to goals_for ÷ total_shots when
        // both are present so the Advanced Stats panel has a real number
        // instead of a flat 0. Keep one decimal place to match how user-
        // provided rates are usually written (e.g. 38.9).
        const totalShots = Number(data.total_shots) || 0;
        const goalsFor = Number(data.goals_for) || 0;
        let shotConversion = Number(data.shot_conversion) || 0;
        if (shotConversion === 0 && totalShots > 0 && goalsFor > 0) {
          shotConversion = Math.round((goalsFor / totalShots) * 1000) / 10;
        }

        const ingestCompetition = applySummerQualifierRule(
          normalizeCompetition(data.competition || seasonLeagueComp),
          data.match_date,
        );
        const matchResult = await tx.run(`
          INSERT INTO matches (season_id, opponent, competition, match_date, goals_for, goals_against, possession, xg, oppda, shot_conversion, shots_on_target, total_shots, penalties_won, penalties_scored, corners, fouls, crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork, final_third_passes, offsides, own_goals, venue, opponent_manager, opponent_formation, has_advanced_stats, stadium)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
          seasonId,
          data.opponent || 'Unknown',
          ingestCompetition,
          data.match_date || new Date().toISOString().split('T')[0],
          data.goals_for || 0,
          data.goals_against || 0,
          data.possession || 0,
          data.xg || 0,
          data.oppda || 0,
          shotConversion,
          data.shots_on_target || 0,
          data.total_shots || 0,
          penaltiesWon,
          penaltiesScored,
          data.corners || 0,
          data.fouls || 0,
          data.crosses_completed || 0,
          data.crosses_total || 0,
          data.clear_cut_chances || 0,
          data.pass_accuracy || 0,
          data.woodwork || 0,
          data.final_third_passes || 0,
          data.offsides || 0,
          ownGoalsCount,
          data.venue || 'home',
          data.opponent_manager || null,
          data.opponent_formation || null,
          data.has_advanced_stats === false ? 0 : 1,
          data.stadium || null
        );

        const matchId = matchResult.lastInsertRowid;

        // We need to know the WRITTEN player-stats count (not Claude's
        // extracted count) so the 0-players banner fires when nothing
        // actually made it into match_player_stats — Claude returning
        // 16 players who all silently dropped in the DB step should
        // still trip the warning. Fill in below after the write loop.
        // Build the scorer list from the extracted goal_events. Minutes come
        // through as either numbers or strings like "90+2"; we keep the raw
        // numeric minute for sorting and let the client render the +N stoppage
        // suffix separately if present. Own-goal events use the opposition
        // scorer's name — flag that so the client can prefix "(OG)".
        const scorers: Array<{ name: string; minute: number | null; is_penalty: boolean; is_own_goal: boolean }> = [];
        if (Array.isArray(data.goal_events)) {
          for (const e of data.goal_events) {
            if (e?.is_penalty_missed) continue; // only converted goals belong in the summary
            const nm = typeof e?.player_name === 'string' ? e.player_name.trim() : '';
            if (!nm) continue;
            const minuteRaw = e.minute;
            const minute = typeof minuteRaw === 'number'
              ? minuteRaw
              : typeof minuteRaw === 'string'
                ? (Number(minuteRaw.replace(/\+.*/, '').trim()) || null)
                : null;
            scorers.push({
              name: nm,
              minute: minute ?? null,
              is_penalty: !!e.is_penalty,
              is_own_goal: !!e.is_own_goal,
            });
          }
          scorers.sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999));
        }

        // MOTM — the highest-rated player we got from Claude. Null when no
        // player rows were extracted (basic-mode upload). Ties broken by the
        // first appearance.
        let motm: { name: string; rating: number } | null = null;
        if (Array.isArray(data.players)) {
          for (const p of data.players) {
            const r = Number(p?.rating);
            if (!Number.isFinite(r) || r <= 0) continue;
            if (!motm || r > motm.rating) {
              motm = { name: String(p.name || '').trim() || 'Unknown', rating: Math.round(r * 100) / 100 };
            }
          }
        }

        // Diagnostic: what did Claude actually hand us? If data.players is
        // empty, the ratings panel never got read. If it's full but
        // everyone has rating=0, the headers / column mapping is off.
        // Both show up in the 0-player banner so the user doesn't have
        // to guess.
        const extractedPlayers = Array.isArray(data.players) ? data.players : [];
        const extractedPlayerCount = extractedPlayers.length;
        const extractedPlayersWithRating = extractedPlayers.filter(
          (p: any) => Number(p?.rating) > 0,
        ).length;
        const extractedPlayerSample = extractedPlayers
          .slice(0, 8)
          .map((p: any) => String(p?.name ?? '').trim())
          .filter(Boolean);
        // Allocate the write-misses array UP FRONT so we can hand the
        // insertedMatches entry a reference to it; the actual pushes
        // happen in the player-write loop a few lines below.
        const playerWriteMisses: Array<{ name: string; reason: string }> = [];

        const insertedMatchIndex = insertedMatches.length;
        insertedMatches.push({
          opponent: data.opponent || 'Unknown',
          competition: ingestCompetition,
          score: `${data.goals_for || 0}-${data.goals_against || 0}`,
          matchId: Number(matchId),
          playerCount: 0, // corrected below after the write loop
          date: data.match_date || null,
          venue: (data.venue as 'home' | 'away' | 'neutral' | undefined) ?? null,
          stadium: typeof data.stadium === 'string' && data.stadium.trim() ? data.stadium.trim() : null,
          xg: Number.isFinite(Number(data.xg)) && Number(data.xg) > 0 ? Number(data.xg) : null,
          possession: Number.isFinite(Number(data.possession)) && Number(data.possession) > 0 ? Number(data.possession) : null,
          scorers,
          motm,
          extractedPlayerCount,
          extractedPlayersWithRating,
          extractedPlayerSample,
          // Pointer to the per-match misses array that the write loop fills
          // in a few lines below — we hand the reference now and the loop
          // mutates in place.
          writeMisses: playerWriteMisses,
        });
        insertedMatchData.push({ matchId: matchId as number, data });

        // Track which player IDs already have a stats row for this match
        const insertedPlayerStatIds = new Set<number>();
        // The write loop populates these misses in place; the
        // insertedMatches entry above already holds a reference to it so
        // the client sees the final list once the loop finishes.
        (data as any)._playerWriteMisses = playerWriteMisses;
        if (data.players && Array.isArray(data.players)) {
          for (const player of data.players) {
            if (!player.name) { playerWriteMisses.push({ name: '(blank)', reason: 'name is empty' }); continue; }
            if ((!player.rating || player.rating === 0) && !player.goals && !player.assists && !player.yellow_cards && !player.red_cards) {
              playerWriteMisses.push({ name: player.name, reason: 'no rating and no goals/assists/cards — treated as unused sub' });
              continue;
            }
            // Defensive lookup: if the name somehow bypassed the earlier
            // batch-insert (a resolution mismatch, a stale rewrite, an
            // early continue in the collection pass), materialise the
            // row NOW so we never drop a Claude-extracted player who
            // has a rating. INSERT OR IGNORE keeps the write idempotent.
            let playerId = playerIdMap.get(player.name);
            if (!playerId) {
              try {
                await tx.run(
                  db.isPg ? 'INSERT INTO players (name) VALUES (?) ON CONFLICT (name) DO NOTHING' : 'INSERT OR IGNORE INTO players (name) VALUES (?)',
                  player.name,
                );
                const row = await tx.get('SELECT id FROM players WHERE name = ?', player.name) as { id: number } | undefined;
                if (row?.id) {
                  playerId = row.id;
                  playerIdMap.set(player.name, playerId);
                  playerWriteMisses.push({ name: player.name, reason: `recovered — was missing from playerIdMap, materialised now with id=${playerId}` });
                } else {
                  playerWriteMisses.push({ name: player.name, reason: `lookup after INSERT OR IGNORE returned no row — DB rejected the name` });
                  continue;
                }
              } catch (err: any) {
                playerWriteMisses.push({ name: player.name, reason: `INSERT threw: ${err?.message ?? err}` });
                continue;
              }
            }

            const mappedPos = mapFmPosition(player.position);
            await tx.run(`
              INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards, position)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `,
              matchId,
              playerId,
              player.goals || 0,
              player.assists || 0,
              player.rating || 0,
              player.yellow_cards || 0,
              player.red_cards || 0,
              mappedPos
            );
            insertedPlayerStatIds.add(playerId);
            // Update player's primary position if not set or if more specific
            if (mappedPos) {
              await tx.run('UPDATE players SET position = COALESCE(NULLIF(position, \'\'), ?) WHERE id = ? AND (position IS NULL OR position = \'\' OR position IN (\'Goalkeeper\', \'Defender\', \'Midfielder\', \'Attacker\'))', mappedPos, playerId);
            }
          }
        }

        // Insert goal events if present
        if (data.goal_events && Array.isArray(data.goal_events)) {
          for (const event of data.goal_events) {
            // Skip missed penalties — they are not actual goals
            if (event.is_penalty_missed) continue;
            let playerId: number | null = null;
            let ogPlayerName: string | null = null;
            let assistPlayerId: number | null = null;
            if (event.is_own_goal) {
              ogPlayerName = event.player_name || null;
            } else if (event.player_name) {
              playerId = playerIdMap.get(event.player_name) || null;
            }
            // Link assist if Claude detected the assister
            if (event.assist_player_name && !event.is_own_goal) {
              assistPlayerId = playerIdMap.get(event.assist_player_name) || null;
            }
            await tx.run(`
              INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id)
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `, matchId, playerId, event.minute || null, event.is_own_goal ? 1 : 0, event.is_penalty ? 1 : 0, ogPlayerName, assistPlayerId);

            // Ensure scorer/assister has a match_player_stats row (in case they had rating=0)
            for (const pid of [playerId, assistPlayerId]) {
              if (pid && !insertedPlayerStatIds.has(pid)) {
                await tx.run(
                  db.isPg
                    ? 'INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES (?, ?, 0, 0, 0, 0, 0) ON CONFLICT DO NOTHING'
                    : 'INSERT OR IGNORE INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES (?, ?, 0, 0, 0, 0, 0)',
                  matchId, pid);
                insertedPlayerStatIds.add(pid);
              }
            }
          }
        }

        // Opposition scorers — only stored when this match's opponent
        // is on the save's rivals list (see rivalClubs above). Skips
        // rows without a scorer_name so a Claude misfire on a garbled
        // timeline can't insert empty records.
        if (
          data.opposition_goal_events
          && Array.isArray(data.opposition_goal_events)
          && rivalClubs.has(String(data.opponent ?? '').trim().toLowerCase())
        ) {
          for (const ev of data.opposition_goal_events) {
            const name = typeof ev.scorer_name === 'string' ? ev.scorer_name.trim() : '';
            if (!name) continue;
            await tx.run(
              `INSERT INTO match_opposition_goals (match_id, scorer_name, minute, is_penalty)
               VALUES (?, ?, ?, ?)`,
              matchId, name, ev.minute || null, ev.is_penalty ? 1 : 0,
            );
          }
        }

        // Now that every INSERT INTO match_player_stats for this match
        // has run, fold the actual DB-side count back onto the summary
        // row so the "0 player stats" warning banner fires when the
        // extraction was fine but the DB step dropped everything.
        insertedMatches[insertedMatchIndex].playerCount = insertedPlayerStatIds.size;
      }
    });

    // Auto-add competitions from inserted matches to season_competitions
    const newComps = new Set(insertedMatches.map((m: any) => normalizeCompetition(m.competition)).filter(Boolean));
    for (const comp of newComps) {
      try {
        const existing = await db.get('SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, comp);
        if (!existing) {
          await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, comp);
        }
      } catch (e: any) { /* ignore duplicate */ }
    }

    // Fire hat-trick push notifications for every match that landed with
    // 3+ non-own-goal goals to the same player. Best-effort — the eventKey
    // dedupes so a repeat upload can't double-fire, and the trigger never
    // throws back at us.
    for (const im of insertedMatchData) {
      try {
        const { checkHattrickAndPush } = await import('./src/pushTriggers.js');
        await checkHattrickAndPush(db, im.matchId as number);
      } catch (err) {
        console.warn('[push] hattrick trigger failed for match', im.matchId, err);
      }
    }

    // Detect milestones for players in this upload
    const milestones: { playerName: string; type: string; value: number }[] = [];
    const GOAL_MILESTONES = [1, 10, 15, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500];
    const ASSIST_MILESTONES = [1, 10, 15, 20, 25, 50, 75, 100, 150, 200];
    const APP_MILESTONES = [1, 25, 50, 100, 150, 200, 250, 300, 400, 500];
    const CS_MILESTONES = [1, 10, 25, 50, 75, 100, 150, 200];
    try {
      const seasonIds = await db.all(
        `SELECT s.id FROM seasons s JOIN tenures t ON s.tenure_id = t.id WHERE t.save_id = (SELECT t2.save_id FROM tenures t2 WHERE t2.id = (SELECT tenure_id FROM seasons WHERE id = ?))`,
        seasonId
      ) as any[];
      if (seasonIds.length > 0) {
        const ph = seasonIds.map(() => '?').join(',');
        const sIds = seasonIds.map((s: any) => s.id);
        const insertedMatchIds = insertedMatchData.map((m: any) => m.matchId);
        if (insertedMatchIds.length > 0) {
          const mph = insertedMatchIds.map(() => '?').join(',');
          for (const [playerName, playerId] of playerIdMap.entries()) {
            const totalStats = await db.get(
              `SELECT COALESCE(SUM(mps.goals),0) as goals, COALESCE(SUM(mps.assists),0) as assists, COUNT(DISTINCT mps.match_id) as apps
               FROM match_player_stats mps JOIN matches m ON mps.match_id = m.id
               WHERE mps.player_id = ? AND m.season_id IN (${ph})`,
              playerId, ...sIds
            ) as any;
            const uploadStats = await db.get(
              `SELECT COALESCE(SUM(mps.goals),0) as goals, COALESCE(SUM(mps.assists),0) as assists, COUNT(DISTINCT mps.match_id) as apps
               FROM match_player_stats mps
               WHERE mps.player_id = ? AND mps.match_id IN (${mph})`,
              playerId, ...insertedMatchIds
            ) as any;
            const now = { goals: Number(totalStats?.goals) || 0, assists: Number(totalStats?.assists) || 0, apps: Number(totalStats?.apps) || 0 };
            const before = { goals: now.goals - (Number(uploadStats?.goals) || 0), assists: now.assists - (Number(uploadStats?.assists) || 0), apps: now.apps - (Number(uploadStats?.apps) || 0) };

            let topGoalMilestone: number | null = null;
            for (const m of GOAL_MILESTONES) {
              if (before.goals < m && now.goals >= m) topGoalMilestone = m;
            }
            if (topGoalMilestone !== null) milestones.push({ playerName, type: topGoalMilestone === 1 ? 'first_goal' : 'goals', value: topGoalMilestone });

            let topAssistMilestone: number | null = null;
            for (const m of ASSIST_MILESTONES) {
              if (before.assists < m && now.assists >= m) topAssistMilestone = m;
            }
            if (topAssistMilestone !== null) milestones.push({ playerName, type: topAssistMilestone === 1 ? 'first_assist' : 'assists', value: topAssistMilestone });

            let topAppMilestone: number | null = null;
            for (const m of APP_MILESTONES) {
              if (before.apps < m && now.apps >= m) topAppMilestone = m;
            }
            if (topAppMilestone !== null) milestones.push({ playerName, type: topAppMilestone === 1 ? 'debut' : 'appearances', value: topAppMilestone });

            const playerRow = await db.get('SELECT position FROM players WHERE id = ?', playerId) as any;
            if (playerRow?.position === 'GK') {
              const csTotal = await db.get(
                `SELECT COUNT(*) as cs FROM match_player_stats mps JOIN matches m ON mps.match_id = m.id
                 WHERE mps.player_id = ? AND m.season_id IN (${ph}) AND m.goals_against = 0`,
                playerId, ...sIds
              ) as any;
              const csUpload = await db.get(
                `SELECT COUNT(*) as cs FROM match_player_stats mps JOIN matches m ON mps.match_id = m.id
                 WHERE mps.player_id = ? AND mps.match_id IN (${mph}) AND m.goals_against = 0`,
                playerId, ...insertedMatchIds
              ) as any;
              const csNow = Number(csTotal?.cs) || 0;
              const csBefore = csNow - (Number(csUpload?.cs) || 0);
              let topCsMilestone: number | null = null;
              for (const m of CS_MILESTONES) {
                if (csBefore < m && csNow >= m) topCsMilestone = m;
              }
              if (topCsMilestone !== null) milestones.push({ playerName, type: topCsMilestone === 1 ? 'first_clean_sheet' : 'clean_sheets', value: topCsMilestone });
            }
          }
        }
      }
    } catch (e) { console.error('[milestones] Error:', e); }

    // Fire a push per newly-crossed milestone — first goal, first assist,
    // 10/25/50/100 goals, debut, appearances, clean sheets. Dedupe is per
    // (season, player, type, value) so a re-upload of the same match can't
    // spam the feed.
    try {
      const { checkPlayerMilestonesAndPush } = await import('./src/pushTriggers.js');
      await checkPlayerMilestonesAndPush(db, seasonId, milestones);
    } catch (err) {
      console.warn('[push] milestone trigger failed for season', seasonId, err);
    }

    // Streaks (win/losing) — after every match. Fires only at length
    // milestones (5/10/15 wins, 3/5/7 losses) and dedupes on the last
    // match id in the streak.
    try {
      const { checkStreaksAndPush } = await import('./src/pushTriggers.js');
      await checkStreaksAndPush(db, seasonId);
    } catch (err) {
      console.warn('[push] streak trigger failed for season', seasonId, err);
    }

    // Club records — biggest win so far. Only fires when the newest match
    // is the highest-margin win in the tenure's history (and margin >= 3).
    try {
      const { checkClubRecordsAndPush } = await import('./src/pushTriggers.js');
      await checkClubRecordsAndPush(db, seasonId);
    } catch (err) {
      console.warn('[push] club_record trigger failed for season', seasonId, err);
    }

    // Historical comparison — active player passes a Hall of Fame legend
    // in goals / apps / clean sheets. Dedupes per (player, legend, stat).
    try {
      const { checkHistoricalComparisonAndPush } = await import('./src/pushTriggers.js');
      await checkHistoricalComparisonAndPush(db, seasonId);
    } catch (err) {
      console.warn('[push] historical_comparison trigger failed for season', seasonId, err);
    }

    // Reverse-pull opponent_formation for freshly-inserted matches BEFORE
    // the missing-formation check fires. If the OCR extracted the
    // opponent manager but not the formation (a common failure mode
    // for zoomed-in screenshots), the same-manager reverse-pull below
    // fills the formation in from a previous match with that manager.
    // Running it inline here — instead of in the background propagate
    // loop after res.json — means the missing-formation trigger sees
    // the already-filled state and doesn't fire a false alarm.
    try {
      for (const { matchId: insertedMatchId, data } of insertedMatchData) {
        if (data?.opponent_manager && !data?.opponent_formation) {
          const existingFormation = await db.get(
            `SELECT opponent_formation FROM matches
             WHERE opponent_manager = ? AND id != ?
               AND opponent_formation IS NOT NULL AND opponent_formation != ''
             LIMIT 1`,
            data.opponent_manager, insertedMatchId) as { opponent_formation: string } | undefined;
          if (existingFormation?.opponent_formation) {
            await db.run(
              'UPDATE matches SET opponent_formation = ? WHERE id = ?',
              existingFormation.opponent_formation, insertedMatchId);
            // Mirror the update back into the in-memory record so the
            // downstream background propagate loop skips the pull step
            // (it already ran).
            data.opponent_formation = existingFormation.opponent_formation;
          }
        }
      }
    } catch (err) {
      console.warn('[upload-stats] inline formation reverse-pull failed:', err);
    }

    // Extra streak / match triggers — clean sheets, unbeaten, goal fests,
    // scoring streaks, club goal milestones, youth debuts, and the sticky
    // "missing opponent formation" nudge. All best-effort, all dedupe per
    // their own event keys.
    try {
      const p = await import('./src/pushTriggers.js');
      const freshMatchIds = insertedMatchData.map((m: any) => m.matchId as number);
      await p.checkCleanSheetStreakAndPush(db, seasonId);
      await p.checkUnbeatenRunAndPush(db, seasonId);
      await p.checkClubGoalsMilestoneAndPush(db, seasonId);
      await p.checkPlayerScoringStreakAndPush(db, seasonId, freshMatchIds);
      await p.checkYouthPromotionAndPush(db, seasonId, freshMatchIds);
      await p.checkMissingOpponentFormationAndPush(db, freshMatchIds);
      await p.checkRivalDerbyAndPush(db, freshMatchIds);
      for (const mid of freshMatchIds) {
        await p.checkGoalFestMatchAndPush(db, mid);
      }
    } catch (err) {
      console.warn('[push] extra match/season triggers failed for season', seasonId, err);
    }

    // Send response immediately — propagation runs in background
    // Debug echo — when the client asks (`debug: true` in the request
    // body) we send back the exact Claude extraction alongside the
    // normal fields. Lets the UI show what was seen even when the
    // match ends up duplicate-skipped and nothing hits the DB.
    const debugRequested = req.body?.debug === true;
    res.json({
      success: true,
      matchesInserted: insertedMatches.length,
      insertedMatches,
      playersWithoutPosition,
      duplicateMatches,
      skippedRetiredPlayers: skippedRetiredNames,
      milestones,
      ...(debugRequested ? {
        _debug: {
          extractedMatches: matchesArray,
          playerWriteMisses: matchesArray.flatMap((m: any) => (m._playerWriteMisses ?? []).map((x: any) => ({ opponent: m.opponent, ...x }))),
          allPlayerNamesAtWriteTime: [...allPlayerNames],
          playerIdMapKeys: [...playerIdMap.keys()],
          persistedNameResolutions: Object.entries(playerNameResolutions).map(([k, v]) => `${k} → ${v}`),
        },
      } : {}),
    });

    // Background: propagate opponent_manager and opponent_formation (fire-and-forget)
    (async () => {
      for (const { matchId: insertedMatchId, data } of insertedMatchData) {
        if (data.opponent_manager || data.opponent_formation) {
          try {
            const opponentName = data.opponent || 'Unknown';
            // 1) Propagate to matches against the same opponent team
            const sameOpponentMatches = await db.all(
              `SELECT id, opponent_manager, opponent_formation FROM matches
               WHERE season_id = ? AND opponent = ?
               ORDER BY match_date ASC, id ASC`,
              seasonId, opponentName) as any[];

            const propagatedIds = new Set<number>();
            for (const m of sameOpponentMatches) {
              if (data.opponent_manager && (!m.opponent_manager || m.opponent_manager.trim() === '')) {
                await db.run('UPDATE matches SET opponent_manager = ? WHERE id = ?', data.opponent_manager, m.id);
              }
              if (data.opponent_formation && (!m.opponent_formation || m.opponent_formation.trim() === '')) {
                await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', data.opponent_formation, m.id);
              }
              propagatedIds.add(m.id);
            }

            // 2) Reverse pull: if this match has a manager but no formation, pull formation from existing matches with same manager
            let effectiveFormation = data.opponent_formation;
            if (data.opponent_manager && !data.opponent_formation) {
              const existingFormation = await db.get(
                `SELECT opponent_formation FROM matches
                 WHERE opponent_manager = ? AND id != ? AND opponent_formation IS NOT NULL AND opponent_formation != ''
                 LIMIT 1`,
                data.opponent_manager, insertedMatchId) as any;

              if (existingFormation?.opponent_formation) {
                effectiveFormation = existingFormation.opponent_formation;
                await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, insertedMatchId);

                for (const m of sameOpponentMatches) {
                  if (propagatedIds.has(m.id)) continue;
                  if (!m.opponent_formation || m.opponent_formation.trim() === '') {
                    await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, m.id);
                  }
                }
              }
            }

            // 3) Propagate formation to all matches with the same opponent_manager (across all teams)
            if (data.opponent_manager && effectiveFormation) {
              const sameManagerMatches = await db.all(
                `SELECT id, opponent_formation FROM matches
                 WHERE opponent_manager = ? AND (opponent_formation IS NULL OR opponent_formation = '')
                 ORDER BY match_date ASC, id ASC`,
                data.opponent_manager) as any[];

              for (const m of sameManagerMatches) {
                if (propagatedIds.has(m.id)) continue;
                await db.run('UPDATE matches SET opponent_formation = ? WHERE id = ?', effectiveFormation, m.id);
              }
            }
          } catch (propagateError) {
            console.error('Error propagating opponent_manager/formation on upload:', propagateError);
          }
        }
        // Stadium: auto-add to DB + propagation on upload
        if (data.stadium) {
          try {
            const existingStadium = await db.get('SELECT id FROM stadiums WHERE name = ?', data.stadium);
            if (!existingStadium) await db.run('INSERT INTO stadiums (name, is_active) VALUES (?, 1)', data.stadium);
          } catch (_) {}
          try {
            const currentMatch = await db.get('SELECT season_id, venue, opponent FROM matches WHERE id = ?', insertedMatchId) as any;
            if (currentMatch) {
              if (currentMatch.venue === 'home') {
                await db.run(`UPDATE matches SET stadium = ? WHERE id != ? AND venue = 'home' AND (stadium IS NULL OR stadium = '')
                  AND season_id IN (SELECT s.id FROM seasons s WHERE s.tenure_id = (SELECT s2.tenure_id FROM seasons s2 WHERE s2.id = ?))`,
                  data.stadium, insertedMatchId, currentMatch.season_id);
              } else if (currentMatch.venue === 'away') {
                await db.run(`UPDATE matches SET stadium = ? WHERE id != ? AND opponent = ? AND venue = 'away' AND (stadium IS NULL OR stadium = '')`,
                  data.stadium, insertedMatchId, currentMatch.opponent);
              }
            }
          } catch (e: any) { console.error('[stadium-propagation-upload] Error:', e.message); }
        }
      }
    })().catch(err => console.error('[propagate] Background propagation failed:', err.message));

    // Note: Neon PG sync is handled automatically by the middleware
  } catch (error: any) {
    console.error('Error processing stats:', error);
    res.status(500).json({ error: `Failed to process stats: ${error.message || 'Unknown error'}` });
  }
});

// Get manager stats (across all seasons or for a specific season)
app.get('/api/managers/:name', async (req, res) => {
  try {
    const managerName = req.params.name;
    const saveIdRaw = req.query.saveId;
    const saveId = saveIdRaw ? Number(saveIdRaw) : null;
    const params: any[] = [managerName];
    let scope = '';
    if (saveId) {
      scope = ' AND t.save_id = ?';
      params.push(saveId);
    }
    const matches = await db.all(`
      SELECT m.*, s.name as season_name, s.team_name
      FROM matches m
      JOIN seasons s ON m.season_id = s.id
      JOIN tenures t ON s.tenure_id = t.id
      WHERE m.opponent_manager = ?${scope}
      ORDER BY m.match_date DESC, m.id DESC
    `, ...params) as any[];

    if (matches.length === 0) {
      return res.json({ manager: managerName, matches: [], stats: null });
    }

    const wins = matches.filter(m => m.goals_for > m.goals_against).length;
    const draws = matches.filter(m => m.goals_for === m.goals_against).length;
    const losses = matches.filter(m => m.goals_for < m.goals_against).length;
    const goalsFor = matches.reduce((a: number, m: any) => a + m.goals_for, 0);
    const goalsAgainst = matches.reduce((a: number, m: any) => a + m.goals_against, 0);
    const teams = [...new Set(matches.map((m: any) => m.opponent))];

    // Formation frequency
    const formationCounts: Record<string, number> = {};
    matches.forEach((m: any) => {
      if (m.opponent_formation) {
        formationCounts[m.opponent_formation] = (formationCounts[m.opponent_formation] || 0) + 1;
      }
    });
    const formations = Object.entries(formationCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([formation, count]) => ({ formation, count }));

    res.json({
      manager: managerName,
      stats: { wins, draws, losses, goalsFor, goalsAgainst, totalMatches: matches.length },
      teams,
      formations,
      matches: matches.map((m: any) => ({
        id: m.id,
        season_name: m.season_name,
        opponent: m.opponent,
        competition: m.competition,
        match_date: m.match_date,
        goals_for: m.goals_for,
        goals_against: m.goals_against,
        possession: m.possession,
        xg: m.xg,
        oppda: m.oppda,
        venue: m.venue,
        opponent_formation: m.opponent_formation,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Get all managers for a season (for the "best record" widget)
app.get('/api/seasons/:id/managers', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const competition = req.query.competition as string;

    let query = `
      SELECT m.opponent_manager, m.opponent, m.goals_for, m.goals_against
      FROM matches m
      WHERE m.season_id = ? AND m.opponent_manager IS NOT NULL AND m.opponent_manager != ''
    `;
    const params: any[] = [seasonId];
    if (competition && competition !== 'All') {
      query += ' AND m.competition = ?';
      params.push(competition);
    }

    const matches = await db.all(query, ...params) as any[];

    // Aggregate by manager
    const managerMap: Record<string, { wins: number; draws: number; losses: number; teams: Set<string> }> = {};
    for (const m of matches) {
      if (!managerMap[m.opponent_manager]) {
        managerMap[m.opponent_manager] = { wins: 0, draws: 0, losses: 0, teams: new Set() };
      }
      const mgr = managerMap[m.opponent_manager];
      mgr.teams.add(m.opponent);
      if (m.goals_for > m.goals_against) mgr.wins++;
      else if (m.goals_for === m.goals_against) mgr.draws++;
      else mgr.losses++;
    }

    // Also get all-time stats for each manager
    const allManagers = [];
    for (const [name, data] of Object.entries(managerMap)) {
      const allTimeMatches = await db.all(`
        SELECT goals_for, goals_against, opponent FROM matches
        WHERE opponent_manager = ?
      `, name) as any[];

      const allWins = allTimeMatches.filter(m => m.goals_for > m.goals_against).length;
      const allDraws = allTimeMatches.filter(m => m.goals_for === m.goals_against).length;
      const allLosses = allTimeMatches.filter(m => m.goals_for < m.goals_against).length;
      const allTeams = [...new Set(allTimeMatches.map(m => m.opponent))];

      allManagers.push({
        name,
        season: { wins: data.wins, draws: data.draws, losses: data.losses, total: data.wins + data.draws + data.losses, teams: [...data.teams] },
        allTime: { wins: allWins, draws: allDraws, losses: allLosses, total: allTimeMatches.length, teams: allTeams },
      });
    }

    // Sort by most matches played (desc), then by opponent's best record against user (highest user loss rate desc)
    allManagers.sort((a, b) => {
      if (b.allTime.total !== a.allTime.total) return b.allTime.total - a.allTime.total;
      const aLossRate = a.allTime.total > 0 ? a.allTime.losses / a.allTime.total : 0;
      const bLossRate = b.allTime.total > 0 ? b.allTime.losses / b.allTime.total : 0;
      return bLossRate - aLossRate;
    });

    res.json(allManagers);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Get manager suggestions for a given opponent
app.get('/api/manager-suggestions', async (req, res) => {
  const opponent = req.query.opponent as string;
  try {
    const opponentManagers = opponent
      ? (await db.all(
          `SELECT DISTINCT opponent_manager FROM matches
           WHERE opponent = ? AND opponent_manager IS NOT NULL AND opponent_manager != ''
           ORDER BY id DESC`,
          opponent) as any[]).map((m: any) => m.opponent_manager)
      : [];
    const allManagerRows = await db.all(
      `SELECT DISTINCT opponent_manager FROM matches
       WHERE opponent_manager IS NOT NULL AND opponent_manager != ''
       ORDER BY opponent_manager ASC`
    ) as any[];
    const allNames = allManagerRows.map((m: any) => m.opponent_manager);
    const otherNames = allNames.filter((n: string) => !opponentManagers.includes(n));
    res.json({ opponentManagers, allManagers: otherNames });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// The competitions the match's save actually uses — powers the edit sheet's
// competition picker so it stops listing every one of the 200+ tournaments
// in src/leagues.ts. Returns the union of:
//   - every configured season_competitions row across all seasons in the
//     save (what the user told the app this save competes in), and
//   - every distinct competition that appears on an existing match in the
//     save (so a tournament the user has already uploaded matches for
//     stays pickable even if they never clicked "configure").
// The match's own competition is always included so a swap away and back
// is possible even when it's orphaned. If the save really has nothing on
// record yet the response falls back to the full known list so the user
// can still pick anything — no useful set to narrow to.
app.get('/api/matches/:id/allowed-competitions', async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    if (!Number.isFinite(matchId)) return res.status(400).json({ error: 'invalid matchId' });
    const row = await db.get(
      `SELECT m.competition, s.tenure_id, t.save_id
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       JOIN tenures t ON t.id = s.tenure_id
       WHERE m.id = ?`,
      matchId,
    ) as any;
    if (!row) return res.status(404).json({ error: 'match not found' });
    const saveId = Number(row.save_id);
    const [configured, used] = await Promise.all([
      db.all(
        `SELECT DISTINCT sc.competition
         FROM season_competitions sc
         JOIN seasons s ON s.id = sc.season_id
         JOIN tenures t ON t.id = s.tenure_id
         WHERE t.save_id = ? AND sc.competition IS NOT NULL AND TRIM(sc.competition) <> ''`,
        saveId,
      ),
      db.all(
        `SELECT DISTINCT m.competition
         FROM matches m
         JOIN seasons s ON s.id = m.season_id
         JOIN tenures t ON t.id = s.tenure_id
         WHERE t.save_id = ? AND m.competition IS NOT NULL AND TRIM(m.competition) <> ''`,
        saveId,
      ),
    ]) as [Array<{ competition: string }>, Array<{ competition: string }>];
    const set = new Set<string>();
    for (const r of configured) if (r.competition) set.add(r.competition);
    for (const r of used) if (r.competition) set.add(r.competition);
    if (row.competition) set.add(row.competition);
    const list = Array.from(set).sort((a, b) => a.localeCompare(b));
    res.json({ competitions: list });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Season competitions CRUD
app.get('/api/seasons/:id/competitions', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const comps = await db.all('SELECT * FROM season_competitions WHERE season_id = ?', seasonId);
    res.json(comps);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/seasons/:id/competitions', async (req, res) => {
  try {
    const { competitions } = req.body;
    if (!Array.isArray(competitions)) return res.status(400).json({ error: 'competitions must be an array' });
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const uniqueComps = [...new Set(competitions.filter((c: any) => c && typeof c === 'string'))] as string[];

    const comps = await db.transaction(async (tx) => {
      const current = await tx.all('SELECT competition FROM season_competitions WHERE season_id = ?', seasonId) as any[];
      const currentSet = new Set(current.map((c: any) => c.competition));
      const newSet = new Set(uniqueComps);

      for (const c of current) {
        if (!newSet.has(c.competition)) {
          await tx.run('DELETE FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, c.competition);
        }
      }

      for (const comp of uniqueComps) {
        if (!currentSet.has(comp)) {
          await tx.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, comp);
        }
      }

      return await tx.all('SELECT * FROM season_competitions WHERE season_id = ?', seasonId);
    });
    res.json(comps);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Season trophies CRUD
app.get('/api/seasons/:id/trophies', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const trophies = await db.all('SELECT * FROM season_trophies WHERE season_id = ?', seasonId);
    res.json(trophies);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── League Table Snapshots ───────────────────────────────────────────────
// List all snapshots for a season (Ligat Ha'Al only), with their entries
app.get('/api/seasons/:id/league-tables', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    // Competition filter (new): `?competition=Champions%20League` scopes
    // the response to the UEFA table for that competition; omitted or
    // empty = main domestic league (backwards-compatible with every
    // existing caller). `?all=1` returns every snapshot across every
    // competition — used by the client to build the toggle without a
    // round-trip per competition.
    const compRaw = typeof req.query.competition === 'string' ? req.query.competition.trim() : '';
    const wantAll = String(req.query.all || '').trim() === '1';
    let whereExtra = ' AND competition IS NULL';
    const extraParams: unknown[] = [];
    if (wantAll) {
      whereExtra = '';
    } else if (compRaw) {
      whereExtra = ' AND competition = ?';
      extraParams.push(compRaw);
    }
    const snapshots: any[] = await db.all(
      `SELECT * FROM league_table_snapshots WHERE season_id = ?${whereExtra} ORDER BY matches_played_at_upload ASC, uploaded_at ASC`,
      seasonId, ...extraParams
    );
    const result: any[] = [];
    for (const snap of snapshots) {
      const entries: any[] = await db.all(
        'SELECT * FROM league_table_entries WHERE snapshot_id = ? ORDER BY position ASC',
        snap.id
      );
      result.push({ ...snap, entries });
    }
    res.json({ snapshots: result });
  } catch (error: any) {
    console.error('Error fetching league tables:', error);
    res.status(500).json({ error: error.message });
  }
});

// Upload a league table screenshot and OCR it via Claude.
// Two call shapes supported:
//   - { image: "data:..." } — one screenshot, legacy single-image path.
//   - { images: ["data:...", "data:..."] } — multiple screenshots stitched
//     together for a scrolling 36-team UEFA table. The server runs OCR per
//     image and merges the entries by position (dedupes rows that appear
//     in both the top-of-page and bottom-of-page screenshots).
// New optional `competition` param tags the snapshot as a UEFA table
// ('Champions League' / 'Europa League' / 'Conference League'); omitted
// = main domestic league.
app.post('/api/seasons/:id/league-tables', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const { image, images, matches_played_at_upload, label, competition } = req.body || {};
    const imageList: string[] = Array.isArray(images)
      ? images.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
      : (typeof image === 'string' && image ? [image] : []);
    if (imageList.length === 0) return res.status(400).json({ error: 'image or images required (base64 data URL)' });
    if (imageList.length > 6) return res.status(413).json({ error: 'at most 6 images per upload' });
    if (matches_played_at_upload == null) return res.status(400).json({ error: 'matches_played_at_upload required' });

    // Validate the competition tag against the known European set so a
    // typo doesn't silently create a phantom "ChampionsLeague" bucket.
    const ALLOWED_COMPETITIONS = new Set(['Champions League', 'Europa League', 'Conference League']);
    let competitionTag: string | null = null;
    if (typeof competition === 'string' && competition.trim()) {
      const trimmed = competition.trim();
      if (!ALLOWED_COMPETITIONS.has(trimmed)) {
        return res.status(400).json({ error: `competition must be one of: ${[...ALLOWED_COMPETITIONS].join(', ')}` });
      }
      competitionTag = trimmed;
    }

    // Parse each image (data URL or raw base64) into { mediaType, base64 }.
    const parsedImages = imageList.map((raw) => {
      let mediaType = 'image/jpeg';
      let base64Data = raw;
      if (raw.startsWith('data:')) {
        const m = raw.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
        if (m) { mediaType = m[1]; base64Data = m[2]; }
      }
      return { mediaType, base64Data };
    });
    // First image's media type drives the legacy single-image path below.
    // Multi-image mode uses parsedImages directly in a loop.
    const mediaType = parsedImages[0].mediaType;
    const base64Data = parsedImages[0].base64Data;

    // Claude OCR with tool use for structured output
    const leagueTableTool = {
      name: 'extract_league_table',
      description: 'Extract a Football Manager league standings table from a screenshot. Return an array of rows, one per team.',
      input_schema: {
        type: 'object' as const,
        properties: {
          entries: {
            type: 'array' as const,
            description: 'Array of league table rows, one per team, ordered by position (1 = top)',
            items: {
              type: 'object' as const,
              properties: {
                position: { type: 'number' as const, description: 'Position in the table (1-N). Read from the "Pos" column.' },
                info_marker: { type: 'string' as const, description: 'Exact content of the "Inf" column, or empty string if blank. Common values: "C" (Champion), "R" (Relegated), "Q" (Qualified for continental competition), "P" (Promoted). Return exactly what you see, or empty string.' },
                team_name: { type: 'string' as const, description: 'Team name in English. Use standard English names: Maccabi Haifa, Maccabi Tel Aviv, Hapoel Tel Aviv, Hapoel Be\'er Sheva, Beitar Jerusalem, Hapoel Jerusalem, Bnei Sakhnin, Bnei Yehuda Tel Aviv, Maccabi Netanya, Hapoel Petah Tikva, Maccabi Petah Tikva, Hapoel Ironi Kiryat Shmona, Ironi Tiberias, Hapoel Ramat Gan Giv\'atayim, Hapoel Nof HaGalil, Maccabi Jaffa, Hapoel Haifa, Bnei Reineh, Ashdod, Bnei Tira, etc. Convert Hebrew names to English. Transcribe exactly what you see — do NOT invent or correct team names.' },
                matches_played: { type: 'number' as const, description: 'From the "Pld" column — total matches played.' },
                wins: { type: 'number' as const, description: 'From the "Won" column.' },
                draws: { type: 'number' as const, description: 'From the "Drn" column — draws. NOTE: the column header is "Drn", not "D".' },
                losses: { type: 'number' as const, description: 'From the "Lst" column — losses. NOTE: the column header is "Lst", not "L".' },
                goals_for: { type: 'number' as const, description: 'From the "For" column — goals scored by the team.' },
                goals_against: { type: 'number' as const, description: 'From the "Ag" column — goals conceded by the team. NOTE: the column header is "Ag", not "GA".' },
                goal_difference: { type: 'number' as const, description: 'From the "GD" column — goal difference. Negative numbers are allowed (e.g., -58). Preserve the sign.' },
                points: { type: 'number' as const, description: 'From the "Pts" column — total points.' },
              },
              required: ['position', 'team_name', 'matches_played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against', 'points'],
            },
          },
        },
        required: ['entries'],
      },
    };

    // Shared prompt — references the competition tag so Claude knows what
    // kind of table it's reading (36-team Swiss model for UEFA competitions
    // vs the standard domestic format).
    const uefaHint = competitionTag
      ? [
          "",
          `*** This is the ${competitionTag} LEAGUE PHASE table (new UEFA Swiss model). ***`,
          "- Expect up to 36 teams per competition. Each team plays 8 matches in the league phase (CL: 8 · EL: 8 · ECL: 6).",
          "- There are no promotion / relegation markers in UEFA competitions. The Inf column may show '✓' (direct qualification to Round of 16, usually top 8), 'KO' (knockout playoff, usually 9-24), or '✗' (eliminated, usually 25-36). Return whatever character you see, or empty string.",
          "- Teams are club sides from across Europe (e.g. Arsenal, PSG, Real Madrid, Benfica). Transcribe exactly as shown in the English table.",
          "",
        ].join('\n')
      : '';

    // Run OCR per image in parallel so a 4-image upload doesn't take 4×
    // the wall-clock of a 1-image upload.
    const perImageResults = await Promise.all(parsedImages.map((img) =>
      anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 4096,
        tools: [leagueTableTool],
        tool_choice: { type: 'tool', name: 'extract_league_table' },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: img.mediaType as any, data: img.base64Data } },
            {
              type: 'text',
              text: [
                "Extract every row of this Football Manager league table screenshot. IMPORTANT column mapping:",
                "- Pos = position in the standings",
                "- Inf = info column (may contain 'C' for Champion, 'R' for Relegated, 'Q' for Qualified, 'P' for Promoted, or empty)",
                "- Team = team name (convert Hebrew → English when needed; e.g., מכבי חיפה → Maccabi Haifa)",
                "- Pld = matches played",
                "- Won = wins",
                "- Drn = DRAWS (not D)",
                "- Lst = LOSSES (not L)",
                "- For = goals scored",
                "- Ag = goals conceded (not GA)",
                "- GD = goal difference (preserve the sign, e.g., -58)",
                "- Pts = points",
                "- Form = visual bubbles — IGNORE, do not try to extract",
                uefaHint,
                "Return every row in exact position order (1 = top, last = bottom). Do NOT invent rows or correct team names — transcribe exactly what you see. If this screenshot shows only part of a longer table (e.g. positions 1-27 of 36), return just those visible rows — the server stitches multiple screenshots together.",
              ].join('\n'),
            },
          ],
        }],
      })
    ));

    // Merge: dedupe by position (the primary key of a single standings
    // snapshot). If the same position shows up in two images, prefer the
    // row that has more complete data — a bottom-half screenshot often
    // crops the top 1-2 rows mid-way so the first upload's version is
    // more trustworthy for those row numbers.
    const byPosition = new Map<number, any>();
    for (const resp of perImageResults) {
      const block = resp.content.find((b: any) => b.type === 'tool_use') as any;
      const rows = (block?.input?.entries ?? []) as any[];
      for (const r of rows) {
        const pos = Number(r.position);
        if (!Number.isFinite(pos) || pos <= 0) continue;
        const existing = byPosition.get(pos);
        if (!existing) { byPosition.set(pos, r); continue; }
        // Score completeness: has non-empty team_name, points > 0, pld > 0.
        const score = (x: any) =>
          (x.team_name && String(x.team_name).trim() ? 1 : 0)
          + (Number(x.matches_played) > 0 ? 1 : 0)
          + (Number(x.points) > 0 ? 1 : 0);
        if (score(r) > score(existing)) byPosition.set(pos, r);
      }
    }
    const entries = Array.from(byPosition.values()).sort((a, b) => Number(a.position) - Number(b.position));
    if (entries.length === 0) {
      return res.status(500).json({ error: 'Claude returned no entries' });
    }

    // Insert snapshot + entries in a transaction
    let snapshotId: number = 0;
    await db.transaction(async (tx) => {
      const result = await tx.run(
        'INSERT INTO league_table_snapshots (season_id, matches_played_at_upload, label, competition) VALUES (?, ?, ?, ?)',
        seasonId, Number(matches_played_at_upload), label || null, competitionTag
      );
      snapshotId = Number(result.lastInsertRowid);
      for (const e of entries) {
        const gd = e.goal_difference != null ? e.goal_difference : (Number(e.goals_for) - Number(e.goals_against));
        const rawMarker = (e.info_marker || '').toString().trim().toUpperCase();
        const marker = rawMarker && ['C', 'R', 'Q', 'P'].includes(rawMarker) ? rawMarker : null;
        // Normalize the OCR-returned team name to its canonical form (e.g.
        // "Leicester" → "Leicester City") BEFORE the carry-forward lookup,
        // otherwise the query misses prior snapshots that the startup migration
        // has already renamed.
        const canonicalName = normalizeClubName(e.team_name);
        // Point-deduction carry-forward only applies to the domestic league;
        // UEFA competitions almost never carry a deduction across matchdays
        // in the Swiss model and the carry-forward would pull a value from
        // the WRONG table (the main league snapshot would mix into the UEFA
        // one for the same team). Scope the lookup to same-competition rows
        // and skip it entirely for UEFA snapshots.
        let carriedDeduction = 0;
        let carriedReason: string | null = null;
        if (competitionTag == null) {
          const prior = await tx.get(
            `SELECT lte.points_deduction, lte.deduction_reason
             FROM league_table_entries lte
             JOIN league_table_snapshots s ON s.id = lte.snapshot_id
             WHERE s.season_id = ? AND s.competition IS NULL AND lte.team_name = ?
               AND s.matches_played_at_upload < ?
             ORDER BY s.matches_played_at_upload DESC, s.uploaded_at DESC
             LIMIT 1`,
            seasonId, canonicalName, Number(matches_played_at_upload)
          ) as any;
          carriedDeduction = prior ? Number(prior.points_deduction) || 0 : 0;
          carriedReason = prior ? (prior.deduction_reason || null) : null;
        }
        await tx.run(
          'INSERT INTO league_table_entries (snapshot_id, position, team_name, matches_played, wins, draws, losses, goals_for, goals_against, goal_difference, points, info_marker, points_deduction, deduction_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          snapshotId,
          Number(e.position),
          canonicalName,
          Number(e.matches_played) || 0,
          Number(e.wins) || 0,
          Number(e.draws) || 0,
          Number(e.losses) || 0,
          Number(e.goals_for) || 0,
          Number(e.goals_against) || 0,
          Number.isFinite(Number(gd)) ? Number(gd) : 0,
          Number(e.points) || 0,
          marker,
          carriedDeduction,
          carriedReason
        );
      }
    });

    // If this is an end-of-season snapshot and the user's team is marked "C" (Champion),
    // auto-create a champion trophy for the season's actual league. We used to hard-
    // code "Ligat Ha'Al" here back when the app was Israel-only — that's why a
    // Championship side could end up with a Ligat Ha'Al trophy attached.
    // UEFA snapshots don't auto-create a league champion trophy — the
    // "Champion of CL/EL/ECL" trophy is a tournament winner, not a league
    // winner, and lives on a separate code path. Short-circuit for them.
    try {
      if (competitionTag != null) throw new Error('skip');
      const season = await db.get(
        'SELECT team_name, league_name FROM seasons WHERE id = ?',
        seasonId
      ) as any;
      // Pick the season's stored league_name first; fall back to the most-played
      // competition across the season's matches when it isn't set. Without a
      // resolvable league we skip the auto-create entirely instead of guessing.
      let leagueComp: string | null = season?.league_name ?? null;
      if (!leagueComp) {
        const rows = await db.all(
          `SELECT competition, COUNT(*) AS c FROM matches WHERE season_id = ?
           GROUP BY competition ORDER BY c DESC LIMIT 1`,
          seasonId
        ) as Array<{ competition: string }>;
        leagueComp = rows[0]?.competition ?? null;
      }
      if (season?.team_name && leagueComp) {
        const ourEntry = await db.get(
          'SELECT position, info_marker FROM league_table_entries WHERE snapshot_id = ? AND team_name = ?',
          snapshotId, season.team_name
        ) as any;
        // Match both the OCR letter code ("C") and the long QualKey
        // ("champion") the EditLeagueRowSheet writes when the user picks
        // "Champions (won the league)" manually.
        const isChampion =
          ourEntry?.info_marker === 'C'
          || String(ourEntry?.info_marker ?? '').toLowerCase() === 'champion';
        if (isChampion) {
          const existingTrophy = await db.get(
            'SELECT id FROM season_trophies WHERE season_id = ? AND competition = ?',
            seasonId, leagueComp
          ) as any;
          if (!existingTrophy) {
            await db.run(
              "INSERT INTO season_trophies (season_id, competition, result) VALUES (?, ?, 'winner')",
              seasonId, leagueComp
            );
            // Auto-championship trophy — deserves a push too.
            try {
              const { checkTrophyWonAndPush, checkTrophyDoubleTrebleAndPush } = await import('./src/pushTriggers.js');
              await checkTrophyWonAndPush(db, seasonId, leagueComp, 'winner');
              queueTrophyImport(leagueComp);
              await checkTrophyDoubleTrebleAndPush(db, seasonId);
            } catch (err) {
              console.warn('[push] auto-championship trophy trigger failed', err);
            }
          }
        }
      }
    } catch (e) {
      console.warn('[league-table] Failed to auto-create championship trophy:', e);
    }

    // Rival table-crossing check — compares the new snapshot against
    // the previous one in the same season and fires rival_milestone
    // pushes when a configured rival's position crossed ours, or when
    // the rival hit a "C" (champion) or "R" (relegated) marker.
    try {
      const { checkRivalTableCrossingAndPush } = await import('./src/pushTriggers.js');
      await checkRivalTableCrossingAndPush(db, seasonId, snapshotId);
    } catch (err) {
      console.warn('[push] rival table-crossing trigger failed', err);
    }

    const saved: any[] = await db.all(
      'SELECT * FROM league_table_entries WHERE snapshot_id = ? ORDER BY position ASC',
      snapshotId
    );
    res.json({ snapshot_id: snapshotId, entries: saved });
  } catch (error: any) {
    console.error('Error uploading league table:', error);
    res.status(500).json({ error: error.message || 'Failed to process league table' });
  }
});

// Delete a single league table snapshot
app.delete('/api/seasons/:id/league-tables/:snapshotId', async (req, res) => {
  try {
    const snapshotId = Number(req.params.snapshotId);
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM league_table_entries WHERE snapshot_id = ?', snapshotId);
      await tx.run('DELETE FROM league_table_snapshots WHERE id = ?', snapshotId);
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting league table snapshot:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─── UEFA knockout brackets ─────────────────────────────────────────────────
// After the 8-match Swiss league phase, each UEFA competition moves to a
// knockout bracket (optional playoff round 9-24 → R16 → QF → SF → Final).
// We store one bracket per (season, competition) with its ties.

const KNOCKOUT_ROUND_KEYS = ['playoff', 'r16', 'qf', 'sf', 'final'] as const;
type KnockoutRoundKey = typeof KNOCKOUT_ROUND_KEYS[number];
const KNOCKOUT_ALLOWED_COMPETITIONS = new Set(['Champions League', 'Europa League', 'Conference League']);

// List brackets saved for a season (or just one competition).
app.get('/api/seasons/:id/knockouts', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const competition = typeof req.query.competition === 'string' ? req.query.competition : null;
    const whereExtra = competition ? ' AND competition = ?' : '';
    const extraParams = competition ? [competition] : [];
    const brackets: any[] = await db.all(
      `SELECT * FROM knockout_brackets WHERE season_id = ?${whereExtra} ORDER BY uploaded_at ASC`,
      seasonId, ...extraParams
    );
    const result: any[] = [];
    for (const b of brackets) {
      const ties: any[] = await db.all(
        'SELECT * FROM knockout_ties WHERE bracket_id = ? ORDER BY round_key ASC, slot ASC',
        b.id
      );
      // Canonicalise team names for display so the bracket uses the same
      // name as the match card / league table (e.g. "FC Bayern" → "Bayern Munich").
      const normTies = ties.map((t: any) => ({
        ...t,
        home_team: t.home_team ? normalizeClubName(t.home_team) : null,
        away_team: t.away_team ? normalizeClubName(t.away_team) : null,
        winner_team: t.winner_team ? normalizeClubName(t.winner_team) : null,
      }));
      result.push({ ...b, ties: normTies });
    }
    res.json({ brackets: result });
  } catch (error: any) {
    console.error('Error fetching knockout brackets:', error);
    res.status(500).json({ error: error.message });
  }
});

// Upload one or more screenshots of a knockout bracket and have Claude OCR
// the ties. The server stores a bracket per (season, competition) — one
// upload REPLACES any prior bracket for that pairing (brackets evolve as
// more rounds are drawn / played, not multiple snapshots).
app.post('/api/seasons/:id/knockouts', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const { image, images, competition, label } = req.body || {};
    const imageList: string[] = Array.isArray(images)
      ? images.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
      : (typeof image === 'string' && image ? [image] : []);
    if (imageList.length === 0) return res.status(400).json({ error: 'image(s) required' });
    const trimmedComp = typeof competition === 'string' ? competition.trim() : '';
    if (!KNOCKOUT_ALLOWED_COMPETITIONS.has(trimmedComp)) {
      return res.status(400).json({ error: `competition must be one of: ${[...KNOCKOUT_ALLOWED_COMPETITIONS].join(', ')}` });
    }

    const parsedImages = imageList.map((raw) => {
      let mediaType = 'image/jpeg';
      let base64Data = raw;
      if (raw.startsWith('data:')) {
        const m = raw.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
        if (m) { mediaType = m[1]; base64Data = m[2]; }
      }
      return { mediaType, base64Data };
    });

    const knockoutTool = {
      name: 'extract_knockout_bracket',
      description: 'Extract a knockout bracket from a Football Manager competition screenshot. Return every tie with its round, teams, scores, aggregate, and winner.',
      input_schema: {
        type: 'object' as const,
        properties: {
          ties: {
            type: 'array' as const,
            description: 'Every tie visible in the bracket, across all rounds.',
            items: {
              type: 'object' as const,
              properties: {
                round_key: {
                  type: 'string' as const,
                  enum: [...KNOCKOUT_ROUND_KEYS],
                  description: 'playoff = Knockout Playoff Round (teams 9-24 after league phase). r16 = Round of 16. qf = Quarter-Final. sf = Semi-Final. final = Final.',
                },
                home_team: { type: 'string' as const, description: 'Team listed first in the tie (top side of the bracket). Use the English club name verbatim.' },
                away_team: { type: 'string' as const, description: 'Team listed second (bottom side). Empty if the slot is TBD / to be decided.' },
                leg1_home_score: { type: ['number', 'null'] as any, description: 'First leg home-side goals, or null if not played / not visible.' },
                leg1_away_score: { type: ['number', 'null'] as any, description: 'First leg away-side goals, or null.' },
                leg2_home_score: { type: ['number', 'null'] as any, description: 'Second leg: home-side goals of the SECOND leg (teams reversed vs leg 1), or null. The Final is single-leg, so leg2 is null for round_key=final.' },
                leg2_away_score: { type: ['number', 'null'] as any, description: 'Second leg: away-side goals of the second leg, or null.' },
                agg_home: { type: ['number', 'null'] as any, description: 'Aggregate score of the home_team (the first team), or null if not shown.' },
                agg_away: { type: ['number', 'null'] as any, description: 'Aggregate score of the away_team, or null.' },
                pens_home: { type: ['number', 'null'] as any, description: 'Penalty-shootout score of home_team if the tie went to pens, else null.' },
                pens_away: { type: ['number', 'null'] as any, description: 'Penalty-shootout score of away_team if the tie went to pens, else null.' },
                winner_team: { type: 'string' as const, description: 'The team that advanced, exact spelling matching home_team or away_team. Empty if the tie has not resolved yet.' },
              },
              required: ['round_key', 'home_team'],
            },
          },
        },
        required: ['ties'],
      },
    };

    const perImageResults = await Promise.all(parsedImages.map((img) =>
      anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 4096,
        tools: [knockoutTool],
        tool_choice: { type: 'tool', name: 'extract_knockout_bracket' },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: img.mediaType as any, data: img.base64Data } },
            {
              type: 'text',
              text: [
                `Extract every tie from this ${trimmedComp} knockout bracket screenshot.`,
                '',
                'Round mapping (use these exact round_key values):',
                '- "playoff" = Knockout Playoff Round (post-league-phase, teams 9-24, two-legged)',
                '- "r16" = Round of 16 (two-legged, 8 ties)',
                '- "qf" = Quarter-Final (two-legged, 4 ties)',
                '- "sf" = Semi-Final (two-legged, 2 ties)',
                '- "final" = Final (single-leg, 1 tie)',
                '',
                'Scoring rules:',
                '- Two-legged ties: leg1 is the first match (home_team hosts), leg2 is the return (away_team hosts, so leg2_home_score = goals by the OWNER OF LEG 2 HOME, which is the away_team of the overall tie). We still store leg2_home_score as the team listed as home_team\'s SCORE in that leg if clearer — but the simplest and most reliable mapping is: leg1_home_score + leg2_away_score = agg_home. Verify your output against the aggregate shown.',
                '- If only an aggregate is shown (no leg detail), leave the leg fields null and fill agg_home / agg_away.',
                '- If a tie has not been played, set all score fields to null and winner_team to "".',
                '- For penalty shootouts, fill pens_home / pens_away in addition to the aggregate (which will be level).',
                '',
                'Return every tie you can see. Transcribe team names exactly as shown in the English UI — do not autocorrect ("FC Bayern" stays "FC Bayern"; the server canonicalises later).',
              ].join('\n'),
            },
          ],
        }],
      })
    ));

    // Merge: dedupe by (round_key, home_team, away_team). If the same tie
    // shows up in two screenshots, prefer the row with more score detail.
    const scoreCount = (t: any) => (
      (t.leg1_home_score != null ? 1 : 0) +
      (t.leg1_away_score != null ? 1 : 0) +
      (t.leg2_home_score != null ? 1 : 0) +
      (t.leg2_away_score != null ? 1 : 0) +
      (t.agg_home != null ? 1 : 0) +
      (t.agg_away != null ? 1 : 0) +
      (t.winner_team ? 1 : 0)
    );
    const key = (t: any) => `${t.round_key}::${(t.home_team || '').toLowerCase()}::${(t.away_team || '').toLowerCase()}`;
    const byKey = new Map<string, any>();
    for (const resp of perImageResults) {
      const block = resp.content.find((b: any) => b.type === 'tool_use') as any;
      const ties = (block?.input?.ties ?? []) as any[];
      for (const t of ties) {
        if (!t.round_key || !KNOCKOUT_ROUND_KEYS.includes(t.round_key as KnockoutRoundKey)) continue;
        if (!t.home_team) continue;
        const k = key(t);
        const existing = byKey.get(k);
        if (!existing || scoreCount(t) > scoreCount(existing)) byKey.set(k, t);
      }
    }
    const allTies = Array.from(byKey.values());
    if (allTies.length === 0) {
      return res.status(500).json({ error: 'Claude returned no ties' });
    }

    // Order per round, assign a slot index so the UI can lay out columns
    // in a stable top-to-bottom order.
    const roundOrder: Record<KnockoutRoundKey, number> = { playoff: 0, r16: 1, qf: 2, sf: 3, final: 4 };
    allTies.sort((a, b) => (roundOrder[a.round_key as KnockoutRoundKey] - roundOrder[b.round_key as KnockoutRoundKey]));
    const slotPerRound = new Map<string, number>();
    for (const t of allTies) {
      const next = slotPerRound.get(t.round_key) ?? 0;
      t.slot = next;
      slotPerRound.set(t.round_key, next + 1);
    }

    // Replace any existing bracket for (season, competition) — brackets
    // evolve by overwrite, not append.
    let bracketId: number = 0;
    await db.transaction(async (tx) => {
      const prior: any = await tx.get(
        'SELECT id FROM knockout_brackets WHERE season_id = ? AND competition = ?',
        seasonId, trimmedComp
      );
      if (prior?.id) {
        await tx.run('DELETE FROM knockout_ties WHERE bracket_id = ?', Number(prior.id));
        await tx.run('DELETE FROM knockout_brackets WHERE id = ?', Number(prior.id));
      }
      const result = await tx.run(
        'INSERT INTO knockout_brackets (season_id, competition, label) VALUES (?, ?, ?)',
        seasonId, trimmedComp, label || null
      );
      bracketId = Number(result.lastInsertRowid);
      for (const t of allTies) {
        const homeName = normalizeClubName(t.home_team);
        const awayName = t.away_team ? normalizeClubName(t.away_team) : null;
        const winnerName = t.winner_team ? normalizeClubName(t.winner_team) : null;
        await tx.run(
          `INSERT INTO knockout_ties
            (bracket_id, round_key, slot, home_team, away_team,
             leg1_home_score, leg1_away_score, leg2_home_score, leg2_away_score,
             agg_home, agg_away, pens_home, pens_away, winner_team)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bracketId, t.round_key, Number(t.slot), homeName, awayName,
          t.leg1_home_score ?? null, t.leg1_away_score ?? null,
          t.leg2_home_score ?? null, t.leg2_away_score ?? null,
          t.agg_home ?? null, t.agg_away ?? null,
          t.pens_home ?? null, t.pens_away ?? null,
          winnerName
        );
      }
    });

    const saved: any[] = await db.all(
      'SELECT * FROM knockout_ties WHERE bracket_id = ? ORDER BY round_key ASC, slot ASC',
      bracketId
    );
    res.json({ bracket_id: bracketId, ties: saved });
  } catch (error: any) {
    console.error('Error uploading knockout bracket:', error);
    res.status(500).json({ error: error.message || 'Failed to process knockout bracket' });
  }
});

app.delete('/api/seasons/:id/knockouts/:bracketId', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const bracketId = Number(req.params.bracketId);
    const row = await db.get('SELECT id FROM knockout_brackets WHERE id = ? AND season_id = ?', bracketId, seasonId) as any;
    if (!row) return res.status(404).json({ error: 'Bracket not found for this season' });
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM knockout_ties WHERE bracket_id = ?', bracketId);
      await tx.run('DELETE FROM knockout_brackets WHERE id = ?', bracketId);
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error deleting knockout bracket:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Per-season league qualification rules ──────────────────────────────────
// Tells the UI which competition each league position qualifies for in a given
// season (e.g. pos 2 → CL Qualifiers, pos 3-4 → EL / ECL, etc.). Defaults are
// applied client-side when no row exists for a given (season_id, position).
app.get('/api/seasons/:id/league-qualifications', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const rows = await db.all(
      'SELECT position, competition FROM season_league_qualifications WHERE season_id = ? ORDER BY position ASC',
      seasonId
    );
    res.json({ rules: rows });
  } catch (error: any) {
    console.error('Error fetching qualification rules:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/seasons/:id/league-qualifications', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const rules = Array.isArray(req.body?.rules) ? req.body.rules : [];
    // Validate: each rule needs { position: number, competition: string }
    const clean = rules
      .map((r: any) => ({ position: Number(r.position), competition: String(r.competition || '').trim() }))
      .filter((r: any) => r.position > 0 && r.competition);
    await db.transaction(async (tx) => {
      // Replace the entire rule set for this season
      await tx.run('DELETE FROM season_league_qualifications WHERE season_id = ?', seasonId);
      for (const r of clean) {
        await tx.run(
          'INSERT INTO season_league_qualifications (season_id, position, competition) VALUES (?, ?, ?)',
          seasonId, r.position, r.competition
        );
      }
    });
    res.json({ success: true, rules: clean });
  } catch (error: any) {
    console.error('Error saving qualification rules:', error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Per-team European qualifications (manual overrides / additions) ────────
// List every European competition that each team qualified for across every
// season we have data for. Returned grouped by team, so the frontend can show
// a team history modal with everything at once.
app.get('/api/team-qualifications', async (_req, res) => {
  try {
    const rows = await db.all(
      `SELECT tq.season_id, s.name AS season_name, tq.team_name, tq.competition
       FROM team_season_qualifications tq
       JOIN seasons s ON s.id = tq.season_id
       ORDER BY s.name ASC`
    );
    res.json({ rules: rows });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add a European qualification for a team in a specific season
app.post('/api/team-qualifications', async (req, res) => {
  try {
    const { season_id, team_name, competition } = req.body || {};
    if (!season_id || !team_name || !competition) {
      return res.status(400).json({ error: 'season_id, team_name and competition are required' });
    }
    await db.run(
      db.isPg
        ? 'INSERT INTO team_season_qualifications (season_id, team_name, competition) VALUES (?, ?, ?) ON CONFLICT DO NOTHING'
        : 'INSERT OR IGNORE INTO team_season_qualifications (season_id, team_name, competition) VALUES (?, ?, ?)',
      Number(season_id), String(team_name), String(competition)
    );
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error adding team qualification:', error);
    res.status(500).json({ error: error.message });
  }
});

// Remove a European qualification
app.delete('/api/team-qualifications', async (req, res) => {
  try {
    const season_id = Number(req.query.season_id);
    const team_name = String(req.query.team_name || '');
    const competition = String(req.query.competition || '');
    if (!season_id || !team_name || !competition) {
      return res.status(400).json({ error: 'season_id, team_name and competition are required' });
    }
    await db.run(
      'DELETE FROM team_season_qualifications WHERE season_id = ? AND team_name = ? AND competition = ?',
      season_id, team_name, competition
    );
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Cross-season history for a given team name. Returns one row per season
// that either has a league-table entry for that team OR a manual historical
// placement (e.g. "played in Liga Leumit this year"). Seasons with NEITHER
// are still included with `has_data: false` so the UI can offer an 'add'
// button.
app.get('/api/team-history', async (req, res) => {
  try {
    const teamName = String(req.query.team_name || '').trim();
    if (!teamName) return res.status(400).json({ error: 'team_name required' });
    const seasons: any[] = await db.all(
      'SELECT id, name, team_name AS user_team_name FROM seasons ORDER BY name ASC'
    );
    const result: any[] = [];
    for (const s of seasons) {
      // Find the latest MAIN league-table snapshot for this season — the
      // tenure listing reports domestic finishes, not European runs.
      const snap = await db.get(
        'SELECT id, matches_played_at_upload, uploaded_at FROM league_table_snapshots WHERE season_id = ? AND competition IS NULL ORDER BY matches_played_at_upload DESC, uploaded_at DESC LIMIT 1',
        s.id
      ) as any;
      let entry: any = null;
      if (snap) {
        entry = await db.get(
          'SELECT * FROM league_table_entries WHERE snapshot_id = ? AND LOWER(TRIM(team_name)) = LOWER(TRIM(?))',
          snap.id, teamName
        );
      }
      // Manual historical placement (division / lower league)
      const manual = await db.get(
        'SELECT * FROM team_historical_placements WHERE season_id = ? AND LOWER(TRIM(team_name)) = LOWER(TRIM(?))',
        s.id, teamName
      ) as any;
      // Manual qualifications for this team
      const manualQuals: any[] = await db.all(
        'SELECT competition FROM team_season_qualifications WHERE season_id = ? AND LOWER(TRIM(team_name)) = LOWER(TRIM(?))',
        s.id, teamName
      );
      // Rule (auto-qualification based on position)
      let rule: any = null;
      if (entry) {
        rule = await db.get(
          'SELECT competition FROM season_league_qualifications WHERE season_id = ? AND position = ?',
          s.id, entry.position
        );
      }
      const hasData = !!entry || !!manual;
      result.push({
        season_id: s.id,
        season_name: s.name,
        is_user_team: (s.user_team_name || '').trim().toLowerCase() === teamName.toLowerCase(),
        has_data: hasData,
        entry: entry ? {
          id: entry.id,
          position: entry.position,
          matches_played: entry.matches_played,
          wins: entry.wins,
          draws: entry.draws,
          losses: entry.losses,
          goals_for: entry.goals_for,
          goals_against: entry.goals_against,
          goal_difference: entry.goal_difference,
          points: entry.points,
          info_marker: entry.info_marker,
        } : null,
        placement: manual ? {
          id: manual.id,
          division: manual.division,
          position: manual.position,
          notes: manual.notes,
        } : null,
        auto_qualification: rule?.competition || null,
        manual_qualifications: manualQuals.map((q: any) => q.competition),
      });
    }
    res.json({ team_name: teamName, seasons: result });
  } catch (error: any) {
    console.error('Error fetching team history:', error);
    res.status(500).json({ error: error.message });
  }
});

// Manual historical placement (team played in a different division that season)
app.post('/api/team-historical-placements', async (req, res) => {
  try {
    const { season_id, team_name, division, position, notes } = req.body || {};
    if (!season_id || !team_name || !division) {
      return res.status(400).json({ error: 'season_id, team_name and division are required' });
    }
    // Upsert: delete existing row for (season, team), then insert
    await db.transaction(async (tx) => {
      await tx.run(
        'DELETE FROM team_historical_placements WHERE season_id = ? AND team_name = ?',
        Number(season_id), String(team_name)
      );
      await tx.run(
        'INSERT INTO team_historical_placements (season_id, team_name, division, position, notes) VALUES (?, ?, ?, ?, ?)',
        Number(season_id), String(team_name), String(division),
        position != null ? Number(position) : null,
        notes != null ? String(notes) : null
      );
    });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error saving historical placement:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/team-historical-placements', async (req, res) => {
  try {
    const season_id = Number(req.query.season_id);
    const team_name = String(req.query.team_name || '');
    if (!season_id || !team_name) {
      return res.status(400).json({ error: 'season_id and team_name are required' });
    }
    await db.run(
      'DELETE FROM team_historical_placements WHERE season_id = ? AND team_name = ?',
      season_id, team_name
    );
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Update a single league-table entry (e.g. fix a position that was
// mis-extracted by OCR, or manually override a team's finishing position).
app.put('/api/league-table-entries/:id', async (req, res) => {
  try {
    const entryId = Number(req.params.id);
    const { position, team_name, matches_played, wins, draws, losses, goals_for, goals_against, goal_difference, points, info_marker, points_deduction, deduction_reason } = req.body || {};
    const existing = await db.get('SELECT * FROM league_table_entries WHERE id = ?', entryId) as any;
    if (!existing) return res.status(404).json({ error: 'entry not found' });
    // Only overwrite fields that were passed in
    const v = (cur: any, next: any) => (next == null ? cur : next);
    const numV = (cur: any, next: any) => { const n = Number(v(cur, next)); return Number.isFinite(n) ? n : 0; };
    await db.run(
      `UPDATE league_table_entries
       SET position = ?, team_name = ?, matches_played = ?, wins = ?, draws = ?, losses = ?,
           goals_for = ?, goals_against = ?, goal_difference = ?, points = ?, info_marker = ?,
           points_deduction = ?, deduction_reason = ?
       WHERE id = ?`,
      Number(v(existing.position, position)) || existing.position,
      String(v(existing.team_name, team_name)),
      numV(existing.matches_played, matches_played),
      numV(existing.wins, wins),
      numV(existing.draws, draws),
      numV(existing.losses, losses),
      numV(existing.goals_for, goals_for),
      numV(existing.goals_against, goals_against),
      numV(existing.goal_difference, goal_difference),
      numV(existing.points, points),
      v(existing.info_marker, info_marker),
      numV(existing.points_deduction, points_deduction),
      v(existing.deduction_reason, deduction_reason),
      entryId
    );
    const updated = await db.get('SELECT * FROM league_table_entries WHERE id = ?', entryId);
    res.json({ entry: updated });
  } catch (error: any) {
    console.error('Error updating league table entry:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/seasons/:id/trophies', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
    const { competition, result, details } = req.body;
    if (!competition || !result) return res.status(400).json({ error: 'competition and result are required' });
    const existing = await db.get('SELECT id FROM season_trophies WHERE season_id = ? AND competition = ?', seasonId, competition) as any;
    if (existing) {
      await db.run('UPDATE season_trophies SET result = ?, details = ? WHERE id = ?', result, details || null, existing.id);
    } else {
      await db.run('INSERT INTO season_trophies (season_id, competition, result, details) VALUES (?, ?, ?, ?)', seasonId, competition, result, details || null);
    }
    try {
      const { checkTrophyWonAndPush, checkTrophyDoubleTrebleAndPush } = await import('./src/pushTriggers.js');
      await checkTrophyWonAndPush(db, seasonId, competition, result);
      if (isWinResult(result)) queueTrophyImport(competition);
      await checkTrophyDoubleTrebleAndPush(db, seasonId);
    } catch (err) {
      console.warn('[push] trophy trigger failed for season', seasonId, err);
    }
    try {
      const existingComp = await db.get('SELECT id FROM season_competitions WHERE season_id = ? AND competition = ?', seasonId, competition) as any;
      if (!existingComp) {
        await db.run('INSERT INTO season_competitions (season_id, competition) VALUES (?, ?)', seasonId, competition);
      }
    } catch (_) { /* season_competitions might not exist */ }
    const trophies = await db.all('SELECT * FROM season_trophies WHERE season_id = ?', seasonId);
    res.json(trophies);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/seasons/:id/trophies/:trophyId', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const trophyId = Number(req.params.trophyId);
    if (!Number.isFinite(seasonId) || !Number.isFinite(trophyId)) return res.status(400).json({ error: 'invalid id' });
    const trophy = await db.get('SELECT * FROM season_trophies WHERE id = ? AND season_id = ?', trophyId, seasonId) as any;
    if (!trophy) return res.status(404).json({ error: 'Trophy not found' });
    await db.run('DELETE FROM season_trophies WHERE id = ? AND season_id = ?', trophyId, seasonId);
    res.json({ success: true, deletedTrophy: trophy });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Update a trophy
app.put('/api/seasons/:id/trophies/:trophyId', async (req, res) => {
  try {
    const seasonId = Number(req.params.id);
    const trophyId = Number(req.params.trophyId);
    if (!Number.isFinite(seasonId) || !Number.isFinite(trophyId)) return res.status(400).json({ error: 'invalid id' });
    const { result, details } = req.body;
    if (!result) return res.status(400).json({ error: 'result is required' });
    const existing = await db.get('SELECT * FROM season_trophies WHERE id = ? AND season_id = ?', trophyId, seasonId) as any;
    if (!existing) return res.status(404).json({ error: 'Trophy not found' });
    await db.run('UPDATE season_trophies SET result = ?, details = ? WHERE id = ? AND season_id = ?',
      result, details || null, trophyId, seasonId);
    const trophy = await db.get('SELECT * FROM season_trophies WHERE id = ? AND season_id = ?', trophyId, seasonId);
    res.json(trophy);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Restore a deleted trophy (for undo)
app.post('/api/trophies/restore', async (req, res) => {
  try {
    const { trophy } = req.body;
    if (!trophy) return res.status(400).json({ error: 'trophy data is required' });
    await db.run(
      db.isPg
        ? 'INSERT INTO season_trophies (id, season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET season_id = EXCLUDED.season_id, competition = EXCLUDED.competition, result = EXCLUDED.result, details = EXCLUDED.details, season_label = EXCLUDED.season_label'
        : 'INSERT OR REPLACE INTO season_trophies (id, season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?, ?)',
      trophy.id, trophy.season_id || null, trophy.competition, trophy.result, trophy.details || null, trophy.season_label || null);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add trophy without requiring a season (standalone trophy)
app.post('/api/trophies', async (req, res) => {
  try {
    const { seasonId, seasonLabel, competition, result, details } = req.body;
    if (!competition || !result) return res.status(400).json({ error: 'competition and result are required' });
    if (!seasonId && !seasonLabel) return res.status(400).json({ error: 'Either seasonId or seasonLabel is required' });
    if (seasonId) {
      // Insert with season_id
      await db.run(
        'INSERT INTO season_trophies (season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?)',
        seasonId, competition, result, details || null, seasonLabel || null);
    } else {
      // Insert without season_id, just a label
      await db.run(
        'INSERT INTO season_trophies (season_id, competition, result, details, season_label) VALUES (NULL, ?, ?, ?, ?)',
        competition, result, details || null, seasonLabel);
    }
    try {
      const { checkTrophyWonAndPush, checkTrophyDoubleTrebleAndPush } = await import('./src/pushTriggers.js');
      await checkTrophyWonAndPush(db, seasonId ?? null, competition, result);
      if (isWinResult(result)) queueTrophyImport(competition);
      if (seasonId) await checkTrophyDoubleTrebleAndPush(db, seasonId);
    } catch (err) {
      console.warn('[push] trophy trigger failed for standalone trophy', err);
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Get season summary with comparison to previous season
/** The season before `season` for the same team that already has matches —
 *  "before" by the season's year token ("22/23" < "23/24"). Shared by the
 *  season summary and the season review. */
async function findPreviousPlayedSeason(season: any): Promise<any | null> {
  const allTeamSeasons = await db.all(
    'SELECT s.* FROM seasons s WHERE s.team_name = ? AND s.id != ?',
    season.team_name, season.id) as any[];
  allTeamSeasons.sort(compareSeasonsDesc);
  const curYear = parseInt((seasonYearToken(season.name || '').match(/^\d+/) || ['0'])[0], 10);
  for (const s of allTeamSeasons) {
    const sYear = parseInt((seasonYearToken(s.name || '').match(/^\d+/) || ['0'])[0], 10);
    if (sYear >= curYear) continue;
    // Must have at least one match
    const matchCount = await db.get('SELECT COUNT(*) as c FROM matches WHERE season_id = ?', s.id) as any;
    if (Number(matchCount?.c) > 0) return s;
  }
  return null;
}

/**
 * End-of-season review — upsets, run-of-play results, comebacks and late
 * drama, match of the season, the points arc, streaks, awards and "did you
 * know" facts. All the rules live in src/seasonReview.ts; this route only
 * loads the season's rows.
 */
/** Match rows → the review's match shape, oldest first (by date where there
 *  is one, then insertion order). */
function toReviewMatches(rows: any[]): RvMatch[] {
  const num = (v: any) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  return [...rows]
    .sort((a, b) => {
      const da = a.match_date ? String(a.match_date) : '';
      const dbb = b.match_date ? String(b.match_date) : '';
      if (da && dbb && da !== dbb) return da < dbb ? -1 : 1;
      return Number(a.id) - Number(b.id);
    })
    .map((m) => ({
      id: Number(m.id),
      opponent: String(m.opponent ?? ''),
      competition: m.competition ?? null,
      goals_for: Number(m.goals_for) || 0,
      goals_against: Number(m.goals_against) || 0,
      match_date: m.match_date ?? null,
      venue: m.venue ?? null,
      xg: num(m.xg),
      possession: num(m.possession),
      penalties_won: num(m.penalties_won),
      penalties_scored: num(m.penalties_scored),
      pass_accuracy: num(m.pass_accuracy),
      total_shots: num(m.total_shots),
      shots_on_target: num(m.shots_on_target),
      corners: num(m.corners),
      clear_cut_chances: num(m.clear_cut_chances),
    }));
}

app.get('/api/seasons/:id/review', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isInteger(seasonId) || seasonId <= 0) return res.status(400).json({ error: 'invalid seasonId' });
  try {
    const season = await db.get(
      `SELECT se.*, t.team_name AS tenure_team FROM seasons se
       LEFT JOIN tenures t ON t.id = se.tenure_id WHERE se.id = ?`, seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    const matchRows = await db.all(
      `SELECT id, opponent, competition, goals_for, goals_against, match_date, venue,
              xg, possession, penalties_won, penalties_scored, pass_accuracy, total_shots,
              shots_on_target, corners, clear_cut_chances, created_at
       FROM matches WHERE season_id = ?`, seasonId) as any[];
    const matches = toReviewMatches(matchRows);

    const goals = (await db.all(
      `SELECT mg.match_id, mg.player_id, p.name AS player_name, mg.minute,
              mg.is_penalty, mg.is_own_goal, ap.name AS assist_name
       FROM match_goals mg
       JOIN matches m ON m.id = mg.match_id
       LEFT JOIN players p ON p.id = mg.player_id
       LEFT JOIN players ap ON ap.id = mg.assist_player_id
       WHERE m.season_id = ?`, seasonId) as any[]).map((g): RvGoal => ({
      match_id: Number(g.match_id),
      player_id: g.player_id != null ? Number(g.player_id) : null,
      player_name: g.player_name ?? null,
      minute: g.minute != null && Number.isFinite(Number(g.minute)) ? Number(g.minute) : null,
      is_penalty: Number(g.is_penalty) > 0 ? 1 : 0,
      is_own_goal: Number(g.is_own_goal) > 0 ? 1 : 0,
      assist_name: g.assist_name ?? null,
    }));

    let oppGoals: RvOppGoal[] = [];
    try {
      oppGoals = (await db.all(
        `SELECT og.match_id, og.minute FROM match_opposition_goals og
         JOIN matches m ON m.id = og.match_id WHERE m.season_id = ?`, seasonId) as any[])
        .map((g) => ({
          match_id: Number(g.match_id),
          minute: g.minute != null && Number.isFinite(Number(g.minute)) ? Number(g.minute) : null,
        }));
    } catch { /* older DB without the table — no timelines */ }

    const loadApps = async (sid: number): Promise<RvApp[]> =>
      (await db.all(
        `SELECT mps.match_id, mps.player_id, p.name AS player_name, mps.goals, mps.assists, mps.rating, mps.position
         FROM match_player_stats mps
         JOIN matches m ON m.id = mps.match_id
         JOIN players p ON p.id = mps.player_id
         WHERE m.season_id = ?`, sid) as any[]).map((a) => ({
        match_id: Number(a.match_id),
        player_id: Number(a.player_id),
        player_name: String(a.player_name),
        goals: Number(a.goals) || 0,
        assists: Number(a.assists) || 0,
        rating: a.rating != null ? Number(a.rating) : null,
        position: a.position ?? null,
      }));
    const apps = await loadApps(seasonId);
    const prevSeason = await findPreviousPlayedSeason(season);
    const prevApps = prevSeason ? await loadApps(Number(prevSeason.id)) : [];
    const prevMatches = prevSeason
      ? toReviewMatches(await db.all(
          `SELECT id, opponent, competition, goals_for, goals_against, match_date, venue,
                  xg, possession, penalties_won, penalties_scored, pass_accuracy, total_shots,
                  shots_on_target, corners, clear_cut_chances
           FROM matches WHERE season_id = ?`, prevSeason.id) as any[])
      : [];

    // Every season of this save, and which of them came BEFORE this one
    // (by the year in the name; creation time when a name has no year).
    const tenure = season.tenure_id != null
      ? await db.get('SELECT save_id FROM tenures WHERE id = ?', season.tenure_id) as any
      : null;
    const saveSeasonRows = tenure
      ? await db.all(
          `SELECT se.id, se.name, se.created_at FROM seasons se
           JOIN tenures t ON t.id = se.tenure_id WHERE t.save_id = ?`, tenure.save_id) as any[]
      : [];
    const yearOf = (name: string) => parseInt((seasonYearToken(name || '').match(/^\d+/) || ['0'])[0], 10);
    const curYear = yearOf(season.name);
    const isEarlier = (x: any) => {
      const y = yearOf(x.name);
      if (y > 0 && curYear > 0 && y !== curYear) return y < curYear;
      return String(x.created_at ?? '') < String(season.created_at ?? '') && Number(x.id) !== seasonId;
    };
    const earlierIds = saveSeasonRows.filter((x) => Number(x.id) !== seasonId && isEarlier(x)).map((x) => Number(x.id));
    let prior: RvPrior[] = [];
    if (earlierIds.length) {
      const ph = earlierIds.map(() => '?').join(',');
      prior = (await db.all(
        `SELECT mps.player_id,
                CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) AS apps,
                CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) AS goals,
                CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) AS assists
         FROM match_player_stats mps JOIN matches m ON m.id = mps.match_id
         WHERE m.season_id IN (${ph}) GROUP BY mps.player_id`, ...earlierIds) as any[])
        .map((x) => ({ player_id: Number(x.player_id), apps: Number(x.apps) || 0, goals: Number(x.goals) || 0, assists: Number(x.assists) || 0 }));
    }
    let saveSeasons: RvSaveSeason[] = [];
    if (saveSeasonRows.length) {
      const ids = saveSeasonRows.map((x) => Number(x.id));
      const ph = ids.map(() => '?').join(',');
      const res = await db.all(
        `SELECT season_id, goals_for, goals_against FROM matches WHERE season_id IN (${ph})`, ...ids) as any[];
      saveSeasons = saveSeasonRows.map((x) => ({
        id: Number(x.id),
        name: String(x.name),
        results: res.filter((m) => Number(m.season_id) === Number(x.id))
          .map((m) => ({ gf: Number(m.goals_for) || 0, ga: Number(m.goals_against) || 0 })),
      }));
    }

    // This season's squad — the Best XI is picked client-side from it with
    // the same engine as the Squad tab.
    const squad = (await db.all(
      `SELECT p.id, p.name, p.position, p.secondary_positions, p.shirt_number, p.is_youth, p.nation,
              CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) AS apps,
              CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) AS goals,
              CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) AS assists,
              AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) AS rating
       FROM match_player_stats mps
       JOIN matches m ON m.id = mps.match_id
       JOIN players p ON p.id = mps.player_id
       WHERE m.season_id = ?
       GROUP BY p.id, p.name, p.position, p.secondary_positions, p.shirt_number, p.is_youth, p.nation`, seasonId) as any[])
      .map((x) => ({
        id: Number(x.id),
        name: String(x.name),
        position: x.position ?? null,
        secondary_positions: x.secondary_positions ?? null,
        shirt_number: x.shirt_number != null ? Number(x.shirt_number) : null,
        is_youth: Number(x.is_youth) > 0 ? 1 : 0,
        nation: x.nation ?? null,
        apps: Number(x.apps) || 0,
        goals: Number(x.goals) || 0,
        assists: Number(x.assists) || 0,
        rating: x.rating != null ? Number(Number(x.rating).toFixed(2)) : null,
      }));

    // The season's final league table = its latest MAIN league snapshot
    // (not a UEFA table that happens to also live under this season).
    let table: RvTableRow[] | null = null;
    let tableLabel: string | null = null;
    const snap = await db.get(
      `SELECT id, label, matches_played_at_upload FROM league_table_snapshots
       WHERE season_id = ? AND competition IS NULL ORDER BY matches_played_at_upload DESC, id DESC LIMIT 1`, seasonId) as any;
    if (snap) {
      table = (await db.all(
        'SELECT team_name, position FROM league_table_entries WHERE snapshot_id = ?', snap.id) as any[])
        .map((r) => ({ team_name: String(r.team_name), position: Number(r.position) }));
      tableLabel = snap.label ?? null;
    }

    const review = buildSeasonReview({
      matches,
      goals,
      oppGoals,
      apps,
      prevApps,
      table,
      teamName: season.team_name ?? season.tenure_team ?? null,
      leagueName: season.league_name ?? null,
      leagueCompetitions: [...LEAGUE_COMPETITIONS_LIST],
      prevMatches,
      prior,
      youthIds: squad.filter((x) => x.is_youth === 1).map((x) => x.id),
      saveSeasons,
      earlierSeasons: saveSeasons.filter((x) => earlierIds.includes(x.id) && x.results.length > 0).length,
      seasonId,
    });
    res.json({
      season: { id: seasonId, name: season.name, teamName: season.team_name ?? season.tenure_team ?? null, leagueName: season.league_name ?? null },
      previousSeason: prevSeason ? { id: Number(prevSeason.id), name: prevSeason.name } : null,
      tableLabel,
      squad,
      ...review,
    });
  } catch (err: any) {
    console.error('Error building season review:', err);
    res.status(500).json({ error: err.message || 'Failed to build season review' });
  }
});

app.get('/api/seasons/:id/summary', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });

  try {
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    const prevSeason = await findPreviousPlayedSeason(season);

    const getSeasonData = async (sid: number) => {
      const matches = await db.all('SELECT * FROM matches WHERE season_id = ?', sid) as any[];
      const mps = await db.all(
        `SELECT mps.*, p.name FROM match_player_stats mps
         JOIN players p ON mps.player_id = p.id
         JOIN matches m ON mps.match_id = m.id
         WHERE m.season_id = ?`,
        sid) as any[];

      const totalMatches = matches.length;
      const wins = matches.filter((m: any) => m.goals_for > m.goals_against).length;
      const draws = matches.filter((m: any) => m.goals_for === m.goals_against).length;
      const losses = matches.filter((m: any) => m.goals_for < m.goals_against).length;
      const goalsFor = matches.reduce((acc: number, m: any) => acc + m.goals_for, 0);
      const goalsAgainst = matches.reduce((acc: number, m: any) => acc + m.goals_against, 0);
      const cleanSheets = matches.filter((m: any) => m.goals_against === 0).length;
      const possMatches = matches.filter((m: any) => m.possession > 0);
      const avgPossession = possMatches.length > 0 ? possMatches.reduce((acc: number, m: any) => acc + m.possession, 0) / possMatches.length : 0;
      const xgMatches = matches.filter((m: any) => m.xg > 0);
      const avgXg = xgMatches.length > 0 ? xgMatches.reduce((acc: number, m: any) => acc + m.xg, 0) / xgMatches.length : 0;
      const winRate = totalMatches > 0 ? (wins / totalMatches) * 100 : 0;

      // Player aggregations
      const playerMap: Record<string, { goals: number; assists: number; totalRating: number; ratedMatches: number; matches: number; name: string }> = {};
      mps.forEach((s: any) => {
        if (!playerMap[s.name]) playerMap[s.name] = { goals: 0, assists: 0, totalRating: 0, ratedMatches: 0, matches: 0, name: s.name };
        playerMap[s.name].goals += s.goals;
        playerMap[s.name].assists += s.assists;
        playerMap[s.name].matches += 1;
        if (s.rating > 0) {
          playerMap[s.name].totalRating += s.rating;
          playerMap[s.name].ratedMatches += 1;
        }
      });

      const players = Object.values(playerMap);
      const topScorer = players.length > 0 ? players.reduce((best, p) => p.goals > best.goals ? p : best, players[0]) : null;
      const topAssister = players.length > 0 ? players.reduce((best, p) => p.assists > best.assists ? p : best, players[0]) : null;
      const ratedPlayers = players.filter(p => p.ratedMatches >= 3);
      const topRated = ratedPlayers.length > 0
        ? ratedPlayers.reduce((best, p) => {
            const avgR = p.totalRating / p.ratedMatches;
            const bestR = best.totalRating / best.ratedMatches;
            return avgR > bestR ? p : best;
          }, ratedPlayers[0])
        : null;

      return {
        totalMatches, wins, draws, losses, goalsFor, goalsAgainst, cleanSheets,
        avgPossession, avgXg, winRate,
        topScorer: topScorer && topScorer.goals > 0 ? { name: topScorer.name, goals: topScorer.goals } : null,
        topAssister: topAssister && topAssister.assists > 0 ? { name: topAssister.name, assists: topAssister.assists } : null,
        topRated: topRated ? { name: topRated.name, avgRating: Number((topRated.totalRating / topRated.ratedMatches).toFixed(2)) } : null,
      };
    };

    const current = await getSeasonData(Number(seasonId));
    const previous = prevSeason ? await getSeasonData(prevSeason.id) : null;

    const trophies = await db.all('SELECT * FROM season_trophies WHERE season_id = ?', seasonId);
    const competitions = await db.all('SELECT * FROM season_competitions WHERE season_id = ?', seasonId);

    // Per-competition leaders
    const allMatches = await db.all('SELECT id, competition FROM matches WHERE season_id = ?', Number(seasonId)) as any[];
    const competitionSet = [...new Set(allMatches.map(m => m.competition))];
    const competitionLeaders: Record<string, any> = {};

    for (const comp of competitionSet) {
      const compMatchIds = allMatches.filter(m => m.competition === comp).map(m => m.id);
      if (compMatchIds.length === 0) continue;

      const placeholders = compMatchIds.map(() => '?').join(',');
      const compMps = await db.all(
        `SELECT mps.*, p.name FROM match_player_stats mps
         JOIN players p ON mps.player_id = p.id
         WHERE mps.match_id IN (${placeholders})`,
        ...compMatchIds) as any[];

      const pMap: Record<string, { goals: number; assists: number; totalRating: number; ratedMatches: number; matches: number; name: string }> = {};
      compMps.forEach((s: any) => {
        if (!pMap[s.name]) pMap[s.name] = { goals: 0, assists: 0, totalRating: 0, ratedMatches: 0, matches: 0, name: s.name };
        pMap[s.name].goals += s.goals;
        pMap[s.name].assists += s.assists;
        pMap[s.name].matches += 1;
        if (s.rating > 0) {
          pMap[s.name].totalRating += s.rating;
          pMap[s.name].ratedMatches += 1;
        }
      });

      const pArr = Object.values(pMap);
      const topS = pArr.length > 0 ? pArr.reduce((best, p) => p.goals > best.goals ? p : best, pArr[0]) : null;
      const topA = pArr.length > 0 ? pArr.reduce((best, p) => p.assists > best.assists ? p : best, pArr[0]) : null;
      const minRatedMatches = compMatchIds.length <= 3 ? 1 : Math.min(3, Math.ceil(compMatchIds.length * 0.3));
      const ratedArr = pArr.filter(p => p.ratedMatches >= minRatedMatches);
      const topR = ratedArr.length > 0
        ? ratedArr.reduce((best, p) => {
            const avgR = p.totalRating / p.ratedMatches;
            const bestR = best.totalRating / best.ratedMatches;
            return avgR > bestR ? p : best;
          }, ratedArr[0])
        : null;

      competitionLeaders[comp] = {
        matches: compMatchIds.length,
        topScorer: topS && topS.goals > 0 ? { name: topS.name, goals: topS.goals } : null,
        topAssister: topA && topA.assists > 0 ? { name: topA.name, assists: topA.assists } : null,
        topRated: topR ? { name: topR.name, avgRating: Number((topR.totalRating / topR.ratedMatches).toFixed(2)) } : null,
      };
    }

    res.json({
      season,
      current,
      previous: previous ? { season: prevSeason, data: previous } : null,
      trophies,
      competitions,
      competitionLeaders,
    });
  } catch (error: any) {
    console.error('Error getting season summary:', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Push notifications ────────────────────────────────────────────────────
// The Android APK registers its FCM device token here on launch; the
// Settings sheet reads / writes per-category on-off preferences. The push
// service module handles dedupe + fan-out.
app.post('/api/push/register', async (req, res) => {
  // Accept either `device_token` (what the mobile client sends, matching
  // the DB column) or the shorter `token` alias.
  const token = String(req.body?.device_token || req.body?.token || '').trim();
  const platform = String(req.body?.platform || 'android').trim().toLowerCase();
  const saveId = req.body?.saveId != null ? Number(req.body.saveId) : null;
  if (!token) return res.status(400).json({ error: 'token required' });
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO push_devices (device_token, platform, save_id, last_seen_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (device_token) DO UPDATE SET
           platform = EXCLUDED.platform,
           save_id = EXCLUDED.save_id,
           enabled = 1,
           last_seen_at = CURRENT_TIMESTAMP`,
        token, platform, saveId,
      );
    } else {
      await db.run(
        `INSERT INTO push_devices (device_token, platform, save_id, last_seen_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(device_token) DO UPDATE SET
           platform = excluded.platform,
           save_id = excluded.save_id,
           enabled = 1,
           last_seen_at = CURRENT_TIMESTAMP`,
        token, platform, saveId,
      );
    }
    res.json({ ok: true });
  } catch (e: any) {
    console.error('push register:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/push/unregister', async (req, res) => {
  const token = String(req.body?.device_token || req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token required' });
  try {
    await db.run('DELETE FROM push_devices WHERE device_token = ?', token);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('push unregister:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/push/preferences', async (_req, res) => {
  try {
    const { PUSH_CATEGORIES } = await import('./src/push.js');
    const overrides = (await db.all(
      'SELECT category, enabled FROM push_preferences',
    )) as { category: string; enabled: number }[];
    const overrideMap = new Map(overrides.map((o) => [o.category, !!o.enabled]));
    const items = PUSH_CATEGORIES.map((c) => ({
      key: c.key,
      label: c.label,
      description: c.description,
      enabled: overrideMap.has(c.key) ? overrideMap.get(c.key)! : c.defaultEnabled,
    }));
    // Also report whether the server has an FCM key configured — the UI
    // uses this to show a "connect Firebase" hint until it's set.
    res.json({
      categories: items,
      fcmConfigured: !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    });
  } catch (e: any) {
    console.error('push preferences get:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/push/preferences/:category', async (req, res) => {
  const category = String(req.params.category || '').trim();
  const enabled = !!req.body?.enabled;
  if (!category) return res.status(400).json({ error: 'category required' });
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO push_preferences (category, enabled, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (category) DO UPDATE SET
           enabled = EXCLUDED.enabled,
           updated_at = CURRENT_TIMESTAMP`,
        category, enabled ? 1 : 0,
      );
    } else {
      await db.run(
        `INSERT INTO push_preferences (category, enabled, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(category) DO UPDATE SET
           enabled = excluded.enabled,
           updated_at = CURRENT_TIMESTAMP`,
        category, enabled ? 1 : 0,
      );
    }
    res.json({ category, enabled });
  } catch (e: any) {
    console.error('push preferences put:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Save rivals — clubs / managers you want a derby heads-up for ────────
// Rows are save-scoped; either club_name or manager_name (or both) must
// be present. The rival_milestone trigger reads these on every match
// upload (derby detection) and on every league table snapshot (position
// crossings) — see checkRivalDerbyAndPush in src/pushTriggers.ts.
app.get('/api/saves/:saveId/rivals', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  try {
    // Rivalries belong to the club. Every save managing the same club sees
    // the same enemies, so starting a second spell at Maccabi Haifa does not
    // mean marking Hapoel Haifa all over again. A save whose club has no
    // rivals still sees its own legacy rows (team_name NULL, pre-migration).
    const allRows = (await db.all(
      `SELECT r.id, r.save_id, r.club_name, r.manager_name, r.created_at, r.team_name
       FROM save_rivals r
       WHERE r.save_id = ?
          OR (
            r.team_name IS NOT NULL
            AND r.team_name = (
              SELECT t.team_name FROM saves s
              JOIN tenures t ON t.id = s.current_tenure_id
              WHERE s.id = ?
            )
          )
       ORDER BY r.id ASC`,
      saveId, saveId,
    )) as Array<{
      id: number; save_id: number; club_name: string | null;
      manager_name: string | null; created_at: string | null; team_name: string | null;
    }>;

    // Two saves at the same club can each hold a row for the same enemy.
    // Keep the earliest so the id stays stable for delete, and so the list
    // does not grow a duplicate every time a new save is started.
    const seen = new Set<string>();
    const rows = allRows.filter((r) => {
      const key = `${(r.club_name ?? '').toLowerCase()}|${(r.manager_name ?? '').toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Enrichment — for every club-shaped rival, aggregate the H2H record
    // across all matches in this save's tenures. The Rivals card on the
    // Home tab renders every field, and skips the ones we can't detect
    // (unplayed rival → no h2h; only home meetings → no home_stadium).
    type H2H = { wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; totalMatches: number };
    const emptyH2H = (): H2H => ({ wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, totalMatches: 0 });
    const enriched = await Promise.all(rows.map(async (r) => {
      if (!r.club_name) return { ...r, h2h: null, home_stadium: null, record_at_stadium: null, top_formation: null, top_manager: null, alternate_stadiums: [] };
      // Alt stadiums are keyed on club name alone — fetch them even
      // when we haven't played the rival yet so the panel isn't empty.
      const altStadiumsEarly = (await db.all(
        `SELECT id, stadium_name, note FROM team_alternate_stadiums
         WHERE team_name = ? ORDER BY id ASC`,
        r.club_name,
      )) as Array<{ id: number; stadium_name: string; note: string | null }>;
      const matches = (await db.all(
        `SELECT m.venue, m.goals_for, m.goals_against, m.stadium,
                m.opponent_formation, m.opponent_manager
         FROM matches m
         JOIN seasons s ON s.id = m.season_id
         JOIN tenures t ON t.id = s.tenure_id
         WHERE t.save_id = ? AND m.opponent = ?`,
        saveId, r.club_name,
      )) as Array<{
        venue: string | null;
        goals_for: number | null;
        goals_against: number | null;
        stadium: string | null;
        opponent_formation: string | null;
        opponent_manager: string | null;
      }>;
      if (matches.length === 0) {
        return { ...r, h2h: null, home_stadium: null, record_at_stadium: null, top_formation: null, top_manager: null, alternate_stadiums: altStadiumsEarly };
      }
      const h2h = emptyH2H();
      const awayStadiums = new Map<string, number>();
      const formations = new Map<string, number>();
      const managers = new Map<string, number>();
      const bump = (m: Map<string, number>, key: string | null) => {
        if (!key) return;
        const k = key.trim();
        if (!k) return;
        m.set(k, (m.get(k) ?? 0) + 1);
      };
      for (const m of matches) {
        const gf = Number(m.goals_for ?? 0);
        const ga = Number(m.goals_against ?? 0);
        h2h.totalMatches += 1;
        h2h.goalsFor += gf;
        h2h.goalsAgainst += ga;
        if (gf > ga) h2h.wins += 1;
        else if (gf < ga) h2h.losses += 1;
        else h2h.draws += 1;
        if (m.venue === 'away') bump(awayStadiums, m.stadium);
        bump(formations, m.opponent_formation);
        bump(managers, m.opponent_manager);
      }
      const pickTop = (m: Map<string, number>): string | null => {
        let best: string | null = null;
        let bestCount = 0;
        for (const [k, c] of m) {
          if (c > bestCount) { best = k; bestCount = c; }
        }
        return best;
      };
      // Explicit override wins over the auto-detected most-common one.
      const overrideRow = (await db.get(
        'SELECT stadium_name FROM team_home_stadiums WHERE team_name = ?',
        r.club_name,
      )) as { stadium_name: string } | undefined;
      const homeStadium = overrideRow?.stadium_name ?? pickTop(awayStadiums);
      const altStadiumRows = altStadiumsEarly;
      let recordAtStadium: H2H | null = null;
      if (homeStadium) {
        const rec = emptyH2H();
        for (const m of matches) {
          if (m.stadium !== homeStadium) continue;
          const gf = Number(m.goals_for ?? 0);
          const ga = Number(m.goals_against ?? 0);
          rec.totalMatches += 1;
          rec.goalsFor += gf;
          rec.goalsAgainst += ga;
          if (gf > ga) rec.wins += 1;
          else if (gf < ga) rec.losses += 1;
          else rec.draws += 1;
        }
        recordAtStadium = rec;
      }
      // Top opposition scorer against us — aggregated from
      // match_opposition_goals, which is only populated for matches
      // against clubs currently on the rivals list. Ties break on
      // "seen more recently" via MAX(match_id) so the more current
      // player wins if two share the same count.
      let topOppositionScorer: { name: string; goals: number } | null = null;
      try {
        const scorer = (await db.get(
          `SELECT g.scorer_name AS name, COUNT(*) AS goals
           FROM match_opposition_goals g
           JOIN matches m ON m.id = g.match_id
           JOIN seasons s ON s.id = m.season_id
           JOIN tenures t ON t.id = s.tenure_id
           WHERE t.save_id = ? AND m.opponent = ?
           GROUP BY g.scorer_name
           ORDER BY COUNT(*) DESC, MAX(g.match_id) DESC
           LIMIT 1`,
          saveId, r.club_name,
        )) as { name: string; goals: number | string } | undefined;
        if (scorer?.name) {
          topOppositionScorer = { name: scorer.name, goals: Number(scorer.goals) || 0 };
        }
      } catch { /* opposition table missing on old prod deployments — ignore */ }

      return {
        ...r,
        h2h,
        home_stadium: homeStadium,
        record_at_stadium: recordAtStadium,
        top_formation: pickTop(formations),
        top_manager: pickTop(managers),
        top_opposition_scorer: topOppositionScorer,
        alternate_stadiums: altStadiumRows,
      };
    }));

    res.json({ rivals: enriched });
  } catch (e: any) {
    console.error('rivals list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/saves/:saveId/rivals', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
  const clubRaw = typeof req.body?.club_name === 'string' ? req.body.club_name.trim() : '';
  const managerRaw = typeof req.body?.manager_name === 'string' ? req.body.manager_name.trim() : '';
  const club = clubRaw.length > 0 ? clubRaw : null;
  const manager = managerRaw.length > 0 ? managerRaw : null;
  if (!club && !manager) {
    return res.status(400).json({ error: 'club_name or manager_name is required' });
  }
  try {
    // Idempotent: an exact (save_id, club_name, manager_name) match
    // returns the existing row instead of stacking duplicates. Handy
    // when the UI double-submits after a slow network.
    //
    // COALESCE-to-empty-string avoids Postgres' "could not determine
    // data type of parameter" — a bare `?` bound to NULL has no type
    // context in `? IS NULL`, but inside COALESCE(?, '') the text
    // literal locks the parameter to text.
    // The club being managed right now — the rivalry is stamped with it so
    // it follows the club into the user's other saves.
    const teamRow = await db.get(
      `SELECT t.team_name FROM saves s
       JOIN tenures t ON t.id = s.current_tenure_id
       WHERE s.id = ?`,
      saveId,
    ) as { team_name: string | null } | undefined;
    const teamName = teamRow?.team_name ?? null;

    // Idempotent at CLUB level, not just save level: if another save at the
    // same club already marked this enemy, return that row instead of
    // stacking a second one the deduped read would only hide.
    const existing = await db.get(
      `SELECT id, save_id, club_name, manager_name, created_at
       FROM save_rivals
       WHERE COALESCE(club_name, '') = COALESCE(?, '')
         AND COALESCE(manager_name, '') = COALESCE(?, '')
         AND (save_id = ? OR (team_name IS NOT NULL AND team_name = COALESCE(?, '')))
       ORDER BY id ASC LIMIT 1`,
      club, manager, saveId, teamName,
    );
    if (existing) return res.json({ rival: existing });
    const result = await db.run(
      `INSERT INTO save_rivals (save_id, club_name, manager_name, team_name)
       VALUES (?, ?, ?, ?)`,
      saveId, club, manager, teamName,
    );
    const newId = (result as { lastID?: number }).lastID
      ?? (await db.get(
        `SELECT id FROM save_rivals
         WHERE save_id = ?
           AND COALESCE(club_name, '') = COALESCE(?, '')
           AND COALESCE(manager_name, '') = COALESCE(?, '')
         ORDER BY id DESC LIMIT 1`,
        saveId, club, manager,
      ) as { id: number } | undefined)?.id;
    const row = await db.get(
      `SELECT id, save_id, club_name, manager_name, created_at FROM save_rivals WHERE id = ?`,
      newId,
    );
    res.status(201).json({ rival: row });
  } catch (e: any) {
    console.error('rivals create:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/rivals/:id', async (req, res) => {
  const rivalId = Number(req.params.id);
  if (!Number.isFinite(rivalId)) return res.status(400).json({ error: 'invalid rivalId' });
  try {
    // Un-marking a rival has to clear it for every save at that club, or the
    // deduped read would just surface a sibling save's row and the enemy
    // would look undeletable. Scoped to the club: a save managing someone
    // else keeps its own rivalry with the same opponent.
    const row = await db.get(
      'SELECT club_name, manager_name, team_name FROM save_rivals WHERE id = ?',
      rivalId,
    ) as { club_name: string | null; manager_name: string | null; team_name: string | null } | undefined;

    if (row?.team_name) {
      await db.run(
        `DELETE FROM save_rivals
         WHERE team_name = ?
           AND COALESCE(club_name, '') = COALESCE(?, '')
           AND COALESCE(manager_name, '') = COALESCE(?, '')`,
        row.team_name, row.club_name, row.manager_name,
      );
    } else {
      await db.run('DELETE FROM save_rivals WHERE id = ?', rivalId);
    }
    res.json({ ok: true });
  } catch (e: any) {
    console.error('rivals delete:', e);
    res.status(500).json({ error: e.message });
  }
});

// Deep stats about a single rival — everything the dedicated RivalStatsSheet
// needs in one round-trip. Aggregations are read-only over matches +
// match_player_stats + match_goals + match_opposition_goals, joined back
// through seasons/tenures on the save so cross-save meetings never leak in.
app.get('/api/saves/:saveId/rivals/:rivalId/stats', async (req, res) => {
  const saveId = Number(req.params.saveId);
  const rivalId = Number(req.params.rivalId);
  if (!Number.isFinite(saveId) || !Number.isFinite(rivalId)) {
    return res.status(400).json({ error: 'invalid ids' });
  }
  try {
    // A rivalry belongs to the club, so the id the list handed us can sit on
    // a SIBLING save at the same club. Requiring save_id to match would 404
    // on every inherited rival — which is most of them, once a second save
    // at the same club exists. The stats below stay scoped to THIS save:
    // what the sheet shows is this save's head-to-head, not the career one.
    const rival = await db.get(
      `SELECT id, save_id, club_name, manager_name FROM save_rivals
       WHERE id = ?
         AND (
           save_id = ?
           OR (team_name IS NOT NULL AND team_name = (
             SELECT t.team_name FROM saves s
             JOIN tenures t ON t.id = s.current_tenure_id
             WHERE s.id = ?
           ))
         )`,
      rivalId, saveId, saveId,
    ) as { id: number; save_id: number; club_name: string | null; manager_name: string | null } | undefined;
    if (!rival) return res.status(404).json({ error: 'rival not found' });

    // Meeting rows — filter on club_name OR manager_name so both rival
    // shapes land the same aggregate. season_name comes along for the
    // by-season group. Ordered oldest → newest so streak scans read
    // naturally.
    const matches = (await db.all(
      `SELECT m.id, m.season_id, s.name AS season_name,
              m.competition, m.match_date, m.venue, m.stadium,
              m.goals_for, m.goals_against,
              m.opponent, m.opponent_manager
       FROM matches m
       JOIN seasons s ON s.id = m.season_id
       JOIN tenures t ON t.id = s.tenure_id
       WHERE t.save_id = ?
         AND ((? IS NOT NULL AND m.opponent = ?)
              OR (? IS NOT NULL AND m.opponent_manager = ?))
       ORDER BY COALESCE(m.match_date, '') ASC, m.id ASC`,
      saveId,
      rival.club_name, rival.club_name,
      rival.manager_name, rival.manager_name,
    )) as Array<{
      id: number; season_id: number; season_name: string;
      competition: string | null; match_date: string | null;
      venue: string | null; stadium: string | null;
      goals_for: number; goals_against: number;
      opponent: string | null; opponent_manager: string | null;
    }>;

    const resultOf = (gf: number, ga: number): 'W' | 'D' | 'L' => (gf > ga ? 'W' : gf < ga ? 'L' : 'D');

    const overall = { wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, totalMatches: matches.length };
    for (const m of matches) {
      const r = resultOf(Number(m.goals_for), Number(m.goals_against));
      if (r === 'W') overall.wins += 1;
      else if (r === 'L') overall.losses += 1;
      else overall.draws += 1;
      overall.goalsFor += Number(m.goals_for);
      overall.goalsAgainst += Number(m.goals_against);
    }

    // By season / competition / venue / manager — each is a keyed reduce.
    const bucket = <K extends string>(
      keyFn: (m: typeof matches[number]) => K | null,
    ): Array<{ key: K; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }> => {
      const map = new Map<K, { key: K; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>();
      for (const m of matches) {
        const k = keyFn(m);
        if (k == null) continue;
        const slot = map.get(k) ?? { key: k, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 };
        slot.played += 1;
        const r = resultOf(Number(m.goals_for), Number(m.goals_against));
        if (r === 'W') slot.wins += 1;
        else if (r === 'L') slot.losses += 1;
        else slot.draws += 1;
        slot.gf += Number(m.goals_for);
        slot.ga += Number(m.goals_against);
        map.set(k, slot);
      }
      return Array.from(map.values()).sort((a, b) => b.played - a.played);
    };

    const bySeason = bucket((m) => (m.season_name ? `${m.season_id}:${m.season_name}` : null))
      .map((s) => {
        const [idStr, ...rest] = s.key.split(':');
        return { season_id: Number(idStr), season_name: rest.join(':'), played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga };
      });
    const byCompetition = bucket((m) => (m.competition && m.competition.trim() ? m.competition : null))
      .map((s) => ({ competition: s.key, played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga }));
    const byVenue = bucket((m) => (m.venue ? m.venue : null))
      .map((s) => ({ venue: s.key, played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga }));
    const byManager = bucket((m) => (m.opponent_manager && m.opponent_manager.trim() ? m.opponent_manager : null))
      .map((s) => ({ manager_name: s.key, played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, gf: s.gf, ga: s.ga }));

    // Form (newest → oldest, up to 10).
    const form = [...matches]
      .reverse()
      .slice(0, 10)
      .map((m) => resultOf(Number(m.goals_for), Number(m.goals_against)));

    // Notable meetings — largest margins + first/last.
    const withMargin = matches.map((m) => ({ ...m, margin: Number(m.goals_for) - Number(m.goals_against), total: Number(m.goals_for) + Number(m.goals_against) }));
    const biggestWin = withMargin.filter((m) => m.margin > 0).sort((a, b) => b.margin - a.margin || (a.match_date ?? '').localeCompare(b.match_date ?? ''))[0] ?? null;
    const worstLoss = withMargin.filter((m) => m.margin < 0).sort((a, b) => a.margin - b.margin || (a.match_date ?? '').localeCompare(b.match_date ?? ''))[0] ?? null;
    const highestScoring = withMargin.length > 0
      ? [...withMargin].sort((a, b) => b.total - a.total || (a.match_date ?? '').localeCompare(b.match_date ?? ''))[0]
      : null;
    const first = matches[0] ?? null;
    const last = matches[matches.length - 1] ?? null;
    const pickNotable = (m: typeof matches[number] | null) => m && ({
      id: m.id, season_name: m.season_name, competition: m.competition,
      match_date: m.match_date, venue: m.venue,
      goals_for: m.goals_for, goals_against: m.goals_against,
    });
    const notable = {
      biggest_win: pickNotable(biggestWin),
      worst_loss: pickNotable(worstLoss),
      highest_scoring: pickNotable(highestScoring),
      first_meeting: pickNotable(first),
      last_meeting: pickNotable(last),
    };

    // Our top scorers vs this rival — aggregate goals from
    // match_player_stats over the meeting match ids.
    const matchIds = matches.map((m) => m.id);
    let ourScorers: Array<{ player_id: number; player_name: string; goals: number; assists: number; matches_played: number }> = [];
    let theirScorers: Array<{ scorer_name: string; goals: number }> = [];
    if (matchIds.length > 0) {
      const ph = matchIds.map(() => '?').join(',');
      const oursRows = (await db.all(
        `SELECT p.id AS player_id, p.name AS player_name,
                SUM(mps.goals) AS goals,
                SUM(mps.assists) AS assists,
                COUNT(*) AS matches_played
         FROM match_player_stats mps
         JOIN players p ON p.id = mps.player_id
         WHERE mps.match_id IN (${ph})
         GROUP BY p.id, p.name
         HAVING SUM(mps.goals) > 0 OR SUM(mps.assists) > 0
         ORDER BY SUM(mps.goals) DESC, SUM(mps.assists) DESC, p.name ASC
         LIMIT 10`,
        ...matchIds,
      )) as Array<{ player_id: number; player_name: string; goals: number | string; assists: number | string; matches_played: number | string }>;
      ourScorers = oursRows.map((r) => ({
        player_id: Number(r.player_id),
        player_name: r.player_name,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        matches_played: Number(r.matches_played) || 0,
      }));

      const theirsRows = (await db.all(
        `SELECT g.scorer_name, COUNT(*) AS goals
         FROM match_opposition_goals g
         WHERE g.match_id IN (${ph})
         GROUP BY g.scorer_name
         ORDER BY COUNT(*) DESC, MAX(g.match_id) DESC
         LIMIT 10`,
        ...matchIds,
      )) as Array<{ scorer_name: string; goals: number | string }>;
      theirScorers = theirsRows.map((r) => ({ scorer_name: r.scorer_name, goals: Number(r.goals) || 0 }));
    }

    // Streaks — scan chronologically. Current is the tail run of one
    // outcome; longest is the max over the whole history.
    let longestWin = 0, longestUnbeaten = 0, longestLose = 0, longestWinless = 0;
    let curWin = 0, curUnbeaten = 0, curLose = 0, curWinless = 0;
    let currentKind: 'W' | 'D' | 'L' | null = null;
    let currentLen = 0;
    for (const m of matches) {
      const r = resultOf(Number(m.goals_for), Number(m.goals_against));
      if (r === 'W') { curWin += 1; curLose = 0; curUnbeaten += 1; curWinless = 0; }
      else if (r === 'D') { curWin = 0; curLose = 0; curUnbeaten += 1; curWinless += 1; }
      else { curWin = 0; curLose += 1; curUnbeaten = 0; curWinless += 1; }
      if (curWin > longestWin) longestWin = curWin;
      if (curUnbeaten > longestUnbeaten) longestUnbeaten = curUnbeaten;
      if (curLose > longestLose) longestLose = curLose;
      if (curWinless > longestWinless) longestWinless = curWinless;
      if (currentKind === r) currentLen += 1;
      else { currentKind = r; currentLen = 1; }
    }

    // Per-season list of meetings (for the "By season" section's expand).
    const perSeasonMeetings = bySeason.map((s) => ({
      season_id: s.season_id,
      season_name: s.season_name,
      played: s.played,
      wins: s.wins,
      draws: s.draws,
      losses: s.losses,
      gf: s.gf,
      ga: s.ga,
      meetings: matches
        .filter((m) => m.season_id === s.season_id)
        .map((m) => ({
          id: m.id, competition: m.competition, match_date: m.match_date,
          venue: m.venue, stadium: m.stadium,
          goals_for: m.goals_for, goals_against: m.goals_against,
          opponent_manager: m.opponent_manager,
        })),
    }));

    res.json({
      rival,
      overall,
      form,
      notable,
      by_season: perSeasonMeetings,
      by_competition: byCompetition,
      by_venue: byVenue,
      by_manager: byManager,
      our_scorers: ourScorers,
      their_scorers: theirScorers,
      streaks: {
        current: matches.length > 0 ? { kind: currentKind, length: currentLen } : { kind: null, length: 0 },
        longest_win: longestWin,
        longest_unbeaten: longestUnbeaten,
        longest_losing: longestLose,
        longest_winless: longestWinless,
      },
    });
  } catch (e: any) {
    console.error('rival stats:', e);
    res.status(500).json({ error: e.message });
  }
});

// Fires a test push at every registered device — used from the Settings
// sheet or a manual curl to verify the FCM pipeline end-to-end before
// wiring real triggers. A random suffix on the event_key keeps the dedupe
// log from swallowing repeated tests.
//
// `?delay=<seconds>` schedules the send after the given delay (max 60s),
// so the caller has time to fully swipe the app out of the recents list
// before the message arrives. This diagnoses "notification arrives while
// app is running but Capacitor's MessagingService silently eats it"
// vs "notification never arrives".
app.post('/api/push/test', async (req, res) => {
  const rawDelay = Number(req.query.delay ?? req.body?.delay ?? 0);
  const delaySec = Math.max(0, Math.min(60, Number.isFinite(rawDelay) ? rawDelay : 0));

  const fire = async () => {
    try {
      const { sendPush } = await import('./src/push.js');
      const rand = Math.random().toString(36).slice(2, 10);
      // Pull the currently-active tenure's colour so the test notification
      // lights the Samsung edge in the club colour, same path a real
      // trigger would use.
      const tenureRow = (await db.get(
        `SELECT tenures.team_color, tenures.team_name FROM saves
         JOIN tenures ON tenures.id = saves.current_tenure_id
         WHERE saves.is_archived = 0
         ORDER BY saves.id DESC
         LIMIT 1`,
      )) as { team_color?: string; team_name?: string } | undefined;
      const teamColor = tenureRow?.team_color ?? undefined;
      console.log(`[push] test: tenure team=${tenureRow?.team_name ?? '(none)'} team_color=${JSON.stringify(teamColor)}`);
      const out = await sendPush(db, {
        eventKey: `test:${Date.now()}:${rand}`,
        category: 'match_analysis_ready',
        title: 'FM Stats Tracker — test',
        body: delaySec > 0
          ? `Delayed test push (${delaySec}s). If you see it, FCM is wired up.`
          : 'This is a test push. If you see it, FCM is wired up correctly.',
        teamColor,
      });
      console.log('[push] test result:', out);
      return { ...out, teamColor: teamColor ?? null, teamName: tenureRow?.team_name ?? null };
    } catch (e: any) {
      console.error('push test:', e);
      return { delivered: false, reason: e.message };
    }
  };

  try {
    if (delaySec > 0) {
      // Respond immediately so the caller can close the app.
      setTimeout(() => { void fire(); }, delaySec * 1000);
      res.json({ scheduled: true, delaySec });
      return;
    }
    res.json(await fire());
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Notification history — the in-app bell reads this to populate its two
// severity feeds. Rows land here from every sendPush() call, even when
// FCM is unconfigured or the user has no device registered, so the feed
// stays consistent whether the user is on mobile or the web.
app.get('/api/push/history', async (req, res) => {
  const limit = Math.max(1, Math.min(200, Number(req.query.limit ?? 100)));
  try {
    // Dismissed rows stay in the table so sendPush()'s event_key dedupe
    // keeps working — a repeated milestone trigger (e.g. "club record —
    // biggest win" on the SAME historical match) must stay silent even
    // after the user tapped Clear on the bell. The row is just hidden
    // from the UI feed and the unread count.
    const rows = await db.all(
      `SELECT id, event_key, category, title, body, data_json, team_color, severity, seen_at, resolved_at, sent_at
       FROM push_events
       WHERE dismissed_at IS NULL
       ORDER BY id DESC
       LIMIT ?`,
      limit,
    ) as Array<{
      id: number; event_key: string; category: string;
      title: string; body: string; data_json: string | null;
      team_color: string | null; severity: string | null;
      seen_at: string | null; resolved_at: string | null; sent_at: string;
    }>;
    const { isStickyCategory } = await import('./src/push.js');
    // Player-shaped triggers historically encoded only `playerId` in the
    // data payload; the client needs a `playerName` to open the profile
    // sheet. Enrich the response — never mutate the stored row — by
    // joining outstanding playerIds against the players table so old
    // pushes light up as deep-links too.
    const missingNamePlayerIds = new Set<number>();
    const parsedData = rows.map((r) => {
      const d = r.data_json ? safeJson(r.data_json) : null;
      if (d && typeof d === 'object') {
        const obj = d as Record<string, unknown>;
        const hasName = typeof obj.playerName === 'string' && obj.playerName.trim().length > 0;
        const pid = Number(obj.playerId);
        if (!hasName && Number.isFinite(pid) && pid > 0) missingNamePlayerIds.add(pid);
      }
      return d;
    });
    const playerNameById = new Map<number, string>();
    if (missingNamePlayerIds.size > 0) {
      const ids = Array.from(missingNamePlayerIds);
      const ph = ids.map(() => '?').join(',');
      const nameRows = (await db.all(
        `SELECT id, name FROM players WHERE id IN (${ph})`,
        ...ids,
      )) as Array<{ id: number; name: string }>;
      for (const nr of nameRows) playerNameById.set(Number(nr.id), nr.name);
    }
    const items = rows.map((r, idx) => {
      let data = parsedData[idx];
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const hasName = typeof obj.playerName === 'string' && obj.playerName.trim().length > 0;
        const pid = Number(obj.playerId);
        if (!hasName && Number.isFinite(pid) && pid > 0) {
          const nm = playerNameById.get(pid);
          if (nm) data = { ...obj, playerName: nm };
        }
      }
      return {
        id: r.id,
        eventKey: r.event_key,
        category: r.category,
        title: r.title,
        body: r.body,
        data,
        teamColor: r.team_color,
        severity: (r.severity as 'critical' | 'regular' | null) ?? 'regular',
        seenAt: r.seen_at,
        resolvedAt: r.resolved_at,
        sentAt: r.sent_at,
        sticky: isStickyCategory(r.category as never),
      };
    });
    // Unread pill: a normal row clears once `seen_at` is set; a sticky
    // row (missing_opponent_formation) stays counted until the underlying
    // data is fixed, regardless of whether the user has opened the bell.
    const unread = items.filter((i) => i.sticky ? !i.resolvedAt : !i.seenAt).length;
    res.json({ items, unread });
  } catch (e: any) {
    console.error('push history:', e);
    res.status(500).json({ error: e.message });
  }
});

// Mark every unread event as seen. The bell's unread pill clears the
// moment the user opens the history sheet — EXCEPT for sticky categories
// (missing_opponent_formation), which stay unread until resolved by
// fixing the underlying data.
app.post('/api/push/history/mark-seen', async (_req, res) => {
  try {
    await db.run(
      `UPDATE push_events
       SET seen_at = CURRENT_TIMESTAMP
       WHERE seen_at IS NULL
         AND category != 'missing_opponent_formation'`,
    );
    res.json({ ok: true });
  } catch (e: any) {
    console.error('push history mark-seen:', e);
    res.status(500).json({ error: e.message });
  }
});

// Clear the notification history — marks every non-sticky push_event
// dismissed. The row stays in the table so sendPush()'s unique event_key
// dedupe keeps working; a repeated trigger (e.g. "club record — biggest
// win" on the SAME historical match that fires on every subsequent
// upload) must stay silent after a Clear tap. Sticky rows
// (missing_opponent_formation) are untouched — their resolution comes
// from fixing the underlying data, not from the bell UI. Response
// reports how many rows were hidden so the client can reconcile its
// local list.
app.post('/api/push/history/clear', async (_req, res) => {
  try {
    const result = await db.run(
      `UPDATE push_events
       SET dismissed_at = CURRENT_TIMESTAMP
       WHERE dismissed_at IS NULL
         AND category != 'missing_opponent_formation'`,
    );
    const deleted = Number((result as any)?.changes ?? (result as any)?.rowCount ?? 0);
    res.json({ ok: true, deleted });
  } catch (e: any) {
    console.error('push history clear:', e);
    res.status(500).json({ error: e.message });
  }
});

function safeJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}

// ── Team colour overrides (per-team, global across saves) ──────────────────
// GET   /api/team-colors                    → list every override
// PUT   /api/team-colors/:teamName          → upsert (body: {primaryHex, secondaryHex?})
// DELETE /api/team-colors/:teamName         → remove an override
// The frontend keeps a copy in memory so clubBrandHex()/clubBrandColors()
// resolve overrides before falling back to the static registry.
app.get('/api/team-colors', async (_req, res) => {
  try {
    const rows = await db.all(
      'SELECT team_name, primary_hex, secondary_hex FROM team_color_overrides',
    );
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('team-colors list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/team-colors/:teamName', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const { primaryHex, secondaryHex } = req.body ?? {};
  const HEX = /^#[0-9A-Fa-f]{6}$/;
  if (typeof primaryHex !== 'string' || !HEX.test(primaryHex)) {
    return res.status(400).json({ error: 'primaryHex must be #RRGGBB' });
  }
  const secondary = secondaryHex == null || secondaryHex === '' ? null : String(secondaryHex);
  if (secondary != null && !HEX.test(secondary)) {
    return res.status(400).json({ error: 'secondaryHex must be #RRGGBB or empty' });
  }
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO team_color_overrides (team_name, primary_hex, secondary_hex, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (team_name) DO UPDATE SET
           primary_hex = EXCLUDED.primary_hex,
           secondary_hex = EXCLUDED.secondary_hex,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, primaryHex, secondary,
      );
    } else {
      await db.run(
        `INSERT INTO team_color_overrides (team_name, primary_hex, secondary_hex, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(team_name) DO UPDATE SET
           primary_hex = excluded.primary_hex,
           secondary_hex = excluded.secondary_hex,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, primaryHex, secondary,
      );
    }
    res.json({ team_name: teamName, primary_hex: primaryHex, secondary_hex: secondary });
  } catch (e: any) {
    console.error('team-colors upsert:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/team-colors/:teamName', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    await db.run('DELETE FROM team_color_overrides WHERE team_name = ?', teamName);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team-colors delete:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Team meta — home stadium override + rename ─────────────────────────
// GET  /api/teams/:teamName/meta       → { home_stadium, has_color_override }
// PUT  /api/teams/:teamName/home-stadium { stadium_name } → upsert override
// DEL  /api/teams/:teamName/home-stadium → clear override
// POST /api/teams/:teamName/rename     { new_name } → rename across matches,
//                                                    save_rivals, and every
//                                                    per-team meta table.
app.get('/api/teams/:teamName/meta', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    const stadium = (await db.get(
      'SELECT stadium_name FROM team_home_stadiums WHERE team_name = ?',
      teamName,
    )) as { stadium_name: string } | undefined;
    const colour = (await db.get(
      'SELECT primary_hex, secondary_hex FROM team_color_overrides WHERE team_name = ?',
      teamName,
    )) as { primary_hex: string; secondary_hex: string | null } | undefined;
    const shortRow = (await db.get(
      'SELECT short_name FROM team_short_names WHERE team_name = ?',
      teamName,
    )) as { short_name: string } | undefined;
    const logoRow = (await db.get(
      'SELECT logo_data_url FROM team_logos WHERE team_name = ?',
      teamName,
    )) as { logo_data_url: string } | undefined;
    res.json({
      team_name: teamName,
      home_stadium: stadium?.stadium_name ?? null,
      color_override: colour
        ? { primary_hex: colour.primary_hex, secondary_hex: colour.secondary_hex }
        : null,
      short_name: shortRow?.short_name ?? null,
      logo_data_url: logoRow?.logo_data_url ?? null,
    });
  } catch (e: any) {
    console.error('team meta:', e);
    res.status(500).json({ error: e.message });
  }
});

// Every team the DB has ever heard about — the union of match opponents,
// tenure team names, and every meta-override table. Sorted, deduped, plain
// text (one team per line) so it's trivial to grab from a phone browser and
// paste into an LLM prompt. Query param ?format=json returns a JSON array
// instead, for scripts.
app.get('/api/known-team-names', async (req, res) => {
  try {
    const rowsets = await Promise.all([
      db.all("SELECT DISTINCT opponent AS name FROM matches WHERE opponent IS NOT NULL AND TRIM(opponent) <> ''"),
      db.all("SELECT DISTINCT team_name AS name FROM tenures WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
      db.all('SELECT team_name AS name FROM team_short_names'),
      db.all('SELECT team_name AS name FROM team_display_names'),
      db.all('SELECT team_name AS name FROM team_logos'),
      db.all('SELECT team_name AS name FROM team_home_stadiums'),
      db.all("SELECT DISTINCT team_name AS name FROM league_table_entries WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
    ]);
    const seen = new Set<string>();
    for (const rows of rowsets) {
      for (const r of rows as Array<{ name: string }>) {
        const trimmed = (r.name ?? '').trim();
        if (trimmed) seen.add(trimmed);
      }
    }
    const teams = Array.from(seen).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ teams });
      return;
    }
    res.type('text/plain; charset=utf-8').send(teams.join('\n'));
  } catch (e: any) {
    console.error('known-team-names:', e);
    res.status(500).json({ error: e.message });
  }
});

// Every team the DB has ever seen (matches, tenures, league tables,
// overrides, home stadiums) that doesn't currently have a `team_logos`
// row. TSV by default so it drops straight into a chat message; JSON
// with ?format=json.
app.get('/api/crest-coverage-gap', async (req, res) => {
  try {
    const rowsets = await Promise.all([
      db.all("SELECT DISTINCT opponent AS name FROM matches WHERE opponent IS NOT NULL AND TRIM(opponent) <> ''"),
      db.all("SELECT DISTINCT team_name AS name FROM tenures WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
      db.all('SELECT team_name AS name FROM team_short_names'),
      db.all('SELECT team_name AS name FROM team_display_names'),
      db.all('SELECT team_name AS name FROM team_home_stadiums'),
      db.all("SELECT DISTINCT team_name AS name FROM league_table_entries WHERE team_name IS NOT NULL AND TRIM(team_name) <> ''"),
    ]);
    const seen = new Set<string>();
    for (const rows of rowsets) {
      for (const r of rows as Array<{ name: string }>) {
        const t = (r.name ?? '').trim();
        if (t) seen.add(t);
      }
    }
    const withLogo = new Set(
      ((await db.all('SELECT team_name FROM team_logos')) as Array<{ team_name: string }>).map(
        (r) => r.team_name,
      ),
    );
    const missing = Array.from(seen)
      .filter((name) => !withLogo.has(name))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ count: missing.length, teams: missing });
      return;
    }
    res.type('text/plain; charset=utf-8').send(missing.join('\n'));
  } catch (e: any) {
    console.error('crest-coverage-gap:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Team short-name & logo overrides ──────────────────────────────────
// These live in their own tiny tables so the boot-time bulk fetches
// (/api/team-short-names, /api/team-logos) stay cheap and cache-friendly.
// The frontend keeps in-memory maps mirroring both (see
// src/v2/lib/clubMetaOverrides.ts).
app.get('/api/team-short-names', async (_req, res) => {
  try {
    const rows = await db.all('SELECT team_name, short_name FROM team_short_names');
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('team-short-names list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/teams/:teamName/short-name', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const shortName = String(req.body?.short_name || '').trim();
  if (!shortName) return res.status(400).json({ error: 'short_name required' });
  if (shortName.length > 8) return res.status(400).json({ error: 'short_name must be 8 chars or fewer' });
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO team_short_names (team_name, short_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (team_name) DO UPDATE SET
           short_name = EXCLUDED.short_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, shortName,
      );
    } else {
      await db.run(
        `INSERT INTO team_short_names (team_name, short_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(team_name) DO UPDATE SET
           short_name = excluded.short_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, shortName,
      );
    }
    res.json({ team_name: teamName, short_name: shortName });
  } catch (e: any) {
    console.error('team short-name set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/teams/:teamName/short-name', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    await db.run('DELETE FROM team_short_names WHERE team_name = ?', teamName);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team short-name clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Serving stored images ─────────────────────────────────────────────
// Crests and headshots are stored as base-64 data URLs. Handing those back
// inside a JSON list means the browser re-downloads every image, for every
// team and player, on every app open — and can't cache any of it, because
// it's one JSON body rather than N images. These endpoints hand the bytes
// over as actual images instead, so the browser caches each one and only
// fetches the ones it is about to draw.
function sendStoredImage(res: any, dataUrl: string | undefined | null, versioned: boolean): void {
  if (!dataUrl) { res.status(404).json({ error: 'Not found' }); return; }
  const match = /^data:(image\/[a-z+]+);base64,(.*)$/i.exec(dataUrl);
  if (!match) { res.status(500).json({ error: 'Stored image is malformed' }); return; }
  const buf = Buffer.from(match[2], 'base64');
  res.setHeader('Content-Type', match[1]);
  res.setHeader('Content-Length', String(buf.length));
  // Callers append ?v=<updated_at>, so a replaced image is a new URL and the
  // old one can be cached hard. Without a version we only allow a short cache.
  res.setHeader('Cache-Control', versioned
    ? 'private, max-age=31536000, immutable'
    : 'private, max-age=60');
  res.end(buf);
}

// The crest for one team, as image bytes.
app.get('/api/teams/:teamName/logo', async (req, res) => {
  try {
    const teamName = decodeURIComponent(req.params.teamName);
    const row = await db.get('SELECT logo_data_url FROM team_logos WHERE team_name = ?', teamName) as any;
    sendStoredImage(res, row?.logo_data_url, req.query.v !== undefined);
  } catch (e: any) {
    console.error('team logo get:', e);
    res.status(500).json({ error: e.message });
  }
});

// The headshot for one player, as image bytes.
/* ──────────────────────────────────────────────────────────────────────────
   GET /api/players/photos/missing

   Who still needs a headshot. Only players who have actually appeared in a
   match — the players table is global and carries every name the OCR has
   ever read, so listing all of them would bury the ones that matter.

   Ordered by appearances, because that is the order you'd want to fill them
   in. ?saveId= narrows it to one save; without it, every player with any
   appearance anywhere.

   Opens as a page in a browser and returns JSON to fetch, the same way the
   duplicate-grounds report does. ?format=html / ?format=json forces either.
   ────────────────────────────────────────────────────────────────────── */
app.get('/api/players/photos/missing.js', (_req, res) => {
  res
    .type('application/javascript; charset=utf-8')
    // nosniff is set globally, so the content-type above has to be right.
    .setHeader('Cache-Control', 'no-store');
  res.send(MISSING_PHOTOS_PAGE_SCRIPT);
});

app.get('/api/players/photos/missing', async (req, res) => {
  try {
    const rawSaveId = req.query.saveId;
    const saveId = rawSaveId !== undefined && String(rawSaveId).trim() !== '' ? Number(rawSaveId) : null;
    if (saveId !== null && !Number.isFinite(saveId)) {
      return res.status(400).json({ error: 'saveId must be a number' });
    }

    // One pass over every player who has appeared anywhere, carrying which
    // saves they appeared in. The page filters on that client-side, so
    // switching save is instant and doesn't throw away the photos you just
    // added; JSON callers get the scoped list they asked for instead.
    const rows = await db.all(
      `SELECT p.id, p.name, p.position, p.shirt_number, p.is_youth, p.retired,
              t.save_id AS save_id,
              CAST(COUNT(DISTINCT mps.match_id) AS INTEGER) AS apps,
              CAST(COALESCE(SUM(mps.goals), 0) AS INTEGER) AS goals,
              CAST(COALESCE(SUM(mps.assists), 0) AS INTEGER) AS assists,
              MAX(m.match_date) AS last_match
         FROM players p
         JOIN match_player_stats mps ON mps.player_id = p.id
         JOIN matches m ON m.id = mps.match_id
         JOIN seasons se ON se.id = m.season_id
         JOIN tenures t ON t.id = se.tenure_id
        GROUP BY p.id, p.name, p.position, p.shirt_number, p.is_youth, p.retired, t.save_id`,
    ) as any[];

    const withPhoto = new Set(
      (await db.all('SELECT player_id FROM player_photos') as any[]).map((r: any) => Number(r.player_id)),
    );

    // Collapse the per-save rows into one row per player. A player is global
    // — one row in `players` shared by every save — so the totals are their
    // career across saves, and a photo added once covers all of them.
    type Row = {
      id: number; name: string; position: string | null; shirt_number: number | null;
      is_youth: boolean; retired: boolean; apps: number; goals: number; assists: number;
      last_match: string | null; saveIds: number[];
    };
    const byPlayer = new Map<number, Row>();
    for (const r of rows) {
      const id = Number(r.id);
      const existing = byPlayer.get(id);
      const sid = r.save_id != null ? Number(r.save_id) : null;
      if (existing) {
        existing.apps += Number(r.apps) || 0;
        existing.goals += Number(r.goals) || 0;
        existing.assists += Number(r.assists) || 0;
        if (r.last_match && (!existing.last_match || r.last_match > existing.last_match)) {
          existing.last_match = r.last_match;
        }
        if (sid != null && !existing.saveIds.includes(sid)) existing.saveIds.push(sid);
        continue;
      }
      byPlayer.set(id, {
        id,
        name: r.name,
        position: r.position ?? null,
        shirt_number: r.shirt_number ?? null,
        is_youth: !!Number(r.is_youth),
        retired: !!Number(r.retired),
        apps: Number(r.apps) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        last_match: r.last_match ?? null,
        saveIds: sid != null ? [sid] : [],
      });
    }
    const all = [...byPlayer.values()];
    for (const r of all) r.saveIds.sort((a, b) => a - b);

    // Per-save tallies, so the counters are right in every scope rather than
    // always showing the career total.
    const saveRows = await db.all('SELECT id, name, is_archived FROM saves ORDER BY is_archived, id') as any[];
    const saves = saveRows.map((s: any) => {
      const id = Number(s.id);
      const mine = all.filter((r) => r.saveIds.includes(id));
      const have = mine.filter((r) => withPhoto.has(r.id)).length;
      return {
        id,
        name: s.name as string,
        archived: !!Number(s.is_archived),
        total: mine.length,
        withPhoto: have,
        missingCount: mine.length - have,
      };
    }).filter((s) => s.total > 0);

    const scoped = saveId !== null ? all.filter((r) => r.saveIds.includes(saveId)) : all;
    const missing = (saveId !== null ? scoped : all)
      .filter((r) => !withPhoto.has(r.id))
      .sort((a, b) => b.apps - a.apps || a.name.localeCompare(b.name));

    const payload = {
      scope: saveId !== null ? 'save' : 'all',
      saveId,
      total: scoped.length,
      withPhoto: scoped.length - missing.length,
      missingCount: missing.length,
      saves,
      missing,
    };

    const forced = String(req.query.format || '').toLowerCase();
    const wantsHtml = forced === 'html' || (forced !== 'json' && req.accepts(['json', 'html']) === 'html');
    if (wantsHtml) {
      // The page always carries every player plus their saves and filters
      // in the browser, so a chip click is instant. ?saveId= only decides
      // which chip starts active.
      res.type('text/html; charset=utf-8').send(
        renderMissingPhotosPage({
          ...payload,
          scope: 'all',
          total: all.length,
          withPhoto: all.length - all.filter((r) => !withPhoto.has(r.id)).length,
          missingCount: all.filter((r) => !withPhoto.has(r.id)).length,
          missing: all
            .filter((r) => !withPhoto.has(r.id))
            .sort((a, b) => b.apps - a.apps || a.name.localeCompare(b.name)),
          activeSaveId: saveId,
        }),
      );
      return;
    }
    res.json(payload);
  } catch (error: any) {
    console.error('[players/photos/missing]', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/players/:id/photo', async (req, res) => {
  try {
    const playerId = Number(req.params.id);
    if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
    const row = await db.get('SELECT photo_data_url FROM player_photos WHERE player_id = ?', playerId) as any;
    sendStoredImage(res, row?.photo_data_url, req.query.v !== undefined);
  } catch (e: any) {
    console.error('player photo get:', e);
    res.status(500).json({ error: e.message });
  }
});

// Which teams have a crest, and when each last changed — not the images
// themselves. The client turns each row into an <img src> pointing at
// /api/teams/:teamName/logo?v=<updated_at>. This response is a few KB where
// it used to be several MB.
app.get('/api/team-logos', async (_req, res) => {
  try {
    const rows = await db.all('SELECT team_name, updated_at FROM team_logos');
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('team-logos list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/teams/:teamName/logo', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const dataUrl = String(req.body?.logo_data_url || '').trim();
  if (!dataUrl) return res.status(400).json({ error: 'logo_data_url required' });
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(dataUrl)) {
    return res.status(400).json({ error: 'logo_data_url must be a base64 data: image URL' });
  }
  // 300 KiB cap on the encoded string — a compressed PNG/WEBP crest fits
  // comfortably below this. Anything bigger belongs in a proper CDN.
  if (dataUrl.length > 300 * 1024) {
    return res.status(413).json({ error: 'logo must be 300 KB or smaller (data URL length)' });
  }
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO team_logos (team_name, logo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (team_name) DO UPDATE SET
           logo_data_url = EXCLUDED.logo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, dataUrl,
      );
    } else {
      await db.run(
        `INSERT INTO team_logos (team_name, logo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(team_name) DO UPDATE SET
           logo_data_url = excluded.logo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, dataUrl,
      );
    }
    res.json({ team_name: teamName });
  } catch (e: any) {
    console.error('team logo set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/teams/:teamName/logo', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    await db.run('DELETE FROM team_logos WHERE team_name = ?', teamName);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team logo clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Competition trophy images ──────────────────────────────────────────
// Same pattern as team_logos but keyed by competition name. Bundled
// defaults live in /public/trophies/<slug>.webp and take over when no
// row exists in competition_trophies — the client's TrophyIcon
// component walks the fallback chain (DB → bundled asset → 🏆 emoji),
// so we only pay Render bandwidth for competitions the user actually
// re-skinned. On first paint of a fresh install, the entire trophy
// set costs zero bytes of Render bandwidth.

// List every competition that HAS a stored override and when it last
// changed. The client uses updated_at as a cache-busting query param on
// /api/competitions/:comp/trophy, so a swapped image invalidates only
// its own URL. Response is a few KB even after every comp is overridden.
app.get('/api/competition-trophies', async (_req, res) => {
  try {
    const rows = await db.all('SELECT competition, updated_at, credit FROM competition_trophies');
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('competition-trophies list:', e);
    res.status(500).json({ error: e.message });
  }
});

// Serve one competition's trophy image bytes when a DB override exists.
// 404 otherwise — the client falls back to the bundled asset in
// /public/trophies/, and if that's also missing to the 🏆 emoji.
app.get('/api/competitions/:comp/trophy', async (req, res) => {
  try {
    const comp = decodeURIComponent(req.params.comp);
    const row = await db.get('SELECT trophy_data_url FROM competition_trophies WHERE competition = ?', comp) as any;
    sendStoredImage(res, row?.trophy_data_url, req.query.v !== undefined);
  } catch (e: any) {
    console.error('competition trophy get:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/competitions/:comp/trophy', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  const dataUrl = String(req.body?.trophy_data_url || '').trim();
  if (!dataUrl) return res.status(400).json({ error: 'trophy_data_url required' });
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(dataUrl)) {
    return res.status(400).json({ error: 'trophy_data_url must be a base64 data: image URL' });
  }
  // Same 300 KiB cap as team logos — a squared-off trophy PNG downsized
  // to ~180 px sits far below that.
  if (dataUrl.length > 300 * 1024) {
    return res.status(413).json({ error: 'trophy must be 300 KB or smaller (data URL length)' });
  }
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO competition_trophies (competition, trophy_data_url, credit, updated_at)
         VALUES (?, ?, NULL, CURRENT_TIMESTAMP)
         ON CONFLICT (competition) DO UPDATE SET
           trophy_data_url = EXCLUDED.trophy_data_url,
           credit = NULL,
           updated_at = CURRENT_TIMESTAMP`,
        comp, dataUrl,
      );
    } else {
      await db.run(
        `INSERT INTO competition_trophies (competition, trophy_data_url, credit, updated_at)
         VALUES (?, ?, NULL, CURRENT_TIMESTAMP)
         ON CONFLICT(competition) DO UPDATE SET
           trophy_data_url = excluded.trophy_data_url,
           credit = NULL,
           updated_at = CURRENT_TIMESTAMP`,
        comp, dataUrl,
      );
    }
    res.json({ competition: comp });
  } catch (e: any) {
    console.error('competition trophy set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/competitions/:comp/trophy', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  try {
    await db.run('DELETE FROM competition_trophies WHERE competition = ?', comp);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('competition trophy clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// Trophy pictures from Wikipedia for competitions the user has WON (see
// src/trophyPhotoImporter.ts). Returns the full report: what was won,
// imported (with credit + size), skipped, and what needs a manual upload.
// ?force=1 ignores the once-a-week retry throttle.
const runTrophyImport = async (req: any, res: any) => {
  try {
    const force = req.query.force === '1' || req.body?.force === true;
    const result = await importTrophyPhotos(db, (msg) => console.log(msg), { force });
    res.json(result);
  } catch (e: any) {
    console.error('trophy import:', e);
    res.status(500).json({ error: e.message });
  }
};
app.post('/api/admin/import-trophies', runTrophyImport);
app.get('/api/admin/import-trophies', runTrophyImport);

// Wikimedia Commons picker (see src/trophyPhotoImporter.ts). Candidates are
// cached in memory for an hour so reopening the picker doesn't re-query
// Commons. The response is a few KB of JSON — the thumbnails themselves are
// loaded by the browser straight from upload.wikimedia.org.
const commonsCandidateCache = new Map<string, { at: number; items: CommonsCandidate[] }>();
app.get('/api/competitions/:comp/trophy-candidates', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  try {
    const hit = commonsCandidateCache.get(comp);
    if (hit && Date.now() - hit.at < 60 * 60 * 1000) return res.json({ candidates: hit.items });
    const items = await searchCommonsTrophies(comp);
    commonsCandidateCache.set(comp, { at: Date.now(), items });
    res.json({ candidates: items });
  } catch (e: any) {
    console.error('trophy candidates:', e);
    res.status(500).json({ error: e.message });
  }
});

// Store the Commons file the user picked. Only a file TITLE is accepted;
// the server re-resolves it and only ever downloads from upload.wikimedia.org.
app.post('/api/competitions/:comp/trophy-from-commons', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  const title = String(req.body?.title ?? '').trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  if (!title) return res.status(400).json({ error: 'title required' });
  try {
    const out = await storeCommonsTrophy(db, comp, title);
    if ('error' in out) return res.status(422).json({ error: out.error });
    const row = await db.get('SELECT updated_at FROM competition_trophies WHERE competition = ?', comp) as any;
    res.json({ competition: comp, credit: out.credit, kib: out.kib, updated_at: row?.updated_at ?? null });
  } catch (e: any) {
    console.error('trophy from commons:', e);
    res.status(500).json({ error: e.message });
  }
});

/** A trophy was just recorded — fetch its picture in the background if it
 *  was a win and there's no picture yet. Never blocks the response. */
function queueTrophyImport(competition: string | null | undefined): void {
  const comp = String(competition ?? '').trim();
  if (!comp) return;
  void importTrophyPhotos(db, (msg) => console.log(msg), { only: [comp] }).catch((err) =>
    console.warn('[trophy-photos] queued import failed:', err?.message ?? err),
  );
}

// ── Competition logos ──────────────────────────────────────────────────
// Same shape as competition_trophies (list + get bytes + PUT + DELETE),
// keyed by the same canonical competition name. Kept as a separate table
// so users can upload just a badge, just a trophy photo, or both without
// entangling the two.
app.get('/api/competition-logos', async (_req, res) => {
  try {
    const rows = await db.all('SELECT competition, updated_at FROM competition_logos');
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('competition-logos list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/competitions/:comp/logo', async (req, res) => {
  try {
    const comp = decodeURIComponent(req.params.comp);
    const row = await db.get('SELECT logo_data_url FROM competition_logos WHERE competition = ?', comp) as any;
    sendStoredImage(res, row?.logo_data_url, req.query.v !== undefined);
  } catch (e: any) {
    console.error('competition logo get:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/competitions/:comp/logo', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  const dataUrl = String(req.body?.logo_data_url || '').trim();
  if (!dataUrl) return res.status(400).json({ error: 'logo_data_url required' });
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(dataUrl)) {
    return res.status(400).json({ error: 'logo_data_url must be a base64 data: image URL' });
  }
  if (dataUrl.length > 300 * 1024) {
    return res.status(413).json({ error: 'logo must be 300 KB or smaller (data URL length)' });
  }
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO competition_logos (competition, logo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (competition) DO UPDATE SET
           logo_data_url = EXCLUDED.logo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        comp, dataUrl,
      );
    } else {
      await db.run(
        `INSERT INTO competition_logos (competition, logo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(competition) DO UPDATE SET
           logo_data_url = excluded.logo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        comp, dataUrl,
      );
    }
    res.json({ competition: comp });
  } catch (e: any) {
    console.error('competition logo set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/competitions/:comp/logo', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  try {
    await db.run('DELETE FROM competition_logos WHERE competition = ?', comp);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('competition logo clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// Rollup: every distinct competition that appears anywhere in this
// account's data (matches or season_trophies), with a count of how many
// matches reference it and whether it already has a trophy image /
// badge uploaded. Backs the "Competitions" manager sheet, which lists
// unhandled competitions first so the user can fill them in.
app.get('/api/competitions/manager', async (_req, res) => {
  try {
    const rows = await db.all(
      `SELECT c.competition,
              c.match_count,
              c.trophy_count,
              CASE WHEN ct.competition IS NULL THEN 0 ELSE 1 END AS has_trophy,
              CASE WHEN cl.competition IS NULL THEN 0 ELSE 1 END AS has_logo,
              c.won_count,
              cm.fm_id AS fm_id,
              ct.updated_at AS trophy_updated_at,
              ct.credit AS trophy_credit,
              cl.updated_at AS logo_updated_at
       FROM (
         SELECT competition,
                SUM(match_count) AS match_count,
                SUM(trophy_count) AS trophy_count,
                SUM(won_count) AS won_count
         FROM (
           SELECT competition, COUNT(*) AS match_count, 0 AS trophy_count, 0 AS won_count
           FROM matches
           WHERE competition IS NOT NULL AND TRIM(competition) <> ''
           GROUP BY competition
           UNION ALL
           SELECT competition, 0 AS match_count, COUNT(*) AS trophy_count,
                  SUM(CASE WHEN LOWER(result) LIKE '%winner%' OR LOWER(result) IN ('position-1','1st','champion') OR LOWER(result) LIKE 'won%' THEN 1 ELSE 0 END) AS won_count
           FROM season_trophies
           WHERE competition IS NOT NULL AND TRIM(competition) <> ''
           GROUP BY competition
           UNION ALL
           -- League titles from a 1st-place finish that have no trophy row yet
           -- (the auto-championship code inserts one, but older data may lack it).
           SELECT s.league_name AS competition, 0 AS match_count, 0 AS trophy_count, COUNT(*) AS won_count
           FROM seasons s
           WHERE s.league_position = 1 AND s.league_name IS NOT NULL AND TRIM(s.league_name) <> ''
             AND NOT EXISTS (
               SELECT 1 FROM season_trophies st2
               WHERE st2.season_id = s.id AND st2.competition = s.league_name
             )
           GROUP BY s.league_name
         ) AS src
         GROUP BY competition
       ) AS c
       LEFT JOIN competition_trophies ct ON ct.competition = c.competition
       LEFT JOIN competition_logos cl ON cl.competition = c.competition
       LEFT JOIN competition_meta cm ON cm.competition = c.competition
       ORDER BY c.match_count DESC, c.competition ASC`,
    ) as any[];
    res.json({ competitions: rows });
  } catch (e: any) {
    console.error('competitions manager:', e);
    res.status(500).json({ error: e.message });
  }
});

// Save the FM identifier the user entered for one competition (or clear
// it with an empty string / null). Used by facepack-style scripts to
// locate ...\graphics\competitions\<fm_id>.png before PUT-ing at
// /api/competitions/:comp/trophy or /logo.
app.put('/api/competitions/:comp/fm-id', async (req, res) => {
  const comp = decodeURIComponent(req.params.comp).trim();
  if (!comp) return res.status(400).json({ error: 'competition required' });
  const raw = req.body?.fm_id;
  const fmId = raw == null ? null : String(raw).trim() || null;
  if (fmId && fmId.length > 64) {
    return res.status(400).json({ error: 'fm_id must be 64 chars or fewer' });
  }
  try {
    if (fmId == null) {
      // Clearing — delete the row so no ghost meta hangs around.
      await db.run('DELETE FROM competition_meta WHERE competition = ?', comp);
    } else if (db.isPg) {
      await db.run(
        `INSERT INTO competition_meta (competition, fm_id, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (competition) DO UPDATE SET
           fm_id = EXCLUDED.fm_id,
           updated_at = CURRENT_TIMESTAMP`,
        comp, fmId,
      );
    } else {
      await db.run(
        `INSERT INTO competition_meta (competition, fm_id, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(competition) DO UPDATE SET
           fm_id = excluded.fm_id,
           updated_at = CURRENT_TIMESTAMP`,
        comp, fmId,
      );
    }
    res.json({ competition: comp, fm_id: fmId });
  } catch (e: any) {
    console.error('competition fm-id set:', e);
    res.status(500).json({ error: e.message });
  }
});

// One competition's story inside a save: hero KPIs (matches, W/D/L, GF/GA,
// clean sheets), the season-by-season table, every trophy year, and the
// per-competition top players (scorer, assister, best rating, most apps).
// Backs the CompetitionDetailPage view. Everything is derived from
// matches + match_player_stats + season_trophies, scoped to the save's
// tenures/seasons — the client just renders what comes back.
app.get('/api/saves/:saveId/competitions/:comp', async (req, res) => {
  try {
    const saveId = Number(req.params.saveId);
    if (!Number.isFinite(saveId)) return res.status(400).json({ error: 'invalid saveId' });
    const competition = decodeURIComponent(req.params.comp).trim();
    if (!competition) return res.status(400).json({ error: 'competition required' });

    // Every match in this save + comp.
    // Match on LOWER(TRIM(...)) so a trophy row saved as "Ligat Ha'Al "
    // (trailing space from an old form save) or "ligat ha'al" (different
    // capitalisation from a paste) still lines up with the matches this
    // save actually played in the same competition. The URL slug already
    // trimmed the value from the caller; this is the DB side.
    const compKey = competition.toLowerCase();

    const matches = await db.all(
      `SELECT m.id, m.season_id, m.opponent, m.competition, m.goals_for, m.goals_against,
              m.match_date, m.venue, m.stadium,
              s.name AS season_name, s.is_ended, s.league_position, s.league_name
       FROM matches m
       JOIN seasons s ON m.season_id = s.id
       JOIN tenures t ON s.tenure_id = t.id
       WHERE t.save_id = ? AND LOWER(TRIM(m.competition)) = ?
       ORDER BY s.name ASC, COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC`,
      saveId, compKey,
    ) as any[];

    // Per-player aggregates in this comp, across the entire save.
    const playerRows = await db.all(
      `SELECT p.id, p.name, p.position, p.shirt_number, p.nation, p.fm_id, p.is_youth,
              SUM(COALESCE(mps.goals, 0)) AS goals,
              SUM(COALESCE(mps.assists, 0)) AS assists,
              COUNT(mps.id) AS apps,
              AVG(mps.rating) AS avg_rating,
              (CASE WHEN EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id) THEN 1 ELSE 0 END) AS has_photo
       FROM match_player_stats mps
       JOIN matches m ON mps.match_id = m.id
       JOIN seasons s ON m.season_id = s.id
       JOIN tenures t ON s.tenure_id = t.id
       JOIN players p ON mps.player_id = p.id
       WHERE t.save_id = ? AND LOWER(TRIM(m.competition)) = ?
       GROUP BY p.id
       HAVING COUNT(mps.id) > 0`,
      saveId, compKey,
    ) as any[];

    // Trophies (season-scoped, from season_trophies) for this comp in this save.
    const trophies = await db.all(
      `SELECT st.id, st.season_id, st.competition, st.result, st.details, st.season_label,
              s.name AS season_name, s.is_ended
       FROM season_trophies st
       JOIN seasons s ON st.season_id = s.id
       JOIN tenures t ON s.tenure_id = t.id
       WHERE t.save_id = ? AND LOWER(TRIM(st.competition)) = ?
       ORDER BY s.name ASC`,
      saveId, compKey,
    ) as any[];

    // ── Hero KPIs ────────────────────────────────────────────────────────
    let wins = 0, draws = 0, losses = 0, cs = 0;
    let gf = 0, ga = 0;
    for (const m of matches) {
      const f = Number(m.goals_for ?? 0);
      const a = Number(m.goals_against ?? 0);
      gf += f;
      ga += a;
      if (f > a) wins++;
      else if (f < a) losses++;
      else draws++;
      if (a === 0) cs++;
    }

    // ── Season-by-season table ───────────────────────────────────────────
    const bySeason = new Map<number, {
      season_id: number;
      season_name: string;
      is_ended: number | boolean;
      matches: number;
      wins: number;
      draws: number;
      losses: number;
      goals_for: number;
      goals_against: number;
      clean_sheets: number;
      trophy_result: string | null;
      trophy_details: string | null;
    }>();
    for (const m of matches) {
      const key = Number(m.season_id);
      let row = bySeason.get(key);
      if (!row) {
        row = {
          season_id: key,
          season_name: String(m.season_name ?? ''),
          is_ended: !!m.is_ended,
          matches: 0, wins: 0, draws: 0, losses: 0,
          goals_for: 0, goals_against: 0, clean_sheets: 0,
          trophy_result: null, trophy_details: null,
        };
        bySeason.set(key, row);
      }
      const f = Number(m.goals_for ?? 0);
      const a = Number(m.goals_against ?? 0);
      row.matches++;
      row.goals_for += f;
      row.goals_against += a;
      if (f > a) row.wins++;
      else if (f < a) row.losses++;
      else row.draws++;
      if (a === 0) row.clean_sheets++;
    }
    for (const t of trophies) {
      const row = bySeason.get(Number(t.season_id));
      if (row) {
        row.trophy_result = t.result ?? null;
        row.trophy_details = t.details ?? null;
      }
    }
    const seasons = Array.from(bySeason.values())
      .sort((a, b) => a.season_name.localeCompare(b.season_name));

    // ── Trophy years ─────────────────────────────────────────────────────
    const trophyYears = trophies
      .filter((t) => t.result === 'winner' || t.result === 'position-1')
      .map((t) => ({
        season_id: t.season_id,
        season_name: String(t.season_name ?? t.season_label ?? ''),
        details: t.details ?? null,
      }));
    const runnerUpYears = trophies
      .filter((t) => t.result === 'runner-up' || t.result === 'position-2')
      .map((t) => ({
        season_id: t.season_id,
        season_name: String(t.season_name ?? t.season_label ?? ''),
        details: t.details ?? null,
      }));

    // ── Player leaders ───────────────────────────────────────────────────
    const players = playerRows.map((p) => ({
      id: Number(p.id),
      name: String(p.name),
      position: p.position ?? null,
      shirt_number: p.shirt_number ?? null,
      nation: p.nation ?? null,
      fm_id: p.fm_id ?? null,
      is_youth: !!p.is_youth,
      goals: Number(p.goals ?? 0),
      assists: Number(p.assists ?? 0),
      apps: Number(p.apps ?? 0),
      avg_rating: p.avg_rating == null ? null : Number(p.avg_rating),
      has_photo: !!p.has_photo,
    }));
    // Min apps for a meaningful "best rated" — 5 matches, matching the
    // per-season endpoint's floor. Falls back to the highest-apps player
    // if nobody has hit the threshold in this comp yet.
    const MIN_APPS_FOR_RATING = 5;
    const withRating = players.filter((p) => p.avg_rating != null);
    const bestRated = [...withRating]
      .filter((p) => p.apps >= MIN_APPS_FOR_RATING)
      .sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0))
      .slice(0, 5);
    const topScorers = [...players]
      .filter((p) => p.goals > 0)
      .sort((a, b) => b.goals - a.goals || b.apps - a.apps)
      .slice(0, 5);
    const topAssisters = [...players]
      .filter((p) => p.assists > 0)
      .sort((a, b) => b.assists - a.assists || b.apps - a.apps)
      .slice(0, 5);
    const mostApps = [...players]
      .sort((a, b) => b.apps - a.apps)
      .slice(0, 5);

    res.json({
      competition,
      totals: {
        matches: matches.length,
        wins, draws, losses,
        goals_for: gf, goals_against: ga,
        clean_sheets: cs,
        titles: trophyYears.length,
        runners_up: runnerUpYears.length,
        seasons_played: seasons.length,
      },
      seasons,
      trophyYears,
      runnerUpYears,
      topScorers,
      topAssisters,
      bestRated,
      mostApps,
    });
  } catch (e: any) {
    console.error('save competition detail:', e);
    res.status(500).json({ error: e.message });
  }
});

// Live counter of stored team logos. Handy right after a Render deploy
// when the boot-time Wikipedia import is still running — open this in a
// phone browser and refresh to watch the number climb.
app.get('/api/crest-import-status', async (_req, res) => {
  try {
    const row = (await db.get('SELECT COUNT(*) AS n FROM team_logos')) as { n: number };
    const count = Number(row?.n ?? 0);
    res
      .type('text/plain; charset=utf-8')
      .send(`stored crests: ${count}\ncheck again in a minute — the boot importer adds them in the background.`);
  } catch (e: any) {
    console.error('crest-import-status:', e);
    res.status(500).json({ error: e.message });
  }
});

// Re-runs the Wikipedia bulk crest import on demand. Same idempotent
// logic as the boot-time trigger — skips teams that already have a
// logo, and teams not in this DB. Handy after adding new opponents.
// Both verbs so it can be triggered from a phone browser URL bar,
// not just a scripted POST.
const runCrestImport = async (_req: any, res: any) => {
  try {
    const result = await importWikipediaCrests(db, (msg) => console.log(msg));
    res.json(result);
  } catch (e: any) {
    console.error('crest import:', e);
    res.status(500).json({ error: e.message });
  }
};
app.post('/api/admin/import-crests', runCrestImport);
app.get('/api/admin/import-crests', runCrestImport);

// Same again for ground photos. Idempotent — skips grounds that already have
// a photo (a user upload included) and grounds not in this DB. Both verbs so
// it can be kicked off from a phone browser URL bar.
const runStadiumPhotoImport = async (_req: any, res: any) => {
  try {
    const result = await importWikipediaStadiumPhotos(db, (msg) => console.log(msg));
    res.json(result);
  } catch (e: any) {
    console.error('stadium photo import:', e);
    res.status(500).json({ error: e.message });
  }
};
app.post('/api/admin/import-stadium-photos-wikipedia', runStadiumPhotoImport);
app.get('/api/admin/import-stadium-photos-wikipedia', runStadiumPhotoImport);

// Mid-length "display name" — the label shown BESIDE the crest tile.
// Distinct from short_name (which drives the 3-5-char tile letters).
// A club like Bnei Sakhnin might have short_name="BNS" and
// display_name="B. Sakhnin".
app.get('/api/team-display-names', async (_req, res) => {
  try {
    const rows = await db.all('SELECT team_name, display_name FROM team_display_names');
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('team-display-names list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/teams/:teamName/display-name', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const displayName = String(req.body?.display_name || '').trim();
  if (!displayName) return res.status(400).json({ error: 'display_name required' });
  if (displayName.length > 24) {
    return res.status(400).json({ error: 'display_name must be 24 chars or fewer' });
  }
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO team_display_names (team_name, display_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (team_name) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, displayName,
      );
    } else {
      await db.run(
        `INSERT INTO team_display_names (team_name, display_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(team_name) DO UPDATE SET
           display_name = excluded.display_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, displayName,
      );
    }
    res.json({ team_name: teamName, display_name: displayName });
  } catch (e: any) {
    console.error('team display-name set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/teams/:teamName/display-name', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    await db.run('DELETE FROM team_display_names WHERE team_name = ?', teamName);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team display-name clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Player headshot overrides ────────────────────────────────────────
// Same rules as team logos: a base-64 data URL capped at 300 KB. The
// client keeps a module-level cache so PlayerAvatar re-renders every
// site the moment a photo is saved. Keyed on players.id so renames
// don't lose the pin.
// As with the crests: who has a photo and when it changed, not the photos.
app.get('/api/player-photos', async (_req, res) => {
  try {
    const rows = await db.all('SELECT player_id, updated_at FROM player_photos');
    res.json({ photos: rows });
  } catch (e: any) {
    console.error('player-photos list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/players/:id/photo', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
  const dataUrl = String(req.body?.photo_data_url || '').trim();
  if (!dataUrl) return res.status(400).json({ error: 'photo_data_url required' });
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(dataUrl)) {
    return res.status(400).json({ error: 'photo_data_url must be a base64 data: image URL' });
  }
  if (dataUrl.length > 300 * 1024) {
    return res.status(413).json({ error: 'photo must be 300 KB or smaller (data URL length)' });
  }
  try {
    const player = await db.get('SELECT id FROM players WHERE id = ?', playerId);
    if (!player) return res.status(404).json({ error: 'player not found' });
    if (db.isPg) {
      await db.run(
        `INSERT INTO player_photos (player_id, photo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (player_id) DO UPDATE SET
           photo_data_url = EXCLUDED.photo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        playerId, dataUrl,
      );
    } else {
      await db.run(
        `INSERT INTO player_photos (player_id, photo_data_url, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(player_id) DO UPDATE SET
           photo_data_url = excluded.photo_data_url,
           updated_at = CURRENT_TIMESTAMP`,
        playerId, dataUrl,
      );
    }
    res.json({ player_id: playerId });
  } catch (e: any) {
    console.error('player photo set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/players/:id/photo', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
  try {
    await db.run('DELETE FROM player_photos WHERE player_id = ?', playerId);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('player photo clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// Real full name for a single player (e.g. "Yair Mordechai" for the
// row OCR captured as "Mordechai"). Nullable — display falls back to
// players.name whenever it's clear.
app.put('/api/players/:id/full-name', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
  const raw = req.body?.full_name;
  const value = raw == null || String(raw).trim() === '' ? null : String(raw).trim();
  if (value != null && value.length > 200) {
    return res.status(400).json({ error: 'full_name must be 200 chars or fewer' });
  }
  try {
    const player = await db.get('SELECT id FROM players WHERE id = ?', playerId);
    if (!player) return res.status(404).json({ error: 'player not found' });
    await db.run('UPDATE players SET full_name = ? WHERE id = ?', value, playerId);
    res.json({ player_id: playerId, full_name: value });
  } catch (e: any) {
    console.error('player full-name set:', e);
    res.status(500).json({ error: e.message });
  }
});

// Per-save override for a single player's full_name. The same OCR
// last name can point to different real players across saves (e.g.
// "Khalaili" is Anan in one save and Iyad in another). Nullable —
// clearing falls back to the global players.full_name.
app.put('/api/saves/:saveId/players/:name/full-name', async (req, res) => {
  const saveId = Number(req.params.saveId);
  const playerName = String(req.params.name || '').trim();
  if (!Number.isFinite(saveId) || saveId <= 0) return res.status(400).json({ error: 'invalid save id' });
  if (!playerName) return res.status(400).json({ error: 'player name required' });
  const raw = req.body?.full_name;
  const value = raw == null || String(raw).trim() === '' ? null : String(raw).trim();
  if (value != null && value.length > 200) {
    return res.status(400).json({ error: 'full_name must be 200 chars or fewer' });
  }
  try {
    const save = await db.get('SELECT id FROM saves WHERE id = ?', saveId);
    if (!save) return res.status(404).json({ error: 'save not found' });
    if (value == null) {
      await db.run('DELETE FROM player_save_full_names WHERE save_id = ? AND player_name = ?', saveId, playerName);
    } else if (db.isPg) {
      await db.run(
        `INSERT INTO player_save_full_names (save_id, player_name, full_name)
         VALUES (?, ?, ?)
         ON CONFLICT (save_id, player_name) DO UPDATE SET full_name = EXCLUDED.full_name, updated_at = CURRENT_TIMESTAMP`,
        saveId, playerName, value,
      );
    } else {
      await db.run(
        `INSERT INTO player_save_full_names (save_id, player_name, full_name)
         VALUES (?, ?, ?)
         ON CONFLICT(save_id, player_name) DO UPDATE SET full_name = excluded.full_name, updated_at = CURRENT_TIMESTAMP`,
        saveId, playerName, value,
      );
    }
    res.json({ save_id: saveId, player_name: playerName, full_name: value });
  } catch (e: any) {
    console.error('per-save full-name set:', e);
    res.status(500).json({ error: e.message });
  }
});

// Bulk map of players.name → per-save full_name for the given save.
// Boot-loaded when the user opens a save so the display cache can
// apply the override before rendering.
app.get('/api/saves/:saveId/player-full-names', async (req, res) => {
  const saveId = Number(req.params.saveId);
  if (!Number.isFinite(saveId) || saveId <= 0) return res.status(400).json({ error: 'invalid save id' });
  try {
    const rows = await db.all(
      "SELECT player_name AS name, full_name FROM player_save_full_names WHERE save_id = ? AND TRIM(full_name) <> ''",
      saveId,
    );
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('per-save full-names list:', e);
    res.status(500).json({ error: e.message });
  }
});

// Flip the "is a regen" flag for a single player. Regens are excluded
// from photo-search prompts because their crest / face doesn't exist
// in the real world.
app.put('/api/players/:id/regen', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
  const value = req.body?.is_regen ? 1 : 0;
  try {
    const player = await db.get('SELECT id FROM players WHERE id = ?', playerId);
    if (!player) return res.status(404).json({ error: 'player not found' });
    await db.run('UPDATE players SET is_regen = ? WHERE id = ?', value, playerId);
    res.json({ player_id: playerId, is_regen: value });
  } catch (e: any) {
    console.error('player regen set:', e);
    res.status(500).json({ error: e.message });
  }
});

// Bulk-apply the curated player sheet: for each row, upsert full_name
// (or clear it) and flip is_regen based on status. Body:
//   { rows: [{ id, full_name, status: 'REAL' | 'REGEN' }, ...] }
// Ids not found are surfaced in `not_found` so the user can hand-fix.
app.post('/api/admin/update-players-from-sheet', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{id, full_name, status}, ...] }' });
  const updated: number[] = [];
  const not_found: number[] = [];
  for (const row of rows) {
    const id = Number(row?.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    const player = await db.get('SELECT id FROM players WHERE id = ?', id);
    if (!player) { not_found.push(id); continue; }
    const status = String(row?.status ?? '').trim().toUpperCase();
    const isRegen = status === 'REGEN' ? 1 : 0;
    const rawFullName = row?.full_name == null ? '' : String(row.full_name).trim();
    const fullName = rawFullName === '' ? null : rawFullName.slice(0, 200);
    await db.run(
      'UPDATE players SET full_name = ?, is_regen = ? WHERE id = ?',
      fullName, isRegen, id,
    );
    updated.push(id);
  }
  res.json({ updated: updated.length, not_found });
});

// FM Unique ID — the ID Football Manager assigns to each player in
// its database. Stable across saves for real players, so lets us
// match a facepack (files named `<fm_id>.png`) to our tracker rows
// in bulk. Nullable — only players the user maps get one.
app.put('/api/players/:id/fm-id', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId) || playerId <= 0) return res.status(400).json({ error: 'invalid player id' });
  const raw = req.body?.fm_id;
  const fmId = raw == null || raw === '' ? null : Number(raw);
  if (fmId != null && (!Number.isInteger(fmId) || fmId <= 0)) {
    return res.status(400).json({ error: 'fm_id must be a positive integer or null' });
  }
  try {
    const player = await db.get('SELECT id FROM players WHERE id = ?', playerId);
    if (!player) return res.status(404).json({ error: 'player not found' });
    await db.run('UPDATE players SET fm_id = ? WHERE id = ?', fmId, playerId);
    res.json({ player_id: playerId, fm_id: fmId });
  } catch (e: any) {
    console.error('player fm-id set:', e);
    res.status(500).json({ error: e.message });
  }
});

// Bulk-map player names → FM Unique IDs. Body:
//   { rows: [{ name: "Adam Grimberg", fm_id: 2002047449 }, ...] }
// Tries four tiers of match against players (diacritic- and
// case-insensitive so a browser paste that mangled UTF-8 to "Ãlvaro"
// / "OuÃ©draogo" / "Alajbegovןć" still resolves):
//   1. exact players.full_name  (works when FM's Squad HTML enriched it)
//   2. exact players.name       (works when OCR captured the full name)
//   3. last token → players.name   (default: DB stores last names only)
//   4. last TWO tokens → players.name  ("Abu Farchi", "De Cat", "Di
//      Gregorio" — the OCR occasionally captures a two-word surname)
// Ties surface in `unmatched` so the user can hand-pick.
app.post('/api/admin/import-fm-ids', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{name, fm_id}, ...] }' });

  // Strip diacritics + lowercase so mojibake and encoding mismatches
  // ("Ãlvaro" vs "Álvaro", "Alajbegović" vs "Alajbegovic") still match.
  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  const players = (await db.all('SELECT id, name, full_name FROM players')) as Array<{ id: number; name: string; full_name: string | null }>;
  const byExactName = new Map<string, number[]>();
  const byExactFullName = new Map<string, number[]>();
  const byLast1 = new Map<string, number[]>();
  const byLast2 = new Map<string, number[]>();
  const push = (m: Map<string, number[]>, k: string, id: number) => {
    (m.get(k) ?? m.set(k, []).get(k)!).push(id);
  };
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (clean) {
      push(byExactName, norm(clean), p.id);
      const tokens = clean.split(/\s+/);
      push(byLast1, norm(tokens.slice(-1).join(' ')), p.id);
      if (tokens.length >= 2) push(byLast2, norm(tokens.slice(-2).join(' ')), p.id);
    }
    const full = (p.full_name ?? '').trim();
    if (full) push(byExactFullName, norm(full), p.id);
  }

  const matched: Array<{ name: string; fm_id: number; player_id: number }> = [];
  const unmatched: Array<{ name: string; fm_id: number; reason: string }> = [];

  for (const row of rows) {
    const name = String(row?.name ?? '').trim();
    const fmId = Number(row?.fm_id);
    if (!name || !Number.isInteger(fmId) || fmId <= 0) {
      unmatched.push({ name, fm_id: fmId, reason: 'invalid row' });
      continue;
    }
    const key = norm(name);
    const tokens = name.split(/\s+/);
    let hits = byExactFullName.get(key) ?? [];
    let method = 'full name';
    if (hits.length === 0) {
      hits = byExactName.get(key) ?? [];
      method = 'exact name';
    }
    if (hits.length === 0) {
      hits = byLast1.get(norm(tokens.slice(-1).join(' '))) ?? [];
      method = 'last name';
    }
    if (hits.length === 0 && tokens.length >= 2) {
      hits = byLast2.get(norm(tokens.slice(-2).join(' '))) ?? [];
      method = 'last two names';
    }
    if (hits.length === 0) {
      unmatched.push({ name, fm_id: fmId, reason: 'no player matches by full name, exact name, or last name' });
      continue;
    }
    if (hits.length > 1) {
      unmatched.push({ name, fm_id: fmId, reason: `${hits.length} tracker players share this ${method} — set fm_id manually` });
      continue;
    }
    await db.run('UPDATE players SET fm_id = ? WHERE id = ?', fmId, hits[0]);
    matched.push({ name, fm_id: fmId, player_id: hits[0] });
  }
  res.json({ matched, unmatched });
});

// Create players who exist in the current FM save but haven't played
// a match yet (so OCR never inserted them into `players`). Body:
//   { rows: [{ full_name, fm_id, position? }] }
// For each row, tries first to find an existing row via the same
// four-tier resolution as import-fm-ids (full_name / exact / last-1 /
// last-2, diacritic-insensitive) — matches get their fm_id, full_name
// and position enriched instead of creating a duplicate row. Only rows
// that don't match anything trigger an INSERT.
app.post('/api/admin/create-missing-players', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{full_name, fm_id, position?}, ...] }' });

  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  const players = (await db.all('SELECT id, name, full_name, position, fm_id FROM players')) as Array<{ id: number; name: string; full_name: string | null; position: string | null; fm_id: number | null }>;
  const byId = new Map(players.map((p) => [p.id, p] as const));
  const byExactName = new Map<string, number[]>();
  const byExactFullName = new Map<string, number[]>();
  const byLast1 = new Map<string, number[]>();
  const byLast2 = new Map<string, number[]>();
  const taken = new Set<string>();
  const push = (m: Map<string, number[]>, k: string, id: number) => {
    (m.get(k) ?? m.set(k, []).get(k)!).push(id);
  };
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (clean) {
      taken.add(clean.toLowerCase());
      push(byExactName, norm(clean), p.id);
      const tokens = clean.split(/\s+/);
      push(byLast1, norm(tokens.slice(-1).join(' ')), p.id);
      if (tokens.length >= 2) push(byLast2, norm(tokens.slice(-2).join(' ')), p.id);
    }
    const full = (p.full_name ?? '').trim();
    if (full) push(byExactFullName, norm(full), p.id);
  }

  const created: Array<{ name: string; full_name: string; fm_id: number; player_id: number }> = [];
  const enriched: Array<{ full_name: string; player_id: number; method: string }> = [];
  const skipped_existing: Array<{ full_name: string; reason: string }> = [];
  const failed: Array<{ full_name: string; reason: string }> = [];

  for (const row of rows) {
    const fullName = String(row?.full_name ?? '').trim();
    const fmId = Number(row?.fm_id);
    const position = row?.position ? String(row.position).trim() || null : null;
    if (!fullName || !Number.isInteger(fmId) || fmId <= 0) {
      failed.push({ full_name: fullName, reason: 'invalid row (need full_name + fm_id)' });
      continue;
    }

    // 1. Try to enrich an existing row instead of creating a duplicate.
    const key = norm(fullName);
    const tokens = fullName.split(/\s+/);
    let hits = byExactFullName.get(key) ?? [];
    let method = 'full name';
    if (hits.length === 0) {
      hits = byExactName.get(key) ?? [];
      method = 'exact name';
    }
    if (hits.length === 0) {
      hits = byLast1.get(norm(tokens.slice(-1).join(' '))) ?? [];
      method = 'last name';
    }
    if (hits.length === 0 && tokens.length >= 2) {
      hits = byLast2.get(norm(tokens.slice(-2).join(' '))) ?? [];
      method = 'last two names';
    }
    if (hits.length === 1) {
      const target = byId.get(hits[0])!;
      const nextFullName = target.full_name && target.full_name.trim() ? target.full_name : fullName;
      const nextPosition = target.position && target.position.trim() ? target.position : position;
      await db.run(
        'UPDATE players SET fm_id = ?, full_name = ?, position = ? WHERE id = ?',
        fmId, nextFullName, nextPosition, target.id,
      );
      enriched.push({ full_name: fullName, player_id: target.id, method });
      continue;
    }
    if (hits.length > 1) {
      skipped_existing.push({ full_name: fullName, reason: `${hits.length} players share this ${method} — set fm_id manually` });
      continue;
    }

    // 2. No match — insert a new row.
    const lastToken = tokens.slice(-1)[0];
    let name = lastToken;
    if (taken.has(name.toLowerCase())) {
      if (taken.has(fullName.toLowerCase())) {
        skipped_existing.push({ full_name: fullName, reason: `both "${lastToken}" and "${fullName}" already exist` });
        continue;
      }
      name = fullName;
    }
    try {
      let playerId: number;
      if (db.isPg) {
        const inserted = (await db.get(
          `INSERT INTO players (name, full_name, fm_id, position, retired)
           VALUES (?, ?, ?, ?, 0)
           RETURNING id`,
          name, fullName, fmId, position,
        )) as { id: number };
        playerId = inserted.id;
      } else {
        const inserted = (await db.run(
          `INSERT INTO players (name, full_name, fm_id, position, retired)
           VALUES (?, ?, ?, ?, 0)`,
          name, fullName, fmId, position,
        )) as any;
        playerId = inserted.lastInsertRowid ?? inserted.lastID ?? 0;
      }
      taken.add(name.toLowerCase());
      created.push({ name, full_name: fullName, fm_id: fmId, player_id: playerId });
    } catch (e: any) {
      failed.push({ full_name: fullName, reason: e?.message ?? String(e) });
    }
  }
  res.json({ created, enriched, skipped_existing, failed });
});

// One-off cleanup: merge duplicate rows created by an earlier version
// of /api/admin/create-missing-players that inserted a new row instead
// of enriching the existing one. Body:
//   { pairs: [{ source: "Kerim Alajbegović", target: "Alajbegović" }] }
// Copies fm_id / full_name / position / is_regen from the source row
// into the target row (only fields the target is missing), then hands
// off to the existing /api/player-merge which moves match_player_stats,
// goals, and transfers before deleting the source.
// Scan for duplicate player rows created by the pre-enrichment version
// of /api/admin/create-missing-players. Pattern: one row whose `name`
// is a multi-token full name ending with the exact `name` of another
// row (e.g. "Kerim Alajbegović" and "Alajbegović"). Returns a list of
// {source, target} pairs. Default response is TSV plain text so it can
// paste straight into the Merge textarea; ?format=json returns objects.
app.get('/api/admin/find-duplicates', async (req, res) => {
  try {
    const norm = (s: string): string =>
      s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

    const players = (await db.all('SELECT id, name FROM players')) as Array<{ id: number; name: string }>;
    const byNormName = new Map<string, Array<{ id: number; name: string }>>();
    for (const p of players) {
      const key = norm(p.name ?? '');
      if (!key) continue;
      const arr = byNormName.get(key) ?? [];
      arr.push(p);
      byNormName.set(key, arr);
    }

    const pairs: Array<{ source: string; target: string; source_id: number; target_id: number }> = [];
    for (const p of players) {
      const clean = (p.name ?? '').trim();
      const tokens = clean.split(/\s+/);
      if (tokens.length < 2) continue;
      const lastKey = norm(tokens.slice(-1).join(' '));
      const candidates = (byNormName.get(lastKey) ?? []).filter((c) => c.id !== p.id);
      for (const c of candidates) {
        // Guard: the "target" candidate should be a single-token row —
        // this catches the "Kerim Alajbegović" (source) → "Alajbegović"
        // (target) pattern and skips genuinely distinct people with a
        // shared last name.
        const cTokens = c.name.trim().split(/\s+/);
        if (cTokens.length !== 1) continue;
        pairs.push({ source: clean, target: c.name.trim(), source_id: p.id, target_id: c.id });
      }
    }
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ count: pairs.length, pairs });
      return;
    }
    const lines = pairs.map((p) => `${p.source}\t${p.target}`);
    res.type('text/plain; charset=utf-8').send(lines.join('\n'));
  } catch (e: any) {
    console.error('find-duplicates:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/admin/merge-duplicate-rows', async (req, res) => {
  const pairs = Array.isArray(req.body?.pairs) ? req.body.pairs : null;
  if (!pairs) return res.status(400).json({ error: 'body must be { pairs: [{source, target}, ...] }' });

  const merged: Array<{ source: string; target: string; target_id: number }> = [];
  const failed: Array<{ source: string; target: string; reason: string }> = [];

  for (const pair of pairs) {
    const source = String(pair?.source ?? '').trim();
    const target = String(pair?.target ?? '').trim();
    if (!source || !target) {
      failed.push({ source, target, reason: 'missing source or target' });
      continue;
    }
    try {
      const src = (await db.get('SELECT id, name, full_name, position, fm_id, is_regen FROM players WHERE name = ?', source)) as any;
      const tgt = (await db.get('SELECT id, name, full_name, position, fm_id, is_regen FROM players WHERE name = ?', target)) as any;
      if (!src) { failed.push({ source, target, reason: 'source not found' }); continue; }
      if (!tgt) { failed.push({ source, target, reason: 'target not found' }); continue; }
      if (src.id === tgt.id) { failed.push({ source, target, reason: 'same row' }); continue; }

      // Carry over any field the source has and the target lacks.
      const nextFullName = tgt.full_name && String(tgt.full_name).trim() ? tgt.full_name : src.full_name;
      const nextPosition = tgt.position && String(tgt.position).trim() ? tgt.position : src.position;
      const nextFmId = tgt.fm_id ?? src.fm_id;
      const nextRegen = tgt.is_regen === 1 || src.is_regen === 1 ? 1 : 0;
      await db.run(
        'UPDATE players SET full_name = ?, position = ?, fm_id = ?, is_regen = ? WHERE id = ?',
        nextFullName, nextPosition, nextFmId, nextRegen, tgt.id,
      );

      // Move dependent rows off the source, then drop it. Wraps the same
      // steps /api/player-merge does inline.
      await db.transaction(async (tx) => {
        const sourceStats = (await tx.all('SELECT * FROM match_player_stats WHERE player_id = ?', src.id)) as any[];
        for (const ss of sourceStats) {
          const targetStat = (await tx.get('SELECT * FROM match_player_stats WHERE player_id = ? AND match_id = ?', tgt.id, ss.match_id)) as any;
          if (targetStat) {
            await tx.run(
              `UPDATE match_player_stats SET goals = goals + ?, assists = assists + ?,
               rating = CASE WHEN rating > 0 THEN rating ELSE ? END,
               yellow_cards = yellow_cards + ?, red_cards = red_cards + ? WHERE id = ?`,
              ss.goals, ss.assists, ss.rating, ss.yellow_cards, ss.red_cards, targetStat.id,
            );
            await tx.run('DELETE FROM match_player_stats WHERE id = ?', ss.id);
          } else {
            await tx.run('UPDATE match_player_stats SET player_id = ? WHERE id = ?', tgt.id, ss.id);
          }
        }
        // Deduplicate match_goals before moving
        const srcGoalMatches = await tx.all(
          'SELECT DISTINCT match_id FROM match_goals WHERE player_id = ?', src.id
        ) as any[];
        for (const row of srcGoalMatches) {
          const tgtHasGoals = await tx.get(
            'SELECT 1 FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, tgt.id
          );
          if (tgtHasGoals) {
            await tx.run('DELETE FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, src.id);
          }
        }
        await tx.run('UPDATE match_goals SET player_id = ? WHERE player_id = ?', tgt.id, src.id);
        await tx.run('UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ?', tgt.id, src.id);
        await tx.run('UPDATE player_transfers SET player_id = ? WHERE player_id = ?', tgt.id, src.id);
        // Also carry any per-save full-name overrides for the source row.
        await tx.run('DELETE FROM player_save_full_names WHERE save_id IN (SELECT save_id FROM player_save_full_names WHERE player_name = ?) AND player_name = ?', src.name, src.name);
        // Delete the source itself.
        await tx.run('DELETE FROM players WHERE id = ?', src.id);
      });
      merged.push({ source, target, target_id: tgt.id });
    } catch (e: any) {
      failed.push({ source, target, reason: e?.message ?? String(e) });
    }
  }
  res.json({ merged, failed });
});

// Apply the regens list end-to-end. Body:
//   { rows: [{ full_name, fm_id, position? }, ...] }
// For each row:
//   1. Match existing (four tiers: full_name / exact / last-1 / last-2,
//      diacritic-insensitive) → UPDATE is_regen=1  (marked)
//   2. Not found + has fm_id → INSERT new row is_regen=1  (created)
//   3. Ambiguous match → surface as unmatched (user picks manually)
// This closes the loop for regens who never played and don't have a
// tracker row at all.
app.post('/api/admin/apply-regens', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{full_name, fm_id, position?}, ...] }' });

  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  const players = (await db.all('SELECT id, name, full_name FROM players')) as Array<{ id: number; name: string; full_name: string | null }>;
  const byExactName = new Map<string, number[]>();
  const byExactFullName = new Map<string, number[]>();
  const byLast1 = new Map<string, number[]>();
  const byLast2 = new Map<string, number[]>();
  const taken = new Set<string>();
  const push = (m: Map<string, number[]>, k: string, id: number) => {
    (m.get(k) ?? m.set(k, []).get(k)!).push(id);
  };
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (clean) {
      taken.add(clean.toLowerCase());
      push(byExactName, norm(clean), p.id);
      const tokens = clean.split(/\s+/);
      push(byLast1, norm(tokens.slice(-1).join(' ')), p.id);
      if (tokens.length >= 2) push(byLast2, norm(tokens.slice(-2).join(' ')), p.id);
    }
    const full = (p.full_name ?? '').trim();
    if (full) push(byExactFullName, norm(full), p.id);
  }

  const marked: Array<{ full_name: string; player_id: number }> = [];
  const created: Array<{ name: string; full_name: string; fm_id: number; player_id: number }> = [];
  const unmatched: Array<{ full_name: string; reason: string }> = [];

  for (const row of rows) {
    const fullName = String(row?.full_name ?? '').trim();
    if (!fullName) continue;
    const fmId = Number(row?.fm_id);
    const position = row?.position ? String(row.position).trim() || null : null;
    const key = norm(fullName);
    const tokens = fullName.split(/\s+/);
    let hits = byExactFullName.get(key) ?? [];
    if (hits.length === 0) hits = byExactName.get(key) ?? [];
    if (hits.length === 0) hits = byLast1.get(norm(tokens.slice(-1).join(' '))) ?? [];
    if (hits.length === 0 && tokens.length >= 2) hits = byLast2.get(norm(tokens.slice(-2).join(' '))) ?? [];

    if (hits.length === 1) {
      await db.run('UPDATE players SET is_regen = 1 WHERE id = ?', hits[0]);
      marked.push({ full_name: fullName, player_id: hits[0] });
      continue;
    }
    if (hits.length > 1) {
      unmatched.push({ full_name: fullName, reason: `${hits.length} players share this name — mark manually` });
      continue;
    }
    // No match — create a new regen row when we have an fm_id.
    if (!Number.isInteger(fmId) || fmId <= 0) {
      unmatched.push({ full_name: fullName, reason: 'no match and no fm_id — cannot create' });
      continue;
    }
    const lastToken = fullName.split(/\s+/).slice(-1)[0];
    let name = lastToken;
    if (taken.has(name.toLowerCase())) {
      if (taken.has(fullName.toLowerCase())) {
        unmatched.push({ full_name: fullName, reason: `both "${lastToken}" and "${fullName}" already exist` });
        continue;
      }
      name = fullName;
    }
    try {
      let playerId: number;
      if (db.isPg) {
        const inserted = (await db.get(
          `INSERT INTO players (name, full_name, fm_id, position, retired, is_regen)
           VALUES (?, ?, ?, ?, 0, 1)
           RETURNING id`,
          name, fullName, fmId, position,
        )) as { id: number };
        playerId = inserted.id;
      } else {
        const inserted = (await db.run(
          `INSERT INTO players (name, full_name, fm_id, position, retired, is_regen)
           VALUES (?, ?, ?, ?, 0, 1)`,
          name, fullName, fmId, position,
        )) as any;
        playerId = inserted.lastInsertRowid ?? inserted.lastID ?? 0;
      }
      taken.add(name.toLowerCase());
      created.push({ name, full_name: fullName, fm_id: fmId, player_id: playerId });
    } catch (e: any) {
      unmatched.push({ full_name: fullName, reason: e?.message ?? String(e) });
    }
  }
  res.json({ marked, created, unmatched });
});

// Apply the regens list end-to-end. Body:
//   { rows: [{ full_name, fm_id, position? }, ...] }
// For each row:
//   1. Match existing (four tiers: full_name / exact / last-1 / last-2,
//      diacritic-insensitive) → UPDATE is_regen=1  (marked)
//   2. Not found + has fm_id → INSERT new row is_regen=1  (created)
//   3. Ambiguous match → surface as unmatched (user picks manually)
// This closes the loop for regens who never played and don't have a
// tracker row at all.
app.post('/api/admin/apply-regens', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{full_name, fm_id, position?}, ...] }' });

  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  const players = (await db.all('SELECT id, name, full_name FROM players')) as Array<{ id: number; name: string; full_name: string | null }>;
  const byExactName = new Map<string, number[]>();
  const byExactFullName = new Map<string, number[]>();
  const byLast1 = new Map<string, number[]>();
  const byLast2 = new Map<string, number[]>();
  const taken = new Set<string>();
  const push = (m: Map<string, number[]>, k: string, id: number) => {
    (m.get(k) ?? m.set(k, []).get(k)!).push(id);
  };
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (clean) {
      taken.add(clean.toLowerCase());
      push(byExactName, norm(clean), p.id);
      const tokens = clean.split(/\s+/);
      push(byLast1, norm(tokens.slice(-1).join(' ')), p.id);
      if (tokens.length >= 2) push(byLast2, norm(tokens.slice(-2).join(' ')), p.id);
    }
    const full = (p.full_name ?? '').trim();
    if (full) push(byExactFullName, norm(full), p.id);
  }

  const marked: Array<{ full_name: string; player_id: number }> = [];
  const created: Array<{ name: string; full_name: string; fm_id: number; player_id: number }> = [];
  const unmatched: Array<{ full_name: string; reason: string }> = [];

  for (const row of rows) {
    const fullName = String(row?.full_name ?? '').trim();
    if (!fullName) continue;
    const fmId = Number(row?.fm_id);
    const position = row?.position ? String(row.position).trim() || null : null;
    const key = norm(fullName);
    const tokens = fullName.split(/\s+/);
    let hits = byExactFullName.get(key) ?? [];
    if (hits.length === 0) hits = byExactName.get(key) ?? [];
    if (hits.length === 0) hits = byLast1.get(norm(tokens.slice(-1).join(' '))) ?? [];
    if (hits.length === 0 && tokens.length >= 2) hits = byLast2.get(norm(tokens.slice(-2).join(' '))) ?? [];

    if (hits.length === 1) {
      await db.run('UPDATE players SET is_regen = 1 WHERE id = ?', hits[0]);
      marked.push({ full_name: fullName, player_id: hits[0] });
      continue;
    }
    if (hits.length > 1) {
      unmatched.push({ full_name: fullName, reason: `${hits.length} players share this name — mark manually` });
      continue;
    }
    // No match — create a new regen row when we have an fm_id.
    if (!Number.isInteger(fmId) || fmId <= 0) {
      unmatched.push({ full_name: fullName, reason: 'no match and no fm_id — cannot create' });
      continue;
    }
    const lastToken = fullName.split(/\s+/).slice(-1)[0];
    let name = lastToken;
    if (taken.has(name.toLowerCase())) {
      if (taken.has(fullName.toLowerCase())) {
        unmatched.push({ full_name: fullName, reason: `both "${lastToken}" and "${fullName}" already exist` });
        continue;
      }
      name = fullName;
    }
    try {
      let playerId: number;
      if (db.isPg) {
        const inserted = (await db.get(
          `INSERT INTO players (name, full_name, fm_id, position, retired, is_regen)
           VALUES (?, ?, ?, ?, 0, 1)
           RETURNING id`,
          name, fullName, fmId, position,
        )) as { id: number };
        playerId = inserted.id;
      } else {
        const inserted = (await db.run(
          `INSERT INTO players (name, full_name, fm_id, position, retired, is_regen)
           VALUES (?, ?, ?, ?, 0, 1)`,
          name, fullName, fmId, position,
        )) as any;
        playerId = inserted.lastInsertRowid ?? inserted.lastID ?? 0;
      }
      taken.add(name.toLowerCase());
      created.push({ name, full_name: fullName, fm_id: fmId, player_id: playerId });
    } catch (e: any) {
      unmatched.push({ full_name: fullName, reason: e?.message ?? String(e) });
    }
  }
  res.json({ marked, created, unmatched });
});

// Bulk-mark players as regens so they're excluded from photo search.
// Body:
//   { names: ["Álvaro Cohen", "Ben Klinger", ...] }
// Tries the same four-tier resolution as import-fm-ids (full_name,
// exact name, last token, last two tokens) to locate each row.
app.post('/api/admin/bulk-mark-regen', async (req, res) => {
  const names = Array.isArray(req.body?.names) ? req.body.names : null;
  if (!names) return res.status(400).json({ error: 'body must be { names: [...] }' });

  const norm = (s: string): string =>
    s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  const players = (await db.all('SELECT id, name, full_name FROM players')) as Array<{ id: number; name: string; full_name: string | null }>;
  const byExactName = new Map<string, number[]>();
  const byExactFullName = new Map<string, number[]>();
  const byLast1 = new Map<string, number[]>();
  const byLast2 = new Map<string, number[]>();
  const push = (m: Map<string, number[]>, k: string, id: number) => {
    (m.get(k) ?? m.set(k, []).get(k)!).push(id);
  };
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (clean) {
      push(byExactName, norm(clean), p.id);
      const tokens = clean.split(/\s+/);
      push(byLast1, norm(tokens.slice(-1).join(' ')), p.id);
      if (tokens.length >= 2) push(byLast2, norm(tokens.slice(-2).join(' ')), p.id);
    }
    const full = (p.full_name ?? '').trim();
    if (full) push(byExactFullName, norm(full), p.id);
  }

  const marked: Array<{ name: string; player_id: number }> = [];
  const unmatched: Array<{ name: string; reason: string }> = [];

  for (const rawName of names) {
    const name = String(rawName ?? '').trim();
    if (!name) continue;
    const key = norm(name);
    const tokens = name.split(/\s+/);
    let hits = byExactFullName.get(key) ?? [];
    if (hits.length === 0) hits = byExactName.get(key) ?? [];
    if (hits.length === 0) hits = byLast1.get(norm(tokens.slice(-1).join(' '))) ?? [];
    if (hits.length === 0 && tokens.length >= 2) hits = byLast2.get(norm(tokens.slice(-2).join(' '))) ?? [];
    if (hits.length === 0) {
      unmatched.push({ name, reason: 'no player matches' });
      continue;
    }
    if (hits.length > 1) {
      unmatched.push({ name, reason: `${hits.length} players share this name — mark manually` });
      continue;
    }
    await db.run('UPDATE players SET is_regen = 1 WHERE id = ?', hits[0]);
    marked.push({ name, player_id: hits[0] });
  }
  res.json({ marked, unmatched });
});

// Bulk-import players' real full names from an FM Squad HTML export.
// Body:
//   { rows: [{ full_name: "Cédric Don" }, ...] }
// The last word of each full name is expected to match players.name
// (that's how OCR usually captures scorers). We match by the last
// token, case-insensitive; ties (multiple tracker players share the
// same last name) are surfaced in `unmatched` so the user can hand-
// pick — we won't guess which "Levi" you meant.
app.post('/api/admin/import-player-full-names', async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows) return res.status(400).json({ error: 'body must be { rows: [{full_name}, ...] }' });

  const players = (await db.all('SELECT id, name FROM players')) as Array<{ id: number; name: string }>;
  const byLastName = new Map<string, number[]>();
  const byExactName = new Map<string, number[]>();
  for (const p of players) {
    const clean = (p.name ?? '').trim();
    if (!clean) continue;
    const lastKey = clean.split(/\s+/).slice(-1)[0].toLowerCase();
    (byLastName.get(lastKey) ?? byLastName.set(lastKey, []).get(lastKey)!).push(p.id);
    (byExactName.get(clean.toLowerCase()) ?? byExactName.set(clean.toLowerCase(), []).get(clean.toLowerCase())!).push(p.id);
  }

  const matched: Array<{ full_name: string; player_id: number }> = [];
  const unmatched: Array<{ full_name: string; reason: string }> = [];

  for (const row of rows) {
    const fullName = String(row?.full_name ?? '').trim();
    if (!fullName) {
      unmatched.push({ full_name: '', reason: 'empty full_name' });
      continue;
    }
    // Prefer an exact match on the tracker's stored name (handles the
    // case where OCR already had the full name), otherwise fall back
    // to matching on the last token.
    let hits = byExactName.get(fullName.toLowerCase()) ?? [];
    let method = 'exact';
    if (hits.length === 0) {
      const lastToken = fullName.split(/\s+/).slice(-1)[0].toLowerCase();
      hits = byLastName.get(lastToken) ?? [];
      method = 'last-token';
    }
    if (hits.length === 0) {
      unmatched.push({ full_name: fullName, reason: 'no tracker player matches by name or last name' });
      continue;
    }
    if (hits.length > 1) {
      unmatched.push({ full_name: fullName, reason: `${hits.length} tracker players share this ${method === 'exact' ? 'name' : 'last name'} — set full_name manually` });
      continue;
    }
    await db.run('UPDATE players SET full_name = ? WHERE id = ?', fullName, hits[0]);
    matched.push({ full_name: fullName, player_id: hits[0] });
  }
  res.json({ matched, unmatched });
});

// Which FM Unique IDs still need a photo? Returned so a local
// facepack uploader script (a user's 15 GB facepack folder is way
// too big to upload wholesale — we only want the files that map
// to a tracker player) can scan its folder for just these UIDs.
// Includes only players who already have fm_id set, don't have a
// photo yet, and aren't marked as a regen (regens are FM-generated
// and won't have a facepack file).
app.get('/api/admin/facepack-targets', async (_req, res) => {
  try {
    const rows = (await db.all(
      `SELECT p.fm_id, p.id, p.name, p.full_name
       FROM players p
       LEFT JOIN player_photos pp ON pp.player_id = p.id
       WHERE p.fm_id IS NOT NULL
         AND pp.player_id IS NULL
         AND (p.is_regen IS NULL OR p.is_regen = 0)
       ORDER BY p.fm_id`,
    )) as Array<{ fm_id: number; id: number; name: string; full_name: string | null }>;
    res.json({ count: rows.length, targets: rows });
  } catch (e: any) {
    console.error('facepack-targets:', e);
    res.status(500).json({ error: e.message });
  }
});

// Coverage check: real players (not regen, not retired) whose fm_id
// is still NULL. These are the players who never made it through Step
// 1 / Step 1.5 — either an ambiguous match, or the player didn't
// appear in the FMRTE dump the user pasted. Returned as TSV by
// default so it can be dropped straight into Step 1's textarea after
// hand-editing the missing UIDs in.
// Symmetric to players-missing-fm-id, but the other side of the pairing:
// real players (non-regen, non-retired) who DO have an fm_id but STILL
// have no photo. These are the ones you should hunt for in the facepack
// — bring the file named `<fm_id>.png` and Step 2 will import it. TSV by
// default so the response drops into a spreadsheet or Notepad on the
// facepack machine; `?format=json` returns a structured payload.
app.get('/api/admin/players-missing-photo-with-fm-id', async (req, res) => {
  try {
    const rows = (await db.all(
      `SELECT p.id, p.name, p.full_name, p.fm_id, p.position,
              (SELECT COUNT(*) FROM match_player_stats WHERE player_id = p.id) AS apps,
              (SELECT t.team_name
               FROM matches m
               JOIN seasons s ON m.season_id = s.id
               JOIN tenures t ON s.tenure_id = t.id
               JOIN match_player_stats mps ON mps.match_id = m.id
               WHERE mps.player_id = p.id
               GROUP BY t.team_name
               ORDER BY COUNT(*) DESC
               LIMIT 1) AS main_team
       FROM players p
       LEFT JOIN player_photos pp ON pp.player_id = p.id
       WHERE p.fm_id IS NOT NULL
         AND pp.player_id IS NULL
         AND (p.is_regen IS NULL OR p.is_regen = 0)
         AND (p.retired IS NULL OR p.retired = 0)
         AND EXISTS (SELECT 1 FROM match_player_stats mps WHERE mps.player_id = p.id)
       ORDER BY LOWER(p.name)`,
    )) as Array<{ id: number; name: string; full_name: string | null; fm_id: number; position: string | null; apps: number | string; main_team: string | null }>;
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ count: rows.length, players: rows });
      return;
    }
    const lines = ['fm_id\tname\tfull_name\tposition\tmain_team\tapps'];
    for (const r of rows) {
      lines.push([
        String(r.fm_id),
        r.name,
        r.full_name ?? '',
        r.position ?? '',
        r.main_team ?? '',
        String(r.apps ?? 0),
      ].join('\t'));
    }
    res.type('text/plain; charset=utf-8').send(lines.join('\n'));
  } catch (e: any) {
    console.error('players-missing-photo-with-fm-id:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/admin/players-missing-fm-id', async (req, res) => {
  try {
    // HAVING drops zero-app rows (HoF-only legends) at the SQL layer —
    // the previous JS-side !apps guard was fooled by Postgres returning
    // COUNT(*) as a string, so "0" leaked through the response.
    // is_legend column is defined at 3730 via the HoF migration; we
    // check it defensively in case it's null.
    const rows = (await db.all(
      `SELECT p.id, p.name, p.full_name, p.position,
              (SELECT COUNT(*) FROM match_player_stats WHERE player_id = p.id) AS apps,
              (SELECT t.team_name
               FROM matches m
               JOIN seasons s ON m.season_id = s.id
               JOIN tenures t ON s.tenure_id = t.id
               JOIN match_player_stats mps ON mps.match_id = m.id
               WHERE mps.player_id = p.id
               GROUP BY t.team_name
               ORDER BY COUNT(*) DESC
               LIMIT 1) AS main_team
       FROM players p
       WHERE p.fm_id IS NULL
         AND (p.is_regen IS NULL OR p.is_regen = 0)
         AND (p.retired IS NULL OR p.retired = 0)
         AND EXISTS (SELECT 1 FROM match_player_stats mps WHERE mps.player_id = p.id)
       ORDER BY LOWER(p.name)`,
    )) as Array<{ id: number; name: string; full_name: string | null; position: string | null; apps: number | string; main_team: string | null }>;
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ count: rows.length, players: rows });
      return;
    }
    const lines = ['name\tfull_name\tposition\tmain_team\tapps'];
    for (const r of rows) {
      lines.push([
        r.name,
        r.full_name ?? '',
        r.position ?? '',
        r.main_team ?? '',
        String(r.apps ?? 0),
      ].join('\t'));
    }
    res.type('text/plain; charset=utf-8').send(lines.join('\n'));
  } catch (e: any) {
    console.error('players-missing-fm-id:', e);
    res.status(500).json({ error: e.message });
  }
});

// Bulk-upload player photos keyed by FM Unique ID. Body:
//   { photos: [{ fm_id: 19012345, photo_data_url: "data:image/webp;base64,..." }, ...] }
// The client is expected to have downsized each photo already
// (canvas → 128 px WEBP is what EditPlayerSheet does). For each row,
// find the tracker player whose fm_id matches, INSERT ... ON CONFLICT
// DO NOTHING so existing uploads are preserved. Returns
// { imported, skipped_existing, unmapped, failed }.
app.post('/api/admin/import-photos-by-fm-id', async (req, res) => {
  const photos = Array.isArray(req.body?.photos) ? req.body.photos : null;
  if (!photos) return res.status(400).json({ error: 'body must be { photos: [{fm_id, photo_data_url}, ...] }' });

  const mapped = (await db.all(
    'SELECT id, fm_id FROM players WHERE fm_id IS NOT NULL',
  )) as Array<{ id: number; fm_id: number }>;
  const byFmId = new Map(mapped.map((r) => [r.fm_id, r.id]));

  const existing = (await db.all('SELECT player_id FROM player_photos')) as Array<{ player_id: number }>;
  const hasPhoto = new Set(existing.map((r) => r.player_id));

  const result = {
    imported: [] as Array<{ player_id: number; fm_id: number }>,
    skipped_existing: [] as number[],
    unmapped: [] as number[],
    failed: [] as Array<{ fm_id: number; reason: string }>,
  };

  for (const row of photos) {
    const fmId = Number(row?.fm_id);
    const dataUrl = String(row?.photo_data_url ?? '').trim();
    if (!Number.isInteger(fmId) || fmId <= 0 || !dataUrl) {
      result.failed.push({ fm_id: fmId || 0, reason: 'invalid row' });
      continue;
    }
    if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(dataUrl)) {
      result.failed.push({ fm_id: fmId, reason: 'photo_data_url must be a base64 data: image URL' });
      continue;
    }
    if (dataUrl.length > 300 * 1024) {
      result.failed.push({ fm_id: fmId, reason: `too large (${(dataUrl.length / 1024).toFixed(0)} KiB)` });
      continue;
    }
    const playerId = byFmId.get(fmId);
    if (!playerId) {
      result.unmapped.push(fmId);
      continue;
    }
    if (hasPhoto.has(playerId)) {
      result.skipped_existing.push(playerId);
      continue;
    }
    try {
      if (db.isPg) {
        await db.run(
          `INSERT INTO player_photos (player_id, photo_data_url, updated_at)
           VALUES (?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (player_id) DO NOTHING`,
          playerId, dataUrl,
        );
      } else {
        await db.run(
          'INSERT OR IGNORE INTO player_photos (player_id, photo_data_url) VALUES (?, ?)',
          playerId, dataUrl,
        );
      }
      result.imported.push({ player_id: playerId, fm_id: fmId });
    } catch (e: any) {
      result.failed.push({ fm_id: fmId, reason: e?.message ?? String(e) });
    }
  }
  res.json(result);
});

// Bulk import player photos from an LLM's JSON output. Body:
//   { photos: [{ player_id: 42, image_url: "https://..." }, ...] }
// Downloads each URL server-side, verifies image content-type, caps at
// 220 KiB raw (~300 KiB base64), and INSERT ... ON CONFLICT DO NOTHING
// so existing user uploads are preserved. Returns an { imported,
// skipped_existing, failed } summary just like the crest importer.
app.post('/api/admin/import-player-photos', async (req, res) => {
  const rows = Array.isArray(req.body?.photos) ? req.body.photos : null;
  if (!rows) return res.status(400).json({ error: 'body must be { photos: [{player_id, image_url}, ...] }' });

  const USER_AGENT = 'FMStatsTracker-PhotoImporter/1.0 (https://github.com/danielf2306/football-manager-tracker)';
  const MAX_RAW_BYTES = 220 * 1024;

  const existing = (await db.all('SELECT player_id FROM player_photos')) as Array<{ player_id: number }>;
  const hasPhoto = new Set(existing.map((r) => r.player_id));

  const result = { imported: [] as number[], skipped_existing: [] as number[], failed: [] as Array<{ player_id: number; reason: string }> };

  for (const row of rows) {
    const pid = Number(row?.player_id);
    const url = String(row?.image_url ?? '').trim();
    if (!Number.isFinite(pid) || pid <= 0 || !url || !/^https?:\/\//i.test(url)) {
      result.failed.push({ player_id: pid || 0, reason: 'invalid row (need player_id and https URL)' });
      continue;
    }
    if (hasPhoto.has(pid)) { result.skipped_existing.push(pid); continue; }

    try {
      // These URLs come out of an LLM's web search, so the server must not
      // just fetch whatever they say — see src/safeImageFetch.ts. That
      // module validates the URL, blocks every reserved address range at
      // connect time, re-checks each redirect hop and caps the body.
      let dataUrl: string | null = null;
      try {
        const img = await fetchImageFromUntrustedUrl(url, {
          maxBytes: MAX_RAW_BYTES,
          userAgent: USER_AGENT,
        });
        dataUrl = img.dataUrl;
      } catch (e: any) {
        result.failed.push({ player_id: pid, reason: e?.message || 'fetch failed' });
        continue;
      }

      if (db.isPg) {
        await db.run(
          `INSERT INTO player_photos (player_id, photo_data_url, updated_at)
           VALUES (?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (player_id) DO NOTHING`,
          pid, dataUrl,
        );
      } else {
        await db.run(
          'INSERT OR IGNORE INTO player_photos (player_id, photo_data_url) VALUES (?, ?)',
          pid, dataUrl,
        );
      }
      result.imported.push(pid);
      await new Promise((r) => setTimeout(r, 150));
    } catch (e: any) {
      result.failed.push({ player_id: pid, reason: e?.message ?? String(e) });
    }
  }

  res.json(result);
});

// Bulk map of players.name → players.full_name for every player with
// an enriched full name. Called once at boot by the client so every
// name-rendering site (scorer chips, squad lists, player profile
// headers) can lift last-name-only values to the full name without
// per-response SQL changes.
app.get('/api/player-full-names', async (_req, res) => {
  try {
    const rows = await db.all(
      "SELECT name, full_name FROM players WHERE full_name IS NOT NULL AND TRIM(full_name) <> ''",
    );
    res.json({ overrides: rows });
  } catch (e: any) {
    console.error('player-full-names list:', e);
    res.status(500).json({ error: e.message });
  }
});

// Player list with team + season context, meant for pasting into the
// crest-import LLM prompt. Returns plain text by default so long-press
// → Select all → Copy works cleanly on a phone. ?format=json for
// scripts.
app.get('/api/player-photo-context', async (req, res) => {
  try {
    const includeAll = req.query.all === '1' || req.query.all === 'true';
    const includeRetired = includeAll || req.query.retired === '1';
    // Two guards: (1) hide retired players unless ?all=1 / ?retired=1,
    // (2) always drop hall-of-fame-only legends — they were materialised
    // as an empty players row so their profile is viewable, but they
    // never actually played a match in a save. Those aren't the ones
    // we want to enrich here.
    const whereParts: string[] = ['EXISTS (SELECT 1 FROM match_player_stats mps2 WHERE mps2.player_id = p.id)'];
    if (!includeRetired) whereParts.push('p.retired = 0');
    const whereClause = 'WHERE ' + whereParts.join(' AND ');
    const rows = await db.all(
      `SELECT p.id, p.name, p.full_name, p.position, p.shirt_number, p.retired, p.is_regen,
              (SELECT t.team_name
               FROM matches m
               JOIN seasons s ON m.season_id = s.id
               JOIN tenures t ON s.tenure_id = t.id
               JOIN match_player_stats mps ON mps.match_id = m.id
               WHERE mps.player_id = p.id
               GROUP BY t.team_name
               ORDER BY COUNT(*) DESC
               LIMIT 1) AS main_team,
              (SELECT MIN(SUBSTR(m.match_date, 1, 4))
               FROM matches m
               JOIN match_player_stats mps ON mps.match_id = m.id
               WHERE mps.player_id = p.id AND m.match_date IS NOT NULL) AS first_year,
              (SELECT MAX(SUBSTR(m.match_date, 1, 4))
               FROM matches m
               JOIN match_player_stats mps ON mps.match_id = m.id
               WHERE mps.player_id = p.id AND m.match_date IS NOT NULL) AS last_year,
              (SELECT COUNT(*) FROM match_player_stats WHERE player_id = p.id) AS apps,
              CASE WHEN pp.player_id IS NULL THEN 0 ELSE 1 END AS has_photo
       FROM players p
       LEFT JOIN player_photos pp ON pp.player_id = p.id
       ${whereClause}
       ORDER BY LOWER(p.name)`,
    );
    if (String(req.query.format || '').toLowerCase() === 'json') {
      res.json({ players: rows });
      return;
    }
    // Two modes:
    //  * default (photo-search prompt): rows without photo AND with a
    //    team; single line, LLM-friendly.
    //  * ?all=1 (enrichment): every player, tab-separated columns
    //    (id, OCR name, current full_name, context) so the user can
    //    paste to a spreadsheet, fill in missing full names + positions,
    //    and hand the enriched rows back through Step 0.
    const lines: string[] = [];
    if (includeAll) {
      lines.push(['id', 'ocr_name', 'full_name', 'is_regen', 'position', 'shirt', 'main_team', 'seasons', 'has_photo'].join('\t'));
      for (const r of rows as Array<any>) {
        const years = r.first_year && r.last_year
          ? (r.first_year === r.last_year ? String(r.first_year) : `${r.first_year}-${r.last_year}`)
          : '';
        lines.push([
          r.id,
          r.name ?? '',
          r.full_name ?? '',
          r.is_regen ? 'REGEN' : 'REAL',
          r.position ?? '',
          r.shirt_number ?? '',
          r.main_team ?? '',
          years,
          r.has_photo ? 'yes' : 'no',
        ].join('\t'));
      }
    } else {
      for (const r of rows as Array<any>) {
        if (r.has_photo) continue;
        if (!r.main_team) continue;
        // Regens are FM-generated players who don't exist IRL — there
        // is no real photo to find. Skip them so the LLM's turns land
        // on candidates that can actually resolve.
        if (r.is_regen) continue;
        const years = r.first_year && r.last_year
          ? (r.first_year === r.last_year ? r.first_year : `${r.first_year}-${r.last_year}`)
          : '';
        const pos = r.position ? ` · ${r.position}` : '';
        const shirt = r.shirt_number ? ` · #${r.shirt_number}` : '';
        const seasons = years ? ` · ${years}` : '';
        // Prefer the enriched full name (from FM Squad HTML import) so
        // the LLM prompt has an unambiguous identifier; fall back to
        // the last-name-only value OCR captured.
        const display = r.full_name && String(r.full_name).trim() ? r.full_name : r.name;
        lines.push(`${r.id}\t${display} (${r.main_team}${pos}${shirt}${seasons})`);
      }
    }
    res.type('text/plain; charset=utf-8').send(lines.join('\n'));
  } catch (e: any) {
    console.error('player-photo-context:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/teams/:teamName/home-stadium', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const stadiumName = String(req.body?.stadium_name || '').trim();
  if (!stadiumName) return res.status(400).json({ error: 'stadium_name required' });
  try {
    if (db.isPg) {
      await db.run(
        `INSERT INTO team_home_stadiums (team_name, stadium_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (team_name) DO UPDATE SET
           stadium_name = EXCLUDED.stadium_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, stadiumName,
      );
    } else {
      await db.run(
        `INSERT INTO team_home_stadiums (team_name, stadium_name, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(team_name) DO UPDATE SET
           stadium_name = excluded.stadium_name,
           updated_at = CURRENT_TIMESTAMP`,
        teamName, stadiumName,
      );
    }
    // Auto-add to the stadiums roster so it shows in pickers going forward.
    try {
      const existing = await db.get('SELECT id FROM stadiums WHERE name = ?', stadiumName);
      if (!existing) await db.run('INSERT INTO stadiums (name, is_active) VALUES (?, 1)', stadiumName);
    } catch { /* stadiums table may not exist yet in edge cases — ignore */ }
    res.json({ team_name: teamName, home_stadium: stadiumName });
  } catch (e: any) {
    console.error('team home-stadium set:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/teams/:teamName/home-stadium', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    await db.run('DELETE FROM team_home_stadiums WHERE team_name = ?', teamName);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team home-stadium clear:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Temporary / alternate stadiums per team ────────────────────────────
// GET  /api/teams/:teamName/alternate-stadiums   → list
// POST /api/teams/:teamName/alternate-stadiums   { stadium_name, note? }
// DEL  /api/alternate-stadiums/:id               → remove one
app.get('/api/teams/:teamName/alternate-stadiums', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    const rows = await db.all(
      `SELECT id, team_name, stadium_name, note, created_at
       FROM team_alternate_stadiums
       WHERE team_name = ?
       ORDER BY id ASC`,
      teamName,
    );
    res.json({ stadiums: rows });
  } catch (e: any) {
    console.error('team alt stadiums list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/teams/:teamName/alternate-stadiums', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const stadiumName = String(req.body?.stadium_name || '').trim();
  const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const note = noteRaw.length > 0 ? noteRaw : null;
  if (!stadiumName) return res.status(400).json({ error: 'stadium_name required' });
  try {
    // Idempotent per (team, stadium, note): a repeat submit with the
    // same triple returns the existing row. Two "temporary at HaMoshava"
    // entries with different notes still stack.
    const existing = await db.get(
      `SELECT id, team_name, stadium_name, note, created_at
       FROM team_alternate_stadiums
       WHERE team_name = ? AND stadium_name = ?
         AND COALESCE(note, '') = COALESCE(?, '')`,
      teamName, stadiumName, note,
    );
    if (existing) return res.json({ stadium: existing });
    const result = await db.run(
      `INSERT INTO team_alternate_stadiums (team_name, stadium_name, note)
       VALUES (?, ?, ?)`,
      teamName, stadiumName, note,
    );
    const newId = (result as { lastID?: number }).lastID
      ?? (await db.get(
        `SELECT id FROM team_alternate_stadiums
         WHERE team_name = ? AND stadium_name = ?
           AND COALESCE(note, '') = COALESCE(?, '')
         ORDER BY id DESC LIMIT 1`,
        teamName, stadiumName, note,
      ) as { id: number } | undefined)?.id;
    // Auto-add to the stadiums roster so it shows in match pickers.
    try {
      const existingRoster = await db.get('SELECT id FROM stadiums WHERE name = ?', stadiumName);
      if (!existingRoster) await db.run('INSERT INTO stadiums (name, is_active) VALUES (?, 1)', stadiumName);
    } catch { /* ignore */ }
    const row = await db.get(
      `SELECT id, team_name, stadium_name, note, created_at
       FROM team_alternate_stadiums WHERE id = ?`,
      newId,
    );
    res.status(201).json({ stadium: row });
  } catch (e: any) {
    console.error('team alt stadiums create:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/alternate-stadiums/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
  try {
    await db.run('DELETE FROM team_alternate_stadiums WHERE id = ?', id);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('team alt stadiums delete:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Opposition squad per team ──────────────────────────────────────────
// GET  /api/teams/:teamName/opposition-players    → manual entries + auto-
//                                                   discovered scorers from
//                                                   match_opposition_goals
// POST /api/teams/:teamName/opposition-players    { player_name, position?, note? }
// PUT  /api/opposition-players/:id                → edit position/note
// DEL  /api/opposition-players/:id                → remove
app.get('/api/teams/:teamName/opposition-players', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  try {
    const manual = (await db.all(
      `SELECT id, team_name, player_name, position, note, created_at
       FROM opposition_players
       WHERE team_name = ?
       ORDER BY player_name ASC`,
      teamName,
    )) as Array<{ id: number; team_name: string; player_name: string; position: string | null; note: string | null; created_at: string | null }>;

    // Auto-discovered scorers — pull every opposition scorer we've
    // stored across matches against this team, with a goals count.
    // Merged into the response as `discovered` so the UI can mark
    // rows that came from OCR vs. manually added.
    const discovered = (await db.all(
      `SELECT g.scorer_name AS player_name,
              COUNT(*) AS goals_against_us
       FROM match_opposition_goals g
       JOIN matches m ON m.id = g.match_id
       WHERE m.opponent = ?
       GROUP BY g.scorer_name
       ORDER BY COUNT(*) DESC`,
      teamName,
    )) as Array<{ player_name: string; goals_against_us: number | string }>;

    // Union — every discovered scorer becomes a lightweight row if not
    // already in the manual list. Manual rows keep their id / position /
    // note; discovered-only rows have id: null so the UI can render an
    // "add to squad" affordance.
    const manualByName = new Map<string, typeof manual[number]>();
    for (const p of manual) manualByName.set(p.player_name.trim().toLowerCase(), p);
    const goalsByName = new Map<string, number>();
    for (const d of discovered) {
      goalsByName.set(d.player_name.trim().toLowerCase(), Number(d.goals_against_us) || 0);
    }

    const players: Array<{
      id: number | null;
      player_name: string;
      position: string | null;
      note: string | null;
      goals_against_us: number;
      source: 'manual' | 'discovered' | 'both';
    }> = [];

    for (const p of manual) {
      const key = p.player_name.trim().toLowerCase();
      const goals = goalsByName.get(key) ?? 0;
      players.push({
        id: p.id,
        player_name: p.player_name,
        position: p.position,
        note: p.note,
        goals_against_us: goals,
        source: goals > 0 ? 'both' : 'manual',
      });
    }
    for (const d of discovered) {
      const key = d.player_name.trim().toLowerCase();
      if (manualByName.has(key)) continue;
      players.push({
        id: null,
        player_name: d.player_name,
        position: null,
        note: null,
        goals_against_us: Number(d.goals_against_us) || 0,
        source: 'discovered',
      });
    }

    // Sort: manual first (alphabetical), discovered second (by goals desc).
    players.sort((a, b) => {
      const sourceOrder = { manual: 0, both: 0, discovered: 1 } as const;
      const so = sourceOrder[a.source] - sourceOrder[b.source];
      if (so !== 0) return so;
      if (a.source === 'discovered') return b.goals_against_us - a.goals_against_us;
      return a.player_name.localeCompare(b.player_name);
    });

    res.json({ players });
  } catch (e: any) {
    console.error('opposition players list:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/teams/:teamName/opposition-players', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  const playerName = String(req.body?.player_name || '').trim();
  if (!playerName) return res.status(400).json({ error: 'player_name required' });
  const positionRaw = typeof req.body?.position === 'string' ? req.body.position.trim() : '';
  const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const position = positionRaw.length > 0 ? positionRaw : null;
  const note = noteRaw.length > 0 ? noteRaw : null;
  try {
    // UNIQUE(team, player) — an existing row for the same pair returns
    // itself (idempotent add). Updates go through PUT.
    const existing = await db.get(
      'SELECT id, team_name, player_name, position, note, created_at FROM opposition_players WHERE team_name = ? AND player_name = ?',
      teamName, playerName,
    );
    if (existing) return res.json({ player: existing });
    const result = await db.run(
      'INSERT INTO opposition_players (team_name, player_name, position, note) VALUES (?, ?, ?, ?)',
      teamName, playerName, position, note,
    );
    const newId = (result as { lastID?: number }).lastID
      ?? (await db.get(
        'SELECT id FROM opposition_players WHERE team_name = ? AND player_name = ?',
        teamName, playerName,
      ) as { id: number } | undefined)?.id;
    const row = await db.get(
      'SELECT id, team_name, player_name, position, note, created_at FROM opposition_players WHERE id = ?',
      newId,
    );
    res.status(201).json({ player: row });
  } catch (e: any) {
    console.error('opposition players create:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/opposition-players/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
  const positionRaw = typeof req.body?.position === 'string' ? req.body.position.trim() : '';
  const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  const nameRaw = typeof req.body?.player_name === 'string' ? req.body.player_name.trim() : '';
  const position = positionRaw.length > 0 ? positionRaw : null;
  const note = noteRaw.length > 0 ? noteRaw : null;
  try {
    if (nameRaw) {
      await db.run(
        'UPDATE opposition_players SET player_name = ?, position = ?, note = ? WHERE id = ?',
        nameRaw, position, note, id,
      );
    } else {
      await db.run(
        'UPDATE opposition_players SET position = ?, note = ? WHERE id = ?',
        position, note, id,
      );
    }
    const row = await db.get(
      'SELECT id, team_name, player_name, position, note, created_at FROM opposition_players WHERE id = ?',
      id,
    );
    res.json({ player: row });
  } catch (e: any) {
    console.error('opposition players update:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/opposition-players/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
  try {
    await db.run('DELETE FROM opposition_players WHERE id = ?', id);
    res.json({ ok: true });
  } catch (e: any) {
    console.error('opposition players delete:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/teams/:teamName/rename', async (req, res) => {
  const teamName = String(req.params.teamName || '').trim();
  const newName = String(req.body?.new_name || '').trim();
  if (!teamName) return res.status(400).json({ error: 'teamName required' });
  if (!newName) return res.status(400).json({ error: 'new_name required' });
  if (newName === teamName) return res.json({ team_name: newName, changed: 0 });
  try {
    let changed = 0;
    await db.transaction(async (tx) => {
      const r1 = await tx.run('UPDATE matches SET opponent = ? WHERE opponent = ?', newName, teamName);
      changed += Number((r1 as { changes?: number }).changes ?? 0);
      await tx.run('UPDATE save_rivals SET club_name = ? WHERE club_name = ?', newName, teamName);
      // Move colour and stadium override to the new key — merging into any
      // existing row for the new name (in case the user renamed to a target
      // that already had overrides). Delete-then-insert avoids UNIQUE
      // clashes on team_color_overrides.
      const oldColour = (await tx.get(
        'SELECT primary_hex, secondary_hex FROM team_color_overrides WHERE team_name = ?',
        teamName,
      )) as { primary_hex: string; secondary_hex: string | null } | undefined;
      if (oldColour) {
        await tx.run('DELETE FROM team_color_overrides WHERE team_name = ?', teamName);
        const targetExists = await tx.get('SELECT 1 FROM team_color_overrides WHERE team_name = ?', newName);
        if (!targetExists) {
          await tx.run(
            'INSERT INTO team_color_overrides (team_name, primary_hex, secondary_hex) VALUES (?, ?, ?)',
            newName, oldColour.primary_hex, oldColour.secondary_hex,
          );
        }
      }
      const oldStadium = (await tx.get(
        'SELECT stadium_name FROM team_home_stadiums WHERE team_name = ?',
        teamName,
      )) as { stadium_name: string } | undefined;
      if (oldStadium) {
        await tx.run('DELETE FROM team_home_stadiums WHERE team_name = ?', teamName);
        const targetExists = await tx.get('SELECT 1 FROM team_home_stadiums WHERE team_name = ?', newName);
        if (!targetExists) {
          await tx.run(
            'INSERT INTO team_home_stadiums (team_name, stadium_name) VALUES (?, ?)',
            newName, oldStadium.stadium_name,
          );
        }
      }
      // Alt stadiums move over too — no unique constraint so the update
      // just switches the team_name in place.
      await tx.run('UPDATE team_alternate_stadiums SET team_name = ? WHERE team_name = ?', newName, teamName);
      // Short name + logo — PK-on-team_name, so drop-and-insert to avoid
      // a UNIQUE clash if the new name already has its own overrides.
      const oldShort = (await tx.get(
        'SELECT short_name FROM team_short_names WHERE team_name = ?',
        teamName,
      )) as { short_name: string } | undefined;
      if (oldShort) {
        await tx.run('DELETE FROM team_short_names WHERE team_name = ?', teamName);
        const targetExists = await tx.get('SELECT 1 FROM team_short_names WHERE team_name = ?', newName);
        if (!targetExists) {
          await tx.run('INSERT INTO team_short_names (team_name, short_name) VALUES (?, ?)', newName, oldShort.short_name);
        }
      }
      const oldLogo = (await tx.get(
        'SELECT logo_data_url FROM team_logos WHERE team_name = ?',
        teamName,
      )) as { logo_data_url: string } | undefined;
      if (oldLogo) {
        await tx.run('DELETE FROM team_logos WHERE team_name = ?', teamName);
        const targetExists = await tx.get('SELECT 1 FROM team_logos WHERE team_name = ?', newName);
        if (!targetExists) {
          await tx.run('INSERT INTO team_logos (team_name, logo_data_url) VALUES (?, ?)', newName, oldLogo.logo_data_url);
        }
      }
      const oldDisplay = (await tx.get(
        'SELECT display_name FROM team_display_names WHERE team_name = ?',
        teamName,
      )) as { display_name: string } | undefined;
      if (oldDisplay) {
        await tx.run('DELETE FROM team_display_names WHERE team_name = ?', teamName);
        const targetExists = await tx.get('SELECT 1 FROM team_display_names WHERE team_name = ?', newName);
        if (!targetExists) {
          await tx.run('INSERT INTO team_display_names (team_name, display_name) VALUES (?, ?)', newName, oldDisplay.display_name);
        }
      }
      // Opposition players — UNIQUE(team, player) so if the target
      // already has an entry for the same player name we drop the old
      // one instead of failing the transaction. The remaining rows are
      // simply retargeted.
      const clashing = (await tx.all(
        `SELECT op.id FROM opposition_players op
         WHERE op.team_name = ?
           AND EXISTS (
             SELECT 1 FROM opposition_players op2
             WHERE op2.team_name = ? AND op2.player_name = op.player_name
           )`,
        teamName, newName,
      )) as Array<{ id: number }>;
      for (const c of clashing) {
        await tx.run('DELETE FROM opposition_players WHERE id = ?', c.id);
      }
      await tx.run('UPDATE opposition_players SET team_name = ? WHERE team_name = ?', newName, teamName);
    });
    res.json({ team_name: newName, from: teamName, changed });
  } catch (e: any) {
    console.error('team rename:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get head-to-head record against a specific opponent across all seasons for a team
app.get('/api/teams/:teamName/opponents/:opponent', async (req, res) => {
  const teamName = req.params.teamName;
  const opponent = req.params.opponent;
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;

  try {
    const seasonIds = saveId
      ? await db.all('SELECT s.id, s.name FROM seasons s JOIN tenures t ON s.tenure_id = t.id WHERE t.team_name = ? AND t.save_id = ?', teamName, saveId) as any[]
      : await db.all('SELECT s.id, s.name FROM seasons s JOIN tenures t ON s.tenure_id = t.id WHERE t.team_name = ?', teamName) as any[];
    if (seasonIds.length === 0) return res.json({ matches: [], record: { wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, totalMatches: 0 } });

    const placeholders = seasonIds.map(() => '?').join(',');
    const matches = await db.all(
      `SELECT m.*, s.name as season_name FROM matches m
       JOIN seasons s ON m.season_id = s.id
       WHERE m.season_id IN (${placeholders}) AND m.opponent = ?
       ORDER BY m.match_date DESC, m.id DESC`,
      ...seasonIds.map((s: any) => s.id), opponent) as any[];

    // Get player stats for these matches
    const matchIds = matches.map((m: any) => m.id);
    let playerStats: any[] = [];
    if (matchIds.length > 0) {
      const mPlaceholders = matchIds.map(() => '?').join(',');
      playerStats = await db.all(
        `SELECT mps.*, p.name, mps.match_id FROM match_player_stats mps
         JOIN players p ON mps.player_id = p.id
         WHERE mps.match_id IN (${mPlaceholders})`,
        ...matchIds) as any[];
    }

    // Attach player stats to matches
    const matchesWithStats = matches.map((m: any) => ({
      ...m,
      player_stats: playerStats.filter(ps => ps.match_id === m.id),
    }));

    const wins = matches.filter((m: any) => m.goals_for > m.goals_against).length;
    const draws = matches.filter((m: any) => m.goals_for === m.goals_against).length;
    const losses = matches.filter((m: any) => m.goals_for < m.goals_against).length;
    const goalsFor = matches.reduce((acc: number, m: any) => acc + m.goals_for, 0);
    const goalsAgainst = matches.reduce((acc: number, m: any) => acc + m.goals_against, 0);

    res.json({
      opponent,
      matches: matchesWithStats,
      record: { wins, draws, losses, goalsFor, goalsAgainst, totalMatches: matches.length },
    });
  } catch (error: any) {
    console.error('Error getting H2H data:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get team overview data (aggregate stats across all seasons for a team)
app.get('/api/teams/:teamName/overview', async (req, res) => {
  const teamName = req.params.teamName;
  const competitionFilter = req.query.competition as string | undefined;
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;

  try {
    const seasons = saveId
      ? await db.all('SELECT s.* FROM seasons s JOIN tenures t ON s.tenure_id = t.id WHERE t.team_name = ? AND t.save_id = ? ORDER BY s.created_at ASC', teamName, saveId) as any[]
      : await db.all('SELECT * FROM seasons WHERE team_name = ? ORDER BY created_at ASC', teamName) as any[];
    if (seasons.length === 0) return res.status(404).json({ error: 'No seasons found for this team' });

    const seasonIds = seasons.map((s: any) => s.id);
    const placeholders = seasonIds.map(() => '?').join(',');

    const allMatchesUnfiltered = await db.all(
      `SELECT * FROM matches WHERE season_id IN (${placeholders})`,
      ...seasonIds) as any[];

    // Build full competition breakdown from unfiltered data
    const fullCompMap: Record<string, { matches: number; wins: number; draws: number; losses: number; gf: number; ga: number }> = {};
    allMatchesUnfiltered.forEach((m: any) => {
      const comp = m.competition || 'Unknown';
      if (!fullCompMap[comp]) fullCompMap[comp] = { matches: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 };
      fullCompMap[comp].matches++;
      fullCompMap[comp].gf += m.goals_for;
      fullCompMap[comp].ga += m.goals_against;
      if (m.goals_for > m.goals_against) fullCompMap[comp].wins++;
      else if (m.goals_for === m.goals_against) fullCompMap[comp].draws++;
      else fullCompMap[comp].losses++;
    });

    // Filter by competition if specified
    const allMatches = (competitionFilter && competitionFilter !== 'All')
      ? allMatchesUnfiltered.filter((m: any) => m.competition === competitionFilter)
      : allMatchesUnfiltered;

    const matchIds = allMatches.map((m: any) => m.id);
    let allPlayerStats: any[] = [];
    if (matchIds.length > 0) {
      const matchPlaceholders = matchIds.map(() => '?').join(',');
      allPlayerStats = await db.all(
        `SELECT mps.*, p.name, p.position, p.birth_date, p.secondary_positions FROM match_player_stats mps
         JOIN players p ON mps.player_id = p.id
         WHERE mps.match_id IN (${matchPlaceholders})`,
        ...matchIds) as any[];
    }

    // Get trophies tied to seasons
    let allTrophies = await db.all(
      `SELECT st.*, s.name as season_name FROM season_trophies st
       JOIN seasons s ON st.season_id = s.id
       WHERE st.season_id IN (${placeholders})`,
      ...seasonIds) as any[];

    // Also get standalone trophies (no season_id) that belong to this team's seasons
    const seasonNames = new Set(seasons.map((s: any) => seasonYearToken(s.name || '')).filter(Boolean));
    const standaloneTrophies = (await db.all(
      `SELECT *, season_label as season_name FROM season_trophies WHERE season_id IS NULL`
    ) as any[]).filter((t: any) => t.season_label && seasonNames.has(seasonYearToken(t.season_label)));
    allTrophies = [...allTrophies, ...standaloneTrophies];

    // Filter trophies by competition if specified
    if (competitionFilter && competitionFilter !== 'All') {
      allTrophies = allTrophies.filter((t: any) => t.competition === competitionFilter);
    }

    // Aggregate stats
    const totalMatches = allMatches.length;
    const wins = allMatches.filter((m: any) => m.goals_for > m.goals_against).length;
    const draws = allMatches.filter((m: any) => m.goals_for === m.goals_against).length;
    const losses = allMatches.filter((m: any) => m.goals_for < m.goals_against).length;
    const goalsFor = allMatches.reduce((acc: number, m: any) => acc + m.goals_for, 0);
    const goalsAgainst = allMatches.reduce((acc: number, m: any) => acc + m.goals_against, 0);
    const cleanSheets = allMatches.filter((m: any) => m.goals_against === 0).length;
    const totalPenaltiesWon = allMatches.reduce((acc: number, m: any) => acc + (m.penalties_won || 0), 0);
    const totalPenaltiesScored = allMatches.reduce((acc: number, m: any) => acc + (m.penalties_scored || 0), 0);
    const totalOwnGoals = allMatches.reduce((acc: number, m: any) => acc + (m.own_goals || 0), 0);

    // Advanced stats with per-stat counters (only count matches where stat is non-zero)
    let totalPossession = 0, countPossession = 0;
    let totalXg = 0, countXg = 0;
    let totalOppda = 0, countOppda = 0;
    let totalShotConv = 0, countShotConv = 0;
    let totalShots = 0, totalShotsOnTarget = 0;
    let totalCorners = 0, countCorners = 0;
    let totalFouls = 0, totalOffsides = 0;
    let totalClearCutChances = 0, countClearCutChances = 0;
    let totalPassAccuracy = 0, countPassAccuracy = 0;
    let totalWoodwork = 0, countWoodwork = 0;
    let totalFinalThirdPasses = 0, countFinalThirdPasses = 0;
    let totalCrossesCompleted = 0, totalCrossesTotal = 0;
    let advancedMatchCount = 0;
    let advancedGoalsFor = 0;

    allMatches.forEach((m: any) => {
      if (m.has_advanced_stats && m.has_advanced_stats !== 0) {
        advancedMatchCount++;
        advancedGoalsFor += m.goals_for;
        totalFouls += (m.fouls || 0);
        totalOffsides += (m.offsides || 0);
        if (m.total_shots) { totalShots += m.total_shots; }
        if (m.shots_on_target) { totalShotsOnTarget += m.shots_on_target; }
        if (m.crosses_completed) { totalCrossesCompleted += m.crosses_completed; }
        if (m.crosses_total) { totalCrossesTotal += m.crosses_total; }
        if (m.possession) { totalPossession += m.possession; countPossession++; }
        if (m.xg) { totalXg += m.xg; countXg++; }
        if (m.oppda) { totalOppda += m.oppda; countOppda++; }
        if (m.shot_conversion) { totalShotConv += m.shot_conversion; countShotConv++; }
        if (m.corners) { totalCorners += m.corners; countCorners++; }
        if (m.clear_cut_chances) { totalClearCutChances += m.clear_cut_chances; countClearCutChances++; }
        if (m.pass_accuracy) { totalPassAccuracy += m.pass_accuracy; countPassAccuracy++; }
        if (m.woodwork) { totalWoodwork += m.woodwork; countWoodwork++; }
        if (m.final_third_passes) { totalFinalThirdPasses += m.final_third_passes; countFinalThirdPasses++; }
      }
    });

    const avgPossession = countPossession > 0 ? totalPossession / countPossession : 0;
    const avgXg = countXg > 0 ? totalXg / countXg : 0;
    const avgOppda = countOppda > 0 ? totalOppda / countOppda : 0;
    const avgPassAccuracy = countPassAccuracy > 0 ? totalPassAccuracy / countPassAccuracy : 0;
    const shotConversion = totalShots > 0 ? (advancedGoalsFor / totalShots) * 100 : 0;
    const shotsOnTargetPct = totalShots > 0 ? (totalShotsOnTarget / totalShots) * 100 : 0;
    const crossingAccuracy = totalCrossesTotal > 0 ? (totalCrossesCompleted / totalCrossesTotal) * 100 : 0;

    // Player all-time stats
    const playerMap: Record<string, { name: string; playerId: number | null; position: string | null; secondary_positions: string | null; birth_date: string | null; goals: number; assists: number; matches: number; totalRating: number; ratedMatches: number }> = {};
    allPlayerStats.forEach((s: any) => {
      if (!playerMap[s.name]) playerMap[s.name] = { name: s.name, playerId: s.player_id ?? null, position: s.position || null, secondary_positions: s.secondary_positions || null, birth_date: s.birth_date || null, goals: 0, assists: 0, matches: 0, totalRating: 0, ratedMatches: 0 };
      if (s.position && !playerMap[s.name].position) playerMap[s.name].position = s.position;
      if (s.player_id != null && playerMap[s.name].playerId == null) playerMap[s.name].playerId = s.player_id;
      playerMap[s.name].goals += s.goals;
      playerMap[s.name].assists += s.assists;
      playerMap[s.name].matches += 1;
      if (s.rating > 0) {
        playerMap[s.name].totalRating += s.rating;
        playerMap[s.name].ratedMatches += 1;
      }
    });
    // Look up transfer counts + the manual youth-academy flag per player so the
    // client can flag missing transfer history and badge academy products.
    const transferCountMap: Record<number, { total: number; youth: number }> = {};
    const youthFlagMap: Record<number, boolean> = {};
    try {
      const playerIds = Object.values(playerMap).map(p => p.playerId).filter((id): id is number => id != null);
      if (playerIds.length > 0) {
        const tPlaceholders = playerIds.map(() => '?').join(',');
        const tRows = await db.all(
          `SELECT player_id, transfer_type FROM player_transfers WHERE player_id IN (${tPlaceholders})`,
          ...playerIds
        ) as any[];
        tRows.forEach((r: any) => {
          if (!transferCountMap[r.player_id]) transferCountMap[r.player_id] = { total: 0, youth: 0 };
          transferCountMap[r.player_id].total += 1;
          if (r.transfer_type === 'Youth') transferCountMap[r.player_id].youth += 1;
        });
        try {
          const yRows = await db.all(`SELECT id, is_youth FROM players WHERE id IN (${tPlaceholders})`, ...playerIds) as any[];
          yRows.forEach((r: any) => { if (Number(r.is_youth) > 0) youthFlagMap[r.id] = true; });
        } catch {}
      }
    } catch {}
    const players = Object.values(playerMap).map(p => {
      const tc = p.playerId != null ? transferCountMap[p.playerId] : null;
      return {
        ...p,
        avgRating: p.ratedMatches > 0 ? Number((p.totalRating / p.ratedMatches).toFixed(2)) : 0,
        transferCount: tc?.total || 0,
        isYouth: (tc?.youth || 0) > 0 || (p.playerId != null && !!youthFlagMap[p.playerId]),
      };
    }).sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists));

    // Fetch all transfers for financial calculations
    let allTransfers: any[] = [];
    try {
      if (seasonIds.length > 0) {
        allTransfers = await db.all(
          `SELECT pt.*, p.name as player_name FROM player_transfers pt JOIN players p ON pt.player_id = p.id WHERE pt.season_id IN (${placeholders})`,
          ...seasonIds
        ) as any[];
      }
    } catch {}

    // Per-season summary
    const seasonSummaries = seasons.map((s: any) => {
      const sMatches = allMatches.filter(m => m.season_id === s.id);
      const sWins = sMatches.filter(m => m.goals_for > m.goals_against).length;
      const sDraws = sMatches.filter(m => m.goals_for === m.goals_against).length;
      const sLosses = sMatches.filter(m => m.goals_for < m.goals_against).length;
      const sGF = sMatches.reduce((acc, m) => acc + m.goals_for, 0);
      const sGA = sMatches.reduce((acc, m) => acc + m.goals_against, 0);
      const sCleanSheets = sMatches.filter(m => m.goals_against === 0).length;
      const sWinRate = sMatches.length > 0 ? (sWins / sMatches.length) * 100 : 0;
      const sTrophies = allTrophies.filter(t => t.season_id === s.id);
      const sLeagueMatches = sMatches.filter(m => m.competition === s.league_name);
      const sLeagueWins = sLeagueMatches.filter(m => m.goals_for > m.goals_against).length;
      const sLeagueDraws = sLeagueMatches.filter(m => m.goals_for === m.goals_against).length;
      const sLeagueLosses = sLeagueMatches.filter(m => m.goals_for < m.goals_against).length;
      const sLeagueGF = sLeagueMatches.reduce((a, m) => a + m.goals_for, 0);
      const sLeagueGA = sLeagueMatches.reduce((a, m) => a + m.goals_against, 0);
      const sLeaguePoints = sLeagueWins * 3 + sLeagueDraws;
      const sLeaguePPM = sLeagueMatches.length > 0 ? sLeaguePoints / sLeagueMatches.length : 0;
      // Per-season advanced stats
      const sAdv = sMatches.filter(m => m.has_advanced_stats !== 0);
      const sAdvCount = sAdv.length;
      let sTotPos = 0, sCntPos = 0, sTotXg = 0, sCntXg = 0, sTotOppda = 0, sCntOppda = 0;
      let sTotPass = 0, sCntPass = 0, sTotShots = 0, sTotSOT = 0;
      let sTotCorners = 0, sCntCorners = 0, sTotClear = 0, sCntClear = 0, sTotFinal = 0;
      let sTotFouls = 0, sTotOffsides = 0, sTotWood = 0, sCntWood = 0;
      let sTotCrossC = 0, sTotCrossT = 0;
      let sAdvGF = 0;
      // Penalties and own goals come from all matches (not just advanced)
      let sPenScored = 0, sPenWon = 0, sOwnGoals = 0;
      for (const m of sMatches) {
        sPenScored += m.penalties_scored || 0;
        sPenWon += m.penalties_won || 0;
        sOwnGoals += m.own_goals || 0;
      }
      for (const m of sAdv) {
        sAdvGF += m.goals_for;
        if (m.possession) { sTotPos += m.possession; sCntPos++; }
        if (m.xg) { sTotXg += m.xg; sCntXg++; }
        if (m.oppda) { sTotOppda += m.oppda; sCntOppda++; }
        if (m.pass_accuracy) { sTotPass += m.pass_accuracy; sCntPass++; }
        sTotShots += m.total_shots || 0;
        sTotSOT += m.shots_on_target || 0;
        if (m.corners != null) { sTotCorners += m.corners; sCntCorners++; }
        if (m.clear_cut_chances != null) { sTotClear += m.clear_cut_chances; sCntClear++; }
        sTotFinal += m.final_third_passes || 0;
        sTotFouls += m.fouls || 0;
        sTotOffsides += m.offsides || 0;
        if (m.woodwork != null) { sTotWood += m.woodwork; sCntWood++; }
        sTotCrossC += m.crosses_completed || 0;
        sTotCrossT += m.crosses_total || 0;
      }
      const advStats: any = {
        penaltiesScored: sPenScored,
        penaltiesWon: sPenWon,
        penaltyConversion: sPenWon > 0 ? (sPenScored / sPenWon) * 100 : null,
        ownGoals: sOwnGoals,
      };
      if (sAdvCount > 0) {
        advStats.possession = sCntPos > 0 ? sTotPos / sCntPos : null;
        advStats.xg = sCntXg > 0 ? sTotXg / sCntXg : null;
        advStats.oppda = sCntOppda > 0 ? sTotOppda / sCntOppda : null;
        advStats.passAccuracy = sCntPass > 0 ? sTotPass / sCntPass : null;
        advStats.shotConversion = sTotShots > 0 ? (sAdvGF / sTotShots) * 100 : null;
        advStats.shotsOnTargetPct = sTotShots > 0 ? (sTotSOT / sTotShots) * 100 : null;
        advStats.crossingAccuracy = sTotCrossT > 0 ? (sTotCrossC / sTotCrossT) * 100 : null;
        advStats.shotsPerMatch = sTotShots / sAdvCount;
        advStats.shotsOnTargetPerMatch = sTotSOT / sAdvCount;
        advStats.cornersPerMatch = sCntCorners > 0 ? sTotCorners / sCntCorners : null;
        advStats.clearCutChancesPerMatch = sCntClear > 0 ? sTotClear / sCntClear : null;
        advStats.finalThirdPassesPerMatch = sTotFinal / sAdvCount;
        advStats.foulsPerMatch = sTotFouls / sAdvCount;
        advStats.offsidesPerMatch = sTotOffsides / sAdvCount;
        advStats.woodworkPerMatch = sCntWood > 0 ? sTotWood / sCntWood : null;
      }
      // Transfer finances for this season
      const sTransfers = allTransfers.filter(t => t.season_id === s.id);
      const sSpent = sTransfers.filter(t => ['Bought', 'Loan'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
      const sReceived = sTransfers.filter(t => ['Sold', 'Loan Out'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
      // Average squad age: use first match date of the season, unique players only
      const averageSquadAge = (() => {
        const sMatchIds = new Set(sMatches.map((m: any) => m.id));
        const firstDate = [...sMatches].sort((a: any, b: any) => (a.match_date || '').localeCompare(b.match_date || ''))[0]?.match_date;
        if (!firstDate) return null;
        const seenPlayerIds = new Set<number>();
        const ages: number[] = [];
        allPlayerStats.forEach((ps: any) => {
          if (!sMatchIds.has(ps.match_id)) return;
          if (seenPlayerIds.has(ps.player_id)) return;
          seenPlayerIds.add(ps.player_id);
          if (ps.birth_date) {
            ages.push(calculateAgeAtDate(ps.birth_date, firstDate));
          }
        });
        return ages.length > 0 ? Number((ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)) : null;
      })();
      return {
        id: s.id, name: s.name, matches: sMatches.length, wins: sWins, draws: sDraws, losses: sLosses,
        goalsFor: sGF, goalsAgainst: sGA, cleanSheets: sCleanSheets, winRate: sWinRate, trophies: sTrophies,
        advancedStats: advStats, advancedMatchCount: sAdvCount,
        league: {
          matches: sLeagueMatches.length,
          wins: sLeagueWins,
          draws: sLeagueDraws,
          losses: sLeagueLosses,
          goalsFor: sLeagueGF,
          goalsAgainst: sLeagueGA,
          points: sLeaguePoints,
          pointsPerMatch: sLeaguePPM,
          projectedPoints: Math.round(sLeaguePPM * ((LEAGUE_FORMATS as any)[s.league_name]?.totalMatches || 36)),
        },
        finances: (sSpent > 0 || sReceived > 0) ? { spent: sSpent, received: sReceived, net: sReceived - sSpent } : null,
        averageSquadAge,
      };
    });

    // Top opponents
    const oppMap: Record<string, { name: string; matches: number; wins: number; draws: number; losses: number; gf: number; ga: number }> = {};
    allMatches.forEach((m: any) => {
      if (!oppMap[m.opponent]) oppMap[m.opponent] = { name: m.opponent, matches: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 };
      oppMap[m.opponent].matches++;
      oppMap[m.opponent].gf += m.goals_for;
      oppMap[m.opponent].ga += m.goals_against;
      if (m.goals_for > m.goals_against) oppMap[m.opponent].wins++;
      else if (m.goals_for === m.goals_against) oppMap[m.opponent].draws++;
      else oppMap[m.opponent].losses++;
    });
    const opponents = Object.values(oppMap).sort((a, b) => b.matches - a.matches);

    // Build season_id → league_name lookup for dynamic league filtering
    const seasonLeagueMap = new Map<number, string>();
    for (const s of seasons) {
      if (s.league_name) seasonLeagueMap.set(s.id, s.league_name);
    }
    const isLeagueMatch = (m: any) => seasonLeagueMap.get(m.season_id) === m.competition;

    // Calculate all-time best streaks across all seasons
    // Sort matches by date for correct streak calculation
    const sortedMatches = [...allMatches].sort((a: any, b: any) => {
      if (a.match_date && b.match_date) return a.match_date.localeCompare(b.match_date);
      return a.id - b.id;
    });

    // Win streak
    let bestWinStreak = 0, currWinStreak = 0;
    let bestWinStreakMatches: any[] = [], currWinStreakMatches: any[] = [];
    // League win streak
    let bestLeagueWinStreak = 0, currLeagueWinStreak = 0;
    let bestLeagueWinStreakMatches: any[] = [], currLeagueWinStreakMatches: any[] = [];
    // Clean sheet streak
    let bestCSStreak = 0, currCSStreak = 0;
    let bestCSStreakMatches: any[] = [], currCSStreakMatches: any[] = [];
    // Unbeaten streak
    let bestUnbeatenStreak = 0, currUnbeatenStreak = 0;
    let bestUnbeatenStreakMatches: any[] = [], currUnbeatenStreakMatches: any[] = [];
    // Scoring streak (at least 1 goal per match)
    let bestScoringRun = 0, currScoringRun = 0;
    let bestScoringRunMatches: any[] = [], currScoringRunMatches: any[] = [];

    sortedMatches.forEach((m: any) => {
      const info = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against };

      // Win streak
      if (m.goals_for > m.goals_against) {
        currWinStreak++; currWinStreakMatches.push(info);
        if (currWinStreak > bestWinStreak) { bestWinStreak = currWinStreak; bestWinStreakMatches = [...currWinStreakMatches]; }
      } else { currWinStreak = 0; currWinStreakMatches = []; }

      // League win streak
      if (isLeagueMatch(m)) {
        if (m.goals_for > m.goals_against) {
          currLeagueWinStreak++; currLeagueWinStreakMatches.push(info);
          if (currLeagueWinStreak > bestLeagueWinStreak) { bestLeagueWinStreak = currLeagueWinStreak; bestLeagueWinStreakMatches = [...currLeagueWinStreakMatches]; }
        } else { currLeagueWinStreak = 0; currLeagueWinStreakMatches = []; }
      }

      // Clean sheet streak
      if (m.goals_against === 0) {
        currCSStreak++; currCSStreakMatches.push(info);
        if (currCSStreak > bestCSStreak) { bestCSStreak = currCSStreak; bestCSStreakMatches = [...currCSStreakMatches]; }
      } else { currCSStreak = 0; currCSStreakMatches = []; }

      // Unbeaten streak
      if (m.goals_for >= m.goals_against) {
        currUnbeatenStreak++; currUnbeatenStreakMatches.push(info);
        if (currUnbeatenStreak > bestUnbeatenStreak) { bestUnbeatenStreak = currUnbeatenStreak; bestUnbeatenStreakMatches = [...currUnbeatenStreakMatches]; }
      } else { currUnbeatenStreak = 0; currUnbeatenStreakMatches = []; }

      // Scoring run (at least 1 goal scored)
      if (m.goals_for > 0) {
        currScoringRun++; currScoringRunMatches.push(info);
        if (currScoringRun > bestScoringRun) { bestScoringRun = currScoringRun; bestScoringRunMatches = [...currScoringRunMatches]; }
      } else { currScoringRun = 0; currScoringRunMatches = []; }
    });

    // Player scoring streak (all-time best)
    const allTimePlayerMap = new Map<number, string>();
    allPlayerStats.forEach((ps: any) => {
      if (!allTimePlayerMap.has(ps.player_id)) allTimePlayerMap.set(ps.player_id, ps.name);
    });

    const scoringStreaks = new Map<number, { current: number; currentGoals: number; max: number; maxGoals: number; currentList: any[]; maxList: any[] }>();
    sortedMatches.forEach((m: any) => {
      const playersInMatch = allPlayerStats.filter((ps: any) => ps.match_id === m.id);
      const info = { id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition, goals_for: m.goals_for, goals_against: m.goals_against };
      allTimePlayerMap.forEach((name, pid) => {
        if (!scoringStreaks.has(pid)) scoringStreaks.set(pid, { current: 0, currentGoals: 0, max: 0, maxGoals: 0, currentList: [], maxList: [] });
        const s = scoringStreaks.get(pid)!;
        const stat = playersInMatch.find((ps: any) => ps.player_id === pid);
        // If player didn't appear in this match, don't change streak (carry it forward)
        if (!stat) return;
        if (stat.goals > 0) {
          s.current++; s.currentGoals += stat.goals;
          s.currentList.push({ ...info, goals: stat.goals });
          if (s.current > s.max) { s.max = s.current; s.maxGoals = s.currentGoals; s.maxList = [...s.currentList]; }
        } else {
          // Player played but didn't score — reset
          s.current = 0; s.currentGoals = 0; s.currentList = [];
        }
      });
    });

    let bestScoringStreak: any = null;
    let bestScoringStreakMax = 0;
    scoringStreaks.forEach((s, pid) => {
      if (s.max > bestScoringStreakMax) {
        bestScoringStreakMax = s.max;
        bestScoringStreak = { name: allTimePlayerMap.get(pid), maxMatches: s.max, maxGoals: s.maxGoals, matches: s.maxList };
      }
    });

    // Add shirt numbers from hall_of_fame to players
    let playerShirtMap: Record<string, number> = {};
    try {
      const hofShirts = await db.all('SELECT player_name, shirt_number FROM hall_of_fame WHERE team_name = ? AND shirt_number IS NOT NULL', teamName) as any[];
      hofShirts.forEach((h: any) => { if (h.player_name && !(h.player_name in playerShirtMap)) playerShirtMap[h.player_name] = h.shirt_number; });
    } catch {}
    const playersWithExtras = players.map(p => ({ ...p, shirtNumber: playerShirtMap[p.name] ?? null }));

    // All-time stadium records
    const stadiumRecordMap: Record<string, { wins: number; draws: number; losses: number; gf: number; ga: number; cleanSheets: number; matchList: any[] }> = {};
    allMatches.forEach((m: any) => {
      if (!m.stadium) return;
      if (!stadiumRecordMap[m.stadium]) stadiumRecordMap[m.stadium] = { wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, cleanSheets: 0, matchList: [] };
      const s = stadiumRecordMap[m.stadium];
      s.gf += m.goals_for; s.ga += m.goals_against;
      if (m.goals_against === 0) s.cleanSheets++;
      if (m.goals_for > m.goals_against) s.wins++;
      else if (m.goals_for === m.goals_against) s.draws++;
      else s.losses++;
      s.matchList.push({ id: m.id, opponent: m.opponent, match_date: m.match_date, goals_for: m.goals_for, goals_against: m.goals_against, venue: m.venue, competition: m.competition });
    });
    // Win streaks per stadium
    const stadiumWinStreaks: Record<string, number> = {};
    Object.entries(stadiumRecordMap).forEach(([name, data]) => {
      let best = 0, curr = 0;
      [...data.matchList].sort((a, b) => (a.match_date || '').localeCompare(b.match_date || '') || a.id - b.id).forEach(m => {
        if (m.goals_for > m.goals_against) { curr++; if (curr > best) best = curr; } else curr = 0;
      });
      stadiumWinStreaks[name] = best;
    });
    const allTimeStadiumStats = Object.entries(stadiumRecordMap).map(([name, data]) => {
      const total = data.wins + data.draws + data.losses;
      const homeOnly = data.matchList.filter(m => m.venue === 'home');
      const homeMatches = homeOnly.length;
      const latestHomeDate = homeOnly.reduce((max, m) => (m.match_date && m.match_date > max ? m.match_date : max), '') || null;
      const earliestHomeDate = homeOnly.reduce((min, m) => {
        if (!m.match_date) return min;
        if (!min) return m.match_date;
        return m.match_date < min ? m.match_date : min;
      }, '' as string) || null;
      return { stadium: name, matches: total, wins: data.wins, draws: data.draws, losses: data.losses, goalsFor: data.gf, goalsAgainst: data.ga, cleanSheets: data.cleanSheets, winRate: total > 0 ? Number(((data.wins / total) * 100).toFixed(1)) : 0, bestWinStreak: stadiumWinStreaks[name] || 0, homeMatches, latestHomeDate, earliestHomeDate };
    }).sort((a, b) => b.matches - a.matches);
    // Away stadium performance
    const awayStadiumPerformance = Object.entries(stadiumRecordMap).map(([name, data]) => {
      const am = data.matchList.filter(m => m.venue === 'away');
      if (am.length < 2) return null;
      const w = am.filter(m => m.goals_for > m.goals_against).length;
      const d = am.filter(m => m.goals_for === m.goals_against).length;
      const l = am.filter(m => m.goals_for < m.goals_against).length;
      return { stadium: name, matches: am.length, wins: w, draws: d, losses: l, goalsFor: am.reduce((s, m) => s + m.goals_for, 0), goalsAgainst: am.reduce((s, m) => s + m.goals_against, 0), winRate: Number(((w / am.length) * 100).toFixed(1)), bestWinStreak: stadiumWinStreaks[name] || 0 };
    }).filter(Boolean).sort((a: any, b: any) => b.matches - a.matches);

    res.json({
      teamName,
      competitionFilter: competitionFilter || 'All',
      seasons: seasonSummaries,
      totalSeasons: seasons.length,
      latestMatchDate: allMatches.reduce((max: string | null, m: any) => m.match_date && m.match_date > (max || '') ? m.match_date : max, null),
      record: { totalMatches, wins, draws, losses, goalsFor, goalsAgainst, cleanSheets, winRate: totalMatches > 0 ? (wins / totalMatches * 100) : 0 },
      stats: {
        avgPossession, avgXg, avgOppda, shotConversion, shotsOnTargetPct, avgPassAccuracy, crossingAccuracy,
        totalShots, totalShotsOnTarget, totalCorners, totalFouls, totalOffsides,
        totalClearCutChances, totalWoodwork, totalFinalThirdPasses, totalOwnGoals,
        totalPenaltiesWon, totalPenaltiesScored, totalCrossesCompleted, totalCrossesTotal,
        advancedMatchCount,
        // Per-stat counts for transparency
        countCorners, countClearCutChances, countWoodwork,
      },
      trophies: allTrophies,
      topPlayers: playersWithExtras,
      competitionBreakdown: fullCompMap,
      opponents,
      transferFinances: (() => {
        const totalSpent = allTransfers.filter(t => ['Bought', 'Loan'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
        const totalReceived = allTransfers.filter(t => ['Sold', 'Loan Out'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
        return (totalSpent > 0 || totalReceived > 0) ? { spent: totalSpent, received: totalReceived, net: totalReceived - totalSpent } : null;
      })(),
      allTimeStreaks: {
        bestWinStreak, bestWinStreakMatches,
        bestLeagueWinStreak, bestLeagueWinStreakMatches,
        bestCleanSheetStreak: bestCSStreak, bestCleanSheetStreakMatches: bestCSStreakMatches,
        bestUnbeatenStreak, bestUnbeatenStreakMatches,
        bestScoringRun, bestScoringRunMatches,
        bestScoringStreak,
        // Current active streaks across all seasons
        currentWinStreak: currWinStreak, currentWinStreakMatches: currWinStreakMatches,
        currentLeagueWinStreak: currLeagueWinStreak, currentLeagueWinStreakMatches: currLeagueWinStreakMatches,
        currentCleanSheetStreak: currCSStreak, currentCleanSheetStreakMatches: currCSStreakMatches,
        currentUnbeatenStreak: currUnbeatenStreak, currentUnbeatenStreakMatches: currUnbeatenStreakMatches,
        currentScoringRun: currScoringRun, currentScoringRunMatches: currScoringRunMatches,
      },
      stadiumRecords: { allStadiums: allTimeStadiumStats, awayPerformance: awayStadiumPerformance },
    });
  } catch (error: any) {
    console.error('Error getting team overview:', error);
    res.status(500).json({ error: error.message });
  }
});

// Rival Team Tracker - Cross-season rival analysis
app.get('/api/teams/:teamName/rivals', async (req, res) => {
  const teamName = req.params.teamName;
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;
  try {
    const seasons = saveId
      ? await db.all('SELECT s.id FROM seasons s JOIN tenures t ON s.tenure_id = t.id WHERE t.team_name = ? AND t.save_id = ?', teamName, saveId) as any[]
      : await db.all('SELECT id FROM seasons WHERE team_name = ?', teamName) as any[];
    if (seasons.length === 0) return res.json({ rivals: [] });

    const seasonIds = seasons.map((s: any) => s.id);
    const placeholders = seasonIds.map(() => '?').join(',');
    const allMatches = await db.all(
      `SELECT m.*, s.name as season_name FROM matches m
       JOIN seasons s ON m.season_id = s.id
       WHERE m.season_id IN (${placeholders})
       ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC`,
      ...seasonIds) as any[];

    // Aggregate by opponent
    const oppMap: Record<string, {
      name: string; matches: any[]; wins: number; draws: number; losses: number;
      goalsFor: number; goalsAgainst: number; seasons: Set<string>;
      biggestWin: any | null; biggestLoss: any | null;
      currentStreak: { type: string; count: number }; bestWinStreak: number; bestWinStreakMatches: any[];
      homeRecord: { w: number; d: number; l: number }; awayRecord: { w: number; d: number; l: number };
    }> = {};

    allMatches.forEach((m: any) => {
      if (!oppMap[m.opponent]) {
        oppMap[m.opponent] = {
          name: m.opponent, matches: [], wins: 0, draws: 0, losses: 0,
          goalsFor: 0, goalsAgainst: 0, seasons: new Set(),
          biggestWin: null, biggestLoss: null,
          currentStreak: { type: '', count: 0 }, bestWinStreak: 0, bestWinStreakMatches: [],
          homeRecord: { w: 0, d: 0, l: 0 }, awayRecord: { w: 0, d: 0, l: 0 },
        };
      }
      const opp = oppMap[m.opponent];
      const matchInfo = {
        id: m.id, opponent: m.opponent, match_date: m.match_date, competition: m.competition,
        goals_for: m.goals_for, goals_against: m.goals_against, venue: m.venue, season_name: m.season_name,
      };
      opp.matches.push(matchInfo);
      opp.goalsFor += m.goals_for;
      opp.goalsAgainst += m.goals_against;
      opp.seasons.add(m.season_name);

      const diff = m.goals_for - m.goals_against;
      if (diff > 0) {
        opp.wins++;
        if (m.venue === 'home') opp.homeRecord.w++; else if (m.venue === 'away') opp.awayRecord.w++;
        if (!opp.biggestWin || diff > (opp.biggestWin.goals_for - opp.biggestWin.goals_against)) opp.biggestWin = matchInfo;
      } else if (diff === 0) {
        opp.draws++;
        if (m.venue === 'home') opp.homeRecord.d++; else if (m.venue === 'away') opp.awayRecord.d++;
      } else {
        opp.losses++;
        if (m.venue === 'home') opp.homeRecord.l++; else if (m.venue === 'away') opp.awayRecord.l++;
        if (!opp.biggestLoss || diff < (opp.biggestLoss.goals_for - opp.biggestLoss.goals_against)) opp.biggestLoss = matchInfo;
      }
    });

    // Calculate streaks per opponent
    for (const opp of Object.values(oppMap)) {
      let currWin = 0, bestWin = 0, bestWinList: any[] = [], currWinList: any[] = [];
      let lastResult = '';
      let streakCount = 0;

      opp.matches.forEach(m => {
        const result = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
        if (result === lastResult) { streakCount++; } else { lastResult = result; streakCount = 1; }

        if (result === 'W') {
          currWin++; currWinList.push(m);
          if (currWin > bestWin) { bestWin = currWin; bestWinList = [...currWinList]; }
        } else { currWin = 0; currWinList = []; }
      });

      opp.bestWinStreak = bestWin;
      opp.bestWinStreakMatches = bestWinList;
      opp.currentStreak = { type: lastResult, count: streakCount };
    }

    // Calculate rival score: weighted formula that considers match count, loss rate, competitiveness
    const rivals = Object.values(oppMap)
      .filter(o => o.matches.length >= 3) // Minimum 3 matches to qualify
      .map(o => {
        const total = o.matches.length;
        const lossRate = o.losses / total;
        const drawRate = o.draws / total;
        const competitiveness = (o.losses + o.draws) / total; // How hard they are to beat
        const avgGoalDiff = (o.goalsFor - o.goalsAgainst) / total;
        // Rival score: higher = tougher rival
        // Match weight: log scale so 20 matches isn't 10x more than 2
        const matchWeight = Math.log2(total + 1);
        // Competitiveness: loss rate matters most, draws also count
        const difficultyScore = (lossRate * 3 + drawRate) * 25;
        // Close matches (small avg goal diff) = more rivalry
        const closenessScore = Math.max(0, 10 - Math.abs(avgGoalDiff) * 3);
        // Frequency across seasons
        const seasonSpread = Math.min(o.seasons.size / Math.max(seasons.length, 1), 1) * 10;
        const rivalScore = (difficultyScore + closenessScore + seasonSpread) * matchWeight;

        return {
          name: o.name,
          matches: total,
          wins: o.wins, draws: o.draws, losses: o.losses,
          goalsFor: o.goalsFor, goalsAgainst: o.goalsAgainst,
          winRate: total > 0 ? (o.wins / total * 100) : 0,
          seasons: [...o.seasons],
          biggestWin: o.biggestWin, biggestLoss: o.biggestLoss,
          currentStreak: o.currentStreak,
          bestWinStreak: o.bestWinStreak, bestWinStreakMatches: o.bestWinStreakMatches,
          homeRecord: o.homeRecord, awayRecord: o.awayRecord,
          rivalScore: Number(rivalScore.toFixed(1)),
          matchHistory: o.matches.slice(-10), // Last 10 matches
        };
      })
      .sort((a, b) => {
        // Sort by matches played first, then by loss rate (how tough they are)
        if (b.matches !== a.matches) return b.matches - a.matches;
        // Same matches: sort by losses (more losses = tougher rival)
        if (b.losses !== a.losses) return b.losses - a.losses;
        return b.rivalScore - a.rivalScore;
      });

    res.json({ rivals });
  } catch (error: any) {
    console.error('Error getting rival teams:', error);
    res.status(500).json({ error: error.message });
  }
});

// Clutch Player stats - cross-season and per-season
app.get('/api/teams/:teamName/clutch-players', async (req, res) => {
  const teamName = req.params.teamName;
  const seasonId = req.query.seasonId as string | undefined;
  const competition = req.query.competition as string | undefined;

  try {
    let matchQuery: string;
    let matchParams: any[];

    if (seasonId) {
      matchQuery = `SELECT m.*, s.name as season_name FROM matches m JOIN seasons s ON m.season_id = s.id WHERE m.season_id = ?`;
      matchParams = [seasonId];
      if (competition && competition !== 'All') {
        matchQuery += ' AND m.competition = ?';
        matchParams.push(competition);
      }
    } else {
      const seasons = await db.all('SELECT id FROM seasons WHERE team_name = ?', teamName) as any[];
      if (seasons.length === 0) return res.json({ clutchPlayers: [], lateGoals: [], winningGoals: [], bigGamePlayers: [] });
      const ids = seasons.map((s: any) => s.id);
      const ph = ids.map(() => '?').join(',');
      matchQuery = `SELECT m.*, s.name as season_name FROM matches m JOIN seasons s ON m.season_id = s.id WHERE m.season_id IN (${ph})`;
      matchParams = [...ids];
    }
    matchQuery += " ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC";
    const allMatches = await db.all(matchQuery, ...matchParams) as any[];
    if (allMatches.length === 0) return res.json({ clutchPlayers: [], lateGoals: [], winningGoals: [], bigGamePlayers: [] });

    const matchIds = allMatches.map((m: any) => m.id);
    const mPh = matchIds.map(() => '?').join(',');

    // Get all goal events with player info
    const goalEvents = await db.all(
      `SELECT mg.*, p.name as player_name, m.goals_for, m.goals_against, m.opponent, m.competition, m.match_date, m.venue
       FROM match_goals mg
       JOIN matches m ON mg.match_id = m.id
       JOIN players p ON mg.player_id = p.id
       WHERE mg.match_id IN (${mPh}) AND mg.is_own_goal = 0
       ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, mg.minute ASC`,
      ...matchIds) as any[];

    // Get player stats per match
    const playerMatchStats = await db.all(
      `SELECT mps.*, p.name FROM match_player_stats mps
       JOIN players p ON mps.player_id = p.id
       WHERE mps.match_id IN (${mPh})`,
      ...matchIds) as any[];

    // 1. Late goals (80+ minute)
    const lateGoalMap: Record<string, { name: string; goals: number; matches: Set<number>; details: any[] }> = {};
    goalEvents.filter(g => g.minute && g.minute >= 80).forEach((g: any) => {
      if (!lateGoalMap[g.player_name]) lateGoalMap[g.player_name] = { name: g.player_name, goals: 0, matches: new Set(), details: [] };
      lateGoalMap[g.player_name].goals++;
      lateGoalMap[g.player_name].matches.add(g.match_id);
      lateGoalMap[g.player_name].details.push({
        minute: g.minute, opponent: g.opponent, competition: g.competition, match_date: g.match_date,
        score: `${g.goals_for}-${g.goals_against}`,
      });
    });
    const lateGoals = Object.values(lateGoalMap)
      .map(p => ({ ...p, matches: p.matches.size }))
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 10);

    // 2. Winning goals: goals that turned a draw into a win (goal that made the difference)
    // Group goals by match, find the goal that put the team ahead for the last time
    const matchGoalsMap: Record<number, any[]> = {};
    goalEvents.forEach((g: any) => {
      if (!matchGoalsMap[g.match_id]) matchGoalsMap[g.match_id] = [];
      matchGoalsMap[g.match_id].push(g);
    });

    const winningGoalMap: Record<string, { name: string; goals: number; details: any[] }> = {};
    allMatches.forEach((m: any) => {
      if (m.goals_for <= m.goals_against) return; // Only wins
      const goals = matchGoalsMap[m.id];
      if (!goals || goals.length === 0) return;
      // The "winning goal" is the one that made goals_for = goals_against + 1
      // Sort by minute, simulate the score progression
      const sorted = [...goals].sort((a, b) => (a.minute || 0) - (b.minute || 0));
      let runningScore = 0;
      let winningGoal: any = null;
      for (const g of sorted) {
        runningScore++;
        // This goal made it goals_against + 1 (the go-ahead goal that was never equalized)
        if (runningScore === m.goals_against + 1) {
          winningGoal = g;
          // Without opponent goal minutes, use the first time we reach ga+1
          break;
        }
      }
      if (winningGoal) {
        const name = winningGoal.player_name;
        if (!winningGoalMap[name]) winningGoalMap[name] = { name, goals: 0, details: [] };
        winningGoalMap[name].goals++;
        winningGoalMap[name].details.push({
          minute: winningGoal.minute, opponent: m.opponent, competition: m.competition,
          match_date: m.match_date, score: `${m.goals_for}-${m.goals_against}`,
        });
      }
    });
    const winningGoals = Object.values(winningGoalMap).sort((a, b) => b.goals - a.goals).slice(0, 10);

    // 3. Big game players: goals in cup/CL matches
    const bigGameComps = new Set(['Champions League', 'CL Qualifiers', 'State Cup', 'Toto Cup', 'Super Cup',
      'Europa League', 'Conference League', 'FA Cup', 'League Cup', 'Copa del Rey', 'DFB-Pokal', 'Coppa Italia', 'Coupe de France']);
    const bigGameGoalMap: Record<string, { name: string; goals: number; assists: number; matches: Set<number>; details: any[] }> = {};

    goalEvents.filter((g: any) => bigGameComps.has(g.competition)).forEach((g: any) => {
      if (!bigGameGoalMap[g.player_name]) bigGameGoalMap[g.player_name] = { name: g.player_name, goals: 0, assists: 0, matches: new Set(), details: [] };
      bigGameGoalMap[g.player_name].goals++;
      bigGameGoalMap[g.player_name].matches.add(g.match_id);
      bigGameGoalMap[g.player_name].details.push({
        minute: g.minute, opponent: g.opponent, competition: g.competition,
        match_date: g.match_date, score: `${g.goals_for}-${g.goals_against}`,
      });
    });
    // Also add assists in big games from player_match_stats
    playerMatchStats.filter((ps: any) => {
      const match = allMatches.find((m: any) => m.id === ps.match_id);
      return match && bigGameComps.has(match.competition) && ps.assists > 0;
    }).forEach((ps: any) => {
      if (!bigGameGoalMap[ps.name]) bigGameGoalMap[ps.name] = { name: ps.name, goals: 0, assists: 0, matches: new Set(), details: [] };
      bigGameGoalMap[ps.name].assists += ps.assists;
      bigGameGoalMap[ps.name].matches.add(ps.match_id);
    });

    const bigGamePlayers = Object.values(bigGameGoalMap)
      .map(p => ({ ...p, matches: p.matches.size }))
      .sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists))
      .slice(0, 10);

    // 4. Overall clutch score per player — built from the FULL maps so a
    //    player who doesn't crack the top-10 in any single category can
    //    still rank high on the combined clutch score.
    const clutchMap: Record<string, { name: string; lateGoals: number; winningGoals: number; bigGameGoals: number }> = {};
    for (const p of Object.values(lateGoalMap)) {
      if (!clutchMap[p.name]) clutchMap[p.name] = { name: p.name, lateGoals: 0, winningGoals: 0, bigGameGoals: 0 };
      clutchMap[p.name].lateGoals = p.goals;
    }
    for (const p of Object.values(winningGoalMap)) {
      if (!clutchMap[p.name]) clutchMap[p.name] = { name: p.name, lateGoals: 0, winningGoals: 0, bigGameGoals: 0 };
      clutchMap[p.name].winningGoals = p.goals;
    }
    for (const p of Object.values(bigGameGoalMap)) {
      if (!clutchMap[p.name]) clutchMap[p.name] = { name: p.name, lateGoals: 0, winningGoals: 0, bigGameGoals: 0 };
      clutchMap[p.name].bigGameGoals = p.goals;
    }
    const clutchPlayers = Object.values(clutchMap)
      .map(p => ({
        ...p,
        clutchScore: p.lateGoals * 3 + p.winningGoals * 4 + p.bigGameGoals * 2,
      }))
      .sort((a, b) => b.clutchScore - a.clutchScore)
      .slice(0, 10);

    res.json({ clutchPlayers, lateGoals, winningGoals, bigGamePlayers });
  } catch (error: any) {
    console.error('Error getting clutch players:', error);
    res.status(500).json({ error: error.message });
  }
});

// Cross-season goal partnerships for a team
app.get('/api/teams/:teamName/goal-partnerships', async (req, res) => {
  const teamName = req.params.teamName;
  try {
    const seasons = await db.all('SELECT id FROM seasons WHERE team_name = ?', teamName) as any[];
    if (seasons.length === 0) return res.json({ partnerships: [] });
    const ids = seasons.map((s: any) => s.id);
    const ph = ids.map(() => '?').join(',');
    const partnerships = await db.all(
      `SELECT mg.player_id, mg.assist_player_id, p.name as scorer_name, ap.name as assister_name, COUNT(*) as count
       FROM match_goals mg
       JOIN matches m ON mg.match_id = m.id
       JOIN players p ON mg.player_id = p.id
       JOIN players ap ON mg.assist_player_id = ap.id
       WHERE m.season_id IN (${ph}) AND mg.is_own_goal = 0 AND mg.assist_player_id IS NOT NULL
       GROUP BY mg.player_id, mg.assist_player_id, p.name, ap.name ORDER BY count DESC`,
      ...ids) as any[];
    res.json({ partnerships });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Cross-season partnership detail (individual goals)
app.get('/api/teams/:teamName/goal-partnerships/:scorerId/:assisterId', async (req, res) => {
  const { teamName } = req.params;
  const scorerId = Number(req.params.scorerId);
  const assisterId = Number(req.params.assisterId);
  if (!Number.isFinite(scorerId) || !Number.isFinite(assisterId)) return res.status(400).json({ error: 'invalid scorerId or assisterId' });
  try {
    const seasons = await db.all('SELECT id FROM seasons WHERE team_name = ?', teamName) as any[];
    if (seasons.length === 0) return res.json({ matches: [] });
    const ids = seasons.map((s: any) => s.id);
    const ph = ids.map(() => '?').join(',');
    const matches = await db.all(
      `SELECT m.opponent, m.goals_for, m.goals_against, m.match_date, m.competition, mg.minute, s.name as season_name
       FROM match_goals mg
       JOIN matches m ON mg.match_id = m.id
       JOIN seasons s ON m.season_id = s.id
       WHERE m.season_id IN (${ph}) AND mg.player_id = ? AND mg.assist_player_id = ? AND mg.is_own_goal = 0
       ORDER BY m.match_date DESC, mg.minute ASC`,
      ...ids, scorerId, assisterId) as any[];
    res.json({ matches });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Goal partnerships for a season
app.get('/api/seasons/:id/goal-partnerships', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
  const competition = req.query.competition as string | undefined;
  try {
    let query = `
      SELECT mg.player_id, mg.assist_player_id, p.name as scorer_name, ap.name as assister_name, COUNT(*) as count
      FROM match_goals mg
      JOIN matches m ON mg.match_id = m.id
      JOIN players p ON mg.player_id = p.id
      JOIN players ap ON mg.assist_player_id = ap.id
      WHERE m.season_id = ? AND mg.is_own_goal = 0 AND mg.assist_player_id IS NOT NULL
    `;
    const params: any[] = [seasonId];
    if (competition && competition !== 'All') {
      query += ' AND m.competition = ?';
      params.push(competition);
    }
    query += ' GROUP BY mg.player_id, mg.assist_player_id, p.name, ap.name ORDER BY count DESC';
    const partnerships = await db.all(query, ...params);

    // Also get unassisted goals count
    let unassistedQuery = `
      SELECT p.name as scorer_name, COUNT(*) as count
      FROM match_goals mg
      JOIN matches m ON mg.match_id = m.id
      JOIN players p ON mg.player_id = p.id
      WHERE m.season_id = ? AND mg.is_own_goal = 0 AND mg.assist_player_id IS NULL
    `;
    const unassistedParams: any[] = [seasonId];
    if (competition && competition !== 'All') {
      unassistedQuery += ' AND m.competition = ?';
      unassistedParams.push(competition);
    }
    unassistedQuery += ' GROUP BY mg.player_id, p.name ORDER BY count DESC';
    const unassisted = await db.all(unassistedQuery, ...unassistedParams);

    res.json({ partnerships, unassisted });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Goal partnership match details
app.get('/api/seasons/:id/goal-partnerships/:scorerId/:assisterId', async (req, res) => {
  const { id: seasonId, scorerId, assisterId } = req.params;
  const competition = req.query.competition as string | undefined;
  try {
    let query = `
      SELECT m.id, m.opponent, m.goals_for, m.goals_against, m.match_date, m.competition, mg.minute
      FROM match_goals mg
      JOIN matches m ON mg.match_id = m.id
      WHERE m.season_id = ? AND mg.player_id = ? AND mg.assist_player_id = ? AND mg.is_own_goal = 0
    `;
    const params: any[] = [seasonId, scorerId, assisterId];
    if (competition && competition !== 'All') {
      query += ' AND m.competition = ?';
      params.push(competition);
    }
    query += ' ORDER BY m.match_date DESC, mg.minute ASC';
    const matches = await db.all(query, ...params);
    res.json({ matches });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Cross-season player comparison. Scoped to a single save when `saveId` is
// provided (recommended — without it the player's seasons from every save
// they ever appeared in get mixed together).
// Player Universe list — every player who has appeared in any tracked
// save's match. One row per player, keyed by name (players are global).
// Sorted by career goals descending so the most impactful names float
// to the top of the search. Excludes Hall-of-Fame-only entries (no
// tracked matches) so the list stays about players the user actually
// managed.
app.get('/api/players-universe', async (_req, res) => {
  try {
    const rows = await db.all(`
      SELECT p.id, p.name, p.position, p.shirt_number, p.nation, p.second_nation,
             p.fm_id, p.is_youth, p.retired,
             COUNT(DISTINCT mps.match_id) AS matches,
             SUM(mps.goals) AS goals, SUM(mps.assists) AS assists,
             AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) AS avg_rating,
             COUNT(DISTINCT t.save_id) AS saves,
             (CASE WHEN EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id) THEN 1 ELSE 0 END) AS has_photo
      FROM players p
      JOIN match_player_stats mps ON mps.player_id = p.id
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      JOIN tenures t ON s.tenure_id = t.id
      GROUP BY p.id
      HAVING COUNT(mps.id) > 0
      ORDER BY SUM(mps.goals) DESC, COUNT(DISTINCT mps.match_id) DESC, p.name ASC
    `) as any[];
    res.json({
      players: rows.map((r: any) => ({
        id: Number(r.id),
        name: String(r.name),
        position: r.position ?? null,
        shirt_number: r.shirt_number != null ? Number(r.shirt_number) : null,
        nation: r.nation ?? null,
        second_nation: r.second_nation ?? null,
        fm_id: r.fm_id ?? null,
        is_youth: Number(r.is_youth) > 0 ? 1 : 0,
        retired: Number(r.retired) === 1 ? 1 : 0,
        matches: Number(r.matches) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        avg_rating: r.avg_rating != null ? Number(Number(r.avg_rating).toFixed(2)) : null,
        saves: Number(r.saves) || 0,
        has_photo: !!r.has_photo,
      })),
    });
  } catch (e: any) {
    console.error('players-universe:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/players/:name/seasons', async (req, res) => {
  const playerName = decodeURIComponent(req.params.name);
  const saveId = req.query.saveId ? Number(req.query.saveId) : null;
  try {
    // Look up by the raw players.name first, but fall back to full_name
    // (the display override users type in the Edit Player sheet) so a
    // URL built from the display name still resolves. Player Universe
    // hands over p.name directly so this rarely fires there, but any
    // caller reading the sheet's title into the URL is covered too.
    const playerCols = 'SELECT id, position, secondary_positions, retired, birth_date, shirt_number, is_youth, alerts_muted, signed_from, transfer_type, transfer_fee, left_to, departure_type, departure_fee, fm_id, full_name, is_regen, nation, second_nation FROM players WHERE name = ?';
    const playerColsFullName = 'SELECT id, position, secondary_positions, retired, birth_date, shirt_number, is_youth, alerts_muted, signed_from, transfer_type, transfer_fee, left_to, departure_type, departure_fee, fm_id, full_name, is_regen, nation, second_nation FROM players WHERE full_name = ? LIMIT 1';
    let player = await db.get(playerCols, playerName) as any;
    if (!player) player = await db.get(playerColsFullName, playerName) as any;
    if (!player) {
      // Hall-of-Fame-only legends (real-world entries, no tracked matches) have
      // no players row yet. If the name exists in the Hall of Fame, materialise
      // a row so the profile is viewable + editable like any other player.
      const hofRow = await db.get('SELECT id FROM hall_of_fame WHERE player_name = ? LIMIT 1', playerName) as any;
      if (!hofRow) return res.status(404).json({ error: 'Player not found' });
      try {
        await db.run('INSERT INTO players (name) VALUES (?)', playerName);
      } catch (_) {
        // Unique constraint — concurrent request already created the row.
      }
      player = await db.get(playerCols, playerName) as any;
      if (!player) return res.status(404).json({ error: 'Player not found' });
    }

    // Save-scoped join via tenures so a player who's appeared in multiple
    // saves (same name, same player_id) only contributes the seasons
    // belonging to the active save.
    const saveScope = saveId
      ? 'JOIN tenures t ON s.tenure_id = t.id WHERE t.save_id = ? AND mps.player_id = ?'
      : 'WHERE mps.player_id = ?';
    const params = saveId ? [saveId, player.id] : [player.id];

    // Cross-save mode adds a save context per row so the client can label
    // "2025/26 Season" with the save it belongs to (two saves can share the
     // same season name). Single-save mode already knows the context and
     // skips the extra join to keep the query narrow.
    const seasonStats = await db.all(saveId != null ? `
      SELECT s.id as season_id, s.name as season_name,
        COUNT(DISTINCT mps.match_id) as matches,
        SUM(mps.goals) as goals, SUM(mps.assists) as assists,
        AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating,
        SUM(mps.yellow_cards) as yellow_cards, SUM(mps.red_cards) as red_cards
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${saveScope}
      GROUP BY s.id, s.name, s.created_at
      ORDER BY s.created_at ASC
    ` : `
      SELECT s.id as season_id, s.name as season_name,
        sv.id AS save_id, sv.name AS save_name,
        (SELECT team_name FROM tenures WHERE id = sv.current_tenure_id LIMIT 1) AS save_team_name,
        COUNT(DISTINCT mps.match_id) as matches,
        SUM(mps.goals) as goals, SUM(mps.assists) as assists,
        AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating,
        SUM(mps.yellow_cards) as yellow_cards, SUM(mps.red_cards) as red_cards
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      JOIN tenures t ON s.tenure_id = t.id
      JOIN saves sv ON t.save_id = sv.id
      WHERE mps.player_id = ?
      GROUP BY s.id, s.name, s.created_at, sv.id, sv.name, sv.current_tenure_id
      ORDER BY s.created_at ASC
    `, ...params);

    // Per-competition rollup for the profile's "By competition" panel.
    // Grouped by (competition, season) so the client can either sum
    // across every season (the default career view) or filter to one
    // season without a second round-trip. Same save-scoped join as the
    // seasons query so a shared player in another save's matches never
    // contributes here. NULL / empty competitions get lumped as
    // "Uncategorised" so the totals add up to the same career figures
    // the rest of the profile shows.
    const competitionStats = await db.all(`
      SELECT COALESCE(NULLIF(TRIM(m.competition), ''), 'Uncategorised') as competition,
        s.id as season_id, s.name as season_name,
        COUNT(DISTINCT mps.match_id) as matches,
        SUM(mps.goals) as goals, SUM(mps.assists) as assists,
        AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) as avg_rating
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${saveScope}
      GROUP BY COALESCE(NULLIF(TRIM(m.competition), ''), 'Uncategorised'), s.id, s.name
      ORDER BY SUM(mps.goals) DESC, COUNT(DISTINCT mps.match_id) DESC
    `, ...params);

    // Per-match rollups for the profile's extra panels (favourite opponents,
    // home/away split, discipline, best/worst games, longest scoring streak,
    // top hauls). Single query — everything below is computed in JS from the
    // same rows so we don't fan out. Save-scoped like the rest of the
    // endpoint; cross-save mode joins tenures + saves so every derived match
    // row can carry the save context the client uses to route match taps.
    const perMatchRows = await db.all(saveId != null ? `
      SELECT m.id as match_id, m.match_date, m.opponent, m.venue, m.goals_for, m.goals_against,
        COALESCE(NULLIF(TRIM(m.competition), ''), 'Uncategorised') as competition,
        s.id as season_id, s.name as season_name,
        mps.goals, mps.assists, mps.rating,
        mps.yellow_cards, mps.red_cards,
        NULL AS save_id, NULL AS save_name
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${saveScope}
      ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
    ` : `
      SELECT m.id as match_id, m.match_date, m.opponent, m.venue, m.goals_for, m.goals_against,
        COALESCE(NULLIF(TRIM(m.competition), ''), 'Uncategorised') as competition,
        s.id as season_id, s.name as season_name,
        mps.goals, mps.assists, mps.rating,
        mps.yellow_cards, mps.red_cards,
        t.save_id AS save_id, sv.name AS save_name
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      JOIN tenures t ON s.tenure_id = t.id
      JOIN saves sv ON t.save_id = sv.id
      WHERE mps.player_id = ?
      ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
    `, ...params) as any[];

    // Goal timings + penalty stats come out of match_goals directly. We can't
    // count "penalties taken but missed" (no penalty-missed table), so
    // penalty accuracy here is "goals scored from the penalty spot" — the
    // most useful reading from the data we do keep.
    const goalEventRows = await db.all(`
      SELECT mg.match_id, mg.minute, mg.is_penalty
      FROM match_goals mg
      JOIN matches m ON mg.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${saveScope.replace('mps.player_id', 'mg.player_id')}
    `, ...params) as any[];

    // Hall-of-Fame is keyed by team name (no save column), so the by-name
    // lookups below (shirt fallback + real-world totals) must be scoped to the
    // ACTIVE save's team(s). Otherwise a player who merely shares a NAME with
    // someone in another save/club pulls that other save's HoF numbers.
    let saveTeamNames: string[] = [];
    let saveOwnTeam: string | null = null;
    if (saveId) {
      try {
        const tn = (await db.all('SELECT DISTINCT team_name FROM tenures WHERE save_id = ?', saveId)) as any[];
        saveTeamNames = tn.map((r: any) => r.team_name).filter(Boolean);
      } catch { /* best-effort */ }
      try {
        const curTenure = (await db.get(
          'SELECT t.team_name FROM tenures t JOIN saves s ON s.current_tenure_id = t.id WHERE s.id = ?', saveId,
        )) as any;
        saveOwnTeam = curTenure?.team_name ?? null;
        if (saveOwnTeam && !saveTeamNames.includes(saveOwnTeam)) saveTeamNames.push(saveOwnTeam);
      } catch { /* best-effort */ }
    }
    const hofTeamClause =
      saveTeamNames.length > 0 ? ` AND team_name IN (${saveTeamNames.map(() => '?').join(',')})` : '';

    // Shirt numbers were stored exclusively on hall_of_fame until V10 added
    // a players.shirt_number column. Existing rows have NULL on players, so
    // fall back to the freshest non-null HoF mirror to keep edits hydrated.
    let resolvedShirtNumber: number | null =
      player.shirt_number != null ? Number(player.shirt_number) : null;
    if (resolvedShirtNumber == null) {
      try {
        let hofShirt = await db.get(
          `SELECT shirt_number FROM hall_of_fame WHERE player_name = ? AND shirt_number IS NOT NULL${hofTeamClause} ORDER BY id ASC LIMIT 1`,
          playerName, ...saveTeamNames,
        ) as any;
        // Fallback: the seeded Hall-of-Fame team name may differ from this
        // save's tenure/team (e.g. an English seed vs a localised save name),
        // so retry unscoped before giving up.
        if (hofShirt?.shirt_number == null && hofTeamClause) {
          hofShirt = await db.get(
            `SELECT shirt_number FROM hall_of_fame WHERE player_name = ? AND shirt_number IS NOT NULL ORDER BY id ASC LIMIT 1`,
            playerName,
          ) as any;
        }
        if (hofShirt?.shirt_number != null) {
          resolvedShirtNumber = Number(hofShirt.shirt_number);
        }
      } catch { /* HoF lookup is best-effort */ }
    }

    // ── Extra player-page data (V9 parity) ──────────────────────────────
    // Every appearance in chronological order — drives debut / last match,
    // age records and career milestones without extra round-trips.
    // Single-save mode orders by in-game date; cross-save mode orders by
    // real-world upload time (m.created_at) so `lastMatch` is "the last
    // thing you uploaded" and career milestones accumulate in the sequence
    // the user actually experienced across saves. In-game dates from
    // different saves live on parallel timelines, so mixing them by
    // match_date produces a career story that jumps between universes.
    const appearancesOrderBy = saveId
      ? "ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC"
      : "ORDER BY m.created_at ASC, COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC";
    // Cross-save mode joins tenures + saves so every appearance row can carry
    // the save it belongs to — that's how Debut, Last Match and each career
    // milestone label the exact save the moment happened in.
    const appearancesScope = saveId
      ? 'JOIN tenures t ON s.tenure_id = t.id WHERE t.save_id = ? AND mps.player_id = ?'
      : 'JOIN tenures t ON s.tenure_id = t.id JOIN saves sv ON t.save_id = sv.id WHERE mps.player_id = ?';
    const appearancesSelectSave = saveId ? 'NULL AS save_id, NULL AS save_name' : 't.save_id AS save_id, sv.name AS save_name';
    const appearances = await db.all(`
      SELECT m.id, m.match_date, m.opponent, m.competition, m.venue, m.goals_for, m.goals_against,
        mps.goals, mps.assists, mps.rating,
        ${appearancesSelectSave}
      FROM match_player_stats mps
      JOIN matches m ON mps.match_id = m.id
      JOIN seasons s ON m.season_id = s.id
      ${appearancesScope}
      ${appearancesOrderBy}
    `, ...params) as any[];

    const bd = player.birth_date;
    const matchInfo = (m: any) => ({
      date: m.match_date || null,
      opponent: m.opponent,
      competition: m.competition,
      venue: m.venue || 'home',
      score: `${m.goals_for}-${m.goals_against}`,
      ageYears: bd && m.match_date ? calculateAgeAtDate(bd, m.match_date) : null,
      // Save context is only meaningful cross-save; single-save profile
      // callers already know which save they're inside so we don't clutter
      // the box with a redundant label there.
      save_id: m.save_id != null ? Number(m.save_id) : null,
      save_name: m.save_name ?? null,
    });
    const debut = appearances.length > 0 ? matchInfo(appearances[0]) : null;
    const lastMatch = appearances.length > 0 ? matchInfo(appearances[appearances.length - 1]) : null;

    // Career milestones — the match where a cumulative threshold was crossed.
    // `appearances` is already walked in the sort order chosen above
    // (in-game date for a single save, real-world upload time across saves),
    // so pushing in that same walk is what puts the panel in the order the
    // user actually experienced the career. Within one match we push
    // apps → goals → assists ("played, scored, set up") so the debut row
    // doesn't read as an assist beating the player onto the pitch. Each
    // pushed row carries the save it came from so the client can label the
    // exact save each threshold was crossed in.
    const milestones: any[] = [];
    const thresholds: Record<'goals' | 'assists' | 'apps', number[]> = {
      goals: [1, 10, 25, 50, 100, 150, 200],
      assists: [1, 10, 25, 50, 100],
      apps: [1, 50, 100, 150, 200, 300],
    };
    let cumG = 0, cumA = 0, cumApps = 0;
    for (const m of appearances) {
      const beforeG = cumG, beforeA = cumA, beforeApps = cumApps;
      cumG += Number(m.goals) || 0; cumA += Number(m.assists) || 0; cumApps += 1;
      const saveIdCol = m.save_id != null ? Number(m.save_id) : null;
      const saveNameCol = m.save_name ?? null;
      for (const t of thresholds.apps) if (beforeApps < t && cumApps >= t) milestones.push({ type: 'apps', value: t, label: `${t} Appearance${t > 1 ? 's' : ''}`, date: m.match_date || null, opponent: m.opponent, save_id: saveIdCol, save_name: saveNameCol });
      for (const t of thresholds.goals) if (beforeG < t && cumG >= t) milestones.push({ type: 'goals', value: t, label: `${t} Goal${t > 1 ? 's' : ''}`, date: m.match_date || null, opponent: m.opponent, save_id: saveIdCol, save_name: saveNameCol });
      for (const t of thresholds.assists) if (beforeA < t && cumA >= t) milestones.push({ type: 'assists', value: t, label: `${t} Assist${t > 1 ? 's' : ''}`, date: m.match_date || null, opponent: m.opponent, save_id: saveIdCol, save_name: saveNameCol });
    }

    // Transfer ledger.
    const transferRows = await db.all(
      `SELECT pt.season_label, pt.transfer_type, pt.club, pt.fee, pt.save_id, sv.name AS save_name
       FROM player_transfers pt
       LEFT JOIN saves sv ON sv.id = pt.save_id
       WHERE pt.player_id = ?${saveId ? ' AND (pt.save_id = ? OR pt.save_id IS NULL)' : ''}
       ORDER BY pt.id ASC`,
      ...(saveId ? [player.id, saveId] : [player.id])
    ) as any[];
    const transfers = transferRows.map((t: any) => ({
      season: t.season_label || null,
      type: t.transfer_type,
      club: t.club || null,
      fee: t.fee || null,
      // Save context only carried in cross-save mode. The single-save
      // profile already lives inside the save that owns these rows, so
      // the label would just be noise there.
      save_id: saveId == null ? (t.save_id != null ? Number(t.save_id) : null) : null,
      save_name: saveId == null ? (t.save_name ?? null) : null,
    }));

    // Real-world (Hall of Fame) historical totals, if seeded — scoped to the
    // active save's team(s) so a same-name player elsewhere doesn't bleed in.
    let rwRows = await db.all(
      `SELECT category, MAX(numeric_value) as v FROM hall_of_fame WHERE player_name = ? AND category IN ('top_scorer','top_assister','most_appearances')${hofTeamClause} GROUP BY category`,
      playerName, ...saveTeamNames
    ) as any[];
    // Fallback: the player's Hall-of-Fame entries exist but under a team name
    // that doesn't match this save's tenures/team. Use them anyway so seeded
    // legends still show their stats on the profile.
    if (rwRows.length === 0 && hofTeamClause) {
      rwRows = await db.all(
        `SELECT category, MAX(numeric_value) as v FROM hall_of_fame WHERE player_name = ? AND category IN ('top_scorer','top_assister','most_appearances') GROUP BY category`,
        playerName
      ) as any[];
    }
    const rwMap: Record<string, number> = {};
    rwRows.forEach((r: any) => { rwMap[r.category] = Number(r.v) || 0; });
    const realWorld = {
      goals: rwMap['top_scorer'] || 0,
      assists: rwMap['top_assister'] || 0,
      apps: rwMap['most_appearances'] || 0,
    };

    // Clutch + partnerships from goal events.
    let clutch = { lateGoals: 0, penalties: 0, goalsInWins: 0 };
    const assistedByCount: Record<string, number> = {};
    const scoredForCount: Record<string, number> = {};
    // Partner-name → nation lookup, seeded from the same LEFT JOIN so
    // the client can render a flag next to each partner in the profile.
    const partnerNation: Record<string, string | null> = {};
    try {
      const goalEvents = await db.all(`
        SELECT mg.minute, mg.is_penalty, mg.player_id, mg.assist_player_id,
          ps.name as scorer_name, ps.nation as scorer_nation,
          pa.name as assister_name, pa.nation as assister_nation,
          m.goals_for, m.goals_against
        FROM match_goals mg
        JOIN matches m ON mg.match_id = m.id
        JOIN seasons s ON m.season_id = s.id
        LEFT JOIN players ps ON mg.player_id = ps.id
        LEFT JOIN players pa ON mg.assist_player_id = pa.id
        ${saveId ? 'JOIN tenures t ON s.tenure_id = t.id WHERE t.save_id = ?' : 'WHERE 1=1'}
          AND (mg.player_id = ? OR mg.assist_player_id = ?)
      `, ...(saveId ? [saveId, player.id, player.id] : [player.id, player.id])) as any[];
      for (const g of goalEvents) {
        if (g.player_id === player.id) {
          if (Number(g.minute) >= 80) clutch.lateGoals++;
          if (Number(g.is_penalty) === 1) clutch.penalties++;
          if (Number(g.goals_for) > Number(g.goals_against)) clutch.goalsInWins++;
          if (g.assister_name) {
            assistedByCount[g.assister_name] = (assistedByCount[g.assister_name] || 0) + 1;
            if (g.assister_nation) partnerNation[g.assister_name] = g.assister_nation;
          }
        }
        if (g.assist_player_id === player.id && g.scorer_name) {
          scoredForCount[g.scorer_name] = (scoredForCount[g.scorer_name] || 0) + 1;
          if (g.scorer_nation) partnerNation[g.scorer_name] = g.scorer_nation;
        }
      }
    } catch { /* goal-event data is best-effort */ }
    const topPartners = (m: Record<string, number>) =>
      Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({
        name, count, nation: partnerNation[name] ?? null,
      }));
    const partnerships = {
      assistedBy: topPartners(assistedByCount),
      scoredFor: topPartners(scoredForCount),
    };

    // Legend flag — a hall_of_fame 'legend' entry for this player on the
    // active save's team. Expose the entry id + team so the client can toggle.
    let legendEntryId: number | null = null;
    // Prefer the save's own team for writes (legend / real-world edits) so they
    // land under the team the Hall-of-Fame display reads from.
    let legendTeamName: string | null = saveOwnTeam ?? saveTeamNames[0] ?? null;
    try {
      let leg = await db.get(
        `SELECT id FROM hall_of_fame WHERE player_name = ? AND category = 'legend'${hofTeamClause} ORDER BY id ASC LIMIT 1`,
        playerName, ...saveTeamNames,
      ) as any;
      if (!leg && hofTeamClause) {
        // Team-name mismatch between the save and the seeded Hall of Fame.
        leg = await db.get(
          `SELECT id FROM hall_of_fame WHERE player_name = ? AND category = 'legend' ORDER BY id ASC LIMIT 1`,
          playerName,
        ) as any;
      }
      if (leg?.id != null) legendEntryId = Number(leg.id);
      // Resolve a write team from the player's HoF entries if the save didn't.
      if (!legendTeamName) {
        const anyTeam = await db.get(
          `SELECT team_name FROM hall_of_fame WHERE player_name = ? AND team_name IS NOT NULL LIMIT 1`,
          playerName,
        ) as any;
        if (anyTeam?.team_name) legendTeamName = anyTeam.team_name;
      }
    } catch { /* best-effort */ }

    // ── Derived per-match rollups ─────────────────────────────────────
    // Each of the following blocks is computed in JS from the two per-
    // match queries above (perMatchRows + goalEventRows). Keeping them
    // together here means one Promise.all instead of eight round-trips,
    // and every panel on the client reads from the same immutable view
    // of the player's matches. The client renders each key as its own
    // section — none of these blocks depend on each other.

    // Discipline totals + a per-90 rate. per90 leans on a rough 90-min
    // "match played" — good enough for glance-value; a proper minutes-
    // played column would need extra data we don't collect.
    let totalYellows = 0;
    let totalReds = 0;
    let matchesWithRating = 0;
    for (const r of perMatchRows) {
      totalYellows += Number(r.yellow_cards) || 0;
      totalReds += Number(r.red_cards) || 0;
      if (r.rating != null && Number(r.rating) > 0) matchesWithRating++;
    }
    const discipline = perMatchRows.length > 0 ? {
      yellow: totalYellows,
      red: totalReds,
      matches: perMatchRows.length,
      yellow_per_match: perMatchRows.length > 0
        ? Number((totalYellows / perMatchRows.length).toFixed(2))
        : 0,
    } : null;

    // Home vs away split. Draws are counted in both sides' apps but the
    // "record" fields split by outcome as-viewed-from-the-club: W/D/L is
    // whether goals_for > < = goals_against, and appears alongside the
    // player's own contributions.
    const initSide = () => ({ apps: 0, goals: 0, assists: 0, ratingSum: 0, ratingN: 0, wins: 0, draws: 0, losses: 0 });
    const home = initSide();
    const away = initSide();
    for (const r of perMatchRows) {
      const isHome = r.venue === 'home';
      const isAway = r.venue === 'away';
      if (!isHome && !isAway) continue; // neutral / null — skip so numbers stay clean
      const side = isHome ? home : away;
      side.apps++;
      side.goals += Number(r.goals) || 0;
      side.assists += Number(r.assists) || 0;
      const rating = r.rating != null ? Number(r.rating) : 0;
      if (rating > 0) { side.ratingSum += rating; side.ratingN++; }
      const gf = Number(r.goals_for) || 0;
      const ga = Number(r.goals_against) || 0;
      if (gf > ga) side.wins++;
      else if (gf < ga) side.losses++;
      else side.draws++;
    }
    const packSide = (s: ReturnType<typeof initSide>) => ({
      apps: s.apps,
      goals: s.goals,
      assists: s.assists,
      wins: s.wins,
      draws: s.draws,
      losses: s.losses,
      avg_rating: s.ratingN > 0 ? Number((s.ratingSum / s.ratingN).toFixed(2)) : null,
    });
    const homeAway = (home.apps > 0 || away.apps > 0) ? {
      home: packSide(home),
      away: packSide(away),
    } : null;

    // Top-5 opponents by (goals + assists). Ties break on apps so a
    // striker who scored six vs one side and one vs another lands the
    // six on top.
    const oppMap = new Map<string, { opponent: string; apps: number; goals: number; assists: number }>();
    for (const r of perMatchRows) {
      const opp = String(r.opponent ?? '').trim();
      if (!opp) continue;
      const cur = oppMap.get(opp) ?? { opponent: opp, apps: 0, goals: 0, assists: 0 };
      cur.apps++;
      cur.goals += Number(r.goals) || 0;
      cur.assists += Number(r.assists) || 0;
      oppMap.set(opp, cur);
    }
    const favouriteOpponents = Array.from(oppMap.values())
      .filter((o) => o.goals + o.assists > 0)
      .sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists) || b.goals - a.goals || b.apps - a.apps)
      .slice(0, 5);

    // Goal minutes histogram (six 15-minute buckets, 90+ folded into the
    // last one) + a raw penalty tally so the client can render both
    // panels without re-reading the events array.
    const goalBuckets = [0, 0, 0, 0, 0, 0]; // 0-15, 15-30, 30-45, 45-60, 60-75, 75-90+
    let penaltyGoals = 0;
    let openPlayGoals = 0;
    for (const g of goalEventRows) {
      const m = Number(g.minute) || 0;
      const idx = Math.min(5, Math.max(0, Math.floor(m / 15)));
      goalBuckets[idx]++;
      if (Number(g.is_penalty) === 1) penaltyGoals++;
      else openPlayGoals++;
    }
    const goalMinutes = goalEventRows.length > 0 ? {
      buckets: goalBuckets,
      total: goalEventRows.length,
    } : null;
    const penalties = goalEventRows.length > 0 ? {
      scored: penaltyGoals,
      open_play: openPlayGoals,
    } : null;

    // Top-5 single-match goal hauls (2 goals or more — a single-goal
    // "haul" isn't a haul). Tie-break on assists, then rating.
    const goalHauls = perMatchRows
      .filter((r: any) => (Number(r.goals) || 0) >= 2)
      .sort((a: any, b: any) =>
        (Number(b.goals) || 0) - (Number(a.goals) || 0)
        || (Number(b.assists) || 0) - (Number(a.assists) || 0)
        || (Number(b.rating) || 0) - (Number(a.rating) || 0))
      .slice(0, 5)
      .map((r: any) => ({
        match_id: r.match_id,
        match_date: r.match_date ?? null,
        opponent: r.opponent,
        competition: r.competition,
        season_name: r.season_name,
        venue: r.venue ?? null,
        goals_for: r.goals_for != null ? Number(r.goals_for) : null,
        goals_against: r.goals_against != null ? Number(r.goals_against) : null,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        rating: r.rating != null ? Number(r.rating) : null,
        save_id: r.save_id != null ? Number(r.save_id) : null,
        save_name: r.save_name ?? null,
      }));

    // Longest scoring streak — consecutive matches (in date order) with
    // at least one goal. The client shows length + endpoints; the
    // "current streak" reads whether the last known match extended it.
    let longestStreakLen = 0;
    let longestStreakFrom: any = null;
    let longestStreakTo: any = null;
    let runLen = 0;
    let runFrom: any = null;
    for (const r of perMatchRows) {
      const scored = (Number(r.goals) || 0) > 0;
      if (scored) {
        if (runLen === 0) runFrom = r;
        runLen++;
        if (runLen > longestStreakLen) {
          longestStreakLen = runLen;
          longestStreakFrom = runFrom;
          longestStreakTo = r;
        }
      } else {
        runLen = 0;
        runFrom = null;
      }
    }
    const streakEndpoint = (r: any) => r == null ? null : ({
      match_id: r.match_id,
      match_date: r.match_date ?? null,
      opponent: r.opponent,
      competition: r.competition,
      season_name: r.season_name,
    });
    const scoringStreak = longestStreakLen >= 2 ? {
      length: longestStreakLen,
      from: streakEndpoint(longestStreakFrom),
      to: streakEndpoint(longestStreakTo),
    } : null;

    // Best- and worst-rated matches. Requires at least a real rating on
    // record (> 0); we already know from matchesWithRating whether that
    // filter drops the pool below the display threshold.
    const rated = perMatchRows
      .filter((r: any) => r.rating != null && Number(r.rating) > 0)
      .map((r: any) => ({
        match_id: r.match_id,
        match_date: r.match_date ?? null,
        opponent: r.opponent,
        competition: r.competition,
        season_name: r.season_name,
        venue: r.venue ?? null,
        goals_for: r.goals_for != null ? Number(r.goals_for) : null,
        goals_against: r.goals_against != null ? Number(r.goals_against) : null,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        rating: Number(r.rating),
        save_id: r.save_id != null ? Number(r.save_id) : null,
        save_name: r.save_name ?? null,
      }));
    const bestMatches = [...rated].sort((a, b) => b.rating - a.rating || (b.goals + b.assists) - (a.goals + a.assists)).slice(0, 3);
    const worstMatches = [...rated].sort((a, b) => a.rating - b.rating || (a.goals + a.assists) - (b.goals + b.assists)).slice(0, 3);

    // Save-by-save rollup — only meaningful in the cross-save view. When
    // the caller scopes to one saveId the JOIN already limits everything
    // to that save, so the array would collapse to one row and we skip
    // the extra round-trip. Backs the Player Universe page's "By save"
    // panel; each row deep-links into that save's profile.
    let bySave: any[] = [];
    if (saveId == null) {
      // `saves.team_name` doesn't exist — that column lives on `tenures`.
      // A save can carry multiple tenures if the manager moved club within
      // the save, so pull the current tenure's team_name via a subquery
      // (matches how the save's headline club is shown elsewhere) and
      // fall back to null when a legacy save has no current_tenure_id.
      const bySaveRows = await db.all(`
        SELECT sv.id AS save_id, sv.name AS save_name,
          (SELECT team_name FROM tenures WHERE id = sv.current_tenure_id LIMIT 1) AS team_name,
          COUNT(DISTINCT s.id) AS seasons,
          COUNT(DISTINCT mps.match_id) AS matches,
          SUM(mps.goals) AS goals, SUM(mps.assists) AS assists,
          AVG(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) AS avg_rating,
          MAX(CASE WHEN mps.rating > 0 THEN mps.rating ELSE NULL END) AS best_rating
        FROM match_player_stats mps
        JOIN matches m ON mps.match_id = m.id
        JOIN seasons s ON m.season_id = s.id
        JOIN tenures t ON s.tenure_id = t.id
        JOIN saves sv ON t.save_id = sv.id
        WHERE mps.player_id = ?
        GROUP BY sv.id, sv.name, sv.current_tenure_id
        ORDER BY SUM(mps.goals) DESC, COUNT(DISTINCT mps.match_id) DESC
      `, player.id) as any[];
      bySave = bySaveRows.map((r: any) => ({
        save_id: Number(r.save_id),
        save_name: String(r.save_name ?? ''),
        team_name: r.team_name ? String(r.team_name) : null,
        seasons: Number(r.seasons) || 0,
        matches: Number(r.matches) || 0,
        goals: Number(r.goals) || 0,
        assists: Number(r.assists) || 0,
        avg_rating: r.avg_rating != null ? Number(Number(r.avg_rating).toFixed(2)) : null,
        best_rating: r.best_rating != null ? Number(r.best_rating) : null,
      }));
    }

    // PostgreSQL returns COUNT / SUM as strings (bigint / numeric). Coerce
    // every aggregate to a real number so the frontend can math on them
    // without accidental string concatenation.
    res.json({
      playerName,
      playerId: player.id,
      position: player.position ?? null,
      secondary_positions: player.secondary_positions ?? null,
      retired: Number(player.retired) === 1 ? 1 : 0,
      is_youth: Number(player.is_youth) > 0 || transferRows.some((t: any) => t.transfer_type === 'Youth') ? 1 : 0,
      birth_date: player.birth_date ?? null,
      shirt_number: resolvedShirtNumber,
      is_legend: legendEntryId != null ? 1 : 0,
      legend_entry_id: legendEntryId,
      team_name: legendTeamName,
      alerts_muted: Number(player.alerts_muted) > 0 ? 1 : 0,
      signed_from: player.signed_from ?? null,
      transfer_type: player.transfer_type ?? null,
      transfer_fee: player.transfer_fee ?? null,
      left_to: player.left_to ?? null,
      departure_type: player.departure_type ?? null,
      departure_fee: player.departure_fee ?? null,
      fm_id: player.fm_id ?? null,
      is_regen: Number(player.is_regen) > 0 ? 1 : 0,
      nation: player.nation ?? null,
      second_nation: player.second_nation ?? null,
      debut,
      lastMatch,
      milestones,
      transfers,
      realWorld,
      clutch,
      partnerships,
      seasons: seasonStats.map((s: any) => ({
        season_id: s.season_id,
        season_name: s.season_name,
        matches: Number(s.matches) || 0,
        goals: Number(s.goals) || 0,
        assists: Number(s.assists) || 0,
        yellow_cards: Number(s.yellow_cards) || 0,
        red_cards: Number(s.red_cards) || 0,
        avg_rating: s.avg_rating != null ? Number(Number(s.avg_rating).toFixed(2)) : null,
        // Present only in cross-save mode — see seasonStats query above.
        save_id: s.save_id != null ? Number(s.save_id) : null,
        save_name: s.save_name ?? null,
        save_team_name: s.save_team_name ?? null,
      })),
      byCompetition: competitionStats.map((c: any) => ({
        competition: String(c.competition),
        season_id: c.season_id != null ? Number(c.season_id) : null,
        season_name: c.season_name != null ? String(c.season_name) : null,
        matches: Number(c.matches) || 0,
        goals: Number(c.goals) || 0,
        assists: Number(c.assists) || 0,
        avg_rating: c.avg_rating != null ? Number(Number(c.avg_rating).toFixed(2)) : null,
      })),
      discipline,
      homeAway,
      favouriteOpponents,
      goalMinutes,
      penalties,
      goalHauls,
      scoringStreak,
      bestMatches,
      worstMatches,
      bySave,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Update player name and/or position
app.put('/api/players/:id', async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isFinite(playerId)) return res.status(400).json({ error: 'invalid playerId' });
  const { name, position, secondary_positions, retired, is_youth, alerts_muted, birth_date, shirt_number, mergeInto, signed_from, transfer_type, transfer_fee, signed_season_id, nation, second_nation } = req.body;

  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    // Snapshot the pre-update name — needed below so the hall_of_fame
    // mirror picks up rename changes (the SELECT after UPDATE would
    // already see the new name).
    const beforeUpdate = await db.get('SELECT name FROM players WHERE id = ?', playerId) as any;
    const previousName: string | null = beforeUpdate?.name ?? null;

    // Check if target name already exists under a different player
    const existing = await db.get('SELECT id, name, position FROM players WHERE name = ? AND id != ?', name, playerId) as any;

    if (existing && !mergeInto) {
      // Conflict: return both players' stats so the frontend can ask the user
      const getPlayerStats = async (pid: number) => {
        const stats = await db.get(`
          SELECT COUNT(*) as matches,
                 SUM(mps.goals) as goals,
                 SUM(mps.assists) as assists,
                 ROUND(AVG(CASE WHEN mps.rating > 0 THEN mps.rating END), 2) as avg_rating
          FROM match_player_stats mps
          WHERE mps.player_id = ?
        `, pid) as any;
        return stats;
      };

      const currentPlayer = await db.get('SELECT id, name, position FROM players WHERE id = ?', playerId) as any;
      return res.status(409).json({
        error: 'conflict',
        message: `Player "${name}" already exists`,
        currentPlayer: { ...currentPlayer, stats: await getPlayerStats(Number(playerId)) },
        existingPlayer: { ...existing, stats: await getPlayerStats(existing.id) },
      });
    }

    if (existing && mergeInto) {
      // Merge: move all match_player_stats and match_goals from source to target
      const sourceId = mergeInto === 'existing' ? Number(playerId) : existing.id;
      const targetId = mergeInto === 'existing' ? existing.id : Number(playerId);

      await db.transaction(async (tx) => {
        // Update match_player_stats: move source records to target
        // If target already has a record for the same match, sum the stats
        const sourceStats = await tx.all('SELECT * FROM match_player_stats WHERE player_id = ?', sourceId) as any[];
        for (const ss of sourceStats) {
          const targetStat = await tx.get('SELECT * FROM match_player_stats WHERE player_id = ? AND match_id = ?', targetId, ss.match_id) as any;
          if (targetStat) {
            // Both played in same match — sum stats
            await tx.run(`
              UPDATE match_player_stats SET goals = goals + ?, assists = assists + ?, rating = CASE WHEN rating > 0 THEN rating ELSE ? END, yellow_cards = yellow_cards + ?, red_cards = red_cards + ?
              WHERE id = ?
            `, ss.goals, ss.assists, ss.rating, ss.yellow_cards, ss.red_cards, targetStat.id);
            await tx.run('DELETE FROM match_player_stats WHERE id = ?', ss.id);
          } else {
            await tx.run('UPDATE match_player_stats SET player_id = ? WHERE id = ?', targetId, ss.id);
          }
        }

        // Update match_goals — deduplicate before moving, so we don't
        // create two goal rows for the same match when both players had
        // goal events there.
        const srcGoalMatchIds = await tx.all(
          'SELECT DISTINCT match_id FROM match_goals WHERE player_id = ?', sourceId
        ) as any[];
        for (const row of srcGoalMatchIds) {
          const targetHasGoals = await tx.get(
            'SELECT 1 FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, targetId
          );
          if (targetHasGoals) {
            await tx.run('DELETE FROM match_goals WHERE match_id = ? AND player_id = ?', row.match_id, sourceId);
          }
        }
        await tx.run('UPDATE match_goals SET player_id = ? WHERE player_id = ?', targetId, sourceId);
        await tx.run('UPDATE match_goals SET assist_player_id = ? WHERE assist_player_id = ?', targetId, sourceId);
        // Move player_transfers
        await tx.run('UPDATE player_transfers SET player_id = ? WHERE player_id = ?', targetId, sourceId);
        // Move player_photos: keep target's if it has one, otherwise move source's
        const tgtPhoto = await tx.get('SELECT 1 AS x FROM player_photos WHERE player_id = ?', targetId).catch(() => undefined) as any;
        if (tgtPhoto) {
          await tx.run('DELETE FROM player_photos WHERE player_id = ?', sourceId).catch(() => undefined);
        } else {
          await tx.run('UPDATE player_photos SET player_id = ? WHERE player_id = ?', targetId, sourceId).catch(() => undefined);
        }

        // Update target player's position if missing
        if (mergeInto === 'existing') {
          const sourcePlayer = await tx.get('SELECT position FROM players WHERE id = ?', sourceId) as any;
          if (sourcePlayer?.position) {
            await tx.run('UPDATE players SET position = COALESCE(NULLIF(position, \'\'), ?) WHERE id = ?', sourcePlayer.position, targetId);
          }
        }

        const sourceName = (await tx.get('SELECT name FROM players WHERE id = ?', sourceId) as any)?.name;
        const targetName = (await tx.get('SELECT name FROM players WHERE id = ?', targetId) as any)?.name;

        // If renaming current player (mergeInto === 'current'), update name and delete existing
        if (mergeInto === 'current') {
          await tx.run('UPDATE players SET name = ? WHERE id = ?', name, Number(playerId));
          await tx.run('DELETE FROM players WHERE id = ?', existing.id);
        } else {
          // mergeInto === 'existing': delete source player
          await tx.run('DELETE FROM players WHERE id = ?', sourceId);
        }
        // Retarget hall_of_fame, player_name_resolutions, player_save_full_names.
        // The surviving player's final name is always `name`. For 'existing',
        // the source (current player, old name) gets retargeted to `name`.
        // For 'current', the target's old name gets retargeted to `name`
        // (source already has the right name since it was the existing player).
        const retargetFrom = mergeInto === 'existing' ? sourceName : targetName;
        await retargetPlayerNameAcrossTables(tx, retargetFrom, name);
      });

      return res.json({ success: true, merged: true, targetId });
    }

    // No conflict — simple update. `retired` and `secondary_positions` are
    // optional; treat omitted values as "leave as-is" so legacy callers that
    // only patch name/position keep working.
    const fields: string[] = ['name = ?', 'position = ?'];
    const params: any[] = [name, position || null];
    if (secondary_positions !== undefined) {
      fields.push('secondary_positions = ?');
      params.push(secondary_positions || null);
    }
    if (retired !== undefined) {
      fields.push('retired = ?');
      params.push(retired ? 1 : 0);
    }
    if (is_youth !== undefined) {
      fields.push('is_youth = ?');
      params.push(is_youth ? 1 : 0);
    }
    if (alerts_muted !== undefined) {
      fields.push('alerts_muted = ?');
      params.push(alerts_muted ? 1 : 0);
    }
    if (birth_date !== undefined) {
      fields.push('birth_date = ?');
      // Empty string → NULL so V9 / FM import paths that omit it stay clean.
      params.push(birth_date || null);
    }
    if (shirt_number !== undefined) {
      fields.push('shirt_number = ?');
      const num = shirt_number === '' || shirt_number == null ? null : Number(shirt_number);
      params.push(Number.isFinite(num) ? num : null);
    }
    if (signed_from !== undefined) {
      fields.push('signed_from = ?');
      params.push(signed_from ?? null);
    }
    if (transfer_type !== undefined) {
      fields.push('transfer_type = ?');
      params.push(transfer_type ?? null);
    }
    if (transfer_fee !== undefined) {
      fields.push('transfer_fee = ?');
      params.push(transfer_fee ?? null);
    }
    if (signed_season_id !== undefined) {
      fields.push('signed_season_id = ?');
      params.push(signed_season_id ?? null);
    }
    if (nation !== undefined) {
      fields.push('nation = ?');
      const v = typeof nation === 'string' ? nation.trim() : '';
      params.push(v || null);
    }
    if (second_nation !== undefined) {
      fields.push('second_nation = ?');
      const v = typeof second_nation === 'string' ? second_nation.trim() : '';
      params.push(v || null);
    }
    params.push(playerId);
    await db.run(`UPDATE players SET ${fields.join(', ')} WHERE id = ?`, ...params);

    // Keep hall_of_fame in sync — every shirt-number lookup across V10
    // (squad list, leaderboards, ShirtNumber chip) reads from the HoF
    // mirror, so a player rename or shirt-number change has to push the
    // new value into every matching HoF row.
    if (previousName && previousName !== name) {
      try {
        await db.run('UPDATE hall_of_fame SET player_name = ? WHERE player_name = ?', name, previousName);
      } catch (err: any) {
        console.warn('[player-update] hall_of_fame rename failed', { previousName, name, err: err?.message ?? err });
      }
    }
    if (shirt_number !== undefined) {
      const num = shirt_number === '' || shirt_number == null ? null : Number(shirt_number);
      const finalNum = Number.isFinite(num) ? num : null;
      try {
        await db.run('UPDATE hall_of_fame SET shirt_number = ? WHERE player_name = ?', finalNum, name);
      } catch (err: any) {
        console.warn('[player-update] hall_of_fame shirt update failed', { name, finalNum, err: err?.message ?? err });
      }
    }
    // Retirement push — the eventKey dedupes per player id so a re-toggle
    // (retire → unretire → retire) still only fires once.
    if (retired) {
      try {
        const { checkPlayerRetirementAndPush } = await import('./src/pushTriggers.js');
        await checkPlayerRetirementAndPush(db, playerId);
      } catch (err) {
        console.warn('[push] retirement trigger failed for player', playerId, err);
      }
    }
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error updating player:', error);
    res.status(500).json({ error: error.message || 'Failed to update player' });
  }
});

// ── Player Transfer History ────────────────────────────────────────────────

// Normalise a season name/label to a comparable year token (mirrors the
// client's getSeasonYear): "2025/26" / "25/26 Season" → "25/26", "2025" → "2025".
function seasonYearToken(name: string): string {
  if (!name) return '';
  const m = String(name).match(/(\d{2,4}\/\d{2,4}|\d{4})/);
  if (m) {
    return m[1].replace(/^20(\d{2})\/20(\d{2})$/, '$1/$2').replace(/^20(\d{2})\/(\d{2})$/, '$1/$2');
  }
  return name.length > 6 ? name.slice(-5) : name;
}

// Sort comparator for seasons by year, newest first. Lives here (not in SQL)
// because PG rejects `CAST('25/2' AS INTEGER)` when the prefix isn't pure
// digits — e.g. season names like "25/26 Season".
function compareSeasonsDesc(a: { name?: string | null }, b: { name?: string | null }): number {
  const toFullYear = (tok: string) => {
    const n = parseInt((tok.match(/^\d+/) || ['0'])[0], 10);
    if (n >= 100) return n;
    return n < 50 ? 2000 + n : 1900 + n;
  };
  const ay = toFullYear(seasonYearToken(a.name || ''));
  const by = toFullYear(seasonYearToken(b.name || ''));
  if (ay !== by) return by - ay;
  return String(b.name || '').localeCompare(String(a.name || ''));
}

// Resolve a free-text season label (e.g. "25/26") to an existing season id.
// Scopes to a save when one is supplied (matches the client's save-scoped
// seasons list), otherwise falls back to any season with the same year token.
async function resolveSeasonIdFromLabel(label: string | null | undefined, saveId?: number | null): Promise<number | null> {
  const lbl = (label || '').trim();
  if (!lbl) return null;
  let candidates: any[] = [];
  if (saveId) {
    candidates = await db.all(`SELECT se.* FROM seasons se JOIN tenures t ON se.tenure_id = t.id WHERE t.save_id = ?`, saveId) as any[];
    const save = await db.get('SELECT t.team_name FROM saves s LEFT JOIN tenures t ON t.id = s.current_tenure_id WHERE s.id = ?', saveId) as any;
    if (save?.team_name) {
      const orphans = await db.all('SELECT * FROM seasons WHERE tenure_id IS NULL AND team_name = ?', save.team_name) as any[];
      candidates = [...candidates, ...orphans];
    }
  } else {
    candidates = await db.all('SELECT id, name FROM seasons') as any[];
  }
  const lblLower = lbl.toLowerCase();
  const lblYear = seasonYearToken(lbl).toLowerCase();
  const match = candidates.find((s: any) => {
    const nm = (s.name || '').trim().toLowerCase();
    return nm === lblLower || (lblYear && seasonYearToken(s.name || '').toLowerCase() === lblYear);
  });
  return match ? match.id : null;
}

// Get transfer history for a player
app.get('/api/players/:id/transfers', async (req, res) => {
  try {
    // Scope to a specific save when ?save_id= is given. The player profile
    // modal always passes it; older callers that don't pass it get every
    // transfer for the player (back-compat). Legacy rows saved without a
    // save_id (save_id IS NULL) are always included so transfers entered
    // before save scoping — or by a caller that didn't pass saveId — still
    // show up. This matches the player-profile read (/:name/seasons), which
    // used the same `OR save_id IS NULL` rule; the two paths diverging was
    // why some players' transfers appeared in the profile but vanished here.
    const saveId = req.query.save_id ? Number(req.query.save_id) : null;
    const rows = saveId
      ? await db.all(
          `SELECT pt.*, s.name as season_name FROM player_transfers pt LEFT JOIN seasons s ON pt.season_id = s.id WHERE pt.player_id = ? AND (pt.save_id = ? OR pt.save_id IS NULL) ORDER BY COALESCE(s.name, pt.season_label) ASC, pt.created_at ASC`,
          Number(req.params.id), saveId
        ) as any[]
      : await db.all(
          `SELECT pt.*, s.name as season_name FROM player_transfers pt LEFT JOIN seasons s ON pt.season_id = s.id WHERE pt.player_id = ? ORDER BY COALESCE(s.name, pt.season_label) ASC, pt.created_at ASC`,
          Number(req.params.id)
        ) as any[];
    // Best-effort: for legacy rows saved without a season_id, resolve the label's
    // year token to an existing season so the row reads as the real season name.
    const allSeasons = rows.some((t: any) => !t.season_name && t.season_label)
      ? await db.all('SELECT id, name FROM seasons') as any[]
      : [];
    const transfers = rows.map((t: any) => {
      let season_name = t.season_name;
      if (!season_name && t.season_label) {
        const lblYear = seasonYearToken(t.season_label).toLowerCase();
        const m = allSeasons.find((s: any) => seasonYearToken(s.name || '').toLowerCase() === lblYear);
        if (m) season_name = m.name;
      }
      return { ...t, season_name, season_display: season_name || t.season_label || null };
    });
    const totalSpent = transfers.filter((t: any) => ['Bought', 'Loan'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
    const totalReceived = transfers.filter((t: any) => ['Sold', 'Loan Out'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
    res.json({
      transfers,
      finances: (totalSpent > 0 || totalReceived > 0) ? { spent: totalSpent, received: totalReceived, net: totalReceived - totalSpent } : null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add a transfer event
app.post('/api/players/:id/transfers', async (req, res) => {
  const playerId = Number(req.params.id);
  const { season_id, season_label, transfer_type, club, fee, save_id } = req.body;
  if (!transfer_type) return res.status(400).json({ error: 'transfer_type is required' });
  try {
    // Link to a real season whenever the typed label matches one (by name or
    // year token), so the fee lands in that season's transfer balance and the
    // row displays the season name — even if the client list was stale.
    let resolvedSeasonId = season_id || null;
    if (!resolvedSeasonId && season_label) {
      resolvedSeasonId = await resolveSeasonIdFromLabel(season_label, save_id ? Number(save_id) : null);
    }
    const result = await db.run(
      'INSERT INTO player_transfers (player_id, season_id, season_label, transfer_type, club, fee, save_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      playerId, resolvedSeasonId, season_label || null, transfer_type, club || null, fee || null, save_id ? Number(save_id) : null
    );
    // Auto-save club to known_clubs
    if (club) {
      try {
        await db.run(
          db.isPg
            ? 'INSERT INTO known_clubs (name) VALUES (?) ON CONFLICT (name) DO NOTHING'
            : 'INSERT OR IGNORE INTO known_clubs (name) VALUES (?)',
          club
        );
      } catch {}
    }
    // Fire the transfer push — dedupes on the transfer id itself.
    try {
      const { checkTransferAndPush } = await import('./src/pushTriggers.js');
      await checkTransferAndPush(db, Number(result.lastInsertRowid));
    } catch (err) {
      console.warn('[push] transfer trigger failed', err);
    }
    res.json({ success: true, id: result.lastInsertRowid });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Stadium suggestions
app.get('/api/stadiums', async (req, res) => {
  try {
    const stadiums = await db.all('SELECT * FROM stadiums WHERE is_active = 1 ORDER BY name ASC');
    res.json(stadiums);
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

// Export: every distinct stadium that appears on a match, with aggregates.
// Designed for one-off audits / external research — hit this URL in a
// browser and Save As to get a JSON file.
app.get('/api/stadiums/used', async (_req, res) => {
  try {
    const rows = await db.all(`
      SELECT m.stadium AS stadium,
             COUNT(*) AS matches,
             SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS wins,
             SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS draws,
             SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS losses,
             SUM(m.goals_for) AS goals_for,
             SUM(m.goals_against) AS goals_against,
             MIN(m.match_date) AS first_match,
             MAX(m.match_date) AS last_match
      FROM matches m
      WHERE m.stadium IS NOT NULL AND m.stadium != ''
      GROUP BY m.stadium
      ORDER BY COUNT(*) DESC, m.stadium ASC
    `) as any[];

    const out = [];
    for (const r of rows) {
      const competitionsRows = await db.all(
        `SELECT DISTINCT competition FROM matches WHERE stadium = ? AND competition IS NOT NULL ORDER BY competition`,
        r.stadium
      ) as any[];
      const seasonsRows = await db.all(
        `SELECT DISTINCT s.name AS name FROM matches m JOIN seasons s ON s.id = m.season_id WHERE m.stadium = ? ORDER BY s.name`,
        r.stadium
      ) as any[];
      const meta = await db.get('SELECT city, country, capacity, team_name FROM stadiums WHERE name = ?', r.stadium) as any;
      const matches = Number(r.matches) || 0;
      const wins = Number(r.wins) || 0;
      out.push({
        stadium: r.stadium,
        city: meta?.city || null,
        country: meta?.country || null,
        capacity: meta?.capacity || null,
        team_name: meta?.team_name || null,
        matches,
        wins,
        draws: Number(r.draws) || 0,
        losses: Number(r.losses) || 0,
        goals_for: Number(r.goals_for) || 0,
        goals_against: Number(r.goals_against) || 0,
        win_rate: matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : 0,
        first_match: r.first_match || null,
        last_match: r.last_match || null,
        competitions: competitionsRows.map((c: any) => c.competition),
        seasons: seasonsRows.map((s: any) => s.name),
      });
    }
    res.json({ count: out.length, stadiums: out });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

app.post('/api/stadiums', async (req, res) => {
  try {
    const { name, city, country, capacity, team_name } = req.body;
    if (!name) return res.status(400).json({ error: 'name is required' });
    await db.run(
      db.isPg
        ? 'INSERT INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name, city) DO NOTHING'
        : 'INSERT OR IGNORE INTO stadiums (name, city, country, capacity, team_name) VALUES (?, ?, ?, ?, ?)',
      name, city || null, country || null, capacity || null, team_name || null);
    res.json({ success: true });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

// Every ground played at, with its record — one GROUP BY rather than the
// per-stadium follow-up queries /api/stadiums/used runs, because this one
// backs a browsable list. Scoped the same way as the stadium card.
app.get('/api/stadiums/overview', async (req, res) => {
  try {
    const teamName = (req.query.team as string) || null;
    const rawSaveId = req.query.saveId;
    const saveId = rawSaveId !== undefined && rawSaveId !== null && String(rawSaveId).trim() !== ''
      ? Number(rawSaveId)
      : null;
    if (saveId !== null && !Number.isFinite(saveId)) {
      return res.status(400).json({ error: 'saveId must be a number' });
    }

    const where: string[] = ["m.stadium IS NOT NULL", "m.stadium != ''"];
    const params: any[] = [];
    if (saveId !== null) {
      where.push('t.save_id = ?');
      params.push(saveId);
    } else if (teamName) {
      where.push('COALESCE(se.team_name, t.team_name) = ?');
      params.push(teamName);
    }

    const rows = await db.all(
      `SELECT m.stadium AS stadium,
              CAST(COUNT(*) AS INTEGER) AS matches,
              CAST(SUM(CASE WHEN m.goals_for > m.goals_against THEN 1 ELSE 0 END) AS INTEGER) AS wins,
              CAST(SUM(CASE WHEN m.goals_for = m.goals_against THEN 1 ELSE 0 END) AS INTEGER) AS draws,
              CAST(SUM(CASE WHEN m.goals_for < m.goals_against THEN 1 ELSE 0 END) AS INTEGER) AS losses,
              CAST(COALESCE(SUM(m.goals_for), 0) AS INTEGER) AS goals_for,
              CAST(COALESCE(SUM(m.goals_against), 0) AS INTEGER) AS goals_against,
              CAST(SUM(CASE WHEN m.goals_against = 0 THEN 1 ELSE 0 END) AS INTEGER) AS clean_sheets,
              CAST(SUM(CASE WHEN m.venue = 'home' THEN 1 ELSE 0 END) AS INTEGER) AS home_matches,
              MIN(m.match_date) AS first_visit,
              MAX(m.match_date) AS last_visit
         FROM matches m
         LEFT JOIN seasons se ON se.id = m.season_id
         LEFT JOIN tenures t ON t.id = se.tenure_id
        WHERE ${where.join(' AND ')}
        GROUP BY m.stadium`,
      ...params) as any[];

    // Two small lookups instead of one per ground.
    const meta = await db.all('SELECT name, city, country, capacity, team_name FROM stadiums') as any[];
    const metaByName = new Map(meta.map((r: any) => [r.name, r]));
    let imageNames = new Set<string>();
    try {
      const imgs = await db.all('SELECT stadium_name FROM stadium_images') as any[];
      imageNames = new Set(imgs.map((r: any) => r.stadium_name));
    } catch (_) {
      // Table not migrated in yet.
    }

    const stadiums = rows.map((r: any) => {
      const matches = Number(r.matches) || 0;
      const wins = Number(r.wins) || 0;
      const m = metaByName.get(r.stadium);
      return {
        stadium: r.stadium,
        city: m?.city ?? null,
        country: m?.country ?? null,
        capacity: m?.capacity ?? null,
        teamName: m?.team_name ?? null,
        matches,
        wins,
        draws: Number(r.draws) || 0,
        losses: Number(r.losses) || 0,
        goalsFor: Number(r.goals_for) || 0,
        goalsAgainst: Number(r.goals_against) || 0,
        cleanSheets: Number(r.clean_sheets) || 0,
        homeMatches: Number(r.home_matches) || 0,
        firstVisit: r.first_visit || null,
        lastVisit: r.last_visit || null,
        winRate: matches > 0 ? Number(((wins / matches) * 100).toFixed(1)) : 0,
        hasImage: imageNames.has(r.stadium),
      };
    }).sort((a, b) => b.matches - a.matches || a.stadium.localeCompare(b.stadium));

    res.json({ count: stadiums.length, scope: { saveId, teamName }, stadiums });
  } catch (error: any) {
    console.error('[stadiums/overview]', error);
    res.status(500).json({ error: error.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// GET /api/stadiums/duplicates
//
// Grounds that are probably the same place under two names. See
// src/stadiumNames.ts for the signals — the important one is that a ground
// whose two names share no words at all ("Sammy Ofer Stadium" / "Haifa
// International Stadium") is only reachable by noticing that one club played
// HOME matches at both. This route only ever REPORTS; merging is a separate,
// explicit call, because a club can legitimately have two home grounds.
//
// Opened in a browser it renders a self-contained HTML report with the two
// decisions on it (merge / not the same), the way /api/stadiums/used is meant
// to be hit by hand; called with fetch it returns JSON. `?format=html|json`
// overrides the negotiation either way.
//
// ?includeDismissed=true replays pairs the user has already ruled apart.
// ──────────────────────────────────────────────────────────────────────────
// The duplicate page's behaviour, served as its own same-origin file.
// It cannot ride inline in the page: the production CSP sets
// `script-src 'self'` with no 'unsafe-inline', so an inline <script> is
// blocked outright and every button on the report goes dead. Registered
// before the report route so the more specific path matches first.
app.get('/api/stadiums/duplicates.js', (_req, res) => {
  res
    .type('application/javascript; charset=utf-8')
    // nosniff is set globally, so the content-type above has to be right.
    .setHeader('Cache-Control', 'no-store');
  res.send(DUPLICATES_PAGE_SCRIPT);
});

app.get('/api/stadiums/duplicates', async (req, res) => {
  try {
    // One grouped pass: per ground, per club, per save, split by venue. That
    // gives both the totals and the home spells the co-location signal needs.
    const rows = await db.all(`
      SELECT m.stadium AS stadium,
             COALESCE(se.team_name, t.team_name) AS club,
             t.save_id AS save_id,
             m.venue AS venue,
             CAST(COUNT(*) AS INTEGER) AS matches,
             MIN(m.match_date) AS first_visit,
             MAX(m.match_date) AS last_visit
        FROM matches m
        LEFT JOIN seasons se ON se.id = m.season_id
        LEFT JOIN tenures t ON t.id = se.tenure_id
       WHERE m.stadium IS NOT NULL AND m.stadium != ''
       GROUP BY m.stadium, COALESCE(se.team_name, t.team_name), t.save_id, m.venue
    `) as any[];

    const meta = await db.all('SELECT name, city, country, team_name FROM stadiums') as any[];
    const metaByName = new Map(meta.map((r: any) => [r.name, r]));

    const byStadium = new Map<string, StadiumEntry>();
    for (const r of rows) {
      const name = String(r.stadium);
      const m = metaByName.get(name);
      const entry = byStadium.get(name) ?? {
        name,
        matches: 0,
        homeMatches: 0,
        homeSpells: [],
        clubs: [],
        saveIds: [],
        firstVisit: null,
        lastVisit: null,
        city: m?.city ?? null,
        country: m?.country ?? null,
        teamName: m?.team_name ?? null,
        knownGround: metaByName.has(name),
      };
      const matches = Number(r.matches) || 0;
      entry.matches += matches;
      if (r.club && !entry.clubs.includes(r.club)) entry.clubs.push(r.club);
      const saveId = r.save_id != null ? Number(r.save_id) : null;
      if (saveId != null && !entry.saveIds.includes(saveId)) entry.saveIds.push(saveId);
      entry.firstVisit = minDate(entry.firstVisit, r.first_visit);
      entry.lastVisit = maxDate(entry.lastVisit, r.last_visit);
      if (r.venue === 'home') {
        entry.homeMatches += matches;
        entry.homeSpells.push({
          club: r.club ?? '',
          saveId,
          matches,
          first: r.first_visit ?? null,
          last: r.last_visit ?? null,
        });
      }
      byStadium.set(name, entry);
    }

    let dismissed = new Set<string>();
    let dismissedRows: any[] = [];
    try {
      dismissedRows = await db.all('SELECT pair_key, name_a, name_b, decided_at FROM stadium_merge_decisions') as any[];
      if (String(req.query.includeDismissed || '') !== 'true') {
        dismissed = new Set(dismissedRows.map((r: any) => String(r.pair_key)));
      }
    } catch (_) {
      // Table not migrated in yet — every pair is simply unruled.
    }

    const entries = Array.from(byStadium.values());
    const candidates = findStadiumDuplicates(entries, dismissed);
    // Four spellings of one ground are six pairwise rows but a single
    // decision, so the UI reads `groups`; `candidates` stays on the payload
    // as the evidence behind each group.
    const groups = clusterDuplicates(candidates);

    const payload = {
      scanned: entries.length,
      count: candidates.length,
      groupCount: groups.length,
      dismissed: dismissedRows.length,
      reasonLabels: REASON_LABELS,
      groups: groups.map((g) => ({
        suggested: g.suggested,
        confidence: g.confidence,
        members: g.members.map((m) => ({ ...summariseEntry(m), nameLinked: m.nameLinked })),
        reasons: Array.from(new Set(g.pairs.flatMap((p) => p.reasons))),
        pairs: g.pairs.map((p) => ({
          pairKey: pairKey(p.a.name, p.b.name),
          a: p.a.name,
          b: p.b.name,
          confidence: p.confidence,
          reasons: p.reasons,
          nameSimilarity: p.nameSimilarity,
          sharedHomeClubs: p.sharedHomeClubs,
          homeSpellsOverlap: p.homeSpellsOverlap,
        })),
      })),
      candidates: candidates.map((c) => ({
        pairKey: pairKey(c.a.name, c.b.name),
        confidence: c.confidence,
        reasons: c.reasons,
        nameSimilarity: c.nameSimilarity,
        sharedHomeClubs: c.sharedHomeClubs,
        homeSpellsOverlap: c.homeSpellsOverlap,
        a: summariseEntry(c.a),
        b: summariseEntry(c.b),
      })),
    };

    // A browser sends `Accept: text/html,…` and gets the report; fetch sends
    // `*/*`, matches the first entry, and gets JSON. `?format=` wins over both.
    const forced = String(req.query.format || '').toLowerCase();
    const wantsHtml = forced === 'html' || (forced !== 'json' && req.accepts(['json', 'html']) === 'html');
    if (wantsHtml) {
      res.type('text/html; charset=utf-8').send(renderDuplicatesPage(payload as any));
      return;
    }
    res.json(payload);
  } catch (error: any) {
    console.error('[stadiums/duplicates]', error);
    res.status(500).json({ error: error.message });
  }
});

function summariseEntry(e: StadiumEntry) {
  return {
    name: e.name,
    matches: e.matches,
    homeMatches: e.homeMatches,
    clubs: e.clubs,
    saveIds: e.saveIds,
    firstVisit: e.firstVisit,
    lastVisit: e.lastVisit,
    city: e.city,
    country: e.country,
    teamName: e.teamName,
  };
}

function minDate(cur: string | null, next: any): string | null {
  const v = next ? String(next) : null;
  if (!v) return cur;
  return cur === null || v < cur ? v : cur;
}

function maxDate(cur: string | null, next: any): string | null {
  const v = next ? String(next) : null;
  if (!v) return cur;
  return cur === null || v > cur ? v : cur;
}

// ──────────────────────────────────────────────────────────────────────────
// POST /api/stadiums/duplicates/dismiss   { a, b }
// "These really are two different grounds." Remembered so the scan stops
// asking. DELETE the same route to undo.
// ──────────────────────────────────────────────────────────────────────────
app.post('/api/stadiums/duplicates/dismiss', async (req, res) => {
  const a = typeof req.body?.a === 'string' ? req.body.a.trim() : '';
  const b = typeof req.body?.b === 'string' ? req.body.b.trim() : '';
  if (!a || !b) return res.status(400).json({ error: 'body must be { a, b } with two stadium names' });
  if (stadiumCompareKey(a) === stadiumCompareKey(b)) {
    return res.status(400).json({ error: 'a and b are the same name' });
  }
  try {
    const key = pairKey(a, b);
    const existing = await db.get('SELECT id FROM stadium_merge_decisions WHERE pair_key = ?', key) as any;
    if (!existing) {
      await db.run(
        'INSERT INTO stadium_merge_decisions (pair_key, name_a, name_b) VALUES (?, ?, ?)',
        key, a, b);
    }
    res.json({ success: true, pairKey: key });
  } catch (error: any) {
    console.error('[stadiums/duplicates/dismiss]', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/stadiums/duplicates/dismiss', async (req, res) => {
  const a = typeof req.body?.a === 'string' ? req.body.a.trim() : '';
  const b = typeof req.body?.b === 'string' ? req.body.b.trim() : '';
  if (!a || !b) return res.status(400).json({ error: 'body must be { a, b } with two stadium names' });
  try {
    const key = pairKey(a, b);
    const r = await db.run('DELETE FROM stadium_merge_decisions WHERE pair_key = ?', key);
    res.json({ success: true, removed: r.changes ?? 0 });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// POST /api/stadiums/merge   { from, into }
//
// Rewrites every match recorded at `from` to `into`, then folds the losing
// `stadiums` row into the survivor: the survivor keeps any field it already
// has and inherits the ones it's missing, and picks up the photo if it had
// none. The `from` row is removed so the name can't come back.
//
// The direction is the caller's choice — the UI asks which name survives —
// because the better name is a judgement only the user can make.
// ──────────────────────────────────────────────────────────────────────────
/**
 * Fold one stadium name into another: rewrite every match, merge the metadata
 * rows, carry the photo across, and record the retired name so a later upload
 * that OCRs it lands on the survivor instead of recreating the duplicate.
 *
 * Shared by BOTH merge endpoints. /api/stadium-merge (the Settings data tool)
 * predates the duplicate scan and used to do only the first half — so a
 * stadium merged there stayed merged until the OCR read the old name again,
 * and then quietly came back. Having one implementation is what stops the two
 * drifting apart a second time.
 */
async function mergeStadiumNames(from: string, into: string): Promise<number> {
  const affected = await db.get(
    'SELECT CAST(COUNT(*) AS INTEGER) AS c FROM matches WHERE stadium = ?', from) as any;
  const matchesMoved = Number(affected?.c) || 0;

  await db.transaction(async (tx) => {
    await tx.run('UPDATE matches SET stadium = ? WHERE stadium = ?', into, from);

    const src = await tx.get('SELECT * FROM stadiums WHERE name = ?', from) as any;
    const dst = await tx.get('SELECT * FROM stadiums WHERE name = ?', into) as any;

    if (src && dst) {
      // Fill only the survivor's gaps — never overwrite a value the user
      // may have typed on the row they chose to keep.
      const fields = ['city', 'country', 'capacity', 'team_name', 'rw_notes'];
      const sets: string[] = [];
      const params: any[] = [];
      for (const f of fields) {
        const dstVal = dst[f];
        const srcVal = src[f];
        const dstEmpty = dstVal === null || dstVal === undefined || String(dstVal).trim() === '';
        const srcHas = srcVal !== null && srcVal !== undefined && String(srcVal).trim() !== '';
        if (dstEmpty && srcHas) { sets.push(`${f} = ?`); params.push(srcVal); }
      }
      if (sets.length > 0) {
        params.push(dst.id);
        await tx.run(`UPDATE stadiums SET ${sets.join(', ')} WHERE id = ?`, ...params);
      }
      await tx.run('DELETE FROM stadiums WHERE id = ?', src.id);
    } else if (src && !dst) {
      // The survivor has no metadata row of its own — rename the loser's
      // rather than dropping the city/capacity the user already entered.
      await tx.run('UPDATE stadiums SET name = ? WHERE id = ?', into, src.id);
    }

    // Photos: keep the survivor's, inherit the loser's only if it has none.
    try {
      const dstImg = await tx.get('SELECT stadium_name FROM stadium_images WHERE stadium_name = ?', into) as any;
      if (dstImg) {
        await tx.run('DELETE FROM stadium_images WHERE stadium_name = ?', from);
      } else {
        await tx.run('UPDATE stadium_images SET stadium_name = ? WHERE stadium_name = ?', into, from);
      }
    } catch (_) {
      // stadium_images not migrated in yet.
    }

    // Any ruling about this pair is now moot — the names are one.
    try {
      await tx.run('DELETE FROM stadium_merge_decisions WHERE pair_key = ?', pairKey(from, into));
    } catch (_) { /* table not migrated in yet */ }

    // Remember the retired name so a future upload that OCRs as `from`
    // lands on `into` instead of recreating the duplicate.
    //
    // Matched on the comparison key throughout, because that is what the
    // lookup uses. Matching the raw string here instead would let two rows
    // that differ only in spacing or punctuation — "Sammy Ofer" and
    // "Sammy  Ofer" — sit in the table pointing at DIFFERENT survivors,
    // and which one won would come down to row order.
    try {
      const fromKey = stadiumCompareKey(from);
      const intoKey = stadiumCompareKey(into);
      const rows = (await tx.all('SELECT alias, canonical FROM stadium_aliases')) as any[];

      for (const r of rows) {
        // A chain (A→B then B→C) collapses to the current survivor, rather
        // than leaving A resolving to a name that no longer exists.
        if (stadiumCompareKey(String(r.canonical)) === fromKey) {
          await tx.run('UPDATE stadium_aliases SET canonical = ? WHERE alias = ?', into, r.alias);
        }
      }

      // The survivor must never resolve to something else. A row whose
      // alias is EXACTLY the survivor is a pure no-op and goes; one that
      // merely differs in case or spacing is kept and re-pointed, because
      // it still does real work — `matches.stadium` groups on the exact
      // string, so folding "sammy ofer stadium" onto "Sammy Ofer Stadium"
      // is what stops that spelling splitting off as its own ground.
      for (const r of rows) {
        if (String(r.alias) === into) {
          await tx.run('DELETE FROM stadium_aliases WHERE alias = ?', r.alias);
        } else if (stadiumCompareKey(String(r.alias)) === intoKey) {
          await tx.run('UPDATE stadium_aliases SET canonical = ? WHERE alias = ?', into, r.alias);
        }
      }

      const existing = rows.find((r: any) => stadiumCompareKey(String(r.alias)) === fromKey);
      if (existing) {
        await tx.run('UPDATE stadium_aliases SET canonical = ?, alias = ? WHERE alias = ?', into, from, existing.alias);
      } else {
        await tx.run('INSERT INTO stadium_aliases (alias, canonical) VALUES (?, ?)', from, into);
      }
    } catch (e: any) {
      console.warn('[stadiums/merge] alias not recorded:', e.message);
    }
  });

  await loadStadiumAliases();
  return matchesMoved;
}

app.post('/api/stadiums/merge', async (req, res) => {
  const from = typeof req.body?.from === 'string' ? req.body.from.trim() : '';
  const into = typeof req.body?.into === 'string' ? req.body.into.trim() : '';
  if (!from || !into) return res.status(400).json({ error: 'body must be { from, into } with two stadium names' });
  if (from === into) return res.status(400).json({ error: 'from and into are the same name' });

  try {
    const matchesMoved = await mergeStadiumNames(from, into);
    res.json({ success: true, from, into, matchesMoved });
  } catch (error: any) {
    console.error('[stadiums/merge]', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Team-name de-duplication ─────────────────────────────────────────
// Mirrors the stadium flow: detect groups by teamCompareKey, let the
// user merge them into a single canonical name, record the retired
// spellings in `team_aliases` so future OCR uploads don't recreate
// the row.
async function mergeTeamNames(from: string, into: string): Promise<{
  matches: number;
  leagueEntries: number;
  tenures: number;
  seasons: number;
  errors: Array<{ table: string; message: string }>;
  swept: Array<{ table: string; scanned: number; matched: number }>;
}> {
  const summary = {
    matches: 0,
    leagueEntries: 0,
    tenures: 0,
    seasons: 0,
    errors: [] as Array<{ table: string; message: string }>,
    swept: [] as Array<{ table: string; scanned: number; matched: number }>,
  };

  // Match ANY value whose comparison key equals `from`'s. The exact-
  // string version silently missed rows whose apostrophe or hyphen was
  // a Unicode variant of what the caller sent — the whole reason we
  // normalize keys in the report to begin with. Every distinct value
  // that keys to `fromKey` gets rewritten to `into`.
  const fromKey = teamCompareKey(from);

  // (table, column) pairs — sweep each one for values matching `fromKey`
  // and rewrite them.
  type CountKey = 'matches' | 'leagueEntries' | 'tenures' | 'seasons';
  const targets: Array<{ table: string; column: string; countInto?: CountKey }> = [
    { table: 'matches', column: 'opponent', countInto: 'matches' },
    { table: 'tenures', column: 'team_name', countInto: 'tenures' },
    { table: 'seasons', column: 'team_name', countInto: 'seasons' },
    { table: 'league_table_entries', column: 'team_name', countInto: 'leagueEntries' },
    { table: 'team_historical_placements', column: 'team_name' },
    { table: 'team_season_qualifications', column: 'team_name' },
    { table: 'known_clubs', column: 'name' },
    { table: 'team_alternate_stadiums', column: 'team_name' },
    { table: 'hall_of_fame', column: 'team_name' },
    { table: 'stadiums', column: 'team_name' },
  ];

  // Don't wrap the sweep in db.transaction — in Postgres, one aborted
  // statement (e.g. a table that doesn't exist on this deploy) marks
  // the whole transaction unusable, so silently caught failures silently
  // sink every UPDATE that follows. Loose statements each commit on
  // their own; per-pair merges are already independent.
  const tx = db;
  const scanTable = async (
    table: string,
    column: string,
  ): Promise<{ scanned: number; matched: number }> => {
    const rows = (await tx.all(
      `SELECT DISTINCT ${column} AS v FROM ${table} WHERE ${column} IS NOT NULL AND TRIM(${column}) <> ''`,
    )) as Array<{ v: string }>;
    let matched = 0;
    for (const r of rows) {
      const raw = String(r.v ?? '');
      const trimmed = raw.trim();
      if (!trimmed || raw === into) continue;
      if (teamCompareKey(trimmed) !== fromKey) continue;
      await tx.run(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, into, raw);
      matched += 1;
    }
    return { scanned: rows.length, matched };
  };

  for (const t of targets) {
    try {
      const { scanned, matched } = await scanTable(t.table, t.column);
      summary.swept.push({ table: t.table, scanned, matched });
      if (t.countInto) {
        const c = (await tx.get(
          `SELECT CAST(COUNT(*) AS INTEGER) AS c FROM ${t.table} WHERE ${t.column} = ?`,
          into,
        )) as any;
        summary[t.countInto] = Number(c?.c) || 0;
      }
    } catch (e: any) {
      summary.errors.push({ table: t.table, message: e?.message ?? String(e) });
    }
  }

  // Overrides / one-row-per-team tables: same key sweep, then apply
  // the same collision policy as the exact-match version (keep the
  // survivor's row on collision).
  const singleRow: Array<{ table: string }> = [
    { table: 'team_home_stadiums' },
    { table: 'team_logos' },
    { table: 'team_short_names' },
    { table: 'team_display_names' },
    { table: 'team_color_overrides' },
  ];
  for (const t of singleRow) {
    try {
      const rows = (await tx.all(`SELECT team_name FROM ${t.table}`)) as Array<{ team_name: string }>;
      const dstExists = rows.some((r) => r.team_name === into);
      let matched = 0;
      for (const r of rows) {
        const raw = String(r.team_name ?? '');
        const trimmed = raw.trim();
        if (!trimmed || raw === into) continue;
        if (teamCompareKey(trimmed) !== fromKey) continue;
        if (dstExists) {
          await tx.run(`DELETE FROM ${t.table} WHERE team_name = ?`, raw);
        } else {
          await tx.run(`UPDATE ${t.table} SET team_name = ? WHERE team_name = ?`, into, raw);
        }
        matched += 1;
      }
      summary.swept.push({ table: t.table, scanned: rows.length, matched });
    } catch (e: any) {
      summary.errors.push({ table: t.table, message: e?.message ?? String(e) });
    }
  }

  // Remember the retired name so future ingest lands on the survivor.
  try {
    const intoKey = teamCompareKey(into);
    const rows = (await tx.all('SELECT alias, canonical FROM team_aliases')) as Array<{ alias: string; canonical: string }>;
    for (const r of rows) {
      if (teamCompareKey(r.canonical) === fromKey) {
        await tx.run('UPDATE team_aliases SET canonical = ? WHERE alias = ?', into, r.alias);
      }
    }
    for (const r of rows) {
      if (r.alias === into) {
        await tx.run('DELETE FROM team_aliases WHERE alias = ?', r.alias);
      } else if (teamCompareKey(r.alias) === intoKey) {
        await tx.run('UPDATE team_aliases SET canonical = ? WHERE alias = ?', into, r.alias);
      }
    }
    const existing = rows.find((r) => teamCompareKey(r.alias) === fromKey);
    if (existing) {
      await tx.run('UPDATE team_aliases SET canonical = ?, alias = ? WHERE alias = ?', into, from, existing.alias);
    } else {
      await tx.run('INSERT INTO team_aliases (alias, canonical) VALUES (?, ?)', from, into);
    }
  } catch (e: any) {
    summary.errors.push({ table: 'team_aliases', message: e?.message ?? String(e) });
  }

  return summary;
}

// GET /api/teams/duplicates — TSV of duplicate groups by default (each
// group on one line, tab-separated names), or ?format=json for scripts.
const TEAM_NAME_SOURCES: Array<{ table: string; column: string }> = [
  { table: 'matches', column: 'opponent' },
  { table: 'tenures', column: 'team_name' },
  { table: 'seasons', column: 'team_name' },
  { table: 'league_table_entries', column: 'team_name' },
  { table: 'team_short_names', column: 'team_name' },
  { table: 'team_display_names', column: 'team_name' },
  { table: 'team_logos', column: 'team_name' },
  { table: 'team_home_stadiums', column: 'team_name' },
  { table: 'team_alternate_stadiums', column: 'team_name' },
  { table: 'team_historical_placements', column: 'team_name' },
  { table: 'team_season_qualifications', column: 'team_name' },
  { table: 'known_clubs', column: 'name' },
  { table: 'hall_of_fame', column: 'team_name' },
  { table: 'stadiums', column: 'team_name' },
];

app.get('/api/teams/duplicates', async (req, res) => {
  try {
    const wantJson = String(req.query.format || '').toLowerCase() === 'json';
    // Track WHICH source each name came from so a leftover after a
    // merge is trivial to trace back to the table it lives in.
    const sourcesByName = new Map<string, Set<string>>();
    for (const src of TEAM_NAME_SOURCES) {
      try {
        const rows = (await db.all(
          `SELECT DISTINCT ${src.column} AS name FROM ${src.table} WHERE ${src.column} IS NOT NULL AND TRIM(${src.column}) <> ''`,
        )) as Array<{ name: string }>;
        for (const r of rows) {
          const t = (r.name ?? '').trim();
          if (!t) continue;
          const set = sourcesByName.get(t) ?? new Set<string>();
          set.add(src.table);
          sourcesByName.set(t, set);
        }
      } catch (_) { /* table missing on this deploy */ }
    }
    const groups = findDuplicateTeamGroups(sourcesByName.keys());
    if (wantJson) {
      const enriched = groups.map((g) => ({
        key: g.key,
        names: g.names.map((n) => ({ name: n, sources: Array.from(sourcesByName.get(n) ?? []).sort() })),
      }));
      res.json({ count: groups.length, groups: enriched });
      return;
    }
    const lines = groups.map((g) => g.names.join('\t'));
    res.type('text/plain; charset=utf-8').send(lines.join('\n'));
  } catch (e: any) {
    console.error('teams/duplicates:', e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/teams/merge — body { from, into } or { pairs: [{from, into}, …] }.
app.post('/api/teams/merge', async (req, res) => {
  const pairs: Array<{ from: string; into: string }> = [];
  if (Array.isArray(req.body?.pairs)) {
    for (const p of req.body.pairs) {
      const from = typeof p?.from === 'string' ? p.from.trim() : '';
      const into = typeof p?.into === 'string' ? p.into.trim() : '';
      if (from && into && from !== into) pairs.push({ from, into });
    }
  } else {
    const from = typeof req.body?.from === 'string' ? req.body.from.trim() : '';
    const into = typeof req.body?.into === 'string' ? req.body.into.trim() : '';
    if (from && into && from !== into) pairs.push({ from, into });
  }
  if (pairs.length === 0) {
    return res.status(400).json({ error: 'body must be { from, into } or { pairs: [{from, into}, ...] }' });
  }

  const results: Array<{ from: string; into: string; matches: number; leagueEntries: number; tenures: number; seasons: number }> = [];
  const failed: Array<{ from: string; into: string; error: string }> = [];
  for (const pair of pairs) {
    try {
      const summary = await mergeTeamNames(pair.from, pair.into);
      results.push({ ...pair, ...summary });
    } catch (e: any) {
      failed.push({ from: pair.from, into: pair.into, error: e.message ?? String(e) });
    }
  }
  res.json({ merged: results, failed });
});

// Stadium card: aggregated FM stats from matches + real-world stats + matches list.
// Scope: `?saveId=` restricts the record to one save (matches the Records tab's
// stadium rows), `?team=` restricts it to the seasons played under that club.
// With neither, the whole database is aggregated (every save, every club).
app.get('/api/stadiums/by-name/:name/details', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    const teamName = (req.query.team as string) || null;
    const rawSaveId = req.query.saveId;
    const saveId = rawSaveId !== undefined && rawSaveId !== null && String(rawSaveId).trim() !== ''
      ? Number(rawSaveId)
      : null;
    if (saveId !== null && !Number.isFinite(saveId)) {
      return res.status(400).json({ error: 'saveId must be a number' });
    }

    let stadium = await db.get('SELECT * FROM stadiums WHERE name = ?', stadiumName) as any;
    if (!stadium) {
      // Auto-create a placeholder so real-world data can still be attached.
      try {
        await db.run('INSERT INTO stadiums (name, is_active) VALUES (?, 1)', stadiumName);
      } catch (_) {
        // Unique constraint — concurrent request already created the row.
      }
      stadium = await db.get('SELECT * FROM stadiums WHERE name = ?', stadiumName);
    }

    // Scope the match set. saveId wins over team when both are supplied: it is
    // the narrower of the two (a club can be managed in more than one save).
    const where: string[] = ['m.stadium = ?'];
    const params: any[] = [stadiumName];
    if (saveId !== null) {
      where.push('t.save_id = ?');
      params.push(saveId);
    } else if (teamName) {
      where.push('COALESCE(s.team_name, t.team_name) = ?');
      params.push(teamName);
    }
    const matchesRows = await db.all(
      `SELECT m.id, m.opponent, m.competition, m.match_date, m.goals_for, m.goals_against,
              m.venue, m.season_id, s.name AS season_name
         FROM matches m
         LEFT JOIN seasons s ON s.id = m.season_id
         LEFT JOIN tenures t ON t.id = s.tenure_id
        WHERE ${where.join(' AND ')}
        ORDER BY (m.match_date IS NULL), m.match_date DESC, m.id DESC`,
      ...params) as any[];

    const aggregate = (rows: any[]) => {
      const total = rows.length;
      const wins = rows.filter(m => m.goals_for > m.goals_against).length;
      const draws = rows.filter(m => m.goals_for === m.goals_against).length;
      const losses = rows.filter(m => m.goals_for < m.goals_against).length;
      const goalsFor = rows.reduce((s, m) => s + (m.goals_for || 0), 0);
      const goalsAgainst = rows.reduce((s, m) => s + (m.goals_against || 0), 0);
      const cleanSheets = rows.filter(m => m.goals_against === 0).length;
      return { matches: total, wins, draws, losses, goalsFor, goalsAgainst, cleanSheets, winRate: total > 0 ? Number(((wins / total) * 100).toFixed(1)) : 0 };
    };
    const fmAll = aggregate(matchesRows);
    const fmHome = aggregate(matchesRows.filter(m => m.venue === 'home'));
    const fmAway = aggregate(matchesRows.filter(m => m.venue === 'away'));
    const fmNeutral = aggregate(matchesRows.filter(m => m.venue === 'neutral'));

    // Per-competition split, busiest first.
    const compMap = new Map<string, any[]>();
    for (const m of matchesRows) {
      const key = m.competition || 'Unknown';
      if (!compMap.has(key)) compMap.set(key, []);
      compMap.get(key)!.push(m);
    }
    const byCompetition = [...compMap.entries()]
      .map(([competition, rows]) => ({ competition, ...aggregate(rows) }))
      .sort((a, b) => b.matches - a.matches || a.competition.localeCompare(b.competition));

    // First / last visit + the seasons this ground appears in. match_date is a
    // plain ISO string, so a lexical min/max is also the chronological one.
    const dated = matchesRows.filter(m => m.match_date);
    const dates = dated.map(m => String(m.match_date)).sort();
    const seasonNames: string[] = [];
    for (const m of matchesRows) {
      if (m.season_name && !seasonNames.includes(m.season_name)) seasonNames.push(m.season_name);
    }
    const brief = (m: any) => m ? {
      id: m.id, opponent: m.opponent, competition: m.competition,
      match_date: m.match_date, goals_for: m.goals_for, goals_against: m.goals_against,
      venue: m.venue, season_name: m.season_name,
    } : null;
    const timeline = {
      firstVisit: dates.length > 0 ? dates[0] : null,
      lastVisit: dates.length > 0 ? dates[dates.length - 1] : null,
      seasons: seasonNames,
    };

    // Best / worst result at the ground: widest margin, goals scored breaking a tie.
    const margin = (m: any) => (m.goals_for || 0) - (m.goals_against || 0);
    const wins = matchesRows.filter(m => m.goals_for > m.goals_against);
    const losses = matchesRows.filter(m => m.goals_for < m.goals_against);
    const biggestWin = wins.length > 0
      ? wins.reduce((best, m) => (margin(m) > margin(best) || (margin(m) === margin(best) && m.goals_for > best.goals_for)) ? m : best, wins[0])
      : null;
    const heaviestDefeat = losses.length > 0
      ? losses.reduce((worst, m) => (margin(m) < margin(worst) || (margin(m) === margin(worst) && m.goals_against > worst.goals_against)) ? m : worst, losses[0])
      : null;

    const perMatch = {
      goalsFor: fmAll.matches > 0 ? Number((fmAll.goalsFor / fmAll.matches).toFixed(2)) : 0,
      goalsAgainst: fmAll.matches > 0 ? Number((fmAll.goalsAgainst / fmAll.matches).toFixed(2)) : 0,
    };

    // Image metadata only — the bytes are served by the /image endpoint so this
    // payload (and its localStorage mirror) stays small.
    let image: { hasImage: boolean; updatedAt: string | null; credit: string | null } = { hasImage: false, updatedAt: null, credit: null };
    try {
      const imgRow = await db.get('SELECT updated_at, credit FROM stadium_images WHERE stadium_name = ?', stadiumName) as any;
      if (imgRow) image = { hasImage: true, updatedAt: imgRow.updated_at ?? null, credit: imgRow.credit ?? null };
    } catch (_) {
      // Table not migrated in yet — treat as "no photo".
    }

    const realWorld = {
      wins: stadium.rw_wins || 0,
      draws: stadium.rw_draws || 0,
      losses: stadium.rw_losses || 0,
      goalsFor: stadium.rw_goals_for || 0,
      goalsAgainst: stadium.rw_goals_against || 0,
      notes: stadium.rw_notes || '',
    };
    const rwTotal = realWorld.wins + realWorld.draws + realWorld.losses;
    const combined = {
      matches: fmAll.matches + rwTotal,
      wins: fmAll.wins + realWorld.wins,
      draws: fmAll.draws + realWorld.draws,
      losses: fmAll.losses + realWorld.losses,
      goalsFor: fmAll.goalsFor + realWorld.goalsFor,
      goalsAgainst: fmAll.goalsAgainst + realWorld.goalsAgainst,
    };
    const combinedTotal = combined.matches;
    (combined as any).winRate = combinedTotal > 0 ? Number(((combined.wins / combinedTotal) * 100).toFixed(1)) : 0;

    res.json({
      stadium: {
        id: stadium.id,
        name: stadium.name,
        city: stadium.city,
        country: stadium.country,
        capacity: stadium.capacity,
        team_name: stadium.team_name,
      },
      teamName,
      scope: { saveId, teamName, kind: saveId !== null ? 'save' : teamName ? 'team' : 'all' },
      image,
      fm: { all: fmAll, home: fmHome, away: fmAway, neutral: fmNeutral },
      realWorld: { ...realWorld, matches: rwTotal, winRate: rwTotal > 0 ? Number(((realWorld.wins / rwTotal) * 100).toFixed(1)) : 0 },
      combined,
      byCompetition,
      timeline,
      extremes: { biggestWin: brief(biggestWin), heaviestDefeat: brief(heaviestDefeat) },
      perMatch,
      matches: matchesRows,
    });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});
// Grounds with no photo yet — the gap list to go back to a search with.
// `?saveId=`/`?team=` narrows it to grounds actually played at; without
// either, it reports the whole catalogue.
app.get('/api/stadiums/images/missing', async (req, res) => {
  try {
    const teamName = (req.query.team as string) || null;
    const rawSaveId = req.query.saveId;
    const saveId = rawSaveId !== undefined && rawSaveId !== null && String(rawSaveId).trim() !== ''
      ? Number(rawSaveId)
      : null;
    if (saveId !== null && !Number.isFinite(saveId)) {
      return res.status(400).json({ error: 'saveId must be a number' });
    }

    const withImage = new Set((await db.all('SELECT stadium_name FROM stadium_images') as any[])
      .map((r: any) => r.stadium_name));

    let names: string[];
    let scope: string;
    if (saveId !== null || teamName) {
      const where: string[] = ["m.stadium IS NOT NULL", "m.stadium != ''"];
      const params: any[] = [];
      if (saveId !== null) { where.push('t.save_id = ?'); params.push(saveId); }
      else { where.push('COALESCE(se.team_name, t.team_name) = ?'); params.push(teamName); }
      const rows = await db.all(
        `SELECT DISTINCT m.stadium AS stadium
           FROM matches m
           LEFT JOIN seasons se ON se.id = m.season_id
           LEFT JOIN tenures t ON t.id = se.tenure_id
          WHERE ${where.join(' AND ')}`, ...params) as any[];
      names = rows.map((r: any) => r.stadium);
      scope = saveId !== null ? 'save' : 'team';
    } else {
      const rows = await db.all('SELECT name FROM stadiums ORDER BY name') as any[];
      names = rows.map((r: any) => r.name);
      scope = 'catalogue';
    }

    const meta = await db.all('SELECT name, city, country, capacity, team_name FROM stadiums') as any[];
    const metaByName = new Map(meta.map((r: any) => [r.name, r]));
    const missing = names
      .filter((n) => !withImage.has(n))
      .map((n) => {
        const m = metaByName.get(n);
        return {
          stadium: n,
          city: m?.city ?? null,
          country: m?.country ?? null,
          capacity: m?.capacity ?? null,
          team_name: m?.team_name ?? null,
        };
      })
      .sort((a, b) => a.stadium.localeCompare(b.stadium));

    res.json({ scope, total: names.length, withImage: names.length - missing.length, missingCount: missing.length, missing });
  } catch (error: any) {
    console.error('[stadiums/images/missing]', error);
    res.status(500).json({ error: error.message });
  }
});

// Bulk stadium photos from picked files, the counterpart to
// /api/admin/import-photos-by-fm-id. Player facepack files are named by UID
// so the key is exact; we store no UID for a ground, so these are matched on
// the file's *name* — see src/stadiumNameMatch.ts for the folding rules.
// Body: { photos: [{ stadium, image_data_url }, ...] }
// Like the player importer, an existing photo is kept unless `overwrite`.
app.post('/api/admin/import-stadium-photos', async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.photos) ? req.body.photos : null;
    if (!rows) return res.status(400).json({ error: 'body must be { photos: [{stadium, image_data_url}, ...] }' });
    if (rows.length > 60) return res.status(400).json({ error: 'at most 60 photos per request — send them in batches' });
    const overwrite = req.body?.overwrite === true;

    // Everything we could reasonably call a known ground: the catalogue plus
    // any name that has actually appeared on a match.
    const catalogue = (await db.all('SELECT name FROM stadiums') as any[]).map((r: any) => r.name);
    const played = (await db.all("SELECT DISTINCT stadium FROM matches WHERE stadium IS NOT NULL AND stadium != ''") as any[])
      .map((r: any) => r.stadium);
    const index = buildStadiumIndex([...catalogue, ...played]);

    const existing = new Set((await db.all('SELECT stadium_name FROM stadium_images') as any[])
      .map((r: any) => r.stadium_name));

    const result = {
      imported: [] as string[],
      skipped_existing: [] as string[],
      unmapped: [] as string[],
      ambiguous: [] as string[],
      failed: [] as Array<{ stadium: string; reason: string }>,
    };

    for (const row of rows) {
      const supplied = String(row?.stadium ?? row?.file ?? '').trim();
      const dataUrl = String(row?.image_data_url ?? '').trim();
      try {
        if (!supplied) { result.failed.push({ stadium: '(unnamed file)', reason: 'no file name' }); continue; }

        const match = matchStadiumFile(supplied, index);
        if (match.status === 'ambiguous') { result.ambiguous.push(supplied); continue; }
        if (match.status === 'unmatched') { result.unmapped.push(supplied); continue; }
        const stadium = match.stadium;

        if (!overwrite && existing.has(stadium)) { result.skipped_existing.push(stadium); continue; }

        if (!dataUrl) { result.failed.push({ stadium, reason: 'no image data' }); continue; }
        if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
          result.failed.push({ stadium, reason: 'not a base64 data: image URL' }); continue;
        }
        if (dataUrl.length > STADIUM_IMAGE_MAX_BYTES) {
          result.failed.push({ stadium, reason: `too large (${Math.round(dataUrl.length / 1024)} KB)` }); continue;
        }

        const credit = row?.credit ? String(row.credit).trim().slice(0, 300) || null : null;
        if (db.isPg) {
          await db.run(
            `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT (stadium_name) DO UPDATE SET
               image_data_url = EXCLUDED.image_data_url,
               credit = EXCLUDED.credit,
               updated_at = CURRENT_TIMESTAMP`,
            stadium, dataUrl, credit);
        } else {
          await db.run(
            `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT (stadium_name) DO UPDATE SET
               image_data_url = excluded.image_data_url,
               credit = excluded.credit,
               updated_at = CURRENT_TIMESTAMP`,
            stadium, dataUrl, credit);
        }
        existing.add(stadium);
        result.imported.push(stadium);
      } catch (e: any) {
        result.failed.push({ stadium: supplied || '(unnamed file)', reason: e?.message ?? String(e) });
      }
    }

    res.json(result);
  } catch (error: any) {
    console.error('[import-stadium-photos]', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Bulk stadium-photo import ─────────────────────────────────────────
// Takes the CSV an LLM produced (stadium + a Wikimedia Commons link, plus the
// licence fields) and fills in the photos in one call, because doing 400-odd
// grounds by hand through the sheet is not a plan.
//
// Only Wikimedia is ever contacted, and only via a URL this server rebuilds
// from the file name — see src/stadiumImageImport.ts for why that matters.
const IMPORT_MAX_ITEMS = 50;
const IMPORT_CONCURRENCY = 3;

app.post('/api/stadiums/images/import', async (req, res) => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'body must be { items: [{ stadium, image_url, ... }] }' });
    }
    if (items.length > IMPORT_MAX_ITEMS) {
      return res.status(400).json({ error: `at most ${IMPORT_MAX_ITEMS} items per request — send the list in batches` });
    }
    const overwrite = req.body?.overwrite === true;
    const dryRun = req.body?.dryRun === true;

    // Which grounds already have a photo, so a re-run is cheap and safe.
    const existingRows = await db.all('SELECT stadium_name FROM stadium_images') as any[];
    const existing = new Set(existingRows.map((r: any) => r.stadium_name));
    // Known ground names, so a typo in the CSV is reported rather than
    // silently creating a photo nothing will ever display.
    const knownRows = await db.all('SELECT name FROM stadiums') as any[];
    const known = new Set(knownRows.map((r: any) => r.name));

    const imported: any[] = [];
    const skipped: any[] = [];
    const failed: any[] = [];

    // Sequential within each worker, a few workers in parallel — enough to
    // get through a batch quickly without hammering Commons.
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const index = cursor++;
        if (index >= items.length) return;
        const item = items[index] ?? {};
        const stadium = String(item.stadium ?? item.name ?? '').trim();
        const reference = String(item.image_url ?? item.url ?? '').trim();
        try {
          if (!stadium) throw new Error('missing stadium name');
          if (!reference || /^not found$/i.test(reference)) {
            skipped.push({ stadium, reason: 'no image supplied' });
            continue;
          }
          if (!overwrite && existing.has(stadium)) {
            skipped.push({ stadium, reason: 'already has a photo' });
            continue;
          }

          const fetched = await fetchStadiumImage(reference, STADIUM_IMAGE_MAX_BYTES);
          const credit = buildCredit(item);

          if (!dryRun) {
            if (db.isPg) {
              await db.run(
                `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
                 VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                 ON CONFLICT (stadium_name) DO UPDATE SET
                   image_data_url = EXCLUDED.image_data_url,
                   credit = EXCLUDED.credit,
                   updated_at = CURRENT_TIMESTAMP`,
                stadium, fetched.dataUrl, credit);
            } else {
              await db.run(
                `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
                 VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                 ON CONFLICT (stadium_name) DO UPDATE SET
                   image_data_url = excluded.image_data_url,
                   credit = excluded.credit,
                   updated_at = CURRENT_TIMESTAMP`,
                stadium, fetched.dataUrl, credit);
            }
            existing.add(stadium);
          }

          imported.push({
            stadium,
            kb: Math.round(fetched.bytes / 1024),
            width: fetched.width,
            credit,
            unknownStadium: !known.has(stadium) || undefined,
          });
        } catch (e: any) {
          failed.push({ stadium: stadium || `item ${index + 1}`, reason: e?.message || 'import failed' });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, items.length) }, worker));

    res.json({
      dryRun,
      requested: items.length,
      importedCount: imported.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      imported,
      skipped,
      failed,
    });
  } catch (error: any) {
    console.error('[stadium image import]', error);
    res.status(500).json({ error: error.message });
  }
});

// ── Stadium photo ─────────────────────────────────────────────────────
// Same rules as team logos / player photos: a base-64 data URL, capped so a
// ground photo can't balloon the database. Stored in its own table and served
// by its own endpoint (below) so the stadium JSON — which the client mirrors
// into localStorage — never carries the image bytes.
const STADIUM_IMAGE_MAX_BYTES = 600 * 1024;

app.put('/api/stadiums/by-name/:name/image', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    const dataUrl = String(req.body?.image_data_url || '').trim();
    const credit = req.body?.credit === undefined || req.body?.credit === null
      ? null
      : String(req.body.credit).trim().slice(0, 300) || null;
    // Caption-only update: keep the stored bytes rather than making the client
    // re-upload the whole photo just to change a line of text.
    if (!dataUrl) {
      const existing = await db.get('SELECT stadium_name FROM stadium_images WHERE stadium_name = ?', stadiumName) as any;
      if (!existing) return res.status(400).json({ error: 'image_data_url required' });
      await db.run('UPDATE stadium_images SET credit = ?, updated_at = CURRENT_TIMESTAMP WHERE stadium_name = ?', credit, stadiumName);
      const updated = await db.get('SELECT updated_at FROM stadium_images WHERE stadium_name = ?', stadiumName) as any;
      return res.json({ success: true, updatedAt: updated?.updated_at ?? null });
    }
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
      return res.status(400).json({ error: 'image_data_url must be a base64 data: image URL' });
    }
    if (dataUrl.length > STADIUM_IMAGE_MAX_BYTES) {
      return res.status(413).json({ error: 'image must be 600 KB or smaller (data URL length)' });
    }
    if (db.isPg) {
      await db.run(
        `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (stadium_name) DO UPDATE SET
           image_data_url = EXCLUDED.image_data_url,
           credit = EXCLUDED.credit,
           updated_at = CURRENT_TIMESTAMP`,
        stadiumName, dataUrl, credit);
    } else {
      await db.run(
        `INSERT INTO stadium_images (stadium_name, image_data_url, credit, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (stadium_name) DO UPDATE SET
           image_data_url = excluded.image_data_url,
           credit = excluded.credit,
           updated_at = CURRENT_TIMESTAMP`,
        stadiumName, dataUrl, credit);
    }
    const row = await db.get('SELECT updated_at FROM stadium_images WHERE stadium_name = ?', stadiumName) as any;
    res.json({ success: true, updatedAt: row?.updated_at ?? null });
  } catch (error: any) {
    console.error('stadium image set:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/stadiums/by-name/:name/image', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    await db.run('DELETE FROM stadium_images WHERE stadium_name = ?', stadiumName);
    res.json({ success: true });
  } catch (error: any) {
    console.error('stadium image clear:', error);
    res.status(500).json({ error: error.message });
  }
});

// Serves the stored photo as real image bytes so <img src> can point straight
// at it and the browser can cache it. 404 when the ground has no photo.
app.get('/api/stadiums/by-name/:name/image', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    const row = await db.get('SELECT image_data_url, updated_at FROM stadium_images WHERE stadium_name = ?', stadiumName) as any;
    if (!row?.image_data_url) return res.status(404).json({ error: 'No image for this stadium' });
    const match = /^data:(image\/[a-z+]+);base64,(.*)$/i.exec(row.image_data_url);
    if (!match) return res.status(500).json({ error: 'Stored image is malformed' });
    const buf = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Content-Length', String(buf.length));
    // Immutable per version: callers append ?v=<updated_at>, so a new upload
    // is a new URL and the old one can be cached hard.
    res.setHeader('Cache-Control', req.query.v ? 'private, max-age=31536000, immutable' : 'private, max-age=60');
    res.end(buf);
  } catch (error: any) {
    console.error('stadium image get:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update a stadium's own details — city / country / capacity / home club.
// Auto-creates the row so a ground that only ever appeared on a match can be
// filled in from the stadium sheet. Blank strings clear a field; an omitted
// field is left untouched.
app.put('/api/stadiums/by-name/:name', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    const { city, country, capacity, team_name } = req.body ?? {};

    let parsedCapacity: number | null | undefined;
    if (capacity !== undefined) {
      if (capacity === null || String(capacity).trim() === '') {
        parsedCapacity = null;
      } else {
        const n = Number(capacity);
        if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: 'capacity must be a non-negative number' });
        parsedCapacity = Math.round(n);
      }
    }
    const text = (v: any) => (v === null || String(v).trim() === '' ? null : String(v).trim());

    const existing = await db.get('SELECT id FROM stadiums WHERE name = ?', stadiumName) as any;
    if (!existing) {
      await db.run('INSERT INTO stadiums (name, is_active, city, country, capacity, team_name, is_user_edited) VALUES (?, 1, ?, ?, ?, ?, 1)',
        stadiumName,
        city === undefined ? null : text(city),
        country === undefined ? null : text(country),
        parsedCapacity === undefined ? null : parsedCapacity,
        team_name === undefined ? null : text(team_name));
    } else {
      const sets: string[] = [];
      const params: any[] = [];
      if (city !== undefined) { sets.push('city = ?'); params.push(text(city)); }
      if (country !== undefined) { sets.push('country = ?'); params.push(text(country)); }
      if (parsedCapacity !== undefined) { sets.push('capacity = ?'); params.push(parsedCapacity); }
      if (team_name !== undefined) { sets.push('team_name = ?'); params.push(text(team_name)); }
      if (sets.length === 0) return res.status(400).json({ error: 'Nothing to update' });
      // Mark the row as hand-edited so the startup seed resync stops
      // force-overwriting it back to the shipped values.
      sets.push('is_user_edited = 1');
      params.push(existing.id);
      await db.run(`UPDATE stadiums SET ${sets.join(', ')} WHERE id = ?`, ...params);
    }
    const row = await db.get('SELECT id, name, city, country, capacity, team_name FROM stadiums WHERE name = ?', stadiumName);
    res.json({ success: true, stadium: row });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

// Update real-world stats for a stadium (auto-creates the row if missing).
app.put('/api/stadiums/by-name/:name/real-world', async (req, res) => {
  try {
    const stadiumName = decodeURIComponent(req.params.name);
    const { wins, draws, losses, goalsFor, goalsAgainst, notes } = req.body;
    const numWins = Math.max(0, Number(wins) || 0);
    const numDraws = Math.max(0, Number(draws) || 0);
    const numLosses = Math.max(0, Number(losses) || 0);
    const numGF = Math.max(0, Number(goalsFor) || 0);
    const numGA = Math.max(0, Number(goalsAgainst) || 0);
    const existing = await db.get('SELECT id FROM stadiums WHERE name = ?', stadiumName) as any;
    if (!existing) {
      await db.run('INSERT INTO stadiums (name, is_active, rw_wins, rw_draws, rw_losses, rw_goals_for, rw_goals_against, rw_notes) VALUES (?, 1, ?, ?, ?, ?, ?, ?)',
        stadiumName, numWins, numDraws, numLosses, numGF, numGA, notes || null);
    } else {
      await db.run('UPDATE stadiums SET rw_wins = ?, rw_draws = ?, rw_losses = ?, rw_goals_for = ?, rw_goals_against = ?, rw_notes = ? WHERE id = ?',
        numWins, numDraws, numLosses, numGF, numGA, notes || null, existing.id);
    }
    res.json({ success: true });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

// Get all known clubs for autocomplete
app.get('/api/known-clubs', async (_req, res) => {
  try {
    const clubs = await db.all('SELECT name, league, country FROM known_clubs ORDER BY name ASC');
    res.json(clubs);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Delete a transfer event
app.delete('/api/player-transfers/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM player_transfers WHERE id = ?', Number(req.params.id));
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Get transfers for a season (arrivals + departures from player_transfers table)
app.get('/api/seasons/:id/transfers', async (req, res) => {
  const seasonId = Number(req.params.id);
  try {
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    // Arrivals = transfer events in this season with arrival types
    const arrivals = await db.all(
      `SELECT pt.*, p.name, p.position, s.name as season_name
       FROM player_transfers pt JOIN players p ON pt.player_id = p.id LEFT JOIN seasons s ON pt.season_id = s.id
       WHERE pt.season_id = ? AND pt.transfer_type IN ('Bought', 'Free', 'Loan', 'Returned')
       ORDER BY p.name ASC`,
      seasonId
    ) as any[];

    // Departures = transfer events in this season with departure types
    const departures = await db.all(
      `SELECT pt.*, p.name, p.position, s.name as season_name
       FROM player_transfers pt JOIN players p ON pt.player_id = p.id LEFT JOIN seasons s ON pt.season_id = s.id
       WHERE pt.season_id = ? AND pt.transfer_type IN ('Sold', 'Released', 'Loan Out', 'Retired')
       ORDER BY p.name ASC`,
      seasonId
    ) as any[];

    // Financial summary
    const spent = arrivals.filter((t: any) => ['Bought', 'Loan'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
    const received = departures.filter((t: any) => ['Sold', 'Loan Out'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);

    // Per-player profit/loss (across ALL seasons, not just this one)
    const allPlayerIds = [...new Set([...arrivals.map((a: any) => a.player_id), ...departures.map((d: any) => d.player_id)])];
    const playerFinances: Record<number, { spent: number; received: number; net: number }> = {};
    if (allPlayerIds.length > 0) {
      const pPlaceholders = allPlayerIds.map(() => '?').join(',');
      const allPlayerTransfers = await db.all(
        `SELECT * FROM player_transfers WHERE player_id IN (${pPlaceholders})`, ...allPlayerIds
      ) as any[];
      for (const pid of allPlayerIds) {
        const pt = allPlayerTransfers.filter((t: any) => t.player_id === pid);
        const pSpent = pt.filter((t: any) => ['Bought', 'Loan'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
        const pReceived = pt.filter((t: any) => ['Sold', 'Loan Out'].includes(t.transfer_type)).reduce((sum: number, t: any) => sum + parseFee(t.fee), 0);
        if (pSpent > 0 || pReceived > 0) playerFinances[pid] = { spent: pSpent, received: pReceived, net: pReceived - pSpent };
      }
    }

    res.json({
      arrivals, departures, seasonName: season.name,
      finances: (spent > 0 || received > 0) ? { spent, received, net: received - spent } : null,
      playerFinances,
    });
  } catch (error: any) {
    console.error('Error getting transfers:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get all players (for search/autocomplete)
app.get('/api/players', async (req, res) => {
  try {
    const players = await db.all('SELECT id, name, position, birth_date, secondary_positions, retired FROM players ORDER BY name ASC');
    res.json(players);
  } catch (error) {
    console.error('Error fetching players:', error);
    res.status(500).json({ error: 'Failed to fetch players' });
  }
});

// Cleanup: remove players with 0 match appearances and no hall of fame entries
app.delete('/api/players/cleanup', async (req, res) => {
  try {
    const orphans = await db.all(`
      SELECT p.id, p.name FROM players p
      WHERE NOT EXISTS (SELECT 1 FROM match_player_stats mps WHERE mps.player_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM hall_of_fame hof WHERE hof.player_name = p.name)
        AND NOT EXISTS (SELECT 1 FROM match_goals mg WHERE mg.player_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM match_goals mg2 WHERE mg2.assist_player_id = p.id)
    `) as any[];
    await db.transaction(async (tx) => {
      for (const p of orphans) {
        await tx.run('DELETE FROM player_transfers WHERE player_id = ?', p.id);
        await tx.run('DELETE FROM players WHERE id = ?', p.id);
      }
    });
    res.json({ success: true, removed: orphans.length, names: orphans.map((p: any) => p.name) });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Permanently delete a player and their entire footprint. Used by the Edit
// Player sheet's "Delete player" action — primarily for past / Hall-of-Fame
// entries the user no longer wants, but works for any player. Match score
// totals (matches.goals_for/against) are stored on the match and stay intact;
// only this player's attribution (stats, goal events, transfers, HoF rows) is
// removed.
app.delete('/api/players/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid player id' });
  try {
    const player = await db.get('SELECT id, name FROM players WHERE id = ?', id) as any;
    if (!player) return res.status(404).json({ error: 'Player not found' });
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM match_player_stats WHERE player_id = ?', id);
      try { await tx.run('DELETE FROM match_goals WHERE player_id = ?', id); } catch { /* table may not exist */ }
      try { await tx.run('UPDATE match_goals SET assist_player_id = NULL WHERE assist_player_id = ?', id); } catch { /* best-effort */ }
      await tx.run('DELETE FROM player_transfers WHERE player_id = ?', id);
      await tx.run('DELETE FROM hall_of_fame WHERE player_name = ?', player.name);
      await tx.run('DELETE FROM players WHERE id = ?', id);
    });
    res.json({ success: true, deleted: player.name });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add a player to a match
app.post('/api/matches/:id/players', async (req, res) => {
  const matchId = Number(req.params.id);
  if (!Number.isFinite(matchId)) return res.status(400).json({ error: 'invalid matchId' });
  try {
    const { player_id, name, position } = req.body;
    let finalPlayerId = player_id;

    if (!finalPlayerId && name) {
      // Create new player or get existing
      try {
        await db.run(
          db.isPg ? 'INSERT INTO players (name) VALUES (?) ON CONFLICT (name) DO NOTHING' : 'INSERT OR IGNORE INTO players (name) VALUES (?)',
          name.trim());
      } catch (insertErr: any) {
        console.error('Player INSERT error:', insertErr.message);
      }
      const row = await db.get('SELECT id FROM players WHERE name = ?', name.trim()) as { id: number } | undefined;
      if (!row) return res.status(500).json({ error: `Failed to create player "${name.trim()}"` });
      finalPlayerId = row.id;
      if (position) {
        try {
          await db.run('UPDATE players SET position = ? WHERE id = ?', position, finalPlayerId);
        } catch (posErr: any) {
          console.error('Player position UPDATE error:', posErr.message);
        }
      }
    }

    if (!finalPlayerId) return res.status(400).json({ error: 'Player ID or name is required' });

    // Check if player already exists in this match — if so, just return success (re-adding after removal in edit)
    const existing = await db.get('SELECT id FROM match_player_stats WHERE match_id = ? AND player_id = ?', matchId, finalPlayerId);
    if (existing) {
      const player = await db.get('SELECT id, name, position FROM players WHERE id = ?', finalPlayerId) as any;
      return res.json({ success: true, player_id: finalPlayerId, name: player?.name, position: player?.position });
    }

    await db.run(
      'INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES (?, ?, 0, 0, 0, 0, 0)',
      matchId, finalPlayerId);

    const player = await db.get('SELECT id, name, position FROM players WHERE id = ?', finalPlayerId) as any;
    res.json({ success: true, player_id: finalPlayerId, name: player?.name, position: player?.position });
  } catch (error) {
    console.error('Error adding player to match:', error);
    res.status(500).json({ error: 'Failed to add player to match' });
  }
});

// Export all data as JSON backup
app.get('/api/export', async (req, res) => {
  try {
    const data = {
      version: 1,
      exported_at: new Date().toISOString(),
      seasons: await db.all('SELECT * FROM seasons'),
      players: await db.all('SELECT * FROM players'),
      matches: await db.all('SELECT * FROM matches'),
      match_player_stats: await db.all('SELECT * FROM match_player_stats'),
      match_goals: await db.all('SELECT * FROM match_goals'),
      season_competitions: await db.all('SELECT * FROM season_competitions'),
      season_trophies: await db.all('SELECT * FROM season_trophies'),
    };
    res.setHeader('Content-Disposition', `attachment; filename=fm_backup_${new Date().toISOString().slice(0, 10)}.json`);
    res.json(data);
  } catch (error) {
    console.error('Error exporting data:', error);
    res.status(500).json({ error: 'Failed to export data' });
  }
});

// Import data from JSON backup
app.post('/api/import', async (req, res) => {
  const data = req.body;
  if (!data || !data.seasons || !data.players) {
    return res.status(400).json({ error: 'Invalid backup file' });
  }

  try {
    await db.transaction(async (tx) => {
      // Clear existing data in reverse dependency order
      await tx.run('DELETE FROM match_goals');
      await tx.run('DELETE FROM match_player_stats');
      await tx.run('DELETE FROM matches');
      await tx.run('DELETE FROM season_competitions');
      await tx.run('DELETE FROM season_trophies');
      await tx.run('DELETE FROM players');
      await tx.run('DELETE FROM seasons');

      // Reset autoincrement counters (SQLite only)
      if (!db.isPg) {
        await tx.run("DELETE FROM sqlite_sequence WHERE name IN ('seasons','players','matches','match_player_stats','match_goals','season_competitions','season_trophies')");
      }

      // Insert seasons
      if (data.seasons?.length) {
        for (const s of data.seasons) {
          await tx.run('INSERT INTO seasons (id, name, created_at, team_name, team_color, tenure_id, league_name, is_ended, league_position, team_color_2) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            s.id, s.name, s.created_at, s.team_name || null, s.team_color || null,
            s.tenure_id || null, s.league_name || null, s.is_ended || 0, s.league_position || null, s.team_color_2 || null);
        }
      }

      // Insert players
      if (data.players?.length) {
        for (const p of data.players) {
          await tx.run(`INSERT INTO players (id, name, position, retired, birth_date, secondary_positions, shirt_number, is_youth,
            signed_from, transfer_type, transfer_fee, signed_season_id, left_to, departure_type, departure_fee, alerts_muted)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            p.id, p.name, p.position || null, p.retired || 0, p.birth_date || null, p.secondary_positions || null,
            p.shirt_number || null, p.is_youth || 0, p.signed_from || null, p.transfer_type || null, p.transfer_fee || null,
            p.signed_season_id || null, p.left_to || null, p.departure_type || null, p.departure_fee || null, p.alerts_muted || 0);
        }
      }

      // Insert matches
      if (data.matches?.length) {
        for (const m of data.matches) {
          await tx.run(`INSERT INTO matches (id, season_id, created_at, opponent, competition, goals_for, goals_against,
            possession, xg, oppda, shot_conversion, match_date, shots_on_target, total_shots, penalties_won, penalties_scored,
            corners, fouls, crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork, final_third_passes,
            offsides, own_goals, venue, opponent_manager, opponent_formation, has_advanced_stats, stadium) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            m.id, m.season_id, m.created_at, m.opponent, normalizeCompetition(m.competition),
            m.goals_for || 0, m.goals_against || 0, m.possession || 0, m.xg || 0, m.oppda || 0, m.shot_conversion || 0,
            m.match_date || null, m.shots_on_target || 0, m.total_shots || 0, m.penalties_won || 0, m.penalties_scored || 0,
            m.corners || 0, m.fouls || 0, m.crosses_completed || 0, m.crosses_total || 0, m.clear_cut_chances || 0,
            m.pass_accuracy || 0, m.woodwork || 0, m.final_third_passes || 0, m.offsides || 0, m.own_goals || 0,
            normalizeVenue(m.venue || 'home'), m.opponent_manager || null, m.opponent_formation || null,
            m.has_advanced_stats || 0, m.stadium || null);
        }
      }

      // Insert match_player_stats
      if (data.match_player_stats?.length) {
        for (const mps of data.match_player_stats) {
          await tx.run('INSERT INTO match_player_stats (id, match_id, player_id, goals, assists, rating, yellow_cards, red_cards, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            mps.id, mps.match_id, mps.player_id, mps.goals || 0, mps.assists || 0, mps.rating || 0, mps.yellow_cards || 0, mps.red_cards || 0, mps.position || null);
        }
      }

      // Insert match_goals
      if (data.match_goals?.length) {
        for (const g of data.match_goals) {
          await tx.run('INSERT INTO match_goals (id, match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            g.id, g.match_id, g.player_id, g.minute, g.is_own_goal || 0, g.is_penalty || 0, g.og_player_name || null, g.assist_player_id || null);
        }
      }

      // Insert season_competitions (deduplicate after normalization)
      if (data.season_competitions?.length) {
        for (const c of data.season_competitions) {
          await tx.run(
            db.isPg
              ? 'INSERT INTO season_competitions (id, season_id, competition) VALUES (?, ?, ?) ON CONFLICT DO NOTHING'
              : 'INSERT OR IGNORE INTO season_competitions (id, season_id, competition) VALUES (?, ?, ?)',
            c.id, c.season_id, normalizeCompetition(c.competition));
        }
      }

      // Insert season_trophies (deduplicate after normalization)
      if (data.season_trophies?.length) {
        for (const t of data.season_trophies) {
          await tx.run(
            db.isPg
              ? 'INSERT INTO season_trophies (id, season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING'
              : 'INSERT OR IGNORE INTO season_trophies (id, season_id, competition, result, details, season_label) VALUES (?, ?, ?, ?, ?, ?)',
            t.id, t.season_id, normalizeCompetition(t.competition), t.result, t.details || null, t.season_label || null);
        }
      }
    });

    const matchCount = await db.get('SELECT COUNT(*) as count FROM matches') as any;
    const seasonCount = await db.get('SELECT COUNT(*) as count FROM seasons') as any;
    res.json({ success: true, seasons: seasonCount?.count ?? 0, matches: matchCount?.count ?? 0 });
  } catch (error) {
    console.error('Error importing data:', error);
    res.status(500).json({ error: 'Failed to import data: ' + (error as Error).message });
  }
});

// ============================================================
// FEATURE: Player Power Rankings
// ============================================================
app.get('/api/seasons/:id/power-rankings', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });
  const windowSize = Number(req.query.window) || 5;

  try {
    const matches = await db.all(
      "SELECT id, opponent, match_date, competition, goals_for, goals_against FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, '9999-12-31') ASC, id ASC",
      seasonId) as any[];

    const allMps = await db.all(`
      SELECT mps.*, p.name, p.position FROM match_player_stats mps
      JOIN players p ON mps.player_id = p.id
      JOIN matches m ON mps.match_id = m.id
      WHERE m.season_id = ?
      ORDER BY COALESCE(m.match_date, '9999-12-31') ASC, m.id ASC
    `, seasonId) as any[];

    // Group stats by player
    const playerMatchMap = new Map<number, { name: string; position: string | null; matchStats: { match_id: number; goals: number; assists: number; rating: number; yellow_cards: number; red_cards: number; matchIndex: number }[] }>();

    matches.forEach((m: any, idx: number) => {
      const playersInMatch = allMps.filter((mps: any) => mps.match_id === m.id);
      playersInMatch.forEach((mps: any) => {
        if (!playerMatchMap.has(mps.player_id)) {
          playerMatchMap.set(mps.player_id, { name: mps.name, position: mps.position, matchStats: [] });
        }
        playerMatchMap.get(mps.player_id)!.matchStats.push({
          match_id: m.id, goals: mps.goals, assists: mps.assists,
          rating: mps.rating || 0, yellow_cards: mps.yellow_cards || 0,
          red_cards: mps.red_cards || 0, matchIndex: idx,
        });
      });
    });

    const rankings: any[] = [];
    playerMatchMap.forEach((data, playerId) => {
      const stats = data.matchStats;
      const totalMatches = stats.length;
      if (totalMatches < 2) return; // Need at least 2 matches for trend

      const totalGoals = stats.reduce((s, m) => s + m.goals, 0);
      const totalAssists = stats.reduce((s, m) => s + m.assists, 0);
      const ratedStats = stats.filter(s => s.rating > 0);
      const seasonAvgRating = ratedStats.length > 0 ? ratedStats.reduce((s, m) => s + m.rating, 0) / ratedStats.length : 0;

      // Last N matches form
      const recentStats = stats.slice(-windowSize);
      const recentRated = recentStats.filter(s => s.rating > 0);
      const recentAvgRating = recentRated.length > 0 ? recentRated.reduce((s, m) => s + m.rating, 0) / recentRated.length : 0;
      const recentGoals = recentStats.reduce((s, m) => s + m.goals, 0);
      const recentAssists = recentStats.reduce((s, m) => s + m.assists, 0);
      const recentGoalsPerMatch = recentStats.length > 0 ? recentGoals / recentStats.length : 0;
      const recentAssistsPerMatch = recentStats.length > 0 ? recentAssists / recentStats.length : 0;
      const seasonGoalsPerMatch = totalMatches > 0 ? totalGoals / totalMatches : 0;
      const seasonAssistsPerMatch = totalMatches > 0 ? totalAssists / totalMatches : 0;

      // Trend calculation: compare recent form to season average
      const ratingDiff = recentAvgRating - seasonAvgRating;
      const goalsDiff = recentGoalsPerMatch - seasonGoalsPerMatch;
      const assistsDiff = recentAssistsPerMatch - seasonAssistsPerMatch;

      // Power score = weighted combination
      const powerScore = (recentAvgRating * 10) + (recentGoalsPerMatch * 15) + (recentAssistsPerMatch * 10);

      // Trend direction
      let trend: 'rising' | 'falling' | 'stable' = 'stable';
      if (ratingDiff > 0.3 || goalsDiff > 0.15) trend = 'rising';
      else if (ratingDiff < -0.3 || goalsDiff < -0.15) trend = 'falling';

      // Match-by-match rating history for sparkline
      const ratingHistory = stats.map(s => ({ rating: s.rating, goals: s.goals, assists: s.assists }));

      rankings.push({
        playerId, name: data.name, position: data.position,
        totalMatches, totalGoals, totalAssists,
        seasonAvgRating: Number(seasonAvgRating.toFixed(2)),
        recentAvgRating: Number(recentAvgRating.toFixed(2)),
        recentGoals, recentAssists,
        recentGoalsPerMatch: Number(recentGoalsPerMatch.toFixed(2)),
        recentAssistsPerMatch: Number(recentAssistsPerMatch.toFixed(2)),
        powerScore: Number(powerScore.toFixed(1)),
        trend, ratingDiff: Number(ratingDiff.toFixed(2)),
        ratingHistory,
      });
    });

    // Sort by power score descending
    rankings.sort((a, b) => b.powerScore - a.powerScore);

    res.json({ rankings, windowSize, totalMatches: matches.length });
  } catch (error: any) {
    console.error('Error getting power rankings:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FEATURE: Season Comparison
// ============================================================
app.get('/api/seasons/compare', async (req, res) => {
  const ids = (req.query.ids as string || '').split(',').map(Number).filter(Boolean);
  if (ids.length < 2) return res.status(400).json({ error: 'At least 2 season IDs required' });

  try {
    const results: any[] = [];
    for (const seasonId of ids) {
      const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
      if (!season) continue;

      const matches = await db.all(
        "SELECT * FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, '9999-12-31') ASC, id ASC",
        seasonId) as any[];

      const mps = await db.all(`
        SELECT mps.*, p.name FROM match_player_stats mps
        JOIN players p ON mps.player_id = p.id
        JOIN matches m ON mps.match_id = m.id
        WHERE m.season_id = ?
      `, seasonId) as any[];

      const trophies = await db.all('SELECT * FROM season_trophies WHERE season_id = ?', seasonId) as any[];

      const totalMatches = matches.length;
      const wins = matches.filter((m: any) => m.goals_for > m.goals_against).length;
      const draws = matches.filter((m: any) => m.goals_for === m.goals_against).length;
      const losses = matches.filter((m: any) => m.goals_for < m.goals_against).length;
      const goalsFor = matches.reduce((a: number, m: any) => a + m.goals_for, 0);
      const goalsAgainst = matches.reduce((a: number, m: any) => a + m.goals_against, 0);
      const cleanSheets = matches.filter((m: any) => m.goals_against === 0).length;
      const possMatches = matches.filter((m: any) => m.possession);
      const avgPossession = possMatches.length > 0 ? possMatches.reduce((a: number, m: any) => a + m.possession, 0) / possMatches.length : 0;
      const xgMatches = matches.filter((m: any) => m.xg);
      const avgXg = xgMatches.length > 0 ? xgMatches.reduce((a: number, m: any) => a + m.xg, 0) / xgMatches.length : 0;
      const paMatches = matches.filter((m: any) => m.pass_accuracy);
      const avgPassAccuracy = paMatches.length > 0 ? paMatches.reduce((a: number, m: any) => a + m.pass_accuracy, 0) / paMatches.length : 0;
      const totalShots = matches.reduce((a: number, m: any) => a + (m.total_shots || 0), 0);
      const totalShotsOnTarget = matches.reduce((a: number, m: any) => a + (m.shots_on_target || 0), 0);

      // Top scorer and assister
      const pMap: Record<string, { goals: number; assists: number; matches: number; totalRating: number; ratedMatches: number }> = {};
      mps.forEach((s: any) => {
        if (!pMap[s.name]) pMap[s.name] = { goals: 0, assists: 0, matches: 0, totalRating: 0, ratedMatches: 0 };
        pMap[s.name].goals += s.goals;
        pMap[s.name].assists += s.assists;
        pMap[s.name].matches += 1;
        if (s.rating > 0) { pMap[s.name].totalRating += s.rating; pMap[s.name].ratedMatches += 1; }
      });
      const players = Object.entries(pMap).map(([name, p]) => ({ name, ...p, avgRating: p.ratedMatches > 0 ? Number((p.totalRating / p.ratedMatches).toFixed(2)) : 0 }));
      const topScorer = players.length > 0 ? players.reduce((best, p) => p.goals > best.goals ? p : best, players[0]) : null;
      const topAssister = players.length > 0 ? players.reduce((best, p) => p.assists > best.assists ? p : best, players[0]) : null;

      // Points progression (cumulative W=3, D=1, L=0) - league matches only
      let cumPoints = 0;
      const leagueMatches = matches.filter((m: any) => LEAGUE_COMPETITIONS.has(m.competition));
      const pointsProgression = leagueMatches.map((m: any, idx: number) => {
        if (m.goals_for > m.goals_against) cumPoints += 3;
        else if (m.goals_for === m.goals_against) cumPoints += 1;
        return { matchNumber: idx + 1, points: cumPoints };
      });

      // Goals progression
      let cumGoals = 0;
      const goalsProgression = matches.map((m: any, idx: number) => {
        cumGoals += m.goals_for;
        return { matchNumber: idx + 1, goals: cumGoals };
      });

      // Competition breakdown
      const compMap: Record<string, { matches: number; wins: number }> = {};
      matches.forEach((m: any) => {
        if (!compMap[m.competition]) compMap[m.competition] = { matches: 0, wins: 0 };
        compMap[m.competition].matches++;
        if (m.goals_for > m.goals_against) compMap[m.competition].wins++;
      });

      results.push({
        id: seasonId, name: season.name, teamName: season.team_name, teamColor: season.team_color,
        record: { totalMatches, wins, draws, losses, goalsFor, goalsAgainst, cleanSheets, winRate: totalMatches > 0 ? Number((wins / totalMatches * 100).toFixed(1)) : 0 },
        stats: { avgPossession: Number(avgPossession.toFixed(1)), avgXg: Number(avgXg.toFixed(2)), avgPassAccuracy: Number(avgPassAccuracy.toFixed(1)), totalShots, totalShotsOnTarget, shotAccuracy: totalShots > 0 ? Number((totalShotsOnTarget / totalShots * 100).toFixed(1)) : 0 },
        topScorer: topScorer && topScorer.goals > 0 ? { name: topScorer.name, goals: topScorer.goals } : null,
        topAssister: topAssister && topAssister.assists > 0 ? { name: topAssister.name, assists: topAssister.assists } : null,
        pointsProgression, goalsProgression,
        competitionBreakdown: compMap,
        trophies,
      });
    }

    res.json({ seasons: results });
  } catch (error: any) {
    console.error('Error comparing seasons:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FEATURE: Achievements / Milestones
// ============================================================
app.get('/api/seasons/:id/achievements', async (req, res) => {
  const seasonId = Number(req.params.id);
  if (!Number.isFinite(seasonId)) return res.status(400).json({ error: 'invalid seasonId' });

  try {
    const season = await db.get('SELECT * FROM seasons WHERE id = ?', seasonId) as any;
    if (!season) return res.status(404).json({ error: 'Season not found' });

    const matches = await db.all(
      "SELECT * FROM matches WHERE season_id = ? ORDER BY COALESCE(match_date, '9999-12-31') ASC, id ASC",
      seasonId) as any[];

    const allMps = await db.all(`
      SELECT mps.*, p.name FROM match_player_stats mps
      JOIN players p ON mps.player_id = p.id
      JOIN matches m ON mps.match_id = m.id
      WHERE m.season_id = ?
    `, seasonId) as any[];

    const achievements: { id: string; title: string; description: string; icon: string; unlocked: boolean; progress?: number; target?: number; date?: string }[] = [];

    const totalMatches = matches.length;
    const wins = matches.filter((m: any) => m.goals_for > m.goals_against).length;
    const cleanSheets = matches.filter((m: any) => m.goals_against === 0).length;
    const goalsFor = matches.reduce((a: number, m: any) => a + m.goals_for, 0);
    const goalsAgainst = matches.reduce((a: number, m: any) => a + m.goals_against, 0);

    // Team achievements
    achievements.push({ id: 'first_win', title: 'First Victory', description: 'Win your first match', icon: 'trophy', unlocked: wins >= 1, progress: Math.min(wins, 1), target: 1 });
    achievements.push({ id: '10_wins', title: 'Double Digits', description: 'Win 10 matches in a season', icon: 'trophy', unlocked: wins >= 10, progress: wins, target: 10 });
    achievements.push({ id: '20_wins', title: 'Winning Machine', description: 'Win 20 matches in a season', icon: 'trophy', unlocked: wins >= 20, progress: wins, target: 20 });
    achievements.push({ id: '30_wins', title: 'Unstoppable Force', description: 'Win 30 matches in a season', icon: 'trophy', unlocked: wins >= 30, progress: wins, target: 30 });

    // Win streaks
    let maxWinStreak = 0, currWinStreak = 0;
    matches.forEach((m: any) => {
      if (m.goals_for > m.goals_against) { currWinStreak++; maxWinStreak = Math.max(maxWinStreak, currWinStreak); }
      else currWinStreak = 0;
    });
    achievements.push({ id: '5_win_streak', title: 'Streak of Five', description: 'Win 5 consecutive matches', icon: 'flame', unlocked: maxWinStreak >= 5, progress: Math.min(maxWinStreak, 5), target: 5 });
    achievements.push({ id: '10_win_streak', title: 'Perfect Ten', description: 'Win 10 consecutive matches', icon: 'flame', unlocked: maxWinStreak >= 10, progress: Math.min(maxWinStreak, 10), target: 10 });

    // Clean sheets
    achievements.push({ id: '5_clean_sheets', title: 'Iron Wall', description: 'Keep 5 clean sheets', icon: 'shield', unlocked: cleanSheets >= 5, progress: cleanSheets, target: 5 });
    achievements.push({ id: '15_clean_sheets', title: 'Fortress', description: 'Keep 15 clean sheets', icon: 'shield', unlocked: cleanSheets >= 15, progress: cleanSheets, target: 15 });

    // Goals
    achievements.push({ id: '50_goals', title: 'Half Century', description: 'Score 50 goals in a season', icon: 'target', unlocked: goalsFor >= 50, progress: goalsFor, target: 50 });
    achievements.push({ id: '100_goals', title: 'Century', description: 'Score 100 goals in a season', icon: 'target', unlocked: goalsFor >= 100, progress: goalsFor, target: 100 });

    // Goal difference
    const goalDiff = goalsFor - goalsAgainst;
    achievements.push({ id: 'gd_30', title: 'Dominant Force', description: 'Goal difference of +30 or more', icon: 'trending-up', unlocked: goalDiff >= 30, progress: goalDiff, target: 30 });
    achievements.push({ id: 'gd_50', title: 'Supreme Domination', description: 'Goal difference of +50 or more', icon: 'trending-up', unlocked: goalDiff >= 50, progress: goalDiff, target: 50 });

    // Unbeaten
    let maxUnbeaten = 0, currUnbeaten = 0;
    matches.forEach((m: any) => {
      if (m.goals_for >= m.goals_against) { currUnbeaten++; maxUnbeaten = Math.max(maxUnbeaten, currUnbeaten); }
      else currUnbeaten = 0;
    });
    achievements.push({ id: '10_unbeaten', title: 'Unbreakable', description: '10 matches unbeaten streak', icon: 'shield', unlocked: maxUnbeaten >= 10, progress: Math.min(maxUnbeaten, 10), target: 10 });
    achievements.push({ id: '20_unbeaten', title: 'The Invincibles', description: '20 matches unbeaten streak', icon: 'shield', unlocked: maxUnbeaten >= 20, progress: Math.min(maxUnbeaten, 20), target: 20 });

    // Tight win: won despite conceding 2+ goals (e.g. 3-2, 4-3)
    const tightWins = matches.filter((m: any) => m.goals_for > m.goals_against && m.goals_against >= 2 && m.goals_for - m.goals_against <= 2).length;
    achievements.push({ id: 'comeback', title: 'Never Give Up', description: 'Win by 2 or fewer goals after conceding 2+', icon: 'zap', unlocked: tightWins >= 1, progress: Math.min(tightWins, 1), target: 1 });

    // Big win (5+ goals)
    const bigWins = matches.filter((m: any) => m.goals_for >= 5).length;
    achievements.push({ id: 'big_win', title: 'Demolition Job', description: 'Score 5+ goals in a match', icon: 'zap', unlocked: bigWins >= 1, progress: Math.min(bigWins, 1), target: 1 });

    // Player achievements
    const playerTotals: Record<string, { goals: number; assists: number; matches: number; totalRating: number; ratedMatches: number }> = {};
    allMps.forEach((mps: any) => {
      if (!playerTotals[mps.name]) playerTotals[mps.name] = { goals: 0, assists: 0, matches: 0, totalRating: 0, ratedMatches: 0 };
      playerTotals[mps.name].goals += mps.goals;
      playerTotals[mps.name].assists += mps.assists;
      playerTotals[mps.name].matches += 1;
      if (mps.rating > 0) { playerTotals[mps.name].totalRating += mps.rating; playerTotals[mps.name].ratedMatches += 1; }
    });

    const topScorer = Object.entries(playerTotals).reduce((best, [name, p]) => p.goals > (best?.goals || 0) ? { name, ...p } : best, null as any);
    const topAssister = Object.entries(playerTotals).reduce((best, [name, p]) => p.assists > (best?.assists || 0) ? { name, ...p } : best, null as any);

    if (topScorer) {
      achievements.push({ id: 'scorer_20', title: 'Prolific Striker', description: `A player scores 20+ goals (${topScorer.name}: ${topScorer.goals})`, icon: 'target', unlocked: topScorer.goals >= 20, progress: topScorer.goals, target: 20 });
      achievements.push({ id: 'scorer_30', title: 'Golden Boot', description: `A player scores 30+ goals (${topScorer.name}: ${topScorer.goals})`, icon: 'award', unlocked: topScorer.goals >= 30, progress: topScorer.goals, target: 30 });
    }

    // Hat-tricks
    const hatTricks = allMps.filter((mps: any) => mps.goals >= 3).length;
    achievements.push({ id: 'hat_trick', title: 'Hat-Trick Hero', description: 'A player scores 3+ goals in a match', icon: 'star', unlocked: hatTricks >= 1, progress: Math.min(hatTricks, 1), target: 1 });

    // Highest possession match
    const highPossession = matches.filter((m: any) => m.possession >= 70).length;
    achievements.push({ id: 'possession_70', title: 'Tiki-Taka', description: 'Achieve 70%+ possession in a match', icon: 'activity', unlocked: highPossession >= 1, progress: Math.min(highPossession, 1), target: 1 });

    // Unbeaten at home
    const homeMatches = matches.filter((m: any) => m.venue === 'home');
    const homeUnbeaten = homeMatches.length > 0 && homeMatches.every((m: any) => m.goals_for >= m.goals_against);
    achievements.push({ id: 'home_fortress', title: 'Home Fortress', description: 'Go unbeaten at home all season (min 5 home games)', icon: 'home', unlocked: homeUnbeaten && homeMatches.length >= 5, progress: homeMatches.filter((m: any) => m.goals_for >= m.goals_against).length, target: homeMatches.length });

    // Win rate milestones
    const winRate = totalMatches > 0 ? (wins / totalMatches * 100) : 0;
    achievements.push({ id: 'win_rate_60', title: 'Consistent Winners', description: 'Maintain 60%+ win rate (min 10 matches)', icon: 'trending-up', unlocked: winRate >= 60 && totalMatches >= 10, progress: Math.round(winRate), target: 60 });
    achievements.push({ id: 'win_rate_75', title: 'Elite Performance', description: 'Maintain 75%+ win rate (min 10 matches)', icon: 'trending-up', unlocked: winRate >= 75 && totalMatches >= 10, progress: Math.round(winRate), target: 75 });

    const unlocked = achievements.filter(a => a.unlocked).length;
    res.json({ achievements, unlocked, total: achievements.length, season: season.name });
  } catch (error: any) {
    console.error('Error getting achievements:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================
// FEATURE: Pre-Match Scout Report
// ============================================================
app.get('/api/scout-report', async (req, res) => {
  const teamName = req.query.teamName as string;
  const opponent = req.query.opponent as string;

  if (!teamName || !opponent) return res.status(400).json({ error: 'teamName and opponent are required' });

  try {
    // Get all seasons for this team
    const seasons = await db.all('SELECT id, name FROM seasons WHERE team_name = ?', teamName) as any[];
    if (seasons.length === 0) return res.json({ hasHistory: false });

    const seasonIds = seasons.map((s: any) => s.id);
    const placeholders = seasonIds.map(() => '?').join(',');

    // Get all matches against this opponent
    const h2hMatches = await db.all(
      `SELECT m.*, s.name as season_name FROM matches m
       JOIN seasons s ON m.season_id = s.id
       WHERE m.season_id IN (${placeholders}) AND m.opponent = ?
       ORDER BY m.match_date DESC, m.id DESC`,
      ...seasonIds, opponent) as any[];

    if (h2hMatches.length === 0) return res.json({ hasHistory: false, opponent });

    // H2H record
    const wins = h2hMatches.filter((m: any) => m.goals_for > m.goals_against).length;
    const draws = h2hMatches.filter((m: any) => m.goals_for === m.goals_against).length;
    const losses = h2hMatches.filter((m: any) => m.goals_for < m.goals_against).length;
    const goalsFor = h2hMatches.reduce((a: number, m: any) => a + m.goals_for, 0);
    const goalsAgainst = h2hMatches.reduce((a: number, m: any) => a + m.goals_against, 0);

    // Most common result
    const resultCounts: Record<string, number> = {};
    h2hMatches.forEach((m: any) => {
      const key = `${m.goals_for}-${m.goals_against}`;
      resultCounts[key] = (resultCounts[key] || 0) + 1;
    });
    const mostCommonResult = Object.entries(resultCounts).sort((a, b) => b[1] - a[1])[0];

    // Player stats against this opponent
    const matchIds = h2hMatches.map((m: any) => m.id);
    const mPlaceholders = matchIds.map(() => '?').join(',');
    const playerStats = await db.all(
      `SELECT mps.*, p.name FROM match_player_stats mps
       JOIN players p ON mps.player_id = p.id
       WHERE mps.match_id IN (${mPlaceholders})`,
      ...matchIds) as any[];

    const playerMap: Record<string, { goals: number; assists: number; matches: number }> = {};
    playerStats.forEach((ps: any) => {
      if (!playerMap[ps.name]) playerMap[ps.name] = { goals: 0, assists: 0, matches: 0 };
      playerMap[ps.name].goals += ps.goals;
      playerMap[ps.name].assists += ps.assists;
      playerMap[ps.name].matches += 1;
    });

    const topPerformers = Object.entries(playerMap)
      .map(([name, stats]) => ({ name, ...stats, contributions: stats.goals + stats.assists }))
      .sort((a, b) => b.contributions - a.contributions)
      .slice(0, 5);

    // Opponent manager info
    const managers = h2hMatches.filter((m: any) => m.opponent_manager).map((m: any) => m.opponent_manager);
    const latestManager = managers.length > 0 ? managers[0] : null;
    const formations = h2hMatches.filter((m: any) => m.opponent_formation).map((m: any) => m.opponent_formation);
    const formationCounts: Record<string, number> = {};
    formations.forEach(f => { formationCounts[f] = (formationCounts[f] || 0) + 1; });
    const preferredFormation = Object.entries(formationCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    // Home/Away breakdown
    const homeH2H = h2hMatches.filter((m: any) => m.venue === 'home');
    const awayH2H = h2hMatches.filter((m: any) => m.venue === 'away');

    // Last 3 matches
    const recentMatches = h2hMatches.slice(0, 3).map((m: any) => ({
      date: m.match_date, score: `${m.goals_for}-${m.goals_against}`,
      result: m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D',
      competition: m.competition, venue: m.venue, season: m.season_name,
    }));

    // Average goals in H2H matches
    const avgGoalsFor = h2hMatches.length > 0 ? (goalsFor / h2hMatches.length) : 0;
    const avgGoalsAgainst = h2hMatches.length > 0 ? (goalsAgainst / h2hMatches.length) : 0;

    res.json({
      hasHistory: true,
      opponent,
      totalMatches: h2hMatches.length,
      record: { wins, draws, losses, goalsFor, goalsAgainst },
      mostCommonResult: mostCommonResult ? { score: mostCommonResult[0], count: mostCommonResult[1] } : null,
      topPerformers,
      latestManager,
      preferredFormation,
      venueBreakdown: {
        home: { matches: homeH2H.length, wins: homeH2H.filter((m: any) => m.goals_for > m.goals_against).length, losses: homeH2H.filter((m: any) => m.goals_for < m.goals_against).length },
        away: { matches: awayH2H.length, wins: awayH2H.filter((m: any) => m.goals_for > m.goals_against).length, losses: awayH2H.filter((m: any) => m.goals_for < m.goals_against).length },
      },
      recentMatches,
      avgGoalsFor: Number(avgGoalsFor.toFixed(1)),
      avgGoalsAgainst: Number(avgGoalsAgainst.toFixed(1)),
    });
  } catch (error: any) {
    console.error('Error getting scout report:', error);
    res.status(500).json({ error: error.message });
  }
});


// Debug endpoint to diagnose path issues
app.get('/api/debug-paths', (req, res) => {
  const appRoot = process.env.APP_ROOT || '';
  const distPath = path.join(appRoot, 'dist');
  const distExists = fs.existsSync(distPath);
  const indexExists = fs.existsSync(path.join(distPath, 'index.html'));
  let distContents: string[] = [];
  try { distContents = fs.readdirSync(distPath); } catch (e: any) { distContents = [e.message]; }
  let appRootContents: string[] = [];
  try { appRootContents = fs.readdirSync(appRoot); } catch (e: any) { appRootContents = [e.message]; }
  res.json({
    NODE_ENV: process.env.NODE_ENV,
    APP_ROOT: appRoot,
    distPath,
    distExists,
    indexExists,
    distContents,
    appRootContents,
  });
});

// ==================== SQLITE → POSTGRESQL MIGRATION ====================
app.post('/api/migrate-to-pg', async (req, res) => {
  try {
    if (!process.env.ALLOW_PG_MIGRATION) {
      return res.status(403).json({ error: 'Migration endpoint is disabled. Set ALLOW_PG_MIGRATION=1 to enable.' });
    }
    if (!process.env.DATABASE_URL) {
      return res.status(400).json({ error: 'DATABASE_URL not configured' });
    }

    // Import SQLite
    const Database = (await import('better-sqlite3')).default;
    const sqliteDbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'fm_stats.db');

    if (!fs.existsSync(sqliteDbPath)) {
      return res.status(404).json({ error: `SQLite database not found at ${sqliteDbPath}` });
    }

    const sqliteDb = new Database(sqliteDbPath);

    // Read all data from SQLite
    const seasons = sqliteDb.prepare('SELECT * FROM seasons').all() as any[];
    const players = sqliteDb.prepare('SELECT * FROM players').all() as any[];
    const matches = sqliteDb.prepare('SELECT * FROM matches').all() as any[];
    const playerStats = sqliteDb.prepare('SELECT * FROM match_player_stats').all() as any[];

    let matchGoals: any[] = [];
    try { matchGoals = sqliteDb.prepare('SELECT * FROM match_goals').all() as any[]; } catch (e) {}

    let seasonComps: any[] = [];
    try { seasonComps = sqliteDb.prepare('SELECT * FROM season_competitions').all() as any[]; } catch (e) {}

    let seasonTrophies: any[] = [];
    try { seasonTrophies = sqliteDb.prepare('SELECT * FROM season_trophies').all() as any[]; } catch (e) {}

    sqliteDb.close();

    // Create a DIRECT PostgreSQL connection using pg
    const { Pool } = await import('pg');
    let connectionString = process.env.DATABASE_URL!;
    connectionString = connectionString.replace(/[&?]channel_binding=[^&]*/g, '');
    console.log('[migrate-to-pg] Connecting to PostgreSQL...');
    const pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
      query_timeout: 120000,
    });
    // Test the connection
    await pool.query('SELECT 1');
    console.log('[migrate-to-pg] Connected successfully');

    const client = await pool.connect();

    try {
    await client.query('BEGIN');

    // Clear existing data to prevent duplicates on re-migration
    console.log('[migrate-to-pg] Truncating tables...');
    await client.query('TRUNCATE TABLE season_trophies, season_competitions, match_goals, match_player_stats, matches, players, seasons CASCADE');
    console.log('[migrate-to-pg] Tables truncated');

    const idMap = { seasons: {} as Record<number, number>, players: {} as Record<number, number>, matches: {} as Record<number, number> };

    console.log(`[migrate-to-pg] Migrating ${seasons.length} seasons, ${players.length} players, ${matches.length} matches, ${playerStats.length} player stats, ${matchGoals.length} match goals`);

    // Migrate seasons (small count, one-by-one is fine)
    for (const s of seasons) {
      const result = await client.query(
        'INSERT INTO seasons (name, created_at, team_name, team_color) VALUES ($1, $2, $3, $4) RETURNING id',
        [s.name, s.created_at, s.team_name || null, s.team_color || null]
      );
      if (!result.rows[0]) throw new Error(`Failed to insert season ${s.name}`);
      idMap.seasons[s.id] = result.rows[0].id;
    }

    // Migrate players - deduplicate by name
    const seenPlayerNames = new Map<string, number>();
    for (const p of players) {
      if (seenPlayerNames.has(p.name)) {
        idMap.players[p.id] = seenPlayerNames.get(p.name)!;
      } else {
        const result = await client.query(
          'INSERT INTO players (name, position) VALUES ($1, $2) RETURNING id',
          [p.name, p.position || null]
        );
        if (!result.rows[0]) throw new Error(`Failed to insert player ${p.name}`);
        const newId = result.rows[0].id;
        idMap.players[p.id] = newId;
        seenPlayerNames.set(p.name, newId);
      }
    }

    // Migrate matches in batches
    const BATCH_SIZE = 50;
    for (let i = 0; i < matches.length; i += BATCH_SIZE) {
      const batch = matches.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 0;
      for (const m of batch) {
        const newSeasonId = idMap.seasons[m.season_id] || m.season_id;
        const params = [
          newSeasonId, m.opponent, m.competition,
          m.goals_for || 0, m.goals_against || 0, m.possession || 0,
          m.xg || 0, m.oppda || 0, m.shot_conversion || 0,
          m.match_date || null, m.created_at,
          m.shots_on_target || 0, m.total_shots || 0,
          m.penalties_won || 0, m.penalties_scored || 0,
          m.corners || 0, m.fouls || 0,
          m.crosses_completed || 0, m.crosses_total || 0,
          m.clear_cut_chances || 0, m.pass_accuracy || 0,
          m.woodwork || 0, m.final_third_passes || 0,
          m.offsides || 0, m.own_goals || 0,
          m.venue || 'home', m.opponent_manager || null, m.opponent_formation || null,
          m.has_advanced_stats ?? 1
        ];
        const ph = params.map(() => `$${++paramIdx}`);
        placeholders.push(`(${ph.join(', ')})`);
        values.push(...params);
      }
      const result = await client.query(
        `INSERT INTO matches (season_id, opponent, competition, goals_for, goals_against, possession, xg, oppda, shot_conversion, match_date, created_at, shots_on_target, total_shots, penalties_won, penalties_scored, corners, fouls, crosses_completed, crosses_total, clear_cut_chances, pass_accuracy, woodwork, final_third_passes, offsides, own_goals, venue, opponent_manager, opponent_formation, has_advanced_stats)
         VALUES ${placeholders.join(', ')} RETURNING id`,
        values
      );
      // Map old IDs to new IDs
      for (let j = 0; j < batch.length; j++) {
        idMap.matches[batch[j].id] = result.rows[j].id;
      }
      if (i % 500 === 0 && i > 0) console.log(`[migrate-to-pg] Matches: ${i}/${matches.length}`);
    }

    console.log('[migrate-to-pg] Seasons, players, matches migrated. Now migrating player stats...');

    // Migrate match_player_stats in batches
    for (let i = 0; i < playerStats.length; i += BATCH_SIZE) {
      const batch = playerStats.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 0;
      for (const ps of batch) {
        const newMatchId = idMap.matches[ps.match_id] || ps.match_id;
        const newPlayerId = idMap.players[ps.player_id] || ps.player_id;
        const params = [newMatchId, newPlayerId, ps.goals || 0, ps.assists || 0, ps.rating || 0, ps.yellow_cards || 0, ps.red_cards || 0];
        const ph = params.map(() => `$${++paramIdx}`);
        placeholders.push(`(${ph.join(', ')})`);
        values.push(...params);
      }
      await client.query(
        `INSERT INTO match_player_stats (match_id, player_id, goals, assists, rating, yellow_cards, red_cards) VALUES ${placeholders.join(', ')}`,
        values
      );
      if (i % 500 === 0 && i > 0) console.log(`[migrate-to-pg] Player stats: ${i}/${playerStats.length}`);
    }

    // Migrate match_goals in batches
    for (let i = 0; i < matchGoals.length; i += BATCH_SIZE) {
      const batch = matchGoals.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 0;
      for (const mg of batch) {
        const newMatchId = idMap.matches[mg.match_id] || mg.match_id;
        const newPlayerId = mg.player_id ? (idMap.players[mg.player_id] || mg.player_id) : null;
        const newAssistId = mg.assist_player_id ? (idMap.players[mg.assist_player_id] || mg.assist_player_id) : null;
        const params = [newMatchId, newPlayerId, mg.minute || null, mg.is_own_goal || 0, mg.is_penalty || 0, mg.og_player_name || null, newAssistId];
        const ph = params.map(() => `$${++paramIdx}`);
        placeholders.push(`(${ph.join(', ')})`);
        values.push(...params);
      }
      await client.query(
        `INSERT INTO match_goals (match_id, player_id, minute, is_own_goal, is_penalty, og_player_name, assist_player_id) VALUES ${placeholders.join(', ')}`,
        values
      );
    }

    // Migrate season_competitions in batches
    for (let i = 0; i < seasonComps.length; i += BATCH_SIZE) {
      const batch = seasonComps.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 0;
      for (const sc of batch) {
        const newSeasonId = idMap.seasons[sc.season_id] || sc.season_id;
        const params = [newSeasonId, sc.competition];
        const ph = params.map(() => `$${++paramIdx}`);
        placeholders.push(`(${ph.join(', ')})`);
        values.push(...params);
      }
      await client.query(
        `INSERT INTO season_competitions (season_id, competition) VALUES ${placeholders.join(', ')}`,
        values
      );
    }

    // Migrate season_trophies in batches
    for (let i = 0; i < seasonTrophies.length; i += BATCH_SIZE) {
      const batch = seasonTrophies.slice(i, i + BATCH_SIZE);
      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 0;
      for (const st of batch) {
        const newSeasonId = st.season_id ? (idMap.seasons[st.season_id] || st.season_id) : null;
        const params = [newSeasonId, st.competition, st.result, st.details || null, st.season_label || null];
        const ph = params.map(() => `$${++paramIdx}`);
        placeholders.push(`(${ph.join(', ')})`);
        values.push(...params);
      }
      await client.query(
        `INSERT INTO season_trophies (season_id, competition, result, details, season_label) VALUES ${placeholders.join(', ')}`,
        values
      );
    }

    await client.query('COMMIT');
    console.log('[migrate-to-pg] All data migrated successfully!');

    } catch (txError) {
      await client.query('ROLLBACK');
      throw txError;
    } finally {
      client.release();
    }

    await pool.end();

    res.json({
      success: true,
      migrated: {
        seasons: seasons.length,
        players: players.length,
        matches: matches.length,
        playerStats: playerStats.length,
        matchGoals: matchGoals.length,
        seasonCompetitions: seasonComps.length,
        seasonTrophies: seasonTrophies.length,
      }
    });
  } catch (error: any) {
    console.error('[migrate-to-pg] Error:', error);
    res.status(500).json({ error: error.message });
  }
});
// ==================== END MIGRATION ====================

// Vite middleware setup
async function startServer() {
  startupLog('[startup] Starting server... NODE_ENV=' + process.env.NODE_ENV);
  startupLog('[startup] Initializing database...');
  db = await initDb();
  startupLog('[startup] Database initialized successfully');

  // Seed the club-name canonicaliser from the known-clubs list, then snap any
  // existing opponent-name variants to their canonical form (fixes rivals/H2H
  // splitting the same club across OCR spellings).
  setCanonicalClubs(KNOWN_CLUBS_SEED.map((c) => c.name));
  await migrateOpponentNames(db);

  // Stadium names the user has merged away, so ingest can fold an old OCR
  // spelling straight into the surviving name.
  await loadStadiumAliases();

  // Rivalries belong to the club, not the save file. Rows created before
  // save_rivals carried a team_name get stamped with their save's current
  // club, so an existing rival list starts following its club immediately
  // instead of staying invisible to the user's other saves.
  await backfillRivalTeamNames(db);

  // Sweep stale sticky missing_opponent_formation pushes on boot — one for
  // a formation that's since been filled in, or (new as of 2026-10-02) one
  // for a match that's been deleted since the push fired. Historically
  // this only ran on the daily cron tick, so a push stuck from before the
  // delete-sweep shipped stayed pinned until the next tick. Running it on
  // boot clears those immediately after the deploy that carries the fix.
  try {
    const { sweepResolvedFormationPushes } = await import('./src/pushTriggers.js');
    const swept = await sweepResolvedFormationPushes(db);
    if (swept.resolved > 0) startupLog(`[startup] Resolved ${swept.resolved} stale formation push(es)`);
  } catch (err) {
    console.warn('[startup] sweepResolvedFormationPushes on boot failed:', (err as Error)?.message);
  }

  // Fire-and-forget: bulk-import Wikipedia crests 15s after boot so it
  // doesn't extend startup. Skips teams that already have a logo, so
  // subsequent boots are near-free.
  setTimeout(() => {
    void importWikipediaCrests(db, startupLog).catch((err) =>
      console.error('[crest-import] fatal:', err),
    );
  }, 15_000);

  // Same for ground photos, staggered behind the crests so the two passes
  // don't compete for the network on a cold boot. Also idempotent.
  setTimeout(() => {
    void importWikipediaStadiumPhotos(db, startupLog).catch((err) =>
      console.error('[stadium-photos] fatal:', err),
    );
  }, 45_000);

  // Trophy pictures for competitions the user has won (see
  // src/trophyPhotoImporter.ts). Only won competitions without a picture
  // are looked up, and a miss is retried at most weekly — so a normal boot
  // makes no Wikipedia request at all.
  setTimeout(() => {
    void importTrophyPhotos(db, startupLog).catch((err) =>
      console.error('[trophy-photos] fatal:', err),
    );
  }, 60_000);

  // Determine if we should run in production mode:
  // - NODE_ENV=production, or
  // - dist/ folder exists (built frontend available)
  const appRoot = process.env.APP_ROOT || (import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : (typeof __dirname !== 'undefined' ? __dirname : process.cwd()));
  const distPath = path.join(appRoot, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' || fs.existsSync(distPath);
  console.log(`[startup] Mode: ${isProduction ? 'production' : 'development'}, distPath=${distPath}, distExists=${fs.existsSync(distPath)}`);

  if (!isProduction) {
    // Lazy-import vite only in dev mode (not available in packaged Electron app)
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    console.log(`[Production] Serving static files from ${distPath}`);
    // Serve every asset EXCEPT index.html through express.static — the
    // HTML shell needs bespoke server-side theme injection so the boot
    // splash paints in the current save's club colours + crest on the
    // very first frame (no visible JS-swap-in). See serveIndexHtml
    // below.
    app.get('/index.html', (_req, res) => res.redirect('/'));
    app.use(express.static(distPath, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          // Fingerprinted bundles — safe to cache forever.
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('boot-splash.js')) {
          res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=86400');
        } else if (/\.(woff2?|ttf|otf|png|jpg|jpeg|webp|svg|ico|json)$/i.test(filePath)) {
          // Non-fingerprinted static assets that live in /public/: the
          // Twemoji flags font (78 KB), favicon, PWA icons, manifest.
          // We can't hash their filenames, but they change so rarely
          // that a one-day cache with a week of stale-while-revalidate
          // keeps every returning visit free of a repeat download while
          // still letting a genuine refresh land within a day. Saves a
          // meaningful slice of the Render bandwidth budget compared
          // with express.static's default (no header → browser
          // heuristics → refetch on almost every load).
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        }
      },
    }));

    // Cache index.html on disk so we don't hit the filesystem per request.
    const indexPath = path.join(distPath, 'index.html');
    let cachedIndexHtml: string | null = null;
    const readIndexHtml = (): string => {
      if (cachedIndexHtml !== null) return cachedIndexHtml;
      cachedIndexHtml = fs.readFileSync(indexPath, 'utf-8');
      return cachedIndexHtml;
    };

    // Serve index.html with the boot theme inlined as a <style> block in
    // <head>. Reads a `fm_boot_theme` cookie the client writes on every
    // save switch, looks up the club's crest data URL from team_logos,
    // and injects the whole thing before the response leaves — so the
    // first frame of <body> already carries the club's colours and
    // crest. No JS involved, no visible transition.
    const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
    const expandHex = (h: string): string => {
      if (!HEX_RE.test(h)) return '';
      if (h.length === 4) return '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
      return h;
    };
    const escapeForStyleUrl = (s: string): string => s.replace(/[\\'"\s<>]/g, (c) => {
      if (c === "'") return "\\'";
      if (c === '"') return '\\"';
      if (c === '\\') return '\\\\';
      if (c === '<') return '%3C';
      if (c === '>') return '%3E';
      return '';
    });
    const escapeHtml = (s: string): string => s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    const serveIndexHtml = async (req: express.Request, res: express.Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      let html = readIndexHtml();

      // Parse the mini theme cookie if present. Absent / malformed →
      // fall through to the default splash (existing boot-splash.js
      // still handles those cases at first paint).
      const cookieHeader = req.headers.cookie ?? '';
      let themeCookie: { n?: string; c?: string; c2?: string } | null = null;
      for (const raw of cookieHeader.split(';')) {
        const [k, v] = raw.split('=');
        if (!k || !v) continue;
        if (k.trim() !== 'fm_boot_theme') continue;
        try {
          themeCookie = JSON.parse(decodeURIComponent(v.trim()));
        } catch { /* malformed — ignore */ }
        break;
      }

      // Only inject the SSR <style id="fm-boot-theme-ssr"> when we
      // ACTUALLY have theme info AND we successfully looked up a crest
      // or resolved colours. Otherwise leave it absent so boot-splash.js
      // knows to fall back to its localStorage-based theme rather than
      // trusting a stub SSR marker.
      if (themeCookie && typeof themeCookie.n === 'string') {
        const teamName = themeCookie.n;
        const rawColor = typeof themeCookie.c === 'string' ? themeCookie.c.trim() : '';
        const rawColor2 = typeof themeCookie.c2 === 'string' ? themeCookie.c2.trim() : '';
        const hex = expandHex(rawColor);
        const hex2 = expandHex(rawColor2);
        // Best-effort crest lookup. If the DB is down or the team has no
        // crest, we skip the crest rule and still paint the colours.
        let crestDataUrl = '';
        try {
          const row = await db.get(
            'SELECT logo_data_url FROM team_logos WHERE team_name = ?',
            teamName,
          ) as { logo_data_url?: string } | undefined;
          if (row?.logo_data_url && row.logo_data_url.startsWith('data:image/')) {
            crestDataUrl = row.logo_data_url;
          }
        } catch { /* no crest available — colour-only splash */ }

        const rules: string[] = [];
        if (hex) {
          const deep = hex2 || hex;
          rules.push(
            `#fm-boot-splash{background:radial-gradient(120% 80% at 50% 30%,${hex}55 0%,${deep}22 45%,#07070d 78%)!important}`,
            `#fm-boot-splash .spinner{border-top-color:${hex}!important}`,
          );
          if (!crestDataUrl) {
            rules.push(
              `#fm-boot-splash .logo{background:linear-gradient(135deg,${hex} 0%,${deep} 100%)!important;box-shadow:0 14px 36px -10px ${hex}88!important}`,
              `#fm-boot-logo{color:#fff!important}`,
            );
          }
        }
        if (crestDataUrl) {
          const safeUrl = escapeForStyleUrl(crestDataUrl);
          rules.push(
            `#fm-boot-splash .logo{background:rgba(255,255,255,.06) url('${safeUrl}') center / contain no-repeat!important;box-shadow:0 14px 36px -10px rgba(0,0,0,.55)!important}`,
          );
        }

        if (rules.length > 0) {
          const styleTag = `<style id="fm-boot-theme-ssr" data-team="${escapeHtml(teamName)}">${rules.join('')}</style>`;
          html = html.replace('</head>', styleTag + '</head>');
        }
        // No usable theme (no hex, no crest) → do NOT inject the SSR
        // marker. boot-splash.js will then run normally and try its
        // own localStorage theme, or reveal the FM fallback itself.
      }
      // No theme cookie → don't inject anything; boot-splash.js will
      // take over and decide from localStorage.

      res.send(html);
    };

    app.get('/', serveIndexHtml);
    // SPA catch-all: serve index.html for any non-API route
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Not found' });
      }
      try {
        await serveIndexHtml(req, res);
      } catch (err) {
        next(err);
      }
    });
  }

  // Fallback error handler. Per-route handlers already catch and respond
  // with their own messages; this only fires for errors that escape (sync
  // throws in middlewares, malformed JSON from express.json, etc.). Logs
  // the real error but never returns it to the client — so payload-parse
  // failures don't leak Node internals to unauthenticated requests.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return _next(err);
    const status = typeof err?.status === 'number' ? err.status : 500;
    console.error('[error]', err?.stack ?? err);
    res.status(status).json({ error: status === 400 ? 'Bad request' : 'Server error' });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    startupLog(`[startup] Server running on http://localhost:${PORT}`);
  });

  server.on('error', async (err: any) => {
    if (err.code === 'EADDRINUSE') {
      startupLog(`[startup] Port ${PORT} is in use. Attempting to kill existing process...`);
      try {
        const { exec } = await import('child_process');
        // Try to kill whatever is on that port (Windows)
        exec(`for /f "tokens=5" %a in ('netstat -ano ^| findstr :${PORT} ^| findstr LISTENING') do taskkill /F /PID %a`, { shell: 'cmd.exe' }, (killErr) => {
          if (killErr) {
            // Try Unix-style
            exec(`lsof -ti:${PORT} | xargs kill -9`, () => {});
          }
          // Retry after a short delay
          setTimeout(() => {
            app.listen(PORT, '0.0.0.0', () => {
              console.log(`Server running on http://localhost:${PORT} (after retry)`);
            });
          }, 2000);
        });
      } catch (e) {
        console.error('[startup] Could not resolve port conflict:', e);
      }
    } else {
      console.error('[startup] Server error:', err);
    }
  });
}

startServer().catch(err => {
  startupLog('[startup] Fatal error: ' + (err instanceof Error ? err.message + '\n' + err.stack : String(err)));
});
