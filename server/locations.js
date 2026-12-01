// Offline gazetteer: turns "Miami, FL" into coordinates and job location strings into points.
// No geocoding API needed, so nothing about where you live leaves your machine.

const CITY_ROWS = `Miami|FL|25.76|-80.19
Fort Lauderdale|FL|26.12|-80.14
Boca Raton|FL|26.37|-80.10
West Palm Beach|FL|26.72|-80.05
Hollywood|FL|26.01|-80.15
Pembroke Pines|FL|26.01|-80.30
Weston|FL|26.10|-80.40
Sunrise|FL|26.17|-80.26
Plantation|FL|26.13|-80.23
Doral|FL|25.82|-80.35
Miramar|FL|25.99|-80.23
Coral Gables|FL|25.72|-80.27
Jupiter|FL|26.93|-80.09
Dania Beach|FL|26.05|-80.14
Deerfield Beach|FL|26.32|-80.10
Delray Beach|FL|26.46|-80.07
Palm Beach Gardens|FL|26.82|-80.14
Orlando|FL|28.54|-81.38
Winter Park|FL|28.60|-81.34
Lake Mary|FL|28.76|-81.32
Apopka|FL|28.68|-81.51
Ocoee|FL|28.57|-81.54
Winter Garden|FL|28.57|-81.59
Maitland|FL|28.63|-81.36
Altamonte Springs|FL|28.66|-81.37
Sanford|FL|28.80|-81.27
Oviedo|FL|28.67|-81.21
Kissimmee|FL|28.29|-81.41
Clermont|FL|28.55|-81.77
Mount Dora|FL|28.80|-81.64
Tampa|FL|27.95|-82.46
St. Petersburg|FL|27.77|-82.64
Jacksonville|FL|30.33|-81.66
Melbourne|FL|28.08|-80.61
Gainesville|FL|29.65|-82.32
Tallahassee|FL|30.44|-84.28
Sarasota|FL|27.34|-82.53
New York|NY|40.71|-74.01
Brooklyn|NY|40.68|-73.94
Jersey City|NJ|40.73|-74.08
Newark|NJ|40.74|-74.17
Stamford|CT|41.05|-73.54
Hartford|CT|41.76|-72.67
Providence|RI|41.82|-71.41
Boston|MA|42.36|-71.06
Cambridge|MA|42.37|-71.11
Philadelphia|PA|39.95|-75.17
Pittsburgh|PA|40.44|-80.00
Washington|DC|38.91|-77.04
Arlington|VA|38.88|-77.10
Reston|VA|38.96|-77.36
McLean|VA|38.93|-77.18
Richmond|VA|37.54|-77.44
Baltimore|MD|39.29|-76.61
Raleigh|NC|35.78|-78.64
Durham|NC|35.99|-78.90
Charlotte|NC|35.23|-80.84
Atlanta|GA|33.75|-84.39
Nashville|TN|36.16|-86.78
Huntsville|AL|34.73|-86.59
New Orleans|LA|29.95|-90.07
Austin|TX|30.27|-97.74
Dallas|TX|32.78|-96.80
Plano|TX|33.02|-96.70
Houston|TX|29.76|-95.37
San Antonio|TX|29.42|-98.49
Denver|CO|39.74|-104.99
Boulder|CO|40.01|-105.27
Salt Lake City|UT|40.76|-111.89
Phoenix|AZ|33.45|-112.07
Las Vegas|NV|36.17|-115.14
San Francisco|CA|37.77|-122.42
South San Francisco|CA|37.65|-122.41
Oakland|CA|37.80|-122.27
San Jose|CA|37.34|-121.89
Mountain View|CA|37.39|-122.08
Palo Alto|CA|37.44|-122.14
Menlo Park|CA|37.45|-122.18
Sunnyvale|CA|37.37|-122.04
Santa Clara|CA|37.35|-121.96
Redwood City|CA|37.49|-122.24
Cupertino|CA|37.32|-122.03
San Mateo|CA|37.56|-122.32
Los Angeles|CA|34.05|-118.24
Santa Monica|CA|34.02|-118.49
San Diego|CA|32.72|-117.16
Irvine|CA|33.68|-117.83
Seattle|WA|47.61|-122.33
Bellevue|WA|47.61|-122.20
Redmond|WA|47.67|-122.12
Portland|OR|45.52|-122.68
Chicago|IL|41.88|-87.63
Minneapolis|MN|44.98|-93.27
Detroit|MI|42.33|-83.05
Columbus|OH|39.96|-83.00
Cleveland|OH|41.50|-81.69
Cincinnati|OH|39.10|-84.51
Indianapolis|IN|39.77|-86.16
Milwaukee|WI|43.04|-87.91
Madison|WI|43.07|-89.40
Kansas City|MO|39.10|-94.58
St. Louis|MO|38.63|-90.20
Omaha|NE|41.26|-95.93`;

