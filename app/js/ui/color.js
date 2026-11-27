/* ui/color.js — generated station-label colours (SKIN-CONTRACT §5.10).
   hashColor(uuid) → { bg, fg }: a stable sleeve colour picked from a curated
   palette by a hash of the station id, with the text colour (near-black or
   near-white) chosen for the higher WCAG 2.x contrast; every pair is checked
   at load to be ≥ 4.5:1 (a pair that is not falls back to pure #000/#fff).
   Pure: no DOM. */

const DARK = '#141414';
const LIGHT = '#f6f3ec';

/* 16 record-sleeve colours: saturated, clearly light or clearly dark */
const SLEEVES = [
  '#b03a2e', '#e67e22', '#f1c40f', '#2e7d32',
  '#1565c0', '#6a1b9a', '#ad1457', '#00695c',
  '#f4a6b8', '#9ccc65', '#80deea', '#ffd180',
  '#3e2723', '#263238', '#b0bec5', '#5d4037',
];

function channel(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** relative luminance of '#rrggbb' */
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio of two '#rrggbb' colours (1..21) */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function pairFor(bg) {
  const d = contrast(bg, DARK);
  const l = contrast(bg, LIGHT);
  let fg = d >= l ? DARK : LIGHT;
  if (Math.max(d, l) < 4.5) fg = luminance(bg) > 0.179 ? '#000000' : '#ffffff';
  return Object.freeze({ bg, fg });
}

export const PALETTE = Object.freeze(SLEEVES.map(pairFor));

/* FNV-1a 32-bit over the UTF-16 code units */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** stable { bg, fg } for a station id (any value; coerced to a string) */
export function hashColor(uuid) {
  const p = PALETTE[fnv1a(String(uuid ?? '')) % PALETTE.length];
  return { bg: p.bg, fg: p.fg };
}
