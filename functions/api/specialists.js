import { digest,json,readJson,takeQuota } from '../lib/http.mjs';
import { publicUrl } from './audit.js';
import { specialists,robotOwnUrl,certificationActive } from '../lib/specialist-catalog.mjs';
import { runSpecialist } from '../lib/specialist-worker.mjs';

const enabled = env => env.SPECIALISTS_ENABLED==='true' && env.STUDIO_DB && env.QUOTA_SECRET;
async function operator(request,db,now) {
  const token=request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256=? AND role='operator' AND expires_at>?")
    .bind(await digest(token),now).first();
}
const uid=/^[0-9a-f-]{36}$/;
export async function onRequestGet({request,env}) {
  if (!enabled(env)) return json({error:'unavailable'},503);
  try {
    const db=env.STUDIO_DB;
    const actor=await operator(request,db,Math.floor(Date.now()/1000));
    if (!actor) return json({error:'operator required'},401);
    const [jobs,events]=await db.batch([
      db.prepare(`SELECT id,workflow_id,specialist,module,state,language,source,result,failure,created_at,updated_at
        FROM specialist_jobs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 60`).bind(actor.tenant_id),
      db.prepare(`SELECT e.job_id,e.state,e.actor,e.occurred_at FROM specialist_events e
        JOIN specialist_jobs j ON e.job_id=j.id WHERE j.tenant_id=? ORDER BY e.occurred_at DESC LIMIT 150`).bind(actor.tenant_id),
    ]);
    return json({ specialists:Object.fromEntries(Object.entries(specialists).map(([key,[module,mode]])=>[key,{module,mode}])),
      jobs:jobs.results,events:events.results });
  } catch { return json({error:'unavailable'},503); }
}
export async function onRequestPost({request,env}) {
  if (!enabled(env)) return json({error:'unavailable'},503);
  const data=await readJson(request,4000);
  if (!['queue','run','accept','cancel'].includes(data?.action)) return json({error:'invalid action'},400);
  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);
  try {
    const actor=await operator(request,db,now);
    if (!actor) return json({error:'operator required'},401);
    const tenant=actor.tenant_id;
    if (data.action==='run') {
      if (!await takeQuota(db,'specialist-run',now,40,86400,'specialist:'+tenant,env.QUOTA_SECRET,certificationActive(env,tenant,now)?26:12)) return json({error:'quota'},429);
      return json(await runSpecialist(env,new URL(request.url).origin,tenant));
    }
    if (data.action==='queue') {
      if (!Object.hasOwn(specialists,data.specialist) || !['en','af'].includes(data.language)) return json({error:'invalid input'},400);
      const [module,mode]=specialists[data.specialist];
      const notes=typeof data.notes==='string'?data.notes.trim():'';
      const source=data.source?publicUrl(data.source):null;
      if ((data.source && !source) || (mode==='audit' && !robotOwnUrl(source)) ||
          (mode==='groq' && (data.publicConsent!==true || notes.length<12 ||
            /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b(?:password|api[_ -]?key|bearer)\s*[:=]/i.test(notes))) ||
          (data.specialist==='competitor_research' && !source) ||
          (mode==='discovery' && !['food','beauty','accommodation'].includes(notes.toLowerCase())) ||
          notes.length>400 || (notes+'\n'+(source?.href??'')).length>750 ||
          (['qualification','verification'].includes(mode) && !data.workflow)) return json({error:'invalid evidence'},400);
      const link=data.workflow||null;
      if (link && (typeof link!=='string' || !uid.test(link) ||
          !await db.prepare('SELECT id FROM delivery_workflows WHERE id=? AND tenant_id=?').bind(link,tenant).first())) {
        return json({error:'workflow unavailable'},404);
      }
      const id=crypto.randomUUID();
      const [change]=await db.batch([
        db.prepare(`INSERT INTO specialist_jobs (id,tenant_id,workflow_id,specialist,module,state,language,notes,source,created_at,updated_at)
          SELECT ?,?,?,?,?,'queued',?,?,?,?,? WHERE
          (SELECT COUNT(*) FROM specialist_jobs WHERE tenant_id=? AND created_at>=?) < 24 RETURNING id`)
          .bind(id,tenant,link,data.specialist,module,data.language,notes,source?.href??null,now,now,tenant,now-86400),
        db.prepare("INSERT INTO specialist_events SELECT ?,?,'queued','operator',? WHERE changes()=1")
          .bind(crypto.randomUUID(),id,now),
      ]);
      return change.results.length?json({id,state:'queued'},201):json({error:'daily queue limit'},429);
    }
    if (typeof data.id!=='string'||!uid.test(data.id)) return json({error:'invalid job'},400);
    const accept=data.action==='accept';
    const state=accept?'accepted':'cancelled';
    const rows=await db.batch([
      db.prepare(`
        UPDATE specialist_jobs
        SET state=?,updated_at=?
        WHERE id=? AND tenant_id=? AND state=?
        AND (
          ?=0
          OR NOT EXISTS (
            SELECT 1
            FROM orchestration_tasks t
            WHERE t.specialist_job_id=specialist_jobs.id
          )
          OR (
            ?=1
            AND specialist_jobs.result IS NOT NULL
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
                AND t.state IN ('queued','running','review')
                AND r.state IN ('pending','running','review')
                AND e.state='approved'
                AND e.approved_by IS NOT NULL
                AND e.approved_at<=?
                AND e.approved_at>=?
                AND e.expires_at>?
                AND e.notes=specialist_jobs.notes
                AND e.source IS specialist_jobs.source
                AND (
                  t.mode!='groq'
                  OR e.public_consent=1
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
        RETURNING id
      `).bind(
        state,now,data.id,tenant,
        accept?'review':'queued',
        accept?1:0,
        env.ORCHESTRATION_ENABLED==='true' &&
        env.ORCHESTRATION_PAUSED!=='true'?1:0,
        now,now-7*86400,now,now,now-7*86400,now
      ),
      db.prepare("INSERT INTO specialist_events SELECT ?,?,?,'operator',? WHERE changes()=1")
        .bind(crypto.randomUUID(),data.id,state,now),
    ]);
    return rows[0].results.length?json({id:data.id,state}):json({error:'job unavailable or state changed'},409);
  } catch { return json({error:'unavailable'},503); }
}