const STATE_ROWS = `AL|Alabama|32.8|-86.8
AK|Alaska|64|-150
AZ|Arizona|34.2|-111.7
AR|Arkansas|34.9|-92.4
CA|California|37.2|-119.5
CO|Colorado|39|-105.5
CT|Connecticut|41.6|-72.7
DE|Delaware|39|-75.5
DC|District of Columbia|38.9|-77
FL|Florida|27.8|-81.7
GA|Georgia|32.7|-83.4
HI|Hawaii|20.8|-156.3
ID|Idaho|44.4|-114.6
IL|Illinois|40|-89
IN|Indiana|39.9|-86.3
IA|Iowa|42|-93.5
KS|Kansas|38.5|-98.4
KY|Kentucky|37.5|-85.3
LA|Louisiana|31|-92
ME|Maine|45.4|-69.2
MD|Maryland|39|-76.8
MA|Massachusetts|42.3|-71.8
MI|Michigan|44.3|-85.4
MN|Minnesota|46|-94.3
MS|Mississippi|32.7|-89.7
MO|Missouri|38.4|-92.5
MT|Montana|47|-109.6
NE|Nebraska|41.5|-99.8
NV|Nevada|39.3|-116.6
NH|New Hampshire|43.7|-71.6
NJ|New Jersey|40.1|-74.5
NM|New Mexico|34.4|-106.1
NY|New York|42.9|-75.5
NC|North Carolina|35.6|-79.4
ND|North Dakota|47.5|-100.5
OH|Ohio|40.3|-82.8
OK|Oklahoma|35.6|-97.5
OR|Oregon|43.9|-120.6
PA|Pennsylvania|40.9|-77.8
RI|Rhode Island|41.7|-71.5
SC|South Carolina|33.9|-80.9
SD|South Dakota|44.4|-100.2
TN|Tennessee|35.8|-86.3
TX|Texas|31.5|-99.3
UT|Utah|39.3|-111.7
VT|Vermont|44|-72.7
VA|Virginia|37.5|-78.8
WA|Washington State|47.4|-120.5
WV|West Virginia|38.6|-80.6
WI|Wisconsin|44.6|-89.9
WY|Wyoming|43|-107.5`;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const CITIES = CITY_ROWS.split('\n').map((r) => {
  const [name, st, lat, lng] = r.split('|');
  return { name, st, lat: +lat, lng: +lng, label: `${name}, ${st}`, re: new RegExp(`\\b${esc(name)}\\b`, 'i') };
});

export const STATES = Object.fromEntries(
  STATE_ROWS.split('\n').map((r) => {
    const [abbr, name, lat, lng] = r.split('|');
    return [abbr, { abbr, name, lat: +lat, lng: +lng, re: new RegExp(`\\b${esc(name)}\\b`, 'i') }];
  })
);

const FOREIGN = /\b(london|united kingdom|uk|england|scotland|canada|toronto|vancouver|montreal|ontario|india|bangalore|bengaluru|hyderabad|pune|germany|berlin|munich|france|paris|ireland|dublin|netherlands|amsterdam|spain|madrid|barcelona|poland|warsaw|portugal|lisbon|israel|tel aviv|singapore|japan|tokyo|australia|sydney|melbourne,? australia|brazil|s[aã]o paulo|argentina|colombia|philippines|china|beijing|shanghai|korea|seoul|emea|apac|latam|non-us)\b|(?<!new )mexico\b/i;

