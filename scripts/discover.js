// Finds employers' boards that nobody lists. Takes company names, tries the likely board slugs on every
// supported applicant system, and keeps the ones that exist and have openings.
//   npm run discover                      # uses data/discover-names.txt
//   npm run discover -- "Acme Robotics" "Foo Health"
//   npm run discover -- --dry             # print only, don't write companies.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectors } from '../server/connectors/index.js';
import { pool } from '../server/verify.js';
import { http } from '../server/util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const given = args.filter((a) => !a.startsWith('--'));
const names = (given.length ? given : fs.readFileSync(path.join(ROOT, 'data', 'discover-names.txt'), 'utf8').split('\n'))
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const unique = [...new Set(names)];

export function slugVariants(name) {
  const words = name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  const v = new Set([words.join(''), words.join('-')]);
  const noSuffix = words.filter((w) => !['inc', 'llc', 'corp', 'co', 'company', 'group', 'technologies', 'labs', 'health'].includes(w));
  if (noSuffix.length && noSuffix.length < words.length) { v.add(noSuffix.join('')); v.add(noSuffix.join('-')); }
  if (words.length > 1) v.add(words[0]);
  return [...v].filter((s) => s.length >= 3);
}

// Cheap existence probes (one request each) before the real connector call.
const PROBES = {
  greenhouse: async (s) => (await http(`https://boards-api.greenhouse.io/v1/boards/${s}`, { retries: 0, timeout: 10000 })).name,
  lever: async (s) => { const r = await http(`https://api.lever.co/v0/postings/${s}?mode=json&limit=1`, { retries: 0, timeout: 10000 }); if (!Array.isArray(r) || !r.length) throw new Error('empty'); },
  ashby: async (s) => { const r = await http(`https://api.ashbyhq.com/posting-api/job-board/${s}`, { retries: 0, timeout: 10000 }); if (!r.jobs?.length) throw new Error('empty'); },
  workable: async (s) => { const r = await http(`https://apply.workable.com/api/v1/widget/accounts/${s}`, { retries: 0, timeout: 10000 }); if (!r.jobs?.length) throw new Error('empty'); return r.name; },
  breezy: async (s) => { const r = await http(`https://${s}.breezy.hr/json`, { retries: 0, timeout: 10000 }); if (!Array.isArray(r) || !r.length) throw new Error('empty'); return r[0].company?.name; },
  recruitee: async (s) => { const r = await http(`https://${s}.recruitee.com/api/offers/`, { retries: 0, timeout: 10000 }); if (!r.offers?.length) throw new Error('empty'); return r.offers[0].company_name; },
  // BambooHR boards never name themselves, so a slug match can't be told from a stranger's. Add those by URL on the Sources tab.
};
// Boards that don't name themselves can't be checked, so for them only the full company name counts (no shortened guesses).
const SELF_NAMING = new Set(['greenhouse', 'workable', 'breezy', 'recruitee']);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function find(name) {
  const hits = [];
  const full = new Set([norm(name), name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).join('-')]);
  for (const slug of slugVariants(name)) {
    for (const [ats, probe] of Object.entries(PROBES)) {
      if (!SELF_NAMING.has(ats) && !full.has(slug)) continue;
      try {
        const boardName = await probe(slug);
        // Slugs collide ("mercury", "pilot"). When a board names itself, it must resemble the company we asked for.
        if (boardName && !norm(boardName).includes(norm(name).slice(0, 5)) && !norm(name).includes(norm(boardName).slice(0, 5))) continue;
        hits.push({ ats, slug, boardName });
      } catch { /* not a board */ }
    }
    if (hits.length) break; // first variant that works is the right one
  }
  return hits;
}

const file = path.join(ROOT, 'data', 'companies.json');
const companies = JSON.parse(fs.readFileSync(file, 'utf8'));
const have = new Set(companies.map((c) => `${c.ats}|${String(c.slug).toLowerCase()}`));
let added = 0;
console.log(`Probing ${unique.length} names across ${Object.keys(PROBES).length} systems...`);
await pool(unique, 10, async (name) => {
  // A company that moved systems leaves a stale board behind; keep the one with the most openings.
  let best = null;
  for (const h of await find(name)) {
    let n = 0;
    try { n = (await connectors[h.ats].fetchJobs({ slug: h.slug, extra: undefined }, { skipDetails: true })).length; } catch { continue; }
    if (n && (!best || n > best.n)) best = { ...h, n };
  }
  if (!best || companies.some((c) => norm(c.slug) === norm(best.slug) || norm(c.name) === norm(name))) return;
  if (have.has(`${best.ats}|${best.slug}`)) return;
  have.add(`${best.ats}|${best.slug}`);
  added++;
  console.log(`  + ${name.padEnd(28)} ${best.ats.padEnd(12)} ${best.slug.padEnd(24)} ${best.n} open`);
  companies.push({ name: best.boardName || name, ats: best.ats, slug: best.slug, tier: 3, hq: '', site: null, track: 'career', discovered: true });
});
console.log(`\n${added} new boards${dry ? ' (dry run, nothing saved)' : ''}.`);
if (!dry && added) fs.writeFileSync(file, JSON.stringify(companies, null, 1) + '\n');
