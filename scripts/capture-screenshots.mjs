// scripts/capture-screenshots.mjs
// Drives the running FM Tracker V10 app with Playwright and saves a PNG for
// every screen + state (mobile + desktop, dark + light). Best-effort: a
// missing element is logged and skipped, never fatal.
//
// Local use:
//   npm i -D playwright && npx playwright install chromium
//   node scripts/capture-screenshots.mjs --url http://localhost:3000
//
// In CI it's invoked by .github/workflows/screenshots.yml.

import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const arg = (flag, def) => {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const BASE = arg('--url', 'http://localhost:3000').replace(/\/$/, '');
const OUT = arg('--out', './out');

const VIEWPORTS = [
  { tag: 'mobile', width: 390, height: 844 },
  { tag: 'desktop', width: 1280, height: 900 },
];

let shotN = 0;
async function shot(page, name) {
  shotN += 1;
  const file = `${OUT}/${String(shotN).padStart(2, '0')}-${name}.png`;
  try {
    await page.screenshot({ path: file, fullPage: true });
    console.log('  ✓', file);
  } catch (e) {
    console.log('  ✗', name, '—', e.message);
  }
}
async function step(label, fn) {
  try { await fn(); } catch (e) { console.log('  · skipped:', label, '—', e.message); }
}
const settle = (page, ms = 700) => page.waitForTimeout(ms);

async function clickFirst(page, candidates) {
  for (const c of candidates) {
    const loc = c.role
      ? page.getByRole(c.role, { name: c.name }).first()
      : page.getByText(c.text, { exact: false }).first();
    if (await loc.count().catch(() => 0)) {
      await loc.click({ timeout: 3000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function setTheme(page, theme) {
  await step(`theme ${theme}`, async () => {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
      document.querySelectorAll('[data-theme]').forEach((el) => el.setAttribute('data-theme', t));
    }, theme);
    await settle(page, 300);
  });
}

// Render's free tier sleeps and returns 502 Bad Gateway for ~30-60s while it
// wakes. Poll until the app answers with a healthy status so we don't capture
// error pages.
async function warmUp(page) {
  for (let i = 0; i < 30; i += 1) {
    try {
      const resp = await page.goto(`${BASE}/?v=10`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      const status = resp ? resp.status() : 0;
      if (status >= 200 && status < 400) {
        console.log(`  app awake (HTTP ${status}) after ${i} retr${i === 1 ? 'y' : 'ies'}`);
        return true;
      }
      console.log(`  warming… HTTP ${status} (attempt ${i + 1}/30)`);
    } catch (e) {
      console.log(`  warming… ${e.message.split('\n')[0]} (attempt ${i + 1}/30)`);
    }
    await page.waitForTimeout(5000);
  }
  console.log('  WARNING: app never returned a healthy status — capturing anyway');
  return false;
}

async function gotoApp(page) {
  await warmUp(page);
  await page.waitForLoadState('networkidle').catch(() => {});
  await settle(page, 1500);
  await step('version picker', async () => {
    await clickFirst(page, [
      { role: 'button', name: /version 10|try version 10/i },
      { text: 'Version 10' },
    ]);
    await settle(page, 800);
  });
  await step('open first save', async () => {
    await clickFirst(page, [{ role: 'button', name: /open|enter|continue/i }]);
    await settle(page, 1000);
  });
}

async function tab(page, name) {
  await step(`tab ${name}`, async () => {
    await clickFirst(page, [{ role: 'button', name: new RegExp(`^${name}$`, 'i') }, { text: name }]);
    await settle(page, 900);
  });
}

async function closeSheet(page) {
  await step('close sheet', async () => {
    await clickFirst(page, [{ role: 'button', name: /close|✕|×/i }]);
    await page.keyboard.press('Escape').catch(() => {});
    await settle(page, 500);
  });
}

async function captureAll(page, themeTag) {
  await tab(page, 'Home'); await shot(page, `home-${themeTag}`);
  await step('home all-stats toggle', async () => {
    await clickFirst(page, [{ text: 'All Stats' }, { role: 'button', name: /all stats|career/i }]);
    await settle(page, 800);
    await shot(page, `home-career-${themeTag}`);
  });

  await tab(page, 'Matches'); await shot(page, `matches-${themeTag}`);
  await step('open first match', async () => {
    // Match cards are <button>s whose label includes the score, e.g. "2–1 vs …".
    const row = page.getByRole('button').filter({ hasText: /\d+\s*[–-]\s*\d+/ }).first();
    await row.waitFor({ state: 'visible', timeout: 4000 });
    await row.click({ timeout: 3000 });
    await settle(page, 900);
    await shot(page, `match-detail-${themeTag}`);
    await clickFirst(page, [{ role: 'button', name: /edit/i }, { text: 'Edit' }]);
    await settle(page, 700);
    await shot(page, `match-edit-${themeTag}`);
    await closeSheet(page);
  });

  await tab(page, 'Squad'); await shot(page, `squad-${themeTag}`);
  await step('open first player', async () => {
    // Squad rows are <li role="button"> (not <button>).
    const row = page.locator('li[role="button"]').first();
    await row.waitFor({ state: 'visible', timeout: 4000 });
    await row.click({ timeout: 3000 });
    await settle(page, 900);
    await shot(page, `player-profile-${themeTag}`);
    await clickFirst(page, [{ role: 'button', name: /edit player|^edit$/i }, { text: 'Edit' }]);
    await settle(page, 700);
    await shot(page, `player-edit-${themeTag}`);
    await closeSheet(page);
  });

  await tab(page, 'Stats'); await shot(page, `stats-${themeTag}`);
  await step('expand a stats category', async () => {
    await clickFirst(page, [{ text: 'Players' }]);
    await settle(page, 700);
    await shot(page, `stats-players-expanded-${themeTag}`);
  });

  await tab(page, 'Records'); await shot(page, `records-${themeTag}`);

  await step('settings', async () => {
    await clickFirst(page, [{ role: 'button', name: /settings/i }]);
    await settle(page, 700);
    await shot(page, `settings-${themeTag}`);
    await closeSheet(page);
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  console.log('Capturing', BASE, '→', OUT);
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  for (const vp of VIEWPORTS) {
    console.log(`\n# ${vp.tag} (${vp.width}×${vp.height})`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await gotoApp(page);
    if (vp.tag === 'mobile') await shot(page, 'entry');
    for (const theme of ['dark', 'light']) {
      console.log(`## ${theme}`);
      await setTheme(page, theme);
      await captureAll(page, `${vp.tag}-${theme}`);
    }
    await ctx.close();
  }
  await browser.close();
  console.log(`\nDone — ${shotN} screenshots in ${OUT}`);
}

main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
