/* Generates a pixel-art radio icon (32x32 grid scaled to 1024x1024 PNG)
   with zero dependencies — enough PNG spec to feed `tauri icon`. */
'use strict';
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const GRID = 32;   // 32x32 cells
const SCALE = 32;  // each cell = 32px  ->  1024x1024
const W = GRID * SCALE;
const H = GRID * SCALE;

const cells = new Map(); // key: y*GRID+x -> '#rrggbb'
const px = (x, y, c) => { if (x >= 0 && y >= 0 && x < GRID && y < GRID) cells.set(y * GRID + x, c); };
const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };
const disc = (cx, cy, r, c) => {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r + 0.5) px(x, y, c);
    }
};

const C = {
  outline: '#101318', body: '#2b3038', bodyHi: '#3d444e',
  screen: '#0a1f0e', green: '#4ade80', greenDim: '#1c7c39',
  inset: '#171a20', dot: '#454e5c', knob: '#d8d4c8', knobDark: '#6f6c60',
  amber: '#ffb000', red: '#ff4b3e', steel: '#87916e',
};

/* antenna */
for (let i = 0; i <= 7; i++) { px(25 - i, 1 + i, C.steel); px(26 - i, 1 + i, C.steel); }
px(25, 0, C.amber); px(26, 0, C.amber);

/* body shell */
rect(2, 9, 28, 20, C.body);
rect(2, 9, 28, 1, C.outline);
rect(2, 28, 28, 1, C.outline);
rect(2, 9, 1, 20, C.outline);
rect(29, 9, 1, 20, C.outline);
rect(3, 10, 26, 1, C.bodyHi);
rect(4, 29, 3, 2, C.outline);
rect(25, 29, 3, 2, C.outline);

/* screen + waveform */
rect(4, 12, 12, 10, C.screen);
rect(4, 12, 12, 1, C.outline); rect(4, 21, 12, 1, C.outline);
rect(4, 12, 1, 10, C.outline); rect(15, 12, 1, 10, C.outline);
for (let t = 0; t < 9; t++) {
  const wv = Math.round(2 * Math.sin(t / 1.6));
  px(6 + t, 16 + wv, C.green);
  px(6 + t, 17 + wv, C.greenDim);
}

/* speaker grille */
rect(18, 12, 10, 10, C.inset);
rect(18, 12, 10, 1, C.outline); rect(18, 21, 10, 1, C.outline);
rect(18, 12, 1, 10, C.outline); rect(27, 12, 1, 10, C.outline);
for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) px(20 + i * 2, 14 + j * 2, C.dot);

/* knobs, LED, vents */
disc(8, 25.5, 2.6, C.knob);
px(8, 23, C.knobDark);
disc(17, 25.5, 2.2, C.knob);
px(28, 11, C.red);
px(20, 26, C.dot); px(22, 26, C.dot); px(24, 26, C.dot);

/* ---- rasterize to RGBA scanlines ---- */
const raw = Buffer.alloc(H * (W * 4 + 1));
let o = 0;
for (let y = 0; y < H; y++) {
  raw[o++] = 0; // filter: none
  const gy = (y / SCALE) | 0;
  for (let x = 0; x < W; x++) {
    const c = cells.get(gy * GRID + ((x / SCALE) | 0));
    if (c) {
      raw[o++] = parseInt(c.slice(1, 3), 16);
      raw[o++] = parseInt(c.slice(3, 5), 16);
      raw[o++] = parseInt(c.slice(5, 7), 16);
      raw[o++] = 255;
    } else { o += 4; } // transparent, already zeroed
  }
}

/* ---- minimal PNG writer ---- */
const table = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = buf => {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;  // bit depth
ihdr[9] = 6;  // color type: RGBA

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = path.join(__dirname, '..', 'src-tauri', 'gen', 'icon-source.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out, (png.length / 1024).toFixed(1) + ' KB');
