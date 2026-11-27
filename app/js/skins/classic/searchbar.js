/* skins/classic/searchbar.js — CLASSIC's browse search controls
   (skin-evolution T1.5; DOM code moved here unchanged from search.js):
   search input + 500 ms debounce, GO, clear button, FILTER drawer toggle,
   active-filter chips, the four <select>s (country/genre options filled
   from engine getFilterLists()), RETRY FILTERS, MORE, the list hint texts
   for search.status and the NET LED writes the search path made.
   CONTRACT: registers a painter with engine/search.js at import time; the
   engine calls it synchronously where the old DOM writes happened. User
   content (country / genre names) only via textContent; innerHTML is static
   hint / placeholder strings only. */

import { $, el, setNet } from '../../dom.js';
import {
  setPainter, more, setQuery, setFilter, loadFilters,
} from '../../engine/search.js';
import { renderList } from './rows.js';

const painter = {
  searchStatus(status, hasMore) {
    if (status === 'loading') {
      el.btnMore.classList.add('hidden');
      el.list.innerHTML = '<div class="hint">SCANNING THE AIRWAVES...</div>';
    } else if (status === 'ok') {
      el.btnMore.classList.toggle('hidden', !hasMore);
      renderList();
    } else if (status === 'emergency') {
      renderList();
      el.list.insertAdjacentHTML('afterbegin',
        '<div class="hint">DATABASE OFFLINE — EMERGENCY STATIONS LOADED</div>');
    }
  },
  filters(phase, lists) {
    if (phase === 'loading') {
      // placeholder while fetching; selects stay unusable until lists arrive
      el.selCountry.innerHTML = '<option value="" disabled selected>LOADING...</option>';
      el.selTag.innerHTML = '<option value="" disabled selected>LOADING...</option>';
      $('btnRetryFilters').classList.add('hidden');
    } else if (phase === 'ok') {
      el.selCountry.innerHTML = '<option value="">ALL COUNTRIES</option>';
      el.selTag.innerHTML = '<option value="">ALL GENRES</option>';
      for (const c of lists.countries) {
        const o = document.createElement('option');
        o.value = c.code;
        o.textContent = c.name.toUpperCase();
        el.selCountry.appendChild(o);
      }
      for (const t of lists.tags) {
        const o = document.createElement('option');
        o.value = t.name;
        o.textContent = t.name.toUpperCase();
        el.selTag.appendChild(o);
      }
    } else if (phase === 'failed') {
      el.selCountry.innerHTML = '<option value="" disabled selected>OFFLINE</option>';
      el.selTag.innerHTML = '<option value="" disabled selected>OFFLINE</option>';
      $('btnRetryFilters').classList.remove('hidden');
    }
  },
  net(online) { setNet(online); },
};

setPainter(painter);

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

let wired = false;

export function initClassicSearchbar() {
  if (wired) return;
  wired = true;
  const debouncedSearch = debounce(() => setQuery(el.searchInput.value), 500);
  el.searchInput.addEventListener('input', debouncedSearch);
  el.btnGo.addEventListener('click', () => setQuery(el.searchInput.value));
  el.searchInput.addEventListener('keydown', e => {
    // fire at once and cancel the trailing debounce so the search never runs twice
    if (e.key === 'Enter') { debouncedSearch.cancel(); el.btnGo.click(); }
  });

  // compact: FILTER ▾ folds the four selects into a drawer (D2)
  el.btnFilters.addEventListener('click', () => {
    el.filterDrawer.classList.toggle('open');
    el.btnFilters.classList.toggle('pressed', el.filterDrawer.classList.contains('open'));
  });

  el.selCountry.addEventListener('change', () => { renderChips(); setFilter('country', el.selCountry.value); });
  el.selTag.addEventListener('change', () => { renderChips(); setFilter('tag', el.selTag.value); });
  el.selSort.addEventListener('change', () => { renderChips(); setFilter('sort', el.selSort.value); });
  el.selBitrate.addEventListener('change', () => { renderChips(); setFilter('bitrate', el.selBitrate.value); });
  el.btnMore.addEventListener('click', () => more());

  // clear-search button appears only when the box has text
  const clearBtn = $('btnClearSearch');
  clearBtn.addEventListener('click', () => {
    debouncedSearch.cancel();
    el.searchInput.value = '';
    clearBtn.classList.add('hidden');
    el.searchInput.focus();
    setQuery('');
  });
  el.searchInput.addEventListener('input', () => {
    clearBtn.classList.toggle('hidden', !el.searchInput.value);
  });

  // country/genre lists failed to load → manual retry
  $('btnRetryFilters').addEventListener('click', () => loadFilters());
}
