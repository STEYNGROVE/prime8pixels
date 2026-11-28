import { json, readJson, takeQuota } from '../lib/http.mjs';

export async function onRequestPost({ request, env }) {
  if (env.CONVERSIONS_ENABLED !== 'true' || !env.STUDIO_DB || !env.QUOTA_SECRET) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 160);
  if (data?.consent !== true || !['brief', 'proposal', 'quote', 'enquiry'].includes(data.event)) {
    return json({ error: 'invalid' }, 400);
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    if (!await takeQuota(env.STUDIO_DB, 'conversions', now, 1000, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 20)) return json({ error: 'quota' }, 429);
    await env.STUDIO_DB.prepare(`
      INSERT INTO conversion_totals (day,event,count) VALUES (?,?,1)
      ON CONFLICT (day,event) DO UPDATE SET count = count + 1
    `).bind(Math.floor(now / 86400), data.event).run();
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
