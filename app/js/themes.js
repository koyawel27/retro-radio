/* themes.js — THE single source of truth for every skin.
   CONTRACT: each entry in THEMES provides ALL variables in PALETTE_KEYS below
   (short names, no "--" prefix). At boot, injectThemeStyles() generates a
   <style id="theme-vars"> with one body[data-theme="..."] rule per skin, and
   that generated sheet is what actually themes the app at runtime.
   style.css keeps ONLY the crt values in :root as a first-paint fallback
   (module scripts run after first paint) — if you edit crt here, mirror it
   there or boot will briefly flash the old palette. To add a skin: append one
   entry here + nothing else. */

import { $ } from './dom.js';
import { store, load, save, LS } from './state.js';

export const PALETTE_KEYS = [
  'bg', 'panel', 'panel-2', 'hover-bg', 'edge', 'ink',
  'text', 'text-dim', 'faint', 'text-strong', 'title',
  'head-a', 'head-b', 'foot-bg', 'led-off', 'glow',
  'lcd-bg-a', 'lcd-bg-b', 'lcd-fg', 'lcd-dim', 'lcd-err', 'lcd-frame', 'lcd-glow',
  'accent', 'accent-contrast', 'red', 'red-glow',
  'plastic', 'plastic-hi', 'plastic-lo', 'btn-text',
  'primary-bg', 'primary-text', 'playing-bg', 'playing-text', 'tab-bg',
  'field-bg', 'field-edge', 'field-text', 'placeholder',
  'row-active-bg', 'active-bar', 'scanline', 'flicker-c', 'heart-hover',
  'lg-out', 'lg-scr', 'lg-on', 'lg-spk', 'lg-knob', 'lg-ant', 'lg-tip',
  /* material keys (Phase 2): only the owning material uses each group,
     but every entry defines them all — validation throws otherwise */
  'meter',                                   // fader level / VU zone color
  'pKey', 'pText',                           // piano key face + label
  'mBase', 'mLine', 'mKey', 'mKeyHi', 'mText', 'mEdge', 'mEngrave', // machined metal
  'vfdA', 'vfdB', 'vfdFg', 'vfdDim',         // VFD display glass
];

/* one of: moulded (bevelled plastic) | machined (brushed metal + VFD) |
   piano (cassette-deck keys) — drives body[data-material] CSS + bars */
export const MATERIALS = ['moulded', 'machined', 'piano'];

