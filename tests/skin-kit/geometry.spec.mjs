/* Skin kit 6 — Geometry (PLAN §1.3 item 6, §5.3 work areas, FEASIBILITY §6a).
   Contract numbers = CONCEPTS §7 (skins.mjs); the host hands exactly those
   to the window profile; the fit check refuses a skin larger than the work
   area with "<LABEL> NEEDS w×h" and keeps CLASSIC (a resize 'height' skin is
   judged by minFull and starts at min(full.h, work-area height)); the drawer asks the
   window to grow/shrink by drawer.h. Plain browser (no __TAURI__): the window
   API is observed through skinhost's TEST.win hooks. The Rust-side clamp of
   a drawer to the work area is not observable here (README, limits). */
import { test, expect } from '@playwright/test';
import { boot, mount, request, active, notices, skinModule, visibleRole, hasRole, WORK_AREA } from './kit.mjs';
import { SKINS } from './skins.mjs';

const hook = page => page.evaluate(async () => {
  const { TEST } = await import('/js/skinhost.js');
  window.__profiles = [];
  window.__grow = [];
  TEST.win.hasProfiles = () => true;
  TEST.win.applyProfile = async p => { window.__profiles.push(p ? JSON.parse(JSON.stringify(p)) : null); return p ? { w: p.full.w, h: p.full.h } : null; };
  TEST.win.growHeight = async d => { window.__grow.push(d); return null; };
});

for (const skin of SKINS) {
  const g = skin.geometry;

  test(`${skin.id}: geometry — contract equals CONCEPTS §7; host applies full/mini/drawer`, async ({ page }) => {
    await boot(page, skin, { tauri: false });
    const mod = await skinModule(page, skin);
    expect(mod.contract).toBe(1);
    expect(String(mod.label).toUpperCase()).toBe(skin.label);
    expect({ w: mod.geometry.full.w, h: mod.geometry.full.h, resize: mod.geometry.full.resize || 'none' }).toEqual(g.full);
    expect({ w: mod.geometry.mini.w, h: mod.geometry.mini.h }).toEqual(g.mini);
    expect((mod.geometry.drawer && mod.geometry.drawer.h) || 0).toBe(g.drawer.h);
    if (g.minFull) expect({ w: mod.geometry.minFull.w, h: mod.geometry.minFull.h }, 'minFull').toEqual(g.minFull);
    await hook(page);
    await mount(page, skin);
    const p = (await page.evaluate(() => window.__profiles)).find(x => x && x.id === skin.id);
    expect(p, 'applyProfile called for the skin').toBeTruthy();
    expect({ w: p.full.w, h: p.full.h, resize: p.full.resize }).toEqual(g.full);
    expect(p.mini).toEqual(g.mini);
    expect(p.drawer).toEqual({ h: g.drawer.h });
    // drawer: through the skin's browse control when it has one, else the host API
    if (await hasRole(page, 'browse')) await visibleRole(page, 'browse').first().click();
    else await page.evaluate(async () => (await import('/js/skinhost.js')).setDrawer(true));
    await page.evaluate(async () => (await import('/js/skinhost.js')).setDrawer(false));
    expect(await page.evaluate(() => window.__grow)).toEqual(g.drawer.h ? [g.drawer.h, -g.drawer.h] : []);
    // window buttons stay hidden outside Tauri; the drag region is always there
    const winVisible = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button, #skinRoot [role="button"]')]
      .filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
      .some(e => /MINIMI[SZ]E|MAXIMI[SZ]E|\bCLOSE\b/i.test(`${e.getAttribute('aria-label') || ''} ${e.title || ''}`)));
    expect(winVisible, 'window buttons only under body.tauri').toBe(false);
    await expect(page.locator('#skinRoot [data-tauri-drag-region]').first()).toBeAttached();
  });

  /* the size the fit check needs: minFull for a height-resizable skin, else full */
  const need = g.full.resize === 'height' && g.minFull ? g.minFull : g.full;

  test(`${skin.id}: geometry — fit check at 1093×574, at w-1 / h-1 of the size it needs, and at 1536×824`, async ({ page }) => {
    await boot(page, skin, { tauri: false });
    await hook(page);
    const setArea = (w, h) => page.evaluate(([w, h]) => { window.__availW = w; window.__availH = h; }, [w, h]);
    const tryAt = async (w, h) => {
      await setArea(w, h);
      await request(page, 'classic');
      await page.evaluate(() => { window.__notices = []; window.__profiles = []; });
      await request(page, skin.id);
      const prof = (await page.evaluate(() => window.__profiles)).find(x => x && x.id === skin.id) || null;
      return { active: await active(page), notices: await notices(page), prof };
    };
    const NEED = `${skin.label} NEEDS ${need.w}×${need.h}`;
    const small = WORK_AREA.small;
    const r1 = await tryAt(small.w, small.h);
    if (need.w <= small.w && need.h <= small.h) {
      expect(r1.active, `${skin.id} fits ${small.w}×${small.h}`).toBe(skin.id);
      // a height-resizable skin starts at min(full.h, work-area height)
      if (g.full.resize === 'height') expect(r1.prof && r1.prof.full.h, 'profile height clamped to the work area').toBe(Math.min(g.full.h, small.h));
    } else {
      expect(r1.active).toBe('classic');
      expect(r1.notices).toContain(NEED);
      await expect(page.locator('body')).not.toHaveAttribute('data-skin');
    }
    const r2 = await tryAt(need.w - 1, need.h);
    expect(r2.active, 'refused one pixel too narrow').toBe('classic');
    expect(r2.notices).toContain(NEED);
    const r3 = await tryAt(need.w, need.h - 1);
    expect(r3.active, 'refused one pixel too short').toBe('classic');
    expect(r3.notices).toContain(NEED);
    const big = WORK_AREA.big;
    const r4 = await tryAt(big.w, big.h);
    expect(r4.active, `${skin.id} fits ${big.w}×${big.h}`).toBe(skin.id);
    await expect(page.locator('body')).toHaveAttribute('data-skin', skin.id);
    if (g.full.resize === 'height') expect(r4.prof && r4.prof.full.h, 'full height when the work area allows it').toBe(Math.min(g.full.h, big.h));
  });
}
