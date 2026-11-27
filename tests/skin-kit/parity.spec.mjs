/* Skin kit 1 — Parity (PLAN §1.3 item 1, CONCEPTS §0.1, SKIN-CONTRACT §5.7 +
   §7) and 9 — CLASSIC unchanged after leaving the skin. Every check finds
   controls by data-rr role only. Generated for every skin in skins.mjs. */
import { test, expect } from '@playwright/test';
import {
  boot, mount, snap, pollSnap, visibleRole, blur, closePanels, openBrowse, enterMini, leaveMini,
  onAir, setSong, skinModule, CLASSIC_VIEW, FULL_ROLES, BROWSE_ROLES, TAB_IDS, FILTER_IDS, WORD, NO_TITLE, PLAIN,
} from './kit.mjs';
import { SKINS } from './skins.mjs';

const stateOf = page => page.evaluate(async () => {
  const s = await import('/js/state.js');
  return {
    fav: s.store.current ? s.isFav(s.store.current) : null,
    current: s.uuidOf(s.store.current),
    search: { query: s.search.query, country: s.search.country, tag: s.search.tag, sort: s.search.sort, bitrate: s.search.bitrate },
  };
});

for (const skin of SKINS) {
  test.describe(`${skin.id} parity`, () => {
    test(`${skin.id}: parity — every §7 role present in the full layout`, async ({ page }) => {
      await boot(page, skin);
      const before = await page.evaluate(() => [...document.body.children].map(e => e.id || e.tagName));
      await mount(page, skin);
      for (const r of FULL_ROLES) {
        await expect(visibleRole(page, r), `role ${r} visible`).toHaveCount(1);
      }
      for (let i = 0; i < 8; i++) await expect(visibleRole(page, 'preset', `[data-slot="${i}"]`), `preset slot ${i}`).toHaveCount(1);
      await expect(page.locator('#skinRoot [data-rr="drag"][data-tauri-drag-region]')).toHaveCount(1);
      // window buttons under body.tauri: minimise + close; maximise only if resizable
      const win = await page.evaluate(() => {
        const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
        const names = [...document.querySelectorAll('#skinRoot button, #skinRoot [role="button"]')].filter(vis)
          .map(e => `${e.getAttribute('aria-label') || ''} ${e.title || ''}`.toUpperCase());
        return { tauri: document.body.classList.contains('tauri'), min: names.some(n => /MINIMI[SZ]E/.test(n)), close: names.some(n => /\bCLOSE\b/.test(n)), max: names.some(n => /MAXIMI[SZ]E/.test(n)) };
      });
      expect(win.tauri).toBe(true);
      expect(win.min, 'a visible MINIMISE window button (aria-label/title)').toBe(true);
      expect(win.close, 'a visible CLOSE window button (aria-label/title)').toBe(true);
      expect(win.max, 'MAXIMISE only when geometry.full.resize !== "none"').toBe(skin.geometry.full.resize !== 'none');
      // browse group: in a drawer behind `browse`, or always visible
      await openBrowse(page, skin);
      for (const r of BROWSE_ROLES) await expect(visibleRole(page, r), `role ${r} visible`).toHaveCount(1);
      for (const t of TAB_IDS) await expect(visibleRole(page, 'tab', `[data-tab="${t}"]`), `tab ${t}`).toHaveCount(1);
      for (const f of FILTER_IDS) await expect(visibleRole(page, 'filter', `[data-filter="${f}"]`), `filter ${f}`).toHaveCount(1);
      // §5.1: everything inside root — no new body children besides shared panels
      const after = await page.evaluate(() => [...document.body.children].map(e => e.id || e.tagName));
      const added = after.filter(x => !before.includes(x) && !['servicePanel', 'sleepPanel', 'stationMenu', 'addPanel'].includes(x));
      expect(added, 'elements added outside #skinRoot').toEqual([]);
    });

    test(`${skin.id}: parity — play, stop, mute, volume wheel`, async ({ page }) => {
      await boot(page, skin);
      await mount(page, skin);
      await visibleRole(page, 'play').click();
      await pollSnap(page, s => s.transport).toBe('onair');
      await visibleRole(page, 'play').click();
      await pollSnap(page, s => s.playing).toBe(false);
      await visibleRole(page, 'play').click();
      await pollSnap(page, s => s.playing).toBe(true);
      await visibleRole(page, 'stop').click();
      await pollSnap(page, s => [s.transport, s.station]).toEqual(['standby', null]);
      await visibleRole(page, 'mute').click();
      await pollSnap(page, s => s.muted).toBe(true);
      await visibleRole(page, 'mute').click();
      await pollSnap(page, s => s.muted).toBe(false);
      const v0 = (await snap(page)).volume;
      await visibleRole(page, 'volume').hover();
      await page.mouse.wheel(0, -200);
      await pollSnap(page, s => s.volume, { message: 'wheel over volume changes the volume' }).not.toBe(v0);
      const v1 = (await snap(page)).volume;
      await page.mouse.wheel(0, 200);
      await pollSnap(page, s => s.volume).not.toBe(v1);
    });

    test(`${skin.id}: parity — presets tune (click) and store (right-click)`, async ({ page }) => {
      await boot(page, skin);
      await mount(page, skin);
      const presets = (await snap(page)).presets;
      await visibleRole(page, 'preset', '[data-slot="2"]').click();
      await pollSnap(page, s => s.station && s.station.uuid).toBe(presets[2].uuid);
      await pollSnap(page, s => s.activePreset).toBe(2);
      expect(presets[5]).toBeNull();
      await visibleRole(page, 'preset', '[data-slot="5"]').click({ button: 'right' });
      await pollSnap(page, s => s.presets[5] && s.presets[5].uuid).toBe(presets[2].uuid);
      await closePanels(page).catch(() => {});
      // Shift+n stores globally
      await blur(page);
      await page.keyboard.press('Shift+8');
      await pollSnap(page, s => s.presets[7] && s.presets[7].uuid).toBe(presets[2].uuid);
    });

    test(`${skin.id}: parity — favourite, SCAN, sleep (cycle + minutes panel)`, async ({ page }) => {
      await boot(page, skin);
      await mount(page, skin);
      await onAir(page, PLAIN[3]);
      const f0 = (await stateOf(page)).fav;
      await visibleRole(page, 'fav').click();
      await expect.poll(async () => (await stateOf(page)).fav).toBe(!f0);
      await visibleRole(page, 'fav').click();
      await expect.poll(async () => (await stateOf(page)).fav).toBe(f0);
      const plays = await page.evaluate(() => window.__plays.length);
      await visibleRole(page, 'scan').click();
      await expect.poll(() => page.evaluate(() => window.__plays.length), { message: 'SCAN tunes a station' }).toBeGreaterThan(plays);
      await visibleRole(page, 'sleep').click();
      await pollSnap(page, s => s.sleep.active).toBe(true);
      await visibleRole(page, 'sleep').click({ button: 'right' });
      await expect(page.locator('#sleepPanel')).toBeVisible();
      await closePanels(page);
      await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
    });

    test(`${skin.id}: parity — mini/restore, pin, SERVICE, picker`, async ({ page }) => {
      await boot(page, skin);
      await mount(page, skin);
      await visibleRole(page, 'pin').click();
      await pollSnap(page, s => s.pinned).toBe(true);
      await visibleRole(page, 'pin').click();
      await pollSnap(page, s => s.pinned).toBe(false);
      await visibleRole(page, 'service').click();
      await expect(page.locator('#servicePanel')).toBeVisible();
      await closePanels(page);
      await visibleRole(page, 'picker').click();
      await expect(page.locator('#servicePanel .svc-device')).toBeVisible();
      await expect(page.locator('#servicePanel .svc-device[data-ready="1"]')).toHaveCount(1);
      await expect(page.locator(`#servicePanel .svc-device-btn[data-skin="${skin.id}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.svc-device')),
        { message: 'picker focuses the DEVICE row' }).toBe(true);
      await closePanels(page);
      await enterMini(page, skin);
      await expect(page.locator('body')).toHaveAttribute('data-skin', skin.id);
      for (const r of skin.miniRoles) {
        const any = Array.isArray(r) ? r : [r];
        const counts = await Promise.all(any.map(x => visibleRole(page, x).count()));
        expect(counts.some(c => c >= 1), `mini layout shows ${any.join(' or ')}`).toBe(true);
      }
      await leaveMini(page, skin);
      await expect(visibleRole(page, 'preset')).toHaveCount(8);
    });

    test(`${skin.id}: parity — browse: tabs, search, four filters, MORE`, async ({ page }) => {
      const { seen } = await boot(page, skin);
      await mount(page, skin);
      await openBrowse(page, skin);
      const list = visibleRole(page, 'list');
      const tab = t => visibleRole(page, 'tab', `[data-tab="${t}"]`).click();
      await tab('faves');
      await expect(list).toContainText(PLAIN[2].name);
      await expect(list).not.toContainText(PLAIN[3].name);
      await tab('history');
      await expect(list).toContainText(PLAIN[1].name);
      await expect(list).not.toContainText(PLAIN[3].name);
      await tab('log');
      await expect(list).toContainText('Midnight Runner');
      await tab('browse');
      await expect(list).toContainText(PLAIN[3].name);
      // MORE pages (the kit set has 72 rows)
      await expect(visibleRole(page, 'more')).toHaveCount(1);
      const n = seen.searches.length;
      await visibleRole(page, 'more').click();
      await pollSnap(page, s => s.search.count).toBe(60);
      expect(seen.searches.slice(n).some(u => u.includes('offset=30'))).toBe(true);
      // search
      await visibleRole(page, 'search').fill('SYNTHWAVE');
      await visibleRole(page, 'search').press('Enter');
      await expect.poll(async () => (await stateOf(page)).search.query).toBe('SYNTHWAVE');
      await expect(list).toContainText('SYNTHWAVE ARCADE');
      await expect(list).not.toContainText(PLAIN[3].name);
      // each filter changes the engine's search state
      for (const f of FILTER_IDS) {
        const el = visibleRole(page, 'filter', `[data-filter="${f}"]`);
        const before = (await stateOf(page)).search[f];
        const isSelect = await el.evaluate(e => e.tagName === 'SELECT');
        if (isSelect) {
          await expect.poll(() => el.locator('option').count(), { message: `${f} filter has options` }).toBeGreaterThan(1);
          const value = await el.evaluate((e, b) => [...e.options].map(o => o.value).find(v => v !== b), before);
          await el.selectOption(value);
        } else {
          await el.click();
        }
        await expect.poll(async () => (await stateOf(page)).search[f], { message: `filter ${f} changes search.${f}` }).not.toBe(before);
      }
    });

    test(`${skin.id}: parity — station / song / status readouts follow the snapshot`, async ({ page }) => {
      await boot(page, skin, { tauri: true });
      await mount(page, skin);
      const text = r => visibleRole(page, r).first().evaluate(e => (e.textContent + ' ' + (e.title || '') + ' ' + (e.getAttribute('aria-label') || '')).replace(/\s+/g, ' ').trim());
      const statusOk = async () => {
        const s = await snap(page);
        const t = (await text('status')).toUpperCase();
        return t.includes(WORD[s.transport]) || t.includes(s.statusText.toUpperCase());
      };
      expect(await statusOk(), 'status shows the state word or status text (standby)').toBe(true);
      expect((await visibleRole(page, 'song').first().textContent()).trim()).not.toContain(NO_TITLE);
      await onAir(page, PLAIN[6]);
      expect(await text('station')).toContain(PLAIN[6].name);
      await expect.poll(statusOk, { message: 'status shows ON AIR' }).toBe(true);
      await expect(visibleRole(page, 'song').first()).toContainText(NO_TITLE);
      await setSong(page, 'Kit Artist - Kit Song');
      await expect.poll(() => text('song')).toContain('Kit Artist - Kit Song');
      await expect(visibleRole(page, 'song').first()).not.toContainText(NO_TITLE);
      await expect.poll(() => text('meta')).toContain('MP3');
      await visibleRole(page, 'stop').click();
      await pollSnap(page, s => s.transport).toBe('standby');
      await expect.poll(statusOk, { message: 'status shows STANDBY after stop' }).toBe(true);
      expect((await visibleRole(page, 'song').first().textContent()).trim()).toBe('');
    });

    test(`${skin.id}: parity — keyboard map; Ctrl+Shift+F2 → CLASSIC unchanged`, async ({ page }) => {
      await boot(page, skin);
      await mount(page, skin);
      const mod = await skinModule(page, skin);
      await blur(page);
      await page.keyboard.press('Space');
      await pollSnap(page, s => s.playing).toBe(true);
      await page.keyboard.press('Space');
      await pollSnap(page, s => s.playing).toBe(false);
      await page.keyboard.press('KeyM');
      await pollSnap(page, s => s.muted).toBe(true);
      await page.keyboard.press('KeyM');
      await pollSnap(page, s => s.muted).toBe(false);
      const presets = (await snap(page)).presets;
      await page.keyboard.press('Digit3');
      await pollSnap(page, s => s.station && s.station.uuid).toBe(presets[2].uuid);
      const v0 = (await snap(page)).volume;
      await page.keyboard.press('ArrowUp');
      await pollSnap(page, s => s.volume).toBe(Math.min(100, v0 + 5));
      if (mod.finishes.length > 1) {
        await page.keyboard.press('F2');
        await expect.poll(() => page.evaluate(id => (JSON.parse(localStorage.getItem('rr.finish') || '{}') || {})[id], skin.id))
          .toBe(mod.finishes[1]);
      }
      await page.keyboard.press('Control+Shift+F2');
      await page.waitForFunction(() => window.__rrSkins.active() === 'classic');
      await page.setViewportSize({ width: CLASSIC_VIEW.w, height: CLASSIC_VIEW.h });   // CLASSIC's window
      // 9: CLASSIC is back exactly as it was (pixels: tests/baseline)
      await expect(page.locator('body')).not.toHaveAttribute('data-skin');
      await expect(page.locator('#skinRoot')).toBeHidden();
      await expect(page.locator('.masthead')).toBeVisible();
      await expect(page.locator('link[data-skin-css]')).toHaveCount(0);
    });
  });
}
