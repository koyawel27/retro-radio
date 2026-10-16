/* scan.js — SCAN: one-click roulette through the airwaves.
   CONTRACT: fetches the popular head of the dial (current browse filters
   applied, ordered by clicks) and tunes to one at random, weighted toward
   the top of the list so you mostly land on alive, popular stations.
   Playback is requested the usual way: a 'rr:play' DOM event. */

import { api } from './api.js';
import { search, store } from './state.js';

let busy = false;

export async function scan() {
  if (busy) return;
  busy = true;
  try {
    const p = new URLSearchParams({
      hidebroken: 'true', limit: '500', order: 'clickcount', reverse: 'true',
    });
    if (search.country) p.set('countrycode', search.country);
    if (search.tag) p.set('tag', search.tag);
    if (search.bitrate) p.set('bitrateMin', search.bitrate);
    if (store.datasaver) p.set('bitrateMax', '64');   // LOW BW (D7)
    const list = await api('/json/stations/search?' + p.toString());
    if (!list.length) return;
    // rank-weighted pick: #1 is twice as likely as #2, ten times as #10
    let total = 0;
    const weights = list.map((_, i) => { const w = 1 / (i + 1); total += w; return w; });
    let r = Math.random() * total;
    let pick = list[list.length - 1];
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) { pick = list[i]; break; }
    }
    document.dispatchEvent(new CustomEvent('rr:play', { detail: pick }));
  } catch { /* offline: the NET LED already says so */ } finally {
    busy = false;
  }
}
