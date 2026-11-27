/* CLASSIC pixel baselines (T0.1, PLAN.md §4).
   Proves "CLASSIC did not change": every image must match with ZERO differing
   pixels. All inputs are pinned in helpers.mjs / fixture.mjs / capture.css.
   Never raise a threshold or add a mask here; never regenerate from a
   modified working tree — see MANIFEST.md.

   Per theme: 6 main-view images (430x660, 1280x720, mini 400x250, each
   standby + on air) and 8 compact-view images (FAVES, HISTORY, LOG, filter
   drawer, station menu, SERVICE panel, sleep panel, NO SIGNAL) = 14.
   6 themes -> 84 images. */
import { test, expect } from '@playwright/test';
import {
  THEMES, CONTEXT, LAUNCH, COMPACT, WIDE, SHOT, boot, settle, shot, enterMini, goOnAir, dismiss,
} from './helpers.mjs';

test.use({ ...CONTEXT, launchOptions: LAUNCH });

for (const theme of THEMES) {
  test.describe(`classic ${theme}`, () => {
    test('compact 430x660: standby, tabs, drawer, menus, panels, on air', async ({ page }) => {
      await boot(page, theme, { viewport: COMPACT });
      await shot(page, `${theme}-main-430x660-standby`);

      // tabs
      await page.locator('.tab[data-tab="faves"]').click();
      await expect(page.locator('#faveList .row')).toHaveCount(7);
      await shot(page, `${theme}-faves-430x660`);
      await page.locator('.tab[data-tab="history"]').click();
      await expect(page.locator('#historyList .row')).toHaveCount(5);
      await shot(page, `${theme}-history-430x660`);
      await page.locator('.tab[data-tab="log"]').click();
      await expect(page.locator('#logList .row')).toHaveCount(7);
      await shot(page, `${theme}-log-430x660`);
      await page.locator('.tab[data-tab="browse"]').click();
      await expect(page.locator('#list')).toBeVisible();

      // filter drawer
      await page.locator('#btnFilters').click();
      await expect(page.locator('#selCountry')).toBeVisible();
      await shot(page, `${theme}-filters-430x660`);
      await page.locator('#btnFilters').click();
      await expect(page.locator('#selCountry')).toBeHidden();

      // station context menu (right-click the first row)
      await page.locator('#list .row').first().click({ button: 'right' });
      await expect(page.locator('#stationMenu')).toBeVisible();
      await shot(page, `${theme}-stationmenu-430x660`);
      await dismiss(page, '#stationMenu');

      // SERVICE panel — the ONE intentional CLASSIC change (PLAN §4.4, T2.3):
      // a DEVICE row. See intentional/CHANGE-RECORD.md. (1) everything above
      // the row must equal the original image (intentional/before/), cropped
      // to the same panel area; (2) the whole new panel gets its own image.
      await page.locator('#btnService').click();
      await expect(page.locator('#servicePanel')).toBeVisible();
      await expect(page.locator('#servicePanel .svc-device[data-ready="1"]')).toBeVisible();
      await settle(page);
      const above = await page.evaluate(() => {
        const p = document.getElementById('servicePanel').getBoundingClientRect();
        const d = document.querySelector('#servicePanel .svc-device').getBoundingClientRect();
        const y = Math.round(p.y);
        // stop above the row's buttons' 3 px black ring (.btn box-shadow spread)
        return { x: Math.round(p.x), y, width: Math.round(p.width), height: Math.floor(d.y - 3 - y) };
      });
      await expect.soft(page).toHaveScreenshot(`${theme}-service-430x660-above-device-row.png`, { ...SHOT, clip: above });
      await shot(page, `service-panel-device-row-${theme}`);
      await dismiss(page, '#servicePanel');

      // sleep panel (right-click SLEEP)
      await page.locator('#btnSleep').click({ button: 'right' });
      await expect(page.locator('#sleepPanel')).toBeVisible();
      await shot(page, `${theme}-sleep-430x660`);
      await dismiss(page, '#sleepPanel');

      // on air
      await goOnAir(page);
      await shot(page, `${theme}-main-430x660-onair`);
    });

    test('wide 1280x720: standby, on air', async ({ page }) => {
      await boot(page, theme, { viewport: WIDE });
      await expect(page.locator('#tapeList .tape-row')).toHaveCount(6);
      await shot(page, `${theme}-main-1280x720-standby`);
      await goOnAir(page);
      await shot(page, `${theme}-main-1280x720-onair`);
    });

    test('mini 400x250: standby, on air', async ({ page }) => {
      await boot(page, theme, { viewport: COMPACT });
      await enterMini(page);
      await shot(page, `${theme}-main-mini-400x250-standby`);
      await goOnAir(page);
      await shot(page, `${theme}-main-mini-400x250-onair`);
    });

    test('compact 430x660: NO SIGNAL after the retries give up', async ({ page }) => {
      await boot(page, theme, { viewport: COMPACT, dead: true });
      await page.locator('#btnPlay').click();
      // 3 retries with 1 s + 2 s + 4 s backoff, then the final state
      await expect(page.locator('#lcdStatus')).toHaveText('NO SIGNAL', { timeout: 20000 });
      await expect(page.locator('#btnPlayLabel')).toHaveText('RETRY');
      await expect(page.locator('#faceplate')).toHaveAttribute('data-state', 'nosignal');
      await shot(page, `${theme}-nosignal-430x660`);
    });
  });
}
