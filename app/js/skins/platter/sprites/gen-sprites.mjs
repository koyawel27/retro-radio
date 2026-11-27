/* skins/platter/sprites/gen-sprites.mjs — writes PLATTER's pixel sprites.
   Run from anywhere:  node app/js/skins/platter/sprites/gen-sprites.mjs
   No dependencies: PNG bytes are built by hand (zlib from node:), the same
   writer as DECK's. Every sprite is drawn at ART resolution (1 art px = 2 CSS
   px); skin.css shows them at 2x with image-rendering: pixelated, so each
   art pixel lands on the skin's 2 px grid. Sheets are horizontal strips of
   equal frames (arc.png has a second row for the muted state).
   Colours are finish-independent except the plinth wood (one tile per
   finish: the same grain drawn with three 4-tone palettes = a palette swap).
     platter.png    1 frame  178x178  platter rim, strobe dots, mat
     record.png    16 frames 162x162  the disc: grooves, sheen wedges, label
                                      hole (the label colour shows through),
                                      spindle, a printed mark on the label rim;
                                      22.5 deg per frame
     record45.png  16 frames 100x100  the mini's 45, same drawing
     arm.png        3 frames 100x158  tonearm at rest (-4) / cue (20) / on the
                                      record (30 deg); prints the head centres
     pivot.png      1 frame   32x32   tonearm base
     arc.png       21 frames 100x100  x2 rows: the 45's volume rim, 0..20 lit
                                      segments (row 2 = muted, grey)
     sleeve-disc.png 1 frame  28x28   the disc peeking out of a crate sleeve
                                      (black at 3 alphas: tints any sleeve)
     wood-<finish>.png 1 frame 96x48  plinth grain tile per finish */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./', import.meta.url));

/* ---------- PNG ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
/* indexed PNG (colour type 3) with a tRNS entry per palette colour: index 0
   is transparent, '#rrggbb' is opaque, '#rrggbbaa' carries its own alpha */
function png(img) {
  const pal = [null];
  const idx = new Map([[null, 0]]);
  const raw = Buffer.alloc((img.w + 1) * img.h);
  for (let y = 0; y < img.h; y++) {
    raw[y * (img.w + 1)] = 0;
    for (let x = 0; x < img.w; x++) {
      const c = img.px[y * img.w + x];
      if (!idx.has(c)) { idx.set(c, pal.length); pal.push(c); }
      raw[y * (img.w + 1) + 1 + x] = idx.get(c);
    }
  }
  if (pal.length > 256) throw new Error('too many colours');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0); ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const plte = Buffer.alloc(pal.length * 3);
  pal.forEach((c, i) => { if (c) for (let k = 0; k < 3; k++) plte[i * 3 + k] = parseInt(c.slice(1 + 2 * k, 3 + 2 * k), 16); });
  const trns = Buffer.from(pal.map(c => (!c ? 0 : c.length === 9 ? parseInt(c.slice(7, 9), 16) : 255)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- drawing ---------- */
const sheet = (fw, fh, n, rows = 1) => ({ w: fw * n, h: fh * rows, fw, fh, px: new Array(fw * n * fh * rows).fill(null) });
const put = (img, f, x, y, c, row = 0) => { if (x >= 0 && y >= 0 && x < img.fw && y < img.fh) img.px[(row * img.fh + y) * img.w + f * img.fw + x] = c; };
const checker = (x, y) => ((x + y) & 1) === 0;
/* light from the top-left: -1 lit … +1 shaded */
const light = (dx, dy, d) => (d ? (dx + dy) / (Math.SQRT2 * d) : 0);
/* 3 tones with a 1-band ordered-dither seam between them */
function tone3(l, x, y, hi, mid, lo, a = -0.35, b = 0.35, seam = 0.1) {
  if (l < a - seam) return hi;
  if (l < a + seam) return checker(x, y) ? hi : mid;
  if (l < b - seam) return mid;
  if (l < b + seam) return checker(x, y) ? mid : lo;
  return lo;
}
/* angle of (dx, dy) in degrees, 0 = right, clockwise on screen, 0..360 */
const ang = (dx, dy) => ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
/* shortest angular distance */
const adist = (a, b) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d); };

const INK = '#070708';

/* platter: dark rim, metal edge, strobe dots, mat (mostly under the disc) */
function platter() {
  const F = 178, img = sheet(F, F, 1), c = F / 2;
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
    let col = null;
    if (d > 89) col = null;
    else if (d > 88) col = INK;
    else if (d > 87) col = l < -0.2 ? '#b8bbc2' : l < 0.4 ? '#8b8e96' : '#5a5d64';     // turned metal edge
    else if (d > 86) col = '#1c1c1f';
    else if (d > 84) {
      const lit = Math.floor(ang(dx, dy) / 3) % 2 === 0;                            // strobe dots: 3 deg period, 2 rows
      col = lit ? (l < 0 ? '#8e9198' : '#6c6f76') : '#232427';
    } else if (d > 83) col = '#1c1c1f';
    else col = tone3(l, x, y, '#3b3c40', '#303135', '#26272a', -0.5, 0.5);         // the mat
    put(img, 0, x, y, col);
  }
  return img;
}

