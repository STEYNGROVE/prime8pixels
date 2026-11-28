import {
 generateWebsiteArtifact
} from './website-artifact.mjs';

export async function createWebsiteArtifact(
 db, tenant, runId, specification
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
   html,sha256,bytes,state,created_at
  )
  SELECT ?,?,?,
   COALESCE((
    SELECT MAX(version)
    FROM website_artifacts
    WHERE tenant_id=? AND run_id=?
   ),0)+1,
   ?,?,?,?,?,?,'private-draft',?
  WHERE EXISTS (
   SELECT 1 FROM orchestration_runs
   WHERE tenant_id=? AND id=?
   AND state='completed'
  )
  RETURNING id,version,sha256,bytes,state
 `).bind(
  id,tenant,runId,
  tenant,runId,
  artifact.version,
  artifact.language,
  artifact.mediaType,
  artifact.html,
  artifact.sha256,
  artifact.bytes,
  now,tenant,runId
 ).first();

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
   state,created_at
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
