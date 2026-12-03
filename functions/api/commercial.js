import { authenticateOperator } from '../lib/owner-access.mjs';
import { latestApprovedBusinessFacts } from '../lib/business-facts.mjs';
import { json,readJson,takeQuota } from '../lib/http.mjs';
import { onRequestPost as auditRequest,publicUrl } from './audit.js';
import { importOpportunities,prepareFollowUps } from '../lib/commercial.mjs';
import { prepareStep } from '../lib/delivery.mjs';
import { loadCommercialPolicy, outreachEligibility } from '../lib/commercial-policy.mjs';

const enabled=env=>env.COMMERCIAL_ENABLED==='true'&&env.STUDIO_DB&&env.QUOTA_SECRET;
const uid=/^[0-9a-f-]{36}$/;
const approvedOutreach=action=>['draft','accept-draft'].includes(action);

export async function onRequestGet({request,env}) {
  if (!enabled(env)) return json({error:'unavailable'},503);
  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);
  try {
    const actor=await authenticateOperator(request, env, now);
    if (!actor) return json({error:'operator required'},401);
    const tenant=actor.tenant_id;
    const [counters,leads,revenue,events,policy]=await db.batch([
      db.prepare(`SELECT COUNT(c.id) discovered,
        COUNT(CASE WHEN c.workflow_id IS NOT NULL THEN 1 END) verified,
        COUNT(CASE WHEN w.stage IN ('designed','quoted','approved','onboarded','delivery-ready') THEN 1 END) demonstrations,
        COUNT(CASE WHEN w.stage='quoted' THEN 1 END) pending_quotes,
        COUNT(CASE WHEN w.stage IN ('approved','onboarded','delivery-ready') THEN 1 END) approved,
        COUNT(CASE WHEN w.stage IN ('onboarded','delivery-ready') THEN 1 END) projects,
        COUNT(CASE WHEN f.state='open' THEN 1 END) follow_ups
        FROM commercial_candidates c LEFT JOIN delivery_workflows w ON w.id=c.workflow_id AND w.tenant_id=c.tenant_id
        LEFT JOIN workspace_records f ON f.id=c.id AND f.tenant_id=c.tenant_id WHERE c.tenant_id=?`).bind(tenant),
      db.prepare(`SELECT c.id,c.source,c.town,c.category,c.title,c.provider,c.captured_at,c.website_listed,c.template,
        c.workflow_id,c.audit_state,c.audit,c.draft,c.draft_state,w.stage,w.score,w.quote,f.state follow_up
        FROM commercial_candidates c LEFT JOIN delivery_workflows w ON w.id=c.workflow_id AND w.tenant_id=c.tenant_id
        LEFT JOIN workspace_records f ON f.id=c.id AND f.tenant_id=c.tenant_id WHERE c.tenant_id=?
        ORDER BY COALESCE(w.score,0) DESC,c.captured_at DESC,c.title LIMIT 80`).bind(tenant),
      db.prepare(`SELECT
       (SELECT COALESCE(SUM(amount_cents),0) FROM workspace_records w WHERE tenant_id=? AND kind='subscription' AND state='active'
        AND NOT EXISTS (SELECT 1 FROM service_schedules s WHERE s.id=w.id))
       +(SELECT COALESCE(SUM(monthly_cents),0) FROM service_schedules WHERE tenant_id=? AND state='active') AS cents`).bind(tenant,tenant),
      db.prepare(`SELECT e.action,COUNT(*) count FROM commercial_events e JOIN commercial_candidates c ON c.id=e.candidate_id
        WHERE c.tenant_id=? AND e.occurred_at>=? GROUP BY e.action`).bind(tenant,Math.floor(now/86400)*86400),
      db.prepare(`SELECT version,vat_status,vat_reserve_bps,labour_rate_zar_per_hour,payment_provider_policy,
        outreach_authorized,market_scope,minimum_net_margin_bps,minimum_operating_reserve_usd_cents,
        independent_settlement_verification,actual_cost_reconciliation,updated_at,owner_reference
        FROM commercial_owner_policy WHERE id=1`).bind(),
    ]);
    const [providerConnections,manualStatements,verifiedSettlements]=await Promise.all([
      db.prepare(`SELECT provider,status,account_label,evidence_json,scopes_json,expires_at,verified_at,last_checked_at,error_code
        FROM provider_connections WHERE tenant_id=? ORDER BY provider`).bind(tenant).all(),
      db.prepare(`SELECT id,institution_label,currency,period_start,period_end,transaction_count,pending_count,cleared_gross_cents,
        fees_cents,cleared_net_cents,status,imported_at FROM provider_statement_imports WHERE tenant_id=? ORDER BY imported_at DESC LIMIT 20`).bind(tenant).all(),
      db.prepare("SELECT COUNT(*) count FROM provider_statement_imports WHERE tenant_id=? AND status='RECONCILED'").bind(tenant).first(),
    ]);
    if (actor.ownerGeneration !== undefined) {
      await db.prepare(`UPDATE owner_auth SET commercial_verified_at=?
        WHERE id=1 AND generation=? AND commercial_verified_at IS NULL`).bind(now, actor.ownerGeneration).run();
    }
    return json({ metrics:counters.results[0], candidates:leads.results, recurringCents:revenue.results[0].cents,
      daily:events.results, commercialPolicy:policy.results[0] ?? null,
      providerConnections:(providerConnections.results??[]).map(row=>({...row,evidence:(()=>{try{return JSON.parse(row.evidence_json)}catch{return{}}})(),scopes:(()=>{try{return JSON.parse(row.scopes_json)}catch{return[]}})()})),
      manualStatements:manualStatements.results??[],independentlyReconciledStatements:verifiedSettlements?.count??0,
      utcDate:new Date(now*1000).toISOString().slice(0,10), outboundEnabled:false });
  } catch { return json({error:'unavailable'},503); }
}

