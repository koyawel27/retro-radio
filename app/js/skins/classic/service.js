/* skins/classic/service.js — CLASSIC's SERVICE PANEL (B5) and ADD STATION
   panel (D9): a flip-open hatch above the status bar. CONTRACT: DOM only —
   builds/positions/dismisses the panels, owns the body.lowbw annunciator,
   the clipboard buttons, the hidden import file input and the 'ADDED ✓'
   rr:status transient. Every setting, export, import and add goes through
   engine/library.js. Full-window mode only — CSS hides the SERVICE button
   in mini. User content is bound via textContent.
   T2.3: the panel builders are exported so ui/panels.js can open them from
   any skin (the panels are body children positioned by style.css), and the
   panel gains ONE intentional row, DEVICE (PLAN §4.4): one button per skin
   from skinhost listSkins(), the active one pressed; a click asks the host
   to switch (request(id)) and closes the panel. skinhost.js is imported
   lazily — a static import would create a cycle through the host's own
   imports and would break CLASSIC's boot if the host failed to load. */

import { $ } from '../../dom.js';
import { copyText, renderStrip, renderHistory, renderFaves } from '../../render.js';
import { applyTheme } from '../../themes.js';
import { setVolume } from '../../audio.js';
import {
  setPainter, toggleSetting, getSetting, sessionMB,
  m3uText, backupText, importBackup, addStation,
} from '../../engine/library.js';

let panel = null;
let dismiss = [];
let mbTimer = null;

export function closeServicePanel() {
  panel?.remove();
  panel = null;
  clearInterval(mbTimer);
  mbTimer = null;
  dismiss.forEach(off => off());
  dismiss = [];
}

function toggleRow(label, key) {
  const b = document.createElement('button');
  b.className = 'btn btn-tiny svc-toggle';
  b.textContent = label;
  b.classList.toggle('pressed', !!getSetting(key));
  b.addEventListener('click', () => {
    b.classList.toggle('pressed', toggleSetting(key));
  });
  return b;
}

function actionButton(label, fn) {
  const b = document.createElement('button');
  b.className = 'btn btn-tiny';
  b.textContent = label;
  b.addEventListener('click', () => {
    try {
      fn(b);
    } catch { /* keep the hatch usable */ }
  });
  return b;
}

function flashCopied(b) {
  const old = b.textContent;
  b.textContent = 'COPIED ✓';
  setTimeout(() => { b.textContent = old; }, 1200);
}

/* import: the engine restores the store; volume goes live through the
   player's setVolume (store, LS, slider, readout), the theme through themes */
function restore(json) {
  importBackup(json, { setVolume, applyTheme });
  renderStrip();
  renderHistory();
}

/* ---- ADD STATION (D9) ---- */

let addPanel = null;
let addDismiss = [];

export function closeAddPanel() {
  addPanel?.remove();
  addPanel = null;
  addDismiss.forEach(off => off());
  addDismiss = [];
}

function submitAdd(nameEl, urlEl, hintEl) {
  const r = addStation(nameEl.value, urlEl.value);
  if (!r.ok) {
    hintEl.textContent = r.error;
    if (r.field === 'name') nameEl.focus();
    else if (r.field === 'url') urlEl.focus();
    return;
  }
  closeAddPanel();
  renderStrip();
  renderFaves();
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'ADDED ✓', kind: 'pause' } }));
  setTimeout(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })), 1200);
}

