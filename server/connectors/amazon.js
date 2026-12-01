// Amazon's own careers site (amazon.jobs) has a public JSON search. It supports location queries, so Right now
// searches each nearby city for warehouse work, and Career searches the target roles (software by default) nationwide.
import { http, htmlToText, parsePay, sleep } from '../util.js';

export const passBased = true;
const CAREER_QUERIES = ['software development engineer', 'software development engineer new grad', 'university graduate software'];
const QUICK_QUERIES = ['warehouse', 'fulfillment', 'delivery station', 'sortation', 'package'];
const PAGE = 50;

const base = () => (process.env.ATS_MOCK ? `${process.env.ATS_MOCK}/amazon` : 'https://www.amazon.jobs');

export async function fetchJobs(c, { pass = 'career', state = '', roles = [] } = {}) {
  const quick = pass === 'quick';
  // amazon.jobs ignores free-text locations but honors a state filter, so Right now searches your whole state.
  const searches = (quick ? QUICK_QUERIES : roles.length ? roles : CAREER_QUERIES).map((q) => ({ q, loc: quick ? state : '' }));
  const seen = new Map();
  for (const { q, loc } of searches) {
    for (let offset = 0; offset < (quick ? PAGE * 2 : PAGE * 4); offset += PAGE) {
      const u = `${base()}/en/search.json?base_query=${encodeURIComponent(q)}${loc ? `&normalized_state_name%5B%5D=${encodeURIComponent(loc)}&normalized_country_code%5B%5D=USA` : '&country=USA'}&result_limit=${PAGE}&offset=${offset}&sort=recent`;
      let r;
      try { r = await http(u); } catch (e) { if (seen.size) break; throw e; }
      const jobs = r.jobs || [];
      for (const j of jobs) if (!seen.has(j.id_icims || j.id)) seen.set(j.id_icims || j.id, j);
      if (jobs.length < PAGE) break;
      await sleep(200);
    }
  }
  return [...seen.values()].map((j) => {
    const description = htmlToText([j.description, j.basic_qualifications, j.preferred_qualifications].filter(Boolean).join('\n\n'));
    const pay = parsePay(description);
    const location = j.normalized_location || [j.city, j.state].filter(Boolean).join(', ') || j.location || '';
    const sched = j.job_schedule_type ? `\nSchedule: ${j.job_schedule_type}` : '';
    return {
      extId: String(j.id_icims || j.id),
      title: j.title,
      location,
      remote: /virtual|remote/i.test(`${location} ${j.job_category || ''}`),
      url: j.job_path ? `${base()}${j.job_path}` : `${base()}/en/jobs/${j.id_icims}`,
      description: description + sched,
      department: j.job_category || null,
      postedAt: j.posted_date ? Date.parse(j.posted_date) : null,
      payMin: pay?.min ?? null,
      payMax: pay?.max ?? null,
    };
  });
}