async function verifiedCandidate(db,tenant,row,data,now) {
  if (row.workflow_id) return json({error:'already verified'},409);
  if (now-row.captured_at>(row.provider==='regional'?30:7)*86400) return json({error:'source needs refresh'},409);
  const review=prepareStep({stage:'discovered'}, {confirmed:data.confirmed,evidence:data.evidence,
    observedAt:data.observedAt,confidence:'observed'},'operator',now);
  if (!review) return json({error:'fresh verification evidence required'},400);
  if (data.corroborationId) {
    if (typeof data.corroborationId!=='string' || !uid.test(data.corroborationId)) return json({error:'invalid corroboration'},400);
    const accepted=await db.prepare(`SELECT id,source_url,source_type FROM research_corroboration
      WHERE tenant_id=? AND candidate_id=? AND id=? AND state='accepted'
      AND julianday(observed_at) BETWEEN julianday('now','-30 days') AND julianday('now')
      AND source_type IN ('official-business','independent-directory','official-registry','direct-confirmation')`)
      .bind(tenant,row.id,data.corroborationId).first();
    const host=url=>new URL(url).hostname.replace(/^www\./,'');
    if (!accepted || host(accepted.source_url)===host(row.source)) return json({error:'independent accepted source required'},409);
    review.evidence=JSON.stringify({...JSON.parse(review.evidence),corroborationId:accepted.id});
  }
  const workflow=crypto.randomUUID();
  const [created]=await db.batch([
    db.prepare(`INSERT INTO delivery_workflows (id,tenant_id,title,source,stage,version,updated_at,next_review_at)
      SELECT ?,tenant_id,title,source,'verified',2,?,? FROM commercial_candidates
      WHERE id=? AND tenant_id=? AND workflow_id IS NULL ON CONFLICT DO NOTHING RETURNING id`)
      .bind(workflow,now,now+3*86400,row.id,tenant),
    db.prepare(`UPDATE commercial_candidates SET workflow_id=? WHERE id=? AND tenant_id=? AND EXISTS
      (SELECT 1 FROM delivery_workflows WHERE id=? AND tenant_id=?)`).bind(workflow,row.id,tenant,workflow,tenant),
    db.prepare(`INSERT INTO delivery_events SELECT ?,id,1,'discover','system',source,? FROM delivery_workflows WHERE id=?`)
      .bind(crypto.randomUUID(),now,workflow),
    db.prepare(`INSERT INTO delivery_events SELECT ?,id,2,'verify-source','operator',?,? FROM delivery_workflows WHERE id=?`)
      .bind(crypto.randomUUID(),review.evidence,now,workflow),
    db.prepare(`INSERT INTO commercial_events SELECT ?,id,'verify',? FROM commercial_candidates WHERE id=? AND workflow_id=?`)
      .bind(crypto.randomUUID(),now,row.id,workflow),
  ]);
  return created.results.length?json({id:row.id,workflow},201):json({error:'existing active workflow'},409);
}

