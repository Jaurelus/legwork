// BambooHR (<slug>.bamboohr.com/careers). Popular with small and mid-size US employers.
import { http, htmlToText, parsePay } from '../util.js';

const base = (c) => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/bamboohr/${c.slug}` : `https://${encodeURIComponent(c.slug)}.bamboohr.com`);

export async function fetchJobs(c, { known = new Set(), skipDetails = false } = {}) {
  const data = await http(`${base(c)}/careers/list`);
  const list = data.result || [];
  const out = [];
  let details = 0;
  for (const j of list) {
    const id = String(j.id);
    const l = j.location || {};
    const location = [l.city, l.state].filter(Boolean).join(', ');
    let description = '';
    let pay = null;
    if (!skipDetails && !known.has(id) && details < 80) {
      try {
        const d = await http(`${base(c)}/careers/${id}/detail`);
        const info = d.result?.jobOpening || {};
        description = htmlToText(info.description || '');
        pay = parsePay(`${info.compensation || ''}\n${description}`);
        details++;
      } catch { /* keep list-level data */ }
    }
    out.push({
      extId: id,
      title: j.jobOpeningName,
      location,
      remote: j.locationType === '1' || /remote/i.test(`${location} ${j.locationType === '1' ? 'remote' : ''}`),
      url: `${base(c)}/careers/${id}`,
      description,
      department: j.departmentLabel || null,
      postedAt: null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    });
  }
  return out;
}
