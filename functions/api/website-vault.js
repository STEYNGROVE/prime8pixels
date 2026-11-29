import { listBusinessFacts, readBusinessFacts, saveBusinessFacts, reviewBusinessFacts } from '../lib/business-facts.mjs';
import { generateWebsitePackage, checkWebsitePackage, previewWebsitePage } from '../lib/website-package.mjs';
import { assessWebsiteArtifact } from '../lib/website-artifact-quality.mjs';
import { digest, json, readJson } from '../lib/http.mjs';
import {
 createSpecification, listSpecificationEvents, listSpecifications,
 readSpecification, reviewSpecification
} from '../lib/website-specification-store.mjs';
import {
 generateApprovedArtifact, listWebsiteArtifacts, readWebsiteArtifact, approvedPackageProfile, retainWebsiteArtifact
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
  if (error.message==='invalid-facts') return json({error:'invalid business facts'},400);
  if (['run-not-found'].includes(error.message)) return json({error:'record not found'},404);
  if (/^(?:review-conflict|run-not-completed|specialist-authorization-incomplete|specification-too-large|artifact-storage-denied)$|fresh specialist authorization required|approved website specification required|capacity reached|business fact insert denied|website fact provenance denied|website facts revoked|fact withheld|website package provenance denied|invalid-site-package|artifact retention denied|deleted artifact identity/.test(error.message)) {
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
 if (specification?.state !== 'approved') return null;
 const profile=await approvedPackageProfile(db,tenant,specification);
 return specification.fact_id && !profile ? null : {...artifact,profile};
}

async function verifiedBundle(artifact) {
 if (!artifact.profile) return null;
 const bundle=await generateWebsitePackage(artifact.profile,artifact.language);
 if (bundle.packageSha256!==artifact.package_sha256 || bundle.sha256!==artifact.sha256 ||
     bundle.version!==artifact.generator_version) throw Error('artifact-integrity-failed');
 return bundle;
}

function artifactSummary(artifact,bundle) {
 return {
  id:artifact.id, version:artifact.version, sha256:artifact.sha256,
  specificationId:artifact.specification_id, generatorVersion:artifact.generator_version,
  language:artifact.language, packageSha256:artifact.package_sha256,
  quality:bundle ? checkWebsitePackage(bundle.files,bundle.zip.length) : assessWebsiteArtifact(artifact)
 };
}

export const onRequestGet = context => handle(context,async (db,tenant) => {
 const params = new URL(context.request.url).searchParams;
 const id = params.get('id');
 const run = params.get('run');
 const view = params.get('view');
 if (view==='businesses') {
  const {results}=await db.prepare('SELECT id,title,town FROM commercial_candidates WHERE tenant_id=? ORDER BY created_at DESC,id LIMIT 100').bind(tenant).all();
  return json({businesses:results ?? []});
 }
 if (view==='facts' && uuid(params.get('candidate'))) return json({facts:await listBusinessFacts(db,tenant,params.get('candidate'))});
 if (view==='fact' && uuid(id)) return result(await readBusinessFacts(db,tenant,id));

 if (view === 'runs') {
  const {results} = await db.prepare(`
   SELECT r.id, r.state, r.created_at, r.candidate_id, c.title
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
 if (!['preview','download','quality','compare','package'].includes(view)) return json({error:'invalid view'},400);
 const artifact = await readVisibleArtifact(db,tenant,id);
 if (!artifact) return result(null);
 const bundle=await verifiedBundle(artifact);
 if (view === 'quality') return json(artifactSummary(artifact,bundle));
 if (view === 'package' && !bundle) return result(null);
 if (bundle && ['download','package'].includes(view)) return new Response(bundle.zip,{headers:{
  'Content-Type':'application/zip','Content-Disposition':'attachment; filename="website.zip"',
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
 }});
 if (view === 'compare') {
  const against = params.get('against');
  if (!uuid(against) || against === id) return json({error:'invalid comparison selection'},400);
  const previous = await readVisibleArtifact(db,tenant,against);
  if (previous?.run_id !== artifact.run_id) return result(null);
  const previousBundle=await verifiedBundle(previous);
  const currentFiles=bundle?.files ?? {'index.html':artifact.html};
  const previousFiles=previousBundle?.files ?? {'index.html':previous.html};
  return json({
   current:artifactSummary(artifact,bundle),
   previous:artifactSummary(previous,previousBundle),
   changedFiles:[...new Set([...Object.keys(currentFiles),...Object.keys(previousFiles)])].filter(file=>currentFiles[file]!==previousFiles[file]),
   identical:(artifact.package_sha256 ?? artifact.sha256) === (previous.package_sha256 ?? previous.sha256),
   byteChange:(bundle?.zip.length ?? artifact.bytes) - (previousBundle?.zip.length ?? previous.bytes)
  });
 }
 const html=view==='preview' && artifact.profile
  ? previewWebsitePage(artifact.profile,params.get('lang') ?? artifact.language,params.get('page') ?? 'home')
  : artifact.html;
 if (!html) return json({error:'invalid page'},400);
 return new Response(html,{headers:{
  'Content-Type':'text/html; charset=utf-8',
  'Content-Disposition':view === 'download' ? 'attachment; filename="index.html"' : 'inline',
  'Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow'
 }});
});

export const onRequestPost = context => handle(context,async (db,tenant,tokenHash) => {
 const body = await readJson(context.request,65536);
 const operatorRef = await digest(JSON.stringify(['website-vault-operator-v1',tenant,tokenHash]));
 if (body?.action==='save-facts' && uuid(body.candidate) && (!body.parent || uuid(body.parent))) {
  return result(await saveBusinessFacts(db,tenant,body,operatorRef),201);
 }
 if (body?.action==='review-facts' && uuid(body.id) && hash(body.sha256) &&
     ['approved','rejected','revoked'].includes(body.state)) {
  return result(await reviewBusinessFacts(db,tenant,body.id,body.sha256,body.state,operatorRef));
 }

 if (body?.action === 'create' && uuid(body.run) && (!body.fact || uuid(body.fact)) && (!body.parent || uuid(body.parent))) {
  return result(await createSpecification(db,tenant,body.run,{factId:body.fact,parentId:body.parent}),201);
 }
 if (!uuid(body?.id) || !hash(body?.sha256)) return json({error:'invalid record confirmation'},400);
 if (['archive','delete-artifact'].includes(body.action)) {
  if (body.action==='delete-artifact' && context.env.ARTIFACT_DELETION_ENABLED !== 'true') return json({error:'deletion disabled'},403);
  const configured=Number(context.env.ARTIFACT_RETENTION_DAYS);
  const days=Number.isInteger(configured)&&configured>=1&&configured<=3650?configured:90;
  return json(await retainWebsiteArtifact(db,tenant,body.id,body.sha256,operatorRef,body.action,days));
 }
 if (body.action === 'generate') {
  return result(await generateApprovedArtifact(db,tenant,body.id,body.sha256));
 }
 if (['approved','rejected','revoked'].includes(body.action)) {
  return result(await reviewSpecification(db,tenant,body.id,body.sha256,body.action,operatorRef));
 }
 return json({error:'invalid vault action'},400);
});
