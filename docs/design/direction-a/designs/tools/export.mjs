/* export.mjs — renders every board in designs/source/canvas.json to
   designs/png/<Board>.png and designs/html/<Board>.html (static, offline,
   fonts from designs/fonts). Uses the repo's existing @playwright/test
   (no install). Run from the repo root:
     node docs/design/direction-a/designs/tools/export.mjs
   Falls back to the system Microsoft Edge if Playwright's Chromium is absent. */
import { chromium } from '@playwright/test';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DESIGNS = join(HERE, '..');
const SRC = join(DESIGNS, 'source');

const canvas = JSON.parse(await readFile(join(SRC, 'canvas.json'), 'utf8'));
const files = {};
for (const f of await readdir(SRC)) if (f.endsWith('.dc.html')) files[f] = await readFile(join(SRC, f), 'utf8');
const lite = await readFile(join(HERE, 'dc-lite.js'), 'utf8');
const ps = (await readFile(join(DESIGNS, 'fonts', 'press-start-2p.woff2'))).toString('base64');
const vt = (await readFile(join(DESIGNS, 'fonts', 'vt323.woff2'))).toString('base64');
const fontCss = (p, v) => `@font-face{font-family:'Press Start 2P';src:url(${p}) format('woff2');}@font-face{font-family:'VT323';src:url(${v}) format('woff2');}`;

await mkdir(join(DESIGNS, 'png'), { recursive: true });
await mkdir(join(DESIGNS, 'html'), { recursive: true });

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'msedge' }); }
const page = await browser.newPage();
const results = [];
for (const [name, b] of Object.entries(canvas.boards)) {
  const stem = name.replace('.dc.html', '');
  await page.setViewportSize({ width: b.w, height: b.h });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${fontCss('data:font/woff2;base64,' + ps, 'data:font/woff2;base64,' + vt)}body{margin:0;background:#222}</style></head><body><div id="board"></div></body></html>`);
  await page.addScriptTag({ content: lite });
  const err = await page.evaluate(([n, fs]) => {
    try {
      document.getElementById('board').appendChild(window.DCLite.render(n, fs));
      return null;
    } catch (e) { return String(e && e.stack || e); }
  }, [name, files]);
  if (err) { results.push(`${stem}: RENDER ERROR ${err}`); continue; }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(DESIGNS, 'png', stem + '.png'), clip: { x: 0, y: 0, width: b.w, height: b.h } });
  const body = await page.evaluate(() => document.getElementById('board').innerHTML);
  await writeFile(join(DESIGNS, 'html', stem + '.html'),
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${b.title || stem}</title>\n<style>${fontCss("'../fonts/press-start-2p.woff2'", "'../fonts/vt323.woff2'")}body{margin:0;background:#222}</style></head>\n<body>${body}</body></html>\n`);
  results.push(`${stem}: ok ${b.w}x${b.h}`);
}
await browser.close();
console.log(results.join('\n'));
