/* Skin kit 3 — Switch continuity (PLAN §1.3 item 3), tauri-sim pattern: real
   media through a fake local proxy serving a WAV tone with CORS. Switching
   CLASSIC → skin → CLASSIC → skin → other device skin → skin must keep the
   SAME <audio> element playing (currentTime advancing) with exactly ONE
   stream request in total. */
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { boot, switchTo, pollSnap } from './kit.mjs';
import { SKINS } from './skins.mjs';

function wavTone() {
  const sr = 8000, n = sr;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(0xFFFFFFFF, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(0xFFFFFFFF, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i * 0.4) * 12000), 44 + i * 2);
  return buf;
}

let srv;
let port;
let hits = 0;

test.beforeAll(async () => {
  const tone = wavTone();
  srv = createServer((req, res) => {
    if (req.url.startsWith('/stream')) hits++;
    res.writeHead(200, { 'content-type': 'audio/wav', 'access-control-allow-origin': '*' });
    res.write(tone);
    const iv = setInterval(() => res.write(tone.subarray(44)), 120);
    req.on('close', () => clearInterval(iv));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  port = srv.address().port;
});

test.afterAll(() => { srv.close(); });

for (const skin of SKINS) {
  test(`${skin.id}: switch continuity — same <audio>, still playing, one stream request`, async ({ page }) => {
    test.setTimeout(60000);
    hits = 0;
    await boot(page, skin, { audio: 'real', port });
    // CLASSIC: a user click starts playback (autoplay policy), through the proxy
    await page.locator('#list .row').first().click();
    await pollSnap(page, s => s.transport, { timeout: 10000 }).toBe('onair');
    await expect.poll(() => page.evaluate(() => {
      const a = document.querySelector('audio');
      return !a.paused && a.currentTime > 0.2;
    }), { timeout: 10000 }).toBe(true);
    expect(await page.evaluate(() => document.querySelector('audio').src)).toContain(`127.0.0.1:${port}/stream?url=`);
    await page.evaluate(() => { window.__a = document.querySelector('audio'); });

    let t = await page.evaluate(() => window.__a.currentTime);
    for (const id of [skin.id, 'classic', skin.id, 'kitalt', skin.id, 'classic']) {
      // the viewport follows the active skin (CLASSIC 430×660, device skin its full size)
      expect(await switchTo(page, skin, id), `switched to ${id}`).toBe(id);
      await expect.poll(() => page.evaluate(prev => {
        const a = window.__a;
        return {
          same: document.querySelector('audio') === a,
          count: document.querySelectorAll('audio').length,
          playing: !a.paused,
          advancing: a.currentTime > prev,
        };
      }, t), { message: `after switching to ${id}`, timeout: 5000 }).toEqual({ same: true, count: 1, playing: true, advancing: true });
      t = await page.evaluate(() => window.__a.currentTime);
    }
    expect(hits, 'exactly one stream request in total').toBe(1);
  });
}
