/* sleep.js — shim (skin-evolution T1.3). The sleep timer engine lives in
   engine/sleep.js (countdown, 0/15/30/60 steps, custom minutes, final-minute
   fade, pause at zero); CLASSIC's SLEEP button, clock-slot countdown and
   #sleepPanel live in skins/classic/sleep.js. This file keeps the original
   export (initSleep) for main.js and the tests. */

import { initClassicSleep } from './skins/classic/sleep.js';

export function initSleep() {
  initClassicSleep();
}
