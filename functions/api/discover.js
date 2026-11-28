import { json, readJson, takeQuota } from '../lib/http.mjs';

const categories = {
  food: ['amenity', 'restaurant'],
  beauty: ['shop', 'hairdresser'],
  accommodation: ['tourism', 'guest_house'],
};
const enabled = env => Boolean(env.DISCOVERY_ENABLED === 'true' && env.STUDIO_DB && env.QUOTA_SECRET);
export const onRequestGet = ({ env }) => json({ enabled: enabled(env) });

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 300);
  if (!Object.hasOwn(categories, data?.category)) return json({ error: 'invalid' }, 400);
  try {
    if (!await takeQuota(env.STUDIO_DB, 'discover', Math.floor(Date.now() / 1000), 50, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 5)) return json({ error: 'quota' }, 429);
    const [key, value] = categories[data.category];
    const endpoint = new URL('https://overpass-api.de/api/interpreter');
    endpoint.searchParams.set('data', `[out:json][timeout:5][maxsize:1000000];nwr["${key}"="${value}"]["name"](-28.27,28.26,-28.16,28.38);out tags 12;`);
    const response = await fetch(endpoint.href, {
      redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': 'prime8pixels Studio (https://prime8pixels.pages.dev/)' },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200': 900, '400-599': -1 } },
    });
    if (!response.ok) {
      await response.body?.cancel();
      return json({ error: 'source unavailable' }, 502);
    }
    const text = await response.text();
    if (text.length > 128000) return json({ error: 'source unavailable' }, 502);
    const decoded = JSON.parse(text);
    if (decoded.remark || !Array.isArray(decoded.elements)) return json({ error: 'source unavailable' }, 502);
    const seen = new Set();
    const entries = [];
    for (const item of decoded.elements.slice(0, 12)) {
      const name = typeof item.tags?.name === 'string' ? item.tags.name.trim().slice(0, 100) : '';
      if (!name || !['node', 'way', 'relation'].includes(item.type) || !Number.isSafeInteger(item.id)) continue;
      const key = name.normalize('NFKC').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ name, source: `https://www.openstreetmap.org/${item.type}/${item.id}`, websiteListed: Boolean(item.tags.website || item.tags['contact:website']) });
    }
    return json({ entries });
  } catch {
    return json({ error: 'source unavailable' }, 502);
  }
}