/* the disc: F px square, outer radius R, grooves from G0 out, label hole H.
   16 frames, 22.5 deg each: the sheen wedges and the label mark turn */
function record(F, R, G0, H, gaps) {
  const N = 16, img = sheet(F, F, N), c = F / 2;
  for (let f = 0; f < N; f++) {
    const rot = f * 360 / N;
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      const a = ang(dx, dy);
      let col = null;
      if (d > R) col = null;
      else if (d > R - 1) col = INK;
      else if (d > R - 3) col = l < -0.3 ? '#3c3c41' : l < 0.3 ? '#28282c' : '#1c1c1f';  // vinyl edge
      else if (d > G0) {
        const k = Math.floor(d);
        let even = k % 2 === 0;
        const gap = gaps.some(g => Math.abs(d - g) < 0.5);
        /* two sheen wedges (top-left / bottom-right at frame 0), turning */
        const w = Math.min(adist(a, 225 + rot), adist(a, 45 + rot));
        const sheen = w < 11 ? 2 : w < 17 ? 1 : 0;                                    // 1 = dithered seam
        const lit = sheen === 2 || (sheen === 1 && checker(x, y));
        if (gap) col = lit ? '#4a4a50' : '#2c2c30';
        else if (lit) col = even ? '#2e2e33' : '#3a3a40';
        else col = even ? '#141416' : '#1c1c1f';
      } else if (d > H + 1) col = '#0f0f11';                                          // run-out
      else if (d > H) col = INK;                                                      // label edge
      else {
        col = null;                                                                   // the label shows through
        if (d > H - 5 && d < H - 1.5 && adist(a, rot) < 9) col = '#00000066';         // printed mark
      }
      if (d < 2.3) col = d < 1 ? '#0a0a0c' : '#dfe1e6';                               // spindle
      put(img, f, x, y, col);
    }
  }
  return img;
}

/* tonearm: frame origin = deck (280, 16) CSS, pivot = deck (440, 60) */
const ARM = { ox: 280, oy: 16, px: 80, py: 22, w: 100, h: 158, angles: [-4, 20, 30], head: 121 };
function arm() {
  const img = sheet(ARM.w, ARM.h, 3);
  const heads = [];
  ARM.angles.forEach((deg, f) => {
    const th = deg * Math.PI / 180;
    const dir = [-Math.sin(th), Math.cos(th)];       // pivot → head
    const nrm = [Math.cos(th), Math.sin(th)];        // across the tube
    for (let y = 0; y < ARM.h; y++) for (let x = 0; x < ARM.w; x++) {
      const px = x + 0.5 - ARM.px, py = y + 0.5 - ARM.py;
      const u = px * dir[0] + py * dir[1];
      const v = px * nrm[0] + py * nrm[1];
      const d = Math.hypot(px, py);
      let col = null;
      /* tube */
      if (u > -4 && u < ARM.head) {
        if (Math.abs(v) <= 1.6) col = v < -0.55 ? '#f1f2f4' : v <= 0.55 ? '#c9ccd2' : '#8c8f97';
        else if (Math.abs(v) <= 2.6) col = INK;
      }
      /* counterweight behind the pivot */
      if (u >= -20 && u <= -4 && Math.abs(v) <= 6) {
        if (u < -19 || u > -5 || Math.abs(v) > 5) col = INK;
        else col = v < -2.5 ? '#d9dbe0' : v < 0.5 ? '#a9acb4' : v < 3 ? '#6c6f76' : '#4a4c52';
      }
      /* headshell + cartridge, a finger lift on the outside */
      if (u >= 110 && u <= 132 && v >= -6 && v <= 7.5) {
        if (u < 111 || u > 131 || v < -5 || v > 6.5) col = INK;
        else if (v < -3.5) col = '#55575d';
        else if (u > 127 && Math.abs(v) < 2) col = '#d4301f';
        else col = '#1d1d20';
      }
      if (u >= 113 && u <= 120 && v > 7.5 && v <= 10.5) col = (v > 9.5 || u < 114 || u > 119) ? INK : '#a9acb4';
      /* pivot cap on top */
      if (d <= 5.5) col = d <= 4.5 ? tone3(light(px, py, d), x, y, '#f1f2f4', '#c9ccd2', '#8c8f97', -0.3, 0.3) : INK;
      put(img, f, x, y, col);
    }
    /* head centre in deck CSS px, for skin.css .pl-head */
    const hu = 121, hv = 0.75;
    heads.push([ARM.angles[f], ARM.ox + 2 * (ARM.px + hu * dir[0] + hv * nrm[0]), ARM.oy + 2 * (ARM.py + hu * dir[1] + hv * nrm[1])]);
  });
  return { img, heads };
}

