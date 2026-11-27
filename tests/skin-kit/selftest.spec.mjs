/* Skin kit self-test: the checks must be able to FAIL. The fixture skin in
   fault=dirty mode (fixture-skin/skin.js dirty()) carries one deliberate
   defect per check; every one must be reported. Runs once, not per skin. */
import { test, expect } from '@playwright/test';
import { boot, mount, audit, onAir, honestScan, runningAnimations, contrastAudit, wrapFrame, STATIONS } from './kit.mjs';
import { FIXTURE } from './skins.mjs';

const DIRTY = { ...FIXTURE, id: 'kitdirty', label: 'KITDIRTY', load: '/__skinkit/fixture-skin/skin.js?id=kitdirty&fault=dirty' };

test('skin kit self-test: every audit / honesty / motion check reports its planted defect', async ({ page }) => {
  await boot(page, DIRTY);
  await mount(page, DIRTY);
  const found = await audit(page, DIRTY, 'dirty');
  await onAir(page, STATIONS.long120);
  found.push(...await audit(page, DIRTY, 'dirty on air'));
  const expected = [
    /font 6px press start 2p < 8px/,
    /truncated outside a dynamic field: .*A LONG STATIC CAPTION/,
    /truncated without full text .*\[data-rr=station\]/,
    /stray undefined/, /stray "· ·"/, /stray "0K"/,
    /glyphs too narrow \(missing\?\)/,
    /not clickable at its centre: \[data-rr=play\]/,
    /controls overlap: \[data-rr=scan\].*\[data-rr=sleep\]|controls overlap: \[data-rr=sleep\].*\[data-rr=scan\]/,
    /"No song title received" shown while standby/,
  ];
  for (const re of expected) expect(found.some(f => re.test(f)), `audit reports ${re}\n${found.join('\n')}`).toBe(true);
  const honest = await honestScan(page, DIRTY);
  for (const re of [/dishonest label "REC"/, /dishonest label "PITCH"/, /slider other than volume/, /control without an accessible name/]) {
    expect(honest.some(f => re.test(f)), `honesty scan reports ${re}\n${honest.join('\n')}`).toBe(true);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('body')).toHaveClass(/\brr-still\b/);
  expect((await runningAnimations(page)).length, 'ungated CSS animation is reported').toBeGreaterThan(0);
});

test('skin kit self-test: measured contrast reports the planted low-contrast text, and the clean fixture has none', async ({ page }) => {
  await page.setViewportSize({ width: FIXTURE.geometry.full.w, height: FIXTURE.geometry.full.h });
  await boot(page, DIRTY);
  await wrapFrame(page, DIRTY, 'noop');
  await mount(page, DIRTY);
  const dirty = await contrastAudit(page, DIRTY, 'dirty');
  expect(dirty.some(f => /low contrast 1\.\d+:1 < 4\.5 "LOW INK" div\.kf-dirty \(#777777 on #666666\)/.test(f)), `contrast audit reports LOW INK\n${dirty.join('\n')}`).toBe(true);
  // the glyph-hiding style and paused animations are restored
  expect(await page.evaluate(() => !!document.getElementById('__ctHide'))).toBe(false);
  expect(await page.locator('.kf-dirty', { hasText: 'LOW INK' }).evaluate(e => getComputedStyle(e).webkitTextFillColor)).toBe('rgb(119, 119, 119)');

  await page.goto('about:blank');
  await boot(page, FIXTURE);
  await wrapFrame(page, FIXTURE, 'noop');
  await mount(page, FIXTURE);
  const clean = await contrastAudit(page, FIXTURE, 'clean');
  await onAir(page, STATIONS.long120);
  clean.push(...await contrastAudit(page, FIXTURE, 'clean on air'));
  expect(clean).toEqual([]);
});
