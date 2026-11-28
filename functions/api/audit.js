import { json, readJson, takeQuota } from '../lib/http.mjs';

const ownHosts = new Set(['prime8pixels.pages.dev', 'pixelpunk.pages.dev']);
const limit = 256 * 1024;
const headers = ['content-security-policy', 'strict-transport-security', 'x-content-type-options',
  'x-frame-options', 'referrer-policy', 'permissions-policy'];

export function publicUrl(value) {
  if (typeof value !== 'string' || value.length > 1000 || !/^https:\/\//i.test(value) ||
      /[\\\s\u0000-\u001f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port || url.search || url.hash ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(url.hostname) ||
        /\.(?:localhost|local|internal|lan|home|arpa|invalid|test|example|onion)$/i.test(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

async function readBounded(response, max, truncate = false) {
  const reader = response.body?.getReader();
  if (!reader) return { source: '', bytes: 0, truncated: false };
  const decoder = new TextDecoder();
  let bytes = 0;
  let source = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return { source: source + decoder.decode(), bytes, truncated: false };
      const allowed = max - bytes;
      if (value.length > allowed) {
        await reader.cancel();
        if (!truncate) throw new Error('response limit');
        return { source: source + decoder.decode(value.subarray(0, allowed)), bytes: max, truncated: true };
      }
      bytes += value.length;
      source += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function auditOwn(input, fetcher = fetch, Rewriter = HTMLRewriter) {
  let url = input;
  const signal = AbortSignal.timeout(6000);
  const started = performance.now();
  for (let count = 0; count <= 2; count++) {
    if (!ownHosts.has(url.hostname)) throw new Error('origin denied');
    const response = await fetcher(url.href, {
      redirect: 'manual', signal, headers: { Accept: 'text/html' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      const destination = location && publicUrl(new URL(location, url).href);
      if (!destination || destination.origin !== input.origin || count === 2) throw new Error('redirect denied');
      url = destination;
      continue;
    }

    const headerMs = Math.round(performance.now() - started);
    const has = name => response.headers.has(name);
    const report = {
      source: 'edge', url: url.href, status: response.status, headerMs, redirects: count,
      headers: Object.fromEntries(headers.map(name => [name, has(name)])),
    };
    if (!/^text\/html\b/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel();
      return report;
    }
    const body = await readBounded(response, limit, true);
    const html = { titles: 0, description: false, canonical: false, headings: 0, images: 0,
      missingAlt: 0, viewport: false, language: false,
      signals: { booking: 0, catalogue: 0, enquiry: 0, forms: 0, modified: null } };
    const sameSite = new Set();
    const rules = new Rewriter()
      .on('title', { element() { html.titles++; } })
      .on('h1', { element() { html.headings++; } })
      .on('img', { element(element) { html.images++; if (!element.hasAttribute('alt')) html.missingAlt++; } })
      .on('html', { element(element) { html.language = Boolean(element.getAttribute('lang')?.trim()); } })
      .on('form', { element() { html.signals.forms++; } })
      .on('a[href]', { element(element) {
        const href = element.getAttribute('href') || '';
        try {
          const link = new URL(href, url);
          if (sameSite.size < 4 && link.origin === url.origin && link.pathname !== url.pathname &&
              !link.search && !link.username && !link.password &&
              /^\/(?:af\/)?(?:studio|factory|regions)?\/?$/.test(link.pathname)) {
            link.hash = '';
            sameSite.add(link.href);
          }
        } catch {}
        const clue = href + ' ' + (element.getAttribute('aria-label') || '');
        if (/\b(?:book(?:ing|ings)?|appointments?|besprekings?|afsprake)\b/i.test(clue)) html.signals.booking++;
        if (/\b(?:shop|products?|catalog(?:ue)?|winkel|produkte|katalogus)\b/i.test(clue)) html.signals.catalogue++;
        if (/^(?:mailto:|tel:)|(?:wa\.me\/)|\b(?:contact|enquiry|enquiries|kontak|navrae?)\b/i.test(clue)) html.signals.enquiry++;
      } })
      .on('meta', { element(element) {
        const name = element.getAttribute('name')?.toLowerCase();
        const content = element.getAttribute('content') || '';
        if (element.getAttribute('property') === 'article:modified_time' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(content)) {
          const modified = Date.parse(content);
          if (Number.isFinite(modified) && modified <= Date.now()) {
            const iso = new Date(modified).toISOString();
            if (!html.signals.modified || iso > html.signals.modified) html.signals.modified = iso;
          }
        }
        if (name === 'description' && content.trim()) html.description = true;
        if (name === 'viewport' && /width\s*=\s*device-width/i.test(content)) html.viewport = true;
      } })
      .on('link[rel]', { element(element) {
        if (element.getAttribute('rel').toLowerCase().split(/\s+/).includes('canonical') &&
            element.getAttribute('href')?.trim()) html.canonical = true;
      } });
    await rules.transform(new Response(body.source, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).text();
    const links = await Promise.all([...sameSite].map(async destination => {
      try {
        const target = await fetcher(destination, { method: 'HEAD', redirect: 'manual', signal });
        await target.body?.cancel();
        return { url: destination, status: target.status };
      } catch {
        return { url: destination, status: null };
      }
    }));
    return { ...report, links, bytes: body.bytes, truncated: body.truncated, html };
  }
  throw new Error('redirect limit');
}

async function auditPageSpeed(url, key) {
  const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  endpoint.searchParams.set('url', url.href);
  endpoint.searchParams.set('key', key);
  endpoint.searchParams.set('strategy', 'mobile');
  for (const category of ['performance', 'seo', 'accessibility', 'best-practices']) endpoint.searchParams.append('category', category);
  const response = await fetch(endpoint.href, {
    redirect: 'manual', signal: AbortSignal.timeout(44000),
  });
  if (!response.ok) {
    let providerReason;
    try {
      const error = JSON.parse((await readBounded(response,48*1024)).source).error;
      const candidate = error?.details?.find(item => typeof item.reason === 'string')?.reason ??
        error?.errors?.[0]?.reason ?? error?.status;
      if (typeof candidate === 'string' && /^[A-Za-z0-9_]{1,80}$/.test(candidate)) providerReason = candidate;
    } catch {}
    throw Object.assign(new Error(response.status === 429 ? 'quota' : 'provider'), {
      providerStatus: response.status, providerReason,
    });
  }
  const data = JSON.parse((await readBounded(response, 3 * 1024 * 1024)).source).lighthouseResult;
  const destination = publicUrl(data?.finalDisplayedUrl || data?.finalUrl);
  if (!destination || destination.origin !== url.origin || data.runtimeError) throw new Error('redirect denied');
  const scores = Object.fromEntries(Object.entries(data.categories || {})
    .filter(([name, item]) => ['performance', 'seo', 'accessibility', 'best-practices'].includes(name) && Number.isFinite(item.score) && item.score >= 0 && item.score <= 1)
    .map(([name, item]) => [name, Math.round(item.score * 100)]));
  if (Object.keys(scores).length !== 4) throw new Error('missing categories');
  const metrics = {};
  for (const key of ['largest-contentful-paint', 'first-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift']) {
    const value = data.audits?.[key]?.numericValue;
    if (Number.isFinite(value)) metrics[key] = value;
  }
  return { source: 'pagespeed', url: destination.href, scores, metrics };
}

const enabled = env => Boolean(env.AUDIT_ENABLED === 'true' && env.STUDIO_DB && env.QUOTA_SECRET);
export const onRequestGet = ({ env }) => json({ enabled: enabled(env), external: enabled(env) && Boolean(env.PAGESPEED_API_KEY) });

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 1400);
  const url = publicUrl(data?.url);
  if (!url || data?.permission !== true) return json({ error: 'invalid' }, 400);
  const owned = ownHosts.has(url.hostname);
  const lab = data.mode === 'lab' || !owned;
  if (lab && !env.PAGESPEED_API_KEY) return json({ error: 'external unavailable' }, 422);
  try {
    if (!await takeQuota(env.STUDIO_DB, 'audit', Math.floor(Date.now() / 1000), 100, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 8)) return json({ error: 'quota' }, 429);
    if (!lab) return json(await auditOwn(url));
    if (!await takeQuota(env.STUDIO_DB, 'pagespeed', Math.floor(Date.now()/1000), 20, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 3)) return json({ error:'quota' },429);
    try {
      return json(await auditPageSpeed(url,env.PAGESPEED_API_KEY));
    } catch (error) {
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' :
        ['quota','provider','redirect denied','missing categories'].includes(error.message) ? error.message : 'unavailable';
      const failure = { reason, ...(Number.isInteger(error.providerStatus) ? { providerStatus:error.providerStatus } : {}),
        ...(error.providerReason ? { providerReason:error.providerReason } : {}) };
      if (owned && reason !== 'quota') {
        try { return json({ ...await auditOwn(url), labFailure:failure }); } catch {}
      }
      return json({ error:'lab unavailable', ...failure }, reason==='quota'?429:502);
    }
  } catch (error) {
    return json({ error: error.message === 'quota' ? 'quota' : 'unavailable' }, error.message === 'quota' ? 429 : 502);
  }
}
