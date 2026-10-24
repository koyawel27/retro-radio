/* search.js — browse tab: filter dropdowns, query building, paging.
   CONTRACT: latest-query-wins. A new search bumps searchSeq; any response
   from an older request is discarded. MORE paging is serialized with
   search.loading. On total failure of a fresh search, EMERGENCY loads. */

import { $, el, setNet } from './dom.js';
import { api, EMERGENCY } from './api.js';
import { search, store } from './state.js';
import { renderList } from './render.js';

// search.bitrate lives in state.js's `search` object alongside the rest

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
  if (search.bitrate) p.set('bitrateMin', search.bitrate);
  if (store.datasaver) p.set('bitrateMax', '64');   // LOW BW (D7)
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
    el.list.innerHTML = '<div class="hint">SCANNING THE AIRWAVES...</div>';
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
    // MORE is offered exactly when the last page came back full
    el.btnMore.classList.toggle('hidden', batch.length < PAGE_SIZE);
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
  // placeholder while fetching; selects stay unusable until lists arrive
  el.selCountry.innerHTML = '<option value="" disabled selected>LOADING...</option>';
  el.selTag.innerHTML = '<option value="" disabled selected>LOADING...</option>';
  $('btnRetryFilters').classList.add('hidden');
  try {
    const [countries, tags] = await Promise.all([
      api('/json/countries'),
      api('/json/tags?limit=80&order=stationcount&reverse=true'),
    ]);
    const cs = countries
      .filter(c => c.stationcount > 4)
      .sort((a, b) => b.stationcount - a.stationcount)
      .slice(0, 90);
    el.selCountry.innerHTML = '<option value="">ALL COUNTRIES</option>';
    el.selTag.innerHTML = '<option value="">ALL GENRES</option>';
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
    el.selCountry.innerHTML = '<option value="" disabled selected>OFFLINE</option>';
    el.selTag.innerHTML = '<option value="" disabled selected>OFFLINE</option>';
    $('btnRetryFilters').classList.remove('hidden');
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

/* active-filter chips (compact): one per non-default select, ✕ clears it */
function renderChips() {
  const chips = [];
  const push = sel => {
    if (!sel.value) return;
    const opt = sel.selectedOptions[0];
    chips.push({ sel, label: (opt ? opt.textContent : sel.value) || sel.value });
  };
  push(el.selCountry);
  push(el.selTag);
  if (el.selSort.value !== 'clickcount') push(el.selSort);   // POPULAR is the default
  push(el.selBitrate);
  el.filterChips.innerHTML = '';
  chips.forEach(({ sel, label }) => {
    const c = document.createElement('button');
    c.className = 'chip';
    c.title = 'clear ' + label;
    const t = document.createElement('span');
    t.textContent = label;
    const x = document.createElement('i');
    c.append(t, x);
    c.addEventListener('click', () => {
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
    });
    el.filterChips.appendChild(c);
  });
  el.filterChips.classList.toggle('has', chips.length > 0);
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

  // compact: FILTER ▾ folds the four selects into a drawer (D2)
  el.btnFilters.addEventListener('click', () => {
    el.filterDrawer.classList.toggle('open');
    el.btnFilters.classList.toggle('pressed', el.filterDrawer.classList.contains('open'));
  });

  el.selCountry.addEventListener('change', () => { search.country = el.selCountry.value; renderChips(); doSearch(true); });
  el.selTag.addEventListener('change', () => { search.tag = el.selTag.value; renderChips(); doSearch(true); });
  el.selSort.addEventListener('change', () => { search.sort = el.selSort.value; renderChips(); doSearch(true); });
  el.selBitrate.addEventListener('change', () => { search.bitrate = el.selBitrate.value; renderChips(); doSearch(true); });
  el.btnMore.addEventListener('click', () => doSearch(false));

  // clear-search button appears only when the box has text
  const clearBtn = $('btnClearSearch');
  clearBtn.addEventListener('click', () => {
    debouncedSearch.cancel();
    el.searchInput.value = '';
    search.query = '';
    clearBtn.classList.add('hidden');
    el.searchInput.focus();
    doSearch(true);
  });
  el.searchInput.addEventListener('input', () => {
    clearBtn.classList.toggle('hidden', !el.searchInput.value);
  });

  // country/genre lists failed to load → manual retry
  $('btnRetryFilters').addEventListener('click', () => loadFilters());
}
