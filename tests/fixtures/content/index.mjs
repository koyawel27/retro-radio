/* Content fixtures for skin verification (T0.2, PLAN.md §5.1).
   DATA ONLY: station payloads in radio-browser shape, song titles, ready-made
   scenarios (mocked API answer + localStorage seed) and two tiny Playwright
   helpers. Nothing here imports from app/ — the record shapes are mirrored
   from app/js/state.js (mini) and app/js/service.js (custom stations), so if
   those change, change them here too.

   Every host is a reserved *.example name: nothing can reach a real server.
   See README.md for the case → PLAN §5.1 map. Check with:
     node tests/fixtures/content/selfcheck.mjs                                */

/* same frozen wall clock as tests/baseline/fixture.mjs (LCD reads 09:26:53) */
export const FIXED_NOW = '2026-03-14T09:26:53.000Z';
export const FIXED_NOW_MS = Date.parse(FIXED_NOW);

const MIN = 60000;
const HOUR = 3600000;

/* cut `text` to exactly n UTF-16 units; never ends on a space */
function fit(text, n) {
  if (text.length < n) throw new Error(`fit: source shorter than ${n}`);
  const s = text.slice(0, n);
  return s.endsWith(' ') ? s.slice(0, -1) + '.' : s;
}

/* ------------------------------------------------------------------ */
/* stations                                                            */
/* ------------------------------------------------------------------ */

/* complete radio-browser payload; `over` replaces fields, `omit` deletes keys
   (a key that is ABSENT, not empty — what the public database really sends
   for some records and what service.js writes for custom stations) */
function station(id, name, over = {}, omit = []) {
  const st = {
    stationuuid: `fx-${id}`,
    name,
    country: 'Testland',
    countrycode: 'TS',
    tags: 'pop,rock',
    codec: 'MP3',
    bitrate: 128,
    homepage: `https://www.${id}.example/`,
    favicon: `https://logos.example/${id}.svg`,
    url_resolved: `https://stream.example/fx/${id}.mp3`,
    url: `https://stream.example/fx/${id}.m3u`,
    ...over,
  };
  for (const k of omit) delete st[k];
  return st;
}

