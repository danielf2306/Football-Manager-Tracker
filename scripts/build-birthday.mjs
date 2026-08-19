#!/usr/bin/env node
/**
 * אורז את birthday/ לקובץ HTML יחיד ב-birthday/dist/index.html.
 * ה-CSS וה-JS מוטמעים בפנים; רק הפונטים של Google נשארים חיצוניים.
 * תמונות ומוזיקה מקומיות מוטמעות כ-data URI אם הן קיימות ב-birthday/.
 */
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {dirname, join, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'birthday');
const outDir = join(src, 'dist');

const read = (f) => readFileSync(join(src, f), 'utf8');

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};

/** מחליף כל 'photos/x.jpg' ו-'audio/x.mp3' בתוך content.js ב-data URI. */
function inlineAssets(js) {
  return js.replace(/(['"])((?:photos|audio)\/[^'"]+)\1/g, (match, quote, rel) => {
    const file = join(src, rel);
    if (!existsSync(file)) {
      console.warn(`  ! קובץ חסר, נשאר כקישור: ${rel}`);
      return match;
    }
    const mime = MIME[extname(file).toLowerCase()];
    if (!mime) return match;
    const b64 = readFileSync(file).toString('base64');
    return `${quote}data:${mime};base64,${b64}${quote}`;
  });
}

const html = read('index.html');
const css = read('styles.css');
const js = `${inlineAssets(read('content.js'))}\n${read('app.js')}`;

const bundled = html
  .replace('<link rel="stylesheet" href="styles.css" />', `<style>\n${css}\n</style>`)
  .replace(/\s*<script src="content\.js"><\/script>\s*<script src="app\.js"><\/script>/,
           `\n  <script>\n${js}\n  </script>\n`);

if (bundled.includes('href="styles.css"') || bundled.includes('src="app.js"')) {
  console.error('שגיאה: לא הצלחתי להטמיע את כל הקבצים — index.html השתנה?');
  process.exit(1);
}

mkdirSync(outDir, {recursive: true});
const out = join(outDir, 'index.html');
writeFileSync(out, bundled);

const kb = Buffer.byteLength(bundled) / 1024;
console.log(`נבנה: ${out} (${kb < 1024 ? kb.toFixed(1) + ' KB' : (kb / 1024).toFixed(1) + ' MB'})`);
if (kb > 8192) console.warn('  ! הקובץ כבד מ-8MB — כדאי לדחוס את המוזיקה או להשאיר אותה כקובץ נפרד.');