function showAddPanel() {
  if (addPanel) { closeAddPanel(); return; }
  addPanel = document.createElement('div');
  addPanel.id = 'addPanel';

  const title = document.createElement('div');
  title.className = 'svc-title';
  title.textContent = 'ADD STATION';

  const name = document.createElement('input');
  name.className = 'add-input';
  name.maxLength = 40;
  name.placeholder = 'STATION NAME';
  name.autocomplete = 'off';

  const url = document.createElement('input');
  url.className = 'add-input';
  url.maxLength = 300;
  url.placeholder = 'STREAM URL — HTTPS://…';
  url.autocomplete = 'off';
  url.spellcheck = false;

  const hint = document.createElement('span');
  hint.className = 'add-hint';

  const row = document.createElement('div');
  row.className = 'svc-row';
  const add = document.createElement('button');
  add.className = 'btn btn-tiny';
  add.textContent = 'ADD';
  const cancel = document.createElement('button');
  cancel.className = 'btn btn-tiny';
  cancel.textContent = 'CANCEL';
  row.append(add, cancel, hint);

  add.addEventListener('click', () => submitAdd(name, url, hint));
  cancel.addEventListener('click', closeAddPanel);
  for (const inp of [name, url]) inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') submitAdd(name, url, hint);
  });

  addPanel.append(title, name, url, row);
  document.body.appendChild(addPanel);
  name.focus();

  // defer so the opening click can't dismiss; outside click / Escape closes
  setTimeout(() => {
    const onClick = ev => { if (addPanel && !addPanel.contains(ev.target)) closeAddPanel(); };
    const onKey = ev => { if (ev.key === 'Escape') closeAddPanel(); };
    addEventListener('click', onClick);
    addEventListener('keydown', onKey);
    addDismiss = [
      () => removeEventListener('click', onClick),
      () => removeEventListener('keydown', onKey),
    ];
  }, 0);
}

/* ---- DEVICE row (skin picker, PLAN §4.4) ---- */

const FALLBACK_SKINS = [{ id: 'classic', label: 'CLASSIC' }];
let host = null;          // the skinhost module once loaded
let hostLoad = null;      // the one import attempt (null module on failure)

function loadHost() {
  if (!hostLoad) {
    hostLoad = import('../../skinhost.js')
      .then(m => { host = m; return m; })
      .catch(() => null);
  }
  return hostLoad;
}

function skinList() {
  let list = [];
  try { list = host && typeof host.listSkins === 'function' ? host.listSkins() || [] : []; } catch { list = []; }
  list = list.filter(s => s && typeof s.id === 'string');
  // CLASSIC is always offered: the picker must be able to go back to it
  if (!list.some(s => s.id === 'classic')) list = [...FALLBACK_SKINS, ...list];
  return list;
}

function activeId() {
  try { return (host && typeof host.activeSkin === 'function' && host.activeSkin()) || 'classic'; } catch { return 'classic'; }
}

function fillDeviceRow(row) {
  const hadFocus = row.contains(document.activeElement) || row.dataset.focus === '1';
  row.replaceChildren();
  const label = document.createElement('span');
  label.className = 'svc-device-label';
  label.textContent = 'DEVICE';
  row.appendChild(label);
  const cur = activeId();
  for (const s of skinList()) {
    const b = document.createElement('button');
    b.className = 'btn btn-tiny svc-device-btn';
    b.dataset.skin = s.id;
    b.textContent = String(s.label || s.id).toUpperCase();
    const on = s.id === cur;
    b.classList.toggle('pressed', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.addEventListener('click', () => {
      closeServicePanel();
      if (on) return;
      try {
        const r = host && typeof host.request === 'function' ? host.request(s.id) : null;
        if (r && typeof r.catch === 'function') r.catch(() => {});
      } catch { /* the host reports its own failures */ }
    });
    row.appendChild(b);
  }
  if (hadFocus) focusIn(row);
}

function focusIn(row) {
  const b = row.querySelector('.svc-device-btn.pressed') || row.querySelector('.svc-device-btn');
  if (b) b.focus();
}

function deviceRow() {
  const row = document.createElement('div');
  row.className = 'svc-row svc-device';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'DEVICE');
  fillDeviceRow(row);
  // repaint once the host import has settled (instant after the first time);
  // data-ready marks the final content (tests wait on it)
  const loaded = !!host;
  loadHost().then(() => {
    if (!loaded && row.isConnected) fillDeviceRow(row);
    row.dataset.ready = '1';
  });
  return row;
}

/* focus the DEVICE row (the picker): the pressed button, else the first */
export function focusDeviceRow() {
  const row = panel && panel.querySelector('.svc-device');
  if (!row) return false;
  row.scrollIntoView({ block: 'nearest' });
  row.dataset.focus = '1';   // keep focus here if the row repaints once the host loads
  focusIn(row);
  return true;
}

