// Draws the flag of every country the app's registry knows (the `flags` table
// of plugin/FMMatchData/Data/worldmap.json) as plugin/FMMatchData/Data/flags/<ISO>.png,
// 44×33, from the flag-icons package (MIT, https://github.com/lipis/flag-icons):
//   npm install --prefix /tmp/flags flag-icons
//   node scripts/render_plugin_flags.mjs /tmp/flags/node_modules/flag-icons
// Needs Playwright's Chromium.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');

const source = process.argv[2];
if (!source || !existsSync(join(source, 'flags/4x3'))) throw new Error('Pass the flag-icons package folder');
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin/FMMatchData/Data');
const { flags } = JSON.parse(readFileSync(join(dir, 'worldmap.json'), 'utf8'));
mkdirSync(join(dir, 'flags'), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 44, height: 33 }, deviceScaleFactor: 1 });
const missing = [];
for (const iso of [...new Set(Object.values(flags))].sort()) {
  const file = join(source, 'flags/4x3', `${iso.toLowerCase()}.svg`);
  if (!existsSync(file)) { missing.push(iso); continue; }
  const svg = readFileSync(file).toString('base64');
  await page.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${svg}" style="display:block;width:44px;height:33px"></body>`);
  writeFileSync(join(dir, 'flags', `${iso}.png`), await page.screenshot());
}
await browser.close();
console.log(`flags drawn${missing.length ? ` — none for ${missing.join(', ')}` : ''}`);
