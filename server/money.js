// Make pay comparable across cities. $150k in San Francisco and $150k in Fort Lauderdale are not the same
// money once state income tax and living costs come out. We convert every salary into "what it's worth
// where you live" and rank on that.
//
// These numbers are deliberately rough (state tax ~ effective rate for a single filer at $100-150k;
// living cost ~ relative, rent-heavy, 1.0 = a typical US metro). Good enough to rank, not to budget.
import { STATES } from './locations.js';

export const STATE_TAX = {
  AL: 4, AK: 0, AZ: 2.5, AR: 3.9, CA: 7, CO: 4.4, CT: 5, DE: 5, DC: 6.5, FL: 0, GA: 5.4, HI: 7.5, ID: 5.5, IL: 4.95,
  IN: 3, IA: 4.5, KS: 5, KY: 4, LA: 3.5, ME: 6, MD: 6.5, MA: 5, MI: 4.25, MN: 6.5, MS: 4.4, MO: 4.5, MT: 5.5, NE: 5,
  NV: 0, NH: 0, NJ: 5, NM: 4.5, NY: 6, NC: 4.25, ND: 2, OH: 3, OK: 4.5, OR: 8.5, PA: 3.1, RI: 4.5, SC: 6, SD: 0,
  TN: 0, TX: 0, UT: 4.65, VT: 6, VA: 5.5, WA: 0, WV: 5, WI: 5.3, WY: 0,
};
const CITY_TAX = { 'New York': 3.5, Brooklyn: 3.5 };

const CITY_COL = {
  'San Francisco': 1.45, 'South San Francisco': 1.4, Oakland: 1.35, 'San Jose': 1.4, 'Mountain View': 1.45, 'Palo Alto': 1.5,
  'Menlo Park': 1.5, Sunnyvale: 1.42, 'Santa Clara': 1.4, 'Redwood City': 1.42, Cupertino: 1.45, 'San Mateo': 1.42,
  'New York': 1.4, Brooklyn: 1.3, 'Jersey City': 1.25, Newark: 1.05, Stamford: 1.2, Boston: 1.3, Cambridge: 1.32,
  Seattle: 1.25, Bellevue: 1.28, Redmond: 1.25, 'Los Angeles': 1.25, 'Santa Monica': 1.32, 'San Diego': 1.22, Irvine: 1.25,
  Washington: 1.22, Arlington: 1.2, McLean: 1.2, Reston: 1.15, Baltimore: 0.98, Richmond: 0.95,
  Miami: 1.12, 'Coral Gables': 1.18, Doral: 1.08, 'Fort Lauderdale': 1.08, Hollywood: 1.04, 'Boca Raton': 1.08,
  'West Palm Beach': 1.05, Jupiter: 1.08, 'Palm Beach Gardens': 1.08, Weston: 1.08, Orlando: 0.98, 'Winter Park': 1.0,
  'Lake Mary': 0.98, Tampa: 1.0, 'St. Petersburg': 0.98, Jacksonville: 0.93, Melbourne: 0.92, Gainesville: 0.9, Tallahassee: 0.9, Sarasota: 1.0,
  Denver: 1.08, Boulder: 1.15, Austin: 1.05, Dallas: 0.98, Plano: 1.0, Houston: 0.95, 'San Antonio': 0.9,
  Chicago: 1.05, Portland: 1.05, Philadelphia: 1.02, Pittsburgh: 0.9, Atlanta: 1.0, Nashville: 1.0, Charlotte: 0.97,
  Raleigh: 0.97, Durham: 0.97, Huntsville: 0.88, 'Salt Lake City': 0.98, Phoenix: 0.98, 'Las Vegas': 0.97,
  Minneapolis: 1.0, Detroit: 0.9, Columbus: 0.9, Cleveland: 0.87, Cincinnati: 0.88, Indianapolis: 0.88,
  Milwaukee: 0.9, Madison: 0.95, 'Kansas City': 0.9, 'St. Louis': 0.88, Omaha: 0.88, 'New Orleans': 0.95, Providence: 1.0, Hartford: 0.95,
};
const STATE_COL = { CA: 1.2, NY: 1.1, MA: 1.15, WA: 1.1, HI: 1.3, DC: 1.2, NJ: 1.1, CT: 1.05, MD: 1.02, CO: 1.03, OR: 1.03 };

export function placeOf(label = '') {
  const clean = String(label).replace(/^Near /, '').trim();
  const m = clean.match(/^(.*),\s*([A-Z]{2})$/);
  if (m) return { city: m[1], st: m[2], label: clean };
  const s = Object.values(STATES).find((x) => x.name === clean);
  return s ? { city: null, st: s.abbr, label: s.name } : null;
}

const tax = (p) => (STATE_TAX[p.st] ?? 4) + (CITY_TAX[p.city] ?? 0);
const col = (p) => CITY_COL[p.city] ?? STATE_COL[p.st] ?? 1;

/** "This salary over there is worth about $X where you live." Returns { value, home } or null. */
export function homeEquivalent(gross, jobLabel, homeLabel) {
  const job = placeOf(jobLabel);
  const home = placeOf(homeLabel);
  if (!job || !home || !gross) return null;
  const value = ((gross * (1 - tax(job) / 100)) / col(job)) * (col(home) / (1 - tax(home) / 100));
  return { value: Math.round(value), home: home.label };
}
