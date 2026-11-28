export async function authorizeDependencies(
 db,tenant,runId,taskId,now
) {
 const result=await db.prepare(`
  SELECT t.id
  FROM orchestration_tasks t
  JOIN orchestration_runs r
   ON r.id=t.run_id
   AND r.tenant_id=t.tenant_id
  WHERE t.id=?
   AND t.tenant_id=?
   AND t.run_id=?
   AND r.state IN (
    'pending','running','review'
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
 `).bind(
  taskId,tenant,runId,
  now,now-7*86400,now
 ).first();

 return Boolean(result);
}

// Only structured, non-identifying proof fields cross the inference boundary.
export async function loadApprovedProofContext(db, tenant, jobId, now) {
 const {results} = await db.prepare(`
  SELECT p.specialist,j.result
  FROM orchestration_tasks t
  JOIN orchestration_dependency_ancestry a
    ON a.tenant_id=t.tenant_id AND a.run_id=t.run_id AND a.task_id=t.id
  JOIN orchestration_authorized_dependencies p
    ON p.tenant_id=a.tenant_id AND p.run_id=a.run_id AND p.specialist=a.ancestor
  JOIN specialist_jobs j ON j.tenant_id=p.tenant_id AND j.id=p.specialist_job_id
  WHERE t.tenant_id=? AND t.specialist_job_id=?
   AND p.approved_at BETWEEN ? AND ? AND p.expires_at>?
   AND p.specialist IN ('business_discovery','lead_verification','opportunity_scoring',
    'website_diagnostics','accessibility','performance_optimization','security_review','quality_assurance')
  ORDER BY p.specialist
  LIMIT 8
 `).bind(tenant,jobId,now-604800,now,now).all();

 return (results ?? []).flatMap(({specialist,result}) => {
  let proof;
  try { proof=JSON.parse(result); } catch { return []; }
  const bounded = (value,max) => Number.isInteger(value) && value>=0 && value<=max;
  if (specialist==='opportunity_scoring' && proof?.type==='recorded-qualification' &&
      bounded(proof.score,100)) return [{specialist,score:proof.score}];
  if (specialist==='business_discovery' && proof?.type==='source-snapshot' &&
      Array.isArray(proof.entries)) return [{specialist,sampleSize:Math.min(proof.entries.length,10)}];
  if (specialist==='lead_verification' && proof?.type==='operator-evidence') {
   return [{specialist,operatorEvidenceRecorded:true}];
  }
  if (proof?.type==='measurement' && bounded(proof.status,599) && proof.status>=100) {
   const metric={specialist,status:proof.status};
   if (bounded(proof.headerMs,30_000)) metric.headerMs=proof.headerMs;
   const csp=proof.headers?.['content-security-policy'];
   if (typeof csp==='boolean') metric.contentSecurityPolicyPresent=csp;
   return [metric];
  }
  return [];
 });
}
