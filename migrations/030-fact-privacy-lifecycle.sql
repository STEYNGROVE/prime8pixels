CREATE TABLE fact_privacy_requests (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 fact_id TEXT NOT NULL REFERENCES business_fact_versions(id),
 replacement_id TEXT REFERENCES business_fact_versions(id),
 kind TEXT NOT NULL CHECK(kind IN ('correction','erasure')),
 state TEXT NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','approved','rejected','corrected','erasing','erased')),
 requested_by TEXT NOT NULL,
 requested_at INTEGER NOT NULL,
 decided_by TEXT,
 decided_at INTEGER,
 execute_after INTEGER,
 completed_at INTEGER,
 backup_expires_at INTEGER,
 UNIQUE(tenant_id,fact_id,kind)
);
CREATE INDEX fact_privacy_lookup ON fact_privacy_requests(fact_id,state);
CREATE INDEX website_specification_by_fact ON website_specifications(fact_id,tenant_id);

CREATE VIEW privacy_hidden_facts AS
SELECT tenant_id,fact_id FROM fact_privacy_requests WHERE state IN ('approved','corrected','erasing','erased');

CREATE TRIGGER fact_privacy_insert_guard BEFORE INSERT ON fact_privacy_requests
WHEN NEW.state NOT IN ('requested','approved')
 OR EXISTS (SELECT 1 FROM fact_privacy_requests WHERE id=NEW.id OR
  (tenant_id=NEW.tenant_id AND fact_id=NEW.fact_id AND kind=NEW.kind))
 OR NOT EXISTS (SELECT 1 FROM business_fact_versions WHERE id=NEW.fact_id AND tenant_id=NEW.tenant_id)
 OR (NEW.kind='correction' AND NOT EXISTS (
  SELECT 1 FROM business_fact_versions f JOIN business_fact_versions r
   ON r.candidate_id=f.candidate_id AND r.tenant_id=f.tenant_id
  WHERE f.id=NEW.fact_id AND r.id=NEW.replacement_id AND r.version>f.version AND r.state='approved'
   AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=r.id)))
 OR (NEW.kind='erasure' AND NEW.replacement_id IS NOT NULL)
 OR (NEW.state='approved' AND (NEW.kind<>'erasure' OR NEW.decided_by IS NULL OR NEW.execute_after IS NULL))
BEGIN SELECT RAISE(ABORT,'invalid privacy request'); END;

CREATE TRIGGER fact_privacy_lock BEFORE UPDATE OF id,tenant_id,fact_id,replacement_id,kind,requested_by,requested_at
ON fact_privacy_requests BEGIN SELECT RAISE(ABORT,'immutable privacy reference'); END;

CREATE TRIGGER fact_privacy_guard BEFORE UPDATE ON fact_privacy_requests
WHEN NOT (
 (OLD.state='requested' AND NEW.state='rejected' AND NEW.decided_by IS NOT NULL)
 OR (OLD.state='requested' AND OLD.kind='correction' AND NEW.state='corrected' AND NEW.decided_by IS NOT NULL
  AND EXISTS (SELECT 1 FROM business_fact_versions f WHERE f.id=OLD.replacement_id AND f.state='approved'
   AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=f.id)))
 OR (OLD.state='requested' AND OLD.kind='erasure' AND NEW.state='approved'
  AND NEW.decided_by IS NOT NULL AND NEW.execute_after>=unixepoch())
 OR (OLD.state='approved' AND NEW.state='erasing' AND OLD.execute_after<=unixepoch()
  AND NEW.completed_at=unixepoch() AND NEW.backup_expires_at>NEW.completed_at)
 OR (OLD.state='erasing' AND NEW.state='erased' AND OLD.completed_at=NEW.completed_at)
)
BEGIN SELECT RAISE(ABORT,'invalid privacy transition'); END;

CREATE TRIGGER fact_privacy_remove_guard BEFORE DELETE ON fact_privacy_requests
BEGIN SELECT RAISE(ABORT,'immutable privacy audit'); END;

DROP TRIGGER business_fact_content_lock;
CREATE TRIGGER business_fact_identity_lock
BEFORE UPDATE OF id,tenant_id,candidate_id,version,parent_id,sha256,confidence,verified_on,created_by,created_at ON business_fact_versions
BEGIN SELECT RAISE(ABORT,'immutable business facts'); END;
CREATE TRIGGER business_fact_content_lock BEFORE UPDATE OF profile_json,source ON business_fact_versions
WHEN NOT (NEW.profile_json='{}' AND NEW.source=''
 AND EXISTS (SELECT 1 FROM fact_privacy_requests WHERE tenant_id=OLD.tenant_id AND fact_id=OLD.id AND state='erasing'))
BEGIN SELECT RAISE(ABORT,'immutable business facts'); END;

