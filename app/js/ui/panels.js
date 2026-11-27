/* ui/panels.js — the shared panels any skin can open (SKIN-CONTRACT §2/§4
   ui.openService / openSleep / openPicker / stationMenu). The panels are
   CLASSIC's own (#servicePanel, #sleepPanel, #stationMenu): body children
   created on demand and positioned by style.css, so they work while CLASSIC's
   chrome is hidden. Importing this module also injects app/ui.css once
   (<link id="ui-css">) — index.html stays untouched; every ui.css rule is
   scoped to a device skin, so CLASSIC renders exactly as before. */

import {
  showServicePanel, closeServicePanel, isServicePanelOpen, focusDeviceRow, closeAddPanel,
} from '../skins/classic/service.js';
import { showSleepPanel, closeSleepPanel } from '../skins/classic/sleep.js';
import { showStationMenu, closeStationMenu } from './stationlist.js';

export function injectUiCss() {
  if (typeof document === 'undefined' || document.getElementById('ui-css')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../ui.css', import.meta.url).href;
  link.id = 'ui-css';
  document.head.appendChild(link);
}
injectUiCss();

/** toggle the SERVICE panel, exactly like CLASSIC's SERVICE button */
export function openService() {
  showServicePanel();
}

/** the sleep minutes panel: a MouseEvent (anchors above its control, as in
    CLASSIC) or an Element (anchors under it); no argument = CLASSIC's SLEEP */
export function openSleep(evOrAnchor) {
  showSleepPanel(evOrAnchor);
}

/** the skin picker: the SERVICE panel, freshly opened, focused on DEVICE.
    `anchor` is accepted for the contract; the panel keeps its CSS place. */
export function openPicker(anchor) {   // eslint-disable-line no-unused-vars
  // reopen rather than reuse: an open panel's outside-click listener would
  // otherwise close it on the very click that asked for the picker
  if (isServicePanelOpen()) closeServicePanel();
  showServicePanel();
  focusDeviceRow();
}

/** close every shared panel (the host calls this before a skin switch) */
export function closePanels() {
  closeServicePanel();
  closeSleepPanel();
  closeAddPanel();
  closeStationMenu();
}

/** the station context menu (COPY STREAM URL / OPEN HOMEPAGE) at the pointer */
export const stationMenu = (e, st) => showStationMenu(e, st);
