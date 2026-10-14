/* RADIO-TRON 3000 smoke test.
   Serves app/ statically, mocks radio-browser.info endpoints with Playwright
   route interception, stubs HTMLMediaElement so the transport state machine
   can be driven headlessly. Run: npm run test  (from repo root). */
import { test, expect } from '@playwright/test';

/* NB: a double-star glob only matches whole path segments, so a URL-pattern
   here would MISS the de1./fi1./nl1. mirror subdomains. Use a RegExp. */
const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

/* ---- fixtures ---- */

function station(i) {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `TEST STATION ${String(i).padStart(2, '0')}`,
    country: 'Testland',
    countrycode: 'TS',
    tags: 'pop,rock',
    codec: 'MP3',
    bitrate: 128,
    favicon: '',
    homepage: `https://example.example/station${i}`,
    url_resolved: `https://stream.example/${i}.mp3`,
  };
}
const PAGE_A = Array.from({ length: 30 }, (_, i) => station(i));
const PAGE_B = Array.from({ length: 12 }, (_, i) => station(30 + i));
const COUNTRIES = [
  { iso_3166_1: 'TS', name: 'Testland', stationcount: 42 },
  { iso_3166_1: 'US', name: 'USA', stationcount: 6000 },
];
const TAGS = [{ name: 'pop', stationcount: 500 }, { name: 'rock', stationcount: 400 }];

async function mockAPI(page, { searchPages = [PAGE_A], fail = false } = {}) {
  let call = 0;
  await page.route(API, route => {
    if (fail) return route.abort();
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) {
      const batch = searchPages[Math.min(call++, searchPages.length - 1)];
      return route.fulfill({ json: batch });
    }
    if (path.includes('/countries')) return route.fulfill({ json: COUNTRIES });
    if (path.includes('/tags')) return route.fulfill({ json: TAGS });
    return route.fulfill({ json: [] });
  });
}

/* Fake transport: play()/pause() flip `paused` and fire real events; the
   src setter and load() are neutered so NO network media request is ever
   made (no error/waiting events racing the assertions). */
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

async function boot(page, opts) {
  await mockAPI(page, opts);
  await page.addInitScript(AUDIO_STUB);
  await page.goto(PAGE);
  const first = opts?.fail ? 'SOMA FM GROOVE SALAD' : 'TEST STATION 00';
  await expect(page.locator('#list .row').first()).toContainText(first);
}

/* ---- tests ---- */

test('boots, fetches the API and renders 30 rows with HITS counter', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#list .row')).toHaveCount(30);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  await expect(page.locator('#hits')).toHaveText('HITS: 30+');
  await expect(page.locator('#netStatus')).toHaveText('NET: ONLINE');
  await expect(page.locator('#selCountry')).toContainText(/testland/i);
});

test('MORE appends the next page and hides itself on a partial page', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_B] });
  await page.locator('#btnMore').click();
  await expect(page.locator('#list .row')).toHaveCount(42);
  await expect(page.locator('#hits')).toHaveText('HITS: 42');
  await expect(page.locator('#btnMore')).toBeHidden();
});

test('search box issues a new query with the typed name', async ({ page }) => {
  await boot(page);
  const req = page.waitForRequest(r => r.url().includes('name=jazz'));
  await page.locator('#searchInput').fill('jazz');
  await req;
  await expect(page.locator('#list .row')).toHaveCount(30);
});

test('heart adds a preset; removing it from PRESETS clears the count', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().locator('.heart').click();
  await expect(page.locator('#presetCount')).toHaveText('1');
  await page.locator('.tab[data-tab="presets"]').click();
  await expect(page.locator('#presetGrid .preset:not(.empty)')).toHaveCount(1);
  await expect(page.locator('#presetGrid .preset.empty')).toHaveCount(7);
  await page.locator('#presetGrid .preset .p-x').click();
  await expect(page.locator('#presetCount')).toHaveText('0');
});

test('transport: row click → ON AIR → pause shows PAUSED → STOP → OFF', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(page.locator('#btnPlay')).toHaveText('PAUSE');
  await expect(page.locator('#lcdText')).toHaveText(/TEST STATION 00/);
  await page.locator('#btnPlay').click();
  await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
  await expect(page.locator('#btnPlay')).toHaveText('PLAY');
  await page.locator('#btnStop').click();
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
  await expect(page.locator('#lcdText')).toHaveText('NO STATION LOADED');
});

test('played station lands in HISTORY and re-plays from there', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  await page.locator('.tab[data-tab="history"]').click();
  const histRow = page.locator('#historyList .row').first();
  await expect(histRow).toContainText('TEST STATION 00');
  await histRow.click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
});

test('F2 cycles skins and swatches apply a theme directly', async ({ page }) => {
  await boot(page);
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'crt');
  await page.keyboard.press('F2');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'walnut');
  await page.locator('.skin[data-id="sunset"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'sunset');
});

test('bitrate filter issues bitrateMin in the query', async ({ page }) => {
  await boot(page);
  const req = page.waitForRequest(r => r.url().includes('bitrateMin=128'));
  await page.locator('#selBitrate').selectOption('128');
  await req;
  await expect(page.locator('#list .row').first()).toBeVisible();
});

test('visualizer canvas renders in full mode and hides in mini mode', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#viz')).toBeVisible();
  const size = await page.evaluate(() => ({ w: document.getElementById('viz').width, h: document.getElementById('viz').height }));
  expect(size.w).toBeGreaterThan(0);
  await page.evaluate(() => document.body.classList.add('mini'));
  await expect(page.locator('#viz')).toBeHidden();
});

test('right-click a station: copy URL and open homepage', async ({ page }) => {
  await page.addInitScript(() => {
    window.__opens = [];
    window.open = (u, t) => { window.__opens.push(String(u)); return null; };
  });
  await boot(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('#list .row').first().click({ button: 'right' });
  await expect(page.locator('#stationMenu')).toBeVisible();
  await page.locator('#stationMenu .menu-item', { hasText: 'OPEN HOMEPAGE' }).click();
  expect(await page.evaluate(() => window.__opens[0])).toBe('https://example.example/station0');
  await page.locator('#list .row').first().click({ button: 'right' });
  await page.locator('#stationMenu .menu-item', { hasText: 'COPY STREAM URL' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://stream.example/0.mp3');
});

test('sleep button cycles 15/30/60/off with an LCD countdown', async ({ page }) => {
  await boot(page);
  await page.locator('#btnSleep').click();
  await expect(page.locator('#clock')).toHaveText(/SLEEP (14|15):/, { timeout: 3000 });
  await page.locator('#btnSleep').click();
  await expect(page.locator('#clock')).toHaveText(/SLEEP (29|30):/, { timeout: 3000 });
  await page.locator('#btnSleep').click();
  await expect(page.locator('#clock')).toHaveText(/SLEEP (59|60):/, { timeout: 3000 });
  await page.locator('#btnSleep').click();
  await expect(page.locator('#clock')).toHaveText(/\d\d:\d\d:\d\d/, { timeout: 3000 });
});

test('API total failure falls back to the emergency station list', async ({ page }) => {
  await boot(page, { fail: true });
  await expect(page.locator('#list .hint')).toContainText('DATABASE OFFLINE');
  await expect(page.locator('#list .row')).toHaveCount(10);
  await expect(page.locator('#netStatus')).toHaveText('NET: OFFLINE');
});
