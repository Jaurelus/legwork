// Ashby public job-board API (jobs.ashbyhq.com/<slug>).
import { http, parsePay, annualize } from '../util.js';

const base = () => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/ashby` : 'https://api.ashbyhq.com');

export async function fetchJobs(c) {
  const data = await http(`${base()}/posting-api/job-board/${encodeURIComponent(c.slug)}?includeCompensation=true`);
  return (data.jobs || [])
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const comp = j.compensation?.summaryComponents?.find((x) => /salary/i.test(x.compensationType) && (!x.currencyCode || x.currencyCode === 'USD') && x.minValue);
      let pay = comp ? { min: annualize(comp.minValue, comp.interval), max: annualize(comp.maxValue ?? comp.minValue, comp.interval) } : null;
      const description = j.descriptionPlain || '';
      pay = pay || parsePay(description);
      const locs = [j.location, ...(j.secondaryLocations || []).map((s) => s.location)].filter(Boolean);
      return {
        extId: j.id,
        title: j.title,
        location: locs.join('; '),
        remote: !!j.isRemote || j.workplaceType === 'Remote',
        url: j.jobUrl,
        description,
        department: j.department || j.team || null,
        postedAt: j.publishedAt ? Date.parse(j.publishedAt) : null,
        payMin: pay?.min ?? null,
        payMax: pay?.max ?? null,
      };
    });
}
