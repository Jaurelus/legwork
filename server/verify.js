// "Is this really open on the company's own site?" checks.
//
// Two independent proofs, both required in strict mode (the default):
//   1. COMPANY LINK  - the company's own careers page (on its own domain) points at the board we read.
//      That proves the feed is the employer's official one, not a third party's copy.
//   2. POSTING LIVE  - the posting's apply page still loads and doesn't say it's closed.
import { http, htmlToText, rootDomain } from './util.js';

const CLOSED = /(no longer (available|accepting|open)|position (has been|is|was) (filled|closed)|job (is )?(not found|closed|expired|has expired)|(job|position|posting|requisition) (has )?(expired|closed)|couldn.t find (that|this|the) (job|page|position)|page you (are|were) looking for|sorry,? (this|that) (job|position))/i;

function needles(c) {
  const slug = String(c.slug).toLowerCase();
  const extra = typeof c.extra === 'string' ? JSON.parse(c.extra || 'null') : c.extra;
  switch (c.ats) {
    case 'greenhouse': return [`greenhouse.io/${slug}`, `greenhouse.io/embed/job_board?for=${slug}`, `for=${slug}`, 'gh_jid=', 'gh_src='];
    case 'lever': return [`lever.co/${slug}`];
    case 'ashby': return [`ashbyhq.com/${slug}`];
    case 'smartrecruiters': return [`smartrecruiters.com/${slug}`];
    case 'phenom': return extra?.host ? [new URL(extra.host).hostname] : [];
    case 'amazon': return ['amazon.jobs'];
    case 'workable': return [`apply.workable.com/${slug}`];
    case 'breezy': return [`${slug}.breezy.hr`];
    case 'recruitee': return [`${slug}.recruitee.com`];
    case 'bamboohr': return [`${slug}.bamboohr.com`];
    case 'workday': return extra?.tenant ? [`${extra.tenant.toLowerCase()}.${extra.wd}.myworkdayjobs.com`, `myworkdayjobs.com/${(extra.site || '').toLowerCase()}`] : [];
    default: return [];
  }
}

/** 'linked' | 'unlinked' | 'unreachable' | 'unknown' (no company site on file) */
export async function checkCompanySite(company) {
  if (!company.site_url) return 'unknown';
  let html;
  try {
    html = await http(company.site_url, { json: false, timeout: 15000, retries: 1 });
  } catch {
    return 'unreachable';
  }
  const hay = html.toLowerCase();
  return needles(company).some((n) => hay.includes(n)) ? 'linked' : 'unlinked';
}

const boardCache = new Map(); // ashby slug -> { at, ids }
async function ashbyIds(slug) {
  const hit = boardCache.get(slug);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.ids;
  const r = await http(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`, { retries: 0, timeout: 15000 });
  const ids = new Set((r.jobs || []).map((j) => String(j.id)));
  boardCache.set(slug, { at: Date.now(), ids });
  return ids;
}

/** Ask the applicant system itself whether the posting still exists. Career pages often keep loading after a role is filled. */
async function atsSaysClosed(job) {
  if (process.env.ATS_MOCK) return false;
  const [ats, slug, ...rest] = String(job.id || '').split('|');
  const ext = rest.join('|');
  if (ats === 'ashby') {
    try { return !(await ashbyIds(slug)).has(ext); } catch { return false; }
  }
  if (ats === 'workday') {
    // The job page is /<site>/job/...; the same path under /wday/cxs/<tenant>/<site> is its JSON detail.
    try {
      const u = new URL(job.url);
      const m = u.pathname.match(/^(?:\/[a-z]{2}-[A-Z]{2})?\/([^/]+)(\/job\/.+)$/);
      if (!m) return false;
      await http(`${u.origin}/wday/cxs/${u.hostname.split('.')[0]}/${m[1]}${m[2]}`, { retries: 0, timeout: 12000 });
      return false;
    } catch (e) { return e.status === 404 || e.status === 410; }
  }
  const url = ats === 'greenhouse' ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(ext)}`
    : ats === 'lever' ? `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}/${encodeURIComponent(ext)}`
    : null;
  if (!url) return false;
  try {
    await http(url, { retries: 0, timeout: 10000 });
    return false;
  } catch (e) {
    return e.status === 404 || e.status === 410;
  }
}

/** Does this posting still load, and does it say it's closed? -> { status: 'live'|'closed'|'unknown', note } */
export async function verifyJob(job) {
  if (await atsSaysClosed(job)) return { status: 'closed', note: 'the applicant system no longer lists it' };
  let html;
  try {
    html = await http(job.url, { json: false, timeout: 12000, retries: 1 });
  } catch (e) {
    if (e.status === 404 || e.status === 410) return { status: 'closed', note: `HTTP ${e.status}` };
    return { status: 'unknown', note: e.message };
  }
  const text = htmlToText(html).slice(0, 8000);
  if (CLOSED.test(text)) return { status: 'closed', note: 'page says the role is closed' };
  return { status: 'live', note: text.toLowerCase().includes(String(job.title).toLowerCase()) ? 'title found on page' : 'page reachable' };
}

/** Combine both proofs into what the UI shows. */
export function verifyInfo(r) {
  let host = '';
  let siteHost = '';
  try { host = new URL(r.url).hostname; } catch { /* ignore */ }
  try { siteHost = new URL(r.site_url).hostname; } catch { /* ignore */ }
  const ownDomain = !!host && !!siteHost && rootDomain(host) === rootDomain(siteHost);
  const linked = r.site_check === 'linked' || !!r.site_confirmed;
  const onSite = ownDomain || linked;
  return { status: r.verify_status || null, at: r.verified_at || null, note: r.verify_note || null, onSite, ownDomain, host, ok: r.verify_status === 'live' && onSite };
}

export async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length) await fn(q.shift());
  }));
}
