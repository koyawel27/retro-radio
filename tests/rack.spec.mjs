/* RACK — the modular player skin (skin-evolution T4.1, CONCEPTS §2).
   Drives app/js/skins/rack/ through its data-rr role markers
   (SKIN-CONTRACT §7). The skin is registered from the spec (the registry
   entry is the orchestrator's), the API is mocked with the content fixtures
   (tests/fixtures/content) and <audio> is stubbed so play() reaches
   'playing' at once (same stub as tests/deck.spec.mjs / platter.spec.mjs).
   Plain browser: the window does not resize itself, so the height tests set
   the viewport (what the resizable window does under Tauri); the shade mini
   is simulated like platter.spec: snapshot publish({mini}) + body.mini,
   viewport 440×28.
   RACK_SHOTS=<dir> also writes the review screenshots (off by default). */
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SETS, STATIONS, PLAIN, SONGS, browseRows, seedStorage, mockApi } from './fixtures/content/index.mjs';

const PAGE = 'http://127.0.0.1:8931';
const W = 440;
const H = 596;

const AUDIO_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; window.__srcSets = (window.__srcSets || 0) + 1; },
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

const REGISTER = async () => {
  (await import('/js/skins/registry.js')).registerSkin({
    id: 'rack', label: 'RACK', load: () => import('/js/skins/rack/skin.js'),
  });
};

/* the normal set plus 60 browse rows so the list overflows and MORE pages */
const RACK_SET = { api: [...SETS.normal.api, ...browseRows(60)], storage: SETS.normal.storage };

async function boot(page, { set = RACK_SET, storage, viewport = { width: W, height: H } } = {}) {
  await page.setViewportSize(viewport);
  await page.addInitScript(AUDIO_STUB);
  await seedStorage(page, { 'rr.sfx': false, 'rr.autoplay': false, ...set.storage, ...(storage || {}) });
  const seen = await mockApi(page, set);
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  await page.evaluate(REGISTER);
  const active = await page.evaluate(() => window.__rrSkins.request('rack'));
  expect(active).toBe('rack');
  await page.evaluate(() => document.fonts.ready);
  return seen;
}

const R = (page, role) => page.locator(`#skinRoot [data-rr="${role}"]`);
const P = (page, i) => page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
const T = (page, t) => page.locator(`#skinRoot [data-rr="tab"][data-tab="${t}"]`);
const snap = page => page.evaluate(async () => {
  const s = (await import('/js/engine/snapshot.js')).getState();
  return JSON.parse(JSON.stringify(s));
});
const waitSnap = (page, fn, arg) => expect.poll(async () => !!fn(await snap(page), arg), { timeout: 5000 }).toBe(true);
const publish = (page, partial) => page.evaluate(async p => (await import('/js/engine/snapshot.js')).publish(p), partial);
const blur = page => page.evaluate(() => document.activeElement && document.activeElement.blur());

async function goMini(page, on) {
  await page.setViewportSize(on ? { width: W, height: 28 } : { width: W, height: H });
  await page.evaluate(async v => {
    document.body.classList.toggle('mini', v);
    (await import('/js/engine/snapshot.js')).publish({ mini: v });
  }, on);
  await page.waitForFunction(v => document.querySelector('#skinRoot .rk-host').classList.contains('rk-is-mini') === v, on);
}

/* rows of the station list fully inside the list's visible box */
const visibleRows = page => page.evaluate(() => {
  const list = document.querySelector('#skinRoot [data-rr="list"]');
  const b = list.getBoundingClientRect();
  return [...list.querySelectorAll('.rk-r')].filter(r => {
    const x = r.getBoundingClientRect();
    return x.height > 0 && x.top >= b.top - 0.5 && x.bottom <= b.bottom + 0.5;
  }).length;
});

/* every visible control's box: inside the viewport and not overlapping another */
const layoutProblems = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const els = [...root.querySelectorAll('button, input, select, [role="slider"], [data-rr]')]
    .filter(vis).filter(e => !e.closest('[data-rr="list"]') || e.matches('[data-rr="list"]'));
  const out = [];
  const box = e => e.getBoundingClientRect();
  for (const e of els) {
    const r = box(e);
    if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push('outside: ' + (e.dataset.rr || e.className));
  }
  const ctl = els.filter(e => e.matches('button, input, select, [role="slider"]'));
  for (let i = 0; i < ctl.length; i++) {
    for (let j = i + 1; j < ctl.length; j++) {
      const a = box(ctl[i]);
      const b = box(ctl[j]);
      if (ctl[i].contains(ctl[j]) || ctl[j].contains(ctl[i])) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) out.push(`overlap: ${ctl[i].dataset.rr || ctl[i].className} × ${ctl[j].dataset.rr || ctl[j].className}`);
    }
  }
  // the two modules never overlap and the main module keeps its height
  const main = root.querySelector('.rk-main');
  const st = root.querySelector('.rk-stations');
  if (main && st && vis(st)) {
    if (box(main).bottom > box(st).top + 0.5) out.push('modules overlap');
    if (Math.round(box(main).height) !== 194) out.push('main module height ' + box(main).height);
    if (box(st).bottom > innerHeight + 0.5) out.push('stations module leaves the window');
  }
  return out;
});

/* WCAG contrast, MEASURED: text colour from computed style; the background
   from a screenshot of #skinRoot with every glyph made transparent; the 10th
   percentile of ~60 samples per text element (same method as the kit's
   contrastAudit). Returns { worst, findings }. */
