// SmartRecruiters public Posting API (jobs.smartrecruiters.com/<company>).
// The list endpoint carries no description; we rely on title + experienceLevel for fit.
import { http } from '../util.js';

const base = () => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/smartrecruiters` : 'https://api.smartrecruiters.com');

export async function fetchJobs(c) {
  const out = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await http(`${base()}/v1/companies/${encodeURIComponent(c.slug)}/postings?limit=100&offset=${offset}&country=us`);
    for (const j of page.content || []) {
      const l = j.location || {};
      const loc = [l.city, l.region].filter(Boolean).join(', ');
      const foreign = l.country && l.country.toLowerCase() !== 'us';
      out.push({
        extId: j.id,
        title: j.name,
        location: l.remote ? `Remote${loc ? ' - ' + loc : ''}` : foreign ? `${loc} (non-US)` : loc,
        remote: !!l.remote,
        url: process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/jobpage/${c.slug}/${j.id}` : `https://jobs.smartrecruiters.com/${c.slug}/${j.id}`,
        description: j.experienceLevel?.label ? `Experience level: ${j.experienceLevel.label}` : '',
        department: j.department?.label || null,
        postedAt: j.releasedDate ? Date.parse(j.releasedDate) : null,
        payMin: null,
        payMax: null,
        levelHint: j.experienceLevel?.id || null,
      });
    }
    if (offset + 100 >= (page.totalFound || 0)) break;
  }
  return out;
}
