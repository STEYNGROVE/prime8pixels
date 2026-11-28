import { validateHandoff } from './orchestration-handoff.mjs';

export async function renewApproval(
 env,
 tenant,
 runId,
 evidenceId,
 confirmation,
 now=Math.floor(Date.now()/1000)
){

 const response=(state)=>({
  state,
  outboundEnabled:false,
  financialTransactions:false,
  automaticPublication:false
 });

 if(
  env.ORCHESTRATION_ENABLED!=='true' ||
  env.ORCHESTRATION_PAUSED==='true' ||
  !env.STUDIO_DB
 ){
  return response('disabled');
 }

 if(
  confirmation?.confirmed!==true ||
  confirmation?.evidenceReconfirmed!==true
 ){
  return response('confirmation-required');
 }

 const db=env.STUDIO_DB;

 const evidence=await db.prepare(`
  SELECT e.*,t.state AS task_state
  FROM orchestration_evidence e

  JOIN orchestration_runs r
   ON r.id=e.run_id
   AND r.tenant_id=e.tenant_id

  JOIN orchestration_tasks t
   ON t.run_id=e.run_id
   AND t.tenant_id=e.tenant_id
   AND t.specialist=e.specialist

  WHERE e.id=?
   AND e.tenant_id=?
   AND e.run_id=?
   AND r.state IN (
    'pending','running','review','paused'
   )
 `).bind(
  evidenceId,tenant,runId
 ).first();

 if(!evidence){
  return response('not-found');
 }

 if(evidence.state!=='approved'){
  return response('approval-not-renewable');
 }

 if(!evidence.approved_by){
  return response('invalid-original-approval');
 }

 if(
  !['pending','accepted','review']
   .includes(evidence.task_state)
 ){
  return response('task-not-renewable');
 }

 const validated=validateHandoff(
  evidence.specialist,
  {
   notes:evidence.notes,
   source:evidence.source,
   publicConsent:evidence.public_consent===1
  }
 );

 if(!validated){
  return response('invalid-evidence');
 }

 if(
  validated.mode==='groq' &&
  (
   evidence.public_consent!==1 ||
   confirmation.publicConsent!==true
  )
 ){
  return response('consent-required');
 }


 if(
  evidence.approved_at>now
 ){
  return response('invalid-original-approval');
 }

 if(
  evidence.approved_at>=now-604800 &&
  evidence.expires_at>now
 ){
  return response('already-valid');
 }

 const expires=now+604800;

 const results=await db.batch([

  db.prepare(`
   UPDATE orchestration_evidence

   SET approved_at=?,
       expires_at=?,
       approved_by='operator',
       updated_at=?

   WHERE id=?
    AND tenant_id=?
    AND run_id=?
    AND state='approved'
    AND approved_at=?
    AND expires_at=?
    AND updated_at=?
    AND approved_at<=?
    AND (
     expires_at<=?
     OR approved_at<?
    )

    AND notes=?
    AND source IS ?
    AND public_consent=?

    AND EXISTS (
     SELECT 1
     FROM orchestration_runs r
     JOIN orchestration_tasks t
      ON t.run_id=r.id
      AND t.tenant_id=r.tenant_id

     WHERE r.id=?
      AND r.tenant_id=?
      AND t.specialist=?
      AND t.state IN (
       'pending','accepted','review'
      )
      AND r.state IN (
       'pending','running','review','paused'
      )
    )

   RETURNING id

  `).bind(
   now,expires,now,
   evidenceId,tenant,runId,
   evidence.approved_at,
   evidence.expires_at,
   evidence.updated_at,
   now,now,now-604800,

   evidence.notes,
   evidence.source,
   evidence.public_consent,
   runId,tenant,evidence.specialist
  ),

  db.prepare(`
   INSERT INTO orchestration_events (
    id,tenant_id,run_id,
    action,actor,detail,occurred_at
   )

   SELECT ?,?,?,
    'evidence-renewed',
    'operator',?,?

   WHERE changes()=1

  `).bind(
   crypto.randomUUID(),
   tenant,
   runId,
   JSON.stringify({
    evidenceId,
    previousApproval:evidence.approved_at,
    previousExpiry:evidence.expires_at,
    renewedAt:now,
    expiresAt:expires
   }),
   now
  )

 ]);

 if(!results[0]?.results?.length){
  return response('conflict');
 }

 return {
  ...response('renewed'),
  evidenceId,
  approvedAt:now,
  expiresAt:expires
 };
}
