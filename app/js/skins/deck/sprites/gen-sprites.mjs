/* skins/deck/sprites/gen-sprites.mjs — writes DECK's pixel sprites.
   Run from anywhere:  node app/js/skins/deck/sprites/gen-sprites.mjs
   No dependencies: PNG bytes are built by hand (zlib from node:). Every
   sprite is drawn at ART resolution (1 art px = 2 CSS px); skin.css shows
   them at 2x with image-rendering: pixelated, so each art pixel lands on
   the skin's 2 px grid. Sheets are horizontal strips of equal frames.
   Colours are finish-independent (speaker cones, reels, VU faces and the
   knob are the same parts in SILVER and BLACK, as in DECK).
     cone-l.png  3 frames 82x82   left speaker cone, cap/rings 3 pulse sizes
     cone-r.png  3 frames 72x72   right speaker cone
     reel.png    8 frames 20x20   cassette spool, 60/8 = 7.5 deg per frame
     vu.png      9 frames 26x31   VU face + needle, -45..+45 deg
     knob.png   16 frames 40x40   volume knob, indicator -135..+135 deg
     mknob.png  16 frames 15x15   mini volume knob */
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
/* indexed PNG (colour type 3) with a tRNS entry for transparency: tiny files */
function png(img) {
  const pal = [null];                       // index 0 = transparent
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
const sheet = (fw, fh, n) => ({ w: fw * n, h: fh, fw, fh, px: new Array(fw * n * fh).fill(null) });
const put = (img, f, x, y, c) => { if (x >= 0 && y >= 0 && x < img.fw && y < img.fh) img.px[y * img.w + f * img.fw + x] = c; };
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
const segDist = (px, py, ax, ay, bx, by) => {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - ax - t * vx, py - ay - t * vy);
};

const INK = '#0a0a0c';

/* speaker cone: fixed surround, cone rings + dust cap grow 1 art px per frame */
function cone(F, R) {
  const img = sheet(F, F, 3);
  const c = F / 2;
  for (let f = 0; f < 3; f++) {
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      let col = null;
      const cap = Math.round(R * 0.24) + f;
      const r1 = Math.round((R - 6) * 0.78) + f, r2 = Math.round((R - 6) * 0.52) + f;
      if (d > R) col = null;
      else if (d > R - 1) col = INK;
      else if (d > R - 5) col = tone3(l, x, y, '#6a6d75', '#43454c', '#26272c');
      else if (d > R - 6) col = INK;
      else if (d > cap) {
        if (Math.abs(d - r1) < 0.5 || Math.abs(d - r2) < 0.5) col = l > 0.2 ? '#3a3c42' : '#2c2d33';
        else col = tone3(-l, x, y, '#24252a', '#1b1c20', '#141518', -0.5, 0.45);
      } else if (d > cap - 1) col = INK;
      else {
        col = tone3(l, x, y, '#7a7d85', '#4a4d55', '#2e3036', -0.3, 0.3);
        if (Math.hypot(dx + cap * 0.42, dy + cap * 0.42) < 1.6) col = '#b4b8bf';
      }
      put(img, f, x, y, col);
    }
  }
  return img;
}

/* cassette spool: brown tape pack, white hub ring, 6 teeth turning */
function reel() {
  const F = 20, img = sheet(F, F, 8), c = F / 2;
  for (let f = 0; f < 8; f++) {
    const rot = f * 7.5;
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      let col = null;
      if (d > 10) col = null;
      else if (d > 9.1) col = INK;
      else if (d > 6.6) col = tone3(l, x, y, '#86542c', '#5e3819', '#3c220e', -0.45, 0.45);
      else if (d > 5.8) col = INK;
      else if (d > 4.3) col = l > 0.35 ? '#a9adb5' : '#eef0f3';
      else if (d > 1.9) {
        const a = ((Math.atan2(dy, dx) * 180 / Math.PI - rot) % 60 + 60) % 60;
        col = (a < 13 || a > 47) ? '#eef0f3' : '#101012';
      } else col = '#101012';
      put(img, f, x, y, col);
    }
  }
  return img;
}

