CREATE VIEW orchestration_dependency_ancestry AS
WITH RECURSIVE ancestry(
 tenant_id,
 run_id,
 task_id,
 ancestor
) AS (
 SELECT
  t.tenant_id,
  t.run_id,
  t.id,
  d.value
 FROM orchestration_tasks t
 JOIN json_each(t.dependencies_json) d
 UNION
 SELECT
  a.tenant_id,
  a.run_id,
  a.task_id,
  d.value
 FROM ancestry a
 JOIN orchestration_tasks p
  ON p.tenant_id=a.tenant_id
  AND p.run_id=a.run_id
  AND p.specialist=a.ancestor
 JOIN json_each(p.dependencies_json) d
)
SELECT tenant_id,run_id,task_id,ancestor
FROM ancestry;
