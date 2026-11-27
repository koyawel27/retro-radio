/* Skin kit harness (T2.4): boots the app with every input controlled, mounts
   one device skin through the public host API, and finds controls ONLY by
   SKIN-CONTRACT §7 role markers (data-rr). Nothing here knows any skin's
   layout. See README.md. */
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  SETS, STATIONS, PLAIN, browseRows, mini, COUNTRIES, TAGS, LOGO_SVG, FIXED_NOW,
} from '../fixtures/content/index.mjs';
import { HELPERS, FIXTURE } from './skins.mjs';

export const PAGE = 'http://127.0.0.1:8931';
const API = /api\.radio-browser\.info\/json\//;
const LOGOS = /^https:\/\/logos\.example\//;
const FIX_DIR = fileURLToPath(new URL('./fixture-skin/', import.meta.url));
export const CAPTURE_CSS = fileURLToPath(new URL('./capture.css', import.meta.url));

export const WORK_AREA = { big: { w: 1536, h: 824 }, small: { w: 1093, h: 574 } };
/* CLASSIC's own window size: the viewport whenever CLASSIC is the active skin
   (a short device skin's full size would leave CLASSIC's list off-screen) */
export const CLASSIC_VIEW = { w: 430, h: 660 };
export const SCALES = [1, 1.25, 1.5, 2];
export const NO_TITLE = 'No song title received';
export const WORD = { onair: 'ON AIR', tuning: 'TUNING', standby: 'STANDBY', nosignal: 'NO SIGNAL' };

/* roles that are controls (hit-tested, must not overlap) vs readouts */
export const CONTROL_ROLES = ['play', 'stop', 'mute', 'volume', 'preset', 'fav', 'scan', 'sleep', 'mini', 'pin',
  'service', 'picker', 'browse', 'tab', 'search', 'filter', 'more'];
/* always visible in the full layout (the browse group may sit in a drawer) */
export const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'station', 'song', 'status', 'meta', 'drag'];
export const BROWSE_ROLES = ['list', 'search', 'more'];
export const TAB_IDS = ['browse', 'faves', 'history', 'log'];
export const FILTER_IDS = ['country', 'tag', 'sort', 'bitrate'];

/* the data set the kit uses unless a test picks one: the content fixtures'
   "normal" set plus 60 browse rows so MORE has a second page */
export const KIT_SET = {
  api: [...SETS.normal.api, ...browseRows(60)],
  storage: { ...SETS.normal.storage, 'rr.last': mini(STATIONS.normal) },
};
export { SETS, STATIONS, PLAIN };

/* ---- init scripts ---- */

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

/* recorders + a controllable screen work area (the host's fit check reads
   screen.availWidth/availHeight at prepare time) */
const RECORDERS = (w, h) => `
  window.__availW = ${w}; window.__availH = ${h};
  Object.defineProperty(Screen.prototype, 'availWidth', { get: () => window.__availW, configurable: true });
  Object.defineProperty(Screen.prototype, 'availHeight', { get: () => window.__availH, configurable: true });
  window.__notices = [];
  window.__plays = [];
  document.addEventListener('rr:status', e => { if (e.detail && e.detail.text) window.__notices.push(e.detail.text); });
  document.addEventListener('rr:play', e => window.__plays.push(e.detail && (e.detail.uuid || e.detail.stationuuid)));
`;

/* minimal __TAURI__ (tauri-sim / engine-state pattern): body.tauri (window
   buttons shown), the proxy port, the REAL song-title paths ('stream-meta'
   listener + get_last_title poll), a stateful toggle_mini_mode, and window
   profile commands answering with the geometry they were asked for */
const TAURI_STUB = port => `
  window.__invokes = [];
  window.__FAKE_TITLE = null;
  window.__listeners = {};
  window.__mini = false;
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args: args ? JSON.parse(JSON.stringify(args)) : null });
        switch (cmd) {
          case 'get_proxy_port': return Promise.resolve(${port});
          case 'get_last_title': return Promise.resolve(window.__FAKE_TITLE);
          case 'get_mini_mode': return Promise.resolve(window.__mini);
          case 'get_playpause_count': return Promise.resolve(0);
          case 'toggle_mini_mode': window.__mini = !window.__mini; return Promise.resolve(window.__mini);
          case 'set_window_profile': {
            const f = args && args.profile && args.profile.full;
            return Promise.resolve(f ? { w: f.w, h: f.h, x: 0, y: 0, mini: false, maximized: false } : null);
          }
          case 'get_window_geometry':
            return Promise.resolve({ w: innerWidth, h: innerHeight, x: 0, y: 0, mini: window.__mini, maximized: false });
          case 'set_window_height_delta':
            return Promise.resolve({ w: innerWidth, h: innerHeight + ((args && args.delta) || 0), x: 0, y: 0, mini: window.__mini, maximized: false });
          default: return Promise.resolve(null);
        }
      },
    },
    event: {
      listen: (name, fn) => { window.__listeners[name] = fn; return Promise.resolve(() => {}); },
    },
  };
`;

