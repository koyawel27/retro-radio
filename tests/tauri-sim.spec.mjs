/* Tauri-sim: drives the REAL frontend modules (proxy.js/bridge.js/audio.js/
   visualizer.js) with a stubbed window.__TAURI__ and a fake local stream
   proxy that serves a real WAV tone with CORS headers. Verifies the parts
   the other specs stub away: proxied src, crossOrigin, real AnalyserNode
   data drawing bars, and the polled song-title path. */
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

function wavTone() {
  const sr = 8000, secs = 1, n = sr * secs;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(0xFFFFFFFF, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(0xFFFFFFFF, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i * 0.4) * 12000), 44 + i * 2);
  return buf;
}

let proxySrv;
let proxyPort;

test.beforeAll(async () => {
  const tone = wavTone();
  proxySrv = createServer((req, res) => {
    res.writeHead(200, {
      'content-type': 'audio/wav',
      'access-control-allow-origin': '*',
    });
    res.write(tone);
    const iv = setInterval(() => res.write(tone.subarray(44)), 120);
    req.on('close', () => clearInterval(iv));
  });
  await new Promise(r => proxySrv.listen(0, '127.0.0.1', r));
  proxyPort = proxySrv.address().port;
});

test.afterAll(() => { proxySrv.close(); });

function station(i) {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `TEST STATION ${String(i).padStart(2, '0')}`,
    country: 'Testland', countrycode: 'TS', tags: 'pop', codec: 'MP3',
    bitrate: 128, favicon: '',
    url_resolved: `http://upstream.example/${i}.mp3`,
  };
}

/* same IPC surface as the real stub, but get_proxy_port resolves late —
   proves boot's AUTO-PLAY tune WAITS for the port instead of racing it */
const STUB_SLOW_PORT = port => `
  window.__invokes = [];
  window.__FAKE_TITLE = null;
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args });
        if (cmd === 'get_proxy_port') return new Promise(r => setTimeout(() => r(${port}), 400));
        if (cmd === 'get_last_title') return Promise.resolve(window.__FAKE_TITLE);
        if (cmd === 'get_mini_mode') return Promise.resolve(false);
        if (cmd === 'get_playpause_count') return Promise.resolve(0);
        if (cmd === 'toggle_mini_mode') return Promise.resolve(false);
        if (cmd === 'set_tray_tooltip') return Promise.resolve(null);
        if (cmd === 'set_tray_eq') return Promise.resolve(null);
        if (cmd.startsWith('win_')) return Promise.resolve(null);
        return Promise.reject(new Error('unknown cmd ' + cmd));
      },
    },
    event: {
      listen: (name, fn) => {
        (window.__listeners = window.__listeners || {})[name] = fn;
        return Promise.resolve(() => {});
      },
    },
  };
`;

const STUB = port => `
  window.__FAKE_PROXY_PORT = ${port};
  window.__invokes = [];
  window.__FAKE_TITLE = null;
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args });
        if (cmd === 'get_proxy_port') return Promise.resolve(window.__FAKE_PROXY_PORT);
        if (cmd === 'get_last_title') return Promise.resolve(window.__FAKE_TITLE);
        if (cmd === 'get_mini_mode') return Promise.resolve(false);
        if (cmd === 'get_playpause_count') return Promise.resolve(0);
        if (cmd === 'toggle_mini_mode') return Promise.resolve(false);
        if (cmd === 'set_tray_tooltip') return Promise.resolve(null);
        if (cmd === 'set_tray_eq') return Promise.resolve(null);
        if (cmd.startsWith('win_')) return Promise.resolve(null);
        return Promise.reject(new Error('unknown cmd ' + cmd));
      },
    },
    event: {
      listen: (name, fn) => {
        (window.__listeners = window.__listeners || {})[name] = fn;
        return Promise.resolve(() => {});
      },
    },
  };
`;

test('plays through the proxy, draws real bars, shows the polled song title', async ({ page }) => {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: [station(0), station(1)] });
    if (path.includes('/countries')) return route.fulfill({ json: [] });
    if (path.includes('/tags')) return route.fulfill({ json: [] });
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(STUB(proxyPort));
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');

  await page.locator('#list .row').first().click();
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');

  // frameless shell is live: custom titlebar visible, tray EQ told we're on air
  await expect(page.locator('#winControls')).toBeVisible();
  const eq = await page.evaluate(() => window.__invokes.filter(i => i.cmd === 'set_tray_eq').pop());
  expect(eq.args.on).toBe(true);

  // stream flows through the local proxy with CORS enabled for WebAudio
  const src = await page.evaluate(() => document.querySelector('audio') && document.querySelector('audio').src);
  expect(src).toContain(`/stream?url=`);
  expect(await page.evaluate(() => document.querySelector('audio').crossOrigin)).toBe('anonymous');

  // song title arrives via the 3s poll of get_last_title — pinned to LCD
  // line 2 now (D8); the title line keeps the station name
  await page.evaluate(() => { window.__FAKE_TITLE = 'FAKE SONG ONE'; });
  await expect(page.locator('#lcdSong')).toContainText('FAKE SONG ONE', { timeout: 8000 });
  await expect(page.locator('#lcdText')).toContainText('TEST STATION 00');
  const tip = await page.evaluate(() => window.__invokes.filter(i => i.cmd === 'set_tray_tooltip').pop());
  expect(tip.args.text).toContain('FAKE SONG ONE');

  // the polled title also lands on the LOG tape (Phase 3)
  await page.locator('.tab[data-tab="log"]').click();
  await expect(page.locator('#logList .row').first()).toContainText('FAKE SONG ONE');

  // real spectrum data: lit (bright green) pixels above the dim baseline
  await page.waitForTimeout(1500);
  const lit = await page.evaluate(() => {
    const c = document.getElementById('viz');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 150 && d[i] < 120) n++;
    return n;
  });
  expect(lit).toBeGreaterThan(10);
});

test('AUTO-PLAY at boot waits for the proxy port and streams through it (N1)', async ({ page }) => {
  // resume station + AUTO-PLAY on: boot used to tune before the port arrived,
  // loading the direct URL with no crossOrigin (no titles, tainted bars)
  await page.addInitScript(() => {
    localStorage.setItem('rr.autoplay', 'true');
    localStorage.setItem('rr.last', JSON.stringify({
      uuid: 'uuid-000', name: 'TEST STATION 00', countrycode: 'TS',
      codec: 'MP3', bitrate: 128, url_resolved: 'http://upstream.example/0.mp3',
    }));
  });
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: [station(0), station(1)] });
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(STUB_SLOW_PORT(proxyPort));
  await page.goto(PAGE);

  // the FIRST src the element ever gets must be the proxied URL — the direct
  // upstream URL here would mean the race is back
  await expect.poll(
    () => page.evaluate(() => document.querySelector('audio') && document.querySelector('audio').src),
    { timeout: 8000 },
  ).toContain(`http://127.0.0.1:${proxyPort}/stream?url=`);
  expect(await page.evaluate(() => document.querySelector('audio').crossOrigin)).toBe('anonymous');
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR', { timeout: 8000 });
});
