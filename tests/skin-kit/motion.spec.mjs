/* Skin kit 7 — Reduced motion and hidden-window idle (PLAN §1.3 item 7,
   SKIN-CONTRACT §5.9). On air: under prefers-reduced-motion, and while the
   document is hidden, body has rr-still, the host calls skin.frame() zero
   times and no CSS animation inside #skinRoot is running. Frame calls are
   counted by wrapping the skin module's frame() (the same module instance
   the host holds). */
import { test, expect } from '@playwright/test';
import { boot, mount, onAir, wrapFrame, runningAnimations, PLAIN } from './kit.mjs';
import { SKINS } from './skins.mjs';

const running = runningAnimations;
const frames = page => page.evaluate(() => window.__frames);
const resetFrames = page => page.evaluate(() => { window.__frames = 0; });
const idle = ms => new Promise(r => setTimeout(r, ms));

for (const skin of SKINS) {
  test(`${skin.id}: reduced motion — rr-still, no frame() calls, no running CSS animation`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await boot(page, skin);
    const hasFrame = await wrapFrame(page, skin);
    await mount(page, skin);
    await onAir(page, PLAIN[0]);
    await expect(page.locator('body')).toHaveClass(/\brr-still\b/);
    await resetFrames(page);
    await idle(600);
    if (hasFrame) expect(await frames(page), 'frame() calls under reduced motion').toBe(0);
    expect(await running(page)).toEqual([]);
  });

  test(`${skin.id}: hidden window — rr-still, frame() stops, resumes when visible`, async ({ page }) => {
    await boot(page, skin);
    const hasFrame = await wrapFrame(page, skin);
    await mount(page, skin);
    await onAir(page, PLAIN[0]);
    await expect(page.locator('body')).not.toHaveClass(/\brr-still\b/);
    if (hasFrame) await expect.poll(() => frames(page), { message: 'frame() runs while on air and visible' }).toBeGreaterThan(0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('body')).toHaveClass(/\brr-still\b/);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
    await resetFrames(page);
    await idle(600);
    if (hasFrame) expect(await frames(page), 'frame() calls while hidden').toBe(0);
    expect(await running(page)).toEqual([]);
    await page.evaluate(() => {
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('body')).not.toHaveClass(/\brr-still\b/);
    if (hasFrame) await expect.poll(() => frames(page), { message: 'frame() resumes when visible' }).toBeGreaterThan(0);
  });
}