/* seeded Math.random (mulberry32, same as tests/baseline) */
const SEEDED_RANDOM = `
  (() => {
    let a = 0x52543330 | 0;
    Math.random = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
`;

/* ---- network ---- */

/* radio-browser mock that honours name / countrycode / tag / offset / limit,
   so search and filters visibly change the list; logos answer one SVG */
async function mockApi(page, set) {
  const seen = { searches: [] };
  await page.route(API, route => {
    if (set.offline) return route.abort();
    const url = new URL(route.request().url());
    const p = url.searchParams;
    if (url.pathname.includes('/stations/search')) {
      seen.searches.push(url.href);
      let rows = set.api;
      const name = (p.get('name') || '').toLowerCase();
      if (name) rows = rows.filter(r => String(r.name).toLowerCase().includes(name));
      if (p.get('countrycode')) rows = rows.filter(r => r.countrycode === p.get('countrycode'));
      if (p.get('tag')) rows = rows.filter(r => String(r.tags || '').split(',').includes(p.get('tag')));
      const offset = Number(p.get('offset')) || 0;
      const limit = Number(p.get('limit')) || rows.length;
      return route.fulfill({ json: rows.slice(offset, offset + limit) });
    }
    if (url.pathname.includes('/countries')) return route.fulfill({ json: COUNTRIES });
    if (url.pathname.includes('/tags')) return route.fulfill({ json: TAGS });
    return route.fulfill({ json: [] });
  });
  await page.route(LOGOS, route => route.fulfill({ contentType: 'image/svg+xml', body: LOGO_SVG }));
  return seen;
}

