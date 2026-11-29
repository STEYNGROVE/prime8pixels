import { digest, json, readJson } from '../lib/http.mjs';
import { privacyId, factImpact, requestFactPrivacy, decideFactPrivacy, executeFactPrivacy, verifyFactPrivacy,
 exportFactErasureLedger, replayFactErasureLedger, listFactPrivacyRequests } from '../lib/fact-privacy.mjs';

function days(value,fallback,min,max) {
 const n=value==null || value==='' ? NaN : Number(value);
 return Number.isInteger(n)&&n>=min&&n<=max?n:fallback;
}

async function access({request,env},operation) {
 if (!env.STUDIO_DB || env.INFINITY_ENABLED!=='true') return json({error:'unavailable'},503);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if (!token) return json({error:'operator required'},401);
 try {
  const hash=await digest(token);
  const db=env.STUDIO_DB;
  const account=await db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256=? AND role='operator' AND expires_at>unixepoch()").bind(hash).first();
  if (!account) return json({error:'operator required'},401);
  return await operation(db,account.tenant_id,await digest('fact-privacy:'+hash));
 } catch {
  return json({error:'privacy operation unavailable'},503);
 }
}
export const onRequestGet=context=>access(context,async(db,tenant)=>{
 const params=new URL(context.request.url).searchParams;
 const view=params.get('view');
 if (view==='requests') return json({requests:await listFactPrivacyRequests(db,tenant)});
 if (view==='ledger') return json(await exportFactErasureLedger(db,tenant));
 const fact=params.get('fact');
 if (!privacyId(fact)) return json({error:'invalid selection'},400);
 const result=view==='verify'?await verifyFactPrivacy(db,tenant,fact):await factImpact(db,tenant,fact);
 return result?json(result):json({error:'record unavailable'},404);
});
export const onRequestPost=context=>access(context,async(db,tenant,actor)=>{
 const body=await readJson(context.request,100000);
 if (body?.confirmed!==true) return json({error:'confirmation required'},400);
 const {env}=context;
 const backupDays=days(env.PRIVACY_BACKUP_WINDOW_DAYS,30,7,3650);
 if (body.action==='replay') {
  if (env.PRIVACY_RESTORE_HOLD!=='true' || env.PRIVACY_ERASURE_ENABLED!=='true') return json({error:'restore replay disabled'},403);
  const result=await replayFactErasureLedger(db,tenant,body.ledger,env.PRIVACY_RESTORE_LEDGER_SHA256,actor,backupDays);
  return result?json(result):json({error:'ledger mismatch or incomplete replay'},409);
 }
 if (env.PRIVACY_RESTORE_HOLD==='true') return json({error:'restore hold'},503);
 if (!privacyId(body.fact) || typeof body.sha256!=='string' || !/^[a-f0-9]{64}$/.test(body.sha256)) return json({error:'exact revision required'},400);
 let result;
 if (body.action==='request') {
  result=await requestFactPrivacy(db,tenant,body,actor,Math.floor(Date.now()/1000));
 } else if (privacyId(body.id) && ['approve','reject'].includes(body.action)) {
  result=await decideFactPrivacy(db,tenant,body,actor,days(env.PRIVACY_ERASURE_WAIT_DAYS,7,0,3650));
 } else if (body.action==='erase' && privacyId(body.id)) {
  if (env.PRIVACY_ERASURE_ENABLED!=='true') return json({error:'erasure disabled'},403);
  result=await executeFactPrivacy(db,tenant,body,backupDays);
 } else return json({error:'invalid operation'},400);
 return result?json(result,body.action==='request'?201:200):json({error:'privacy state or authorization changed'},409);
});
