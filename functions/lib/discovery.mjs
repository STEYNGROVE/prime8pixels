export const providers = {
  'overpass-de': 'https://overpass-api.de/api/interpreter',
  'private-coffee': 'https://overpass.private.coffee/api/interpreter',
};
export const categories = {
  food: ['amenity', 'restaurant'],
  beauty: ['shop', 'hairdresser'],
  accommodation: ['tourism', 'guest_house'],
};
const maxBytes = 128000;

async function boundedJson(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('empty');
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error('size');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export function normalizeListings(data) {
  if (data?.remark || !Array.isArray(data?.elements)) throw Error('invalid');
  const seen = new Set();
  const listings = [];
  for (const record of data.elements.slice(0, 12)) {
    const name = typeof record.tags?.name === 'string' ? record.tags.name.trim().slice(0, 100) : '';
    if (!name || !['node', 'way', 'relation'].includes(record.type) || !Number.isSafeInteger(record.id) || record.id < 1) continue;
    const key = name.normalize('NFKC').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    listings.push({ name, source: `https://www.openstreetmap.org/${record.type}/${record.id}`, websiteListed: Boolean(record.tags.website || record.tags['contact:website']) });
  }
  if (data.elements.length && !listings.length) throw Error('invalid records');
  return listings;
}

export function nextDelay(failures, status, retryAfter, now, jitter = Math.random()) {
  const retryDate = Date.parse(retryAfter || '');
  const retry = /^\d+$/.test(retryAfter || '') ? Number(retryAfter) :
    Number.isFinite(retryDate) ? Math.ceil(retryDate / 1000) - now : 0;
  if ([401, 403, 406, 451].includes(status)) return Math.max(86400, retry);
  return Math.max(Number.isSafeInteger(retry) ? retry : 0, 60 * 2 ** Math.min(failures, 8) + Math.round(jitter * 30));
}

async function reserve(db, provider, now) {
  return db.prepare(`
    INSERT INTO discovery_health (provider, next_attempt) VALUES (?, ?)
    ON CONFLICT (provider) DO UPDATE SET next_attempt = excluded.next_attempt
    WHERE discovery_health.next_attempt <= ? RETURNING failures
  `).bind(provider, now + 30, now).first();
}

async function loadSnapshots(db, category) {
  const { results } = await db.prepare(
    'SELECT kind,fetched_at,payload FROM discovery_snapshots WHERE category = ?'
  ).bind(category).all();
  return Object.fromEntries(results.map(row => [row.kind, { ...JSON.parse(row.payload), fetchedAt: row.fetched_at }]));
}

export async function discover(env, category, now, fetcher = fetch) {
  const db = env.STUDIO_DB;
  const snapshots = await loadSnapshots(db, category);
  if (snapshots.provider?.entries.length && now - snapshots.provider.fetchedAt <= 3600) return { ...snapshots.provider, mode: 'cache' };
  const enabledProviders = [...new Set((env.DISCOVERY_PROVIDERS ?? 'overpass-de,private-coffee').split(',').map(name => name.trim()))]
    .filter(name => Object.hasOwn(providers, name));
  const [key, label] = categories[category];
  let empty;
  for (const provider of enabledProviders) {
    const lease = await reserve(db, provider, now);
    if (!lease) continue;
    let status = 0;
    let retryAfter;
    try {
      const url = new URL(providers[provider]);
      url.searchParams.set('data', `[out:json][timeout:4][maxsize:1000000];nwr["${key}"="${label}"]["name"](-28.27,28.26,-28.16,28.38);out tags 12;`);
      const response = await fetcher(url.href, {
        redirect: 'manual', signal: AbortSignal.timeout(5000),
        headers: { Accept: 'application/json', 'User-Agent': 'prime8pixels Studio (https://prime8pixels.pages.dev/)' },
      });
      status = response.status;
      retryAfter = response.headers.get('Retry-After');
      if (!response.ok) {
        await response.body?.cancel();
        throw Error('provider');
      }
      const entries = normalizeListings(await boundedJson(response));
      const payload = { provider, sourceUrl: providers[provider], verifiedAt: now, confidence: 'directory', entries };
      await db.batch([
        db.prepare('UPDATE discovery_health SET failures = 0,next_attempt = ?,last_status = 200,checked_at = ? WHERE provider = ?').bind(now + 60, now, provider),
        db.prepare(`INSERT INTO discovery_snapshots VALUES (?, 'provider', ?, ?)
          ON CONFLICT (category,kind) DO UPDATE SET fetched_at=excluded.fetched_at,payload=excluded.payload`)
          .bind(category, now, JSON.stringify(payload)),
      ]);
      if (entries.length) return { ...payload, mode: 'live' };
      empty = payload;
      break;
    } catch {
      const delay = nextDelay(lease.failures, status, retryAfter, now);
      await db.prepare('UPDATE discovery_health SET failures = failures + 1,next_attempt = ?,last_status = ?,checked_at = ? WHERE provider = ?')
        .bind(now + delay, status === 200 ? 502 : status, now, provider).run();
    }
  }
  if (snapshots.regional && now - snapshots.regional.fetchedAt <= 30 * 86400) {
    return { ...snapshots.regional, mode: 'regional' };
  }
  if (snapshots.provider?.entries.length && now - snapshots.provider.fetchedAt <= 7 * 86400) {
    return { ...snapshots.provider, mode: 'last-known' };
  }
  if (empty) return { ...empty, mode: 'live' };
  return null;
}