async function measureContrast(page) {
  await page.mouse.move(0, 0);
  const clip = await page.evaluate(() => {
    const root = document.getElementById('skinRoot');
    const rb = root.getBoundingClientRect();
    const B = { l: Math.max(0, rb.left), t: Math.max(0, rb.top), r: Math.min(innerWidth, rb.right), b: Math.min(innerHeight, rb.bottom) };
    const inter = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
    const visible = el => {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return false;
      for (let e = el; e && e !== root; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false;
      return true;
    };
    const clipOf = el => {
      let c = { ...B };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const r = e.getBoundingClientRect();
        c = inter(c, { l: r.left, r: r.right, t: r.top, b: r.bottom });
      }
      return c;
    };
    const rgba = s => {
      const m = String(s).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/);
      return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null;
    };
    const items = [];
    const seen = new Set();
    const wk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = wk.nextNode(); n; n = wk.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (!visible(el) || el.closest('option, select') || el.closest(':disabled')) continue;
      const cs = getComputedStyle(el);
      const fg = rgba(cs.webkitTextFillColor || cs.color);
      if (!fg) continue;
      let op = 1;
      for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
      fg[3] *= op;
      const c = clipOf(el);
      const rects = [];
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.nodeValue.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        for (const r of range.getClientRects()) {
          const x = inter({ l: r.left + 1, t: r.top + 1, r: r.right - 1, b: r.bottom - 1 }, c);
          if (x.r - x.l >= 1 && x.b - x.t >= 1) rects.push(x);
        }
      }
      if (!rects.length) continue;
      const fs = parseFloat(cs.fontSize);
      const fw = parseInt(cs.fontWeight, 10) || 400;
      const rr = el.closest('[data-rr]');
      items.push({ fg, rects, large: fs >= 24 || (fs >= 18.66 && fw >= 700), text: el.textContent.trim().slice(0, 30), where: (rr ? rr.dataset.rr + ' ' : '') + el.className });
    }
    window.__rkCt = items;
    const st = document.createElement('style');
    st.id = '__rkCtHide';
    st.textContent = '#skinRoot, #skinRoot *, #skinRoot *::before, #skinRoot *::after { -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }';
    document.head.append(st);
    window.__rkPaused = document.getAnimations().filter(a => a.playState === 'running');
    window.__rkPaused.forEach(a => a.pause());
    return { x: B.l, y: B.t, width: B.r - B.l, height: B.b - B.t };
  });
  let png;
  try {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    png = await page.screenshot({ clip, scale: 'css', caret: 'hide' });
  } finally {
    await page.evaluate(() => {
      document.getElementById('__rkCtHide')?.remove();
      (window.__rkPaused || []).forEach(a => { try { a.play(); } catch { /* done */ } });
    });
  }
  return page.evaluate(async ({ b64, clip }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const g = cv.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const Wd = bmp.width, Ht = bmp.height;
    const data = g.getImageData(0, 0, Wd, Ht).data;
    const sx = Wd / clip.width, sy = Ht / clip.height;
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    let worst = { ratio: Infinity };
    const findings = [];
    for (const it of window.__rkCt) {
      const total = it.rects.reduce((s, r) => s + (r.r - r.l) * (r.b - r.t), 0);
      const samples = [];
      for (const r of it.rects) {
        const w = r.r - r.l, h = r.b - r.t;
        const n = Math.max(1, Math.round(60 * (w * h) / total));
        const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / h))));
        const rows = Math.max(1, Math.floor(n / cols));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const x = Math.floor((r.l + (i + 0.5) * w / cols - clip.x) * sx);
          const y = Math.floor((r.t + (j + 0.5) * h / rows - clip.y) * sy);
          if (x < 0 || y < 0 || x >= Wd || y >= Ht) continue;
          const k = (y * Wd + x) * 4;
          const bg = [data[k], data[k + 1], data[k + 2]];
          const a = it.fg[3];
          const fg = [0, 1, 2].map(c => it.fg[c] * a + bg[c] * (1 - a));
          const L1 = lum(fg), L2 = lum(bg);
          samples.push((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
        }
      }
      if (!samples.length) continue;
      samples.sort((p, q) => p - q);
      const p10 = samples[Math.floor(0.1 * (samples.length - 1))];
      const need = it.large ? 3 : 4.5;
      if (p10 / need < (worst.ratio / (worst.need || 4.5))) worst = { ratio: +p10.toFixed(2), need, text: it.text, where: it.where };
      if (p10 < need) findings.push(`${p10.toFixed(2)} < ${need} "${it.text}" (${it.where})`);
    }
    window.__rkCt = null;
    return { worst, findings };
  }, { b64: png.toString('base64'), clip });
}

const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'station', 'song', 'status', 'meta', 'drag', 'list', 'search', 'more'];
const DISHONEST = /seek|track|position|elapsed|remaining|rewind|\beq\b|equali[sz]|balance|khz|mhz|stereo|winamp/i;