async function serveFixtures(page) {
  await page.route(`${PAGE}/__skinkit/**`, async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    try {
      const body = await readFile(FIX_DIR + name, 'utf8');
      return route.fulfill({ status: 200, contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript', body });
    } catch {
      return route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

/** Boot the app for one skin. Options:
    set      content set { api, storage, offline? } (default KIT_SET)
    tauri    stub window.__TAURI__ (default true)
    audio    'stub' (default) or 'real' (continuity: real media through the fake proxy)
    port     proxy port the Tauri stub reports (default 9: never contacted with the stub)
    avail    screen work area {w,h} (default 1536×824)
    frozen   pin clock + Math.random + refuse every other network request (baselines)
    seed     extra localStorage keys (JSON-encoded like state.js save())
    Resolves with { seen } once the host is up and the kit skins are registered. */
export async function boot(page, skin, opts = {}) {
  const set = opts.set || KIT_SET;
  const avail = opts.avail || WORK_AREA.big;
  if (opts.frozen) {
    await page.route('**/*', (route, req) => {
      const u = req.url();
      if (u.startsWith(PAGE + '/') || API.test(u) || LOGOS.test(u)) return route.fallback();
      return route.abort();
    });
    await page.clock.setFixedTime(new Date(FIXED_NOW));
    await page.addInitScript(SEEDED_RANDOM);
  }
  const seen = await mockApi(page, set);
  await serveFixtures(page);
  await page.addInitScript(RECORDERS(avail.w, avail.h));
  if ((opts.audio || 'stub') === 'stub') await page.addInitScript(AUDIO_STUB);
  if (opts.tauri !== false) await page.addInitScript(TAURI_STUB(opts.port || 9));
  const storage = {
    'rr.sfx': false, 'rr.autoplay': false, 'rr.datasaver': false, 'rr.theme': 'crt',
    ...set.storage, ...(opts.seed || {}),
  };
  await page.addInitScript(seed => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
  }, storage);
  // CLASSIC is active after boot; mount() resizes to the device skin's size
  await page.setViewportSize({ width: CLASSIC_VIEW.w, height: CLASSIC_VIEW.h });
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  await register(page, skin);
  // CLASSIC finished its boot search (or fell back to the emergency list)
  await expect.poll(async () => (await snap(page)).search.status, { timeout: 15000 }).not.toBe('loading');
  return { seen };
}

/* registerSkin() the skin under test (unless the registry already has it)
   and the kit's helper skins */
async function register(page, skin) {
  const entries = Object.entries(HELPERS).map(([id, h]) => ({ id, label: id.toUpperCase(), load: h.load, css: '/__skinkit/fixture-skin/skin.css' }));
  entries.push({ id: skin.id, label: skin.label, load: skin.load, css: skin.css || null, ifAbsent: true });
  await page.evaluate(async list => {
    const reg = await import('/js/skins/registry.js');
    for (const e of list) {
      if (e.ifAbsent && reg.SKINS.some(s => s.id === e.id)) continue;
      const entry = { id: e.id, label: e.label, load: () => import(e.load) };
      if (e.css) entry.css = e.css;
      reg.registerSkin(entry);
    }
  }, entries);
}

/* ---- host ---- */

export const request = (page, id) => page.evaluate(id => window.__rrSkins.request(id), id);
export const active = page => page.evaluate(() => window.__rrSkins.active());
export const notices = page => page.evaluate(() => window.__notices.slice());

/** the viewport the window would have with skin `id` active (Rust sizes the
    window per profile; the kit mirrors it): CLASSIC → CLASSIC_VIEW, the skin
    under test → its full size, a kit helper skin → the fixture's full size */
export function viewFor(skin, id) {
  if (id === 'classic') return CLASSIC_VIEW;
  const g = id === skin.id ? skin.geometry : FIXTURE.geometry;
  return { w: g.full.w, h: g.full.h };
}

/** resize to the target skin's window, then request it (resolves with the
    id the host ended on); a refused request leaves the viewport resized back */
export async function switchTo(page, skin, id) {
  const v = viewFor(skin, id);
  await page.setViewportSize({ width: v.w, height: v.h });
  const got = await request(page, id);
  if (got !== id) {
    const back = viewFor(skin, got);
    await page.setViewportSize({ width: back.w, height: back.h });
  }
  return got;
}

/** request the skin at its full window size; waits until it painted */
export async function mount(page, skin) {
  await page.setViewportSize({ width: skin.geometry.full.w, height: skin.geometry.full.h });
  expect(await request(page, skin.id), `${skin.id} mounted`).toBe(skin.id);
  await expect(page.locator('body')).toHaveAttribute('data-skin', skin.id);
  await page.evaluate(() => document.fonts.ready);
}

/** the skin module object the host is using (same module instance) */
export async function wrapFrame(page, skin, mode = 'count') {
  return page.evaluate(async ({ id, mode }) => {
    const entry = window.__rrSkins.registry.find(e => e.id === id);
    const m = await entry.load();
    const s = m && 'default' in m ? m.default : m;
    window.__frames = 0;
    if (typeof s.frame !== 'function') return false;
    if (!s.__kitOrigFrame) s.__kitOrigFrame = s.frame;
    const orig = s.__kitOrigFrame;
    s.frame = mode === 'noop'
      ? function () { window.__frames++; }
      : function (...a) { window.__frames++; return orig.apply(this, a); };
    return true;
  }, { id: skin.id, mode });
}

export async function skinModule(page, skin) {
  return page.evaluate(async id => {
    const entry = window.__rrSkins.registry.find(e => e.id === id);
    const m = await entry.load();
    const s = m && 'default' in m ? m.default : m;
    return {
      label: s.label, contract: s.contract, geometry: s.geometry,
      finishes: (s.finishes || []).map(f => f.id), hasFrame: typeof s.frame === 'function',
    };
  }, skin.id);
}

/* ---- engine ---- */

export const snap = page => page.evaluate(() => import('/js/engine/snapshot.js').then(m => m.getState()));
export const pollSnap = (page, pick, opts) => expect.poll(async () => pick(await snap(page)), opts);

/** tune a station through the engine (rr:play, invariant 3) and wait ON AIR */
export async function onAir(page, st) {
  await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), st);
  await pollSnap(page, s => s.transport).toBe('onair');
}

/** a song title through the real instant path (proxy.js 'stream-meta' listener) */
export async function setSong(page, title) {
  await page.evaluate(t => {
    window.__FAKE_TITLE = t;
    window.__listeners['stream-meta']({ payload: t });
  }, title);
  await pollSnap(page, s => s.song).toBe(title);
}

/* ---- roles ---- */

export const role = (page, r, extra = '') => page.locator(`#skinRoot [data-rr="${r}"]${extra}`);
export const visibleRole = (page, r, extra = '') => role(page, r, extra).locator('visible=true');

export async function hasRole(page, r) {
  return (await role(page, r).count()) > 0;
}

/** drop focus so global keys reach engine/keys.js (a focused BUTTON keeps Space) */
export const blur = page => page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });

