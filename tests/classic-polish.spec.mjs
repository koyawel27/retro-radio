/* T8.2 — CLASSIC polish: lighter outlines, spacing system, per-size layout.
   Boots through the pinned baseline fixture (tests/baseline/helpers.mjs:
   fixed clock, mocked network, seeded storage incl. one empty preset slot,
   capture.css freezing animations), so every measurement is deterministic.
   Checked for each theme × size (compact 430×660, wide 1280×720, mini
   400×250):
     A  every control and panel frame draws ONE 2 px outline; no blurred,
        spread or deep (> 2 px) box-shadows anywhere in CLASSIC
     B  equal gaps between the major blocks, the --gut outer margin
     B  P1–P8: equal widths, equal gaps, never touching the window edge
     E  compact: two-line preset names, nothing clipped
     F  wide: LCD height ≤ 20 % of the viewport height (144 px at 720)
     G  mini: PIN / SLEEP / RESTORE one height, seek keys proportional
     -  no text leaves its control / is cut outside a designated field
     -  measured contrast of ALL visible CLASSIC text ≥ 4.5:1 (3:1 large)
   The skin-kit helpers (tests/skin-kit/kit.mjs audit / contrastAudit) are
   hard-wired to #skinRoot, so their method is ported here for the CLASSIC
   document (body minus #skinRoot). Never updates any snapshot. */
import { test, expect } from '@playwright/test';
import {
  THEMES, CONTEXT, LAUNCH, COMPACT, WIDE, boot, settle, enterMini, goOnAir,
} from './baseline/helpers.mjs';

test.use({ ...CONTEXT, launchOptions: LAUNCH });

/* the bound for F (documented in the header): the wide LCD may take at most
   a fifth of the window height — 144 px at 1280×720 */
const WIDE_LCD_MAX = 0.20;

const SIZES = ['compact', 'wide', 'mini'];

async function bootSize(page, theme, size) {
  await boot(page, theme, { viewport: size === 'wide' ? WIDE : COMPACT });
  // reveal the frameless-window buttons (bridge.js sets body.tauri in the shell)
  await page.evaluate(() => document.body.classList.add('tauri'));
  if (size === 'mini') await enterMini(page);
  await settle(page);
}

/* ---- A: outlines -------------------------------------------------------- */

/* pressable controls: all four borders exactly 2 px */
const CONTROLS = [
  '#btnPlay', '#btnStop', '#btnMute', '.pkey', '.tab', '.btn', '#skinBtn', '.skin',
  '.win-btn', '#searchInput', 'select', '.chip', '.power-led',
];
/* panel frames: the sides they draw, 2 px each (mini faceplate is bare) */
const FRAMES = {
  '.lcd': 'trbl', '.faceplate': 'trbl', '.screen': 'trbl', '.tape-log': 'trbl',
  '.masthead': 'b', '.toprow': 'b', '.list-foot': 't', '.statusbar': 't',
};
/* borderless by design (text links / list items), listed explicitly:
   .heart (glyph toggle), .row / .tape-row (2 px bottom rule only),
   .menu-item (inside the 2 px menu frame), .tab-count (badge in a tab) */
const BORDERLESS = ['.heart', '.menu-item', '.tab-count'];
/* indicator lights may glow (blur) — they are lamps, not outlines; the
   logo is pixel art drawn with box-shadow cells (not a drop) */
const GLOW_OK = ['.lamp', '.mlamp', '.p-lamp', '.power-led', '.row-eq i', '.status-item.net::before'];
const PIXEL_ART = ['.logo-mark::after'];