test.describe('RACK skin', () => {
  test('mounts with every role marker exactly once; no browse role; honest, named controls', async ({ page }) => {
    await boot(page);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toHaveCount(1);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toBeVisible();
    await expect(R(page, 'browse')).toHaveCount(0);
    await expect(R(page, 'preset')).toHaveCount(8);
    for (let i = 0; i < 8; i++) await expect(P(page, i)).toHaveCount(1);
    for (const t of ['browse', 'faves', 'history', 'log']) await expect(T(page, t)).toHaveCount(1);
    for (const f of ['country', 'tag', 'sort', 'bitrate']) await expect(page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`)).toBeVisible();
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(page.locator('#skinRoot .rk-wins').first()).toBeHidden();
    // 440 wide, fills the window height
    const box = await page.locator('#skinRoot .rk-col').boundingBox();
    expect([box.width, box.height]).toEqual([W, H]);
    // the only slider is the horizontal volume
    await expect(R(page, 'volume')).toHaveAttribute('role', 'slider');
    await expect(R(page, 'volume')).toHaveAttribute('aria-label', 'Volume');
    await expect(R(page, 'volume')).toHaveAttribute('aria-orientation', 'horizontal');
    expect(await page.locator('#skinRoot [role="slider"]').count()).toBe(1);
    // honest words: no track time, seeking, EQ, balance, kHz, stereo, Winamp
    const words = await page.evaluate(() => {
      const root = document.getElementById('skinRoot');
      const s = [root.innerText];
      for (const e of root.querySelectorAll('[title], [aria-label], [placeholder]')) s.push(e.title || '', e.getAttribute('aria-label') || '', e.getAttribute('placeholder') || '');
      return s.join('\n');
    });
    expect(words).not.toMatch(DISHONEST);
    expect(words).toContain('ON AIR FOR');
    expect(await R(page, 'preset').first().getAttribute('aria-label')).toMatch(/^Preset 1/);
    // every button has a name and data-sfx
    const bad = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button')]
      .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()) || !b.hasAttribute('data-sfx'))
      .map(b => b.outerHTML));
    expect(bad).toEqual([]);
    expect(await page.locator('.masthead').isVisible()).toBe(false);
    expect(await page.locator('audio').count()).toBe(1);
  });

  test('window buttons under body.tauri: minimise, maximise, close, inside the title bar', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    const wins = page.locator('#skinRoot .rk-main .rk-wins button');
    await expect(wins).toHaveCount(3);
    expect(await wins.evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')))).toEqual(['Minimise window', 'Maximise window', 'Close window']);
    const out = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .rk-main .rk-tb button')]
      .map(b => b.getBoundingClientRect()).filter(r => r.left < 0 || r.right > 440 || r.top < 0 || r.bottom > 24).length);
    expect(out).toBe(0);
    expect(await layoutProblems(page)).toEqual([]);
  });

  test('transport: play/pause toggle, stop, mute, status chip short word, glyph state', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot .rk-full');
    await expect(R(page, 'status')).toHaveText('STANDBY');
    await expect(R(page, 'play')).toHaveAttribute('data-icon', 'play');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(root).toHaveAttribute('data-transport', 'onair');
    await expect(R(page, 'status')).toHaveText('ON AIR');
    await expect(R(page, 'play')).toHaveAttribute('data-icon', 'pause');
    await expect(R(page, 'play')).toHaveAttribute('aria-label', 'Pause');
    await R(page, 'play').click();
    await waitSnap(page, s => s.statusKind === 'pause');
    await expect(R(page, 'status')).toHaveText('PAUSED');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'mute').click();
    await waitSnap(page, s => s.muted);
    await expect(R(page, 'mute')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#skinRoot .rk-volval')).toHaveText('MUTED');
    await R(page, 'mute').click();
    await waitSnap(page, s => !s.muted);
    for (const [t, word] of [['tuning', 'TUNING'], ['nosignal', 'NO SIGNAL']]) {
      await publish(page, { transport: t, statusKind: t === 'tuning' ? 'buf' : 'err', statusText: t === 'nosignal' ? 'NO SIGNAL — RETRY 2/3' : 'TUNING…' });
      await expect(R(page, 'status')).toHaveText(word);
      await expect(root).toHaveAttribute('data-transport', t);
    }
    // the long text is the chip's title, the chip itself stays short
    await expect(R(page, 'status')).toHaveAttribute('title', 'NO SIGNAL — RETRY 2/3');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby' && !s.station);
    await expect(R(page, 'status')).toHaveText('STANDBY');
  });

  test('ON AIR FOR: --:--:-- off air, counts the session on air, never a track time', async ({ page }) => {
    await boot(page);
    const t = page.locator('#skinRoot .rk-time');
    await expect(page.locator('#skinRoot .rk-cap')).toHaveText('ON AIR FOR');
    await expect(t).toHaveText('--:--:--');
    await expect(t).toHaveAttribute('title', 'Time on air this session');
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair' && s.onAirSince);
    await expect(t).toHaveText(/^00:00:0\d$/);
    await expect(t).toHaveText(/^00:00:0[1-9]$/, { timeout: 3500 });
    // an hour on air reads 01:00:xx (session time, not a track position)
    await publish(page, { onAirSince: Date.now() - 3600 * 1000 - 5000 });
    await expect(t).toHaveText(/^01:00:0\d$/, { timeout: 2500 });
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport !== 'onair');
    await expect(t).toHaveText('--:--:--', { timeout: 2500 });
    const txt = await page.locator('#skinRoot .rk-readout').evaluate(e => e.innerText + ' ' + [...e.querySelectorAll('[title]')].map(x => x.title).join(' '));
    expect(txt).not.toMatch(/track|position|elapsed|remain|length|duration/i);
  });

  test('preset rail: click tunes, right-click and long-press store, empty shows --, active highlighted', async ({ page }) => {
    await boot(page);
    const s0 = await snap(page);
    const empty = s0.presets.findIndex(p => !p);
    expect(empty).toBeGreaterThanOrEqual(0);
    await expect(P(page, empty)).toHaveText('--');
    await expect(P(page, 0)).toHaveText('P1');
    await P(page, 2).click();
    await waitSnap(page, s => s.station && s.station.uuid === s0.presets[2].uuid && s.activePreset === 2);
    await expect(P(page, 2)).toHaveClass(/\bon\b/);
    await expect(P(page, 2)).toHaveAttribute('aria-pressed', 'true');
    await expect(P(page, 0)).not.toHaveClass(/\bon\b/);
    // right-click stores the current station
    await P(page, empty).click({ button: 'right' });
    await waitSnap(page, (s, i) => s.presets[i] && s.presets[i].uuid === s0.presets[2].uuid, empty);
    await expect(P(page, empty)).toHaveText('P' + (empty + 1));
    // long-press stores too
    await page.evaluate(async () => (await import('/js/engine/presets.js')).clearPreset(7));
    await waitSnap(page, s => !s.presets[7]);
    const b = await P(page, 7).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(750);
    await page.mouse.up();
    await waitSnap(page, s => s.presets[7] && s.presets[7].uuid === s0.presets[2].uuid);
    // the rail never seeks: clicking a cell tunes a slot, the timer is untouched
    expect((await snap(page)).activePreset).toBe(2);
  });

  test('|< and >| step through the presets', async ({ page }) => {
    await boot(page);
    const prev = page.locator('#skinRoot .rk-keys button[aria-label="Previous preset"]');
    const next = page.locator('#skinRoot .rk-keys button[aria-label="Next preset"]');
    await expect(prev).toHaveAttribute('data-icon', 'prev');
    await expect(next).toHaveAttribute('data-icon', 'next');
    await P(page, 0).click();
    await waitSnap(page, s => s.activePreset === 0);
    await next.click();
    await waitSnap(page, s => s.activePreset > 0);
    const a = (await snap(page)).activePreset;
    await prev.click();
    await waitSnap(page, (s, x) => s.activePreset !== x, a);
    expect((await snap(page)).activePreset).toBe(0);
  });

  test('station list is always visible: rows from the mock, tabs, hearts, ▶ active, keyboard cursor', async ({ page }) => {
    await boot(page);
    const list = R(page, 'list');
    await expect(list).toBeVisible();
    await expect(list.locator('.rk-r').first()).toBeVisible();
    await expect(list).toContainText(PLAIN[3].name);
    await expect(T(page, 'browse')).toHaveAttribute('aria-selected', 'true');
    await expect(R(page, 'more')).toBeVisible();
    // one-line rows: number, name, meta, heart
    const first = list.locator('.rk-r').first();
    await expect(first.locator('.rk-nn')).toHaveText('1.');
    await expect(first.locator('.rk-nm')).toHaveAttribute('dir', 'auto');
    expect(await first.evaluate(e => e.getBoundingClientRect().height)).toBe(20);
    // tabs
    await T(page, 'faves').click();
    await expect(T(page, 'faves')).toHaveAttribute('aria-selected', 'true');
    await expect(T(page, 'faves')).toContainText(String(SETS.normal.storage['rr.favorites'].length));
    await expect(list).toContainText(PLAIN[2].name);
    await T(page, 'history').click();
    await expect(list).toContainText(PLAIN[1].name);
    await T(page, 'log').click();
    await expect(list.locator('.rk-logr').first()).toBeVisible();
    await T(page, 'browse').click();
    // a row click plays it and marks it ▶ (active)
    await list.locator('.rk-r', { hasText: PLAIN[3].name }).first().click();
    await waitSnap(page, (s, n) => s.transport === 'onair' && s.station.name === n, PLAIN[3].name);
    await expect(list.locator('.rk-r.active')).toHaveCount(1);
    expect(await list.locator('.rk-r.active .rk-n').evaluate(e => getComputedStyle(e, '::before').boxShadow)).toMatch(/\dpx \dpx/);   // the pixel ▶ marker
    // heart toggles a favourite without playing
    const h = list.locator('.rk-r', { hasText: PLAIN[4].name }).first().locator('.rk-heart');
    const was = await h.getAttribute('aria-pressed');
    await h.click();
    await expect(h).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true');
    expect((await snap(page)).station.name).toBe(PLAIN[3].name);
    // the clicked list has focus: ↓ moves the cursor, Enter plays it
    await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.dataset.rr)).toBe('list');
    const v0 = (await snap(page)).volume;
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('.rk-r.selected')).toHaveCount(1);
    expect((await snap(page)).volume).toBe(v0);
    const name = await list.locator('.rk-r.selected .rk-nm').textContent();
    await page.keyboard.press('Enter');
    await waitSnap(page, (s, n) => s.station && s.station.name === n, name);
    // focus elsewhere: ↑ is volume again (CONCEPTS §0.4)
    await blur(page);
    await page.keyboard.press('ArrowUp');
    await waitSnap(page, (s, v) => s.volume === Math.min(100, v + 5), v0);
  });

  test('search (debounced, Enter), four filters, FILTER toggle', async ({ page }) => {
    const seen = await boot(page);
    const q = R(page, 'search');
    await q.fill('SYNTH');
    await expect.poll(async () => (await page.evaluate(async () => (await import('/js/state.js')).search.query))).toBe('SYNTH');
    await q.fill('SYNTHWAVE');
    await q.press('Enter');
    await expect(R(page, 'list')).toContainText('SYNTHWAVE ARCADE');
    const sq = () => page.evaluate(async () => { const s = (await import('/js/state.js')).search; return { country: s.country, tag: s.tag, sort: s.sort, bitrate: s.bitrate }; });
    for (const f of ['country', 'tag', 'sort', 'bitrate']) {
      const el = page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`);
      await expect.poll(() => el.locator('option').count()).toBeGreaterThan(1);
      const before = (await sq())[f];
      const value = await el.evaluate((e, b) => [...e.options].map(o => o.value).find(v => v !== b), before);
      await el.selectOption(value);
      await expect.poll(async () => (await sq())[f]).not.toBe(before);
    }
    expect(seen.searches.length).toBeGreaterThan(1);
    // FILTER hides the filter row (the list gets the space) and shows it again
    const fb = page.locator('#skinRoot .rk-fbtn');
    await expect(fb).toHaveAttribute('aria-expanded', 'true');
    const h0 = await R(page, 'list').evaluate(e => e.getBoundingClientRect().height);
    await fb.click();
    await expect(page.locator('#skinRoot [data-rr="filter"]').first()).toBeHidden();
    await expect(fb).toHaveAttribute('aria-expanded', 'false');
    expect(await R(page, 'list').evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThan(h0);
    await fb.click();
    await expect(page.locator('#skinRoot [data-rr="filter"]').first()).toBeVisible();
  });

  test('MORE pages the browse result; the count shows the + suffix', async ({ page }) => {
    const seen = await boot(page);
    await expect(page.locator('#skinRoot .rk-cnt')).toHaveText('30+');
    const n = seen.searches.length;
    await R(page, 'more').click();
    await waitSnap(page, s => s.search.count === 60);
    expect(seen.searches.slice(n).some(u => u.includes('offset=30'))).toBe(true);
    await expect(R(page, 'list').locator('.rk-r')).toHaveCount(60);
  });

  test('window height: the list grows 420 → 596 → 800, nothing overlaps or leaves the window', async ({ page }) => {
    await boot(page);
    const counts = {};
    for (const h of [420, 596, 800]) {
      await page.setViewportSize({ width: W, height: h });
      await page.waitForTimeout(50);
      counts[h] = await visibleRows(page);
      expect(await layoutProblems(page), `layout at 440×${h}`).toEqual([]);
      const col = await page.locator('#skinRoot .rk-col').boundingBox();
      expect(col.height).toBe(h);
    }
    expect(counts[420]).toBeGreaterThanOrEqual(6);
    expect(counts[596]).toBeGreaterThanOrEqual(12);
    expect(counts[800]).toBeGreaterThan(counts[596]);
    expect(counts[596]).toBeGreaterThan(counts[420]);
    // under Tauri too (window buttons in the title bar)
    await page.evaluate(() => document.body.classList.add('tauri'));
    await page.setViewportSize({ width: W, height: 420 });
    expect(await layoutProblems(page)).toEqual([]);
  });

  test('song rule: empty until on air, "No song title received" on air without one, then the title', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'song')).toHaveText('');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'song')).toHaveText('No song title received');
    await expect(R(page, 'station')).toHaveText(SETS.normal.storage['rr.presets'][0].name);
    await publish(page, { song: SONGS.long200 });
    await expect(R(page, 'song')).toHaveText(SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('title', SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('dir', 'auto');
    // a long title scrolls (marquee) and stops under rr-still
    const line = page.locator('#skinRoot .rk-l2');
    await expect(line).toHaveClass(/rk-marq/);
    expect(await line.locator('.rk-tx').evaluate(e => getComputedStyle(e).animationName)).toBe('rk-marq');
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect(await line.locator('.rk-tx').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    // a short station name does not scroll
    await expect(page.locator('#skinRoot .rk-l1')).not.toHaveClass(/rk-marq/);
    await publish(page, { song: null });
    await expect(R(page, 'song')).toHaveText('No song title received');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await expect(R(page, 'song')).toHaveText('');
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' }, song: null });
    await expect(R(page, 'song')).toHaveText('');
  });

  test('chips: bitrate / codec / country, no empty chips; STATION TIME; notices in its place', async ({ page }) => {
    await boot(page, { set: SETS.missingMeta });
    await expect(R(page, 'meta').locator('.rk-chip')).toHaveCount(0);
    await expect(page.locator('#skinRoot .rk-lt')).toHaveText('--:--');
    await P(page, 5).click();   // BARE CARRIER: no metadata at all
    await waitSnap(page, s => s.transport === 'onair');
    const chips = await R(page, 'meta').locator('.rk-chip').allTextContents();
    for (const c of chips) expect(c.trim()).not.toBe('');
    expect(chips.join(' ')).not.toMatch(/undefined|null|NaN|\b0K/);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS.normal);
    await waitSnap(page, (s, n) => s.station && s.station.name === n, STATIONS.normal.name);
    await expect(R(page, 'meta')).toContainText(String(STATIONS.normal.codec).toUpperCase());
    await expect(R(page, 'meta')).toContainText(STATIONS.normal.bitrate + 'K');
    await publish(page, { notice: { text: 'SONG TITLE COPIED', kind: 'info' } });
    await expect(page.locator('#skinRoot .rk-msg')).toHaveText('SONG TITLE COPIED');
    await expect(page.locator('#skinRoot .rk-ltrow')).toBeHidden();
    await expect(R(page, 'status')).toHaveText('ON AIR');
    await publish(page, { notice: null });
    await expect(page.locator('#skinRoot .rk-ltrow')).toBeVisible();
  });

  test('FAV, SCAN, SLEEP (cycle shows minutes, right-click panel), PIN, SERVICE, picker', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'fav')).toBeDisabled();
    await P(page, 3).click();
    await waitSnap(page, s => s.transport === 'onair');
    const fav0 = await R(page, 'fav').getAttribute('aria-pressed');
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', fav0 === 'true' ? 'false' : 'true');
    const before = (await snap(page)).station.uuid;
    await R(page, 'scan').click();
    await waitSnap(page, (s, u) => s.station && s.station.uuid !== u, before);
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.active);
    await expect(R(page, 'sleep')).toContainText(/ZZZ \d+m/);
    await R(page, 'sleep').click({ button: 'right' });
    await expect(page.locator('#sleepPanel')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
    await R(page, 'pin').click();
    await waitSnap(page, s => s.pinned);
    await expect(R(page, 'pin')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'pin').click();
    await R(page, 'service').click();
    await expect(page.locator('#servicePanel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#servicePanel')).toHaveCount(0);
    await R(page, 'picker').click();
    await expect(page.locator('#servicePanel .svc-device-btn[data-skin="rack"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('spectrum: drawn by frame() from the analyser on air, flat otherwise', async ({ page }) => {
    await boot(page);
    const lit = sel => page.evaluate(s => {
      const c = document.querySelector(s);
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return { n, hidden: getComputedStyle(c).visibility === 'hidden' };
    }, sel);
    const fake = () => page.evaluate(async () => {
      const sk = (await import('/js/skins/rack/skin.js')).default;
      if (!sk.__real) sk.__real = sk.frame;
      const real = sk.__real;
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.fill(180); return true; } }); };
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await fake();
    const on = await lit('#skinRoot .rk-spec');
    expect(on.n).toBeGreaterThan(0);
    expect(on.hidden).toBe(false);
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect((await lit('#skinRoot .rk-spec')).hidden).toBe(true);
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport !== 'onair');
    const off = await lit('#skinRoot .rk-spec');
    expect(off.n).toBe(0);
    expect(off.hidden).toBe(true);
    // the shade's spectrum
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await goMini(page, true);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await lit('#skinRoot .rk-sspec')).n).toBeGreaterThan(0);
    // the real (empty) analyser: frame() clears it
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/rack/skin.js')).default;
      sk.frame = sk.__real;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    expect((await lit('#skinRoot .rk-sspec')).n).toBe(0);
  });

  test('shade mini 440×28: roles, play/stop, preset step, wheel volume, restore', async ({ page }) => {
    await boot(page);
    await goMini(page, true);
    await expect(page.locator('#skinRoot .rk-full')).toHaveCount(0);
    const shade = page.locator('#skinRoot .rk-shade');
    const box = await shade.boundingBox();
    expect([box.width, box.height]).toEqual([440, 28]);
    for (const role of ['play', 'stop', 'volume', 'mini', 'station', 'song', 'drag']) await expect(R(page, role), role).toHaveCount(1);
    for (const role of ['play', 'stop', 'volume', 'mini', 'drag']) await expect(R(page, role), role).toBeVisible();
    for (const role of ['preset', 'list', 'search', 'meta', 'tab']) await expect(R(page, role), role).toHaveCount(0);
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(R(page, 'volume')).toHaveAttribute('role', 'slider');
    await expect(R(page, 'mini')).toHaveAttribute('aria-label', 'Restore full player');
    // fonts at or above the floors
    const small = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .rk-shade *')].filter(e => {
      if (![...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) return false;
      const cs = getComputedStyle(e);
      const f = parseFloat(cs.fontSize);
      return /Press Start/.test(cs.fontFamily) ? f < 8 : /VT323/.test(cs.fontFamily) ? f < 15 : f < 10;
    }).map(e => e.className));
    expect(small).toEqual([]);
    // inside 440×28, under Tauri too
    await page.evaluate(() => document.body.classList.add('tauri'));
    await expect(page.locator('#skinRoot .rk-shade .rk-wins button')).toHaveCount(2);
    expect(await layoutProblems(page)).toEqual([]);
    await page.evaluate(() => document.body.classList.remove('tauri'));
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).not.toHaveText('');
    await expect(R(page, 'song')).toHaveText('No song title received');
    await publish(page, { song: SONGS.normal });
    await expect(R(page, 'song')).toHaveText(SONGS.normal);
    // wheel anywhere on the strip = volume
    const v0 = (await snap(page)).volume;
    await page.mouse.move(200, 14);
    await page.mouse.wheel(0, -100);
    await waitSnap(page, (s, v) => s.volume === Math.min(100, v + 5), v0);
    await R(page, 'volume').hover();
    await page.mouse.wheel(0, 100);
    await waitSnap(page, (s, v) => s.volume === v, v0);
    await expect(R(page, 'volume')).toHaveAttribute('aria-valuenow', String(v0));
    // |< >| on the strip, and ←/→ (keyContext().mini)
    const a0 = (await snap(page)).activePreset;
    await page.locator('#skinRoot .rk-shade button[aria-label="Next preset"]').click();
    await waitSnap(page, (s, a) => s.activePreset !== a, a0);
    const a1 = (await snap(page)).activePreset;
    await blur(page);
    await page.keyboard.press('ArrowLeft');
    await waitSnap(page, (s, a) => s.activePreset !== a, a1);
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby' && !s.station);
    await goMini(page, false);
    await expect(page.locator('#skinRoot .rk-shade')).toHaveCount(0);
    await expect(R(page, 'preset')).toHaveCount(8);
    await expect(R(page, 'list').locator('.rk-r').first()).toBeVisible();
  });

  test('volume slider: drag along the track, wheel ±5, keys', async ({ page }) => {
    await boot(page);
    const vol = R(page, 'volume');
    const b = await vol.boundingBox();
    await page.mouse.move(b.x + b.width * 0.25, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2, { steps: 4 });
    await page.mouse.up();
    await waitSnap(page, s => s.volume >= 75 && s.volume <= 85);
    const v = (await snap(page)).volume;
    await expect(vol).toHaveAttribute('aria-valuenow', String(v));
    await vol.focus();
    await page.keyboard.press('ArrowLeft');
    await waitSnap(page, (s, x) => s.volume === x - 1, v);
    await page.keyboard.press('Home');
    await waitSnap(page, s => s.volume === 0);
    await page.keyboard.press('PageUp');
    await waitSnap(page, s => s.volume === 10);
    // wheel anywhere over the main module
    await page.mouse.move(220, 140);
    await page.mouse.wheel(0, -100);
    await waitSnap(page, s => s.volume === 15);
  });

  test('F2 cycles GUNMETAL → AMBER → ICE finishes', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot > .skin-root');
    await expect(root).toHaveAttribute('data-finish', 'gunmetal');
    const led0 = await root.evaluate(e => e.style.getPropertyValue('--rk-led'));
    await blur(page);
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'amber');
    expect(await root.evaluate(e => e.style.getPropertyValue('--rk-led'))).not.toBe(led0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.finish')))).toEqual({ rack: 'amber' });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'ice');
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'gunmetal');
  });

  test('measured contrast >= 4.5:1 (3:1 large) in every finish: standby, on air, list cursor, shade', async ({ page }) => {
    await boot(page);
    const report = [];
    for (let f = 0; f < 3; f++) {
      const id = await page.locator('#skinRoot > .skin-root').getAttribute('data-finish');
      await R(page, 'stop').click();
      await waitSnap(page, s => s.transport === 'standby');
      const a = await measureContrast(page);
      report.push({ id, state: 'standby', ...a });
      await P(page, 0).click();
      await waitSnap(page, s => s.transport === 'onair');
      await publish(page, { song: SONGS.normal });
      await page.evaluate(() => document.querySelector('#skinRoot [data-rr="list"]').focus());
      await page.keyboard.press('ArrowDown');
      await R(page, 'sleep').click();
      const b = await measureContrast(page);
      report.push({ id, state: 'onair', ...b });
      await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
      for (const [t, k] of [['tuning', 'buf'], ['nosignal', 'err']]) {
        await publish(page, { transport: t, statusKind: k });
        const c = await measureContrast(page);
        report.push({ id, state: t, ...c });
      }
      await publish(page, { transport: 'onair', statusKind: 'on' });
      await goMini(page, true);
      const d = await measureContrast(page);
      report.push({ id, state: 'shade', ...d });
      await goMini(page, false);
      await blur(page);
      await page.keyboard.press('F2');
    }
    console.log('RACK contrast worst per finish/state:\n' + report.map(r => `  ${r.id}/${r.state}: ${r.worst.ratio}:1 (needs ${r.worst.need}) "${r.worst.text}" ${r.worst.where}`).join('\n'));
    expect(report.flatMap(r => r.findings.map(x => `${r.id}/${r.state}: ${x}`))).toEqual([]);
  });

  test('long / Unicode names: textContent, dir=auto, <b> literal, marquee on the station line', async ({ page }) => {
    await boot(page, { set: SETS.longNames });
    await P(page, 1).click();   // 120 characters
    await waitSnap(page, s => s.transport === 'onair');
    await expect(page.locator('#skinRoot .rk-l1')).toHaveClass(/rk-marq/);
    await expect(R(page, 'station')).toHaveAttribute('title', /.{100,}/);
    await page.close();
  });

  test('Unicode set: <b>&amp; shown literally in the list', async ({ page }) => {
    await boot(page, { set: SETS.unicode });
    await P(page, 5).click();   // Arabic
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).toHaveText(STATIONS.arabic.name);
    await expect(R(page, 'station')).toHaveAttribute('dir', 'auto');
    await T(page, 'history').click();
    const html = R(page, 'list').locator('.rk-r', { hasText: '<b>' });
    await expect(html).toHaveCount(1);
    expect(await html.locator('b').count()).toBe(0);
    expect(await page.locator('#skinRoot .rk-host').evaluate(e => getComputedStyle(e).direction)).toBe('ltr');
  });

  test('switching CLASSIC → RACK → CLASSIC keeps the same <audio> playing', async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await page.addInitScript(AUDIO_STUB);
    await seedStorage(page, SETS.normal.storage);
    await mockApi(page, SETS.normal);
    await page.goto(PAGE);
    await page.waitForFunction(() => !!window.__rrSkins);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS.normal);
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => { window.__a = document.querySelector('audio'); window.__sets = window.__srcSets; });
    await page.evaluate(REGISTER);
    await page.evaluate(() => window.__rrSkins.request('rack'));
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#skinRoot .rk-time')).toHaveText(/^\d\d:\d\d:\d\d$/);
    await page.evaluate(() => window.__rrSkins.request('classic'));
    const r = await page.evaluate(() => ({
      same: document.querySelector('audio') === window.__a,
      count: document.querySelectorAll('audio').length,
      paused: window.__a.paused,
      noNewStream: window.__srcSets === window.__sets,
      skin: window.__rrSkins.active(),
    }));
    expect(r).toEqual({ same: true, count: 1, paused: false, noNewStream: true, skin: 'classic' });
  });

  test('review screenshots (RACK_SHOTS=<dir>)', async ({ page }) => {
    const dir = process.env.RACK_SHOTS;
    test.skip(!dir, 'set RACK_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal, onAirSince: Date.now() - (42 * 60 + 10) * 1000 });
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/rack/skin.js')).default;
      const real = sk.frame;
      const bins = new Uint8Array(64).map((_, i) => 60 + ((i * 53) % 170));
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.set(bins); return true; } }); };
    });
    await page.evaluate(() => document.querySelector('#skinRoot [data-rr="list"]').focus());
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1100);
    await page.screenshot({ path: join(dir, 'rack-full-onair.png') });
    await page.setViewportSize({ width: W, height: 800 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(dir, 'rack-tall.png') });
    await page.setViewportSize({ width: W, height: 420 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(dir, 'rack-short.png') });
    await page.setViewportSize({ width: W, height: H });
    await goMini(page, true);
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(dir, 'rack-shade.png') });
    await goMini(page, false);
    for (const f of ['amber', 'ice']) {
      await blur(page);
      await page.keyboard.press('F2');
      await page.waitForTimeout(200);
      await page.screenshot({ path: join(dir, `rack-${f}.png`) });
    }
  });
});

