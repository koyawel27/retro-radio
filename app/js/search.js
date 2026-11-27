/* search.js — shim (skin-evolution T1.5). Query building, latest-query-wins
   sequencing, MORE paging, the EMERGENCY fallback and the filter lists now
   live in engine/search.js; CLASSIC's search bar, FILTER drawer, chips,
   selects and list hints in skins/classic/searchbar.js. This file keeps
   EXACTLY the old exports so main.js / tests are unchanged.
   CONTRACT (unchanged): latest-query-wins; MORE serialized; on total
   failure of a fresh search, EMERGENCY loads. */

export { buildQuery, doSearch, loadFilters } from './engine/search.js';
export { initClassicSearchbar as initSearch } from './skins/classic/searchbar.js';
