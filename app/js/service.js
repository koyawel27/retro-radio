/* service.js — the SERVICE PANEL (B5): a flip-open hatch above the status
   bar. CONTRACT: owns every settings toggle (persisted through state.js LS
   keys only), the session data estimate (D7), backup export/import (D10),
   and the keyboard-shortcut reference. Full-window mode only — CSS hides the
   SERVICE button in mini. User content is bound via textContent; imports are
   validated before they touch favorites/history. */

import { $ } from './dom.js';
import { store, save, LS, PRESET_SLOTS } from './state.js';
import { copyText, renderStrip, renderHistory } from './render.js';
import { applyTheme } from './themes.js';

let panel = null;
let dismiss = [];
let mbTimer = null;

function closeServicePanel() {
  panel?.remove();
  panel = null;
  clearInterval(mbTimer);
  mbTimer = null;
  dismiss.forEach(off => off());
  dismiss = [];
}

function toggleRow(label, lsKey, storeKey) {
  const b = document.createElement('button');
  b.className = 'btn btn-tiny svc-toggle';
  b.textContent = label;
  b.classList.toggle('pressed', !!store[storeKey]);
  b.addEventListener('click', () => {
    store[storeKey] = !store[storeKey];
    save(LS[lsKey], store[storeKey]);
    b.classList.toggle('pressed', store[storeKey]);
    if (storeKey === 'datasaver') document.body.classList.toggle('lowbw', store.datasaver);  // VFD LOW BW annunciator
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
  b.textContent = 'COPIED \u2713';
  setTimeout(() => { b.textContent = old; }, 1200);
}

function m3uText() {
  return '#EXTM3U\n' + store.favorites
    .map(f => '#EXTINF:-1,' + (f.name || 'UNKNOWN') + '\n' + f.url_resolved)
    .join('\n') + '\n';
}

function backupObject() {
  return {
    app: 'radio-tron-3000', version: 2,
    favorites: store.favorites, history: store.history, presets: store.presets,
    volume: store.volume, theme: document.body.dataset.theme,
  };
}

/* v2 backups carry the 8 preset slots; v1 backups (Phase 0 era) don't */
function importPresets(list) {
  if (!Array.isArray(list)) return;
  store.presets = Array.from({ length: PRESET_SLOTS }, (_, i) => {
    const p = list[i];
    return p && typeof p === 'object' && p.uuid && p.url_resolved ? p : null;
  });
  save(LS.presets, store.presets);
}

function importBackup(json) {
  const ok = st => st && typeof st === 'object' && st.uuid && st.url_resolved;
  if (Array.isArray(json.favorites)) store.favorites = json.favorites.filter(ok);
  if (Array.isArray(json.history)) store.history = json.history.filter(ok);
  save(LS.fav, store.favorites);
  save(LS.hist, store.history);
  if (json.version >= 2) importPresets(json.presets);
  // volume is applied live by driving the slider audio.js already listens to
  // (audio owns audio.volume; service must not touch the element directly)
  if (Number.isFinite(json.volume)) {
    const v = Math.min(100, Math.max(0, Math.round(json.volume)));
    document.getElementById('vol').value = v;
    document.getElementById('vol').dispatchEvent(new Event('input', { bubbles: true }));
  }
  // theme from the backup is applied (and re-persisted) immediately (B7)
  if (typeof json.theme === 'string' && json.theme) applyTheme(json.theme);
  renderStrip();
  renderHistory();
}

function showServicePanel() {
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
    toggleRow('SFX', 'sfx', 'sfx'),
    toggleRow('AUTO-PLAY', 'autoplay', 'autoplay'),
    toggleRow('LOW BW', 'datasaver', 'datasaver'),
  );

  // session data estimate (D7) — refreshed while the panel is open
  const mb = document.createElement('span');
  mb.className = 'svc-note';
  const paintMB = () => {
    mb.textContent = 'SESSION DATA: ' + (store.estBytes / 1048576).toFixed(1) + ' MB (EST)';
  };
  paintMB();
  mbTimer = setInterval(paintMB, 2000);

  const rowBackup = document.createElement('div');
  rowBackup.className = 'svc-row';
  rowBackup.append(
    actionButton('COPY M3U', b => copyText(m3uText()).then(() => flashCopied(b))),
    actionButton('COPY BACKUP', b => copyText(JSON.stringify(backupObject())).then(() => flashCopied(b))),
  );

  // import: hidden file input, validated in importBackup
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.style.display = 'none';
  file.addEventListener('change', () => {
    const f = file.files && file.files[0];
    if (!f) return;
    f.text().then(t => {
      importBackup(JSON.parse(t));
      flashCopied(rowBackup.lastChild);   // reuse the row for feedback
    }).catch(() => {});
    file.value = '';
  });
  rowBackup.append(file, actionButton('IMPORT', () => file.click()));

  const keys = document.createElement('div');
  keys.className = 'svc-keys';
  keys.textContent =
    'SPACE play/pause \u00B7 \u2191/\u2193 list or volume \u00B7 ENTER tune \u00B7 ' +
    '1-8 preset slots \u00B7 SHIFT+1-8 store current \u00B7 M mute \u00B7 R random \u00B7 ' +
    'F2 skins \u00B7 \u2190/\u2192 presets in mini \u00B7 SLEEP right-click = custom minutes';

  const about = document.createElement('div');
  about.className = 'svc-note';
  about.textContent = 'RADIO-TRON 3000 \u00B7 station data by RADIO-BROWSER.INFO (CC-BY 4.0)';
  const ver = document.createElement('div');
  ver.className = 'svc-note';
  ver.textContent = 'VERSION \u2014';
  const T = window.__TAURI__;
  if (T && T.app && T.app.getVersion) {
    T.app.getVersion().then(v => { ver.textContent = 'VERSION V' + v; }).catch(() => {});
  } else {
    ver.textContent = 'VERSION DEV';
  }

  panel.append(title, rowToggles, mb, rowBackup, keys, about, ver);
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

export function initService() {
  $('btnService').addEventListener('click', showServicePanel);
  document.body.classList.toggle('lowbw', store.datasaver);   // VFD LOW BW annunciator
}