/** close the shared panels (their key listeners attach on a 0 ms timer) */
export async function closePanels(page) {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('#servicePanel, #sleepPanel, #stationMenu, #addPanel')).toHaveCount(0, { timeout: 250 });
  }).toPass({ timeout: 5000 });
}

/** open the browse group: the browse role (drawer) if the skin has one;
    the window grows by drawer.h (Rust would do it; the kit sets the viewport) */
export async function openBrowse(page, skin) {
  if (await hasRole(page, 'browse')) {
    const open = await visibleRole(page, 'list').count();
    if (!open) await visibleRole(page, 'browse').first().click();
    await page.setViewportSize({ width: skin.geometry.full.w, height: skin.geometry.full.h + (skin.geometry.drawer.h || 0) });
  }
  await expect(visibleRole(page, 'list').first()).toBeVisible();
}

export async function closeBrowse(page, skin) {
  if (!(await hasRole(page, 'browse'))) return;
  await page.evaluate(async () => (await import('/js/skinhost.js')).setDrawer(false));
  await page.setViewportSize({ width: skin.geometry.full.w, height: skin.geometry.full.h });
}

/** mini through the skin's own control (Tauri stub path: toggle_mini_mode
    return value → snapshot.mini → host → skin.setMini), window resized */
export async function enterMini(page, skin) {
  await visibleRole(page, 'mini').first().click();
  await pollSnap(page, s => s.mini).toBe(true);
  await page.setViewportSize({ width: skin.geometry.mini.w, height: skin.geometry.mini.h });
}

export async function leaveMini(page, skin) {
  await visibleRole(page, 'mini').first().click();
  await pollSnap(page, s => s.mini).toBe(false);
  await page.setViewportSize({ width: skin.geometry.full.w, height: skin.geometry.full.h });
}

/* ---- the text / layout audit (PLAN §5.2) ----
   Runs inside the page over #skinRoot and returns a list of findings
   (strings); [] = clean. Heuristics and their limits: README.md. */
