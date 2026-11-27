/* service.js — shim (skin-evolution T1.4). The SERVICE logic (settings,
   session data estimate, M3U/backup export, import, ADD STATION) lives in
   engine/library.js; CLASSIC's SERVICE + ADD STATION panels live in
   skins/classic/service.js. This file keeps its original export for main.js. */

import { initLibrary } from './engine/library.js';
import { initClassicService } from './skins/classic/service.js';

export function initService() {
  initClassicService();   // painter first, so the boot LOW BW state paints
  initLibrary();          // body.lowbw + publish({ lowBw })
}
