import { digest, json } from '../lib/http.mjs';

function sameDigest(a, b) {
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.STUDIO_DB || !env.MAINTENANCE_KEY) return json({ error: 'unavailable' }, 503);
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token || !sameDigest(await digest(token), await digest(env.MAINTENANCE_KEY))) return json({ error: 'unauthorized' }, 401);
  const now = Math.floor(Date.now() / 1000);
  try {
    const results = await env.STUDIO_DB.batch([
      env.STUDIO_DB.prepare('DELETE FROM marketing_consent WHERE expires_at <= ?').bind(now),
      env.STUDIO_DB.prepare('DELETE FROM marketing_events WHERE created_at <= ?').bind(now - 365 * 86400),
      env.STUDIO_DB.prepare('DELETE FROM leads WHERE consent_at <= ?').bind(now - 90 * 86400),
      env.STUDIO_DB.prepare('DELETE FROM quota WHERE bucket < ?').bind(now - 86400),
      env.STUDIO_DB.prepare("DELETE FROM discovery_snapshots WHERE (kind='provider' AND fetched_at<?) OR (kind='regional' AND fetched_at<?)")
        .bind(now - 7 * 86400, now - 30 * 86400),
    ]);
    const { results: freshness } = await env.STUDIO_DB.prepare(
      "SELECT category,fetched_at FROM discovery_snapshots WHERE kind='regional' ORDER BY category"
    ).bind().all();
    return json({ completed: true, removed: results.map(result => result.meta?.changes ?? 0), freshness });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