/* tonearm base */
function pivot() {
  const F = 32, img = sheet(F, F, 1), c = F / 2;
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
    let col = null;
    if (d > 16) col = null;
    else if (d > 15) col = INK;
    else if (d > 10) col = tone3(l, x, y, '#5a5c63', '#3a3b40', '#232427');
    else if (d > 9) col = INK;
    else col = tone3(l, x, y, '#e2e4e8', '#a9acb4', '#6c6f76', -0.3, 0.3);
    put(img, 0, x, y, col);
  }
  return img;
}

/* the 45's volume rim: 20 segments over 270 deg, clockwise from bottom-left */
function arc() {
  const F = 100, N = 21, img = sheet(F, F, N, 2), c = F / 2, SEG = 270 / 20;
  for (let row = 0; row < 2; row++) for (let f = 0; f < N; f++) {
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy);
      if (d > 49.5 || d <= 45) continue;
      /* sweep: 0 at bottom-left (screen angle 135), clockwise */
      const s = ((ang(dx, dy) - 135) % 360 + 360) % 360;
      if (s > 270) continue;
      let col;
      if (d <= 46 || d > 48.8) col = INK;
      else if (s % SEG < 2.2 || s > 269) col = INK;                       // segment gaps
      else if (Math.floor(s / SEG) < f) col = row ? (d > 47.4 ? '#6c6f76' : '#9a9da5') : (d > 47.4 ? '#d0901c' : '#ffb648');
      else col = '#2c2d31';
      put(img, f, x, y, col, row);
    }
  }
  return img;
}

/* the disc in a sleeve's corner: black at three alphas so it tints any colour */
function sleeveDisc() {
  const F = 28, img = sheet(F, F, 1), c = F / 2;
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    let col = null;
    if (d > 14) col = null;
    else if (d > 13) col = '#00000099';
    else if (d > 5) col = Math.floor(d) % 2 ? '#00000073' : '#00000040';
    else if (d > 4) col = '#00000099';
    else if (d > 1.2) col = null;
    else col = '#00000099';
    put(img, 0, x, y, col);
  }
  return img;
}

/* plinth grain: nearly vertical bands, 4 flat tones, dithered seams, pores.
   Periodic in x (integer frequencies) and y (the drift), so it tiles. */
const WOOD = {
  walnut: ['#8a5a33', '#6b4426', '#56351c', '#3f2613'],
  maple: ['#ecd2a0', '#d9b47e', '#c49a62', '#a97f4b'],
  smoke: ['#3c3c41', '#303034', '#27272a', '#1d1d20'],
};
function wood([hi, base, lo, dk]) {
  const W = 96, H = 48, img = sheet(W, H, 1);
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h ^ (h >>> 16)) / 4294967296; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const drift = Math.round(1.4 * Math.sin(2 * Math.PI * y / H + 2 * Math.PI * 2 * x / W));
    const xs = x + drift;
    const v = 0.55 * Math.sin(2 * Math.PI * 3 * xs / W) + 0.3 * Math.sin(2 * Math.PI * 7 * xs / W + 1.3) + 0.18 * Math.sin(2 * Math.PI * 17 * xs / W + 0.4);
    const s = 0.06;
    let col;
    if (v > 0.62 + s) col = hi;
    else if (v > 0.62 - s) col = checker(x, y) ? hi : base;
    else if (v > -0.12 + s) col = base;
    else if (v > -0.12 - s) col = checker(x, y) ? base : lo;
    else if (v > -0.58 + s) col = lo;
    else if (v > -0.58 - s) col = checker(x, y) ? lo : dk;
    else col = dk;
    /* pores: short vertical dashes in the darker bands */
    const px = ((xs % W) + W) % W;
    if (v < 0 && hash(px, Math.floor(y / 3)) < 0.035) col = dk;
    put(img, 0, x, y, col);
  }
  return img;
}

const files = {
  'platter.png': platter(),
  'record.png': record(162, 81, 34, 31, [44, 53, 64, 72]),
  'record45.png': record(100, 50, 34, 31, [41]),
  'pivot.png': pivot(),
  'arc.png': arc(),
  'sleeve-disc.png': sleeveDisc(),
};
const a = arm();
files['arm.png'] = a.img;
for (const [id, pal] of Object.entries(WOOD)) files[`wood-${id}.png`] = wood(pal);

let total = 0;
for (const [name, img] of Object.entries(files)) {
  const buf = png(img);
  total += buf.length;
  writeFileSync(OUT + name, buf);
  console.log(`${name.padEnd(16)} ${String(img.w).padStart(4)}x${img.h}  ${buf.length} B`);
}
console.log(`total ${total} B`);
for (const [deg, x, y] of a.heads) console.log(`arm ${String(deg).padStart(3)} deg: head centre deck (${x.toFixed(1)}, ${y.toFixed(1)})`);
