/* skins/timber/sprites/gen-sprites.mjs — writes TIMBER's pixel sprites.
   Run from anywhere:  node app/js/skins/timber/sprites/gen-sprites.mjs
   No dependencies: PNG bytes are built by hand (zlib from node:), the same
   writer as DECK's. Every sprite is drawn at ART resolution (1 art px =
   2 CSS px); skin.css shows them at 2x with image-rendering: pixelated, so
   each art pixel lands on the skin's 2 px grid. Sheets are horizontal
   strips of equal frames. Per-finish files are palette swaps of one drawing.
     wood-<finish>.png   64x48  seamless cabinet tile: 4 flat tones, wavy
                                grain bands joined by a 1 px ordered dither
                                (bakelite: mottled swirl instead of grain)
     spk-<finish>.png   125x172 speaker panel: brass frame, basket-weave
                                cloth, the cone's shadow through the cloth
                                (dithered rim, surround ring, dust cap)
     eye.png       5 frames 17x17  magic eye: 0 dark (standby), 1-2 tuning
                                flicker, 3 closed ring (on air), 4 sliver
                                (no signal)
     knob.png     16 frames 36x36  ivory knob in a brass ring, ink indicator
                                -135..+135 deg (VOLUME and TUNING)
     mknob.png    16 frames 20x20  mini VOLUME knob */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./', import.meta.url));

/* ---------- PNG (indexed, tRNS for the transparent index 0) ---------- */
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
  const trns = Buffer.from(pal.map(c => (c ? 255 : 0)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- drawing ---------- */
const sheet = (fw, fh, n = 1) => ({ w: fw * n, h: fh, fw, fh, px: new Array(fw * n * fh).fill(null) });
const put = (img, f, x, y, c) => { if (x >= 0 && y >= 0 && x < img.fw && y < img.fh) img.px[y * img.w + f * img.fw + x] = c; };
const checker = (x, y) => ((x + y) & 1) === 0;
const light = (dx, dy, d) => (d ? (dx + dy) / (Math.SQRT2 * d) : 0);
function tone3(l, x, y, hi, mid, lo, a = -0.35, b = 0.35, seam = 0.1) {
  if (l < a - seam) return hi;
  if (l < a + seam) return checker(x, y) ? hi : mid;
  if (l < b - seam) return mid;
  if (l < b + seam) return checker(x, y) ? mid : lo;
  return lo;
}
const segDist = (px, py, ax, ay, bx, by) => {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - ax - t * vx, py - ay - t * vy);
};
const TAU = Math.PI * 2;

/* ---------- palettes (the finishes) ---------- */
const WOOD = {
  walnut: ['#8c5c32', '#74461f', '#5c3518', '#44260f'],
  teak: ['#bd8450', '#a56c3a', '#8a552b', '#6e411f'],
  bakelite: ['#4a3224', '#36241a', '#2a1b12', '#1e130c'],
};
/* cloth: 0 lightest … 4 darkest */
const CLOTH = {
  walnut: ['#c8aa70', '#b09258', '#927844', '#6c5830', '#4a3c20'],
  teak: ['#d4b880', '#bca066', '#9e8450', '#76623a', '#524428'],
  bakelite: ['#a49a86', '#8a806c', '#6e6656', '#504a3e', '#36322a'],
};
const BRASS = { hi: '#f4dc94', base: '#d8b464', lo: '#a8843c', dk: '#6e5220', out: '#2a1c08' };

/* wood: a seamless 64x48 tile. Grain = wavy bands (period 48 rows); the
   wave terms are periodic in x (64) and y (48), so the tile repeats. */
const GRAIN = (() => {
  // tone index per grain row (0 light, 1 base, 2 dark, 3 darkest)
  const s = '111111111001111111222111111100111111111233211111';
  return [...s].map(Number);
})();
function wood(finish) {
  const T = WOOD[finish];
  const img = sheet(64, 48);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) {
    let t;
    if (finish === 'bakelite') {
      const n = Math.sin(TAU * 2 * x / 64 + 1.6 * Math.sin(TAU * y / 48)) + Math.sin(TAU * 2 * y / 48 + 1.3 * Math.sin(TAU * x / 64));
      const lv = n < -1.1 ? 3 : n < -0.2 ? 2 : n < 1.2 ? 1 : 0;
      const lv2 = (n + 0.18) < -1.1 ? 3 : (n + 0.18) < -0.2 ? 2 : (n + 0.18) < 1.2 ? 1 : 0;
      t = lv === lv2 ? lv : (checker(x, y) ? lv : lv2);
    } else {
      const v = y + 1.8 * Math.sin(TAU * x / 64 + TAU * y / 48) + 0.9 * Math.sin(TAU * 3 * x / 64 + 1.3);
      const a = GRAIN[((Math.floor(v) % 48) + 48) % 48];
      const b = GRAIN[((Math.floor(v + 0.5) % 48) + 48) % 48];
      t = a === b ? a : (checker(x, y) ? a : b);
    }
    put(img, 0, x, y, T[t]);
  }
  return img;
}

