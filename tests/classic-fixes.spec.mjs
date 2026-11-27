/* T8.1 — CLASSIC bug fixes (one test per bug, all six themes where the bug
   is theme-dependent). Boots through the pinned baseline fixture
   (tests/baseline/helpers.mjs: fixed clock, mocked network, seeded storage,
   capture.css freezing animations) so every measurement is deterministic.
   Never updates any snapshot. Run: npm run test -- classic-fixes */
import { test, expect } from '@playwright/test';
import {
  THEMES, CONTEXT, COMPACT, WIDE, boot, settle, enterMini, goOnAir,
} from './baseline/helpers.mjs';

test.use({ ...CONTEXT, launchOptions: { args: ['--disable-partial-raster'] } });

/* ---------------------------------------------------------------------------
   1. PLAY key: icon and label always agree (▶ with PLAY/RETRY, ‖ with PAUSE)
   --------------------------------------------------------------------------- */

/* controllable transport: play() un-pauses at once (like a real element),
   'playing' only fires while window.__autoPlaying is true; window.__dead
   makes every play() fail (error event + rejection) */
const CONTROLLED_STUB = `
  window.__autoPlaying = true;
  window.__dead = false;
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; },
    configurable: true,
  });
  proto.load = function () {};
  proto.play = function () {
    if (window.__dead) {
      this.dispatchEvent(new Event('error'));
      return Promise.reject(new Error('dead stream'));
    }
    Object.defineProperty(this, 'ended', { value: false, configurable: true });
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('play'));
    if (window.__autoPlaying) this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

async function playKey(page) {
  return page.evaluate(() => {
    const shown = s => {
      const e = document.querySelector('#btnPlay ' + s);
      return getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
    };
    return {
      label: document.getElementById('btnPlayLabel').textContent,
      icon: shown('.k-pause') && !shown('.k-play') ? 'pause' : shown('.k-play') && !shown('.k-pause') ? 'play' : 'both/none',
      status: document.getElementById('lcdStatus').textContent,
      state: document.getElementById('faceplate').dataset.state,
    };
  });
}

/* the one rule: PAUSE ⇔ ‖ ; PLAY / RETRY ⇔ ▶ */
function agree(k) {
  return (k.label === 'PAUSE' && k.icon === 'pause') || ((k.label === 'PLAY' || k.label === 'RETRY') && k.icon === 'play');
}

for (const theme of ['crt', 'boombox']) {
  test(`1 · ${theme}: PLAY key icon matches its label in every transport state`, async ({ page }) => {
    test.setTimeout(60000);
    await boot(page, theme);
    // replace boot()'s default stub on the prototype (nothing has played yet)
    await page.evaluate(CONTROLLED_STUB);
    const seen = [];
    const check = async (what) => {
      const k = await playKey(page);
      seen.push(`${what}: ${k.status} [${k.state}] icon=${k.icon} label=${k.label}`);
      return k;
    };

    // resume-on-launch STANDBY
    await check('standby');
    // TUNING: play() accepted, no 'playing' yet
    await page.evaluate(() => { window.__autoPlaying = false; });
    await page.locator('#btnPlay').click();
    await expect(page.locator('#lcdStatus')).toHaveText('TUNING...');
    await check('tuning');
    // ON AIR
    await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('playing')));
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
    await check('on air');
    // a notice override (SCAN's busy text) must not desync the key
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'SCANNING...', kind: 'buf' } })));
    await check('on air + notice');
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })));
    // buffer stall while on air: status TUNING..., transport still playing
    await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('waiting')));
    await expect(page.locator('#lcdStatus')).toHaveText('TUNING...');
    await check('stalled');
    await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('playing')));
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
    // PAUSED
    await page.evaluate(() => { window.__autoPlaying = true; });
    await page.locator('#btnPlay').click();
    await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
    await check('paused');
    // resume, then the server closes the stream: element paused + ended,
    // the engine keeps ON AIR on the LCD but the transport is stopped
    await page.locator('#btnPlay').click();
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');
    await page.evaluate(() => {
      const a = document.querySelector('audio');
      Object.defineProperty(a, 'ended', { value: true, configurable: true });
      Object.defineProperty(a, 'paused', { value: true, configurable: true });
      a.dispatchEvent(new Event('pause'));
      a.dispatchEvent(new Event('ended'));
    });
    // since the stream-ended engine fix (orchestrator, 2026-11-27) an ended
    // live stream is a stream death: SIGNAL LOST → RETRY, then it reconnects.
    // The icon/label must agree at that moment (the original intent).
    await expect(page.locator('#lcdStatus')).toContainText('SIGNAL LOST');
    await expect(page.locator('#btnPlayLabel')).toHaveText('RETRY');
    await check('stream ended');
    await page.evaluate(() => { delete document.querySelector('audio').ended; });
    await expect(page.locator('#lcdStatus')).toHaveText('ON AIR', { timeout: 5000 });
    // STOP → OFF
    await page.locator('#btnStop').click();
    await expect(page.locator('#lcdStatus')).toHaveText('OFF');
    await check('off');
    // dead stream: SIGNAL LOST — RETRY n/3, then NO SIGNAL with RETRY
    await page.evaluate(() => { window.__dead = true; });
    await page.locator('#list .row').nth(1).click();
    await expect(page.locator('#lcdStatus')).toContainText('SIGNAL LOST');
    await check('signal lost');
    await expect(page.locator('#lcdStatus')).toHaveText('NO SIGNAL', { timeout: 15000 });
    await expect(page.locator('#btnPlayLabel')).toHaveText('RETRY');
    await check('no signal');

    const bad = seen.filter(s => {
      const m = s.match(/icon=(\S+) label=(\S+)/);
      return !agree({ icon: m[1], label: m[2] });
    });
    expect(bad, seen.join('\n')).toEqual([]);
  });
}

/* ---------------------------------------------------------------------------
   2. measured contrast of the CLASSIC readouts, all six themes
   The tests/skin-kit/kit.mjs contrastAudit method, scoped to CLASSIC: text
   colour from computed style (alpha × opacity composited over the sample),
   background from ONE screenshot taken with every glyph transparent (so
   gradients, the dot matrix, scanlines and reels under the text count);
   the 10th-percentile sample must reach 4.5:1.
   --------------------------------------------------------------------------- */

const READOUTS = ['.pkey .p-name', '.pkey .p-tag', '#lcdStatus', '#lcdMeta', '#volPct'];

async function measureContrast(page, selectors) {
  await page.mouse.move(1, 1);
  await settle(page);
  const items = await page.evaluate(sels => {
    const items = [];
    for (const sel of sels) {
      document.querySelectorAll(sel).forEach((el, i) => {
        if (!el.getClientRects().length) return;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        const b = el.getBoundingClientRect();
        const rects = [];
        for (const t of el.childNodes) {
          if (t.nodeType !== 3 || !t.nodeValue.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of range.getClientRects()) {
            // inside the element's own box (ellipsis / line clamp), 1px in
            const c = { l: Math.max(r.left, b.left) + 1, t: Math.max(r.top, b.top) + 1, r: Math.min(r.right, b.right) - 1, b: Math.min(r.bottom, b.bottom) - 1 };
            if (c.r - c.l >= 1 && c.b - c.t >= 1) rects.push(c);
          }
        }
        if (!rects.length) return;
        let op = 1;
        for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
        items.push({ where: `${sel}[${i}] "${el.textContent.trim().slice(0, 24)}"`, fg: cs.webkitTextFillColor || cs.color, op, rects });
      });
    }
    const st = document.createElement('style');
    st.id = '__ctHide';
    st.textContent = '*, *::before, *::after { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }';
    document.head.append(st);
    return items;
  }, selectors);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shot = await page.screenshot({ scale: 'css', caret: 'hide' });
  await page.evaluate(() => document.getElementById('__ctHide').remove());
  return page.evaluate(async ({ b64, items }) => {
    const decode = async b => {
      const bmp = new Image();
      bmp.src = 'data:image/png;base64,' + b;
      await bmp.decode();
      const cv = new OffscreenCanvas(bmp.naturalWidth, bmp.naturalHeight);
      const g = cv.getContext('2d');
      g.drawImage(bmp, 0, 0);
      return { W: bmp.naturalWidth, H: bmp.naturalHeight, d: g.getImageData(0, 0, bmp.naturalWidth, bmp.naturalHeight).data };
    };
    const A = await decode(b64);
    const rgba = c => { const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    return items.map(it => {
      const f = rgba(it.fg);
      f[3] *= it.op;
      const total = it.rects.reduce((s, r) => s + (r.r - r.l) * (r.b - r.t), 0);
      const samples = [];
      for (const r of it.rects) {
        const w = r.r - r.l, h = r.b - r.t;
        const n = Math.max(1, Math.round(80 * (w * h) / total));
        const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / h))));
        const rows = Math.max(1, Math.floor(n / cols));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const x = Math.floor(r.l + (i + 0.5) * w / cols), y = Math.floor(r.t + (j + 0.5) * h / rows);
          if (x < 0 || y < 0 || x >= A.W || y >= A.H) continue;
          const k = (y * A.W + x) * 4;
          const bg = [A.d[k], A.d[k + 1], A.d[k + 2]];
          const fg = [0, 1, 2].map(c => f[c] * f[3] + bg[c] * (1 - f[3]));
          const L1 = lum(fg), L2 = lum(bg);
          samples.push({ ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), bg: hex(bg) });
        }
      }
      samples.sort((p, q) => p.ratio - q.ratio);
      const p10 = samples[Math.floor(0.1 * (samples.length - 1))];
      return { where: it.where, ratio: p10.ratio, fg: hex(f) + (f[3] < 0.999 ? ' @' + f[3].toFixed(2) : ''), bg: p10.bg };
    });
  }, { b64: shot.toString('base64'), items });
}

const lowOnes = (theme, state, res) => res.filter(r => r.ratio < 4.5)
  .map(r => `${theme} ${state}: ${r.where} ${r.ratio.toFixed(2)}:1 (${r.fg} on ${r.bg})`);

test('2 · measured contrast: preset names/tags, LCD status + meta, volume readout ≥ 4.5:1 in all six themes', async ({ page }) => {
  test.setTimeout(120000);
  const low = [];
  const covered = new Set();
  for (const theme of THEMES) {
    await boot(page, theme);
    let res = await measureContrast(page, READOUTS);
    res.forEach(r => covered.add(r.where.split('[')[0]));
    low.push(...lowOnes(theme, 'standby 430', res));
    await goOnAir(page);
    res = await measureContrast(page, READOUTS);
    low.push(...lowOnes(theme, 'on air 430', res));
    await page.locator('#btnPlay').click();
    await expect(page.locator('#lcdStatus')).toHaveText('PAUSED');
    res = await measureContrast(page, READOUTS);
    low.push(...lowOnes(theme, 'paused 430', res));
    await page.setViewportSize(WIDE);
    res = await measureContrast(page, READOUTS);
    low.push(...lowOnes(theme, 'paused 1280', res));
    await page.setViewportSize(COMPACT);
  }
  expect([...covered].sort()).toEqual([...READOUTS].sort());
  expect(low, low.join('\n')).toEqual([]);
});

/* ---------------------------------------------------------------------------
   3. mini BOOMBOX (piano): MUTE label clear of its lamp/icon, seek glyphs
   fully inside their keys — checked in all six themes
   --------------------------------------------------------------------------- */

test('3 · mini 400x250: MUTE label/icon/lamp do not overlap; seek glyphs sit inside their keys', async ({ page }) => {
  test.setTimeout(90000);
  const bad = [];
  for (const theme of THEMES) {
    await boot(page, theme);
    await enterMini(page);
    await settle(page);
    const r = await page.evaluate(() => {
      const box = el => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const vis = el => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
      const mute = document.getElementById('btnMute');
      const parts = ['.klabel', '.kic', '.mlamp'].map(s => mute.querySelector(s)).filter(vis).map(e => ({ n: e.className, ...box(e) }));
      const seek = ['seekPrev', 'seekNext'].map(id => {
        const k = document.getElementById(id);
        const cs = getComputedStyle(k);
        return { id, key: box(k), glyph: box(k.querySelector('.kic')), overflow: cs.overflow };
      });
      return { parts, seek, mute: box(mute) };
    });
    const ov = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;
    for (let i = 0; i < r.parts.length; i++) for (let j = i + 1; j < r.parts.length; j++) {
      if (ov(r.parts[i], r.parts[j])) bad.push(`${theme}: MUTE ${r.parts[i].n} overlaps ${r.parts[j].n} ${JSON.stringify([r.parts[i], r.parts[j]])}`);
    }
    for (const p of r.parts) {
      if (p.l < r.mute.l || p.r > r.mute.r || p.t < r.mute.t || p.b > r.mute.b) bad.push(`${theme}: MUTE ${p.n} leaves its key`);
    }
    for (const s of r.seek) {
      const { key: k, glyph: g } = s;
      // fully inside the key with a 4px margin (clear of bevel/border)
      if (g.l < k.l + 4 || g.r > k.r - 4 || g.t < k.t + 4 || g.b > k.b - 4) bad.push(`${theme}: ${s.id} glyph not inside its key ${JSON.stringify(s)}`);
      // and centred (± 2px)
      const dx = (g.l + g.r) / 2 - (k.l + k.r) / 2, dy = (g.t + g.b) / 2 - (k.t + k.b) / 2;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) bad.push(`${theme}: ${s.id} glyph off-centre by ${dx.toFixed(1)},${dy.toFixed(1)}`);
    }
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

/* ---------------------------------------------------------------------------
   4. compact 430x660: the browse list never shows a half row
   --------------------------------------------------------------------------- */

test('4 · compact 430x660: the browse list viewport ends on a whole row in all six themes', async ({ page }) => {
  test.setTimeout(90000);
  const bad = [];
  for (const theme of THEMES) {
    await boot(page, theme);
    const r = await page.evaluate(() => {
      const list = document.getElementById('list');
      const lb = list.getBoundingClientRect();
      // the visible viewport: client box minus any bottom clip-path inset
      const m = getComputedStyle(list).clipPath.match(/^inset\(([^)]*)\)/);
      const inset = m ? m[1].split(/\s+/).map(parseFloat) : [0, 0, 0, 0];
      const clipB = inset.length === 1 ? inset[0] : inset.length === 2 ? inset[0] : inset[2];
      const top = lb.top + list.clientTop, bottom = top + list.clientHeight - (clipB || 0);
      const rows = [...list.querySelectorAll('.row')].map(e => e.getBoundingClientRect());
      const shown = rows.filter(b => b.bottom > top + 0.5 && b.top < bottom - 0.5);
      const last = shown[shown.length - 1];
      return { top, bottom, rows: shown.length, lastTop: last.top, lastBottom: last.bottom, pitch: rows[1].top - rows[0].top };
    });
    if (r.lastBottom > r.bottom + 0.5) bad.push(`${theme}: last row cut — row ${r.lastTop.toFixed(1)}–${r.lastBottom.toFixed(1)}, viewport ends ${r.bottom.toFixed(1)} (${(r.bottom - r.lastTop).toFixed(1)} of ${r.pitch.toFixed(1)}px shown)`);
    if (r.rows < 3) bad.push(`${theme}: only ${r.rows} rows visible`);
    // the row height itself is unchanged (47.4px pitch at the fixture data)
    if (Math.abs(r.pitch - 47.4) > 0.6) bad.push(`${theme}: row pitch changed to ${r.pitch}`);
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

/* ---------------------------------------------------------------------------
   5. wide 1280x720: two-line preset names fit inside their keys
   --------------------------------------------------------------------------- */

test('5 · wide 1280x720: preset names (two lines) sit inside their keys in all six themes', async ({ page }) => {
  test.setTimeout(90000);
  const bad = [];
  for (const theme of THEMES) {
    await boot(page, theme, { viewport: WIDE });
    const r = await page.evaluate(() => [...document.querySelectorAll('#presetStrip .pkey:not(.empty)')].map(k => {
      const cs = getComputedStyle(k);
      const kb = k.getBoundingClientRect();
      const inner = {
        t: kb.top + parseFloat(cs.borderTopWidth), b: kb.bottom - parseFloat(cs.borderBottomWidth),
        l: kb.left + parseFloat(cs.borderLeftWidth), r: kb.right - parseFloat(cs.borderRightWidth),
      };
      const n = k.querySelector('.p-name');
      const nb = n.getBoundingClientRect();
      // line boxes the name actually lays out (clamped to 2)
      const range = document.createRange();
      range.selectNodeContents(n);
      const tops = [...new Set([...range.getClientRects()].map(x => x.top))].sort((p, q) => p - q);
      const rects = [...range.getClientRects()];
      const shown = tops.slice(0, 2);   // -webkit-line-clamp: 2
      const lastBottom = Math.max(...rects.filter(x => shown.includes(x.top)).map(x => x.bottom));
      return { name: n.textContent, inner, nb: { t: nb.top, b: nb.bottom, l: nb.left, r: nb.right }, lines: tops.length, lastBottom };
    }));
    for (const k of r) {
      // the second line box must not be cut by the name's own clip
      if (k.lastBottom > k.nb.b + 0.5) bad.push(`${theme}: "${k.name}" line 2 ends ${k.lastBottom.toFixed(1)}, name box clips at ${k.nb.b.toFixed(1)}`);
      if (k.nb.b > k.inner.b + 0.5 || k.nb.t < k.inner.t - 0.5) bad.push(`${theme}: "${k.name}" name box ${k.nb.t.toFixed(1)}–${k.nb.b.toFixed(1)} outside key ${k.inner.t.toFixed(1)}–${k.inner.b.toFixed(1)}`);
    }
    if (!r.some(k => k.lines >= 2)) bad.push(`${theme}: no two-line preset name to check`);
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

/* ---------------------------------------------------------------------------
   6. wide footer text composition: no stray separator after a colon
   --------------------------------------------------------------------------- */

async function footText(page) {
  return page.evaluate(() => {
    // rendered text incl. ::before/::after generated content, in order
    const gen = (el, p) => {
      const c = getComputedStyle(el, p).content;
      return c && c !== 'none' && c !== 'normal' ? c.replace(/^"|"$/g, '') : '';
    };
    const walk = el => {
      if (getComputedStyle(el).display === 'none') return '';
      let s = gen(el, '::before');
      for (const n of el.childNodes) s += n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 ? walk(n) : '';
      return s + gen(el, '::after');
    };
    return walk(document.querySelector('.foot-count')).replace(/\s+/g, ' ').trim();
  });
}

test('6 · list footer reads cleanly at compact and wide (no "·" after a colon)', async ({ page }) => {
  await boot(page, 'crt', { viewport: WIDE });
  const wide = await footText(page);
  expect(wide).not.toMatch(/:\s*·/);
  expect(wide).not.toMatch(/·\s*·/);
  expect(wide).toMatch(/^30\+ .*RADIO-BROWSER\.INFO$/);
  await page.setViewportSize(COMPACT);
  const compact = await footText(page);
  expect(compact).not.toMatch(/:\s*·/);
  expect(compact).toMatch(/^30\+ .*RADIO-BROWSER\.INFO$/);
});

/* ---------------------------------------------------------------------------
   7. wide list: table columns line up across rows
   --------------------------------------------------------------------------- */

test('7 · wide 1280x720: country and genre columns start at the same x on every row', async ({ page }) => {
  test.setTimeout(60000);
  const bad = [];
  for (const theme of THEMES) {
    await boot(page, theme, { viewport: WIDE });
    const r = await page.evaluate(() => [...document.querySelectorAll('#list .row')].map(row => ({
      name: row.querySelector('.row-name').textContent,
      country: row.querySelector('.col-country').getBoundingClientRect().left,
      genre: row.querySelector('.col-genre').getBoundingClientRect().left,
      badge: row.querySelector('.badge').getBoundingClientRect().right,
    })));
    for (const col of ['country', 'genre', 'badge']) {
      const xs = r.map(x => x[col]);
      const spread = Math.max(...xs) - Math.min(...xs);
      if (spread > 0.5) bad.push(`${theme}: ${col} column x spread ${spread.toFixed(1)}px (${r.filter(x => Math.abs(x[col] - xs[0]) > 0.5).map(x => x.name).slice(0, 4).join(', ')})`);
    }
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

/* ---------------------------------------------------------------------------
   8. CLASSIC list scrollbar: pixel-styled, not the native control
   --------------------------------------------------------------------------- */

test('8 · the browse list scrollbar is pixel-styled (width, hard edges, no native buttons, theme colours)', async ({ page }) => {
  await boot(page, 'crt');
  const probe = await page.evaluate(() => {
    const rules = [];
    const walk = list => { for (const r of list) { if (r.cssRules && !r.selectorText) walk(r.cssRules); else if (r.selectorText) rules.push(r); } };
    for (const s of document.styleSheets) { try { walk(s.cssRules); } catch { /* cross-origin */ } }
    const listEl = document.getElementById('list');
    const applies = (pseudo) => rules.filter(r => r.selectorText.split(',').some(sel => {
      const s = sel.trim();
      if (!s.endsWith(pseudo)) return false;
      const base = s.slice(0, -pseudo.length);
      return base === '' || base === '*' || listEl.matches(base);
    }));
    const prop = (pseudo, p) => applies(pseudo).map(r => r.style.getPropertyValue(p)).filter(Boolean).pop() || '';
    return {
      width: prop('::-webkit-scrollbar', 'width'),
      thumbBg: prop('::-webkit-scrollbar-thumb', 'background') || prop('::-webkit-scrollbar-thumb', 'background-color'),
      thumbRadius: prop('::-webkit-scrollbar-thumb', 'border-radius'),
      trackBg: prop('::-webkit-scrollbar-track', 'background') || prop('::-webkit-scrollbar-track', 'background-color'),
      buttonDisplay: prop('::-webkit-scrollbar-button', 'display'),
      corner: prop('::-webkit-scrollbar-corner', 'background') || prop('::-webkit-scrollbar-corner', 'background-color'),
      scrollbarColor: getComputedStyle(listEl).scrollbarColor,
      scrollbarWidth: getComputedStyle(listEl).scrollbarWidth,
    };
  });
  expect(probe.width).toMatch(/^\d+px$/);
  expect(probe.thumbBg).toMatch(/var\(--/);
  expect(probe.trackBg).toMatch(/var\(--/);
  expect(probe.thumbRadius).toBe('0px');            // hard pixel edges
  expect(probe.buttonDisplay).toBe('none');         // no native arrow buttons
  expect(probe.corner).toMatch(/var\(--/);
  // standard properties would switch Chromium back to the native scrollbar
  expect(probe.scrollbarColor).toBe('auto');
  expect(probe.scrollbarWidth).toBe('auto');
});
