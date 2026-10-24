/* Theme screenshot generator: renders app/ in headless Chromium at the
   Tauri window's content size (430x660 @2x) with the live radio-browser API,
   applies each skin, saves docs/theme-<id>.png.
   Requires tests/server.mjs running on :8931. Run: node gen/capture-themes.mjs */
import { chromium } from '@playwright/test';
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const THEMES = ['crt', 'walnut', 'field', 'sunset', 'boombox'];

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 430, height: 660 },
  deviceScaleFactor: 2,
});
await page.goto('http://127.0.0.1:8931');
await page.waitForFunction(() => document.querySelectorAll('#list .row').length >= 10,
  { timeout: 20000 });
await page.evaluate(() => document.fonts.ready);

for (const id of THEMES) {
  // swatches are hidden at 430px (compact SKIN button) — apply directly
  await page.evaluate(async t => { const m = await import('/js/themes.js'); m.applyTheme(t); }, id);
  await page.waitForTimeout(500);   // palette transition is 0.25s steps(6)
  await page.screenshot({ path: join(ROOT, 'docs', `theme-${id}.png`) });
  console.log('saved', id);
}

copyFileSync(join(ROOT, 'docs', 'theme-crt.png'), join(ROOT, 'docs', 'screenshot.png'));
console.log('docs/screenshot.png refreshed from CRT capture');
await browser.close();