function outlineAudit(page, size) {
  return page.evaluate(({ CONTROLS, FRAMES, BORDERLESS, GLOW_OK, PIXEL_ART, size }) => {
    const bad = [];
    const visible = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
      && !e.closest('#skinRoot');
    const name = e => e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/\s+/).join('.');
    const sides = { t: 'Top', r: 'Right', b: 'Bottom', l: 'Left' };
    let controls = 0;
    for (const e of document.querySelectorAll(CONTROLS.join(','))) {
      if (!visible(e)) continue;
      controls++;
      const cs = getComputedStyle(e);
      for (const s of Object.values(sides)) {
        const w = parseFloat(cs['border' + s + 'Width']);
        if (Math.abs(w - 2) > 0.01) bad.push(`${name(e)}: border-${s.toLowerCase()} ${w}px (want 2)`);
      }
    }
    for (const [sel, want] of Object.entries(FRAMES)) {
      for (const e of document.querySelectorAll(sel)) {
        if (!visible(e)) continue;
        if (size === 'mini' && sel === '.faceplate') continue;   // bare in mini: keys sit on the chassis
        const cs = getComputedStyle(e);
        for (const [k, s] of Object.entries(sides)) {
          const w = parseFloat(cs['border' + s + 'Width']);
          const exp = want.includes(k) ? 2 : 0;
          if (Math.abs(w - exp) > 0.01) bad.push(`${sel}: border-${s.toLowerCase()} ${w}px (want ${exp})`);
        }
      }
    }
    for (const e of document.querySelectorAll(BORDERLESS.join(','))) {
      if (!visible(e)) continue;
      const cs = getComputedStyle(e);
      for (const s of Object.values(sides)) {
        const w = parseFloat(cs['border' + s + 'Width']);
        if (w > 0.01) bad.push(`${name(e)}: borderless item has a ${w}px border-${s.toLowerCase()}`);
      }
    }
    /* box-shadows: no blur anywhere (lamps excepted); outer shadows at most
       a 2 px offset and no spread (no rings, no deep double drops) */
    const split = v => {
      const out = []; let depth = 0, cur = '';
      for (const ch of v) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    };
    const exempt = (list, e, pseudo) => list.some(sel => {
      const [base, ps] = sel.split('::');
      return (ps ? '::' + ps : null) === pseudo && e.matches(base);
    });
    for (const e of document.querySelectorAll('body *')) {
      if (!visible(e)) continue;
      for (const pseudo of [null, '::before', '::after']) {
        const v = getComputedStyle(e, pseudo).boxShadow;
        if (!v || v === 'none') continue;
        for (const sh of split(v)) {
          const inset = /\binset\b/.test(sh);
          const nums = sh.replace(/rgba?\([^)]*\)/g, '').match(/-?[\d.]+px/g).map(parseFloat);
          const [x, y, blur = 0, spread = 0] = nums;
          const where = name(e) + (pseudo || '');
          if (exempt(PIXEL_ART, e, pseudo)) continue;
          const glow = exempt(GLOW_OK, e, pseudo);
          if (blur > 0 && !glow) bad.push(`${where}: blurred box-shadow "${sh}"`);
          if (!inset && !glow) {
            if (spread > 0) bad.push(`${where}: outer ring (spread ${spread}px) "${sh}"`);
            if (Math.abs(x) > 2 || Math.abs(y) > 2) bad.push(`${where}: drop deeper than 2px "${sh}"`);
          }
        }
      }
    }
    if (controls < 10) bad.push(`only ${controls} controls measured`);
    return bad;
  }, { CONTROLS, FRAMES, BORDERLESS, GLOW_OK, PIXEL_ART, size });
}

/* ---- B / E / F / G: geometry ------------------------------------------- */

function geometry(page) {
  return page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const keys = [...document.querySelectorAll('#presetStrip .pkey')].map(k => { const b = k.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; });
    const gut = parseFloat(getComputedStyle(document.body).getPropertyValue('--gut'));
    const gap = parseFloat(getComputedStyle(document.body).getPropertyValue('--gap'));
    return {
      W: innerWidth, H: innerHeight, gut, gap, keys,
      mast: r('.masthead'), lcd: r('#lcd'), face: r('#faceplate'), strip: r('#presetStrip'),
      screen: r('.screen'), tape: r('#tapeLog'), status: r('.statusbar'), seek: r('#seekRow'),
      play: r('#btnPlay'),
      pin: r('#btnPin'), sleep: r('#btnSleep'), mini: r('#btnMini'),
      prev: r('#seekPrev'), next: r('#seekNext'),
    };
  });
}

const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

