// DEV/TEST ONLY. A local stand-in that serves each ATS's documented response shape so the connectors
// and UI can be exercised offline. Nothing here is real job data. Enable with ATS_MOCK=http://127.0.0.1:<port>.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

// [title, location, remote, payMin, payMax, body]
function fixtures(slug) {
  const h = hash(slug);
  const base = 90000 + (h % 8) * 10000;
  return [
    ['Software Engineer I, New Grad', 'Miami, FL', false, base, base + 30000, 'Build features with TypeScript, React and Node. 0-2 years of experience. Bachelor\'s in CS. Start date: early 2027.'],
    ['Senior Software Engineer', 'San Francisco, CA', false, base + 60000, base + 100000, '6+ years of experience designing distributed systems.'],
    ['Software Engineering Intern', 'New York, NY', false, null, null, 'Summer internship for students.'],
    ['Backend Engineer', 'Remote - US', true, base + 10000, base + 50000, 'Python and SQL services. 2 years of experience preferred. Includes RSUs and an annual bonus. Pay range: $' + (base + 10000).toLocaleString('en-US') + ' - $' + (base + 50000).toLocaleString('en-US') + ' per year.'],
    ['Full Stack Engineer', 'Orlando, FL', false, null, null, 'React, Node, MongoDB. 1+ years of experience.'],
    ['Software Engineer', 'London, United Kingdom', false, null, null, '3 years of experience.'],
    ['Mechanical Engineer', 'Austin, TX', false, null, null, 'Not software.'],
    ['Software Engineer, Platform', 'Tampa, FL; Atlanta, GA', false, null, null, 'Go and Kubernetes. 4 years of experience. Active Secret clearance required.'],
    ['Software Engineer I, New Grad', 'Austin, TX', false, base, base + 30000, 'Build features with TypeScript, React and Node. 0-2 years of experience. Start date: early 2027.'],
    ['Seasonal Sales Associate', 'Fort Lauderdale, FL', false, null, null, 'Seasonal holiday role through January. $17.50 - $19.00 per hour.'],
  ].map((f, i) => ({ id: `${h % 1000}${i}`, f }));
}