export const STATIONS = {
  /* ---- reference ---- */
  normal: station('normal', 'NORTHERN LIGHTS FM', {
    country: 'Norway', countrycode: 'NO', tags: 'pop,indie,nordic', bitrate: 192,
  }),

  /* ---- long names (PLAN §5.1 "Long station name") ---- */
  long60: station('long60', fit(
    'THE GREAT ATLANTIC OVERNIGHT JAZZ AND BLUES EXPRESS FM 104.9 STEREO BROADCAST', 60), {
    country: 'United Kingdom', countrycode: 'GB', tags: 'jazz,blues',
  }),
  long120: station('long120', fit(
    'RADIO INTERNACIONAL DE LA COSTA DEL SOL PRESENTS THE NONSTOP CLASSIC HITS OF THE SIXTIES ' +
    'SEVENTIES EIGHTIES AND NINETIES ALL DAY AND ALL NIGHT WITHOUT ADVERTS', 120), {
    country: 'Spain', countrycode: 'ES',
    tags: 'oldies,classic hits,60s,70s,80s,90s,spanish,costa del sol,nonstop,commercial free',
  }),
  long60NoSpaces: station('long60-nospace', fit(
    'RADIOSUPERCALIFRAGILISTICEXPIALIDOCIOUSNONSTOPHITMIXSTATIONFM24SEVENLIVE', 60), {
    country: 'Germany', countrycode: 'DE',
    tags: 'averyveryverylongsingletagwithoutanyspacesorcommasinsideit',
  }),

  /* ---- Unicode (PLAN §5.1 "Unicode") ---- */
  accented: station('accented', 'Rádio Çà et Là — Señor Müller’s Æther Østfold Żółć Ñandú', {
    country: 'Côte d’Ivoire', countrycode: 'CI', tags: 'chanson,música,schlager',
  }),
  cyrillic: station('cyrillic', 'Радио Маяк — Москва 103.4 FM Ночной эфир', {
    country: 'Россия', countrycode: 'RU', tags: 'новости,музыка',
  }),
  greek: station('greek', 'Ραδιόφωνο Θεσσαλονίκη — Ελληνικά Τραγούδια', {
    country: 'Ελλάδα', countrycode: 'GR', tags: 'ρεμπέτικο,λαϊκά',
  }),
  chinese: station('cjk-zh', '北京音乐广播 中国之声 经典老歌', {
    country: '中国', countrycode: 'CN', tags: '流行,经典',
  }),
  japanese: station('cjk-ja', 'ラジオ日本 シティポップ・ステーション 東京', {
    country: '日本', countrycode: 'JP', tags: 'シティポップ,邦楽',
  }),
  korean: station('cjk-ko', '서울 라디오 케이팝 방송국', {
    country: '대한민국', countrycode: 'KR', tags: '케이팝,댄스',
  }),
  arabic: station('rtl-ar', 'إذاعة القاهرة الكبرى للموسيقى العربية', {
    country: 'مصر', countrycode: 'EG', tags: 'عربي,طرب',
  }),
  hebrew: station('rtl-he', 'רדיו תל אביב מוזיקה ישראלית 102 FM', {
    country: 'ישראל', countrycode: 'IL', tags: 'מזרחית,פופ',
  }),
  /* astral emoji, a regional-indicator flag and a ZWJ sequence */
  emoji: station('emoji', '🎷 Jazz Café 📻 Night Owl 🦉 24/7 🇧🇷 👩‍🎤', {
    country: 'Brazil', countrycode: 'BR', tags: 'jazz 🎺,lounge 🍸',
  }),
  /* base letters + combining marks (decomposed forms, stacked marks) */
  combining: station('combining',
    'Café Mañana Ångström Việt Z̷a̴l̵g̶ó̷̂̃', {
      country: 'Việt Nam', countrycode: 'VN', tags: 'nhạc,café',
    }),
  /* must render as literal text — proves textContent (AGENTS.md invariant 2) */
  html: station('html', 'RADIO <b>&amp;"quoted"</b> FM', {
    country: '<i>Markup</i> & Co', countrycode: 'TS',
    tags: '<b>bold</b>,&lt;tag&gt;,"quoted"',
  }),

  /* ---- missing metadata (PLAN §5.1 "Missing metadata") ---- */
  noCodec: station('no-codec', 'NO CODEC RADIO', {}, ['codec']),
  bitrate0: station('bitrate-0', 'ZERO BITRATE RADIO', { bitrate: 0 }),
  noCountry: station('no-country', 'STATELESS RADIO', {}, ['country', 'countrycode']),
  emptyTags: station('no-tags', 'UNTAGGED RADIO', { tags: '' }),
  noFavicon: station('no-favicon', 'FACELESS RADIO', { favicon: '' }),
  noHomepage: station('no-homepage', 'HOMELESS RADIO', { homepage: '' }),
  /* everything optional missing at once (stray-separator / "undefined" / "0K" probe) */
  noMeta: station('no-meta', 'BARE CARRIER', { bitrate: 0, tags: '', favicon: '', homepage: '' },
    ['codec', 'country', 'countrycode']),

  /* exactly what service.js submitAdd() passes to toggleFavorite(): a
     `custom-…` uuid, country 'CUSTOM', url_resolved + url and NOTHING else.
     Never part of an API answer — it only lives in storage (see CUSTOM_MINI). */
  custom: {
    uuid: 'custom-attic-pirate-99-9',
    name: 'ATTIC PIRATE 99.9',
    country: 'CUSTOM',
    url_resolved: 'https://stream.example/custom/attic-pirate.mp3',
    url: 'https://stream.example/custom/attic-pirate.mp3',
  },

  /* ---- mixed direction (bidi word order): an RTL name with a Latin run,
     and an LTR name with an Arabic run. In no SET (added after the sets
     were frozen); specs build their own answer from them. ---- */
  mixedDir: station('mixed-rtl', 'راديو سوا BBC World', {
    country: 'United Arab Emirates', countrycode: 'AE', tags: 'news,talk',
  }),
  mixedDirLtr: station('mixed-ltr', 'Radio Monte Carlo راديو مونت كارلو', {
    country: 'United Arab Emirates', countrycode: 'AE', tags: 'pop,arabic',
  }),
};

