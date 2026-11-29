import { digest, json, readJson } from '../lib/http.mjs';
import { listServiceRenewals, changeServiceRenewal, prepareServiceRenewals } from '../lib/service-renewals.mjs';

async function access({request,env},operation) {
 if (!env.STUDIO_DB || env.INFINITY_ENABLED!=='true') return json({error:'unavailable'},503);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if (!token) return json({error:'operator required'},401);
 try {
  const hash=await digest(token);
  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);
  const account=await db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256=? AND role='operator' AND expires_at>?").bind(hash,now).first();
  if (!account) return json({error:'operator required'},401);
  return await operation(db,account.tenant_id,now,await digest('service-renewals:'+hash));
 } catch {
  return json({error:'service renewal unavailable'},503);
 }
}
export const onRequestGet=context=>access(context,async(db,tenant,now)=>json(await listServiceRenewals(db,tenant,now)));
export const onRequestPost=context=>access(context,async(db,tenant,now,actor)=>{
 const body=await readJson(context.request,2048);
 if (body?.confirmed!==true) return json({error:'confirmation required'},400);
 if (body.action==='prepare') return json(await prepareServiceRenewals(db,now,tenant));
 if (typeof body.id!=='string' || !/^[a-f0-9-]{36}$/.test(body.id)) return json({error:'invalid selection'},400);
 const result=await changeServiceRenewal(db,tenant,body,actor,now);
 return result?json(result):json({error:result===null?'invalid operation':'service state changed'},result===null?400:409);
});
