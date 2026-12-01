import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_SETTINGS = {
  onboarded: false,
  location: { label: '', lat: null, lng: null },
  radiusMiles: 60, // career track: "nearby"
  quickRadius: 20, // right-now track: realistic commute
  remoteOk: true,
  relocate: true,
  minPay: 0,
  showSenior: false,
  adjustPay: true, // compare salaries after state income tax + cost of living, in your city's terms
  hideClearance: false, // hide roles that require a security clearance / US citizenship
  strictVerify: true, // only show roles whose posting page was checked and is still open
  requireCompanyLink: false, // also demand the company's own careers page visibly links to the board (hides many real roles: JS-built pages)
  workPref: 'any', // Right now: 'warehouse' hides customer-facing roles and favors warehouse work; 'any' shows everything
  shiftPref: 'any', // Right now: which shift you want ('afternoon' also counts evening, 'morning', or 'any')
  maxAgeDays: 183, // drop postings older than this (about 6 months); 0 = no limit. Right-now work uses a shorter cap
  maxPerCompany: 3, // Career: never list more than this many roles per employer, counting ones you already saved or applied to (0 = no cap)
  earlyCareerOnly: true, // hide mid-level (2-4 yr) roles; a fresh grad rarely clears the bar
  gradDate: '',
  targetRoles: [], // job titles to search for, e.g. ['data analyst']; empty = software roles
  // Used only when you ask Claude to fill out an application for you. Stored on this computer, never sent anywhere by Legwork.
  // Deliberately no SSN, date of birth or passwords: type those yourself on the employer's site.
  profile: {},
  // Filled in during setup.
  skills: [],
};

// Columns added after v0.1; applied in place so an existing database keeps working.
const ADDED = {
  companies: [['track', "TEXT DEFAULT 'career'"], ['site_url', 'TEXT'], ['site_check', 'TEXT'], ['site_confirmed', 'INTEGER DEFAULT 0'], ['est_hourly', 'REAL']],
  jobs: [['is_career', 'INTEGER DEFAULT 1'], ['is_quick', 'INTEGER DEFAULT 0'], ['verify_status', 'TEXT'], ['verified_at', 'INTEGER'], ['verify_note', 'TEXT'], ['flags', 'TEXT'], ['company_name', 'TEXT']],
  applications: [['follow_up', 'TEXT'], ['contact', 'TEXT'], ['next_step', 'TEXT']],
};

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS companies(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, ats TEXT NOT NULL, slug TEXT NOT NULL,
      extra TEXT, tier INTEGER DEFAULT 3, hq TEXT, enabled INTEGER DEFAULT 1,
      last_scraped INTEGER, last_status TEXT, job_count INTEGER DEFAULT 0, UNIQUE(ats, slug));
    CREATE TABLE IF NOT EXISTS jobs(
      id TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),
      title TEXT, location TEXT, remote INTEGER, url TEXT, description TEXT, department TEXT,
      posted_at INTEGER, first_seen INTEGER, last_seen INTEGER, closed INTEGER DEFAULT 0,
      pay_min REAL, pay_max REAL, level TEXT, yoe INTEGER, geo TEXT);
    CREATE TABLE IF NOT EXISTS applications(
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), status TEXT NOT NULL,
      applied_at INTEGER, updated_at INTEGER, notes TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, job_id TEXT, status TEXT, at INTEGER);
  `);
  for (const [table, cols] of Object.entries(ADDED)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name));
    for (const [name, def] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  }
  // Earlier versions could store a nonsense salary range (e.g. a max of $179 million). Drop those so they re-parse.
  db.exec('UPDATE jobs SET pay_min=NULL, pay_max=NULL WHERE pay_max > 1000000 OR pay_max < pay_min');
  // Applications you log yourself (career fair, referral, email) hang off this never-scraped company.
  db.exec("INSERT OR IGNORE INTO companies(name, ats, slug, enabled, track) VALUES('Added by you', 'manual', 'manual', 0, 'career')");
  return db;
}

export function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = JSON.parse(r.value);
  return out;
}

export function setSettings(db, patch) {
  const st = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(patch)) if (k in DEFAULT_SETTINGS) st.run(k, JSON.stringify(v));
  return getSettings(db);
}

// Re-seeding on startup must not clobber edits you make in the app (tier, enabled, confirmations).
export function upsertCompany(db, c) {
  db.prepare(
    `INSERT INTO companies(name, ats, slug, extra, tier, hq, track, site_url, est_hourly) VALUES(?,?,?,?,?,?,?,?,?)
     ON CONFLICT(ats, slug) DO UPDATE SET name=excluded.name, hq=excluded.hq, extra=excluded.extra, track=excluded.track,
       site_url=COALESCE(excluded.site_url, companies.site_url), est_hourly=excluded.est_hourly`
  ).run(c.name, c.ats, c.slug, c.extra ? JSON.stringify(c.extra) : null, c.tier ?? 3, c.hq ?? null, c.track ?? 'career', c.site ?? c.site_url ?? null, c.estHourly ?? null);
  return db.prepare('SELECT * FROM companies WHERE ats=? AND slug=?').get(c.ats, c.slug);
}

export function seedCompanies(db, list) {
  for (const c of list) upsertCompany(db, c);
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
