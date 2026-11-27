/* ui/knob.js — the shared rotary control (DECK, TIMBER; SKIN-CONTRACT §4 ui.knob).
   knob(el, { min, max, value, step, onChange, label }) → { set(v), destroy() }
   Input: vertical drag (up = more; 200 px = full travel), mouse wheel, arrow
   keys (±step), PageUp/PageDown (±10 steps), Home/End (min/max). onChange(v)
   fires only for user input that changes the value; set(v) is silent.
   Accessibility: role="slider", aria-valuemin/max/now, aria-label, focusable.
   Rotation: --knob-angle on el, −135deg (min) … +135deg (max); the skin's CSS
   turns whatever it likes with it. Touches nothing outside el. */

const SWEEP = 270;
const TRAVEL_PX = 200;

export function knob(el, opts = {}) {
  const min = Number.isFinite(opts.min) ? opts.min : 0;
  const max = Number.isFinite(opts.max) && opts.max > min ? opts.max : min + 100;
  const step = Number.isFinite(opts.step) && opts.step > 0 ? opts.step : 1;
  const decimals = (String(step).split('.')[1] || '').length;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  const ac = new AbortController();
  const on = (type, fn, o = {}) => el.addEventListener(type, fn, { ...o, signal: ac.signal });

  const snap = v => {
    const n = Number(v);
    if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return null;
    const c = Math.min(max, Math.max(min, n));
    const s = min + Math.round((c - min) / step) * step;
    return Math.min(max, Math.max(min, Number(s.toFixed(decimals))));
  };

  let value = snap(opts.value) ?? min;
  const addedTab = !el.hasAttribute('tabindex');

  function paint() {
    el.setAttribute('aria-valuenow', String(value));
    el.style.setProperty('--knob-angle', (-SWEEP / 2 + SWEEP * (value - min) / (max - min)).toFixed(2) + 'deg');
  }

  function commit(v) {
    const s = snap(v);
    if (s === null || s === value) return;
    value = s;
    paint();
    onChange(value);
  }

  el.classList.add('rr-knob');
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-valuemin', String(min));
  el.setAttribute('aria-valuemax', String(max));
  if (opts.label) el.setAttribute('aria-label', String(opts.label));
  if (addedTab) el.tabIndex = 0;
  paint();

  // vertical drag (pointer capture keeps it on el)
  let drag = null;
  on('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = { id: e.pointerId, y: e.clientY, v: value };
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    el.focus({ preventScroll: true });
  });
  on('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    commit(drag.v + (drag.y - e.clientY) * (max - min) / TRAVEL_PX);
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };
  on('pointerup', end);
  on('pointercancel', end);

  on('wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    commit(value + (e.deltaY < 0 ? step : -step));
  }, { passive: false });

  on('keydown', e => {
    let v;
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': v = value + step; break;
      case 'ArrowDown': case 'ArrowLeft': v = value - step; break;
      case 'PageUp': v = value + step * 10; break;
      case 'PageDown': v = value - step * 10; break;
      case 'Home': v = min; break;
      case 'End': v = max; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();   // the knob owns these keys while focused
    commit(v);
  });

  return {
    set(v) {
      const s = snap(v);
      if (s === null) return;
      value = s;
      paint();
    },
    get value() { return value; },
    destroy() {
      ac.abort();
      drag = null;
      el.classList.remove('rr-knob');
      if (addedTab) el.removeAttribute('tabindex');
    },
  };
}
