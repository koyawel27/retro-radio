/* search.js — browse tab: filter dropdowns, query building, paging.
   CONTRACT: latest-query-wins. A new search bumps searchSeq; any response
   from an older request is discarded. MORE paging is serialized with
   search.loading. On total failure of a fresh search, EMERGENCY loads. */

import { el, setNet } from './dom.js';
import { api, EMERGENCY } from './api.js';
import { search } from './state.js';
import { renderList } from './render.js';

const PAGE_SIZE = 30;
let searchSeq = 0;

export function buildQuery(offset) {
  const p = new URLSearchParams({
    hidebroken: 'true',
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });
  if (search.query) p.set('name', search.query);
  if (search.country) p.set('countrycode', search.country);
  if (search.tag) p.set('tag', search.tag);
  if (search.sort === 'clickcount') { p.set('order', 'clickcount'); p.set('reverse', 'true'); }
  else if (search.sort === 'votes') { p.set('order', 'votes'); p.set('reverse', 'true'); }
  else if (search.sort === 'name_asc') { p.set('order', 'name'); p.set('reverse', 'false'); }
  else if (search.sort === 'name_desc') { p.set('order', 'name'); p.set('reverse', 'true'); }
  return '/json/stations/search?' + p.toString();
}

export async function doSearch(reset) {
  if (reset) {
    search.offset = 0;
    search.stations = [];
    el.btnMore.classList.add('hidden');
    el.list.innerHTML = '<div class="hint" id="listHint">SCANNING THE AIRWAVES...</div>';
  } else if (search.loading) {
    return;                    // one MORE-page fetch at a time
  }
  const my = ++searchSeq;
  search.loading = true;
  try {
    const batch = await api(buildQuery(search.offset));
    if (my !== searchSeq) return;   // a newer query took over while we fetched
    search.stations = search.stations.concat(batch);
    search.offset += batch.length;
    if (batch.length >= PAGE_SIZE) el.btnMore.classList.remove('hidden');
    renderList();
    setNet(true);
  } catch {
    if (my !== searchSeq) return;
    if (reset) {
      search.stations = EMERGENCY.slice();
      renderList();
      el.list.insertAdjacentHTML('afterbegin',
        '<div class="hint">DATABASE OFFLINE \u2014 EMERGENCY STATIONS LOADED</div>');
    }
  }
  search.loading = false;
}

export async function loadFilters() {
  try {
    const [countries, tags] = await Promise.all([
      api('/json/countries'),
      api('/json/tags?limit=80&order=stationcount&reverse=true'),
    ]);
    const cs = countries
      .filter(c => c.stationcount > 4)
      .sort((a, b) => b.stationcount - a.stationcount)
      .slice(0, 90);
    for (const c of cs) {
      const o = document.createElement('option');
      o.value = c.iso_3166_1;
      o.textContent = c.name.toUpperCase();
      el.selCountry.appendChild(o);
    }
    for (const t of tags) {
      const o = document.createElement('option');
      o.value = t.name;
      o.textContent = t.name.toUpperCase();
      el.selTag.appendChild(o);
    }
    setNet(true);
  } catch {
    setNet(false);
  }
}

/* ---- wiring ---- */

function debounce(fn, ms) {
  let t;
  const wrapped = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function initSearch() {
  const debouncedSearch = debounce(() => {
    search.query = el.searchInput.value.trim();
    doSearch(true);
  }, 500);
  el.searchInput.addEventListener('input', debouncedSearch);
  el.btnGo.addEventListener('click', () => {
    search.query = el.searchInput.value.trim();
    doSearch(true);
  });
  el.searchInput.addEventListener('keydown', e => {
    // fire at once and cancel the trailing debounce so the search never runs twice
    if (e.key === 'Enter') { debouncedSearch.cancel(); el.btnGo.click(); }
  });

  el.selCountry.addEventListener('change', () => { search.country = el.selCountry.value; doSearch(true); });
  el.selTag.addEventListener('change', () => { search.tag = el.selTag.value; doSearch(true); });
  el.selSort.addEventListener('change', () => { search.sort = el.selSort.value; doSearch(true); });
  el.btnMore.addEventListener('click', () => doSearch(false));
}
