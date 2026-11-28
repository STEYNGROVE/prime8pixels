import { digest, json } from '../lib/http.mjs';

export async function onRequestGet({ request, env }) {
  if (env.PORTAL_ENABLED !== 'true' || !env.STUDIO_DB) return json({ error: 'unavailable' }, 503);
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return json({ error: 'authentication required' }, 401);
  try {
    const credential = await env.STUDIO_DB.prepare(
      'SELECT tenant_id FROM credentials WHERE token_sha256 = ? AND expires_at > ?'
    ).bind(await digest(token), Math.floor(Date.now() / 1000)).first();
    if (!credential) return json({ error: 'authentication required' }, 401);
    const { results } = await env.STUDIO_DB.prepare(
      'SELECT title, status, next_step FROM projects WHERE tenant_id = ? ORDER BY title LIMIT 100'
    ).bind(credential.tenant_id).all();
    return json({ projects: results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
