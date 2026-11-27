/* RADIO-TRON 3000 — regression tests for reproduced bugs (T0.3 / T0.4).
   Same harness as smoke.spec.mjs: app/ served statically, radio-browser
   mocked, HTMLMediaElement stubbed so the transport runs headlessly. */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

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

async function mockAPI(page) {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: PAGE_A });
    if (path.includes('/countries')) return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
    if (path.includes('/tags')) return route.fulfill({ json: [{ name: 'pop', stationcount: 500 }] });
    return route.fulfill({ json: [] });
  });
}

/* Fake transport (as in smoke.spec.mjs): play()/pause() flip `paused` and
   fire real events; no network media request is ever made. currentTime
   stays 0 unless a test sets window.__ct (mid-stream progress control). */
const AUDIO_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; },
    configurable: true,
  });
  Object.defineProperty(proto, 'currentTime', {
    get() { return window.__ct || 0; },
    set(v) {},
    configurable: true,
  });
  proto.load = function () {};
  window.__plays = 0;
  proto.play = function () {
    window.__plays++;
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
  await mockAPI(page);
  await page.addInitScript(AUDIO_STUB);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
}

/* ---- T0.3 / R1: the 49th favourite ---- */

const SEED_FAVS = Array.from({ length: 48 }, (_, i) => ({
  uuid: `seed-${String(i).padStart(2, '0')}`,
  name: `SEED FAV ${String(i).padStart(2, '0')}`,
  country: 'Seedland',
  countrycode: 'SD',
  tags: 'seed',
  codec: 'MP3',
  bitrate: 128,
  homepage: '',
  favicon: '',
  url_resolved: `https://stream.example/seed${i}.mp3`,
}));

async function seedFullFavorites(page) {
  await page.addInitScript(favs => {
    if (localStorage.getItem('rr.favorites') === null) {
      localStorage.setItem('rr.favorites', JSON.stringify(favs));
      localStorage.setItem('rr.presets', JSON.stringify(Array(8).fill(null)));
    }
  }, SEED_FAVS);
}

const storedFavs = page => page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites') || '[]'));

test('R1: hearting a 49th station at the cap changes nothing and the heart stays off', async ({ page }) => {
  await seedFullFavorites(page);
  await boot(page);
  await expect(page.locator('#presetCount')).toHaveText('48');
  const heart = page.locator('#list .row').first().locator('.heart');
  await heart.click();
  await expect(heart).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#presetCount')).toHaveText('48');
  const favs = await storedFavs(page);
  expect(favs.map(f => f.uuid)).toEqual(SEED_FAVS.map(f => f.uuid));   // existing 48 untouched, in order
});

test('R1: toggleFavorite at the cap reports "not added" (no silent loss)', async ({ page }) => {
  await seedFullFavorites(page);
  await boot(page);
  const r = await page.evaluate(async st => {
    const s = await import('/js/state.js');
    const added = s.toggleFavorite(st);
    return { added, isFav: s.isFav(st), n: s.store.favorites.length };
  }, station(0));
  expect(r.n).toBe(48);
  expect(r.isFav).toBe(false);
  // the return value must agree with what actually happened
  expect(r.added).toBe(false);
  expect((await storedFavs(page)).map(f => f.uuid)).toEqual(SEED_FAVS.map(f => f.uuid));
});

test('R1: at the cap, removing still works and frees a slot for a new favourite', async ({ page }) => {
  await seedFullFavorites(page);
  await boot(page);
  const r = await page.evaluate(async st => {
    const s = await import('/js/state.js');
    const removed = s.toggleFavorite(s.store.favorites[47]);   // un-favourite an existing one
    const afterRemove = s.store.favorites.length;
    const added = s.toggleFavorite(st);
    return { removed, afterRemove, added, isFav: s.isFav(st), n: s.store.favorites.length };
  }, station(0));
  expect(r.removed).toBe(false);
  expect(r.afterRemove).toBe(47);
  expect(r.added).toBe(true);
  expect(r.isFav).toBe(true);
  expect(r.n).toBe(48);
  const favs = await storedFavs(page);
  expect(favs[47].uuid).toBe('uuid-000');                      // appended at the end
});

/* ---- T0.4 / R2: mid-stream stall ---- */

async function onAirWithPausedClock(page) {
  await page.clock.install();
  await boot(page);
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  // freeze time so only clock.runFor() moves the app's timers from here on
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1000);
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
}

test('R2: a mid-stream stall that never recovers leaves TUNING for the retry path', async ({ page }) => {
  await onAirWithPausedClock(page);
  const status = page.locator('#lcdStatus');
  // buffer underrun mid-stream: element is NOT paused, currentTime frozen
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('waiting')));
  await expect(status).toHaveText('TUNING...');
  expect(await page.evaluate(() => document.querySelector('audio').paused)).toBe(false);
  await page.clock.runFor(14000);
  await expect(status).toHaveText('TUNING...');                // inside the 15 s grace
  await page.clock.runFor(6000);                               // well past 15 s since the stall began
  // the stub's play() succeeds, so the retry (1 s backoff) lands back ON AIR;
  // either way the transport must have re-tuned instead of sitting on TUNING...
  await expect(status).not.toHaveText('TUNING...');
  await expect(status).toHaveText(/SIGNAL LOST — RETRY 1\/3|ON AIR|NO SIGNAL/);
  expect(await page.evaluate(() => window.__plays)).toBe(2);   // exactly one re-tune
});

