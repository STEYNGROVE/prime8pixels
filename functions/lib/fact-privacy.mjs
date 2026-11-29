import { digest } from './http.mjs';

export const privacyId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const digestPattern=/^[a-f0-9]{64}$/;
const day=86400;

export async function factImpact(db,tenant,id) {
 const [record,derived,requests,quotes,drafts]=await db.batch([
  db.prepare('SELECT id,sha256,profile_json,source FROM business_fact_versions WHERE tenant_id=? AND id=?').bind(tenant,id),
  db.prepare(`SELECT s.id AS specification_id,a.id AS artifact_id,a.state AS artifact_state
   FROM website_specifications s LEFT JOIN website_artifacts a ON a.specification_id=s.id AND a.tenant_id=s.tenant_id
   WHERE s.tenant_id=? AND s.fact_id=? ORDER BY s.id,a.id LIMIT 100`).bind(tenant,id),
  db.prepare('SELECT * FROM fact_privacy_requests WHERE tenant_id=? AND fact_id=? ORDER BY requested_at,id').bind(tenant,id),
  db.prepare(`SELECT COUNT(*) AS count FROM delivery_events e JOIN delivery_workflows w ON w.id=e.workflow_id
   WHERE w.tenant_id=? AND task='prepare-quote' AND
   json_extract(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END,'$.facts.id')=?`).bind(tenant,id),
  db.prepare(`SELECT COUNT(*) AS count FROM business_fact_versions f JOIN commercial_candidates c
   ON c.id=f.candidate_id AND c.tenant_id=f.tenant_id WHERE f.tenant_id=? AND f.id=? AND instr(c.draft,' / '||f.sha256)>0`).bind(tenant,id)
 ]);
 const row=record.results[0];
 if (!row) return null;
 const profile=JSON.parse(row.profile_json);
 const raw=row.profile_json.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g,'');
 const categories=[
  ['name',Boolean(profile.name)],['location',Boolean(profile.location)],['email',Boolean(profile.email)||/\b[^\s"@]+@[^\s"@]+\.[a-z]{2,}\b/i.test(raw)],
  ['phone',Boolean(profile.whatsapp)||/\b\+?\d[\d .()-]{7,}\d\b/.test(raw)],
  ['image',Boolean(profile.gallery?.length)],['source-url',Boolean(row.source)],['free-text',Boolean(profile.translations)]
 ].filter(([,found])=>found).map(([category])=>category);
 return {id,sha256:row.sha256,categories,derived:derived.results,requests:requests.results,
  linkedQuotes:quotes.results[0].count,linkedDrafts:drafts.results[0].count,
  scope:['fact profile and source','linked specifications and HTML packages','linked quote evidence and marked commercial drafts']};
}

export async function requestFactPrivacy(db,tenant,body,actor,now) {
 if (!['erasure','correction'].includes(body.kind) ||
  (body.kind==='correction'?!privacyId(body.replacement):body.replacement!=null)) return null;
 return db.prepare(`
  INSERT INTO fact_privacy_requests(id,tenant_id,fact_id,replacement_id,kind,requested_by,requested_at)
  SELECT ?,tenant_id,id,?,?,?,? FROM business_fact_versions f
  WHERE tenant_id=? AND id=? AND sha256=? AND NOT EXISTS (
   SELECT 1 FROM fact_privacy_requests p WHERE p.fact_id=f.id AND p.kind=?)
  RETURNING id,state
 `).bind(crypto.randomUUID(),body.replacement ?? null,body.kind,actor,now,
  tenant,body.fact,body.sha256,body.kind).first();
}

export async function decideFactPrivacy(db,tenant,body,actor,waitDays) {
 const accepting=body.action==='approve';
 return db.prepare(`
  UPDATE fact_privacy_requests SET state=CASE WHEN ?=0 THEN 'rejected'
   WHEN kind='correction' THEN 'corrected' ELSE 'approved' END,
   decided_by=?,decided_at=unixepoch(),
   execute_after=CASE WHEN ?=1 AND kind='erasure' THEN unixepoch()+? END
  WHERE id=? AND tenant_id=? AND state='requested' AND fact_id=?
   AND EXISTS (SELECT 1 FROM business_fact_versions f WHERE f.id=fact_id AND f.sha256=?)
  RETURNING id,state,execute_after
 `).bind(accepting?1:0,actor,accepting?1:0,waitDays*day,body.id,tenant,body.fact,body.sha256).first();
}

export async function executeFactPrivacy(db,tenant,body,backupDays) {
 const row=await db.prepare(`
  UPDATE fact_privacy_requests SET state='erasing',completed_at=unixepoch(),backup_expires_at=unixepoch()+?
  WHERE id=? AND tenant_id=? AND fact_id=? AND kind='erasure' AND state='approved' AND execute_after<=unixepoch()
  AND EXISTS (SELECT 1 FROM business_fact_versions f WHERE f.id=fact_id AND f.sha256=?)
  RETURNING id
 `).bind(backupDays*day,body.id,tenant,body.fact,body.sha256).first();
 return row ? verifyFactPrivacy(db,tenant,body.fact) : null;
}

