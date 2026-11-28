CREATE TABLE IF NOT EXISTS research_evidence (
    tenant_id TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    source TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    evidence_json TEXT NOT NULL,
    research_priority INTEGER NOT NULL
      CHECK(research_priority BETWEEN 0 AND 100),
    next_action TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (tenant_id, candidate_id)
);

CREATE INDEX IF NOT EXISTS research_evidence_queue
ON research_evidence (
    tenant_id,
    research_priority DESC,
    updated_at
);

CREATE TABLE IF NOT EXISTS research_corroboration (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    source_url TEXT NOT NULL,
    source_type TEXT NOT NULL,
    observation TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'review'
      CHECK(state IN ('review','accepted','rejected')),
    created_at INTEGER NOT NULL,
    UNIQUE(tenant_id,candidate_id,source_url,observed_at)
);

CREATE INDEX IF NOT EXISTS research_corroboration_queue
ON research_corroboration (
    tenant_id,
    candidate_id,
    state
);
