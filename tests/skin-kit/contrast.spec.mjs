/* Skin kit 5b — measured text contrast (WCAG 1.4.3, PLAN §1.3 item 5).
   kit.mjs contrastAudit() in full standby, full on air (title received),
   the browse drawer (if the skin has one) and mini, for EVERY finish
   (cycled with F2), at scale 1. One screenshot per state per finish.
   frame() is a no-op so moving labels stay where they were measured.
   Method and limits: README.md "Measured contrast". */
import { test, expect } from '@playwright/test';
import {
  boot, mount, onAir, setSong, contrastAudit, openBrowse, closeBrowse, enterMini, leaveMini,
  wrapFrame, skinModule, hasRole, blur, STATIONS,
} from './kit.mjs';
import { SKINS } from './skins.mjs';

test.use({ deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US' });

const finishNow = (page, skin, list) => page.evaluate(({ id, first }) => {
  const map = JSON.parse(localStorage.getItem('rr.finish') || '{}') || {};
  return map[id] || first;
}, { id: skin.id, first: list[0] });

for (const skin of SKINS) {
  test(`${skin.id}: measured contrast — every finish × standby / on air / drawer / mini`, async ({ page }) => {
    test.setTimeout(90000);
    await boot(page, skin);
    await wrapFrame(page, skin, 'noop');
    await mount(page, skin);
    const { finishes } = await skinModule(page, skin);
    const list = finishes.length ? finishes : [null];
    const found = [];
    /* audit the current state in every finish; F2 brings it back to the start */
    const everyFinish = async state => {
      for (let i = 0; i < list.length; i++) {
        const cur = list.length > 1 ? await finishNow(page, skin, list) : list[0];
        found.push(...await contrastAudit(page, skin, `${state}${cur ? ' [' + cur + ']' : ''}`));
        if (list.length > 1) {
          const next = list[(list.indexOf(cur) + 1) % list.length];
          await blur(page);
          await page.keyboard.press('F2');
          await expect.poll(() => finishNow(page, skin, list)).toBe(next);
        }
      }
    };
    await everyFinish('standby');
    await onAir(page, STATIONS.normal);
    await setSong(page, 'Mariya Takeuchi - Plastic Love');
    await everyFinish('on air');
    if (await hasRole(page, 'browse')) {
      await openBrowse(page, skin);
      await everyFinish('drawer');
      await closeBrowse(page, skin);
    }
    await enterMini(page, skin);
    await everyFinish('mini');
    await leaveMini(page, skin);
    expect([...new Set(found)]).toEqual([]);
  });
}
