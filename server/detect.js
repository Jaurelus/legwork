// Discovery: given any company careers URL, work out which ATS powers it and which board slug to read.
// This is how you grow the source list without ever touching a job aggregator.
import { http } from './util.js';
import { connectors } from './connectors/index.js';

// Aggregators / job boards are refused on purpose.
const BLOCKED = /(^|\.)(indeed|linkedin|glassdoor|ziprecruiter|monster|simplyhired|careerbuilder|builtin|wellfound|angel|dice|snagajob|talent|jooble|adzuna|levels|handshake|ycombinator|workatastartup|joinhandshake)\.[a-z.]+$/i;

const PATTERNS = [
  { ats: 'greenhouse', re: /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i, skip: ['embed'] },
  { ats: 'greenhouse', re: /boards\.greenhouse\.io\/embed\/job_board\/js\?for=([a-z0-9_-]+)/i },
  { ats: 'lever', re: /jobs\.lever\.co\/([a-z0-9_-]+)/i },
  { ats: 'ashby', re: /jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i },
  { ats: 'smartrecruiters', re: /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/ },
  { ats: 'workable', re: /apply\.workable\.com\/(?:api\/v\d\/(?:widget\/)?accounts\/)?([a-z0-9_-]+)/i, skip: ['j', 'api'] },
  { ats: 'breezy', re: /([a-z0-9-]+)\.breezy\.hr/i, skip: ['www', 'app', 'static'] },
  { ats: 'recruitee', re: /([a-z0-9-]+)\.recruitee\.com/i, skip: ['www', 'api', 'app'] },
  { ats: 'bamboohr', re: /([a-z0-9-]+)\.bamboohr\.com\/(?:careers|jobs)/i, skip: ['www', 'app'] },
  { ats: 'smartrecruiters', re: /api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9_-]+)/ },
];
const WORKDAY = /([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/;

export class UserError extends Error {}

export function matchText(text) {
  const wd = text.match(WORKDAY);
  if (wd && wd[3] !== 'wday') return { ats: 'workday', slug: `${wd[1]}/${wd[3]}`, extra: { tenant: wd[1], wd: wd[2], site: wd[3] } };
  for (const p of PATTERNS) {
    const m = text.match(p.re);
    if (m && !p.skip?.includes(m[1].toLowerCase())) return { ats: p.ats, slug: decodeURIComponent(m[1]) };
  }
  return null;
}

export async function detect(inputUrl) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(inputUrl) ? inputUrl : `https://${inputUrl}`);
  } catch {
    throw new UserError('That does not look like a URL.');
  }
  if (BLOCKED.test(url.hostname)) {
    throw new UserError(`${url.hostname} is a job board/aggregator. Legwork only reads employers' own career sites.`);
  }

  let found = matchText(url.href);
  let pageTitle = '';
  let siteUrl = null;
  if (!found) {
    // Corporate careers pages usually embed or link out to their ATS. Look for it in the HTML.
    let html;
    try {
      html = await http(url.href, { json: false, timeout: 15000, retries: 1 });
    } catch (e) {
      throw new UserError(`Could not open that page (${e.message}).`);
    }
    siteUrl = url.href;
    pageTitle = (html.match(/<title[^>]*>([^<]+)/i)?.[1] || '').trim();
    found = matchText(html);
  }
  if (!found) {
    throw new UserError("Couldn't find a supported applicant-tracking system on that page (supported: Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Workable, Breezy, Recruitee, BambooHR).");
  }

  const guess = (pageTitle.split(/[|–—-]/)[0] || '').replace(/careers?|jobs?/gi, '').trim();
  const slugName = found.slug.split('/')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const company = { ...found, name: guess.length > 1 && guess.length < 40 ? guess : slugName };

  // Prove the board exists before saving it.
  const jobs = await connectors[company.ats].fetchJobs({ ...company, extra: company.extra }, { skipDetails: true }).catch((e) => {
    throw new UserError(e.status === 404 ? `Found ${company.ats} board "${company.slug}" but it does not exist (404).` : `Board lookup failed: ${e.message}`);
  });
  return { ...company, siteUrl, sample: jobs.length };
}
