CREATE TABLE orchestration_canonical_specialists (
 specialist TEXT PRIMARY KEY
);

CREATE TABLE orchestration_canonical_edges (
 specialist TEXT NOT NULL,
 dependency TEXT NOT NULL,
 PRIMARY KEY(specialist,dependency),
 FOREIGN KEY(specialist)
 REFERENCES orchestration_canonical_specialists(specialist),
 FOREIGN KEY(dependency)
 REFERENCES orchestration_canonical_specialists(specialist),
 CHECK(specialist<>dependency)
);
INSERT INTO orchestration_canonical_specialists VALUES ('business_discovery');
INSERT INTO orchestration_canonical_specialists VALUES ('lead_verification');
INSERT INTO orchestration_canonical_specialists VALUES ('opportunity_scoring');
INSERT INTO orchestration_canonical_specialists VALUES ('website_diagnostics');
INSERT INTO orchestration_canonical_specialists VALUES ('competitor_research');
INSERT INTO orchestration_canonical_specialists VALUES ('website_architecture');
INSERT INTO orchestration_canonical_specialists VALUES ('brand_development');
INSERT INTO orchestration_canonical_specialists VALUES ('ui_ux_design');
INSERT INTO orchestration_canonical_specialists VALUES ('copywriting');
INSERT INTO orchestration_canonical_specialists VALUES ('frontend_engineering');
INSERT INTO orchestration_canonical_specialists VALUES ('backend_engineering');
INSERT INTO orchestration_canonical_specialists VALUES ('seo_optimization');
INSERT INTO orchestration_canonical_specialists VALUES ('accessibility');
INSERT INTO orchestration_canonical_specialists VALUES ('performance_optimization');
INSERT INTO orchestration_canonical_specialists VALUES ('security_review');
INSERT INTO orchestration_canonical_specialists VALUES ('quality_assurance');
INSERT INTO orchestration_canonical_specialists VALUES ('marketing_content');
INSERT INTO orchestration_canonical_specialists VALUES ('growth_strategy');
INSERT INTO orchestration_canonical_specialists VALUES ('sales_proposals');
INSERT INTO orchestration_canonical_specialists VALUES ('project_management');
INSERT INTO orchestration_canonical_specialists VALUES ('customer_support');
INSERT INTO orchestration_canonical_edges VALUES ('lead_verification','business_discovery');
INSERT INTO orchestration_canonical_edges VALUES ('opportunity_scoring','lead_verification');
INSERT INTO orchestration_canonical_edges VALUES ('website_diagnostics','opportunity_scoring');
INSERT INTO orchestration_canonical_edges VALUES ('competitor_research','opportunity_scoring');
INSERT INTO orchestration_canonical_edges VALUES ('website_architecture','competitor_research');
INSERT INTO orchestration_canonical_edges VALUES ('brand_development','competitor_research');
INSERT INTO orchestration_canonical_edges VALUES ('ui_ux_design','website_architecture');
INSERT INTO orchestration_canonical_edges VALUES ('ui_ux_design','brand_development');
INSERT INTO orchestration_canonical_edges VALUES ('copywriting','brand_development');
INSERT INTO orchestration_canonical_edges VALUES ('copywriting','website_architecture');
INSERT INTO orchestration_canonical_edges VALUES ('frontend_engineering','ui_ux_design');
INSERT INTO orchestration_canonical_edges VALUES ('frontend_engineering','copywriting');
INSERT INTO orchestration_canonical_edges VALUES ('backend_engineering','website_architecture');
INSERT INTO orchestration_canonical_edges VALUES ('seo_optimization','copywriting');
INSERT INTO orchestration_canonical_edges VALUES ('seo_optimization','website_diagnostics');
INSERT INTO orchestration_canonical_edges VALUES ('accessibility','frontend_engineering');
INSERT INTO orchestration_canonical_edges VALUES ('performance_optimization','frontend_engineering');
INSERT INTO orchestration_canonical_edges VALUES ('security_review','backend_engineering');
INSERT INTO orchestration_canonical_edges VALUES ('quality_assurance','accessibility');
INSERT INTO orchestration_canonical_edges VALUES ('quality_assurance','performance_optimization');
INSERT INTO orchestration_canonical_edges VALUES ('quality_assurance','security_review');
INSERT INTO orchestration_canonical_edges VALUES ('quality_assurance','seo_optimization');
INSERT INTO orchestration_canonical_edges VALUES ('marketing_content','brand_development');
INSERT INTO orchestration_canonical_edges VALUES ('marketing_content','copywriting');
INSERT INTO orchestration_canonical_edges VALUES ('growth_strategy','marketing_content');
INSERT INTO orchestration_canonical_edges VALUES ('growth_strategy','competitor_research');
INSERT INTO orchestration_canonical_edges VALUES ('sales_proposals','quality_assurance');
INSERT INTO orchestration_canonical_edges VALUES ('sales_proposals','growth_strategy');
INSERT INTO orchestration_canonical_edges VALUES ('project_management','sales_proposals');
INSERT INTO orchestration_canonical_edges VALUES ('customer_support','project_management');


