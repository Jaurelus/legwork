import { connectors } from './connectors/index.js';
import { wantsTitle } from './filters.js';
import { detectLevel, detectFlags, quickFit, workType } from './score.js';
import { jobGeo, nearbyCityNames, STATES } from './locations.js';
import { sanePay, parsePay } from './util.js';
import { checkCompanySite } from './verify.js';
import { tx, getSettings } from './db.js';

const status = { running: false, phase: 'idle', done: 0, total: 0, current: '', found: 0, errors: [], startedAt: null, finishedAt: null };
export const scrapeStatus = () => ({ ...status, errors: [...status.errors] });
export const patchStatus = (p) => Object.assign(status, p);

const MAX_DESC = 12000;
const SHORT_TERM = /(seasonal|temporary|\btemp\b|par?t[- ]?time|holiday|short[- ]term|per diem|contract)/i;
// Short-term work, or warehouse work of any kind (it's the kind of job you asked for, even when it isn't labeled seasonal).
const quickWanted = (title, desc) => SHORT_TERM.test(`${title} ${(desc || '').slice(0, 1500)}`) || workType(title, desc || '') === 'warehouse';

/**
 * Read one company's official feed and store its roles.
 *  career track: titles matching the target roles (companies with track career|both)
 *  quick track : seasonal/temp/part-time roles (companies with track quick|both)
 */