function checkGaps(g, size) {
  const bad = [];
  const pairs = size === 'compact' ? [
    ['masthead→LCD', g.lcd.t - g.mast.b], ['LCD→faceplate', g.face.t - g.lcd.b],
    ['faceplate→presets', g.strip.t - g.face.b], ['presets→screen', g.screen.t - g.strip.b],
    ['screen→status bar', g.status.t - g.screen.b],
  ] : size === 'wide' ? [
    ['masthead→LCD', g.lcd.t - g.mast.b], ['LCD→faceplate', g.face.t - g.lcd.b],
    ['faceplate→presets', g.strip.t - g.face.b], ['presets→tape log', g.tape.t - g.strip.b],
    ['tape log→status bar', g.status.t - g.tape.b], ['LCD→screen', g.screen.t - g.lcd.b],
    ['screen→status bar', g.status.t - g.screen.b], ['left column→screen', g.screen.l - g.face.r],
  ] : [
    ['masthead→LCD', g.lcd.t - g.mast.b], ['LCD→keys', g.face.t - g.lcd.b], ['keys→seek row', g.seek.t - g.face.b],
  ];
  for (const [what, v] of pairs) if (!near(v, g.gap)) bad.push(`${size}: gap ${what} = ${v.toFixed(1)}px, want ${g.gap}`);
  // outer margin
  const edges = size === 'wide'
    ? [['LCD left', g.lcd.l], ['LCD right', g.W - g.lcd.r], ['faceplate left', g.face.l], ['screen right', g.W - g.screen.r], ['tape left', g.tape.l]]
    : size === 'compact'
      ? [['LCD left', g.lcd.l], ['LCD right', g.W - g.lcd.r], ['faceplate left', g.face.l], ['faceplate right', g.W - g.face.r],
        ['presets left', g.strip.l], ['presets right', g.W - g.strip.r], ['screen left', g.screen.l], ['screen right', g.W - g.screen.r]]
      : [['LCD left', g.lcd.l], ['LCD right', g.W - g.lcd.r], ['seek left', g.seek.l], ['seek right', g.W - g.seek.r]];
  for (const [what, v] of edges) if (!near(v, g.gut)) bad.push(`${size}: margin ${what} = ${v.toFixed(1)}px, want ${g.gut}`);
  return bad;
}

function checkPresets(g, size) {
  const bad = [];
  if (size === 'mini') return bad;
  const ws = g.keys.map(k => k.w);
  if (Math.max(...ws) - Math.min(...ws) > 1) bad.push(`${size}: preset widths differ ${ws.map(w => w.toFixed(1)).join('/')}`);
  const rows = [];
  for (const k of g.keys) {
    const row = rows.find(r => near(r[0].t, k.t, 3));
    if (row) row.push(k); else rows.push([k]);
  }
  const gaps = [];
  for (const row of rows) { row.sort((a, b) => a.l - b.l); for (let i = 1; i < row.length; i++) gaps.push(row[i].l - row[i - 1].r); }
  if (rows.length > 1) for (let i = 1; i < rows.length; i++) gaps.push(rows[i][0].t - rows[i - 1][0].b);
  if (gaps.length && Math.max(...gaps) - Math.min(...gaps) > 1) bad.push(`${size}: preset gaps differ ${gaps.map(x => x.toFixed(1)).join('/')}`);
  if (gaps.some(x => x < 3)) bad.push(`${size}: preset keys touch (gap ${Math.min(...gaps).toFixed(1)})`);
  for (const k of g.keys) if (k.l < 1 || k.r > g.W - 1) bad.push(`${size}: a preset key touches the window edge (${k.l.toFixed(1)}–${k.r.toFixed(1)})`);
  const want = size === 'wide' ? 2 : 1;
  if (rows.length !== want) bad.push(`${size}: presets in ${rows.length} rows, want ${want}`);
  return bad;
}

/* E: compact preset names lay out two lines (VT323 ≥ 15 px), unclipped */
function presetNames(page) {
  return page.evaluate(() => [...document.querySelectorAll('#presetStrip .pkey:not(.empty) .p-name')].map(n => {
    const k = n.closest('.pkey');
    const cs = getComputedStyle(k);
    const kb = k.getBoundingClientRect();
    const nb = n.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter(x => x.width > 0);
    const shown = rects.filter(x => x.bottom <= nb.bottom + 0.5);   // lines inside the 2-line clamp
    const tops = [...new Set(shown.map(x => Math.round(x.top)))];
    return {
      name: n.textContent, font: parseFloat(getComputedStyle(n).fontSize), lines: tops.length,
      cutLine: rects.some(x => x.top < nb.bottom - 0.5 && x.bottom > nb.bottom + 0.5),
      inKey: nb.top >= kb.top + parseFloat(cs.borderTopWidth) - 0.5 && nb.bottom <= kb.bottom - parseFloat(cs.borderBottomWidth) + 0.5
        && nb.left >= kb.left + parseFloat(cs.borderLeftWidth) - 0.5 && nb.right <= kb.right - parseFloat(cs.borderRightWidth) + 0.5,
    };
  }));
}

