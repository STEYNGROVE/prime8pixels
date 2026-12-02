CREATE TABLE IF NOT EXISTS commercial_owner_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL,
  vat_status TEXT NOT NULL CHECK (vat_status = 'UNKNOWN'),
  vat_reserve_bps INTEGER NOT NULL CHECK (vat_reserve_bps BETWEEN 0 AND 3000),
  labour_rate_zar_per_hour INTEGER NOT NULL CHECK (labour_rate_zar_per_hour = 150),
  payment_provider_policy TEXT NOT NULL CHECK (payment_provider_policy = 'ALL_ELIGIBLE_EXISTING_PROVIDERS'),
  outreach_authorized INTEGER NOT NULL CHECK (outreach_authorized = 1),
  market_scope TEXT NOT NULL CHECK (market_scope = 'GLOBAL'),
  minimum_net_margin_bps INTEGER NOT NULL CHECK (minimum_net_margin_bps = 3000),
  minimum_operating_reserve_usd_cents INTEGER NOT NULL CHECK (minimum_operating_reserve_usd_cents = 100),
  independent_settlement_verification INTEGER NOT NULL CHECK (independent_settlement_verification = 1),
  actual_cost_reconciliation INTEGER NOT NULL CHECK (actual_cost_reconciliation = 1),
  updated_at INTEGER NOT NULL,
  owner_reference TEXT NOT NULL
);
INSERT OR IGNORE INTO commercial_owner_policy VALUES
  (1,1,'UNKNOWN',1500,150,'ALL_ELIGIBLE_EXISTING_PROVIDERS',1,'GLOBAL',3000,100,1,1,unixepoch(),'owner-authorization-2026-12-02');

CREATE TABLE IF NOT EXISTS commercial_policy_audit (
  id TEXT PRIMARY KEY,
  policy_version INTEGER NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('owner-authorization-recorded','outreach-eligibility-reviewed','quote-cost-reviewed','settlement-reconciled')),
  actor TEXT NOT NULL,
  subject_ref TEXT,
  details TEXT NOT NULL CHECK (json_valid(details)),
  occurred_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS commercial_policy_audit_no_update
BEFORE UPDATE ON commercial_policy_audit BEGIN SELECT RAISE(ABORT,'commercial policy audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS commercial_policy_audit_no_delete
BEFORE DELETE ON commercial_policy_audit BEGIN SELECT RAISE(ABORT,'commercial policy audit is append-only'); END;
INSERT OR IGNORE INTO commercial_policy_audit
  (id,policy_version,event,actor,subject_ref,details,occurred_at)
VALUES ('owner-authorization-2026-12-02',1,'owner-authorization-recorded','owner','standing-commercial-policy',
  '{"vatStatus":"UNKNOWN","vatReserveBps":1500,"labourRateZarPerHour":150,"paymentProviderPolicy":"ALL_ELIGIBLE_EXISTING_PROVIDERS","lawfulTargetedOutreachAuthorized":true,"marketScope":"GLOBAL","minimumNetMarginBps":3000,"minimumOperatingReserveUsdCents":100,"independentSettlementVerificationRequired":true,"actualCostReconciliationRequired":true}',unixepoch());
