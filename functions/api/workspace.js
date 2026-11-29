import { digest, json, readJson, takeQuota } from '../lib/http.mjs';

const kinds = ['customer','contact','quote','proposal','requirement','milestone','approval','revision','support','subscription','renewal','communication','invoice','revenue','cost','feedback'];
const moneyKinds = ['quote','proposal','subscription','invoice','revenue','cost'];
const customerKinds = ['requirement','milestone','revision','support','renewal','feedback'];
const ready = env => env.WORKSPACE_ENABLED === 'true' && env.STUDIO_DB;

async function identity(request, db) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare('SELECT tenant_id,role FROM credentials WHERE token_sha256=? AND expires_at>?')
    .bind(await digest(token), Math.floor(Date.now() / 1000)).first();
}

export async function onRequestGet({ request, env }) {
  if (!ready(env)) return json({ error: 'unavailable' }, 503);
  const db = env.STUDIO_DB;
  try {
    const actor = await identity(request, db);
    if (!actor) return json({ error: 'authentication required' }, 401);
    const tenant = actor.tenant_id;
    if (actor.role !== 'operator') {
      const { results } = await db.prepare(`
        SELECT id,kind,title,state,description,due_date,version
        FROM workspace_records WHERE tenant_id=? AND customer_visible=1
        ORDER BY updated_at DESC LIMIT 100`).bind(tenant).all();
      return json({ role: 'customer', records: results });
    }
    const [records, events, money, prospects, projects, conversion, workflow, pipeline, serviceDue] = await db.batch([
      db.prepare('SELECT * FROM workspace_records WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 100').bind(tenant),
      db.prepare('SELECT record_id,kind,operation,version,performed_at FROM workspace_events WHERE tenant_id=? ORDER BY performed_at DESC LIMIT 50').bind(tenant),
      db.prepare(`SELECT kind,SUM(amount_cents) total FROM workspace_records WHERE tenant_id=? AND
        ((kind IN ('revenue','cost') AND state='closed') OR (kind='subscription' AND state='active' AND NOT EXISTS (SELECT 1 FROM service_schedules s WHERE s.id=workspace_records.id)) OR (kind='invoice' AND state!='closed'))
        GROUP BY kind`).bind(tenant),
      db.prepare('SELECT COUNT(*) AS count FROM prospects WHERE tenant_id=?').bind(tenant),
      db.prepare('SELECT COUNT(*) AS count FROM projects WHERE tenant_id=?').bind(tenant),
      tenant === 'prime8pixels' ? db.prepare(`SELECT event,SUM(count) AS count FROM conversion_totals
        WHERE day>=? GROUP BY event`).bind(Math.floor(Date.now()/86400000)-29) : db.prepare('SELECT 1 WHERE 0').bind(),
      db.prepare('SELECT kind,state,COUNT(*) AS count FROM workspace_records WHERE tenant_id=? GROUP BY kind,state').bind(tenant),
      db.prepare('SELECT stage,COUNT(*) AS count FROM delivery_workflows WHERE tenant_id=? GROUP BY stage').bind(tenant),
      db.prepare(`SELECT id,kind,title,state,due_date FROM workspace_records WHERE tenant_id=?
        AND kind IN ('subscription','renewal','support') AND state<>'closed' AND due_date<=date('now','+30 days')
        ORDER BY due_date,id LIMIT 50`).bind(tenant),
    ]);
    let providers = [], snapshots = [], usage = [];
    if (tenant === 'prime8pixels') {
      const summary = await db.batch([
        db.prepare("SELECT provider,last_status,checked_at,next_attempt FROM discovery_health WHERE provider!='scheduled-refresh' ORDER BY provider").bind(),
        db.prepare('SELECT category,kind,fetched_at FROM discovery_snapshots ORDER BY kind,category'),
        db.prepare(`SELECT scope,hits FROM quota WHERE bucket=? AND scope IN
          ('audit','prime','discover','conversions','privacy','prime-model','pagespeed')`).bind(Math.floor(Date.now()/86400000)*86400),
      ]);
      providers = summary[0].results;
      snapshots = summary[1].results;
      usage = summary[2].results;
    }
    return json({ role: 'operator', records: records.results.map(({tenant_id, ...record}) => record), events: events.results,
      totals: Object.fromEntries(money.results.map(row => [row.kind, row.total])),
      prospects: prospects.results[0].count, projects: projects.results[0].count,
      conversion: conversion.results, workflow: workflow.results, pipeline:pipeline.results, serviceDue:serviceDue.results, providers, snapshots, usage });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!ready(env)) return json({ error: 'unavailable' }, 503);
  const db = env.STUDIO_DB;
  const data = await readJson(request, 6500);
  const title = typeof data?.title === 'string' ? data.title.trim() : '';
  const description = typeof data?.description === 'string' ? data.description.trim() : '';
  const date = data?.dueDate || null;
  const parsed = date && new Date(date);
  if (!kinds.includes(data?.kind) || !['open','active','closed'].includes(data.state) || !title || title.length > 100 ||
      description.length > 1500 || !Number.isSafeInteger(data.amount) || data.amount < 0 || data.amount > 10000000000 ||
      (data.amount && !moneyKinds.includes(data.kind)) ||
      (date && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(+parsed) || parsed.toISOString().slice(0,10) !== date)) ||
      (data.visible === true && !customerKinds.includes(data.kind))) return json({ error: 'invalid' }, 400);
  try {
    const actor = await identity(request, db);
    if (!actor) return json({ error: 'authentication required' }, 401);
    const tenant = actor.tenant_id;
    const now = Math.floor(Date.now()/1000);
    if (actor.role !== 'operator') {
      if (data.action!=='request-support' || data.kind!=='support' || data.state!=='open' || data.id!==undefined ||
          data.visible!==true || data.amount!==0 || date || !description) return json({error:'operator required'},403);
      if (!await takeQuota(db,'portal-support',now,200,86400,tenant,env.QUOTA_SECRET,5)) return json({error:'quota'},429);
    }
    const visible = Number(data.visible === true);
    const updating = data.id !== undefined;
    if (updating && (typeof data.id !== 'string' || !/^[0-9a-f-]{36}$/.test(data.id) ||
        !Number.isSafeInteger(data.version) || data.version < 1)) return json({ error: 'invalid revision' }, 400);
    const id = updating ? data.id : crypto.randomUUID();
    const version = updating ? data.version + 1 : 1;
    const change = updating ? db.prepare(`
      UPDATE workspace_records SET title=?,state=?,description=?,amount_cents=?,due_date=?,customer_visible=?,version=?,updated_at=?
      WHERE id=? AND tenant_id=? AND kind=? AND version=?
      AND NOT EXISTS (SELECT 1 FROM service_schedules WHERE id=workspace_records.id) RETURNING id
    `).bind(title,data.state,description,data.amount,date,visible,version,now,id,tenant,data.kind,data.version) :
      db.prepare('INSERT INTO workspace_records VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
        .bind(id,tenant,data.kind,title,data.state,description,data.amount,date,visible,version,now);
    const [result] = await db.batch([change, db.prepare(`
      INSERT INTO workspace_events SELECT ?,?,?,?,?,?,? WHERE changes()=1
    `).bind(crypto.randomUUID(),tenant,id,data.kind,updating?'update':'create',version,now)]);
    return result.results.length ? json({ id, version }, updating ? 200 : 201) : json({ error: 'stale or unavailable' }, 409);
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
