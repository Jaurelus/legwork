// Ranking. Pay carries half the weight, by design. Scores are computed at query time
// so changing your location/settings re-ranks instantly without re-scraping.
import { haversine } from './locations.js';
import { homeEquivalent } from './money.js';
import { matchesRoles } from './filters.js';

// Pay first, experience fit second (title level AND the years the posting asks for), then skills and place.
export const WEIGHTS = { pay: 0.5, level: 0.25, skills: 0.13, loc: 0.12 };

// Rough new-grad total-comp guess by company tier, used ONLY when a posting lists no pay.
// Edit tiers in data/companies.json. Always shown in the UI as "est."
export const TIER_PAY = { 1: 78000, 2: 95000, 3: 118000, 4: 150000, 5: 185000 };
const LEVEL_MULT = { entry: 1, entryish: 1.08, unknown: 1.12, mid: 1.3, senior: 1.7, intern: 0.5 };
const PAY_FLOOR = 70000;
const PAY_FLOOR_CUSTOM = 35000; // other fields start lower, so pay still separates them
const PAY_CEIL = 190000;

const SENIOR = /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|vp|avp|svp|evp|vice president|mgr|supervisor|leader|architect|distinguished|fellow)\b/i;
const ENTRY = /(new[- ]grad|new college|university|early[- ]career|entry[- ]level|junior|\bjr\b\.?|graduate|associate|\b(engineer|developer|swe|sde|programmer)\s*(i|1)\b|level 1)/i;
const MIDTITLE = /\b(ii|iii|iv|intermediate)\b|\b(engineer|developer|swe|sde)\s*(2|3|4)\b|\b(ii|iii|iv|2|3|4)\s*$/i;

const YOE = /(\d{1,2})\s*\+?\s*(?:(?:-|to|–)\s*\d{1,2}\s*\+?\s*)?years?(?:\s+of)?[^.\n]{0,70}?(?:experience|exp\b)/gi;

export function detectLevel(title = '', desc = '') {
  let yoe = null;
  for (const m of desc.matchAll(YOE)) {
    const n = +m[1];
    if (n <= 15) yoe = Math.max(yoe ?? 0, n);
  }
  if (/\b(intern(ship)?|co-?op|apprentice)\b/i.test(title)) return { level: 'intern', yoe };
  if (SENIOR.test(title)) return { level: 'senior', yoe };
  if (ENTRY.test(title)) return { level: 'entry', yoe };
  if (MIDTITLE.test(title)) return { level: 'mid', yoe };
  if (yoe != null) {
    if (yoe <= 1) return { level: 'entry', yoe };
    if (yoe === 2) return { level: 'entryish', yoe };
    if (yoe <= 4) return { level: 'mid', yoe };
    return { level: 'senior', yoe };
  }
  return { level: 'unknown', yoe };
}

const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));

/** How well a posting's required years of experience suits a new grad (0 to 1 years is a full fit). */
export function yoeScore(yoe) {
  return yoe <= 1 ? 100 : yoe === 2 ? 70 : yoe === 3 ? 40 : yoe === 4 ? 15 : 0;
}

export function payInfo(job, tier) {
  if (job.pay_min) {
    const entryish = job.level === 'entry' || job.level === 'entryish';
    // New grads land near the bottom of a posted band, not the middle.
    const value = entryish ? job.pay_min + 0.25 * (job.pay_max - job.pay_min) : (job.pay_min + job.pay_max) / 2;
    return { value, est: false };
  }
  return { value: (TIER_PAY[tier] ?? TIER_PAY[3]) * (LEVEL_MULT[job.level] ?? 1.1), est: true };
}

function locationFit(geo, s) {
  if (!geo || geo.foreign) return null;
  const base = s.location;
  if (geo.remote && s.remoteOk) return { score: 90, tag: 'Remote', dist: null };
  let dist = null;
  let approx = false;
  let place = geo.points[0] || null;
  if (base?.lat != null) {
    for (const p of geo.points) {
      const d = haversine(base.lat, base.lng, p.lat, p.lng);
      if (dist == null || d < dist) { dist = d; approx = p.approx; place = p; }
    }
  }
  if (dist != null) {
    const eff = approx ? Math.max(0, dist - 150) : dist; // a bare "Florida" could be anywhere in the state
    if (eff <= s.radiusMiles) return { score: 100 - (eff / s.radiusMiles) * 20, tag: 'Nearby', dist: Math.round(dist), place };
  }
  if (s.relocate && (geo.us || geo.points.length)) return { score: 55, tag: 'Relocate', dist: dist == null ? null : Math.round(dist), place };
  return null;
}

