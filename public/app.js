// Legwork front end. Vanilla JS, no build step. Every external string goes through esc().
const $app = document.getElementById('app');
const ST = ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'declined', 'passed'];
const ST_LABEL = { saved: 'Saved', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer', rejected: 'Rejected', declined: 'I declined', passed: 'Not for me' };
const TRACK_LABEL = { career: 'Career', quick: 'Right now' };

const S = {
  settings: null, counts: {}, lastScrape: null,
  view: 'career', data: { career: { list: [] }, quick: { list: [] }, tracked: [] }, companies: [],
  f: { q: '', remote: false, gems: false, sort: 'newest' },
  sheet: { sort: 'appliedAt', dir: -1, filter: null, q: '', adding: false },
  selected: null, progress: null, pending: null, prevVisit: null,
};
// Small per-browser conveniences: remembered tab/filters/sort, the pending-apply prompt, last visit.
const store = {
  get(k, d) { try { const v = localStorage.getItem('legwork.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('legwork.' + k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
S.pending = store.get('pending', null);
S.view = store.get('view', 'career');
Object.assign(S.f, store.get('filters2', {}));
Object.assign(S.sheet, store.get('sheet', {}), { adding: false });
S.prevVisit = store.get('lastVisit', null);
store.set('lastVisit', Date.now());
const saveUi = () => { store.set('view', S.view); store.set('filters2', S.f); store.set('sheet', { sort: S.sheet.sort, dir: S.sheet.dir, filter: S.sheet.filter }); };
const today = () => isoDay(Date.now());
function isoDay(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const isNewToYou = (j) => (S.prevVisit ? j.firstSeen > S.prevVisit : j.isNew);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : '#');
const enc = encodeURIComponent;
const k = (n) => `$${Math.round(n / 1000)}k`;
const hr = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const ago = (t) => {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
async function api(path, opt = {}) {
  const r = await fetch(path, { method: opt.method || 'GET', headers: { 'content-type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function toast(msg, action) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.className = 'linkbtn';
    b.textContent = action.label;
    b.onclick = () => { t.remove(); action.run(); };
    t.append(' ', b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 7000);
}
async function reload() {
  const [st, data] = await Promise.all([api('/api/state'), api('/api/jobs')]);
  Object.assign(S, { settings: st.settings, counts: st.counts, lastScrape: st.lastScrape, data });
}

async function boot() {
  await reload();
  if (!S.settings.onboarded) return gate();
  if (!S.lastScrape) return runScrape(true);
  render();
}

/* ---------- location gate (also used for editing the search) ---------- */
function gate(editing = false) {
  const s = S.settings;
  let coords = null;
  const sel = (id, opts, cur, unit) => `<select id="${id}">${opts.map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} ${unit}</option>`).join('')}</select>`;
  $app.innerHTML = `
  <main class="gate">
    <h1>${editing ? 'Adjust your search' : 'What are you looking for?'}</h1>
    <p class="lead">${editing ? 'Changes re-rank instantly.' : 'Step 1 of 2: your search. Step 2 asks for your resume and a few questions about you. Legwork reads postings straight from employers’ own career sites and ranks them with pay weighted most.'}</p>
    <form id="g">
      <div class="field"><label for="roles">Positions you’re searching for (comma separated)</label>
        <input type="text" id="roles" placeholder="e.g. software engineer, data analyst, registered nurse" value="${esc((s.targetRoles || []).join(', '))}">
        <small class="muted">A job shows up when its title contains every word of one of these.${editing ? ' Empty means software roles.' : ''}</small></div>
      <div class="field"><label for="loc">City</label>
        <div class="inline"><input type="text" id="loc" list="places" autocomplete="off" placeholder="City, ST" value="${esc(s.location?.label?.replace(/^Near /, '') || '')}">
        <button type="button" class="btn" id="geo">Use my location</button></div>
        <datalist id="places"></datalist>
        <details ${s.location?.custom ? 'open' : ''} style="margin-top:8px"><summary class="muted">My town isn’t listed</summary>
          <label for="own" style="display:block;margin-top:8px">Type it above as City, ST, then enter its coordinates</label>
          <input type="text" id="own" autocomplete="off" placeholder="latitude, longitude  e.g. 29.19, -82.14" value="${s.location?.custom ? `${s.location.lat}, ${s.location.lng}` : ''}">
          <small class="muted">In Google Maps, right-click your town and click the numbers to copy them.</small></details></div>
      <div class="field"><label for="rad">Career: count it as “nearby” within</label>${sel('rad', [25, 50, 60, 100, 150, 250], s.radiusMiles, 'miles')}</div>
      <div class="field"><label for="qrad">Right now (short-term work): how far will you commute?</label>${sel('qrad', [10, 15, 20, 30, 40, 60], s.quickRadius, 'miles')}</div>
      <label class="check"><input type="checkbox" id="remote" ${s.remoteOk ? 'checked' : ''}><span>Include remote roles<small>US-based remote only</small></span></label>
      <label class="check"><input type="checkbox" id="reloc" ${s.relocate ? 'checked' : ''}><span>I’ll relocate for the right pay (career only)<small>Shows jobs anywhere in the US, ranked below local ones of equal pay</small></span></label>
      <label class="check"><input type="checkbox" id="strict" ${s.strictVerify ? 'checked' : ''}><span>Only show roles checked and still open on the employer’s posting page<small>Recommended. Turn off to also see roles that haven’t been checked yet.</small></span></label>
      <label class="check"><input type="checkbox" id="needlink" ${s.requireCompanyLink ? 'checked' : ''}><span>Also require the company’s careers page to link to the job board<small>Stricter, but hides many real roles because their careers pages build the list with JavaScript.</small></span></label>
      <div class="field"><label for="work">Right now: type of work</label><select id="work">${[['warehouse', 'Warehouse only, hide customer-facing'], ['any', 'No preference']].map(([v, l]) => `<option value="${v}" ${(s.workPref || 'any') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="shift">Right now: preferred shift</label><select id="shift">${[['afternoon', 'Afternoon / evening'], ['morning', 'Morning'], ['any', 'No preference']].map(([v, l]) => `<option value="${v}" ${(s.shiftPref || 'any') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="age">Ignore postings older than</label>${[[30, '1 month'], [60, '2 months'], [90, '3 months'], [183, '6 months'], [365, '1 year'], [0, 'no limit']].reduce((h, [v, l]) => h + `<option value="${v}" ${(s.maxAgeDays ?? 183) === v ? 'selected' : ''}>${l}</option>`, '<select id="age">') + '</select>'}</div>
      <div class="field"><label for="cap">Career: most roles to apply to at one company</label><select id="cap">${[[1, '1'], [2, '2'], [3, '3'], [0, 'no limit']].map(([v, l]) => `<option value="${v}" ${(s.maxPerCompany ?? 3) === v ? 'selected' : ''}>${l}</option>`).join('')}</select><small class="muted">Only the best-matching roles at each employer are shown, counting ones you already saved or applied to.</small></div>
      <label class="check"><input type="checkbox" id="early" ${s.earlyCareerOnly !== false ? 'checked' : ''}><span>Entry-level and early-career roles only<small>Hides mid-level (2–4 years) roles. Senior roles are controlled below.</small></span></label>
      <label class="check"><input type="checkbox" id="adjpay" ${s.adjustPay !== false ? 'checked' : ''}><span>Compare pay after state income tax and cost of living<small>Ranks a $150k San Francisco offer against what it’s actually worth where you live.</small></span></label>
      <label class="check"><input type="checkbox" id="noclear" ${s.hideClearance ? 'checked' : ''}><span>Hide roles that need a security clearance or US citizenship</span></label>
      <div class="field"><label for="minpay">Career: ignore anything below (USD / year, optional)</label>
        <input type="number" id="minpay" step="5000" min="0" value="${s.minPay || ''}" placeholder="e.g. 90000"></div>
      <div class="field"><label for="skills">Skills to match (comma separated)</label>
        <input type="text" id="skills" placeholder="e.g. python, sql, react" value="${esc(s.skills.join(', '))}"></div>
      <label class="check"><input type="checkbox" id="senior" ${s.showSenior ? 'checked' : ''}><span>Also show senior / staff roles</span></label>
      <div class="inline" style="margin-top:22px"><button class="btn primary" type="submit">${editing ? 'Save' : 'Start search'}</button>
      ${editing ? '<button type="button" class="btn ghost" id="cancel">Cancel</button>' : ''}</div>
      <p class="err" id="err"></p>
    </form>
  </main>`;
  const loc = $app.querySelector('#loc');
  const err = $app.querySelector('#err');
  const prev = s.location?.label?.replace(/^Near /, '') || '';
  const own = $app.querySelector('#own');
  const prevOwn = own.value;
  loc.addEventListener('input', async () => {
    coords = null;
    if (own.value === prevOwn) own.value = ''; // old coordinates don't belong to a new city
    const list = await api('/api/places?q=' + enc(loc.value)).catch(() => []);
    $app.querySelector('#places').innerHTML = list.map((p) => `<option value="${esc(p)}">`).join('');
  });
  $app.querySelector('#geo').onclick = () => {
    if (!navigator.geolocation) { err.textContent = 'This browser can’t share location. Type a city instead.'; return; }
    err.textContent = 'Asking your browser…';
    navigator.geolocation.getCurrentPosition(
      (p) => { coords = { lat: p.coords.latitude, lng: p.coords.longitude }; loc.value = 'Current location'; err.textContent = ''; },
      () => { err.textContent = 'Location was blocked. Type a city instead.'; }
    );
  };
  if (editing) $app.querySelector('#cancel').onclick = render;
  $app.querySelector('#g').onsubmit = async (e) => {
    e.preventDefault();
    const q = (id) => $app.querySelector(id);
    const body = {
      radiusMiles: +q('#rad').value, quickRadius: +q('#qrad').value, remoteOk: q('#remote').checked, relocate: q('#reloc').checked,
      strictVerify: q('#strict').checked, requireCompanyLink: q('#needlink').checked, earlyCareerOnly: q('#early').checked, maxPerCompany: +q('#cap').value, maxAgeDays: +q('#age').value, shiftPref: q('#shift').value, workPref: q('#work').value, adjustPay: q('#adjpay').checked, hideClearance: q('#noclear').checked, minPay: +q('#minpay').value || 0, showSenior: q('#senior').checked, onboarded: true,
      skills: q('#skills').value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
      targetRoles: q('#roles').value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    };
    if (!editing && !body.targetRoles.length) { err.textContent = 'List at least one position you want, e.g. “data analyst”.'; return; }
    const rolesChanged = body.targetRoles.join() !== (s.targetRoles || []).join();
    const radiusChanged = body.quickRadius !== s.quickRadius;
    if (coords) body.coords = coords;
    else if (own.value.trim() && (own.value !== prevOwn || loc.value !== prev)) body.customPlace = { label: loc.value.trim(), coords: own.value.trim() };
    else if (loc.value.trim() && loc.value !== prev) body.locationLabel = loc.value.trim();
    else if (!s.location?.label) { err.textContent = 'Pick a city or use your location so we can rank by distance.'; return; }
    try { await api('/api/settings', { method: 'PUT', body }); } catch (x) { err.textContent = x.message; return; }
    await reload();
    // First run: go straight on to the questions about you.
    if (!editing && !Object.keys(S.settings.profile || {}).length) S.view = 'profile';
    // New roles or a new place mean the career sites have to be read again.
    if (!S.lastScrape) return runScrape(true);
    if (rolesChanged || radiusChanged || body.coords || body.customPlace || body.locationLabel) return runScrape(false);
    render();
  };
}

/* ---------- reading + verifying ---------- */
async function watch(blocking) {
  const poll = async () => {
    S.progress = await api('/api/scrape');
    if (S.progress.running) {
      if (blocking) progressScreen(); else updateRefresh();
      return setTimeout(poll, 700);
    }
    await reload();
    render();
  };
  poll();
}
async function runScrape(blocking) {
  await api('/api/scrape', { method: 'POST' });
  S.progress = { running: true, phase: 'reading', done: 0, total: 1, found: 0, errors: [] };
  if (blocking) progressScreen(); else render();
  watch(blocking);
}
async function checkMore(track) {
  await api('/api/verify', { method: 'POST', body: { track, n: 150 } });
  S.progress = { running: true, phase: 'verifying', done: 0, total: 1, errors: [] };
  render();
  watch(false);
}
const phaseText = (p) => (p.phase === 'verifying' ? `Verifying ${p.done}/${p.total}…` : `Reading ${p.done}/${p.total}…`);
function progressScreen() {
  const p = S.progress;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const verifying = p.phase === 'verifying';
  $app.innerHTML = `<main class="gate"><h1>${verifying ? 'Checking each role is really open…' : 'Reading career sites…'}</h1>
    <p class="lead">${verifying ? 'Opening the top postings to confirm they’re live, and that the company’s own site points to the board we read.' : 'Pulling open roles directly from each employer’s applicant system. This takes a few minutes.'}</p>
    <div class="bar"><div style="width:${pct}%"></div></div>
    <p class="num muted">${p.done} / ${p.total}${verifying ? '' : ` companies · ${p.found} roles found`}${p.current ? ` · ${esc(p.current)}` : ''}</p></main>`;
}
function updateRefresh() {
  const b = document.getElementById('refresh');
  if (b && S.progress) b.textContent = phaseText(S.progress);
}

/* ---------- shell ---------- */
function render() {
  const acted = S.data.tracked.length;
  const running = S.progress?.running;
  const tabs = [['career', 'Career'], ['quick', 'Right now'], ['tracker', 'Tracker'], ['profile', 'Profile'], ['sources', 'Sources']];
  const countFor = { career: S.data.career.total, quick: S.data.quick.total, tracker: acted };
  $app.innerHTML = `
  <header class="top"><div class="wrap">
    <span class="brand">Leg<i>work</i></span>
    <nav>${tabs.map(([v, l]) => `<button data-v="${v}" ${S.view === v ? 'aria-current="page"' : ''}>${l}${countFor[v] ? `<span class="count">${countFor[v]}</span>` : ''}</button>`).join('')}</nav>
    <button class="loc" id="loc">${esc(S.settings.location?.label || 'Set location')}</button>
    <button class="refresh" id="refresh" ${running ? 'disabled' : ''} title="Last read ${ago(S.lastScrape)}">${running ? phaseText(S.progress) : 'Refresh postings'}</button>
  </div></header>
  <div class="wrap ${S.view === 'tracker' ? 'wide' : ''}" id="view"></div><div id="overlay"></div><div id="bannerhost"></div>`;
  $app.querySelectorAll('nav button').forEach((b) => (b.onclick = () => { S.view = b.dataset.v; saveUi(); render(); }));
  $app.querySelector('#loc').onclick = () => gate(true);
  $app.querySelector('#refresh').onclick = () => runScrape(false);
  ({ career: () => viewFind('career'), quick: () => viewFind('quick'), tracker: viewTracker, profile: viewProfile, sources: viewSources })[S.view]();
  drawBanner();
  if (S.selected) openDrawer(S.selected);
}

/* ---------- Find (career + right now share one layout) ---------- */
function verifyBadge(v) {
  if (v.ok) return `<span class="vb ok" title="Posting loads and says open; ${v.ownDomain ? 'hosted on the company’s own domain' : 'the company’s own careers page links to this board'}. Checked ${ago(v.at)} · ${esc(v.host)}">✓ open on company site</span>`;
  if (v.status === 'closed') return '<span class="vb bad">closed</span>';
  if (v.status === 'live') return '<span class="vb warn" title="The posting is live, but the company’s careers page doesn’t visibly link to this board. Confirm it under Sources.">open · company link unconfirmed</span>';
  return '<span class="vb" title="Not checked yet">not yet verified</span>';
}
function payCell(j) {
  if (j.track === 'quick') {
    if (j.payEst) return `<div class="pay est"><b>~${hr(j.payValue)}/h</b><small>estimated</small></div>`;
    const range = j.payMax > j.payMin ? `${hr(j.payMin / 2080)}–${hr(j.payMax / 2080)}` : hr(j.payMin / 2080);
    return `<div class="pay"><b>${range}/h</b><small>posted</small></div>`;
  }
  const adj = adjText(j);
  if (j.payEst) return `<div class="pay est"><b>~${k(j.payValue)}</b><small>estimated</small>${adj}</div>`;
  return `<div class="pay"><b>${j.payMax > j.payMin ? `${k(j.payMin)}–${k(j.payMax)}` : k(j.payMin)}</b><small>posted</small>${adj}</div>`;
}
function adjText(j) {
  if (!j.payAdj || !j.payValue || Math.abs(j.payAdj - j.payValue) / j.payValue < 0.03) return '';
  const where = (j.payAdjHome || '').split(',')[0];
  return `<small class="adj ${j.payAdj < j.payValue ? 'down' : 'up'}" title="After state income tax and cost of living, compared with ${esc(j.payAdjHome)}">≈ ${k(j.payAdj)} in ${esc(where)}</small>`;
}
const FLAG = { clearance: ['needs clearance', 'warn'], equity: ['+ equity', 'good'], bonus: ['+ bonus', 'good'], start2027: ['2027 start', 'good'], hybrid: ['hybrid', ''], onsite: ['on-site', ''] };
function flagTags(j) {
  const out = (j.flags || []).filter((f) => FLAG[f]).map((f) => `<span class="tag ${FLAG[f][1]}">${FLAG[f][0]}</span>`);
  if (j.ageDays != null) out.push(`<span class="tag ${j.ageDays > 45 ? 'old' : ''}" title="${j.ageDays > 45 ? 'Old postings are often already filled' : 'New-grad roles fill fast'}">${j.ageDays === 0 ? 'posted today' : `${j.ageDays}d ago`}</span>`);
  if (j.gem) out.unshift('<span class="tag good" title="A smaller employer with few openings: fewer applicants see it">hidden gem</span>');
  if (j.alsoIn?.length) out.push(`<span class="tag" title="${esc(j.alsoIn.join(' · '))}">+${j.alsoIn.length} more location${j.alsoIn.length > 1 ? 's' : ''}</span>`);
  return out.join('');
}
function whereTag(j) {
  if (j.tag === 'Nearby') return `<span class="tag">${j.dist != null ? `${j.dist} mi` : 'nearby'}</span>`;
  if (j.tag === 'Remote') return '<span class="tag">remote</span>';
  if (j.tag === 'Relocate') return '<span class="tag">relocate</span>';
  return '';
}
function rowHtml(j, tracker) {
  const sub = `<b>${esc(j.company)}</b> · ${esc(j.location || 'Location not listed')}${whereTag(j)}${j.fitLabel ? `<span class="tag">${esc(j.fitLabel)}</span>` : ''}${j.workType === 'warehouse' ? '<span class="tag good">warehouse</span>' : ''}${j.shiftLabel ? `<span class="tag ${/afternoon|evening/.test(j.shiftLabel) ? 'good' : /overnight|morning/.test(j.shiftLabel) ? 'old' : ''}">${esc(j.shiftLabel)}</span>` : ''}${isNewToYou(j) ? '<span class="tag new">new</span>' : ''}${j.closed ? '<span class="tag warn">posting closed</span>' : ''}`;
  if (tracker) {
    return `<article class="row t"><div class="main" data-open="${esc(j.id)}"><h3>${esc(j.title)}</h3><p class="meta">${sub}<span class="tag">${TRACK_LABEL[j.track]}</span></p></div>
      <div class="muted num" style="font-size:13px">${j.appliedAt ? new Date(j.appliedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'}</div>
      <div class="act"><span class="status ${j.status}">${ST_LABEL[j.status]}</span></div></article>`;
  }
  return `<article class="row"><div class="score ${j.score >= 70 ? 'hi' : ''}"><b>${j.score}</b><span>match</span></div>
    <div class="main" data-open="${esc(j.id)}"><h3>${esc(j.title)}</h3><p class="meta">${sub}</p><p class="meta tags">${verifyBadge(j.verify)}${flagTags(j)}</p></div>${payCell(j)}
    <div class="act"><button class="btn primary sm" data-apply="${esc(j.id)}">Apply ↗</button><button class="btn ghost sm" data-set="saved" data-id="${esc(j.id)}">Save</button><button class="btn ghost sm" data-set="passed" data-id="${esc(j.id)}" title="Hide this one">Pass</button></div></article>`;
}
function bindRows(root) {
  root.querySelectorAll('[data-open]').forEach((e) => (e.onclick = () => { S.selected = e.dataset.open; openDrawer(S.selected); }));
  root.querySelectorAll('[data-apply]').forEach((e) => (e.onclick = () => applyTo(findJob(e.dataset.apply))));
  root.querySelectorAll('[data-set]').forEach((e) => (e.onclick = () => setStatus(e.dataset.id, e.dataset.set)));
}
const findJob = (id) => [...S.data.career.list, ...S.data.quick.list, ...S.data.tracked].find((j) => j.id === id);

function viewFind(track) {
  const f = S.f;
  const T = S.data[track];
  const el = $app.querySelector('#view');
  const wanted = (S.settings.targetRoles || []).join(', ') || 'software';
  const intro = track === 'quick'
    ? `<p class="intro"><b>Right now.</b> Short-term work for roughly the next two months: seasonal, part-time or temp, within ${S.settings.quickRadius} miles of ${esc(S.settings.location?.label || 'you')}. Ranked by commute, then your shift, then the type of work${S.settings.workPref === 'warehouse' ? ' (warehouse first, customer-facing roles are hidden)' : ''}, then pay. Your career search stays separate.</p>`
    : `<p class="intro"><b>Career.</b> Searching for: ${esc(wanted)}. Ranked with pay at half the score${S.settings.adjustPay !== false ? ' (compared by what the pay is worth where you live, after state tax and cost of living)' : ''}. ${S.settings.showSenior ? 'Internships are hidden.' : 'Senior roles and internships are hidden.'}</p>`;
  el.innerHTML = `${intro}
    <div class="filters">
      <input type="search" id="q" placeholder="Filter by title, company or city" value="${esc(f.q)}">
      <label class="t"><input type="checkbox" id="rem" ${f.remote ? 'checked' : ''}>Remote only</label>
      ${track === 'career' ? `<label class="t"><input type="checkbox" id="gems" ${f.gems ? 'checked' : ''}>Hidden gems</label>` : ''}
      <select id="sort">${[['newest', 'Newest, then best match'], ['score', 'Best match'], ['pay', 'Highest pay'], ['new', 'Newest'], ['near', 'Nearest']].map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    <div class="tally" id="tally"></div><div id="hidden"></div><div id="list"></div>`;
  const draw = () => {
    let L = T.list;
    if (f.remote) L = L.filter((j) => j.tag === 'Remote');
    if (f.gems && track === 'career') L = L.filter((j) => j.gem);
    if (f.q) { const q = f.q.toLowerCase(); L = L.filter((j) => `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q)); }
    const by = { newest: (a, b) => (a.ageDays ?? 1e9) - (b.ageDays ?? 1e9) || b.score - a.score, score: (a, b) => b.score - a.score, pay: (a, b) => (b.payAdj ?? b.payValue) - (a.payAdj ?? a.payValue), new: (a, b) => b.firstSeen - a.firstSeen, near: (a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9) }[f.sort];
    L = [...L].sort(by);
    el.querySelector('#tally').textContent = `${L.length} role${L.length === 1 ? '' : 's'}${S.settings.strictVerify ? ' · each checked open on the employer’s posting page' : ''} · last read ${ago(S.lastScrape)}`;
    const hiddenBits = [];
    if (S.settings.strictVerify && T.hiddenUnchecked) hiddenBits.push(`${T.hiddenUnchecked} more match but haven’t been verified yet <button class="linkbtn" data-more>Verify the next 150</button>`);
    if (S.settings.strictVerify && S.settings.requireCompanyLink && T.hiddenUnlinked) hiddenBits.push(`${T.hiddenUnlinked} are open, but their company’s careers page doesn’t visibly link to the board we read. <button class="linkbtn" data-sources>Review under Sources</button>`);
    if (track === 'career' && T.hiddenByCap) hiddenBits.push(`${T.hiddenByCap} more roles are hidden by your limit of ${S.settings.maxPerCompany} per company (best match kept).`);
    el.querySelector('#hidden').innerHTML = hiddenBits.length ? `<div class="note">${hiddenBits.join('<br>')}</div>` : '';
    el.querySelector('[data-more]')?.addEventListener('click', () => checkMore(track));
    el.querySelector('[data-sources]')?.addEventListener('click', () => { S.view = 'sources'; render(); });
    el.querySelector('#list').innerHTML = L.length
      ? L.map((j) => rowHtml(j)).join('')
      : `<div class="empty">${T.total || T.hiddenUnchecked || T.hiddenUnlinked ? 'Nothing matches those filters.' : track === 'quick' ? 'No short-term roles near you yet. Hit “Refresh postings”, widen your commute radius, or add employers under Sources.' : 'No postings yet. Hit “Refresh postings”, or add companies under Sources.'}</div>`;
    bindRows(el);
  };
  el.querySelector('#q').oninput = (e) => { f.q = e.target.value; draw(); };
  el.querySelector('#rem').onchange = (e) => { f.remote = e.target.checked; saveUi(); draw(); };
  el.querySelector('#gems')?.addEventListener('change', (e) => { f.gems = e.target.checked; saveUi(); draw(); });
  el.querySelector('#sort').onchange = (e) => { f.sort = e.target.value; saveUi(); draw(); };
  draw();
}

/* ---------- Tracker (spreadsheet) ---------- */
const ORDER = ['applied', 'interviewing', 'offer', 'saved', 'rejected', 'declined', 'passed'];
const payText = (j) => {
  if (!j.payMin && !j.payValue) return '';
  if (j.track === 'quick') return j.payMin ? `${hr(j.payMin / 2080)}–${hr(j.payMax / 2080)}/h` : `~${hr(j.payValue)}/h`;
  return j.payMin ? `${k(j.payMin)}–${k(j.payMax)}` : `~${k(j.payValue)}`;
};
const COLS = [
  { key: 'company', label: 'Company', sort: (j) => j.company.toLowerCase() },
  { key: 'title', label: 'Role', sort: (j) => j.title.toLowerCase() },
  { key: 'track', label: 'Track', sort: (j) => j.track },
  { key: 'status', label: 'Status', sort: (j) => ORDER.indexOf(j.status) },
  { key: 'appliedAt', label: 'Applied', sort: (j) => j.appliedAt || 0 },
  { key: 'followUp', label: 'Follow up', sort: (j) => j.followUp || '9999' },
  { key: 'pay', label: 'Pay', sort: (j) => j.payAdj ?? j.payValue ?? 0 },
  { key: 'location', label: 'Location', sort: (j) => (j.location || '').toLowerCase() },
  { key: 'contact', label: 'Contact', sort: (j) => j.contact.toLowerCase() },
  { key: 'nextStep', label: 'Next step', sort: (j) => j.nextStep.toLowerCase() },
  { key: 'notes', label: 'Notes', sort: (j) => j.notes.toLowerCase() },
  { key: 'link', label: 'Posting', sort: (j) => (j.closed ? 1 : 0) },
];
const isDue = (j) => j.followUp && j.followUp <= today() && (j.status === 'applied' || j.status === 'interviewing');

function viewTracker() {
  const el = $app.querySelector('#view');
  const sh = S.sheet;
  const tracked = S.data.tracked;
  const counts = Object.fromEntries(ORDER.map((st) => [st, tracked.filter((j) => j.status === st).length]));
  const weekAgo = Date.now() - 7 * 86400000;
  const appliedEver = tracked.filter((j) => j.appliedAt).length;
  const heardBack = tracked.filter((j) => j.status === 'interviewing' || j.status === 'offer').length;
  const due = tracked.filter(isDue).length;

  let rows = tracked.filter((j) => (sh.filter ? j.status === sh.filter : j.status !== 'passed'));
  if (sh.q) { const q = sh.q.toLowerCase(); rows = rows.filter((j) => `${j.company} ${j.title} ${j.location} ${j.contact} ${j.notes} ${j.nextStep}`.toLowerCase().includes(q)); }
  const col = COLS.find((c) => c.key === sh.sort) || COLS[4];
  rows = [...rows].sort((a, b) => { const x = col.sort(a), y = col.sort(b); return (x > y ? 1 : x < y ? -1 : 0) * sh.dir; });

  const statusSel = (j) => `<select data-f="status" class="st-${j.status}" aria-label="Status">${ST.map((st) => `<option value="${st}" ${j.status === st ? 'selected' : ''}>${ST_LABEL[st]}</option>`).join('')}</select>`;
  const cell = (j, key) => {
    switch (key) {
      case 'company': return `<button class="cellbtn" data-open="${esc(j.id)}" title="${j.manual ? 'Added by you' : ''}">${esc(j.company)}${j.manual ? ' <span class="tag mini">yours</span>' : ''}</button>`;
      case 'title': return `<button class="cellbtn" data-open="${esc(j.id)}">${esc(j.title)}</button>`;
      case 'track': return `<span class="muted">${TRACK_LABEL[j.track]}</span>`;
      case 'status': return statusSel(j);
      case 'appliedAt': return `<input type="date" data-f="appliedAt" value="${j.appliedAt ? isoDay(j.appliedAt) : ''}" aria-label="Applied on">`;
      case 'followUp': return `<input type="date" data-f="followUp" value="${esc(j.followUp)}" aria-label="Follow up on" class="${isDue(j) ? 'due' : ''}">`;
      case 'pay': return `<span class="num">${esc(payText(j))}</span>`;
      case 'location': return `<span title="${esc(j.location)}">${esc(j.location || '—')}</span>`;
      case 'link': return j.url ? `<a href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener">Open ↗</a>${j.closed ? ' <span class="tag warn">closed</span>' : ''}` : '<span class="muted">—</span>';
      default: return `<input type="text" data-f="${key}" value="${esc(j[key])}" aria-label="${esc(COLS.find((c) => c.key === key).label)}" placeholder="—">`;
    }
  };

  el.innerHTML = `
    <div class="summary">${ORDER.map((st) => `<button data-filter="${st}" aria-pressed="${sh.filter === st}"><b>${counts[st]}</b><span>${ST_LABEL[st]}</span></button>`).join('')}</div>
    <div class="sheet-stats">
      <span><b class="num">${tracked.filter((j) => j.appliedAt > weekAgo).length}</b> applied in the last 7 days</span>
      <span><b class="num">${appliedEver ? Math.round((heardBack / appliedEver) * 100) : 0}%</b> reached interviews (${heardBack} of ${appliedEver})</span>
      <span class="${due ? 'due-text' : ''}"><b class="num">${due}</b> follow-up${due === 1 ? '' : 's'} due</span>
    </div>
    <div class="sheet-bar">
      <input type="search" id="sq" placeholder="Search company, role, contact, notes" value="${esc(sh.q)}">
      ${sh.filter ? `<button class="btn ghost sm" id="clearf">Showing ${ST_LABEL[sh.filter]} · show all</button>` : ''}
      <span class="spacer"></span>
      <button class="btn sm" id="addbtn">+ Add application</button>
      <a class="btn sm" href="/api/export.csv" download>Export to Excel (CSV)</a>
    </div>
    <form id="addrow" class="addrow" ${sh.adding ? '' : 'hidden'}>
      <input id="a-co" placeholder="Company" required><input id="a-ti" placeholder="Role" required>
      <input id="a-lo" placeholder="Location (e.g. Miami, FL)"><input id="a-min" type="number" placeholder="Pay from ($/yr)" min="0" step="1000">
      <input id="a-max" type="number" placeholder="Pay to" min="0" step="1000"><input id="a-url" placeholder="Link (optional)">
      <select id="a-st" aria-label="Status">${['applied', 'saved', 'interviewing', 'offer'].map((st) => `<option value="${st}">${ST_LABEL[st]}</option>`).join('')}</select>
      <select id="a-tr" aria-label="Track"><option value="career">Career</option><option value="quick">Right now</option></select>
      <button class="btn primary sm">Add</button><button type="button" class="btn ghost sm" id="a-cancel">Cancel</button>
      <p class="muted" style="grid-column:1/-1;margin:0;font-size:13px">For roles you found yourself: a career fair, a referral, an email from a recruiter.</p>
    </form>
    ${tracked.length ? `<div class="sheet-wrap"><table class="sheet">
      <thead><tr>${COLS.map((c) => `<th class="c-${c.key}" aria-sort="${sh.sort === c.key ? (sh.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button data-sort="${c.key}">${c.label}${sh.sort === c.key ? (sh.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${rows.map((j) => `<tr data-id="${esc(j.id)}" class="${isDue(j) ? 'is-due' : ''}">${COLS.map((c) => `<td class="c-${c.key}">${cell(j, c.key)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${rows.length ? '' : '<div class="empty">No rows match.</div>'}` : '<div class="empty">Nothing tracked yet. Save a role or hit Apply and it lands here, or add one you found yourself.</div>'}`;

  el.querySelectorAll('[data-filter]').forEach((b) => (b.onclick = () => { sh.filter = sh.filter === b.dataset.filter ? null : b.dataset.filter; saveUi(); viewTracker(); }));
  el.querySelector('#clearf')?.addEventListener('click', () => { sh.filter = null; saveUi(); viewTracker(); });
  el.querySelectorAll('[data-sort]').forEach((b) => (b.onclick = () => { if (sh.sort === b.dataset.sort) sh.dir *= -1; else { sh.sort = b.dataset.sort; sh.dir = 1; } saveUi(); viewTracker(); }));
  const sq = el.querySelector('#sq');
  sq.oninput = () => { sh.q = sq.value; viewTracker(); const n = $app.querySelector('#sq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  el.querySelector('#addbtn').onclick = () => { sh.adding = true; viewTracker(); $app.querySelector('#a-co').focus(); };
  el.querySelector('#a-cancel').onclick = () => { sh.adding = false; viewTracker(); };
  el.querySelector('#addrow').onsubmit = async (e) => {
    e.preventDefault();
    const v = (id) => el.querySelector(id).value.trim();
    try {
      await api('/api/applications', { method: 'POST', body: { company: v('#a-co'), title: v('#a-ti'), location: v('#a-lo'), payMin: +v('#a-min') || null, payMax: +v('#a-max') || null, url: v('#a-url'), status: v('#a-st'), track: v('#a-tr') } });
      sh.adding = false;
      await reload();
      render();
      toast('Added to your tracker.');
    } catch (x) { toast(x.message); }
  };
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openDrawer(b.dataset.open)));
  // Cell edits save as soon as you leave the cell (or press Enter).
  el.querySelector('tbody')?.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-f]');
    if (!input) return;
    const id = input.closest('tr').dataset.id;
    const f = input.dataset.f;
    if (f === 'status') return setStatus(id, input.value);
    const job = S.data.tracked.find((j) => j.id === id);
    try {
      await api(`/api/jobs/${enc(id)}/app`, { method: 'PUT', body: { [f]: input.value } });
      if (f === 'appliedAt') job.appliedAt = input.value ? Date.parse(input.value + 'T12:00:00') : null;
      else job[f] = input.value;
      input.classList.add('saved');
      setTimeout(() => input.classList.remove('saved'), 900);
      if (f === 'followUp') { input.classList.toggle('due', !!isDue(job)); input.closest('tr').classList.toggle('is-due', !!isDue(job)); }
    } catch (x) { toast(`Couldn’t save: ${x.message}`); }
  });
  el.querySelector('tbody')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input[type=text]')) e.target.blur(); });
}

/* ---------- Profile (what Claude uses to fill applications for you) ---------- */
const PROFILE_FIELDS = [
  ['Contact', [['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['address1', 'Street address'], ['city', 'City'], ['state', 'State'], ['zip', 'ZIP']]],
  ['Links', [['linkedin', 'LinkedIn URL'], ['github', 'GitHub URL (if you have one)'], ['portfolio', 'Portfolio / website']]],
  ['Education', [['school', 'School'], ['degree', 'Degree (e.g. B.S.)'], ['major', 'Major'], ['gradDate', 'Graduation (e.g. December 2026)'], ['gpa', 'GPA (optional)']]],
  ['Work eligibility and preferences', [['workAuth', 'Authorized to work in the US? (Yes/No)'], ['sponsorship', 'Need visa sponsorship now or later? (Yes/No)'], ['relocate', 'Willing to relocate? (Yes/No)'], ['startDate', 'Earliest start date'], ['salary', 'Salary expectation']]],
  ['Common application questions', [['citizenship', 'Citizenship'], ['usPerson', 'U.S. person for export rules? (Yes/No, with detail)'], ['priorEmployment', 'Ever worked at companies you are applying to?'], ['relationships', 'Know anyone who works at them?'], ['govEmployment', 'Worked for a government or government contractor?'], ['howHeard', 'Answer for “How did you hear about us?”'], ['consents', 'May Claude tick required terms, privacy and arbitration boxes? (say which)']]],
  ['Voluntary self-identification (used to answer EEO questions)', [['gender', 'Gender identity'], ['pronouns', 'Pronouns'], ['race', 'Race / ethnicity'], ['hispanic', 'Hispanic or Latino? (Yes/No)'], ['disability', 'Disability (e.g. No)'], ['veteran', 'Veteran status (e.g. No)']]],
];
function viewProfile() {
  const el = $app.querySelector('#view');
  const p = { ...(S.settings.profile || {}) };
  const welcome = Object.keys(p).some((key) => key !== 'resumeFile') ? '' : '<div class="note"><b>Step 2 of 2: about you.</b> Add your resume, answer what you can, then press “Save profile”. Your matches are under the Career tab.</div>';
  el.innerHTML = `${welcome}<p class="intro"><b>Profile.</b> The answers Claude uses when you ask it to fill out an application in the browser. They stay on this computer. Claude fills the form and stops before the final Submit so you can review it. Leave out your SSN, date of birth and passwords: type those yourself on the employer’s site.</p>
    <div class="addbox" style="margin-bottom:16px"><h3 style="margin-bottom:6px">Your resume</h3>
      <p class="muted" id="rname" style="margin:0 0 10px;font-size:14px">${p.resumeFile ? `Saved: ${esc(p.resumeFile.split(/[\\/]/).pop())}. Choose a file to replace it.` : 'Not added yet. Upload a PDF or Word file; it is saved on this computer only.'}</p>
      <input type="file" id="resume" accept=".pdf,.doc,.docx" aria-label="Upload your resume"><p class="err" id="rerr"></p></div>
    <form id="pf" class="addbox">${PROFILE_FIELDS.map(([h, fs]) => `<h3 style="margin:16px 0 8px">${h}</h3><div class="dgrid">${fs.map(([k, l]) => `<label>${l}<input type="text" data-p="${k}" value="${esc(p[k] || '')}"></label>`).join('')}</div>`).join('')}
      <h3 style="margin:16px 0 8px">Short answers</h3>
      <label>Summary about you (2–3 sentences, used for “tell us about yourself”)<textarea data-p="summary">${esc(p.summary || '')}</textarea></label>
      <label>Why do you want to work here? (a reusable base answer)<textarea data-p="whyUs">${esc(p.whyUs || '')}</textarea></label>
      <label>A project or accomplishment you’re proud of, and what you learned<textarea data-p="project">${esc(p.project || '')}</textarea></label>
      <label>The kind of work you want next, and why<textarea data-p="lookingFor">${esc(p.lookingFor || '')}</textarea></label>
      <label>Anything else Claude should always answer a particular way<textarea data-p="other" placeholder="e.g. How did you hear about us: Company website">${esc(p.other || '')}</textarea></label>
      <div class="inline" style="margin-top:16px"><button class="btn primary" type="submit">Save profile</button><span class="muted" id="pmsg"></span></div></form>`;
  el.querySelector('#resume').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const err = el.querySelector('#rerr');
    err.textContent = '';
    const r = await fetch('/api/resume', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-filename': enc(file.name) }, body: file });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) { err.textContent = body.error || 'Upload failed.'; return; }
    p.resumeFile = body.resumeFile; // so “Save profile” keeps it, without losing what you've typed
    S.settings.profile = p;
    el.querySelector('#rname').textContent = `Saved: ${body.resumeFile.split(/[\\/]/).pop()}.`;
  };
  el.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const prof = { ...p }; // keep answers that have no box on this page
    el.querySelectorAll('[data-p]').forEach((i) => { const v = i.value.trim(); if (v) prof[i.dataset.p] = v; else delete prof[i.dataset.p]; });
    await api('/api/settings', { method: 'PUT', body: { profile: prof } });
    await reload();
    el.querySelector('#pmsg').textContent = 'Saved.';
  };
}

/* ---------- Sources ---------- */
const SITE_LABEL = { linked: 'linked', unlinked: 'not found on page', unreachable: 'page unreachable', unknown: 'no site on file' };
async function viewSources() {
  const el = $app.querySelector('#view');
  S.companies = await api('/api/companies');
  const rows = S.companies.map((c) => {
    const confirmed = !!c.site_confirmed;
    const siteCell = confirmed ? 'confirmed by you' : esc(SITE_LABEL[c.site_check] || 'not checked');
    const good = confirmed || c.site_check === 'linked';
    return `<tr><td>${c.site_url ? `<a href="${esc(safeUrl(c.site_url))}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}</td>
    <td class="muted">${esc(c.ats)} · ${esc({ career: 'career', quick: 'right now', both: 'both' }[c.track] || c.track)}</td><td class="num">${c.job_count}</td>
    <td class="${c.last_status && c.last_status !== 'ok' ? 'bad' : 'muted'}">${esc(c.last_status ? (c.last_status === 'ok' ? `ok · ${ago(c.last_scraped)}` : c.last_status) : 'not read yet')}</td>
    <td class="${good ? '' : 'muted'}">${good ? '✓ ' : ''}${siteCell}${!good ? ` <button class="linkbtn" data-confirm="${c.id}" title="I opened their careers page and it uses this board">Confirm</button>` : ''}</td>
    <td><input type="number" min="1" max="5" value="${c.tier}" data-tier="${c.id}" style="width:48px" title="Pay tier used only when a posting lists no salary (1 low, 5 top-paying)"></td>
    <td><input type="checkbox" data-en="${c.id}" ${c.enabled ? 'checked' : ''} aria-label="Enabled"></td></tr>`;
  }).join('');
  el.innerHTML = `
    <div class="addbox"><h3 style="margin-bottom:6px">Add a company</h3>
      <p class="muted" style="margin:0 0 12px;font-size:14px">Paste a company’s careers page or any of its job links. Legwork finds the applicant system behind it (Greenhouse, Lever, Ashby, SmartRecruiters or Workday) and reads it directly. Job boards like Indeed or LinkedIn are rejected on purpose.</p>
      <form class="inline" id="add"><input type="text" id="u" placeholder="https://acme.com/careers  or  https://acme.wd5.myworkdayjobs.com/Careers">
        <select id="tr" aria-label="Track"><option value="career">Career</option><option value="quick">Right now</option><option value="both">Both</option></select><button class="btn primary">Add</button></form>
      <p class="err" id="addmsg" style="color:var(--ink)"></p></div>
    <table><thead><tr><th>Company</th><th>System</th><th>Roles</th><th>Last read</th><th title="Does the company’s own careers page link to the board we read?">Company site link</th><th title="Used for estimating pay when a posting has none">Pay tier</th><th>On</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted" style="font-size:13px;margin-top:14px"><b>Company site link</b> is how Legwork proves a feed really is the employer’s: their own careers page must point at it. Many careers pages build their job list with JavaScript, so a real link can read “not found”. If you can see the company’s page uses that board, press Confirm. Red “board not found” means the board name in <span class="num">data/companies.json</span> needs correcting, or the company moved systems.</p>`;
  el.querySelector('#add').onsubmit = async (e) => {
    e.preventDefault();
    const msg = el.querySelector('#addmsg');
    msg.style.color = 'var(--ink)';
    msg.textContent = 'Looking…';
    try {
      const r = await api('/api/companies', { method: 'POST', body: { url: el.querySelector('#u').value, track: el.querySelector('#tr').value } });
      msg.textContent = `Added ${r.company} (${r.ats}) · ${r.jobs} roles found.`;
      await reload();
      setTimeout(viewSources, 1200);
    } catch (x) { msg.style.color = 'var(--warn)'; msg.textContent = x.message; }
  };
  el.querySelectorAll('[data-en]').forEach((c) => (c.onchange = () => api(`/api/companies/${c.dataset.en}`, { method: 'PUT', body: { enabled: c.checked } })));
  el.querySelectorAll('[data-tier]').forEach((c) => (c.onchange = () => api(`/api/companies/${c.dataset.tier}`, { method: 'PUT', body: { tier: +c.value } }).then(reload)));
  el.querySelectorAll('[data-confirm]').forEach((b) => (b.onclick = async () => { await api(`/api/companies/${b.dataset.confirm}`, { method: 'PUT', body: { confirmed: true } }); await reload(); viewSources(); }));
}

/* ---------- status + apply flow ---------- */
async function setStatus(id, status) {
  const before = findJob(id)?.status ?? null;
  await api(`/api/jobs/${enc(id)}/status`, { method: 'PUT', body: { status } });
  if (S.pending?.id === id) clearPending();
  await reload();
  render();
  if (status === 'passed' && before !== 'passed') {
    toast('Hidden from your list.', { label: 'Undo', run: () => setStatus(id, before) });
  }
}
function rememberPending(j) {
  S.pending = { id: j.id, title: j.title, company: j.company };
  try { localStorage.setItem('legwork.pending', JSON.stringify(S.pending)); } catch { /* ignore */ }
}
// Re-check the posting right before you go. The tab is opened synchronously (popup blockers), then pointed
// at the official page only if it is still live.
async function applyTo(j) {
  if (!j) return;
  const w = window.open('about:blank', '_blank');
  if (w) w.opener = null;
  let v = null;
  try { v = await api(`/api/jobs/${enc(j.id)}/verify`, { method: 'POST' }); } catch { /* offline check failed: let them proceed */ }
  if (v?.verify.status === 'closed') {
    w?.close();
    toast(`${j.company} no longer lists “${j.title}” as open on their site. Removed from your list.`);
    await reload();
    render();
    return;
  }
  if (w) w.location.href = safeUrl(j.url); else window.open(safeUrl(j.url), '_blank', 'noopener');
  rememberPending(j);
  drawBanner();
}
function clearPending() {
  S.pending = null;
  try { localStorage.removeItem('legwork.pending'); } catch { /* ignore */ }
}
function drawBanner() {
  const host = document.getElementById('bannerhost');
  if (!host) return;
  const p = S.pending;
  host.innerHTML = p
    ? `<div class="banner" role="status"><p>You opened <b>${esc(p.title)}</b> at ${esc(p.company)}. Did you submit the application?</p>
       <button class="btn primary sm" data-b="applied">Yes, mark applied</button><button class="btn sm" data-b="saved">Not yet, save it</button><button class="btn sm" data-b="passed">Not for me</button><button class="btn sm" data-b="x" aria-label="Dismiss">✕</button></div>`
    : '';
  host.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => (b.dataset.b === 'x' ? (clearPending(), drawBanner()) : setStatus(p.id, b.dataset.b))));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) drawBanner(); });

/* ---------- drawer ---------- */
async function openDrawer(id) {
  S.selected = id;
  const ov = document.getElementById('overlay');
  const known = findJob(id);
  const j = await api(`/api/jobs/${enc(id)}${known?.track === 'quick' ? '?track=quick' : ''}`);
  const close = () => { S.selected = null; ov.innerHTML = ''; };
  const bar = (label, v, cls = '') => `<div><span class="muted">${label}</span><span class="b ${cls}"><i style="width:${v}%"></i></span><span class="num">${v}</span></div>`;
  const quick = j.track === 'quick';
  const parts = quick
    ? bar('Commute · 38%', j.parts.loc) + bar('Shift · 25%', j.parts.shift) + bar('Type of work · 20%', j.parts.work) + bar('Pay · 15%', j.parts.pay, 'p') + bar('Short-term · 2%', j.parts.fit)
    : bar('Pay · 50%', j.parts.pay, 'p') + bar('Experience fit · 25%', j.parts.level) + bar('Skills · 13%', j.parts.skills) + bar('Where · 12%', j.parts.loc);
  const payText = quick
    ? (j.payEst ? `~${hr(j.payValue)}/h <span class="muted">(estimated)</span>` : `${hr(j.payMin / 2080)}${j.payMax > j.payMin ? '–' + hr(j.payMax / 2080) : ''}/h <span class="muted">posted</span>`)
    : (j.payEst ? `~${k(j.payValue)} <span class="muted">(estimated, none posted)</span>` : `${k(j.payMin)}${j.payMax > j.payMin ? '–' + k(j.payMax) : ''} <span class="muted">posted</span>`);
  ov.innerHTML = `<div class="scrim"></div><aside class="drawer" role="dialog" aria-label="${esc(j.title)}">
    <button class="x" aria-label="Close">×</button>
    <span class="muted">${esc(j.company)} · ${TRACK_LABEL[j.track]}</span><h2>${esc(j.title)}</h2>
    <p class="meta">${esc(j.location || 'Location not listed')}${j.department ? ' · ' + esc(j.department) : ''}</p>
    <div class="vbox" id="vbox">${verifyBadge(j.verify)} <span class="muted" id="vnote">Checking the company’s site…</span></div>
    <button class="btn primary cta" id="apply">Apply on ${esc(j.company)}’s site ↗</button>
    <dl class="facts"><div><dt>Pay</dt><dd class="num">${payText}</dd></div>
      <div><dt>${quick ? 'Type' : 'Level'}</dt><dd>${esc(quick ? j.fitLabel : { entry: 'Entry / new grad', entryish: 'Early career', mid: 'Mid-level', senior: 'Senior+', unknown: 'Not stated', intern: 'Internship' }[j.level] || j.level)}</dd></div>
      <div><dt>First seen</dt><dd>${new Date(j.firstSeen).toLocaleDateString()}</dd></div>
      <div><dt>Posting hosted at</dt><dd class="num" style="font-size:13px">${esc(j.verify.host || '—')}</dd></div></dl>
    ${adjText(j) || flagTags(j) ? `<p class="meta tags">${adjText(j).replace('<small', '<span').replace('</small>', '</span>')}${flagTags(j)}</p>` : ''}
    <h4>Why it scored ${j.score}</h4><div class="break">${parts}</div>
    <h4>Track it</h4>
    <div class="stbtns">${ST.map((s) => `<button class="btn sm" data-s="${s}" aria-pressed="${j.status === s}">${ST_LABEL[s]}</button>`).join('')}${j.status ? '<button class="btn sm ghost" data-s="">Clear</button>' : ''}</div>
    ${j.history.length ? `<p class="muted num" style="font-size:12px;margin:8px 0 0">${j.history.map((h) => `${esc(h.status)} ${new Date(h.at).toLocaleDateString()}`).join(' → ')}</p>` : ''}
    <div class="dgrid">
      <label>Follow up on<input type="date" id="d-follow" value="${esc(j.followUp)}"></label>
      <label>Contact<input type="text" id="d-contact" value="${esc(j.contact)}" placeholder="Recruiter, referral"></label>
      <label class="wide">Next step<input type="text" id="d-next" value="${esc(j.nextStep)}" placeholder="e.g. Phone screen Tue 2pm"></label>
    </div>
    <h4>Notes</h4><textarea id="notes" placeholder="Interview questions, salary talk, anything to remember…">${esc(j.notes)}</textarea>
    <h4>Posting</h4><div class="desc">${esc(j.description || 'No description was provided in the listing feed. Open the official posting for details.')}</div></aside>`;
  ov.querySelector('.scrim').onclick = close;
  ov.querySelector('.x').onclick = close;
  ov.querySelector('#apply').onclick = () => applyTo(j);
  ov.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => setStatus(id, b.dataset.s || null)));
  for (const [sel, field] of [['#d-follow', 'followUp'], ['#d-contact', 'contact'], ['#d-next', 'nextStep']]) {
    ov.querySelector(sel).onchange = async (e) => {
      await api(`/api/jobs/${enc(id)}/app`, { method: 'PUT', body: { [field]: e.target.value } });
      await reload();
    };
  }
  ov.querySelector('#notes').onblur = async (e) => {
    if (e.target.value === j.notes) return;
    await api(`/api/jobs/${enc(id)}/notes`, { method: 'PUT', body: { notes: e.target.value } });
    await reload();
  };
  document.addEventListener('keydown', function onKey(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } });
  // Live re-check every time you look at a role (not for ones you added yourself).
  if (j.manual) { const n = ov.querySelector('#vnote'); if (n) n.textContent = 'Added by you, so there’s no feed to check.'; return; }
  api(`/api/jobs/${enc(id)}/verify`, { method: 'POST' }).then((v) => {
    const box = ov.querySelector('#vbox');
    if (!box) return;
    box.innerHTML = `${verifyBadge(v.verify)} <span class="muted">${esc(v.verify.note || '')}</span>`;
  }).catch(() => { const n = ov.querySelector('#vnote'); if (n) n.textContent = 'Couldn’t reach the company site to re-check.'; });
}

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest('input, textarea, select')) {
    const box = document.querySelector('#q, #sq');
    if (box) { e.preventDefault(); box.focus(); }
  }
});

boot().catch((e) => { $app.innerHTML = `<main class="gate"><h1>Something broke</h1><p class="lead">${esc(e.message)}</p></main>`; });
