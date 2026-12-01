// Checks every company in data/companies.json against the live internet:
//   - does the board exist (and how many roles does it list)?
//   - does the company's own careers page link to it?
// Run:  npm run verify        (add --only=workday to test one system)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectors } from '../server/connectors/index.js';
import { checkCompanySite } from '../server/verify.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'companies.json'), 'utf8'));
const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1];

const pad = (s, n) => String(s).padEnd(n).slice(0, n);
console.log(`${pad('Company', 22)} ${pad('System', 16)} ${pad('Board', 26)} Company site`);
let bad = 0;
for (const c of list.filter((c) => !only || c.ats === only)) {
  let board;
  try {
    const jobs = await connectors[c.ats].fetchJobs({ ...c, extra: c.extra }, { skipDetails: true, pass: c.track === 'quick' ? 'quick' : 'career' });
    board = `ok, ${jobs.length} roles`;
  } catch (e) {
    board = e.status === 404 ? 'NOT FOUND - fix slug' : `error: ${e.message}`;
    bad++;
  }
  const site = await checkCompanySite({ ...c, site_url: c.site }).catch(() => 'error');
  console.log(`${pad(c.name, 22)} ${pad(c.ats, 16)} ${pad(board, 26)} ${site}`);
}
console.log(bad ? `\n${bad} board(s) need fixing in data/companies.json (or switch them off in Sources).` : '\nAll boards reachable.');
