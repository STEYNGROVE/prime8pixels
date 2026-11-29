import { loadSpecialistBusinessContext } from './business-facts.mjs';
import { onRequestPost as infer } from '../api/prime.js';
import { auditOwn, publicUrl } from '../api/audit.js';
import { loadApprovedProofContext } from './orchestration-dependencies.mjs';
import { specialists, robotOwnUrl, certificationActive } from './specialist-catalog.mjs';

import {
  authorizeSpecialistExecution
} from './orchestration-worker-guard.mjs';

async function product(job, env, origin) {
  if (!await authorizeSpecialistExecution(
    env,job
  )) {
    throw Error('orchestration-approval-denied');
  }

  const [module, mode, instruction] = specialists[job.specialist];
  const db = env.STUDIO_DB;
  if (mode === 'audit') {
    const url = publicUrl(job.source);
    if (!robotOwnUrl(url)) throw Error('source-denied');
    const measured = await auditOwn(url);
    return { type:'measurement', status:measured.status, url:measured.url, headerMs:measured.headerMs,
      headers:measured.headers, html:measured.html, links:measured.links };
  }
  if (mode === 'qualification') {
    const row = await db.prepare('SELECT stage,score,updated_at FROM delivery_workflows WHERE id=? AND tenant_id=?')
      .bind(job.workflow_id,job.tenant_id).first();
    if (!row || !Number.isInteger(row.score)) throw Error('workflow-not-qualified');
    return { type:'recorded-qualification', ...row };
  }
  if (mode === 'verification') {
    const row = job.workflow_id && await db.prepare(`SELECT e.evidence,e.occurred_at FROM delivery_events e
      JOIN delivery_workflows w ON w.id=e.workflow_id WHERE e.workflow_id=? AND w.tenant_id=? AND e.task='verify-source'
      ORDER BY e.version DESC LIMIT 1`).bind(job.workflow_id,job.tenant_id).first();
    if (!row?.evidence) throw Error('workflow-not-verified');
    return { type:'operator-evidence',source:job.source,verification:JSON.parse(row.evidence),checkedAt:row.occurred_at };
  }
  if (mode === 'discovery') {
    const category = job.notes.trim().toLowerCase();
    if (!['food','beauty','accommodation'].includes(category)) throw Error('category-denied');
    const now=Math.floor(Date.now()/1000);
    const row = await db.prepare(`SELECT kind,fetched_at,payload FROM discovery_snapshots WHERE category=? AND
      ((kind='provider' AND fetched_at>=?) OR (kind='regional' AND fetched_at>=?))
      ORDER BY fetched_at DESC LIMIT 1`).bind(category,now-7*86400,now-30*86400).first();
    if (!row) throw Error('snapshot-unavailable');
    const snapshot=JSON.parse(row.payload);
    return {type:'source-snapshot',kind:row.kind,source:snapshot.sourceUrl,verifiedAt:snapshot.verifiedAt,
      entries:snapshot.entries.slice(0,10).map(({name,source,websiteListed})=>({name,source,websiteListed}))};
  }
  const task = {quote:'proposal',portal:'support',growth:'growth',social:'content',industry:'concept',launchpad:'project'}[module] || 'advice';
  const request = new Request(origin+'/api/prime',{
    method:'POST', headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'specialist:'+job.tenant_id},
    body:JSON.stringify({task,consent:true,format:'structured',lang:job.language,
      prompt:job.notes + (job.source ? '\nReference URL (not fetched): '+job.source : '')}),
  });
  const now = Math.floor(Date.now()/1000);
  const proofContext = await loadApprovedProofContext(db,job.tenant_id,job.id,now);
  const businessContext=await loadSpecialistBusinessContext(db,job.tenant_id,job.workflow_id,job.language);
  const result=await infer({request,env,specialty:instruction,proofContext,businessContext,
    internalDailyLimit:certificationActive(env,job.tenant_id,now)?17:undefined});
  if (!result.ok) throw Error(result.status===429?'provider-quota':'provider-unavailable');
  const body=await result.json();
  return {type:'groq-draft',draft:body.draft,usage:body.usage};
}
const failures = new Set(['source-denied','workflow-not-qualified','workflow-not-verified','category-denied','snapshot-unavailable','provider-quota','provider-unavailable',
  'orchestration-approval-denied']);

