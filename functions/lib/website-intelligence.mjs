import {
 buildWebsiteSpecification
} from './website-specification.mjs';

import {
 specialists
} from './specialist-catalog.mjs';

export async function assembleWebsiteIntelligence(
 db,tenant,runId
) {
 const now=Math.floor(Date.now()/1000);

 const business=await db.prepare(`
  SELECT
   c.title,c.category,c.town,
   r.id AS run_id,r.language,r.state
  FROM orchestration_runs r
  JOIN commercial_candidates c
   ON c.id=r.candidate_id
   AND c.tenant_id=r.tenant_id
   AND c.workflow_id=r.workflow_id
  WHERE r.tenant_id=? AND r.id=?
 `).bind(tenant,runId).first();

 if(!business) {
  throw Error('run-not-found');
 }

 if(business.state!=='completed') {
  throw Error('run-not-completed');
 }

 const response=await db.prepare(`
  SELECT
   t.specialist,
   j.state,
   j.result
  FROM orchestration_tasks t
  JOIN orchestration_authorized_dependencies a
   ON a.task_id=t.id
   AND a.tenant_id=t.tenant_id
   AND a.run_id=t.run_id
  JOIN specialist_jobs j
   ON j.id=a.specialist_job_id
   AND j.tenant_id=t.tenant_id
  WHERE t.tenant_id=? AND t.run_id=?
   AND a.approved_at<=?
   AND a.approved_at>=?
   AND a.expires_at>?
   AND EXISTS (
    SELECT 1
    FROM orchestration_completion_candidates c
    WHERE c.tenant_id=t.tenant_id
    AND c.run_id=t.run_id
   )
 `).bind(
  tenant,runId,
  now,now-604800,now
 ).all();

 const results=response.results || [];

 const expected=Object.keys(specialists);
 const actual=new Set(
  results.map(x=>x.specialist)
 );

 if(
  results.length!==expected.length ||
  actual.size!==expected.length ||
  !expected.every(x=>actual.has(x))
 ) {
  throw Error('specialist-authorization-incomplete');
 }

 const plan=buildWebsiteSpecification(
  business,results,business.language
 );

 return {
  runId,
  assembledAt:new Date().toISOString(),
  ...plan,
  privateOnly:true,
  publicationEnabled:false,
  outboundEnabled:false
 };
}
