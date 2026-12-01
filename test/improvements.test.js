import test from 'node:test';
import assert from 'node:assert/strict';
import { sanePay } from '../server/util.js';
import { scoreJob } from '../server/score.js';
import { nearbyCityNames } from '../server/locations.js';
import { DEFAULT_SETTINGS } from '../server/db.js';

test('sanePay rejects nonsense ranges and keeps real ones', () => {
  assert.equal(sanePay(152405, 179300152), null, 'max of $179M');
  assert.equal(sanePay(0, 0), null);
  assert.equal(sanePay(90000, 60000)?.max, 90000, 'inverted range collapses to min');
  assert.deepEqual(sanePay(120000, 160000), { min: 120000, max: 160000 });
});

const settings = { ...DEFAULT_SETTINGS, workPref: 'warehouse', shiftPref: 'afternoon', location: { label: 'Boca Raton, FL', lat: 26.37, lng: -80.1 } };
const job = (level) => ({ title: 'Software Engineer II', description: '', level, geo: { remote: false, us: true, points: [{ lat: 26.37, lng: -80.1, approx: false, label: 'Boca Raton, FL' }] }, pay_min: 100000, pay_max: 120000 });

test('mid-level roles are hidden by default for early-career search, and can be shown', () => {
  assert.equal(scoreJob(job('mid'), 3, settings, []).reason, 'mid-level');
  assert.equal(scoreJob(job('mid'), 3, { ...settings, earlyCareerOnly: false }, []).eligible, true);
  assert.equal(scoreJob(job('entry'), 3, settings, []).eligible, true);
});

test('nearbyCityNames returns the closest known cities within the radius', () => {
  const n = nearbyCityNames(26.37, -80.1, 25);
  assert.equal(n[0], 'Boca Raton');
  assert.ok(!n.includes('Orlando'));
  assert.deepEqual(nearbyCityNames(null, null, 20), []);
});

test('level detection catches "Mgr" and mid-level numerals mid-title', async () => {
  const { detectLevel } = await import('../server/score.js');
  assert.equal(detectLevel('Mgr, Software Development').level, 'senior');
  assert.equal(detectLevel('Software Engineer II - CIAM').level, 'mid');
  assert.equal(detectLevel('Software Engineer I').level, 'entry');
});

test('postings older than the age cap, or naming a past year, are excluded', async () => {
  const { scoreJob } = await import('../server/score.js');
  const { parsePostedOn } = await import('../server/connectors/workday.js');
  const day = 86400000;
  const mk = (title, ageDays) => ({ ...job('entry'), title, posted_at: Date.now() - ageDays * day });
  assert.equal(scoreJob(mk('Software Engineer', 200), 3, settings, []).reason, 'too old');
  assert.equal(scoreJob(mk('Software Engineer', 100), 3, settings, []).eligible, true);
  assert.equal(scoreJob(mk('2025 New Grad Software Engineer', 5), 3, settings, []).reason, 'too old');
  assert.equal(scoreJob(mk('Software Engineer', 400), 3, { ...settings, maxAgeDays: 0 }, []).eligible, true, 'no limit');
  assert.ok(Math.abs(Date.now() - parsePostedOn('Posted 5 Days Ago') - 5 * day) < 1000);
  assert.equal(parsePostedOn('Posted 30+ Days Ago'), null);
});

test('Apopka and nearby Orlando suburbs resolve as places and as job locations', async () => {
  const { resolvePlace, jobGeo, searchPlaces } = await import('../server/locations.js');
  assert.equal(resolvePlace('Apopka, FL').label, 'Apopka, FL');
  assert.ok(searchPlaces('apop').includes('Apopka, FL'));
  assert.equal(jobGeo('Apopka, FL 32703').points[0].label, 'Apopka, FL');
  assert.ok(nearbyCityNames(28.68, -81.51, 20).includes('Orlando'));
});

