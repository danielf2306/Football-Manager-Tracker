// Renders plugin/FMMatchData/Data/worldmap.svg (made by
// src/worldMapPluginData.test.ts) to worldmap.png — all the land, white on a
// clear background, which the plugin tints — and worldmap/<ISO>.png, each
// country alone, cut to its box in worldmap.json. Needs Playwright's Chromium.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin/FMMatchData/Data');
const svg = readFileSync(join(dir, 'worldmap.svg'), 'utf8');
const { shapes } = JSON.parse(readFileSync(join(dir, 'worldmap.json'), 'utf8'));
const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/).map(Number);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
writeFileSync(join(dir, 'worldmap.png'), await page.screenshot({ omitBackground: true }));
rmSync(join(dir, 'worldmap'), { recursive: true, force: true });
mkdirSync(join(dir, 'worldmap'));
for (const [iso, [x, y, bw, bh]] of Object.entries(shapes)) {
  await page.evaluate((id) => document.querySelectorAll('path').forEach((p) => { p.style.display = p.id === id ? '' : 'none'; }), `s-${iso}`);
  const clip = { x: Math.round(x * w), y: Math.round(y * h), width: Math.round(bw * w), height: Math.round(bh * h) };
  writeFileSync(join(dir, 'worldmap', `${iso}.png`), await page.screenshot({ omitBackground: true, clip }));
}
await browser.close();
console.log(`worldmap.png ${w}×${h} + ${Object.keys(shapes).length} countries`);