/* ordinary filler so a list is never ONLY edge cases */
const PLAIN_ROWS = [
  ['DEEP HARBOUR JAZZ', 'United Kingdom', 'GB', 'jazz,bebop', 'MP3', 320],
  ['KLASSIK WELLE', 'Germany', 'DE', 'classical', 'MP3', 192],
  ['SOLAR FLARE ROCK', 'United States Of America', 'US', 'rock,classic rock', 'MP3', 128],
  ['BOSSA DO MAR', 'Brazil', 'BR', 'bossa nova,mpb', 'AAC+', 64],
  ['PARIS MINUIT', 'France', 'FR', 'chanson,lounge', 'MP3', 128],
  ['OUTBACK COUNTRY', 'Australia', 'AU', 'country', 'MP3', 96],
  ['SYNTHWAVE ARCADE', 'Sweden', 'SE', 'synthwave,retro,electronic', 'MP3', 256],
  ['RADIO MONTAGNA', 'Italy', 'IT', 'folk,talk', 'OGG', 128],
  ['POLAR NEWS 24', 'Finland', 'FI', 'news,talk', 'MP3', 64],
  ['CAPE TOWN GROOVE', 'South Africa', 'ZA', 'afrobeat,house', 'AAC', 128],
  ['VIENNA WALTZ', 'Austria', 'AT', 'classical,waltz', 'FLAC', 1411],
];
export const PLAIN = PLAIN_ROWS.map(([name, country, countrycode, tags, codec, bitrate], i) =>
  station(`plain-${String(i).padStart(2, '0')}`, name, {
    country, countrycode, tags, codec, bitrate,
    favicon: i % 3 === 2 ? '' : `https://logos.example/plain-${i}.svg`,
  }));

/** n deterministic browse rows (uuids `row-0000`…). Names vary in length so a
    long list is not uniform; every row is otherwise a complete record. */
