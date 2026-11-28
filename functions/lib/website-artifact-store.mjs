import { readSpecification } from './website-specification-store.mjs';
import {
 ARTIFACT_VERSION, generateWebsiteArtifact
} from './website-artifact.mjs';

export async function createWebsiteArtifact(
 db, tenant, runId, specification, specificationId = null
) {
 const run = await db.prepare(`
  SELECT id,language,state
  FROM orchestration_runs
  WHERE tenant_id=? AND id=?
 `).bind(tenant,runId).first();

 if (!run) {
  throw new Error('run-not-found');
 }

 if (run.state !== 'completed') {
  throw new Error('run-not-completed');
 }

 // Contact information requires a separate
 // authenticated approval mechanism.
 const artifact = await generateWebsiteArtifact({
  ...specification,
  language: run.language,
  contactApproved: false
 });

 const id = crypto.randomUUID();
 const now = Math.floor(Date.now()/1000);

 const stored = await db.prepare(`
  INSERT INTO website_artifacts (
   id,tenant_id,run_id,version,
   generator_version,language,media_type,
   html,sha256,bytes,state,created_at,specification_id
  )
  SELECT ?,?,?,
   COALESCE((
    SELECT MAX(version)
    FROM website_artifacts
    WHERE tenant_id=? AND run_id=?
   ),0)+1,
   ?,?,?,?,?,?,'private-draft',?,?
  WHERE EXISTS (
   SELECT 1 FROM orchestration_runs
   WHERE tenant_id=? AND id=?
   AND state='completed'
  )
  AND (? IS NULL OR NOT EXISTS (
   SELECT 1 FROM website_artifacts WHERE specification_id=? AND generator_version=?
  ))
  RETURNING id,version,sha256,bytes,state,specification_id
 `).bind(
  id,tenant,runId,
  tenant,runId,
  artifact.version,
  artifact.language,
  artifact.mediaType,
  artifact.html,
  artifact.sha256,
  artifact.bytes,
  now,specificationId,tenant,runId,specificationId,specificationId,artifact.version
 ).first();

 if (!stored && specificationId) {
  const existing = await db.prepare(`
   SELECT a.id,a.version,a.sha256,a.bytes,a.state,a.specification_id
   FROM website_artifacts a
   JOIN website_specifications s ON s.id=a.specification_id AND s.state='approved'
   JOIN website_fresh_runs f ON f.tenant_id=a.tenant_id AND f.run_id=a.run_id
   WHERE a.tenant_id=? AND a.specification_id=? AND a.generator_version=?
  `).bind(tenant,specificationId,ARTIFACT_VERSION).first();
  if (existing) return {...existing,publicationEnabled:false,outboundEnabled:false};
 }
 if (!stored) {
  throw new Error('artifact-storage-denied');
 }

 return {
  ...stored,
  publicationEnabled:false,
  outboundEnabled:false
 };
}

export async function listWebsiteArtifacts(
 db,tenant,runId
) {
 const result = await db.prepare(`
  SELECT id,run_id,version,language,
   generator_version,sha256,bytes,
   state,created_at,specification_id
  FROM website_artifacts
  WHERE tenant_id=? AND run_id=?
  ORDER BY version DESC
  LIMIT 50
 `).bind(tenant,runId).all();

 return result.results || [];
}

export async function readWebsiteArtifact(
 db,tenant,id
) {
 const row = await db.prepare(`
  SELECT *
  FROM website_artifacts
  WHERE tenant_id=? AND id=?
 `).bind(tenant,id).first();

 if (!row) return null;

 const bytes = new TextEncoder().encode(row.html);

 const hash = await crypto.subtle.digest(
  'SHA-256',bytes
 );

 const sha256 = Array.from(
  new Uint8Array(hash),
  x=>x.toString(16).padStart(2,'0')
 ).join('');

 if (
  sha256 !== row.sha256 ||
  bytes.length !== row.bytes
 ) {
  throw new Error('artifact-integrity-failed');
 }

 return {
  ...row,
  publicationEnabled:false,
  outboundEnabled:false
 };
}


export async function generateApprovedArtifact(db, tenant, id, sha256) {
 const record = await readSpecification(db,tenant,id);
 if (!record) return null;
 if (record.state !== 'approved' || record.sha256 !== sha256) {
  throw Error('review-conflict');
 }
 const fresh = await db.prepare(`
  SELECT 1 FROM website_fresh_runs WHERE tenant_id=? AND run_id=?
 `).bind(tenant,record.run_id).first();
 if (!fresh) throw Error('review-conflict');
 return createWebsiteArtifact(db,tenant,record.run_id,record.plan.specification,id);
}
