// Phenom People career sites (UPS, Lowe's and many large employers run on it). The page's own search box calls
// POST <host>/widgets, the same JSON endpoint used here. Config in companies.json: extra.host, optional extra.quickTerms.
import { http, htmlToText, parsePay, sleep } from '../util.js';

export const passBased = true;
const CAREER_TERMS = ['software engineer', 'developer', 'new grad'];
const QUICK_TERMS = ['warehouse', 'seasonal', 'part time', 'package handler', 'fulfillment'];
const SIZE = 20;

const body = (keywords, from) => ({
  lang: 'en_us', deviceType: 'desktop', country: 'us', pageName: 'search-results', ddoKey: 'refineSearch', sortBy: '', subsearch: '',
  from, jobs: true, counts: true, all_fields: ['category', 'country', 'state', 'city', 'type'], size: SIZE, clearAll: false,
  jdsource: 'facets', isSliderEnable: false, pageId: 'page1', siteType: 'external', keywords, global: true, selected_fields: {}, locationData: {},
});

export async function fetchJobs(c, { pass = 'career', places = [], roles = [] } = {}) {
  const host = process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/phenom` : c.extra?.host;
  if (!host) throw new Error('no host configured');
  const quick = pass === 'quick';
  const base = quick ? c.extra?.quickTerms || QUICK_TERMS : roles.length ? roles : c.extra?.careerTerms || CAREER_TERMS;
  // Searching "<term> <city>" keeps a national employer's thousands of postings from burying the ones near you.
  const terms = quick && places.length ? places.slice(0, 12).flatMap((pl) => base.map((t) => `${t} ${pl}`)) : base;
  const seen = new Map();
  for (const term of terms) {
    for (let from = 0; from < SIZE * 5; from += SIZE) {
      let data;
      try {
        const r = await http(`${host}/widgets`, { method: 'POST', body: body(term, from) });
        data = r.refineSearch?.data || r.eagerLoadRefineSearch?.data;
      } catch (e) {
        if (seen.size) break; // keep what we have
        throw e;
      }
      const jobs = data?.jobs || [];
      for (const j of jobs) if (!seen.has(j.jobId || j.reqId)) seen.set(j.jobId || j.reqId, j);
      if (jobs.length < SIZE) break;
      await sleep(150);
    }
  }
  return [...seen.values()].map((j) => {
    const description = htmlToText(`${j.descriptionTeaser || ''}\n${j.employmentType || j.type || ''}`);
    const rate = String(j.openingPayRate || '').match(/\d+(?:\.\d+)?/);
    const pay = rate && +rate[0] >= 7.25 && +rate[0] <= 150 ? { min: Math.round(+rate[0] * 2080), max: Math.round(+rate[0] * 2080) } : parsePay(description);
    const location = j.multi_location_array?.length > 1 ? j.multi_location_array.map((l) => l.location || l).join('; ') : j.location || j.cityStateCountry || '';
    return {
      extId: String(j.jobId || j.reqId),
      title: j.title,
      location,
      remote: /remote/i.test(`${location} ${j.workplaceType || ''}`),
      url: j.applyUrl || `${host}/us/en/job/${j.jobId}`,
      description,
      department: j.category || j.department || null,
      postedAt: j.postedDate ? Date.parse(j.postedDate) : j.dateCreated ? Date.parse(j.dateCreated) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
