/* Skin kit 4 — Failure recovery with THIS skin as the outgoing skin (PLAN
   §1.3 item 4, ARCHITECTURE §6.3/§6.4). Each fault is requested from the
   mounted skin; the skin must stay (or be re-mounted) and still work, with
   a notice on the rr:status path. Then Ctrl+Shift+F2 forces CLASSIC. */
import { test, expect } from '@playwright/test';
import { boot, mount, request, active, notices, snap, pollSnap, visibleRole, blur, CLASSIC_VIEW } from './kit.mjs';
import { SKINS } from './skins.mjs';

for (const skin of SKINS) {
  test(`${skin.id}: failure recovery — faults while ${skin.id} is outgoing; Ctrl+Shift+F2 → CLASSIC`, async ({ page }) => {
    await boot(page, skin);
    await mount(page, skin);
    const stillWorks = async what => {
      expect(await active(page), `${what}: ${skin.id} still active`).toBe(skin.id);
      await expect(page.locator('body'), what).toHaveAttribute('data-skin', skin.id);
      await expect(page.locator('#skinRoot > .skin-root'), what).toHaveCount(1);
      await expect(page.locator('link[data-skin-css]'), what).toHaveCount(1);
      const playing = (await snap(page)).playing;
      await visibleRole(page, 'play').click();
      await pollSnap(page, s => s.playing, { message: `${what}: PLAY still works` }).toBe(!playing);
    };
    const cases = [
      ['kitimport', 'module throws on import', 'SKIN KITIMPORT FAILED TO LOAD'],
      ['kitbad', 'contract invalid', 'SKIN KITBAD FAILED TO LOAD'],
      ['kitbig', 'does not fit the work area', 'KITBIG NEEDS 3900×3900'],
      ['kitthrow', 'mount() throws → previous skin re-mounted', 'SKIN KITTHROW FAILED TO LOAD'],
    ];
    for (const [id, what, text] of cases) {
      await request(page, id);
      expect(await notices(page), what).toContain(text);
      await stillWorks(what);
    }
    // the window profile of the next skin fails → previous profile + skin back
    const profiles = await page.evaluate(async () => {
      const { TEST } = await import('/js/skinhost.js');
      window.__kitWin = { ...TEST.win };
      window.__profiles = [];
      TEST.win.hasProfiles = () => true;
      TEST.win.applyProfile = async p => {
        window.__profiles.push(p && p.id);
        if (p && p.id === 'kitalt') return false;
        return p ? { w: p.full.w, h: p.full.h } : null;
      };
      await window.__rrSkins.request('kitalt');
      Object.assign(TEST.win, window.__kitWin);
      return window.__profiles;
    });
    expect(profiles).toEqual(['kitalt', skin.id]);
    expect(await notices(page)).toContain('SKIN KITALT FAILED TO LOAD');
    await stillWorks('window profile failure');
    // escape hatch
    await blur(page);
    await page.keyboard.press('Control+Shift+F2');
    await page.waitForFunction(() => window.__rrSkins.active() === 'classic');
    await page.setViewportSize({ width: CLASSIC_VIEW.w, height: CLASSIC_VIEW.h });   // CLASSIC's window
    await expect(page.locator('body')).not.toHaveAttribute('data-skin');
    await expect(page.locator('.masthead')).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.skin')))).toBe('classic');
  });
}
