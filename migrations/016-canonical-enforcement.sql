DROP VIEW orchestration_dependency_ancestry;

CREATE VIEW orchestration_dependency_ancestry AS

SELECT
 t.tenant_id,
 t.run_id,
 t.id AS task_id,
 a.ancestor
FROM orchestration_tasks t
JOIN orchestration_canonical_ancestry a
 ON a.specialist=t.specialist

UNION

SELECT
 t.tenant_id,
 t.run_id,
 t.id AS task_id,
 '__invalid_canonical_graph__' AS ancestor
FROM orchestration_tasks t
WHERE EXISTS (
 SELECT 1
 FROM orchestration_graph_violations v
 WHERE v.tenant_id=t.tenant_id
 AND v.run_id=t.run_id
);


CREATE TRIGGER orchestration_canonical_specialists_deny_insert
BEFORE INSERT ON orchestration_canonical_specialists
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_canonical_specialists_deny_update
BEFORE UPDATE ON orchestration_canonical_specialists
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_canonical_specialists_deny_delete
BEFORE DELETE ON orchestration_canonical_specialists
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_canonical_edges_deny_insert
BEFORE INSERT ON orchestration_canonical_edges
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_canonical_edges_deny_update
BEFORE UPDATE ON orchestration_canonical_edges
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_canonical_edges_deny_delete
BEFORE DELETE ON orchestration_canonical_edges
BEGIN
 SELECT RAISE(
  ABORT,
  'canonical-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_task_graph_immutable
BEFORE UPDATE OF
 tenant_id,
 run_id,
 specialist,
 dependencies_json
ON orchestration_tasks
WHEN
 NEW.tenant_id IS NOT OLD.tenant_id
 OR NEW.run_id IS NOT OLD.run_id
 OR NEW.specialist IS NOT OLD.specialist
 OR NEW.dependencies_json IS NOT OLD.dependencies_json
BEGIN
 SELECT RAISE(
  ABORT,
  'task-graph-is-immutable'
 );
END;

CREATE TRIGGER orchestration_task_graph_insert
BEFORE INSERT ON orchestration_tasks
BEGIN

 SELECT CASE
 WHEN NOT EXISTS (
  SELECT 1
  FROM orchestration_canonical_specialists c
  WHERE c.specialist=NEW.specialist
 )
 THEN RAISE(
  ABORT,'unknown-canonical-specialist'
 )
 END;

 SELECT CASE
 WHEN json_valid(NEW.dependencies_json)=0
 THEN RAISE(
  ABORT,'invalid-dependency-json'
 )
 END;

 SELECT CASE
 WHEN json_type(NEW.dependencies_json)<>'array'
 THEN RAISE(
  ABORT,'invalid-dependency-array'
 )
 END;

 SELECT CASE
 WHEN EXISTS (
  SELECT 1
  FROM json_each(NEW.dependencies_json) d
  WHERE d.type<>'text'
  OR NOT EXISTS (
   SELECT 1
   FROM orchestration_canonical_edges e
   WHERE e.specialist=NEW.specialist
   AND e.dependency=d.value
  )
 )
 THEN RAISE(
  ABORT,'unexpected-canonical-dependency'
 )
 END;

 SELECT CASE
 WHEN (
  SELECT COUNT(*)
  FROM json_each(NEW.dependencies_json)
 )<>(
  SELECT COUNT(*)
  FROM orchestration_canonical_edges e
  WHERE e.specialist=NEW.specialist
 )
 THEN RAISE(
  ABORT,'canonical-dependency-count-mismatch'
 )
 END;

 SELECT CASE
 WHEN EXISTS (
  SELECT 1
  FROM orchestration_canonical_edges e
  WHERE e.specialist=NEW.specialist
  AND NOT EXISTS (
   SELECT 1
   FROM json_each(NEW.dependencies_json) d
   WHERE d.value=e.dependency
  )
 )
 THEN RAISE(
  ABORT,'missing-canonical-dependency'
 )
 END;

END;
