/* api.js — radio-browser.info access with mirror failover + timeout.
   CONTRACT: api(path) resolves with parsed JSON or rejects after every
   mirror failed/timed out. Callers own the NET LED (dom.setNet). */

const MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];
let goodMirror = null;
const FETCH_TIMEOUT_MS = 8000;

async function fetchJSON(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/* Tries the last-known-good mirror first, then the others. */
export async function api(path) {
  const order = goodMirror ? [goodMirror, ...MIRRORS.filter(m => m !== goodMirror)] : MIRRORS;
  let lastErr;
  for (const base of order) {
    try {
      const data = await fetchJSON(base + path);
      goodMirror = base;
      return data;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('offline');
}

/* Emergency stations when the database is unreachable. Synthetic stable
   `stationuuid`s keep favorites/history/active-row keys unique — radio-browser
   payloads use that field, so the fallback list must too (B5). */
export const EMERGENCY = [
  { stationuuid: 'emergency-soma-groove', name: 'SOMA FM GROOVE SALAD', country: 'USA', countrycode: 'US', tags: 'ambient chill', codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/groovesalad-128-mp3' },
  { stationuuid: 'emergency-soma-drone', name: 'SOMA FM DRONE ZONE',   country: 'USA', countrycode: 'US', tags: 'ambient space',  codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/dronezone-128-mp3' },
  { stationuuid: 'emergency-soma-agent', name: 'SOMA FM SECRET AGENT', country: 'USA', countrycode: 'US', tags: 'lounge spy',     codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/secretagent-128-mp3' },
  { stationuuid: 'emergency-radioparadise', name: 'RADIO PARADISE',       country: 'USA', countrycode: 'US', tags: 'eclectic rock',  codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.radioparadise.com/mp3-128' },
  { stationuuid: 'emergency-radioparadise-mellow', name: 'RADIO PARADISE MELLOW',country: 'USA', countrycode: 'US', tags: 'mellow eclectic',codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.radioparadise.com/mellow-128' },
  { stationuuid: 'emergency-kexp', name: 'KEXP SEATTLE',         country: 'USA', countrycode: 'US', tags: 'alternative',    codec: 'MP3', bitrate: 128, url_resolved: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3' },
  { stationuuid: 'emergency-fip', name: 'FIP',                  country: 'France', countrycode: 'FR', tags: 'eclectic jazz', codec: 'MP3', bitrate: 128, url_resolved: 'https://icecast.radiofrance.fr/fip-midfi.mp3' },
  { stationuuid: 'emergency-fipjazz', name: 'FIP JAZZ',          country: 'France', countrycode: 'FR', tags: 'jazz',          codec: 'MP3', bitrate: 128, url_resolved: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3' },
  { stationuuid: 'emergency-swissjazz', name: 'RADIO SWISS JAZZ',     country: 'Switzerland', countrycode: 'CH', tags: 'jazz',    codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.srg-ssr.ch/m/rsj/mp3_128' },
  { stationuuid: 'emergency-classicfm', name: 'CLASSIC FM UK',        country: 'UK', countrycode: 'GB', tags: 'classical',        codec: 'MP3', bitrate: 128, url_resolved: 'https://media-ssl.musicradio.com/ClassicFMMP3' },
];
