// Recruitee (<slug>.recruitee.com). Public offers API includes descriptions and often salary.
import { http, htmlToText, parsePay, annualize } from '../util.js';

const base = (c) => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/recruitee/${c.slug}` : `https://${encodeURIComponent(c.slug)}.recruitee.com`);

export async function fetchJobs(c) {
  const data = await http(`${base(c)}/api/offers/`);
  return (data.offers || []).filter((j) => j.status !== 'closed').map((j) => {
    const description = htmlToText(`${j.description || ''}\n${j.requirements || ''}`);
    const s = j.salary;
    let pay = null;
    if (s?.min && (!s.currency || s.currency === 'USD')) pay = { min: annualize(s.min, s.period), max: annualize(s.max ?? s.min, s.period) };
    pay = pay || parsePay(description);
    const location = j.location || [j.city, j.state_name || j.state_code, j.country_code].filter(Boolean).join(', ');
    return {
      extId: String(j.id),
      title: j.title,
      location,
      remote: !!j.remote || /remote/i.test(location),
      url: j.careers_url,
      description,
      department: j.department || null,
      postedAt: j.published_at ? Date.parse(j.published_at) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
