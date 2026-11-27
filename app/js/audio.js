/* audio.js — shim (skin-evolution T1.2). The transport now lives in
   engine/player.js (the one <audio>, retries, stall watchdog, volume/fade,
   titles, mediaSession, tray) and CLASSIC's LCD/transport painting plus its
   control wiring in skins/classic/lcd.js. This file keeps EXACTLY the old
   exports so main.js / sleep.js / bridge.js / tests are unchanged.
   Playback still crosses modules via the 'rr:play' DOM event (AGENTS.md). */

import { initPlayer } from './engine/player.js';
import { initClassicLcd } from './skins/classic/lcd.js';

/* CLASSIC painter + controls first (the engine's init paints through it),
   then the engine: element attach, listeners, titles, resume, volume */
export function initAudio() {
  initClassicLcd();
  initPlayer();
}

export { playStation, togglePlay, stopRadio, pausePlayback, setVolume, setVolumeFade, toggleMute, syncTransport } from './engine/player.js';