export function browseRows(n, start = 0) {
  const places = ['OSLO', 'LIMA', 'KYOTO', 'NAIROBI', 'REYKJAVIK', 'SAN FRANCISCO', 'ULAANBAATAR'];
  const kinds = ['FM', 'JAZZ', 'TALK RADIO', 'CLASSIC ROCK', 'DEEP HOUSE SESSIONS', 'NEWS 24', 'GOLD'];
  const codecs = ['MP3', 'AAC', 'AAC+', 'OGG'];
  const rates = [64, 96, 128, 192, 256, 320];
  return Array.from({ length: n }, (_, k) => {
    const i = start + k;
    const id = `row-${String(i).padStart(4, '0')}`;
    return {
      stationuuid: id,
      name: `${places[i % places.length]} ${kinds[(i * 3) % kinds.length]} ${String(i + 1).padStart(3, '0')}`,
      country: 'Testland',
      countrycode: 'TS',
      tags: i % 4 === 0 ? 'pop' : 'pop,rock,indie',
      codec: codecs[i % codecs.length],
      bitrate: rates[i % rates.length],
      homepage: `https://www.rows.example/${id}`,
      favicon: i % 5 === 0 ? '' : `https://logos.example/${id}.svg`,
      url_resolved: `https://stream.example/rows/${id}.mp3`,
      url: `https://stream.example/rows/${id}.m3u`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* stored shapes                                                       */
/* ------------------------------------------------------------------ */

/** mirror of app/js/state.js mini(): the slim record favourites / presets /
    history / rr.last hold. Uses `uuid`, never `stationuuid`. Absent source
    fields become `undefined` and vanish in JSON, exactly as in the app. */
export const mini = st => ({
  uuid: (st && (st.uuid || st.stationuuid)) || '',
  name: st.name,
  country: st.country,
  countrycode: st.countrycode,
  tags: st.tags,
  codec: st.codec,
  bitrate: st.bitrate,
  homepage: st.homepage || '',
  favicon: st.favicon || '',
  url_resolved: st.url_resolved || st.url,
});

/** the custom station as it sits in rr.favorites after ADD STATION */
export const CUSTOM_MINI = mini(STATIONS.custom);

/* exactly 8 slots: record or null */
function presets(...slots) {
  if (slots.length !== 8) throw new Error('presets: need exactly 8 slots');
  return slots.map(s => (s ? mini(s) : null));
}
const minis = list => list.map(mini);
const EMPTY_PRESETS = [null, null, null, null, null, null, null, null];

/* ------------------------------------------------------------------ */
/* songs                                                               */
/* ------------------------------------------------------------------ */

export const SONGS = {
  normal: 'Mariya Takeuchi - Plastic Love',
  long200: fit(
    'The Midnight Harbour Orchestra feat. The Lighthouse Keepers Choir - A Very Long Song Title That ' +
    'Keeps Going Past The Edge Of The Tape And Around The Spool Again (Extended Twelve Inch Club Mix) ' +
    '[Remastered From The Original Analogue Master Tapes]', 200),
  longArtistShortTitle:
    'The Royal Concertgebouw Philharmonic Orchestra and Chorus of the Netherlands Broadcasting Foundation conducted by Bernard van Haitink - Go',
  shortArtistLongTitle:
    'U2 - I Still Have Not Found What I Am Looking For Although I Have Looked Absolutely Everywhere Twice Including Under The Sofa (Live at the Very Long Arena, 1987)',
  noSeparator: 'Unknown Artist',
  cyrillic: 'Кино - Группа крови',
  cjk: '竹内まりや - プラスティック・ラブ / 鄧麗君 - 月亮代表我的心 / 아이유 - 밤편지',
  rtl: 'فيروز - نسّم علينا الهوى / אריק איינשטיין - אני ואתה',
  emoji: '🎸 Los Ángeles Azules 🎺 - Cómo Te Voy A Olvidar 💔🔥',
  html: 'DJ <b>&amp;"quoted"</b> - <i>Markup</i> Mix',
  empty: '',
  none: null,          // no title received, and never one
};

/* rr.songs record ({t,s,at}); `ago` ms before FIXED_NOW so order is fixed */
const song = (t, st, ago) => ({ t, s: st ? st.name : '', at: FIXED_NOW_MS - ago });

/* ------------------------------------------------------------------ */
/* filter lists                                                        */
/* ------------------------------------------------------------------ */

export const COUNTRIES = [
  { iso_3166_1: 'US', name: 'United States Of America', stationcount: 6000 },
  { iso_3166_1: 'DE', name: 'Germany', stationcount: 4200 },
  { iso_3166_1: 'GB', name: 'The United Kingdom Of Great Britain And Northern Ireland', stationcount: 2100 },
  { iso_3166_1: 'RU', name: 'Россия', stationcount: 1500 },
  { iso_3166_1: 'JP', name: '日本', stationcount: 900 },
  { iso_3166_1: 'EG', name: 'مصر', stationcount: 300 },
  { iso_3166_1: 'TS', name: 'Testland', stationcount: 42 },
  { iso_3166_1: 'XX', name: 'Too Small', stationcount: 3 },   // filtered out by the app (<= 4)
];
export const TAGS = [
  { name: 'pop', stationcount: 500 },
  { name: 'rock', stationcount: 400 },
  { name: 'jazz', stationcount: 300 },
  { name: 'a very long genre tag name that goes on', stationcount: 200 },
  { name: 'музыка', stationcount: 100 },
];

/* ------------------------------------------------------------------ */
/* scenario sets                                                       */
/* ------------------------------------------------------------------ */

const S = STATIONS;
const LONG = [S.long60, S.long120, S.long60NoSpaces];
const UNICODE = [S.accented, S.cyrillic, S.greek, S.chinese, S.japanese, S.korean,
  S.arabic, S.hebrew, S.emoji, S.combining, S.html];
const MISSING = [S.noCodec, S.bitrate0, S.noCountry, S.emptyTags, S.noFavicon, S.noHomepage, S.noMeta];

/** every named API-shaped station (the custom one is storage-only) */
export const ALL_API_STATIONS = [S.normal, ...LONG, ...UNICODE, ...MISSING];

const NORMAL_API = [S.normal, ...PLAIN];

const NORMAL_STORAGE = {
  'rr.favorites': minis([S.normal, PLAIN[0], PLAIN[2], PLAIN[6], PLAIN[4]]),
  'rr.presets': presets(S.normal, PLAIN[0], PLAIN[2], PLAIN[6], PLAIN[4], null, PLAIN[1], PLAIN[8]),
  'rr.history': minis([S.normal, PLAIN[6], PLAIN[1], PLAIN[4]]),
  'rr.songs': [
    song(SONGS.normal, S.normal, 4 * MIN),
    song('Tatsuro Yamashita - Ride On Time', S.normal, 9 * MIN),
    song('Midnight Runner', PLAIN[6], 47 * MIN),
    song('Miles Davis - So What', PLAIN[0], 2 * HOUR + 3 * MIN),
    song('Beethoven - Symphony No. 7 - II. Allegretto', PLAIN[1], 9 * HOUR + 20 * MIN),
  ],
  'rr.volume': 62,
};

/* 48 favourites (the app's cap): every edge case first, then plain filler */
const FAVES_48 = [
  ...minis(ALL_API_STATIONS), CUSTOM_MINI, ...minis(PLAIN),
  ...minis(browseRows(48)),
].slice(0, 48);

const extremesStorage = volume => ({
  'rr.favorites': FAVES_48,
  'rr.presets': presets(S.long120, S.long60NoSpaces, S.arabic, S.emoji, S.custom, S.noMeta, S.chinese, S.normal),
  /* 12 = the app's history cap */
  'rr.history': minis([S.long120, S.hebrew, S.noMeta, S.custom, S.emoji, S.normal, ...PLAIN.slice(0, 6)]),
  /* 50 = the app's log cap */
  'rr.songs': Array.from({ length: 50 }, (_, i) => {
    const titles = [SONGS.long200, SONGS.normal, SONGS.cjk, SONGS.rtl, SONGS.emoji,
      SONGS.longArtistShortTitle, SONGS.shortArtistLongTitle, SONGS.noSeparator];
    const from = [S.long120, S.normal, S.japanese, S.arabic, S.emoji];
    return song(titles[i % titles.length], from[i % from.length], (i * 7 + 1) * MIN);
  }),
  'rr.volume': volume,
});

const ROWS_30 = browseRows(30);
const ROWS_300 = browseRows(300);

export const SETS = {
  /* reference: ordinary names, complete metadata, a little of everything */
  normal: { api: NORMAL_API, storage: NORMAL_STORAGE },

  longNames: {
    api: [...LONG, ...PLAIN.slice(0, 5)],
    storage: {
      'rr.favorites': minis([...LONG, PLAIN[0]]),
      'rr.presets': presets(S.long60, S.long120, S.long60NoSpaces, PLAIN[0], null, S.long120, null, S.long60),
      'rr.history': minis([S.long120, S.long60NoSpaces, S.long60, PLAIN[0]]),
      'rr.songs': [
        song(SONGS.long200, S.long120, 2 * MIN),
        song(SONGS.longArtistShortTitle, S.long60, 11 * MIN),
        song(SONGS.shortArtistLongTitle, S.long60NoSpaces, 25 * MIN),
        song(SONGS.normal, PLAIN[0], 61 * MIN),
      ],
      'rr.volume': 62,
    },
  },

  unicode: {
    api: [...UNICODE, S.normal],
    storage: {
      'rr.favorites': minis(UNICODE),
      'rr.presets': presets(S.accented, S.cyrillic, S.greek, S.chinese, S.japanese, S.arabic, S.hebrew, S.emoji),
      'rr.history': minis([S.korean, S.combining, S.html, S.arabic, S.hebrew, S.emoji]),
      'rr.songs': [
        song(SONGS.cyrillic, S.cyrillic, 3 * MIN),
        song(SONGS.cjk, S.japanese, 8 * MIN),
        song(SONGS.rtl, S.arabic, 15 * MIN),
        song(SONGS.emoji, S.emoji, 33 * MIN),
        song(SONGS.html, S.html, 70 * MIN),
      ],
      'rr.volume': 62,
    },
  },

  missingMeta: {
    api: [...MISSING, S.normal],
    storage: {
      'rr.favorites': [...minis(MISSING), CUSTOM_MINI],
      'rr.presets': presets(S.noCodec, S.bitrate0, S.noCountry, S.emptyTags, S.custom, S.noMeta, null, null),
      'rr.history': [CUSTOM_MINI, ...minis([S.noMeta, S.noFavicon, S.noHomepage])],
      /* one entry whose station name is unknown ('' — addSong stores st.name || '') */
      'rr.songs': [
        song(SONGS.noSeparator, null, 5 * MIN),
        song(SONGS.normal, S.noMeta, 40 * MIN),
      ],
      'rr.volume': 62,
    },
  },

  /* nothing anywhere; the search answers 200 with [] (NOT offline) */
  empty: {
    api: [],
    storage: {
      'rr.favorites': [],
      'rr.presets': EMPTY_PRESETS.slice(),
      'rr.history': [],
      'rr.songs': [],
      'rr.volume': 80,
    },
  },

  /* offline: true → mockApi() aborts every API request on every mirror, so
     the app falls back to its built-in EMERGENCY list (app/js/api.js) */
  offline: {
    api: [],
    offline: true,
    storage: NORMAL_STORAGE,
  },

  /* default = the heaviest combination (300 rows, 48 favourites, volume 100);
     `variants` isolates each PLAN §5.1 extreme as its own { api, storage } */
  extremes: {
    api: ROWS_300,
    storage: extremesStorage(100),
    variants: {
      volume0: { api: ROWS_30, storage: extremesStorage(0) },
      volume100: { api: ROWS_30, storage: extremesStorage(100) },
      rows30: { api: ROWS_30, storage: NORMAL_STORAGE },
      rows300: { api: ROWS_300, storage: NORMAL_STORAGE },
      favourites48: { api: NORMAL_API, storage: extremesStorage(62) },
    },
  },
};

/* ------------------------------------------------------------------ */
/* Playwright helpers                                                  */
/* ------------------------------------------------------------------ */

/* NB: a URL glob cannot match the de1./fi1./nl1. mirror subdomains — RegExp. */
const API = /api\.radio-browser\.info\/json\//;
const LOGOS = /^https:\/\/logos\.example\//;

export const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">' +
  '<rect width="16" height="16" fill="#203040"/><rect x="2" y="2" width="12" height="12" fill="#e0b040"/></svg>';

/** Seed localStorage before the app boots. Values are written as JSON strings,
    exactly like state.js save(). Call BEFORE page.goto(). Extra keys
    (rr.theme, rr.last, rr.sfx, …) can be merged in by the caller:
      seedStorage(page, { ...SETS.unicode.storage, 'rr.theme': 'crt' })       */
export async function seedStorage(page, storage) {
  await page.addInitScript(seed => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
  }, storage);
}

/** Mock the radio-browser endpoints from a set. Call BEFORE page.goto().
    - /json/stations/search honours the app's `offset` and `limit` query
      parameters, so MORE paging walks through a 300-row set 30 at a time
    - /json/countries and /json/tags answer COUNTRIES / TAGS (overridable)
    - set.offline → every API request is aborted (emergency list loads)
    - station logos on logos.example answer one fixed SVG
    Returns { searches } — the search URLs seen so far, in order. */
export async function mockApi(page, set, { countries = COUNTRIES, tags = TAGS } = {}) {
  const seen = { searches: [] };
  await page.route(API, route => {
    if (set.offline) return route.abort();
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.includes('/stations/search')) {
      seen.searches.push(url.href);
      const offset = Number(url.searchParams.get('offset')) || 0;
      const limit = Number(url.searchParams.get('limit')) || set.api.length;
      return route.fulfill({ json: set.api.slice(offset, offset + limit) });
    }
    if (path.includes('/countries')) return route.fulfill({ json: countries });
    if (path.includes('/tags')) return route.fulfill({ json: tags });
    return route.fulfill({ json: [] });
  });
  await page.route(LOGOS, route => route.fulfill({ contentType: 'image/svg+xml', body: LOGO_SVG }));
  return seen;
}