export function startMock(port = 0) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const origin = `http://${req.headers.host}`;
    const send = (b, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    let m;
    if ((m = u.pathname.match(/^\/greenhouse\/v1\/boards\/([^/]+)\/jobs$/))) {
      if (m[1] === 'missing') return send({ error: 'not found' }, 404);
      return send({
        jobs: fixtures(m[1]).map(({ id, f }) => ({
          id: +id, title: f[0], updated_at: '2026-10-28T12:00:00Z', absolute_url: `${origin}/jobpage/${m[1]}/${id}`,
          location: { name: f[1] }, departments: [{ name: 'Engineering' }],
          content: `&lt;p&gt;${f[5]} &amp;amp; more&lt;/p&gt;`,
          ...(f[3] ? { pay_input_ranges: [{ min_cents: f[3] * 100, max_cents: f[4] * 100, currency_type: 'USD' }] } : {}),
        })),
      });
    }
    if ((m = u.pathname.match(/^\/lever\/v0\/postings\/([^/]+)$/))) {
      return send(fixtures(m[1]).map(({ id, f }) => ({
        id: `lev-${id}`, text: f[0], hostedUrl: `${origin}/jobpage/${m[1]}/lev-${id}`, createdAt: 1761600000000,
        categories: { location: f[1], team: 'Engineering', allLocations: f[1].split('; ') }, descriptionPlain: f[5],
        workplaceType: f[2] ? 'remote' : 'onsite',
        ...(f[3] ? { salaryRange: { min: f[3], max: f[4], currency: 'USD', interval: 'per-year-salary' } } : {}),
      })));
    }
    if ((m = u.pathname.match(/^\/ashby\/posting-api\/job-board\/([^/]+)$/))) {
      return send({
        jobs: fixtures(m[1]).map(({ id, f }) => ({
          id: `ash-${id}`, title: f[0], location: f[1], isRemote: f[2], jobUrl: `${origin}/jobpage/${m[1]}/ash-${id}`,
          descriptionPlain: f[5], publishedAt: '2026-10-30T00:00:00Z', department: 'Engineering',
          ...(f[3] ? { compensation: { summaryComponents: [{ compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: f[3], maxValue: f[4] }] } } : {}),
        })),
      });
    }
    if ((m = u.pathname.match(/^\/smartrecruiters\/v1\/companies\/([^/]+)\/postings$/))) {
      const all = fixtures(m[1]);
      return send({
        totalFound: all.length,
        content: all.map(({ id, f }) => ({
          id: `sr-${id}`, name: f[0], releasedDate: '2026-10-29T00:00:00Z', department: { label: 'Engineering' },
          location: { city: f[1].split(',')[0], region: (f[1].split(', ')[1] || '').slice(0, 2), country: /London/.test(f[1]) ? 'gb' : 'us', remote: f[2] },
          experienceLevel: { id: /New Grad/.test(f[0]) ? 'entry_level' : 'mid_senior_level', label: 'Level' },
        })),
      });
    }
    if ((m = u.pathname.match(/^\/workday\/wday\/cxs\/([^/]+)\/([^/]+)\/jobs$/)) && req.method === 'POST') {
      const all = fixtures(m[1]);
      return send({ total: all.length, jobPostings: all.map(({ id, f }) => ({ title: f[0], externalPath: `/job/${f[1].split(',')[0].replace(/\W/g, '-')}/${f[0].replace(/\W+/g, '-')}_R${id}`, locationsText: f[1], bulletFields: [`R${id}`] })) });
    }
    if ((m = u.pathname.match(/^\/workday\/wday\/cxs\/([^/]+)\/([^/]+)\/job\/.*_R(\d+)$/))) {
      const f = fixtures(m[1]).find((x) => x.id === m[3])?.f;
      if (!f) return send({}, 404);
      return send({ jobPostingInfo: { jobDescription: `<p>${f[5]}</p>`, location: f[1], startDate: '2026-10-25', remoteType: f[2] ? 'Remote' : '', externalUrl: `https://${m[1]}.wd1.myworkdayjobs.com/${m[2]}/job/R${m[3]}` } });
    }
    if (u.pathname === '/phenom/widgets' && req.method === 'POST') {
      return send({ refineSearch: { data: { jobs: [
        { jobId: 'P1', title: 'Warehouse Associate - 2nd Shift', location: '8201 Chancellor Drive, Orlando, FL, 32809', postedDate: '2026-10-30T00:00:00.000+0000', applyUrl: 'https://example.test/apply/P1', openingPayRate: '$19.50', descriptionTeaser: 'Load and unload trucks.' },
        { jobId: 'P2', title: 'Retail Sales Associate', location: 'Orlando, FL 32822', postedDate: '2026-10-30T00:00:00.000+0000', applyUrl: 'https://example.test/apply/P2', descriptionTeaser: 'Help guests.' },
      ] } } });
    }
    if (u.pathname === '/amazon/en/search.json') {
      return send({ hits: 1, jobs: [{ id_icims: 'A1', title: 'Software Development Engineer I', normalized_location: 'Seattle, Washington, USA', job_path: '/en/jobs/A1', posted_date: 'October 30, 2026', description: 'Build services. Pay $129,300 - $174,900 per year.', job_category: 'Software Development' }] });
    }
    if ((m = u.pathname.match(/^\/jobpage\/([^/]+)\/(.+)$/))) {
      const closed = m[1] === 'acme' && /4$/.test(m[2]); // one closed posting for tests
      if (m[1] === 'gone') return send({}, 404);
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(closed ? '<h1>Sorry</h1><p>This job is no longer available.</p>' : `<h1>Software role ${m[2]}</h1><p>Apply now.</p>`);
    }
    if ((m = u.pathname.match(/^\/site\/([^/]+)$/))) {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(m[1] === 'unlinkedco' ? '<h1>Careers</h1><p>Email us.</p>' : `<h1>Careers</h1><a href="https://boards.greenhouse.io/${m[1]}">Open roles</a>`);
    }
    send({ error: 'mock: unknown route ' + u.pathname }, 404);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

// pathToFileURL, not string pasting: folder names with spaces and Windows paths have to match too.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMock(Number(process.env.MOCK_PORT) || 4999).then(({ url }) => console.log('mock ATS at', url));
}
