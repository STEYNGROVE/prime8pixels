CREATE TABLE orchestration_scheduler_lock (
  scope TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE orchestration_scheduler_budget (
  scope TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
    CHECK(used>=0),
  PRIMARY KEY(scope,bucket)
);
