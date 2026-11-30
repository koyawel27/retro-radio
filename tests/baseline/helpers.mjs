/* Pinning helpers for the CLASSIC pixel baselines (T0.1). Everything that
   could vary between two runs of unchanged code is fixed here:
   network (full mock, nothing leaves the machine), stored state, wall clock,
   Math.random, animations, fonts, async settle. See MANIFEST.md. */
import { expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import {
  FIXED_NOW, RANDOM_SEED, LOGO_SVG, STATIONS, COUNTRIES, TAGS, seedFor,
} from './fixture.mjs';

export const PAGE = 'http://127.0.0.1:8931';
const API = /api\.radio-browser\.info\/json\//;
const CAPTURE_CSS = fileURLToPath(new URL('./capture.css', import.meta.url));

export const THEMES = ['crt', 'walnut', 'field', 'sunset', 'boombox', 'amber', 'silver', 'mint', 'neon', 'slate', 'gg'];
export const COMPACT = { width: 430, height: 660 };
export const WIDE = { width: 1280, height: 720 };
export const MINI = { width: 400, height: 250 };

/* context options shared by every baseline test */
export const CONTEXT = {
  viewport: COMPACT,
  deviceScaleFactor: 1,
  colorScheme: 'dark',
  timezoneId: 'UTC',
  locale: 'en-US',
};

/* Launch flag (part of the recorded environment, see MANIFEST.md):
   Chromium's partial raster re-draws only the invalidated rectangle of a
   tile, so the anti-aliased pixels on rounded corners depend on the
   invalidation HISTORY (frame timing), not just on the final DOM — measured
   here as 1–31 pixels differing by 1–3 levels in ~1 of 7 identical loads.
   Full raster makes the output a pure function of the final state. */
export const LAUNCH = { args: ['--disable-partial-raster'] };

export const SHOT ={ maxDiffPixels: 0, threshold: 0, animations: 'disabled', caret: 'hide' };

/* Fake transport (same approach as smoke.spec.mjs): play()/pause() flip
   `paused` and fire real events; src/load are neutered so no media request
   is ever made. Plain-browser path → no proxy → flat visualizer bars. */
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

/* always-dead stream: every play() fires 'error' and rejects; src/load are
   neutered too so no real media error can race the retry chain */
const DEAD_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; },
    configurable: true,
  });
  proto.load = function () {};
  proto.play = function () {
    this.dispatchEvent(new Event('error'));
    return Promise.reject(new Error('dead stream'));
  };
`;

/* seeded Math.random (mulberry32) */
const SEEDED_RANDOM = `
  (() => {
    let a = ${RANDOM_SEED} | 0;
    Math.random = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
`;

/* Full network mock: only the local static server is real. The API answers
   from the fixture, every image is the same fixed logo, anything else is
   refused. */
async function mockNetwork(page) {
  await page.route('**/*', route => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith(PAGE + '/')) return route.continue();
    if (API.test(url)) {
      const path = new URL(url).pathname;
      if (path.includes('/stations/search')) return route.fulfill({ json: STATIONS });
      if (path.includes('/countries')) return route.fulfill({ json: COUNTRIES });
      if (path.includes('/tags')) return route.fulfill({ json: TAGS });
      return route.fulfill({ json: [] });
    }
    if (req.resourceType() === 'image') {
      return route.fulfill({ contentType: 'image/svg+xml', body: LOGO_SVG });
    }
    return route.abort();
  });
}

/** Boot the unmodified app with every input pinned. Resolves once the browse
    list has rendered, the resumed station shows STANDBY and paint settled. */
export async function boot(page, theme, { dead = false, viewport = COMPACT } = {}) {
  await page.setViewportSize(viewport);
  await mockNetwork(page);
  // frozen Date (timers keep running so boot / retry timers still fire)
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.addInitScript(SEEDED_RANDOM);
  await page.addInitScript(dead ? DEAD_STUB : AUDIO_STUB);
  await page.addInitScript(seed => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
  }, seedFor(theme));
  await page.goto(PAGE);
  await page.addStyleTag({ path: CAPTURE_CSS });
  await expect(page.locator('body')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('#list .row')).toHaveCount(STATIONS.length);
  await expect(page.locator('#list .row').first()).toContainText(STATIONS[0].name);
  await expect(page.locator('#selCountry option')).toHaveCount(6);   // ALL + 5 countries
  await expect(page.locator('#netStatus')).toHaveText('NET: ONLINE');
  await expect(page.locator('#lcdStatus')).toHaveText('STANDBY');
  await expect(page.locator('#clock')).toHaveText('09:26:53');
  await settle(page);
}

/** Wait until nothing time-driven is mid-flight, then park the pointer. */
export async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => {
    const lcd = document.getElementById('lcd');
    if (lcd.classList.contains('static') || lcd.classList.contains('warmup')) return false;
    // boot/volume transient ("VOL 62") on LCD line 2 lasts 1.5 s
    if (document.getElementById('lcdSong').classList.contains('trans')) return false;
    for (const img of document.querySelectorAll('.row-logo img')) {
      const r = img.getBoundingClientRect();
      const onScreen = r.width > 0 && r.bottom > 0 && r.top < innerHeight;
      if (onScreen && !(img.complete && img.naturalWidth > 0)) return false;
    }
    return true;
  });
  await page.mouse.move(1, 1);          // masthead corner: no hover style
  // two animation frames so the last DOM write is painted
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export async function shot(page, name) {
  await settle(page);
  await expect.soft(page).toHaveScreenshot(name + '.png', SHOT);
}

/** Mini mode the way quality.spec.mjs / smoke.spec.mjs emulate it (body.mini;
    bridge.js would also relabel the MINI key), then the 400x250 window the
    Rust shell would give it (the resize event re-fits the visualizer). */
export async function enterMini(page) {
  await page.evaluate(() => {
    document.body.classList.add('mini');
    document.querySelector('#btnMini').textContent = 'RESTORE';
  });
  await page.setViewportSize(MINI);
  await expect(page.locator('#seekRow')).toBeVisible();
}

/** PLAY the resumed station through the audio stub and wait for ON AIR. */
export async function goOnAir(page) {
  await page.locator('#btnPlay').click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  await expect(page.locator('body')).toHaveClass(/playing/);
  await expect(page.locator('#btnPlayLabel')).toHaveText('PAUSE');
}

/** Press Escape until an overlay is gone (its key listener attaches on a
    0 ms timer after opening). */
export async function dismiss(page, selector) {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator(selector)).toHaveCount(0, { timeout: 250 });
  }).toPass();
}
