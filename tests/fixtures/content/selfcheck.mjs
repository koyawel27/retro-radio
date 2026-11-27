/* Plain-node self-check for the content fixtures (no browser, < 1 s).
   NOT a Playwright spec on purpose (no .spec/.test in the name), so
   `npm run test` never picks it up. Run from the repo root:
     node tests/fixtures/content/selfcheck.mjs                                */
import assert from 'node:assert/strict';
import * as fx from './index.mjs';

const { STATIONS: S, SONGS, SETS, PLAIN, ALL_API_STATIONS, browseRows, mini, CUSTOM_MINI } = fx;
const uuidOf = st => (st && (st.uuid || st.stationuuid)) || '';
const validHttps = u => { const x = new URL(u); return x.protocol === 'https:' && x.hostname.endsWith('.example'); };

/* --- stations --- */
const REQUIRED = ['normal', 'long60', 'long120', 'long60NoSpaces', 'accented', 'cyrillic', 'greek',
  'chinese', 'japanese', 'korean', 'arabic', 'hebrew', 'emoji', 'combining', 'html', 'noCodec',
  'bitrate0', 'noCountry', 'emptyTags', 'noFavicon', 'noHomepage', 'custom'];
for (const k of REQUIRED) assert.ok(S[k], `STATIONS.${k} missing`);

const everything = [...Object.values(S), ...PLAIN, ...browseRows(300)];
const ids = everything.map(uuidOf);
assert.ok(ids.every(Boolean), 'station without id');
assert.equal(new Set(ids).size, ids.length, 'duplicate uuid');
for (const st of everything) {
  assert.ok(validHttps(st.url_resolved), `bad url_resolved: ${st.name}`);
  for (const k of ['url', 'homepage', 'favicon']) if (st[k]) assert.ok(validHttps(st[k]), `bad ${k}: ${st.name}`);
}
for (const st of ALL_API_STATIONS) assert.ok(st.stationuuid && !('uuid' in st), 'API shape uses stationuuid');

assert.equal(S.long60.name.length, 60);
assert.ok(S.long60.name.includes(' '));
assert.equal(S.long120.name.length, 120);
assert.ok(S.long120.name.includes(' '));
assert.equal(S.long60NoSpaces.name.length, 60);
assert.ok(!/\s/.test(S.long60NoSpaces.name));
for (const k of ['long60', 'long120']) assert.equal(S[k].name, S[k].name.trim());

assert.match(S.accented.name, /[À-ſ]/);
assert.match(S.cyrillic.name, /\p{Script=Cyrillic}/u);
assert.match(S.greek.name, /\p{Script=Greek}/u);
assert.match(S.chinese.name, /\p{Script=Han}/u);
assert.match(S.japanese.name, /\p{Script=Katakana}/u);
assert.match(S.korean.name, /\p{Script=Hangul}/u);
assert.match(S.arabic.name, /\p{Script=Arabic}/u);
assert.match(S.hebrew.name, /\p{Script=Hebrew}/u);
assert.match(S.emoji.name, /\p{Extended_Pictographic}/u);
assert.match(S.combining.name, /\p{Mn}/u);
assert.ok(S.html.name.includes('<b>&amp;"quoted"</b>'));

assert.ok(!('codec' in S.noCodec));
assert.equal(S.bitrate0.bitrate, 0);
assert.ok(!('country' in S.noCountry) && !('countrycode' in S.noCountry));
assert.equal(S.emptyTags.tags, '');
assert.equal(S.noFavicon.favicon, '');
assert.equal(S.noHomepage.homepage, '');
assert.deepEqual(Object.keys(S.custom).sort(), ['country', 'name', 'url', 'url_resolved', 'uuid']);
assert.ok(S.custom.uuid.startsWith('custom-') && S.custom.country === 'CUSTOM');

/* --- songs --- */
assert.equal(SONGS.long200.length, 200);
assert.equal(SONGS.none, null);
assert.equal(SONGS.empty, '');
{
  const [a1, t1] = SONGS.longArtistShortTitle.split(' - ');
  assert.ok(a1.length > 80 && t1.length < 10);
  const [a2, t2] = SONGS.shortArtistLongTitle.split(' - ');
  assert.ok(a2.length < 10 && t2.length > 80);
}
assert.match(SONGS.cyrillic, /\p{Script=Cyrillic}/u);
assert.match(SONGS.cjk, /\p{Script=Han}/u);
assert.match(SONGS.rtl, /\p{Script=Arabic}/u);
assert.match(SONGS.rtl, /\p{Script=Hebrew}/u);
assert.match(SONGS.emoji, /\p{Extended_Pictographic}/u);