/* sw = [dark, bright] swatch colors shown on the header skin buttons */
export const THEMES = [
  {
    id: 'crt', label: 'CRT GREEN', material: 'moulded', sw: ['#161a10', '#3dff6e'],
    v: {
      bg: '#0b0d09', panel: '#181c14', 'panel-2': '#212619', 'hover-bg': '#2a3020', edge: '#343b28', ink: '#0a0c08',
      text: '#c6cfb2', 'text-dim': '#a3ac88', faint: '#87916e', 'text-strong': '#e4ead3', title: '#e8ecd8',
      'head-a': '#232819', 'head-b': '#161a10', 'foot-bg': '#12150d', 'led-off': '#4a5140', glow: 'rgba(61,255,110,0.8)',
      'lcd-bg-a': '#0d2410', 'lcd-bg-b': '#071808', 'lcd-fg': '#3dff6e', 'lcd-dim': '#34b05a', 'lcd-err': '#ff4b3e', 'lcd-frame': '#123c1c', 'lcd-glow': 'rgba(61,255,110,0.75)',
      accent: '#ffb000', 'accent-contrast': '#221800', red: '#ff4b3e', 'red-glow': 'rgba(255,75,62,0.7)',
      plastic: '#3c4234', 'plastic-hi': 'rgba(255,255,255,0.16)', 'plastic-lo': 'rgba(0,0,0,0.55)', 'btn-text': '#e6e9d8',
      'primary-bg': '#b93a2c', 'primary-text': '#fff3e6', 'playing-bg': '#2c7a3f', 'playing-text': '#eaffe9', 'tab-bg': '#20241a',
      'field-bg': '#0c0e0a', 'field-edge': '#3a4130', 'field-text': '#e6ecd8', placeholder: '#5a6349',
      'row-active-bg': '#10240e', 'active-bar': '#3dff6e', scanline: 'rgba(0,0,0,0.2)', 'flicker-c': 'rgba(140,255,160,0.025)', 'heart-hover': '#a06b62',
      'lg-out': '#0e1114', 'lg-scr': '#123c1c', 'lg-on': '#3dff6e', 'lg-spk': '#3c4234', 'lg-knob': '#d8d4c8', 'lg-ant': '#87916e', 'lg-tip': '#ffb000',
      meter: '#3dff6e', pKey: '#f4f0dc', pText: '#1a1408',
      mBase: '#3c4234', mLine: 'rgba(255,255,255,0.06)', mKey: '#4a5140', mKeyHi: '#6a735a', mText: '#e6e9d8', mEdge: '#0a0c08', mEngrave: '#0a0c08',
      vfdA: '#0d2410', vfdB: '#071808', vfdFg: '#3dff6e', vfdDim: '#34b05a',
    },
  },
  {
    id: 'walnut', label: 'WALNUT', material: 'machined', sw: ['#4a2f1d', '#d8a04c'],
    v: {
      bg: '#2a1a10', panel: '#4a2f1d', 'panel-2': '#563a24', 'hover-bg': '#63452a', edge: '#7a5232', ink: '#1a0f08',
      text: '#f0e2cc', 'text-dim': '#d6bd9a', faint: '#c8ab88', 'text-strong': '#f8ecd8', title: '#f8ecd8',
      'head-a': '#5a3d26', 'head-b': '#452c1a', 'foot-bg': '#3a2415', 'led-off': '#8a6d50', glow: 'rgba(255,217,138,0.8)',
      // machined skin: the LCD is a dark-glass VFD (amber), not the old cream panel
      'lcd-bg-a': '#1c1206', 'lcd-bg-b': '#120c04', 'lcd-fg': '#ffd98a', 'lcd-dim': '#b8936a', 'lcd-err': '#ff6a52', 'lcd-frame': '#6a452a', 'lcd-glow': 'rgba(255,217,138,0.5)',
      accent: '#c8901c', 'accent-contrast': '#241300', red: '#b8352a', 'red-glow': 'rgba(216,90,60,0.7)',
      plastic: '#6a452a', 'plastic-hi': 'rgba(255,235,200,0.22)', 'plastic-lo': 'rgba(40,15,5,0.5)', 'btn-text': '#f8ecd8',
      'primary-bg': '#a62d22', 'primary-text': '#fff0e0', 'playing-bg': '#3f7a44', 'playing-text': '#eafff0', 'tab-bg': '#503422',
      'field-bg': '#2e1c0f', 'field-edge': '#7a5232', 'field-text': '#f0e2cc', placeholder: '#8a6d50',
      'row-active-bg': '#2e1c0f', 'active-bar': '#ffd98a', scanline: 'rgba(30,10,0,0.16)', 'flicker-c': 'rgba(255,200,120,0.03)', 'heart-hover': '#d88a5a',
      'lg-out': '#1a0f08', 'lg-scr': '#c8a468', 'lg-on': '#7a4a20', 'lg-spk': '#8a5c34', 'lg-knob': '#e8d0a0', 'lg-ant': '#b89a78', 'lg-tip': '#c8901c',
      meter: '#ffd98a', pKey: '#f2e2be', pText: '#241300',
      mBase: '#6a452a', mLine: 'rgba(255,235,200,0.09)', mKey: '#7a5232', mKeyHi: '#b08a58', mText: '#f8ecd8', mEdge: '#160c04', mEngrave: '#2a180c',
      vfdA: '#1c1206', vfdB: '#120c04', vfdFg: '#ffd98a', vfdDim: '#b8936a',
    },
  },
  {
    id: 'field', label: 'FIELD', material: 'moulded', sw: ['#4c5c26', '#ffaa00'],
    v: {
      bg: '#3a4520', panel: '#4c5c26', 'panel-2': '#3e4c1f', 'hover-bg': '#5a6c30', edge: '#2c3a14', ink: '#141a08',
      text: '#e8ecd0', 'text-dim': '#d3dca8', faint: '#ccd6a4', 'text-strong': '#f4f8dc', title: '#f4f8dc',
      'head-a': '#5a6c30', 'head-b': '#46521f', 'foot-bg': '#333f18', 'led-off': '#7a8752', glow: 'rgba(255,170,0,0.8)',
      'lcd-bg-a': '#2a1c04', 'lcd-bg-b': '#1c1202', 'lcd-fg': '#ffaa00', 'lcd-dim': '#b8860b', 'lcd-err': '#ff6a4d', 'lcd-frame': '#b87a10', 'lcd-glow': 'rgba(255,170,0,0.55)',
      accent: '#ffaa00', 'accent-contrast': '#241300', red: '#d84a30', 'red-glow': 'rgba(216,74,48,0.7)',
      plastic: '#627232', 'plastic-hi': 'rgba(240,255,200,0.2)', 'plastic-lo': 'rgba(20,30,5,0.55)', 'btn-text': '#f4f8dc',
      'primary-bg': '#b03a20', 'primary-text': '#ffe8d8', 'playing-bg': '#4a7a30', 'playing-text': '#f0ffe0', 'tab-bg': '#46521f',
      'field-bg': '#26300f', 'field-edge': '#6a7a3a', 'field-text': '#e8ecd0', placeholder: '#7a8752',
      'row-active-bg': '#26300f', 'active-bar': '#ffaa00', scanline: 'rgba(10,20,0,0.2)', 'flicker-c': 'rgba(255,180,60,0.03)', 'heart-hover': '#d88a5a',
      'lg-out': '#141a08', 'lg-scr': '#3a2a08', 'lg-on': '#ffaa00', 'lg-spk': '#6a7a3a', 'lg-knob': '#d8d8c0', 'lg-ant': '#a8b478', 'lg-tip': '#ffaa00',
      meter: '#ffaa00', pKey: '#f4f8dc', pText: '#141a08',
      mBase: '#6a7a3a', mLine: 'rgba(240,255,200,0.08)', mKey: '#7a8a46', mKeyHi: '#aabf78', mText: '#f4f8dc', mEdge: '#141a08', mEngrave: '#141a08',
      vfdA: '#2a1c04', vfdB: '#1c1202', vfdFg: '#ffaa00', vfdDim: '#b8860b',
    },
  },
  {
    id: 'sunset', label: 'SUNSET', material: 'machined', sw: ['#8a4c22', '#7fffd0'],
    v: {
      bg: '#40260f', panel: '#6e3a17', 'panel-2': '#744018', 'hover-bg': '#96551f', edge: '#5a3012', ink: '#241203',
      text: '#ffe8cc', 'text-dim': '#f2cba0', faint: '#e6b98e', 'text-strong': '#fff2dc', title: '#fff2dc',
      'head-a': '#96551f', 'head-b': '#7a4215', 'foot-bg': '#4a2a10', 'led-off': '#96683c', glow: 'rgba(127,255,208,0.7)',
      'lcd-bg-a': '#0d4038', 'lcd-bg-b': '#082e28', 'lcd-fg': '#7fffd0', 'lcd-dim': '#5cc4a4', 'lcd-err': '#ff7a60', 'lcd-frame': '#14584c', 'lcd-glow': 'rgba(127,255,208,0.6)',
      accent: '#ffb040', 'accent-contrast': '#2a1200', red: '#d8402a', 'red-glow': 'rgba(216,64,42,0.7)',
      plastic: '#a05a28', 'plastic-hi': 'rgba(255,220,170,0.25)', 'plastic-lo': 'rgba(60,20,5,0.5)', 'btn-text': '#fff2dc',
      'primary-bg': '#c23a20', 'primary-text': '#fff0e0', 'playing-bg': '#1a7a5c', 'playing-text': '#e0fff4', 'tab-bg': '#7a4215',
      'field-bg': '#341c08', 'field-edge': '#a06430', 'field-text': '#ffe8cc', placeholder: '#96683c',
      'row-active-bg': '#3a1e08', 'active-bar': '#7fffd0', scanline: 'rgba(40,10,0,0.18)', 'flicker-c': 'rgba(255,160,80,0.03)', 'heart-hover': '#ffb090',
      'lg-out': '#241203', 'lg-scr': '#0d4038', 'lg-on': '#7fffd0', 'lg-spk': '#a05a28', 'lg-knob': '#e8c890', 'lg-ant': '#c89868', 'lg-tip': '#ffb040',
      meter: '#7fffd0', pKey: '#ffe8cc', pText: '#2a1200',
      mBase: '#744018', mLine: 'rgba(255,200,150,0.09)', mKey: '#8a4c22', mKeyHi: '#c87838', mText: '#ffe8cc', mEdge: '#241203', mEngrave: '#33180a',
      vfdA: '#0d4038', vfdB: '#082e28', vfdFg: '#7fffd0', vfdDim: '#5cc4a4',
    },
  },
  {
    id: 'boombox', label: 'BOOMBOX', material: 'piano', sw: ['#f0b428', '#d8402a'],
    v: {
      bg: '#4e9a98', panel: '#f0b428', 'panel-2': '#d89c18', 'hover-bg': '#f8c438', edge: '#b07808', ink: '#1a1408',
      text: '#1a1408', 'text-dim': '#241c06', faint: '#463a12', 'text-strong': '#2e2608', title: '#2b2308',
      'head-a': '#f0c030', 'head-b': '#dca418', 'foot-bg': '#c89010', 'led-off': '#8a7838', glow: 'rgba(216,64,42,0.8)',
      'lcd-bg-a': '#f4f0dc', 'lcd-bg-b': '#e0dab8', 'lcd-fg': '#3a3220', 'lcd-dim': '#3e3624', 'lcd-err': '#741206', 'lcd-frame': '#a89858', 'lcd-glow': 'rgba(255,255,220,0.4)',
      accent: '#c0341f', 'accent-contrast': '#fff0e8', red: '#d8402a', 'red-glow': 'rgba(216,64,42,0.7)',
      plastic: '#c89410', 'plastic-hi': 'rgba(255,255,220,0.5)', 'plastic-lo': 'rgba(90,60,0,0.4)', 'btn-text': '#1a1408',
      'primary-bg': '#c0341f', 'primary-text': '#fff0e8', 'playing-bg': '#33784a', 'playing-text': '#eafff0', 'tab-bg': '#d89c18',
      'field-bg': '#f8f4e0', 'field-edge': '#8a7838', 'field-text': '#332a10', placeholder: '#8a8058',
      'row-active-bg': '#ffe680', 'active-bar': '#a82410', scanline: 'rgba(40,30,0,0.05)', 'flicker-c': 'rgba(255,255,180,0.02)', 'heart-hover': '#b02010',
      'lg-out': '#1a1408', 'lg-scr': '#f8f4e0', 'lg-on': '#d8402a', 'lg-spk': '#8a8058', 'lg-knob': '#e8e0c0', 'lg-ant': '#6a5a20', 'lg-tip': '#d8402a',
      meter: '#3a8a4a', pKey: '#f8f4e0', pText: '#1a1408',
      mBase: '#c89410', mLine: 'rgba(0,0,0,0.08)', mKey: '#d89c18', mKeyHi: '#ffe680', mText: '#332a10', mEdge: '#1a1408', mEngrave: '#6a5c24',
      vfdA: '#f4f0dc', vfdB: '#e0dab8', vfdFg: '#3a3220', vfdDim: '#645b3b',
    },
  },
  {
    // amber phosphor terminal: black glass, warm orange glow
    id: 'amber', label: 'AMBER', material: 'moulded', sw: ['#1a1208', '#ffb000'],
    v: {
      bg: '#0d0904', panel: '#1c140a', 'panel-2': '#241a0d', 'hover-bg': '#302311', edge: '#3d2d16', ink: '#080502',
      text: '#e8cfa4', 'text-dim': '#c8aa7c', faint: '#a88c62', 'text-strong': '#f6e4c4', title: '#f8e8cc',
      'head-a': '#261b0e', 'head-b': '#1a1208', 'foot-bg': '#140e06', 'led-off': '#54412a', glow: 'rgba(255,176,0,0.8)',
      'lcd-bg-a': '#1e1404', 'lcd-bg-b': '#120c02', 'lcd-fg': '#ffb000', 'lcd-dim': '#c08418', 'lcd-err': '#ff5a3c', 'lcd-frame': '#3c2808', 'lcd-glow': 'rgba(255,176,0,0.7)',
      accent: '#ffb000', 'accent-contrast': '#1e1200', red: '#ff5a3c', 'red-glow': 'rgba(255,90,60,0.7)',
      plastic: '#43331c', 'plastic-hi': 'rgba(255,230,180,0.16)', 'plastic-lo': 'rgba(0,0,0,0.55)', 'btn-text': '#f6e4c4',
      'primary-bg': '#b0401c', 'primary-text': '#fff0e0', 'playing-bg': '#8a5c08', 'playing-text': '#fff4dc', 'tab-bg': '#22180c',
      'field-bg': '#0c0803', 'field-edge': '#45331a', 'field-text': '#f6e4c4', placeholder: '#7a6240',
      'row-active-bg': '#241806', 'active-bar': '#ffb000', scanline: 'rgba(0,0,0,0.22)', 'flicker-c': 'rgba(255,190,90,0.025)', 'heart-hover': '#ff8a5c',
      'lg-out': '#0e0a04', 'lg-scr': '#3c2808', 'lg-on': '#ffb000', 'lg-spk': '#43331c', 'lg-knob': '#e0d0b0', 'lg-ant': '#a88c62', 'lg-tip': '#ffb000',
      meter: '#ffb000', pKey: '#f6e8cc', pText: '#1e1200',
      mBase: '#43331c', mLine: 'rgba(255,230,180,0.06)', mKey: '#54412a', mKeyHi: '#7a6240', mText: '#f6e4c4', mEdge: '#080502', mEngrave: '#080502',
      vfdA: '#1e1404', vfdB: '#120c02', vfdFg: '#ffb000', vfdDim: '#c08418',
    },
  },
  {
    // brushed-aluminium 80s cassette deck: piano keys, pale-blue backlit LCD
    id: 'silver', label: 'SILVER', material: 'piano', sw: ['#9aa2aa', '#5ad2ff'],
    v: {
      bg: '#9aa2aa', panel: '#b8c0c8', 'panel-2': '#aab2ba', 'hover-bg': '#c6ced6', edge: '#78808a', ink: '#14181c',
      text: '#14181c', 'text-dim': '#1a1f24', faint: '#20262c', 'text-strong': '#0a0d10', title: '#0a0d10',
      'head-a': '#c6ced6', 'head-b': '#aab2ba', 'foot-bg': '#a8b0b8', 'led-off': '#5c646c', glow: 'rgba(90,210,255,0.8)',
      'lcd-bg-a': '#dcf2fa', 'lcd-bg-b': '#c4e6f4', 'lcd-fg': '#062a40', 'lcd-dim': '#143c54', 'lcd-err': '#6e0e04', 'lcd-frame': '#4c5c68', 'lcd-glow': 'rgba(200,240,255,0.4)',
      accent: '#0e4a72', 'accent-contrast': '#f0f8ff', red: '#c0301c', 'red-glow': 'rgba(216,64,42,0.6)',
      plastic: '#ccd3da', 'plastic-hi': 'rgba(255,255,255,0.55)', 'plastic-lo': 'rgba(20,30,40,0.35)', 'btn-text': '#14181c',
      'primary-bg': '#b02c1c', 'primary-text': '#fff0ec', 'playing-bg': '#0e4a72', 'playing-text': '#f0f8ff', 'tab-bg': '#aab2ba',
      'field-bg': '#e4e8ec', 'field-edge': '#6c747c', 'field-text': '#14181c', placeholder: '#5c646c',
      'row-active-bg': '#d4e6f2', 'active-bar': '#0e4a72', scanline: 'rgba(0,10,20,0.06)', 'flicker-c': 'rgba(150,220,255,0.02)', 'heart-hover': '#c0301c',
      'lg-out': '#14181c', 'lg-scr': '#dcf2fa', 'lg-on': '#062a40', 'lg-spk': '#7c848c', 'lg-knob': '#e4e8ec', 'lg-ant': '#6c747c', 'lg-tip': '#0e4a72',
      meter: '#0e4a72', pKey: '#e4e8ec', pText: '#14181c',
      mBase: '#b8c0c8', mLine: 'rgba(255,255,255,0.22)', mKey: '#c6ced6', mKeyHi: '#dce2e8', mText: '#14181c', mEdge: '#14181c', mEngrave: '#4c545c',
      vfdA: '#dcf2fa', vfdB: '#c4e6f4', vfdFg: '#062a40', vfdDim: '#2a5470',
    },
  },
  {
    // 50s kitchen radio: mint body, cream keys, cherry accent
    id: 'mint', label: 'MINT', material: 'piano', sw: ['#8fd4b8', '#c8342a'],
    v: {
      bg: '#e8dcc0', panel: '#8fd4b8', 'panel-2': '#7cc4a6', 'hover-bg': '#a4e0c8', edge: '#4c9a7c', ink: '#10241c',
      text: '#0c201a', 'text-dim': '#14302a', faint: '#1e3c32', 'text-strong': '#081812', title: '#081812',
      'head-a': '#a0dcc4', 'head-b': '#86ccb0', 'foot-bg': '#74bc9e', 'led-off': '#4c8a70', glow: 'rgba(200,52,42,0.8)',
      'lcd-bg-a': '#f6f0dc', 'lcd-bg-b': '#e6dcbc', 'lcd-fg': '#2a2418', 'lcd-dim': '#4a4230', 'lcd-err': '#8a1408', 'lcd-frame': '#a89a70', 'lcd-glow': 'rgba(255,250,220,0.4)',
      accent: '#b02c22', 'accent-contrast': '#fff4ee', red: '#c8342a', 'red-glow': 'rgba(200,52,42,0.7)',
      plastic: '#78c0a2', 'plastic-hi': 'rgba(240,255,248,0.5)', 'plastic-lo': 'rgba(10,50,30,0.35)', 'btn-text': '#0c201a',
      'primary-bg': '#b02c22', 'primary-text': '#fff4ee', 'playing-bg': '#1e6a4c', 'playing-text': '#eefff6', 'tab-bg': '#7cc4a6',
      'field-bg': '#f8f4e4', 'field-edge': '#4c9a7c', 'field-text': '#10241c', placeholder: '#6a7a6a',
      'row-active-bg': '#d4f2e4', 'active-bar': '#a02418', scanline: 'rgba(0,30,20,0.05)', 'flicker-c': 'rgba(255,255,220,0.02)', 'heart-hover': '#a02418',
      'lg-out': '#10241c', 'lg-scr': '#f6f0dc', 'lg-on': '#c8342a', 'lg-spk': '#4c9a7c', 'lg-knob': '#f6f0dc', 'lg-ant': '#4c8a70', 'lg-tip': '#c8342a',
      meter: '#1e6a4c', pKey: '#f8f4e4', pText: '#10241c',
      mBase: '#78c0a2', mLine: 'rgba(0,0,0,0.08)', mKey: '#8fd4b8', mKeyHi: '#d4f2e4', mText: '#10241c', mEdge: '#10241c', mEngrave: '#3c7a60',
      vfdA: '#f6f0dc', vfdB: '#e6dcbc', vfdFg: '#2a2418', vfdDim: '#4a4230',
    },
  },
  {
    // synthwave: deep purple, magenta keys, cyan display
    id: 'neon', label: 'NEON', material: 'piano', sw: ['#2a0e44', '#ff3cc8'],
    v: {
      bg: '#12051e', panel: '#2a0e44', 'panel-2': '#33124f', 'hover-bg': '#40185f', edge: '#5a2680', ink: '#08020e',
      text: '#ecd8ff', 'text-dim': '#cbb0ea', faint: '#b294d6', 'text-strong': '#f8eeff', title: '#fff0ff',
      'head-a': '#361354', 'head-b': '#260c3e', 'foot-bg': '#1c0830', 'led-off': '#5a3a78', glow: 'rgba(255,60,200,0.8)',
      'lcd-bg-a': '#0a1a2c', 'lcd-bg-b': '#05101e', 'lcd-fg': '#3cf0ff', 'lcd-dim': '#28a8c0', 'lcd-err': '#ff5a7a', 'lcd-frame': '#5a1a70', 'lcd-glow': 'rgba(60,240,255,0.6)',
      accent: '#ff3cc8', 'accent-contrast': '#1e0418', red: '#ff4a6a', 'red-glow': 'rgba(255,74,106,0.7)',
      plastic: '#4a1c6c', 'plastic-hi': 'rgba(255,180,255,0.18)', 'plastic-lo': 'rgba(5,0,15,0.55)', 'btn-text': '#f8eeff',
      'primary-bg': '#c0168c', 'primary-text': '#fff0fa', 'playing-bg': '#0e7a8a', 'playing-text': '#eaffff', 'tab-bg': '#2e1048',
      'field-bg': '#14061f', 'field-edge': '#5a2680', 'field-text': '#ecd8ff', placeholder: '#7a5a98',
      'row-active-bg': '#3a0e4c', 'active-bar': '#3cf0ff', scanline: 'rgba(0,0,10,0.18)', 'flicker-c': 'rgba(255,120,255,0.025)', 'heart-hover': '#ff7ab0',
      'lg-out': '#08020e', 'lg-scr': '#0a1a2c', 'lg-on': '#3cf0ff', 'lg-spk': '#4a1c6c', 'lg-knob': '#ffb0f0', 'lg-ant': '#b294d6', 'lg-tip': '#ff3cc8',
      meter: '#3cf0ff', pKey: '#ffd8f4', pText: '#1e0418',
      mBase: '#4a1c6c', mLine: 'rgba(255,180,255,0.08)', mKey: '#5a2680', mKeyHi: '#8a4ab0', mText: '#f8eeff', mEdge: '#08020e', mEngrave: '#14061f',
      vfdA: '#0a1a2c', vfdB: '#05101e', vfdFg: '#3cf0ff', vfdDim: '#28a8c0',
    },
  },
  {
    // low-glare night mode: graphite metal, soft white display
    id: 'slate', label: 'SLATE', material: 'machined', sw: ['#26292d', '#c8ccd0'],
    v: {
      bg: '#141618', panel: '#26292d', 'panel-2': '#2d3035', 'hover-bg': '#363a40', edge: '#43474e', ink: '#0a0b0c',
      text: '#c4c8cc', 'text-dim': '#a2a7ac', faint: '#989ea4', 'text-strong': '#dcdfe2', title: '#e0e3e6',
      'head-a': '#2d3035', 'head-b': '#222428', 'foot-bg': '#1c1e21', 'led-off': '#4c5056', glow: 'rgba(200,204,208,0.6)',
      'lcd-bg-a': '#16181a', 'lcd-bg-b': '#0e1011', 'lcd-fg': '#c8ccd0', 'lcd-dim': '#8a9096', 'lcd-err': '#e8705c', 'lcd-frame': '#33373c', 'lcd-glow': 'rgba(200,204,208,0.35)',
      accent: '#d0a050', 'accent-contrast': '#1c1406', red: '#d8604c', 'red-glow': 'rgba(216,96,76,0.6)',
      plastic: '#3a3e44', 'plastic-hi': 'rgba(255,255,255,0.12)', 'plastic-lo': 'rgba(0,0,0,0.5)', 'btn-text': '#dcdfe2',
      'primary-bg': '#9a3a2c', 'primary-text': '#fff0ec', 'playing-bg': '#3c6a50', 'playing-text': '#eafff0', 'tab-bg': '#2a2d31',
      'field-bg': '#101213', 'field-edge': '#43474e', 'field-text': '#dcdfe2', placeholder: '#6a7076',
      'row-active-bg': '#30343a', 'active-bar': '#c8ccd0', scanline: 'rgba(0,0,0,0.14)', 'flicker-c': 'rgba(220,220,230,0.015)', 'heart-hover': '#d8806c',
      'lg-out': '#0a0b0c', 'lg-scr': '#16181a', 'lg-on': '#c8ccd0', 'lg-spk': '#3a3e44', 'lg-knob': '#c8ccd0', 'lg-ant': '#8c9298', 'lg-tip': '#d0a050',
      meter: '#c8ccd0', pKey: '#dcdfe2', pText: '#141618',
      mBase: '#3a3e44', mLine: 'rgba(255,255,255,0.05)', mKey: '#43474e', mKeyHi: '#62676e', mText: '#dcdfe2', mEdge: '#0a0b0c', mEngrave: '#0a0b0c',
      vfdA: '#16181a', vfdB: '#0e1011', vfdFg: '#c8ccd0', vfdDim: '#8a9096',
    },
  },
  {
    // secret sixth skin — locked until the Konami code (C10)
    id: 'gg', label: 'GAME KID', material: 'piano', sw: ['#0f380f', '#9bbc0f'],
    v: {
      bg: '#16210f', panel: '#2a3c1a', 'panel-2': '#32471e', 'hover-bg': '#3d5724', edge: '#4a6a2c', ink: '#0a1206',
      text: '#c8d8a0', 'text-dim': '#a3b880', faint: '#97b87c', 'text-strong': '#dce8b8', title: '#dce8b8',
      'head-a': '#3a5224', 'head-b': '#2a3c1a', 'foot-bg': '#223016', 'led-off': '#5a6c40', glow: 'rgba(156,196,32,0.7)',
      'lcd-bg-a': '#a8c818', 'lcd-bg-b': '#98b814', 'lcd-fg': '#041804', 'lcd-dim': '#061a06', 'lcd-err': '#400c04', 'lcd-frame': '#5a7c1c', 'lcd-glow': 'rgba(140,180,30,0.45)',
      accent: '#9ccc20', 'accent-contrast': '#1a2a08', red: '#d84a30', 'red-glow': 'rgba(216,74,48,0.6)',
      plastic: '#3c5424', 'plastic-hi': 'rgba(220,240,180,0.18)', 'plastic-lo': 'rgba(10,25,5,0.55)', 'btn-text': '#e2eec4',
      'primary-bg': '#9ccc20', 'primary-text': '#0f380f', 'playing-bg': '#4a7a30', 'playing-text': '#f0ffe0', 'tab-bg': '#2c401a',
      'field-bg': '#203014', 'field-edge': '#4a6a2c', 'field-text': '#c8d8a0', placeholder: '#6a7c4e',
      'row-active-bg': '#33481c', 'active-bar': '#9ccc20', scanline: 'rgba(10,25,5,0.08)', 'flicker-c': 'rgba(180,220,80,0.02)', 'heart-hover': '#c08a6a',
      'lg-out': '#0a1206', 'lg-scr': '#8aac0c', 'lg-on': '#0f380f', 'lg-spk': '#3c5424', 'lg-knob': '#c8d8a0', 'lg-ant': '#94a870', 'lg-tip': '#9ccc20',
      meter: '#4a7a30', pKey: '#dce8a8', pText: '#0f380f',
      mBase: '#3c5424', mLine: 'rgba(220,240,180,0.08)', mKey: '#4a6a2c', mKeyHi: '#7ca410', mText: '#e2eec4', mEdge: '#0a1206', mEngrave: '#16320e',
      vfdA: '#9abc10', vfdB: '#8aac0c', vfdFg: '#0f380f', vfdDim: '#163a16',
    },
  },
];

