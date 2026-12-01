import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePay, htmlToText, decodeEntities } from '../server/util.js';
import { detectLevel, scoreJob, scoreQuick, quickFit } from '../server/score.js';
import { jobGeo } from '../server/locations.js';
import { matchText } from '../server/detect.js';
import { isTechTitle } from '../server/filters.js';

test('parsePay handles ranges, k-notation and hourly', () => {
  assert.deepEqual(parsePay('Salary: $120,000 - $150,000 per year'), { min: 120000, max: 150000 });
  assert.deepEqual(parsePay('between $95k and $120k'), { min: 95000, max: 120000 });
  assert.deepEqual(parsePay('$45 - $60 per hour'), { min: 93600, max: 124800 });
  assert.equal(parsePay('We pay $50 - $60 for lunch'), null); // not hourly, not annual
  assert.equal(parsePay('no pay listed'), null);
});

test('html decoding', () => {
  assert.equal(decodeEntities('a &amp; b &#39;c&#39;'), "a & b 'c'");
  assert.equal(htmlToText('<p>Hi<br>there</p><ul><li>one</li></ul>'), 'Hi\nthere\n• one');
});

test('level detection', () => {
  assert.equal(detectLevel('Senior Software Engineer').level, 'senior');
  assert.equal(detectLevel('Software Engineering Intern').level, 'intern');
  assert.equal(detectLevel('Software Engineer I').level, 'entry');
  assert.equal(detectLevel('New Grad Software Engineer').level, 'entry');
  assert.equal(detectLevel('Software Engineer II').level, 'mid');
  assert.equal(detectLevel('Software Engineer', '5+ years of experience').level, 'senior');
  assert.equal(detectLevel('Software Engineer', '0-2 years of professional experience').level, 'entry');
  assert.equal(detectLevel('Software Engineer', 'Great team').level, 'unknown');
});

test('title gate keeps software, drops other engineering', () => {
  assert.ok(isTechTitle('Backend Engineer'));
  assert.ok(!isTechTitle('Mechanical Engineer'));
  assert.ok(!isTechTitle('Account Executive'));
});

test('location parsing', () => {
  assert.equal(jobGeo('Remote - Canada').foreign, true);
  assert.equal(jobGeo('Portland, ME').points[0].label, 'Maine');
  assert.equal(jobGeo('Tampa, FL; Atlanta, GA').points.length, 2);
  assert.equal(jobGeo('Remote - US').us, true);
});

test('career URL detection', () => {
  assert.deepEqual(matchText('https://boards.greenhouse.io/stripe/jobs/123'), { ats: 'greenhouse', slug: 'stripe' });
  assert.deepEqual(matchText('<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme">'), { ats: 'greenhouse', slug: 'acme' });
  assert.equal(matchText('https://jobs.lever.co/palantir').slug, 'palantir');
  assert.equal(matchText('https://jobs.ashbyhq.com/ramp').ats, 'ashby');
  const wd = matchText('https://lmco.wd5.myworkdayjobs.com/en-US/LockheedMartinJobs');
  assert.deepEqual(wd.extra, { tenant: 'lmco', wd: 'wd5', site: 'LockheedMartinJobs' });
});

const S = { location: { lat: 25.76, lng: -80.19 }, radiusMiles: 60, remoteOk: true, relocate: true, minPay: 0, showSenior: false };
const mk = (o) => ({ title: 'Software Engineer', description: '', level: 'entry', geo: jobGeo('Miami, FL'), ...o });

test('pay dominates: higher pay beats a closer, lower-paying job', () => {
  const hi = scoreJob(mk({ pay_min: 150000, pay_max: 190000, geo: jobGeo('San Francisco, CA') }), 3, S, []);
  const lo = scoreJob(mk({ pay_min: 70000, pay_max: 80000 }), 3, S, []);
  assert.ok(hi.total > lo.total, `${hi.total} vs ${lo.total}`);
});

test('eligibility rules', () => {
  assert.equal(scoreJob(mk({ level: 'senior' }), 3, S, []).reason, 'senior');
  assert.equal(scoreJob(mk({ level: 'intern' }), 3, S, []).reason, 'internship');
  assert.equal(scoreJob(mk({ geo: jobGeo('London, United Kingdom') }), 3, S, []).reason, 'outside US');
  assert.equal(scoreJob(mk({ geo: jobGeo('Seattle, WA') }), 3, { ...S, relocate: false }, []).reason, 'too far');
  assert.ok(scoreJob(mk({ geo: jobGeo('Seattle, WA') }), 3, S, []).eligible);
  assert.equal(scoreJob(mk({ geo: jobGeo('Remote - US') }), 3, S, []).loc.tag, 'Remote');
});

