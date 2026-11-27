/* Engine player (skin-evolution T1.2 + T1.7): engine/player.js works with no
   CLASSIC element writes (painter removed), the online retry reads the
   snapshot transport, and engine/analyser.js reports level 0 in a plain
   browser. Same boot/mocking approach as engine-state.spec.mjs (copied:
   spec files have no exports). */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

function station(i) {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `TEST STATION ${String(i).padStart(2, '0')}`,
    country: 'Testland', countrycode: 'TS', tags: 'pop,rock', codec: 'MP3',
    bitrate: 128, favicon: '', homepage: `https://example.example/station${i}`,
    url_resolved: `https://stream.example/${i}.mp3`,
  };
}
const PAGE_A = Array.from({ length: 30 }, (_, i) => station(i));

async function mockAPI(page) {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: PAGE_A });
    return route.fulfill({ json: [] });
  });
}

/* fake transport: no network media requests. window.__dead makes play()
   reject (a dead stream → the retry path). */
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
    if (window.__dead) return Promise.reject(new Error('dead'));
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

const snap = page => page.evaluate(() => import('/js/engine/snapshot.js').then(m => m.getState()));
const pollSnap = (page, pick, opts) => expect.poll(async () => pick(await snap(page)), opts);

/* CLASSIC's transport-painted elements, to prove nothing was written */
const classicDom = page => page.evaluate(() => {
  const t = id => document.getElementById(id);
  return {
    status: t('lcdStatus').textContent, statusClass: t('lcdStatus').className,
    face: t('faceplate').dataset.state, text: t('lcdText').textContent,
    song: t('lcdSong').textContent, meta: t('lcdMeta').textContent,
    label: t('btnPlayLabel').textContent, stop: t('btnStop').disabled,
    mute: t('btnMute').classList.contains('pressed'), vol: t('vol').value,
    pct: t('volPct').textContent, playing: document.body.classList.contains('playing'),
  };
});

test('engine player: commands work with the CLASSIC painter removed', async ({ page }) => {
  await boot(page);
  await page.waitForTimeout(1700);                       // boot VOL transient expires
  const before = await classicDom(page);
  const r = await page.evaluate(async st => {
    const player = await import('/js/engine/player.js');
    const shim = await import('/js/audio.js');
    player.setPainter(null);
    const a = document.querySelector('audio');
    const out = {};
    shim.playStation(st);
    out.play = { paused: a.paused, src: a.__stubSrc };
    shim.setVolume(37);
    out.vol = { volume: a.volume, muted: a.muted };
    shim.toggleMute();
    out.muted = a.muted;
    shim.setVolumeFade(0.5);
    out.faded = a.volume;
    shim.setVolumeFade(1);
    shim.togglePlay();                                   // pause
    out.paused = a.paused;
    return out;
  }, station(3));
  expect(r.play).toEqual({ paused: false, src: 'https://stream.example/3.mp3' });
  expect(r.vol.volume).toBeCloseTo(0.37, 5);
  expect(r.vol.muted).toBe(false);
  expect(r.muted).toBe(true);
  expect(r.faded).toBeCloseTo(0.185, 5);
  expect(r.paused).toBe(true);
  const s = await snap(page);
  expect(s).toMatchObject({ transport: 'standby', statusText: 'PAUSED', volume: 37, muted: true, playing: false });
  expect(s.station.uuid).toBe('uuid-003');
  // nothing CLASSIC-painted moved
  expect(await classicDom(page)).toEqual(before);

  // stop also works painter-less
  await page.evaluate(async () => (await import('/js/audio.js')).stopRadio());
  await pollSnap(page, s => s.statusText).toBe('OFF');
  expect((await snap(page)).station).toBeNull();
  expect(await classicDom(page)).toEqual(before);
});

