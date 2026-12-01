// Breezy HR (<slug>.breezy.hr). Public JSON list at /json.
import { http, htmlToText, parsePay } from '../util.js';

const base = (c) => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/breezy/${c.slug}` : `https://${encodeURIComponent(c.slug)}.breezy.hr`);

export async function fetchJobs(c) {
  const data = await http(`${base(c)}/json`);
  return (Array.isArray(data) ? data : []).map((j) => {
    const description = htmlToText(j.description || '');
    const pay = parsePay(`${j.salary || ''}\n${description}`);
    const l = j.location || {};
    const location = l.name || [l.city, l.state?.id].filter(Boolean).join(', ');
    return {
      extId: String(j.id),
      title: j.name,
      location,
      remote: !!l.is_remote || /remote/i.test(location),
      url: j.url,
      description,
      department: j.department || null,
      postedAt: j.published_date ? Date.parse(j.published_date) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