export async function audit(page, skin, where) {
  const found = await page.evaluate(async ({ truncatable, controlRoles, noTitle }) => {
    const { getState } = await import('/js/engine/snapshot.js');
    const st = getState();
    const out = [];
    const root = document.getElementById('skinRoot');
    const rb = root.getBoundingClientRect();
    const B = { l: Math.max(0, rb.left), t: Math.max(0, rb.top), r: Math.min(innerWidth, rb.right), b: Math.min(innerHeight, rb.bottom) };
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
    const short = s => { const n = norm(s); return n.length > 40 ? n.slice(0, 40) + '…' : n; };
    const name = el => {
      const r = el.closest('[data-rr]');
      const tag = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '');
      return (r ? `[data-rr=${r.dataset.rr}${r.dataset.slot ? ' slot ' + r.dataset.slot : ''}${r.dataset.tab ? ' ' + r.dataset.tab : ''}${r.dataset.filter ? ' ' + r.dataset.filter : ''}] ` : '') + tag;
    };
    const visible = el => {
      if (!el.getClientRects().length) return false;
      if (getComputedStyle(el).visibility === 'hidden') return false;
      for (let e = el; e && e !== root; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false;
      return true;
    };
    const inter = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
    const box = r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    const area = c => Math.max(0, c.r - c.l) * Math.max(0, c.b - c.t);
    /* hard = overflow hidden/clip ancestors (incl. el); all = hard + scrollers */
    const clips = el => {
      let hard = { ...B }; let all = { ...B };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const ox = cs.overflowX, oy = cs.overflowY;
        if (ox === 'visible' && oy === 'visible') continue;
        const r = box(e.getBoundingClientRect());
        const c = { l: ox !== 'visible' ? r.l : -1e9, r: ox !== 'visible' ? r.r : 1e9, t: oy !== 'visible' ? r.t : -1e9, b: oy !== 'visible' ? r.b : 1e9 };
        all = inter(all, c);
        const scroll = /auto|scroll/.test(ox + oy);
        if (!scroll) hard = inter(hard, c);
      }
      return { hard, all };
    };
    const reachable = (el, full) => {
      const want = norm(full);
      const roleEl = el.closest('[data-rr]');
      for (let e = el; e && e !== root; e = e.parentElement) {
        for (const a of ['title', 'aria-label']) if (norm(e.getAttribute(a)).includes(want)) return true;
        if (getComputedStyle(e).animationName !== 'none') return true;   // marquee
        if (e === roleEl) break;
      }
      return false;
    };
    const FLOORS = { 'press start 2p': 8, vt323: 15 };
    const NONLATIN = /[֐-ۿ぀-ヿ㐀-鿿가-힯]/;
    const CJK = /[぀-ヿ㐀-鿿가-힯]/g;
    const RTL = /[֐-ۿ]/g;
    const dynamic = [st.station && st.station.name, st.song, ...(st.presets || []).map(p => p && p.name)]
      .filter(Boolean).map(norm);
    const trunc = truncatable.map(r => (/^[.#\[]/.test(r) ? r : `[data-rr="${r}"]`)).join(',');

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue;
      if (!text.trim()) continue;
      const el = n.parentElement;
      if (!el || !visible(el) || el.closest('option, select')) continue;
      const cs = getComputedStyle(el);
      const fs = parseFloat(cs.fontSize);
      const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
      const floor = FLOORS[fam] || 10;
      if (fs < floor - 0.01) out.push(`font ${fs}px ${fam} < ${floor}px: ${name(el)} "${short(text)}"`);
      if (NONLATIN.test(text) && fam === 'press start 2p' && fs < 10) out.push(`fallback glyphs at ${fs}px < 10px: ${name(el)} "${short(text)}"`);
      const range = document.createRange();
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter(r => r.width > 0 || r.height > 0);
      if (!rects.length) continue;
      const tb = box(range.getBoundingClientRect());
      const { hard, all } = clips(el);
      if (area(inter(tb, all)) <= 0) continue;               // scrolled out of view
      /* horizontal: 1 px tolerance. Vertical: a font's content box is often
         taller than its line box (tall ascenders, tight line-height), so only
         a clip that hides more than 30% of the text box height counts */
      const vh = Math.max(0, Math.min(tb.b, hard.b) - Math.max(tb.t, hard.t));
      const cut = tb.l < hard.l - 1 || tb.r > hard.r + 1 || vh < 0.7 * (tb.b - tb.t)
        || (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1);
      if (cut) {
        const inField = el.closest(trunc);
        /* a label repeating dynamic content (tape label, spine, sleeve, tick:
           the current station / song / a preset name) is a designated field
           too (PLAN §5.2) — static captions are not */
        const own = norm(el.textContent);
        const label = !!own && dynamic.some(d => d.includes(own));
        if ((!inField || !root.contains(inField)) && !label) out.push(`truncated outside a dynamic field: ${name(el)} "${short(text)}"`);
        else if (!reachable(el, el.textContent)) out.push(`truncated without full text (title/aria/marquee): ${name(el)} "${short(text)}"`);
      }
      const vis = inter(tb, hard);
      if (vis.l < B.l - 1 || vis.r > B.r + 1 || vis.t < B.t - 1 || vis.b > B.b + 1) out.push(`text leaves the device: ${name(el)} "${short(text)}"`);
      /* missing-glyph heuristic: rendered width per non-space char */
      const cjk = (text.match(CJK) || []).length;
      const rtl = (text.match(RTL) || []).length;
      if (cjk || rtl) {
        const w = rects.reduce((s, r) => s + r.width, 0);
        const chars = [...text.replace(/\s/g, '')].length;
        const k = cjk >= rtl ? 0.4 : 0.25;
        if (w < k * fs * chars) out.push(`glyphs too narrow (missing?): ${w.toFixed(0)}px for ${chars} chars at ${fs}px: ${name(el)} "${short(text)}"`);
      }
    }

    /* interactive elements: overlaps + hit test */
    const sel = 'button, input, select, textarea, a[href], [role="button"], [role="slider"], [role="tab"], '
      + controlRoles.map(r => `[data-rr="${r}"]`).join(', ');
    const items = [...root.querySelectorAll(sel)].filter(visible).map(el => {
      const c = inter(box(el.getBoundingClientRect()), clips(el.parentElement || el).all);
      return { el, c };
    }).filter(x => area(x.c) > 0);
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const o = inter(a.c, b.c);
        if (o.r - o.l > 1 && o.b - o.t > 1) out.push(`controls overlap: ${name(a.el)} × ${name(b.el)}`);
      }
    }
    for (const { el, c } of items) {
      if (!el.matches(controlRoles.map(r => `[data-rr="${r}"]`).join(', '))) continue;
      const x = (c.l + c.r) / 2, y = (c.t + c.b) / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit))) out.push(`not clickable at its centre: ${name(el)} (hit ${hit ? name(hit) : 'nothing'})`);
    }

    /* stray values, separators */
    const texts = [root.innerText];
    for (const e of root.querySelectorAll('[title], [aria-label]')) texts.push(e.getAttribute('title') || '', e.getAttribute('aria-label') || '');
    const all = texts.join('\n');
    for (const [re, what] of [[/\bundefined\b/, 'undefined'], [/\bnull\b/, 'null'], [/\bNaN\b/, 'NaN'], [/·\s*·/, '"· ·"'], [/(^|[^\w.])0K\b/, '"0K"']]) {
      if (re.test(all)) out.push(`stray ${what} in the skin's text`);
    }

    /* readouts vs the snapshot */
    const vrole = r => [...root.querySelectorAll(`[data-rr="${r}"]`)].find(visible) || null;
    const fullOf = el => norm(el.textContent) + ' ' + norm(el.getAttribute('title')) + ' ' + norm(el.getAttribute('aria-label'))
      + [...el.querySelectorAll('[title],[aria-label]')].map(e => ' ' + norm(e.getAttribute('title')) + ' ' + norm(e.getAttribute('aria-label'))).join('');
    const songEl = vrole('song');
    const expectNoTitle = st.transport === 'onair' && !st.song;
    if (expectNoTitle && songEl && !norm(songEl.textContent).includes(noTitle)) out.push(`song readout should say "${noTitle}" (got "${short(songEl.textContent)}")`);
    if (!expectNoTitle && norm(root.innerText).includes(noTitle)) out.push(`"${noTitle}" shown while ${st.transport}${st.song ? ' with a title' : ''}`);
    if (st.song && songEl && !fullOf(songEl).includes(norm(st.song))) out.push(`song readout lacks the title "${short(st.song)}"`);
    const stEl = vrole('station');
    if (st.station && st.station.name && stEl && !fullOf(stEl).includes(norm(st.station.name))) out.push(`station readout lacks "${short(st.station.name)}"`);
    const dir = getComputedStyle(root.firstElementChild || root).direction;
    if (dir !== 'ltr') out.push(`layout direction flipped to ${dir}`);
    return out;
  }, { truncatable: skin.truncatable, controlRoles: CONTROL_ROLES, noTitle: NO_TITLE });
  return found.map(f => `${where}: ${f}`);
}

