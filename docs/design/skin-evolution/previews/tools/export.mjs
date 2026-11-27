/* export.mjs — renders the concept previews to previews/png/ and audits text.
   Uses the repo's existing @playwright/test (no install); falls back to the
   system Microsoft Edge. Run from the repo root:
     node docs/design/skin-evolution/previews/tools/export.mjs
   Output per concept: <name>.png (hero device, on air), <name>-page.png (whole
   page), <name>-<state>.png for the other transport states, and
   <name>-browse.png / <name>-mini.png where the page has those stages.
   Also writes png/TEXT-AUDIT.md: every text element inside a device is checked
   against the font floors, for clipping/truncation, and for leaving the device
   outline. Exit code 1 when the audit has findings. */
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PREVIEWS = join(HERE, '..');
const OUT = join(PREVIEWS, 'png');
const NAMES = ['rack', 'platter', 'timber', 'deck', 'flip'];
const STAGE = ['', 'browse', 'mini'];          // stage order on every page that has them
const STAGES = { rack: ['', 'mini'], platter: STAGE, timber: STAGE, deck: STAGE, flip: [''] };

/* runs in the page: floors are Press Start 2P >= 8, VT323 >= 15, other >= 10 */
function auditText() {
  const out = [];
  const floor = f => /Press Start/i.test(f) ? 8 : /VT323/i.test(f) ? 15 : 10;
  document.querySelectorAll('.stage .dev > :last-child').forEach((dev, si) => {
    const dr = dev.getBoundingClientRect();
    dev.querySelectorAll('*').forEach(e => {
      const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!own) return;
      const cs = getComputedStyle(e), fs = parseFloat(cs.fontSize);
      if (!fs || cs.visibility === 'hidden' || cs.display === 'none') return;
      const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      const issues = [];
      if (fs < floor(fam)) issues.push('below floor ' + floor(fam));
      const ticker = e.closest('[data-b="ticker"]');     // tickers scroll by design
      if (!ticker && cs.overflow !== 'visible' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) {
        issues.push(cs.textOverflow === 'ellipsis' ? 'truncated' : 'clipped');
      }
      const r = document.createRange(); r.selectNodeContents(e);
      const b = r.getBoundingClientRect();
      if (!ticker && (b.right > dr.right + 1 || b.left < dr.left - 1 || b.bottom > dr.bottom + 1 || b.top < dr.top - 1)) issues.push('outside device');
      if (issues.length) out.push({ stage: si, text: e.textContent.trim().slice(0, 28), font: fam + ' ' + fs + 'px', issues: issues.join(', ') });
    });
  });
  return out;
}

await mkdir(OUT, { recursive: true });
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'msedge' }); }
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

const log = [];
const audit = [];
for (const name of NAMES) {
  const url = (s, icy) => pathToFileURL(join(PREVIEWS, name + '.html')).href + '?bare=1&state=' + s + (icy === 0 ? '&icy=0' : '');
  await page.goto(url('onair'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1300);                 // arm / needle transitions settle
  const found = await page.evaluate(auditText);
  await page.screenshot({ path: join(OUT, name + '-page.png'), fullPage: true });
  const devs = page.locator('.stage .dev > :last-child');
  const n = await devs.count();
  for (let i = 0; i < n && i < STAGES[name].length; i++) {
    const suffix = STAGES[name][i] ? '-' + STAGES[name][i] : '';
    await devs.nth(i).screenshot({ path: join(OUT, name + suffix + '.png') });
  }
  // the "No song title received" wording must fit too
  await page.goto(url('onair', 0));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  for (const f of await page.evaluate(auditText)) found.push({ ...f, text: '[no title] ' + f.text });
  await page.locator('.stage .dev > :last-child').first().screenshot({ path: join(OUT, name + '-notitle.png') });
  for (const s of ['standby', 'tuning', 'nosignal']) {
    await page.goto(url(s));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1300);
    for (const f of await page.evaluate(auditText)) found.push({ ...f, text: '[' + s + '] ' + f.text });
    await page.locator('.stage .dev > :last-child').first().screenshot({ path: join(OUT, name + '-' + s + '.png') });
  }
  // one row per distinct finding
  const seen = new Set();
  audit.push({ name, found: found.filter(f => { const k = f.stage + f.text.replace(/^\[[^\]]*\] /, '') + f.issues; if (seen.has(k)) return false; seen.add(k); return true; }) });
  log.push(name + ': ok (' + n + ' stages)');
}
await browser.close();

const lines = ['# Text audit', '',
  'Generated by `tools/export.mjs` in Chromium at 1280 px, reduced motion, for all four transport states plus the no-title case.',
  'Floors: Press Start 2P >= 8 px, VT323 >= 15 px, any other face >= 10 px.',
  'Checks: below floor, clipped or truncated text, text leaving the device outline. Tickers are exempt from the clip check (they scroll).', ''];
let total = 0;
for (const a of audit) {
  total += a.found.length;
  lines.push('## ' + a.name, '');
  if (!a.found.length) { lines.push('No findings.', ''); continue; }
  lines.push('| Stage | Text | Font | Issue |', '|---|---|---|---|');
  for (const f of a.found) lines.push('| ' + f.stage + ' | ' + f.text.replaceAll('|', '/') + ' | ' + f.font + ' | ' + f.issues + ' |');
  lines.push('');
}
lines.push('**Total findings: ' + total + '**', '');
await writeFile(join(OUT, 'TEXT-AUDIT.md'), lines.join('\n'));

console.log(log.join('\n'));
console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
console.log('text audit findings: ' + total);
if (total || errors.length) process.exitCode = 1;
