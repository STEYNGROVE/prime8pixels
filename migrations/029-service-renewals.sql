CREATE TABLE service_schedules (
 id TEXT PRIMARY KEY REFERENCES workspace_records(id),
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 state TEXT NOT NULL CHECK(state IN ('active','suspended','cancelled')),
 anchor_day INTEGER NOT NULL CHECK(anchor_day BETWEEN 1 AND 31),
 next_due TEXT NOT NULL,
 monthly_cents INTEGER NOT NULL CHECK(monthly_cents BETWEEN 0 AND 10000000000),
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at INTEGER NOT NULL
);
CREATE INDEX service_schedule_due ON service_schedules(state,next_due,id);
CREATE INDEX service_schedule_tenant ON service_schedules(tenant_id,state,next_due);

CREATE TABLE service_periods (
 schedule_id TEXT NOT NULL REFERENCES service_schedules(id),
 due_on TEXT NOT NULL,
 monthly_cents INTEGER NOT NULL CHECK(monthly_cents>=0),
 completed_at INTEGER,
 quote_state TEXT NOT NULL DEFAULT 'draft' CHECK(quote_state IN ('draft','approved')),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(schedule_id,due_on)
);

CREATE INDEX service_periods_open ON service_periods(schedule_id,completed_at,due_on);

CREATE TABLE service_schedule_events (
 id TEXT PRIMARY KEY,
 schedule_id TEXT NOT NULL REFERENCES service_schedules(id),
 action TEXT NOT NULL,
 due_on TEXT,
 actor TEXT NOT NULL,
 occurred_at INTEGER NOT NULL
);

CREATE TRIGGER service_schedule_insert_guard BEFORE INSERT ON service_schedules
WHEN NOT EXISTS (SELECT 1 FROM workspace_records w WHERE w.id=NEW.id AND w.tenant_id=NEW.tenant_id AND w.kind='subscription')
 OR EXISTS (SELECT 1 FROM service_schedules WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'invalid service schedule'); END;

CREATE TRIGGER service_schedule_identity_lock BEFORE UPDATE OF id,tenant_id,anchor_day,monthly_cents ON service_schedules
BEGIN SELECT RAISE(ABORT,'immutable service terms'); END;

CREATE TRIGGER service_schedule_state_guard BEFORE UPDATE OF state ON service_schedules
WHEN NOT ((OLD.state='active' AND NEW.state IN ('suspended','cancelled'))
 OR (OLD.state='suspended' AND NEW.state IN ('active','cancelled')))
BEGIN SELECT RAISE(ABORT,'invalid service transition'); END;

CREATE TRIGGER service_period_terms_lock BEFORE UPDATE OF schedule_id,due_on,monthly_cents,created_at ON service_periods
BEGIN SELECT RAISE(ABORT,'immutable service period'); END;
