import { authHeaders } from '/owner-browser.js';
export function setupServiceAdmin(getToken,t,money) {
 const get=id=>document.getElementById('service-'+id);
 const records=get('record'),schedules=get('schedule'),periods=get('period');
 const actions=[...document.querySelectorAll('[data-service-action]')];
 let data=null,revision=0,busy=false;
 const schedule=()=>data?.schedules.find(row=>row.id===schedules.value);
 const period=()=>data?.periods.find(row=>row.schedule_id===schedules.value&&row.due_on===periods.value);
 const labels={
  active:t('Active','Aktief'),suspended:t('Suspended','Opgeskort'),cancelled:t('Cancelled','Gekanselleer'),
  upcoming:t('Upcoming','Komende'),due:t('Due','Verskuldig'),overdue:t('Overdue','Agterstallig'),
  completed:t('Completed','Voltooi'),draft:t('Draft','Konsep'),approved:t('Approved','Goedgekeur')
 };
 const choices=(select,rows,value,label,selected)=>{
  select.replaceChildren(new Option(t('Select…','Kies…'),''),...rows.map(item=>new Option(label(item),value(item))));
  if (selected) select.value=selected;
 };
 function controls() {
  const selected=schedule(),current=period();
  for (const control of [get('load'),get('prepare')]) control.disabled=busy;
  get('activate').disabled=busy||!records.value||!get('start').value;
  const enabled={
   suspend:selected?.state==='active',resume:selected?.state==='suspended',cancel:Boolean(selected&&selected.state!=='cancelled'),
   'approve-draft':selected?.state==='active'&&!current?.completed_at&&current?.quote_state==='draft',
   complete:selected?.state==='active'&&['due','overdue'].includes(current?.status)
  };
  for (const button of actions) button.disabled=busy||!enabled[button.dataset.serviceAction];
  get('state').textContent=selected?[labels[selected.state],money(selected.monthly_cents),
   t('Next unprepared period: ','Volgende onvoorbereide tydperk: ')+selected.next_due,
   t('Completed: ','Voltooi: ')+selected.completed,t('Past due: ','Agterstallig: ')+selected.overdue].join(' · '):'';
  get('period-detail').textContent=current?[current.due_on,labels[current.status],
   t('Internal renewal quote: ','Interne hernuwingskwotasie: ')+money(current.monthly_cents),
   labels[current.quote_state]].join(' · '):'';
 }
 function fillPeriods(selected) {
  choices(periods,data?.periods.filter(row=>row.schedule_id===schedules.value)??[],row=>row.due_on,
   row=>row.due_on+' · '+labels[row.status],selected);
  controls();
 }
 function render(result,selected,selectedPeriod) {
  data=result;
  choices(records,result.records,row=>row.id,row=>row.title+' · '+money(row.monthly_cents),records.value);
  choices(schedules,result.schedules,row=>row.id,row=>row.title+' · '+labels[row.state],selected);
  fillPeriods(selectedPeriod);
  get('summary').textContent=t('Projected monthly: ','Voorspelde maandeliks: ')+money(result.projectedMonthlyCents)+' · '+
   t('Projected annually: ','Voorspelde jaarliks: ')+money(result.projectedAnnualCents);
 }
 async function request(token,body) {
  const response=await fetch('/api/service-renewals',{
   method:body?'POST':'GET',cache:'no-store',
   headers:{...authHeaders(token),...(body&&{'Content-Type':'application/json'})},
   body:body&&JSON.stringify(body)
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
 }
 async function run(body) {
  const token=getToken(),version=revision;
  if (!token||busy) return;
  busy=true;
  controls();
  get('message').textContent='';
  try {
   if (body) await request(token,{...body,confirmed:true});
   if (version!==revision || token!==getToken()) return;
   const result=await request(token);
   if (version!==revision || token!==getToken()) return;
   render(result,body?.action==='activate'?body.id:schedules.value,periods.value);
   if (body) get('message').textContent=t('Recorded.','Aangeteken.');
  } catch (error) {
   if (version===revision) get('message').textContent=t('Service action unavailable','Dienshandeling onbeskikbaar')+' ('+error.message+')';
  } finally {
   if (version===revision) {busy=false;controls();}
  }
 }
 get('load').addEventListener('click',()=>run());
 get('prepare').addEventListener('click',()=>run({action:'prepare'}));
 records.addEventListener('change',()=>{
  get('start').value=data?.records.find(row=>row.id===records.value)?.due_date??'';
  controls();
 });
 get('start').addEventListener('input',controls);
 get('activate').addEventListener('click',()=>{
  if (window.confirm(t('Activate this recurring service schedule?','Aktiveer hierdie herhalende diensskedule?'))) {
   run({action:'activate',id:records.value,date:get('start').value});
  }
 });
 schedules.addEventListener('change',()=>fillPeriods());
 periods.addEventListener('change',controls);
 for (const button of actions) button.addEventListener('click',()=>{
  if (!window.confirm(t('Confirm the selected service action?','Bevestig die gekose dienshandeling?'))) return;
  const action=button.dataset.serviceAction;
  const selected=schedule(),current=period();
  run({action,id:selected.id,revision:selected.revision,date:current?.due_on,monthlyCents:current?.monthly_cents});
 });
 return {
  show() {get('admin').hidden=false;},
  reset() {
   revision++;
   busy=false;
   data=null;
   for (const el of [records,schedules,periods]) el.replaceChildren();
   for (const el of [get('summary'),get('message'),get('state'),get('period-detail')]) el.textContent='';
   get('start').value='';
   get('admin').hidden=true;
   controls();
  }
 };
}