/* speaker panel 125x172: stepped brass frame + cloth + cone shadow */
function speaker(finish) {
  const C = CLOTH[finish];
  const W = 125, H = 172;
  const img = sheet(W, H);
  const cx = 62.5, cy = 70;
  const R = 48, RING = 33, CAP = 13;
  /* stepped corner: rows 0/1 start 2/1 px in */
  const inside = (x, y, k) => {
    const ix = Math.min(x, W - 1 - x), iy = Math.min(y, H - 1 - y);
    if (ix < k || iy < k) return false;
    const a = ix - k, b = iy - k;
    return !((a === 0 && b <= 1) || (b === 0 && a <= 1));
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let col = null;
    if (!inside(x, y, 0)) col = null;
    else if (!inside(x, y, 1)) col = BRASS.out;
    else if (!inside(x, y, 3)) {
      /* brass bevel: lit top-left, shaded bottom-right */
      const top = y < 3 || x < 3;
      const bot = y > H - 4 || x > W - 4;
      col = top && !bot ? BRASS.hi : bot && !top ? BRASS.lo : BRASS.base;
    } else if (!inside(x, y, 4)) col = BRASS.dk;
    else {
      /* basket weave, 3x3 art cells */
      const x3 = (x - 4) % 3, y3 = (y - 4) % 3;
      const cell = (((x - 4) / 3 | 0) + ((y - 4) / 3 | 0)) & 1;
      let lv = x3 === 2 && y3 === 2 ? 3 : (x3 === 2 || y3 === 2) ? 2 : cell ? 0 : 1;
      /* the cone behind the cloth */
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      let sh = 0;
      if (d < R - 1) sh = 1;
      else if (d < R + 1) sh = checker(x, y) ? 1 : 0;            // dithered rim
      if (d < R - 3 && d > RING + 1) sh = l < -0.55 ? (checker(x, y) ? 1 : 0) : l > 0.45 ? 2 : 1;
      if (Math.abs(d - RING) < 0.8) sh = 2;                       // surround ring
      if (d < RING - 1 && d > CAP + 1) sh = l > 0.5 ? (checker(x, y) ? 2 : 1) : 1;
      if (d <= CAP + 1) sh = checker(x, y) && d > CAP ? 1 : 2;   // dust cap
      if (d <= CAP - 2) sh = l < -0.4 ? 1 : 2;
      /* shadow under the badge strip: none (badge sits on plain cloth) */
      lv = Math.min(4, lv + sh);
      col = C[lv];
    }
    put(img, 0, x, y, col);
  }
  /* four screws in the frame */
  for (const [sx, sy] of [[6, 6], [W - 8, 6], [6, H - 8], [W - 8, H - 8]]) {
    put(img, 0, sx, sy, BRASS.hi); put(img, 0, sx + 1, sy, BRASS.base);
    put(img, 0, sx, sy + 1, BRASS.base); put(img, 0, sx + 1, sy + 1, BRASS.dk);
  }
  return img;
}

