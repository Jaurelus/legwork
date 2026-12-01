// Greenhouse public Job Board API (the feed behind boards.greenhouse.io/<slug> career pages).
import { http, htmlToText, decodeEntities, parsePay, sanePay } from '../util.js';

const base = () => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/greenhouse` : 'https://boards-api.greenhouse.io');

export async function fetchJobs(c) {
  const data = await http(`${base()}/v1/boards/${encodeURIComponent(c.slug)}/jobs?content=true&pay_transparency=true`);
  return (data.jobs || []).map((j) => {
    const description = htmlToText(decodeEntities(j.content || '')); // content comes HTML-escaped
    const r = (j.pay_input_ranges || []).find((x) => x.min_cents && (!x.currency_type || x.currency_type === 'USD'));
    const pay = (r && sanePay(r.min_cents / 100, r.max_cents / 100)) || parsePay(description);
    const location = j.location?.name || '';
    return {
      extId: String(j.id),
      title: j.title,
      location,
      remote: /remote/i.test(location),
      url: j.absolute_url,
      description,
      department: j.departments?.[0]?.name || null,
      postedAt: j.first_published ? Date.parse(j.first_published) : j.updated_at ? Date.parse(j.updated_at) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