function verificationStatement(db,tenant,id) {
 return db.prepare(`
  SELECT p.id,p.state,p.completed_at,p.backup_expires_at,
   f.profile_json='{}' AND f.source='' AND NOT EXISTS (
    SELECT 1 FROM website_specifications s LEFT JOIN website_artifacts a ON a.specification_id=s.id
    WHERE s.tenant_id=p.tenant_id AND s.fact_id=p.fact_id
     AND (s.specification_json<>'{}' OR (a.id IS NOT NULL AND (a.html<>' ' OR a.state<>'archived')))
   ) AND NOT EXISTS (
    SELECT 1 FROM delivery_events e JOIN delivery_workflows w ON w.id=e.workflow_id
    WHERE w.tenant_id=p.tenant_id AND e.task='prepare-quote' AND
      json_extract(CASE WHEN json_valid(e.evidence) THEN e.evidence ELSE '{}' END,'$.facts.id')=p.fact_id
   ) AND NOT EXISTS (
    SELECT 1 FROM commercial_candidates c WHERE c.id=f.candidate_id AND c.tenant_id=p.tenant_id
    AND instr(c.draft,' / '||f.sha256)>0
   ) AS live_erasure_verified
  FROM fact_privacy_requests p JOIN business_fact_versions f ON f.id=p.fact_id AND f.tenant_id=p.tenant_id
  WHERE p.tenant_id=? AND p.fact_id=? AND p.state='erased' AND p.kind='erasure'
 `).bind(tenant,id);
}

export async function verifyFactPrivacy(db,tenant,id) {
 const row=await verificationStatement(db,tenant,id).first();
 return row ? {...row,live_erasure_verified:Boolean(row.live_erasure_verified),
  providerWindowElapsed:row.backup_expires_at<=Math.floor(Date.now()/1000)} : null;
}

export async function exportFactErasureLedger(db,tenant) {
 const {results}=await db.prepare(`
  SELECT p.id,p.fact_id AS fact,f.sha256
  FROM fact_privacy_requests p JOIN business_fact_versions f ON f.id=p.fact_id
  WHERE p.tenant_id=? AND p.state='erased' ORDER BY p.id
 `).bind(tenant).all();
 const ledger=JSON.stringify({version:1,tenant,entries:results});
 return {ledger,sha256:await digest(ledger)};
}

export async function replayFactErasureLedger(db,tenant,ledger,expected,actor,backupDays) {
 if (typeof ledger!=='string' || !digestPattern.test(expected ?? '') || await digest(ledger)!==expected) return null;
 let parsed;
 try {parsed=JSON.parse(ledger);} catch {return null;}
 if (parsed?.version!==1 || parsed.tenant!==tenant || !Array.isArray(parsed.entries) || parsed.entries.length>500 ||
   parsed.entries.some(row=>!row || !privacyId(row.fact)||!privacyId(row.id)||!digestPattern.test(row.sha256)) ||
   new Set(parsed.entries.map(row=>row.fact)).size!==parsed.entries.length) return null;
 if (!parsed.entries.length) return {verified:0,sha256:expected,holdRemains:true};
 const current=await db.batch(parsed.entries.map(entry=>db.prepare(
  'SELECT sha256 FROM business_fact_versions WHERE tenant_id=? AND id=?'
 ).bind(tenant,entry.fact)));
 if (current.some((result,index)=>result.results[0] && result.results[0].sha256!==parsed.entries[index].sha256)) return null;
 const present=parsed.entries.filter((_,index)=>current[index].results.length);
 if (present.length) {
  await db.batch(present.flatMap(entry=>[
   db.prepare(`INSERT INTO fact_privacy_requests
    (id,tenant_id,fact_id,kind,state,requested_by,requested_at,decided_by,decided_at,execute_after)
    SELECT ?,?,?,'erasure','approved',?,unixepoch(),?,unixepoch(),unixepoch()
    WHERE NOT EXISTS (SELECT 1 FROM fact_privacy_requests WHERE tenant_id=? AND fact_id=? AND kind='erasure')`)
    .bind(entry.id,tenant,entry.fact,actor,actor,tenant,entry.fact),
   db.prepare(`UPDATE fact_privacy_requests SET state='approved',decided_by=?,decided_at=unixepoch(),execute_after=unixepoch()
    WHERE tenant_id=? AND fact_id=? AND kind='erasure' AND state='requested'`).bind(actor,tenant,entry.fact),
   db.prepare(`UPDATE fact_privacy_requests SET state='erasing',completed_at=unixepoch(),backup_expires_at=unixepoch()+?
    WHERE tenant_id=? AND fact_id=? AND kind='erasure' AND state='approved' AND execute_after<=unixepoch()`)
    .bind(backupDays*day,tenant,entry.fact)
  ]));
  const verification=await db.batch(present.map(entry=>verificationStatement(db,tenant,entry.fact)));
  if (verification.some(result=>!result.results[0]?.live_erasure_verified)) return null;
 }
 return {verified:parsed.entries.length,sha256:expected,holdRemains:true};
}

export async function listFactPrivacyRequests(db,tenant) {
 const {results}=await db.prepare(`
  SELECT p.id,p.fact_id,p.kind,p.state,p.execute_after,p.completed_at,p.backup_expires_at,
   f.version AS fact_version,f.sha256
  FROM fact_privacy_requests p JOIN business_fact_versions f ON f.id=p.fact_id AND f.tenant_id=p.tenant_id
  WHERE p.tenant_id=? ORDER BY p.requested_at DESC,p.id LIMIT 100
 `).bind(tenant).all();
 return results;
}
