import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { assessCommercialQuote, loadCommercialPolicy, OWNER_COMMERCIAL_POLICY, outreachEligibility } from '../functions/lib/commercial-policy.mjs';

const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=on');
for (const file of readdirSync(new URL('../migrations/', import.meta.url)).filter(file=>file.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
}
const policy=sql.prepare('SELECT * FROM commercial_owner_policy WHERE id=1').get();
const db={prepare(query){return{bind(...args){return{async first(){return sql.prepare(query).get(...args)}}}}}};
assert.deepEqual(await loadCommercialPolicy(db),OWNER_COMMERCIAL_POLICY);
assert.equal(policy.vat_status,'UNKNOWN');
assert.equal(policy.labour_rate_zar_per_hour,150);
assert.equal(policy.payment_provider_policy,'ALL_ELIGIBLE_EXISTING_PROVIDERS');
assert.equal(policy.outreach_authorized,1);
assert.equal(policy.market_scope,'GLOBAL');
assert.equal(policy.minimum_net_margin_bps,3000);
assert.equal(policy.minimum_operating_reserve_usd_cents,100);
assert.equal(policy.independent_settlement_verification,1);
assert.equal(policy.actual_cost_reconciliation,1);
assert.throws(()=>sql.exec("UPDATE commercial_policy_audit SET details='{}'"),/append-only/);
assert.throws(()=>sql.exec('DELETE FROM commercial_policy_audit'),/append-only/);

const quote={currency:'ZAR',setup:4500};
const eligible=assessCommercialQuote(quote,{labourHours:10,paymentFeeBps:200,hostingCents:10000,computeCents:0,overheadCents:5000,contingencyCents:5000});
assert.equal(eligible.labourCents,150000);
assert.equal(eligible.taxReserveCents,67500);
assert.equal(eligible.eligible,true);
assert.ok(eligible.netMarginBps>=OWNER_COMMERCIAL_POLICY.minimumNetMarginBps);
const belowFloor=assessCommercialQuote(quote,{labourHours:20,paymentFeeBps:300,hostingCents:200000,computeCents:0,overheadCents:5000,contingencyCents:5000});
assert.equal(belowFloor.eligible,false);
assert.equal(assessCommercialQuote(quote,{labourHours:0}),null);
assert.equal(outreachEligibility({recipientVerified:true,lawfulBasisVerified:true,consentVerified:true,channelPermitted:true,suppressed:false}),true);
assert.equal(outreachEligibility({recipientVerified:true,lawfulBasisVerified:true,consentVerified:false,channelPermitted:true,suppressed:false}),false);
assert.equal(outreachEligibility({recipientVerified:true,lawfulBasisVerified:true,consentVerified:true,channelPermitted:true,suppressed:true}),false);
assert.equal(outreachEligibility({recipientVerified:true,lawfulBasisVerified:true,consentVerified:true,channelPermitted:true},null),false);
sql.close();
console.log('Commercial owner policy, immutable audit, quote margin and outreach gates: PASS');
