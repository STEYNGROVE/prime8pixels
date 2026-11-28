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
 db,tenant,runId
) {
 const plan=await assembleWebsiteIntelligence(
  db,tenant,runId
 );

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
   state,created_at
  )
  SELECT ?,?,?,
   COALESCE((
    SELECT MAX(version)
    FROM website_specifications
    WHERE tenant_id=? AND run_id=?
   ),0)+1,
   ?,?,'review',?
  RETURNING id,version,state,sha256
 `).bind(
  id,tenant,runId,
  tenant,runId,payload,sha256,now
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
  FROM website_specifications
  WHERE tenant_id=? AND id=?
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
