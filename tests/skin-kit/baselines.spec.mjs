/* Skin kit 8 — per-skin pixel baselines (PLAN §1.3 item 8, §4 pinning
   copied from tests/baseline): frozen clock (2026-03-14T09:26:53Z), seeded
   Math.random, every non-local request refused or mocked, capture.css,
   --disable-partial-raster, deviceScaleFactor 1, zero differing pixels.
   frame() is a no-op for the capture (moving parts stay at mount position).

   Images per skin: full standby, full on air (title received), drawer open
   (if the skin has a browse drawer), mini on air, and full on air in the
   second finish. A skin WITHOUT accepted baselines is skipped (not failed);
   the orchestrator accepts a skin's set once with:
     npx playwright test --config tests/playwright.config.mjs tests/skin-kit/baselines.spec.mjs --update-snapshots -g "<id>:"
   then re-runs it three times without the flag (all must pass). */
import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import {
  boot, mount, onAir, setSong, openBrowse, closeBrowse, enterMini, leaveMini, wrapFrame, skinModule,
  hasRole, visibleRole, blur, CAPTURE_CSS, KIT_SET, STATIONS,
} from './kit.mjs';
import { SKINS } from './skins.mjs';

test.use({
  deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US',
  launchOptions: { args: ['--disable-partial-raster'] },
});

const SHOT = { maxDiffPixels: 0, threshold: 0, animations: 'disabled', caret: 'hide', timeout: 10000 };

async function settle(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.querySelectorAll('#skinRoot img')].every(i => {
    const r = i.getBoundingClientRect();
    return !(r.width > 0 && r.bottom > 0 && r.top < innerHeight) || (i.complete && i.naturalWidth > 0);
  }));
  await page.mouse.move(1, 1);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

for (const skin of SKINS) {
  test(`${skin.id}: baselines — full standby / on air / drawer / mini / second finish`, async ({ page }, info) => {
    test.setTimeout(90000);
    const first = info.snapshotPath(`${skin.id}-full-standby.png`);
    const updating = ['all', 'changed'].includes(info.config.updateSnapshots);
    test.skip(!existsSync(first) && !updating, `no accepted baselines for ${skin.id} yet (see README: accepting baselines)`);

    await boot(page, skin, { frozen: true, set: KIT_SET });
    await wrapFrame(page, skin, 'noop');
    await mount(page, skin);
    await page.addStyleTag({ path: CAPTURE_CSS });
    const shot = async name => { await settle(page); await expect.soft(page).toHaveScreenshot(`${skin.id}-${name}.png`, SHOT); };

    await shot('full-standby');
    await onAir(page, STATIONS.normal);
    await setSong(page, 'Mariya Takeuchi - Plastic Love');
    await shot('full-onair');
    if (await hasRole(page, 'browse')) {
      await openBrowse(page, skin);
      await expect(visibleRole(page, 'list')).toContainText(STATIONS.normal.name);
      await shot('drawer');
      await closeBrowse(page, skin);
    }
    await enterMini(page, skin);
    await shot('mini-onair');
    await leaveMini(page, skin);
    const mod = await skinModule(page, skin);
    if (mod.finishes.length > 1) {
      await blur(page);
      await page.keyboard.press('F2');
      await expect.poll(() => page.evaluate(id => (JSON.parse(localStorage.getItem('rr.finish') || '{}') || {})[id], skin.id)).toBe(mod.finishes[1]);
      await shot(`full-onair-${mod.finishes[1]}`);
    }
  });
}
