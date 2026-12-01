import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startMock } from '../dev/mock-ats.js';

let mock;
before(async () => {
  mock = await startMock();
  process.env.ATS_MOCK = mock.url;
});
after(() => mock.server.close());

test('every connector normalizes its vendor shape', async () => {
  const { connectors } = await import('../server/connectors/index.js');
  const cases = [
    ['greenhouse', { slug: 'stripe' }],
    ['lever', { slug: 'palantir' }],
    ['ashby', { slug: 'ramp' }],
    ['smartrecruiters', { slug: 'Visa' }],
    ['workday', { slug: 'lmco/x', extra: { tenant: 'lmco', wd: 'wd5', site: 'X' } }],
  ];
  for (const [ats, c] of cases) {
    const jobs = await connectors[ats].fetchJobs(c);
    assert.equal(jobs.length, 10, ats);
    for (const j of jobs) {
      assert.ok(j.extId && j.title && j.url, `${ats} missing core fields`);
      assert.equal(typeof j.location, 'string');
    }
    const be = jobs.find((j) => j.title === 'Backend Engineer');
    if (ats !== 'smartrecruiters' && ats !== 'workday') assert.ok(be.payMin > 0 && be.payMax > be.payMin, `${ats} pay`);
    if (ats === 'workday') assert.ok(be.payMin > 0, 'workday pay parsed from description'); // regex path
  }
  const gh = await connectors.greenhouse.fetchJobs({ slug: 'stripe' });
  assert.ok(!gh[0].description.includes('&lt;') && !gh[0].description.includes('<p>'), 'escaped HTML is cleaned');
});