function themeCSS(t) {
  const body = PALETTE_KEYS.map(k => `--${k}:${t.v[k]};`).join('');
  return `body[data-theme="${t.id}"]{${body}}`;
}

/* idempotent: replaces the sheet if called again */
export function injectThemeStyles() {
  for (const t of THEMES) {
    if (!MATERIALS.includes(t.material)) throw new Error(`theme "${t.id}" has invalid material "${t.material}"`);
    for (const k of PALETTE_KEYS) {
      if (!(k in t.v)) throw new Error(`theme "${t.id}" is missing palette key "${k}"`);
    }
  }
  let sheet = document.getElementById('theme-vars');
  if (!sheet) {
    sheet = document.createElement('style');
    sheet.id = 'theme-vars';
    document.head.appendChild(sheet);
  }
  sheet.textContent = THEMES.map(themeCSS).join('\n');
}

/* skins the user may pick — GAME KID stays hidden until the Konami code */
const unlocked = () => THEMES.filter(t => t.id !== 'gg' || store.konami);

export function applyTheme(id) {
  if (!unlocked().some(t => t.id === id)) id = 'crt';
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  document.body.dataset.theme = id;
  document.body.dataset.material = t.material;   // Phase 2 material CSS + bars
  save(LS.theme, id);
  document.querySelectorAll('.skin').forEach(s => s.classList.toggle('active', s.dataset.id === id));
  // compact SKIN button shows the current skin's swatch chip
  const chip = document.getElementById('skinChip');
  if (chip) chip.style.background = 'linear-gradient(135deg, ' + t.sw[0] + ' 50%, ' + t.sw[1] + ' 50%)';
}

function renderSkins() {
  const box = $('skins');
  box.innerHTML = '';
  unlocked().forEach(t => {
    const b = document.createElement('button');
    b.className = 'skin';
    b.dataset.id = t.id;
    b.title = t.label + ' (F2 to cycle)';
    b.style.background = 'linear-gradient(135deg, ' + t.sw[0] + ' 50%, ' + t.sw[1] + ' 50%)';
    b.addEventListener('click', () => applyTheme(t.id));
    box.appendChild(b);
  });
}

export function initThemes() {
  injectThemeStyles();
  renderSkins();
  applyTheme(load(LS.theme, 'crt'));
}

/* Konami (C10): unlock the secret skin and jump straight into it */
export function unlockGameKid() {
  if (store.konami) return;
  store.konami = true;
  save(LS.konami, true);
  renderSkins();
  applyTheme('gg');
}

/* F2 cycles to the next unlocked skin */
export function cycleTheme() {
  const list = unlocked();
  const cur = list.findIndex(t => t.id === document.body.dataset.theme);
  applyTheme(list[(cur + 1) % list.length].id);
}
