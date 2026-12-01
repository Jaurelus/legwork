// Workday career sites (<tenant>.wdN.myworkdayjobs.com/<site>). Not a documented public API, but it is
// the exact JSON endpoint the company's own career page calls, which is why it's reliable in practice.
// Most large employers in South Florida / Orlando (defense, finance, retail, hospitality) post this way.
import { http, htmlToText, parsePay, sleep } from '../util.js';
import { wantsTitle } from '../filters.js';

export const passBased = true;
const CAREER_TERMS = ['software engineer', 'developer', 'data engineer', 'new grad'];
const QUICK_TERMS = ['seasonal', 'part time', 'temporary', 'holiday'];

/** Workday's list says "Posted Today", "Posted 5 Days Ago" or "Posted 30+ Days Ago" (an unknown age, so no date). */
export function parsePostedOn(s = '') {
  if (/today/i.test(s)) return Date.now();
  if (/yesterday/i.test(s)) return Date.now() - 86400000;
  const m = s.match(/(\d+)(\+?)\s*days?/i);
  return m && !m[2] ? Date.now() - +m[1] * 86400000 : null;
}

/** A posting's unique id: its requisition number. Some tenants put a place name first in bulletFields, so never trust slot 0 blindly. */
export function postingId(p) {
  const bullets = p.bulletFields || [];
  const req = bullets.find((b) => /^[A-Za-z]{0,4}[-_]?\d{4,}[A-Za-z0-9-]*$/.test(String(b).trim()));
  return req ?? bullets[0] ?? p.externalPath;
}

/** pass: 'career' (the target roles) or 'quick' (seasonal / part-time / temp). */
export async function fetchJobs(c, { known = new Set(), skipDetails = false, pass = 'career', places = [], roles = [] } = {}) {
  const { tenant, wd, site } = c.extra || {};
  const root = process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/workday` : `https://${tenant}.${wd}.myworkdayjobs.com`;
  const quick = pass === 'quick';
  // Workday search also matches the location text, so "seasonal Boca Raton" returns only nearby stores.
  // Without it a national retailer's 2,000 seasonal listings drown out the few within your commute.
  const baseQuick = c.extra?.quickTerms || QUICK_TERMS;
  const terms = quick ? (places.length ? places.flatMap((pl) => baseQuick.map((t) => `${t} ${pl}`)) : baseQuick) : roles.length ? roles : CAREER_TERMS;
  const maxDetails = quick ? 150 : 120; // hourly pay + locations live in the detail call
  const maxPages = quick ? 400 : 200;
  const seen = new Map();

  for (const term of terms) {
    let total = Infinity;
    for (let offset = 0; offset < Math.min(total, maxPages); offset += 20) {
      const r = await http(`${root}/wday/cxs/${tenant}/${site}/jobs`, {
        method: 'POST',
        body: { appliedFacets: {}, limit: 20, offset, searchText: term },
      });
      if (offset === 0) total = r.total ?? 0; // later pages often report total: 0
      if (!r.jobPostings?.length) break;
      for (const p of r.jobPostings) {
        const id = postingId(p);
        if (!seen.has(id)) seen.set(id, p);
      }
      await sleep(150);
    }
  }

  const out = [];
  let details = 0;
  for (const [id, p] of seen) {
    const job = {
      extId: String(id),
      title: p.title,
      location: p.locationsText || '',
      remote: /remote/i.test(p.locationsText || ''),
      url: process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/jobpage/${tenant}/${id}` : `https://${tenant}.${wd}.myworkdayjobs.com/${site}${p.externalPath}`,
      description: '',
      department: null,
      postedAt: parsePostedOn(p.postedOn),
      payMin: null,
      payMax: null,
    };
    // Full description only for roles we haven't stored yet (keeps it polite + fast).
    const worthDetail = quick || wantsTitle(job.title, roles);
    if (!skipDetails && !known.has(job.extId) && worthDetail && details < maxDetails) {
      try {
        const d = await http(`${root}/wday/cxs/${tenant}/${site}${p.externalPath}`);
        const info = d.jobPostingInfo || {};
        job.description = htmlToText(info.jobDescription || '');
        if (!process.env.ATS_MOCK) job.url = info.externalUrl || job.url;
        const locs = [info.location, ...(info.additionalLocations || [])].filter(Boolean);
        if (locs.length) job.location = locs.join('; ');
        job.remote = job.remote || /remote/i.test(info.remoteType || '');
        job.postedAt = info.startDate ? Date.parse(info.startDate) : null;
        const pay = parsePay(job.description);
        job.payMin = pay?.min ?? null;
        job.payMax = pay?.max ?? null;
        details++;
        await sleep(150);
      } catch {
        /* keep the list-level data */
      }
    }
    out.push(job);
  }
  return out;
}