test('end to end: scrape, verify, rank, track, close', async (t) => {
  const { createApp } = await import('../server/index.js');
  const { scrapeCompany } = await import('../server/scraper.js');
  const { upsertCompany } = await import('../server/db.js');
  const { server, db } = createApp({ dbFile: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const api = (p, o = {}) => fetch(`http://127.0.0.1:${server.address().port}${p}`, { ...o, headers: { 'content-type': 'application/json' }, body: o.body && JSON.stringify(o.body) }).then((r) => r.json());

  db.exec('DELETE FROM companies');
  const co = upsertCompany(db, { name: 'Acme', ats: 'greenhouse', slug: 'acme', tier: 4, track: 'both', site: `${process.env.ATS_MOCK}/site/acme` });
  const n = await scrapeCompany(db, co);
  assert.equal(n, 9); // 8 software roles + 1 seasonal; mechanical engineer dropped by the title gate
  assert.equal(db.prepare('SELECT site_check FROM companies').get().site_check, 'linked');

  assert.match((await api('/api/settings', { method: 'PUT', body: { locationLabel: 'Atlantis, ZZ' } })).error, /city list/);
  await api('/api/settings', { method: 'PUT', body: { locationLabel: 'Miami, FL', onboarded: true, quickRadius: 40, workPref: 'any' } });

  // Strict mode (default): nothing is shown until it has been verified live on the company site.
  let data = await api('/api/jobs');
  assert.equal(data.career.list.length, 0);
  assert.ok(data.career.hiddenUnchecked > 0);

  const idle = async () => { for (let i = 0; i < 50 && (await api('/api/scrape')).running; i++) await new Promise((r) => setTimeout(r, 100)); };
  await api('/api/verify', { method: 'POST', body: { track: 'career', n: 50 } });
  await idle();
  await api('/api/verify', { method: 'POST', body: { track: 'quick', n: 50 } });
  await idle();

  data = await api('/api/jobs');
  const titles = data.career.list.map((j) => j.title);
  assert.ok(titles.length > 0);
  assert.ok(!titles.includes('Senior Software Engineer'), 'senior hidden');
  assert.ok(!titles.includes('Software Engineering Intern'), 'intern hidden');
  assert.ok(!titles.includes('Full Stack Engineer'), 'role closed on the company site is excluded');
  assert.ok(!data.career.list.some((j) => /London/.test(j.location)), 'non-US hidden');
  assert.ok(data.career.list.every((j) => j.verify.ok && j.verify.onSite), 'every shown role is verified');
  const ng = data.career.list.filter((j) => j.title === 'Software Engineer I, New Grad');
  assert.equal(ng.length, 1, 'same role in two cities is one row');
  assert.deepEqual(ng[0].alsoIn, ['Austin, TX']);
  assert.ok(ng[0].flags.includes('start2027'));
  assert.ok(data.career.list.find((j) => j.title === 'Backend Engineer').flags.includes('equity'));
  assert.ok(data.career.list.every((j, i) => i === 0 || data.career.list[i - 1].score >= j.score), 'sorted by score');

  // right-now track (Fort Lauderdale is ~25 mi from Miami: inside 40, outside the default 20)
  // separate list, hourly pay parsed from the posting
  assert.equal(data.quick.list.length, 1);
  const q = data.quick.list[0];
  assert.equal(q.title, 'Seasonal Sales Associate');
  assert.equal(q.track, 'quick');
  assert.equal(q.fitLabel, 'Seasonal / temp');
  assert.ok(Math.abs(q.payValue - 18.25) < 0.01, `hourly ${q.payValue}`);
  assert.ok(!titles.includes('Seasonal Sales Associate'));

  // track an application
  const target = data.career.list[0];
  const enc = encodeURIComponent(target.id);
  await api(`/api/jobs/${enc}/status`, { method: 'PUT', body: { status: 'applied' } });
  await api(`/api/jobs/${enc}/notes`, { method: 'PUT', body: { notes: 'referred by Sam' } });
  const detail = await api(`/api/jobs/${enc}`);
  assert.equal(detail.status, 'applied');
  assert.equal(detail.notes, 'referred by Sam');
  assert.equal(detail.history.at(-1).status, 'applied');
  data = await api('/api/jobs');
  assert.equal(data.tracked.length, 1);
  assert.ok(!data.career.list.some((j) => j.id === target.id), 'tracked roles leave the find list');

  // single-job verify at Apply time: the posting vanishes -> closed
  const fresh = data.career.list[0];
  db.prepare('UPDATE jobs SET url=? WHERE id=?').run(`${process.env.ATS_MOCK}/jobpage/gone/1`, fresh.id);
  const v = await api(`/api/jobs/${encodeURIComponent(fresh.id)}/verify`, { method: 'POST' });
  assert.equal(v.verify.status, 'closed');
  assert.ok(!(await api('/api/jobs')).career.list.some((j) => j.id === fresh.id));

  // spreadsheet edits, follow-up default, manual applications, CSV export
  const tr = data.tracked[0];
  assert.match(tr.followUp, /^\d{4}-\d{2}-\d{2}$/, 'applying sets a follow-up date');
  await api(`/api/jobs/${encodeURIComponent(tr.id)}/app`, { method: 'PUT', body: { contact: 'Dana (recruiter)', nextStep: 'Phone screen', followUp: '2026-11-20', appliedAt: '2026-11-01' } });
  let tr2 = (await api('/api/jobs')).tracked.find((j) => j.id === tr.id);
  assert.equal(tr2.contact, 'Dana (recruiter)');
  assert.equal(tr2.nextStep, 'Phone screen');
  assert.equal(tr2.followUp, '2026-11-20');
  assert.equal(new Date(tr2.appliedAt).getDate(), 1);
  assert.match((await api('/api/applications', { method: 'POST', body: { company: '' } })).error, /needed/);
  const man = await api('/api/applications', { method: 'POST', body: { company: 'Career Fair Co', title: 'Junior Developer', location: 'Miami, FL', payMin: 85000, payMax: 95000, url: 'javascript:alert(1)' } });
  data = await api('/api/jobs');
  const mrow = data.tracked.find((j) => j.id === man.id);
  assert.equal(mrow.company, 'Career Fair Co');
  assert.equal(mrow.manual, true);
  assert.equal(mrow.url, '', 'unsafe links are dropped');
  assert.ok(!(await api('/api/companies')).some((c) => c.ats === 'manual'), 'hidden company stays out of Sources');
  const csv = await fetch(`http://127.0.0.1:${server.address().port}/api/export.csv`).then((r) => r.text());
  assert.match(csv.split('\r\n')[0], /^"Company","Role","Track","Status","Applied","Follow up"/);
  assert.ok(csv.includes('"Career Fair Co","Junior Developer"') && csv.includes('Dana (recruiter)'));
  await api(`/api/jobs/${encodeURIComponent(man.id)}/status`, { method: 'PUT', body: { status: null } });
  assert.ok(!(await api('/api/jobs')).tracked.some((j) => j.id === man.id), 'clearing a manual entry deletes it');

  // posting disappears from the feed -> closed, but the tracked application stays visible
  mock.server.removeAllListeners('request');
  mock.server.on('request', (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jobs: [] })); });
  await scrapeCompany(db, db.prepare('SELECT * FROM companies').get());
  data = await api('/api/jobs');
  assert.equal(data.tracked.length, 1);
  assert.equal(data.tracked[0].closed, true);
  server.close();
});

