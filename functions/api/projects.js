import { authenticate } from '../lib/owner-access.mjs';
import { json } from '../lib/http.mjs';

export async function onRequestGet({ request, env }) {
  if (env.PORTAL_ENABLED !== 'true' || !env.STUDIO_DB) return json({ error: 'unavailable' }, 503);
  try {
    const credential = await authenticate(request, env);
    if (!credential) return json({ error: 'authentication required' }, 401);
    const { results } = await env.STUDIO_DB.prepare(
      'SELECT title, status, next_step FROM projects WHERE tenant_id = ? ORDER BY title LIMIT 100'
    ).bind(credential.tenant_id).all();
    return json({ projects: results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