/* --- sets --- */
const KEYS = ['rr.favorites', 'rr.history', 'rr.presets', 'rr.songs', 'rr.volume'];
const MINI_KEYS = Object.keys(mini(S.normal));
function checkSet(name, set) {
  assert.ok(Array.isArray(set.api), `${name}.api`);
  assert.deepEqual(Object.keys(set.storage).sort(), KEYS, `${name}.storage keys`);
  const st = JSON.parse(JSON.stringify(set.storage));       // as localStorage will hold it
  assert.equal(st['rr.presets'].length, 8, `${name} presets length`);
  assert.ok(st['rr.favorites'].length <= 48, `${name} favourites cap`);
  assert.ok(st['rr.history'].length <= 12, `${name} history cap`);
  assert.ok(st['rr.songs'].length <= 50, `${name} log cap`);
  const recs = [...st['rr.favorites'], ...st['rr.history'], ...st['rr.presets'].filter(Boolean)];
  for (const r of recs) {
    assert.ok(r.uuid && !('stationuuid' in r), `${name}: stored record must use uuid`);
    assert.ok(r.url_resolved && typeof r.name === 'string', `${name}: record incomplete`);
    for (const k of Object.keys(r)) assert.ok(MINI_KEYS.includes(k), `${name}: non-mini key ${k}`);
  }
  for (const list of ['rr.favorites', 'rr.history']) {
    const u = st[list].map(r => r.uuid);
    assert.equal(new Set(u).size, u.length, `${name}: duplicate in ${list}`);
  }
  for (const s of st['rr.songs']) {
    assert.deepEqual(Object.keys(s).sort(), ['at', 's', 't'], `${name}: song shape`);
    assert.ok(s.t && typeof s.s === 'string' && Number.isInteger(s.at) && s.at < fx.FIXED_NOW_MS);
  }
  const v = st['rr.volume'];
  assert.ok(Number.isInteger(v) && v >= 0 && v <= 100, `${name} volume`);
  const a = set.api.map(uuidOf);
  assert.equal(new Set(a).size, a.length, `${name}: duplicate api row`);
  assert.ok(set.api.every(x => x.stationuuid), `${name}: api rows are API-shaped`);
}
for (const k of ['normal', 'longNames', 'unicode', 'missingMeta', 'empty', 'offline', 'extremes']) {
  assert.ok(SETS[k], `SETS.${k} missing`);
  checkSet(k, SETS[k]);
}
for (const [k, v] of Object.entries(SETS.extremes.variants)) checkSet('extremes.' + k, v);

const E = SETS.empty;
assert.equal(E.api.length, 0);
assert.equal(E.storage['rr.favorites'].length, 0);
assert.ok(E.storage['rr.presets'].every(p => p === null));
assert.equal(E.storage['rr.history'].length, 0);
assert.equal(E.storage['rr.songs'].length, 0);
assert.equal(SETS.offline.offline, true);

const X = SETS.extremes;
assert.equal(X.api.length, 300);
assert.equal(X.storage['rr.favorites'].length, 48);
assert.equal(X.variants.volume0.storage['rr.volume'], 0);
assert.equal(X.variants.volume100.storage['rr.volume'], 100);
assert.equal(X.variants.rows30.api.length, 30);
assert.equal(X.variants.rows300.api.length, 300);
assert.equal(X.variants.favourites48.storage['rr.favorites'].length, 48);
assert.ok(SETS.missingMeta.storage['rr.favorites'].some(f => f.uuid === CUSTOM_MINI.uuid));
assert.equal(typeof fx.seedStorage, 'function');
assert.equal(typeof fx.mockApi, 'function');

console.log(`content fixtures OK — ${Object.keys(S).length} named stations, ${ids.length} unique ids, ` +
  `${Object.keys(SONGS).length} songs, ${Object.keys(SETS).length} sets (+${Object.keys(X.variants).length} extreme variants)`);