export function scoreJob(job, tier, s, profileSkills) {
  const geo = typeof job.geo === 'string' ? JSON.parse(job.geo || 'null') : job.geo;
  const pay = payInfo(job, tier);
  const loc = locationFit(geo, s);
  // Experience fit: the title's level, capped by the years of experience the posting actually asks for.
  // A "Software Engineer I" that wants 4+ years is not an entry-level role for someone fresh out of college.
  let levelScore = { entry: 100, entryish: 80, unknown: 45, mid: 20, senior: 0, intern: 0 }[job.level] ?? 40;
  if (job.yoe != null) levelScore = Math.min(levelScore, yoeScore(job.yoe));

  const hay = `${job.title} ${job.description || ''}`.toLowerCase();
  const hits = profileSkills.filter((k) => new RegExp(`(^|[^a-z])${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(hay)).length;
  const roles = s.targetRoles || [];
  const onTarget = roles.length
    ? matchesRoles(job.title, roles)
    : /(software|full[- ]?stack|back[- ]?end|front[- ]?end|web|mobile|application|product) (engineer|developer)|\b(swe|sde)\b/i.test(job.title);
  const roleMatch = onTarget ? 100 : 50;
  const skillScore = 0.6 * clamp((hits / 4) * 100) + 0.4 * roleMatch;

  const flags = parseFlags(job.flags);
  // Compare like with like: what this salary is worth where you live (state tax + living costs).
  const adj = s.adjustPay !== false && loc?.place ? homeEquivalent(pay.value, loc.place.label, s.location?.label) : null;
  let payForScore = adj ? adj.value : pay.value;
  if (pay.est) payForScore *= 0.92; // a tier-based guess never outranks an equal, actually-posted salary
  if (flags.includes('equity')) payForScore *= 1.04; // stock on top of base: real money for new grads
  const floor = roles.length ? PAY_FLOOR_CUSTOM : PAY_FLOOR;
  const payScore = clamp(((payForScore - floor) / (PAY_CEIL - floor)) * 100);
  const fresh = freshness(job);
  const total = clamp(payScore * WEIGHTS.pay + levelScore * WEIGHTS.level + skillScore * WEIGHTS.skills + (loc?.score ?? 0) * WEIGHTS.loc + fresh.bonus);

  let reason = null;
  if (!loc) reason = geo?.foreign ? 'outside US' : 'too far';
  else if (job.level === 'intern') reason = 'internship';
  else if (isOutdated(job, fresh.days, s.maxAgeDays)) reason = 'too old';
  else if (job.level === 'senior' && !s.showSenior) reason = 'senior';
  else if (job.level === 'mid' && s.earlyCareerOnly !== false && !s.showSenior) reason = 'mid-level';
  else if (s.minPay && pay.value < s.minPay) reason = 'below min pay';
  else if (s.hideClearance && flags.includes('clearance')) reason = 'needs clearance';

  return {
    total: Math.round(total),
    parts: { pay: Math.round(payScore), level: levelScore, skills: Math.round(skillScore), loc: Math.round(loc?.score ?? 0), fresh: fresh.bonus },
    pay,
    adj,
    flags,
    ageDays: fresh.days,
    loc,
    eligible: !reason,
    reason,
  };
}

// ---------------------------------------------------------------------------------------------
// "Right now" track: short-term work for the next ~2 months (seasonal / temp / part-time).
// Different priorities from a career: hourly pay, a commute you can actually do, and a role that is
// explicitly short-term or flexible. No relocation, no level/skills weighting.
// Right now: place first, then the shift you want, then relative pay; how short-term it is only breaks ties.
export const QUICK_WEIGHTS = { loc: 0.38, shift: 0.25, work: 0.2, pay: 0.15, fit: 0.02 };
const Q_FLOOR = 15; // $/h
const Q_CEIL = 32;

export function quickFit(title = '', desc = '') {
  const t = `${title} ${desc.slice(0, 1500)}`;
  if (/seasonal|temporary|\btemp\b|holiday|short[- ]term|through (january|december)/i.test(t)) return { score: 100, label: 'Seasonal / temp' };
  if (/part[- ]time|per diem|weekend/i.test(t)) return { score: 85, label: 'Part-time' };
  if (/contract|freelance/i.test(t)) return { score: 70, label: 'Contract' };
  return { score: 35, label: 'Ongoing role' };
}

// Warehouse / back-of-house work vs anything that puts you in front of customers (or might, in a mixed posting).
const WAREHOUSE = /\b(warehouse|stock(?:er|ers|ing)?|inbound|outbound|fulfil+ment|order picker|picker|packer|pack[- ]?out|loader|unloader|material handler|forklift|reach truck|receiving|shipping|distribution|sorter|sortation|logistics|dock|freight|replenishment|supply chain|merchandis(?:er|ing) (?:team|support)|backroom)\b/i;
const CUSTOMER = /\b(cashier|guest advocate|guest service|customer service|service team member|sales (?:floor|associate|team|specialist|consultant)|specialty sales|sales|barista|starbucks|food service|food and beverage|deli|bakery|server|host(?:ess)?|retail|front of store|cart attendant|greeter|concierge|cast member|brand ambassador|stylist|beauty advisor|personal shopper|cross[- ]trained|customer experience|gm and food|general merchandise|style|beauty)\b/i;
/** 'warehouse' | 'customer' | 'mixed' | 'unknown'. A title naming only warehouse duties is warehouse; any customer duty makes it customer
 *  or mixed (e.g. "Cashier, Fulfillment, Stocking"). With no clue in the title, the posting text decides, cautiously. */
export function workType(title = '', desc = '') {
  const w = WAREHOUSE.test(title);
  const c = CUSTOMER.test(title);
  if (w && c) return 'mixed';
  if (w) return 'warehouse';
  if (c) return 'customer';
  const d = desc.slice(0, 1200);
  const wn = (d.match(new RegExp(WAREHOUSE.source, 'gi')) || []).length;
  const cn = (d.match(new RegExp(CUSTOMER.source, 'gi')) || []).length;
  return wn >= 2 && cn === 0 ? 'warehouse' : cn >= 2 && cn > wn ? 'customer' : 'unknown';
}

// Which shift is this? Read from the title and the first part of the description.
const SHIFT_RULES = [
  ['overnight', /\b(overnight|graveyard|night shift|third shift|3rd shift|4\s?-?\s?am|3\s?-?\s?am|5\s?-?\s?am|early[- ]?morning)\b/i],
  ['morning', /\b(morning|opening shift|opener|first shift|1st shift|6\s?-?\s?am|7\s?-?\s?am|8\s?-?\s?am)\b/i],
  ['afternoon', /\b(afternoon|mid-?day|second shift|2nd shift|12\s?-?\s?pm|1\s?-?\s?pm|2\s?-?\s?pm|3\s?-?\s?pm|4\s?-?\s?pm)\b/i],
  ['evening', /\b(evening|closing shift|closer|close shift|late shift|5\s?-?\s?pm|6\s?-?\s?pm|7\s?-?\s?pm)\b/i],
  ['flex', /\b(flexible (hours|schedule|shifts?)|all shifts|any shift|various shifts|shifts? vary|variety of shifts|days,? evenings)\b/i],
];
export function detectShifts(title = '', desc = '') {
  const t = `${title}\n${desc.slice(0, 2500)}`;
  return SHIFT_RULES.filter(([, re]) => re.test(t)).map(([k]) => k);
}
/** How well a posting's shift matches what you want ('afternoon' by default). */
export function shiftFit(shifts, pref = 'afternoon') {
  if (pref === 'any') return { score: 70, label: shifts.length ? shifts.join(' / ') : 'shift not listed' };
  const want = pref === 'afternoon' ? ['afternoon', 'evening'] : [pref];
  if (shifts.some((x) => want.includes(x))) return { score: 100, label: pref === 'afternoon' ? 'afternoon / evening' : pref };
  if (shifts.includes('flex')) return { score: 75, label: 'flexible hours' };
  if (!shifts.length) return { score: 50, label: 'shift not listed' };
  // Only shifts you don't want. Overnight is the furthest from an afternoon.
  return { score: shifts.every((x) => x === 'overnight') ? 5 : 20, label: shifts.join(' / ') };
}

export function scoreQuick(job, company, s) {
  const geo = typeof job.geo === 'string' ? JSON.parse(job.geo || 'null') : job.geo;
  const est = !job.pay_min;
  const hourly = est ? company.est_hourly || 17 : (job.pay_min + job.pay_max) / 2 / 2080;
  const payScore = clamp((((est ? hourly * 0.95 : hourly) - Q_FLOOR) / (Q_FLOOR === Q_CEIL ? 1 : Q_CEIL - Q_FLOOR)) * 100);

  let loc = null;
  if (geo && !geo.foreign) {
    if (geo.remote && s.remoteOk) loc = { score: 85, tag: 'Remote', dist: null };
    else if (s.location?.lat != null) {
      let d = null;
      for (const p of geo.points) {
        if (p.approx) continue; // a bare state tells us nothing about the commute
        const x = haversine(s.location.lat, s.location.lng, p.lat, p.lng);
        if (d == null || x < d) d = x;
      }
      if (d != null && d <= s.quickRadius) loc = { score: 100 - (d / s.quickRadius) * 55, tag: 'Nearby', dist: Math.round(d) };
    }
  }
  const fit = quickFit(job.title, job.description || '');
  const type = workType(job.title, job.description || '');
  const wantWarehouse = (s.workPref || 'warehouse') === 'warehouse';
  const work = wantWarehouse ? { warehouse: 100, unknown: 40, mixed: 0, customer: 0 }[type] : 60;
  const shift = shiftFit(detectShifts(job.title, job.description || ''), s.shiftPref || 'afternoon');
  const total = payScore * QUICK_WEIGHTS.pay + (loc?.score ?? 0) * QUICK_WEIGHTS.loc + shift.score * QUICK_WEIGHTS.shift + work * QUICK_WEIGHTS.work + fit.score * QUICK_WEIGHTS.fit;
  // Salaried corporate/management roles that merely mention part-time or contract aren't "right now" work.
  const corporate = SENIOR.test(job.title) || MIDTITLE.test(job.title);
  const age = freshness(job).days;
  // Retailers leave seasonal postings open for months, so the posting-still-open check (not a short age cap) weeds out dead ones.
  const reason = corporate || /\bintern(ship)?\b/i.test(job.title) ? 'not short-term work' : wantWarehouse && (type === 'customer' || type === 'mixed') ? 'customer-facing' : isOutdated(job, age, s.maxAgeDays) ? 'too old' : loc ? null : geo?.foreign ? 'outside US' : 'too far';
  return {
    total: Math.round(total),
    parts: { pay: Math.round(payScore), loc: Math.round(loc?.score ?? 0), shift: shift.score, work, fit: fit.score },
    pay: { value: Math.round(hourly * 100) / 100, est },
    fitLabel: fit.label,
    shiftLabel: shift.label,
    workType: type,
    loc,
    eligible: !reason,
    reason,
  };
}

// ---------------------------------------------------------------------------------------------
// Things a new grad should know before clicking Apply, pulled from the posting text at read time.
const FLAG_RULES = [
  ['clearance', /(security clearance|secret clearance|ts\/sci|top secret|clearance (is )?required|ability to obtain (a|an) .{0,20}clearance|must be a u\.?s\.? citizen|u\.?s\.? citizenship (is )?required)/i],
  ['equity', /\b(rsus?|equity|stock options?|restricted stock)\b/i],
  ['bonus', /\b(signing bonus|sign-on bonus|annual bonus|performance bonus|bonus eligible|target bonus)\b/i],
  ['start2027', /(start(ing)?( date)?:?\s*(in |of )?(early |spring |winter |january |february |march |summer )?2027|2027 (new grad|graduate|start|university))/i],
  ['hybrid', /\bhybrid\b/i],
  ['onsite', /\b(on-?site|in office) (\d|five|5) days\b|\bfully on-?site\b/i],
];
export function detectFlags(title = '', desc = '') {
  const text = `${title}\n${desc}`;
  return FLAG_RULES.filter(([, re]) => re.test(text)).map(([f]) => f);
}
export function parseFlags(f) {
  if (Array.isArray(f)) return f;
  try { return JSON.parse(f || '[]'); } catch { return []; }
}

/** Too old to bother with: past the age cap, or a title naming a past year ("2025 New Grad"). */
export function isOutdated(job, days, maxAge = 183) {
  if (/\b20(?:1\d|2[0-5])\b/.test(job.title || '')) return true;
  return !!maxAge && days != null && days > maxAge;
}

// New-grad roles fill fast; months-old postings are often already filled ("ghost jobs").
export function freshness(job, now = Date.now()) {
  const t = job.posted_at || job.first_seen;
  if (!t) return { days: null, bonus: 0 };
  const days = Math.max(0, Math.floor((now - t) / 86400000));
  const bonus = days <= 3 ? 4 : days <= 7 ? 2 : days > 90 ? -6 : days > 45 ? -3 : 0;
  return { days, bonus };
}