export function isServicePanelOpen() { return !!panel; }

/* toggle, exactly as CLASSIC's SERVICE button does */
export function showServicePanel() {
  if (panel) { closeServicePanel(); return; }
  panel = document.createElement('div');
  panel.id = 'servicePanel';

  const title = document.createElement('div');
  title.className = 'svc-title';
  title.textContent = 'SERVICE PANEL';

  // settings toggles (persisted; modules read the store live)
  const rowToggles = document.createElement('div');
  rowToggles.className = 'svc-row';
  rowToggles.append(
    toggleRow('SFX', 'sfx'),
    toggleRow('AUTO-PLAY', 'autoplay'),
    toggleRow('LOW BW', 'datasaver'),
  );

  // session data estimate (D7) — refreshed while the panel is open
  const mb = document.createElement('span');
  mb.className = 'svc-note';
  const paintMB = () => {
    mb.textContent = 'SESSION DATA: ' + sessionMB().toFixed(1) + ' MB (EST)';
  };
  paintMB();
  mbTimer = setInterval(paintMB, 2000);

  const rowBackup = document.createElement('div');
  rowBackup.className = 'svc-row';
  rowBackup.append(
    actionButton('COPY M3U', b => copyText(m3uText()).then(() => flashCopied(b))),
    actionButton('COPY BACKUP', b => copyText(backupText(document.body.dataset.theme)).then(() => flashCopied(b))),
  );

  // import: hidden file input, validated in engine importBackup
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.style.display = 'none';
  file.addEventListener('change', () => {
    const f = file.files && file.files[0];
    if (!f) return;
    f.text().then(t => {
      restore(JSON.parse(t));
      flashCopied(rowBackup.lastChild);   // reuse the row for feedback
    }).catch(() => {});
    file.value = '';
  });
  rowBackup.append(file,
    actionButton('IMPORT', () => file.click()),
    actionButton('ADD STATION', () => { closeServicePanel(); showAddPanel(); }));

  const keys = document.createElement('div');
  keys.className = 'svc-keys';
  keys.textContent =
    'SPACE play/pause · ↑/↓ list or volume · ENTER tune · ' +
    '1-8 preset slots · SHIFT+1-8 store current · M mute · R random · ' +
    'F2 skins · ←/→ presets in mini · SLEEP right-click = custom minutes';

  const about = document.createElement('div');
  about.className = 'svc-note';
  about.textContent = 'RADIO-TRON 3000 · station data by RADIO-BROWSER.INFO (CC-BY 4.0)';
  const ver = document.createElement('div');
  ver.className = 'svc-note';
  ver.textContent = 'VERSION —';
  const T = window.__TAURI__;
  if (T && T.app && T.app.getVersion) {
    T.app.getVersion().then(v => { ver.textContent = 'VERSION V' + v; }).catch(() => {});
  } else {
    ver.textContent = 'VERSION DEV';
  }

  // DEVICE: the last control row, right above the separated keys/about
  // footer — everything above it renders exactly as before (PLAN §4.4)
  panel.append(title, rowToggles, mb, rowBackup, deviceRow(), keys, about, ver);
  document.body.appendChild(panel);

  // defer so the opening click can't dismiss; outside click / Escape closes
  setTimeout(() => {
    const onClick = ev => { if (panel && !panel.contains(ev.target) && ev.target.id !== 'btnService') closeServicePanel(); };
    const onKey = ev => { if (ev.key === 'Escape') closeServicePanel(); };
    addEventListener('click', onClick);
    addEventListener('keydown', onKey);
    dismiss = [
      () => removeEventListener('click', onClick),
      () => removeEventListener('keydown', onKey),
    ];
  }, 0);
}

/* VFD LOW BW annunciator, painted synchronously wherever the engine flips it */
const painter = {
  lowBw(on) { document.body.classList.toggle('lowbw', on); },
};

export function initClassicService() {
  setPainter(painter);
  $('btnService').addEventListener('click', showServicePanel);
}

