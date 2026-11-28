CREATE TABLE orchestration_runs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    workflow_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending'
      CHECK(state IN (
        'pending','running','review',
        'completed','failed','cancelled','paused'
      )),
    language TEXT NOT NULL DEFAULT 'en'
      CHECK(language IN ('en','af')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(tenant_id,idempotency_key),
    UNIQUE(tenant_id,id)
);

CREATE UNIQUE INDEX orchestration_active_candidate
ON orchestration_runs(tenant_id,candidate_id)
WHERE state IN (
  'pending','running','review','paused'
);

CREATE TABLE orchestration_tasks (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    specialist TEXT NOT NULL,
    module TEXT NOT NULL,
    mode TEXT NOT NULL,
    dependencies_json TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending'
      CHECK(state IN (
        'pending','leased','queued','running',
        'review','accepted','failed','cancelled'
      )),
    attempts INTEGER NOT NULL DEFAULT 0
      CHECK(attempts BETWEEN 0 AND 3),
    max_attempts INTEGER NOT NULL DEFAULT 3
      CHECK(max_attempts BETWEEN 1 AND 3),
    specialist_job_id TEXT UNIQUE,
    lease_token TEXT,
    lease_until INTEGER,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    failure TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(run_id,specialist),
    FOREIGN KEY(tenant_id,run_id)
      REFERENCES orchestration_runs(tenant_id,id)
);

CREATE INDEX orchestration_task_queue
ON orchestration_tasks(
  tenant_id,state,next_attempt_at,lease_until
);

CREATE INDEX orchestration_run_tasks
ON orchestration_tasks(run_id,state);

CREATE TABLE orchestration_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    task_id TEXT,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    detail TEXT,
    occurred_at INTEGER NOT NULL,
    FOREIGN KEY(tenant_id,run_id)
      REFERENCES orchestration_runs(tenant_id,id)
);

CREATE INDEX orchestration_event_history
ON orchestration_events(
  tenant_id,run_id,occurred_at
);
