/* skins/registry.js — the list of DEVICE skins (SKIN-CONTRACT §1).
   CLASSIC is not in here: it is static markup that is always present and is
   the host's fallback (ARCHITECTURE §4). Each entry:
     { id, label, load: () => import('./<id>/skin.js'), css? }
   `css` is optional; the host defaults to ./<id>/skin.css next to this file.
   Registering a real skin is the orchestrator's one-line edit to SKINS. */

export const SKINS = [
  { id: 'deck', label: 'DECK', load: () => import('./deck/skin.js') },
  { id: 'platter', label: 'PLATTER', load: () => import('./platter/skin.js') },
  { id: 'rack', label: 'RACK', load: () => import('./rack/skin.js') },
  { id: 'flip', label: 'FLIP', load: () => import('./flip/skin.js') },
  { id: 'timber', label: 'TIMBER', load: () => import('./timber/skin.js') },
];

/* TEST SUPPORT ONLY — tests/skin-host.spec.mjs registers fake skins from
   tests/fixtures/skins/ through page.evaluate(import('/js/skins/registry.js')).
   No production code calls this. Replaces an entry with the same id. */
export function registerSkin(entry) {
  if (!entry || typeof entry.id !== 'string' || typeof entry.load !== 'function') {
    throw new Error('registerSkin: {id, load} required');
  }
  const i = SKINS.findIndex(s => s.id === entry.id);
  if (i >= 0) SKINS.splice(i, 1, entry); else SKINS.push(entry);
}
