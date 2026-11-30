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

/* always-dead stream: play() rejects and fires 'error' every time (A4) */
const DEAD_STUB = `
  const proto = HTMLMediaElement.prototype;
  proto.play = function () {
    this.dispatchEvent(new Event('error'));
    return Promise.reject(new Error('dead stream'));
  };
`;

/* dead twice, then recovers — proves the retry path lands back on air */
const FLAKY_STUB = `
  const proto = HTMLMediaElement.prototype;
  let fails = 2;
  proto.play = function () {
    if (fails > 0) {
      fails--;
      this.dispatchEvent(new Event('error'));
      return Promise.reject(new Error('static'));
    }
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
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

test('boots, fetches the API and renders 30 rows with STATIONS counter', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#list .row')).toHaveCount(30);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  await expect(page.locator('#hits')).toHaveText('30+');
  await expect(page.locator('#netStatus')).toHaveText('NET: ONLINE');
  await expect(page.locator('#btnRetryFilters')).toBeHidden();   // only when the database is unreachable
  await expect(page.locator('#selCountry')).toContainText(/testland/i);
});

test('MORE appends the next page and hides itself on a partial page', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_B] });
  await page.locator('#btnMore').click();
  await expect(page.locator('#list .row')).toHaveCount(42);
  await expect(page.locator('#hits')).toHaveText('42');   // partial page → no '+'
  await expect(page.locator('#btnMore')).toBeHidden();
});

test('search box issues a new query with the typed name', async ({ page }) => {
  await boot(page);
  const req = page.waitForRequest(r => r.url().includes('name=jazz'));
  await page.locator('#searchInput').fill('jazz');
  await req;
  await expect(page.locator('#list .row')).toHaveCount(30);
});

test('hearts feed FAVES; preset slots are separate and stable (D3/D4)', async ({ page }) => {
  await boot(page);
  // heart a station → FAVES count 1 + listed in the FAVES tab
  await page.locator('#list .row').first().locator('.heart').click();
  await expect(page.locator('#presetCount')).toHaveText('1');
  await page.locator('.tab[data-tab="faves"]').click();
  await expect(page.locator('#faveList .row')).toHaveCount(1);
  // slot strip: P1 empty (favorites no longer occupy slots automatically)
  await expect(page.locator('#presetStrip .pkey.empty')).toHaveCount(8);
  // store the current station into P1 via Shift+1, then tune it with 1
  await page.locator('.tab[data-tab="browse"]').click();
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await page.keyboard.press('Shift+1');
  await expect(page.locator('#presetStrip .pkey').first()).toContainText('TEST STATION 00');
  await page.locator('#btnStop').click();
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
  await page.keyboard.press('1');
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  // adding/removing favorites never disturbs the slots
  await page.locator('#list .row').nth(1).locator('.heart').click();
  await page.locator('#list .row').nth(1).locator('.heart').click();
  await expect(page.locator('#presetStrip .pkey').first()).toContainText('TEST STATION 00');
  // unheart from the FAVES tab clears the count
  await page.locator('.tab[data-tab="faves"]').click();
  await page.locator('#faveList .row .heart').click();
  await expect(page.locator('#presetCount')).toHaveText('0');
});

test('transport: row click → ON AIR → pause shows PAUSED → STOP → OFF', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#btnStop')).toBeDisabled();
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(page.locator('#btnPlay')).toHaveText('PAUSE');
  await expect(page.locator('#lcdText')).toHaveText(/TEST STATION 00/);
  await expect(page.locator('#btnStop')).toBeEnabled();
  await page.locator('#btnPlay').click();
  await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
  await expect(page.locator('#btnPlay')).toHaveText('PLAY');
  await page.locator('#btnStop').click();
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
  await expect(page.locator('#lcdText')).toHaveText('NO STATION LOADED');
  await expect(page.locator('#btnStop')).toBeDisabled();
});

test('playing row swaps its rank number for an animated EQ glyph', async ({ page }) => {
  await boot(page);
  const row = page.locator('#list .row').first();
  await row.click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(row).toHaveClass(/playing/);
  await expect(row.locator('.row-eq')).toBeVisible();
  await expect(row.locator('.row-num')).toBeHidden();
  await page.locator('#btnPlay').click();       // pause: number comes back
  await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
  await expect(row.locator('.row-num')).toBeVisible();
  await expect(row.locator('.row-eq')).toBeHidden();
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

test('visualizer canvas renders in full mode and stays visible in mini (D5)', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#viz')).toBeVisible();
  const size = await page.evaluate(() => ({ w: document.getElementById('viz').width, h: document.getElementById('viz').height }));
  expect(size.w).toBeGreaterThan(0);
  await page.evaluate(() => document.body.classList.add('mini'));
  await expect(page.locator('#viz')).toBeVisible();
  await expect(page.locator('#seekRow')).toBeVisible();
});

test('frameless shell: window controls only under Tauri; PIN toggles; CRT warm-up on play', async ({ page }) => {
  await boot(page);
  // plain browser: no window chrome to control → custom titlebar buttons hidden
  await expect(page.locator('#winControls')).toBeHidden();
  await expect(page.locator('#btnPin')).toBeVisible();
  // PIN lamp toggles (no window manager in a browser — visual state only)
  await page.locator('#btnPin').click();
  await expect(page.locator('#btnPin')).toHaveClass(/pressed/);
  await page.locator('#btnPin').click();
  await expect(page.locator('#btnPin')).not.toHaveClass(/pressed/);
  // LCD flickers on when playback starts, then settles
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcd')).toHaveClass(/warmup/);
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(page.locator('#lcd')).not.toHaveClass(/warmup/, { timeout: 5000 });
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

test('status bar: NET word left, then PIN | SERVICE | SLEEP | MINI to the right', async ({ page }) => {
  await boot(page);
  const x = await page.evaluate(() => {
    const r = id => document.getElementById(id).getBoundingClientRect();
    return {
      net: r('netStatus'),
      pin: r('btnPin'), service: r('btnService'),
      sleep: r('btnSleep'), mini: r('btnMini'),
    };
  });
  expect(x.net.right).toBeLessThanOrEqual(x.pin.left);
  expect(x.pin.right).toBeLessThanOrEqual(x.service.left);
  expect(x.service.right).toBeLessThanOrEqual(x.sleep.left);
  expect(x.sleep.right).toBeLessThanOrEqual(x.mini.left);
});

test('Direction A budget: bands, fader and keys at 430×660 / 1280×720 / mini', async ({ page }) => {
  await boot(page);
  // Reveal native chrome for layout coverage without invoking native commands.
  await page.evaluate(() => document.body.classList.add('tauri'));
  for (const [width, height] of [[360, 520], [430, 660], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const search = await page.locator('#searchInput').boundingBox();
    expect(search.width, `${width}: search`).toBeGreaterThan(80);
    for (const selector of ['#btnWinClose', '#btnPin', '#btnService', '#btnSleep', '#btnMini', '.credit', '#btnScan']) {
      const box = await page.locator(selector).boundingBox();
      expect(box.x, `${width} ${selector}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${width} ${selector}`).toBeLessThanOrEqual(width);
      expect(box.y + box.height, `${width} ${selector}`).toBeLessThanOrEqual(height);
      expect(box.height, `${width} ${selector}`).toBeGreaterThan(0);
    }
    // service hatch fits the viewport
    await page.locator('#btnService').click();
    const panel = await page.locator('#servicePanel').boundingBox();
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
  }
  const band = async sel => {
    const b = await page.locator(sel).boundingBox();
    return { h: b.height, w: b.width };
  };
  // compact budget (430×660): ≥260px list, ≥150px fader, ≥40px keys, 8 slots
  await page.setViewportSize({ width: 430, height: 660 });
  await page.evaluate(() => document.fonts.ready);
  expect((await band('#list')).h).toBeGreaterThanOrEqual(260);
  expect((await band('#volSlider')).w).toBeGreaterThanOrEqual(150);
  for (const k of ['#btnPlay', '#btnStop', '#btnMute']) expect((await band(k)).h, k).toBeGreaterThanOrEqual(40);
  await expect(page.locator('#presetStrip .pkey')).toHaveCount(8);
  // wide budget (1280×720): ≥300px list, ≥42px keys (B2 column keys are 42 per
  // DESIGN-SPEC §3; 800–899 keeps the 44px row layout), selects inline
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => document.fonts.ready);
  expect((await band('#list')).h).toBeGreaterThanOrEqual(300);
  for (const k of ['#btnPlay', '#btnStop', '#btnMute']) expect((await band(k)).h, k).toBeGreaterThanOrEqual(42);
  await expect(page.locator('#selCountry')).toBeVisible();       // inline selects, no drawer
  await expect(page.locator('#btnFilters')).toBeHidden();
  // mini (400×250): every control inside the window, seek row visible
  await page.setViewportSize({ width: 400, height: 250 });
  await page.evaluate(() => {
    document.body.classList.add('mini');
    document.querySelector('#btnMini').textContent = 'RESTORE';
  });
  await expect(page.locator('#seekRow')).toBeVisible();
  for (const selector of ['#btnWinClose', '#btnPlay', '#btnMute', '#seekPrev', '#seekNext', '#seekLabel', '#btnSleep', '#btnMini', '#viz']) {
    const box = await page.locator(selector).boundingBox();
    expect(box.x + box.width, selector).toBeLessThanOrEqual(400);
    expect(box.y + box.height, selector).toBeLessThanOrEqual(250);
    expect(box.height, selector).toBeGreaterThan(0);
  }
});

test('volume survives reload including silence', async ({ page }) => {
  await boot(page);
  for (const volume of ['0', '35', '100']) {
    await page.locator('#vol').fill(volume);
    await page.reload();
    await expect(page.locator('#vol')).toHaveValue(volume);
    expect(await page.locator('audio').evaluate(a => a.volume)).toBe(Number(volume) / 100);
  }
});

test('visualizer baseline fills the LCD and stays centered after resizing', async ({ page }) => {
  await boot(page);
  for (const width of [430, 1280, 1920, 360]) {
    await page.setViewportSize({ width, height: 720 });
    await expect.poll(() => page.locator('#viz').evaluate(c => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let left = c.width, right = -1, top = c.height, bottom = -1;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (!d[(y * c.width + x) * 4 + 3]) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      return right > c.width * .98 && left < c.width * .02 &&
        Math.abs((top + bottom + 1) / 2 - c.height / 2) <= 1;
    })).toBe(true);
  }
});

test('sleep timer accepts a custom duration from the right-click panel', async ({ page }) => {
  await boot(page);
  // SLEEP sits in the right status cluster, immediately left of MINI
  const order = await page.evaluate(() => {
    const s = document.getElementById('btnSleep').getBoundingClientRect();
    const m = document.getElementById('btnMini').getBoundingClientRect();
    return { beforeMini: s.right <= m.left };
  });
  expect(order.beforeMini).toBe(true);
  // custom duration: 45 min, then steppers nudge by 5
  await page.locator('#btnSleep').click({ button: 'right' });
  await page.locator('#sleepPanel input').fill('40');
  await page.locator('#sleepPanel .sleep-row button', { hasText: '+5' }).click();
  await page.locator('#sleepPanel button', { hasText: 'SET' }).click();
  await expect(page.locator('#clock')).toHaveText(/SLEEP (44|45):/, { timeout: 3000 });
  // next click advances to the next preset above 45 → 60, then OFF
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
  // filter lists failed too → RETRY appears in the status bar, beside the NET word
  const retry = page.locator('#btnRetryFilters');
  await expect(retry).toBeVisible();
  const net = await page.locator('#netStatus').boundingBox();
  const btn = await retry.boundingBox();
  const cy = b => b.y + b.height / 2;            // compare vertical centers: the button is taller than the bare text
  expect(Math.abs(cy(btn) - cy(net))).toBeLessThan(2);
  expect(btn.x).toBeGreaterThan(net.x);          // to the right of NET: OFFLINE
});

test('emergency stations have stable ids: favoriting two keeps both (B5)', async ({ page }) => {
  await boot(page, { fail: true });
  await page.locator('#list .row').nth(0).locator('.heart').click();
  await page.locator('#list .row').nth(1).locator('.heart').click();
  await expect(page.locator('#presetCount')).toHaveText('2');
  const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites') || '[]'));
  expect(favs).toHaveLength(2);
  expect(favs.every(f => /^emergency-/.test(f.uuid))).toBe(true);
  expect(new Set(favs.map(f => f.uuid)).size).toBe(2);   // no uuid collision
  // active-row marking works for emergency stations too (uuidOf non-empty)
  await page.locator('#list .row').nth(0).click();
  await expect(page.locator('#list .row').nth(0)).toHaveClass(/active/);
});

test('SCAN tunes a weighted-random station; R does the same', async ({ page }) => {
  await boot(page);
  await page.locator('#btnScan').click();
  await expect(page.locator('#lcdText')).toContainText(/TEST STATION \d\d/, { timeout: 5000 });
  await page.locator('#btnStop').click();
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
  await page.keyboard.press('r');
  await expect(page.locator('#lcdText')).toContainText(/TEST STATION \d\d/, { timeout: 5000 });
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
});

test('keyboard: M mutes, 1–8 tune slots, Shift+1–8 stores (D4)', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('m');
  await expect(page.locator('#volPct')).toHaveText('---');
  await page.keyboard.press('m');
  await expect(page.locator('#volPct')).toHaveText('80');
  // empty slot: 1 does nothing until something is stored there
  await page.locator('#list .row').first().click();
  await page.keyboard.press('Shift+1');
  await expect(page.locator('#presetStrip .pkey').first()).toContainText('TEST STATION 00');
  await page.locator('#btnStop').click();
  await page.keyboard.press('1');
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 00');
});

test('relaunching resumes the last station in STANDBY until PLAY', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await page.reload();
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 00');
  await expect(page.locator('#lcdStatus')).toHaveText('STANDBY');
  await expect(page.locator('#btnStop')).toBeEnabled();
  await page.locator('#btnPlay').click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  // an explicit stop forgets the station for the NEXT launch
  await page.locator('#btnStop').click();
  await page.reload();
  await expect(page.locator('#lcdText')).toHaveText('NO STATION LOADED');
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
});

test('dead stream retries with backoff and recovers', async ({ page }) => {
  await boot(page);
  await page.addInitScript(FLAKY_STUB);
  await page.reload();
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText(/RETRY [12]\/3/, { timeout: 3000 });
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR', { timeout: 10000 });
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 00');
});

test('permanently dead stream gives up at NO SIGNAL', async ({ page }) => {
  await boot(page);
  await page.addInitScript(DEAD_STUB);
  await page.reload();
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('NO SIGNAL', { timeout: 15000 });
  await expect(page.locator('#btnPlay')).toHaveText('RETRY');   // D6: NO SIGNAL offers RETRY
});

test('sleep timer fades the volume over its final minute', async ({ page }) => {
  await boot(page);
  await page.locator('#btnSleep').click({ button: 'right' });
  await page.locator('#sleepPanel input').fill('1');
  await page.locator('#sleepPanel .sleep-row button', { hasText: 'SET' }).click();
  await expect(page.locator('#clock')).toHaveText(/SLEEP 00:(59|58)/);
  await expect.poll(
    () => page.evaluate(() => document.querySelector('audio').volume),
    { timeout: 8000 },
  ).toBeLessThan(0.8);
  await page.locator('#btnSleep').click({ button: 'right' });
  await page.locator('#sleepPanel .sleep-row button', { hasText: 'OFF' }).click();
  await expect.poll(
    () => page.evaluate(() => document.querySelector('audio').volume),
  ).toBeCloseTo(0.8);
  await expect(page.locator('#clock')).toHaveText(/\d\d:\d\d:\d\d/);
});

test('service panel: toggles persist, LOW BW caps queries, backup export/import', async ({ page }) => {
  // capture clipboard writes (readText back needs a permission headless denies)
  await page.addInitScript(() => {
    window.__copies = [];
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = t => { window.__copies.push(String(t)); return orig(t); };
  });
  await boot(page);
  await page.locator('#btnService').click();
  const panel = page.locator('#servicePanel');
  await expect(panel).toBeVisible();
  // SFX toggle persists
  await panel.locator('.svc-toggle', { hasText: 'SFX' }).click();
  expect(await page.evaluate(() => localStorage.getItem('rr.sfx'))).toBe('false');
  // LOW BW caps the next search at 64 kbps
  await panel.locator('.svc-toggle', { hasText: 'LOW BW' }).click();
  expect(await page.evaluate(() => localStorage.getItem('rr.datasaver'))).toBe('true');
  const reqP = page.waitForRequest(r => r.url().includes('name=jazz'));
  await page.locator('#searchInput').fill('jazz');
  expect((await reqP).url()).toContain('bitrateMax=64');
  // backup export lands on the clipboard as JSON (v2 carries the slots)
  await page.locator('#list .row').first().locator('.heart').click();
  await panel.locator('button', { hasText: 'COPY BACKUP' }).click();
  const backup = JSON.parse(await page.evaluate(() => window.__copies[0]));
  expect(backup.app).toBe('radio-tron-3000');
  expect(backup.version).toBe(2);
  expect(backup.favorites).toHaveLength(1);
  expect(backup.presets).toHaveLength(8);
  // import restores favorites from a backup file
  await page.locator('#list .row').first().locator('.heart').click();   // remove again
  await page.locator('#servicePanel input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.locator('#presetCount')).toHaveText('1');
  // M3U export contains the favorite's stream URL
  await panel.locator('button', { hasText: 'COPY M3U' }).click();
  expect(await page.evaluate(() => window.__copies[window.__copies.length - 1])).toContain('https://stream.example/0.mp3');
  // import applies the backup's theme and volume live (B7)
  await page.locator('#servicePanel input[type=file]').setInputFiles({
    name: 'backup2.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...backup, theme: 'walnut', volume: 40 })),
  });
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'walnut');
  await expect(page.locator('#vol')).toHaveValue('40');
  await expect(page.locator('#volPct')).toHaveText('40');
});

test('ADD STATION: custom favorite from name + stream URL (D9)', async ({ page }) => {
  await boot(page);
  await page.locator('#btnService').click();
  await page.locator('#servicePanel button', { hasText: 'ADD STATION' }).click();
  const form = page.locator('#addPanel');
  await expect(form).toBeVisible();
  await form.locator('input').nth(0).fill('MONSTER RX 93.1');
  await form.locator('input').nth(1).fill('https://in-icecast.eradioportal.com:8443/monsterrrx');
  await form.locator('button', { hasText: 'ADD' }).click();
  await expect(form).toBeHidden();
  // persisted as an ordinary favorite with a synthetic custom- uuid
  const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites')));
  expect(favs).toHaveLength(1);
  expect(favs[0].name).toBe('MONSTER RX 93.1');
  expect(favs[0].uuid).toBe('custom-monster-rx-93-1');
  expect(favs[0].url_resolved).toContain('monsterrrx');
  await expect(page.locator('#presetCount')).toHaveText('1');
  // listed in FAVES and playable through the normal rr:play path
  await page.locator('.tab[data-tab="faves"]').click();
  await page.locator('#faveList .row', { hasText: 'MONSTER RX 93.1' }).click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
});

test('ADD STATION: rejects duplicate URLs and non-http input', async ({ page }) => {
  await boot(page);
  const openForm = async () => {
    await page.locator('#btnService').click();
    await page.locator('#servicePanel button', { hasText: 'ADD STATION' }).click();
  };
  await openForm();
  const url = 'https://in-icecast.eradioportal.com:8443/monsterrrx';
  await page.locator('#addPanel input').nth(0).fill('MONSTER RX 93.1');
  await page.locator('#addPanel input').nth(1).fill(url);
  await page.locator('#addPanel button', { hasText: 'ADD' }).click();
  await expect(page.locator('#addPanel')).toBeHidden();
  // same URL again → rejected with a hint, panel stays for correction
  await openForm();
  await page.locator('#addPanel input').nth(0).fill('MONSTER AGAIN');
  await page.locator('#addPanel input').nth(1).fill(url);
  await page.locator('#addPanel button', { hasText: 'ADD' }).click();
  await expect(page.locator('#addPanel .add-hint')).toHaveText('ALREADY IN FAVORITES');
  // non-http scheme → rejected too
  await page.locator('#addPanel input').nth(1).fill('ftp://example.com/x');
  await page.locator('#addPanel button', { hasText: 'ADD' }).click();
  await expect(page.locator('#addPanel .add-hint')).toHaveText('HTTP(S) URL REQUIRED');
  const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites')));
  expect(favs).toHaveLength(1);
});

test('boombox skin spins the cassette reels while playing', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rr.theme', '"boombox"'));
  await boot(page);
  await expect(page.locator('.reels i').first()).toBeVisible();
  await page.locator('#list .row').first().click();
  await expect(page.locator('body')).toHaveClass(/playing/);
  await page.locator('#btnPlay').click();
  await expect(page.locator('body')).not.toHaveClass(/playing/);
});

test('Konami code unlocks the secret GAME KID skin', async ({ page }) => {
  await boot(page);
  await expect(page.locator('.skin')).toHaveCount(10);
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) {
    await page.keyboard.press(key);
  }
  await expect(page.locator('.skin')).toHaveCount(11);
  await expect(page.locator('body[data-theme="gg"]')).toBeAttached();
  expect(await page.evaluate(() => localStorage.getItem('rr.konami'))).toBe('true');
});

test('LCD meta shows the station\u2019s local time for known countries', async ({ page }) => {
  const US = [{ ...station(0), countrycode: 'US', country: 'USA' }];
  await boot(page, { searchPages: [US] });
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdMeta')).toHaveText(/MP3 128K \u00B7 US \u00B7 \d\d:\d\d/);
});

test('first boot after Phase 1 migrates favorites into P1\u2013P8 (D4)', async ({ page }) => {
  // three favorites from the pre-Phase-1 layout, no rr.presets yet
  await page.addInitScript(() => {
    const f = [1, 2, 3].map(i => ({
      uuid: 'old-' + i, name: 'OLD FAV ' + i, country: 'X', countrycode: 'XX',
      tags: '', codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.example/old' + i,
    }));
    localStorage.setItem('rr.favorites', JSON.stringify(f));
  });
  await boot(page);
  await expect(page.locator('#presetStrip .pkey')).toHaveCount(8);
  await expect(page.locator('#presetStrip .pkey.empty')).toHaveCount(5);   // P4–P8 empty
  await expect(page.locator('#presetStrip .pkey').first()).toContainText('OLD FAV 1');
  // the old array is snapshotted for recovery, slots persisted
  const st = await page.evaluate(() => ({
    bak: JSON.parse(localStorage.getItem('rr.favbak') || '[]').length,
    slots: JSON.parse(localStorage.getItem('rr.presets') || '[]').filter(Boolean).length,
  }));
  expect(st.bak).toBe(3);
  expect(st.slots).toBe(3);
  // new favorites append without touching the slots
  await page.locator('#list .row').nth(5).locator('.heart').click();
  await expect(page.locator('#presetStrip .pkey.empty')).toHaveCount(5);
});

test('B2 wide layout (≥900px): LCD on top, left column, browse right (D11)', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => document.body.classList.add('tauri'));
  /* Playwright's boundingBox() has only x/y/width/height — add right/bottom */
  const bb = async sel => {
    const b = await page.locator(sel).boundingBox();
    return b && { ...b, right: b.x + b.width, bottom: b.y + b.height };
  };
  // 800–899 keeps the Phase 1 row layout: deck above the screen
  await page.setViewportSize({ width: 850, height: 720 });
  await page.evaluate(() => document.fonts.ready);
  const rowDeck = await bb('#faceplate');
  const rowScreen = await bb('.screen');
  expect(rowDeck.bottom).toBeLessThanOrEqual(rowScreen.y + 1);
  await expect(page.locator('#tapeLog')).toBeHidden();

  // ≥900: B2 — LCD full width, deck+tape LEFT of the screen, tape log visible
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => document.fonts.ready);
  const [mast, lcd, deck, screen, tape, status] = await Promise.all(
    [bb('.masthead'), bb('#lcd'), bb('#faceplate'), bb('.screen'), bb('#tapeLog'), bb('.statusbar')]);
  expect(lcd.width).toBeGreaterThanOrEqual(1240);                 // full-width LCD
  expect(deck.right).toBeLessThanOrEqual(screen.x + 1);           // left column…
  expect(tape.right).toBeLessThanOrEqual(screen.x + 1);
  expect(screen.x).toBeGreaterThanOrEqual(360);                   // …beside the browse pane
  expect(mast.width).toBeGreaterThanOrEqual(1240);
  expect(status.y + status.height).toBeLessThanOrEqual(721);
  await expect(page.locator('#tapeLog')).toBeVisible();
  // presets 4×2 grid: first five keys wrap into two rows
  const keys = await page.locator('#presetStrip .pkey').all();
  const boxes = [];
  for (const k of keys) boxes.push(await k.boundingBox());
  expect(boxes[4].y).toBeGreaterThan(boxes[0].y);                 // 5th key on the next row
  expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0);                  // 2nd key on the first row
  // the list gains the promised rows (B2 target ≈ 8.2 rows at 1280×720)
  const list = await page.locator('#list').boundingBox();
  expect(list.height).toBeGreaterThanOrEqual(340);
  // tape log fills with songs and copies on click
  await page.evaluate(async () => {
    const s = await import('/js/state.js');
    s.addSong('TAPE TEST SONG', { name: 'ST' });
    const r = await import('/js/render.js');
    r.renderLog();
  });
  await expect(page.locator('#tapeList .tape-row').first()).toContainText('TAPE TEST SONG');
});

test('compact filters fold behind the FILTER toggle; chips clear them (D2)', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 430, height: 660 });
  // drawer hidden until the toggle opens it
  await expect(page.locator('#selCountry')).toBeHidden();
  await page.locator('#btnFilters').click();
  await expect(page.locator('#selCountry')).toBeVisible();
  // setting a filter shows a chip; the chip clears it again
  const reqP = page.waitForRequest(r => r.url().includes('countrycode=TS'));
  await page.locator('#selCountry').selectOption('TS');
  await reqP;
  await expect(page.locator('#filterChips .chip')).toHaveCount(1);
  await expect(page.locator('#filterChips .chip')).toContainText('TESTLAND');
  const reqC = page.waitForRequest(r => !r.url().includes('countrycode='));
  await page.locator('#filterChips .chip').click();
  await reqC;
  await expect(page.locator('#filterChips .chip')).toHaveCount(0);
});

test('LOG tab: heard titles land on the tape; click copies (Phase 3)', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await boot(page);
  // seed the tape the way audio.js applyTitle does (no proxy in smoke specs)
  await page.evaluate(async () => {
    const s = await import('/js/state.js');
    s.addSong('FIRST SONG', { name: 'TEST STATION 00' });
    s.addSong('SECOND SONG', { name: 'TEST STATION 01' });
  });
  await page.locator('.tab[data-tab="log"]').click();
  await expect(page.locator('#logList .row')).toHaveCount(2);
  await expect(page.locator('#logList .row').first()).toContainText('♪ SECOND SONG');   // newest first
  await expect(page.locator('#logList .row').first()).toContainText(/TEST STATION 01 · \d\d:\d\d/);
  // clicking a row copies the bare title
  await page.locator('#logList .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('COPIED ✓');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('SECOND SONG');
  // the tape caps at 50
  const n = await page.evaluate(async () => {
    const s = await import('/js/state.js');
    for (let i = 0; i < 60; i++) s.addSong('FILLER ' + i, { name: 'X' });
    return JSON.parse(localStorage.getItem('rr.songs')).length;
  });
  expect(n).toBe(50);
});

test('media prev/next keys step the preset slots (Phase 3)', async ({ page }) => {
  // record the handlers the app registers with the OS media layer
  await page.addInitScript(() => {
    window.__mediaHandlers = {};
    const ms = navigator.mediaSession;
    if (ms && ms.setActionHandler) {
      const orig = ms.setActionHandler.bind(ms);
      ms.setActionHandler = (key, fn) => {
        window.__mediaHandlers[key] = fn;
        return orig(key, fn);
      };
    }
  });
  await boot(page);
  const mediaKeys = await page.evaluate(() => Object.keys(window.__mediaHandlers));
  expect(mediaKeys).toEqual(expect.arrayContaining(['play', 'pause', 'stop', 'previoustrack', 'nexttrack']));
  // store two stations, then let the media keys walk the slots
  await page.locator('#list .row').nth(0).click();
  await page.keyboard.press('Shift+1');
  await page.locator('#btnStop').click();
  await page.locator('#list .row').nth(1).click();
  await page.keyboard.press('Shift+2');
  await page.locator('#btnStop').click();
  await page.evaluate(() => window.__mediaHandlers.nexttrack());
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 00');
  await page.evaluate(() => window.__mediaHandlers.previoustrack());
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 01');
});
