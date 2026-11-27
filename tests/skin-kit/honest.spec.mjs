/* Skin kit 2 — Honest control map (PLAN §1.3 item 2, CONCEPTS §1,
   SKIN-CONTRACT §5.5) plus §5.2 (every clickable control has an accessible
   name). Checked in full standby, full on air, the browse drawer and mini.
   User content (list rows, station/song/meta readouts, preset labels and
   filter options) is excluded: a station may legitimately be called "REC FM".
   Per-skin exceptions: skins.mjs honestAllow / sliderAllow. */
import { test, expect } from '@playwright/test';
import { boot, mount, onAir, setSong, openBrowse, closeBrowse, enterMini, honestScan, PLAIN } from './kit.mjs';
import { SKINS } from './skins.mjs';

for (const skin of SKINS) {
  test(`${skin.id}: honest controls — no seek/rec/pitch/frequency/album/alarm furniture, one slider, named controls`, async ({ page }) => {
    await boot(page, skin);
    await mount(page, skin);
    const found = [];
    found.push(...(await honestScan(page, skin)).map(f => 'standby: ' + f));
    await onAir(page, PLAIN[0]);
    await setSong(page, 'Kit Artist - Kit Song');
    found.push(...(await honestScan(page, skin)).map(f => 'on air: ' + f));
    await openBrowse(page, skin);
    found.push(...(await honestScan(page, skin)).map(f => 'browse: ' + f));
    await closeBrowse(page, skin);
    await enterMini(page, skin);
    found.push(...(await honestScan(page, skin)).map(f => 'mini: ' + f));
    expect([...new Set(found)]).toEqual([]);
  });
}
