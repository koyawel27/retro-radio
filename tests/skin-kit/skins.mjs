/* The skins under test (skin kit, T2.4). One entry per DEVICE skin; the kit
   generates the same tests for every entry that is present.

   A real skin is included only when its module exists on disk at test time
   (app/js/skins/<id>/skin.js), so the kit runs green before a skin lands and
   covers it automatically from the moment it does. The kit's own fixture
   skin (tests/skin-kit/fixture-skin/) is always included.

   Fields
     id, label      registry id and the label the host shows ("<LABEL> NEEDS w×h")
     load           module URL as the page imports it
     css            stylesheet URL (fixture only; real skins use the default)
     geometry       expected contract geometry (CONCEPTS §7 comparison table);
                    minFull only for resize 'height' (the size the fit check needs)
     miniRoles      §7 roles that must be visible in the mini layout; an inner
                    array means "any one of these"
     truncatable    roles (or CSS selectors starting with . # [) whose text may be
                    shortened (ellipsis / marquee) — PLAN §5.2 "designated dynamic
                    fields"; add a skin's label/spine/sleeve selectors here
     honestAllow    RegExps: control text that matches the dishonest-word
                    pattern but is explicitly allowed by CONCEPTS for this skin
     sliderAllow    CSS selectors (inside #skinRoot) allowed to be a slider
                    besides the volume control
     contrastAllow  CSS selectors exempt from the measured-contrast audit; ONLY
                    the WCAG 1.4.3 exemptions (logotype, pure decoration), each
                    with its CONCEPTS reference in a comment
   Restrict a run to some skins:  SKINKIT_ONLY=deck,kitfix npx playwright test … */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const APP_SKINS = fileURLToPath(new URL('../../app/js/skins/', import.meta.url));

const DEFAULT_MINI = ['play', 'stop', 'volume', 'mini', 'station', 'drag', ['song', 'status']];
const DEFAULT_TRUNC = ['station', 'song', 'list', 'preset'];

const base = over => ({
  miniRoles: DEFAULT_MINI,
  truncatable: DEFAULT_TRUNC,
  honestAllow: [],
  sliderAllow: [],
  contrastAllow: [],
  ...over,
});

/* the kit's own fully-honest fixture skin (always present) */
export const FIXTURE = base({
  id: 'kitfix',
  label: 'KITFIX',
  fixture: true,
  load: '/__skinkit/fixture-skin/skin.js?id=kitfix',
  css: '/__skinkit/fixture-skin/skin.css',
  geometry: { full: { w: 640, h: 380, resize: 'none' }, mini: { w: 400, h: 110 }, drawer: { h: 240 } },
});

/* CONCEPTS §7 numbers. Per-skin mini parity follows CONCEPTS §2–§6; entries
   marked "provisional" should be confirmed by the skin's own agent. */
export const KNOWN = [
  base({
    id: 'deck', label: 'DECK',
    geometry: { full: { w: 880, h: 420, resize: 'none' }, mini: { w: 400, h: 110 }, drawer: { h: 260 } },
  }),
  base({
    id: 'platter', label: 'PLATTER',
    geometry: { full: { w: 720, h: 470, resize: 'none' }, mini: { w: 250, h: 250 }, drawer: { h: 300 } },
    // "the 45": click = play/pause, wheel = volume, hub = status (provisional)
    miniRoles: ['play', 'volume', 'mini', 'drag', ['status', 'song', 'station']],
  }),
  base({
    id: 'rack', label: 'RACK',
    // height-resizable: the fit check needs only minFull (440×420)
    geometry: { full: { w: 440, h: 596, resize: 'height' }, minFull: { w: 440, h: 420 }, mini: { w: 440, h: 28 }, drawer: { h: 0 } },
    // shade strip: play, stop, ticker (station/song), preset step, volume, restore
    miniRoles: ['play', 'stop', 'volume', 'mini', 'drag', ['station', 'song']],
  }),
  base({
    id: 'timber', label: 'TIMBER',
    geometry: { full: { w: 900, h: 400, resize: 'none' }, mini: { w: 400, h: 120 }, drawer: { h: 280 } },
    // CONCEPTS §4: the TUNING knob is an index into the station list (honest)
    honestAllow: [/^TUNING$/i],
    sliderAllow: ['[aria-label*="TUNING" i]'],
  }),
  base({
    id: 'flip', label: 'FLIP',
    // one size: it *is* the mini, so the contract mini equals full
    geometry: { full: { w: 560, h: 210, resize: 'none' }, mini: { w: 560, h: 210 }, drawer: { h: 320 } },
  }),
].map(s => ({ ...s, load: `/js/skins/${s.id}/skin.js` }));

const only = (process.env.SKINKIT_ONLY || '').split(',').map(s => s.trim()).filter(Boolean);

export const SKINS = [FIXTURE, ...KNOWN.filter(s => existsSync(APP_SKINS + s.id + '/skin.js'))]
  .filter(s => !only.length || only.includes(s.id));

/* the kit's helper skins (never tested themselves) */
export const HELPERS = {
  kitalt: { load: '/__skinkit/fixture-skin/skin.js?id=kitalt' },
  kitthrow: { load: '/__skinkit/fixture-skin/skin.js?id=kitthrow&fault=mount' },
  kitbad: { load: '/__skinkit/fixture-skin/skin.js?id=kitbad&fault=contract' },
  kitbig: { load: '/__skinkit/fixture-skin/skin.js?id=kitbig&fault=large' },
  kitimport: { load: '/__skinkit/fixture-skin/throw-on-import.js' },
  kitdirty: { load: '/__skinkit/fixture-skin/skin.js?id=kitdirty&fault=dirty' },
};