test('experience fit: required years cap the level score, so entry-titled roles that want 4+ years rank lower', async () => {
  const { scoreJob, WEIGHTS, yoeScore } = await import('../server/score.js');
  assert.equal(WEIGHTS.pay, 0.5);
  assert.ok(WEIGHTS.level > WEIGHTS.skills && WEIGHTS.level > WEIGHTS.loc, 'experience is the second-heaviest factor');
  assert.equal(yoeScore(0), 100);
  const a = scoreJob({ ...job('entry'), yoe: 0 }, 3, settings, []);
  const b = scoreJob({ ...job('entry'), yoe: 4 }, 3, settings, []);
  assert.ok(a.parts.level > b.parts.level && a.total > b.total);
});

test('Right now ranks place first, then shift, then pay; afternoon shifts beat overnight', async () => {
  const { detectShifts, shiftFit, QUICK_WEIGHTS, scoreQuick } = await import('../server/score.js');
  assert.ok(QUICK_WEIGHTS.loc > QUICK_WEIGHTS.shift && QUICK_WEIGHTS.shift > QUICK_WEIGHTS.pay);
  assert.ok(QUICK_WEIGHTS.work > QUICK_WEIGHTS.pay);
  assert.deepEqual(detectShifts('Seasonal: 4am Inbound (Stocking)'), ['overnight']);
  assert.ok(detectShifts('Cashier', 'Shifts: afternoon and closing available').includes('afternoon'));
  assert.equal(shiftFit(['afternoon']).score, 100);
  assert.ok(shiftFit(['overnight']).score < shiftFit([]).score);
  const near = { geo: { remote: false, us: true, points: [{ lat: 28.68, lng: -81.51, approx: false }] }, pay_min: 33000, pay_max: 33000, description: '' };
  const s = { ...settings, location: { label: 'Apopka, FL', lat: 28.68, lng: -81.51 }, quickRadius: 20 };
  const pm = scoreQuick({ ...near, title: 'Seasonal Cashier, afternoon shift' }, {}, s);
  const am = scoreQuick({ ...near, title: 'Seasonal Overnight Stocker' }, {}, s);
  assert.ok(pm.total > am.total);
});

test('parsePay reads a single stated hourly rate', async () => {
  const { parsePay } = await import('../server/util.js');
  assert.deepEqual(parsePay('Starting Hourly Rate / Salario por Hora Inicial: $16.00 USD per hour'), { min: 33280, max: 33280 });
  assert.deepEqual(parsePay('Pays $17/hr'), { min: 35360, max: 35360 });
  assert.equal(parsePay('We raised $50 per share'), null);
});

test('Workday posting ids use the requisition number, not a shared place name', async () => {
  const { postingId } = await import('../server/connectors/workday.js');
  assert.equal(postingId({ bulletFields: ['Florida', 'Orlando, FL', 'R00319072'], externalPath: '/job/x_R00319072' }), 'R00319072');
  assert.equal(postingId({ bulletFields: ['T0638'], externalPath: '/job/y' }), 'T0638');
  assert.equal(postingId({ bulletFields: [], externalPath: '/job/z' }), '/job/z');
});

test('work type: warehouse roles are favored and customer-facing roles are hidden', async () => {
  const { workType, scoreQuick } = await import('../server/score.js');
  assert.equal(workType('Seasonal: Overnight Inbound (Stocking) (T0647)'), 'warehouse');
  assert.equal(workType('Seasonal: Guest Advocate (Cashier), General Merchandise, Fulfillment, Inbound (Stocking)'), 'mixed');
  assert.equal(workType('GM and Food (General Merchandise, Closing, Fulfillment, Inbound)'), 'mixed');
  assert.equal(workType('Overnight Backroom Associate'), 'warehouse');
  assert.equal(workType('Food and Beverage, Starbucks, Deli, Bakery'), 'customer');
  assert.equal(workType('Seasonal Warehouse Associate'), 'warehouse');
  assert.equal(workType('Seasonal Team Member', 'Unload trucks, stock shelves and pick orders in the warehouse'), 'warehouse');
  const near = { geo: { remote: false, us: true, points: [{ lat: 28.68, lng: -81.51, approx: false }] }, pay_min: 33000, pay_max: 33000, description: '' };
  const s = { ...settings, location: { label: 'Apopka, FL', lat: 28.68, lng: -81.51 }, quickRadius: 20 };
  assert.equal(scoreQuick({ ...near, title: 'Seasonal Cashier' }, {}, s).reason, 'customer-facing');
  assert.equal(scoreQuick({ ...near, title: 'Seasonal Cashier' }, {}, { ...s, workPref: 'any' }).eligible, true);
  assert.ok(scoreQuick({ ...near, title: 'Seasonal Warehouse Associate' }, {}, s).eligible);
});