test('engine player: rr:play and rr:status still reach the engine painter-less', async ({ page }) => {
  await boot(page);
  await page.evaluate(async st => {
    (await import('/js/engine/player.js')).setPainter(null);
    document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));
    document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'SCANNING...', kind: 'buf' } }));
  }, station(5));
  await pollSnap(page, s => s.notice).toEqual({ text: 'SCANNING...', kind: 'buf' });
  expect((await snap(page))).toMatchObject({ transport: 'onair', statusText: 'ON AIR' });
  expect((await snap(page)).station.uuid).toBe('uuid-005');
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })));
  await pollSnap(page, s => s.notice).toBeNull();
});

test('engine player: CLASSIC painter mirrors the engine through the shim', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => {
    const a = await import('/js/audio.js');
    a.setVolume(42);
    a.toggleMute();
  });
  await expect(page.locator('#volPct')).toHaveText('---');
  await expect(page.locator('#btnMute')).toHaveClass(/pressed/);
  await expect(page.locator('#lcdSong')).toHaveText('MUTED · VOL 42');
  await expect(page.locator('#vol')).toHaveValue('42');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('volSlider')).getPropertyValue('--vol').trim())).toBe('42%');
  await expect(page.locator('#lcdSong')).toHaveText('', { timeout: 3000 });   // 1.5 s transient
});

test('engine player: online retry follows the snapshot transport, not the LCD class', async ({ page, context }) => {
  await boot(page);
  await page.evaluate(() => { window.__dead = true; });
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('NO SIGNAL', { timeout: 20000 });
  await pollSnap(page, s => s.transport).toBe('nosignal');
  // the LCD shows a notice with a non-error class: the old code (which read
  // #lcdStatus.st-err) would not retry; the engine still does
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'P1 SET', kind: 'pause' } })));
  await expect(page.locator('#lcdStatus')).not.toHaveClass(/st-err/);
  await page.evaluate(() => { window.__dead = false; });
  await context.setOffline(true);
  await context.setOffline(false);
  await pollSnap(page, s => s.transport).toBe('onair');
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');

  // the reverse: an err-looking LCD with a non-nosignal transport → no retry
  const n = await page.evaluate(async () => {
    const a = await import('/js/audio.js');
    a.togglePlay();                                         // pause → standby
    const el = document.querySelector('audio');
    let tunes = 0;
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    Object.defineProperty(el, 'src', { get() { return real.get.call(this); }, set() { tunes++; }, configurable: true });
    document.getElementById('lcdStatus').className = 'st-err';
    dispatchEvent(new Event('online'));
    await new Promise(r => setTimeout(r, 100));
    return tunes;
  });
  expect(n).toBe(0);
});

test('engine analyser: level() is 0 and bars stay flat in a plain browser', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  await pollSnap(page, s => s.transport).toBe('onair');
  await page.waitForTimeout(300);
  const r = await page.evaluate(async () => {
    const an = await import('/js/engine/analyser.js');
    const arr = new Uint8Array(an.bins() || 4);
    return { level: an.level(), bins: an.bins(), read: an.read(arr), max: Math.max(...arr) };
  });
  expect(r.level).toBe(0);
  expect(r.max).toBe(0);
  // no proxy → no untainted data; the analyser may exist (stubbed element)
  // but never reports signal
  expect(typeof r.read).toBe('boolean');
});

test('engine analyser: a failing AudioContext disables it safely; playback continues', async ({ page }) => {
  await page.addInitScript(() => {
    window.AudioContext = function () { throw new Error('boom'); };
    window.webkitAudioContext = undefined;
  });
  await boot(page);
  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
  const r = await page.evaluate(async () => {
    const an = await import('/js/engine/analyser.js');
    return { active: an.isActive(), level: an.level(), bins: an.bins(), read: an.read(new Uint8Array(8)) };
  });
  expect(r).toEqual({ active: false, level: 0, bins: 0, read: false });
  // flat baseline still drawn on the canvas
  const px = await page.evaluate(() => {
    const c = document.getElementById('viz');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
  expect(px).toBeGreaterThan(0);
});