/* ---- text fit (kit audit method, CLASSIC document) ---------------------- */

/* designated dynamic fields that may truncate (ellipsis / clamp / marquee);
   each carries its full text elsewhere (title, LCD, marquee, list) */
const TRUNC = ['.lcd-title', '.lcd-song', '#lcdMeta', '.p-name', '.row-name', '.row-sub', '.col', '.badge',
  '.tape-song', '.seek-label', '.credit', '.logo-text', '.foot-count'];

function textFit(page) {
  return page.evaluate(TRUNC => {
    const out = [];
    const W = innerWidth, H = innerHeight;
    const inter = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
    const box = r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    const visible = el => {
      if (!el.getClientRects().length || el.closest('#skinRoot')) return false;
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.display === 'none') return false;
      }
      return true;
    };
    const hardClip = el => {
      let c = { l: 0, t: 0, r: W, b: H };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) continue;   // scrollers are not clips
        const r = box(e.getBoundingClientRect());
        c = inter(c, { l: cs.overflowX !== 'visible' ? r.l : -1e9, r: cs.overflowX !== 'visible' ? r.r : 1e9, t: cs.overflowY !== 'visible' ? r.t : -1e9, b: cs.overflowY !== 'visible' ? r.b : 1e9 });
      }
      return c;
    };
    const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : ''));
    const trunc = TRUNC.join(',');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || !visible(el) || el.closest('option, select, script, style, .list, #logList, #faveList, #historyList')) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const clip = hardClip(el);
      const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0).map(box)
        .filter(r => r.b > clip.t + 0.5 && r.t < clip.b - 0.5);   // lines hidden by a clamp are not "shown"
      if (!rects.length) continue;
      const cs = getComputedStyle(el);
      for (const r of rects) {
        const vh = Math.max(0, Math.min(r.b, clip.b) - Math.max(r.t, clip.t));
        const cut = r.l < clip.l - 1 || r.r > clip.r + 1 || vh < 0.7 * (r.b - r.t)
          || (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1);
        if (cut && !el.closest(trunc)) { out.push(`cut outside a designated field: ${name(el)} "${n.nodeValue.trim().slice(0, 30)}"`); break; }
      }
      /* text must stay inside its control (button / key / tab / field) */
      const ctl = el.closest('button, .pkey, .tab, input, select');
      if (ctl) {
        const kb = ctl.getBoundingClientRect();
        for (const r0 of rects) {
          const r = inter(r0, clip);
          if (r.r - r.l < 1) continue;
          const vh = r.b - r.t;
          if (r.l < kb.left - 1 || r.r > kb.right + 1 || (Math.min(r.b, kb.bottom) - Math.max(r.t, kb.top)) < 0.7 * vh) {
            out.push(`text leaves its control: ${name(ctl)} "${n.nodeValue.trim().slice(0, 30)}"`); break;
          }
        }
      }
      for (const r0 of rects) { const r = inter(r0, clip); if (r.r - r.l < 1) continue; if (r.l < -1 || r.r > W + 1 || r.b > H + 1) { out.push(`text leaves the window: ${name(el)} "${n.nodeValue.trim().slice(0, 30)}"`); break; } }
    }
    return out;
  }, TRUNC);
}

/* ---- measured contrast (kit contrastAudit method, CLASSIC document) ------
   Text colour from computed style (alpha × opacity), background from ONE
   screenshot with every glyph transparent; the 10th-percentile sample must
   reach 4.5:1 (3:1 for large text ≥ 24 px / 18.66 px bold).
   Exempt: disabled controls (WCAG 1.4.3 inactive components) and the ♥
   favourite toggles (.heart): a glyph icon, not text — a NON-TEXT control
   (WCAG 1.4.11), reported separately (found-not-fixed, T8.2 report). */
