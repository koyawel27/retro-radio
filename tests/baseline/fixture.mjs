/* CLASSIC baseline fixture (T0.1). ONE fixed data set: the mocked
   radio-browser answers and the localStorage seed. Every value here is part
   of the pixel baseline — changing anything invalidates all snapshots. */

/* frozen wall clock (UTC). LCD clock reads 09:26:53. */
export const FIXED_NOW = '2026-03-14T09:26:53.000Z';
export const FIXED_NOW_MS = Date.parse(FIXED_NOW);

/* seed for the Math.random replacement (mulberry32) */
export const RANDOM_SEED = 0x52543330;

/* every station logo request is answered with this one image */
export const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" shape-rendering="crispEdges">' +
  '<rect width="16" height="16" fill="#203040"/><rect x="2" y="2" width="12" height="12" fill="#e0b040"/>' +
  '<rect x="5" y="5" width="6" height="6" fill="#203040"/></svg>';

const ROWS = [
  // name, country, cc, tags, codec, bitrate, hasLogo
  ['NORTHERN LIGHTS FM', 'Norway', 'NO', 'pop,indie,nordic', 'MP3', 128, true],
  ['RADIO KOBAYASHI CITY POP 24H TOKYO', 'Japan', 'JP', 'city pop,jpop,80s', 'AAC', 192, true],
  ['DEEP HARBOUR JAZZ', 'United Kingdom', 'GB', 'jazz,bebop', 'MP3', 320, false],
  ['KLASSIK WELLE', 'Germany', 'DE', 'classical', 'MP3', 192, true],
  ['SOLAR FLARE ROCK', 'United States Of America', 'US', 'rock,classic rock,hard rock,metal', 'MP3', 128, true],
  ['BOSSA DO MAR', 'Brazil', 'BR', 'bossa nova,mpb', 'AAC+', 64, false],
  ['PARIS MINUIT', 'France', 'FR', 'chanson,lounge', 'MP3', 128, true],
  ['OUTBACK COUNTRY', 'Australia', 'AU', 'country', 'MP3', 96, true],
  ['TEST CARD RADIO', 'Testland', 'TS', '', 'OGG', 0, false],
  ['SYNTHWAVE ARCADE', 'Sweden', 'SE', 'synthwave,retro,electronic', 'MP3', 256, true],
  ['RADIO MONTAGNA', 'Italy', 'IT', 'folk,talk', 'MP3', 128, false],
  ['MADRID NOCHE', 'Spain', 'ES', 'latin,pop', 'AAC', 128, true],
  ['POLAR NEWS 24', 'Finland', 'FI', 'news,talk', 'MP3', 64, true],
  ['SEOUL BEAT', 'South Korea', 'KR', 'kpop,dance', 'AAC', 192, true],
  ['CAPE TOWN GROOVE', 'South Africa', 'ZA', 'afrobeat,house', 'MP3', 128, false],
  ['AMSTERDAM HOUSE CLUB', 'The Netherlands', 'NL', 'house,techno', 'MP3', 320, true],
  ['PRAIRIE GOSPEL', 'Canada', 'CA', 'gospel', 'MP3', 96, false],
  ['MUMBAI MASALA', 'India', 'IN', 'bollywood,filmi', 'AAC', 64, true],
  ['ALPINE ECHO', 'Switzerland', 'CH', 'ambient,chill', 'MP3', 128, true],
  ['LISBOA FADO', 'Portugal', 'PT', 'fado', 'MP3', 128, false],
  ['WARSAW UNDERGROUND', 'Poland', 'PL', 'punk,alternative', 'MP3', 192, true],
  ['BUENOS AIRES TANGO', 'Argentina', 'AR', 'tango', 'MP3', 128, true],
  ['ISTANBUL BRIDGE', 'Turkey', 'TR', 'world,folk', 'AAC', 96, false],
  ['KIWI SURF RADIO', 'New Zealand', 'NZ', 'surf,reggae', 'MP3', 128, true],
  ['VIENNA WALTZ', 'Austria', 'AT', 'classical,waltz', 'MP3', 192, true],
  ['DUBLIN TRAD', 'Ireland', 'IE', 'celtic,folk', 'MP3', 128, false],
  ['MEXICO RANCHERA', 'Mexico', 'MX', 'ranchera,mariachi', 'MP3', 64, true],
  ['ATHENS REBETIKO', 'Greece', 'GR', 'rebetiko', 'MP3', 128, true],
  ['SINGAPORE SMOOTH', 'Singapore', 'SG', 'smooth jazz,soul', 'AAC', 128, false],
  ['CAIRO NIGHTS', 'Egypt', 'EG', 'arabic,pop', 'MP3', 96, true],
];

