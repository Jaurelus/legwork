// Shared helpers: polite HTTP, HTML cleanup, salary parsing.

export const UA = 'Legwork/0.1 (personal job tracker; reads public employer career-site APIs)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function http(url, { method = 'GET', body, timeout = 20000, json = true, retries = 2 } = {}) {
  let err;
  for (let i = 0; i <= retries; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, {
        method,
        signal: ctl.signal,
        headers: {
          'user-agent': UA,
          accept: json ? 'application/json' : 'text/html,*/*',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429 || res.status >= 500) {
        throw Object.assign(new Error('HTTP ' + res.status), { status: res.status, retry: true });
      }
      if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
      return json ? await res.json() : await res.text();
    } catch (e) {
      err = e;
      // 4xx (esp. 404 = wrong slug) is final; network errors / timeouts / 5xx / 429 get retried.
      const retryable = e.retry || e.name === 'AbortError' || !e.status;
      if (!retryable || i === retries) break;
      await sleep(600 * 2 ** i);
    } finally {
      clearTimeout(timer);
    }
  }
  throw err;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•' };
export function decodeEntities(s = '') {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
}

export function htmlToText(html = '') {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<\s*br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---- salary parsing -------------------------------------------------------
const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d{2,3}(?:\\.\\d+)?\\s?[kK]|\\d{4,6}|\\d{2,3}(?:\\.\\d{1,2})?)';
const RANGE = new RegExp(`\\$\\s?${NUM}\\s*(?:-|–|—|to|and)\\s*\\$?\\s?${NUM}`, 'g');
const toNum = (s) => {
  s = s.replace(/,/g, '').trim();
  return /k$/i.test(s) ? parseFloat(s) * 1000 : parseFloat(s);
};

/** Find the first plausible USD pay range in free text. Returns annual {min,max} or null. */
export function parsePay(text) {
  if (!text) return null;
  for (const m of text.matchAll(RANGE)) {
    let a = toNum(m[1]);
    let b = toNum(m[2]);
    const ctx = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).toLowerCase();
    if (a <= 300 && b <= 300) {
      if (/hour|\/hr|per hr/.test(ctx)) { a *= 2080; b *= 2080; } else continue;
    }
    if (a > b) [a, b] = [b, a];
    if (a >= 30000 && b <= 1000000) return { min: Math.round(a), max: Math.round(b) };
  }
  // A single stated rate, e.g. "Starting Hourly Rate: $16.00 USD per hour" or "$17/hr".
  const one = text.match(/\$\s?(\d{2}(?:\.\d{1,2})?)\s*(?:usd\s*)?(?:per hour|an hour|\/\s?h(?:ou)?r|hourly)/i);
  if (one && +one[1] >= 7.25 && +one[1] <= 150) { const v = Math.round(+one[1] * 2080); return { min: v, max: v }; }
  return null;
}

/** Reject nonsense salary ranges (bad cents conversion, typos). Returns {min,max} or null. */
export function sanePay(min, max) {
  if (!(min > 0)) return null;
  if (!(max >= min)) max = min;
  if (min < 15000 || max > 1000000 || max > min * 4) return null;
  return { min: Math.round(min), max: Math.round(max) };
}

/** Convert a structured pay figure with an interval string to annual USD. */
export function annualize(value, interval = '') {
  if (value == null) return null;
  const i = String(interval).toLowerCase();
  if (/hour/.test(i)) return value * 2080;
  if (/month/.test(i)) return value * 12;
  if (/week/.test(i)) return value * 52;
  return value;
}

/** "careers.stripe.com" -> "stripe.com" (good enough for matching a posting to its company's domain). */
export function rootDomain(host = '') {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  const twoPart = /^(co|com|org|net)$/.test(parts.at(-2) || '') && parts.at(-1).length === 2;
  return parts.slice(twoPart ? -3 : -2).join('.');
}
