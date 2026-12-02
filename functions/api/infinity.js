import { authenticateOperator } from '../lib/owner-access.mjs';
import {
 json
} from '../lib/http.mjs';

export async function onRequestGet({
 request,env
}){

 if(
  env.INFINITY_ENABLED!=='true' ||
  !env.STUDIO_DB
 ){
  return json({
   error:'unavailable'
  },503);
 }

 try{

  const db=env.STUDIO_DB;
  const now=Math.floor(Date.now()/1000);

  const credential = await authenticateOperator(request, env, now);

  if(!credential){
   return json({
    error:'operator required'
   },401);
  }

  const tenant=credential.tenant_id;
  const commercialPolicy=await db.prepare(`SELECT version,vat_status,vat_reserve_bps,labour_rate_zar_per_hour,
   payment_provider_policy,outreach_authorized,market_scope,minimum_net_margin_bps,
   minimum_operating_reserve_usd_cents,independent_settlement_verification,actual_cost_reconciliation
   FROM commercial_owner_policy WHERE id=1`).bind().first();

  const grouped=async(query)=>
   (await db.prepare(query)
    .bind(tenant).all()).results??[];

  const [
   opportunities,
   research,
   workforce,
   runs,
   tasks,
   commercial,
   drafts,
   approvals,
   recovery
  ]=await Promise.all([

   grouped(`
    SELECT town,category,COUNT(*) count
    FROM commercial_candidates
    WHERE tenant_id=?
    GROUP BY town,category
   `),

   grouped(`
    SELECT next_action,COUNT(*) count
    FROM research_evidence
    WHERE tenant_id=?
    GROUP BY next_action
   `),

   grouped(`
    SELECT specialist,state,COUNT(*) count
    FROM specialist_jobs
    WHERE tenant_id=?
    GROUP BY specialist,state
   `),

   grouped(`
    SELECT state,COUNT(*) count
    FROM orchestration_runs
    WHERE tenant_id=?
    GROUP BY state
   `),

   grouped(`
    SELECT specialist,state,COUNT(*) count
    FROM orchestration_tasks
    WHERE tenant_id=?
    GROUP BY specialist,state
   `),

   grouped(`
    SELECT stage,COUNT(*) count
    FROM delivery_workflows
    WHERE tenant_id=?
    GROUP BY stage
   `),

   grouped(`
    SELECT draft_state,COUNT(*) count
    FROM commercial_candidates
    WHERE tenant_id=?
    GROUP BY draft_state
   `),

   grouped(`
    SELECT state,COUNT(*) count
    FROM orchestration_evidence
    WHERE tenant_id=?
    GROUP BY state
   `),

   grouped(`
    SELECT retry_count,COUNT(*) count
    FROM orchestration_execution_recovery
    WHERE tenant_id=?
    GROUP BY retry_count
   `)

  ]);

  return json({

   version:'infinity-x-v2',

   observedAt:new Date(
    now*1000
   ).toISOString(),

   commercialPolicy:commercialPolicy??null,

   opportunities,
   research,
   workforce,
   runs,
   tasks,
   commercial,
   drafts,
   approvals,
   recovery,

   capacity:{

    scheduledExecutionDailyLimit:
     env.SPECIALIST_EXPANDED_SCHEDULE==='true' &&
     env.ORCHESTRATION_ENABLED==='true' &&
     env.ORCHESTRATION_MAINTENANCE_ENABLED==='true' &&
     env.ORCHESTRATION_PAUSED!=='true'
      ?12:1,

    scheduledAllocationDailyLimit:12,

    recoveryDailyLimit:6,

    scope:'global-configured-limits',

    tenantTaskCount:tasks.reduce(
     (sum,row)=>sum+Number(row.count),0
    ),

    tenantJobCount:workforce.reduce(
     (sum,row)=>sum+Number(row.count),0
    ),

    tenantPendingTasks:tasks
     .filter(row=>row.state==='pending')
     .reduce(
      (sum,row)=>sum+Number(row.count),0
     )

   },

   controls:{

    orchestration:
     env.ORCHESTRATION_ENABLED==='true',

    maintenance:
     env.ORCHESTRATION_MAINTENANCE_ENABLED==='true',

    scheduling:
     env.ORCHESTRATION_SCHEDULED==='true',

    recovery:
     env.ORCHESTRATION_RECOVERY_ENABLED==='true',

    recoveryScheduling:
     env.ORCHESTRATION_RECOVERY_SCHEDULED==='true',

    expandedExecution:
     env.SPECIALIST_EXPANDED_SCHEDULE==='true',

    paused:
     env.ORCHESTRATION_PAUSED==='true'

   },

   boundaries:{

    readOnly:true,
    outboundEnabled:false,
    financialTransactions:false,
    automaticPublication:false

   }

  });

 }catch{

  return json({
   error:'unavailable'
  },503);

 }

}
