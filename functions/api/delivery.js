import { digest, json, readJson } from '../lib/http.mjs';
import { publicUrl } from './audit.js';
import { prepareStep } from '../lib/delivery.mjs';

const active = env => Boolean(env.DELIVERY_ENABLED === 'true' && env.STUDIO_DB);
const uuid = /^[0-9a-f-]{36}$/;
async function identity(request, db, now) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare('SELECT tenant_id,role FROM credentials WHERE token_sha256=? AND expires_at>?')
    .bind(await digest(token), now).first();
}

export function onRequestGet({ request, env }) {
  return list(request, env);
}

async function list(request, env) {
  if (!active(env)) return json({ error: 'unavailable' }, 503);
  const db = env.STUDIO_DB;
  const now = Math.floor(Date.now()/1000);
  try {
    const actor = await identity(request, db, now);
    if (!actor) return json({ error: 'authentication required' }, 401);
    if (actor.role === 'customer') {
      const { results } = await db.prepare(`SELECT id,title,stage,version,quote FROM delivery_workflows
        WHERE tenant_id=? AND visible=1 ORDER BY updated_at DESC LIMIT 50`).bind(actor.tenant_id).all();
      return json({ role: actor.role, workflows: results, events: [] });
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
    const actor = await identity(request, db, now);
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
    const next = prepareStep(row,data,actor.role,now);
    if (!next) return json({ error: 'stage requires valid evidence or an authorized reviewer' },403);
    const version = row.version + 1;
    const final = next.stage === 'delivery-ready';
    const eventId = crypto.randomUUID();
    const priorityEvidence = next.stage === 'qualified' ? JSON.parse(next.evidence) : null;
    const results = await db.batch([
      db.prepare(`UPDATE delivery_workflows SET stage=?,version=?,score=COALESCE(?,score),quote=COALESCE(?,quote),
        visible=COALESCE(?,visible),updated_at=?,next_review_at=?,attention_at=NULL
        WHERE id=? AND tenant_id=? AND version=? RETURNING id`).bind(next.stage,version,next.score??null,next.quote??null,
          next.visible??null,now,final?null:now+86400*3,row.id,tenant,row.version),
      db.prepare(`INSERT INTO delivery_events SELECT ?,?,?,?,?,?,? WHERE changes()=1`)
        .bind(eventId,row.id,version,next.task,actor.role,next.evidence,now),
      db.prepare(`INSERT INTO workspace_records (id,tenant_id,kind,title,state,description,customer_visible,updated_at)
        SELECT ?,tenant_id,'milestone',title,'open','Delivery preparation approved. Publishing requires separate authorization.',1,?
        FROM delivery_workflows WHERE changes()=1 AND id=? AND tenant_id=? AND stage='delivery-ready' AND version=?`)
        .bind(row.id,now,row.id,tenant,version),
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