test('R2: stall watchdog shows SIGNAL LOST — RETRY 1/3 at 15 s, then retries', async ({ page }) => {
  await onAirWithPausedClock(page);
  const status = page.locator('#lcdStatus');
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('stalled')));
  await expect(status).toHaveText('TUNING...');
  // a second stall event must not push the deadline out
  await page.clock.runFor(10000);
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('waiting')));
  await page.clock.runFor(5500);                               // 15.5 s after the first stall event
  await expect(status).toHaveText('SIGNAL LOST — RETRY 1/3');
  await page.clock.runFor(1000);                               // RETRY_DELAYS[0]
  await expect(status).toHaveText('ON AIR');
});

test('R2: a stall that recovers (playing) or is paused/stopped never trips the watchdog', async ({ page }) => {
  await onAirWithPausedClock(page);
  const status = page.locator('#lcdStatus');
  const fire = type => page.evaluate(t => document.querySelector('audio').dispatchEvent(new Event(t)), type);
  // recovers: 'playing' disarms
  await fire('waiting');
  await page.clock.runFor(5000);
  await fire('playing');
  await expect(status).toHaveText('ON AIR');
  await page.clock.runFor(20000);
  await expect(status).toHaveText('ON AIR');
  // user pauses during a stall: stays PAUSED
  await fire('waiting');
  await page.locator('#btnPlay').click();
  await expect(status).toHaveText('PAUSED');
  await page.clock.runFor(20000);
  await expect(status).toHaveText('PAUSED');
  // resume, stall again, STOP: stays OFF
  await page.locator('#btnPlay').click();
  await expect(status).toHaveText('ON AIR');
  await fire('waiting');
  await page.locator('#btnStop').click();
  await expect(status).toHaveText('OFF');
  await page.clock.runFor(20000);
  await expect(status).toHaveText('OFF');
  expect(await page.evaluate(() => window.__plays)).toBe(2);   // first tune + the resume, no watchdog re-tune
});

test('R2: a stall watchdog armed before a pause does not fire after resume (review finding)', async ({ page }) => {
  await onAirWithPausedClock(page);
  const status = page.locator('#lcdStatus');
  const fire = type => page.evaluate(t => document.querySelector('audio').dispatchEvent(new Event(t)), type);
  await fire('waiting');                                       // watchdog armed at t=0
  await page.clock.runFor(2000);
  await page.locator('#btnPlay').click();                      // user pause at t=2 s
  await expect(status).toHaveText('PAUSED');
  await page.clock.runFor(10000);                              // t=12 s
  // resume, but the stream is still rebuffering: play() succeeds without 'playing'
  await page.evaluate(() => {
    // like a real element: src stays set, so PLAY resumes instead of re-tuning
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      get() { return this.__stubSrc || ''; },
      set(v) { this.__stubSrc = v; },
      configurable: true,
    });
    HTMLMediaElement.prototype.play = function () {
      window.__plays++;
      Object.defineProperty(this, 'paused', { value: false, configurable: true });
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
  });
  const playsBefore = await page.evaluate(() => window.__plays);
  await page.locator('#btnPlay').click();
  await expect(status).toHaveText('TUNING...');
  await fire('waiting');                                       // fresh stall after resume
  await page.clock.runFor(3500);                               // t=15.5 s: the OLD deadline (t=15 s) has passed
  await expect(status).toHaveText('TUNING...');                // full 15 s grace from the new stall
  expect(await page.evaluate(() => window.__plays)).toBe(playsBefore + 1);  // no watchdog re-tune
  await page.clock.runFor(13000);                              // 16.5 s after the new stall
  // the new watchdog still works: it re-tuned once the fresh 15 s ran out
  expect(await page.evaluate(() => window.__plays)).toBeGreaterThan(playsBefore + 1);
});

test('R2: a network "stalled" while playback keeps progressing is not killed', async ({ page }) => {
  await onAirWithPausedClock(page);
  const status = page.locator('#lcdStatus');
  await page.evaluate(() => { window.__ct = 10; });
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('stalled')));
  await expect(status).toHaveText('TUNING...');
  await page.evaluate(() => { window.__ct = 25; });            // audio kept playing from the buffer
  await page.clock.runFor(20000);
  await expect(status).toHaveText('ON AIR');                   // not SIGNAL LOST, not stuck on TUNING...
  expect(await page.evaluate(() => window.__plays)).toBe(1);   // never re-tuned
});

/* ---- T8.1 follow-up: a live stream that ENDS (server closed it) ----
   The element fires 'pause' (with ended=true, which the engine skips) then
   'ended'. Before the fix nothing handled 'ended': the LCD stayed ON AIR in
   silence and no retry started. A live radio stream ending is a stream death. */
test('a live stream that ends enters the retry path instead of sitting on ON AIR', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  const status = page.locator('#lcdStatus');
  await expect(status).toHaveText('ON AIR');
  const before = await page.evaluate(() => window.__plays);
  await page.evaluate(() => {
    const a = document.querySelector('audio');
    Object.defineProperty(a, 'ended', { value: true, configurable: true });
    Object.defineProperty(a, 'paused', { value: true, configurable: true });
    a.dispatchEvent(new Event('pause'));
    a.dispatchEvent(new Event('ended'));
  });
  await expect(status).toHaveText(/SIGNAL LOST — RETRY 1\/3/);
  await page.evaluate(() => { delete document.querySelector('audio').ended; });
  await expect.poll(() => page.evaluate(() => window.__plays), { timeout: 5000 }).toBeGreaterThan(before);
});
