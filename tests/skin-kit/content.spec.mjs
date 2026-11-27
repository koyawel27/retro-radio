/* Skin kit 5 — Text and content at display scales (PLAN §1.3 item 5, §5).
   For each content set × each Windows scale (deviceScaleFactor 1/1.25/1.5/2)
   the skin is mounted with that data and audited (kit.mjs audit()) in:
   full standby, full on air with the set's probe station(s) and song,
   the browse drawer, and mini. Heuristics and limits: README.md. */
import { test, expect } from '@playwright/test';
import {
  boot, mount, onAir, setSong, audit, openBrowse, closeBrowse, enterMini, leaveMini, visibleRole,
  SCALES, SETS, STATIONS, NO_TITLE,
} from './kit.mjs';
import { SONGS } from '../fixtures/content/index.mjs';
import { SKINS } from './skins.mjs';

/* [station, song|null] probes tuned on air per set */
const PROBES = {
  longNames: [[STATIONS.long120, SONGS.long200], [STATIONS.long60NoSpaces, SONGS.longArtistShortTitle]],
  unicode: [[STATIONS.arabic, SONGS.cjk], [STATIONS.chinese, SONGS.rtl], [STATIONS.html, SONGS.html]],
  missingMeta: [[STATIONS.noMeta, null], [STATIONS.custom, null]],
  empty: [[STATIONS.custom, null]],
  offline: [[STATIONS.normal, SONGS.emoji]],
};

for (const skin of SKINS) {
  for (const setName of Object.keys(PROBES)) {
    for (const scale of SCALES) {
      test(`${skin.id}: text & content — ${setName} @${scale}x`, async ({ browser }) => {
        test.setTimeout(60000);
        const context = await browser.newContext({
          viewport: { width: skin.geometry.full.w, height: skin.geometry.full.h },
          deviceScaleFactor: scale, colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US',
        });
        const page = await context.newPage();
        try {
          const set = SETS[setName];
          await boot(page, skin, { set });
          await mount(page, skin);
          const found = [];
          found.push(...await audit(page, skin, 'standby'));
          for (const [st, song] of PROBES[setName]) {
            await onAir(page, st);
            if (song) await setSong(page, song);
            const tag = `on air ${st.name.slice(0, 24)}`;
            found.push(...await audit(page, skin, tag));
            if (!song) await expect(visibleRole(page, 'song').first(), tag).toContainText(NO_TITLE);
            if (st === STATIONS.html) {
              // <b>&amp; must show as literal text (textContent), never as markup
              const r = await page.evaluate(() => {
                const root = document.getElementById('skinRoot');
                const el = [...root.querySelectorAll('[data-rr="station"]')].find(e => e.getClientRects().length);
                // parsed markup would leave a <b> holding `&"quoted"` / an <i> holding `Markup`
                const parsed = [...root.querySelectorAll('b, i')].filter(e => /"quoted"|^Markup$/.test(e.textContent)).length;
                return { text: el ? el.textContent + ' ' + (el.title || '') : '', b: parsed };
              });
              expect(r.text, 'station name rendered literally').toContain('<b>&amp;"quoted"</b>');
              expect(r.b, 'no <b>/<i> parsed from user content').toBe(0);
            }
          }
          await openBrowse(page, skin);
          found.push(...await audit(page, skin, 'browse'));
          await closeBrowse(page, skin);
          await enterMini(page, skin);
          found.push(...await audit(page, skin, 'mini'));
          await leaveMini(page, skin);
          expect([...new Set(found)]).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  }
}
