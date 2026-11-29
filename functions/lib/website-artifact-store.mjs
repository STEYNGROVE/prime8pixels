import { generateWebsitePackage, checkWebsitePackage } from './website-package.mjs';
import { readBusinessFacts } from './business-facts.mjs';
import { readSpecification } from './website-specification-store.mjs';
import {
 generateWebsiteArtifact
} from './website-artifact.mjs';

export async function createWebsiteArtifact(
 db, tenant, runId, specification, specificationId = null, profile = null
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
 const artifact = profile ? await generateWebsitePackage(profile,run.language) : await generateWebsiteArtifact({
  ...specification,
  language: run.language,
  contactApproved: false
 });

 if (profile && !checkWebsitePackage(artifact.files,artifact.zip.length).passed) throw Error("invalid-site-package");

 const id = crypto.randomUUID();
 const now = Math.floor(Date.now()/1000);

 const stored = await db.prepare(`
  INSERT INTO website_artifacts (
   id,tenant_id,run_id,version,
   generator_version,language,media_type,
   html,sha256,bytes,state,created_at,specification_id,package_sha256
  )
  SELECT ?,?,?,
   COALESCE((
    SELECT MAX(version) FROM (
     SELECT version FROM website_artifacts WHERE tenant_id=? AND run_id=?
     UNION ALL
     SELECT version FROM website_artifact_retention_events WHERE tenant_id=? AND run_id=? AND action='deleted'
    )
   ),0)+1,
   ?,?,?,?,?,?,'private-draft',?,?,?
  WHERE EXISTS (
   SELECT 1 FROM orchestration_runs
   WHERE tenant_id=? AND id=?
   AND state='completed'
  )
  AND (? IS NULL OR NOT EXISTS (
   SELECT 1 FROM website_artifacts WHERE specification_id=? AND generator_version=?
  ))
  RETURNING id,version,sha256,bytes,state,specification_id,package_sha256
 `).bind(
  id,tenant,runId,
  tenant,runId,tenant,runId,
  artifact.version,
  artifact.language,
  artifact.mediaType,
  artifact.html,
  artifact.sha256,
  artifact.bytes,
  now,specificationId,artifact.packageSha256 ?? null,tenant,runId,specificationId,specificationId,artifact.version
 ).first();

 if (!stored && specificationId) {
  const existing = await db.prepare(`
   SELECT a.id,a.version,a.sha256,a.bytes,a.state,a.specification_id,a.package_sha256
   FROM website_artifacts a
   JOIN website_specifications s ON s.id=a.specification_id AND s.state='approved'
   JOIN website_fresh_runs f ON f.tenant_id=a.tenant_id AND f.run_id=a.run_id
   WHERE a.tenant_id=? AND a.specification_id=? AND a.generator_version=?
   AND (s.fact_id IS NULL OR EXISTS (SELECT 1 FROM business_fact_versions WHERE id=s.fact_id AND state='approved'))
  `).bind(tenant,specificationId,artifact.version).first();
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
   state,created_at,specification_id,package_sha256,
   (SELECT purge_after FROM website_artifact_retention_events e WHERE e.artifact_id=website_artifacts.id
    AND e.action='archived') AS purge_after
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
  FROM website_artifacts a
  WHERE tenant_id=? AND id=? AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p
   JOIN website_specifications s ON s.fact_id=p.fact_id WHERE s.id=a.specification_id)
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
 const profile = await approvedPackageProfile(db,tenant,record);
 if (record.fact_id && !profile) throw Error('review-conflict');
 return createWebsiteArtifact(db,tenant,record.run_id,record.plan.specification,id,profile);
}

export async function approvedPackageProfile(db,tenant,specification) {
 if (!specification?.fact_id) return null;
 const facts=await readBusinessFacts(db,tenant,specification.fact_id);
 if (facts?.state!=='approved' || facts.sha256!==specification.plan.site?.factSha256 ||
     facts.id!==specification.plan.site?.factId) return null;
 return facts.profile;
}

export async function retainWebsiteArtifact(db,tenant,id,sha256,actor,action,days=90) {
 const archive=action==='archive';
 const eligibility=archive?"a.state<>'archived'":"a.state='archived' AND e.purge_after<=unixepoch()";
 const replacement=archive?"UPDATE website_artifacts SET state='archived'":"DELETE FROM website_artifacts";
 const results=await db.batch([
  db.prepare(`
   INSERT INTO website_artifact_retention_events
   SELECT a.id,a.tenant_id,a.run_id,a.version,a.specification_id,a.generator_version,a.sha256,
    ?,?,unixepoch(),CASE WHEN ?=1 THEN unixepoch()+? ELSE e.purge_after END
   FROM website_artifacts a LEFT JOIN website_artifact_retention_events e
   ON e.artifact_id=a.id AND e.action='archived'
   WHERE a.tenant_id=? AND a.id=? AND a.sha256=? AND ${eligibility}
  `).bind(archive?'archived':'deleted',actor,archive?1:0,days*86400,tenant,id,sha256),
  db.prepare(`${replacement} WHERE tenant_id=? AND id=? AND changes()=1 RETURNING id`).bind(tenant,id)
 ]);
 if (!results[1].results?.length) throw Error('review-conflict');
 return {id,state:archive?'archived':'deleted'};
}
