// Workable (apply.workable.com/<slug>). The widget feed includes full descriptions in one call.
import { http, htmlToText, parsePay } from '../util.js';

const base = () => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/workable` : 'https://apply.workable.com');

export async function fetchJobs(c) {
  const data = await http(`${base()}/api/v1/widget/accounts/${encodeURIComponent(c.slug)}?details=true`);
  return (data.jobs || []).map((j) => {
    const description = htmlToText(j.description || '');
    const pay = parsePay(`${description}\n${j.salary || ''}`);
    const location = [j.city, j.state, j.country].filter(Boolean).join(', ');
    return {
      extId: String(j.shortcode),
      title: j.title,
      location,
      remote: !!j.telecommuting || /remote/i.test(location),
      url: j.url || j.application_url,
      description,
      department: j.department || null,
      postedAt: j.published_on ? Date.parse(j.published_on) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
