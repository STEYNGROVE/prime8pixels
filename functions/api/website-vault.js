import { assessWebsiteArtifact } from '../lib/website-artifact-quality.mjs';
import { digest, json, readJson } from '../lib/http.mjs';
import {
 createSpecification, listSpecificationEvents, listSpecifications,
 readSpecification, reviewSpecification
} from '../lib/website-specification-store.mjs';
import {
 generateApprovedArtifact, listWebsiteArtifacts, readWebsiteArtifact
} from '../lib/website-artifact-store.mjs';

const uuid = value => typeof value === 'string' &&
 /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

async function handle({request,env}, operation) {
 const db = env.STUDIO_DB;
 if (env.INFINITY_ENABLED !== 'true' || !db) return json({error:'unavailable'},503);
 const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if (!token) return json({error:'operator required'},401);
 try {
  const tokenHash = await digest(token);
  const record = await db.prepare(`
   SELECT tenant_id FROM credentials
   WHERE token_sha256=? AND role='operator' AND expires_at>unixepoch()
  `).bind(tokenHash).first();
  if (!record) return json({error:'operator required'},401);
  return await operation(db,record.tenant_id,tokenHash);
 } catch (error) {
  if (['run-not-found'].includes(error.message)) return json({error:'record not found'},404);
  if (/^(?:review-conflict|run-not-completed|specialist-authorization-incomplete|specification-too-large|artifact-storage-denied)$|fresh specialist authorization required|approved website specification required|capacity reached/.test(error.message)) {
   return json({error:'vault operation conflicts with current state or capacity'},409);
  }
  return json({error:'vault operation failed'},500);
 }
}

const result = (record, status) =>
 record ? json(record,status) : json({error:'record not found'},404);

async function readVisibleArtifact(db,tenant,id) {
 const artifact = await readWebsiteArtifact(db,tenant,id);
 if (!artifact?.specification_id || artifact.state === 'archived') return null;
 const specification = await readSpecification(db,tenant,artifact.specification_id);
 return specification?.state === 'approved' ? artifact : null;
}

function artifactSummary(artifact) {
 return {
  id:artifact.id, version:artifact.version, sha256:artifact.sha256,
  specificationId:artifact.specification_id, generatorVersion:artifact.generator_version,
  language:artifact.language, quality:assessWebsiteArtifact(artifact)
 };
}

export const onRequestGet = context => handle(context,async (db,tenant) => {
 const params = new URL(context.request.url).searchParams;
 const id = params.get('id');
 const run = params.get('run');
 const view = params.get('view');
 if (view === 'runs') {
  const {results} = await db.prepare(`
   SELECT r.id, r.state, r.created_at, c.title
   FROM orchestration_runs r
   JOIN commercial_candidates c ON c.tenant_id=r.tenant_id AND c.id=r.candidate_id
   WHERE r.tenant_id=? AND r.state='completed'
   ORDER BY r.created_at DESC, r.id DESC LIMIT 50
  `).bind(tenant).all();
  return json({runs:results ?? []});
 }
 if (uuid(run) && !view && !id) {
  return json({
   specifications:await listSpecifications(db,tenant,run),
   artifacts:await listWebsiteArtifacts(db,tenant,run)
  });
 }
 if (!uuid(id)) return json({error:'invalid record selection'},400);
 if (!view) {
  const specification = await readSpecification(db,tenant,id);
  return result(specification && {
   ...specification, events:await listSpecificationEvents(db,tenant,id)
  });
 }
 if (!['preview','download','quality','compare'].includes(view)) return json({error:'invalid view'},400);
 const artifact = await readVisibleArtifact(db,tenant,id);
 if (!artifact) return result(null);
 if (view === 'quality') return json(artifactSummary(artifact));
 if (view === 'compare') {
  const against = params.get('against');
  if (!uuid(against) || against === id) return json({error:'invalid comparison selection'},400);
  const previous = await readVisibleArtifact(db,tenant,against);
  if (previous?.run_id !== artifact.run_id) return result(null);
  return json({
   current:artifactSummary(artifact),
   previous:artifactSummary(previous),
   identical:artifact.sha256 === previous.sha256,
   byteChange:artifact.bytes - previous.bytes
  });
 }
 return new Response(artifact.html,{headers:{
  'Content-Type':'text/html; charset=utf-8',
  'Content-Disposition':view === 'download' ? 'attachment; filename="index.html"' : 'inline',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow'
 }});
});

export const onRequestPost = context => handle(context,async (db,tenant,tokenHash) => {
 const body = await readJson(context.request,2048);
 if (body?.action === 'create' && uuid(body.run)) {
  return result(await createSpecification(db,tenant,body.run),201);
 }
 if (!uuid(body?.id) || !hash(body?.sha256)) return json({error:'invalid record confirmation'},400);
 if (body.action === 'generate') {
  return result(await generateApprovedArtifact(db,tenant,body.id,body.sha256));
 }
 if (['approved','rejected','revoked'].includes(body.action)) {
  const operatorRef = await digest(JSON.stringify(['website-vault-operator-v1',tenant,tokenHash]));
  return result(await reviewSpecification(db,tenant,body.id,body.sha256,body.action,operatorRef));
 }
 return json({error:'invalid vault action'},400);
});
