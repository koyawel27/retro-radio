/* main.js — boot sequence.
   Load order matters: DOM widgets first, then audio (wires transport), then
   render (needs nothing from audio — playback flows through 'rr:play'),
   then search (fills the list), themes, Tauri bridge.
   The global keyboard map lives in engine/keys.js (one map for every skin);
   CLASSIC supplies its key context/actions and SCAN / SKIN / seek wiring
   through skins/classic/chrome.js (skin-evolution T1.8). */

import { initNet, startClock } from './dom.js';
import { initAudio } from './audio.js';
import { renderStrip, renderHistory, renderLog, initTabs } from './render.js';
import { initSearch, loadFilters, doSearch } from './search.js';
import { initThemes } from './themes.js';
import { initBridge } from './bridge.js';
import { initProxy } from './proxy.js';
import { initSleep } from './sleep.js';
import { initSfx } from './sfx.js';
import { initService } from './service.js';
import { initKeys } from './engine/keys.js';
import { initClassicControls } from './skins/classic/chrome.js';

/* ---- boot ---- */

initNet();
startClock();
initThemes();
initProxy();
initAudio();
initTabs();
initSearch();
initBridge();
initSleep();
initSfx();
initService();

renderStrip();
renderHistory();
renderLog();
loadFilters();
doSearch(true);
initKeys();
initClassicControls();
// skin host LAST: CLASSIC above boots exactly as before; the host only
// captures CLASSIC's key context/actions and, if a device skin is stored,
// requests it (skin-evolution T2.2). Loaded dynamically AFTER CLASSIC's boot
// so a load error in the host (or registry / ui modules it imports) can
// never stop CLASSIC from booting.
import('./skinhost.js').then(m => m.initSkins()).catch(e => console.error('[skinhost]', e));