export async function onRequestPost({request,env}) {
  if (!enabled(env)) return json({error:'unavailable'},503);
  const data=await readJson(request,4600);
  if (!['import','verify','audit','draft','accept-draft','follow-ups','outreach-eligibility'].includes(data?.action)) return json({error:'invalid action'},400);
  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);
  try {
    const actor=await authenticateOperator(request, env, now);
    if (!actor) return json({error:'operator required'},401);
    const tenant=actor.tenant_id;
    if (data.action==='import' || data.action==='follow-ups') {
      if (!await takeQuota(db,'commercial-'+data.action,now,40,86400,tenant,env.QUOTA_SECRET,3)) return json({error:'daily limit'},429);
      return json(data.action==='import'?await importOpportunities(db,tenant,now):{added:await prepareFollowUps(db,tenant,now)});
    }
    if (typeof data.id!=='string'||!uid.test(data.id)) return json({error:'invalid candidate'},400);
    const row=await db.prepare('SELECT * FROM commercial_candidates WHERE id=? AND tenant_id=?').bind(data.id,tenant).first();
    if (!row) return json({error:'candidate unavailable'},404);
    if (data.action==='verify') return verifiedCandidate(db,tenant,row,data,now);
    if (data.action==='outreach-eligibility') {
      const commercialPolicy=await loadCommercialPolicy(db);
      if (!commercialPolicy) return json({error:'authoritative commercial policy unavailable',eligible:false},503);
      const eligible=outreachEligibility({recipientVerified:data.recipientVerified===true,
        lawfulBasisVerified:data.lawfulBasisVerified===true,consentVerified:data.consentVerified===true,
        channelPermitted:data.channelPermitted===true,suppressed:data.suppressed},commercialPolicy);
      if (!row.workflow_id || !eligible || typeof data.recipientRef!=='string' || !/^[a-f0-9]{64}$/.test(data.recipientRef)) {
        return json({error:'verified recipient, lawful basis, consent, permitted channel and an unsuppressed contact are required',eligible:false},403);
      }
      await db.prepare(`INSERT INTO commercial_policy_audit
        (id,policy_version,event,actor,subject_ref,details,occurred_at)
        VALUES (?,1,'outreach-eligibility-reviewed',?,?,?,?)`)
        .bind(crypto.randomUUID(),actor.role,row.id,JSON.stringify({recipientRef:data.recipientRef,
          recipientVerified:true,lawfulBasisVerified:true,consentVerified:true,channelPermitted:true,suppressed:false,
          delivery:'not-sent'}),now).run();
      return json({eligible:true,delivery:'not-sent',reason:'no outbound delivery provider is enabled in this workflow'});
    }
    if (!row.workflow_id || data.confirmed!==true) return json({error:'verify the candidate and confirm the action'},403);
    if (data.action==='audit') {
      const url=publicUrl(data.url);
      if (!url || data.permission!==true) return json({error:'authorized website required'},400);
      const origin=new URL(request.url).origin;
      const internal=new Request(origin+'/api/audit',{method:'POST',
        headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':request.headers.get('CF-Connecting-IP')||''},
        body:JSON.stringify({url:url.href,permission:true}),
      });
      const answer=await auditRequest({request:internal,env});
      const outcome=await answer.json();
      const state=answer.ok&&['edge','pagespeed'].includes(outcome.source)?'measured':'unavailable';
      await db.batch([
        db.prepare('UPDATE commercial_candidates SET audit_state=?,audit=? WHERE id=? AND tenant_id=?')
          .bind(state,JSON.stringify(state==='measured'?outcome:{http:answer.status,error:outcome.error}),row.id,tenant),
        db.prepare("INSERT INTO commercial_events VALUES (?,?,'audit',?)").bind(crypto.randomUUID(),row.id,now),
      ]);
      return json({state,outcome});
    }
    if (!approvedOutreach(data.action)) return json({error:'invalid action'},400);
    if (data.action==='accept-draft') {
      if (typeof data.draft!=='string' || data.draft!==row.draft || row.draft_state!=='review') return json({error:'draft changed'},409);
      const [changed]=await db.batch([
        db.prepare("UPDATE commercial_candidates SET draft_state='accepted' WHERE id=? AND tenant_id=? AND draft=? AND draft_state='review' RETURNING id").bind(row.id,tenant,data.draft),
        db.prepare("INSERT INTO commercial_events SELECT ?,?,'accept-draft',? WHERE changes()=1").bind(crypto.randomUUID(),row.id,now),
      ]);
      return changed.results.length?json({state:'accepted',sent:false}):json({error:'draft changed'},409);
    }
    const evidence=await db.prepare(`SELECT e.evidence FROM delivery_events e JOIN delivery_workflows w ON w.id=e.workflow_id
      WHERE e.workflow_id=? AND w.tenant_id=? AND e.task='verify-source' ORDER BY e.version DESC LIMIT 1`).bind(row.workflow_id,tenant).first();
    if (!evidence) return json({error:'verified evidence unavailable'},409);
    const review=JSON.parse(evidence.evidence);
    const facts=await latestApprovedBusinessFacts(db,tenant,row.id);
    const name=facts?.profile.name ?? row.title;
    const factReference=facts ? '\nApproved fact version: '+facts.version+' / '+facts.sha256 : '';
    const draft=data.language==='af'
      ? `Interne konsep vir hersiening\n\nHallo ${name},\n\nEk het julle openbare inskrywing in ${row.town} nagegaan en ’n aanpasbare webwerfvoorbeeld voorberei. Indien julle ’n konsep wil sien, kan ons eers julle behoeftes bevestig.\n\nprime8pixels\n\nInterne bron: ${row.source}\nGeverifieerde nota: ${review.observation}${factReference}`
      : `Internal draft for review\n\nHello ${name},\n\nI reviewed your public listing in ${row.town} and prepared an adaptable website concept. If you would like to see a concept, we can first confirm what you need.\n\nprime8pixels\n\nInternal source: ${row.source}\nVerified note: ${review.observation}${factReference}`;
    // A completed design review is needed before claiming that a concept was prepared.
    const checked=await db.prepare("SELECT id FROM delivery_workflows WHERE id=? AND tenant_id=? AND stage IN ('designed','quoted','approved','onboarded','delivery-ready')").bind(row.workflow_id,tenant).first();
    if (!checked) return json({error:'review the demonstration before drafting outreach'},409);
    const [saved]=await db.batch([
      db.prepare(`UPDATE commercial_candidates SET draft=?,draft_state='review' WHERE id=? AND tenant_id=?
        AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM privacy_hidden_facts WHERE fact_id=?)) RETURNING id`)
        .bind(draft,row.id,tenant,facts?.id ?? null,facts?.id ?? null),
      db.prepare("INSERT INTO commercial_events SELECT ?,?,'draft',? WHERE changes()=1").bind(crypto.randomUUID(),row.id,now),
    ]);
    return saved.results.length?json({state:'review',sent:false}):json({error:'fact authorization changed'},409);
  } catch { return json({error:'unavailable'},503); }
}