/* VU face: cream card, dark scale, red zone on the right, 1 px needle */
function vu() {
  const W = 26, H = 31, img = sheet(W, H, 9);
  const px = 13, py = 27.5;                     // pivot (continuous coords)
  for (let f = 0; f < 9; f++) {
    const th = (-45 + f * 90 / 8) * Math.PI / 180;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      const corner = (x === 0 || x === W - 1) && (y === 0 || y === H - 1);
      let col = corner ? null : edge ? '#2a2416' : y <= 2 ? '#fff8e2' : y >= 26 ? '#ddd0a0' : '#f4ecc8';
      if (!edge && y < 26) {
        const dx = x + 0.5 - px, dy = y + 0.5 - py, d = Math.hypot(dx, dy);
        const a = Math.atan2(dx, -dy) * 180 / Math.PI;          // 0 = straight up
        if (Math.abs(a) <= 47) {
          if (a >= 22 && d > 17 && d < 19.6) col = '#c8301e';      // red zone (2 px)
          else if (Math.abs(d - 18.3) < 0.55) col = '#3a3220';
        }
      }
      /* scale ticks: two pixels inward from the arc at -45..+45 step 15 */
      for (const t of [-45, -30, -15, 0, 15, 30, 45]) {
        const ta = t * Math.PI / 180;
        for (const rr of [15.6, 16.6]) {
          if (x === Math.floor(px + rr * Math.sin(ta)) && y === Math.floor(py - rr * Math.cos(ta))) col = t >= 22 ? '#c8301e' : '#3a3220';
        }
      }
      if (!edge && y < 29 && segDist(x + 0.5, y + 0.5, px, py, px + 21.5 * Math.sin(th), py - 21.5 * Math.cos(th)) < 0.62) col = '#17181b';
      if (!edge && Math.hypot(x + 0.5 - px, y + 0.5 - (py + 0.5)) < 3.1 && y >= 25) col = '#2a2416';
      put(img, f, x, y, col);
    }
  }
  return img;
}

/* volume knob: light dots around, dark skirt, stepped silver cap, red line */
function knob(F, big) {
  const img = sheet(F, F, 16), c = F / 2;
  const Rs = big ? 15 : 7.5, Rc = big ? 11 : 6.2;
  for (let f = 0; f < 16; f++) {
    const th = (-135 + f * 18) * Math.PI / 180;
    const ix = Math.sin(th), iy = -Math.cos(th);
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, d = Math.hypot(dx, dy), l = light(dx, dy, d);
      let col = null;
      if (d <= Rs) {
        if (d > Rs - 1) col = INK;
        else if (big && d > Rc + 1) col = tone3(l, x, y, '#a3a7b0', '#6c6f76', '#3e4046');
        else if (d > Rc) col = INK;
        else col = tone3(l, x, y, '#ffffff', '#d3d6dc', '#9a9ea7', -0.3, 0.3);
        if (d <= Rc && Math.hypot(dx + Rc * 0.45, dy + Rc * 0.45) < (big ? 1.7 : 0.9) && col !== INK) col = '#ffffff';
        const r0 = big ? 3.6 : 1.4, r1 = big ? Rc - 1.4 : Rc - 1.2;
        if (d <= Rc && segDist(x + 0.5, y + 0.5, c + ix * r0, c + iy * r0, c + ix * r1, c + iy * r1) < (big ? 0.95 : 0.72)) col = '#d4301f';
      }
      put(img, f, x, y, col);
    }
    /* scale: 11 single light pixels around the big knob */
    if (big) {
      for (let k = 0; k <= 10; k++) {
        const a = (-135 + k * 27) * Math.PI / 180;
        put(img, f, Math.floor(c + 18.5 * Math.sin(a)), Math.floor(c - 18.5 * Math.cos(a)), '#c9ccd2');
      }
    }
  }
  return img;
}

const files = {
  'cone-l.png': cone(82, 40),
  'cone-r.png': cone(72, 35),
  'reel.png': reel(),
  'vu.png': vu(),
  'knob.png': knob(40, true),
  'mknob.png': knob(15, false),
};
let total = 0;
for (const [name, img] of Object.entries(files)) {
  const buf = png(img);
  total += buf.length;
  writeFileSync(OUT + name, buf);
  console.log(`${name.padEnd(11)} ${String(img.w).padStart(4)}x${img.h}  ${buf.length} B`);
}
console.log(`total ${total} B`);