/* ---- honest control map (CONCEPTS §1, SKIN-CONTRACT §5.2/§5.5) ---- */

/* the requested word list; "33" is narrowed to speed labels (33⅓, 33 RPM,
   33/45) so a sleep countdown "14:33" or a volume "33" is not flagged */
export const DISHONEST = /\b(rew|rewind|ff|fast.?forward|rec|record|seek|scratch|pitch|45 ?rpm|mhz|khz|album|alarm)\b|\b33 ?(⅓|1\/3|rpm\b|\/ ?45\b)/i;

export function honestScan(page, skin) {
  return page.evaluate(({ src, allow, sliderAllow }) => {
    const root = document.getElementById('skinRoot');
    const re = new RegExp(src, 'i');
    const allowed = allow.map(a => new RegExp(a.src, a.flags));
    const USER = '[data-rr="list"], [data-rr="station"], [data-rr="song"], [data-rr="meta"], [data-rr="preset"], option';
    const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const out = [];
    for (const el of root.querySelectorAll('*')) {
      if (!vis(el)) continue;
      const user = el.closest(USER);
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ').trim();
      const strings = [];
      if (!user) strings.push(own, el.getAttribute('title') || '', el.getAttribute('placeholder') || '');
      if (!user || el.matches('[data-rr="preset"]')) strings.push((el.getAttribute('aria-label') || '').replace(/^(P[1-8]).*$/, '$1'));
      for (const s of strings) {
        if (s && re.test(s) && !allowed.some(a => a.test(s.trim()))) out.push(`dishonest label "${s.trim().slice(0, 40)}" on <${el.tagName.toLowerCase()}${el.dataset.rr ? ' data-rr=' + el.dataset.rr : ''}>`);
      }
      const slider = el.getAttribute('role') === 'slider' || el.matches('input[type="range"]');
      if (slider && !el.closest('[data-rr="volume"]') && !sliderAllow.some(s => el.matches(s))) {
        out.push(`slider other than volume: <${el.tagName.toLowerCase()} aria-label="${el.getAttribute('aria-label') || ''}">`);
      }
      const clickable = el.matches('button, [role="button"], [role="slider"], [role="tab"], input, select, a[href]');
      if (clickable) {
        const nameOf = (el.textContent || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title')
          || el.getAttribute('placeholder') || (el.getAttribute('aria-labelledby') ? 'x' : '');
        if (!nameOf) out.push(`control without an accessible name: <${el.tagName.toLowerCase()} class="${el.className}">`);
      }
    }
    return out;
  }, {
    src: DISHONEST.source,
    allow: skin.honestAllow.map(r => ({ src: r.source, flags: r.flags })),
    sliderAllow: skin.sliderAllow,
  });
}


/** CSS/WAAPI animations running inside #skinRoot ([] = none) */
export function runningAnimations(page) {
  return page.evaluate(() => {
    const root = document.getElementById('skinRoot');
    return document.getAnimations()
      .filter(a => a.effect && a.effect.target && root.contains(a.effect.target) && a.playState === 'running')
      .map(a => `${a.animationName || a.constructor.name} on ${a.effect.target.className || a.effect.target.tagName}`);
  });
}

/* ---- measured contrast (WCAG 1.4.3) ----
   The text colour comes from computed style; the background comes from ONE
   screenshot of #skinRoot taken with every glyph made transparent. Method
   and limits: README.md "Measured contrast". Returns findings ([] = clean). */
export async function contrastAudit(page, skin, label) {
  await page.mouse.move(0, 0);   // no hover styles
  /* the boxes must not move between measuring and the screenshot (a list
     still re-rendering, a late font): re-measured afterwards, retried */
  for (let attempt = 0; attempt < 6; attempt++) {
    const found = await contrastOnce(page, skin);
    if (found) return found.map(f => `${label}: ${f}`);
    await page.waitForTimeout(250);
  }
  return [`${label}: layout kept moving; contrast not measured`];
}

async function contrastOnce(page, skin) {
  const clip = await page.evaluate(allow => {
    const root = document.getElementById('skinRoot');
    const rb = root.getBoundingClientRect();
    const B = { l: Math.max(0, rb.left), t: Math.max(0, rb.top), r: Math.min(innerWidth, rb.right), b: Math.min(innerHeight, rb.bottom) };
    const inter = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
    const visible = el => {
      if (!el.getClientRects().length) return false;
      if (getComputedStyle(el).visibility === 'hidden') return false;
      for (let e = el; e && e !== root; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false;
      return true;
    };
    const hardClip = el => {
      let c = { ...B };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const r = e.getBoundingClientRect();
        c = inter(c, {
          l: cs.overflowX !== 'visible' ? r.left : -1e9, r: cs.overflowX !== 'visible' ? r.right : 1e9,
          t: cs.overflowY !== 'visible' ? r.top : -1e9, b: cs.overflowY !== 'visible' ? r.bottom : 1e9,
        });
      }
      return c;
    };
    const rgba = s => {
      const m = String(s).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/);
      if (!m) return null;
      let a = m[4] == null ? 1 : parseFloat(m[4]);
      if (m[4] && m[4].endsWith('%')) a /= 100;
      return [+m[1], +m[2], +m[3], a];
    };
    const allowSel = allow.join(',');
    const items = [];
    const els = [];
    const key = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => v.toFixed(1)).join() + e.textContent; };
    const seen = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (!visible(el) || el.closest('option, select, script, style')) continue;
      if (el.closest(':disabled, [aria-disabled="true"]')) continue;   // WCAG: inactive controls are exempt
      if (allowSel && el.closest(allowSel)) continue;
      const cs = getComputedStyle(el);
      const fg = rgba(el instanceof SVGElement ? cs.fill : (cs.webkitTextFillColor || cs.color));
      if (!fg) continue;
      let op = 1;
      for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
      fg[3] *= op;
      if (fg[3] <= 0.02) continue;
      const clipBox = hardClip(el);
      const rects = [];
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.nodeValue.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        for (const r of range.getClientRects()) {
          const c = inter({ l: r.left + 1, t: r.top + 1, r: r.right - 1, b: r.bottom - 1 }, clipBox);
          if (c.r - c.l >= 1 && c.b - c.t >= 1) rects.push(c);
        }
      }
      if (!rects.length) continue;
      const fs = parseFloat(cs.fontSize);
      const fw = parseInt(cs.fontWeight, 10) || 400;
      const r = el.closest('[data-rr]');
      const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '';
      const where = (r ? `[data-rr=${r.dataset.rr}${r.dataset.slot ? ' slot ' + r.dataset.slot : ''}${r.dataset.tab ? ' ' + r.dataset.tab : ''}] ` : '') + el.tagName.toLowerCase() + cls;
      const own = [...el.childNodes].filter(t => t.nodeType === 3).map(t => t.nodeValue).join(' ').replace(/\s+/g, ' ').trim();
      els.push([el, key(el)]);
      items.push({ fg, rects, large: fs >= 24 || (fs >= 18.66 && fw >= 700), where, text: own.length > 40 ? own.slice(0, 40) + '…' : own });
    }
    window.__ctItems = items;
    window.__ctEls = { els, key };
    /* hide every glyph WITHOUT touching color (currentColor borders, SVG
       and box-shadows keep painting), and freeze animations so the boxes
       stay where they were measured */
    const st = document.createElement('style');
    st.id = '__ctHide';
    st.textContent = '#skinRoot, #skinRoot *, #skinRoot *::before, #skinRoot *::after {'
      + ' -webkit-text-fill-color: transparent !important; text-shadow: none !important;'
      + ' caret-color: transparent !important; text-decoration-color: transparent !important;'
      + ' -webkit-text-stroke-color: transparent !important; transition: none !important; }'
      + ' #skinRoot ::placeholder { color: transparent !important; }'
      + ' #skinRoot svg text, #skinRoot svg tspan { fill: transparent !important; stroke: transparent !important; }';
    document.head.append(st);
    window.__ctPaused = document.getAnimations().filter(a => a.playState === 'running');
    window.__ctPaused.forEach(a => a.pause());
    return { x: B.l, y: B.t, width: Math.max(1, B.r - B.l), height: Math.max(1, B.b - B.t), sx: scrollX, sy: scrollY };
  }, skin.contrastAllow || []);
  let png;
  try {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    /* screenshot clips are in document coordinates; the boxes are viewport-relative */
    png = await page.screenshot({ clip: { x: clip.x + clip.sx, y: clip.y + clip.sy, width: clip.width, height: clip.height }, scale: 'css', caret: 'hide', animations: 'allow' });
  } finally {
    await page.evaluate(() => {
      const s = document.getElementById('__ctHide');
      if (s) s.remove();
      (window.__ctPaused || []).forEach(a => { try { a.play(); } catch { /* finished */ } });
      window.__ctPaused = null;
    });
  }
  /* decode in the browser (no PNG dependency): data URL → <img> → canvas */
  return page.evaluate(async ({ b64, clip }) => {
    const { els, key } = window.__ctEls;
    window.__ctEls = null;
    if (els.some(([e, k]) => !e.isConnected || key(e) !== k)) return null;   // moved: retry
    const bmp = new Image();
    bmp.src = 'data:image/png;base64,' + b64;
    await bmp.decode();
    const cv = new OffscreenCanvas(bmp.naturalWidth, bmp.naturalHeight);
    const g = cv.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const W = bmp.naturalWidth, H = bmp.naturalHeight;
    const data = g.getImageData(0, 0, W, H).data;
    const sx = W / clip.width, sy = H / clip.height;
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const out = [];
    for (const it of window.__ctItems || []) {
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
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const k = (y * W + x) * 4;
          const bg = [data[k], data[k + 1], data[k + 2]];
          const a = it.fg[3];
          const fg = [0, 1, 2].map(c => it.fg[c] * a + bg[c] * (1 - a));
          const L1 = lum(fg), L2 = lum(bg);
          samples.push({ ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), bg });
        }
      }
      if (!samples.length) continue;
      samples.sort((p, q) => p.ratio - q.ratio);
      const p10 = samples[Math.floor(0.1 * (samples.length - 1))];
      const need = it.large ? 3 : 4.5;
      if (p10.ratio < need) {
        const fa = it.fg[3] < 0.999 ? ` @${it.fg[3].toFixed(2)}` : '';
        out.push(`low contrast ${p10.ratio.toFixed(2)}:1 < ${need} "${it.text}" ${it.where} (${hex(it.fg)}${fa} on ${hex(p10.bg)})`);
      }
    }
    window.__ctItems = null;
    return out;
  }, { b64: png.toString('base64'), clip });
}
