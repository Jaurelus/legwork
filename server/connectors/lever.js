// Lever public Postings API (jobs.lever.co/<slug>).
import { http, parsePay, annualize } from '../util.js';

const base = (c) => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/lever` : c.extra?.eu ? 'https://api.eu.lever.co' : 'https://api.lever.co');

export async function fetchJobs(c) {
  const data = await http(`${base(c)}/v0/postings/${encodeURIComponent(c.slug)}?mode=json`);
  return (Array.isArray(data) ? data : []).map((j) => {
    const cat = j.categories || {};
    const lists = (j.lists || []).map((l) => `${l.text}\n${String(l.content || '').replace(/<[^>]+>/g, ' ')}`).join('\n');
    const description = [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n');
    let pay = null;
    const sr = j.salaryRange;
    if (sr?.min && (!sr.currency || sr.currency === 'USD')) {
      pay = { min: annualize(sr.min, sr.interval), max: annualize(sr.max ?? sr.min, sr.interval) };
    }
    pay = pay || parsePay(description);
    const location = cat.allLocations?.length ? cat.allLocations.join('; ') : cat.location || '';
    return {
      extId: j.id,
      title: j.text,
      location,
      remote: j.workplaceType === 'remote' || /remote/i.test(location),
      url: j.hostedUrl,
      description,
      department: cat.team || cat.department || null,
      postedAt: j.createdAt || null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