/* T4.4 (Phase 4 gate review): marquee survives snapshot paints, long-press
   stores once, keyboard click after a long press that left the key, the full
   ARIA tab pattern, the list scroll survives shade → restore */
const fireOn = (page, slot, type, pointerType = 'touch') => page.evaluate(({ slot, type, pointerType }) => {
  const b = document.querySelector(`#skinRoot [data-rr="preset"][data-slot="${slot}"]`);
  const o = { bubbles: true, cancelable: true, button: type === 'contextmenu' ? 2 : 0, pointerType, pointerId: 7, isPrimary: true };
  b.dispatchEvent(type === 'contextmenu' ? new MouseEvent(type, o) : new PointerEvent(type, o));
}, { slot, type, pointerType });

test.describe('RACK review fixes (T4.4)', () => {
  test('marquee keeps running while the sleep timer republishes the snapshot every second', async ({ page }) => {
    await boot(page, { set: SETS.longNames });
    await P(page, 1).click();   // 120 characters
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep && s.sleep.active);
    const line = page.locator('#skinRoot .rk-l1');
    await expect(line).toHaveClass(/rk-marq/);
    await page.evaluate(async () => {
      window.__pubs = 0;
      (await import('/js/engine/snapshot.js')).subscribe(() => { window.__pubs++; }, new AbortController().signal);
    });
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => window.__pubs)).toBeGreaterThanOrEqual(1);   // paints did happen
    const t = await line.locator('.rk-tx').evaluate(e => { const a = e.getAnimations(); return a.length ? a[0].currentTime : -1; });
    expect(t).toBeGreaterThan(1500);
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
  });

  test('touch long-press then contextmenu stores the preset once; a later right-click still stores', async ({ page }) => {
    await boot(page);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => {
      const real = Storage.prototype.setItem;
      window.__pw = 0;
      Storage.prototype.setItem = function (k, v) { if (k === 'rr.presets') window.__pw++; return real.call(this, k, v); };
    });
    const writes = () => page.evaluate(() => window.__pw);
    await fireOn(page, 5, 'contextmenu');
    const one = await writes();
    expect(one).toBeGreaterThan(0);
    await fireOn(page, 6, 'pointerdown');
    await page.waitForTimeout(650);
    await fireOn(page, 6, 'contextmenu');
    await fireOn(page, 6, 'pointerup');
    expect(await writes()).toBe(2 * one);
    await fireOn(page, 6, 'contextmenu');
    expect(await writes()).toBe(3 * one);
  });

  test('a keyboard click tunes after a long press that ended by leaving the key', async ({ page }) => {
    await boot(page);
    await P(page, 2).click();
    await waitSnap(page, s => s.transport === 'onair' && s.activePreset === 2);
    const want = (await snap(page)).station.uuid;
    await fireOn(page, 3, 'pointerdown', 'mouse');
    await page.waitForTimeout(650);            // stores P3's station into P4
    await fireOn(page, 3, 'pointerleave', 'mouse');   // no click follows
    await waitSnap(page, (s, u) => s.presets[3] && s.presets[3].uuid === u, want);
    await P(page, 0).click();                  // tune something else
    await waitSnap(page, (s, u) => s.station && s.station.uuid !== u, want);
    await P(page, 3).focus();
    await page.keyboard.press('Enter');        // keyboard click (detail 0): tunes P4
    await waitSnap(page, (s, u) => s.station && s.station.uuid === u, want);
  });

  test('tabs: tablist / tab / tabpanel, roving tabindex, ←/→ Home/End (global keys untouched)', async ({ page }) => {
    await boot(page);
    const ids = ['browse', 'faves', 'history', 'log'];
    const state = () => page.evaluate(() => {
      const tabs = [...document.querySelectorAll('#skinRoot [role="tab"]')];
      const panel = document.querySelector('#skinRoot [role="tabpanel"]');
      return {
        listRole: tabs[0].parentElement.getAttribute('role'),
        tabs: tabs.map(t => ({ id: t.dataset.tab, sel: t.getAttribute('aria-selected'), ti: t.getAttribute('tabindex'), ctl: t.getAttribute('aria-controls'), tid: t.id })),
        panelId: panel && panel.id,
        panelBy: panel && panel.getAttribute('aria-labelledby'),
        listInPanel: !!(panel && panel.querySelector('[data-rr="list"]')),
        focus: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.tab : null,
      };
    });
    const expectSel = async (want, focused) => {
      const s = await state();
      expect(s.listRole).toBe('tablist');
      expect(s.listInPanel).toBe(true);
      expect(s.panelId).toBeTruthy();
      for (const t of s.tabs) {
        expect(t.sel, t.id).toBe(t.id === want ? 'true' : 'false');
        expect(t.ti, t.id).toBe(t.id === want ? '0' : '-1');
        expect(t.ctl, t.id).toBe(s.panelId);
      }
      expect(s.panelBy).toBe(s.tabs.find(t => t.id === want).tid);
      if (focused) expect(s.focus).toBe(want);
    };
    await expectSel('browse');
    await page.evaluate(() => { window.__winKeys = 0; addEventListener('keydown', () => { window.__winKeys++; }); });
    const before = await snap(page);
    await T(page, 'browse').focus();
    await page.keyboard.press('ArrowRight');
    await expectSel('faves', true);
    await expect(R(page, 'list').locator('.rk-r')).toHaveCount(SETS.normal.storage['rr.favorites'].length);
    await page.keyboard.press('End');
    await expectSel('log', true);
    await page.keyboard.press('ArrowRight');       // wraps
    await expectSel('browse', true);
    await page.keyboard.press('ArrowLeft');        // wraps back
    await expectSel('log', true);
    await page.keyboard.press('Home');
    await expectSel('browse', true);
    for (const id of ids) await expect(T(page, id)).toHaveCount(1);
    expect(await page.evaluate(() => window.__winKeys)).toBe(0);
    const after = await snap(page);
    expect([after.activePreset, after.volume, after.station && after.station.name])
      .toEqual([before.activePreset, before.volume, before.station && before.station.name]);
    // the selected tab is lit from aria-selected
    const lit = await T(page, 'browse').evaluate(e => getComputedStyle(e).backgroundColor);
    const unlit = await T(page, 'faves').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(lit).not.toBe(unlit);
    await T(page, 'history').click();
    await expectSel('history');
  });

  test('shade → restore keeps the station list scroll position', async ({ page }) => {
    await boot(page);
    const list = R(page, 'list');
    await expect(list.locator('.rk-r').nth(20)).toHaveCount(1);
    await expect.poll(() => list.evaluate(e => e.scrollHeight - e.clientHeight)).toBeGreaterThan(200);
    await list.evaluate(e => { e.scrollTop = 200; });
    const top = await list.evaluate(e => e.scrollTop);
    expect(top).toBeGreaterThan(100);
    await goMini(page, true);
    await goMini(page, false);
    await expect(R(page, 'list')).toBeVisible();
    expect(await R(page, 'list').evaluate(e => e.scrollTop)).toBe(top);
  });
});