test('company site that does not link to the board is flagged, and can be confirmed by the user', async (t) => {
  const { openDb, upsertCompany } = await import('../server/db.js');
  const { checkCompanySite, verifyInfo } = await import('../server/verify.js');
  const m3 = await startMock();
  t.after(() => m3.server.close());
  const site = (slug) => `${m3.url}/site/${slug}`;
  assert.equal(await checkCompanySite({ ats: 'greenhouse', slug: 'acme', site_url: site('acme') }), 'linked');
  assert.equal(await checkCompanySite({ ats: 'greenhouse', slug: 'acme', site_url: site('unlinkedco') }), 'unlinked');
  assert.equal(await checkCompanySite({ ats: 'greenhouse', slug: 'acme' }), 'unknown');
  const base = { url: 'https://boards.greenhouse.io/acme/jobs/1', site_url: 'https://acme.com/careers', verify_status: 'live' };
  assert.equal(verifyInfo({ ...base, site_check: 'unlinked' }).ok, false);
  assert.equal(verifyInfo({ ...base, site_check: 'unlinked', site_confirmed: 1 }).ok, true);
  assert.equal(verifyInfo({ ...base, url: 'https://careers.acme.com/jobs/1', site_check: 'unlinked' }).ok, true, 'posting hosted on the company domain');
  assert.equal(verifyInfo({ ...base, site_check: 'linked', verify_status: 'closed' }).ok, false);
  m3.server.close();
  void openDb; void upsertCompany;
});

test('a 404 board is reported clearly', async () => {
  const { openDb, upsertCompany } = await import('../server/db.js');
  const { scrapeCompany } = await import('../server/scraper.js');
  const db = openDb(':memory:');
  // new mock because previous test replaced the handler
  const m2 = await startMock();
  process.env.ATS_MOCK = m2.url;
  const co = upsertCompany(db, { name: 'Ghost', ats: 'greenhouse', slug: 'missing' });
  await assert.rejects(scrapeCompany(db, co), /not found/);
  assert.match(db.prepare("SELECT last_status FROM companies WHERE slug='missing'").get().last_status, /not found/);
  m2.server.close();
});

test('phenom and amazon connectors normalize their feeds', async (t) => {
  const m3 = await startMock();
  const prev = process.env.ATS_MOCK;
  process.env.ATS_MOCK = m3.url;
  t.after(() => { process.env.ATS_MOCK = prev; m3.server.close(); });
  const { connectors } = await import('../server/connectors/index.js');
  const ph = await connectors.phenom.fetchJobs({ extra: { host: 'x' } }, { pass: 'quick', places: ['Orlando'] });
  assert.equal(ph.length, 2);
  const w = ph.find((j) => j.extId === 'P1');
  assert.equal(w.payMin, Math.round(19.5 * 2080));
  assert.match(w.location, /Orlando, FL/);
  assert.ok(w.postedAt > 0 && w.url.startsWith('https://example.test'));
  const am = await connectors.amazon.fetchJobs({}, { pass: 'career' });
  assert.equal(am[0].title, 'Software Development Engineer I');
  assert.ok(am[0].payMin >= 129300 && am[0].url.endsWith('/en/jobs/A1'));
});
