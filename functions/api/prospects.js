import { digest, json, readJson } from '../lib/http.mjs';
import { publicUrl } from './audit.js';

async function operator(request, db) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256 = ? AND role = 'operator' AND expires_at > ?")
    .bind(await digest(token), Math.floor(Date.now() / 1000)).first();
}
const enabled = env => env.PROSPECTS_ENABLED === 'true' && env.STUDIO_DB;

export async function onRequestGet({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  try {
    const credential = await operator(request, env.STUDIO_DB);
    if (!credential) return json({ error: 'operator required' }, 401);
    const { results } = await env.STUDIO_DB.prepare(
      'SELECT business_name, source_url, evidence, opportunity FROM prospects WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100'
    ).bind(credential.tenant_id).all();
    return json({ prospects: results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 4400);
  const source = publicUrl(data?.source);
  const fields = ['name', 'evidence', 'opportunity'].map(key => typeof data?.[key] === 'string' ? data[key].trim() : '');
  if (!source || !fields[0] || fields[0].length > 100 || !fields[1] || fields[1].length > 600 ||
      !fields[2] || fields[2].length > 600 || data.reviewed !== true) return json({ error: 'invalid' }, 400);
  try {
    const credential = await operator(request, env.STUDIO_DB);
    if (!credential) return json({ error: 'operator required' }, 401);
    source.pathname = source.pathname.replace(/\/+$/, '') || '/';
    const record = await env.STUDIO_DB.prepare(`
      INSERT INTO prospects (id, tenant_id, source_url, business_name, evidence, opportunity, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (tenant_id, source_url) DO NOTHING RETURNING id
    `).bind(crypto.randomUUID(), credential.tenant_id, source.href, ...fields, Math.floor(Date.now() / 1000)).first();
    return json({ saved: Boolean(record) }, record ? 201 : 409);
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