async function contrast(page) {
  await page.mouse.move(1, 1);
  await settle(page);
  await page.evaluate(() => {
    const visible = el => {
      if (!el.getClientRects().length || el.closest('#skinRoot')) return false;
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.opacity === '0' || cs.display === 'none') return false;
      }
      return true;
    };
    const hardClip = el => {
      let c = { l: 0, t: 0, r: innerWidth, b: innerHeight };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const r = e.getBoundingClientRect();
        c = { l: Math.max(c.l, cs.overflowX !== 'visible' ? r.left : -1e9), r: Math.min(c.r, cs.overflowX !== 'visible' ? r.right : 1e9), t: Math.max(c.t, cs.overflowY !== 'visible' ? r.top : -1e9), b: Math.min(c.b, cs.overflowY !== 'visible' ? r.bottom : 1e9) };
      }
      return c;
    };
    const rgba = s => { const m = String(s).match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1] : null; };
    const items = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (!visible(el) || el.closest('option, select, script, style')) continue;
      if (el.closest(':disabled, .heart')) continue;
      const cs = getComputedStyle(el);
      const fg = rgba(cs.webkitTextFillColor || cs.color);
      let op = 1;
      for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
      fg[3] *= op;
      const clip = hardClip(el);
      const rects = [];
      for (const t of el.childNodes) {
        if (t.nodeType !== 3 || !t.nodeValue.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        for (const r of range.getClientRects()) {
          const c = { l: Math.max(r.left + 1, clip.l), t: Math.max(r.top + 1, clip.t), r: Math.min(r.right - 1, clip.r), b: Math.min(r.bottom - 1, clip.b) };
          if (c.r - c.l >= 1 && c.b - c.t >= 1) rects.push(c);
        }
      }
      if (!rects.length) continue;
      const fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight, 10) || 400;
      const where = (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : ''))
        + ' "' + el.textContent.trim().slice(0, 24) + '"';
      items.push({ where, fg, rects, large: fs >= 24 || (fs >= 18.66 && fw >= 700) });
    }
    window.__ct = items;
    const st = document.createElement('style');
    st.id = '__ctHide';
    st.textContent = '*, *::before, *::after { -webkit-text-fill-color: transparent !important; text-shadow: none !important; } ::placeholder { color: transparent !important; }';
    document.head.append(st);
  });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shot = await page.screenshot({ scale: 'css', caret: 'hide' });
  await page.evaluate(() => document.getElementById('__ctHide').remove());
  return page.evaluate(async b64 => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const W = img.naturalWidth, H = img.naturalHeight, d = g.getImageData(0, 0, W, H).data;
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = c => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const out = [];
    for (const it of window.__ct) {
      const total = it.rects.reduce((s, r) => s + (r.r - r.l) * (r.b - r.t), 0);
      const samples = [];
      for (const r of it.rects) {
        const w = r.r - r.l, h = r.b - r.t;
        const n = Math.max(1, Math.round(60 * (w * h) / total));
        const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * w / h))));
        const rows = Math.max(1, Math.floor(n / cols));
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const x = Math.floor(r.l + (i + 0.5) * w / cols), y = Math.floor(r.t + (j + 0.5) * h / rows);
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const k = (y * W + x) * 4;
          const bg = [d[k], d[k + 1], d[k + 2]];
          const fg = [0, 1, 2].map(c => it.fg[c] * it.fg[3] + bg[c] * (1 - it.fg[3]));
          const L1 = lum(fg), L2 = lum(bg);
          samples.push({ ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), bg });
        }
      }
      if (!samples.length) continue;
      samples.sort((p, q) => p.ratio - q.ratio);
      const p10 = samples[Math.floor(0.1 * (samples.length - 1))];
      const need = it.large ? 3 : 4.5;
      if (p10.ratio < need) out.push(`${it.where} ${p10.ratio.toFixed(2)}:1 < ${need} (${hex(it.fg)} on ${hex(p10.bg)})`);
    }
    window.__ct = null;
    return out;
  }, shot.toString('base64'));
}

/* ---- the tests ----------------------------------------------------------- */

