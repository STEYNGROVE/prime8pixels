const dayMs=86400000;
const day = date=>date.toISOString().slice(0,10);
const today = now=>day(new Date(now*1000));

export function validServiceDate(value) {
 if (typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
 const date=new Date(value);
 return Number.isFinite(+date) && day(date)===value && Number(value.slice(0,4))>=2000 && Number(value.slice(0,4))<=9998;
}

export function nextServiceDate(date,anchor) {
 const parsed=new Date(date);
 const month=parsed.getUTCMonth()+1;
 const year=parsed.getUTCFullYear();
 const end=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 return day(new Date(Date.UTC(year,month,Math.min(anchor,end))));
}

export async function prepareServiceRenewals(db,now,tenant=null) {
 const horizon=day(new Date(now*1000+14*dayMs));
 const {results}=await db.prepare(`
  SELECT id,next_due,anchor_day FROM service_schedules
  WHERE state='active' AND next_due<=? AND (? IS NULL OR tenant_id=?)
  ORDER BY next_due,id LIMIT 20
 `).bind(horizon,tenant,tenant).all();
 if (!results.length) return {created:0};
 const batch=results.flatMap(s=>[
  db.prepare(`
   INSERT INTO service_periods(schedule_id,due_on,monthly_cents,created_at)
   SELECT id,next_due,monthly_cents,? FROM service_schedules
   WHERE id=? AND next_due=? AND state='active' ON CONFLICT DO NOTHING RETURNING schedule_id
  `).bind(now,s.id,s.next_due),
  db.prepare(`
   UPDATE service_schedules SET next_due=?,updated_at=?
   WHERE id=? AND next_due=? AND state='active' AND changes()=1
  `).bind(nextServiceDate(s.next_due,s.anchor_day),now,s.id,s.next_due)
 ]);
 const changed=await db.batch(batch);
 return {created:changed.filter((row,i)=>i%2===0 && row.results.length).length};
}

export async function listServiceRenewals(db,tenant,now) {
 const current=today(now);
 const [records,schedules,periods,totals]=await db.batch([
  db.prepare(`SELECT w.id,w.title,w.amount_cents AS monthly_cents,w.due_date
   FROM workspace_records w WHERE w.tenant_id=? AND w.kind='subscription' AND w.state<>'closed'
   AND NOT EXISTS (SELECT 1 FROM service_schedules s WHERE s.id=w.id)
   ORDER BY w.updated_at DESC LIMIT 100`).bind(tenant),
  db.prepare(`SELECT s.*,w.title,
   (SELECT COUNT(*) FROM service_periods p WHERE p.schedule_id=s.id AND p.completed_at IS NOT NULL) completed,
   (SELECT COUNT(*) FROM service_periods p WHERE p.schedule_id=s.id AND p.due_on<? AND p.completed_at IS NULL) overdue
   FROM service_schedules s JOIN workspace_records w ON w.id=s.id AND w.tenant_id=s.tenant_id
   WHERE s.tenant_id=? ORDER BY s.updated_at DESC,s.id LIMIT 100`).bind(current,tenant),
  db.prepare(`SELECT p.*,CASE WHEN p.completed_at IS NOT NULL THEN 'completed'
   WHEN s.state<>'active' THEN s.state WHEN p.due_on<? THEN 'overdue'
   WHEN p.due_on=? THEN 'due' ELSE 'upcoming' END AS status
   FROM service_periods p JOIN service_schedules s ON s.id=p.schedule_id WHERE s.tenant_id=?
   ORDER BY p.completed_at IS NOT NULL,p.due_on LIMIT 120`).bind(current,current,tenant),
  db.prepare(`SELECT COALESCE(SUM(monthly_cents),0) AS monthly FROM service_schedules WHERE tenant_id=? AND state='active'`).bind(tenant)
 ]);
 const monthly=totals.results[0].monthly;
 return {records:records.results,schedules:schedules.results,periods:periods.results,
  projectedMonthlyCents:monthly,projectedAnnualCents:monthly*12};
}

export async function changeServiceRenewal(db,tenant,body,actor,now) {
 const action=body.action;
 let change;
 if (action==='activate') {
  if (!validServiceDate(body.date) || body.date<today(now)) return null;
  change=db.prepare(`
   INSERT INTO service_schedules(id,tenant_id,state,anchor_day,next_due,monthly_cents,updated_at)
   SELECT id,tenant_id,'active',?,?,amount_cents,? FROM workspace_records
   WHERE id=? AND tenant_id=? AND kind='subscription' AND state<>'closed'
   AND NOT EXISTS (SELECT 1 FROM service_schedules WHERE id=?) RETURNING id
  `).bind(Number(body.date.slice(-2)),body.date,now,body.id,tenant,body.id);
 } else if (['suspend','resume','cancel'].includes(action)) {
  if (!Number.isSafeInteger(body.revision)) return null;
  const status={suspend:'suspended',resume:'active',cancel:'cancelled'}[action];
  const schedule=await db.prepare('SELECT next_due,anchor_day FROM service_schedules WHERE tenant_id=? AND id=? AND revision=?').bind(tenant,body.id,body.revision).first();
  if (!schedule) return false;
  let resumedDate=schedule.next_due;
  if (action==='resume' && resumedDate<today(now)) {
   const current=new Date(now*1000);
   const last=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()+1,0)).getUTCDate();
   const thisMonth=day(new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth(),Math.min(schedule.anchor_day,last))));
   resumedDate=thisMonth>=today(now)?thisMonth:nextServiceDate(thisMonth,schedule.anchor_day);
  }
  change=db.prepare(`
   UPDATE service_schedules SET state=?,next_due=CASE WHEN ?='active' AND next_due<? THEN ? ELSE next_due END,
   revision=revision+1,updated_at=?
   WHERE tenant_id=? AND id=? AND revision=? AND
   ((?='active' AND state='suspended') OR (?='suspended' AND state='active') OR (?='cancelled' AND state<>'cancelled'))
   RETURNING id
  `).bind(status,status,resumedDate,resumedDate,now,tenant,body.id,body.revision,status,status,status);
 } else if (['complete','approve-draft'].includes(action) && validServiceDate(body.date)) {
  const completion=action==='complete';
  if (completion && body.date>today(now)) return null;
  if (!completion && !Number.isSafeInteger(body.monthlyCents)) return null;
  change=db.prepare(`
   UPDATE service_periods
   SET ${completion?'completed_at=?':'quote_state=\'approved\''}
   WHERE schedule_id=? AND due_on=? AND completed_at IS NULL
   ${completion?'':'AND quote_state=\'draft\' AND monthly_cents=?'}
   AND EXISTS (SELECT 1 FROM service_schedules WHERE id=service_periods.schedule_id AND tenant_id=? AND state='active')
   RETURNING schedule_id
  `).bind(...(completion?[now,body.id,body.date,tenant]:[body.id,body.date,body.monthlyCents,tenant]));
 } else return null;
 const [result]=await db.batch([change,db.prepare(`
  INSERT INTO service_schedule_events SELECT ?,?,?,?,?,? WHERE changes()=1
 `).bind(crypto.randomUUID(),body.id,action,body.date ?? null,actor,now)]);
 return result.results.length ? {id:body.id,action} : false;
}