export const STATIONS = ROWS.map(([name, country, countrycode, tags, codec, bitrate, logo], i) => ({
  stationuuid: `base-${String(i).padStart(3, '0')}`,
  name, country, countrycode, tags, codec, bitrate,
  favicon: logo ? `https://logos.example/${i}.svg` : '',
  homepage: `https://station${i}.example/`,
  url_resolved: `https://stream.example/base-${i}.mp3`,
}));

export const COUNTRIES = [
  { iso_3166_1: 'US', name: 'United States Of America', stationcount: 6000 },
  { iso_3166_1: 'DE', name: 'Germany', stationcount: 4200 },
  { iso_3166_1: 'JP', name: 'Japan', stationcount: 900 },
  { iso_3166_1: 'GB', name: 'United Kingdom', stationcount: 2100 },
  { iso_3166_1: 'TS', name: 'Testland', stationcount: 42 },
  { iso_3166_1: 'XX', name: 'Too Small', stationcount: 3 },   // filtered out (<= 4)
];
export const TAGS = [
  { name: 'pop', stationcount: 500 }, { name: 'rock', stationcount: 400 },
  { name: 'jazz', stationcount: 300 }, { name: 'classical', stationcount: 200 },
];

/* slim record as state.js mini() stores it */
const mini = st => ({
  uuid: st.stationuuid, name: st.name, country: st.country, countrycode: st.countrycode,
  tags: st.tags, codec: st.codec, bitrate: st.bitrate, homepage: st.homepage,
  favicon: st.favicon, url_resolved: st.url_resolved,
});

const CUSTOM = {
  uuid: 'custom-attic-pirate', name: 'ATTIC PIRATE 99.9', country: 'CUSTOM',
  url_resolved: 'https://stream.example/custom-attic.mp3',
};
const OFFLIST = {
  uuid: 'base-off-1', name: 'LIGHTHOUSE SHIPPING FORECAST', country: 'Iceland', countrycode: 'IS',
  tags: 'weather,talk', codec: 'MP3', bitrate: 48, homepage: '', favicon: '',
  url_resolved: 'https://stream.example/off-1.mp3',
};

/* the station resumed on launch (STANDBY) and played for ON AIR / NO SIGNAL:
   browse row 02, preset P2, a favourite; long enough to marquee at 430 px */
export const CURRENT = mini(STATIONS[1]);

const HOUR = 3600000;
const MIN = 60000;

/** localStorage seed (values are JSON-encoded by the init script). */
export function seedFor(theme) {
  return {
    'rr.theme': theme,
    'rr.konami': true,
    'rr.sfx': false,
    'rr.autoplay': false,
    'rr.datasaver': false,
    'rr.volume': 62,
    'rr.last': CURRENT,
    'rr.favorites': [
      mini(STATIONS[1]), mini(STATIONS[4]), mini(STATIONS[2]), CUSTOM,
      mini(STATIONS[9]), OFFLIST, mini(STATIONS[13]),
    ],
    'rr.presets': [
      mini(STATIONS[0]), mini(STATIONS[1]), mini(STATIONS[4]), mini(STATIONS[2]),
      CUSTOM, null, mini(STATIONS[9]), mini(STATIONS[13]),          // P6 empty
    ],
    'rr.history': [
      mini(STATIONS[1]), mini(STATIONS[9]), OFFLIST, mini(STATIONS[3]), mini(STATIONS[6]),
    ],
    'rr.songs': [
      { t: 'Mariya Takeuchi - Plastic Love', s: STATIONS[1].name, at: FIXED_NOW_MS - 4 * MIN },
      { t: 'Tatsuro Yamashita - Ride On Time', s: STATIONS[1].name, at: FIXED_NOW_MS - 9 * MIN },
      { t: 'A Very Long Song Title That Keeps Going Past The Edge Of The Tape (Extended 12 Inch Club Mix)', s: STATIONS[9].name, at: FIXED_NOW_MS - 47 * MIN },
      { t: 'Midnight Runner', s: STATIONS[9].name, at: FIXED_NOW_MS - 52 * MIN },
      { t: 'Miles Davis - So What', s: STATIONS[2].name, at: FIXED_NOW_MS - 2 * HOUR - 3 * MIN },
      { t: 'Unknown Artist', s: '', at: FIXED_NOW_MS - 5 * HOUR },
      { t: 'Beethoven - Symphony No. 7 - II. Allegretto', s: STATIONS[3].name, at: FIXED_NOW_MS - 9 * HOUR - 20 * MIN },
    ],
  };
}