export async function runSpecialist(env,origin,tenant=null) {
  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);
  const lease=crypto.randomUUID();
  const claim=await db.batch([
    db.prepare(`INSERT INTO specialist_events SELECT id || ':expired',id,'failed','worker',?
      FROM specialist_jobs WHERE state='running' AND lease_until<=? AND (? IS NULL OR tenant_id=?)
      ORDER BY lease_until LIMIT 20 ON CONFLICT DO NOTHING`).bind(now,now,tenant,tenant),
    db.prepare(`UPDATE specialist_jobs SET state='failed',lease=NULL,lease_until=NULL,
      failure='lease-expired',updated_at=? WHERE id IN (SELECT id FROM specialist_jobs
        WHERE state='running' AND lease_until<=? AND (? IS NULL OR tenant_id=?) ORDER BY lease_until LIMIT 20)`).bind(now,now,tenant,tenant),
    db.prepare(`UPDATE specialist_jobs SET state='running',lease=?,lease_until=?,updated_at=?
      WHERE id=(SELECT id FROM specialist_jobs WHERE state='queued' AND (? IS NULL OR tenant_id=?)
      AND (? IS NOT NULL OR tenant_id NOT LIKE 'qa-certification-%')
        AND (
          NOT EXISTS (
            SELECT 1
            FROM orchestration_tasks t
            WHERE t.specialist_job_id=specialist_jobs.id
          )
          OR (
            ?=1
            AND EXISTS (
              SELECT 1
              FROM orchestration_tasks t
              JOIN orchestration_runs r
                ON r.id=t.run_id
                AND r.tenant_id=t.tenant_id
              WHERE t.specialist_job_id=specialist_jobs.id
                AND t.tenant_id=specialist_jobs.tenant_id
                AND t.specialist=specialist_jobs.specialist
                AND r.workflow_id=specialist_jobs.workflow_id
                AND t.state='queued'
                AND r.state IN (
                  'pending','running','review'
                )
            )
          )
        )
        ORDER BY created_at,id LIMIT 1) AND state='queued' RETURNING *`).bind(
          lease,now+90,now,tenant,tenant,tenant,
          env.ORCHESTRATION_ENABLED==='true' &&
          env.ORCHESTRATION_PAUSED!=='true' ? 1 : 0
        ),
    db.prepare(`INSERT INTO specialist_events SELECT ?,id,'running','worker',? FROM specialist_jobs WHERE lease=?`)
      .bind(crypto.randomUUID(),now,lease),
  ]);
  const job=claim[2].results[0];
  if (!job) return { state:'idle' };
  let result;
  let failure;
  try { result=await product(job,env,origin); }
  catch(error) { failure=failures.has(error.message)?error.message:'execution-failed'; }
  const orchestrationAllowed =
    env.ORCHESTRATION_ENABLED==='true' &&
    env.ORCHESTRATION_PAUSED!=='true';

  const state=failure?'failed':'review';
  const end=Math.floor(Date.now()/1000);
  const [write]=await db.batch([
    db.prepare(`UPDATE specialist_jobs SET state=?,result=?,failure=?,lease=NULL,lease_until=NULL,updated_at=?
      WHERE id=? AND lease=?
        AND state='running'
        AND lease_until>?
        AND (
          NOT EXISTS (
            SELECT 1 FROM orchestration_tasks t
            WHERE t.specialist_job_id=specialist_jobs.id
          )
          OR (
            ?=1
            AND EXISTS (
              SELECT 1
              FROM orchestration_tasks t
              JOIN orchestration_runs r
                ON r.id=t.run_id
                AND r.tenant_id=t.tenant_id
              JOIN orchestration_evidence e
                ON e.run_id=r.id
                AND e.tenant_id=r.tenant_id
                AND e.specialist=t.specialist
              WHERE t.specialist_job_id=specialist_jobs.id
                AND t.tenant_id=specialist_jobs.tenant_id
                AND t.specialist=specialist_jobs.specialist
                AND r.workflow_id=specialist_jobs.workflow_id
                AND t.state IN ('queued','running')
                AND r.state IN (
                  'pending','running','review'
                )
                AND e.state='approved'
                AND e.approved_by IS NOT NULL
                AND e.approved_at<=?
                AND e.approved_at>=?
                AND e.expires_at>?
                AND e.notes=specialist_jobs.notes
                AND e.source IS specialist_jobs.source
                AND (
                  ?=0 OR e.public_consent=1
                )
    AND NOT EXISTS (
      SELECT 1
      FROM orchestration_dependency_ancestry a
      WHERE a.tenant_id=t.tenant_id
        AND a.run_id=t.run_id
        AND a.task_id=t.id
        AND NOT EXISTS (
          SELECT 1
          FROM orchestration_authorized_dependencies p
          WHERE p.tenant_id=a.tenant_id
            AND p.run_id=a.run_id
            AND p.specialist=a.ancestor
            AND p.approved_at<=?
            AND p.approved_at>=?
            AND p.expires_at>?
        )
    )

            )
          )
        )
        RETURNING id`)
      .bind(state,result?JSON.stringify(result):null,failure??null,end,job.id,lease,end,
          orchestrationAllowed?1:0,
          end,end-7*86400,end,
          specialists[job.specialist]?.[1]==='groq'?1:0,end,end-7*86400,end
        ),
    db.prepare('INSERT INTO specialist_events SELECT ?,?,?,\'worker\',? WHERE changes()=1')
      .bind(crypto.randomUUID(),job.id,state,end),
  ]);
  if(write.results.length){
    return {state,id:job.id};
  }

  // Discard results when authorization has changed.
  // Never overwrite a job owned by another worker.

  const [discarded]=await db.batch([
    db.prepare(`
      UPDATE specialist_jobs
      SET state='failed',
          result=NULL,
          failure='authorization-or-lease-changed',
          lease=NULL,
          lease_until=NULL,
          updated_at=?
      WHERE id=? AND lease=?
        AND state='running'
        AND lease_until>?
      RETURNING id
    `).bind(end,job.id,lease,end),

    db.prepare(`
      INSERT INTO specialist_events
      SELECT ?,?,'failed','worker',?
      WHERE changes()=1
    `).bind(crypto.randomUUID(),job.id,end)
  ]);

  return {
    state:discarded.results.length
      ? 'authorization-blocked'
      : 'lease-lost',
    id:job.id
  };
}
