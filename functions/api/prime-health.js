import { digest, json, takeQuota } from '../lib/http.mjs';

export async function onRequestGet({ request, env }) {
  if (!env.STUDIO_DB) return json({ error: 'unavailable' }, 503);
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return json({ error: 'operator required' }, 401);
  try {
    const now = Math.floor(Date.now()/1000);
    const operator = await env.STUDIO_DB.prepare(
      "SELECT tenant_id FROM credentials WHERE token_sha256=? AND role='operator' AND expires_at>?"
    ).bind(await digest(token),now).first();
    if (operator?.tenant_id !== 'prime8pixels') return json({ error: 'operator required' }, 401);
    if (!env.GROQ_API_KEY || !/^[a-z0-9/:._-]{2,100}$/i.test(env.GROQ_MODEL || '')) {
      return json({ status: 'configuration-required' });
    }
    if (!await takeQuota(env.STUDIO_DB,'prime-model',now,20,86400,
      request.headers.get('CF-Connecting-IP'),env.QUOTA_SECRET,5)) return json({ error: 'quota' },429);
    // The URL origin and route are constant. Only the configured model ID is compared.
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      signal: AbortSignal.timeout(5000), redirect:'manual', headers:{Authorization:'Bearer '+env.GROQ_API_KEY},
    });
    if (!response.ok) {
      await response.body?.cancel();
      return json({ status:'provider-unavailable', providerStatus:response.status });
    }
    const models = (await response.json()).data;
    return json({ status: Array.isArray(models) && models.some(model=>model.id===env.GROQ_MODEL) ? 'available' : 'model-unavailable' });
  } catch {
    return json({ status:'provider-unavailable' },502);
  }
}
