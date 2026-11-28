CREATE TABLE IF NOT EXISTS workspace_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('customer','contact','quote','proposal','requirement','milestone','approval','revision','support','subscription','renewal','communication','invoice','revenue','cost','feedback')),
  title TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('open','active','closed')),
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK(amount_cents >= 0),
  due_date TEXT,
  customer_visible INTEGER NOT NULL DEFAULT 0 CHECK(customer_visible IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workspace_by_tenant_kind ON workspace_records(tenant_id,kind,updated_at);
CREATE TABLE IF NOT EXISTS workspace_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  operation TEXT NOT NULL CHECK(operation IN ('create','update')),
  version INTEGER NOT NULL,
  performed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workspace_events_by_tenant ON workspace_events(tenant_id,performed_at);