test('estimated pay is flagged and tier-driven', () => {
  const a = scoreJob(mk(), 5, S, []);
  const b = scoreJob(mk(), 2, S, []);
  assert.ok(a.pay.est && a.pay.value > b.pay.value);
});

test('right-now track: commute and hourly pay matter, relocation does not', () => {
  const Q = { location: { lat: 25.76, lng: -80.19 }, quickRadius: 20, remoteOk: true };
  const job = (o) => ({ title: 'Seasonal Associate', description: '', geo: jobGeo('Miami, FL'), ...o });
  const near = scoreQuick(job({ pay_min: 17 * 2080, pay_max: 19 * 2080 }), {}, Q);
  assert.ok(near.eligible && near.loc.tag === 'Nearby');
  assert.equal(scoreQuick(job({ geo: jobGeo('Orlando, FL') }), {}, Q).reason, 'too far'); // ~200 mi away
  assert.equal(scoreQuick(job({ geo: jobGeo('Florida') }), {}, Q).reason, 'too far'); // a bare state is not a commute
  const high = scoreQuick(job({ pay_min: 25 * 2080, pay_max: 27 * 2080 }), {}, Q);
  const low = scoreQuick(job({ pay_min: 15 * 2080, pay_max: 15 * 2080 }), {}, Q);
  assert.ok(high.total > low.total);
  assert.ok(scoreQuick(job({}), { est_hourly: 20 }, Q).pay.est);
  assert.equal(quickFit('Holiday Associate').label, 'Seasonal / temp');
  assert.equal(quickFit('Cashier (Part-Time)').label, 'Part-time');
  assert.equal(quickFit('Store Manager').label, 'Ongoing role');
});

import { homeEquivalent } from '../server/money.js';
import { detectFlags, freshness } from '../server/score.js';

test('pay is compared after state tax + living costs, in your city', () => {
  const sf = homeEquivalent(150000, 'San Francisco, CA', 'Fort Lauderdale, FL').value;
  const austin = homeEquivalent(150000, 'Austin, TX', 'Fort Lauderdale, FL').value;
  assert.equal(homeEquivalent(150000, 'Fort Lauderdale, FL', 'Fort Lauderdale, FL').value, 150000);
  assert.ok(sf < 115000 && austin > 145000, `${sf} ${austin}`);
  // ranking follows: same gross, SF loses to Austin when adjusting
  const mk = (where) => ({ title: 'Software Engineer I', description: '', level: 'entry', pay_min: 150000, pay_max: 150000, geo: jobGeo(where) });
  const S2 = { location: { label: 'Fort Lauderdale, FL', lat: 26.12, lng: -80.14 }, radiusMiles: 60, remoteOk: true, relocate: true, adjustPay: true };
  assert.ok(scoreJob(mk('Austin, TX'), 3, S2, []).total > scoreJob(mk('San Francisco, CA'), 3, S2, []).total);
  assert.equal(scoreJob(mk('Austin, TX'), 3, { ...S2, adjustPay: false }, []).total, scoreJob(mk('San Francisco, CA'), 3, { ...S2, adjustPay: false }, []).total);
});

test('new-grad flags and freshness', () => {
  assert.deepEqual(detectFlags('Software Engineer', 'Active Secret clearance required. RSUs and a signing bonus. Hybrid.'), ['clearance', 'equity', 'bonus', 'hybrid']);
  assert.ok(detectFlags('2027 New Grad Software Engineer', '').includes('start2027'));
  const now = Date.now();
  assert.equal(freshness({ posted_at: now - 2 * 86400000 }, now).bonus, 4);
  assert.equal(freshness({ posted_at: now - 100 * 86400000 }, now).bonus, -6);
  const S3 = { location: { lat: 25.76, lng: -80.19 }, radiusMiles: 60, remoteOk: true, relocate: true, hideClearance: true };
  assert.equal(scoreJob({ title: 'Software Engineer I', level: 'entry', flags: '["clearance"]', geo: jobGeo('Miami, FL') }, 3, S3, []).reason, 'needs clearance');
});

test('2027 start dates in the phrasings postings actually use', () => {
  for (const t of ['Start date: early 2027', 'Starting January 2027', 'start in 2027', '2027 New Grad']) assert.ok(detectFlags('', t).includes('start2027'), t);
  assert.ok(!detectFlags('', 'Founded in 2027?').includes('start2027'));
});