CREATE VIEW orchestration_canonical_ancestry AS
WITH RECURSIVE ancestry(specialist,ancestor) AS (
 SELECT specialist,dependency
 FROM orchestration_canonical_edges

 UNION

 SELECT a.specialist,e.dependency
 FROM ancestry a
 JOIN orchestration_canonical_edges e
 ON e.specialist=a.ancestor
)
SELECT specialist,ancestor
FROM ancestry;

CREATE VIEW orchestration_graph_task_violations AS

SELECT
 t.tenant_id,
 t.run_id,
 t.id AS task_id,
 'unknown-specialist' AS reason
FROM orchestration_tasks t
WHERE NOT EXISTS (
 SELECT 1
 FROM orchestration_canonical_specialists c
 WHERE c.specialist=t.specialist
)

UNION ALL

SELECT
 t.tenant_id,
 t.run_id,
 t.id,
 'invalid-dependency-json'
FROM orchestration_tasks t
WHERE CASE
 WHEN json_valid(t.dependencies_json)=0 THEN 1
 WHEN json_type(t.dependencies_json)<>'array' THEN 1
 ELSE 0
END=1

UNION ALL

SELECT
 t.tenant_id,
 t.run_id,
 t.id,
 'missing-canonical-dependency'
FROM orchestration_tasks t
JOIN orchestration_canonical_edges e
 ON e.specialist=t.specialist
WHERE NOT EXISTS (
 SELECT 1
 FROM json_each(
  CASE WHEN json_valid(t.dependencies_json)
  THEN t.dependencies_json ELSE '[]' END
 ) d
 WHERE d.value=e.dependency
)

UNION ALL

SELECT
 t.tenant_id,
 t.run_id,
 t.id,
 'unexpected-dependency'
FROM orchestration_tasks t
JOIN json_each(
 CASE WHEN json_valid(t.dependencies_json)
 THEN t.dependencies_json ELSE '[]' END
) d
WHERE NOT EXISTS (
 SELECT 1
 FROM orchestration_canonical_edges e
 WHERE e.specialist=t.specialist
 AND e.dependency=d.value
)

UNION ALL

SELECT
 t.tenant_id,
 t.run_id,
 t.id,
 'duplicate-dependency'
FROM orchestration_tasks t
WHERE (
 SELECT COUNT(*)
 FROM json_each(
  CASE WHEN json_valid(t.dependencies_json)
  THEN t.dependencies_json ELSE '[]' END
 )
)<>(
 SELECT COUNT(DISTINCT value)
 FROM json_each(
  CASE WHEN json_valid(t.dependencies_json)
  THEN t.dependencies_json ELSE '[]' END
 )
)
;

CREATE VIEW orchestration_graph_violations AS
SELECT tenant_id,run_id,task_id,reason
FROM orchestration_graph_task_violations

UNION ALL

SELECT
 r.tenant_id,
 r.id,
 NULL,
 'missing-specialist-task'
FROM orchestration_runs r
CROSS JOIN orchestration_canonical_specialists c
WHERE NOT EXISTS (
 SELECT 1
 FROM orchestration_tasks t
 WHERE t.tenant_id=r.tenant_id
 AND t.run_id=r.id
 AND t.specialist=c.specialist
);