DROP TRIGGER website_specification_immutable;
CREATE TRIGGER website_specification_identity_lock
BEFORE UPDATE OF id,tenant_id,run_id,version,sha256,created_at ON website_specifications
BEGIN SELECT RAISE(ABORT,'immutable specification'); END;
CREATE TRIGGER website_specification_immutable BEFORE UPDATE OF specification_json ON website_specifications
WHEN NOT (NEW.specification_json='{}' AND EXISTS (SELECT 1 FROM fact_privacy_requests
 WHERE tenant_id=OLD.tenant_id AND fact_id=OLD.fact_id AND state='erasing'))
BEGIN SELECT RAISE(ABORT,'immutable specification'); END;

DROP TRIGGER website_artifact_immutable;
CREATE TRIGGER website_artifact_identity_lock
BEFORE UPDATE OF id,tenant_id,run_id,version,generator_version,language,media_type,sha256,created_at ON website_artifacts
BEGIN SELECT RAISE(ABORT,'immutable website artifact'); END;
CREATE TRIGGER website_artifact_immutable BEFORE UPDATE OF html,bytes ON website_artifacts
WHEN NOT (NEW.html=' ' AND NEW.bytes=1 AND EXISTS (
 SELECT 1 FROM fact_privacy_requests p JOIN website_specifications s ON s.fact_id=p.fact_id AND s.tenant_id=p.tenant_id
 WHERE p.tenant_id=OLD.tenant_id AND s.id=OLD.specification_id AND p.state='erasing'))
BEGIN SELECT RAISE(ABORT,'immutable website artifact'); END;

DROP TRIGGER website_artifact_state_guard;
CREATE TRIGGER website_artifact_state_guard BEFORE UPDATE OF state ON website_artifacts
WHEN NOT (OLD.state=NEW.state OR (OLD.state='private-draft' AND NEW.state='review')
 OR (OLD.state='review' AND NEW.state IN ('approved','rejected'))
 OR (NEW.state='archived' AND (EXISTS (SELECT 1 FROM website_artifact_retention_events
  WHERE artifact_id=OLD.id AND action='archived') OR EXISTS (
  SELECT 1 FROM privacy_hidden_facts p JOIN website_specifications s ON s.fact_id=p.fact_id AND s.tenant_id=p.tenant_id
  WHERE p.tenant_id=OLD.tenant_id AND s.id=OLD.specification_id))))
BEGIN SELECT RAISE(ABORT,'invalid artifact transition'); END;

CREATE TRIGGER privacy_spec_gate BEFORE INSERT ON website_specifications
WHEN EXISTS(SELECT 1 FROM privacy_hidden_facts WHERE tenant_id=NEW.tenant_id AND fact_id=NEW.fact_id)
BEGIN SELECT RAISE(ABORT,'fact withheld'); END;

CREATE TRIGGER privacy_artifact_gate BEFORE INSERT ON website_artifacts
WHEN EXISTS (SELECT 1 FROM privacy_hidden_facts p JOIN website_specifications s ON s.fact_id=p.fact_id AND s.tenant_id=p.tenant_id
 WHERE s.id=NEW.specification_id AND p.tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'fact withheld'); END;

CREATE TRIGGER privacy_archive_packages AFTER UPDATE OF state ON fact_privacy_requests
WHEN NEW.state IN ('approved','corrected')
BEGIN
 UPDATE website_artifacts SET state='archived'
 WHERE tenant_id=NEW.tenant_id AND specification_id IN
 (SELECT id FROM website_specifications WHERE tenant_id=NEW.tenant_id AND fact_id=NEW.fact_id);
END;

CREATE TRIGGER privacy_erase_fact AFTER UPDATE OF state ON fact_privacy_requests WHEN NEW.state='erasing'
BEGIN
 UPDATE website_artifacts SET state='archived',html=' ',bytes=1
 WHERE tenant_id=NEW.tenant_id AND specification_id IN
 (SELECT id FROM website_specifications WHERE tenant_id=NEW.tenant_id AND fact_id=NEW.fact_id);
 UPDATE website_specifications SET specification_json='{}' WHERE tenant_id=NEW.tenant_id AND fact_id=NEW.fact_id;
 UPDATE delivery_events SET evidence=json_remove(evidence,'$.facts')
 WHERE task='prepare-quote' AND json_extract(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END,'$.facts.id')=NEW.fact_id
 AND workflow_id IN (SELECT id FROM delivery_workflows WHERE tenant_id=NEW.tenant_id);
 UPDATE commercial_candidates SET draft=NULL,draft_state=NULL
 WHERE tenant_id=NEW.tenant_id AND id=(SELECT candidate_id FROM business_fact_versions WHERE id=NEW.fact_id)
 AND instr(draft,' / '||(SELECT sha256 FROM business_fact_versions WHERE id=NEW.fact_id))>0;
 UPDATE business_fact_versions SET profile_json='{}',source=''
 WHERE tenant_id=NEW.tenant_id AND id=NEW.fact_id;
 UPDATE fact_privacy_requests SET state='erased' WHERE id=NEW.id;
END;
