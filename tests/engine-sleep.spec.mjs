/* Sleep timer engine (skin-evolution T1.3): app/js/engine/sleep.js owns the
   countdown and publishes snapshot `sleep`; CLASSIC paints it. sfx.js gates
   on the engine state, not on the SLEEP button's pressed class.
   Same boot/mocking approach as engine-state.spec.mjs (copied: no exports). */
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

/* count sfx.js blips: every blip creates exactly one oscillator */
const OSC_COUNTER = `
  window.__osc = 0;
  const Real = window.AudioContext || window.webkitAudioContext;
  if (Real) {
    window.AudioContext = class extends Real {
      createOscillator() { window.__osc++; return super.createOscillator(); }
    };
  }
`;

async function boot(page) {
  await mockAPI(page);
  await page.addInitScript(AUDIO_STUB);
  await page.addInitScript(OSC_COUNTER);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
}

/* run a command on the engine module in-page, return the snapshot's sleep */
const run = (page, cmd, arg) => page.evaluate(async ([c, a]) => {
  const eng = await import('/js/engine/sleep.js');
  const snap = await import('/js/engine/snapshot.js');
  if (c) eng[c](a);
  return { snap: snap.getState().sleep, eng: eng.getSleep() };
}, [cmd, arg]);

test('engine sleep: cycle / set / off update the snapshot', async ({ page }) => {
  await boot(page);
  let r = await run(page);
  expect(r.snap).toEqual({ active: false, remaining: 0, minutes: 0 });

  r = await run(page, 'cycle');
  expect(r.snap).toEqual({ active: true, remaining: 900, minutes: 15 });
  expect(r.eng).toEqual(r.snap);
  r = await run(page, 'cycle');
  expect(r.snap).toMatchObject({ active: true, remaining: 1800, minutes: 30 });
  r = await run(page, 'cycle');
  expect(r.snap).toMatchObject({ active: true, remaining: 3600, minutes: 60 });
  r = await run(page, 'cycle');
  expect(r.snap).toEqual({ active: false, remaining: 0, minutes: 0 });

  // custom duration; the next cycle advances to the next step above it
  r = await run(page, 'set', 45);
  expect(r.snap).toEqual({ active: true, remaining: 2700, minutes: 45 });
  r = await run(page, 'cycle');
  expect(r.snap).toMatchObject({ active: true, minutes: 60 });

  // cap, rounding, garbage ignored, <= 0 cancels
  r = await run(page, 'set', 9999);
  expect(r.snap).toMatchObject({ active: true, minutes: 480, remaining: 480 * 60 });
  r = await run(page, 'set', 'garbage');
  expect(r.snap).toMatchObject({ active: true, minutes: 480 });
  r = await run(page, 'set', 2.6);
  expect(r.snap).toMatchObject({ active: true, minutes: 3 });
  r = await run(page, 'off');
  expect(r.snap).toEqual({ active: false, remaining: 0, minutes: 0 });
  r = await run(page, 'set', 5);
  r = await run(page, 'set', 0);
  expect(r.snap).toEqual({ active: false, remaining: 0, minutes: 0 });

  // CLASSIC painted from the engine commands (no button click involved)
  await run(page, 'set', 20);
  await expect(page.locator('#btnSleep')).toHaveClass(/pressed/);
  await expect(page.locator('body')).toHaveClass(/sleep-on/);
  await expect(page.locator('#clock')).toHaveText(/SLEEP (19|20):/, { timeout: 3000 });
  await run(page, 'off');
  await expect(page.locator('#btnSleep')).not.toHaveClass(/pressed/);
  await expect(page.locator('body')).not.toHaveClass(/sleep-on/);
  await expect(page.locator('#clock')).toHaveText(/\d\d:\d\d:\d\d/, { timeout: 3000 });
});

test('engine sleep: countdown ticks into the snapshot; fmtSleep text', async ({ page }) => {
  await boot(page);
  await run(page, 'set', 1);
  await expect.poll(async () => (await run(page)).snap.remaining, { timeout: 5000 }).toBeLessThan(59);
  const f = await page.evaluate(async () => {
    const { fmtSleep } = await import('/js/engine/sleep.js');
    return [fmtSleep(0), fmtSleep(65), fmtSleep(900), fmtSleep(480 * 60)];
  });
  expect(f).toEqual(['SLEEP 00:00', 'SLEEP 01:05', 'SLEEP 15:00', 'SLEEP 480:00']);
  await run(page, 'off');
});

test('sfx gate follows the engine sleep state, not the btnSleep class', async ({ page }) => {
  await boot(page);
  // synthetic targets: a CLASSIC-class button and a [data-sfx] opt-in element
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.id = '__sfxBtn';
    const d = document.createElement('div');
    d.dataset.sfx = '';
    d.id = '__sfxData';
    const n = document.createElement('div');
    n.id = '__sfxNone';
    document.body.append(b, d, n);
  });
  const blips = sel => page.evaluate(s => {
    const before = window.__osc;
    document.querySelector(s).click();
    return window.__osc - before;
  }, sel);

  // timer off: both selectors blip, an unmarked element does not
  expect(await blips('#__sfxBtn')).toBe(1);
  expect(await blips('#__sfxData')).toBe(1);
  expect(await blips('#__sfxNone')).toBe(0);

  // engine on, CLASSIC lamp forcibly cleared: still silent
  await run(page, 'set', 10);
  await page.evaluate(() => document.getElementById('btnSleep').classList.remove('pressed'));
  expect(await blips('#__sfxBtn')).toBe(0);
  expect(await blips('#__sfxData')).toBe(0);

  // engine off, CLASSIC lamp forcibly set: blips again
  await run(page, 'off');
  await page.evaluate(() => document.getElementById('btnSleep').classList.add('pressed'));
  expect(await blips('#__sfxBtn')).toBe(1);
});