/* magic eye: 17x17, 5 frames */
function eye() {
  const F = 17, img = sheet(F, F, 5), c = F / 2;
  const INK = '#24160a', DARK = '#0c2a10', DEEP = '#06140a', GLOW = '#5dff7a', MID = '#2fb84a', DIM = '#16401c';
  /* lit sector per frame: angle from straight DOWN, lit when lo <= a <= 360-lo */
  const LO = [null, 110, 128, 8, null];
  for (let f = 0; f < 5; f++) {
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy);
      let col = null;
      if (d > 8.5) col = null;
      else if (d > 7.3) col = INK;
      else if (d < 3) col = d < 2 ? DEEP : INK;
      else {
        const a = ((Math.atan2(dx, dy) * 180 / Math.PI) + 360) % 360;   // 0 = down
        let lit = false;
        if (LO[f] !== null) lit = a >= LO[f] && a <= 360 - LO[f];
        if (f === 4) lit = Math.abs(dx) < 1.1 && dy < 0;               // the sliver
        if (f === 0) col = checker(x, y) && d > 5 ? DIM : DARK;
        else if (lit) col = d > 6 ? MID : GLOW;
        else col = DARK;
      }
      put(img, f, x, y, col);
    }
  }
  return img;
}

/* ivory knob in a brass ring with an ink indicator, 16 positions */
function knob(F, big) {
  const img = sheet(F, F, 16), c = F / 2;
  const Rb = big ? 17.5 : 9.6, Ri = big ? 14.6 : 7.8;
  for (let f = 0; f < 16; f++) {
    const th = (-135 + f * 18) * Math.PI / 180;
    const ix = Math.sin(th), iy = -Math.cos(th);
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      let col = null;
      if (d <= Rb) {
        if (d > Rb - 1) col = BRASS.out;
        else if (d > Ri + 1) col = tone3(l, x, y, BRASS.hi, BRASS.base, BRASS.lo);
        else if (d > Ri) col = '#2a1a0c';
        else {
          col = tone3(l, x, y, '#fffbe8', '#efe3c4', '#c4b282', -0.45, 0.4);
          /* fluted skirt: a darker ring 2 px inside the edge */
          if (big && d > Ri - 2.2 && d <= Ri - 1.2) col = l > 0 ? '#b09e6e' : '#d8c898';
          if (Math.hypot(dx + Ri * 0.42, dy + Ri * 0.42) < (big ? 1.8 : 1)) col = '#ffffff';
        }
        const r0 = big ? 3.2 : 1.2, r1 = big ? Ri - 2.6 : Ri - 1.4;
        if (d <= Ri && segDist(x + 0.5, y + 0.5, c + ix * r0, c + iy * r0, c + ix * r1, c + iy * r1) < (big ? 0.95 : 0.72)) col = '#24160a';
      }
      put(img, f, x, y, col);
    }
  }
  return img;
}

const files = {
  'wood-walnut.png': wood('walnut'),
  'wood-teak.png': wood('teak'),
  'wood-bakelite.png': wood('bakelite'),
  'spk-walnut.png': speaker('walnut'),
  'spk-teak.png': speaker('teak'),
  'spk-bakelite.png': speaker('bakelite'),
  'eye.png': eye(),
  'knob.png': knob(36, true),
  'mknob.png': knob(20, false),
};
let total = 0;
for (const [name, img] of Object.entries(files)) {
  const buf = png(img);
  total += buf.length;
  writeFileSync(OUT + name, buf);
  console.log(`${name.padEnd(18)} ${String(img.w).padStart(4)}x${img.h}  ${buf.length} B`);
}
console.log(`total ${total} B`);
