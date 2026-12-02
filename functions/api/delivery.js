import { authenticate } from '../lib/owner-access.mjs';
import { latestApprovedBusinessFacts } from '../lib/business-facts.mjs';
import { json, readJson } from '../lib/http.mjs';
import { publicUrl } from './audit.js';
import { prepareStep } from '../lib/delivery.mjs';
import { assessCommercialQuote, loadCommercialPolicy } from '../lib/commercial-policy.mjs';

const active = env => Boolean(env.DELIVERY_ENABLED === 'true' && env.STUDIO_DB);
const uuid = /^[0-9a-f-]{36}$/;

export function onRequestGet({ request, env }) {
  return list(request, env);
}

async function list(request, env) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const db = env.STUDIO_DB;
  const now = Math.floor(Date.now()/1000);
  try {
    const actor = await authenticate(request, env, now);
    if (!actor) return json({ error: 'authentication required' }, 401);
    if (actor.role === 'customer') {
      const { results } = await db.prepare(`SELECT id,title,stage,version,quote FROM delivery_workflows
        WHERE tenant_id=? AND visible=1 ORDER BY updated_at DESC LIMIT 50`).bind(actor.tenant_id).all();
      return json({ role: actor.role, workflows: results, events: [] });
    }
    const workflow = new URL(request.url).searchParams.get('artifacts');
    if (workflow !== null) {
      if (!uuid.test(workflow)) return json({error:'invalid workflow'},400);
      const {results}=await db.prepare(`
        SELECT a.id,a.version,a.sha256,a.package_sha256,r.id AS run_id
        FROM website_artifacts a
        JOIN website_specifications s ON s.id=a.specification_id AND s.state='approved'
        JOIN orchestration_runs r ON r.id=a.run_id AND r.tenant_id=a.tenant_id
        LEFT JOIN business_fact_versions f ON f.id=s.fact_id
        WHERE a.tenant_id=? AND r.workflow_id=? AND a.state<>'archived' AND (s.fact_id IS NULL OR (f.state='approved' AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=f.id)))
        ORDER BY a.created_at DESC,a.id LIMIT 50
      `).bind(actor.tenant_id,workflow).all();
      return json({artifacts:results});
    }
    const rows = await db.batch([
      db.prepare(`SELECT id,title,source,stage,version,score,quote,updated_at,next_review_at,attention_at FROM delivery_workflows
        WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 50`).bind(actor.tenant_id),
      db.prepare(`SELECT e.workflow_id,e.version,e.task,e.actor,e.evidence,e.occurred_at FROM delivery_events e
        JOIN delivery_workflows w ON w.id=e.workflow_id WHERE w.tenant_id=? ORDER BY e.occurred_at DESC,e.version DESC LIMIT 100`).bind(actor.tenant_id),
    ]);
    return json({ role: actor.role, workflows: rows[0].results, events: rows[1].results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 5000);
  if (!['create','advance'].includes(data?.action)) return json({ error: 'invalid action' }, 400);
  const db = env.STUDIO_DB;
  const now = Math.floor(Date.now()/1000);
  try {
    const actor = await authenticate(request, env, now);
    if (!actor) return json({ error: 'authentication required' }, 401);
    const tenant = actor.tenant_id;
    if (data.action === 'create') {
      if (actor.role !== 'operator') return json({ error: 'operator required' }, 403);
      const title = typeof data.title === 'string' ? data.title.trim() : '';
      const source = publicUrl(data.source);
      if (!title || title.length > 100 || !source) return json({ error: 'verified public source required' }, 400);
      source.pathname = source.pathname.replace(/\/+$/, '') || '/';
      const id = crypto.randomUUID();
      const [inserted] = await db.batch([
        db.prepare(`INSERT INTO delivery_workflows
          (id,tenant_id,title,source,stage,version,updated_at,next_review_at)
          VALUES (?,?,?,?,'discovered',1,?,?) ON CONFLICT DO NOTHING RETURNING id`).bind(id,tenant,title,source.href,now,now+86400*3),
        db.prepare(`INSERT INTO delivery_events SELECT ?,?,1,'discover','operator',?,? WHERE changes()=1`)
          .bind(crypto.randomUUID(),id,source.href,now),
      ]);
      return inserted.results.length ? json({ id, stage: 'discovered', version: 1 },201) : json({ error: 'active duplicate' },409);
    }
    if (typeof data.id !== 'string' || !uuid.test(data.id) || !Number.isSafeInteger(data.version)) return json({ error: 'invalid version' },400);
    const row = await db.prepare('SELECT * FROM delivery_workflows WHERE id=? AND tenant_id=?')
      .bind(data.id,tenant).first();
    if (!row || (actor.role === 'customer' && !row.visible)) return json({ error: 'workflow unavailable' },404);
    if (row.version !== data.version) return json({ error: 'stale workflow' },409);
    if (row.stage === 'quoted' && actor.role === 'customer') {
      let existingQuote;
      try { existingQuote=JSON.parse(row.quote || 'null'); } catch {}
      if (!existingQuote?.commercialCosts?.eligible) return json({error:'quote cost review required'},409);
    }
    let designArtifact=null;
    if (data.artifactId) {
      if (row.stage!=='qualified' || actor.role!=='operator' || typeof data.artifactId!=='string' || !uuid.test(data.artifactId)) {
        return json({error:'invalid artifact selection'},400);
      }
      designArtifact=await db.prepare(`
        SELECT a.id,a.sha256,a.package_sha256 FROM website_artifacts a
        JOIN website_specifications s ON s.id=a.specification_id AND s.state='approved'
        JOIN orchestration_runs r ON r.id=a.run_id AND r.tenant_id=a.tenant_id
        LEFT JOIN business_fact_versions f ON f.id=s.fact_id
        WHERE a.id=? AND a.tenant_id=? AND r.workflow_id=? AND a.state<>'archived'
        AND (s.fact_id IS NULL OR (f.state='approved' AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=f.id)))
      `).bind(data.artifactId,tenant,row.id).first();
      if (!designArtifact) return json({error:'artifact unavailable'},404);
      data.sourceHash=designArtifact.package_sha256 ?? designArtifact.sha256;
    }
    const next = prepareStep(row,data,actor.role,now);
    if (!next) return json({ error: 'stage requires valid evidence or an authorized reviewer' },403);
    let costReview = null;
    if (next.stage === 'quoted') {
      const commercialPolicy=await loadCommercialPolicy(db);
      if (!commercialPolicy) return json({error:'authoritative commercial policy unavailable'},503);
      let baseQuote;
      try { baseQuote=JSON.parse(next.quote); } catch {}
      costReview=assessCommercialQuote(baseQuote,data.commercialCosts,commercialPolicy);
      if (!costReview?.eligible) {
        await db.prepare(`INSERT INTO commercial_policy_audit
          (id,policy_version,event,actor,subject_ref,details,occurred_at)
          VALUES (?,1,'quote-cost-reviewed',?,?,?,?)`).bind(crypto.randomUUID(),actor.role,row.id,
          JSON.stringify(costReview ?? {eligible:false,reason:'incomplete-cost-worksheet'}),now).run();
        return json({error:'quote does not meet the conservative margin floor',costReview},422);
      }
      next.quote=JSON.stringify({...baseQuote,commercialCosts:costReview});
    }
    if (designArtifact) next.evidence=JSON.stringify({...JSON.parse(next.evidence),artifactId:designArtifact.id});
    let quoteFacts = null;
    if (next.stage === 'quoted') {
      const candidate=await db.prepare('SELECT id FROM commercial_candidates WHERE tenant_id=? AND workflow_id=? LIMIT 1').bind(tenant,row.id).first();
      if (candidate) quoteFacts=await latestApprovedBusinessFacts(db,tenant,candidate.id);
      if (quoteFacts) next.evidence=JSON.stringify({
        review:next.evidence, facts:{id:quoteFacts.id,version:quoteFacts.version,sha256:quoteFacts.sha256,business:quoteFacts.profile.name}
      });
    }
    const version = row.version + 1;
    const final = next.stage === 'delivery-ready';
    const eventId = crypto.randomUUID();
    const priorityEvidence = next.stage === 'qualified' ? JSON.parse(next.evidence) : null;
    const results = await db.batch([
      db.prepare(`UPDATE delivery_workflows SET stage=?,version=?,score=COALESCE(?,score),quote=COALESCE(?,quote),
        visible=COALESCE(?,visible),updated_at=?,next_review_at=?,attention_at=NULL
        WHERE id=? AND tenant_id=? AND version=?
        AND (? IS NULL OR EXISTS (SELECT 1 FROM business_fact_versions WHERE id=? AND state='approved' AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=business_fact_versions.id)))
        AND (? IS NULL OR EXISTS (
          SELECT 1 FROM website_artifacts a JOIN website_specifications s ON s.id=a.specification_id
          WHERE a.id=? AND a.state<>'archived' AND s.state='approved' AND (s.fact_id IS NULL OR EXISTS
           (SELECT 1 FROM business_fact_versions WHERE id=s.fact_id AND state='approved' AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=business_fact_versions.id)))
        ))
        RETURNING id`).bind(next.stage,version,next.score??null,next.quote??null,
          next.visible??null,now,final?null:now+86400*3,row.id,tenant,row.version,quoteFacts?.id ?? null,quoteFacts?.id ?? null,designArtifact?.id ?? null,designArtifact?.id ?? null),
      db.prepare(`INSERT INTO delivery_events SELECT ?,?,?,?,?,?,? WHERE changes()=1`)
        .bind(eventId,row.id,version,next.task,actor.role,next.evidence,now),
      ...(costReview ? [db.prepare(`INSERT INTO commercial_policy_audit
        (id,policy_version,event,actor,subject_ref,details,occurred_at)
        SELECT ?,1,'quote-cost-reviewed',?,?,?,? WHERE EXISTS (SELECT 1 FROM delivery_events WHERE id=?)`)
        .bind(crypto.randomUUID(),actor.role,row.id,JSON.stringify(costReview),now,eventId)] : []),
      db.prepare(`INSERT INTO workspace_records (id,tenant_id,kind,title,state,description,customer_visible,updated_at)
        SELECT ?,tenant_id,'milestone',title,'open','Delivery preparation approved. Publishing requires separate authorization.',1,?
        FROM delivery_workflows WHERE changes()=1 AND id=? AND tenant_id=? AND stage='delivery-ready' AND version=?`)
        .bind(row.id,now,row.id,tenant,version),
      ...(['onboarded','delivery-ready'].includes(next.stage) ? [
        db.prepare(`INSERT INTO projects(id,tenant_id,title,status,next_step)
          SELECT id,tenant_id,title,?,? FROM delivery_workflows
          WHERE id=? AND tenant_id=? AND EXISTS (SELECT 1 FROM delivery_events WHERE id=?)
          ON CONFLICT(id) DO UPDATE SET status=excluded.status,next_step=excluded.next_step WHERE projects.tenant_id=excluded.tenant_id`)
          .bind(next.stage,final?'Review handover and support.':'Prepare delivery and record test evidence.',row.id,tenant,eventId)
      ] : []),
      ...(final ? [
        db.prepare(`INSERT INTO workspace_records(id,tenant_id,kind,title,state,description,amount_cents,updated_at)
          SELECT ?,tenant_id,'subscription',title,'open','Review recurring service, due date and activation.',
          CAST(json_extract(quote,'$.monthly')*100 AS INTEGER),?
          FROM delivery_workflows WHERE id=? AND tenant_id=? AND json_valid(quote)
          AND json_type(quote,'$.monthly') IN ('integer','real') AND EXISTS (SELECT 1 FROM delivery_events WHERE id=?)`)
          .bind(crypto.randomUUID(),now,row.id,tenant,eventId)
      ] : []),
      ...(priorityEvidence ? [db.prepare(`INSERT INTO prospects
        (id,tenant_id,source_url,business_name,evidence,opportunity,created_at,kind,observed_at,confidence)
        SELECT ?,?,?,?,?,?,?,NULL,?,? WHERE EXISTS (SELECT 1 FROM delivery_events WHERE id=?)
        ON CONFLICT(tenant_id,source_url) DO NOTHING`).bind(row.id,tenant,row.source,row.title,
          priorityEvidence.observation,'Qualified in customer delivery workflow.',now,
          priorityEvidence.date,priorityEvidence.confidence === 'measured' ? 'observed' : priorityEvidence.confidence,eventId)] : []),
    ]);
    return results[0].results.length ? json({ id: row.id, stage: next.stage, version }) : json({ error:'stale workflow' },409);
  } catch {
    return json({ error: 'unavailable' },503);
  }
}
