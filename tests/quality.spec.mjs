/* Quality gates that read the app as data:
   1. every skin palette passes the WCAG contrast pairs (B1/B2);
   2. pixel font floors hold everywhere — Press Start 2P never below 8 px,
      VT323 never below 15 px (B3) — including the mini-mode overrides.
   Run with the rest of the suite: npm run test */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

async function boot(page) {
  await page.route(API, route => route.fulfill({ json: [] }));
  await page.goto(PAGE);
}

/* ---- 1. palette contrast (B1/B2) ---- */

/* Text pairs must reach 4.5:1. `faint` (rank digits, hearts, pips) and the
   EQ/active indicators are checked at the non-text indicator bar of 3:1 —
   raising every `faint` usage to 4.5 across all six light/dark palettes is
   deliberately left to the Phase 2 material work (DESIGN-SPEC §5). */
const TEXT_PAIRS = [
  ['text', 'bg'], ['title', 'bg'], ['text-strong', 'bg'], ['text', 'panel'],
  ['text-dim', 'panel'], ['text-dim', 'panel-2'], ['text-dim', 'tab-bg'], ['text-dim', 'foot-bg'],
  ['primary-text', 'primary-bg'], ['playing-text', 'playing-bg'],
  ['field-text', 'field-bg'], ['accent-contrast', 'accent'],
  ['lcd-fg', 'lcd-bg-a'], ['lcd-fg', 'lcd-bg-b'],
  ['lcd-dim', 'lcd-bg-a'], ['lcd-dim', 'lcd-bg-b'],
];
const INDICATOR_PAIRS = [
  ['faint', 'panel'], ['faint', 'panel-2'],
  ['active-bar', 'row-active-bg'], ['active-bar', 'panel'],
];

test('all six skin palettes pass the contrast pairs', async ({ page }) => {
  await boot(page);
  const failures = await page.evaluate(async ([TEXT, IND]) => {
    const { THEMES } = await import('/js/themes.js');
    const lum = h => {
      const n = parseInt(h.slice(1), 16);
      const c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const out = [];
    for (const t of THEMES) {
      for (const [fg, bg] of TEXT) {
        const r = ratio(t.v[fg], t.v[bg]);
        if (r < 4.5) out.push(`${t.id} ${fg} on ${bg}: ${r.toFixed(2)} (${t.v[fg]} / ${t.v[bg]})`);
      }
      for (const [fg, bg] of IND) {
        const r = ratio(t.v[fg], t.v[bg]);
        if (r < 3) out.push(`${t.id} ${fg} on ${bg}: ${r.toFixed(2)} (indicator, ${t.v[fg]} / ${t.v[bg]})`);
      }
    }
    return out;
  }, [TEXT_PAIRS, INDICATOR_PAIRS]);
  expect(failures).toEqual([]);
});

/* ---- 2. font floors (B3) ---- */

test('font floors hold in full and mini windows: Press Start ≥ 8px, VT323 ≥ 15px', async ({ page }) => {
  await boot(page);
  const violations = () => page.evaluate(() => {
    const bad = [];
    for (const node of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const px = parseFloat(cs.fontSize);
      const fam = cs.fontFamily || '';
      if (/Press Start 2P/i.test(fam) && px < 7.99) bad.push(`${node.id || node.className}: Press Start ${px}px`);
      if (/VT323/i.test(fam) && px < 14.99) bad.push(`${node.id || node.className}: VT323 ${px}px`);
    }
    return bad;
  });
  expect(await violations(), 'full window').toEqual([]);
  await page.evaluate(() => document.body.classList.add('mini'));
  expect(await violations(), 'mini window').toEqual([]);
});
