// Renders plugin/FMMatchData/Data/worldmap.svg (made by
// src/worldMapPluginData.test.ts) to worldmap.png — white land on a clear
// background, which the plugin tints. Needs Playwright's Chromium.
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin/FMMatchData/Data');
const svg = readFileSync(join(dir, 'worldmap.svg'), 'utf8');
const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
writeFileSync(join(dir, 'worldmap.png'), await page.screenshot({ omitBackground: true }));
await browser.close();
console.log(`worldmap.png ${w}×${h}`);