export async function scrapeCompany(db, company, { places = [], state = '' } = {}) {
  const now = Date.now();
  const connector = connectors[company.ats];
  if (!connector) throw new Error(`no connector for ${company.ats}`);
  const extra = company.extra ? JSON.parse(company.extra) : undefined;
  const c = { ...company, extra };
  const track = company.track || 'career';
  const wantCareer = track !== 'quick';
  const wantQuick = track !== 'career';
  const roles = getSettings(db).targetRoles;

  const known = new Set(db.prepare('SELECT id FROM jobs WHERE company_id=?').all(company.id).map((r) => r.id.split('|').slice(2).join('|')));

  const merged = new Map(); // extId -> { job, career, quick }
  const add = (job, flags) => {
    const cur = merged.get(job.extId);
    if (!cur) merged.set(job.extId, { job, career: !!flags.career, quick: !!flags.quick });
    else {
      cur.career ||= !!flags.career;
      cur.quick ||= !!flags.quick;
      if (!cur.job.description && job.description) cur.job = job;
    }
  };

  try {
    if (connector.passBased) {
      // Workday, Phenom and Amazon are search-driven, so each track runs its own query set.
      if (wantCareer) for (const j of await connector.fetchJobs(c, { known, pass: 'career', roles })) if (j.title && wantsTitle(j.title, roles)) add(j, { career: true });
      if (wantQuick) for (const j of await connector.fetchJobs(c, { known, pass: 'quick', places, state, roles })) if (j.title && quickWanted(j.title, j.description)) add(j, { quick: true });
    } else {
      for (const j of await connector.fetchJobs(c, { known })) {
        if (!j.title) continue;
        const career = wantCareer && wantsTitle(j.title, roles);
        const quick = wantQuick && quickWanted(j.title, j.description);
        if (career || quick) add(j, { career, quick });
      }
    }
  } catch (e) {
    const msg = e.status === 404 ? 'board not found (check slug)' : e.message;
    db.prepare('UPDATE companies SET last_scraped=?, last_status=? WHERE id=?').run(now, `error: ${msg}`, company.id);
    throw new Error(msg);
  }

  const upsert = db.prepare(`
    INSERT INTO jobs(id, company_id, title, location, remote, url, description, department, posted_at,
                     first_seen, last_seen, closed, pay_min, pay_max, level, yoe, geo, is_career, is_quick, flags)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title, location=excluded.location, remote=excluded.remote,
      url=excluded.url, department=excluded.department, last_seen=excluded.last_seen, closed=0,
      is_career=excluded.is_career, is_quick=excluded.is_quick,
      pay_min=COALESCE(excluded.pay_min, jobs.pay_min), pay_max=COALESCE(excluded.pay_max, jobs.pay_max),
      description=CASE WHEN length(excluded.description) > 0 THEN excluded.description ELSE jobs.description END,
      level=CASE WHEN length(excluded.description) > 0 THEN excluded.level ELSE jobs.level END,
      yoe=CASE WHEN length(excluded.description) > 0 THEN excluded.yoe ELSE jobs.yoe END,
      flags=CASE WHEN length(excluded.description) > 0 THEN excluded.flags ELSE jobs.flags END,
      geo=excluded.geo`);

  tx(db, () => {
    for (const { job: j, career, quick } of merged.values()) {
      const desc = (j.description || '').slice(0, MAX_DESC);
      let { level, yoe } = detectLevel(j.title, desc);
      if (level === 'unknown' && j.levelHint === 'entry_level') level = 'entry';
      const pay = sanePay(j.payMin, j.payMax);
      const geo = jobGeo(j.remote && !/remote/i.test(j.location) ? `Remote; ${j.location}` : j.location);
      upsert.run(
        `${company.ats}|${company.slug}|${j.extId}`, company.id, j.title, j.location, j.remote ? 1 : 0, j.url, desc,
        j.department, j.postedAt, now, now, pay?.min ?? null, pay?.max ?? null, level, yoe, JSON.stringify(geo), career ? 1 : 0, quick ? 1 : 0,
        JSON.stringify(detectFlags(j.title, desc))
      );
    }
    // Postings stored before the pay parser learned a format (e.g. a single hourly rate) get a second look, offline.
    const unpriced = db.prepare("SELECT id, description FROM jobs WHERE company_id=? AND pay_min IS NULL AND length(description) > 0 AND closed=0").all(company.id);
    for (const r of unpriced) {
      const pp = sanePay(...Object.values(parsePay(r.description) || {}));
      if (pp) db.prepare('UPDATE jobs SET pay_min=?, pay_max=? WHERE id=?').run(pp.min, pp.max, r.id);
    }
    // Anything stored earlier that this successful read no longer lists has been taken down.
    db.prepare('UPDATE jobs SET closed=1 WHERE company_id=? AND last_seen<?').run(company.id, now);
    db.prepare('UPDATE companies SET last_scraped=?, last_status=?, job_count=? WHERE id=?').run(now, 'ok', merged.size, company.id);
  });

  // Prove the feed is the company's official one: does their own careers page point at it?
  if (company.site_url) {
    const check = await checkCompanySite(company).catch(() => 'unreachable');
    db.prepare('UPDATE companies SET site_check=? WHERE id=?').run(check, company.id);
  }
  return merged.size;
}

/** Scrape every enabled company with a small worker pool. `after` runs before the run is marked finished. */
export async function scrapeAll(db, { concurrency = 6, after } = {}) {
  if (status.running) return false;
  const s = getSettings(db);
  const places = nearbyCityNames(s.location?.lat, s.location?.lng, s.quickRadius);
  const state = STATES[(s.location?.label || '').match(/,\s*([A-Z]{2})\b/)?.[1]]?.name || '';
  const companies = db.prepare('SELECT * FROM companies WHERE enabled=1').all();
  Object.assign(status, { running: true, phase: 'reading', done: 0, total: companies.length, current: '', found: 0, errors: [], startedAt: Date.now(), finishedAt: null });
  const queue = [...companies];
  const worker = async () => {
    while (queue.length) {
      const c = queue.shift();
      status.current = c.name;
      try {
        status.found += await scrapeCompany(db, c, { places, state });
      } catch (e) {
        status.errors.push({ company: c.name, message: e.message });
      }
      status.done++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, companies.length) }, worker));
  try {
    await after?.();
  } finally {
    Object.assign(status, { running: false, phase: 'idle', current: '', finishedAt: Date.now() });
  }
  return true;
}

export { quickFit };
