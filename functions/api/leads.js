import { digest, json, readJson, takeQuota } from '../lib/http.mjs';

const notice = '2026-11-infinity-x-email-opt-in';
const active = env => Boolean(env.CRM_ENABLED === 'true' && env.STUDIO_DB && env.LEADS_TENANT_ID && env.QUOTA_SECRET);
const expiry = 90 * 86400;

export async function onRequestPost({ request, env }) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 1200);
  const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (data?.consent !== true || data?.notice !== notice || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) return json({ error: 'invalid request' }, 400);
  try {
    const now = Math.floor(Date.now() / 1000);
    if (!await takeQuota(env.STUDIO_DB, 'lead', now, 50, 86400,
      request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 2)) return json({ error: 'usage limit' }, 429);
    await env.STUDIO_DB.prepare(`
      INSERT INTO leads (id, tenant_id, email, consent_at, consent_notice, status)
      VALUES (?, ?, ?, ?, ?, 'new') ON CONFLICT (tenant_id, email) DO NOTHING
    `).bind(crypto.randomUUID(), env.LEADS_TENANT_ID, email, now, notice).run();
    return json({ received: true }, 202);
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

async function operator(request, db, now) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256 = ? AND role = 'operator' AND expires_at > ?")
    .bind(await digest(token), now).first();
}

export async function onRequestGet({ request, env }) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const now = Math.floor(Date.now() / 1000);
  try {
    const credential = await operator(request, env.STUDIO_DB, now);
    if (!credential) return json({ error: 'operator authentication required' }, 401);
    const { results } = await env.STUDIO_DB.prepare(`
      SELECT id, email, consent_at, consent_notice, status FROM leads
      WHERE tenant_id = ? AND consent_at > ? ORDER BY consent_at DESC LIMIT 100
    `).bind(credential.tenant_id, now - expiry).all();
    return json({ leads: results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 256);
  if (typeof data?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(data.id)) return json({ error: 'invalid request' }, 400);
  try {
    const credential = await operator(request, env.STUDIO_DB, Math.floor(Date.now() / 1000));
    if (!credential) return json({ error: 'operator authentication required' }, 401);
    await env.STUDIO_DB.prepare('DELETE FROM leads WHERE tenant_id = ? AND id = ?')
      .bind(credential.tenant_id, data.id).run();
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
