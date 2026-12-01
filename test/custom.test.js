// The parts that make Legwork work for someone else: their own target roles and their own resume.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchesRoles, wantsTitle } from '../server/filters.js';
import { saveResume } from '../server/resume.js';
import { scoreJob } from '../server/score.js';
import { customPlace, setCustomPlace, jobGeo, resolvePlace, nearbyCityNames } from '../server/locations.js';
import { createApp } from '../server/index.js';
import { DEFAULT_SETTINGS } from '../server/db.js';

test('target roles decide which titles are wanted', () => {
  const roles = ['registered nurse', 'data analyst'];
  assert.ok(matchesRoles('Registered Nurses - ICU', roles));
  assert.ok(matchesRoles('Senior Analyst, Data Platform', roles));
  assert.ok(!matchesRoles('Software Engineer', roles));
  assert.ok(!matchesRoles('Nurse Recruiter', ['registered nurse']));
  assert.ok(!matchesRoles('Anything', []));
  // Short words must match exactly, and symbols in a title count.
  assert.ok(!matchesRoles('HTML Developer', ['ml developer']));
  assert.ok(matchesRoles('C++ Developer', ['c++ developer']));
});

test('with no target roles the software filter still applies', () => {
  assert.ok(wantsTitle('Backend Engineer', []));
  assert.ok(!wantsTitle('Registered Nurse', []));
  assert.ok(wantsTitle('Registered Nurse', ['nurse']));
  assert.ok(!wantsTitle('Backend Engineer', ['nurse']));
});

test('a matching title scores higher on skills for a custom search', () => {
  const s = { ...DEFAULT_SETTINGS, targetRoles: ['nurse'] };
  const job = (title) => ({ title, description: '', geo: null, level: 'unknown', pay_min: 60000, pay_max: 60000 });
  assert.ok(scoreJob(job('Nurse'), 3, s, []).parts.skills > scoreJob(job('Cook'), 3, s, []).parts.skills);
  assert.ok(scoreJob(job('Nurse'), 3, s, []).parts.pay > 0);
});

test('resume files are checked and cannot leave their folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-resume-'));
  const pdf = Buffer.from('%PDF-1.7 test');
  assert.equal(saveResume(dir, '../../My Resume.pdf', pdf), path.join(dir, 'My Resume.pdf'));
  assert.equal(saveResume(dir, '...pdf', pdf), path.join(dir, 'resume.pdf'));
  assert.throws(() => saveResume(dir, 'notes.txt', pdf), /PDF or Word/);
  assert.throws(() => saveResume(dir, 'fake.pdf', Buffer.from('hello')), /PDF or Word/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('uploading a resume saves it and keeps the rest of the profile', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legwork-upload-'));
  const { server, db } = createApp({ dbFile: ':memory:', filesDir: dir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/settings`, { method: 'PUT', body: JSON.stringify({ profile: { firstName: 'Sam' }, targetRoles: ['nurse'] }) });
  const send = (type) => fetch(`${base}/api/resume`, { method: 'POST', headers: { 'content-type': type, 'x-filename': 'Sam%20Resume.pdf' }, body: '%PDF-1.7 test' });
  assert.equal((await send('text/plain')).status, 415);
  const ok = await send('application/octet-stream');
  assert.equal(ok.status, 200);
  const { settings } = await (await fetch(`${base}/api/state`)).json();
  assert.equal(settings.profile.firstName, 'Sam');
  assert.equal(settings.profile.resumeFile, path.join(dir, 'Sam Resume.pdf'));
  assert.deepEqual(settings.targetRoles, ['nurse']);
  assert.ok(fs.existsSync(settings.profile.resumeFile));
});

test('any US town can be added by name and coordinates', () => {
  assert.match(customPlace('Nowhere', '29.19, -82.14').error, /City, ST/);
  assert.match(customPlace('Ocala, ZZ', '29.19, -82.14').error, /City, ST/);
  assert.match(customPlace('Ocala, FL', '-82.14, 29.19').error, /latitude, longitude/);
  assert.match(customPlace('Ocala, FL', 'somewhere').error, /latitude, longitude/);
  const { location } = customPlace(' Smallville, ks ', '38.5,-98.1');
  assert.deepEqual(location, { label: 'Smallville, KS', lat: 38.5, lng: -98.1, custom: true });
  assert.ok(jobGeo('Smallville, KS').points[0].approx, 'unknown towns fall back to the state');
  setCustomPlace(location);
  try {
    const hit = jobGeo('Smallville, KS').points[0];
    assert.equal(hit.approx, false);
    assert.equal(hit.label, 'Smallville, KS');
    assert.ok(jobGeo('Smallville, OH').points[0].approx, 'same name in another state is not your town');
    assert.equal(resolvePlace('Smallville, KS').custom, true);
    assert.ok(nearbyCityNames(38.5, -98.1, 20).includes('Smallville'));
  } finally {
    setCustomPlace(null);
  }
});

test('a custom town is saved through the settings API', async (t) => {
  const { server, db } = createApp({ dbFile: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { setCustomPlace(null); server.close(); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const put = async (body) => (await fetch(`${base}/api/settings`, { method: 'PUT', body: JSON.stringify(body) })).json();
  assert.match((await put({ locationLabel: 'Smallville, KS' })).error, /city list/);
  assert.match((await put({ customPlace: { label: 'Smallville, KS', coords: 'x' } })).error, /latitude/);
  const saved = await put({ customPlace: { label: 'Smallville, KS', coords: '38.5, -98.1' } });
  assert.equal(saved.location.label, 'Smallville, KS');
  assert.equal((await put({ locationLabel: 'Smallville, KS' })).location.lat, 38.5);
});
