CREATE TABLE orchestration_evidence (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  specialist TEXT NOT NULL,
  notes TEXT NOT NULL,
  source TEXT,
  public_consent INTEGER NOT NULL DEFAULT 0
    CHECK(public_consent IN (0,1)),
  state TEXT NOT NULL DEFAULT 'review'
    CHECK(state IN (
      'review','approved','revoked'
    )),
  approved_by TEXT,
  approved_at INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(tenant_id,run_id,specialist),
  FOREIGN KEY(tenant_id,run_id)
    REFERENCES orchestration_runs(tenant_id,id),
  FOREIGN KEY(run_id,specialist)
    REFERENCES orchestration_tasks(run_id,specialist),
  CHECK(
    state!='approved' OR
    (approved_by IS NOT NULL
      AND approved_at IS NOT NULL)
  )
);

CREATE INDEX orchestration_evidence_lookup
ON orchestration_evidence(
  tenant_id,run_id,specialist,state,expires_at
);
