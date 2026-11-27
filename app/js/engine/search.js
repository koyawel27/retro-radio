/* engine/search.js — browse search (skin-evolution T1.5; logic moved here
   unchanged from search.js).
   CONTRACT: latest-query-wins. A new search bumps searchSeq; any response
   from an older request is discarded. MORE paging is serialized with
   search.loading. On total failure of a fresh search, EMERGENCY loads.
   Fetches go through api.js (8 s timeout per mirror, failover).
   Query state lives in state.js `search` (stations/offset/loading/filters,
   read by scan.js and player.js); the snapshot carries
   search {status, hasMore, count, filtersFailed}. Country/genre lists are
   kept here and read with getFilterLists().

   NO page access here (ENGINE-CONVENTIONS.md purity check). Every write the
   old search.js made to CLASSIC's elements is a synchronous call to the
   registered painter, at the place the write used to happen:
     painter.searchStatus('loading')            fresh search started
     painter.searchStatus('ok', hasMore)        a page arrived (after publish)
     painter.searchStatus('emergency')          fresh search failed (after publish)
     painter.filters('loading' | 'ok' | 'failed', lists)
     painter.net(online)                        NET LED
   Missing painter or hook = nothing painted; the engine still works. */

import { api, EMERGENCY } from '../api.js';
import { search, store } from '../state.js';
import { publish, getState } from './snapshot.js';

const PAGE_SIZE = 30;
const FILTER_NAMES = ['country', 'tag', 'sort', 'bitrate'];
let searchSeq = 0;

let painter = null;

/* the active presentation's synchronous hooks (see header); null clears */
export function setPainter(p) { painter = p || null; }

function paint(hook, ...args) {
  const fn = painter && painter[hook];
  if (typeof fn === 'function') fn.apply(painter, args);
}

const publishSearch = patch => publish({ search: { ...getState().search, ...patch } });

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
    paint('searchStatus', 'loading');
    publishSearch({ status: 'loading', hasMore: false, count: 0 });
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
    const hasMore = !(batch.length < PAGE_SIZE);
    publishSearch({ status: 'ok', hasMore, count: search.stations.length });
    paint('searchStatus', 'ok', hasMore);
    paint('net', true);
  } catch {
    if (my !== searchSeq) return;
    if (reset) {
      search.stations = EMERGENCY.slice();
      publishSearch({ status: 'emergency', hasMore: false, count: search.stations.length });
      paint('searchStatus', 'emergency');
    }
  }
  search.loading = false;
}

/* next page (no-op while one is in flight) */
export function more() { return doSearch(false); }

/* new name query (trimmed) → fresh search */
export function setQuery(text) {
  search.query = String(text ?? '').trim();
  return doSearch(true);
}

/* country | tag | sort | bitrate → fresh search; unknown names are ignored */
export function setFilter(name, value) {
  if (!FILTER_NAMES.includes(name)) return Promise.resolve();
  search[name] = value == null ? '' : String(value);
  return doSearch(true);
}

/* ---- country / genre lists ---- */

let lists = { countries: [], tags: [], failed: false };

/* {countries:[{code,name,count}], tags:[{name,count}], failed} — a copy */
export function getFilterLists() {
  return { countries: lists.countries.slice(), tags: lists.tags.slice(), failed: lists.failed };
}

/* loadFilters() while a load is in flight returns that same promise (one
   request; device skins ask again while the lists are still empty during
   the boot load). filterSeq: only the newest load's result is applied, so
   an older failure can never overwrite a newer success. retryFilters()
   (explicit RETRY) always starts a fresh load. */
let filterSeq = 0;
let filterLoad = null;

export function loadFilters(opts) {
  const fresh = !!(opts && opts.fresh === true);
  if (filterLoad && !fresh) return filterLoad;
  const my = ++filterSeq;
  const p = runFilterLoad(my).finally(() => { if (filterLoad === p) filterLoad = null; });
  filterLoad = p;
  return p;
}

/* explicit RETRY: a fresh load even if one is in flight */
export function retryFilters() { return loadFilters({ fresh: true }); }

async function runFilterLoad(my) {
  // lists are unusable until they arrive
  lists = { countries: [], tags: [], failed: false };
  paint('filters', 'loading', getFilterLists());
  publishSearch({ filtersFailed: false });
  try {
    const [countries, tags] = await Promise.all([
      api('/json/countries'),
      api('/json/tags?limit=80&order=stationcount&reverse=true'),
    ]);
    if (my !== filterSeq) return;   // a newer load took over
    const cs = countries
      .filter(c => c.stationcount > 4)
      .sort((a, b) => b.stationcount - a.stationcount)
      .slice(0, 90);
    lists = {
      countries: cs.map(c => ({ code: c.iso_3166_1, name: c.name, count: c.stationcount })),
      tags: [...tags].map(t => ({ name: t.name, count: t.stationcount })),
      failed: false,
    };
    paint('filters', 'ok', getFilterLists());
    paint('net', true);
  } catch {
    if (my !== filterSeq) return;   // stale failure: never overwrites a newer load
    lists = { countries: [], tags: [], failed: true };
    paint('filters', 'failed', getFilterLists());
    publishSearch({ filtersFailed: true });
    paint('net', false);
  }
}