// A town you added yourself, because the built-in list doesn't have it. It then behaves like any listed city.
let own = null;
const places = () => (own ? [own, ...CITIES] : CITIES);
export function setCustomPlace(location) {
  const m = location?.custom && location.label.match(/^(.+), ([A-Z]{2})$/);
  own = m ? { name: m[1], st: m[2], lat: location.lat, lng: location.lng, label: location.label, own: true, re: new RegExp(`\\b${esc(m[1])}\\b`, 'i') } : null;
}

/** Check a hand-entered town ("Town, ST" plus "latitude, longitude"). Returns { location } or { error }. */
export function customPlace(label = '', coords = '') {
  const m = String(label).trim().match(/^([^,]{2,60}),\s*([A-Za-z]{2})$/);
  const st = m?.[2].toUpperCase();
  if (!m || !STATES[st]) return { error: 'Type your town as City, ST with a US state, for example Ocala, FL.' };
  const n = String(coords).trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  const lat = Number(n?.[1]);
  const lng = Number(n?.[2]);
  // Covers the US including Alaska, Hawaii and Puerto Rico; mostly catches swapped or unsigned numbers.
  if (!n || lat < 17 || lat > 72 || lng < -180 || lng > -64) return { error: 'Enter coordinates as latitude, longitude, for example 29.19, -82.14.' };
  return { location: { label: `${m[1].trim()}, ${st}`, lat, lng, custom: true } };
}

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 3958.8;
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function stateAbbr(part) {
  const ab = part.match(/,\s*([A-Z]{2})\b/);
  return ab && STATES[ab[1]] ? ab[1] : null;
}
function stateByName(part) {
  for (const s of Object.values(STATES)) if (s.re.test(part)) return s.abbr;
  return null;
}

/** Parse a posting's location text into { remote, us, foreign, points[] }. */
export function jobGeo(loc) {
  const text = loc || '';
  const remote = /remote|anywhere|distributed/i.test(text);
  const parts = text.split(/;|\||\s\/\s|\sor\s/);
  const points = [];
  let usSignal = /united states|\bUSA?\b/i.test(text);
  for (const part of parts) {
    const st = stateAbbr(part);
    if (st) usSignal = true;
    let hit = false;
    for (const c of places()) {
      // A town you added only counts when the posting names its state too.
      if (c.re.test(part) && (c.own ? st === c.st : !st || st === c.st)) {
        points.push({ lat: c.lat, lng: c.lng, label: c.label, approx: false });
        hit = true;
        usSignal = true;
      }
    }
    const fallback = hit ? null : st || stateByName(part);
    if (fallback) {
      usSignal = true;
      points.push({ lat: STATES[fallback].lat, lng: STATES[fallback].lng, label: STATES[fallback].name, approx: true });
    }
  }
  const foreign = FOREIGN.test(text) && !usSignal;
  const us = !foreign && (usSignal || remote);
  return { remote, us, foreign, points };
}

/** Names of known cities within `miles` of a point, nearest first (used to search employers for local work). */
export function nearbyCityNames(lat, lng, miles, max = 12) {
  if (lat == null) return [];
  return places().map((c) => ({ c, d: haversine(lat, lng, c.lat, c.lng) }))
    .filter((x) => x.d <= miles)
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((x) => x.c.name);
}

/** Autocomplete for the onboarding field. */
export function searchPlaces(q = '') {
  const s = q.trim().toLowerCase();
  const all = places().map((c) => c.label);
  return (s ? all.filter((l) => l.toLowerCase().includes(s)) : all).slice(0, 12);
}

export function resolvePlace(label = '') {
  const m = label.trim().match(/^(.*?)(?:,\s*([A-Za-z]{2}))?$/);
  if (!m) return null;
  const name = m[1].trim().toLowerCase();
  const st = m[2]?.toUpperCase();
  const c = places().find((c) => c.name.toLowerCase() === name && (!st || c.st === st));
  return c ? { label: c.label, lat: c.lat, lng: c.lng, ...(c.own && { custom: true }) } : null;
}

/** Nearest known city to raw coordinates (browser geolocation). */
export function nearestPlace(lat, lng) {
  let best = null;
  for (const c of CITIES) {
    const d = haversine(lat, lng, c.lat, c.lng);
    if (!best || d < best.d) best = { d, c };
  }
  return best ? { label: `Near ${best.c.label}`, lat, lng } : null;
}
