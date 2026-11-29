import { prepareServiceRenewals } from '../lib/service-renewals.mjs';
import {
 reserveScheduledExecution
} from '../lib/specialist-scheduled-budget.mjs';

import {
 maintainOrchestration
} from '../lib/orchestration-maintenance.mjs';

import { importOpportunities, prepareFollowUps } from '../lib/commercial.mjs';
import { runSpecialist } from '../lib/specialist-worker.mjs';
import { discover, categories } from '../lib/discovery.mjs';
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
    let due = 0;
    if (env.DELIVERY_ENABLED === 'true') {
      const reviewed = await env.STUDIO_DB.batch([
        env.STUDIO_DB.prepare(`INSERT INTO delivery_events
          SELECT id || ':due:' || version,id,version,'follow-up-due','system','Review is due; no outreach was sent.',?
          FROM delivery_workflows WHERE next_review_at<=? AND attention_at IS NULL
          ORDER BY next_review_at LIMIT 25 ON CONFLICT DO NOTHING`).bind(now,now),
        env.STUDIO_DB.prepare(`UPDATE delivery_workflows SET attention_at=? WHERE id IN
          (SELECT id FROM delivery_workflows WHERE next_review_at<=? AND attention_at IS NULL ORDER BY next_review_at LIMIT 25)`).bind(now,now),
      ]);
      due = reviewed[1].meta?.changes ?? 0;
    }
    let refresh = null;
    if (env.DISCOVERY_SCHEDULED_REFRESH === 'true' && env.DISCOVERY_ENABLED === 'true') {
      const day = Math.floor(now/86400);
      const category = Object.keys(categories)[day%Object.keys(categories).length];
      const lease = await env.STUDIO_DB.prepare(`INSERT INTO discovery_health(provider,next_attempt)
        VALUES ('scheduled-refresh',?) ON CONFLICT(provider) DO UPDATE SET next_attempt=excluded.next_attempt
        WHERE discovery_health.next_attempt<=? RETURNING provider`).bind((day+1)*86400,now).first();
      if (lease) {
        try { refresh = { category, mode:(await discover(env,category,now))?.mode ?? 'unavailable' }; }
        catch { refresh = { category, mode:'unavailable' }; }
      }
    }
    let specialist = null;
    if (env.SPECIALISTS_ENABLED==='true' && env.SPECIALISTS_SCHEDULED==='true') {
      const bucket=Math.floor(now/86400)*86400;
      const lease=await reserveScheduledExecution(
        env.STUDIO_DB,
        now,
        env.SPECIALIST_EXPANDED_SCHEDULE==='true' &&
        env.ORCHESTRATION_ENABLED==='true' &&
        env.ORCHESTRATION_MAINTENANCE_ENABLED==='true' &&
        env.ORCHESTRATION_PAUSED!=='true'
      );
      if (lease) {
        try { specialist=(await runSpecialist(env,new URL(request.url).origin)).state; }
        catch { specialist='execution-failed'; }
      }
    }
    let commercial=null;
    if (env.COMMERCIAL_ENABLED==='true' && env.COMMERCIAL_SCHEDULED==='true') {
      const day=Math.floor(now/86400)*86400;
      const lease=await env.STUDIO_DB.prepare(`INSERT INTO quota VALUES ('commercial-schedule',?,1)
        ON CONFLICT DO NOTHING RETURNING hits`).bind(day).first();
      if (lease) {
        const tenant=await env.STUDIO_DB.prepare("SELECT id FROM tenants WHERE id='prime8pixels'").bind().first();
        if (tenant) commercial={...(await importOpportunities(env.STUDIO_DB,tenant.id,now)),
          followUps:await prepareFollowUps(env.STUDIO_DB,tenant.id,now)};
      }
    }
    const renewals=env.SERVICE_RENEWALS_SCHEDULED==='true'?await prepareServiceRenewals(env.STUDIO_DB,now):null;
    const orchestration=await maintainOrchestration(env);

    return json({ completed: true, specialist, commercial, orchestration, renewals, removed: results.map(result => result.meta?.changes ?? 0), freshness, due, refresh });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
