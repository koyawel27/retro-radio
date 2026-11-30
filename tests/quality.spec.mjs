/* Quality gates that read the app as data:
   1. every skin palette passes the WCAG contrast pairs (B1/B2);
   2. pixel font floors hold everywhere — Press Start 2P never below 8 px,
      VT323 never below 15 px (B3) — including the mini-mode overrides.
   Run with the rest of the suite: npm run test */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

/* fake transport for the parity test: play()/pause() flip `paused` and fire
   real events; the src setter is neutered so no media request is made */
const AUDIO_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; },
    configurable: true,
  });
  proto.load = function () {};
  proto.play = function () {
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

async function boot(page) {
  await page.route(API, route => route.fulfill({ json: [] }));
  await page.goto(PAGE);
}

/* ---- 1. palette contrast (B1/B2, raised to the full bar in Phase 2) ---- */

/* Text pairs must reach 4.5:1 — including `faint` (rank digits, hearts at
   rest) since Phase 2 retuned every palette to the full numeric bar. The
   EQ/active indicators stay at the non-text bar of 3:1. */
const TEXT_PAIRS = [
  ['text', 'bg'], ['title', 'bg'], ['text-strong', 'bg'], ['text', 'panel'],
  ['text-dim', 'panel'], ['text-dim', 'panel-2'], ['text-dim', 'tab-bg'], ['text-dim', 'foot-bg'],
  ['faint', 'panel'], ['faint', 'panel-2'],
  ['primary-text', 'primary-bg'], ['playing-text', 'playing-bg'],
  ['field-text', 'field-bg'], ['accent-contrast', 'accent'],
  ['lcd-fg', 'lcd-bg-a'], ['lcd-fg', 'lcd-bg-b'],
  ['lcd-dim', 'lcd-bg-a'], ['lcd-dim', 'lcd-bg-b'],
  ['lcd-err', 'lcd-bg-a'], ['lcd-err', 'lcd-bg-b'],
];
/* per-material key labels (Phase 2): machined engraved keys + VFD, piano keys */
const MATERIAL_TEXT_PAIRS = {
  machined: [['mText', 'mKey'], ['vfdFg', 'vfdA'], ['vfdDim', 'vfdA']],
  piano: [['pText', 'pKey']],
};
const INDICATOR_PAIRS = [
  ['active-bar', 'row-active-bg'], ['active-bar', 'panel'],
];

test('every skin palette passes the contrast pairs', async ({ page }) => {
  await boot(page);
  const failures = await page.evaluate(async ([TEXT, MATERIAL, IND]) => {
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
      const pairs = [...TEXT, ...(MATERIAL[t.material] || [])];
      for (const [fg, bg] of pairs) {
        if (!t.v[fg] || !t.v[bg]) continue;
        const r = ratio(t.v[fg], t.v[bg]);
        if (r < 4.5) out.push(`${t.id} ${fg} on ${bg}: ${r.toFixed(2)} (${t.v[fg]} / ${t.v[bg]})`);
      }
      for (const [fg, bg] of IND) {
        const r = ratio(t.v[fg], t.v[bg]);
        if (r < 3) out.push(`${t.id} ${fg} on ${bg}: ${r.toFixed(2)} (indicator, ${t.v[fg]} / ${t.v[bg]})`);
      }
    }
    return out;
  }, [TEXT_PAIRS, MATERIAL_TEXT_PAIRS, INDICATOR_PAIRS]);
  expect(failures).toEqual([]);
});

/* ---- 1b. theme data validity (Phase 2: materials) ---- */

test('every theme declares a valid material and all palette keys; validation throws', async ({ page }) => {
  await boot(page);
  const res = await page.evaluate(async () => {
    const m = await import('/js/themes.js');
    const bad = [];
    for (const t of m.THEMES) {
      if (!m.MATERIALS.includes(t.material)) bad.push(`${t.id}: material "${t.material}"`);
      for (const k of m.PALETTE_KEYS) if (!(k in t.v)) bad.push(`${t.id}: missing "${k}"`);
    }
    // injectThemeStyles must throw for a broken entry (missing key / material)
    m.THEMES.push({ id: 'broken', label: 'BROKEN', sw: ['#000', '#fff'], v: {} });
    let threwKey = false;
    try { m.injectThemeStyles(); } catch { threwKey = true; }
    m.THEMES.pop();
    m.THEMES.push({ id: 'broken2', label: 'B2', sw: ['#000', '#fff'], material: 'glass', v: Object.fromEntries(m.PALETTE_KEYS.map(k => [k, '#123456'])) });
    let threwMaterial = false;
    try { m.injectThemeStyles(); } catch { threwMaterial = true; }
    m.THEMES.pop();
    m.injectThemeStyles();   // restore the good sheet
    return { bad, threwKey, threwMaterial };
  });
  expect(res.bad).toEqual([]);
  expect(res.threwKey).toBe(true);
  expect(res.threwMaterial).toBe(true);
});

/* ---- 1c. per-skin parity (Phase 2 acceptance) ---- */

test('parity: play/pause/stop/mute/slots work in every skin', async ({ page }) => {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) {
      return route.fulfill({ json: [{
        stationuuid: 'p-0', name: 'PARITY ONE', country: 'X', countrycode: 'XX',
        tags: '', codec: 'MP3', bitrate: 128, favicon: '', url_resolved: 'https://stream.example/p0',
      }] });
    }
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(AUDIO_STUB);
  await page.goto(PAGE);
  await page.evaluate(async () => {
    const s = await import('/js/state.js');
    s.store.konami = true;             // unlock GAME KID for the pass
  });
  for (const id of ['crt', 'walnut', 'field', 'sunset', 'boombox', 'amber', 'silver', 'mint', 'neon', 'slate', 'gg']) {
    await page.evaluate(async id => { const m = await import('/js/themes.js'); m.applyTheme(id); }, id);
    await expect(page.locator('body')).toHaveAttribute('data-theme', id);
    await page.locator('#list .row').first().click();
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
    await page.keyboard.press('Shift+1');                       // store + tune the slot
    await expect(page.locator('#presetStrip .pkey').first()).toContainText('PARITY ONE');
    await page.locator('#btnPlay').click();
    await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
    await page.keyboard.press('m');
    await expect(page.locator('#volPct')).toHaveText('---');
    await page.keyboard.press('m');
    await page.locator('#btnStop').click();
    await expect(page.locator('#lcdStatus')).toHaveText('OFF');
    await page.keyboard.press('1');                             // slot retunes
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  }
  // D10: piano keys cost the accepted +18px (compact 52px keys)
  await page.setViewportSize({ width: 430, height: 660 });
  await page.evaluate(async () => { const m = await import('/js/themes.js'); m.applyTheme('boombox'); });
  const keyH = await page.locator('#btnPlay').evaluate(e => e.getBoundingClientRect().height);
  expect(keyH).toBeGreaterThanOrEqual(52);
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