/* ---------------------------------------------------------------- */
/* pixel-art rules (the DECK-PX rules, adapted to RACK)              */
/* ---------------------------------------------------------------- */

/* every element inside the skin root (incl. ::before/::after): blur radius of
   box-shadow / text-shadow, filter / backdrop-filter, radial gradients,
   border-radius, and font families of text-bearing elements */
const pixelAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  const blurs = v => {
    if (!v || v === 'none') return [];
    return v.split(/,(?![^(]*\))/).map(s => s.replace(/rgba?\([^)]*\)|#[0-9a-f]+|\binset\b/gi, '').trim().split(/\s+/).map(parseFloat))
      .map(n => n[2] || 0).filter(b => b > 0);
  };
  const fams = new Set();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
      const w = name(el) + (pseudo || '');
      if (blurs(cs.boxShadow).length) out.push(`box-shadow blur on ${w}: ${cs.boxShadow}`);
      if (blurs(cs.textShadow).length) out.push(`text-shadow blur on ${w}: ${cs.textShadow}`);
      if (cs.filter !== 'none') out.push(`filter on ${w}: ${cs.filter}`);
      if (cs.backdropFilter && cs.backdropFilter !== 'none') out.push(`backdrop-filter on ${w}`);
      if (/radial-gradient/.test(cs.backgroundImage)) out.push(`smooth radial gradient on ${w}`);
      if (parseFloat(cs.borderTopLeftRadius) > 0 || parseFloat(cs.borderBottomRightRadius) > 0) out.push(`border-radius on ${w}`);
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) || (pseudo && cs.content && cs.content !== '""');
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (hasText || el.matches('input, select')) fams.add(first);
      if ((hasText || el.matches('input, select')) && !/^(Press Start 2P|VT323)$/.test(first)) out.push(`font "${first}" on ${w}`);
    }
  }
  /* no Unicode glyph icons left in controls: every control glyph is pixel art */
  for (const b of root.querySelectorAll('button')) {
    if (/[|<>[\]♥♡▴▾▶♪□_]/.test(b.textContent)) out.push(`glyph text in ${name(b)}: ${b.textContent}`);
  }
  for (const cv of root.querySelectorAll('canvas')) {
    if (getComputedStyle(cv).imageRendering !== 'pixelated') out.push(`canvas not pixelated: ${name(cv)}`);
  }
  return { out, fams: [...fams].sort() };
});

