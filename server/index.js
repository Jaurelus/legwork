import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb, getSettings, setSettings, seedCompanies, upsertCompany } from './db.js';
import { scoreJob, scoreQuick, WEIGHTS, QUICK_WEIGHTS } from './score.js';
import { scrapeAll, scrapeCompany, scrapeStatus, patchStatus } from './scraper.js';
import { detect, UserError } from './detect.js';
import { verifyJob, verifyInfo, checkCompanySite, pool } from './verify.js';
import { searchPlaces, resolvePlace, nearestPlace, jobGeo, nearbyCityNames, STATES, customPlace, setCustomPlace } from './locations.js';
import { detectLevel } from './score.js';
import { matchesRoles } from './filters.js';
import { saveResume, MAX_RESUME_BYTES } from './resume.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const PUBLIC = path.join(ROOT, 'public');
const STATUSES = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'declined', 'passed'];
const RECHECK_MS = 12 * 3600 * 1000;
const LIST_CAP = 300;
const CAP_COUNTS = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'declined']; // statuses that use up a company's slots

export function createApp({ dbFile = process.env.DB_FILE || path.join(ROOT, 'data', 'legwork.db'), filesDir = path.join(ROOT, 'applications'), autoRefresh = false } = {}) {
  const db = openDb(dbFile);
  seedCompanies(db, JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'companies.json'), 'utf8')));
  setCustomPlace(getSettings(db).location);

  const send = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let s = '';
      req.on('data', (d) => (s += d));
      req.on('end', () => {
        try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); }
      });
    });

  const jobQuery = `
    SELECT j.*, COALESCE(j.company_name, c.name) AS company, c.tier, c.est_hourly, c.job_count AS co_jobs, c.site_url, c.site_check, c.site_confirmed,
           a.status, a.applied_at, a.notes, a.follow_up, a.contact, a.next_step
    FROM jobs j JOIN companies c ON c.id=j.company_id
    LEFT JOIN applications a ON a.job_id=j.id`;
  const rowById = (id) => db.prepare(`${jobQuery} WHERE j.id=?`).get(id);

  const isManual = (r) => r.company_name != null;
  const naturalTrack = (r) => (r.is_quick && !r.is_career ? 'quick' : 'career');

  function shape(r, track, s) {
    const sc = track === 'quick' ? scoreQuick(r, r, s) : scoreJob(r, r.tier, s, s.skills);
    return {
      id: r.id, track, title: r.title, company: r.company, location: r.location, remote: !!r.remote, url: r.url,
      department: r.department, level: r.level, closed: !!r.closed,
      postedAt: r.posted_at, firstSeen: r.first_seen, isNew: Date.now() - r.first_seen < 3 * 86400000,
      payMin: r.pay_min, payMax: r.pay_max,
      payValue: track === 'quick' ? sc.pay.value : Math.round(sc.pay.value), // $/h for quick, $/yr for career
      payEst: sc.pay.est,
      payAdj: sc.adj?.value ?? null, payAdjHome: sc.adj?.home ?? null, // what it's worth where you live
      // Small employers with few openings are the postings big boards bury and other applicants miss.
      gem: track === 'career' && !isManual(r) && r.tier < 5 && r.co_jobs > 0 && r.co_jobs <= 40,
      flags: sc.flags || [], ageDays: sc.ageDays ?? null,
      fitLabel: sc.fitLabel || null, shiftLabel: sc.shiftLabel || null, workType: sc.workType || null, manual: isManual(r),
      score: sc.total, parts: sc.parts, tag: sc.loc?.tag || null, dist: sc.loc?.dist ?? null,
      eligible: sc.eligible, reason: sc.reason,
      verify: verifyInfo(r),
      status: r.status || null, appliedAt: r.applied_at, notes: r.notes || '',
      followUp: r.follow_up || '', contact: r.contact || '', nextStep: r.next_step || '',
      snippet: (r.description || '').replace(/\s+/g, ' ').slice(0, 220),
    };
  }

  /** Ranked list for one track, honouring strict verification. Tracked roles are listed separately. */
  function buildTrack(rows, track, s) {
    const out = [];
    let hiddenUnchecked = 0;
    let hiddenUnlinked = 0;
    for (const r of rows) {
      if (!(track === 'career' ? r.is_career : r.is_quick) || r.closed || r.status || r.verify_status === 'closed') continue;
      // Changing the target roles takes effect at once, before the next read of the career sites.
      if (track === 'career' && s.targetRoles.length && !isManual(r) && !matchesRoles(r.title, s.targetRoles)) continue;
      const j = shape(r, track, s);
      if (!j.eligible) continue;
      if (s.strictVerify) {
        // Posting must have been checked and be open. The company-link proof is optional (see requireCompanyLink)
        // because many real careers pages build their job list with JavaScript and read as "not linked".
        const open = j.verify.status === 'live' && (j.verify.onSite || !s.requireCompanyLink);
        if (!open) {
          if (j.verify.status === 'live') hiddenUnlinked++;
          else hiddenUnchecked++;
          continue;
        }
      }
      out.push(j);
    }
    out.sort((a, b) => b.score - a.score);
    // One role posted in five cities is one decision, not five rows: keep the best-scoring copy.
    const seen = new Map();
    const deduped = [];
    for (const j of out) {
      const key = `${j.company}|${j.title.toLowerCase()}|${j.payMin ?? ''}`;
      const first = seen.get(key);
      if (first) { first.alsoIn.push(j.location); continue; }
      j.alsoIn = [];
      seen.set(key, j);
      deduped.push(j);
    }
    // Applying to many roles at one employer reads as indecision, and many employers cap applications per person.
    // Keep only the best-scoring roles per company, counting the ones you already saved or applied to.
    let hiddenByCap = 0;
    let capped = deduped;
    if (track === 'career' && s.maxPerCompany > 0) {
      const used = new Map();
      for (const r of rows) if (CAP_COUNTS.includes(r.status)) used.set(r.company, (used.get(r.company) || 0) + 1);
      const kept = new Map();
      capped = [];
      for (const j of deduped) {
        const left = s.maxPerCompany - (used.get(j.company) || 0) - (kept.get(j.company) || 0);
        if (left <= 0) { hiddenByCap++; continue; }
        kept.set(j.company, (kept.get(j.company) || 0) + 1);
        capped.push(j);
      }
    }
    return { list: capped.slice(0, LIST_CAP), total: capped.length, hiddenUnchecked, hiddenUnlinked, hiddenByCap };
  }

  function setVerify(id, v) {
    const now = Date.now();
    db.prepare('UPDATE jobs SET verify_status=?, verified_at=?, verify_note=? WHERE id=?').run(v.status, now, v.note || null, id);
    if (v.status === 'closed') db.prepare('UPDATE jobs SET closed=1 WHERE id=?').run(id);
  }

  /** Verify the best not-yet-checked roles in a track (most promising first). */
  async function verifyTop(track, n) {
    const s = getSettings(db);
    const stale = Date.now() - RECHECK_MS;
    const rows = db.prepare(jobQuery).all().filter((r) => !r.closed && !isManual(r) && (track === 'career' ? r.is_career : r.is_quick) && r.verify_status !== 'closed' && (!r.verified_at || r.verified_at < stale));
    const picked = rows
      .map((r) => ({ r, sc: shape(r, track, s) }))
      .filter((x) => x.sc.eligible)
      .sort((a, b) => b.sc.score - a.sc.score)
      .slice(0, n)
      .map((x) => x.r);
    patchStatus({ phase: 'verifying', done: 0, total: picked.length, current: `${track} track` });
    await pool(picked, 10, async (r) => {
      setVerify(r.id, await verifyJob(r));
      patchStatus({ done: scrapeStatus().done + 1 });
    });
  }

  async function pipeline() {
    await scrapeAll(db, {
      after: async () => {
        await verifyTop('career', 300);
        await verifyTop('quick', 150);
      },
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const m = req.method;
    try {
      if (p === '/api/state' && m === 'GET') {
        const counts = db.prepare('SELECT status, COUNT(*) n FROM applications GROUP BY status').all();
        const last = db.prepare('SELECT MAX(last_scraped) t FROM companies').get().t;
        return send(res, 200, { autoRefreshHours: autoRefresh ? REFRESH_HOURS : null, settings: getSettings(db), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])), lastScrape: last, weights: WEIGHTS, quickWeights: QUICK_WEIGHTS });
      }
      if (p === '/api/settings' && m === 'PUT') {
        const b = await readBody(req);
        if (b.customPlace) {
          const { location, error } = customPlace(b.customPlace.label, b.customPlace.coords);
          if (error) return send(res, 400, { error });
          b.location = location;
        } else if (b.locationLabel) {
          const place = resolvePlace(b.locationLabel);
          if (!place) return send(res, 400, { error: `"${b.locationLabel}" isn't in the built-in city list. Add it under “My town isn’t listed”, pick a nearby city, or use your current location.` });
          b.location = place;
        }
        if (b.coords) b.location = nearestPlace(b.coords.lat, b.coords.lng);
        const saved = setSettings(db, b);
        setCustomPlace(saved.location);
        return send(res, 200, saved);
      }
      if (p === '/api/places' && m === 'GET') return send(res, 200, searchPlaces(url.searchParams.get('q') || ''));

      if (p === '/api/resume' && m === 'POST') {
        // This content type forces a browser preflight, so other websites can't drop files here.
        if (req.headers['content-type'] !== 'application/octet-stream') return send(res, 415, { error: 'Send the resume file itself.' });
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size <= MAX_RESUME_BYTES) chunks.push(chunk);
        }
        if (size > MAX_RESUME_BYTES) return send(res, 413, { error: 'That file is over 10 MB. Export a smaller PDF.' });
        let name = '';
        try { name = decodeURIComponent(String(req.headers['x-filename'] || '')); } catch { /* keep the default */ }
        const resumeFile = saveResume(filesDir, name, Buffer.concat(chunks));
        setSettings(db, { profile: { ...getSettings(db).profile, resumeFile } });
        return send(res, 200, { resumeFile });
      }

      if (p === '/api/scrape' && m === 'POST') {
        pipeline().catch(() => {});
        return send(res, 202, scrapeStatus());
      }
      if (p === '/api/scrape' && m === 'GET') return send(res, 200, scrapeStatus());

      if (p === '/api/verify' && m === 'POST') {
        const b = await readBody(req);
        if (!scrapeStatus().running) {
          patchStatus({ running: true, phase: 'verifying', done: 0, total: 0 });
          verifyTop(b.track === 'quick' ? 'quick' : 'career', Math.min(Number(b.n) || 150, 400))
            .catch(() => {})
            .finally(() => patchStatus({ running: false, phase: 'idle', current: '', finishedAt: Date.now() }));
        }
        return send(res, 202, scrapeStatus());
      }

      if (p === '/api/jobs' && m === 'GET') {
        const s = getSettings(db);
        const rows = db.prepare(jobQuery).all();
        const tracked = rows.filter((r) => r.status).map((r) => shape(r, naturalTrack(r), s)).sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0));
        return send(res, 200, { career: buildTrack(rows, 'career', s), quick: buildTrack(rows, 'quick', s), tracked });
      }
      let mm;
      if (p === '/api/applications' && m === 'POST') {
        const b = await readBody(req);
        const company = String(b.company || '').trim();
        const title = String(b.title || '').trim();
        if (!company || !title) return send(res, 400, { error: 'Company and role are both needed.' });
        const url = /^https?:\/\//i.test(b.url || '') ? b.url : '';
        const now = Date.now();
        const id = `manual|${now}`;
        db.exec("INSERT OR IGNORE INTO companies(name, ats, slug, enabled, track) VALUES('Added by you', 'manual', 'manual', 0, 'career')");
        const manualCo = db.prepare("SELECT id FROM companies WHERE ats='manual'").get().id;
        const pay = Number(b.payMin) > 0 ? { min: +b.payMin, max: Number(b.payMax) > 0 ? +b.payMax : +b.payMin } : null;
        const { level, yoe } = detectLevel(title, '');
        db.prepare(`INSERT INTO jobs(id, company_id, company_name, title, location, remote, url, description, first_seen, last_seen, closed,
                    pay_min, pay_max, level, yoe, geo, is_career, is_quick, flags) VALUES(?,?,?,?,?,?,?,'',?,?,0,?,?,?,?,?,?,?,'[]')`)
          .run(id, manualCo, company, title, String(b.location || ''), /remote/i.test(b.location || '') ? 1 : 0, url, now, now,
               pay?.min ?? null, pay?.max ?? null, level, yoe, JSON.stringify(jobGeo(b.location || '')), b.track === 'quick' ? 0 : 1, b.track === 'quick' ? 1 : 0);
        const status = STATUSES.includes(b.status) ? b.status : 'applied';
        db.prepare('INSERT INTO applications(job_id,status,applied_at,updated_at,notes,follow_up) VALUES(?,?,?,?,?,?)')
          .run(id, status, status === 'saved' ? null : now, now, '', status === 'applied' ? isoDay(now + 7 * 86400000) : null);
        db.prepare('INSERT INTO events(job_id,status,at) VALUES(?,?,?)').run(id, status, now);
        return send(res, 200, { id });
      }
      if (p === '/api/export.csv' && m === 'GET') {
        const s = getSettings(db);
        const rows = db.prepare(`${jobQuery} WHERE a.job_id IS NOT NULL`).all().map((r) => shape(r, naturalTrack(r), s));
        const head = ['Company', 'Role', 'Track', 'Status', 'Applied', 'Follow up', 'Pay', 'Location', 'Contact', 'Next step', 'Notes', 'Link', 'Posting status'];
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = rows.map((j) => [
          j.company, j.title, j.track === 'quick' ? 'Right now' : 'Career', j.status, j.appliedAt ? isoDay(j.appliedAt) : '', j.followUp,
          j.payMin ? (j.track === 'quick' ? `$${(j.payMin / 2080).toFixed(2)}-$${(j.payMax / 2080).toFixed(2)}/h` : `$${j.payMin}-$${j.payMax}`) : '',
          j.location, j.contact, j.nextStep, j.notes, j.url, j.closed ? 'closed' : j.manual ? 'added by you' : 'open',
        ].map(q).join(','));
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="legwork-applications-${isoDay(Date.now())}.csv"` });
        return res.end([head.map(q).join(','), ...lines].join('\r\n'));
      }
      if ((mm = p.match(/^\/api\/jobs\/(.+)\/verify$/)) && m === 'POST') {
        const id = decodeURIComponent(mm[1]);
        const r = rowById(id);
        if (!r) return send(res, 404, { error: 'no such job' });
        if (isManual(r)) return send(res, 200, shape(r, naturalTrack(r), getSettings(db)));
        setVerify(id, await verifyJob(r));
        return send(res, 200, shape(rowById(id), naturalTrack(r), getSettings(db)));
      }
      if ((mm = p.match(/^\/api\/jobs\/(.+)\/status$/)) && m === 'PUT') {
        const id = decodeURIComponent(mm[1]);
        const b = await readBody(req);
        if (!rowById(id)) return send(res, 404, { error: 'no such job' });
        if (b.status === null) {
          db.prepare('DELETE FROM applications WHERE job_id=?').run(id);
          if (id.startsWith('manual|')) db.prepare('DELETE FROM jobs WHERE id=?').run(id);
          return send(res, 200, { ok: true });
        }
        if (!STATUSES.includes(b.status)) return send(res, 400, { error: 'bad status' });
        const now = Date.now();
        const prev = db.prepare('SELECT * FROM applications WHERE job_id=?').get(id);
        const appliedAt = b.status === 'applied' ? prev?.applied_at ?? now : prev?.applied_at ?? null;
        db.prepare(
          `INSERT INTO applications(job_id,status,applied_at,updated_at,notes) VALUES(?,?,?,?,?)
           ON CONFLICT(job_id) DO UPDATE SET status=excluded.status, applied_at=excluded.applied_at, updated_at=excluded.updated_at`
        ).run(id, b.status, appliedAt, now, prev?.notes ?? '');
        db.prepare('INSERT INTO events(job_id,status,at) VALUES(?,?,?)').run(id, b.status, now);
        // Recruiters rarely reply first. Nudge yourself a week after applying unless you set a date.
        if (b.status === 'applied' && !prev?.follow_up) db.prepare('UPDATE applications SET follow_up=? WHERE job_id=?').run(isoDay(now + 7 * 86400000), id);
        return send(res, 200, { ok: true });
      }
      // Spreadsheet edits from the tracker: one or more cells at a time.
      if ((mm = p.match(/^\/api\/jobs\/(.+)\/app$/)) && m === 'PUT') {
        const id = decodeURIComponent(mm[1]);
        const b = await readBody(req);
        if (!rowById(id)) return send(res, 404, { error: 'no such job' });
        const cols = { followUp: 'follow_up', contact: 'contact', nextStep: 'next_step', notes: 'notes', appliedAt: 'applied_at' };
        db.prepare("INSERT OR IGNORE INTO applications(job_id,status,updated_at,notes) VALUES(?, 'saved', ?, '')").run(id, Date.now());
        for (const [k, col] of Object.entries(cols)) {
          if (!(k in b)) continue;
          let v = b[k];
          if (k === 'followUp') v = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
          else if (k === 'appliedAt') v = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v + 'T12:00:00') : null;
          else v = String(v ?? '').slice(0, 5000);
          db.prepare(`UPDATE applications SET ${col}=?, updated_at=? WHERE job_id=?`).run(v, Date.now(), id);
        }
        return send(res, 200, { ok: true });
      }
      if ((mm = p.match(/^\/api\/jobs\/(.+)\/notes$/)) && m === 'PUT') {
        const id = decodeURIComponent(mm[1]);
        const b = await readBody(req);
        db.prepare(
          `INSERT INTO applications(job_id,status,updated_at,notes) VALUES(?,'saved',?,?)
           ON CONFLICT(job_id) DO UPDATE SET notes=excluded.notes, updated_at=excluded.updated_at`
        ).run(id, Date.now(), String(b.notes || '').slice(0, 5000));
        return send(res, 200, { ok: true });
      }
      if ((mm = p.match(/^\/api\/jobs\/(.+)$/)) && m === 'GET') {
        const id = decodeURIComponent(mm[1]);
        const r = rowById(id);
        if (!r) return send(res, 404, { error: 'no such job' });
        const track = url.searchParams.get('track') === 'quick' || (!r.is_career && r.is_quick) ? 'quick' : 'career';
        const history = db.prepare('SELECT status, at FROM events WHERE job_id=? ORDER BY at').all(id);
        return send(res, 200, { ...shape(r, track, getSettings(db)), description: r.description, history, siteUrl: r.site_url });
      }

      if (p === '/api/companies' && m === 'GET') {
        return send(res, 200, db.prepare("SELECT id,name,ats,slug,tier,hq,track,site_url,site_check,site_confirmed,enabled,last_scraped,last_status,job_count FROM companies WHERE ats<>'manual' ORDER BY name").all());
      }
      if (p === '/api/companies' && m === 'POST') {
        const b = await readBody(req);
        const found = await detect(String(b.url || ''));
        const track = ['career', 'quick', 'both'].includes(b.track) ? b.track : 'career';
        const row = upsertCompany(db, { name: b.name || found.name, ats: found.ats, slug: found.slug, extra: found.extra, tier: Number(b.tier) || 3, track, site: found.siteUrl });
        db.prepare('UPDATE companies SET enabled=1, track=? WHERE id=?').run(track, row.id);
        const st = getSettings(db);
        const n = await scrapeCompany(db, db.prepare('SELECT * FROM companies WHERE id=?').get(row.id), { places: nearbyCityNames(st.location?.lat, st.location?.lng, st.quickRadius), state: STATES[(st.location?.label || '').match(/,\s*([A-Z]{2})\b/)?.[1]]?.name || '' }).catch(() => 0);
        return send(res, 200, { company: row.name, ats: found.ats, slug: found.slug, jobs: n, siteLinked: db.prepare('SELECT site_check FROM companies WHERE id=?').get(row.id).site_check });
      }
      if ((mm = p.match(/^\/api\/companies\/(\d+)$/)) && m === 'PUT') {
        const b = await readBody(req);
        const id = +mm[1];
        if ('enabled' in b) db.prepare('UPDATE companies SET enabled=? WHERE id=?').run(b.enabled ? 1 : 0, id);
        if ('tier' in b) db.prepare('UPDATE companies SET tier=? WHERE id=?').run(Math.min(5, Math.max(1, +b.tier || 3)), id);
        // You looked at their careers page yourself and it uses this board: trust it.
        if ('confirmed' in b) db.prepare('UPDATE companies SET site_confirmed=? WHERE id=?').run(b.confirmed ? 1 : 0, id);
        if ('siteUrl' in b) {
          db.prepare('UPDATE companies SET site_url=? WHERE id=?').run(String(b.siteUrl || '').trim() || null, id);
          const c = db.prepare('SELECT * FROM companies WHERE id=?').get(id);
          db.prepare('UPDATE companies SET site_check=? WHERE id=?').run(await checkCompanySite(c), id);
        }
        return send(res, 200, { ok: true });
      }

      if (!p.startsWith('/api/')) return serveStatic(p, res);
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, e instanceof SyntaxError || e instanceof UserError ? 400 : 500, { error: e.message });
    }
  }

  const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  function serveStatic(p, res) {
    const file = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }

  if (autoRefresh) {
    const tick = () => {
      const s = getSettings(db);
      const last = db.prepare('SELECT MAX(last_scraped) t FROM companies').get().t || 0;
      if (s.onboarded && !scrapeStatus().running && Date.now() - last > REFRESH_HOURS * 3600 * 1000) pipeline().catch(() => {});
    };
    setTimeout(tick, 5000);
    setInterval(tick, 30 * 60 * 1000).unref();
  }

  return { server: http.createServer(handle), db };
}

const REFRESH_HOURS = 12;
function isoDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// pathToFileURL, not string pasting: folder names with spaces and Windows paths have to match too.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 4173;
  const { server } = createApp({ autoRefresh: true });
  // Bound to localhost only: this app holds your application history and is not meant to be exposed.
  server.listen(port, '127.0.0.1', () => console.log(`Legwork running at http://localhost:${port}`));
}
