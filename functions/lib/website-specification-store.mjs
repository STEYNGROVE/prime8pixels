import { readBusinessFacts } from './business-facts.mjs';
import {
 assembleWebsiteIntelligence
} from './website-intelligence.mjs';

async function hash(value) {
 const bytes=new TextEncoder().encode(value);

 const digest=await crypto.subtle.digest(
  'SHA-256',bytes
 );

 return Array.from(
  new Uint8Array(digest),
  x=>x.toString(16).padStart(2,'0')
 ).join('');
}

export async function createSpecification(
 db,tenant,runId,{factId=null,parentId=null}={}
) {
 const plan=await assembleWebsiteIntelligence(
  db,tenant,runId
 );

 if (factId) {
  const facts=await readBusinessFacts(db,tenant,factId);
  if (!facts || facts.state!=='approved') throw Error('review-conflict');
  plan.site={profile:facts.profile,factId,factSha256:facts.sha256};
 }

 const payload=JSON.stringify(plan);
 const sha256=await hash(payload);
 const id=crypto.randomUUID();
 const now=Math.floor(Date.now()/1000);

 if(new TextEncoder().encode(payload).length>65536){
  throw Error('specification-too-large');
 }

 const row=await db.prepare(`
  INSERT INTO website_specifications (
   id,tenant_id,run_id,version,
   specification_json,sha256,
   state,created_at,fact_id,parent_id
  )
  SELECT ?,?,?,
   COALESCE((
    SELECT MAX(version)
    FROM website_specifications
    WHERE tenant_id=? AND run_id=?
   ),0)+1,
   ?,?,'review',?,?,?
  RETURNING id,version,state,sha256
 `).bind(
  id,tenant,runId,
  tenant,runId,payload,sha256,now,factId,parentId
 ).first();

 if(!row) throw Error('storage-denied');

 return {
  ...row,
  publicationEnabled:false,
  outboundEnabled:false
 };
}

export async function readSpecification(
 db,tenant,id
) {
 const row=await db.prepare(`
  SELECT *
  FROM website_specifications s
  WHERE tenant_id=? AND id=? AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p WHERE p.fact_id=s.fact_id)
 `).bind(tenant,id).first();

 if(!row) return null;

 if(await hash(row.specification_json)!==row.sha256){
  throw Error('specification-integrity-failed');
 }

 const {
  specification_json,...metadata
 }=row;

 return {
  ...metadata,
  plan:JSON.parse(specification_json),
  publicationEnabled:false,
  outboundEnabled:false
 };
}

export async function listSpecifications(db, tenant, runId) {
 const {results} = await db.prepare(`
  SELECT id,run_id,version,sha256,state,created_at,reviewed_at,fact_id,parent_id
  FROM website_specifications s WHERE tenant_id=? AND run_id=?
  AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p WHERE p.fact_id=s.fact_id)
  ORDER BY version DESC LIMIT 50
 `).bind(tenant,runId).all();
 return results ?? [];
}

export async function reviewSpecification(db, tenant, id, sha256, state, operatorRef) {
 const current = await readSpecification(db,tenant,id);
 if (!current) return null;
 const expected = {approved:'review',rejected:'review',revoked:'approved'}[state];
 if (!expected || current.state !== expected || current.sha256 !== sha256) {
  throw Error('review-conflict');
 }
 return db.prepare(`
  UPDATE website_specifications SET state=?,reviewed_by=?,reviewed_at=unixepoch()
  WHERE tenant_id=? AND id=? AND sha256=? AND state=?
  AND (? <> 'approved' OR EXISTS (
   SELECT 1 FROM website_fresh_runs WHERE tenant_id=? AND run_id=?
  ))
  RETURNING id,state,sha256,reviewed_at
 `).bind(state,operatorRef,tenant,id,sha256,expected,state,tenant,current.run_id).first()
  .then(row => {
   if (!row) throw Error('review-conflict');
   return row;
  });
}

export async function listSpecificationEvents(db,tenant,id) {
 const {results} = await db.prepare(`
  SELECT e.state,e.sha256,e.operator_ref,e.occurred_at
  FROM website_specification_events e
  JOIN website_specifications s ON s.id=e.specification_id
  WHERE s.tenant_id=? AND s.id=? ORDER BY e.sequence
 `).bind(tenant,id).all();
 return results ?? [];
}
