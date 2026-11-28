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
