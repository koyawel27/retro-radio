/* tz.js — station world clock (C7): countrycode → primary IANA zone.
   CONTRACT: an APPROXIMATION — one zone per country (the US, Canada, Russia
   etc. span several; their local time shows the zone of a representative
   city). stationLocalTime returns 'HH:MM' or null (unknown country, or Intl
   without timeZone support). All Intl access is guarded (plain browsers). */

const ZONES = {
  US: 'America/New_York', CA: 'America/Toronto', MX: 'America/Mexico_City',
  BR: 'America/Sao_Paulo', AR: 'America/Argentina/Buenos_Aires', CL: 'America/Santiago',
  CO: 'America/Bogota', PE: 'America/Lima', VE: 'America/Caracas',
  GB: 'Europe/London', IE: 'Europe/Dublin', FR: 'Europe/Paris', DE: 'Europe/Berlin',
  ES: 'Europe/Madrid', IT: 'Europe/Rome', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels',
  CH: 'Europe/Zurich', AT: 'Europe/Vienna', PL: 'Europe/Warsaw', CZ: 'Europe/Prague',
  SE: 'Europe/Stockholm', NO: 'Europe/Oslo', DK: 'Europe/Copenhagen', FI: 'Europe/Helsinki',
  PT: 'Europe/Lisbon', GR: 'Europe/Athens', RO: 'Europe/Bucharest', HU: 'Europe/Budapest',
  TR: 'Europe/Istanbul', RU: 'Europe/Moscow', UA: 'Europe/Kyiv',
  JP: 'Asia/Tokyo', KR: 'Asia/Seoul', CN: 'Asia/Shanghai', TW: 'Asia/Taipei',
  HK: 'Asia/Hong_Kong', SG: 'Asia/Singapore', MY: 'Asia/Kuala_Lumpur', TH: 'Asia/Bangkok',
  VN: 'Asia/Ho_Chi_Minh', PH: 'Asia/Manila', ID: 'Asia/Jakarta', IN: 'Asia/Kolkata',
  PK: 'Asia/Karachi', AE: 'Asia/Dubai', SA: 'Asia/Riyadh', IL: 'Asia/Jerusalem',
  EG: 'Africa/Cairo', ZA: 'Africa/Johannesburg', NG: 'Africa/Lagos', KE: 'Africa/Nairobi',
  MA: 'Africa/Casablanca', AU: 'Australia/Sydney', NZ: 'Pacific/Auckland',
};

export function stationLocalTime(cc) {
  const zone = ZONES[String(cc || '').toUpperCase()];
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone,
    }).format(new Date());
  } catch {
    return null;
  }
}