for (const size of SIZES) {
  test(`A/B · ${size}: one 2 px outline, no blurred or deep shadows, equal gaps, even presets — all six themes`, async ({ page }) => {
    test.setTimeout(120000);
    const bad = [];
    for (const theme of THEMES) {
      await bootSize(page, theme, size);
      for (const state of ['standby', 'on air']) {
        if (state === 'on air') { await goOnAir(page); await settle(page); }
        bad.push(...(await outlineAudit(page, size)).map(f => `${theme} ${size} ${state}: ${f}`));
      }
      const g = await geometry(page);
      bad.push(...checkGaps(g, size).map(f => `${theme} ${f}`));
      bad.push(...checkPresets(g, size).map(f => `${theme} ${f}`));
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
}

test('E · compact 430x660 (and 360x520): preset names show two VT323 lines, unclipped, in all six themes', async ({ page }) => {
  test.setTimeout(120000);
  const bad = [];
  for (const theme of THEMES) {
    await bootSize(page, theme, 'compact');
    for (const vp of [COMPACT, { width: 360, height: 520 }]) {
      await page.setViewportSize(vp);
      await settle(page);
      const names = await presetNames(page);
      if (names.length < 5) bad.push(`${theme} ${vp.width}: only ${names.length} named presets`);
      for (const n of names) {
        if (n.font < 15) bad.push(`${theme} ${vp.width}: "${n.name}" at ${n.font}px`);
        if (n.name.length > 7 && n.lines !== 2) bad.push(`${theme} ${vp.width}: "${n.name}" shows ${n.lines} line(s), want 2`);
        if (n.cutLine) bad.push(`${theme} ${vp.width}: "${n.name}" has a half-cut line`);
        if (!n.inKey) bad.push(`${theme} ${vp.width}: "${n.name}" name box leaves its key`);
      }
    }
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

test('E · compact: the search field gets usable room; #list keeps ≥ 260 px (CRT)', async ({ page }) => {
  await bootSize(page, 'crt', 'compact');
  const r = await page.evaluate(() => ({
    search: document.getElementById('searchInput').getBoundingClientRect().width,
    list: document.getElementById('list').getBoundingClientRect().height,
    tabsTop: [...document.querySelectorAll('.tab')].map(t => Math.round(t.getBoundingClientRect().top)),
  }));
  expect(r.search).toBeGreaterThanOrEqual(100);
  expect(r.list).toBeGreaterThanOrEqual(260);
  expect(new Set(r.tabsTop.map(t => Math.round(t / 4))).size, 'tabs on one line').toBe(1);
});

test('F · wide 1280x720: compact LCD (≤ 20% of the height), PLAY/STOP/MUTE in one row, list ≥ 340', async ({ page }) => {
  test.setTimeout(90000);
  const bad = [];
  for (const theme of THEMES) {
    await bootSize(page, theme, 'wide');
    await goOnAir(page);
    await settle(page);
    const r = await page.evaluate(() => {
      const b = s => document.querySelector(s).getBoundingClientRect();
      return {
        H: innerHeight, lcd: b('#lcd').height, lcdW: b('#lcd').width, viz: b('#viz'),
        keys: ['#btnPlay', '#btnStop', '#btnMute'].map(s => { const k = b(s); return { t: k.top, h: k.height, w: k.width, l: k.left, r: k.right }; }),
        list: b('#list').height, skins: [...document.querySelectorAll('.skin')].map(s => s.getBoundingClientRect()),
      };
    });
    if (r.lcd > 0.20 * r.H) bad.push(`${theme}: LCD ${r.lcd}px > 20% of ${r.H}`);
    if (r.viz.width < r.lcdW - 40) bad.push(`${theme}: visualizer ${r.viz.width}px no longer spans the LCD (${r.lcdW})`);
    const tops = r.keys.map(k => k.t);
    if (Math.max(...tops) - Math.min(...tops) > 2.5) bad.push(`${theme}: transport keys not in one row (${tops.join('/')})`);
    for (let i = 1; i < r.keys.length; i++) if (r.keys[i].l < r.keys[i - 1].r) bad.push(`${theme}: transport keys overlap`);
    if (r.keys.some(k => k.h < 42)) bad.push(`${theme}: transport key below 42px`);
    if (r.list < 340) bad.push(`${theme}: list ${r.list}px < 340`);
    for (let i = 1; i < r.skins.length; i++) if (r.skins[i].left - r.skins[i - 1].right < 6) bad.push(`${theme}: masthead swatches cramped`);
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

test('G · mini 400x250: PIN / SLEEP / RESTORE one height, seek keys proportional, no reels', async ({ page }) => {
  test.setTimeout(90000);
  const bad = [];
  for (const theme of THEMES) {
    await bootSize(page, theme, 'mini');
    const g = await geometry(page);
    const hs = [g.pin.h, g.sleep.h, g.mini.h];
    if (Math.max(...hs) - Math.min(...hs) > 0.5) bad.push(`${theme}: bottom row heights ${hs.join('/')}`);
    if (g.mini.h > 24) bad.push(`${theme}: RESTORE ${g.mini.h}px tall`);
    for (const k of [g.prev, g.next]) {
      if (k.w / k.h > 1.4 || k.h > 28) bad.push(`${theme}: seek key ${k.w}×${k.h} is a slab`);
    }
    if (g.status.b > g.H + 0.5 || g.status.t < g.seek.b) bad.push(`${theme}: status bar out of place`);
    const reels = await page.locator('.reels').isVisible();
    if (reels) bad.push(`${theme}: reels shown in mini`);
    if (g.lcd.h < 80) bad.push(`${theme}: mini LCD cramped (${g.lcd.h}px)`);
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

test('C · empty preset slots: one recessed style ("--", theme field colours, no drop) in all six themes', async ({ page }) => {
  test.setTimeout(60000);
  const seen = new Set();
  const bad = [];
  for (const theme of THEMES) {
    await bootSize(page, theme, 'compact');
    const r = await page.evaluate(() => {
      const k = document.querySelector('#presetStrip .pkey.empty');
      if (!k) return null;
      const cs = getComputedStyle(k);
      const probe = document.createElement('i');
      probe.style.cssText = 'position:absolute;background:var(--field-bg);color:var(--ink)';
      document.body.append(probe);
      const want = { bg: getComputedStyle(probe).backgroundColor, ink: getComputedStyle(probe).color };
      probe.remove();
      return {
        text: k.querySelector('.p-empty').textContent, bg: cs.backgroundColor, want,
        borderStyle: cs.borderTopStyle, borderColor: cs.borderTopColor, shadow: cs.boxShadow,
      };
    });
    if (!r) { bad.push(`${theme}: no empty slot in the fixture`); continue; }
    if (r.text !== '--') bad.push(`${theme}: empty slot reads "${r.text}"`);
    if (r.bg !== r.want.bg) bad.push(`${theme}: empty slot bg ${r.bg} ≠ field-bg ${r.want.bg}`);
    if (r.borderStyle !== 'solid' || r.borderColor !== r.want.ink) bad.push(`${theme}: empty slot border ${r.borderStyle} ${r.borderColor}`);
    if (/\b0px 2px 0px\b/.test(r.shadow.replace(/inset[^,]*/g, ''))) bad.push(`${theme}: empty slot has a drop`);
    seen.add(r.borderStyle + r.shadow.replace(/rgba?\([^)]*\)/g, 'C'));
  }
  expect(bad, bad.join('\n')).toEqual([]);
  expect(seen.size, [...seen].join('\n')).toBe(1);   // the same recipe everywhere
});

test('D · machined (WALNUT, SUNSET): only lit annunciators show, inside the status row', async ({ page }) => {
  for (const theme of ['walnut', 'sunset']) {
    await bootSize(page, theme, 'compact');
    const shown = () => page.evaluate(() => [...document.querySelectorAll('.annunciators span')]
      .filter(s => s.getClientRects().length && getComputedStyle(s).display !== 'none').map(s => s.dataset.a));
    expect(await shown(), `${theme} standby`).toEqual([]);
    await goOnAir(page);
    expect(await shown(), `${theme} on air, no song`).toEqual([]);   // ON AIR already reads in the status word
    await page.evaluate(() => document.body.classList.add('has-song', 'pin-on'));
    expect(await shown(), `${theme} song + pin`).toEqual(['icy', 'pin']);
    const r = await page.evaluate(() => {
      const a = document.querySelector('.annunciators').getBoundingClientRect();
      const s = document.querySelector('.lcd-statusrow').getBoundingClientRect();
      return { dy: Math.abs((a.top + a.bottom) / 2 - (s.top + s.bottom) / 2), overlap: a.left < s.right - 0.5 };
    });
    expect(r.dy, `${theme}: annunciators on the status row`).toBeLessThanOrEqual(2);
    expect(r.overlap, `${theme}: annunciators overlap the status row text`).toBe(false);
  }
});

for (const size of SIZES) {
  test(`fit + contrast · ${size}: no text leaves its control; all CLASSIC text ≥ 4.5:1 — all six themes, standby + on air`, async ({ page }) => {
    test.setTimeout(180000);
    const bad = [];
    for (const theme of THEMES) {
      await bootSize(page, theme, size);
      for (const state of ['standby', 'on air']) {
        if (state === 'on air') await goOnAir(page);
        await settle(page);
        bad.push(...(await textFit(page)).map(f => `${theme} ${size} ${state}: ${f}`));
        bad.push(...(await contrast(page)).map(f => `${theme} ${size} ${state}: contrast ${f}`));
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
}
