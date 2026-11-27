/* render.js — shim (skin-evolution T1.6). The lists now live in the shared
   widget ui/stationlist.js (rows, keyboard cursor, active row, ♥, station
   menu, clipboard) with CLASSIC's row template, preset strip, seek label,
   tabs and STATIONS counter in skins/classic/rows.js; preset step / store /
   clear and the favourite toggle are engine/presets.js. This file keeps
   EXACTLY the old exports so main.js / lcd.js / service.js / tests are
   unchanged.
   CONTRACT (unchanged): user content ALWAYS via textContent (never
   innerHTML); playback requested with the 'rr:play' DOM event; never
   imports audio.js. */

export { copyText } from './ui/stationlist.js';
export { storePreset, clearPreset, stepPreset } from './engine/presets.js';
export {
  renderList, updateHits, refreshActiveRows, cursorMove, cursorPlay,
  renderStrip, updateSeek, renderFaves, renderHistory, renderLog, initTabs,
} from './skins/classic/rows.js';
