import { json, readJson, takeQuota } from '../lib/http.mjs';
import { categories, discover } from '../lib/discovery.mjs';

const enabled = env => Boolean(env.DISCOVERY_ENABLED === 'true' && env.STUDIO_DB && env.QUOTA_SECRET);
export const onRequestGet = ({ env }) => json({ enabled: enabled(env) });

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 300);
  if (!Object.hasOwn(categories, data?.category)) return json({ error: 'invalid' }, 400);
  try {
    const now = Math.floor(Date.now() / 1000);
    if (!await takeQuota(env.STUDIO_DB, 'discover', now, 50, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 5)) return json({ error: 'quota' }, 429);
    const result = await discover(env, data.category, now);
    return result ? json(result) : json({ error: 'source unavailable' }, 502);
  } catch {
    return json({ error: 'source unavailable' }, 502);
  }
}