/* every box of the drawn parts (not text runs) on the 2 px art grid */
const gridAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const odd = v => Math.abs(Math.round(v) - v) > 0.01 || Math.round(v) % 2 !== 0;
  for (const el of root.querySelectorAll('.rk-host *')) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;   // text runs: font metrics
    if (el.closest('.rk-ic') || el.matches('.rk-line, option')) continue;                // text lines / icon cells
    if ([r.left, r.top, r.width, r.height].some(odd)) out.push(`${el.className} @ ${r.left},${r.top} ${r.width}x${r.height}`);
  }
  return out;
});

test.describe('RACK pixel rules', () => {
  test('no blur, no radius, no smooth radial, no glyph icons, only Press Start 2P / VT323 — every finish and state', async ({ page }) => {
    await boot(page);
    const all = [];
    const famsSeen = new Set();
    const run = async where => { const r = await pixelAudit(page); all.push(...r.out.map(x => `${where}: ${x}`)); r.fams.forEach(f => famsSeen.add(f)); };
    await run('standby');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await R(page, 'sleep').click();
    await run('on air');
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
    await R(page, 'play').click();
    await waitSnap(page, s => s.statusKind === 'pause');
    await run('paused');
    for (const f of ['amber', 'ice']) {
      await blur(page);
      await page.keyboard.press('F2');
      await run(f);
    }
    await goMini(page, true);
    await run('shade');
    expect(all).toEqual([]);
    expect([...famsSeen].sort()).toEqual(['Press Start 2P', 'VT323']);
    expect(await page.evaluate(() => ['8px "Press Start 2P"', '20px VT323'].map(f => document.fonts.check(f)))).toEqual([true, true]);
  });

  test('every drawn part sits on the 2 px art grid (420 / 596 / 800 tall, Tauri, shade)', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    for (const hgt of [420, 596, 800]) {
      await page.setViewportSize({ width: W, height: hgt });
      await page.waitForTimeout(50);
      expect(await gridAudit(page), `440×${hgt}`).toEqual([]);
    }
    await page.evaluate(() => document.body.classList.add('tauri'));
    expect(await gridAudit(page), 'tauri').toEqual([]);
    await goMini(page, true);
    expect(await gridAudit(page), 'shade tauri').toEqual([]);
    await page.evaluate(() => document.body.classList.remove('tauri'));
    expect(await gridAudit(page), 'shade').toEqual([]);
  });

  test('readout: 7-segment pixel digits with ghost segments, live colon, LED cell grid always visible', async ({ page }) => {
    await boot(page);
    const digits = () => page.evaluate(() => [...document.querySelectorAll('#skinRoot .rk-time .rk-d')].map(d => ({
      d: d.dataset.d, ghost: getComputedStyle(d, '::before').boxShadow, lit: getComputedStyle(d, '::after').boxShadow,
      gv: getComputedStyle(d, '::before').visibility, tv: getComputedStyle(d).visibility,
    })));
    let ds = await digits();
    expect(ds.map(x => x.d).join('')).toBe('--:--:--');
    for (const x of ds) {
      expect(x.tv).toBe('hidden');      // the character itself is not drawn...
      expect(x.gv).toBe('visible');     // ...its segments are
      expect(x.ghost).toMatch(/px/);    // unlit segments faintly visible
      expect(x.lit).toMatch(/px/);
    }
    expect(ds[0].ghost.split('px,').length).toBeGreaterThan(ds[0].lit.split('px,').length);   // '-' lights fewer cells than the ghost 8
    await expect(page.locator('#skinRoot .rk-time')).toHaveAttribute('aria-label', 'Off air');
    // the spectrum's unlit cell grid shows off air (canvas hidden, grid painted)
    const well = page.locator('#skinRoot .rk-specwell');
    expect(await well.evaluate(e => getComputedStyle(e).backgroundImage)).toMatch(/repeating-linear-gradient/);
    await expect(well).toBeVisible();
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair' && s.onAirSince);
    await expect(page.locator('#skinRoot .rk-time')).toHaveClass(/rk-live/);
    ds = await digits();
    expect(ds.map(x => x.d).join('')).toMatch(/^00:00:0\d$/);
    await expect(page.locator('#skinRoot .rk-time')).toHaveAttribute('aria-label', /^On air for 00:00:0\d$/);
    const colon = page.locator('#skinRoot .rk-d[data-d=":"]').first();
    expect(await colon.evaluate(e => getComputedStyle(e, '::after').animationName)).toBe('rk-colon');
    expect(await colon.evaluate(e => getComputedStyle(e, '::after').animationTimingFunction)).toMatch(/steps/);
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect(await colon.evaluate(e => getComputedStyle(e, '::after').animationName)).toBe('none');
  });

  test('spectrum on whole LED cells: art-pixel canvas shown at 2x, no smoothing, opaque cells only', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/rack/skin.js')).default;
      const real = sk.frame;
      const bins = new Uint8Array(64).map((_, i) => 40 + ((i * 53) % 200));
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.set(bins); return true; } }); };
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const check = sel => page.evaluate(s => {
      const c = document.querySelector(s);
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let lit = 0, partial = 0, offGrid = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const a = d[(y * c.width + x) * 4 + 3];
        if (a && a < 255) partial++;
        if (a === 255) { lit++; if (x % 4 === 3 || (c.height - 1 - y) % 2 === 1) offGrid++; }
      }
      const r = c.getBoundingClientRect();
      return { lit, partial, offGrid, smooth: g.imageSmoothingEnabled, sx: r.width / c.width, sy: r.height / c.height };
    }, sel);
    const full = await check('#skinRoot .rk-spec');
    expect(full).toEqual(expect.objectContaining({ partial: 0, offGrid: 0, smooth: false, sx: 2, sy: 2 }));
    expect(full.lit).toBeGreaterThan(0);
    await goMini(page, true);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shade = await check('#skinRoot .rk-sspec');
    expect(shade).toEqual(expect.objectContaining({ partial: 0, offGrid: 0, smooth: false, sx: 2, sy: 2 }));
    expect(shade.lit).toBeGreaterThan(0);
  });

  test('marquee moves in whole art pixels (steps), only under body:not(.rr-still)', async ({ page }) => {
    await boot(page, { set: SETS.longNames });
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    const line = page.locator('#skinRoot .rk-l1');
    await expect(line).toHaveClass(/rk-marq/);
    const m = await line.evaluate(e => ({
      d: parseFloat(e.style.getPropertyValue('--rk-marq-d')), n: parseFloat(e.style.getPropertyValue('--rk-marq-n')),
      tf: getComputedStyle(e.querySelector('.rk-tx')).animationTimingFunction,
    }));
    expect(Math.abs(m.d) % 2).toBe(0);
    expect(Math.abs(m.d) / m.n).toBe(2);   // 2 CSS px = 1 art px per step
    expect(m.tf).toMatch(/^steps\(\d+/);
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect(await line.locator('.rk-tx').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
  });

  test('title bar: brand reads in full; PIN / SHADE / SERVICE / SKIN are icon-only pixel keys with names', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    const brand = await page.locator('#skinRoot .rk-brand').evaluate(e => ({ text: e.textContent, over: e.scrollWidth - e.clientWidth }));
    expect(brand).toEqual({ text: 'RADIO-TRONRACK', over: 0 });
    for (const role of ['pin', 'mini', 'service', 'picker']) {
      const b = R(page, role);
      expect(await b.textContent()).toBe('');
      await expect(b).toHaveAttribute('aria-label', /\w/);
      await expect(b).toHaveAttribute('title', /\w/);
      expect(await b.locator('.rk-ic').count()).toBe(1);
      expect(await b.evaluate(e => getComputedStyle(e.querySelector('.rk-ic'), '::before').boxShadow)).toMatch(/px/);
    }
    expect(await layoutProblems(page)).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/* pixel review screenshots (RACKPX_SHOTS=<dir>); the "old" image of  */
/* the comparison is the accepted kit baseline (pre-redraw RACK)      */
/* ---------------------------------------------------------------- */
test.describe('RACK pixel review screenshots', () => {
  test.use({ deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US' });

  test('states + compare', async ({ page }) => {
    const dir = process.env.RACKPX_SHOTS;
    test.skip(!dir, 'set RACKPX_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    const shot = async n => {
      await page.mouse.move(1, 1);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: join(dir, n) });
    };
    await shot('rack-full-standby.png');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: 'Mariya Takeuchi - Plastic Love', onAirSince: Date.now() - (42 * 60 + 10) * 1000 });
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/rack/skin.js')).default;
      const real = sk.frame;
      const bins = new Uint8Array(64).map((_, i) => 60 + ((i * 53) % 170));
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.set(bins); return true; } }); };
    });
    await page.waitForTimeout(300);
    await shot('rack-full-onair-gunmetal.png');
    await page.setViewportSize({ width: W, height: 800 });
    await shot('rack-tall-800.png');
    await page.setViewportSize({ width: W, height: H });
    await goMini(page, true);
    await shot('rack-shade.png');
    await goMini(page, false);
    await R(page, 'play').click();
    await waitSnap(page, s => s.statusKind === 'pause');
    await shot('rack-full-paused.png');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await blur(page);
    await page.keyboard.press('F2');
    await page.waitForTimeout(300);
    await shot('rack-full-onair-amber.png');
    await page.keyboard.press('F2');
    await page.waitForTimeout(300);
    await shot('rack-full-onair-ice.png');
    const old = 'tests/skin-kit/baselines.spec.mjs-snapshots/rack-full-onair-win32.png';
    if (!existsSync(old)) return;
    const b64 = n => readFileSync(n).toString('base64');
    await page.setViewportSize({ width: 920, height: 640 });
    await page.setContent(`<!doctype html><body style="margin:0;background:#202124;font:16px monospace;color:#ddd">
      <div style="display:grid;grid-template-columns:440px 440px;gap:20px;padding:10px">
        <div>RACK (old baseline)</div><div>RACK pixel redraw</div>
        <img src="data:image/png;base64,${b64(old)}"><img src="data:image/png;base64,${b64(join(dir, 'rack-full-onair-gunmetal.png'))}">
      </div></body>`);
    await page.screenshot({ path: join(dir, 'compare-full-onair.png'), fullPage: true });
  });
});