test('Right now hides supervisors and internships', async () => {
  const { scoreQuick } = await import('../server/score.js');
  const near = { geo: { remote: false, us: true, points: [{ lat: 28.68, lng: -81.51, approx: false }] }, pay_min: 40000, pay_max: 40000, description: '' };
  const s = { ...settings, location: { label: 'Apopka, FL', lat: 28.68, lng: -81.51 }, quickRadius: 20 };
  assert.equal(scoreQuick({ ...near, title: 'Operations Supervisor' }, {}, s).eligible, false);
  assert.equal(scoreQuick({ ...near, title: 'Supply Chain Intern, Distribution' }, {}, s).eligible, false);
  assert.equal(scoreQuick({ ...near, title: 'Warehouse Associate - 2nd Shift' }, {}, s).eligible, true);
});

test('vice president and intermediate titles are not entry level', async () => {
  const { detectLevel } = await import('../server/score.js');
  assert.equal(detectLevel('Java Developer – Assistant Vice President').level, 'senior');
  assert.equal(detectLevel('UI Angular Developer (AVP) – Hybrid').level, 'senior');
  assert.equal(detectLevel('Applications Development Intermediate Programmer Analyst').level, 'mid');
});

test('sales and non-engineering roles are not software roles', async () => {
  const { isTechTitle } = await import('../server/filters.js');
  assert.equal(isTechTitle('Account Executive, Velocity Platforms (Hunter)'), false);
  assert.equal(isTechTitle('Technical Operations Engineer'), false);
  assert.equal(isTechTitle('Software Engineer, Platform'), true);
});

test('per-company cap keeps only the best roles and counts roles you already saved or applied to', async () => {
  const { createApp } = await import('../server/index.js');
  const { server, db } = createApp({ dbFile: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const put = (p, body) => fetch(base + p, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await put('/api/settings', { locationLabel: 'Miami, FL', onboarded: true, strictVerify: false, maxPerCompany: 2, relocate: true });
  db.exec('DELETE FROM companies');
  db.prepare("INSERT INTO companies(id,name,ats,slug,tier,enabled,track) VALUES(1,'Acme','greenhouse','acme',3,1,'career')").run();
  const geo = JSON.stringify({ remote: true, us: true, points: [] });
  const ins = db.prepare("INSERT INTO jobs(id,company_id,title,location,remote,url,description,first_seen,last_seen,closed,pay_min,pay_max,level,geo,is_career,is_quick,flags) VALUES(?,?,?,?,1,?,?,?,?,0,?,?,'entry',?,1,0,'[]')");
  const now = Date.now();
  [['a1', 'Software Engineer A', 150000], ['a2', 'Software Engineer B', 140000], ['a3', 'Software Engineer C', 130000]].forEach(([id, t, pay]) => ins.run(`greenhouse|acme|${id}`, 1, t, 'Remote', 'https://x', 'build things', now, now, pay, pay + 10000, geo));
  let j = await fetch(base + '/api/jobs').then((r) => r.json());
  assert.equal(j.career.list.length, 2, 'only the best two shown');
  assert.equal(j.career.hiddenByCap, 1);
  // one already applied: only one slot left
  await fetch(`${base}/api/jobs/${encodeURIComponent('greenhouse|acme|a3')}/status`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'applied' }) });
  j = await fetch(base + '/api/jobs').then((r) => r.json());
  assert.equal(j.career.list.length, 1);
  assert.equal(j.career.list[0].title, 'Software Engineer A');
  server.close();
});
